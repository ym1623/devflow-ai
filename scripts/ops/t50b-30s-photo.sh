#!/usr/bin/env bash
# T-50 AC15 supplemental: 30s photo lip-sync + motion + PPT online smoke.
# Run via deploy_repo(..., skip_route=true, deploy_script='scripts/ops/t50b-30s-photo.sh')
# after the T-50b deploy is confirmed. Light wrapper: copies the read-only
# experiment face into /tmp, runs the existing online script inside the app.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
CONTAINER="${APP_SLUG}-app"
log() { printf '[t50b-30s] %s\n' "$*"; }
FACE_HOST=""
for candidate in /root/wav2lip-exp/inputs/face.jpg "${APP_DIR}/data/media/avatars/upload-7d58a02f.jpg"; do
  if [ -s "$candidate" ]; then FACE_HOST="$candidate"; break; fi
done
[ -n "$FACE_HOST" ] || { echo "no face test asset" >&2; exit 1; }
log "face asset: $FACE_HOST"
docker cp "$FACE_HOST" "${CONTAINER}:/tmp/t50b-face.jpg"
docker cp "${APP_DIR}/scripts/ops/t50b-30s-photo-verify.mjs" "${CONTAINER}:/tmp/t50b-30s-photo-verify.mjs"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/t50b-face.jpg /tmp/t50b-30s-photo-verify.mjs >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker exec -e T50B_FACE_IMAGE=/tmp/t50b-face.jpg "$CONTAINER" node /tmp/t50b-30s-photo-verify.mjs
log "T-50b 30s photo smoke finished"
