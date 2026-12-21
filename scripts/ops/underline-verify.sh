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
log "container image: $(docker inspect --format '{{.Image}}' "$CONTAINER" 2>/dev/null || echo unknown)"
log "python deps: $(docker exec "$CONTAINER" python3 -c "import PIL, numpy, pypinyin, onnxruntime, cv2, librosa; print('deps ok', PIL.__version__, numpy.__version__, pypinyin.__version__, onnxruntime.__version__, cv2.__version__, librosa.__version__)" 2>&1)"
log "weights:"
docker exec "$CONTAINER" sh -c 'cd /app/data/models/wav2lip-onnx-hq && sha256sum -c SHA256SUMS' | sed 's/^/WEIGHT: /'
log "local health: $(curl -fsS http://127.0.0.1:8121/api/health | head -c 200)"
docker cp "${APP_DIR}/scripts/ops/underline-online-verify.mjs" "${CONTAINER}:/tmp/underline-online-verify.mjs"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/underline-online-verify.mjs >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker exec "$CONTAINER" node /tmp/underline-online-verify.mjs
log "done"
