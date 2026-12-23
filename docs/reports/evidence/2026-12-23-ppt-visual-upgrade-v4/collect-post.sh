#!/usr/bin/env bash
# T-57 post-deploy/final read-only collector (run via deploy_repo skip_route=true).
# Snapshots health/container/backups/existing projects, builds a manifest and
# publishes the collected evidence files to the container's public static dir
# (`/_t57-evidence-v4/`) for local download. Does not modify any user project.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."
APP_DIR="${APP_DIR:-/root/data/devflow-ai}"
APP_PORT="${APP_PORT:-8121}"
CONTAINER="${APP_SLUG:-devflow-ai}-app"
ROOT_OUT="${APP_DIR}/data/t57-evidence-v4"
PHASE="${T57_PHASE:-post}"
OUT="${ROOT_OUT}/${PHASE}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
log() { printf '[t57-post] %s\n' "$*"; }

if [ "${T57_RESET:-0}" = "1" ]; then rm -rf "$ROOT_OUT"; fi
mkdir -p "$OUT"
curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" > "$OUT/health-${PHASE}.json" || true
docker cp "${SCRIPT_DIR}/snapshot-db.mjs" "${CONTAINER}:/tmp/t57-snapshot-db.mjs"
docker exec "$CONTAINER" node /tmp/t57-snapshot-db.mjs > "$OUT/existing-projects-${PHASE}.json"
docker exec "$CONTAINER" rm -f /tmp/t57-snapshot-db.mjs >/dev/null 2>&1 || true
docker inspect "$CONTAINER" --format '{"image":"{{.Image}}","created":"{{.Created}}","started":"{{.State.StartedAt}}","health":"{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}"}' > "$OUT/container-${PHASE}.json" 2>/dev/null || true
docker exec "$CONTAINER" python3 -c "import PIL, numpy, pypinyin, onnxruntime, cv2, librosa; print('deps ok', PIL.__version__, numpy.__version__, pypinyin.__version__, onnxruntime.__version__, cv2.__version__, librosa.__version__)" > "$OUT/deps-${PHASE}.txt" 2>&1 || true
docker exec "$CONTAINER" sh -c 'cd /app/data/models/wav2lip-onnx-hq && sha256sum -c SHA256SUMS' > "$OUT/weights-${PHASE}.txt" 2>&1 || true
ls -1dt "${APP_DIR}"/data/backups/* 2>/dev/null | head -12 > "$OUT/backups-${PHASE}.txt" || true
if [ -f "${APP_DIR}/data/ops-backup.log" ]; then tail -n 5 "${APP_DIR}/data/ops-backup.log" > "$OUT/ops-backup-tail.txt" || true; fi
git -C "$APP_DIR" rev-parse HEAD > "$OUT/deployed-commit.txt" 2>/dev/null || true
git -C "$APP_DIR" log --oneline -3 > "$OUT/deployed-log.txt" 2>/dev/null || true
docker exec "$CONTAINER" sh -c 'cat /app/package.json | head -5' > "$OUT/container-package.txt" 2>&1 || true
docker exec "$CONTAINER" node -e 'const os=require("os"); console.log(JSON.stringify({availableParallelism: typeof os.availableParallelism==="function"?os.availableParallelism():null,cpus:os.cpus().length,envConcurrency:process.env.DEVFLOW_MOTION_CONCURRENCY||null}))' > "$OUT/node-cpu.txt" 2>&1 || true
docker exec "$CONTAINER" sh -c 'cat /sys/fs/cgroup/cpu.max 2>/dev/null || cat /sys/fs/cgroup/cpu/cpu.cfs_quota_us /sys/fs/cgroup/cpu/cpu.cfs_period_us 2>/dev/null || echo unavailable' > "$OUT/cgroup-cpu.txt" 2>&1 || true

# Capture concise v3 deploy job log lines (skip D1 base64 payloads) for the manifest.
if [ -f /root/data/cf-mcp/jobs/20261223-194646-4ac846.log ]; then
  {
    echo "job 20261223-194646-4ac846 deploy script=scripts/ops/deploy-d1.sh"
    grep -E '^\[deploy\]|^\[deploy-d1\]|^\[d1-verify\]|^D1_SUMMARY=|^HEAD is now' /root/data/cf-mcp/jobs/20261223-194646-4ac846.log | grep -v 'D1B64' || true
  } > "$ROOT_OUT/deploy-logs-excerpt.txt" || true
fi

# Manifest for local retrieval (paths relative to data/t57-evidence-v4).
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
      if (rel === "manifest.json") continue;
      const buf = fs.readFileSync(full);
      files.push({ path: rel, bytes: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex") });
    }
  }
};
walk(root);
files.sort((a, b) => a.path.localeCompare(b.path));
fs.writeFileSync(path.join(root, "manifest.json"), JSON.stringify({ generatedAt: new Date().toISOString(), files }, null, 2) + "\n", "utf8");
console.log("manifest files=" + files.length);
' "$ROOT_OUT" > /tmp/t57-manifest-build.log

docker exec "$CONTAINER" rm -rf /app/frontend/public/_t57-evidence-v4
docker exec "$CONTAINER" mkdir -p /app/frontend/public/_t57-evidence-v4
docker cp "$ROOT_OUT/." "${CONTAINER}:/app/frontend/public/_t57-evidence-v4/"
log "published evidence files to container /app/frontend/public/_t57-evidence-v4"
log "snapshot health=$(wc -c < "$OUT/health-${PHASE}.json" 2>/dev/null || echo 0) bytes; files=$(find "$ROOT_OUT" -type f | wc -l)"
echo "T57_POST_DONE"
