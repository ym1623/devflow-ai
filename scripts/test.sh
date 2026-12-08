#!/usr/bin/env bash
# Full verification: static check, unit tests, integration tests.
# End-to-end (real render, minutes long) stays opt-in: E2E=1 scripts/test.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

echo "== check =="
node scripts/check.mjs

echo "== unit + integration =="
node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"

if [[ "${E2E:-0}" == "1" ]]; then
  echo "== e2e (renders a real video) =="
  node --test "tests/e2e/*.test.mjs"
fi
