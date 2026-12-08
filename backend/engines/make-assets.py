"""生成演示用素材：数字人形象（透明背景 PNG）与画面模板背景。"""
import math
import os
import random
from PIL import Image, ImageDraw, ImageFilter

# backend/engines/<script>.py -> repository root
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.environ.get("VOICESTAGE_DATA")
MEDIA = os.path.join(os.path.abspath(DATA), "media") if DATA else os.path.join(ROOT, "data", "media")
AVATAR_DIR = os.path.join(MEDIA, "avatars")
BG_DIR = os.path.join(MEDIA, "backgrounds")
os.makedirs(AVATAR_DIR, exist_ok=True)
os.makedirs(BG_DIR, exist_ok=True)

W, H = 720, 960
CX = W // 2
HEAD_R = 148
HEAD_CY = 372

AVATARS = [
    # id, skin, hair, cloth, accent, hair_style, accessory
    ("av_linlan", (242, 208, 184), (52, 38, 34), "#E05A3E", "#FF6B4A", "long", "none"),
    ("av_chenmo", (232, 196, 168), (30, 29, 33), "#2E4A68", "#4FA8FF", "short", "glasses"),
    ("av_surui", (244, 208, 184), (74, 48, 34), "#7A5B2E", "#E8B44C", "bun", "earring"),
    ("av_ayou", (246, 210, 188), (98, 64, 42), "#3F7A5E", "#7BD3A8", "ponytail", "none"),
    ("av_zhouye", (236, 200, 172), (26, 25, 29), "#3A3550", "#B18CFF", "messy", "glasses"),
    ("av_aurora", (238, 198, 176), (122, 68, 88), "#5A2E4A", "#FF7AB6", "long", "earring"),
]


def hair_back(d, style, hair):
    if style in ("long", "ponytail"):
        d.rounded_rectangle([CX - 178, HEAD_CY - 190, CX + 178, 800], radius=110, fill=hair)
    if style == "bun":
        d.ellipse([CX - 168, HEAD_CY - 196, CX + 168, HEAD_CY + 210], fill=hair)
        d.ellipse([CX - 74, HEAD_CY - 272, CX + 74, HEAD_CY - 132], fill=hair)
    if style == "ponytail":
        d.ellipse([CX + 120, HEAD_CY - 40, CX + 300, HEAD_CY + 300], fill=hair)
    if style == "messy":
        d.ellipse([CX - 172, HEAD_CY - 200, CX + 172, HEAD_CY + 120], fill=hair)


def hair_front(d, style, hair):
    # hair cap over the top of the head, leaving the face visible
    d.ellipse([CX - HEAD_R - 12, HEAD_CY - HEAD_R - 46, CX + HEAD_R + 12, HEAD_CY - HEAD_R + 112], fill=hair)
    if style == "messy":
        for i in range(7):
            px = CX - 132 + i * 44
            d.polygon([(px, HEAD_CY - HEAD_R + 6), (px + 34, HEAD_CY - HEAD_R - 60), (px + 64, HEAD_CY - HEAD_R + 14)], fill=hair)
    if style == "short":
        d.polygon([(CX - 120, HEAD_CY - 60), (CX - 60, HEAD_CY - 120), (CX + 40, HEAD_CY - 96), (CX + 110, HEAD_CY - 40), (CX + 60, HEAD_CY - 60)], fill=hair)


