#!/usr/bin/env python3
"""Simple objective metrics for a lip-sync output video (or frame sequence).

Limitations (also written into the JSON output):
- correlation between mouth-ROI frame-difference energy and audio RMS envelope
  is a coarse activity/alignment proxy, NOT a viseme or lip-sync accuracy score;
- head/face/camera motion inside the ROI can inflate mouth energy;
- single fixed normalized ROI; results depend on framing/crop/ROI choice.

Inputs are expected in a local temp work dir prepared by eval-lipsync.mjs.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import wave

import numpy as np
from PIL import Image


def load_audio(path: str):
    with wave.open(path, "rb") as handle:
        channels = handle.getnchannels()
        width = handle.getsampwidth()
        rate = handle.getframerate()
        frames = handle.readframes(handle.getnframes())
    if width != 2:
        raise SystemExit(f"expected 16-bit PCM wav, got sample width {width}")
    data = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    return data, rate


def audio_envelope(data: np.ndarray, rate: int, fps: float, count: int) -> np.ndarray:
    values = np.zeros(count, dtype=np.float32)
    for idx in range(count):
        start = int((idx / fps) * rate)
        end = int(((idx + 1) / fps) * rate)
        chunk = data[start:end]
        if len(chunk):
            values[idx] = float(np.sqrt(np.mean(chunk * chunk)))
    peak = float(np.max(values)) or 1.0
    return values / peak


def pearson(a: np.ndarray, b: np.ndarray) -> float:
    n = min(len(a), len(b))
    if n < 3:
        return 0.0
    x = a[:n] - float(np.mean(a[:n]))
    y = b[:n] - float(np.mean(b[:n]))
    denom = float(np.sqrt(np.sum(x * x) * np.sum(y * y)))
    if denom < 1e-9:
        return 0.0
    return float(np.sum(x * y) / denom)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames-dir", required=True)
    ap.add_argument("--audio", required=True)
    ap.add_argument("--meta", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--roi", default="0.33,0.40,0.67,0.56", help="normalized x0,y0,x1,y1 mouth ROI")
    args = ap.parse_args()

    meta = json.load(open(args.meta, "r", encoding="utf-8"))
    fps = float(meta.get("fps") or 25)
    files = sorted(
        os.path.join(args.frames_dir, name)
        for name in os.listdir(args.frames_dir)
        if name.lower().endswith((".png", ".jpg", ".jpeg"))
    )
    if not files:
        raise SystemExit("no extracted frames")
    x0, y0, x1, y1 = [float(item) for item in args.roi.split(",")]

    crops = []
    full_luma = []
    for path in files:
        image = Image.open(path).convert("L")
        width, height = image.size
        box = (
            max(0, min(width - 1, int(round(x0 * width)))),
            max(0, min(height - 1, int(round(y0 * height)))),
            max(1, min(width, int(round(x1 * width)))),
            max(1, min(height, int(round(y1 * height)))),
        )
        crops.append(np.asarray(image.crop(box), dtype=np.float32))
        full_luma.append(float(np.asarray(image, dtype=np.float32).mean()))

    mouth_energy = [0.0]
    for prev, cur in zip(crops, crops[1:]):
        if prev.shape != cur.shape:
            mouth_energy.append(0.0)
            continue
        mouth_energy.append(float(np.mean(np.abs(cur - prev))) / 255.0)

    audio, rate = load_audio(args.audio)
    envelope = audio_envelope(audio, rate, fps, len(files))

    mouth = np.asarray(mouth_energy, dtype=np.float32)
    corr0 = pearson(mouth, envelope)
    best = {"lagFrames": 0, "r": corr0, "absR": abs(corr0)}
    for lag in range(-3, 4):
        if lag == 0:
            continue
        if lag > 0:
            r = pearson(mouth[lag:], envelope[:-lag])
        else:
            r = pearson(mouth[:lag], envelope[-lag:])
        if abs(r) > best["absR"]:
            best = {"lagFrames": lag, "r": r, "absR": abs(r)}

    audio_duration = len(audio) / float(rate)
    result = {
        "ok": True,
        "video": {
            "width": meta.get("width"),
            "height": meta.get("height"),
            "fps": meta.get("fps"),
            "durationSec": meta.get("durationSec"),
            "frameCount": len(files),
            "codec": meta.get("codec"),
        },
        "audio": {
            "durationSec": round(audio_duration, 4),
            "sampleRate": rate,
            "rmsEnvelopeNormalized": [round(float(v), 4) for v in envelope.tolist()],
        },
        "mouthRoi": {"x0": x0, "y0": y0, "x1": x1, "y1": y1, "normalized": True},
        "mouthMotionEnergy": [round(float(v), 5) for v in mouth.tolist()],
        "metrics": {
            "mouthEnergyMean": round(float(mouth.mean()), 5),
            "mouthEnergyMax": round(float(mouth.max()), 5),
            "mouthEnergyStd": round(float(mouth.std()), 5),
            "mouthMotionP95": round(float(np.percentile(mouth, 95)), 5),
            "audioEnvelopeMean": round(float(envelope.mean()), 4),
            "fullLumaMean": round(float(np.mean(full_luma)), 2),
            "mouthVsAudioPearsonLag0": round(corr0, 4),
            "bestLagFrames": best["lagFrames"],
            "bestLagR": round(best["r"], 4),
            "bestAbsR": round(best["absR"], 4),
            "framesWithMotion": int((mouth > 0.0005).sum()),
        },
        "limitations": [
            "Pearson correlation between mouth-ROI frame-difference energy and audio RMS envelope is a coarse activity/alignment proxy, not viseme accuracy.",
            "Global head/camera motion inside the ROI inflates mouth energy; use the same ROI and framing for before/after comparisons.",
            "Single fixed normalized ROI; unsuitable for arbitrary shot composition without adjusting --roi.",
            "Best lag search is +/-3 frames (at 25fps = +/-0.12s) and can overfit short clips.",
        ],
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
    print(json.dumps(result["metrics"], ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
