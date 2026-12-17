#!/usr/bin/env bash
# devflow-ai — deploy script for the cf.codit.top deploy_repo tool.
#
# Contract:
#   Runs on the cf.codit.top server with cwd = repo checkout.
#   Env: APP_SLUG, APP_DIR, APP_PORT, SUBDOMAIN, FQDN, ZONE, DEPLOY_LOG,
#        CI=1, NONINTERACTIVE=1.
#   Exit 0 ONLY when the app is listening on 127.0.0.1:$APP_PORT and stays up.
#
# Runtime: Docker (deploy/docker/Dockerfile = node:24-bookworm-slim with
# ffmpeg, python3-pil and Noto CJK fonts; no npm dependencies, no build step).
# SQLite + media live in ./data (untracked by git).

set -euo pipefail

: "${APP_PORT:?APP_PORT is required}"
APP_SLUG="${APP_SLUG:-devflow-ai}"
APP_DIR="${APP_DIR:-$PWD}"
cd "$APP_DIR"

log() { printf '[deploy] %s\n' "$*"; }

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "[deploy] docker is required for devflow-ai (needs Node 24 + ffmpeg + Pillow + CJK fonts)" >&2
  exit 1
fi

mkdir -p data

log "building image ${APP_SLUG}-app:latest from deploy/docker/Dockerfile"
docker build -f deploy/docker/Dockerfile -t "${APP_SLUG}-app:latest" .

docker rm -f "${APP_SLUG}-app" >/dev/null 2>&1 || true

# Container listens on 8787 (image default); the host only exposes APP_PORT.
# cpus / shm_size mirror deploy/docker/docker-compose.yml: rendering is CPU bound.
# Optional .env (untracked) supplies deployment-only settings such as
# DEVFLOW_AUTH_USER / DEVFLOW_AUTH_PASS (HTTP Basic Auth).
ENV_FILE_ARGS=()
if [ -f "$APP_DIR/.env" ]; then
  ENV_FILE_ARGS=(--env-file "$APP_DIR/.env")
  log "using env file $APP_DIR/.env"
fi

docker run -d \
  --name "${APP_SLUG}-app" \
  --restart unless-stopped \
  -p "127.0.0.1:${APP_PORT}:8787" \
  -e PORT=8787 \
  -e HOST=0.0.0.0 \
  -e VOICESTAGE_DATA=/app/data \
  -e VOICESTAGE_PYTHON=/usr/bin/python3 \
  ${ENV_FILE_ARGS[@]+"${ENV_FILE_ARGS[@]}"} \
  -v "${APP_DIR}/data:/app/data" \
  --cpus 4.0 \
  --shm-size 512m \
  "${APP_SLUG}-app:latest"

# First boot creates the DB, runs migrations, seeds avatars/voices and
# generates assets, so allow a generous startup window.
log "waiting for http://127.0.0.1:${APP_PORT}/api/health"
for _ in $(seq 1 180); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    log "app is healthy on 127.0.0.1:${APP_PORT}"
    exit 0
  fi
  sleep 1
done

echo "[deploy] app did not become healthy on 127.0.0.1:${APP_PORT} within 180s" >&2
docker logs --tail 60 "${APP_SLUG}-app" >&2 || true
exit 1
