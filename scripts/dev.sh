#!/usr/bin/env bash
# Start the API + static frontend in watch mode.
# The frontend has no build step: backend serves frontend/public directly.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

node -e '
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 23 || (major === 23 && minor < 6)) {
  console.error(`Node >= 23.6 is required (found ${process.versions.node})`);
  process.exit(1);
}
'

if [[ ! -d .tools/ffmpeg && -z "${FFMPEG_PATH:-}" ]]; then
  echo "! ffmpeg not found in .tools/ — run scripts/setup-tools.sh first"
fi

echo "→ http://${HOST:-127.0.0.1}:${PORT:-8787}/"
exec node --watch backend/src/server.ts
