#!/usr/bin/env python3
import base64, json, sys
import cv2, numpy as np
video = sys.argv[1]
cap = cv2.VideoCapture(video)
frames = []
while True:
    ok, f = cap.read()
    if not ok: break
    frames.append(f)
cap.release()
idx = min(30, max(0, len(frames) - 1))
f = frames[idx]
thumb = cv2.resize(f, (480, int(round(f.shape[0] * 480 / f.shape[1]))), interpolation=cv2.INTER_AREA)
ok, buf = cv2.imencode('.jpg', thumb, [cv2.IMWRITE_JPEG_QUALITY, 88])
h, w = f.shape[:2]
crop = f[int(h*0.18):int(h*0.92), int(w*0.16):int(w*0.84)]
lower = crop[int(crop.shape[0]*0.55):, int(crop.shape[1]*0.2):int(crop.shape[1]*0.8)].astype(float)
sat = lower.max(2) - lower.min(2)
# motion in lower face between frames 28..32
motions = []
for i in range(28, min(33, len(frames))):
    a = frames[i].astype(np.float32); b = frames[max(0, i-1)].astype(np.float32)
    motions.append(float(np.abs(a[int(h*0.55):int(h*0.95), int(w*0.3):int(w*0.7)] - b[int(h*0.55):int(h*0.95), int(w*0.3):int(w*0.7)]).mean()))
print('NEWCORE_SUMMARY=' + json.dumps({
    'frames': len(frames), 'shape': [w, h], 'sampleFrame': idx,
    'lower_sat_p99': float(np.percentile(sat, 99)), 'lower_frac_sat_gt80': float((sat > 80).mean()),
    'motion_mean_28_32': float(np.mean(motions)) if motions else 0.0,
    'frame_b64': base64.b64encode(buf.tobytes()).decode(),
}))
