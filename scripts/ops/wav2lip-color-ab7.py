#!/usr/bin/env python3
"""Evaluate color-correction postprocessing for Wav2Lip generated face (preserve motion)."""
import base64, io, json, os, sys, wave, zlib
import cv2, numpy as np
from PIL import Image, ImageDraw

work, models_dir = sys.argv[1], sys.argv[2]
sys.path.insert(0, '/app/backend/engines')
import wav2lip_core as core

image = cv2.imread(os.path.join(work, 'face.jpg'))
h, w = image.shape[:2]
if max(h, w) > 1280:
    s = 1280 / max(h, w)
    image = cv2.resize(image, (int(round(w * s)), int(round(h * s))), interpolation=cv2.INTER_AREA)
det = core.ScrfdDetector.from_model(os.path.join(models_dir, 'scrfd_2.5g_bnkps.onnx'))
dets, kps = det.detect(image, det_thresh=0.3)
aligned, matrix = core.align_face(image, kps[0], size=256, scale=1.4)
sub = core.sub_face_for(aligned, face_mode=0, pads=4, img_size=96)
with wave.open(os.path.join(work, 'audio_2s.wav'), 'rb') as fh:
    wav = np.frombuffer(fh.readframes(fh.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
core.MEL_CONFIG['fmin'] = 55.0
mels = core.compute_mel_chunks(wav, fps=25.0)
session = core.create_inference_session(os.path.join(models_dir, 'wav2lip.onnx'))
names = [getattr(x, 'name') for x in session.get_inputs()]
mel_name = 'mel_spectrogram' if 'mel_spectrogram' in names else names[0]
video_name = 'video_frames' if 'video_frames' in names else names[1]
idxs = [4, 9, 14, 19, 24]

def infer(order='masked_first', input_rev=False, output_rev=False):
    face = sub[..., ::-1].copy() if input_rev else sub.copy()
    masked = face.copy(); masked[48:, :, :] = 0
    pair = [masked, face] if order == 'masked_first' else [face, masked]
    video = np.concatenate(pair, axis=2).astype(np.float32) / 255.0
    tensor = np.transpose(video, (2, 0, 1))[None, ...]
    preds = []
    for idx in idxs:
        mel = np.asarray(mels[idx], dtype=np.float32).reshape((1, 1, 80, 16))
        arr = session.run(None, {mel_name: mel, video_name: tensor})[0][0]
        arr = np.transpose(arr, (1, 2, 0))
        if output_rev: arr = arr[..., ::-1]
        preds.append(np.clip(arr * 255.0, 0, 255).astype(np.uint8))
    return preds

def chroma_copy(pred_bgr, src_bgr, strength=1.0):
    # keep predicted luminance/detail, pull color from source aligned face
    ycc_p = cv2.cvtColor(pred_bgr, cv2.COLOR_BGR2YCrCb).astype(np.float32)
    ycc_s = cv2.cvtColor(src_bgr, cv2.COLOR_BGR2YCrCb).astype(np.float32)
    out = ycc_p.copy()
    out[:, :, 1] = ycc_p[:, :, 1] * (1 - strength) + ycc_s[:, :, 1] * strength
    out[:, :, 2] = ycc_p[:, :, 2] * (1 - strength) + ycc_s[:, :, 2] * strength
    return cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_YCrCb2BGR)

variants = []
def add(label, preds):
    blended = list(core.blend_frames(image, aligned, preds, matrix, face_mode=0, pads=4))
    crop = blended[2][int(image.shape[0]*0.18):int(image.shape[0]*0.92), int(image.shape[1]*0.16):int(image.shape[1]*0.84)]
    lower = preds[2][50:94, 20:76].astype(np.float32).copy()
    sat = float(((lower.max(2) - lower.min(2)) > 80).mean())
    motion = float(np.mean([np.abs(preds[i].astype(np.float32)[42:84, 24:72] - preds[i+1].astype(np.float32)[42:84, 24:72]).mean() for i in range(len(preds)-1)]))
    print(f'{label}: motion={motion:.3f} sat={sat:.4f}', flush=True)
    variants.append({'label': label, 'motion': round(motion, 3), 'sat': round(sat, 4), 'crop': crop})

p_v1 = infer('masked_first', False, False)
add('v1_raw', p_v1)
add('v1_chroma100', [chroma_copy(p, sub, 1.0) for p in p_v1])
add('v1_chroma70', [chroma_copy(p, sub, 0.7) for p in p_v1])
p_v2 = infer('masked_first', True, True)
add('v2_rgb_raw', p_v2)
add('v2_rgb_chroma100', [chroma_copy(p, sub, 1.0) for p in p_v2])
p_v6 = infer('face_first', False, False)
add('v6_static', p_v6)

th = 380
def fit(img):
    return cv2.resize(img, (int(round(img.shape[1]*th/img.shape[0])), th), interpolation=cv2.INTER_AREA)
parts = [fit(v['crop']) for v in variants]
sheet = Image.fromarray(cv2.cvtColor(np.concatenate(parts, axis=1), cv2.COLOR_BGR2RGB))
out = Image.new('RGB', (sheet.width, sheet.height+34), (16, 18, 22)); out.paste(sheet, (0, 34))
dr = ImageDraw.Draw(out); x = 4
for v, p_ in zip(variants, parts):
    dr.text((x, 3), v['label'], fill=(255, 220, 180))
    dr.text((x, 17), f"motion {v['motion']} sat {v['sat']}", fill=(180, 230, 255))
    x += p_.shape[1] + 2
buf = io.BytesIO(); out.save(buf, format='JPEG', quality=90)
payload = {'summary': [{k: v for k, v in x.items() if k != 'crop'} for x in variants], 'images': {'ab7_contact_sheet.jpg': base64.b64encode(buf.getvalue()).decode()}}
enc = base64.b64encode(zlib.compress(json.dumps(payload).encode(), 9)).decode()
print('WAV2LIP_AB7_SUMMARY=' + json.dumps(payload['summary']))
print('WAV2LIP_AB7_B64_BEGIN')
for off in range(0, len(enc), 1800): print('WAV2LIP_AB7_B64:' + enc[off:off+1800])
print('WAV2LIP_AB7_B64_END')
