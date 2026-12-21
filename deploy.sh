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
# ffmpeg, python3-pil, espeak-ng and Noto CJK fonts; no npm dependencies, no
# build step). SQLite + media live in ./data (untracked by git).
#
# Auth transition for multi-user mode (T-37):
#   1. The new image is first started in `hybrid` mode: the existing external
#      Basic Auth protection stays in force, while app-level sessions/RBAC are
#      verified with the configured admin credentials.
#   2. Only after hybrid verification passes is the container recreated in
#      `users` mode (app sessions replace Basic Auth) and verified again.
#   3. Any failure rolls back to the previous image in hybrid/protected mode,
#      so a bad deploy never locks the site out.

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

env_file_value() {
  local key="$1"
  if [ -f "$APP_DIR/.env" ]; then
    grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "$APP_DIR/.env" 2>/dev/null \
      | tail -1 | cut -d= -f2- \
      | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true
  fi
}

BASIC_USER="${DEVFLOW_AUTH_USER:-$(env_file_value DEVFLOW_AUTH_USER)}"
BASIC_PASS="${DEVFLOW_AUTH_PASS:-$(env_file_value DEVFLOW_AUTH_PASS)}"
BOOT_USER="${DEVFLOW_BOOTSTRAP_ADMIN_USER:-$(env_file_value DEVFLOW_BOOTSTRAP_ADMIN_USER)}"
BOOT_PASS="${DEVFLOW_BOOTSTRAP_ADMIN_PASS:-$(env_file_value DEVFLOW_BOOTSTRAP_ADMIN_PASS)}"
if [ -z "$BOOT_USER" ]; then BOOT_USER="$BASIC_USER"; fi
if [ -z "$BOOT_PASS" ]; then BOOT_PASS="$BASIC_PASS"; fi

TARGET_MODE="${DEVFLOW_AUTH_MODE:-$(env_file_value DEVFLOW_AUTH_MODE)}"
TARGET_MODE="${TARGET_MODE:-users}"
case "$TARGET_MODE" in
  off|basic|hybrid|users) ;;
  *) echo "[deploy] invalid DEVFLOW_AUTH_MODE=$TARGET_MODE (expected off|basic|hybrid|users)" >&2; exit 1 ;;
esac

if [ "$TARGET_MODE" != "off" ]; then
  if [ -z "$BOOT_USER" ] || [ -z "$BOOT_PASS" ]; then
    echo "[deploy] auth is enabled but no admin credentials are configured; set DEVFLOW_AUTH_USER/DEVFLOW_AUTH_PASS (or DEVFLOW_BOOTSTRAP_ADMIN_USER/PASS) in $APP_DIR/.env" >&2
    exit 1
  fi
  if [ "$TARGET_MODE" != "users" ] && { [ -z "$BASIC_USER" ] || [ -z "$BASIC_PASS" ]; }; then
    echo "[deploy] mode $TARGET_MODE requires DEVFLOW_AUTH_USER and DEVFLOW_AUTH_PASS for Basic protection" >&2
    exit 1
  fi
fi

# Server-only ops secrets (never printed, never committed): generated once
# and appended to the server .env so the container and host cron share them.
ensure_env_secret() {
  local key="$1" bytes="$2"
  if [ -f "$APP_DIR/.env" ] && grep -qE "^[[:space:]]*(export[[:space:]]+)?${key}=" "$APP_DIR/.env"; then return 0; fi
  local value
  value=$(openssl rand -hex "$bytes")
  if [ -s "$APP_DIR/.env" ] && [ "$(tail -c 1 "$APP_DIR/.env" | wc -l)" -eq 0 ]; then printf "\n" >> "$APP_DIR/.env"; fi
  printf "%s=%s\n" "$key" "$value" >> "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env" 2>/dev/null || true
  log "generated server-only $key (stored in .env, not printed)"
}
ensure_env_secret DEVFLOW_ALERT_NTFY_TOPIC 12
ensure_env_secret DEVFLOW_BACKUP_PASSPHRASE 24

mkdir -p data

# Remember the current image so a failed deploy can be rolled back.
PREVIOUS_IMAGE="${APP_SLUG}-app:previous"
if docker image inspect "${APP_SLUG}-app:latest" >/dev/null 2>&1; then
  docker tag "${APP_SLUG}-app:latest" "$PREVIOUS_IMAGE"
fi

log "building image ${APP_SLUG}-app:latest from deploy/docker/Dockerfile"
docker build -f deploy/docker/Dockerfile -t "${APP_SLUG}-app:latest" .

ENV_FILE_ARGS=()
if [ -f "$APP_DIR/.env" ]; then
  ENV_FILE_ARGS=(--env-file "$APP_DIR/.env")
  log "using env file $APP_DIR/.env"
fi

# Existing Feishu app config on the host is mounted read-only for alerts.
FEISHU_ARGS=()
if [ -f /root/.config/feishu.json ]; then
  FEISHU_ARGS=(-v /root/.config/feishu.json:/app/config/feishu.json:ro -e DEVFLOW_FEISHU_CONFIG=/app/config/feishu.json)
