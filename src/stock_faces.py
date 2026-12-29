"""Detecta rostros en un clip con OpenCV (cascadas Haar incluidas en el paquete).

Uso: python src/stock_faces.py <video.mp4> [muestras]
Salida: {"ok": true, "faces": N, "samples": M}
"""
import json
import sys

import cv2


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "reason": "falta la ruta del video"}))
        return 1
    path = sys.argv[1]
    samples = int(sys.argv[2]) if len(sys.argv) > 2 else 5
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        print(json.dumps({"ok": False, "reason": "no se pudo abrir el video"}))
        return 1
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    cascades = []
    names = ("haarcascade_frontalface_default.xml", "haarcascade_frontalface_alt2.xml", "haarcascade_profileface.xml")
    for name in names:
        clf = cv2.CascadeClassifier(cv2.data.haarcascades + name)
        if not clf.empty():
            cascades.append(clf)
    faces = 0
    seen = 0
    for i in range(max(1, samples)):
        idx = int(total * (i + 0.5) / max(1, samples)) if total > 0 else i * 30
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, frame = cap.read()
        if not ok or frame is None:
            continue
        seen += 1
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        small = cv2.resize(gray, (0, 0), fx=0.5, fy=0.5)
        for clf in cascades:
            det = clf.detectMultiScale(small, scaleFactor=1.1, minNeighbors=5, minSize=(36, 36))
            faces += len(det)
    cap.release()
    print(json.dumps({"ok": True, "faces": faces, "samples": seen}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
