#!/usr/bin/env python3
"""Read-only Wav2Lip channel-order diagnostic (runs inside deployed container).

Runs the real ONNX model on one real face + 2s Chinese audio and compares
input/output channel-order variants (BGR/RGB) on a few frames, and runs the
current self-developed runner for a 2s full before-frame capture.
"""
import argparse
import base64
import io
import json
import os
import subprocess
import sys
import wave
import zlib

import cv2
import numpy as np
from PIL import Image, ImageDraw


def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument("--work", required=True)
    p.add_argument("--models-dir", required=True)
    p.add_argument("--engines-dir", required=True)
    return p.parse_args()


def read_wav_16k(path):
    with wave.open(path, "rb") as fh:
        channels = fh.getnchannels()
        width = fh.getsampwidth()
        rate = fh.getframerate()
        frames = fh.readframes(fh.getnframes())
    if channels != 1 or width != 2 or rate != 16000:
        raise RuntimeError(f"expected 16k mono s16 wav, got ch={channels} width={width} rate={rate}")
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


def resize_max_side(image, max_side=1280):
    h, w = image.shape[:2]
    if max(h, w) <= max_side:
        return image
    scale = max_side / float(max(h, w))
    return cv2.resize(image, (max(1, int(round(w * scale))), max(1, int(round(h * scale)))), interpolation=cv2.INTER_AREA)


