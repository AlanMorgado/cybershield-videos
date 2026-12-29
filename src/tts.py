"""Sintesis de voz con edge-tts: un bloque o por frases, lexico, hibrido y posproceso.

Lee un job JSON (lo arma src/tts.mjs) y escribe:
  - mp3 final de la voz
  - JSON con los tiempos por palabra original: {"timings": [[orig, start, end], ...]}
"""

import argparse
import asyncio
import base64
import io
import json
import math
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from pathlib import Path

import edge_tts
import numpy as np
import soundfile as sf

SR = 44100
TICKS = 10_000_000


def norm(text: str) -> str:
    plain = unicodedata.normalize("NFD", str(text)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", plain)


async def synth_text(text: str, voice: str, rate: str, pitch: str):
    communicate = edge_tts.Communicate(
        text,
        voice=voice,
        rate=rate,
        pitch=pitch,
        boundary="WordBoundary",
        max_retries=3,
        retry_delay=2.0,
    )
    audio = bytearray()
    words = []
    async for chunk in communicate.stream():
        kind = chunk["type"]
        if kind == "audio":
            audio.extend(chunk["data"])
        elif kind == "WordBoundary":
            start = chunk["offset"] / TICKS
            end = (chunk["offset"] + chunk["duration"]) / TICKS
            words.append({"text": chunk["text"], "start": start, "end": end})
    if not audio:
        raise RuntimeError("edge-tts no devolvio audio")
    if not words:
        raise RuntimeError("edge-tts no devolvio marcas de palabra")
    return bytes(audio), words


async def synth_all(utterances, rate, pitch):
    out = []
    for item in utterances:
        last_error = None
        for attempt in range(1, 4):
            try:
                out.append(await synth_text(item["text"], item["voice"], rate, pitch))
                last_error = None
                break
            except Exception as exc:  # noqa: BLE001
                last_error = exc
                await asyncio.sleep(1.5 * attempt)
        if last_error is not None:
            raise last_error
        await asyncio.sleep(0.12)
    return out


def run_ffmpeg(ffmpeg: str, args):
    proc = subprocess.run([ffmpeg, "-hide_banner", "-nostats", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "ignore").strip().splitlines()[-2:]
        raise RuntimeError("ffmpeg fallo: " + " ".join(detail))
    return proc.stderr.decode("utf-8", "ignore")


def decode(mp3_bytes: bytes, ffmpeg: str) -> np.ndarray:
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "mp3", "-i", "-", "-ar", str(SR), "-ac", "1", "-f", "wav", "-"],
        input=mp3_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if proc.returncode != 0:
        raise RuntimeError("ffmpeg no pudo decodificar la voz: " + proc.stderr.decode("utf-8", "ignore")[-300:])
    data, _ = sf.read(io.BytesIO(proc.stdout), dtype="float64", always_2d=False)
    return data


def trim_bounds(x: np.ndarray, threshold_db: float = -42.0, pad_ms: float = 30.0):
    """Recorta silencio inicial y final de un segmento. Devuelve (audio, muestras_recortadas_inicio)."""
    if len(x) == 0:
        return x, 0
    win = max(1, int(SR * 0.01))
    env = np.convolve(np.abs(x), np.ones(win) / win, mode="same")
    thr = max(10 ** (threshold_db / 20.0), float(env.max()) * 10 ** (-45.0 / 20.0))
    idx = np.where(env > thr)[0]
    if len(idx) == 0:
        return x, 0
    pad = int(SR * pad_ms / 1000.0)
    start = max(0, int(idx[0]) - pad)
    end = min(len(x), int(idx[-1]) + pad)
    return x[start:end], start


def active_rms(x: np.ndarray) -> float:
    if not len(x):
        return 0.0
    usable = (len(x) // 441) * 441
    if usable < 441:
        return float(np.sqrt(np.mean(x ** 2) + 1e-20))
    frames = x[:usable].reshape(-1, 441)
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-20)
    mask = rms > max(float(rms.max()) * 10 ** (-30.0 / 20.0), 1e-6)
    picked = rms[mask] if mask.any() else rms
    return float(np.sqrt(np.mean(picked ** 2) + 1e-20))


def join_segments(arrays, joins):
    starts = [0]
    for i in range(1, len(arrays)):
        join = joins[i - 1] if i - 1 < len(joins) else {}
        cross = int(round(float(join.get("crossfadeMs", 0)) / 1000.0 * SR))
        silence = int(round(float(join.get("silenceMs", 0)) / 1000.0 * SR))
        if cross > 0:
            cross = min(cross, len(arrays[i - 1]), len(arrays[i]))
            starts.append(starts[-1] + len(arrays[i - 1]) - cross)
        else:
            starts.append(starts[-1] + len(arrays[i - 1]) + silence)
    total = starts[-1] + len(arrays[-1])
    out = np.zeros(total)
    for i, arr in enumerate(arrays):
        start = starts[i]
        piece = arr.copy()
        if i > 0:
            join = joins[i - 1] if i - 1 < len(joins) else {}
            cross = int(round(float(join.get("crossfadeMs", 0)) / 1000.0 * SR))
            if cross > 0:
                c = min(cross, len(piece), start)
                out[start - c : start] *= np.linspace(1.0, 0.0, c)
                piece[:c] *= np.linspace(0.0, 1.0, c)
        out[start : start + len(piece)] += piece
    return out, starts


def align(tokens, boundaries):
    """Asocia cada token hablado con su palabra original; devuelve {orig: [start, end]}."""
    words = {}
    ti = 0
    for boundary in boundaries:
        bk = norm(boundary["text"])
        match = None
        for k in range(ti, min(ti + 4, len(tokens))):
            tk = norm(tokens[k]["text"])
            if tk and (tk == bk or (bk and (bk.startswith(tk) or tk.startswith(bk)))):
                match = k
                break
        if match is None:
            match = ti if ti < len(tokens) else len(tokens) - 1
        for k in range(ti, min(match, len(tokens))):
            orig = tokens[k].get("orig")
            if orig is not None and orig not in words:
                words[orig] = [boundary["start"], boundary["start"]]
        if 0 <= match < len(tokens):
            orig = tokens[match].get("orig")
            if orig is not None:
                if orig in words:
                    words[orig][1] = max(words[orig][1], boundary["end"])
                else:
                    words[orig] = [boundary["start"], boundary["end"]]
        ti = match + 1
    last_end = boundaries[-1]["end"] if boundaries else 0.0
    while ti < len(tokens):
        orig = tokens[ti].get("orig")
        if orig is not None and orig not in words:
            words[orig] = [last_end, last_end]
        ti += 1
    return words


def parse_rate(rate: str) -> float:
    text = str(rate or "+0%").strip().rstrip("%")
    try:
        return 1.0 + float(text) / 100.0
    except ValueError:
        return 1.0


def piper_word_times(chunk):
    """Tiempos (s) por palabra usando la alineacion de fonemas; espeak marca espacios entre palabras."""
    alignments = chunk.phoneme_alignments
    phonemes = chunk.phonemes
    if not alignments or not phonemes:
        return []
    items = list(alignments)
    if len(items) == len(phonemes) + 2:
        items = items[1:-1]
    rate = chunk.sample_rate
    words = []
    t = 0
    start = None
    for phoneme, item in zip(phonemes, items):
        n = int(item.num_samples)
        if phoneme == " ":
            if start is not None:
                words.append((start / rate, t / rate))
                start = None
            t += n
            continue
        if start is None:
            start = t
        t += n
    if start is not None:
        words.append((start / rate, t / rate))
    return words


def token_weight(text) -> float:
    plain = unicodedata.normalize("NFD", str(text)).encode("ascii", "ignore").decode().lower()
    letters = [c for c in plain if c.isalnum()]
    if not letters:
        return 1.0
    vowels = sum(1 for c in letters if c in "aeiou")
    syl = max(1, vowels)
    weight = syl * 2.0 + 0.35 * len(letters)
    if len(letters) <= 2:
        weight += 0.6
    return max(1.5, weight)


def pause_after(text) -> float:
    t = str(text).strip()
    if re.search(r"[.!?…]$", t):
        return 0.30
    if re.search(r"[,;:—–-]$", t):
        return 0.13
    if re.search(r"[¿¡]$", t):
        return 0.06
    return 0.02


def fit_word_times(times, tokens, duration):
    """Alinea palabras al audio real sin marcas: pondera por silabas y respeta pausas de puntuacion."""
    count = len(tokens)
    if times and len(times) == count:
        return times
    if count == 0:
        return []
    weights = [token_weight(t.get("text", "")) for t in tokens]
    pauses = [pause_after(t.get("text", "")) for t in tokens]
    total_pause = sum(pauses)
    if total_pause > duration * 0.4:
        scale = (duration * 0.4) / total_pause
        pauses = [p * scale for p in pauses]
        total_pause = sum(pauses)
    speech = max(0.1, duration - total_pause)
    total_weight = float(sum(weights)) or 1.0
    out = []
    t = 0.0
    for weight, pause in zip(weights, pauses):
        span = speech * weight / total_weight
        out.append((t, t + span))
        t += span + pause
    return out


def resample_to_44k(samples: np.ndarray, sample_rate: int, ffmpeg: str, work: Path, index: int) -> np.ndarray:
    src = work / f"piper_{index}.wav"
    dst = work / f"piper_{index}_44.wav"
    sf.write(str(src), samples.astype(np.float32), sample_rate, subtype="FLOAT")
    run_ffmpeg(ffmpeg, ["-y", "-i", str(src), "-af", "aresample=44100", "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", str(dst)])
    data, _ = sf.read(str(dst), dtype="float64", always_2d=False)
    return data


def time_stretch(x: np.ndarray, speed: float, frame_ms: float = 32.0, tol_ms: float = 10.0) -> np.ndarray:
    """Cambia la velocidad sin alterar el tono (WSOLA simple en numpy, sin filtros externos)."""
    if abs(speed - 1.0) < 0.02 or len(x) < 8192:
        return x
    n = int(SR * frame_ms / 1000.0)
    hop = n // 2
    tol = max(1, int(SR * tol_ms / 1000.0))
    win = np.hanning(n)
    out_len = int(len(x) / speed) + n
    out = np.zeros(out_len)
    norm = np.zeros(out_len)
    in_step = hop * speed
    in_pos = 0.0
    out_pos = 0
    prev = None
    while out_pos + n <= out_len:
        base = int(round(in_pos))
        if base + n >= len(x):
            break
        if prev is not None:
            lo = max(0, base - tol)
            hi = min(len(x) - n, base + tol)
            best_pos = base
            best_score = -1e18
            ref = prev
            step = max(1, tol // 5)
            for cand in range(lo, hi + 1, step):
                seg = x[cand : cand + len(ref)]
                if len(seg) < len(ref):
                    break
                score = float(np.dot(seg, ref))
                if score > best_score:
                    best_score = score
                    best_pos = cand
            base = best_pos
        seg = x[base : base + n]
        out[out_pos : out_pos + n] += seg * win
        norm[out_pos : out_pos + n] += win
        prev = seg[hop : hop + hop]
        in_pos += in_step
        out_pos += hop
    mask = norm > 1e-6
    y = np.zeros_like(out)
    y[mask] = out[mask] / norm[mask]
    return y[: out_pos + n]


def gemini_synth(utterances, model, voice_name, rate, ffmpeg, work):
    """Sintetiza con Gemini TTS (API v1beta). El texto se envia literal (solo el guion); el ritmo se ajusta despues."""
    api_key = os.environ.get("GOOGLE_AI_STUDIO_API_KEY") or os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("Falta GOOGLE_AI_STUDIO_API_KEY para Gemini TTS")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    speed = parse_rate(rate)
    results = []
    for index, item in enumerate(utterances):
        body = {
            "contents": [{"role": "user", "parts": [{"text": str(item["text"])}]}],
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice_name or "Kore"}}},
            },
        }
        payload = None
        for attempt in range(1, 5):
            request = urllib.request.Request(
                url,
                data=json.dumps(body).encode("utf-8"),
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                method="POST",
            )
            try:
                with urllib.request.urlopen(request, timeout=120) as response:
                    payload = json.loads(response.read().decode("utf-8"))
                break
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", "ignore")[:180].replace("\n", " ")
                if exc.code in (429, 500, 502, 503, 504) and attempt < 4:
                    time.sleep(15 * attempt)
                    continue
                raise RuntimeError(f"Gemini TTS HTTP {exc.code} ({model}): {detail}") from exc
            except urllib.error.URLError as exc:
                if attempt < 4:
                    time.sleep(5 * attempt)
                    continue
                raise RuntimeError(f"Gemini TTS sin conexion: {exc.reason}") from exc
        if payload is None:
            raise RuntimeError("Gemini TTS no respondio")
        raw = b""
        try:
            parts = payload["candidates"][0]["content"]["parts"]
        except (KeyError, IndexError, TypeError):
            parts = []
        for part in parts:
            data = (part.get("inlineData") or {}).get("data") or (part.get("inline_data") or {}).get("data")
            if data:
                raw += base64.b64decode(data)
        if not raw:
            raise RuntimeError("Gemini TTS no devolvio audio")
        wav_path = work / f"gemini_{index}.wav"
        wav_path.write_bytes(raw)
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-i", str(wav_path), "-ar", str(SR), "-ac", "1", "-f", "wav", "-"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        if proc.returncode != 0:
            raise RuntimeError("ffmpeg no pudo decodificar el audio de Gemini TTS")
        audio, _ = sf.read(io.BytesIO(proc.stdout), dtype="float64", always_2d=False)
        audio = time_stretch(audio, speed)
        duration = len(audio) / SR
        fitted = fit_word_times([], item.get("tokens", []), duration)
        boundaries = [
            {"text": str(token.get("text", "")), "start": start, "end": end}
            for token, (start, end) in zip(item.get("tokens", []), fitted)
        ]
        results.append((audio, boundaries))
    return results


