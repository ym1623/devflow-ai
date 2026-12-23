#!/usr/bin/env bash
# T-57 v3: capture concise deploy job log lines (no D1 base64 blobs) into the
# evidence root so collect-post publishes them for local download.
set -euo pipefail
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
LOG="${1:-/root/data/cf-mcp/jobs/20261223-194646-4ac846.log}"
OUT="${APP_DIR}/data/t57-evidence-v4/deploy-logs-excerpt.txt"
mkdir -p "$(dirname "$OUT")"
if [ ! -f "$LOG" ]; then echo "missing deploy log: $LOG" >&2; exit 1; fi
{
  echo "job 20261223-194646-4ac846 deploy script=scripts/ops/deploy-d1.sh"
  grep -E '^\[deploy\]|^\[deploy-d1\]|^\[d1-verify\]|^D1_SUMMARY=|^HEAD is now' "$LOG" | grep -v 'D1B64'
} > "$OUT"
echo "T57_DEPLOY_LOG_CAPTURED $(wc -l < "$OUT") lines"
