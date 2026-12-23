#!/usr/bin/env bash
# T-57 final 60s evidence collector for an already-rendered project/job on the
# final deployment (deploy_repo jobs have a 900s wall limit; render jobs can
# take ~830s, so evidence collection is rerun from the completed job data).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
OUT="${APP_DIR}/data/t57-evidence/60s"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Defaults are the final 60s sample rendered on the final deployed main (b4f7f27).
PROJECT_ID="${T57_EXISTING_PROJECT:-prj_589915ccbe}"
JOB_ID="${T57_EXISTING_JOB:-job_9bea02aaa0}"
log() { printf '[t57-60s-collect] %s\n' "$*"; }
rm -rf "$OUT"
mkdir -p "$OUT"
docker cp "${SCRIPT_DIR}/t57-online-60s.mjs" "${CONTAINER}:/tmp/t57-online-60s.mjs"
cleanup() { docker exec "$CONTAINER" rm -f /tmp/t57-online-60s.mjs >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker exec \
  -e T57_EXISTING_PROJECT="$PROJECT_ID" \
  -e T57_EXISTING_JOB="$JOB_ID" \
  -e T57_OUT_DIR=/app/data/t57-evidence/60s \
  -e T57_PUBLIC_BASE=https://devflow-ai.codit.top \
  -e PORT=8787 \
  "$CONTAINER" node /tmp/t57-online-60s.mjs
log "60s existing-job evidence collection finished project=$PROJECT_ID job=$JOB_ID"
