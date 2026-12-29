#!/usr/bin/env python3
"""Diagnostic: decompose the residual cheek Tenengrad (+25%) in v2 and test
parameter-only tweaks on the same 4s predictions without touching repo code.

Run with the Wav2Lip Python environment:
  python docs/review/lipsync-upgrade-2026-12-25/v3/cheek_diag.py <work-dir>

<work-dir> must contain:
  assets/face-480x640.jpg + assets/audio-4s.wav   (same 4s sample as metrics)
  assets/baseline-enhance0.mp4                    (v2 baseline evidence mp4)
  models/{wav2lip.onnx,scrfd_2.5g_bnkps.onnx}     (local model dir)

Set FFMPEG_PATH if ffmpeg is not at .tools/ffmpeg/bin/ffmpeg.exe.
Writes <work-dir>/cheek_diag.json + diag/*.mp4 + diag/*.metrics.json.
"""
import copy
import hashlib
import json
import os
import subprocess
import sys
import wave

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, "backend", "engines"))
import wav2lip_core as core  # noqa: E402

work = sys.argv[1]
image_path = os.path.join(work, "assets", "face-480x640.jpg")
audio_path = os.path.join(work, "assets", "audio-4s.wav")
models_dir = os.path.join(work, "models")
out_dir = os.path.join(work, "diag")
os.makedirs(out_dir, exist_ok=True)
ffmpeg = os.environ.get("FFMPEG_PATH") or os.path.join(REPO, ".tools", "ffmpeg", "bin", "ffmpeg.exe")
python = sys.executable
measure_py = os.path.join(REPO, "docs", "review", "lipsync-upgrade-2026-12-25", "measure.py")
baseline_ref = os.path.join(work, "assets", "baseline-enhance0.mp4")

