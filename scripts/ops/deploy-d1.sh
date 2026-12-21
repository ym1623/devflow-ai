#!/usr/bin/env bash
# D1 deployment gate + deploy + online verification/smoke for devflow-ai.
# Runs via cf.codit.top deploy_repo:
#   deploy_repo(repo_url, subdomain='devflow-ai', ref='main', deploy_script='scripts/ops/deploy-d1.sh')
#
# Safety: never touches existing user project data, the root domain, tunnel
# config or other containers; only builds/replaces the devflow-ai container,
# takes a pre-deploy backup, verifies weights/deps and runs one new smoke project.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_DIR="${APP_DIR:-$PWD}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
APP_PORT="${APP_PORT:-8121}"
CONTAINER="${APP_SLUG}-app"
MODELS_DIR="${APP_DIR}/data/models/wav2lip-onnx-hq"

log() { printf '[deploy-d1] %s\n' "$*"; }

log "commit=$(git rev-parse --short HEAD) branch=$(git rev-parse --abbrev-ref HEAD) app_dir=${APP_DIR} port=${APP_PORT}"
log "git status: $(git status --porcelain | wc -l) modified/untracked entries"

# 1) disk / weights / pre-deploy backup
log "disk before deploy:"
df -h / "${APP_DIR}" 2>/dev/null || df -h /
for path in "${MODELS_DIR}"; do
  if [ -d "$path" ]; then
    if (cd "$path" && sha256sum -c SHA256SUMS > /tmp/d1-weights-before.log 2>&1); then
      log "weights precheck host: OK $(wc -l < /tmp/d1-weights-before.log) files ($path)"
    else
      cat /tmp/d1-weights-before.log
      echo "[deploy-d1] weights checksum verification failed before deploy" >&2
      exit 1
    fi
  elif docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
    if docker exec "$CONTAINER" sh -c 'cd /app/data/models/wav2lip-onnx-hq && sha256sum -c SHA256SUMS' > /tmp/d1-weights-before.log 2>&1; then
      log "weights precheck container: OK $(wc -l < /tmp/d1-weights-before.log) files"
    else
      cat /tmp/d1-weights-before.log
      echo "[deploy-d1] container weights checksum verification failed before deploy" >&2
      exit 1
    fi
  else
    echo "[deploy-d1] wav2lip model directory missing at ${path}" >&2
    exit 1
  fi
done

if docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  log "creating pre-deploy backup via running container"
  docker exec "$CONTAINER" node /app/scripts/backup.mjs --out /app/data/backups --keep 7 | tee /tmp/d1-backup.log
else
  log "running container absent; creating pre-deploy backup via host scripts/backup.mjs"
  /usr/bin/node "${APP_DIR}/scripts/backup.mjs" --out "${APP_DIR}/data/backups" --keep 7 | tee /tmp/d1-backup.log
fi
log "pre-deploy backups present:"
ls -1dt "${APP_DIR}/data/backups"/* 2>/dev/null | head -5 || true

free_kb="$(df -Pk / | awk 'NR==2 {print $4}')"
log "root free KB before build: ${free_kb}"
if [ "${free_kb:-0}" -lt 3145728 ]; then
  log "disk free < 3GB; pruning Docker builder cache only (no images/volumes/containers)"
  docker builder prune -af || true
  log "disk after builder prune:"
  df -h /
fi

# 2) deploy (builds image, rolls back on auth failure, installs ops cron, perf probe)
log "running repository deploy.sh"
bash deploy.sh

# 3) post-deploy container health and dependency/weights checks
health_status="unknown"
for _ in $(seq 1 18); do
  health_status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$CONTAINER" 2>/dev/null || echo missing)"
  if [ "$health_status" = "healthy" ]; then break; fi
  sleep 5
done
log "container docker health=${health_status}"
if [ "$health_status" != "healthy" ]; then
  log "health inspect: $(docker inspect --format '{{json .State.Health}}' "$CONTAINER" 2>/dev/null || true)"
fi

log "checking container Python dependencies"
docker exec "$CONTAINER" python3 -c "import PIL, numpy, pypinyin, onnxruntime, cv2, librosa; print('deps ok', PIL.__version__, numpy.__version__, pypinyin.__version__, onnxruntime.__version__, cv2.__version__, librosa.__version__)" | tee /tmp/d1-deps.log

log "verifying model weights inside container"
docker exec "$CONTAINER" sh -c 'cd /app/data/models/wav2lip-onnx-hq && sha256sum -c SHA256SUMS' | tee /tmp/d1-weights-after.log

log "checking local health endpoint"
curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" > /tmp/d1-health.json
log "local health HTTP 200 ($(wc -c < /tmp/d1-health.json) bytes)"

# 4) authenticated online verification + real 30s smoke render (d1-online-verify prints D1_EVIDENCE_B64 chunks)
log "starting online verification and 30s smoke render inside container"
docker exec "$CONTAINER" node /app/scripts/ops/d1-online-verify.mjs
log "D1 deployment and online smoke finished for commit $(git rev-parse --short HEAD)"
