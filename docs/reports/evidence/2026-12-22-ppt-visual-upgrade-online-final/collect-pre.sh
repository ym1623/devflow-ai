#!/usr/bin/env bash
# T-57 pre-deploy read-only snapshot collector (resets revision evidence root).
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec env T57_PHASE=pre T57_RESET=1 bash "${SCRIPT_DIR}/collect-post.sh"
