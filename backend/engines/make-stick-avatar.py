#!/usr/bin/env python3
"""Render the built-in stick-figure host (小火) avatar used by the 2D lip-sync engine.

The geometry is shared with backend/engines/stick_illustration.py so the host and the
hand-drawn illustrations are always the same character.

Output: data/media/avatars/av_stick.png (720x960, transparent background).
Head centre is kept at (360, 372) with r=150 so avatar-engine.py can drive the
mouth at y=449 exactly like the human avatars.
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from PIL import Image

import stick_illustration as si

W, H = 720, 960
HEAD_CY = 372
R = 150
HEIGHT = 4.3 * R
FOOT_Y = HEAD_CY + 3.26 * R


def rounded_card(pen, box, radius, lw):
    x0, y0, x1, y1 = box
    pts = []
    corners = [
        (x1 - radius, y0 + radius, -90, 0),
        (x1 - radius, y1 - radius, 0, 90),
        (x0 + radius, y1 - radius, 90, 180),
        (x0 + radius, y0 + radius, 180, 270),
    ]
    for cx, cy, a0, a1 in corners:
        for i in range(9):
            a = math.radians(a0 + (a1 - a0) * i / 8)
            pts.append((cx + math.cos(a) * radius, cy + math.sin(a) * radius))
    pen.fill(pts, (255, 255, 255))
    pen.stroke(pts, lw, si.INK, closed=True, amp=0.8)


def main() -> None:
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "data", "media", "avatars", "av_stick.png",
    )
    img = Image.new("RGBA", (W * si.SS, H * si.SS), (255, 255, 255, 0))
    ctx = si.Ctx(img, W, H, 11, [])
    # paper card behind the figure so black ink stays readable on dark templates
    rounded_card(ctx.pen, (48, 52, 672, 936), 40, 3.2)
    si.draw_character(ctx, W / 2, FOOT_Y, HEIGHT, "stand", 1)
    avatar = img.convert("RGBA").resize((W, H), Image.LANCZOS)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    avatar.save(out, "PNG")
    bbox = avatar.getbbox()
    print(f"saved {out} {avatar.size} bbox={bbox} height={HEIGHT:.0f} r={R}")


if __name__ == "__main__":
    main()
