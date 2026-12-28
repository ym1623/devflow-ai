#!/usr/bin/env python3
"""Self-owned headless storyboard motion renderer (Python + Pillow).

Reads a versioned MotionTimeline JSON and writes RGBA frame sequences
(``frame-00001.png``...) plus ``meta.json``. It only interprets a fixed
animation enum; it never evaluates user expressions or touches the network.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import shutil
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ANIMATIONS = {
    "none", "fade", "slide-up", "slide-left", "slide-right", "scale-in",
    "wipe", "typewriter", "highlight", "underline", "pulse", "count-up",
    "progress", "arrow-draw", "path-draw", "stamp",
}
TRANSITIONS = {"fade", "slide", "zoom", "wipe"}
KINDS = {"background", "image", "shape", "text", "badge", "metric", "line", "arrow", "character"}
FONT_CANDIDATES = [
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/simhei.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
]
_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}
_ASSET_CACHE: dict[str, Image.Image] = {}
_LAYER_CACHE: dict[str, Image.Image] = {}


def parse_color(value, default=(255, 255, 255)):
    if isinstance(value, (list, tuple)) and len(value) >= 3:
        return tuple(int(max(0, min(255, v))) for v in value[:3])
    text = str(value or "").strip().lstrip("#")
    if len(text) == 3:
        text = "".join(ch * 2 for ch in text)
    if len(text) == 8:
        text = text[:6]
    if len(text) == 6:
        try:
            return tuple(int(text[index:index + 2], 16) for index in (0, 2, 4))
        except ValueError:
            return default
    if text in ("white", "black"):
        return (255, 255, 255) if text == "white" else (0, 0, 0)
    return default


def parse_color_alpha(value, default=(255, 255, 255, 255)):
    if isinstance(value, (list, tuple)):
        if len(value) >= 4:
            return tuple(int(max(0, min(255, v))) for v in value[:4])
        if len(value) >= 3:
            return tuple(int(max(0, min(255, v))) for v in value[:3]) + (255,)
    text = str(value or "").strip().lstrip("#")
    if len(text) == 3:
        text = "".join(ch * 2 for ch in text)
    if len(text) == 8:
        try:
            return tuple(int(text[index:index + 2], 16) for index in (0, 2, 4, 6))
        except ValueError:
            return default
    if len(text) == 6:
        try:
            return tuple(int(text[index:index + 2], 16) for index in (0, 2, 4)) + (255,)
        except ValueError:
            return default
    if text in ("white", "black"):
        value = 255 if text == "white" else 0
        return (value, value, value, 255)
    return default


def load_font(path: str, size: int):
    key = (path or "", max(8, int(size)))
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    chosen = None
    candidates = [path] if path else []
    candidates += [item for item in FONT_CANDIDATES if item not in candidates]
    for candidate in candidates:
        if not candidate or not os.path.isfile(candidate):
            continue
        try:
            chosen = ImageFont.truetype(candidate, key[1])
            break
        except OSError:
            continue
    if chosen is None:
        chosen = ImageFont.load_default()
    _FONT_CACHE[key] = chosen
    return chosen


def clamp01(value: float) -> float:
    return 0.0 if value < 0 else 1.0 if value > 1 else value


def ease_out(value: float) -> float:
    value = clamp01(value)
    return 1 - (1 - value) ** 3


def ease_back(value: float) -> float:
    value = clamp01(value)
    c1 = 1.70158
    c3 = c1 + 1
    return 1 + c3 * (value - 1) ** 3 + c1 * (value - 1) ** 2


def safe_int(value, default=0) -> int:
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return default


def validate_timeline(timeline) -> list[str]:
    issues: list[str] = []
    if not isinstance(timeline, dict):
        return ["timeline must be an object"]
    if timeline.get("version") != 1:
        issues.append("timeline.version must be 1")
    if timeline.get("style") is not None and timeline.get("style") not in ("business", "sketch", "auto"):
        issues.append("timeline.style invalid")
    width = timeline.get("width")
    height = timeline.get("height")
    if not isinstance(width, (int, float)) or width <= 0 or not isinstance(height, (int, float)) or height <= 0:
        issues.append("timeline width/height invalid")
    window = timeline.get("window")
    if not isinstance(window, dict) or not isinstance(window.get("duration"), (int, float)) or window.get("duration") <= 0:
        issues.append("timeline.window.duration invalid")
    transition = timeline.get("transition")
    if transition is not None:
        if not isinstance(transition, dict):
            issues.append("timeline.transition invalid")
        else:
            if transition.get("in") not in TRANSITIONS:
                issues.append("timeline.transition.in invalid")
            if transition.get("out") not in TRANSITIONS:
                issues.append("timeline.transition.out invalid")
    elements = timeline.get("elements")
    if not isinstance(elements, list):
        issues.append("timeline.elements must be an array")
        return issues
    if not elements:
        issues.append("timeline.elements is empty")
    if len(elements) > 60:
        issues.append("timeline.elements exceeds 60")
    for index, element in enumerate(elements):
        if not isinstance(element, dict):
            issues.append(f"element[{index}] must be an object")
            continue
        if not element.get("id"):
            issues.append(f"element[{index}] missing id")
        if element.get("kind") not in KINDS:
            issues.append(f"element[{index}] invalid kind")
        if element.get("animation") not in ANIMATIONS:
            issues.append(f"element[{index}] invalid animation")
        if element.get("emphasis") is not None and element.get("emphasis") not in ANIMATIONS:
            issues.append(f"element[{index}] invalid emphasis")
        for field in ("x", "y", "w", "h"):
            if not isinstance(element.get(field), (int, float)):
                issues.append(f"element[{index}].{field} must be numeric")
        if safe_int(element.get("w")) <= 0 or safe_int(element.get("h")) <= 0:
            issues.append(f"element[{index}] has non-positive size")
    return issues


def load_asset(layers_dir: str, asset: str):
    if not asset:
        return None
    path = asset if os.path.isabs(asset) else os.path.join(layers_dir or "", asset)
    cached = _ASSET_CACHE.get(path)
    if cached is not None:
        return cached
    try:
        image = Image.open(path).convert("RGBA")
        _ASSET_CACHE[path] = image
        return image
    except Exception:  # noqa: BLE001 - missing asset degrades to shape/text fallback
        return None


def composite_clipped(frame: Image.Image, layer: Image.Image, x: int, y: int):
    if layer.width <= 0 or layer.height <= 0:
        return
    frame_w, frame_h = frame.size
    left = max(0, x)
    top = max(0, y)
    right = min(frame_w, x + layer.width)
    bottom = min(frame_h, y + layer.height)
    if right <= left or bottom <= top:
        return
    crop = layer.crop((left - x, top - y, right - x, bottom - y))
    frame.alpha_composite(crop, (left, top))


def with_alpha(layer: Image.Image, alpha: float):
    alpha = clamp01(alpha)
    if alpha >= 0.999:
        return layer
    copy = layer.copy()
    channel = copy.getchannel("A").point(lambda value: int(value * alpha))
    copy.putalpha(channel)
    return copy


def render_text_layer(element: dict, font_path: str, default_font_size: int):
    width = max(1, safe_int(element.get("w")))
    height = max(1, safe_int(element.get("h")))
    style = element.get("style") or {}
    font_size = max(8, safe_int(style.get("fontSize"), default_font_size))
    font = load_font(font_path, font_size)
    color = parse_color(style.get("color"), (255, 255, 255))
    lines = element.get("textLines")
    if not isinstance(lines, list) or not lines:
        text = str(element.get("text") or "")
        lines = [text] if text else []
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    lh_factor = float(style.get("lineHeight") or 1.35)
    if lh_factor <= 0:
        lh_factor = 1.35
    line_height = font_size * lh_factor
    total = line_height * len(lines)
    y = max(0, (height - total) / 2)
    align = style.get("align", "left")
    stroke = 1 if style.get("bold") else 0
    bullet_color = style.get("bulletColor")
    bullet_inset = max(0, safe_int(style.get("bulletInset"), 0)) if bullet_color else 0
    bullet_rgb = parse_color_alpha(bullet_color, (255, 90, 60, 255)) if bullet_color else None
    for line_index, line in enumerate(lines):
        bbox = draw.textbbox((0, 0), str(line), font=font, stroke_width=stroke)
        text_w = bbox[2] - bbox[0]
        if align == "center":
            x = (width - text_w) / 2
        elif align == "right":
            x = width - text_w - 4
        else:
            x = 4 + bullet_inset
        if bullet_rgb and line_index == 0:
            radius = max(2, min(7, int(round(font_size * 0.18))))
            center_x = max(4 + radius, bullet_inset * 0.5)
            center_y = y + line_height / 2
            draw.ellipse(
                [center_x - radius, center_y - radius, center_x + radius, center_y + radius],
                fill=bullet_rgb[:3] + (255,),
            )
        draw.text((x, y), str(line), font=font, fill=color + (255,), stroke_width=stroke, stroke_fill=color + (255,))
        y += line_height
    return layer


def render_metric_layer(element: dict, font_path: str, default_font_size: int, progress: float):
    width = max(1, safe_int(element.get("w")))
    height = max(1, safe_int(element.get("h")))
    style = element.get("style") or {}
    font_size = max(8, safe_int(style.get("fontSize"), default_font_size))
    font = load_font(font_path, font_size)
    color = parse_color(style.get("color"), (255, 255, 255))
    target = float(element.get("value") or 0) if element.get("value") is not None else 0.0
    animation = element.get("animation")
    unit = str(element.get("unit") or "")
    if animation == "count-up":
        value = target * ease_out(progress)
        if abs(target - round(target)) < 1e-6:
            number = str(int(round(value)))
        else:
            number = f"{value:.1f}"
    else:
        raw_text = element.get("text")
        if raw_text is not None:
            text_value = str(raw_text)
            if unit and text_value.endswith(unit):
                number = text_value[:-len(unit)].strip() or unit
            else:
                number = text_value
                unit = ""
        else:
            number = str(int(round(target)) if abs(target - round(target)) < 1e-6 else target)
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    if unit:
        unit_font_size = max(8, safe_int(style.get("unitFontSize"), max(8, int(font_size * 0.5))))
        unit_font = load_font(font_path, unit_font_size)
        num_bbox = draw.textbbox((0, 0), number, font=font)
        unit_bbox = draw.textbbox((0, 0), unit, font=unit_font)
        num_w = num_bbox[2] - num_bbox[0]
        unit_w = unit_bbox[2] - unit_bbox[0]
        gap = max(2, int(round(font_size * 0.08)))
        total_w = num_w + gap + unit_w
        start_x = (width - total_w) / 2
        num_y = (height - (num_bbox[3] - num_bbox[1])) / 2 - num_bbox[1]
        unit_y = (height - (unit_bbox[3] - unit_bbox[1])) / 2 - unit_bbox[1]
        draw.text((start_x - num_bbox[0], num_y), number, font=font, fill=color + (255,))
        draw.text((start_x + num_w + gap - unit_bbox[0], unit_y), unit, font=unit_font, fill=color + (255,))
        return layer
    bbox = draw.textbbox((0, 0), number, font=font)
    text_w = bbox[2] - bbox[0]
    text_h = bbox[3] - bbox[1]
    draw.text(((width - text_w) / 2, (height - text_h) / 2 - bbox[1]), number, font=font, fill=color + (255,))
    return layer


def shape_radius(width: int, height: int, style: dict) -> int:
    radius = style.get("radius")
    radius = safe_int(radius, max(0, min(width, height) // 12)) if radius is not None else max(0, min(width, height) // 12)
    return max(0, min(radius, min(width, height) // 2))


def render_shape_layer(element: dict, active: bool = False):
    width = max(1, safe_int(element.get("w")))
    height = max(1, safe_int(element.get("h")))
    style = element.get("style") or {}
    fill = parse_color(style.get("fill"), (30, 41, 59))
    accent = parse_color(style.get("accent"), (255, 90, 60))
    radius = shape_radius(width, height, style)
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    fill_end = style.get("fillEnd")
    if fill_end:
        end_rgb = parse_color(fill_end, fill)
        if end_rgb != fill:
            gradient = Image.new("RGBA", (1, height))
            gdraw = ImageDraw.Draw(gradient)
            for index in range(height):
                t = index / max(1, height - 1)
                gdraw.point((0, index), fill=(
                    int(round(fill[0] + (end_rgb[0] - fill[0]) * t)),
                    int(round(fill[1] + (end_rgb[1] - fill[1]) * t)),
                    int(round(fill[2] + (end_rgb[2] - fill[2]) * t)),
                    255,
                ))
            gradient = gradient.resize((width, height))
            mask = Image.new("L", (width, height), 0)
            ImageDraw.Draw(mask).rounded_rectangle([0, 0, width - 1, height - 1], radius=radius, fill=255)
            layer.paste(gradient, (0, 0), mask)
        else:
            ImageDraw.Draw(layer).rounded_rectangle([0, 0, width - 1, height - 1], radius=radius, fill=fill + (255,))
    else:
        ImageDraw.Draw(layer).rounded_rectangle([0, 0, width - 1, height - 1], radius=radius, fill=fill + (255,))
    has_explicit_border = style.get("border") is not None or (active and style.get("activeBorder") is not None)
    if not has_explicit_border:
        draw = ImageDraw.Draw(layer)
        draw.rounded_rectangle([0, 0, width - 1, height - 1], radius=radius, outline=accent + (220,), width=2)
        return layer
    border_value = style.get("activeBorder") if active and style.get("activeBorder") is not None else style.get("border")
    border_rgba = parse_color_alpha(border_value, accent + (220,))
    border_width_raw = style.get("activeBorderWidth") if active and style.get("activeBorder") is not None else style.get("borderWidth")
    border_width = safe_int(border_width_raw, 2) if border_width_raw is not None else 2
    if border_width > 0:
        outline = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        ImageDraw.Draw(outline).rounded_rectangle(
            [0, 0, width - 1, height - 1],
            radius=radius,
            outline=border_rgba,
            width=max(1, min(border_width, max(1, min(width, height) // 2))),
        )
        layer = Image.alpha_composite(layer, outline)
    return layer


def shape_effect_layer(element: dict, effect: str):
    key = f"fx:{effect}:{element.get('id')}"
    cached = _LAYER_CACHE.get(key)
    if cached is not None:
        return cached
    width = max(1, safe_int(element.get("w")))
    height = max(1, safe_int(element.get("h")))
    style = element.get("style") or {}
    radius = shape_radius(width, height, style)
    if effect == "shadow":
        blur = max(0.5, float(style.get("shadowBlur") or 16))
        origin = parse_color_alpha(style.get("shadowColor"), (0, 0, 0, 90))
        offset_y = safe_int(style.get("shadowOffsetY"), 0)
        pad = int(math.ceil(blur)) + max(0, offset_y) + 2
        layer = Image.new("RGBA", (width + pad * 2, height + pad * 2), (0, 0, 0, 0))
        ImageDraw.Draw(layer).rounded_rectangle(
            [pad, pad, pad + width - 1, pad + height - 1],
            radius=radius,
            fill=origin[:3] + (origin[3],),
        )
        layer = layer.filter(ImageFilter.GaussianBlur(blur / 2.0))
        result = (layer, pad, offset_y)
    else:
        blur = max(0.5, float(style.get("glowBlur") or 18))
        origin = parse_color_alpha(style.get("glow"), (255, 90, 60, 80))
        pad = int(math.ceil(blur)) + 6
        layer = Image.new("RGBA", (width + pad * 2, height + pad * 2), (0, 0, 0, 0))
        ImageDraw.Draw(layer).rounded_rectangle(
            [pad + 3, pad + 3, pad + width - 4, pad + height - 4],
            radius=max(1, radius - 2),
            fill=origin,
        )
        layer = layer.filter(ImageFilter.GaussianBlur(blur / 2.0))
        result = (layer, pad, 0)
    _LAYER_CACHE[key] = result
    return result


def render_active_border_layer(element: dict):
    key = f"shape-active-border:{element.get('id')}"
    cached = _LAYER_CACHE.get(key)
    if cached is not None:
        return cached
    width = max(1, safe_int(element.get("w")))
    height = max(1, safe_int(element.get("h")))
    style = element.get("style") or {}
    radius = shape_radius(width, height, style)
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    border = style.get("activeBorder")
    if border is not None:
        rgba = parse_color_alpha(border, (255, 90, 60, 255))
        border_width = max(1, safe_int(style.get("activeBorderWidth"), 2))
        ImageDraw.Draw(layer).rounded_rectangle(
            [0, 0, width - 1, height - 1],
            radius=radius,
            outline=rgba,
            width=border_width,
        )
    _LAYER_CACHE[key] = layer
    return layer


def render_badge_layer(element: dict, font_path: str, default_font_size: int):
    width = max(1, safe_int(element.get("w")))
    height = max(1, safe_int(element.get("h")))
    style = element.get("style") or {}
    fill = parse_color(style.get("fill"), parse_color(style.get("accent"), (255, 90, 60)))
    color = parse_color(style.get("color"), (255, 255, 255))
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    pill = style.get("shape") == "pill" or (
        style.get("radius") is not None and safe_int(style.get("radius"), 0) < min(width, height) // 2 - 1
    )
    radius = safe_int(style.get("radius"), min(width, height) // 2) if pill else min(width, height) // 2
    radius = max(0, min(radius, min(width, height) // 2))
    draw = ImageDraw.Draw(layer)
    if pill:
        draw.rounded_rectangle([0, 0, width - 1, height - 1], radius=radius, fill=fill + (255,))
    else:
        draw.ellipse([0, 0, width - 1, height - 1], fill=fill + (255,))
    border = style.get("border")
    if border is not None:
        border_rgba = parse_color_alpha(border, (255, 255, 255, 255))
        border_width = safe_int(style.get("borderWidth"), 2)
        if border_width > 0:
            outline = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            odraw = ImageDraw.Draw(outline)
            if pill:
                odraw.rounded_rectangle([0, 0, width - 1, height - 1], radius=radius, outline=border_rgba, width=max(1, border_width))
            else:
                odraw.ellipse([0, 0, width - 1, height - 1], outline=border_rgba, width=max(1, border_width))
            layer = Image.alpha_composite(layer, outline)
            draw = ImageDraw.Draw(layer)
    text = str(element.get("text") or "")
    if text:
        font_size = max(8, safe_int(style.get("fontSize"), max(10, int(min(width, height) * 0.45))))
        font = load_font(font_path, font_size)
        bbox = draw.textbbox((0, 0), text, font=font)
        draw.text(((width - (bbox[2] - bbox[0])) / 2, (height - (bbox[3] - bbox[1])) / 2 - bbox[1]), text, font=font, fill=color + (255,))
    return layer


def render_line_layer(element: dict, progress: float):
    width = max(1, safe_int(element.get("w")))
    height = max(1, safe_int(element.get("h")))
    style = element.get("style") or {}
    color = parse_color(style.get("color"), parse_color(style.get("accent"), (255, 90, 60)))
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    line_width = max(2, min(height, 8))
    y = height // 2
    end_x = max(1, int(width * clamp01(progress)))
    draw.line([(0, y), (end_x, y)], fill=color + (255,), width=line_width)
    return layer


def render_arrow_layer(element: dict, progress: float):
    width = max(1, safe_int(element.get("w")))
    height = max(1, safe_int(element.get("h")))
    style = element.get("style") or {}
    color = parse_color(style.get("color"), parse_color(style.get("accent"), (255, 90, 60)))
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    progress = clamp01(progress)
    if progress <= 0:
        return layer
    if height > width * 1.35:
        # Vertical divider/arrow (top -> bottom): render arrowhead at bottom.
        line_width = max(2, min(width, 6))
        x0 = width / 2
        y0 = 0
        y1 = height * progress
        draw.line([(x0, y0), (x0, y1)], fill=color + (255,), width=line_width)
        if progress > 0.35:
            head = min(height * 0.12, width * 0.45)
            draw.polygon([(x0, y1), (x0 - head * 0.6, y1 - head), (x0 + head * 0.6, y1 - head)], fill=color + (255,))
        return layer
    line_width = max(2, min(height, 6))
    x0, y0 = 0, height / 2
    x1, y1 = width * progress, height / 2
    draw.line([(x0, y0), (x1, y1)], fill=color + (255,), width=line_width)
    if progress > 0.35:
        head = min(width * 0.12, height * 0.45)
        draw.polygon([(x1, y1), (x1 - head, y1 - head * 0.6), (x1 - head, y1 + head * 0.6)], fill=color + (255,))
    return layer


def render_background(frame: Image.Image, element: dict, layers_dir: str, default_color):
    asset = element.get("asset")
    image = load_asset(layers_dir, asset) if asset else None
    if image is not None:
        x = safe_int(element.get("x"), 0)
        y = safe_int(element.get("y"), 0)
        w = max(1, safe_int(element.get("w"), frame.width))
        h = max(1, safe_int(element.get("h"), frame.height))
        resize_key = f"bgresize:{asset}:{w}x{h}"
        resized = _LAYER_CACHE.get(resize_key)
        if resized is None:
            resized = image.resize((w, h), Image.LANCZOS)
            _LAYER_CACHE[resize_key] = resized
        composite_clipped(frame, resized, x, y)
        return
    color = parse_color((element.get("style") or {}).get("fill"), default_color)
    frame.alpha_composite(Image.new("RGBA", frame.size, color + (255,)))


def apply_entrance(layer: Image.Image, element: dict, progress: float):
    animation = element.get("animation") or "none"
    width, height = layer.size
    p = clamp01(progress)
    eased = ease_out(p)
    if animation == "none":
        return layer, 0, 0
    if animation == "fade":
        return with_alpha(layer, eased), 0, 0
    if animation == "slide-up":
        return with_alpha(layer, min(1.0, p * 2.0)), 0, int(round((1 - eased) * height * 0.25))
    if animation == "slide-left":
        return with_alpha(layer, min(1.0, p * 2.0)), int(round((1 - eased) * width * 0.25)), 0
    if animation == "slide-right":
        return with_alpha(layer, min(1.0, p * 2.0)), -int(round((1 - eased) * width * 0.25)), 0
    if animation == "scale-in":
        scale = 0.82 + 0.18 * ease_back(p)
        new_w = max(1, int(round(width * scale)))
        new_h = max(1, int(round(height * scale)))
        resized = layer.resize((new_w, new_h), Image.LANCZOS)
        return with_alpha(resized, p), (width - new_w) // 2, (height - new_h) // 2
    if animation == "stamp":
        scale = 1.25 - 0.25 * eased
        new_w = max(1, int(round(width * scale)))
        new_h = max(1, int(round(height * scale)))
        resized = layer.resize((new_w, new_h), Image.LANCZOS)
        return with_alpha(resized, p), (width - new_w) // 2, (height - new_h) // 2
    if animation in ("wipe", "highlight", "progress", "arrow-draw", "path-draw", "underline"):
        reveal = max(0, min(width, int(round(width * eased))))
        if reveal <= 0:
            return Image.new("RGBA", (1, 1), (0, 0, 0, 0)), 0, 0
        cropped = layer.crop((0, 0, reveal, height))
        return cropped, 0, 0
    if animation == "typewriter":
        reveal = max(0, min(width, int(round(width * eased))))
        if reveal <= 0:
            return Image.new("RGBA", (1, 1), (0, 0, 0, 0)), 0, 0
        return layer.crop((0, 0, reveal, height)), 0, 0
    if animation == "pulse":
        scale = 0.9 + 0.1 * ease_out(p)
        new_w = max(1, int(round(width * scale)))
        new_h = max(1, int(round(height * scale)))
        resized = layer.resize((new_w, new_h), Image.LANCZOS)
        return with_alpha(resized, min(1.0, p * 2)), (width - new_w) // 2, (height - new_h) // 2
    if animation == "count-up":
        return layer, 0, 0
    return with_alpha(layer, eased), 0, 0


def apply_exit(frame: Image.Image, element: dict, layer: Image.Image, x: int, y: int, t: float):
    exit_animation = element.get("exitAnimation")
    if not exit_animation or exit_animation == "none":
        composite_clipped(frame, layer, x, y)
        return
    at = float(element.get("at", 0))
    hold = float(element.get("hold", 0))
    if hold <= 0:
        composite_clipped(frame, layer, x, y)
        return
    end = at + hold
    if t < end - 0.36:
        composite_clipped(frame, layer, x, y)
        return
    p = clamp01((end - t) / 0.36)
    if exit_animation in ("fade", "wipe"):
        composite_clipped(frame, with_alpha(layer, p), x, y)
    elif exit_animation in ("scale-in", "scale-out"):
        scale = 0.7 + 0.3 * p
        new_w = max(1, int(round(layer.width * scale)))
        new_h = max(1, int(round(layer.height * scale)))
        resized = with_alpha(layer.resize((new_w, new_h), Image.LANCZOS), p)
        composite_clipped(frame, resized, x + (layer.width - new_w) // 2, y + (layer.height - new_h) // 2)
    else:
        composite_clipped(frame, layer, x, y)


def draw_style_base(frame: Image.Image, timeline: dict, width: int, height: int, margin: int):
    style = timeline.get("style") or "business"
    seed = int(timeline.get("seed") or 0)
    accent = (255, 90, 60)
    if style != "sketch":
        for element in timeline.get("elements") or []:
            style_obj = element.get("style") or {}
            if element.get("kind") in ("shape", "badge", "metric", "text") and (style_obj.get("accent") or style_obj.get("fill")):
                accent = parse_color(style_obj.get("accent") or style_obj.get("fill"), accent)
                break
    cache_key = f"stylebase:{style}:{seed}:{width}x{height}:{margin}:{accent}"
    overlay = _LAYER_CACHE.get(cache_key)
    if overlay is not None:
        frame.alpha_composite(overlay)
        return
    if style == "sketch":
        # Warm paper grain + rough double frame (deterministic per seed).
        rnd = random.Random(seed & 0xFFFFFFFF)
        overlay = Image.new("RGBA", frame.size, (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
        for _ in range(180):
            x = rnd.randint(0, max(0, width - 1))
            y = rnd.randint(0, max(0, height - 1))
            length = rnd.randint(2, max(3, margin // 3))
            slant = rnd.randint(-2, 2)
            draw.line([(x, y), (min(width - 1, x + length), max(0, min(height - 1, y + slant)))], fill=(72, 58, 44, 26), width=1)
        inset = max(4, margin // 2)
        draw.rectangle([inset, inset, width - inset - 1, height - inset - 1], outline=(92, 74, 58, 120), width=2)
        draw.rectangle([inset + 3, inset + 3, width - inset - 4, height - inset - 4], outline=(92, 74, 58, 60), width=1)
    else:
        # Clean business accent tab + bottom hairline inside the margin.
        bar_h = max(4, margin // 5)
        bar_w = max(24, min(width // 7, margin * 2))
        overlay = Image.new("RGBA", frame.size, (0, 0, 0, 0))
        tdraw = ImageDraw.Draw(overlay)
        tdraw.rectangle([margin, max(4, margin // 2), margin + bar_w, max(4, margin // 2) + bar_h], fill=accent + (235,))
        tdraw.line([(margin, height - max(4, margin // 2)), (width - margin, height - max(4, margin // 2))], fill=accent + (100,), width=2)
    _LAYER_CACHE[cache_key] = overlay
    frame.alpha_composite(overlay)


def apply_emphasis(frame: Image.Image, element: dict, t: float, layer: Image.Image = None, origin_x: int = None, origin_y: int = None):
    emphasis = element.get("emphasis")
    if not emphasis:
        return
    # For text elements, highlight is painted behind glyphs by render_frame
    # already; do not paint a second translucent rectangle over the text.
    if emphasis == "highlight" and element.get("kind") == "text":
        return
    at = float(element.get("emphasisAt", float(element.get("at", 0)) + float(element.get("duration", 0.4)) + 0.1))
    duration = max(0.05, float(element.get("emphasisDuration", 0.5)))
    if t < at:
        return
    p = clamp01((t - at) / duration)
    if p <= 0:
        return
    if emphasis in ("highlight", "underline"):
        x = safe_int(origin_x if origin_x is not None else element.get("x"))
        y = safe_int(origin_y if origin_y is not None else element.get("y"))
        w = safe_int(element.get("w"))
        h = safe_int(element.get("h"))
        accent = parse_color((element.get("style") or {}).get("accent"), (255, 90, 60))
        overlay = Image.new("RGBA", frame.size, (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
        if emphasis == "highlight":
            reveal = max(1, int(w * p))
            draw.rectangle([x, y + int(h * 0.55), x + reveal, y + int(h * 0.85)], fill=accent + (90,))
        else:
            # Place the underline below the actual non-transparent glyph/alpha
            # bbox, leaving a 2px blank gap; never cross descenders/glyphs.
            bbox = layer.getbbox() if layer is not None else None
            if bbox:
                glyph_left = x + int(bbox[0])
                glyph_right = x + int(bbox[2])
                glyph_bottom = y + int(bbox[3])  # exclusive bottom row in frame coords
            else:
                glyph_left = x
                glyph_right = x + w
                glyph_bottom = y + h
            line_height = 3
            gap = 5
            desired = glyph_bottom + gap
            box_bottom = y + h
            max_top = box_bottom - line_height
            # Prefer the 5px gap below the glyph bbox; clamp inside the element
            # box only when that still keeps a visible 2px gap (tight label boxes
            # may draw into their reserved padding instead of touching glyphs).
            line_top = min(desired, max_top) if max_top >= glyph_bottom + 2 else desired
            if line_top + line_height > frame.height:
                line_top = max(glyph_bottom + 2, frame.height - line_height)
            if line_top + line_height <= frame.height:
                underline_w = max(1, glyph_right - glyph_left)
                reveal = max(1, min(underline_w, int(underline_w * p)))
                draw.rectangle(
                    [glyph_left, line_top, glyph_left + reveal - 1, line_top + line_height - 1],
                    fill=accent + (235,),
                )
        frame.alpha_composite(overlay)


def apply_pulse_scale(frame: Image.Image, element: dict, layer: Image.Image, base_x: int, base_y: int, t: float):
    if element.get("emphasis") != "pulse":
        return
    at = float(element.get("emphasisAt", float(element.get("at", 0)) + float(element.get("duration", 0.4)) + 0.1))
    duration = max(0.05, float(element.get("emphasisDuration", 0.5)))
    if t < at:
        return
    p = clamp01((t - at) / duration)
    scale = 1 + 0.06 * math.sin(math.pi * p)
    if scale <= 1.001:
        return
    new_w = max(1, int(round(layer.width * scale)))
    new_h = max(1, int(round(layer.height * scale)))
    resized = layer.resize((new_w, new_h), Image.LANCZOS)
    dx = base_x - (new_w - layer.width) // 2
    dy = base_y - (new_h - layer.height) // 2
    composite_clipped(frame, resized, dx, dy)


def active_controls_visibility(element: dict) -> bool:
    if element.get("activeFrom") is None and element.get("activeTo") is None:
        return False
    style = element.get("style") or {}
    # Card shapes use activeFrom/activeTo for the active border overlay while
    # staying visible for their full hold; rails/overlays use it as visibility.
    if element.get("kind") == "shape" and style.get("activeBorder") is not None:
        return False
    return True


def element_visible(element: dict, t: float, duration: float) -> bool:
    at = float(element.get("at", 0))
    if t < at - 1e-6:
        return False
    active_from = element.get("activeFrom")
    active_to = element.get("activeTo")
    if active_controls_visibility(element):
        if active_from is not None and t < float(active_from) - 1e-6:
            return False
        if active_to is not None and t > float(active_to) + 1e-6:
            return False
    hold = float(element.get("hold", duration))
    end = at + hold if hold > 0 else duration
    return t <= min(duration, end) + 1e-6


def background_glow_layer(glow: dict, width: int, height: int):
    key = f"bgglow:{glow.get('color')}:{glow.get('alpha')}:{glow.get('cx')}:{glow.get('cy')}:{glow.get('rx')}:{glow.get('ry')}:{width}x{height}"
    cached = _LAYER_CACHE.get(key)
    if cached is not None:
        return cached
    color = parse_color_alpha(glow.get("color"), (255, 90, 60, 255))
    alpha = max(0.0, min(0.08, float(glow.get("alpha") or 0.06)))
    cx = float(glow.get("cx", 0.5)) * width
    cy = float(glow.get("cy", 0.34)) * height
    rx = max(1.0, float(glow.get("rx", 0.72)) * width)
    ry = max(1.0, float(glow.get("ry", 0.42)) * height)
    x0 = max(0, int(math.floor(cx - rx)))
    y0 = max(0, int(math.floor(cy - ry)))
    x1 = min(width, int(math.ceil(cx + rx)))
    y1 = min(height, int(math.ceil(cy + ry)))
    small = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    pixels = small.load()
    for yy in range(64):
        dy = (yy - 31.5) / 31.5
        for xx in range(64):
            dx = (xx - 31.5) / 31.5
            distance = math.sqrt(dx * dx + dy * dy)
            if distance >= 1.0:
                continue
            a = int(round(alpha * 255 * (1.0 - distance) ** 2))
            if a > 0:
                pixels[xx, yy] = (color[0], color[1], color[2], a)
    layer = small.resize((max(1, x1 - x0), max(1, y1 - y0)), Image.BICUBIC)
    result = (layer, x0, y0)
    _LAYER_CACHE[key] = result
    return result


def frame_state_key(timeline: dict, t: float, width: int, height: int, fps: int):
    """Cheap exact state fingerprint for static-frame reuse (AC8).

    Returns None when wobble/hand-drawn sketch animation changes every frame.
    Two consecutive frames with the same key compose identical pixels, so the
    composed RGBA frame can be reused instead of rebuilding all layers.
    """
    style = timeline.get("style") or "business"
    if style == "sketch":
        return None
    duration = float(timeline.get("window", {}).get("duration") or 1)
    state = []
    transition = timeline.get("transition") or {"in": "fade", "out": "fade"}
    in_kind = transition.get("in", "fade")
    out_kind = transition.get("out", "fade")
    in_dur = min(0.45, max(0.08, duration * 0.25))
    out_dur = min(0.45, max(0.08, duration * 0.25))
    if t < in_dur:
        state.append(("tin", in_kind, round(clamp01(t / in_dur), 6)))
    elif t > duration - out_dur:
        state.append(("tout", out_kind, round(clamp01((duration - t) / out_dur), 6)))
    else:
        state.append(("tnone",))
    elements = sorted(
        enumerate(timeline.get("elements") or []),
        key=lambda item: (float(item[1].get("layer", 0)), item[0]),
    )
    for _, element in elements:
        kind = element.get("kind")
        if kind == "background":
            state.append(("bg", element_visible(element, t, duration)))
            continue
        if not element_visible(element, t, duration):
            state.append(("hidden", element.get("id")))
            continue
        at = float(element.get("at", 0))
        anim_duration = max(0.001, float(element.get("duration", 0.3)))
        raw_p = clamp01((t - at) / anim_duration) if t >= at else 0.0
        animation = element.get("animation") or "none"
        progress = ease_out(raw_p)
        item = [element.get("id"), round(raw_p, 6), round(progress, 6)]
        if kind == "shape":
            shape_style = element.get("style") or {}
            active_alpha = 0.0
            if shape_style.get("activeBorder") is not None and element.get("activeTo") is not None:
                active_from = element.get("activeFrom")
                from_t = float(active_from) if active_from is not None else 0.0
                to_t = float(element.get("activeTo"))
                if t >= from_t - 1e-6 and t <= to_t + 1e-6:
                    fade = max(0.05, float(shape_style.get("activeFade") or 0.2))
                    active_alpha = clamp01((to_t - t) / fade) if t > to_t - fade else 1.0
            item.append(round(active_alpha, 6))
            exit_animation = element.get("exitAnimation")
            hold = float(element.get("hold", duration))
            exit_alpha = 1.0
            if exit_animation and exit_animation != "none" and hold > 0:
                end_t = at + hold
                if t >= end_t - 0.36 and exit_animation in ("fade", "wipe"):
                    exit_alpha = clamp01((end_t - t) / 0.36)
            item.append(round(exit_alpha, 6))
        if active_controls_visibility(element) and element.get("activeTo") is not None:
            fade = clamp01((float(element.get("activeTo")) - t) / 0.2)
            if fade < 1.0:
                item.append(("ctl", round(fade, 6)))
        if kind == "character":
            frames_dir = element.get("framesDir")
            frames_count = safe_int(element.get("frames"), 0)
            frame_fps = max(1.0, float(element.get("frameFps") or 12))
            if frames_dir and frames_count > 0:
                frame_index = int(max(0, math.floor((t - at) * frame_fps))) % frames_count + 1
                item.append(("char", frame_index))
        emphasis = element.get("emphasis")
        if emphasis:
            emp_at = float(element.get("emphasisAt", float(element.get("at", 0)) + float(element.get("duration", 0.4)) + 0.1))
            emp_dur = max(0.05, float(element.get("emphasisDuration", 0.5)))
            if t >= emp_at:
                item.append(("emp", round(clamp01((t - emp_at) / emp_dur), 6)))
            else:
                item.append(("emp0",))
        ken = element.get("kenBurns")
        if isinstance(ken, dict):
            item.append(("ken", round(clamp01(t / max(0.001, duration)), 6)))
        if element.get("exitAnimation") and kind != "shape":
            hold = float(element.get("hold", 0))
            end = at + hold
            if hold > 0 and t >= end - 0.36:
                item.append(("exit", round(clamp01((end - t) / 0.36), 6)))
        state.append(tuple(x if isinstance(x, (int, float, str, bool, type(None), tuple)) else str(x) for x in item))
    return tuple(state)


def render_frame(timeline: dict, t: float, width: int, height: int, fps: int, layers_dir: str, font_path: str, default_font_size: int):
    duration = float(timeline.get("window", {}).get("duration") or 1)
    bg = timeline.get("background") or {}
    bg_color = parse_color(bg.get("color"), (255, 255, 255))
    frame = Image.new("RGBA", (width, height), bg_color + (255,))
    if isinstance(bg.get("glow"), dict):
        glow_layer, glow_x, glow_y = background_glow_layer(bg.get("glow"), width, height)
        composite_clipped(frame, glow_layer, glow_x, glow_y)
    style = timeline.get("style") or "business"
    style_drawn = False
    elements = sorted(
        enumerate(timeline.get("elements") or []),
        key=lambda item: (float(item[1].get("layer", 0)), item[0]),
    )
    for _, element in elements:
        kind = element.get("kind")
        if kind == "background":
            if element_visible(element, t, duration):
                render_background(frame, element, layers_dir, bg_color)
            continue
        if not style_drawn:
            # Style grain/border must sit above opaque base plates but below
            # foreground elements, otherwise hand-drawn base.png hides it.
            draw_style_base(frame, timeline, width, height, max(8, int(round(width * 0.04))))
            style_drawn = True
        if not element_visible(element, t, duration):
            continue
        at = float(element.get("at", 0))
        anim_duration = max(0.001, float(element.get("duration", 0.3)))
        raw_p = clamp01((t - at) / anim_duration) if t >= at else 0.0
        animation = element.get("animation") or "none"
        progress = ease_out(raw_p)
        active_border_alpha = 0.0
        if kind == "shape":
            shape_style = element.get("style") or {}
            if shape_style.get("activeBorder") is not None and element.get("activeTo") is not None:
                active_from = element.get("activeFrom")
                active_to = element.get("activeTo")
                from_t = float(active_from) if active_from is not None else 0.0
                to_t = float(active_to)
                if t >= from_t - 1e-6 and t <= to_t + 1e-6:
                    fade = max(0.05, float(shape_style.get("activeFade") or 0.2))
                    active_border_alpha = clamp01((to_t - t) / fade) if t > to_t - fade else 1.0

        asset = element.get("asset")
        resize_source = asset or str(element.get("id") or "")
        layer = None
        if kind == "character":
            frames_dir = element.get("framesDir")
            frames = safe_int(element.get("frames"), 0)
            frame_fps = max(1.0, float(element.get("frameFps") or 12))
            if frames_dir and frames > 0:
                frame_index = int(max(0, math.floor((t - at) * frame_fps))) % frames + 1
                pattern = os.path.join(frames_dir, f"frame-{frame_index:05d}.png")
                resize_source = pattern
                layer = load_asset(layers_dir, pattern)
            if layer is None:
                layer = load_asset(layers_dir, asset)
        elif kind in ("text", "image"):
            layer = load_asset(layers_dir, asset) if asset else None
            if layer is None and kind == "text":
                cache_key = f"text:{element.get('id')}"
                layer = _LAYER_CACHE.get(cache_key)
                if layer is None:
                    layer = render_text_layer(element, font_path, default_font_size)
                    _LAYER_CACHE[cache_key] = layer
        elif kind == "metric":
            metric_progress = raw_p if animation == "count-up" else progress
            metric_key = f"metric:{element.get('id')}:{metric_progress:.6f}"
            layer = _LAYER_CACHE.get(metric_key)
            if layer is None:
                layer = render_metric_layer(element, font_path, default_font_size, metric_progress)
                _LAYER_CACHE[metric_key] = layer
        elif kind == "shape":
            style_obj = element.get("style") or {}
            cache_key = f"shape:{element.get('id')}"
            layer = _LAYER_CACHE.get(cache_key)
            if layer is None:
                layer = render_shape_layer(element, False)
                _LAYER_CACHE[cache_key] = layer
        elif kind == "badge":
            cache_key = f"badge:{element.get('id')}"
            layer = _LAYER_CACHE.get(cache_key)
            if layer is None:
                layer = render_badge_layer(element, font_path, default_font_size)
                _LAYER_CACHE[cache_key] = layer
        elif kind == "line":
            layer = render_line_layer(element, progress if animation in ("underline", "highlight", "progress", "path-draw", "wipe") else 1.0)
        elif kind == "arrow":
            layer = render_arrow_layer(element, raw_p if animation in ("arrow-draw", "path-draw", "wipe") else 1.0)
        else:
            layer = load_asset(layers_dir, asset) if asset else None
        if layer is None:
            continue
        target_w = max(1, safe_int(element.get("w"), layer.width))
        target_h = max(1, safe_int(element.get("h"), layer.height))
        if layer.size != (target_w, target_h):
            resize_key = f"resize:{element.get('id')}:{resize_source}:{target_w}x{target_h}"
            resized_layer = _LAYER_CACHE.get(resize_key)
            if resized_layer is None:
                resized_layer = layer.resize((target_w, target_h), Image.LANCZOS)
                _LAYER_CACHE[resize_key] = resized_layer
            layer = resized_layer
        # custom Ken Burns transform
        ken = element.get("kenBurns")
        x = safe_int(element.get("x"))
        y = safe_int(element.get("y"))
        if ken and isinstance(ken, dict):
            kp = clamp01(t / max(0.001, duration))
            scale = float(ken.get("fromScale", 1.0)) + (float(ken.get("toScale", 1.0)) - float(ken.get("fromScale", 1.0))) * kp
            pan_x = float(ken.get("panX", 0.0)) * (kp - 0.5) * 2
            pan_y = float(ken.get("panY", 0.0)) * (kp - 0.5) * 2
            new_w = max(1, int(round(width * scale)))
            new_h = max(1, int(round(height * scale)))
            layer = layer.resize((new_w, new_h), Image.LANCZOS)
            composite_clipped(frame, layer, int(round((width - new_w) / 2 + pan_x)), int(round((height - new_h) / 2 + pan_y)))
            continue

        transformed, dx, dy = apply_entrance(layer, element, raw_p)
        if active_controls_visibility(element) and element.get("activeTo") is not None:
            fade = clamp01((float(element.get("activeTo")) - t) / 0.2)
            if fade < 1.0:
                transformed = with_alpha(transformed, fade)
        shape_exit_alpha = 1.0
        shape_entrance_alpha = 1.0 if animation == "none" else min(1.0, raw_p * 2.0)
        if kind == "shape":
            style_obj = element.get("style") or {}
            exit_alpha = 1.0
            exit_animation = element.get("exitAnimation")
            hold = float(element.get("hold", duration))
            if exit_animation and exit_animation != "none" and hold > 0:
                end_t = at + hold
                if t >= end_t - 0.36 and exit_animation in ("fade", "wipe"):
                    exit_alpha = clamp01((end_t - t) / 0.36)
            shape_exit_alpha = exit_alpha
            base_alpha = shape_entrance_alpha * exit_alpha
            if base_alpha > 0.001:
                fx_x = x + dx
                fx_y = y + dy
                if style_obj.get("shadow"):
                    shadow_layer, shadow_pad, shadow_dy = shape_effect_layer(element, "shadow")
                    composite_clipped(frame, with_alpha(shadow_layer, base_alpha), fx_x - shadow_pad, fx_y - shadow_pad + shadow_dy)
                if style_obj.get("glow"):
                    glow_layer, glow_pad, _glow_dy = shape_effect_layer(element, "glow")
                    composite_clipped(frame, with_alpha(glow_layer, base_alpha), fx_x - glow_pad, fx_y - glow_pad)
        if kind == "text" and element.get("emphasis") == "highlight" and t >= float(element.get("emphasisAt", at + anim_duration)):
            emp_at = float(element.get("emphasisAt", at + anim_duration + 0.1))
            emp_dur = max(0.05, float(element.get("emphasisDuration", 0.5)))
            emp_p = clamp01((t - emp_at) / emp_dur)
            accent = parse_color((element.get("style") or {}).get("accent"), (255, 90, 60))
            highlight = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
            hdraw = ImageDraw.Draw(highlight)
            hdraw.rectangle([0, int(target_h * 0.55), max(1, int(target_w * emp_p)), int(target_h * 0.85)], fill=accent + (90,))
            # draw highlight behind text: composite onto frame first at base position
            composite_clipped(frame, highlight, x + dx, y + dy)
        wobble_x = 0
        wobble_y = 0
        if style == "sketch" and kind in ("shape", "badge", "image", "arrow"):
            layer_no = float(element.get("layer", 0) or 0)
            wobble_x = int(round(1.4 * math.sin(t * 4.4 + layer_no * 1.31)))
            wobble_y = int(round(1.0 * math.cos(t * 3.6 + layer_no * 1.73)))
        if element.get("exitAnimation"):
            element_with_window = dict(element)
            element_with_window["windowDuration"] = duration
            apply_exit(frame, element_with_window, transformed, x + dx + wobble_x, y + dy + wobble_y, t)
        else:
            composite_clipped(frame, transformed, x + dx + wobble_x, y + dy + wobble_y)
        apply_pulse_scale(frame, element, transformed, x + dx + wobble_x, y + dy + wobble_y, t)
        apply_emphasis(frame, element, t, transformed, x + dx + wobble_x, y + dy + wobble_y)
        if kind == "shape" and active_border_alpha > 0.001:
            active_layer = render_active_border_layer(element)
            composite_clipped(
                frame,
                with_alpha(active_layer, active_border_alpha * shape_entrance_alpha * shape_exit_alpha),
                x + dx + wobble_x,
                y + dy + wobble_y,
            )
    if not style_drawn:
        draw_style_base(frame, timeline, width, height, max(8, int(round(width * 0.04))))

    # baked window transition (in/out) on the composed RGBA frame
    transition = timeline.get("transition") or {"in": "fade", "out": "fade"}
    in_kind = transition.get("in", "fade")
    out_kind = transition.get("out", "fade")
    in_dur = min(0.45, max(0.08, duration * 0.25))
    out_dur = min(0.45, max(0.08, duration * 0.25))
    if t < in_dur:
        factor = clamp01(t / in_dur)
        frame = apply_transition(frame, in_kind, factor, True)
    elif t > duration - out_dur:
        factor = clamp01((duration - t) / out_dur)
        frame = apply_transition(frame, out_kind, factor, False)
    return frame


def apply_transition(frame: Image.Image, kind: str, factor: float, entering: bool):
    factor = clamp01(factor)
    if kind == "fade":
        return with_alpha(frame, factor)
    if kind == "slide":
        shifted = Image.new("RGBA", frame.size, (0, 0, 0, 0))
        offset_x = int(round(frame.width * (1 - factor) * 0.35)) if entering else int(round(frame.width * (1 - factor) * -0.35))
        composite_clipped(shifted, frame, offset_x, 0)
        return with_alpha(shifted, min(1.0, factor * 1.5))
    if kind == "zoom":
        scale = 0.88 + 0.12 * factor
        new_w = max(1, int(round(frame.width * scale)))
        new_h = max(1, int(round(frame.height * scale)))
        resized = frame.resize((new_w, new_h), Image.LANCZOS)
        out = Image.new("RGBA", frame.size, (0, 0, 0, 0))
        composite_clipped(out, resized, (frame.width - new_w) // 2, (frame.height - new_h) // 2)
        return with_alpha(out, min(1.0, factor * 1.3))
    if kind == "wipe":
        reveal = max(1, int(round(frame.width * factor)))
        out = Image.new("RGBA", frame.size, (0, 0, 0, 0))
        out.alpha_composite(frame.crop((0, 0, reveal, frame.height)), (0, 0))
        return out
    return with_alpha(frame, factor)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="Headless MotionTimeline frame renderer")
    ap.add_argument("--timeline", required=True)
    ap.add_argument("--layers-dir", default="")
    ap.add_argument("--out-dir", default="")
    ap.add_argument("--width", type=int, default=0)
    ap.add_argument("--height", type=int, default=0)
    ap.add_argument("--fps", type=float, default=0)
    ap.add_argument("--font-file", default="")
    ap.add_argument("--frames-only", action="store_true")
    ap.add_argument("--preview", default="", help="render one representative still PNG instead of a frame sequence")
    ap.add_argument("--time", type=float, default=None, help="preview time in seconds (defaults to 86%% of duration)")
    args = ap.parse_args()

    try:
        with open(args.timeline, "r", encoding="utf-8") as handle:
            timeline = json.load(handle)
    except Exception as exc:  # noqa: BLE001
        print(f"invalid timeline json: {exc}", file=sys.stderr)
        return 2
    issues = validate_timeline(timeline)
    if issues:
        for issue in issues:
            print(f"timeline error: {issue}", file=sys.stderr)
        return 2

    width = args.width or safe_int(timeline.get("width"), 1080)
    height = args.height or safe_int(timeline.get("height"), 1920)
    fps = args.fps or float(timeline.get("fps") or 25)
    if fps <= 0:
        fps = 25.0
    duration = float(timeline.get("window", {}).get("duration") or 1)
    font_path = args.font_file or ""
    default_font_size = max(10, int(round(width * 0.028)))

    if args.preview:
        t = args.time if args.time is not None else max(0.0, duration * 0.86)
        t = max(0.0, min(duration, float(t)))
        frame = render_frame(timeline, t, width, height, int(round(fps)), args.layers_dir, font_path, default_font_size)
        os.makedirs(os.path.dirname(os.path.abspath(args.preview)) or ".", exist_ok=True)
        frame.save(args.preview, "PNG")
        print(json.dumps({"ok": True, "preview": args.preview, "time": round(t, 3), "width": width, "height": height}, ensure_ascii=False))
        return 0

    if not args.out_dir:
        print("--out-dir is required unless --preview is used", file=sys.stderr)
        return 2
    frames = max(1, int(math.floor(duration * fps + 0.5)))
    os.makedirs(args.out_dir, exist_ok=True)
    last_state_key = None
    last_frame = None
    try:
        for index in range(frames):
            t = index / fps
            state_key = frame_state_key(timeline, t, width, height, fps)
            if state_key is not None and last_frame is not None and state_key == last_state_key:
                frame = last_frame
            else:
                frame = render_frame(timeline, t, width, height, int(round(fps)), args.layers_dir, font_path, default_font_size)
                last_state_key = state_key
                last_frame = frame if state_key is not None else None
            # Lossless PNG with light compression: much faster per-frame encode
            # for temporary cache frames (FFmpeg reads them immediately).
            frame.save(os.path.join(args.out_dir, f"frame-{index + 1:05d}.png"), "PNG", compress_level=1)
        if not args.frames_only:
            meta = {
                "version": 1,
                "frames": frames,
                "fps": fps,
                "width": width,
                "height": height,
                "durationSec": round(duration, 4),
                "seed": timeline.get("seed"),
                "kind": timeline.get("kind"),
                "timelineSha256": hashlib.sha256(
                    json.dumps(timeline, sort_keys=True, ensure_ascii=False).encode("utf-8")
                ).hexdigest(),
            }
            with open(os.path.join(args.out_dir, "meta.json"), "w", encoding="utf-8") as handle:
                json.dump(meta, handle, ensure_ascii=False)
        print(json.dumps({"ok": True, "frames": frames, "fps": fps, "width": width, "height": height}, ensure_ascii=False))
        return 0
    except Exception as exc:  # noqa: BLE001
        for name in os.listdir(args.out_dir):
            if name.startswith("frame-") or name == "meta.json":
                try:
                    os.remove(os.path.join(args.out_dir, name))
                except OSError:
                    pass
        print(f"motion engine failed: {exc}", file=sys.stderr)
        return 5


if __name__ == "__main__":
    sys.exit(main())
