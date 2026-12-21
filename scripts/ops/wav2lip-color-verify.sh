#!/usr/bin/env bash
# Online Wav2Lip color hotfix verification:
#  - fixed runner 2s A/B frame (same face/audio/1.2s frame as before)
#  - independent 2s photo lip-sync project rendered through the real API queue
#  - health/deps/weights and existing-project-untouched checks
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
CONTAINER="${APP_SLUG}-app"
WORK=/tmp/wav2lip-color-verify
log() { printf '[wav2lip-color-verify] %s\n' "$*"; }
FACE_HOST=/root/wav2lip-exp/inputs/face.jpg
AUDIO_HOST=/root/wav2lip-exp/inputs/audio_2s.wav
[ -s "$FACE_HOST" ] || { echo "missing $FACE_HOST" >&2; exit 1; }
[ -s "$AUDIO_HOST" ] || { echo "missing $AUDIO_HOST" >&2; exit 1; }
docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true
docker exec "$CONTAINER" mkdir -p "$WORK"
cleanup() { docker exec "$CONTAINER" rm -rf "$WORK" >/dev/null 2>&1 || true; }
trap cleanup EXIT
log "container health: $(docker inspect --format '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || echo unknown)"
log "container image: $(docker inspect --format '{{.Image}}' "$CONTAINER" 2>/dev/null || echo unknown)"
log "python deps: $(docker exec "$CONTAINER" python3 -c "import PIL, numpy, pypinyin, onnxruntime, cv2, librosa; print('deps ok', PIL.__version__, numpy.__version__, pypinyin.__version__, onnxruntime.__version__, cv2.__version__, librosa.__version__)" 2>&1)"
log "weights:"
docker exec "$CONTAINER" sh -c 'cd /app/data/models/wav2lip-onnx-hq && sha256sum -c SHA256SUMS' | sed 's/^/WEIGHT: /'
log "local health: $(curl -fsS http://127.0.0.1:8121/api/health | head -c 300)"
log "active jobs: $(docker exec "$CONTAINER" node -e "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('/app/data/voicestage.db',{readOnly:true}); console.log(JSON.stringify(db.prepare(\"SELECT id, status, stage, project_id FROM jobs WHERE status IN ('running','queued')\").all()))" 2>&1 || true)"
docker cp "$FACE_HOST" "$CONTAINER:$WORK/face.jpg"
docker cp "$AUDIO_HOST" "$CONTAINER:$WORK/audio_2s.wav"
docker cp "${APP_DIR}/scripts/ops/wav2lip-color-verify.mjs" "$CONTAINER:$WORK/verify.mjs"
docker exec -e WAV2LIP_VERIFY_WORK="$WORK" "$CONTAINER" node "$WORK/verify.mjs"
log "verification done"
