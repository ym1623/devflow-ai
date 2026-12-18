#!/usr/bin/env bash
# Deploy via deploy.sh, then render a real 30s video inside the new container
# to verify the FFmpeg/media toolchain end to end before the deploy job is
# marked done. Intended for:
#   deploy_repo(..., deploy_script='scripts/ops/deploy-with-render-smoke.sh')
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
bash deploy.sh

container="${APP_SLUG:-devflow-ai}-app"
log() { printf '[deploy-smoke] %s\n' "$*"; }
log "running real 30s container render verification (job id printed below)"
docker exec "$container" node /app/scripts/ops/render-smoke.mjs --duration 30 --timeout-seconds 600
log "container render verification passed"
