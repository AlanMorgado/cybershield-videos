"""Genera un grano de pelicula propio (ruido fino 64x64) y lo escribe como data URI en remotion/grain.ts."""
import base64
import io
import random
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SIZE = 64


def main():
    random.seed(20261223)
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    for y in range(SIZE):
        for x in range(SIZE):
            v = int(max(0, min(255, random.gauss(128, 26))))
            px[x, y] = (v, v, v)
    out_png = ROOT / "assets" / "grano.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_png, optimize=True)
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    ts = ROOT / "remotion" / "grain.ts"
    ts.write_text(
        "// Grano fino generado por codigo (scripts/cinema/grano.py); propio, sin licencias de terceros.\n"
        f"export const GRAIN_URI = 'data:image/png;base64,{b64}';\n",
        encoding="utf-8",
    )
    print(f"grano {out_png.stat().st_size} bytes, data uri {len(b64)} chars")


if __name__ == "__main__":
    main()
