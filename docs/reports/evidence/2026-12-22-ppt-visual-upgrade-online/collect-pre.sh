#!/usr/bin/env bash
# T-57 pre-deploy read-only snapshot (run via deploy_repo skip_route=true before deploying).
# Stores evidence under host data/t57-evidence/pre and copies it to the current
# container's public static dir for retrieval; never mutates user projects.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
APP_PORT="${APP_PORT:-8121}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
OUT="${APP_DIR}/data/t57-evidence/pre"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

rm -rf "$OUT"
mkdir -p "$OUT"

log() { printf '[t57-pre] %s\n' "$*"; }
log "commit=$(git rev-parse --short HEAD) app_dir=$APP_DIR port=$APP_PORT"

curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" > "$OUT/health-before.json" || true

docker cp "${SCRIPT_DIR}/snapshot-db.mjs" "${CONTAINER}:/tmp/t57-snapshot-db.mjs"
docker exec "$CONTAINER" node /tmp/t57-snapshot-db.mjs > "$OUT/existing-projects-before.json"
docker exec "$CONTAINER" rm -f /tmp/t57-snapshot-db.mjs >/dev/null 2>&1 || true

docker inspect "$CONTAINER" --format '{"image":"{{.Image}}","created":"{{.Created}}","started":"{{.State.StartedAt}}","health":"{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}"}' > "$OUT/container-before.json" 2>/dev/null || true
docker exec "$CONTAINER" python3 -c "import PIL, numpy, pypinyin, onnxruntime, cv2, librosa; print('deps ok', PIL.__version__, numpy.__version__, pypinyin.__version__, onnxruntime.__version__, cv2.__version__, librosa.__version__)" > "$OUT/deps-before.txt" 2>&1 || true
docker exec "$CONTAINER" sh -c 'cd /app/data/models/wav2lip-onnx-hq && sha256sum -c SHA256SUMS' > "$OUT/weights-before.txt" 2>&1 || true
ls -1dt "${APP_DIR}"/data/backups/* 2>/dev/null | head -10 > "$OUT/backups-before.txt" || true

docker exec "$CONTAINER" mkdir -p /app/frontend/public/_t57-evidence/pre
docker cp "$OUT/." "${CONTAINER}:/app/frontend/public/_t57-evidence/pre/"
log "snapshot written: $OUT (files=$(find "$OUT" -type f | wc -l))"
echo "T57_PRE_DONE"