def piper_synth(utterances, model_path, rate, ffmpeg, work):
    """Sintetiza con Piper (local, sin costo). Devuelve [(audio 44.1k, boundaries)] por segmento."""
    try:
        from piper_tts import PiperVoice, SynthesisConfig
    except ImportError as exc:  # noqa: BLE001
        raise RuntimeError("Piper no esta instalado: python -m pip install 'piper-tts[alignment]'") from exc

    voice = PiperVoice.load(model_path, include_alignments=True)
    speed = parse_rate(rate)
    config = SynthesisConfig(length_scale=1.0 / speed) if speed and speed > 0 else None
    results = []
    for index, item in enumerate(utterances):
        chunks = list(voice.synthesize(item["text"], syn_config=config, include_alignments=True))
        pieces = []
        times = []
        offset = 0.0
        sample_rate = None
        for chunk in chunks:
            audio = np.asarray(chunk.audio_float_array, dtype=np.float64)
            sample_rate = chunk.sample_rate
            times.extend([(s + offset, e + offset) for s, e in piper_word_times(chunk)])
            pieces.append(audio)
            offset += len(audio) / chunk.sample_rate
        if not pieces:
            raise RuntimeError("piper no devolvio audio")
        joined = np.concatenate(pieces)
        duration = len(joined) / sample_rate
        fitted = fit_word_times(times, item.get("tokens", []), duration)
        boundaries = [
            {"text": str(token.get("text", "")), "start": start, "end": end}
            for token, (start, end) in zip(item.get("tokens", []), fitted)
        ]
        results.append((resample_to_44k(joined, sample_rate, ffmpeg, work, index), boundaries))
    return results


