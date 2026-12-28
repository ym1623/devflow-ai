# Lip-sync output metrics (avatar-output-4s.mp4)

- Video: 720x960, 25fps extracted (source 25fps), 100 frames, 4s, codec h264
- Mouth ROI: 0.33,0.40,0.67,0.56 (normalized)
- Mouth motion energy: mean 0.013, max 0.07397, p95 0.03977
- Audio RMS envelope mean: 0.4207
- Pearson r (mouth energy vs audio envelope, lag 0): 0.3547
- Best lag within ±3 frames: 0 frame(s), r=0.3547
- Contact sheet: contact-sheet.png

## Limitations

- Pearson correlation between mouth-ROI frame-difference energy and audio RMS envelope is a coarse activity/alignment proxy, not viseme accuracy.
- Global head/camera motion inside the ROI inflates mouth energy; use the same ROI and framing for before/after comparisons.
- Single fixed normalized ROI; unsuitable for arbitrary shot composition without adjusting --roi.
- Best lag search is +/-3 frames (at 25fps = +/-0.12s) and can overfit short clips.