def to_b64_png_pil(image_bgr, max_width=None):
    rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)
    pil = Image.fromarray(rgb)
    if max_width and pil.width > max_width:
        ratio = max_width / pil.width
        pil = pil.resize((max_width, max(1, int(round(pil.height * ratio)))), Image.LANCZOS)
    buf = io.BytesIO()
    pil.save(buf, format="JPEG", quality=88)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def main():
    args = parse_args()
    work = args.work
    sys.path.insert(0, args.engines_dir)
    import wav2lip_core as core  # noqa: E402

    face_path = os.path.join(work, "face.jpg")
    audio_path = os.path.join(work, "audio_2s.wav")
    image = cv2.imread(face_path)
    if image is None:
        raise RuntimeError("could not read face image")
    image = resize_max_side(image, 1280)
    detector = core.ScrfdDetector.from_model(os.path.join(args.models_dir, "scrfd_2.5g_bnkps.onnx"))
    detections, keypoints = detector.detect(image, det_thresh=0.3)
    report = core.precheck_face(image, detections, keypoints)
    if not report.get("ok"):
        raise RuntimeError(f"face precheck failed: {report}")
    aligned_face, matrix = core.align_face(image, keypoints[0], size=256, scale=1.4)
    sub_face = core.sub_face_for(aligned_face, face_mode=0, pads=4, img_size=96)
    wav = read_wav_16k(audio_path)
    mels = core.compute_mel_chunks(wav, fps=25.0)
    session = core.create_inference_session(os.path.join(args.models_dir, "wav2lip.onnx"))
    inputs = [{"name": x.name, "shape": list(x.shape), "type": x.type} for x in session.get_inputs()]
    outputs = [{"name": x.name, "shape": list(x.shape), "type": x.type} for x in session.get_outputs()]
    input_names = [x["name"] for x in session.get_inputs()]
    mel_name = "mel_spectrogram" if "mel_spectrogram" in input_names else input_names[0]
    video_name = "video_frames" if "video_frames" in input_names else input_names[1]

    n = min(5, mels.shape[0])
    start = max(0, min(mels.shape[0] - n, 10))
    chunk_indices = list(range(start, start + n))

    def run_variant(name, input_bgr_to_rgb, output_rgb_to_bgr):
        face = sub_face
        masked = face.copy()
        masked[96 // 2 :, :, :] = 0
        video = np.concatenate([masked, face], axis=2).astype(np.float32) / 255.0
        if input_bgr_to_rgb:
            video = video[..., ::-1].copy()
        tensor = np.transpose(video, (2, 0, 1))[None, ...]
        preds_bgr = []
        for idx in chunk_indices:
            mel_chunk = np.asarray(mels[idx], dtype=np.float32).reshape((1, 1, 80, 16))
            pred = session.run(None, {mel_name: mel_chunk, video_name: tensor})[0]
            arr = np.asarray(pred)
            if arr.ndim == 4:
                arr = arr[0]
            if arr.shape[0] == 3:
                arr = np.transpose(arr, (1, 2, 0))
            if output_rgb_to_bgr:
                arr = arr[..., ::-1]
            frame = np.clip(arr * 255.0, 0.0, 255.0).astype(np.uint8)
            preds_bgr.append(frame)
        blended = list(core.blend_frames(image, aligned_face, preds_bgr, matrix, face_mode=0, pads=4))
        # Metrics: predicted 96x96 patch vs source sub_face (BGR). Skin ROIs are the
        # lower-face left/right cheeks/chin borders where colour should match the source.
        skin_mask = np.zeros((96, 96), dtype=bool)
        skin_mask[44:96, 0:22] = True
        skin_mask[44:96, 74:96] = True
        skin_mask[0:28, 0:96] = True
        maes, skin_maes, diffs = [], [], []
        for p in preds_bgr:
            pf = p.astype(np.float32)
            sf = sub_face.astype(np.float32)
            diff = np.abs(pf - sf)
            maes.append(float(diff.mean()))
            skin_maes.append(float(diff[skin_mask].mean()))
            diffs.append(((pf - sf)[skin_mask].mean(axis=0)).tolist())
        pmean_bgr = np.mean([p.reshape(-1, 3).mean(axis=0) for p in preds_bgr], axis=0).tolist()
        bl_mean = np.mean([b[aligned_face.shape[0] // 2 :, :, :].reshape(-1, 3).mean(axis=0) for b in blended], axis=0).tolist()
        src = sub_face.astype(np.float32)
        skin_mean_bgr = src[skin_mask].mean(axis=0).tolist()
        # Save visual evidence: 5 predicted 96px patches strip and blended face crop (middle frame).
        strip = np.concatenate([cv2.resize(p, (192, 192), interpolation=cv2.INTER_NEAREST) for p in preds_bgr], axis=1)
        blend_mid = blended[len(blended) // 2]
        h, w = blend_mid.shape[:2]
        crop = blend_mid[int(h * 0.18):int(h * 0.92), int(w * 0.16):int(w * 0.84)]
        return {
            "name": name,
            "input_bgr_to_rgb": input_bgr_to_rgb,
            "output_rgb_to_bgr": output_rgb_to_bgr,
            "patch_mae": round(float(np.mean(maes)), 3),
            "skin_mae": round(float(np.mean(skin_maes)), 3),
            "skin_channel_delta_bgr": np.mean(diffs, axis=0).round(3).tolist(),
            "pred_mean_bgr": [round(float(x), 2) for x in pmean_bgr],
            "blended_lower_mean_bgr": [round(float(x), 2) for x in bl_mean],
            "source_skin_mean_bgr": [round(float(x), 2) for x in skin_mean_bgr],
            "strip": strip,
            "crop": crop,
        }

    variants_spec = [
        ("A_current_bgr_in_bgr_out", False, False),
        ("B_rgb_in_bgr_out", True, False),
        ("C_bgr_in_rgb_out", False, True),
        ("D_rgb_in_rgb_out", True, True),
    ]
    variants = [run_variant(*spec) for spec in variants_spec]

    # Run the current full 2s runner on the same inputs for a before-frame capture.
    runner = os.path.join(args.engines_dir, "wav2lip_onnx_runner.py")
    out_mp4 = os.path.join(work, "before_2s.mp4")
    run_work = os.path.join(work, "before-work")
    os.makedirs(run_work, exist_ok=True)
    proc = subprocess.run(
        [sys.executable, runner, "--image", face_path, "--audio", audio_path, "--out", out_mp4,
         "--work", run_work, "--models-dir", args.models_dir, "--max-side", "1280"],
        capture_output=True, text=True, timeout=300,
    )
    before_frame = None
    before_crop = None
    if proc.returncode == 0 and os.path.exists(out_mp4):
        # Frame near the middle of the 2s clip.
        frame_jpg = os.path.join(work, "before_frame.jpg")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", "1.2", "-i", out_mp4, "-frames:v", "1", "-q:v", "2", frame_jpg], check=True)
        before_frame = cv2.imread(frame_jpg)
        if before_frame is not None:
            h, w = before_frame.shape[:2]
            before_crop = before_frame[int(h * 0.18):int(h * 0.92), int(w * 0.16):int(w * 0.84)]

    # Contact sheet: source face crop + 4 variants (patch strip top, blend crop bottom).
    tiles = []
    if before_crop is not None:
        tiles.append(("before_2s_current", before_crop))
    source_crop = image[int(image.shape[0] * 0.18):int(image.shape[0] * 0.92), int(image.shape[1] * 0.16):int(image.shape[1] * 0.84)]
    tiles.insert(0, ("source_input", source_crop))
    th = 420
    def fit_tile(img):
        scale = th / img.shape[0]
        return cv2.resize(img, (max(1, int(round(img.shape[1] * scale))), th), interpolation=cv2.INTER_AREA)
    canvas_parts = []
    labels = []
    for label, img in tiles:
        canvas_parts.append(fit_tile(img))
        labels.append((label, img))
    # Variants: build per-variant tile = strip above crop.
    for v in variants:
        wmax = max(v["strip"].shape[1], v["crop"].shape[1])
        def padw(img):
            if img.shape[1] == wmax:
                return img
            pad = np.full((img.shape[0], wmax - img.shape[1], 3), 20, dtype=np.uint8)
            return np.concatenate([img, pad], axis=1)
        combo = np.concatenate([padw(v["strip"]), padw(v["crop"])], axis=0)
        canvas_parts.append(fit_tile(combo))
        labels.append((v["name"], combo))
    sheet = np.concatenate(canvas_parts, axis=1)
    # Label row at top.
    pil_sheet = Image.fromarray(cv2.cvtColor(sheet, cv2.COLOR_BGR2RGB))
    band_h = 22
    labeled = Image.new("RGB", (pil_sheet.width, pil_sheet.height + band_h), (16, 18, 22))
    labeled.paste(pil_sheet, (0, band_h))
    draw = ImageDraw.Draw(labeled)
    x = 4
    for (label, img) in labels:
        tile_w = max(1, int(round(img.shape[1] * (th / img.shape[0]))))
        draw.text((x, 5), label[:34], fill=(255, 220, 180))
        x += tile_w + 2

    def pil_b64(pil, max_width=None):
        if max_width and pil.width > max_width:
            ratio = max_width / pil.width
            pil = pil.resize((max_width, max(1, int(round(pil.height * ratio)))), Image.LANCZOS)
        buf = io.BytesIO()
        pil.save(buf, format="JPEG", quality=88)
        return base64.b64encode(buf.getvalue()).decode("ascii")

    images = {
        "contact_sheet.jpg": pil_b64(labeled, 1800),
        "source_face.jpg": to_b64_png_pil(source_crop, 480),
    }
    if before_frame is not None:
        images["before_frame_2s.jpg"] = to_b64_png_pil(before_frame, 480)
    for v in variants:
        images[f"patch_{v['name']}.jpg"] = to_b64_png_pil(v["strip"], 960)
        images[f"blend_{v['name']}.jpg"] = to_b64_png_pil(v["crop"], 480)

    summary = {
        "generatedAt": __import__("datetime").datetime.utcnow().isoformat() + "Z",
        "modelInputs": inputs,
        "modelOutputs": outputs,
        "chunkIndices": chunk_indices,
        "audioChunks": int(mels.shape[0]),
        "faceImageSize": [int(image.shape[1]), int(image.shape[0])],
        "variants": [
            {k: v for k, v in item.items() if k not in ("strip", "crop")} for item in variants
        ],
        "beforeRunnerReturnCode": proc.returncode,
        "beforeRunnerStderrTail": proc.stderr[-400:],
        "images": list(images.keys()),
    }
    payload = {"summary": summary, "images": images}
    encoded = base64.b64encode(zlib.compress(json.dumps(payload).encode("utf-8"), 9)).decode("ascii")
    print("WAV2LIP_AB_SUMMARY=" + json.dumps(summary, ensure_ascii=False))
    print("WAV2LIP_AB_B64_BEGIN")
    for off in range(0, len(encoded), 1800):
        print("WAV2LIP_AB_B64:" + encoded[off:off + 1800])
    print("WAV2LIP_AB_B64_END")


if __name__ == "__main__":
    main()
