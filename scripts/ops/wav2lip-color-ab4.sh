#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
WORK=/tmp/wav2lip-ab4
docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p "$WORK"
cleanup() { docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker cp /root/wav2lip-exp/inputs/face.jpg "$CONTAINER:$WORK/face.jpg"
docker cp /root/wav2lip-exp/results/base_8s_wav2lip.mp4 "$CONTAINER:$WORK/base_8s.mp4"
docker cp "${APP_DIR}/scripts/ops/wav2lip-color-ab4.py" "$CONTAINER:$WORK/ab4.py"
docker exec "$CONTAINER" python3 "$WORK/ab4.py" "$WORK"
