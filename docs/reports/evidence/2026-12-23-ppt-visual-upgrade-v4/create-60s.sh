#!/usr/bin/env bash
# T-57 online 60s real sample creator (run via deploy_repo skip_route=true after deploy).
# Uses a read-only existing clear frontal face asset; creates a NEW project only
# and writes evidence artifacts under host data/t57-evidence-v4/60s; no existing
# project is modified.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
OUT="${APP_DIR}/data/t57-evidence-v4/60s"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
log() { printf '[t57-60s] %s\n' "$*"; }

FACE_HOST=""
for candidate in /root/wav2lip-exp/inputs/face.jpg "${APP_DIR}/data/media/avatars/upload-7d58a02f.jpg"; do
  if [ -s "$candidate" ]; then FACE_HOST="$candidate"; break; fi
done
[ -n "$FACE_HOST" ] || { echo "[t57-60s] no face asset found" >&2; exit 1; }
log "face asset: $FACE_HOST"
rm -rf "$OUT"
mkdir -p "$OUT"
docker cp "$FACE_HOST" "${CONTAINER}:/tmp/t57-face.jpg"
docker cp "${SCRIPT_DIR}/t57-online-60s.mjs" "${CONTAINER}:/tmp/t57-online-60s.mjs"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/t57-face.jpg /tmp/t57-online-60s.mjs >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker exec \
  -e T57_FACE_IMAGE=/tmp/t57-face.jpg \
  -e T57_OUT_DIR=/app/data/t57-evidence-v4/60s \
  -e T57_PUBLIC_BASE=https://devflow-ai.codit.top \
  -e PORT=8787 \
  -e T57_QUEUE_ONLY="${T57_QUEUE_ONLY:-1}" \
  "$CONTAINER" node /tmp/t57-online-60s.mjs
log "60s online sample finished"
