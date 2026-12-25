#!/usr/bin/env python3
"""Build a simple contact sheet from PNG/JPG frames (Pillow).

Usage:
  python make-contact-sheet.py --out sheet.png --cols 2 --thumb-width 540 \
    --labels "steps-early,steps-late,compare-early,compare-late" a.png b.png c.png d.png

No network, no product imports. Labels are optional and may contain Chinese.
"""
from __future__ import annotations

import argparse
import os
from PIL import Image, ImageDraw, ImageFont


def load_font(size: int):
    for path in (
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/msyhbd.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if os.path.isfile(path):
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    return ImageFont.load_default()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("inputs", nargs="+")
    ap.add_argument("--out", required=True)
    ap.add_argument("--cols", type=int, default=2)
    ap.add_argument("--thumb-width", type=int, default=540)
    ap.add_argument("--labels", default="")
    ap.add_argument("--gap", type=int, default=16)
    ap.add_argument("--label-height", type=int, default=44)
    ap.add_argument("--bg", default="#111418")
    args = ap.parse_args()

    labels = [item.strip() for item in args.labels.split(",")] if args.labels else []
    thumbs = []
    for index, file in enumerate(args.inputs):
        image = Image.open(file).convert("RGB")
        ratio = args.thumb_width / image.width
        image = image.resize((args.thumb_width, max(1, round(image.height * ratio))), Image.LANCZOS)
        thumbs.append((image, labels[index] if index < len(labels) else os.path.basename(file)))
    if not thumbs:
        raise SystemExit("no inputs")

    cols = max(1, min(args.cols, len(thumbs)))
    rows = (len(thumbs) + cols - 1) // cols
    cell_w = max(image.width for image, _ in thumbs)
    cell_h = max(image.height for image, _ in thumbs)
    font = load_font(22)
    label_h = args.label_height if labels else 0
    width = args.gap + cols * (cell_w + args.gap)
    height = args.gap + rows * (cell_h + label_h + args.gap)
    sheet = Image.new("RGB", (width, height), args.bg)
    draw = ImageDraw.Draw(sheet)
    for index, (image, label) in enumerate(thumbs):
        row, col = divmod(index, cols)
        x = args.gap + col * (cell_w + args.gap)
        y = args.gap + row * (cell_h + label_h + args.gap)
        sheet.paste(image, (x, y))
        if labels:
            draw.text((x + 4, y + cell_h + 8), label, fill="#E5E7EB", font=font)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    sheet.save(args.out, "PNG", optimize=True)
    print(f"contact-sheet {args.out} {width}x{height} cells={len(thumbs)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
