"""Genera por sintesis propia los efectos y la firma sonora de marca (WAV 44.1 kHz, -1 dBFS)."""

import argparse
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
PEAK_TARGET = 10 ** (-1.0 / 20.0)


def timeline(seconds: float) -> np.ndarray:
    return np.arange(int(round(seconds * SR))) / SR


def normalize(x: np.ndarray) -> np.ndarray:
    peak = float(np.max(np.abs(x))) if len(x) else 0.0
    return x / peak * PEAK_TARGET if peak > 0 else x


def write_wav(path: Path, x: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), np.clip(normalize(x), -1.0, 1.0), SR, subtype="PCM_16")


def svf_bandpass(x: np.ndarray, cutoff: np.ndarray, q: float) -> np.ndarray:
    low = band = 0.0
    out = np.empty_like(x)
    q1 = 1.0 / q
    for i in range(len(x)):
        f = 2.0 * np.sin(np.pi * min(cutoff[i], SR / 6.0) / SR)
        high = x[i] - low - q1 * band
        band += f * high
        low += f * band
        out[i] = band
    return out


def whoosh(seed: int) -> np.ndarray:
    t = timeline(0.45)
    u = t / t[-1]
    rng = np.random.default_rng(seed)
    noise = rng.standard_normal(len(t))
    cutoff = 320.0 + 2500.0 * np.sin(np.pi * np.clip(u, 0, 1)) ** 1.4
    x = svf_bandpass(noise, cutoff, 1.4)
    env = np.where(u < 0.4, (u / 0.4) ** 2, np.exp(-9.0 * (u - 0.4)))
    env *= np.clip((1.0 - u) / 0.08, 0, 1)
    return normalize(x * env)


def golpe_grave(seed: int) -> np.ndarray:
    t = timeline(1.3)
    u = t / t[-1]
    rng = np.random.default_rng(seed)
    f = 42.0 + 46.0 * np.exp(-t / 0.16)
    phase = 2 * np.pi * np.cumsum(f) / SR
    sub = np.sin(phase) * np.exp(-t / 0.42) * np.clip(t / 0.006, 0, 1)
    knock = np.sin(2 * np.pi * 64.0 * t) * np.exp(-t / 0.07) * 0.5
    burst = svf_bandpass(rng.standard_normal(len(t)), np.full(len(t), 1800.0), 0.8)
    burst = burst * np.exp(-t / 0.025) * 0.35
    glitch = np.zeros_like(t)
    gate = ((t > 0.04) & (t < 0.30)).astype(float)
    stutter = (np.floor(t * 44.0) % 2).astype(float)
    square = np.sign(np.sin(2 * np.pi * 185.0 * t))
    crushed = np.round(square * 3.0) / 3.0
    glitch = crushed * gate * stutter * 0.28
    x = np.tanh((sub + knock + burst + glitch) * 1.4)
    x *= np.clip((1.0 - u) / 0.1, 0, 1)
    return normalize(x)


def blip(freq: float, seed: int) -> np.ndarray:
    t = timeline(0.16)
    rng = np.random.default_rng(seed)
    tone = np.sin(2 * np.pi * freq * t) * np.exp(-t / 0.045)
    tone += 0.45 * np.sin(2 * np.pi * freq * 1.5 * np.maximum(0.0, t - 0.055)) * np.exp(-np.maximum(0.0, t - 0.055) / 0.04) * (t >= 0.055)
    click = rng.standard_normal(len(t)) * np.exp(-t / 0.002) * 0.25
    return normalize((tone * 0.7 + click) * np.clip(t / 0.004, 0, 1))


def barrido_escaneo(seed: int) -> np.ndarray:
    t = timeline(1.4)
    u = t / t[-1]
    rng = np.random.default_rng(seed)
    freq = 480.0 + 1250.0 * u ** 1.3
    phase = 2 * np.pi * np.cumsum(freq) / SR
    trem = 0.62 + 0.38 * np.sin(2 * np.pi * 13.0 * t)
    sweep = np.sin(phase) * trem * 0.55
    air = svf_bandpass(rng.standard_normal(len(t)), freq * 0.9, 2.2) * 0.4
    ticks = np.zeros_like(t)
    for i in range(6):
        start = 0.18 + i * 0.2
        local = np.maximum(0.0, t - start)
        ticks += np.sin(2 * np.pi * 2400.0 * local) * np.exp(-local / 0.006) * (t >= start) * (0.16 * (1.0 - i / 8.0))
    env = np.sin(np.pi * np.clip(u, 0, 1)) ** 0.7
    return normalize((sweep + air + ticks) * env)


def tecleo(seed: int) -> np.ndarray:
    t = timeline(0.32)
    rng = np.random.default_rng(seed)
    out = np.zeros_like(t)
    for start in (0.0, 0.052, 0.098, 0.163, 0.221):
        local = np.maximum(0.0, t - start)
        active = (t >= start).astype(float)
        cut = 2400.0 + rng.uniform(-350.0, 350.0)
        click = svf_bandpass(rng.standard_normal(len(t)), np.full(len(t), cut), 1.6)
        click *= np.exp(-local / 0.0065) * active
        body = np.sin(2 * np.pi * 860.0 * local) * np.exp(-local / 0.005) * active * 0.5
        out += click + body
    return normalize(out)


def firma(seed: int) -> np.ndarray:
    t = timeline(1.5)
    u = t / t[-1]
    out = np.zeros_like(t)
    for start, freq, amp in ((0.0, 440.0, 0.5), (0.26, 659.25, 0.55), (0.52, 880.0, 0.6)):
        local = np.maximum(0.0, t - start)
        active = (t >= start).astype(float)
        env = np.exp(-local / 0.32) * np.clip(local / 0.008, 0, 1) * active
        bell = np.sin(2 * np.pi * freq * local) + 0.28 * np.sin(4 * np.pi * freq * local) + 0.1 * np.sin(6 * np.pi * freq * local)
        out += bell * env * amp
    pad = np.sin(2 * np.pi * 110.0 * t) * 0.16 * np.clip(t / 0.1, 0, 1) * np.exp(-t / 0.9)
    rng = np.random.default_rng(seed)
    shimmer = svf_bandpass(rng.standard_normal(len(t)), np.full(len(t), 5200.0), 1.2)
    shimmer *= (np.sin(np.pi * np.clip(u, 0, 1)) ** 1.5) * 0.1
    x = (out + pad + shimmer) * np.clip((1.0 - u) / 0.12, 0, 1)
    x *= np.clip(t / 0.006, 0, 1)
    return normalize(x)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sfx-dir", required=True)
    parser.add_argument("--firma-dir", required=True)
    args = parser.parse_args()
    sfx_dir = Path(args.sfx_dir)
    firma_dir = Path(args.firma_dir)
    targets = {
        sfx_dir / "whoosh.wav": whoosh(11),
        sfx_dir / "golpe_grave.wav": golpe_grave(12),
        sfx_dir / "blip_1.wav": blip(1046.5, 13),
        sfx_dir / "blip_2.wav": blip(1318.5, 14),
        sfx_dir / "blip_3.wav": blip(1568.0, 15),
        sfx_dir / "barrido_escaneo.wav": barrido_escaneo(16),
        sfx_dir / "tecleo.wav": tecleo(17),
        firma_dir / "firma.wav": firma(18),
    }
    for path, data in targets.items():
        write_wav(path, data)
        print(f"ok {path.name} ({len(data) / SR:.2f} s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
