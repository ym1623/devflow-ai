#!/usr/bin/env bash
# T-57 cleanup: remove temporary public evidence dir from the container and the
# temporary host data/t57-evidence-v4 dir after local download. Does not touch any
# project, media, backup, DB, or app code.
set -euo pipefail
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
docker exec "$CONTAINER" rm -rf /app/frontend/public/_t57-evidence-v4 >/dev/null 2>&1 || true
rm -rf "${APP_DIR}/data/t57-evidence-v4"
echo "T57_CLEANUP_DONE"