def hex_rgb(value):
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def draw_avatar(avatar_id, skin, hair, cloth, accent, hair_style, accessory):
    cloth = hex_rgb(cloth)
    accent = hex_rgb(accent)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    skin_dark = tuple(max(0, c - 18) for c in skin)
    skin_light = tuple(min(255, c + 8) for c in skin)

    hair_back(d, hair_style, hair)

    # torso / shoulders
    d.ellipse([CX - 292, 612, CX + 292, 1250], fill=cloth)
    # neck
    d.rounded_rectangle([CX - 50, 480, CX + 50, 640], radius=40, fill=skin_dark)
    # collar
    d.arc([CX - 118, 596, CX + 118, 726], 200, 340, fill=accent, width=9)
    d.arc([CX - 150, 610, CX + 150, 780], 205, 335, fill=tuple(max(0, c - 26) for c in cloth), width=5)

    # head
    d.ellipse([CX - HEAD_R, HEAD_CY - HEAD_R, CX + HEAD_R, HEAD_CY + HEAD_R], fill=skin)
    d.ellipse([CX - HEAD_R + 20, HEAD_CY - HEAD_R + 60, CX + 60, HEAD_CY + 20], fill=skin_light + (0,)) if False else None
    # ears
    d.ellipse([CX - HEAD_R - 20, HEAD_CY - 44, CX - HEAD_R + 22, HEAD_CY + 44], fill=skin_dark)
    d.ellipse([CX + HEAD_R - 22, HEAD_CY - 44, CX + HEAD_R + 20, HEAD_CY + 44], fill=skin_dark)

    hair_front(d, hair_style, hair)

    # eyes
    eye_y = HEAD_CY - 6
    for sign in (-1, 1):
        ex = CX + sign * 58
        d.ellipse([ex - 20, eye_y - 14, ex + 20, eye_y + 14], fill=(252, 250, 246))
        d.ellipse([ex - 9, eye_y - 9, ex + 9, eye_y + 9], fill=(40, 34, 32))
        d.ellipse([ex - 3, eye_y - 7, ex + 5, eye_y + 1], fill=(255, 255, 255))
    # nose
    d.line([(CX + 2, eye_y + 8), (CX - 8, eye_y + 46), (CX + 12, eye_y + 48)], fill=skin_dark, width=5)
    # mouth
    d.arc([CX - 36, eye_y + 58, CX + 36, eye_y + 110], 18, 162, fill=(176, 92, 88), width=7)

    if accessory == "glasses":
        for sign in (-1, 1):
            ex = CX + sign * 58
            d.rounded_rectangle([ex - 44, eye_y - 34, ex + 44, eye_y + 28], radius=14, outline=(38, 38, 44), width=6)
        d.line([(CX - 14, eye_y - 4), (CX + 14, eye_y - 4)], fill=(38, 38, 44), width=6)
    if accessory == "earring":
        for sign in (-1, 1):
            ex = CX + sign * (HEAD_R + 2)
            d.ellipse([ex - 10, eye_y + 42, ex + 10, eye_y + 64], fill=accent)

    rig_dir = os.path.join(AVATAR_DIR, "rig")
    os.makedirs(rig_dir, exist_ok=True)
    base_no_brow = img.copy()
    base_no_brow.save(os.path.join(rig_dir, f"{avatar_id}-base.png"))

    # brows live on their own layer so the animator can raise them
    brow_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bd = ImageDraw.Draw(brow_layer)
    for sign in (-1, 1):
        ex = CX + sign * 58
        bd.arc([ex - 30, eye_y - 58, ex + 30, eye_y - 22], 195, 345, fill=hair, width=8)
    brow_layer.save(os.path.join(rig_dir, f"{avatar_id}-brow.png"))

    img = Image.alpha_composite(img, brow_layer)

    # soft accent rim light on the hair edge
    rim = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rim)
    rd.arc([CX - HEAD_R - 36, HEAD_CY - HEAD_R - 62, CX + HEAD_R + 36, HEAD_CY + HEAD_R + 40], 296, 44,
           fill=accent + (170,), width=11)
    img = Image.alpha_composite(img, rim.filter(ImageFilter.GaussianBlur(2.2)))
    img.save(os.path.join(AVATAR_DIR, f"{avatar_id}.png"))


def gradient(size, top, bottom):
    w, h = size
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(1, h - 1)
        color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        d.line([(0, y), (w, y)], fill=color)
    return img


def draw_background(name, top, bottom, glow, grid=False, warm=False):
    w, h = 1080, 1920
    base = gradient((w, h), top, bottom).convert("RGBA")

    glow_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow_img)
    cx, cy, r = int(w * 0.5), int(h * 0.34), int(w * 0.7)
    for i in range(40, 0, -1):
        rr = int(r * i / 40)
        alpha = int(3 + (40 - i) * 1.1)
        gd.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=glow + (alpha,))
    glow_img = glow_img.filter(ImageFilter.GaussianBlur(80))
    base = Image.alpha_composite(base, glow_img)

    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    if grid:
        for x in range(0, w, 90):
            od.line([(x, 0), (x, h)], fill=(255, 255, 255, 9), width=1)
        for y in range(0, h, 90):
            od.line([(0, y), (w, y)], fill=(255, 255, 255, 9), width=1)

    # bottom gradient for subtitle legibility
    bottom = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bottom)
    for y in range(h - 760, h):
        t = (y - (h - 760)) / 760
        bd.line([(0, y), (w, y)], fill=(0, 0, 0, int(120 * t ** 1.4)))
    overlay = Image.alpha_composite(overlay, bottom)

    # vignette corners
    vign = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    vd = ImageDraw.Draw(vign)
    vd.rectangle([0, 0, w, 260], fill=(0, 0, 0, 46))
    vd.rectangle([0, 0, 220, h], fill=(0, 0, 0, 30))
    vd.rectangle([w - 220, 0, w, h], fill=(0, 0, 0, 30))
    overlay = Image.alpha_composite(overlay, vign.filter(ImageFilter.GaussianBlur(90)))
    base = Image.alpha_composite(base, overlay)

    noise = Image.effect_noise((w, h), 16).convert("L")
    noise_rgba = Image.merge("RGBA", (noise, noise, noise, Image.new("L", (w, h), 8)))
    base = Image.alpha_composite(base, noise_rgba)

    base.convert("RGB").save(os.path.join(BG_DIR, f"{name}.png"))


def main():
    for av in AVATARS:
        draw_avatar(*av)
    draw_background("bg-impact", (18, 19, 24), (8, 8, 10), (255, 96, 62), grid=True)
    draw_background("bg-cinema", (11, 26, 44), (4, 8, 14), (70, 140, 220))
    draw_background("bg-paper", (240, 233, 220), (212, 200, 180), (232, 180, 76), warm=True)
    draw_background("bg-neon", (28, 13, 46), (9, 6, 16), (150, 90, 255), grid=True)
    print("assets written to", MEDIA)


if __name__ == "__main__":
    main()
