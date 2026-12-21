#!/usr/bin/env bash
# Read-only AC1 evidence collector for final 30s project prj_63b659eec3.
# Runs via deploy_repo(skip_route=true): reads existing media/DB only, no render queue,
# no container restart, no project mutation.
set -euo pipefail
CONTAINER=devflow-ai-app
PROJECT=prj_63b659eec3
WORK=/tmp/final-ac1-frames
VIDEO="/app/data/media/projects/${PROJECT}/video.mp4"

docker exec "$CONTAINER" test -s "$VIDEO"
docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p "$WORK"
cleanup() { docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker exec "$CONTAINER" node -e "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('/app/data/voicestage.db',{readOnly:true}); const row=db.prepare(\"SELECT id, status, updated_at, media_json FROM projects WHERE id=?\").get('${PROJECT}'); if(!row){console.log('AC1_PROJECT_META='+JSON.stringify({missing:true})); process.exit(0);} const media=JSON.parse(row.media_json||'{}'); console.log('AC1_PROJECT_META='+JSON.stringify({id:row.id,status:row.status,updatedAt:row.updated_at,durationSec:media.durationSec,videoUrl:media.videoUrl,illustrations:(media.illustrations||[]).map(i=>({kind:i.kind,start:i.start,end:i.end})),renderedWith:media.renderedWith}));"
docker exec "$CONTAINER" ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of json "$VIDEO" | sed 's/^/AC1_VIDEO_META=/'

extract() {
  local name="$1" at="$2" vf="$3"
  docker exec "$CONTAINER" ffmpeg -y -v error -ss "$at" -i "$VIDEO" -frames:v 1 -vf "$vf" -q:v 2 "$WORK/${name}.jpg"
  local b64
  b64="$(docker exec "$CONTAINER" python3 -c "import base64;print(base64.b64encode(open('${WORK}/${name}.jpg','rb').read()).decode())")"
  printf 'AC1_FRAME name=%s at=%s b64=%s\n' "$name" "$at" "$b64"
}

# >=6 speech-covering frames, avoiding the first 0.5-0.8s fade
for t in 0.8 1.6 2.4 3.2 4.5 6.0; do
  extract "speech-${t}s" "$t" "scale=540:-2"
done
# PiP full frames + crops separated by 0.5s
extract "pip-3.0s" "3.0" "scale=540:-2"
extract "pip-3.5s" "3.5" "scale=540:-2"
extract "pip-crop-3.0s" "3.0" "crop=230:420:840:60"
extract "pip-crop-3.5s" "3.5" "crop=230:420:840:60"
# candidate stable steps-card frames (choose after viewing; avoid 1.1s fade)
for t in 2.0 4.0 8.0 12.0 16.0; do
  extract "steps-candidate-${t}s" "$t" "scale=540:-2"
done
echo "AC1_COLLECT_DONE"
