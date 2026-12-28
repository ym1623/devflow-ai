#!/usr/bin/env python3
"""Independent 4s lip-sync A/B metrics for Phase B (lipsync v2).

Complements docs/research/independent/lipsync-ab-metrics.py with explicit
cheek-spillover measures (motion, chroma/source delta, sharpness) and frame
level --enhance 0 parity. Uses OpenCV/numpy only; no product imports.

  python phase-b-lipsync-metrics.py \
    --baseline <old baseline mp4> --after <v2 enhanced mp4> \
    --enhance0 <v2 --enhance 0 mp4> [--v1 <v1 after mp4>] \
    --audio <audio-4s.wav> --source <face-480x640.jpg> --out <metrics.json>
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import wave

import cv2
import numpy as np

ROIS = {
    "face": (69, 10, 396, 516),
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
    if not frames:
        raise SystemExit(f"no frames decoded: {path}")
    return frames


def gray(frame):
    return cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32)


def roi(arr, box):
    x1, y1, x2, y2 = box
    return arr[y1:y2, x1:x2]


def sharpness(g):
    lap = cv2.Laplacian(g, cv2.CV_32F, ksize=3)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    hf = g - cv2.GaussianBlur(g, (0, 0), 2.0)
    return float(lap.var()), float(np.mean(gx * gx + gy * gy)), float(np.std(hf))


def roi_metrics(frames, source, box):
    gs = [gray(f) for f in frames]
    src_y = gray(source)
    laps, tens, hfs, chroma_maes, y_maes = [], [], [], [], []
    sx1, sy1, sx2, sy2 = box
    src_chroma = cv2.cvtColor(source[sy1:sy2, sx1:sx2], cv2.COLOR_BGR2YCrCb).astype(np.float32)[:, :, 1:]
    src_luma = src_y[sy1:sy2, sx1:sx2]
    for frame, g in zip(frames, gs):
        lap, ten, hf = sharpness(roi(g, box))
        laps.append(lap); tens.append(ten); hfs.append(hf)
        patch = cv2.cvtColor(frame[sy1:sy2, sx1:sx2], cv2.COLOR_BGR2YCrCb).astype(np.float32)
        chroma_maes.append(float(np.mean(np.abs(patch[:, :, 1:] - src_chroma))))
        y_maes.append(float(np.mean(np.abs(roi(g, box) - src_luma))))
    motion = []
    for i in range(1, len(frames)):
        motion.append(float(np.mean(np.abs(roi(gs[i], box) - roi(gs[i - 1], box)))))
    motion_arr = np.asarray(motion, dtype=np.float32)
    return {
        "frames": len(frames),
        "laplacianVarMean": round(float(np.mean(laps)), 3),
        "tenengradMean": round(float(np.mean(tens)), 3),
        "hfStdMean": round(float(np.mean(hfs)), 3),
        "chromaMaeMean": round(float(np.mean(chroma_maes)), 3),
        "sourceLumaMaeMean": round(float(np.mean(y_maes)), 3),
        "motionMean": round(float(motion_arr.mean()), 3) if len(motion_arr) else 0.0,
        "motionP95": round(float(np.percentile(motion_arr, 95)), 3) if len(motion_arr) else 0.0,
        "motionMax": round(float(motion_arr.max()), 3) if len(motion_arr) else 0.0,
        "activeFraction": round(float(np.mean(motion_arr > max(0.35, float(np.percentile(motion_arr, 50))))), 4) if len(motion_arr) else 0.0,
    }


def audio_env(path, fps, count):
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


def video_meta(path):
    cap = cv2.VideoCapture(path)
    meta = {
        "width": int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0),
        "height": int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0),
        "fps": round(float(cap.get(cv2.CAP_PROP_FPS) or 0), 3),
        "declaredFrames": int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0),
        "bytes": os.path.getsize(path),
        "sha256": hashlib.sha256(open(path, "rb").read()).hexdigest(),
    }
    cap.release()
    return meta


def summarize(frames, source, audio):
    out = {"video": None, "rois": {}}
    for name, box in ROIS.items():
        out["rois"][name] = roi_metrics(frames, source, box)
    mouth_motion = []
    gs = [gray(f) for f in frames]
    for i in range(1, len(frames)):
        mouth_motion.append(float(np.mean(np.abs(roi(gs[i], ROIS["mouth"]) - roi(gs[i - 1], ROIS["mouth"])))))
    n = min(len(mouth_motion), len(audio))
    if n >= 4 and np.std(mouth_motion[:n]) > 1e-9 and np.std(audio[:n]) > 1e-9:
        out["mouthMotionAudioCorrZeroLag"] = round(float(np.corrcoef(mouth_motion[:n], audio[:n])[0, 1]), 4)
    else:
        out["mouthMotionAudioCorrZeroLag"] = 0.0
    out["cheekSpillover"] = {
        "motionMean": out["rois"]["cheek"]["motionMean"],
        "motionP95": out["rois"]["cheek"]["motionP95"],
        "chromaMaeMean": out["rois"]["cheek"]["chromaMaeMean"],
        "sourceLumaMaeMean": out["rois"]["cheek"]["sourceLumaMaeMean"],
        "laplacianVarMean": out["rois"]["cheek"]["laplacianVarMean"],
        "tenengradMean": out["rois"]["cheek"]["tenengradMean"],
    }
    out["mouth"] = {
        "laplacianVarMean": out["rois"]["mouth"]["laplacianVarMean"],
        "tenengradMean": out["rois"]["mouth"]["tenengradMean"],
        "hfStdMean": out["rois"]["mouth"]["hfStdMean"],
        "chromaMaeMean": out["rois"]["mouth"]["chromaMaeMean"],
        "motionMean": out["rois"]["mouth"]["motionMean"],
        "activeFraction": out["rois"]["mouth"]["activeFraction"],
    }
    return out


def frame_diff(a_frames, b_frames):
    n = min(len(a_frames), len(b_frames))
    diffs = [float(np.abs(a_frames[i].astype(np.float32) - b_frames[i].astype(np.float32)).mean()) for i in range(n)]
    return {
        "comparedFrames": n,
        "framesDifferent": int(sum(1 for d in diffs if d > 1e-6)),
        "meanAbsDiff": round(float(np.mean(diffs)), 6) if diffs else None,
        "maxFrameMeanAbsDiff": round(float(np.max(diffs)), 6) if diffs else None,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline", required=True)
    ap.add_argument("--after", required=True)
    ap.add_argument("--enhance0", required=True)
    ap.add_argument("--v1", default="")
    ap.add_argument("--audio", required=True)
    ap.add_argument("--source", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    source = cv2.imread(args.source)
    if source is None:
        raise SystemExit(f"cannot read source image: {args.source}")
    data = {
        "tool": "phase-b-lipsync-metrics.py",
        "rois": ROIS,
        "inputs": {
            "baseline": video_meta(args.baseline),
            "after": video_meta(args.after),
            "enhance0": video_meta(args.enhance0),
            **({"v1": video_meta(args.v1)} if args.v1 else {}),
        },
    }
    base_frames = read_frames(args.baseline)
    after_frames = read_frames(args.after)
    off_frames = read_frames(args.enhance0)
    v1_frames = read_frames(args.v1) if args.v1 else None
    fps = 25.0
    audio = audio_env(args.audio, fps, max(len(base_frames), len(after_frames), len(off_frames)))
    data["baseline"] = summarize(base_frames, source, audio)
    data["after"] = summarize(after_frames, source, audio)
    if v1_frames:
        data["v1"] = summarize(v1_frames, source, audio)
    data["enhance0Parity"] = {
        "vsBaseline": frame_diff(base_frames, off_frames),
        "sha256Equal": data["inputs"]["baseline"]["sha256"] == data["inputs"]["enhance0"]["sha256"],
    }
    data["deltas"] = {
        "mouthLaplacianRatioAfterOverBaseline": round(data["after"]["mouth"]["laplacianVarMean"] / max(1e-9, data["baseline"]["mouth"]["laplacianVarMean"]), 3),
        "mouthTenengradRatioAfterOverBaseline": round(data["after"]["mouth"]["tenengradMean"] / max(1e-9, data["baseline"]["mouth"]["tenengradMean"]), 3),
        "cheekMotionRatioAfterOverBaseline": round(data["after"]["cheekSpillover"]["motionMean"] / max(1e-9, data["baseline"]["cheekSpillover"]["motionMean"]), 3),
        "cheekChromaMaeAfterMinusBaseline": round(data["after"]["cheekSpillover"]["chromaMaeMean"] - data["baseline"]["cheekSpillover"]["chromaMaeMean"], 3),
        "cheekSourceLumaMaeAfterMinusBaseline": round(data["after"]["cheekSpillover"]["sourceLumaMaeMean"] - data["baseline"]["cheekSpillover"]["sourceLumaMaeMean"], 3),
        "cheekLaplacianRatioAfterOverBaseline": round(data["after"]["cheekSpillover"]["laplacianVarMean"] / max(1e-9, data["baseline"]["cheekSpillover"]["laplacianVarMean"]), 3),
    }
    if v1_frames:
        data["deltas"]["mouthLaplacianRatioAfterOverV1"] = round(data["after"]["mouth"]["laplacianVarMean"] / max(1e-9, data["v1"]["mouth"]["laplacianVarMean"]), 3)
        data["deltas"]["cheekMotionRatioAfterOverV1"] = round(data["after"]["cheekSpillover"]["motionMean"] / max(1e-9, data["v1"]["cheekSpillover"]["motionMean"]), 3)
        data["deltas"]["cheekChromaMaeAfterMinusV1"] = round(data["after"]["cheekSpillover"]["chromaMaeMean"] - data["v1"]["cheekSpillover"]["chromaMaeMean"], 3)
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print(json.dumps({
        "out": args.out,
        "baseline": {"mouth": data["baseline"]["mouth"], "cheek": data["baseline"]["cheekSpillover"]},
        "after": {"mouth": data["after"]["mouth"], "cheek": data["after"]["cheekSpillover"]},
        "v1": {"mouth": data["v1"]["mouth"], "cheek": data["v1"]["cheekSpillover"]} if v1_frames else None,
        "enhance0Parity": data["enhance0Parity"],
        "deltas": data["deltas"],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
