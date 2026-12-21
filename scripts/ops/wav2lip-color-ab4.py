#!/usr/bin/env python3
"""Extract upstream experiment baseline frame to compare intrinsic color."""
import base64, json, os, subprocess, sys
import cv2, numpy as np
work = sys.argv[1]
out = os.path.join(work, "base_frame.jpg")
frames_out = {}
for label, at in [("t12", 1.2), ("t216", 2.16), ("t30", 3.0)]:
    o = os.path.join(work, f"base_{label}.jpg")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", str(at), "-i", os.path.join(work, "base_8s.mp4"), "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "2", o], check=True)
    frames_out[label] = base64.b64encode(open(o, "rb").read()).decode()
img = cv2.imread(os.path.join(work, "base_t216.jpg"))
face = cv2.imread(os.path.join(work, "face.jpg"))
if face is None: raise SystemExit("missing face")
s = 480 / face.shape[1]
face = cv2.resize(face, (480, int(round(face.shape[0] * s))), interpolation=cv2.INTER_AREA)
h, w = img.shape[:2]
crop = img[int(h*0.18):int(h*0.92), int(w*0.16):int(w*0.84)]
b64 = base64.b64encode(cv2.imencode(".jpg", cv2.resize(img, (480, 640)), [cv2.IMWRITE_JPEG_QUALITY, 88])[1].tobytes()).decode()
# mean color mouth/lower region
lower = img[int(h*0.62):int(h*0.93), int(w*0.22):int(w*0.78)].astype(float)
sat = lower.max(2) - lower.min(2)
print("BASELINE_SUMMARY=" + json.dumps({"shape": [w, h], "lower_mean_bgr": lower.reshape(-1, 3).mean(0).round(1).tolist(), "sat_p99": float(np.percentile(sat, 99)), "frac_sat_gt80": float((sat > 80).mean()), "frames": frames_out}))
