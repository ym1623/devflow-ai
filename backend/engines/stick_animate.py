#!/usr/bin/env python3
"""Animate the stick figure of an illustration into a loopable sprite strip.

Reads the ``.rig.json`` sidecar written by backend/engines/stick_illustration.py (anchor,
pose, facing, motion kind) and renders only the character on a transparent
canvas, so the video pipeline can overlay the moving figure on top of the
static white illustration.

Usage:
  python backend/engines/stick_animate.py --rig illu-1.png.rig.json --out-dir motion-1 --frames 36
"""

from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from PIL import Image

import stick_illustration as si


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--rig", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--frames", type=int, default=si.MOTION_FRAMES, help="drawings in the 3s loop; held on twos at 12fps")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()

    with open(args.rig, "r", encoding="utf-8") as fh:
        rig = json.load(fh)

    cx = float(rig["cx"])
    foot = float(rig["foot"])
    height = float(rig["height"])
    pose = rig.get("pose", "stand")
    facing = int(rig.get("facing", 1))
    motion = rig.get("motion") or si.MOTION_BY_POSE.get(pose, "idle")
    expression = rig.get("expression") or "blank"
    r = height / 4.3

    x0 = int(round(cx - 2.15 * r))
    x1 = int(round(cx + 2.15 * r))
    y0 = int(round(foot - 5.15 * r))
    y1 = int(round(foot + 0.25 * r))
    tw, th = x1 - x0, y1 - y0
    if tw < 8 or th < 8:
        raise SystemExit("rig bbox too small")

    os.makedirs(args.out_dir, exist_ok=True)
    for name in os.listdir(args.out_dir):
        if name.startswith("frame-") and name.endswith(".png"):
            os.remove(os.path.join(args.out_dir, name))

    for i in range(args.frames):
        # three pose cycles per 3s loop, one face cycle (blink + micro-expression)
        phase = (i / args.frames * 3.0) % 1.0
        face_phase = i / args.frames
        # draw on twos with a 3-drawing line boil, like a hand-inked cel
        boil = args.seed + (i % 3)
        img = Image.new("RGBA", (tw * si.SS, th * si.SS), (255, 255, 255, 0))
        ctx = si.Ctx(img, tw, th, boil, [])
        ctx.expression = expression
        si.draw_character(
            ctx,
            cx - x0,
            foot - y0,
            height,
            pose,
            facing,
            phase=phase,
            motion=motion,
            face_phase=face_phase,
        )
        frame = img.convert("RGBA").resize((tw, th), Image.LANCZOS)
        frame.save(os.path.join(args.out_dir, f"frame-{i + 1:05d}.png"), "PNG")

    meta = {"x": x0, "y": y0, "w": tw, "h": th, "frames": args.frames, "motion": motion, "pose": pose}
    with open(os.path.join(args.out_dir, "tile.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False)
    print(json.dumps({"ok": True, **meta}, ensure_ascii=False))


if __name__ == "__main__":
    main()
