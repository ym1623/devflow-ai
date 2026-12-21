#!/usr/bin/env python3
"""Local procedural stick-figure illustration engine.

Draws "小火" — the stick-figure host of VoiceStage — in front of low-tech
props so a spoken-video script can get hand-drawn explainer illustrations.

Everything is drawn with Pillow: pure white background, wobbly black ink,
a royal-blue baseball cap with a propeller, and a few handwritten Chinese
annotations in red / orange / blue.

The character geometry is fixed (see character-sheet.md) so every scene keeps
the same silhouette, proportions, colours and line style.

Usage:
  python backend/engines/stick_illustration.py --spec spec.json
  python backend/engines/stick_illustration.py --scene pit --out a.png --labels "坑,绕开"
  python backend/engines/stick_illustration.py --sheet out.png      # QA contact sheet
  python backend/engines/stick_illustration.py --check              # self-check JSON
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import re
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

SS = 2  # supersampling factor for smooth hand-drawn lines

# 36 drawings held on twos at 12fps = one 3 second loop (shared with stick_animate.py)
MOTION_FRAMES = 36

INK = (28, 28, 28)
CAP = (42, 86, 160)
RED = (214, 74, 52)
ORANGE = (230, 140, 46)
BLUE = (58, 116, 184)
WHITE = (255, 255, 255)

# Handwritten-looking CJK first, then clean CJK fallbacks. Ordered per OS and
# kept identical in spirit to backend/src/fonts.ts so Windows dev machines and
# the Linux Docker image both render Chinese annotations instead of tofu.
FONTS = [
    os.environ.get("VOICESTAGE_FONT", ""),
    os.environ.get("DEVFLOW_FONT", ""),
    "C:/Windows/Fonts/simkai.ttf",
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/simhei.ttf",
    "/System/Library/Fonts/Supplemental/Songti.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/Library/Fonts/Arial Unicode.ttf",
    "/usr/share/fonts/truetype/arphic/ukai.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
    "/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf",
]

_FONT_CACHE: dict[int, ImageFont.FreeTypeFont] = {}
_FONT_PATH: str | None = None


def resolve_font_path() -> str | None:
    """First readable font file from FONTS (empty env entries are ignored)."""
    for path in FONTS:
        if path and os.path.isfile(path):
            return path
    return None


def font(size: int):
    global _FONT_PATH
    key = max(8, int(size))
    if key not in _FONT_CACHE:
        chosen = None
        path = resolve_font_path()
        if path:
            try:
                chosen = ImageFont.truetype(path, key)
                _FONT_PATH = path
            except OSError:
                chosen = None
        _FONT_CACHE[key] = chosen or ImageFont.load_default()
    return _FONT_CACHE[key]


def bezier(p0, p1, p2, n=28):
    out = []
    for i in range(n + 1):
        t = i / n
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]
        out.append((x, y))
    return out


def linespace(n):
    return [i / n for i in range(n + 1)]


class Pen:
    """Hand-drawn ink pen working in final-resolution coordinates."""

    def __init__(self, img: Image.Image, seed: int):
        self.img = img
        self.draw = ImageDraw.Draw(img)
        self.rng = random.Random(seed)
        self.s = SS

    # -- primitives ---------------------------------------------------------
    def _scale(self, pts):
        return [(x * self.s, y * self.s) for x, y in pts]

    def _wobble(self, pts, amp):
        """Resample a polyline with a smooth perpendicular wave."""
        phase = self.rng.uniform(0, math.tau)
        freq = self.rng.uniform(0.55, 1.05)
        out = []
        cursor = 0.0
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            dx, dy = b[0] - a[0], b[1] - a[1]
            seg = math.hypot(dx, dy)
            if seg < 0.001:
                continue
            nx, ny = -dy / seg, dx / seg
            steps = max(1, int(seg / 8))
            for k in range(steps):
                t = k / steps
                x, y = a[0] + dx * t, a[1] + dy * t
                d = cursor + seg * t
                off = amp * (
                    0.62 * math.sin(d * 0.045 * freq + phase)
                    + 0.38 * math.sin(d * 0.0125 + phase * 1.7)
                )
                out.append((x + nx * off, y + ny * off))
            cursor += seg
        out.append(pts[-1])
        return out

    def stroke(self, pts, width, color=INK, closed=False, amp=1.15):
        if len(pts) < 2:
            return
        if closed:
            pts = list(pts) + [pts[0]]
        pts = self._wobble(pts, amp)
        sp = self._scale(pts)
        w = max(1, int(round(width * self.s)))
        self.draw.line(sp, fill=color, width=w, joint="curve")
        r = w / 2
        for p in (sp[0], sp[-1]):
            self.draw.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=color)

    def fill(self, pts, color):
        self.draw.polygon(self._scale(pts), fill=color)

    def circle(self, c, r, width, color=INK, fill=None, amp=1.0, squash=1.0):
        pts = []
        phase = self.rng.uniform(0, math.tau)
        for i in range(56):
            a = math.tau * i / 56
            rr = r * (1 + 0.006 * math.sin(3 * a + phase) + 0.004 * math.sin(7 * a))
            pts.append((c[0] + math.cos(a) * rr, c[1] + math.sin(a) * rr * squash))
        if fill:
            self.fill(pts, fill)
        self.stroke(pts, width, color, closed=True, amp=amp * 0.7)
        return pts

    def dot(self, p, r, color=INK):
        self.draw.ellipse(
            [(p[0] - r) * self.s, (p[1] - r) * self.s, (p[0] + r) * self.s, (p[1] + r) * self.s],
            fill=color,
        )

    def ellipse(self, c, rx, ry, width, color=INK, fill=None, rot=0.0):
        pts = []
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        for i in range(40):
            a = math.tau * i / 40
            x, y = math.cos(a) * rx, math.sin(a) * ry
            pts.append((c[0] + x * ca - y * sa, c[1] + x * sa + y * ca))
        if fill:
            self.fill(pts, fill)
        self.stroke(pts, width, color, closed=True, amp=0.55)
        return pts

    def box(self, x, y, w, h, lw, fill=None, color=INK):
        pts = [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
        if fill:
            self.fill(pts, fill)
        self.stroke(pts, lw, color, closed=True, amp=1.0)
        return pts

    def line(self, pts, width, color=INK, amp=1.1):
        self.stroke(pts, width, color, amp=amp)

    def arrow(self, p0, p1, color, width, bend=0.0):
        (x0, y0), (x1, y1) = p0, p1
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        dx, dy = x1 - x0, y1 - y0
        L = math.hypot(dx, dy) or 1
        nx, ny = -dy / L, dx / L
        ctrl = (mx + nx * bend * L, my + ny * bend * L)
        pts = bezier(p0, ctrl, p1, 30)
        self.stroke(pts, width, color, amp=0.5)
        ang = math.atan2(pts[-1][1] - pts[-3][1], pts[-1][0] - pts[-3][0])
        size = width * 4.6
        for sign in (-1, 1):
            a = ang + math.pi + sign * math.radians(26)
            self.stroke(
                [(x1, y1), (x1 + math.cos(a) * size, y1 + math.sin(a) * size)],
                width,
                color,
                amp=0.3,
            )

    def dashed(self, p0, p1, color, width, dash=16.0, gap=12.0):
        (x0, y0), (x1, y1) = p0, p1
        L = math.hypot(x1 - x0, y1 - y0)
        if L < 1:
            return
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        pos = 0.0
        while pos < L:
            end = min(L, pos + dash)
            self.stroke([(x0 + ux * pos, y0 + uy * pos), (x0 + ux * end, y0 + uy * end)], width, color, amp=0.4)
            pos = end + gap

    def text(self, s, x, y, color, size, rot=0.0):
        f = font(int(size * self.s))
        tile_pad = int(size * self.s * 0.7)
        bbox = f.getbbox(s)
        tw = max(1, bbox[2] - bbox[0])
        th = max(1, bbox[3] - bbox[1])
        tile = Image.new("RGBA", (tw + tile_pad * 2, th + tile_pad * 2), (0, 0, 0, 0))
        td = ImageDraw.Draw(tile)
        td.text((tile_pad - bbox[0], tile_pad - bbox[1]), s, font=f, fill=color + (255,))
        if abs(rot) > 0.01:
            tile = tile.rotate(rot, expand=True, resample=Image.BICUBIC)
        px = int(x * self.s - tile.width / 2)
        py = int(y * self.s - tile.height / 2)
        px = max(0, min(px, self.img.width - tile.width))
        py = max(0, min(py, self.img.height - tile.height))
        self.img.alpha_composite(tile, (px, py))

    def pencil(self, pts, width, color=(120, 120, 120), amp=1.4, alpha=90):
        """Light second pass used for a few large props (kept subtle)."""
        if len(pts) < 2:
            return
        sp = self._scale(self._wobble(pts, amp))
        overlay = Image.new("RGBA", self.img.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(overlay)
        od.line(sp, fill=color + (alpha,), width=max(1, int(width * self.s * 0.7)), joint="curve")
        self.img.alpha_composite(overlay)


# ---------------------------------------------------------------------------
# character
# ---------------------------------------------------------------------------

POSES = {
    "stand": dict(lean=0, arm_l=(64, 70), arm_r=(116, 110), leg_l=(74, 82), leg_r=(106, 98)),
    "walk": dict(lean=6, arm_l=(38, 58), arm_r=(130, 148), leg_l=(56, 84), leg_r=(114, 98)),
    "walk2": dict(lean=6, arm_l=(136, 152), arm_r=(44, 62), leg_l=(112, 96), leg_r=(58, 86)),
    "run": dict(lean=13, arm_l=(16, 36), arm_r=(150, 168), leg_l=(34, 66), leg_r=(126, 104)),
    "point": dict(lean=2, arm_l=(8, 2), arm_r=(100, 96), leg_l=(72, 80), leg_r=(108, 98)),
    "reach": dict(lean=-3, arm_l=(-18, -38), arm_r=(96, 92), leg_l=(74, 82), leg_r=(106, 98)),
    "push": dict(lean=13, arm_l=(26, 6), arm_r=(36, 16), leg_l=(76, 84), leg_r=(114, 106)),
    "pull": dict(lean=-15, arm_l=(16, 0), arm_r=(24, 8), leg_l=(68, 82), leg_r=(114, 102)),
    "carry": dict(lean=2, arm_l=(46, 18), arm_r=(58, 30), leg_l=(72, 80), leg_r=(108, 98)),
    "hold": dict(lean=0, arm_l=(46, 16), arm_r=(54, 24), leg_l=(74, 82), leg_r=(106, 98)),
    "climb": dict(lean=10, arm_l=(-28, -48), arm_r=(22, 12), leg_l=(28, 54), leg_r=(96, 100)),
    "sit": dict(lean=0, arm_l=(60, 32), arm_r=(72, 42), leg_l=(2, 88), leg_r=(-2, 92)),
    "shrug": dict(lean=0, arm_l=(32, 64), arm_r=(148, 116), leg_l=(74, 82), leg_r=(106, 98)),
    "fall": dict(lean=8, arm_l=(-18, -38), arm_r=(198, 218), leg_l=(48, 28), leg_r=(132, 152)),
    "kneel": dict(lean=6, arm_l=(40, 20), arm_r=(120, 100), leg_l=(8, 88), leg_r=(150, 96)),
    "hold_up": dict(lean=0, arm_l=(-12, -32), arm_r=(-6, -26), leg_l=(74, 82), leg_r=(106, 98)),
}


MOTION_BY_POSE = {
    "walk": "walk",
    "walk2": "walk",
    "run": "walk",
    "carry": "walk",
    "climb": "climb",
    "push": "push",
    "pull": "push",
    "point": "point",
    "reach": "reach",
    "hold": "idle",
    "stand": "idle",
    "sit": "idle",
    "shrug": "idle",
    "fall": "idle",
    "kneel": "idle",
    "hold_up": "idle",
    "point": "point",
}

# scenes where a prop is attached to a hand: animate them gently so the prop stays put
HAND_PROP_SCENES = {"bridge", "gear", "magnet", "magnifier", "mail", "scale", "stack", "loop"}


def motion_pose(name, phase, motion=None):
    """Perturb a static pose into a loopable cycle matching the action."""
    base = POSES.get(name, POSES["walk"])
    p = {key: (tuple(value) if isinstance(value, tuple) else value) for key, value in base.items()}
    kind = motion or MOTION_BY_POSE.get(name, "idle")
    wave = math.sin(phase * math.tau)
    if kind == "walk":
        swing = 15 * wave
        p["leg_l"] = (p["leg_l"][0] - swing, p["leg_l"][1] - swing * 0.45)
        p["leg_r"] = (p["leg_r"][0] + swing, p["leg_r"][1] + swing * 0.45)
        p["arm_l"] = (p["arm_l"][0] + swing * 0.85, p["arm_l"][1] + swing * 0.5)
        p["arm_r"] = (p["arm_r"][0] - swing * 0.85, p["arm_r"][1] - swing * 0.5)
    elif kind == "climb":
        s = 9 * wave
        p["arm_l"] = (p["arm_l"][0] - s, p["arm_l"][1] - s)
        p["arm_r"] = (p["arm_r"][0] + s, p["arm_r"][1] + s)
        p["leg_l"] = (p["leg_l"][0] - s * 0.8, p["leg_l"][1] + s * 0.4)
        p["leg_r"] = (p["leg_r"][0] + s * 0.8, p["leg_r"][1] - s * 0.4)
        p["lean"] += 1.8 * math.sin(phase * math.tau * 2)
    elif kind == "push":
        s = 4.5 * wave
        p["lean"] += 2.6 * wave
        p["arm_l"] = (p["arm_l"][0] - s, p["arm_l"][1] - s * 0.7)
        p["arm_r"] = (p["arm_r"][0] - s, p["arm_r"][1] - s * 0.7)
        p["leg_l"] = (p["leg_l"][0] + s * 0.4, p["leg_l"][1])
        p["leg_r"] = (p["leg_r"][0] - s * 0.4, p["leg_r"][1])
    elif kind == "point":
        p["arm_l"] = (p["arm_l"][0] - 6.0 * wave, p["arm_l"][1] - 9.0 * wave)
        p["lean"] += 1.0 * wave
    elif kind == "reach":
        p["arm_l"] = (p["arm_l"][0] - 7.0 * wave, p["arm_l"][1] - 10.0 * wave)
        p["lean"] += 0.8 * wave
    else:
        p["lean"] += 0.7 * wave
        p["arm_l"] = (p["arm_l"][0] + 1.5 * wave, p["arm_l"][1] + 1.1 * wave)
        p["arm_r"] = (p["arm_r"][0] - 1.5 * wave, p["arm_r"][1] - 1.1 * wave)
    return p


EXPRESSIONS = ["blank", "smile", "happy", "laugh", "surprised", "confused", "focused", "worried"]

# eyes: none | open | wide | happy | squint
# brow: none | soft | raised | down | sad | one
# mouth: none | smile | grin | laugh | oh | flat | wavy | frown
FACE_SPECS = {
    "blank": dict(eyes="none", brow="none", mouth="none", blush=0.0),
    "smile": dict(eyes="open", brow="soft", mouth="smile", blush=0.0),
    "happy": dict(eyes="happy", brow="soft", mouth="grin", blush=0.55),
    "laugh": dict(eyes="squint", brow="soft", mouth="laugh", blush=0.85),
    "surprised": dict(eyes="wide", brow="raised", mouth="oh", blush=0.0),
    "confused": dict(eyes="open", brow="one", mouth="wavy", blush=0.0),
    "focused": dict(eyes="open", brow="down", mouth="flat", blush=0.0),
    "worried": dict(eyes="open", brow="sad", mouth="frown", blush=0.0),
}


def face_state(expression, t):
    """Per-drawing face state: micro-expression, blink, laugh envelope, hands to mouth."""
    spec = dict(FACE_SPECS.get(expression, FACE_SPECS["blank"]))
    spec["micro"] = math.sin(t * math.tau * 2)
    spec["laugh"] = 0.0
    spec["cover"] = 0.0
    # one blink per loop (~2.2s into a 3s loop)
    spec["blink"] = 1.0 if 0.72 <= t <= 0.79 else 0.0
    if expression == "laugh":
        spec["laugh"] = max(0.0, 0.6 + 0.4 * math.sin(t * math.tau * 2 - 0.6))
        spec["cover"] = 1.0 if 0.34 < t < 0.78 else 0.0
    return spec


def expression_motion(expression, t):
    """The body follows the face: bounces for laughs, sways for smiles."""
    if expression == "laugh":
        return dict(
            bob=-0.05 * abs(math.sin(t * math.tau * 3)),
            lean=2.2 * math.sin(t * math.tau * 2),
            hdx=0.03 * math.sin(t * math.tau * 2),
            hdy=-0.02 * abs(math.sin(t * math.tau * 3)),
        )
    if expression == "smile":
        return dict(bob=0.0, lean=0.9 * math.sin(t * math.tau), hdx=0.035 * math.sin(t * math.tau + 1.2), hdy=0.0)
    if expression == "happy":
        return dict(bob=-0.02 * abs(math.sin(t * math.tau * 2)), lean=1.2 * math.sin(t * math.tau), hdx=0.03 * math.sin(t * math.tau), hdy=0.0)
    if expression == "surprised":
        return dict(bob=0.0, lean=-2.5, hdx=0.0, hdy=-0.04)
    if expression == "focused":
        return dict(bob=0.0, lean=1.6, hdx=0.02 * math.sin(t * math.tau), hdy=0.0)
    if expression == "worried":
        return dict(bob=0.02, lean=-1.2, hdx=0.0, hdy=0.01 * math.sin(t * math.tau))
    return dict(bob=0.0, lean=0.5 * math.sin(t * math.tau), hdx=0.02 * math.sin(t * math.tau), hdy=0.0)


def _lerp(a, b, k):
    return (a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k)


def ik_arm(shoulder, target, upper, fore, side, cx):
    """Two-link IK in screen space; the elbow swings away from the body."""
    sx, sy = shoulder
    tx, ty = target
    d = math.hypot(tx - sx, ty - sy)
    d = max(1e-3, min(d, upper + fore - 0.001))
    ang = math.atan2(ty - sy, tx - sx)
    cos_a = (upper * upper + d * d - fore * fore) / (2 * upper * d)
    alpha = math.acos(max(-1.0, min(1.0, cos_a)))
    best = None
    for sign in (-1, 1):
        a1 = ang + sign * alpha
        elbow = (sx + math.cos(a1) * upper, sy + math.sin(a1) * upper)
        score = (elbow[0] - cx) * side
        if best is None or score > best[0]:
            best = (score, elbow)
    elbow = best[1]
    a2 = math.atan2(ty - elbow[1], tx - elbow[0])
    return [shoulder, elbow, (elbow[0] + math.cos(a2) * fore, elbow[1] + math.sin(a2) * fore)]


def draw_face(ctx, head, r, state, lw):
    """Minimal ink features: brows + eyes + mouth + hatch blush, nothing else."""
    if not state or (state.get("eyes") == "none" and state.get("mouth") == "none"):
        return
    pen = ctx.pen
    hx, hy = head
    flw = lw * 0.72
    eye_y = hy + 0.03 * r
    ex = 0.30 * r
    micro = state.get("micro", 0.0)

    def arc(c, rx, ry, a0, a1):
        pts = []
        for i in range(9):
            a = math.radians(a0 + (a1 - a0) * i / 8)
            pts.append((c[0] + math.cos(a) * rx, c[1] + math.sin(a) * ry))
        pen.stroke(pts, flw, INK, amp=0.35)

    eyes = state.get("eyes", "none")
    if eyes != "none":
        if state.get("blink", 0.0) > 0.5:
            for sign in (-1, 1):
                pen.stroke(
                    [(hx + sign * ex - 0.09 * r, eye_y), (hx + sign * ex + 0.09 * r, eye_y)],
                    flw,
                    INK,
                    amp=0.2,
                )
        elif eyes in ("happy", "squint"):
            rx, ry = (0.11 * r, 0.09 * r) if eyes == "happy" else (0.12 * r, 0.10 * r)
            arc((hx - ex, eye_y), rx, ry, 200, 340)
            arc((hx + ex, eye_y), rx, ry, 200, 340)
        elif eyes == "wide":
            pen.dot((hx - ex, eye_y), 0.075 * r)
            pen.dot((hx + ex, eye_y), 0.075 * r)
        else:
            pen.dot((hx - ex, eye_y), 0.058 * r)
            pen.dot((hx + ex, eye_y), 0.058 * r)

    brow = state.get("brow", "none")
    if brow != "none":
        by = hy - 0.17 * r - 0.02 * r * micro
        if brow == "down":
            pen.stroke([(hx - ex - 0.10 * r, by + 0.03 * r), (hx - ex + 0.10 * r, by - 0.05 * r)], flw, INK)
            pen.stroke([(hx + ex - 0.10 * r, by - 0.05 * r), (hx + ex + 0.10 * r, by + 0.03 * r)], flw, INK)
        elif brow == "sad":
            pen.stroke([(hx - ex - 0.10 * r, by - 0.04 * r), (hx - ex + 0.10 * r, by + 0.05 * r)], flw, INK)
            pen.stroke([(hx + ex - 0.10 * r, by + 0.05 * r), (hx + ex + 0.10 * r, by - 0.04 * r)], flw, INK)
        elif brow == "raised":
            arc((hx - ex, by), 0.10 * r, 0.05 * r, 200, 340)
            arc((hx + ex, by), 0.10 * r, 0.05 * r, 200, 340)
        elif brow == "one":
            pen.stroke([(hx - ex - 0.10 * r, by + 0.02 * r), (hx - ex + 0.10 * r, by - 0.02 * r)], flw, INK)
            pen.stroke([(hx + ex - 0.10 * r, by - 0.09 * r), (hx + ex + 0.10 * r, by - 0.04 * r)], flw, INK)
        else:
            pen.stroke([(hx - ex - 0.09 * r, by + 0.01 * r), (hx - ex + 0.09 * r, by - 0.01 * r)], flw * 0.8, INK)
            pen.stroke([(hx + ex - 0.09 * r, by - 0.01 * r), (hx + ex + 0.09 * r, by + 0.01 * r)], flw * 0.8, INK)

    if state.get("blush", 0.0) > 0.2:
        for sign in (-1, 1):
            cxx = hx + sign * 0.52 * r
            cyy = hy + 0.30 * r
            for k in (-1, 0, 1):
                pen.stroke(
                    [(cxx + k * 0.055 * r - 0.03 * r, cyy + 0.035 * r), (cxx + k * 0.055 * r + 0.03 * r, cyy - 0.035 * r)],
                    max(1.0, lw * 0.45),
                    RED,
                    amp=0.2,
                )

    mouth = state.get("mouth", "none")
    my = hy + 0.40 * r + 0.01 * r * micro
    if mouth in ("smile", "grin"):
        rx, ry = (0.16 * r, 0.10 * r) if mouth == "smile" else (0.20 * r, 0.13 * r)
        arc((hx, my), rx, ry, 20, 160)
    elif mouth == "laugh":
        pen.ellipse((hx, my + 0.02 * r), 0.16 * r, (0.10 + 0.05 * state.get("laugh", 1.0)) * r, flw, INK, None)
        arc((hx, my + 0.10 * r), 0.09 * r, 0.03 * r, 20, 160)
    elif mouth == "oh":
        pen.ellipse((hx, my), 0.07 * r, 0.09 * r, flw, INK, None)
    elif mouth == "flat":
        pen.stroke([(hx - 0.10 * r, my), (hx + 0.10 * r, my)], flw, INK)
    elif mouth == "wavy":
        pen.stroke(
            [(hx - 0.12 * r, my), (hx - 0.04 * r, my - 0.03 * r), (hx + 0.04 * r, my + 0.02 * r), (hx + 0.12 * r, my - 0.01 * r)],
            flw,
            INK,
        )
    elif mouth == "frown":
        arc((hx, my - 0.02 * r), 0.14 * r, 0.08 * r, 200, 340)


def draw_character(ctx, cx, foot_y, height, pose="walk", facing=1, phase=None, motion=None, face_phase=None):
    """Draw the stick figure; returns joint anchors for attaching props.

    Proportions follow the reference art: a big blank round head (~47% of the
    body height), a short thin torso, short thin limbs, a royal-blue cap with a
    forward brim and a two-blade propeller. Everything is a constant of r so the
    silhouette never drifts between scenes.
    """
    p = motion_pose(pose, phase, motion) if phase is not None else POSES.get(pose, POSES["walk"])
    r = height / 4.3
    lw = r * 0.128
    expr = getattr(ctx, "expression", "blank")
    t_face = 0.0 if face_phase is None else (face_phase % 1.0)
    face = face_state(expr, t_face)
    move = expression_motion(expr, t_face)
    # hands only leave an action pose when the figure is not busy pushing / climbing / walking
    if pose in ("push", "pull", "climb", "walk", "walk2", "run", "carry", "fall", "kneel", "sit"):
        face["cover"] = 0.0

    def dvec(a, l):
        a = math.radians(a)
        return (facing * math.cos(a) * l, math.sin(a) * l)

    hip = (cx, foot_y - 1.30 * r + move["bob"] * r)
    lean = math.radians(p["lean"] + move["lean"])
    neck = (hip[0] + facing * math.sin(lean) * 1.0 * r, hip[1] - math.cos(lean) * 1.0 * r)
    shoulder = (neck[0], neck[1] + 0.30 * r)
    head = (neck[0] + move["hdx"] * r, neck[1] - 0.96 * r + move["hdy"] * r)

    def chain(origin, angles, lengths):
        pts = [origin]
        cur = origin
        for a, l in zip(angles, lengths):
            v = dvec(a, l)
            cur = (cur[0] + v[0], cur[1] + v[1])
            pts.append(cur)
        return pts

    legs = []
    for key in ("leg_l", "leg_r"):
        a1, a2 = p[key]
        legs.append(chain(hip, (a1, a2), (0.66 * r, 0.58 * r)))
    arms = []
    for key in ("arm_l", "arm_r"):
        a1, a2 = p[key]
        arms.append(chain(shoulder, (a1, a2), (0.62 * r, 0.58 * r)))

    # giggle: both hands come up to cover the mouth
    if face.get("cover", 0.0) > 0.0:
        mouth = (head[0], head[1] + 0.40 * r)
        targets = [
            (mouth[0] - 0.34 * r, mouth[1] + 0.04 * r),
            (mouth[0] + 0.34 * r, mouth[1] + 0.04 * r),
        ]
        for i, side in enumerate((-1, 1)):
            ik = ik_arm(shoulder, targets[i], 0.62 * r, 0.58 * r, side, cx)
            arms[i] = [_lerp(arms[i][j], ik[j], face["cover"]) for j in range(3)]

    layered_character = getattr(ctx, "layers_mode", False) and not ctx.hide_character
    if layered_character:
        ctx.begin_element("character", "character")
    if not ctx.hide_character:
        # legs
        for pts in legs:
            ctx.pen.stroke(pts, lw, INK, amp=0.55)
            ankle = pts[-1]
            ctx.pen.ellipse((ankle[0] + facing * 0.13 * r, ankle[1] + 0.02 * r), 0.20 * r, 0.095 * r, lw * 0.75, INK, INK, rot=0)
        # torso
        ctx.pen.stroke([hip, neck], lw, INK, amp=0.5)
        # arms (drawn after the head when the hands cover the mouth)
        if face.get("cover", 0.0) <= 0:
            for pts in arms:
                ctx.pen.stroke(pts, lw, INK, amp=0.55)
                ctx.pen.dot(pts[-1], 0.12 * r, INK)

    ctx.rig = {
        "cx": round(cx, 2),
        "foot": round(foot_y, 2),
        "height": round(height, 2),
        "pose": pose,
        "facing": facing,
        "expression": getattr(ctx, "expression", "blank"),
        "bbox": [
            round(cx - 2.1 * r, 2),
            round(foot_y - 5.2 * r, 2),
            round(cx + 2.1 * r, 2),
            round(foot_y + 0.3 * r, 2),
        ],
    }
    # head
    head_box = (cx - r * 1.7, head[1] - r * 1.85, cx + r * 1.7, foot_y + r * 0.1)
    ctx.char_boxes.append(head_box)
    if not ctx.hide_character:
        ctx.pen.circle(head, r, lw, INK, WHITE, amp=0.7)
        draw_cap(ctx, head, r, facing, lw)
        draw_face(ctx, head, r, face, lw)
        if face.get("cover", 0.0) > 0:
            for pts in arms:
                ctx.pen.stroke(pts, lw, INK, amp=0.55)
                ctx.pen.dot(pts[-1], 0.12 * r, INK)
    if layered_character:
        ctx.end_element()

    return {
        "head": head,
        "neck": neck,
        "hip": hip,
        "shoulder": shoulder,
        "hands": [arms[0][-1], arms[1][-1]],
        "elbows": [arms[0][1], arms[1][1]],
        "feet": [legs[0][-1], legs[1][-1]],
        "r": r,
        "facing": facing,
    }


def draw_cap(ctx, head, r, facing, lw):
    pen = ctx.pen
    hx, hy = head
    dome = []
    for deg in range(198, 343, 5):
        a = math.radians(deg)
        dome.append((hx + math.cos(a) * r * 1.035, hy + math.sin(a) * r * 1.035))
    pen.fill(dome, CAP)
    pen.stroke(dome, lw, INK, closed=True, amp=0.5)

    # brim: flat visor sitting on the cap edge, pointing forward
    base = (hx - facing * 0.92 * r, hy - 0.30 * r)
    tip = (hx + facing * 1.64 * r, hy - 0.42 * r)
    dx, dy = tip[0] - base[0], tip[1] - base[1]
    L = math.hypot(dx, dy) or 1
    ux, uy = dx / L, dy / L
    nx, ny = -uy, ux
    t = 0.112 * r
    pts = [
        (base[0] + nx * t, base[1] + ny * t),
        (base[0] + ux * L * 0.55 + nx * t, base[1] + uy * L * 0.55 + ny * t),
        (tip[0] + nx * t * 0.55, tip[1] + ny * t * 0.55),
        (tip[0] + ux * 0.10 * r, tip[1] + uy * 0.10 * r),
        (tip[0] - nx * t * 0.55, tip[1] - ny * t * 0.55),
        (base[0] + ux * L * 0.55 - nx * t, base[1] + uy * L * 0.55 - ny * t),
        (base[0] - nx * t, base[1] - ny * t),
    ]
    pen.fill(pts, CAP)
    pen.stroke(pts, lw, INK, closed=True, amp=0.4)

    # propeller stem + two blades
    top = (hx, hy - 1.00 * r)
    hub = (hx, hy - 1.44 * r)
    pen.stroke([top, hub], lw * 0.8, INK, amp=0.4)
    for sign in (-1, 1):
        pen.ellipse(
            (hx + sign * 0.52 * r, hy - 1.48 * r),
            0.52 * r,
            0.17 * r,
            lw * 0.75,
            INK,
            WHITE,
            rot=sign * 14,
        )
    pen.dot(hub, 0.075 * r, INK)


# ---------------------------------------------------------------------------
# scene context
# ---------------------------------------------------------------------------


class Ctx:
    def __init__(self, img, W, H, seed, labels):
        self.img = img
        self.W = W
        self.H = H
        self.pen = Pen(img, seed)
        self.labels = [s for s in labels if s][:3]
        self.ch = H * self._char_ratio()
        self.ground = H * self._ground_ratio()
        self.lw = self.ch * 0.020
        self.rng = random.Random(seed + 7)
        self.char_boxes = []
        self.label_boxes = []
        self.rig = None
        self.hide_character = False
        self.expression = "blank"
        self.layers_mode = False
        self.layers = []
        self._layer_order = []
        self._pen_stack = []
        self._element_stack = []
        self._current_element = None
        self._shared_rng = self.pen.rng
        self._label_seq = 0

    def _char_ratio(self):
        aspect = self.W / self.H
        if aspect > 1.2:
            return 0.44
        if aspect > 0.85:
            return 0.37
        return 0.27

    def _ground_ratio(self):
        aspect = self.W / self.H
        if aspect > 1.2:
            return 0.78
        if aspect > 0.85:
            return 0.75
        return 0.665

    def lab(self, defaults):
        out = [item for item in self.labels if item]
        for item in defaults:
            if len(out) >= 3:
                break
            if item not in out:
                out.append(item)
        return out

    def ann(self, text, x, y, color=RED, size=None, rot=0.0):
        text = (text or "").strip()
        if not text:
            return
        size = size or self.ch * 0.105
        if len(text) > 8:
            text = text[:8]
        w = len(text) * size * 0.98
        h = size * 1.5
        # nudge the annotation out of the character silhouette
        for _ in range(7):
            box = (x - w / 2, y - h / 2, x + w / 2, y + h / 2)
            hit = next((b for b in self.char_boxes if not (box[2] < b[0] or box[0] > b[2] or box[3] < b[1] or box[1] > b[3])), None)
            if not hit:
                break
            y -= h * 0.75
            if y < self.H * 0.08:
                x += (self.W * 0.10 if x < hit[2] else -self.W * 0.10)
                y += h * 1.2
        # keep annotations from stacking on each other
        direction = -1
        for _ in range(6):
            box = (x - w / 2, y - h / 2, x + w / 2, y + h / 2)
            clash = next((b for b in self.label_boxes if not (box[2] < b[0] or box[0] > b[2] or box[3] < b[1] or box[1] > b[3])), None)
            if not clash:
                break
            y += direction * h * 1.2
            if y - h / 2 < self.H * 0.04 or y + h / 2 > self.H * 0.96:
                direction *= -1
                y += direction * h * 2.4
        self.label_boxes.append((x - w / 2, y - h / 2, x + w / 2, y + h / 2))
        if getattr(self, "layers_mode", False):
            index = self._label_seq
            self._label_seq += 1
            self.begin_element(f"label-{index}", "text", text=text, label_index=index)
            self.pen.text(text, x, y, color, size, rot)
            self.end_element()
            return
        self.pen.text(text, x, y, color, size, rot)

    def begin_element(self, element_id, kind="prop", text=None, label_index=None):
        if not getattr(self, "layers_mode", False):
            return
        self._pen_stack.append(self.pen)
        self._element_stack.append(self._current_element)
        layer_img = Image.new("RGBA", self.img.size, (0, 0, 0, 0))
        pen = Pen(layer_img, 0)
        pen.rng = self._shared_rng
        self.pen = pen
        entry = {
            "id": element_id,
            "kind": kind,
            "text": text,
            "labelIndex": label_index,
            "_img": layer_img,
        }
        self._current_element = entry
        self._layer_order.append(entry)

    def end_element(self):
        if not getattr(self, "layers_mode", False):
            return
        if self._current_element is None or not self._pen_stack:
            return
        entry = self._current_element
        layer_img = self.pen.img
        self.pen = self._pen_stack.pop()
        self._current_element = self._element_stack.pop() if self._element_stack else None
        if entry.get("_finished"):
            return
        entry["_finished"] = True
        bbox = layer_img.getbbox()
        if not bbox or not self.layers_dir:
            return
        sx = layer_img.width / float(self.W)
        sy = layer_img.height / float(self.H)
        pad = 6
        x0 = max(0, int(math.floor(bbox[0] / sx)) - pad)
        y0 = max(0, int(math.floor(bbox[1] / sy)) - pad)
        x1 = min(self.W, int(math.ceil(bbox[2] / sx)) + pad)
        y1 = min(self.H, int(math.ceil(bbox[3] / sy)) + pad)
        if x1 <= x0 or y1 <= y0:
            return
        crop = layer_img.crop((int(x0 * sx), int(y0 * sy), int(math.ceil(x1 * sx)), int(math.ceil(y1 * sy))))
        crop = crop.resize((x1 - x0, y1 - y0), Image.LANCZOS)
        safe_id = re.sub(r"[^A-Za-z0-9_-]+", "-", str(entry.get("id") or "el")).strip("-") or f"el-{len(self.layers)}"
        used = {item.get("file") for item in self.layers}
        filename = safe_id + ".png"
        suffix = 2
        while filename in used:
            filename = f"{safe_id}-{suffix}.png"
            suffix += 1
        os.makedirs(self.layers_dir, exist_ok=True)
        crop.save(os.path.join(self.layers_dir, filename), "PNG")
        entry["file"] = filename
        entry["x"] = x0
        entry["y"] = y0
        entry["w"] = x1 - x0
        entry["h"] = y1 - y0
        clean = {key: value for key, value in entry.items() if not key.startswith("_")}
        self.layers.append(clean)

    def base_line(self, x0=None, x1=None, y=None):
        y = y if y is not None else self.ground
        self.pen.stroke([(x0 if x0 is not None else self.W * 0.06, y),
                         (x1 if x1 is not None else self.W * 0.94, y)], self.lw * 0.9, INK, amp=1.5)


# ---------------------------------------------------------------------------
# scenes
# ---------------------------------------------------------------------------

SCENE_META = {
    "steps": ("台阶", ["先做", "再做", "一直做"]),
    "pit": ("坑", ["大坑", "绕开"]),
    "toolbox": ("工具箱", ["工具箱", "顺手"]),
    "chart": ("增长曲线", ["增长", "复利"]),
    "clock": ("时钟", ["时间", "先做哪件"]),
    "bulb": ("灯泡", ["想法", "一句话"]),
    "scale": ("天平", ["取舍", "更重的那个"]),
    "target": ("靶心", ["聚焦", "一个点"]),
    "bridge": ("桥", ["断点", "搭一段"]),
    "loop": ("飞轮", ["飞轮", "每天转一圈"]),
    "magnifier": ("放大镜", ["看细节", "问题在这"]),
    "filter": ("漏斗", ["筛一遍", "留下"]),
    "door": ("门", ["第一步", "开始"]),
    "stack": ("纸箱堆", ["太多了", "先减"]),
    "split": ("岔路", ["选一条", "别都做"]),
    "conveyor": ("传送带", ["一条线", "稳定产出"]),
    "mail": ("邮筒", ["接住", "下一步"]),
    "magnet": ("磁铁", ["吸引", "留人"]),
    "ladder": ("梯子", ["方法", "借力"]),
    "gear": ("齿轮", ["系统", "转起来"]),
}



def scene_steps(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["steps"][1])
    run, rise = W * 0.155, u * 0.235
    x0 = W * 0.16
    pts = [(x0, g)]
    for i in range(4):
        pts.append((x0 + i * run, g - (i + 1) * rise))
        pts.append((x0 + (i + 1) * run, g - (i + 1) * rise))
    ctx.begin_element("stairs", "prop")
    ctx.pen.stroke(pts, ctx.lw, INK, amp=1.0)
    ctx.end_element()

    c = draw_character(ctx, x0 + 1.45 * run, g - rise, u * 0.90, "climb", 1)
    # flag on top step
    top = (x0 + 3.5 * run, g - 4 * rise)
    ctx.begin_element("flag", "prop")
    ctx.pen.stroke([top, (top[0], top[1] - u * 0.34)], ctx.lw * 0.8, INK)
    ctx.pen.fill([(top[0], top[1] - u * 0.34), (top[0] + W * 0.075, top[1] - u * 0.28),
                  (top[0], top[1] - u * 0.21)], RED)
    ctx.pen.stroke([(top[0], top[1] - u * 0.34), (top[0] + W * 0.075, top[1] - u * 0.28),
                    (top[0], top[1] - u * 0.21)], ctx.lw * 0.8, INK, closed=True)
    ctx.end_element()

    ctx.ann(lab[0], x0 + run * 0.55, g - rise * 0.55, RED)
    ctx.ann(lab[1], x0 + 2.35 * run, g - 2.05 * rise, INK)
    ctx.ann(lab[2], x0 + 4.05 * run, g - 3.55 * rise, BLUE)


def scene_pit(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["pit"][1])
    left, right = W * 0.10, W * 0.44
    gap_l, gap_r = W * 0.44, W * 0.60
    ctx.base_line(x0=left, x1=gap_l, y=g)
    ctx.base_line(x0=gap_r, x1=W * 0.92, y=g)
    depth = u * 0.42
    ctx.begin_element("pit", "prop")
    ctx.pen.stroke([(gap_l, g), (gap_l - W * 0.02, g + depth)], ctx.lw, INK)
    ctx.pen.stroke([(gap_r, g), (gap_r + W * 0.02, g + depth)], ctx.lw, INK)
    ctx.pen.stroke([(gap_l - W * 0.02, g + depth), (gap_r + W * 0.02, g + depth)], ctx.lw * 0.9, INK, amp=2.4)
    # rubble
    for i in range(3):
        x = gap_l + W * 0.03 + i * W * 0.045
        ctx.pen.dot((x, g + depth * 0.28 + (i % 2) * u * 0.05), u * 0.018, INK)

    ctx.end_element()
    draw_character(ctx, gap_r + W * 0.10, g, u * 0.86, "point", -1)
    ctx.begin_element("arrow", "prop")
    ctx.pen.dashed((gap_l - W * 0.02, g - u * 0.02), (gap_r + W * 0.02, g - u * 0.02), ORANGE, ctx.lw * 1.1, dash=u * 0.07, gap=u * 0.05)
    ctx.pen.arrow((gap_l - W * 0.01, g - u * 0.02), (gap_l + W * 0.03, g - u * 0.30), ORANGE, ctx.lw, bend=-0.35)
    ctx.pen.arrow((gap_l + W * 0.03, g - u * 0.30), (gap_r - W * 0.01, g - u * 0.02), ORANGE, ctx.lw, bend=-0.35)

    ctx.end_element()
    ctx.ann(lab[0], (gap_l + gap_r) / 2, g + depth * 0.55, RED, rot=-4)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.85, g - u * 0.28, BLUE)


def scene_toolbox(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["toolbox"][1])
    bx, by = W * 0.10, g - u * 0.48
    bw, bh = W * 0.26, u * 0.48
    # open chest
    ctx.begin_element("chest", "prop")
    ctx.pen.box(bx, by, bw, bh, ctx.lw, WHITE)
    ctx.pen.stroke([(bx, by), (bx + bw * 0.06, by - u * 0.10), (bx + bw * 0.94, by - u * 0.10), (bx + bw, by)], ctx.lw, INK)
    ctx.pen.stroke([(bx + bw * 0.34, by + bh * 0.02), (bx + bw * 0.34, by + bh * 0.10)], ctx.lw * 0.8, INK)
    ctx.pen.stroke([(bx + bw * 0.66, by + bh * 0.02), (bx + bw * 0.66, by + bh * 0.10)], ctx.lw * 0.8, INK)
    ctx.pen.stroke([(bx + bw * 0.34, by + bh * 0.10), (bx + bw * 0.66, by + bh * 0.10)], ctx.lw * 0.8, INK)
    ctx.end_element()
    # hammer
    ctx.begin_element("tools", "prop")
    hx = bx + bw * 0.22
    ctx.pen.stroke([(hx, by + u * 0.04), (hx - u * 0.02, by - u * 0.26)], ctx.lw * 0.9, INK)
    ctx.pen.box(hx - u * 0.09, by - u * 0.34, u * 0.16, u * 0.09, ctx.lw * 0.8, WHITE)
    # screwdriver
    sx = bx + bw * 0.50
    ctx.pen.stroke([(sx, by + u * 0.04), (sx + u * 0.02, by - u * 0.24)], ctx.lw * 0.9, INK)
    ctx.pen.stroke([(sx + u * 0.02, by - u * 0.24), (sx + u * 0.02, by - u * 0.32)], ctx.lw * 1.5, INK)
    # ruler
    rx = bx + bw * 0.76
    ctx.pen.stroke([(rx, by + u * 0.04), (rx + u * 0.06, by - u * 0.30)], ctx.lw * 1.3, INK)
    ctx.pen.stroke([(rx + u * 0.01, by - u * 0.02), (rx + u * 0.03, by - u * 0.02)], ctx.lw * 0.6, INK)

    ctx.end_element()
    draw_character(ctx, bx + bw + W * 0.16, g, u * 0.86, "point", -1)
    ctx.ann(lab[0], bx + bw * 0.5, by - u * 0.58, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.72, g - u * 0.55, BLUE)


def scene_chart(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["chart"][1])
    ax, ay = W * 0.20, g
    top = g - u * 0.78
    ctx.begin_element("axes", "prop")
    ctx.pen.stroke([(ax, g), (ax, top)], ctx.lw, INK)
    ctx.pen.stroke([(ax, g), (W * 0.88, g)], ctx.lw, INK)
    ctx.pen.arrow((ax, top), (ax, top - u * 0.06), INK, ctx.lw * 0.9)
    ctx.pen.arrow((W * 0.88, g), (W * 0.88 + W * 0.03, g), INK, ctx.lw * 0.9)

    ctx.end_element()
    ctx.begin_element("curve", "prop")
    pts = [
        (ax + W * 0.05, g - u * 0.10),
        (ax + W * 0.17, g - u * 0.24),
        (ax + W * 0.30, g - u * 0.17),
        (ax + W * 0.43, g - u * 0.40),
        (ax + W * 0.55, g - u * 0.62),
    ]
    ctx.pen.stroke(pts, ctx.lw * 1.7, ORANGE, amp=1.4)
    for p in pts[:-1]:
        ctx.pen.dot(p, u * 0.014, ORANGE)
    ctx.pen.circle(pts[-1], u * 0.030, ctx.lw * 0.9, RED, RED)

    ctx.end_element()
    c = draw_character(ctx, W * 0.80, g, u * 0.84, "reach", -1)
    ctx.begin_element("link", "prop")
    ctx.pen.dashed(c["hands"][0], pts[-1], BLUE, ctx.lw * 0.8, dash=u * 0.05, gap=u * 0.05)
    ctx.end_element()

    ctx.ann(lab[0], W * 0.56, g - u * 0.72, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.11, g - u * 0.42, BLUE)
    ctx.ann("起点", ax + W * 0.02, g - u * 0.03, INK, size=u * 0.075)


def scene_clock(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["clock"][1])
    cc = (W * 0.28, g - u * 0.60)
    R = u * 0.30
    ctx.begin_element("clock", "prop")
    ctx.pen.circle(cc, R, ctx.lw, INK, WHITE)
    for i in range(12):
        a = math.tau * i / 12
        p0 = (cc[0] + math.cos(a) * R * 0.84, cc[1] + math.sin(a) * R * 0.84)
        p1 = (cc[0] + math.cos(a) * R * 0.93, cc[1] + math.sin(a) * R * 0.93)
        ctx.pen.stroke([p0, p1], ctx.lw * 0.9 if i % 3 == 0 else ctx.lw * 0.6, INK)
    # hands
    ctx.end_element()
    ctx.begin_element("hands", "prop")
    ctx.pen.stroke([cc, (cc[0] + R * 0.48, cc[1] - R * 0.30)], ctx.lw * 1.4, ORANGE, amp=0.4)
    ctx.pen.stroke([cc, (cc[0] - R * 0.14, cc[1] - R * 0.62)], ctx.lw * 1.3, INK, amp=0.4)
    ctx.pen.dot(cc, u * 0.018, INK)

    ctx.end_element()
    c = draw_character(ctx, W * 0.74, g, u * 0.86, "reach", -1)
    ctx.ann(lab[0], cc[0] - R * 0.55, cc[1] - R * 1.30, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.86, g - u * 0.56, BLUE)


def scene_bulb(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["bulb"][1])
    bc = (W * 0.50, g - u * 1.20)
    R = u * 0.17
    ctx.begin_element("bulb", "prop")
    # glass
    pts = []
    for i in range(48):
        a = math.tau * i / 48
        rr = R * (1.0 if math.sin(a) > -0.2 else 0.86)
        pts.append((bc[0] + math.cos(a) * rr, bc[1] + math.sin(a) * rr))
    ctx.pen.fill(pts, WHITE)
    ctx.pen.stroke(pts, ctx.lw, INK, closed=True)
    # screw base
    ctx.pen.stroke([(bc[0] - R * 0.42, bc[1] + R * 0.95), (bc[0] + R * 0.42, bc[1] + R * 0.95)], ctx.lw, INK)
    for i in range(2):
        y = bc[1] + R * (1.08 + i * 0.14)
        ctx.pen.stroke([(bc[0] - R * 0.40, y), (bc[0] + R * 0.40, y)], ctx.lw * 0.8, INK)
    # filament
    ctx.pen.stroke([(bc[0] - R * 0.20, bc[1] + R * 0.62), (bc[0] - R * 0.05, bc[1] + R * 0.24),
                    (bc[0] + R * 0.06, bc[1] + R * 0.50), (bc[0] + R * 0.18, bc[1] + R * 0.22)], ctx.lw * 0.7, INK)
    ctx.end_element()
    # rays
    ctx.begin_element("rays", "prop")
    for a in (-150, -120, -90, -60, -30):
        rad = math.radians(a)
        p0 = (bc[0] + math.cos(rad) * R * 1.22, bc[1] + math.sin(rad) * R * 1.22)
        p1 = (bc[0] + math.cos(rad) * R * 1.52, bc[1] + math.sin(rad) * R * 1.52)
        ctx.pen.stroke([p0, p1], ctx.lw * 0.9, ORANGE)

    ctx.end_element()
    c = draw_character(ctx, W * 0.50, g, u * 0.72, "reach", 1)
    ctx.ann(lab[0], W * 0.19, bc[1] - R * 0.1, RED, rot=-5)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.78, bc[1] + R * 0.5, BLUE, rot=4)


def scene_scale(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["scale"][1])
    px = W * 0.42
    pivot = (px, g - u * 0.82)
    beam_y = pivot[1]
    ctx.begin_element("scale", "prop")
    ctx.pen.stroke([(px, g), (px, beam_y)], ctx.lw * 1.4, INK)
    ctx.pen.stroke([(px - W * 0.05, g), (px + W * 0.05, g)], ctx.lw * 1.2, INK)
    left = (px - W * 0.17, beam_y + u * 0.09)
    right = (px + W * 0.17, beam_y - u * 0.06)
    ctx.pen.stroke([left, (px, beam_y), right], ctx.lw * 1.5, INK, amp=0.8)
    ctx.pen.circle((px, beam_y), u * 0.028, ctx.lw, INK, WHITE)
    for p in (left, right):
        ctx.pen.stroke([p, (p[0], p[1] + u * 0.16)], ctx.lw * 0.8, INK)
        ctx.pen.stroke([(p[0] - W * 0.06, p[1] + u * 0.16), (p[0] + W * 0.06, p[1] + u * 0.16)], ctx.lw * 0.9, INK)
        ctx.pen.stroke([(p[0] + W * 0.05, p[1] + u * 0.16), (p[0] + W * 0.07, p[1] + u * 0.24)], ctx.lw * 0.7, INK)
    # heavy box on the left pan
    ctx.pen.box(left[0] - W * 0.055, left[1] + u * 0.02, W * 0.11, u * 0.14, ctx.lw * 0.9, WHITE)
    ctx.pen.box(right[0] - W * 0.035, right[1] + u * 0.08, W * 0.07, u * 0.08, ctx.lw * 0.9, WHITE)

    ctx.end_element()
    c = draw_character(ctx, W * 0.86, g, u * 0.84, "push", -1)
    ctx.begin_element("beam", "prop")
    ctx.pen.stroke([c["hands"][0], (right[0] + W * 0.04, beam_y - u * 0.02)], ctx.lw * 0.8, INK, amp=0.4)
    ctx.end_element()

    ctx.ann(lab[0], px + W * 0.10, beam_y - u * 0.30, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], left[0] - W * 0.02, left[1] - u * 0.34, BLUE)


def scene_target(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["target"][1])
    tc = (W * 0.62, g - u * 0.58)
    R = u * 0.30
    ctx.begin_element("target", "prop")
    for k in (1.0, 0.66, 0.34):
        ctx.pen.circle(tc, R * k, ctx.lw, INK)
    ctx.pen.circle(tc, u * 0.035, ctx.lw * 0.9, RED, RED)

    ctx.end_element()
    c = draw_character(ctx, W * 0.20, g, u * 0.86, "point", 1)
    hand = c["hands"][0]
    ctx.begin_element("arrow", "prop")
    ctx.pen.arrow(hand, (tc[0] - R * 0.30, tc[1] + R * 0.22), ORANGE, ctx.lw, bend=-0.12)
    ctx.pen.dashed((hand[0] + W * 0.02, hand[1]), (tc[0] - R * 1.0, tc[1] + R * 0.9), RED, ctx.lw * 0.7, dash=u * 0.045, gap=u * 0.05)
    ctx.end_element()

    ctx.ann(lab[0], tc[0], tc[1] - R * 1.42, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.80, g - u * 0.52, BLUE)


def scene_bridge(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["bridge"][1])
    depth = u * 0.34
    # cliffs
    ctx.begin_element("bridge", "prop")
    for x0, x1 in ((W * 0.04, W * 0.34), (W * 0.66, W * 0.96)):
        ctx.pen.box(x0, g, x1 - x0, depth, ctx.lw, WHITE)
        for i in range(3):
            xx = x0 + (x1 - x0) * (0.22 + i * 0.26)
            ctx.pen.stroke([(xx, g + depth * 0.15), (xx + W * 0.02, g + depth * 0.45)], ctx.lw * 0.5, (150, 150, 150), amp=1.6)
    ctx.pen.stroke([(W * 0.34, g), (W * 0.34, g + depth)], ctx.lw, INK)
    ctx.pen.stroke([(W * 0.66, g), (W * 0.66, g + depth)], ctx.lw, INK)

    ctx.end_element()
    c = draw_character(ctx, W * 0.24, g, u * 0.84, "carry", 1)
    ctx.begin_element("planks", "prop")
    plank = (c["hands"][0][0] - W * 0.10, c["hands"][0][1] - u * 0.03)
    ctx.pen.stroke([plank, (plank[0] + W * 0.26, plank[1])], ctx.lw * 2.0, INK, amp=0.6)
    ctx.pen.dashed((W * 0.34, g - u * 0.02), (W * 0.66, g - u * 0.02), ORANGE, ctx.lw, dash=u * 0.06, gap=u * 0.05)
    ctx.pen.arrow((W * 0.50, g - u * 0.14), (W * 0.58, g - u * 0.26), ORANGE, ctx.lw * 0.9, bend=0.3)

    ctx.end_element()
    ctx.ann(lab[0], W * 0.50, g + depth * 0.55, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.50, g - u * 0.86, BLUE)


def scene_loop(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["loop"][1])
    cc = (W * 0.58, g - u * 0.55)
    R = u * 0.27
    ctx.begin_element("loop", "prop")
    ctx.pen.circle(cc, R, ctx.lw * 1.6, ORANGE)
    ctx.pen.circle(cc, R * 0.62, ctx.lw, INK)
    # arrow head on the ring
    a = math.radians(-60)
    tip = (cc[0] + math.cos(a) * R, cc[1] + math.sin(a) * R)
    for sign in (-1, 1):
        aa = a + math.pi / 2 * sign + math.pi
        ctx.pen.stroke([tip, (tip[0] + math.cos(aa) * R * 0.42, tip[1] + math.sin(aa) * R * 0.42)], ctx.lw * 1.6, ORANGE, amp=0.3)
    # spokes
    for i in range(4):
        aa = math.tau * i / 4 + 0.3
        ctx.pen.stroke([(cc[0] + math.cos(aa) * R * 0.2, cc[1] + math.sin(aa) * R * 0.2),
                        (cc[0] + math.cos(aa) * R * 0.6, cc[1] + math.sin(aa) * R * 0.6)], ctx.lw * 0.7, INK)
    ctx.end_element()
    c = draw_character(ctx, W * 0.20, g, u * 0.86, "push", 1)
    ctx.ann(lab[0], cc[0] + R * 0.9, cc[1] - R * 1.15, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.58, g - u * 1.02, BLUE)


def scene_magnifier(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["magnifier"][1])
    lc = (W * 0.56, g - u * 0.62)
    R = u * 0.26
    ctx.begin_element("magnifier", "prop")
    ctx.pen.circle(lc, R, ctx.lw * 1.8, INK, WHITE)
    ctx.pen.circle(lc, R * 0.98, ctx.lw * 0.5, (160, 160, 160))
    ang = math.radians(48)
    h0 = (lc[0] + math.cos(ang) * R, lc[1] + math.sin(ang) * R)
    h1 = (h0[0] + math.cos(ang) * u * 0.34, h0[1] + math.sin(ang) * u * 0.34)
    ctx.pen.stroke([h0, h1], ctx.lw * 3.0, INK)
    # the detail inside the lens
    for i in range(3):
        x = lc[0] - R * 0.32 + i * R * 0.30
        ctx.pen.stroke([(x, lc[1] - R * 0.18), (x + R * 0.10, lc[1] + R * 0.06), (x, lc[1] + R * 0.22)], ctx.lw * 0.9, RED)
    ctx.end_element()
    c = draw_character(ctx, W * 0.18, g, u * 0.84, "point", 1)
    ctx.begin_element("lens", "prop")
    ctx.pen.stroke([c["hands"][0], h1], ctx.lw * 0.8, INK, amp=0.4)
    ctx.end_element()
    ctx.ann(lab[0], W * 0.80, lc[1] - R * 0.62, BLUE)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.56, g - u * 0.16, RED)


def scene_filter(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["filter"][1])
    top_y = g - u * 1.02
    ctx.begin_element("funnel", "prop")
    ctx.pen.stroke([(W * 0.30, top_y), (W * 0.70, top_y), (W * 0.55, top_y + u * 0.34),
                    (W * 0.45, top_y + u * 0.34)], ctx.lw * 1.3, INK, closed=True)
    ctx.pen.stroke([(W * 0.47, top_y + u * 0.34), (W * 0.47, top_y + u * 0.52)], ctx.lw * 1.1, INK)
    ctx.pen.stroke([(W * 0.53, top_y + u * 0.34), (W * 0.53, top_y + u * 0.52)], ctx.lw * 1.1, INK)
    # messy input
    for i in range(6):
        x = W * 0.30 + i * W * 0.075
        y = top_y - u * (0.12 + 0.06 * (i % 3))
        if i % 2 == 0:
            ctx.pen.circle((x, y), u * 0.030, ctx.lw * 0.8, INK)
        else:
            ctx.pen.box(x - u * 0.028, y - u * 0.028, u * 0.056, u * 0.056, ctx.lw * 0.8, WHITE)
    ctx.pen.dot((W * 0.50, top_y + u * 0.66), u * 0.026, RED)
    ctx.pen.stroke([(W * 0.50, top_y + u * 0.56), (W * 0.50, top_y + u * 0.62)], ctx.lw * 0.7, RED)
    ctx.end_element()
    c = draw_character(ctx, W * 0.86, g, u * 0.78, "hold", -1)
    ctx.ann(lab[0], W * 0.22, top_y - u * 0.34, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.64, top_y + u * 0.72, BLUE)


def scene_door(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["door"][1])
    dx, dw, dh = W * 0.46, W * 0.22, u * 0.86
    ctx.begin_element("door", "prop")
    ctx.pen.box(dx, g - dh, dw, dh, ctx.lw * 1.2, WHITE)
    # open leaf swung to the right, away from the host
    ctx.pen.stroke([(dx + dw, g - dh), (dx + dw + W * 0.07, g - dh * 0.92),
                    (dx + dw + W * 0.07, g - dh * 0.08), (dx + dw, g)], ctx.lw, INK, closed=True)
    ctx.pen.dot((dx + dw + W * 0.035, g - dh * 0.46), u * 0.018, INK)
    ctx.end_element()
    # orange path leading through the doorway
    ctx.begin_element("arrow", "prop")
    ctx.pen.arrow((dx + dw + W * 0.01, g - dh * 0.55), (W * 0.94, g - dh * 0.66), ORANGE, ctx.lw * 1.1, bend=-0.10)
    ctx.end_element()
    c = draw_character(ctx, W * 0.26, g, u * 0.84, "push", 1)
    ctx.ann(lab[0], W * 0.22, g - u * 1.14, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], dx + dw * 0.5, g - dh - u * 0.12, BLUE)


def scene_stack(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["stack"][1])
    bx = W * 0.42
    sizes = [(0.34, 0.15, -2), (0.30, 0.14, 3), (0.32, 0.14, -3), (0.26, 0.13, 4)]
    y = g
    ctx.begin_element("stack", "prop")
    for w, h, rot in sizes:
        ww, hh = W * w, u * h
        x = bx - ww / 2 + W * 0.01 * math.sin(rot)
        y -= hh
        ctx.pen.box(x, y, ww, hh, ctx.lw, WHITE)
        ctx.pen.stroke([(x + ww * 0.42, y), (x + ww * 0.42, y + hh)], ctx.lw * 0.6, (140, 140, 140))
    ctx.end_element()
    c = draw_character(ctx, W * 0.18, g, u * 0.84, "push", 1)
    ctx.begin_element("arm", "prop")
    ctx.pen.stroke([c["hands"][0], (W * 0.40, g - u * 0.34)], ctx.lw * 1.4, INK, amp=0.5)
    ctx.end_element()
    ctx.ann(lab[0], W * 0.60, g - u * 0.78, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.74, g - u * 0.30, BLUE)


def scene_split(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["split"][1])
    fork = (W * 0.50, g - u * 0.38)
    ctx.begin_element("paths", "prop")
    ctx.pen.stroke([(W * 0.50, g), fork], ctx.lw * 1.6, INK, amp=1.6)
    left_end = (W * 0.16, g - u * 0.92)
    right_end = (W * 0.84, g - u * 0.86)
    ctx.pen.stroke([fork, (W * 0.30, g - u * 0.60), left_end], ctx.lw * 1.6, INK, amp=1.4)
    ctx.pen.stroke([fork, (W * 0.72, g - u * 0.56), right_end], ctx.lw * 1.6, INK, amp=1.4)
    ctx.pen.arrow((W * 0.30, g - u * 0.60), (W * 0.22, g - u * 0.78), ORANGE, ctx.lw, bend=0.2)
    ctx.pen.arrow((W * 0.72, g - u * 0.56), (W * 0.78, g - u * 0.72), ORANGE, ctx.lw, bend=-0.2)
    ctx.end_element()
    draw_character(ctx, W * 0.50, g, u * 0.72, "stand", 1)
    ctx.ann("?", W * 0.42, g - u * 1.02, RED, size=u * 0.20, rot=8)
    ctx.ann(lab[0], left_end[0], left_end[1] - u * 0.10, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], right_end[0], right_end[1] - u * 0.10, BLUE)


def scene_conveyor(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["conveyor"][1])
    y0 = g - u * 0.16
    ctx.begin_element("belt", "prop")
    ctx.pen.stroke([(W * 0.16, y0), (W * 0.86, y0)], ctx.lw * 1.4, INK)
    ctx.pen.stroke([(W * 0.16, y0 + u * 0.10), (W * 0.86, y0 + u * 0.10)], ctx.lw * 1.4, INK)
    for x in (W * 0.20, W * 0.42, W * 0.64, W * 0.82):
        ctx.pen.circle((x, y0 + u * 0.05), u * 0.05, ctx.lw * 0.8, INK, WHITE)
    ctx.end_element()
    ctx.begin_element("boxes", "prop")
    for i, x in enumerate((W * 0.30, W * 0.48, W * 0.66)):
        ctx.pen.box(x - u * 0.05, y0 - u * 0.15, u * 0.10, u * 0.15, ctx.lw * 0.8, WHITE)
    ctx.pen.arrow((W * 0.30, y0 - u * 0.30), (W * 0.76, y0 - u * 0.30), ORANGE, ctx.lw, bend=0.05)
    ctx.end_element()
    c = draw_character(ctx, W * 0.20, g, u * 0.80, "hold", 1)
    ctx.ann(lab[0], W * 0.36, y0 - u * 0.44, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.74, y0 - u * 0.44, BLUE)


def scene_mail(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["mail"][1])
    mx, my = W * 0.60, g - u * 0.34
    mw, mh = W * 0.26, u * 0.34
    ctx.begin_element("mailbox", "prop")
    ctx.pen.box(mx, my, mw, mh, ctx.lw * 1.2, WHITE)
    ctx.pen.stroke([(mx, my), (mx + mw / 2, my - u * 0.10), (mx + mw, my)], ctx.lw * 1.1, INK)
    ctx.pen.stroke([(mx + mw * 0.18, my + mh * 0.34), (mx + mw * 0.62, my + mh * 0.34)], ctx.lw * 1.6, INK)
    ctx.pen.stroke([(mx + mw, my + mh * 0.10), (mx + mw + W * 0.03, my + mh * 0.10)], ctx.lw * 0.9, INK)
    ctx.end_element()
    c = draw_character(ctx, W * 0.24, g, u * 0.84, "hold", 1)
    ctx.begin_element("envelope", "prop")
    env = (c["hands"][0][0] - u * 0.06, c["hands"][0][1] + u * 0.02)
    ctx.pen.box(env[0], env[1], u * 0.16, u * 0.10, ctx.lw * 0.8, WHITE)
    ctx.pen.stroke([(env[0], env[1]), (env[0] + u * 0.08, env[1] + u * 0.06), (env[0] + u * 0.16, env[1])], ctx.lw * 0.7, INK)
    ctx.pen.dashed((env[0] + u * 0.18, env[1] + u * 0.05), (mx + mw * 0.35, my + mh * 0.34), ORANGE, ctx.lw, dash=u * 0.05, gap=u * 0.05)
    ctx.end_element()
    ctx.ann(lab[0], mx + mw * 0.5, my - u * 0.30, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.40, g - u * 0.06, BLUE)


def scene_magnet(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["magnet"][1])
    cc = (W * 0.58, g - u * 0.56)
    R = u * 0.17
    # horseshoe
    ctx.begin_element("magnet", "prop")
    pts = []
    for deg in range(200, 160, -8):
        a = math.radians(deg)
        pts.append((cc[0] + math.cos(a) * R * 1.5, cc[1] + math.sin(a) * R * 1.5))
    for deg in range(160, 200, 8):
        a = math.radians(deg)
        pts.append((cc[0] + math.cos(a) * R * 0.9, cc[1] + math.sin(a) * R * 0.9))
    ctx.pen.stroke(pts, ctx.lw * 1.8, INK, closed=True)
    for sign in (-1, 1):
        ctx.pen.stroke([(cc[0] + sign * R * 1.5, cc[1]), (cc[0] + sign * R * 1.5, cc[1] + R * 0.55)], ctx.lw * 1.8, RED)
    for i in range(4):
        p = (W * 0.78 + (i % 2) * W * 0.04, cc[1] - u * 0.26 + i * u * 0.14)
        ctx.pen.dot(p, u * 0.020, BLUE)
        ctx.pen.dashed(p, (cc[0] + R * 1.2, cc[1] + R * 0.2), BLUE, ctx.lw * 0.6, dash=u * 0.03, gap=u * 0.04)
    ctx.end_element()
    c = draw_character(ctx, W * 0.26, g, u * 0.82, "hold", 1)
    ctx.begin_element("link", "prop")
    ctx.pen.stroke([c["hands"][0], (cc[0] - R * 1.4, cc[1] - R * 0.2)], ctx.lw * 0.8, INK, amp=0.4)
    ctx.end_element()
    ctx.ann(lab[0], cc[0], cc[1] - R * 2.2, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.88, g - u * 0.24, BLUE)


def scene_ladder(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch
    lab = ctx.lab(SCENE_META["ladder"][1])
    base_x, top_x = W * 0.44, W * 0.58
    top_y = g - u * 0.98
    ctx.begin_element("ladder", "prop")
    ctx.pen.stroke([(base_x, g), (top_x, top_y)], ctx.lw * 1.3, INK)
    ctx.pen.stroke([(base_x + W * 0.08, g), (top_x + W * 0.08, top_y)], ctx.lw * 1.3, INK)
    for i in range(6):
        t = 0.12 + i * 0.15
        y = g + (top_y - g) * t
        x = base_x + (top_x - base_x) * t
        ctx.pen.stroke([(x, y), (x + W * 0.08, y)], ctx.lw * 0.9, INK)
    # wall hint
    ctx.pen.stroke([(top_x + W * 0.10, top_y), (top_x + W * 0.10, g)], ctx.lw * 0.6, (165, 165, 165))
    ctx.end_element()
    c = draw_character(ctx, base_x + W * 0.04 + W * 0.04, g - u * 0.46, u * 0.72, "climb", 1)
    ctx.begin_element("arrow", "prop")
    ctx.pen.arrow((W * 0.13, g - u * 0.08), (W * 0.39, top_y + u * 0.05), ORANGE, ctx.lw, bend=0.18)
    ctx.end_element()
    ctx.ann(lab[0], W * 0.19, g - u * 0.52, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.19, g - u * 0.33, BLUE)


def scene_gear(ctx):
    W, g, u = ctx.W, ctx.ground, ctx.ch

    def gear(c, r, teeth, lw):
        pts = []
        for i in range(teeth * 4):
            a = math.tau * i / (teeth * 4)
            rr = r * (1.16 if i % 4 in (1, 2) else 1.0)
            pts.append((c[0] + math.cos(a) * rr, c[1] + math.sin(a) * rr))
        ctx.pen.stroke(pts, lw, INK, closed=True, amp=0.4)
        ctx.pen.circle(c, r * 0.30, lw * 0.9, INK, WHITE)
        for i in range(4):
            a = math.tau * i / 4
            ctx.pen.stroke([(c[0] + math.cos(a) * r * 0.34, c[1] + math.sin(a) * r * 0.34),
                            (c[0] + math.cos(a) * r * 0.86, c[1] + math.sin(a) * r * 0.86)], lw * 0.7, INK)

    g1 = (W * 0.52, g - u * 0.52)
    g2 = (W * 0.68, g - u * 0.72)
    ctx.begin_element("gear", "prop")
    gear(g1, u * 0.26, 10, ctx.lw * 1.2)
    gear(g2, u * 0.17, 7, ctx.lw * 1.1)
    ctx.end_element()
    c = draw_character(ctx, W * 0.24, g, u * 0.82, "hold", 1)
    ctx.begin_element("hand", "prop")
    ctx.pen.stroke([c["hands"][0], (g1[0] - u * 0.24, g1[1])], ctx.lw * 1.2, INK, amp=0.4)
    ctx.pen.circle((g1[0] - u * 0.26, g1[1]), u * 0.04, ctx.lw * 0.9, INK, WHITE)
    ctx.end_element()

    lab = ctx.lab(SCENE_META["gear"][1])
    ctx.ann(lab[0], W * 0.62, g - u * 1.10, RED)
    if len(lab) > 1:
        ctx.ann(lab[1], W * 0.34, g - u * 1.02, BLUE)


def scene_cast(ctx):
    """QA only: the same character in every pose, to check consistency."""
    W, H = ctx.W, ctx.H
    names = ["stand", "walk", "walk2", "run", "point", "reach", "push", "pull",
             "carry", "hold", "climb", "sit", "shrug", "fall", "kneel", "hold_up"]
    cols = 4
    cell_w = W / cols
    cell_h = H / 4
    for i, name in enumerate(names):
        cx = cell_w * (i % cols + 0.5)
        foot = cell_h * (i // cols + 0.95)
        draw_character(ctx, cx, foot, cell_h * 0.62, name, 1)
        ctx.pen.text(name, cell_w * (i % cols + 0.5), cell_h * (i // cols + 0.04), (150, 150, 150), cell_h * 0.05)


SCENES = {
    "cast": scene_cast,
    "steps": scene_steps,
    "pit": scene_pit,
    "toolbox": scene_toolbox,
    "chart": scene_chart,
    "clock": scene_clock,
    "bulb": scene_bulb,
    "scale": scene_scale,
    "target": scene_target,
    "bridge": scene_bridge,
    "loop": scene_loop,
    "magnifier": scene_magnifier,
    "filter": scene_filter,
    "door": scene_door,
    "stack": scene_stack,
    "split": scene_split,
    "conveyor": scene_conveyor,
    "mail": scene_mail,
    "magnet": scene_magnet,
    "ladder": scene_ladder,
    "gear": scene_gear,
}


def render_one(spec):
    scene = spec.get("scene") or "bulb"
    if scene not in SCENES:
        scene = "bulb"
    W = int(spec.get("width") or 1080)
    H = int(spec.get("height") or 1920)
    seed = int(spec.get("seed") or 0)
    labels = spec.get("labels") or []
    if isinstance(labels, str):
        labels = [s.strip() for s in labels.replace("，", ",").split(",") if s.strip()]

    img = Image.new("RGBA", (W * SS, H * SS), WHITE + (255,))
    # Ctx stays in final-resolution coordinates; Pen scales by SS internally.
    ctx = Ctx(img, W, H, seed, labels)
    ctx.hide_character = bool(spec.get("hide_character"))
    ctx.expression = spec.get("expression") or "blank"
    layers_mode = bool(spec.get("layers"))
    path = spec.get("out")
    if layers_mode:
        ctx.layers_mode = True
        if path:
            ctx.layers_dir = path + ".layers"
            os.makedirs(ctx.layers_dir, exist_ok=True)
    SCENES[scene](ctx)
    composite = img
    if layers_mode:
        composite = img.copy()
        for entry in ctx._layer_order:
            layer_img = entry.get("_img")
            if layer_img is not None:
                composite.alpha_composite(layer_img)
    out = composite.convert("RGB").resize((W, H), Image.LANCZOS)
    if path:
        os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
        out.save(path, "PNG")
        if layers_mode:
            os.makedirs(ctx.layers_dir, exist_ok=True)
            base_out = img.convert("RGB").resize((W, H), Image.LANCZOS)
            base_out.save(os.path.join(ctx.layers_dir, "base.png"), "PNG")
            manifest = {
                "version": 1,
                "scene": scene,
                "base": {"file": "base.png", "width": W, "height": H},
                "elements": list(ctx.layers),
            }
            with open(path + ".elements.json", "w", encoding="utf-8") as fh:
                json.dump(manifest, fh, ensure_ascii=False)
        if ctx.rig:
            rig = dict(ctx.rig)
            rig["scene"] = scene
            rig["motion"] = "idle" if scene in HAND_PROP_SCENES else MOTION_BY_POSE.get(rig["pose"], "idle")
            with open(path + ".rig.json", "w", encoding="utf-8") as fh:
                json.dump(rig, fh, ensure_ascii=False)
    return out, scene


def make_sheet(path, cols=4):
    names = [name for name in SCENES.keys() if name != "cast"]
    tw, th = 405, 720
    rows = math.ceil(len(names) / cols)
    sheet = Image.new("RGB", (cols * tw, rows * th), WHITE)
    d = ImageDraw.Draw(sheet)
    for i, name in enumerate(names):
        img, _ = render_one({"scene": name, "width": tw, "height": th, "seed": i})
        x, y = (i % cols) * tw, (i // cols) * th
        sheet.paste(img, (x, y))
        d.rectangle([x, y, x + tw - 1, y + th - 1], outline=(220, 220, 220))
        d.text((x + 12, y + 10), name, font=font(22), fill=(120, 120, 120))
    sheet.save(path, "PNG")
    return path


def _file_sha256(path):
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def _scene_meta_payload():
    return {
        key: {"name": value[0], "defaults": list(value[1])}
        for key, value in SCENE_META.items()
    }


def run_check():
    """Self-check the engine contract: scenes, defaults, determinism, hide_character, rig."""
    issues = []
    warnings = []
    public = [sid for sid in SCENES if sid != "cast"]
    if "cast" not in SCENES:
        issues.append("missing cast QA scene")
    if len(public) != 20:
        issues.append(f"expected 20 public scenes, found {len(public)}")
    missing_meta = sorted(set(public) - set(SCENE_META))
    extra_meta = sorted(set(SCENE_META) - set(public))
    if missing_meta:
        issues.append(f"scenes without metadata: {missing_meta}")
    if extra_meta:
        issues.append(f"metadata without scene: {extra_meta}")
    for sid in public:
        entry = SCENE_META.get(sid)
        if not entry:
            continue
        name, defaults = entry
        if not name:
            issues.append(f"{sid}: empty scene name")
        if not 2 <= len(defaults) <= 3:
            issues.append(f"{sid}: expected 2-3 default labels, got {len(defaults)}")
        if len(set(defaults)) != len(defaults):
            issues.append(f"{sid}: duplicate default labels")
        for label in defaults:
            if not 2 <= len(label) <= 8:
                issues.append(f"{sid}: label {label!r} is outside 2-8 characters")
    for expression in EXPRESSIONS:
        if expression not in FACE_SPECS:
            issues.append(f"expression {expression!r} has no face spec")
    for expression in FACE_SPECS:
        if expression not in EXPRESSIONS:
            issues.append(f"face spec {expression!r} is not exposed")
    for pose in POSES:
        if pose not in MOTION_BY_POSE:
            issues.append(f"pose {pose!r} has no motion mapping")
    font_path = resolve_font_path()
    if not font_path:
        warnings.append("no CJK font found; labels fall back to Pillow's Latin default")
    checks = {
        "scenes_complete": not missing_meta and not extra_meta and len(public) == 20,
        "scene_meta": all(
            bool(entry) and bool(entry[0]) and 2 <= len(entry[1]) <= 3
            and len(set(entry[1])) == len(entry[1])
            and all(2 <= len(label) <= 8 for label in entry[1])
            for entry in SCENE_META.values()
        ),
        "expressions": all(expression in FACE_SPECS for expression in EXPRESSIONS),
        "poses": all(pose in MOTION_BY_POSE for pose in POSES),
        "font": bool(font_path),
        "deterministic": False,
        "hide_character": False,
        "rig": False,
        "layers": False,
        "elements": False,
    }
    with tempfile.TemporaryDirectory(prefix="stick-check-") as tmp:
        base = {
            "scene": "bulb",
            "width": 180,
            "height": 320,
            "seed": 3,
            "labels": ["想法", "一句话"],
        }
        first = os.path.join(tmp, "a.png")
        second = os.path.join(tmp, "b.png")
        hidden = os.path.join(tmp, "hidden.png")
        render_one({**base, "out": first})
        render_one({**base, "out": second})
        checks["deterministic"] = (
            os.path.isfile(first)
            and os.path.isfile(second)
            and _file_sha256(first) == _file_sha256(second)
        )
        if not checks["deterministic"]:
            issues.append("same scene/seed/size/labels produced different pixels")
        _, hidden_scene = render_one({**base, "out": hidden, "hide_character": True})
        checks["hide_character"] = (
            hidden_scene == "bulb"
            and os.path.isfile(hidden)
            and _file_sha256(hidden) != _file_sha256(first)
        )
        if not checks["hide_character"]:
            issues.append("hide_character did not change the rendered image")
        rig_file = hidden + ".rig.json"
        if os.path.isfile(rig_file):
            try:
                with open(rig_file, "r", encoding="utf-8") as fh:
                    rig = json.load(fh)
                checks["rig"] = all(
                    key in rig for key in ("cx", "foot", "height", "pose", "facing", "bbox")
                )
            except (OSError, ValueError):
                checks["rig"] = False
        if not checks["rig"]:
            issues.append("rig sidecar is missing or incomplete")
        layers_ok = True
        for idx, sid in enumerate(public):
            layer_out = os.path.join(tmp, f"layers-{sid}.png")
            render_one({
                "scene": sid,
                "width": 180,
                "height": 320,
                "seed": idx + 1,
                "labels": ["测试", "配图"],
                "layers": True,
                "out": layer_out,
            })
            manifest_file = layer_out + ".elements.json"
            layer_dir = layer_out + ".layers"
            if not os.path.isfile(manifest_file) or not os.path.isdir(layer_dir):
                layers_ok = False
                issues.append(f"{sid}: layers mode did not write elements.json/layers dir")
                continue
            try:
                with open(manifest_file, "r", encoding="utf-8") as fh:
                    manifest = json.load(fh)
            except (OSError, ValueError):
                layers_ok = False
                issues.append(f"{sid}: elements.json is unreadable")
                continue
            base_file = os.path.join(layer_dir, manifest.get("base", {}).get("file", ""))
            if not os.path.isfile(base_file) or os.path.getsize(base_file) <= 0:
                layers_ok = False
                issues.append(f"{sid}: base layer is missing")
            entries = manifest.get("elements", [])
            non_char = [item for item in entries if item.get("kind") != "character"]
            if len(non_char) < 2:
                layers_ok = False
                issues.append(f"{sid}: expected >=2 non-character element layers, got {len(non_char)}")
            for item in entries:
                item_file = os.path.join(layer_dir, str(item.get("file", "")))
                if not os.path.isfile(item_file) or os.path.getsize(item_file) <= 0:
                    layers_ok = False
                    issues.append(f"{sid}: element layer {item.get('id')} is missing/empty")
        det_a = os.path.join(tmp, "layers-det-a.png")
        det_b = os.path.join(tmp, "layers-det-b.png")
        det_spec = {"scene": "bulb", "width": 180, "height": 320, "seed": 3, "labels": ["想法", "一句话"], "layers": True}
        render_one({**det_spec, "out": det_a})
        render_one({**det_spec, "out": det_b})
        elements_det = (
            os.path.isfile(det_a)
            and os.path.isfile(det_b)
            and _file_sha256(det_a) == _file_sha256(det_b)
            and os.path.isfile(os.path.join(det_a + ".layers", "base.png"))
            and os.path.isfile(os.path.join(det_b + ".layers", "base.png"))
            and _file_sha256(os.path.join(det_a + ".layers", "base.png")) == _file_sha256(os.path.join(det_b + ".layers", "base.png"))
        )
        checks["layers"] = layers_ok
        checks["elements"] = layers_ok and elements_det
        if not checks["layers"]:
            issues.append("layer self-check failed for one or more scenes")
        if not checks["elements"]:
            issues.append("layer elements are not deterministic")
    payload = {
        "ok": not issues,
        "engine": "stick_illustration",
        "fingerprint": _file_sha256(os.path.abspath(__file__))[:16],
        "scenes": len(public),
        "sceneMeta": _scene_meta_payload(),
        "expressions": list(EXPRESSIONS),
        "poses": sorted(POSES.keys()),
        "motions": sorted(set(MOTION_BY_POSE.values())),
        "motionFrames": MOTION_FRAMES,
        "font": {"ok": bool(font_path), "path": font_path or ""},
        "checks": checks,
        "issues": issues,
        "warnings": warnings,
    }
    print(json.dumps(payload, ensure_ascii=False))
    if issues:
        raise SystemExit(1)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--spec")
    ap.add_argument("--scene")
    ap.add_argument("--out")
    ap.add_argument("--width", type=int, default=1080)
    ap.add_argument("--height", type=int, default=1920)
    ap.add_argument("--labels", default="")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--sheet")
    ap.add_argument("--check", action="store_true", help="run engine self-checks and print JSON")
    ap.add_argument("--layers", action="store_true", help="write element layers and elements.json manifest")
    args = ap.parse_args()

    if args.check:
        run_check()
        return

    if args.sheet:
        make_sheet(args.sheet)
        print(json.dumps({"ok": True, "sheet": args.sheet, "scenes": list(SCENES)}, ensure_ascii=False))
        return

    if args.spec:
        with open(args.spec, "r", encoding="utf-8") as fh:
            spec = json.load(fh)
        results = []
        for item in spec.get("items", []):
            _, scene = render_one(item)
            results.append({"scene": scene, "out": item.get("out")})
        print(json.dumps({"ok": True, "items": results}, ensure_ascii=False))
        return

    if not args.scene or not args.out:
        ap.error("需要 --scene 与 --out，或 --spec，或 --sheet，或 --check")
    _, scene = render_one({
        "scene": args.scene,
        "out": args.out,
        "width": args.width,
        "height": args.height,
        "labels": args.labels,
        "seed": args.seed,
        "layers": bool(args.layers),
    })
    print(json.dumps({"ok": True, "scene": scene, "out": args.out}, ensure_ascii=False))


if __name__ == "__main__":
    main()
