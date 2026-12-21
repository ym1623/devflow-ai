#!/usr/bin/env python3
"""Test Wav2Lip mel fmin 0 vs upstream 55 with canonical masked-first BGR contract."""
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
if not core.precheck_face(image, dets, kps).get('ok'):
    raise RuntimeError('face precheck failed')
aligned, matrix = core.align_face(image, kps[0], size=256, scale=1.4)
sub = core.sub_face_for(aligned, face_mode=0, pads=4, img_size=96)
with wave.open(os.path.join(work, 'audio_2s.wav'), 'rb') as fh:
    wav = np.frombuffer(fh.readframes(fh.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
session = core.create_inference_session(os.path.join(models_dir, 'wav2lip.onnx'))
names = [getattr(x, 'name') for x in session.get_inputs()]
mel_name = 'mel_spectrogram' if 'mel_spectrogram' in names else names[0]
video_name = 'video_frames' if 'video_frames' in names else names[1]
idxs = [4, 9, 14, 19, 24]

results = []
for label, fmin in [('current_fmin0', 0.0), ('upstream_fmin55', 55.0)]:
    core.MEL_CONFIG['fmin'] = fmin
    mels = core.compute_mel_chunks(wav, fps=25.0)
    masked = sub.copy(); masked[48:, :, :] = 0
    video = np.concatenate([masked, sub], axis=2).astype(np.float32) / 255.0
    tensor = np.transpose(video, (2, 0, 1))[None, ...]
    preds = []
    for idx in idxs:
        mel = np.asarray(mels[idx], dtype=np.float32).reshape((1, 1, 80, 16))
        arr = session.run(None, {mel_name: mel, video_name: tensor})[0][0]
        arr = np.transpose(arr, (1, 2, 0))
        preds.append(np.clip(arr * 255.0, 0, 255).astype(np.uint8))
    lower = np.zeros((96, 96), dtype=bool); lower[50:94, 20:76] = True
    lower_mae = float(np.mean([np.abs(p_.astype(np.float32)[lower] - sub.astype(np.float32)[lower]).mean() for p_ in preds]))
    sat = float(np.mean([((p_.astype(np.float32)[lower].max(1) - p_.astype(np.float32)[lower].min(1)) > 80).mean() for p_ in preds]))
    motion = float(np.mean([np.abs(preds[i].astype(np.float32)[42:84, 24:72] - preds[i+1].astype(np.float32)[42:84, 24:72]).mean() for i in range(len(preds)-1)]))
    blended = list(core.blend_frames(image, aligned, preds, matrix, face_mode=0, pads=4))
    crop = blended[0][int(image.shape[0]*0.18):int(image.shape[0]*0.92), int(image.shape[1]*0.16):int(image.shape[1]*0.84)]
    strip = np.concatenate([cv2.resize(p_, (160, 160), interpolation=cv2.INTER_AREA) for p_ in preds], axis=1)
    print(f'{label}: motion={motion:.3f} lower_mae={lower_mae:.3f} sat={sat:.4f}', flush=True)
    results.append({'label': label, 'fmin': fmin, 'motion': round(motion, 3), 'lower_mae': round(lower_mae, 3), 'sat': round(sat, 4), 'strip': strip, 'crop': crop})

th = 400
def fit(img):
    return cv2.resize(img, (max(1, int(round(img.shape[1]*th/img.shape[0]))), th), interpolation=cv2.INTER_AREA)
parts = []
for r in results:
    wmax = max(r['strip'].shape[1], r['crop'].shape[1])
    def pad(img):
        if img.shape[1] == wmax: return img
        return np.concatenate([img, np.full((img.shape[0], wmax-img.shape[1], 3), 20, dtype=np.uint8)], axis=1)
    parts.append(fit(np.concatenate([pad(r['strip']), pad(r['crop'])], axis=0)))
sheet = Image.fromarray(cv2.cvtColor(np.concatenate(parts, axis=1), cv2.COLOR_BGR2RGB))
out = Image.new('RGB', (sheet.width, sheet.height+24), (16, 18, 22)); out.paste(sheet, (0, 24))
dr = ImageDraw.Draw(out)
x = 4
for r, p_ in zip(results, parts):
    dr.text((x, 5), f"{r['label']} motion={r['motion']} lower_mae={r['lower_mae']} sat={r['sat']}", fill=(255, 220, 180))
    x += p_.shape[1] + 2
buf = io.BytesIO(); out.save(buf, format='JPEG', quality=90)
payload = {'summary': [{k: v for k, v in r.items() if k not in ('strip', 'crop')} for r in results], 'images': {'ab5_contact_sheet.jpg': base64.b64encode(buf.getvalue()).decode()}}
enc = base64.b64encode(zlib.compress(json.dumps(payload).encode(), 9)).decode()
print('WAV2LIP_AB5_SUMMARY=' + json.dumps(payload['summary']))
print('WAV2LIP_AB5_B64_BEGIN')
for off in range(0, len(enc), 1800): print('WAV2LIP_AB5_B64:' + enc[off:off+1800])
print('WAV2LIP_AB5_B64_END')
