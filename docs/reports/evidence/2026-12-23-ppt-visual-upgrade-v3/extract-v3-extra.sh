#!/usr/bin/env bash
# T-57 PM re-review extra evidence: read-only extraction from the real v3
# rendered videos (no project mutation): original review timestamps t=12.00s /
# t=35.44s, 30s steps subtitle frame at 12.77s, 390 previews, plus the old
# (v2) real SRT files from the still-present old projects for cue comparison.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
ROOT_OUT="${APP_DIR}/data/t57-extra"
PUBLIC_DIR="/app/frontend/public/_t57-extra"
log() { printf '[t57-extra] %s\n' "$*"; }

rm -rf "$ROOT_OUT"
mkdir -p "$ROOT_OUT/extra" "$ROOT_OUT/old/60s" "$ROOT_OUT/old/30s"
docker exec "$CONTAINER" rm -rf /tmp/t57-extra "$PUBLIC_DIR" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p /tmp/t57-extra/extra /tmp/t57-extra/old/60s /tmp/t57-extra/old/30s

extract() { # project_id seconds out_name [vf]
  local project="$1" at="$2" out="$3" vf="${4:-}"
  docker exec "$CONTAINER" mkdir -p "/tmp/t57-extra/$(dirname "$out")"
  local args=(-y -v error -ss "$at" -i "/app/data/media/projects/${project}/video.mp4" -frames:v 1 -q:v 2)
  if [ -n "$vf" ]; then args+=(-vf "$vf"); fi
  args+=("/tmp/t57-extra/${out}")
  docker exec "$CONTAINER" ffmpeg "${args[@]}"
  docker cp "${CONTAINER}:/tmp/t57-extra/${out}" "${ROOT_OUT}/${out}"
  log "extracted ${out} (${project} @${at}s${vf:+ vf=$vf})"
}

# Exact old-review timestamps on the new 60s video + their 390 previews.
extract prj_b4959ed8b8 12.00 extra/60s-t12.00s-steps-1080p.jpg
extract prj_b4959ed8b8 35.44 extra/60s-t35.44s-compare-1080p.jpg
extract prj_b4959ed8b8 12.00 mobile-390-60s-t12.00s-steps.jpg "scale=390:-2"
extract prj_b4959ed8b8 35.44 mobile-390-60s-t35.44s-compare.jpg "scale=390:-2"
# 30s steps subtitle frame + 390 preview (existing stable frame timestamp 12.77s).
extract prj_fcf066a27c 12.77 extra/30s-t12.77s-steps-subtitle-1080p.jpg
extract prj_fcf066a27c 12.77 mobile-390-30s-t12.77s-steps-subtitle.jpg "scale=390:-2"

# Old (V-01 failed) real subtitle SRT files from the old projects' media dirs.
if docker exec "$CONTAINER" test -f /app/data/media/projects/prj_c79c38e192/subtitles.srt; then
  docker cp "${CONTAINER}:/app/data/media/projects/prj_c79c38e192/subtitles.srt" "${ROOT_OUT}/old/60s/subtitles.srt"
  log "copied old 60s real SRT prj_c79c38e192"
fi
if docker exec "$CONTAINER" test -f /app/data/media/projects/prj_cd23838b86/subtitles.srt; then
  docker cp "${CONTAINER}:/app/data/media/projects/prj_cd23838b86/subtitles.srt" "${ROOT_OUT}/old/30s/subtitles.srt"
  log "copied old 30s real SRT prj_cd23838b86"
fi
# Also copy the old 30s real frame with the visible 第/二步 break.
if [ -s docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/30s/frames/30s-steps-1080p-stable.jpg ]; then
  cp docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/30s/frames/30s-steps-1080p-stable.jpg "${ROOT_OUT}/old/30s/30s-steps-1080p-stable.jpg"
fi

docker exec "$CONTAINER" rm -rf /tmp/t57-extra >/dev/null 2>&1 || true

node -e '
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const root = process.argv[1];
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else {
      const rel = path.relative(root, full).replace(/\\/g, "/");
      if (rel === "manifest-extra.json") continue;
      const buf = fs.readFileSync(full);
      files.push({ path: rel, bytes: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex") });
    }
  }
};
walk(root);
files.sort((a, b) => a.path.localeCompare(b.path));
fs.writeFileSync(path.join(root, "manifest-extra.json"), JSON.stringify({ generatedAt: new Date().toISOString(), files }, null, 2) + "\n", "utf8");
console.log("manifest-extra files=" + files.length);
' "$ROOT_OUT"

docker exec "$CONTAINER" mkdir -p "$PUBLIC_DIR"
docker cp "$ROOT_OUT/." "${CONTAINER}:${PUBLIC_DIR}/"
log "published extra files at /_t57-extra ($(find "$ROOT_OUT" -type f | wc -l) files)"
echo "T57_EXTRA_DONE"
