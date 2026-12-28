"""Analiza pistas de musica: duracion, energia y BPM estimado (numpy + soundfile)."""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

MAX_ANALYSIS_SECONDS = 120.0
TARGET_SR = 22050


def estimate_bpm(mono: np.ndarray, sr: int) -> float | None:
    step = max(1, int(round(sr / TARGET_SR)))
    x = mono[::step].astype(np.float64)
    sr2 = sr / step
    x = x[: int(sr2 * MAX_ANALYSIS_SECONDS)]
    hop, win = 512, 1024
    if len(x) < win * 4:
        return None
    frames = 1 + (len(x) - win) // hop
    idx = np.arange(win)[None, :] + hop * np.arange(frames)[:, None]
    spec = np.abs(np.fft.rfft(x[idx] * np.hanning(win), axis=1))
    flux = np.maximum(0.0, np.diff(spec, axis=0)).sum(axis=1)
    env = flux - flux.mean()
    if not np.any(env):
        return None
    ac = np.correlate(env, env, mode="full")[len(env) - 1 :]
    if ac[0] <= 0:
        return None
    ac = ac / ac[0]
    fps = sr2 / hop
    min_lag = max(1, int(np.floor(fps * 60.0 / 180.0)))
    max_lag = min(int(np.ceil(fps * 60.0 / 60.0)), len(ac) - 2)
    lags = np.arange(min_lag, max_lag + 1)
    bpm_of_lag = 60.0 * fps / lags
    prior = np.exp(-0.5 * (np.log2(bpm_of_lag / 110.0) / 0.9) ** 2)
    scores = ac[lags] * prior
    best = int(lags[int(np.argmax(scores))])
    y0, y1, y2 = ac[best - 1], ac[best], ac[best + 1]
    denom = y0 - 2 * y1 + y2
    delta = 0.5 * (y0 - y2) / denom if denom != 0 else 0.0
    lag = best + delta
    return float(60.0 * fps / lag) if lag > 0 else None


def analyze_file(path: Path) -> dict:
    data, sr = sf.read(str(path), always_2d=True)
    mono = data.mean(axis=1)
    duration = len(mono) / sr
    rms = float(np.sqrt(np.mean(mono.astype(np.float64) ** 2) + 1e-20))
    energy_db = 20.0 * np.log10(max(rms, 1e-10))
    bpm = estimate_bpm(mono, sr)
    return {
        "file": path.name,
        "durationSeconds": round(duration, 2),
        "energyDb": round(energy_db, 2),
        "bpm": round(bpm, 1) if bpm else None,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("files", nargs="+")
    args = parser.parse_args()
    results = []
    for item in args.files:
        path = Path(item)
        try:
            results.append(analyze_file(path))
        except Exception as exc:  # noqa: BLE001
            results.append({"file": path.name, "error": f"{type(exc).__name__}: {exc}"})
    print(json.dumps(results, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
