#!/usr/bin/env bash
# Remove temporary extra evidence publication and host temp data after local fetch.
set -euo pipefail
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
docker exec "$CONTAINER" rm -rf /app/frontend/public/_t57-extra /tmp/t57-extra >/dev/null 2>&1 || true
rm -rf "${APP_DIR}/data/t57-extra"
echo "T57_EXTRA_CLEANUP_DONE"
