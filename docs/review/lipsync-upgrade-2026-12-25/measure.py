#!/usr/bin/env python3
"""Reproducible A/B metrics for the devflow-ai lip-sync quality upgrade.

Usage:
  .tools/wav2lip/env/Scripts/python.exe docs/review/lipsync-upgrade-2026-12-25/measure.py \
    --baseline <baseline.mp4> --after <after.mp4> --audio <audio-4s.wav> \
    --source <face.jpg> --out <metrics.json>

Reads video frames with OpenCV and computes objective, non-fabricated metrics
on fixed ROIs: sharpness/detail, chroma error vs the source face, mouth motion
vs audio RMS correlation and quiet-frame temporal stability.
"""
import argparse
import json
import os
import sys
import wave

import cv2
import numpy as np

ROIS = {
    "face": (69, 10, 396, 516),       # x1, y1, x2, y2
    "mouth": (170, 350, 300, 460),
    "lower_face": (90, 330, 390, 520),
    "cheek": (95, 300, 175, 365),
}


def read_frames(path):
    cap = cv2.VideoCapture(path)
    frames = []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        frames.append(frame)
    cap.release()
    return frames


def gray(frame):
    return cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32)


def roi(gray_img, box):
    x1, y1, x2, y2 = box
    return gray_img[y1:y2, x1:x2]


def sharpness(roi_gray):
    lap = cv2.Laplacian(roi_gray, cv2.CV_32F, ksize=3)
    gx = cv2.Sobel(roi_gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(roi_gray, cv2.CV_32F, 0, 1, ksize=3)
    return {
        "laplacian_var": round(float(lap.var()), 3),
        "tenengrad": round(float(np.mean(gx * gx + gy * gy)), 3),
    }


def hf_std(roi_gray):
    blur = cv2.GaussianBlur(roi_gray, (0, 0), 2.0)
    return round(float(np.std(roi_gray - blur)), 3)


def chroma_stats(frame, source):
    gx1, gy1, gx2, gy2 = ROIS["mouth"]
    pred = cv2.cvtColor(frame[gy1:gy2, gx1:gx2], cv2.COLOR_BGR2YCrCb).astype(np.float32)
    src = cv2.cvtColor(source[gy1:gy2, gx1:gx2], cv2.COLOR_BGR2YCrCb).astype(np.float32)
    chroma_mae = float(np.mean(np.abs(pred[:, :, 1:] - src[:, :, 1:])))
    rgb = cv2.cvtColor(frame[gy1:gy2, gx1:gx2], cv2.COLOR_BGR2RGB).astype(np.float32).mean(axis=(0, 1))
    return {
        "chroma_mae": round(chroma_mae, 3),
        "mean_rgb": [round(float(v), 1) for v in rgb],
    }


def read_wav_rms(path, fps, count):
    with wave.open(path, "rb") as handle:
        rate = handle.getframerate()
        channels = handle.getnchannels()
        data = np.frombuffer(handle.readframes(handle.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    rms = []
    for index in range(count):
        center = int((index / fps) * rate)
        half = int(0.025 * rate)
        chunk = data[max(0, center - half): min(len(data), center + half)]
        rms.append(float(np.sqrt(np.mean(chunk * chunk))) if len(chunk) else 0.0)
    return np.asarray(rms, dtype=np.float32)


def motion_and_sync(frames, audio_rms):
    grays = [gray(f) for f in frames]
    mouth = [roi(g, ROIS["mouth"]) for g in grays]
    motion = np.zeros(len(frames), dtype=np.float32)
    for i in range(1, len(frames)):
        motion[i] = float(np.mean(np.abs(mouth[i] - mouth[i - 1])))
    n = min(len(motion), len(audio_rms))
    motion = motion[:n]
    audio = audio_rms[:n]
    best_lag, best_corr = 0, -2.0
    for lag in range(-6, 7):
        if lag >= 0:
            a = audio[: n - lag]
            m = motion[lag:]
        else:
            a = audio[-lag:]
            m = motion[: n + lag]
        if len(a) < 4 or np.std(a) < 1e-9 or np.std(m) < 1e-9:
            continue
        corr = float(np.corrcoef(a, m)[0, 1])
        if corr > best_corr:
            best_corr, best_lag = corr, lag
    zero_corr = float(np.corrcoef(audio, motion)[0, 1]) if np.std(audio) > 1e-9 and np.std(motion) > 1e-9 else 0.0
    threshold = max(0.35, float(np.percentile(motion, 50)))
    active = float(np.mean(motion > threshold))
    quiet_cut = float(np.percentile(audio, 30))
    quiet = audio <= quiet_cut
    return {
        "frames": len(frames),
        "mean_mouth_motion": round(float(motion.mean()), 3),
        "p95_mouth_motion": round(float(np.percentile(motion, 95)), 3),
        "zero_lag_corr": round(zero_corr, 4),
        "best_corr": round(best_corr, 4),
        "best_lag_frames": int(best_lag),
        "best_lag_ms": int(best_lag * 40),
        "active_fraction": round(active, 4),
        "quiet_frame_motion": round(float(motion[quiet].mean()), 3),
        "max_mouth_motion": round(float(motion.max()), 3),
    }


def summarize(frames, audio_rms, source):
    grays = [gray(f) for f in frames]
    result = {"frame_count": len(frames), "sharpness": {}, "chroma": chroma_stats(frames[0], source)}
    for name, box in ROIS.items():
        vals_lap = []
        vals_ten = []
        vals_hf = []
        for g in grays:
            r = roi(g, box)
            s = sharpness(r)
            vals_lap.append(s["laplacian_var"])
            vals_ten.append(s["tenengrad"])
            vals_hf.append(hf_std(r))
        result["sharpness"][name] = {
            "laplacian_var_mean": round(float(np.mean(vals_lap)), 3),
            "tenengrad_mean": round(float(np.mean(vals_ten)), 3),
            "hf_std_mean": round(float(np.mean(vals_hf)), 3),
        }
    result.update(motion_and_sync(frames, audio_rms))
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline", required=True)
    parser.add_argument("--after", required=True)
    parser.add_argument("--legacy-off", default="")
    parser.add_argument("--audio", required=True)
    parser.add_argument("--source", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    source = cv2.imread(args.source)
    base_frames = read_frames(args.baseline)
    after_frames = read_frames(args.after)
    fps = 25.0
    audio_rms = read_wav_rms(args.audio, fps, max(len(base_frames), len(after_frames)))
    payload = {
        "rois": ROIS,
        "baseline": summarize(base_frames, audio_rms, source),
        "after": summarize(after_frames, audio_rms, source),
    }
    if args.legacy_off:
        off_frames = read_frames(args.legacy_off)
        n = min(len(base_frames), len(off_frames))
        diffs = [
            float(np.abs(base_frames[i].astype(np.float32) - off_frames[i].astype(np.float32)).mean())
            for i in range(n)
        ]
        payload["legacy_off_parity"] = {
            "compared_frames": n,
            "mean_abs_diff_vs_original_baseline": round(float(np.mean(diffs)), 4),
            "max_frame_mean_abs_diff": round(float(np.max(diffs)), 4),
        }
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print(json.dumps(payload, ensure_ascii=False))


if __name__ == "__main__":
    main()
