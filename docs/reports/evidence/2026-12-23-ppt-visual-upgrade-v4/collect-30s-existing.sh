#!/usr/bin/env bash
# T-57 v3 30s evidence collector for an already-rendered project/job on the new deployment.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
OUT="${APP_DIR}/data/t57-evidence-v4/30s"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IDS_FILE="${APP_DIR}/data/t57-evidence-v4/30s/ids.json"
if [ -s "$IDS_FILE" ]; then
  PROJECT_ID="${T57_EXISTING_PROJECT:-$(node -e 'const fs=require("fs");console.log(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).projectId||"")' "$IDS_FILE")}"
  JOB_ID="${T57_EXISTING_JOB:-$(node -e 'const fs=require("fs");console.log(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).jobId||"")' "$IDS_FILE")}"
else
  PROJECT_ID="${T57_EXISTING_PROJECT:-}"
  JOB_ID="${T57_EXISTING_JOB:-}"
fi
[ -n "$PROJECT_ID" ] && [ -n "$JOB_ID" ] || { echo "missing existing project/job ids" >&2; exit 1; }
log() { printf '[t57-30s-collect] %s\n' "$*"; }
rm -rf "$OUT"
mkdir -p "$OUT"
docker cp "${SCRIPT_DIR}/t57-online-30s.mjs" "${CONTAINER}:/tmp/t57-online-30s.mjs"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/t57-online-30s.mjs >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker exec \
  -e T57_EXISTING_PROJECT="$PROJECT_ID" \
  -e T57_EXISTING_JOB="$JOB_ID" \
  -e T57_OUT_DIR=/app/data/t57-evidence-v4/30s \
  -e PORT=8787 \
  "$CONTAINER" node /tmp/t57-online-30s.mjs
log "30s existing-job evidence collection finished project=$PROJECT_ID job=$JOB_ID"
