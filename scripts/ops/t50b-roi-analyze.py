#!/usr/bin/env python3
"""ROI activity + audio correlation analyzer for T-50 runner equivalence check."""
import json
import sys
import wave

import cv2
import librosa
import numpy as np


def analyze(audio_path, video_path):
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"cannot open {video_path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    diffs = []
    prev = None
    frames = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        frames += 1
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        h, w = gray.shape[:2]
        # Central-lower face/mouth ROI (works for both 1152x1536 baseline and 960x1280 runner crop).
        crop = gray[int(h * 0.50):int(h * 0.90), int(w * 0.25):int(w * 0.75)]
        crop = cv2.resize(crop, (160, 120), interpolation=cv2.INTER_AREA).astype(np.float32)
        if prev is not None:
            diffs.append(float(np.mean(np.abs(crop - prev))))
        prev = crop
    cap.release()
    audio, sr = librosa.load(audio_path, sr=16000, mono=True)
    duration = frames / fps if fps > 0 else 0
    rms = []
    for i in range(len(diffs)):
        t0 = int(i / fps * sr)
        t1 = int((i + 1) / fps * sr)
        seg = audio[t0:min(len(audio), t1)]
        rms.append(float(np.sqrt(np.mean(seg ** 2))) if len(seg) else 0.0)
    n = min(len(diffs), len(rms))
    diffs_v = np.array(diffs[:n], dtype=np.float64)
    rms_v = np.array(rms[:n], dtype=np.float64)
    active = int(np.sum(diffs_v > 0.5))
    active_fraction = active / len(diffs_v) if len(diffs_v) else 0.0
    best_r = 0.0
    best_lag = 0
    if n > 5 and np.std(diffs_v) > 1e-9 and np.std(rms_v) > 1e-9:
        for lag in range(-5, 6):
            if lag >= 0:
                a, b = diffs_v[lag:], rms_v[:n - lag]
            else:
                a, b = diffs_v[:n + lag], rms_v[-lag:]
            if len(a) < 5 or np.std(a) < 1e-9 or np.std(b) < 1e-9:
                continue
            r = float(np.corrcoef(a, b)[0, 1])
            if abs(r) > abs(best_r):
                best_r, best_lag = r, lag
    return {
        "video": video_path,
        "audio": audio_path,
        "frames": frames,
        "fps": round(fps, 3),
        "durationSec": round(duration, 3),
        "diffSamples": len(diffs_v),
        "activeFrames": active,
        "activeFraction": round(active_fraction, 4),
        "meanRoiDiff": round(float(np.mean(diffs_v)) if len(diffs_v) else 0.0, 4),
        "bestCorr": round(best_r, 4),
        "bestLagFrames": best_lag,
        "bestLagMs": round(best_lag / fps * 1000) if fps else 0,
        "audioRmsMean": round(float(np.mean(rms_v)) if len(rms_v) else 0.0, 5),
    }


def main():
    if len(sys.argv) < 7:
        raise SystemExit("usage: analyze.py <out.json> <audio8> <baseline8> <runner8> <audio288> <baseline288> <runner288>")
    out = sys.argv[1]
    audio8, base8, run8, audio288, base288, run288 = sys.argv[2:8]
    result = {
        "8s": {"baseline": analyze(audio8, base8), "runner": analyze(audio8, run8)},
        "288s": {"baseline": analyze(audio288, base288), "runner": analyze(audio288, run288)},
    }
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)
    print("T50B_ROI_JSON=" + json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
