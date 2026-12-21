#!/usr/bin/env python3
"""Wav2Lip contract diagnostic v3: motion + color across all input/output/order/mask variants."""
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
if not core.precheck_face(image, dets, kps).get("ok"):
    raise RuntimeError("face precheck failed")
aligned, matrix = core.align_face(image, kps[0], size=256, scale=1.4)
sub = core.sub_face_for(aligned, face_mode=0, pads=4, img_size=96)
with wave.open(os.path.join(args.work, "audio_2s.wav"), "rb") as fh:
    wav = np.frombuffer(fh.readframes(fh.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
mels = core.compute_mel_chunks(wav, fps=25.0)
session = core.create_inference_session(os.path.join(args.models_dir, "wav2lip.onnx"))
names = [x.name for x in session.get_inputs()]
mel_name = "mel_spectrogram" if "mel_spectrogram" in names else names[0]
video_name = "video_frames" if "video_frames" in names else names[1]
idxs = [4, 9, 14, 19, 24]

def run_variant(name, order, input_rev, output_rev, mask_rows="lower"):
    face = sub[..., ::-1].copy() if input_rev else sub.copy()
    masked = face.copy()
    if mask_rows == "lower":
        masked[48:, :, :] = 0
    else:
        masked[:48, :, :] = 0
    pair = [masked, face] if order == "masked_first" else [face, masked]
    video = np.concatenate(pair, axis=2).astype(np.float32) / 255.0
    tensor = np.transpose(video, (2, 0, 1))[None, ...]
    preds = []
    for idx in idxs:
        mel = np.asarray(mels[idx], dtype=np.float32).reshape((1, 1, 80, 16))
        arr = session.run(None, {mel_name: mel, video_name: tensor})[0][0]
        arr = np.transpose(arr, (1, 2, 0))
        if output_rev:
            arr = arr[..., ::-1]
        preds.append(np.clip(arr * 255.0, 0, 255).astype(np.uint8))
    # mouth ROI in 96x96 prediction (mouth/chin center-lower)
    mouth = [p_[42:84, 24:72].astype(np.float32) for p_ in preds]
    motion_list = []
    for a, b in zip(mouth[:-1], mouth[1:]):
        d = np.abs(a - b)
        motion_list.append(float(d.mean()))
    # skin ROI borders where colour should match source
    skin = np.zeros((96, 96), dtype=bool)
    skin[44:94, 0:20] = True
    skin[44:94, 76:96] = True
    skin[0:24, 0:96] = True
    src = sub.astype(np.float32)
    skin_mae = float(np.mean([np.abs(p_.astype(np.float32)[skin] - src[skin]).mean() for p_ in preds]))
    pred_mean = np.mean([p_.reshape(-1, 3).mean(0) for p_ in preds], axis=0)
    # lower mouth/chin colour stats vs source (shape changes, so use region means + chroma/saturation)
    lower = np.zeros((96, 96), dtype=bool)
    lower[50:94, 20:76] = True
    lower_mae = float(np.mean([np.abs(p_.astype(np.float32)[lower] - src[lower]).mean() for p_ in preds]))
    lower_mean = np.mean([p_.astype(np.float32)[lower].mean(axis=0) for p_ in preds], axis=0)
    src_lower = src[lower].mean(axis=0)
    sat_frac = float(np.mean([((p_.astype(np.float32)[lower].max(1) - p_.astype(np.float32)[lower].min(1)) > 80).mean() for p_ in preds]))
    # blended crops of frame0 for visual
    blended = list(core.blend_frames(image, aligned, preds, matrix, face_mode=0, pads=4))
    crop = blended[0][int(image.shape[0] * 0.18):int(image.shape[0] * 0.92), int(image.shape[1] * 0.16):int(image.shape[1] * 0.84)]
    strip = np.concatenate([cv2.resize(p_, (160, 160), interpolation=cv2.INTER_AREA) for p_ in preds], axis=1)
    return {
        "name": name, "order": order, "input_rev": input_rev, "output_rev": output_rev, "mask_rows": mask_rows,
        "motion_mouth_diff": round(float(np.mean(motion_list)), 3),
        "skin_mae": round(skin_mae, 3),
        "lower_mae": round(lower_mae, 3),
        "lower_mean_bgr": [round(float(x), 1) for x in lower_mean],
        "source_lower_mean_bgr": [round(float(x), 1) for x in src_lower],
        "lower_sat_frac": round(sat_frac, 4),
        "pred_mean_bgr": [round(float(x), 1) for x in pred_mean],
        "strip": strip, "crop": crop,
    }

specs = []
for order in ("masked_first", "face_first"):
    for ir in (False, True):
        for ore in (False, True):
            specs.append((f"{order}_{'RGBin' if ir else 'BGRin'}_{'BRGout' if ore else 'as-is'}", order, ir, ore, "lower"))
# Also test upper-half mask on canonical BGR orders
specs.append(("masked_first_BGRin_as-is_uppermask", "masked_first", False, False, "upper"))
specs.append(("face_first_BGRin_as-is_uppermask", "face_first", False, False, "upper"))

items = []
for name, order, ir, ore, mr in specs:
    r = run_variant(name, order, ir, ore, mr)
    items.append(r)
    print(f"{name}: motion={r['motion_mouth_diff']} skin_mae={r['skin_mae']} lower_mae={r['lower_mae']} lower_mean_bgr={r['lower_mean_bgr']} sat={r['lower_sat_frac']}", flush=True)

th = 320
def fit(img):
    sc = th / img.shape[0]
    return cv2.resize(img, (max(1, int(round(img.shape[1] * sc))), th), interpolation=cv2.INTER_AREA)
tiles = [(it["name"], it["strip"], it["crop"]) for it in items]
# contact sheet: top row strips, bottom row crops
wmax = max(max(s.shape[1], c.shape[1]) for _, s, c in tiles)
def padw(img):
    if img.shape[1] == wmax: return img
    return np.concatenate([img, np.full((img.shape[0], wmax - img.shape[1], 3), 20, dtype=np.uint8)], axis=1)
colw = max(max(it["strip"].shape[1], it["crop"].shape[1]) for it in items)
def padcol(it):
    def pad(img):
        if img.shape[1] == colw: return img
        return np.concatenate([img, np.full((img.shape[0], colw - img.shape[1], 3), 20, dtype=np.uint8)], axis=1)
    return np.concatenate([pad(it["strip"]), pad(it["crop"])], axis=0)
cols = [padcol(it) for it in items]
parts = [fit(c) for c in cols]
sheet = Image.fromarray(cv2.cvtColor(np.concatenate(parts, axis=1), cv2.COLOR_BGR2RGB))
out = Image.new("RGB", (sheet.width, sheet.height + 34), (16, 18, 22))
out.paste(sheet, (0, 34))
dr = ImageDraw.Draw(out)
# two-line labels
x = 4
for it, p_ in zip(items, parts):
    dr.text((x, 3), it["name"][:44], fill=(255, 220, 180))
    dr.text((x, 17), f"motion {it['motion_mouth_diff']} skin {it['skin_mae']}", fill=(180, 230, 255))
    x += p_.width + 2
buf = io.BytesIO(); out.save(buf, format="JPEG", quality=88)
payload = {"summary": {"variants": [{k: v for k, v in it.items() if k not in ("strip", "crop")} for it in items]},
           "images": {"ab3_contact_sheet.jpg": base64.b64encode(buf.getvalue()).decode("ascii")}}
for it in items:
    for kind in ("strip", "crop"):
        pil = Image.fromarray(cv2.cvtColor(it[kind], cv2.COLOR_BGR2RGB))
        if pil.width > 1000:
            pil = pil.resize((1000, int(round(pil.height * 1000 / pil.width))), Image.LANCZOS)
        b = io.BytesIO(); pil.save(b, format="JPEG", quality=88)
        payload["images"][f"ab3_{it['name']}_{kind}.jpg"] = base64.b64encode(b.getvalue()).decode("ascii")
enc = base64.b64encode(zlib.compress(json.dumps(payload).encode("utf-8"), 9)).decode("ascii")
print("WAV2LIP_AB3_SUMMARY=" + json.dumps(payload["summary"], ensure_ascii=False))
print("WAV2LIP_AB3_B64_BEGIN")
for off in range(0, len(enc), 1800):
    print("WAV2LIP_AB3_B64:" + enc[off:off + 1800])
print("WAV2LIP_AB3_B64_END")
