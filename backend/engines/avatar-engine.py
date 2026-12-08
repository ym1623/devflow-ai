"""Procedural talking-avatar animator (visemes + expressions + gestures).

Reads an avatar PNG, a voice WAV and an optional speech timeline, writes a PNG
sequence with vowel-aware lip sync, blinking, eyebrow raises, breathing, head
motion and a simple presenting hand gesture.
"""
import argparse
import bisect
import json
import math
import os
import wave

import numpy as np
from PIL import Image, ImageDraw
from pypinyin import Style, pinyin

SR_DEFAULT = 24000


def load_wav(path):
    with wave.open(path, "rb") as handle:
        channels = handle.getnchannels()
        width = handle.getsampwidth()
        rate = handle.getframerate()
        frames = handle.readframes(handle.getnframes())
    if width != 2:
        raise SystemExit("expected 16-bit PCM wav")
    data = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    return data, rate


def envelope(data, rate, fps, duration):
    step = max(1, int(rate / fps))
    count = int(round(duration * fps))
    values = np.zeros(count, dtype=np.float32)
    window = max(step * 2, int(rate * 0.045))
    for index in range(count):
        center = int((index / fps) * rate)
        start = max(0, center - window // 2)
        end = min(len(data), center + window // 2)
        chunk = data[start:end]
        if len(chunk):
            values[index] = float(np.sqrt(np.mean(chunk * chunk)))
    smooth = np.zeros_like(values)
    prev = 0.0
    for index, value in enumerate(values):
        prev = prev * 0.6 + value * 0.4
        smooth[index] = prev
    peak = float(np.percentile(smooth, 96)) or 1.0
    norm = np.clip(smooth / peak, 0, 1) ** 0.78
    norm = np.maximum(norm, 0.05)
    return norm


def classify_viseme(char):
    if not ("\u4e00" <= char <= "\u9fff"):
        return "E"
    try:
        initial = (pinyin(char, style=Style.INITIALS, strict=False, errors="ignore")[0] or [""])[0]
        final = (pinyin(char, style=Style.FINALS, strict=False, errors="ignore")[0] or [""])[0]
    except Exception:
        return "E"
    if initial in ("b", "p", "m"):
        return "M"
    if initial == "f":
        return "F"
    if "a" in final:
        return "A"
    if final.startswith("o") or final.startswith("uo") or "ong" in final:
        return "O"
    if final.startswith("u") or final in ("v", "vn"):
        return "U"
    if final.startswith("i") or final.startswith("v") or "in" in final:
        return "I"
    if final.startswith("e") or "ei" in final or "en" in final:
        return "E"
    return "E"


def build_timeline(script, duration):
    """Return sorted list of (start_time, viseme)."""
    timeline = []
    if not script:
        return timeline
    for shot in script.get("shots", []):
        text = "".join(ch for ch in shot.get("text", "") if ch.strip() and ch not in "，。！？、；：,.!?;:…—")
        if not text:
            continue
        start = float(shot.get("start", 0))
        end = float(shot.get("end", start))
        step = max(0.05, (end - start) / max(1, len(text)))
        for index, char in enumerate(text):
            timeline.append((start + index * step, classify_viseme(char)))
    timeline.sort(key=lambda item: item[0])
    return timeline


def viseme_at(timeline, times, time_value):
    if not timeline:
        return "E"
    position = bisect.bisect_right(times, time_value) - 1
    if position < 0:
        return "M"
    return timeline[position][1]


def skin_color(image, cx, mouth_y):
    x = int(cx - image.width * 0.18)
    y = int(mouth_y - image.height * 0.06)
    r, g, b, a = image.getpixel((max(0, x), max(0, y)))
    if a < 20 or r + g + b < 80:
        return (242, 208, 184)
    return (r, g, b)


def draw_mouth(image, cx, mouth_y, viseme, energy, skin, ink=False):
    draw = ImageDraw.Draw(image)
    w = image.width
    h = image.height
    erase_w = int(w * 0.115)
    erase_h = int(h * 0.058)
    draw.ellipse([cx - erase_w, mouth_y - erase_h, cx + erase_w, mouth_y + erase_h], fill=skin + (255,))

    line_color = (28, 28, 28) if ink else (176, 92, 88)
    fill_color = (28, 28, 28) if ink else (92, 40, 46)
    edge_color = (28, 28, 28) if ink else (158, 74, 78)

    openness = {
        "A": 0.3 + 0.7 * energy,
        "O": 0.25 + 0.6 * energy,
        "E": 0.15 + 0.45 * energy,
        "I": 0.1 + 0.28 * energy,
        "U": 0.15 + 0.4 * energy,
        "F": 0.1 + 0.15 * energy,
        "M": 0.0,
    }.get(viseme, 0.2 + 0.5 * energy)
    if viseme == "M" or openness < 0.14:
        draw.arc(
            [cx - w * 0.05, mouth_y - h * 0.018, cx + w * 0.05, mouth_y + h * 0.018],
            15,
            165,
            fill=line_color,
            width=max(4, int(h * 0.006)),
        )
        return

    width_factor = {"A": 1.0, "O": 0.8, "E": 1.02, "I": 0.9, "U": 0.62, "F": 0.95}.get(viseme, 0.9)
    mouth_w = int(w * 0.082 * width_factor + w * 0.012 * energy)
    mouth_h = int(h * 0.012 + h * 0.058 * openness)
    box = [cx - mouth_w, mouth_y - mouth_h // 2, cx + mouth_w, mouth_y + mouth_h // 2]
    draw.ellipse(box, fill=fill_color, outline=edge_color, width=max(3, int(h * 0.0045)))
    if openness > 0.7 and not ink:
        tongue_w = int(mouth_w * 0.42)
        tongue_h = int(mouth_h * 0.22)
        draw.ellipse(
            [cx - tongue_w, mouth_y + mouth_h // 2 - tongue_h, cx + tongue_w, mouth_y + mouth_h // 2],
            fill=(186, 100, 100),
        )


def draw_blink(image, cx, eye_y, eye_dx, skin):
    draw = ImageDraw.Draw(image)
    w = image.width
    h = image.height
    rx = int(w * 0.033)
    ry = int(h * 0.024)
    for sign in (-1, 1):
        ex = int(cx + sign * eye_dx)
        draw.ellipse([ex - rx, eye_y - ry, ex + rx, eye_y + ry], fill=skin + (255,))
        draw.arc(
            [ex - rx, eye_y - ry // 2, ex + rx, eye_y + ry // 2],
            15,
            165,
            fill=(70, 48, 42),
            width=max(2, int(h * 0.004)),
        )


def motion_matrix(angle, scale, dx, dy, center):
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)
    cx, cy = center
    a = cos_a / scale
    b = sin_a / scale
    c = cx - (cos_a / scale) * (cx + dx) - (sin_a / scale) * (cy + dy)
    d = -sin_a / scale
    e = cos_a / scale
    f = cy + (sin_a / scale) * (cx + dx) - (cos_a / scale) * (cy + dy)
    return (a, b, c, d, e, f)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--avatar", required=True)
    parser.add_argument("--voice", required=True)
    parser.add_argument("--duration", type=float, required=True)
    parser.add_argument("--fps", type=int, default=25)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--script", default="")
    parser.add_argument("--width", type=int, default=720)
    parser.add_argument("--height", type=int, default=960)
    parser.add_argument("--no-blink", action="store_true", help="keep a blank face (stick-figure host)")
    parser.add_argument("--ink-mouth", action="store_true", help="draw the mouth with black ink (stick-figure host)")
    args = parser.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    data, rate = load_wav(args.voice)
    env = envelope(data, rate, args.fps, args.duration)

    script = None
    if args.script and os.path.exists(args.script):
        with open(args.script, encoding="utf-8") as handle:
            script = json.load(handle)
    timeline = build_timeline(script, args.duration)
    times = [item[0] for item in timeline]

    rig_dir = os.path.join(os.path.dirname(args.avatar), "rig")
    stem = os.path.splitext(os.path.basename(args.avatar))[0]
    rig_base = os.path.join(rig_dir, f"{stem}-base.png")
    rig_brow = os.path.join(rig_dir, f"{stem}-brow.png")

    source = rig_base if os.path.exists(rig_base) else args.avatar
    base = Image.open(source).convert("RGBA").resize((args.width, args.height), Image.LANCZOS)
    brow_layer = None
    if os.path.exists(rig_brow):
        brow_layer = Image.open(rig_brow).convert("RGBA").resize((args.width, args.height), Image.LANCZOS)

    w, h = base.size
    cx = w / 2
    mouth_y = h * 0.468
    eye_y = int(h * 0.381)
    eye_dx = w * 0.0806
    skin = skin_color(base, cx, mouth_y)

    count = len(env)
    prev_energy = 0.0
    emphasis = 0.0
    for index in range(count):
        t = index / args.fps
        energy = float(env[index])
        onset = max(0.0, energy - prev_energy)
        prev_energy = energy
        emphasis = emphasis * 0.82 + onset * 10
        emphasis = max(0.0, min(3.5, emphasis))

        frame = base.copy()
        viseme = viseme_at(timeline, times, t)
        draw_mouth(frame, int(cx), int(mouth_y), viseme, energy, skin, args.ink_mouth)

        if brow_layer is not None:
            offset = int(-2.4 * emphasis)
            shifted = Image.new("RGBA", frame.size, (0, 0, 0, 0))
            shifted.paste(brow_layer, (0, offset), brow_layer)
            frame = Image.alpha_composite(frame, shifted)

        blink_phase = t % 4.1
        if not args.no_blink and blink_phase < 0.11:
            draw_blink(frame, cx, eye_y, eye_dx, skin)

        angle = math.radians(0.85 * math.sin(t * 0.55 + 0.4) + 0.35 * math.sin(t * 1.7))
        scale = 1.0 + 0.005 * math.sin(t * 1.5) + 0.006 * emphasis
        dx = 3.2 * math.sin(t * 0.42)
        dy = 2.0 * math.sin(t * 0.66 + 1.1) - emphasis * 1.1
        frame = frame.transform(frame.size, Image.AFFINE, motion_matrix(angle, scale, dx, dy, (cx, h * 0.62)), resample=Image.BICUBIC)

        frame.save(os.path.join(args.out_dir, f"{index + 1:05d}.png"), "PNG", compress_level=1)
        if index % 150 == 0:
            print(f"frames {index}/{count}", flush=True)

    with open(os.path.join(args.out_dir, "meta.json"), "w", encoding="utf-8") as handle:
        json.dump({"frames": count, "fps": args.fps, "duration": args.duration}, handle)
    print(f"done {count} frames", flush=True)


if __name__ == "__main__":
    main()
