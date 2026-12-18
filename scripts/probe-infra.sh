#!/usr/bin/env bash
# Non-destructive infrastructure probe for ops planning (no secret values).
set -u
echo "== host =="
whoami
hostname
uname -a
pwd
echo "== disk =="
df -h / /root /var 2>/dev/null || true
echo "== tools =="
for c in docker rclone restic rsync aws mc gsutil curl wget openssl python3 node tar gzip crontab sqlite3; do
  printf '%s: ' "$c"
  command -v "$c" || true
done
echo "== env names =="
env | cut -d= -f1 | sort | grep -Ei 'CF|CLOUD|R2|S3|AWS|BACKUP|WEBHOOK|NTFY|SMTP|MAIL|TOKEN|KEY|STREAM|B2|RESTIC|GITHUB' || true
echo "== config paths =="
for d in /root/.config /root/.aws /root/.config/rclone /root/.ssh /root/data /root/backups; do
  if [ -e "$d" ]; then echo "-- $d"; ls -la "$d" 2>/dev/null | head -20; fi
done
echo "== containers =="
docker ps --format '{{.Names}} {{.Image}} {{.Ports}}' 2>/dev/null | head -20 || true
echo "== cron =="
command -v crontab >/dev/null 2>&1 && crontab -l 2>/dev/null | head -20 || true
ls /etc/cron.d 2>/dev/null | head || true
echo "== gh / git auth =="
command -v gh || true
ls -la /root/.config/gh 2>/dev/null | head || true
gh auth status 2>&1 | sed -E 's/(token: ).*/\1[redacted]/' | head -12 || true
echo "== devflow data =="
du -sh /root/data/devflow-ai/data 2>/dev/null || true
du -sh /root/data/devflow-ai/data/media 2>/dev/null || true
du -sh /root/data/devflow-ai/data/backups 2>/dev/null || true
ls -la /root/data/devflow-ai/data 2>/dev/null | head -20 || true
echo "== .env keys =="
if [ -f /root/data/devflow-ai/.env ]; then cut -d= -f1 /root/data/devflow-ai/.env | grep -v '^#' | sed '/^$/d' | head -40; fi
echo "== timers =="
systemctl list-timers --all --no-pager 2>/dev/null | head -15 || true
echo "== python =="
python3 -c "import PIL; print('pillow', PIL.__version__)" 2>&1 || true
echo "== network =="
curl -fsS -m 10 -o /dev/null -w 'ntfy:%{http_code}\n' https://ntfy.sh/ 2>&1 || true
curl -fsS -m 10 -o /dev/null -w 'github-api:%{http_code}\n' https://api.github.com/ 2>&1 || true
echo "== done =="
