#!/usr/bin/env python3
"""Compare canonical V1 on upstream audio_8s vs audio_2s at frame 30 (1.2s)."""
import base64, io, json, os, sys, wave, zlib
import cv2, numpy as np
from PIL import Image, ImageDraw
work, models_dir = sys.argv[1], sys.argv[2]
sys.path.insert(0, '/app/backend/engines')
import wav2lip_core as core

def load_wav(p):
    with wave.open(p, 'rb') as fh:
        rate = fh.getframerate()
        data = np.frombuffer(fh.readframes(fh.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    if rate != 16000:
        raise RuntimeError(f'unexpected rate {rate} for {p}')
    return data

image = cv2.imread(os.path.join(work, 'face.jpg'))
h, w = image.shape[:2]
if max(h, w) > 1280:
    s = 1280 / max(h, w)
    image = cv2.resize(image, (int(round(w * s)), int(round(h * s))), interpolation=cv2.INTER_AREA)
det = core.ScrfdDetector.from_model(os.path.join(models_dir, 'scrfd_2.5g_bnkps.onnx'))
dets, kps = det.detect(image, det_thresh=0.3)
aligned, matrix = core.align_face(image, kps[0], size=256, scale=1.4)
sub = core.sub_face_for(aligned, face_mode=0, pads=4, img_size=96)
session = core.create_inference_session(os.path.join(models_dir, 'wav2lip.onnx'))
names = [getattr(x, 'name') for x in session.get_inputs()]
mel_name = 'mel_spectrogram' if 'mel_spectrogram' in names else names[0]
video_name = 'video_frames' if 'video_frames' in names else names[1]
masked = sub.copy(); masked[48:, :, :] = 0
video = np.concatenate([masked, sub], axis=2).astype(np.float32) / 255.0
tensor = np.transpose(video, (2, 0, 1))[None, ...]

results = []
for label, wavfile, fmin in [('audio2s_fmin55', 'audio_2s.wav', 55.0), ('audio8s_fmin55', 'audio_8s.wav', 55.0), ('audio8s_fmin0', 'audio_8s.wav', 0.0)]:
    core.MEL_CONFIG['fmin'] = fmin
    wav = load_wav(os.path.join(work, wavfile))
    mels = core.compute_mel_chunks(wav, fps=25.0)
    # choose chunks around frame 30 for 8s (1.2s), same index for 2s
    idxs = [28, 29, 30, 31, 32]
    preds = []
    for idx in idxs:
        mel = np.asarray(mels[idx], dtype=np.float32).reshape((1, 1, 80, 16))
        arr = session.run(None, {mel_name: mel, video_name: tensor})[0][0]
        arr = np.transpose(arr, (1, 2, 0))
        preds.append(np.clip(arr * 255.0, 0, 255).astype(np.uint8))
    blended = list(core.blend_frames(image, aligned, preds, matrix, face_mode=0, pads=4))
    crop = blended[2][int(image.shape[0]*0.18):int(image.shape[0]*0.92), int(image.shape[1]*0.16):int(image.shape[1]*0.84)]
    lower = preds[2][50:94, 20:76].astype(np.float32).copy()
    sat = float(((lower.max(2) - lower.min(2)) > 80).mean())
    print(f"{label}: chunks={len(mels)} sat={sat:.4f} mean_bgr={lower.reshape(-1,3).mean(0).round(1).tolist()}", flush=True)
    results.append({'label': label, 'sat': sat, 'crop': crop})

th = 520
def fit(img):
    return cv2.resize(img, (int(round(img.shape[1]*th/img.shape[0])), th), interpolation=cv2.INTER_AREA)
parts = [fit(r['crop']) for r in results]
sheet = Image.fromarray(cv2.cvtColor(np.concatenate(parts, axis=1), cv2.COLOR_BGR2RGB))
out = Image.new('RGB', (sheet.width, sheet.height+24), (16, 18, 22)); out.paste(sheet, (0, 24))
dr = ImageDraw.Draw(out); x = 4
for r, p_ in zip(results, parts):
    dr.text((x, 5), f"{r['label']} sat={r['sat']:.3f}", fill=(255, 220, 180)); x += p_.shape[1] + 2
buf = io.BytesIO(); out.save(buf, format='JPEG', quality=90)
payload = {'summary': [{k: v for k, v in r.items() if k != 'crop'} for r in results], 'images': {'ab6_contact_sheet.jpg': base64.b64encode(buf.getvalue()).decode()}}
enc = base64.b64encode(zlib.compress(json.dumps(payload).encode(), 9)).decode()
print('WAV2LIP_AB6_SUMMARY=' + json.dumps(payload['summary']))
print('WAV2LIP_AB6_B64_BEGIN')
for off in range(0, len(enc), 1800): print('WAV2LIP_AB6_B64:' + enc[off:off+1800])
print('WAV2LIP_AB6_B64_END')