image = cv2.imread(image_path)
detector = core.ScrfdDetector.from_model(os.path.join(models_dir, "scrfd_2.5g_bnkps.onnx"))
detections, keypoints = detector.detect(image, det_thresh=0.3)
report = core.precheck_face(image, detections, keypoints)
assert report.get("ok"), report
with wave.open(audio_path, "rb") as handle:
    assert handle.getframerate() == 16000 and handle.getnchannels() == 1
    wav = np.frombuffer(handle.readframes(handle.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
mels = core.compute_mel_chunks(wav, fps=25.0)
session = core.create_inference_session(os.path.join(models_dir, "wav2lip.onnx"))
aligned_face, matrix = core.align_face(image, keypoints[0], size=256, scale=1.4)
sub_face = core.sub_face_for(aligned_face, face_mode=0, pads=4, img_size=96)
predictions = core.run_wav2lip(session, sub_face, mels, img_size=96)
print("predictions", len(predictions), flush=True)

DEFAULT_CONFIG = copy.deepcopy(core.ENHANCE_CONFIG)


def encode(name, enhance, overrides):
    core.ENHANCE_CONFIG.clear()
    core.ENHANCE_CONFIG.update(copy.deepcopy(DEFAULT_CONFIG))
    core.ENHANCE_CONFIG.update(overrides)
    target = os.path.join(out_dir, name + ".mp4")
    height, width = image.shape[:2]
    cmd = [
        ffmpeg, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
        "-s", f"{width}x{height}", "-r", "25", "-i", "-", "-an",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", target,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for frame in core.blend_frames(image, aligned_face, predictions, matrix, face_mode=0, pads=4, enhance=enhance):
        proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    assert proc.wait() == 0, name
    return target


variants = [
    ("base_enhance0", False, {}),
    ("v2_current", True, {}),
    ("gamma_0.35", True, {"full_mask_gamma": 0.35}),
    ("gamma_0.45", True, {"full_mask_gamma": 0.45}),
    ("gamma_0.50", True, {"full_mask_gamma": 0.50}),
    ("axes_44_24", True, {"mask_axes": (44, 24)}),
    ("axes_44_22", True, {"mask_axes": (44, 22)}),
    ("center_128_194_axes_44_26", True, {"mask_center": (128, 194), "mask_axes": (44, 26)}),
    ("detail_0.6", True, {"detail_strength": 0.6}),
    ("detail_0.6_axes_44_24", True, {"detail_strength": 0.6, "mask_axes": (44, 24)}),
    ("post_0.35", True, {"post_sharpen_amount": 0.35}),
    ("post_0", True, {"post_sharpen_amount": 0.0}),
    ("detail_0", True, {"detail_strength": 0.0}),
]


def sha(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


mask = core.build_mouth_mask(0, 4)
rois = {
    "face": (69, 10, 396, 516),
    "mouth": (170, 350, 300, 460),
    "lower_face": (90, 330, 390, 520),
    "cheek": (95, 300, 175, 365),
}
weights = {}
M = np.array(matrix, dtype=np.float32)
for label, (x1, y1, x2, y2) in rois.items():
    corners = np.array([[[x1, y1]], [[x2, y1]], [[x2, y2]], [[x1, y2]]], dtype=np.float32)
    aligned = cv2.transform(corners, M).reshape(-1, 2)
    roi_mask = np.zeros((256, 256), dtype=np.uint8)
    cv2.fillPoly(roi_mask, [np.round(aligned).astype(np.int32)], 255)
    sel = roi_mask > 0
    weights[label] = {
        "aligned_polygon": aligned.round(2).tolist(),
        "mean_mask_weight": round(float(mask[sel].mean()), 4),
        "max_mask_weight": round(float(mask[sel].max()), 4),
    }

results = []
for name, enhance, overrides in variants:
    path = encode(name, enhance, overrides)
    out_json = os.path.join(out_dir, name + ".metrics.json")
    r = subprocess.run(
        [
            python, measure_py, "--baseline", baseline_ref, "--after", path,
            "--audio", audio_path, "--source", image_path, "--out", out_json,
        ],
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stderr
    data = json.load(open(out_json, encoding="utf-8"))
    b = data["baseline"]
    a = data["after"]
    row = {
        "name": name,
        "sha256": sha(path),
        "bytes": os.path.getsize(path),
        "mouth_lap": a["sharpness"]["mouth"]["laplacian_var_mean"],
        "mouth_lap_ratio": round(a["sharpness"]["mouth"]["laplacian_var_mean"] / b["sharpness"]["mouth"]["laplacian_var_mean"], 3),
        "mouth_ten": a["sharpness"]["mouth"]["tenengrad_mean"],
        "mouth_ten_ratio": round(a["sharpness"]["mouth"]["tenengrad_mean"] / b["sharpness"]["mouth"]["tenengrad_mean"], 3),
        "cheek_lap": a["sharpness"]["cheek"]["laplacian_var_mean"],
        "cheek_lap_pct": round((a["sharpness"]["cheek"]["laplacian_var_mean"] / b["sharpness"]["cheek"]["laplacian_var_mean"] - 1) * 100, 2),
        "cheek_ten": a["sharpness"]["cheek"]["tenengrad_mean"],
        "cheek_ten_pct": round((a["sharpness"]["cheek"]["tenengrad_mean"] / b["sharpness"]["cheek"]["tenengrad_mean"] - 1) * 100, 2),
        "face_lap_pct": round((a["sharpness"]["face"]["laplacian_var_mean"] / b["sharpness"]["face"]["laplacian_var_mean"] - 1) * 100, 2),
        "lower_lap": a["sharpness"]["lower_face"]["laplacian_var_mean"],
        "chroma_mae": a["chroma"]["chroma_mae"],
        "active_fraction": a["active_fraction"],
        "mean_mouth_motion": a["mean_mouth_motion"],
    }
    results.append(row)
    print(json.dumps(row), flush=True)

payload = {
    "note": "Offline diagnostic on identical 4s Wav2Lip predictions; repo code untouched (ENHANCE_CONFIG monkeypatched in-process). Percentages are relative to the enhance=0 baseline.",
    "baseline_reference_sha256": sha(baseline_ref),
    "base_enhance0_sha256": results[0]["sha256"],
    "base_matches_v2_baseline": results[0]["sha256"] == sha(baseline_ref),
    "v2_mask_roi_weights": weights,
    "results": results,
}
json.dump(payload, open(os.path.join(work, "cheek_diag.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("DONE")
