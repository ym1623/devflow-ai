#!/usr/bin/env bash
# T-50a evidence collector: gathers results of the already-completed online
# smoke projects (photo lip-sync, no-face fallback, 60s rehearsal) without
# re-rendering. Runs via deploy_repo(..., skip_route=true, deploy_script=...).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_SLUG="${APP_SLUG:-devflow-ai}"
CONTAINER="${APP_SLUG}-app"
printf '[t50a-collect] container health: %s\n' "$(docker inspect --format '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || echo unknown)"
docker exec "$CONTAINER" node /app/scripts/ops/t50a-collect-verify.mjs
printf '[t50a-collect] done\n'
