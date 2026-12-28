"""Mezcla voz + musica (ducking suave) + efectos. Escribe un WAV float 44.1 kHz sin normalizar."""

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
HOP = 441
FRAME = 882


def to_db(x: float) -> float:
    return 20.0 * np.log10(max(float(x), 1e-10))


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x)) + 1e-20))


def read_stereo(path: str) -> np.ndarray:
    data, sr = sf.read(path, always_2d=True)
    if sr != SR:
        raise ValueError(f"{Path(path).name}: se esperaba {SR} Hz y llego {sr} Hz")
    data = data.astype(np.float64)
    if data.shape[1] == 1:
        return np.repeat(data, 2, axis=1)
    return data[:, :2]


def build_music(music: np.ndarray, needed: int, start: int, n: int, active: np.ndarray, n_frames: int, g_speak: float, g_pause: float) -> np.ndarray:
    if len(music) < needed:
        fade = int(0.8 * SR)
        pieces = [music]
        total = len(music)
        while total < needed:
            prev = pieces[-1].copy()
            prev[-fade:] *= np.linspace(1.0, 0.0, fade)[:, None]
            pieces[-1] = prev
            piece = music.copy()
            piece[:fade] *= np.linspace(0.0, 1.0, fade)[:, None]
            pieces.append(piece)
            total += len(piece) - fade
        music = np.concatenate(pieces, axis=0)
    region = music[:needed].copy()
    dt = HOP / SR
    attack, release = 0.12, 0.35
    env_db = np.empty(n_frames)
    current = g_pause
    for i in range(n_frames):
        target = g_speak if active[i] else g_pause
        tau = attack if target < current else release
        current = target + (current - target) * np.exp(-dt / tau)
        env_db[i] = current
    frame_times = (np.arange(n_frames) + 0.5) * HOP
    env_db = np.interp(np.arange(start, start + needed), frame_times, env_db)
    return region * (10.0 ** (env_db / 20.0))[:, None]


def main() -> int:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    duration = float(job["duration"])
    n = int(round(duration * SR))

    voice_src = read_stereo(job["voice"])
    voice_mono = np.zeros(n)
    copy = min(n, len(voice_src))
    voice_mono[:copy] = voice_src[:copy].mean(axis=1)
    voice_st = np.stack([voice_mono, voice_mono], axis=1)

    n_frames = max(1, int(np.ceil(n / HOP)))
    frame_db = np.full(n_frames, -120.0)
    for i in range(n_frames):
        seg = voice_mono[i * HOP : i * HOP + FRAME]
        if len(seg):
            frame_db[i] = to_db(rms(seg))
    threshold = max(float(frame_db.max()) - 30.0, -55.0)
    active = frame_db > threshold
    sample_mask = np.repeat(active, HOP)[:n]
    if sample_mask.any():
        active_rms_db = to_db(rms(voice_mono[: len(sample_mask)][sample_mask]))
    else:
        active_rms_db = to_db(rms(voice_mono))

    start = int(round(float(job["musicStart"]) * SR))
    end = int(round(min(float(job["musicEnd"]), duration) * SR))
    needed = max(0, min(end, n) - start)
    premix = voice_st.copy()

    music_stats = {"musicSeconds": round(needed / SR, 2)}
    if needed > 0 and job.get("music"):
        music = read_stereo(job["music"])
        threshold_idx = np.argmax(np.max(np.abs(music), axis=1) > (float(np.max(np.abs(music))) or 1.0) * 10 ** (-50.0 / 20.0))
        music = music[threshold_idx:]
        music_rms_db = to_db(rms(music[:needed]))
        g_speak = active_rms_db + float(job["musicGainDb"]) - music_rms_db
        g_pause = active_rms_db + float(job["musicPauseGainDb"]) - music_rms_db
        region = build_music(music, needed, start, n, active, n_frames, g_speak, g_pause)
        fade_in = min(int(round(float(job["musicFadeIn"]) * SR)), len(region))
        if fade_in > 0:
            region[:fade_in] *= np.linspace(0.0, 1.0, fade_in)[:, None]
        fade_out = min(int(round(float(job["musicFadeOut"]) * SR)), len(region))
        if fade_out > 0:
            region[-fade_out:] *= np.linspace(1.0, 0.0, fade_out)[:, None]
        premix[start : start + needed] += region
        music_stats.update(
            {
                "musicRmsDb": round(music_rms_db, 2),
                "musicGainSpeakDb": round(g_speak, 2),
                "musicGainPauseDb": round(g_pause, 2),
            }
        )

    cue_count = 0
    for cue in job.get("cues", []):
        sfx = read_stereo(cue["file"]).mean(axis=1)
        at = int(round(float(cue["at"]) * SR))
        if at >= n:
            continue
        if at < 0:
            sfx = sfx[-at:]
            at = 0
        gain = 10.0 ** ((active_rms_db + float(job["sfxGainDb"]) - to_db(rms(sfx))) / 20.0)
        stop = min(n, at + len(sfx))
        segment = sfx[: stop - at] * gain
        premix[at:stop, 0] += segment
        premix[at:stop, 1] += segment
        cue_count += 1

    sf.write(job["out"], premix.astype(np.float32), SR, subtype="FLOAT")
    stats = {
        "voiceActiveRmsDb": round(active_rms_db, 2),
        "premixPeakDb": round(to_db(float(np.max(np.abs(premix)))), 2),
        "cues": cue_count,
        **music_stats,
    }
    print(json.dumps(stats))
    return 0


if __name__ == "__main__":
    sys.exit(main())
