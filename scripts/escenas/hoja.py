"""Arma una hoja de contacto en cuadricula a partir de imagenes."""
import sys
from pathlib import Path
from PIL import Image


def main():
    out = Path(sys.argv[1])
    cols = int(sys.argv[2])
    files = [Path(p) for p in sys.argv[3:]]
    thumbs = [Image.open(f).convert("RGB").resize((270, 480)) for f in files]
    rows = (len(thumbs) + cols - 1) // cols
    sheet = Image.new("RGB", (270 * cols, 480 * rows), (8, 8, 10))
    for i, thumb in enumerate(thumbs):
        sheet.paste(thumb, ((i % cols) * 270, (i // cols) * 480))
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, quality=86)
    print(f"hoja {out} {sheet.size[0]}x{sheet.size[1]}")


if __name__ == "__main__":
    main()
