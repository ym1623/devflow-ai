#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
WORK=/tmp/wav2lip-ab6
docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p "$WORK"
cleanup() { docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker cp /root/wav2lip-exp/inputs/face.jpg "$CONTAINER:$WORK/face.jpg"
docker cp /root/wav2lip-exp/inputs/audio_2s.wav "$CONTAINER:$WORK/audio_2s.wav"
docker cp /root/wav2lip-exp/inputs/audio_8s.wav "$CONTAINER:$WORK/audio_8s.wav"
docker cp "${APP_DIR}/scripts/ops/wav2lip-color-ab6.py" "$CONTAINER:$WORK/ab6.py"
docker exec "$CONTAINER" python3 "$WORK/ab6.py" "$WORK" /app/data/models/wav2lip-onnx-hq