def measure_loudness(ffmpeg: str, path: Path, target_lufs: float, true_peak: float):
    base = f"loudnorm=I={target_lufs}:TP={true_peak}:LRA=11"
    err = run_ffmpeg(ffmpeg, ["-i", str(path), "-af", base + ":print_format=json", "-f", "null", "-"])
    start = err.rfind("{")
    end = err.rfind("}")
    if start == -1 or end == -1:
        return None, None
    data = json.loads(err[start : end + 1])
    try:
        return float(data["input_i"]), float(data["input_tp"])
    except (KeyError, ValueError, TypeError):
        return None, None


def postprocess(x: np.ndarray, highpass_hz: float, threshold_db: float = -20.0, ratio: float = 2.5, makeup_db: float = 1.0):
    """Pasa-altos de 80 Hz (fase cero) y compresion suave. Sin efectos metalicos."""
    n = len(x)
    if n < 16:
        return x
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    f = np.maximum(freqs, 1e-6)
    mag = 1.0 / np.sqrt(1.0 + (highpass_hz / f) ** 4)
    mag[0] = 0.0
    y = np.fft.irfft(spec * mag, n=n)

    hop = int(0.01 * SR)
    frames = y[: (len(y) // hop) * hop].reshape(-1, hop)
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-20)
    level_db = 20.0 * np.log10(rms + 1e-12)
    over = np.maximum(level_db - threshold_db, 0.0)
    gain_db = -(over * (1.0 - 1.0 / ratio))
    smoothed = np.empty_like(gain_db)
    a_att = math.exp(-1.0 / (0.010 * 100))
    a_rel = math.exp(-1.0 / (0.180 * 100))
    current = 0.0
    for i, g in enumerate(gain_db):
        coeff = a_att if g < current else a_rel
        current = g + (current - g) * coeff
        smoothed[i] = current
    gain = 10.0 ** ((smoothed + makeup_db) / 20.0)
    frame_idx = np.minimum(np.arange(n) // hop, len(gain) - 1)
    return y * gain[frame_idx]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--job", required=True)
    args = parser.parse_args()

    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    ffmpeg = job["ffmpeg"]
    out_path = Path(job["out"])
    words_path = Path(job["words"])
    work = out_path.parent
    work.mkdir(parents=True, exist_ok=True)
    words_path.parent.mkdir(parents=True, exist_ok=True)

    utterances = job["utterances"]
    rate = job.get("rate", "+0%")
    pitch = job.get("pitch", "+0Hz")
    engine = job.get("engine", "edge")
    try:
        if engine == "piper":
            if not job.get("model"):
                raise RuntimeError("Falta el modelo de Piper en el job")
            piper_results = piper_synth(utterances, job["model"], rate, ffmpeg, work)
            arrays = [audio for audio, _ in piper_results]
            results = [(None, boundaries) for _, boundaries in piper_results]
        elif engine == "gemini":
            if not job.get("geminiModel"):
                raise RuntimeError("Falta el modelo de Gemini TTS en el job")
            gemini_results = gemini_synth(utterances, job["geminiModel"], job.get("geminiVoice"), rate, ffmpeg, work)
            arrays = [audio for audio, _ in gemini_results]
            results = [(None, boundaries) for _, boundaries in gemini_results]
        else:
            results = asyncio.run(synth_all(utterances, rate, pitch))
            arrays = [decode(mp3, ffmpeg) for mp3, _ in results]

        # Ritmo natural: recorta el silencio sobrante de cada segmento y ajusta sus marcas.
        lead_trims = []
        trimmed = []
        for arr in arrays:
            piece, lead = trim_bounds(arr)
            trimmed.append(piece)
            lead_trims.append(lead / SR)
        arrays = trimmed
        for i, item in enumerate(results):
            bounds = item[1]
            lead = lead_trims[i] if i < len(lead_trims) else 0.0
            if bounds and lead > 0:
                results[i] = (item[0], [{**b, "start": max(0.0, b["start"] - lead), "end": max(0.0, b["end"] - lead)} for b in bounds])

        joined, starts = join_segments(arrays, job.get("joins", []))
        # El ffmpeg de Remotion no trae highpass/acompressor: el posproceso se hace en numpy.
        processed = postprocess(joined, float(job.get("highpassHz", 80))) if job.get("postprocess", False) else joined
        source = work / "voice_proc.wav"
        sf.write(str(source), processed.astype(np.float32), SR, subtype="FLOAT")

        data, _ = sf.read(str(source), always_2d=False)
        target_lufs = float(job.get("targetLufs", -16))
        true_peak = float(job.get("truePeakDb", -1.5))
        lufs, peak = measure_loudness(ffmpeg, source, target_lufs, true_peak)
        gain_db = 0.0
        if lufs is not None and peak is not None:
            gain_db = target_lufs - lufs
            if peak + gain_db > true_peak - 0.2:
                gain_db = (true_peak - 0.2) - peak
            gain_db = min(max(gain_db, -12.0), 12.0)
        final = data.astype(np.float64) * (10 ** (gain_db / 20.0))
        final_wav = work / "voice_final.wav"
        sf.write(str(final_wav), final.astype(np.float32), SR, subtype="FLOAT")
        run_ffmpeg(ffmpeg, ["-y", "-i", str(final_wav), "-c:a", "libmp3lame", "-b:a", "192k", str(out_path)])

        timings = {}
        for i, (u, (_, boundaries)) in enumerate(zip(utterances, results)):
            offset = starts[i] / SR
            for orig, (s, e) in align(u.get("tokens", []), boundaries).items():
                cur = timings.get(orig)
                if cur is None:
                    timings[orig] = [s + offset, e + offset]
                else:
                    cur[0] = min(cur[0], s + offset)
                    cur[1] = max(cur[1], e + offset)
        ordered = [[orig, round(v[0], 3), round(v[1], 3)] for orig, v in sorted(timings.items())]
        words_path.write_text(
            json.dumps({"timings": ordered, "duration": round(len(joined) / SR, 3)}, ensure_ascii=False), encoding="utf-8"
        )
        summary = {
            "engine": engine,
            "utterances": len(utterances),
            "durationSeconds": round(len(joined) / SR, 3),
            "lufs": lufs,
            "truePeakDb": peak,
            "normalizeGainDb": round(gain_db, 2),
            "postprocess": bool(job.get("postprocess", False)),
        }
        print(json.dumps(summary))
    except Exception as exc:  # noqa: BLE001
        print(f"tts error: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

