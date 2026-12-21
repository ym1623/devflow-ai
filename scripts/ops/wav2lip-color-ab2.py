#!/usr/bin/env python3
"""Corrected Wav2Lip channel/order diagnostic: keeps masked/face half order right."""
import argparse, base64, io, json, os, sys, wave, zlib
import cv2, numpy as np
from PIL import Image, ImageDraw

p = argparse.ArgumentParser()
p.add_argument("--work", required=True)
p.add_argument("--models-dir", required=True)
p.add_argument("--engines-dir", required=True)
args = p.parse_args()
sys.path.insert(0, args.engines_dir)
import wav2lip_core as core

image = cv2.imread(os.path.join(args.work, "face.jpg"))
h, w = image.shape[:2]
if max(h, w) > 1280:
    s = 1280 / max(h, w)
    image = cv2.resize(image, (int(round(w * s)), int(round(h * s))), interpolation=cv2.INTER_AREA)
det = core.ScrfdDetector.from_model(os.path.join(args.models_dir, "scrfd_2.5g_bnkps.onnx"))
dets, kps = det.detect(image, det_thresh=0.3)
rep = core.precheck_face(image, dets, kps)
if not rep.get("ok"):
    raise RuntimeError(f"face precheck failed: {rep}")
aligned, matrix = core.align_face(image, kps[0], size=256, scale=1.4)
sub = core.sub_face_for(aligned, face_mode=0, pads=4, img_size=96)
with wave.open(os.path.join(args.work, "audio_2s.wav"), "rb") as fh:
    wav = np.frombuffer(fh.readframes(fh.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
mels = core.compute_mel_chunks(wav, fps=25.0)
session = core.create_inference_session(os.path.join(args.models_dir, "wav2lip.onnx"))
inputs = [x.name for x in session.get_inputs()]
mel_name = "mel_spectrogram" if "mel_spectrogram" in inputs else inputs[0]
video_name = "video_frames" if "video_frames" in inputs else inputs[1]
n = min(3, mels.shape[0])
start = 12
idxs = list(range(start, start + n))

def variant(input_order, input_reverse, output_reverse):
    # input_order: 'masked_first' or 'face_first'; channels 3 (BGR or RGB according to input_reverse)
    face = sub[..., ::-1].copy() if input_reverse else sub.copy()
    masked = face.copy(); masked[48:, :, :] = 0
    pair = [masked, face] if input_order == "masked_first" else [face, masked]
    video = np.concatenate(pair, axis=2).astype(np.float32) / 255.0
    tensor = np.transpose(video, (2, 0, 1))[None, ...]
    preds = []
    for idx in idxs:
        mel = np.asarray(mels[idx], dtype=np.float32).reshape((1, 1, 80, 16))
        arr = session.run(None, {mel_name: mel, video_name: tensor})[0][0]
        arr = np.transpose(arr, (1, 2, 0))
        if output_reverse:
            arr = arr[..., ::-1]
        frame = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
        preds.append(frame)
    blended = list(core.blend_frames(image, aligned, preds, matrix, face_mode=0, pads=4))
    # Metrics: compare predicted patch to source sub face over entire patch and lower skin border.
    mae = float(np.mean([np.abs(p.astype(float) - sub.astype(float)).mean() for p in preds]))
    # mouth ROI rows 38..85 cols 18..78 (where artifacts appear)
    mouth_mae = float(np.mean([np.abs(p[38:85, 18:78].astype(float) - sub[38:85, 18:78].astype(float)).mean() for p in preds]))
    # saturation of lower mouth/chin area in blended crop (neon artifacts have high saturation)
    crop = blended[0][int(image.shape[0] * 0.18):int(image.shape[0] * 0.92), int(image.shape[1] * 0.16):int(image.shape[1] * 0.84)]
    hh, ww = crop.shape[:2]
    lower = crop[int(hh * 0.55):int(hh * 0.95), int(ww * 0.2):int(ww * 0.8)].astype(float)
    sat = lower.max(2) - lower.min(2)
    strip = np.concatenate([cv2.resize(p, (192, 192), interpolation=cv2.INTER_NEAREST) for p in preds], axis=1)
    return {
        "mae": round(mae, 3), "mouth_mae": round(mouth_mae, 3),
        "lower_sat_p99": round(float(np.percentile(sat, 99)), 1),
        "lower_frac_sat_gt_80": round(float((sat > 80).mean()), 4),
        "pred_mean_rgb": [round(float(x), 1) for x in np.mean([p.reshape(-1, 3).mean(0) for p in preds], axis=0)[::-1]],
        "strip": strip, "crop": crop,
    }

specs = [
    ("V1_current_bgr_masked_first_out_bgr", "masked_first", False, False),
    ("V2_rgb_masked_first_out_bgr", "masked_first", True, True),
    ("V3_rgb_masked_first_out_rgb", "masked_first", True, False),
    ("V4_bgr_masked_first_out_reversed", "masked_first", False, True),
    ("V5_rgb_face_first_out_bgr", "face_first", True, True),
    ("V6_bgr_face_first_out_bgr", "face_first", False, False),
]
items = []
for name, order, rev_in, rev_out in specs:
    r = variant(order, rev_in, rev_out)
    r["name"] = name; r["input_order"] = order; r["input_reverse"] = rev_in; r["output_reverse"] = rev_out
    items.append(r)
    print(f"{name}: mae={r['mae']} mouth_mae={r['mouth_mae']} sat99={r['lower_sat_p99']} frac80={r['lower_frac_sat_gt_80']} mean_rgb={r['pred_mean_rgb']}", flush=True)

tiles = []
th = 420
def fit_tile(img):
    sc = th / img.shape[0]
    return cv2.resize(img, (max(1, int(round(img.shape[1] * sc))), th), interpolation=cv2.INTER_AREA)
for it in items:
    wmax = max(it["strip"].shape[1], it["crop"].shape[1])
    def padw(img):
        if img.shape[1] == wmax: return img
        return np.concatenate([img, np.full((img.shape[0], wmax - img.shape[1], 3), 20, dtype=np.uint8)], axis=1)
    combo = np.concatenate([padw(it["strip"]), padw(it["crop"])], axis=0)
    tiles.append((it["name"], combo))
parts = [fit_tile(c) for _, c in tiles]
sheet = Image.fromarray(cv2.cvtColor(np.concatenate(parts, axis=1), cv2.COLOR_BGR2RGB))
out = Image.new("RGB", (sheet.width, sheet.height + 22), (16, 18, 22))
out.paste(sheet, (0, 22))
dr = ImageDraw.Draw(out)
x = 4
for label, c in tiles:
    tw = max(1, int(round(c.shape[1] * th / c.shape[0])))
    dr.text((x, 5), label[:38], fill=(255, 220, 180))
    x += tw + 2
buf = io.BytesIO(); out.save(buf, format="JPEG", quality=88)
payload = {
    "summary": {k: v for k, v in [("variants", [{kk: vv for kk, vv in it.items() if kk not in ("strip", "crop")} for it in items])]},
    "images": {"ab2_contact_sheet.jpg": base64.b64encode(buf.getvalue()).decode("ascii")},
}
for it in items:
    for kind in ("strip", "crop"):
        img = it[kind]
        pil = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        if pil.width > 960:
            pil = pil.resize((960, int(round(pil.height * 960 / pil.width))), Image.LANCZOS)
        b = io.BytesIO(); pil.save(b, format="JPEG", quality=88)
        payload["images"][f"ab2_{it['name']}_{kind}.jpg"] = base64.b64encode(b.getvalue()).decode("ascii")
enc = base64.b64encode(zlib.compress(json.dumps(payload).encode("utf-8"), 9)).decode("ascii")
print("WAV2LIP_AB2_SUMMARY=" + json.dumps(payload["summary"], ensure_ascii=False))
print("WAV2LIP_AB2_B64_BEGIN")
for off in range(0, len(enc), 1800):
    print("WAV2LIP_AB2_B64:" + enc[off:off + 1800])
print("WAV2LIP_AB2_B64_END")
