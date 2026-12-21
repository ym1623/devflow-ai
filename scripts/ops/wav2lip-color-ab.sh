#!/usr/bin/env bash
# Read-only Wav2Lip channel-order A/B diagnostic + 2s before-frame capture.
# Runs inside the currently deployed container using existing weights and
# copies only read-only experiment inputs into /tmp; no restart/deploy.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
CONTAINER="${APP_SLUG}-app"
WORK=/tmp/wav2lip-color-ab
log() { printf '[wav2lip-ab] %s\n' "$*"; }
FACE_HOST=/root/wav2lip-exp/inputs/face.jpg
AUDIO_HOST=/root/wav2lip-exp/inputs/audio_2s.wav
[ -s "$FACE_HOST" ] || { echo "missing $FACE_HOST" >&2; exit 1; }
[ -s "$AUDIO_HOST" ] || { echo "missing $AUDIO_HOST" >&2; exit 1; }
docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p "$WORK"
cleanup() { docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker cp "$FACE_HOST" "$CONTAINER:$WORK/face.jpg"
docker cp "$AUDIO_HOST" "$CONTAINER:$WORK/audio_2s.wav"
docker cp "${APP_DIR}/scripts/ops/wav2lip-color-ab.py" "$CONTAINER:$WORK/ab.py"
log "container health: $(docker inspect --format '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || echo unknown)"
docker exec "$CONTAINER" python3 "$WORK/ab.py" --work "$WORK" \
  --models-dir /app/data/models/wav2lip-onnx-hq \
  --engines-dir /app/backend/engines
log "diagnostic done"