fi

wait_health() {
  local container="$1"
  for _ in $(seq 1 180); do
    if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  echo "[deploy] app did not become healthy on 127.0.0.1:${APP_PORT} within 180s" >&2
  docker logs --tail 80 "$container" >&2 || true
  return 1
}

start_container() {
  local mode="$1"
  local image="${2:-${APP_SLUG}-app:latest}"
  local container="${APP_SLUG}-app"
  docker rm -f "$container" >/dev/null 2>&1 || true
  local extra=()
  # Values already present in .env are passed verbatim via --env-file; only
  # inject explicit -e values when the operator supplied them outside .env.
  if [ -n "${DEVFLOW_BOOTSTRAP_ADMIN_USER:-}" ] && [ -n "${DEVFLOW_BOOTSTRAP_ADMIN_PASS:-}" ]; then
    extra+=(-e "DEVFLOW_BOOTSTRAP_ADMIN_USER=${DEVFLOW_BOOTSTRAP_ADMIN_USER}" -e "DEVFLOW_BOOTSTRAP_ADMIN_PASS=${DEVFLOW_BOOTSTRAP_ADMIN_PASS}")
  fi
  if { [ "$mode" = "hybrid" ] || [ "$mode" = "basic" ]; } && ! grep -qE '^[[:space:]]*(export[[:space:]]+)?DEVFLOW_AUTH_USER=' "$APP_DIR/.env" 2>/dev/null; then
    extra+=(-e "DEVFLOW_AUTH_USER=${BASIC_USER:-$BOOT_USER}" -e "DEVFLOW_AUTH_PASS=${BASIC_PASS:-$BOOT_PASS}")
  fi
  docker run -d \
    --name "$container" \
    --restart unless-stopped \
    -p "127.0.0.1:${APP_PORT}:8787" \
    -e PORT=8787 \
    -e HOST=0.0.0.0 \
    -e VOICESTAGE_DATA=/app/data \
    -e VOICESTAGE_PYTHON=/usr/bin/python3 \
    ${ENV_FILE_ARGS[@]+"${ENV_FILE_ARGS[@]}"} \
    -e "DEVFLOW_AUTH_MODE=${mode}" \
    ${extra[@]+"${extra[@]}"} \
    ${FEISHU_ARGS[@]+"${FEISHU_ARGS[@]}"} \
    -v "${APP_DIR}/data:/app/data" \
    --cpus 4.0 \
    --shm-size 512m \
    "$image" >/dev/null
  wait_health "$container"
}

verify_auth() {
  local mode="$1"
  docker exec "${APP_SLUG}-app" node scripts/verify-auth-deploy.mjs --mode "$mode"
}

rollback() {
  if docker image inspect "$PREVIOUS_IMAGE" >/dev/null 2>&1; then
    log "rolling back to previous image in hybrid (protected) mode"
    if start_container hybrid "$PREVIOUS_IMAGE"; then
      log "rollback healthy: site remains available behind Basic/previous auth"
    else
      echo "[deploy] rollback container did not become healthy" >&2
    fi
  else
    log "no previous image available for rollback"
  fi
}

if [ "$TARGET_MODE" = "users" ]; then
  log "step 1/3: start in hybrid mode (Basic protection stays active) and verify app auth"
  if ! start_container hybrid; then
    rollback
    exit 1
  fi
  if ! verify_auth hybrid; then
    echo "[deploy] hybrid auth verification failed; keeping previous image protected" >&2
    rollback
    exit 1
  fi
  log "hybrid app-level auth verified with Basic still protecting the site"
  log "step 2/3: switch to users mode (sessions + RBAC replace Basic)"
  if ! start_container users; then
    log "users-mode container failed to start; restoring hybrid protection"
    start_container hybrid || true
    exit 1
  fi
  log "step 3/3: verify users-mode login, RBAC guard, CSRF and logout"
  if ! verify_auth users; then
    echo "[deploy] users-mode auth verification failed; restoring hybrid protection (site stays reachable behind Basic)" >&2
    start_container hybrid || true
    exit 1
  fi
  log "auth mode: users (multi-user sessions + RBAC), Basic Auth disabled"
elif [ "$TARGET_MODE" = "off" ]; then
  log "starting in local single-user mode (auth disabled; intended for local/dev deployments)"
  if ! start_container off; then
    rollback
    exit 1
  fi
else
  log "starting in $TARGET_MODE mode"
  if ! start_container "$TARGET_MODE"; then
    rollback
    exit 1
  fi
  if ! verify_auth "$TARGET_MODE"; then
    echo "[deploy] $TARGET_MODE auth verification failed; rolling back" >&2
    rollback
    exit 1
  fi
fi

