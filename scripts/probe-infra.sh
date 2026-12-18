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
echo "== network =="
curl -fsS -m 10 -o /dev/null -w 'ntfy:%{http_code}\n' https://ntfy.sh/ 2>&1 || true
curl -fsS -m 10 -o /dev/null -w 'httpbin:%{http_code}\n' https://httpbin.org/post 2>&1 || true
echo "== done =="
