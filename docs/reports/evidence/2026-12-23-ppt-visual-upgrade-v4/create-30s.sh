#!/usr/bin/env bash
# T-57 final online 30s evidence sample creator (deploy_repo skip_route=true).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
OUT="${APP_DIR}/data/t57-evidence-v4/30s"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
log() { printf '[t57-30s] %s\n' "$*"; }
rm -rf "$OUT"
mkdir -p "$OUT"
docker cp "${SCRIPT_DIR}/t57-online-30s.mjs" "${CONTAINER}:/tmp/t57-online-30s.mjs"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/t57-online-30s.mjs >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker exec \
  -e T57_OUT_DIR=/app/data/t57-evidence-v4/30s \
  -e PORT=8787 \
  -e T57_QUEUE_ONLY="${T57_QUEUE_ONLY:-1}" \
  "$CONTAINER" node /tmp/t57-online-30s.mjs
log "30s online sample finished"
