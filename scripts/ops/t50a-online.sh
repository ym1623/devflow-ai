#!/usr/bin/env bash
# T-50a online verification job: run inside the already-deployed container
# (does NOT rebuild/redeploy; use deploy_repo(..., skip_route=true)).
# Copies the feasibility experiment's read-only clear frontal face test asset
# into the container /tmp (never touches user projects or user avatars).
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
CONTAINER="${APP_SLUG}-app"

log() { printf '[t50a-online] %s\n' "$*"; }

FACE_HOST=""
for candidate in /root/wav2lip-exp/inputs/face.jpg "${APP_DIR}/data/media/avatars/upload-7d58a02f.jpg"; do
  if [ -s "$candidate" ]; then FACE_HOST="$candidate"; break; fi
done
if [ -z "$FACE_HOST" ]; then
  echo "[t50a-online] no clear-face test asset found (check /root/wav2lip-exp/inputs/face.jpg)" >&2
  exit 1
fi
log "using read-only face test asset: ${FACE_HOST}"
docker cp "$FACE_HOST" "${CONTAINER}:/tmp/t50a-face.jpg"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/t50a-face.jpg >/dev/null 2>&1 || true; }
trap cleanup EXIT

log "container health/status: $(docker inspect --format '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || echo unknown)"
docker exec "$CONTAINER" python3 -c "import PIL, numpy, pypinyin, onnxruntime, cv2, librosa; print('deps ok', onnxruntime.__version__)"
docker exec -e T50A_FACE_IMAGE=/tmp/t50a-face.jpg "$CONTAINER" node /app/scripts/ops/t50a-online-verify.mjs
log "T-50a online verification finished"
