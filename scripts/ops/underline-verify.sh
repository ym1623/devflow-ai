#!/usr/bin/env bash
# Online underline hotfix verification: creates a NEW independent 2-shot PPT
# project (does NOT modify prj_119a022d28 or any PM project) and inspects the
# real online-rendered PPT preview frames for underline/glyph separation.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
CONTAINER="${APP_SLUG}-app"
log() { printf '[underline-verify] %s\n' "$*"; }
log "container health: $(docker inspect --format '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || echo unknown)"
docker cp "${APP_DIR}/scripts/ops/underline-online-verify.mjs" "${CONTAINER}:/tmp/underline-online-verify.mjs"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/underline-online-verify.mjs >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker exec "$CONTAINER" node /tmp/underline-online-verify.mjs
log "done"
