#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
WORK=/tmp/wav2lip-newcore
docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p "$WORK/core" "$WORK/work"
cleanup() { docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker cp "${APP_DIR}/backend/engines/wav2lip_core.py" "$CONTAINER:$WORK/core/wav2lip_core.py"
docker cp "${APP_DIR}/backend/engines/wav2lip_onnx_runner.py" "$CONTAINER:$WORK/core/wav2lip_onnx_runner.py"
docker cp /root/wav2lip-exp/inputs/face.jpg "$CONTAINER:$WORK/face.jpg"
docker cp /root/wav2lip-exp/inputs/audio_2s.wav "$CONTAINER:$WORK/audio_2s.wav"
docker exec "$CONTAINER" python3 "$WORK/core/wav2lip_onnx_runner.py" --image "$WORK/face.jpg" --audio "$WORK/audio_2s.wav" --out "$WORK/after_2s.mp4" --work "$WORK/work" --models-dir /app/data/models/wav2lip-onnx-hq --max-side 1280
docker cp "${APP_DIR}/scripts/ops/wav2lip-newcore-check.py" "$CONTAINER:$WORK/check.py"
docker exec "$CONTAINER" python3 "$WORK/check.py" "$WORK/after_2s.mp4"