install_ops_cron() {
  local tmp
  tmp=$(mktemp)
  (crontab -l 2>/dev/null || true) | grep -v "devflow-ops:" > "$tmp" || true
  {
    printf '17 3 * * * cd "%s" && /usr/bin/node "%s/scripts/ops/offsite-backup.mjs" --app-dir "%s" >> "%s/data/ops-backup.log" 2>&1 # devflow-ops:backup\n' "$APP_DIR" "$APP_DIR" "$APP_DIR" "$APP_DIR"
    printf '*/10 * * * * /usr/bin/docker exec "%s-app" node /app/scripts/ops/monitor.mjs >> "%s/data/ops-monitor.log" 2>&1 # devflow-ops:monitor\n' "$APP_SLUG" "$APP_DIR"
  } >> "$tmp"
  crontab "$tmp"
  rm -f "$tmp"
  log "installed ops cron: daily 03:17 offsite backup, monitor every 10 minutes"
}

verify_license_files() {
  log "verifying bundled license/compliance files inside the container"
  local result
  result=$(docker exec "${APP_SLUG}-app" sh -c '
    set -e
    for f in \
      /app/LICENSE \
      /app/THIRD_PARTY_NOTICES.md \
      /app/licenses/Node-MIT.txt \
      /app/licenses/Python-PSF-2.0.txt \
      /app/licenses/Pillow-MIT-CMU.txt \
      /app/licenses/edge-tts-LICENSE.txt \
      /app/licenses/numpy-BSD-3-Clause.txt \
      /app/licenses/onnxruntime-MIT.txt \
      /app/licenses/opencv-Apache-2.0.txt \
      /app/licenses/librosa-ISC.txt \
      /app/licenses/scipy-BSD-3-Clause.txt \
      /app/licenses/soxr-LGPL-2.1-or-later.txt \
      /app/licenses/pypinyin-MIT.txt \
      /app/licenses/GPL-2.0.txt \
      /app/licenses/GPL-3.0.txt \
      /app/licenses/LGPL-3.0.txt \
      /app/licenses/Noto-OFL-1.1.txt \
      /app/licenses/debian/ffmpeg-copyright.txt \
      /app/licenses/debian/espeak-ng-copyright.txt \
      /app/licenses/debian/fonts-noto-cjk-copyright.txt \
      /app/licenses/debian/fonts-arphic-ukai-copyright.txt \
      /app/licenses/debian/fontconfig-copyright.txt \
      /app/licenses/debian/GPL-2.0.txt \
      /app/licenses/debian/GPL-3.0.txt \
      /app/licenses/debian/LGPL-3.0.txt; do
      test -s "$f"
    done
    echo "OK $(find /app/licenses -type f | wc -l) files"
  ')
  log "license files: $result"
}

run_ops_verification() {
  log "verifying alert channel with a real test alert"
  local alert_json
  alert_json=$(docker exec "${APP_SLUG}-app" node /app/scripts/ops/alert.mjs --test)
  log "alert test: $alert_json"
  local topic
  topic="${DEVFLOW_ALERT_NTFY_TOPIC:-$(env_file_value DEVFLOW_ALERT_NTFY_TOPIC)}"
  local ntfy_server
  ntfy_server="${DEVFLOW_NTFY_SERVER:-https://ntfy.sh}"
  if [ -n "$topic" ] && command -v curl >/dev/null 2>&1; then
    local received=0
    for _ in $(seq 1 10); do
      if curl -fsS "${ntfy_server}/${topic}/json?poll=1&since=2m" 2>/dev/null | grep -q "VoiceStage"; then received=1; break; fi
      sleep 1
    done
    if [ "$received" = "1" ]; then log "ntfy verification: test alert received on subscribed topic"; else log "ntfy verification: topic poll did not confirm (check server .env topic)"; fi
  fi
  log "running monitor checks (dry-run; cron will send future alerts)"
  local monitor_json
  monitor_json=$(docker exec "${APP_SLUG}-app" node /app/scripts/ops/monitor.mjs --no-send)
  log "monitor checks: $monitor_json"
  install_ops_cron
  log "running initial offsite backup + real restore drill"
  local backup_json
  if ! backup_json=$(/usr/bin/node "$APP_DIR/scripts/ops/offsite-backup.mjs" --app-dir "$APP_DIR" --container "${APP_SLUG}-app" 2>&1); then
    log "offsite backup FAILED: ${backup_json}"
    return 1
  fi
  log "offsite backup: $backup_json"
}

run_perf_probe() {
  log "measuring endpoint latency on 127.0.0.1:${APP_PORT} and ${DEVFLOW_PERF_PUBLIC_BASE:-https://devflow.codit.top}"
  DEVFLOW_PROBE_USER="${BOOT_USER:-}" DEVFLOW_PROBE_PASS="${BOOT_PASS:-}" \
    /usr/bin/node "$APP_DIR/scripts/ops/perf-probe.mjs" \
      --base "http://127.0.0.1:${APP_PORT}" \
      --public-base "${DEVFLOW_PERF_PUBLIC_BASE:-https://devflow.codit.top}" \
      --rounds "${DEVFLOW_PERF_ROUNDS:-5}" || true
}

verify_license_files
run_ops_verification
run_perf_probe

log "app is healthy on 127.0.0.1:${APP_PORT}"
log "DEPLOY success: ${APP_SLUG} (auth mode: ${TARGET_MODE})"
