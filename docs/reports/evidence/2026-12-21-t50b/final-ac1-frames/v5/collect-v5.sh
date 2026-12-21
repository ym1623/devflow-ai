#!/usr/bin/env bash
# Read-only AC1 v5 final-case evidence collector (prj_119a022d28 / job_3062e54452).
# Runs via deploy_repo(skip_route=true): reads existing media/DB only; no queue, no restart, no project mutation.
set -euo pipefail
CONTAINER=devflow-ai-app
PROJECT=prj_119a022d28
JOB=job_3062e54452
WORK=/tmp/final-ac1-v5
VIDEO="/app/data/media/projects/${PROJECT}/video.mp4"

docker exec "$CONTAINER" test -s "$VIDEO"
docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p "$WORK"
cleanup() { docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker exec "$CONTAINER" node -e "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('/app/data/voicestage.db',{readOnly:true}); const row=db.prepare(\"SELECT id,status,updated_at,media_json FROM projects WHERE id=?\").get('${PROJECT}'); const job=db.prepare(\"SELECT id,status,stage,progress,created_at,updated_at FROM jobs WHERE id=?\").get('${JOB}'); if(!row){console.log('AC1_V5_META='+JSON.stringify({missing:true,job})); process.exit(0);} const media=JSON.parse(row.media_json||'{}'); console.log('AC1_V5_META='+JSON.stringify({project:{id:row.id,status:row.status,updatedAt:row.updated_at,durationSec:media.durationSec,videoUrl:media.videoUrl,renderedWith:media.renderedWith,illustrations:(media.illustrations||[]).map(i=>({kind:i.kind,start:i.start,end:i.end})),carouselPages:media.carousel?.pages?.length},job}));"
docker exec "$CONTAINER" ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of json "$VIDEO" | sed 's/^/AC1_V5_VIDEO_META=/'

extract() {
  local name="$1" at="$2" vf="$3"
  docker exec "$CONTAINER" ffmpeg -y -v error -ss "$at" -i "$VIDEO" -frames:v 1 -vf "$vf" -q:v 2 "$WORK/${name}.jpg"
  local b64
  b64="$(docker exec "$CONTAINER" python3 -c "import base64;print(base64.b64encode(open('${WORK}/${name}.jpg','rb').read()).decode())")"
  printf 'AC1_V5_FRAME name=%s at=%s b64=%s\n' "$name" "$at" "$b64"
}

# Candidate frames across the 59.8s v5 case every 4s (15 frames) for inspection/selection
for t in 2 6 10 14 18 22 26 30 34 38 42 46 50 54 58; do
  extract "cand-${t}s" "$t" "scale=480:-2"
done
# PiP pair (0.5s apart) full frames + crops (same 1080x1920 PiP top-right box as 30s smoke)
extract "pip-3.0s" "3.0" "scale=480:-2"
extract "pip-3.5s" "3.5" "scale=480:-2"
extract "pip-crop-3.0s" "3.0" "crop=230:420:840:60"
extract "pip-crop-3.5s" "3.5" "crop=230:420:840:60"
echo "AC1_V5_COLLECT_DONE"
