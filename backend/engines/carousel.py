#!/usr/bin/env python3
"""Compose a Xiaohongshu-style carousel (图文版) from a spoken script + its illustrations.

Each page is 1080x1440: a 1:1 hand-drawn illustration on top, the matching
sentence underneath in clean type. Cover page + one page per shot + closing CTA.

Usage: python backend/engines/carousel.py --spec spec.json
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1440
MARGIN = 90
INK = (30, 30, 30)
MUTED = (122, 118, 110)
RED = (214, 74, 52)
LINE = (228, 224, 216)
BRAND = (150, 146, 138)

FONT_TITLE = ["C:/Windows/Fonts/simhei.ttf", "C:/Windows/Fonts/msyhbd.ttc"]
FONT_BODY = ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"]
FONT_HAND = ["C:/Windows/Fonts/simkai.ttf", "C:/Windows/Fonts/msyh.ttc"]

_cache: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def font(kind: str, size: int):
    key = (kind, size)
    if key in _cache:
        return _cache[key]
    for path in {"title": FONT_TITLE, "body": FONT_BODY, "hand": FONT_HAND}[kind]:
        if os.path.exists(path):
            try:
                _cache[key] = ImageFont.truetype(path, size)
                return _cache[key]
            except OSError:
                continue
    _cache[key] = ImageFont.load_default()
    return _cache[key]


NO_LINE_START = "，。！？、；：）】」”’,.!?;:)]}"
NO_LINE_END = "（【「“‘([{"


def wrap(draw, text: str, f, max_w: int, max_lines: int = 99) -> list[str]:
    text = text.replace("\r", "").replace("\n", " ")
    lines: list[str] = []
    cur = ""
    for ch in text:
        trial = cur + ch
        if draw.textlength(trial, font=f) <= max_w or not cur:
            cur = trial
            continue
        if ch in NO_LINE_START:
            cur += ch
            lines.append(cur)
            cur = ""
            continue
        # avoid leaving an opening bracket at the end of a line
        while cur and cur[-1] in NO_LINE_END:
            ch = cur[-1] + ch
            cur = cur[:-1]
        lines.append(cur)
        cur = ch
        if len(lines) >= max_lines:
            break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    if len(lines) == max_lines and "".join(lines) != text:
        lines[-1] = lines[-1][: max(1, len(lines[-1]) - 1)] + "…"
    return lines


def fit(draw, text: str, kind: str, sizes: list[int], max_w: int, max_lines: int):
    for size in sizes:
        f = font(kind, size)
        lines = wrap(draw, text, f, max_w, max_lines)
        if len(lines) <= max_lines:
            return f, lines
    return font(kind, sizes[-1]), wrap(draw, text, font(kind, sizes[-1]), max_w, max_lines)


def draw_underline(draw, x0: int, x1: int, y: int, color=RED, width=6, seed=7):
    rng = random.Random(seed)
    phase = rng.uniform(0, 6.28)
    pts = []
    for i in range(41):
        t = i / 40
        x = x0 + (x1 - x0) * t
        yy = y + 3.2 * math.sin(t * 7 + phase) + rng.uniform(-0.6, 0.6)
        pts.append((x, yy))
    draw.line(pts, fill=color, width=width, joint="curve")


def load_art(path: str, box_w: int, box_h: int) -> Image.Image:
    """Trim the white margins of an illustration, then fit it into the box."""
    im = Image.open(path).convert("RGB")
    mask = im.convert("L").point(lambda v: 255 if v < 244 else 0)
    bbox = mask.getbbox()
    if bbox:
        pad = 18
        bbox = (
            max(0, bbox[0] - pad),
            max(0, bbox[1] - pad),
            min(im.width, bbox[2] + pad),
            min(im.height, bbox[3] + pad),
        )
        im = im.crop(bbox)
    scale = min(box_w / im.width, box_h / im.height)
    return im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.LANCZOS)


def paste_art(img: Image.Image, path: str, box: tuple[int, int, int, int]) -> None:
    x, y, bw, bh = box
    art = load_art(path, bw, bh)
    img.paste(art, (x + (bw - art.width) // 2, y + (bh - art.height) // 2))


def base_page() -> Image.Image:
    return Image.new("RGB", (W, H), (255, 255, 255))


def page_header(draw, index: int, total: int, brand: str):
    draw.text((MARGIN, 84), f"{index:02d}", font=font("body", 30), fill=RED)
    draw.text((MARGIN + 56, 88), f"/ {total:02d}", font=font("body", 22), fill=BRAND)
    wm = brand or ""
    if wm:
        tw = draw.textlength(wm, font=font("body", 22))
        draw.text((W - MARGIN - tw, 90), wm, font=font("body", 22), fill=BRAND)


def content_page(spec: dict, item: dict, index: int, total: int) -> Image.Image:
    img = base_page()
    d = ImageDraw.Draw(img)
    page_header(d, index, total, spec.get("brand", ""))

    art_path = item.get("image")
    if art_path and os.path.exists(art_path):
        paste_art(img, art_path, (MARGIN, 130, W - MARGIN * 2, 900))

    f, lines = fit(d, item.get("text", ""), "body", [42, 38, 34, 30], W - MARGIN * 2, 4)
    y = 1074
    for line in lines:
        d.text((MARGIN, y), line, font=f, fill=INK)
        y += int(f.size * 1.55)

    d.line([(MARGIN, H - 96), (W - MARGIN, H - 96)], fill=LINE, width=2)
    label = item.get("label") or ""
    if label:
        d.text((MARGIN, H - 74), label, font=font("hand", 26), fill=MUTED)
    num = f"{index:02d} / {total:02d}"
    tw = d.textlength(num, font=font("body", 22))
    d.text((W - MARGIN - tw, H - 72), num, font=font("body", 22), fill=BRAND)
    return img


def cover_page(spec: dict, total: int) -> Image.Image:
    img = base_page()
    d = ImageDraw.Draw(img)
    brand = spec.get("brand", "")
    d.text((MARGIN, 96), brand, font=font("body", 26), fill=BRAND)
    tag = "手绘口播 · 图文版"
    tw = d.textlength(tag, font=font("hand", 26))
    d.text((W - MARGIN - tw, 96), tag, font=font("hand", 26), fill=RED)

    f, lines = fit(d, spec.get("title", ""), "title", [76, 66, 58, 52], W - MARGIN * 2, 3)
    y = 300
    max_w = 0
    for line in lines:
        d.text((MARGIN, y), line, font=f, fill=INK)
        max_w = max(max_w, d.textlength(line, font=f))
        y += int(f.size * 1.28)
    draw_underline(d, MARGIN, MARGIN + min(max_w, 560), y + 6)

    hook = spec.get("hook", "")
    if hook:
        hf, hlines = fit(d, hook, "body", [36, 32, 28], W - MARGIN * 2, 3)
        hy = y + 56
        for line in hlines:
            d.text((MARGIN, hy), line, font=hf, fill=(96, 92, 86))
            hy += int(hf.size * 1.7)

    # a small hand-drawn character as the cover mark
    art = spec.get("cover_image")
    if art and os.path.exists(art):
        paste_art(img, art, (MARGIN + 120, H - 700, 660, 560))

    d.text((MARGIN, H - 150), f"共 {total} 页 · 左滑查看", font=font("body", 28), fill=MUTED)
    return img


def closing_page(spec: dict, total: int) -> Image.Image:
    img = base_page()
    d = ImageDraw.Draw(img)
    tag = "手绘口播 · 图文版"
    tw = d.textlength(tag, font=font("hand", 26))
    d.text((W - MARGIN - tw, 96), tag, font=font("hand", 26), fill=RED)
    cta = spec.get("cta") or "关注我，下一条继续拆"
    f, lines = fit(d, cta, "title", [64, 56, 48], W - MARGIN * 2, 4)
    total_h = len(lines) * int(f.size * 1.35)
    y = (H - total_h) // 2 - 60
    for line in lines:
        tw = d.textlength(line, font=f)
        d.text(((W - tw) / 2, y), line, font=f, fill=INK)
        y += int(f.size * 1.35)
    draw_underline(d, W // 2 - 180, W // 2 + 180, y + 10, color=RED, width=5)
    brand = spec.get("brand", "")
    if brand:
        tw = d.textlength(brand, font=font("body", 34))
        d.text(((W - tw) / 2, y + 70), brand, font=font("body", 34), fill=MUTED)
    hint = "关注 · 收藏 · 转发"
    tw = d.textlength(hint, font=font("hand", 30))
    d.text(((W - tw) / 2, y + 140), hint, font=font("hand", 30), fill=BRAND)
    return img


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--spec", required=True)
    args = ap.parse_args()
    with open(args.spec, "r", encoding="utf-8") as fh:
        spec = json.load(fh)

    items = spec.get("pages", [])
    total = len(items) + 2  # cover + closing
    out_dir = spec["out_dir"]
    os.makedirs(out_dir, exist_ok=True)
    written = []

    cover = cover_page(spec, total)
    p = os.path.join(out_dir, "page-01.png")
    cover.save(p, "PNG")
    written.append(p)

    for i, item in enumerate(items):
        page = content_page(spec, item, i + 2, total)
        p = os.path.join(out_dir, f"page-{i + 2:02d}.png")
        page.save(p, "PNG")
        written.append(p)

    closing = closing_page(spec, total)
    p = os.path.join(out_dir, f"page-{total:02d}.png")
    closing.save(p, "PNG")
    written.append(p)

    print(json.dumps({"ok": True, "pages": written, "count": len(written)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
