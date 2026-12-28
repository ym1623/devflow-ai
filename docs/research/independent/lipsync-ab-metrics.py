#!/usr/bin/env python3
"""Independent A/B metrics for lip-sync output videos (OpenCV/numpy).

Computes sharpness/detail (Laplacian variance, Tenengrad), mouth chroma error
against the source face, mouth motion and audio-envelope correlation on fixed
ROIs. This is an independent re-implementation of the review metrics; same ROI
coordinates allow direct numeric comparison with the implementer's report.

Usage:
  python lipsync-ab-metrics.py --baseline base.mp4 --after after.mp4 \
    --legacy legacy.mp4 --audio audio-4s.wav --source face.jpg --out metrics.json
"""
from __future__ import annotations

import argparse
import json
import wave

import cv2
import numpy as np

ROIS = {
    "face": (69, 10, 396, 516),
    "mouth": (170, 350, 300, 460),
    "lower_face": (90, 330, 390, 520),
    "cheek": (95, 300, 175, 365),
}


def read_frames(path: str):
    cap = cv2.VideoCapture(path)
    frames = []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        frames.append(frame)
    cap.release()
    if not frames:
        raise SystemExit(f"no frames decoded: {path}")
    return frames


def gray(frame):
    return cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32)


def roi(g, box):
    x0, y0, x1, y1 = box
    return g[y0:y1, x0:x1]


def sharpness(g):
    lap = cv2.Laplacian(g, cv2.CV_32F, ksize=3)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    hf = g - cv2.GaussianBlur(g, (0, 0), 2.0)
    return float(lap.var()), float(np.mean(gx * gx + gy * gy)), float(np.std(hf))


def chroma_stats(frame, source):
    x0, y0, x1, y1 = ROIS["mouth"]
    pred = cv2.cvtColor(frame[y0:y1, x0:x1], cv2.COLOR_BGR2YCrCb).astype(np.float32)
    src = cv2.cvtColor(source[y0:y1, x0:x1], cv2.COLOR_BGR2YCrCb).astype(np.float32)
    mae = float(np.mean(np.abs(pred[:, :, 1:] - src[:, :, 1:])))
    rgb = cv2.cvtColor(frame[y0:y1, x0:x1], cv2.COLOR_BGR2RGB).astype(np.float32).mean(axis=(0, 1))
    return mae, [round(float(v), 1) for v in rgb]


def audio_env(path: str, fps: float, count: int):
    with wave.open(path, "rb") as handle:
        rate = handle.getframerate()
        channels = handle.getnchannels()
        raw = handle.readframes(handle.getnframes())
    data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    out = []
    for i in range(count):
        a = int((i / fps) * rate)
        b = int(((i + 1) / fps) * rate)
        chunk = data[a:b]
        out.append(float(np.sqrt(np.mean(chunk * chunk))) if len(chunk) else 0.0)
    arr = np.asarray(out, dtype=np.float32)
    peak = float(arr.max()) or 1.0
    return arr / peak


def summary(frames, audio, source):
    grays = [gray(f) for f in frames]
    res = {"frameCount": len(frames), "sharpness": {}, "chroma": {}}
    for name, box in ROIS.items():
        vals = [sharpness(roi(g, box)) for g in grays]
        arr = np.asarray(vals)
        res["sharpness"][name] = {
            "laplacianVar": round(float(arr[:, 0].mean()), 3),
            "tenengrad": round(float(arr[:, 1].mean()), 3),
            "hfStd": round(float(arr[:, 2].mean()), 3),
        }
    mae, rgb = chroma_stats(frames[0], source)
    res["chroma"] = {"mouthChromaMAE": round(mae, 3), "meanRGB": rgb}
    mouth = [roi(g, ROIS["mouth"]) for g in grays]
    motion = np.zeros(len(frames), dtype=np.float32)
    for i in range(1, len(frames)):
        motion[i] = float(np.mean(np.abs(mouth[i] - mouth[i - 1])))
    n = min(len(motion), len(audio))
    m, a = motion[:n], audio[:n]
    corr0 = float(np.corrcoef(m, a)[0, 1]) if np.std(m) > 1e-9 and np.std(a) > 1e-9 else 0.0
    best_lag, best_r = 0, -2.0
    for lag in range(-6, 7):
        if lag >= 0:
            aa, mm = a[: n - lag], m[lag:]
        else:
            aa, mm = a[-lag:], m[: n + lag]
        if len(aa) < 4 or np.std(aa) < 1e-9 or np.std(mm) < 1e-9:
            continue
        r = float(np.corrcoef(aa, mm)[0, 1])
        if r > best_r:
            best_r, best_lag = r, lag
    res["motion"] = {
        "mean": round(float(m.mean()), 3),
        "p95": round(float(np.percentile(m, 95)), 3),
        "activeFraction": round(float(np.mean(m > max(0.35, float(np.percentile(m, 50))))), 4),
        "zeroLagCorr": round(corr0, 4),
        "bestCorr": round(best_r, 4),
        "bestLagFrames": int(best_lag),
    }
    return res


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline", required=True)
    ap.add_argument("--after", required=True)
    ap.add_argument("--legacy", default="")
    ap.add_argument("--audio", required=True)
    ap.add_argument("--source", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    source = cv2.imread(args.source)
    if source is None:
        raise SystemExit("could not read source image")
    base = read_frames(args.baseline)
    after = read_frames(args.after)
    fps = 25.0
    env = audio_env(args.audio, fps, max(len(base), len(after)))
    out = {"rois": ROIS, "baseline": summary(base, env, source), "after": summary(after, env, source)}
    if args.legacy:
        legacy = read_frames(args.legacy)
        n = min(len(base), len(legacy))
        diffs = [float(np.abs(base[i].astype(np.float32) - legacy[i].astype(np.float32)).mean()) for i in range(n)]
        out["legacyOffParity"] = {
            "comparedFrames": n,
            "meanAbsDiff": round(float(np.mean(diffs)), 4),
            "maxFrameMeanAbsDiff": round(float(np.max(diffs)), 4),
        }
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(out, handle, ensure_ascii=False, indent=2)
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
