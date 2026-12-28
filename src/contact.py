"""Hoja de contacto (6 fotogramas) y verificacion automatica de contraste."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SAFE = {"top": 220, "bottom": 450, "left": 120, "right": 140}
W, H = 1080, 1920


def extract_frame(ffmpeg: str, video: str, t: float, out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t:.3f}", "-i", video, "-frames:v", "1", "-q:v", "1", str(out)]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0 or not out.exists():
        raise RuntimeError(f"ffmpeg no pudo extraer el fotograma {t:.2f} s: {res.stderr.strip()[:200]}")


def linear_lum(arr: np.ndarray) -> np.ndarray:
    c = arr.astype(np.float64) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]


def region_ratio(lum: np.ndarray, box: tuple[int, int, int, int]) -> float | None:
    x0, y0, x1, y1 = box
    patch = lum[y0:y1, x0:x1]
    if patch.size == 0:
        return None
    vals = np.sort(patch.ravel())
    text = float(vals[int(len(vals) * 0.98):].mean())
    bg = float(np.median(vals))
    if text < 0.12:
        return None  # region sin texto visible en este fotograma
    return (text + 0.05) / (bg + 0.05)


def cover(img: Image.Image, w: int, h: int) -> Image.Image:
    sw, sh = img.size
    scale = max(w / sw, h / sh)
    nw, nh = int(round(sw * scale)), int(round(sh * scale))
    resized = img.resize((nw, nh), Image.LANCZOS)
    left = (nw - w) // 2
    top = (nh - h) // 2
    return resized.crop((left, top, left + w, top + h))


def build_sheet(frames: list[tuple[float, str, Path]], out: Path, cw: int, ch: int, quality: int) -> None:
    cols = 3
    rows = (len(frames) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cw, rows * ch), (0, 8, 13))
    draw = ImageDraw.Draw(sheet)
    for i, (t, label, path) in enumerate(frames):
        img = cover(Image.open(path).convert("RGB"), cw, ch)
        x = (i % cols) * cw
        y = (i // cols) * ch
        sheet.paste(img, (x, y))
        tag = f"{label} · {t:.1f}s"
        draw.rectangle([x, y + ch - 30, x + cw, y + ch], fill=(0, 8, 13))
        draw.text((x + 10, y + ch - 24), tag, fill=(0, 232, 232))
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, "JPEG", quality=quality, optimize=True)


def main() -> None:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    video = job["video"]
    ffmpeg = job["ffmpeg"]
    frames_dir = Path(job["frames_dir"])
    cells = job["cells"]
    contrast_cfg = job.get("contrast", {})
    min_ratio = float(contrast_cfg.get("min_ratio", 4.5))
    samples = contrast_cfg.get("samples", [3, 10, 18, 25])
    closing_start = job.get("closingStart")
    duration = float(job.get("durationSeconds") or 30)

    frames: list[tuple[float, str, Path]] = []
    for i, cell in enumerate(cells):
        t = float(cell["time"])
        path = frames_dir / f"cell_{i}.png"
        extract_frame(ffmpeg, video, t, path)
        frames.append((t, cell.get("label", "fotograma"), path))

    sheet_out = Path(job["sheet"])
    build_sheet(frames, sheet_out, int(job.get("cellWidth", 360)), int(job.get("cellHeight", 640)), int(job.get("quality", 82)))

    # Motor de escenas: el texto en pantalla vive en la banda superior de la zona segura
    # y los subtitulos en la banda inferior.
    main_box = (SAFE["left"], SAFE["top"], W - SAFE["right"], SAFE["top"] + 340)
    subs_box = (SAFE["left"], 1290, W - SAFE["right"], H - SAFE["bottom"])
    rows = []
    for t in samples:
        tt = float(t)
        if closing_start is not None and tt >= float(closing_start) - 0.4:
            continue
        if tt >= duration - 0.4:
            continue
        path = frames_dir / f"contrast_{tt:.1f}.png"
        extract_frame(ffmpeg, video, tt, path)
        lum = linear_lum(np.asarray(Image.open(path).convert("RGB")))
        main = region_ratio(lum, main_box)
        subs = region_ratio(lum, subs_box)
        rows.append(
            {
                "t": tt,
                "main": round(main, 2) if main is not None else None,
                "subs": round(subs, 2) if subs is not None else None,
            }
        )

    ratios = [v for r in rows for v in (r["main"], r["subs"]) if v is not None] or [0.0]
    result = {
        "sheet": str(sheet_out),
        "contrast": {
            "passed": min(ratios) >= min_ratio,
            "minRatio": min(ratios),
            "threshold": min_ratio,
            "frames": rows,
        },
    }
    print(json.dumps(result))


if __name__ == "__main__":
    main()
