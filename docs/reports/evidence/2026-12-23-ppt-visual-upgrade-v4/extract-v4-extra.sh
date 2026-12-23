#!/usr/bin/env bash
# T-57 v4 extra real-frame extraction (read-only): original review timestamps
# t=12.00s / t=35.44s on the new 60s sample, 30s steps subtitle frame at 12.77s,
# and their 390px previews. Project IDs come from the queue-only create ids.json.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
ROOT_OUT="${APP_DIR}/data/t57-evidence-v4"
PUBLISH_OUT="${ROOT_OUT}/extra"
log() { printf '[t57-v4-extra] %s\n' "$*"; }

read_ids() {
  node -e 'const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write(`${j.projectId} ${j.jobId}`)' "$1"
}
read -r P60 J60 <<<"$(read_ids "${ROOT_OUT}/60s/ids.json")"
read -r P30 J30 <<<"$(read_ids "${ROOT_OUT}/30s/ids.json")"
[ -n "$P60" ] && [ -n "$P30" ] || { echo "missing v4 project ids" >&2; exit 1; }
mkdir -p "$PUBLISH_OUT"
docker exec "$CONTAINER" rm -rf /tmp/t57-v4-extra >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p /tmp/t57-v4-extra/extra

extract() {
  local project="$1" at="$2" out="$3" vf="${4:-}"
  local args=(-y -v error -ss "$at" -i "/app/data/media/projects/${project}/video.mp4" -frames:v 1 -q:v 2)
  if [ -n "$vf" ]; then args+=(-vf "$vf"); fi
  args+=("/tmp/t57-v4-extra/extra/${out}")
  docker exec "$CONTAINER" ffmpeg "${args[@]}"
  docker cp "${CONTAINER}:/tmp/t57-v4-extra/extra/${out}" "${PUBLISH_OUT}/${out}"
  log "extracted ${out} (${project} @${at}s${vf:+ vf=$vf})"
}

extract "$P60" 12.00 60s-t12.00s-steps-1080p.jpg
extract "$P60" 35.44 60s-t35.44s-compare-1080p.jpg
extract "$P60" 12.00 mobile-390-60s-t12.00s-steps.jpg "scale=390:-2"
extract "$P60" 35.44 mobile-390-60s-t35.44s-compare.jpg "scale=390:-2"
extract "$P30" 12.77 30s-t12.77s-steps-subtitle-1080p.jpg
extract "$P30" 12.77 mobile-390-30s-t12.77s-steps-subtitle.jpg "scale=390:-2"
docker exec "$CONTAINER" rm -rf /tmp/t57-v4-extra >/dev/null 2>&1 || true
echo "T57_V4_EXTRA_DONE"
