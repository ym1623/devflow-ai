#!/usr/bin/env bash
# T-50 runner equivalence check: run our self-developed lip-sync runner on the
# experiment 8s/2.88s inputs and compare ROI activity + audio correlation with
# the upstream experiment baseline outputs. Run after T-50b deploy confirmation.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
CONTAINER="${APP_SLUG}-app"
WORK=/tmp/t50b-roi
log() { printf '[t50b-roi] %s\n' "$*"; }
docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p "$WORK"
cleanup() { docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true; }
trap cleanup EXIT
for pair in \
  "/root/wav2lip-exp/inputs/face.jpg:face.jpg" \
  "/root/wav2lip-exp/inputs/audio_8s.wav:audio_8s.wav" \
  "/root/wav2lip-exp/inputs/audio_288s.wav:audio_288s.wav" \
  "/root/wav2lip-exp/results/base_8s_wav2lip.mp4:base_8s.mp4" \
  "/root/wav2lip-exp/results/short_288s_4core.mp4:base_288s.mp4"; do
  src="${pair%%:*}"; name="${pair##*:}"
  [ -s "$src" ] || { echo "missing experiment asset $src" >&2; exit 1; }
  docker cp "$src" "$CONTAINER:$WORK/$name"
done
docker cp "$APP_DIR/scripts/ops/t50b-roi-analyze.py" "$CONTAINER:$WORK/analyze.py"
log "running self-developed runner for 8s input (approx 85-160s)..."
docker exec "$CONTAINER" python3 /app/backend/engines/wav2lip_onnx_runner.py \
  --image "$WORK/face.jpg" --audio "$WORK/audio_8s.wav" --out "$WORK/runner_8s.mp4" \
  --work "$WORK/work8" --models-dir /app/data/models/wav2lip-onnx-hq --max-side 1280
log "running self-developed runner for 2.88s input (approx 45-70s)..."
docker exec "$CONTAINER" python3 /app/backend/engines/wav2lip_onnx_runner.py \
  --image "$WORK/face.jpg" --audio "$WORK/audio_288s.wav" --out "$WORK/runner_288s.mp4" \
  --work "$WORK/work288" --models-dir /app/data/models/wav2lip-onnx-hq --max-side 1280
log "analyzing ROI activity and audio correlation..."
docker exec "$CONTAINER" python3 "$WORK/analyze.py" "$WORK/roi.json" \
  "$WORK/audio_8s.wav" "$WORK/base_8s.mp4" "$WORK/runner_8s.mp4" \
  "$WORK/audio_288s.wav" "$WORK/base_288s.mp4" "$WORK/runner_288s.mp4"
log "T-50b ROI equivalence check finished"
