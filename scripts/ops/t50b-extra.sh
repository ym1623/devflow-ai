#!/usr/bin/env bash
# T-50 R-14/15 evidence collector (lightweight, read-only, skip_route=true):
# pip freeze / dpkg license inventory, experiment asset listing, and extra
# frames from existing 30s/60s smoke videos (compare/hand-drawn/T-47 built-in
# avatar). Does not restart the container, queue renders or modify projects.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
CONTAINER="${APP_SLUG}-app"
log() { printf '[t50b-extra] %s\n' "$*"; }

log "pip freeze:"
docker exec "$CONTAINER" python3 -m pip freeze | sort | sed 's/^/PIP_FREEZE: /'
log "relevant system packages:"
docker exec "$CONTAINER" sh -c "dpkg -l | grep -E 'libsndfile|opencv|llvm|ffmpeg|espeak|fonts-noto|fonts-arphic|libgomp' || true" | sed 's/^/DPKG: /'
log "experiment assets:"
for dir in /root/wav2lip-exp/inputs /root/wav2lip-exp/results; do
  if [ -d "$dir" ]; then
    find "$dir" -maxdepth 1 -type f -printf 'EXP_ASSET: %p %s bytes\n' 2>/dev/null | sort | head -80 || true
  fi
done
docker cp "${APP_DIR}/scripts/ops/t50b-extra-verify.mjs" "${CONTAINER}:/tmp/t50b-extra-verify.mjs"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/t50b-extra-verify.mjs >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker exec "$CONTAINER" node /tmp/t50b-extra-verify.mjs
log "collector done"
