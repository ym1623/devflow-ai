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
echo "== github / feishu capability =="
python3 - <<'PY' 2>&1 || true
import json, os, re, urllib.request
try:
    data = json.load(urllib.request.urlopen('https://api.github.com/repos/ym1623/devflow-ai', timeout=10))
    print('repo private:', data.get('private'), 'sizeKB:', data.get('size'))
except Exception as exc:
    print('repo info error:', type(exc).__name__)
for p in ['/root/data/devflow-ai/.git/config', '/root/.config/gh/hosts.yml']:
    if os.path.exists(p):
        t = open(p, errors='ignore').read()
        print(p, 'has_gh_token:', bool(re.search(r'gh[pousr]_[A-Za-z0-9_]{20,}', t)),
              'has_pat:', bool(re.search(r'github_pat_', t)), 'has_x_access:', 'x-access-token' in t)
for root, dirs, files in os.walk('/root/data/cf-mcp'):
    dirs[:] = [d for d in dirs if d not in ('.venv', 'node_modules', '.git')]
    for f in files:
        if f.endswith(('.py', '.json', '.env', '.yml', '.yaml', '.toml')):
            p = os.path.join(root, f)
            try:
                t = open(p, errors='ignore').read()
            except OSError:
                continue
            if re.search(r'gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_', t):
                print('token-like in', p)
try:
    d = json.load(open('/root/.config/feishu.json'))
    chat = str(d.get('default_chat', ''))
    print('feishu chat kind:', 'webhook' if chat.startswith('http') else 'chat_id' if chat.startswith('oc_') else 'other', 'len', len(chat))
except Exception as exc:
    print('feishu info error:', type(exc).__name__)
PY
echo "== backup / cloud hints =="
for d in /root/data/cf-mcp /root/.cloudflared /root/.config/git; do
  if [ -e "$d" ]; then echo "-- $d"; ls -la "$d" 2>/dev/null | head -20; fi
done
ssh -o BatchMode=yes -o ConnectTimeout=5 -T git@github.com 2>&1 | head -2 || true
python3 - <<'PY' 2>&1 || true
import json, os
p = '/root/.config/feishu.json'
if os.path.exists(p):
    try:
        d = json.load(open(p))
        print('feishu keys:', list(d.keys()) if isinstance(d, dict) else type(d).__name__)
    except Exception as e:
        print('feishu parse error:', type(e).__name__)
PY
grep -rslE 'R2_|S3_|AWS_|BACKUP_|WEBHOOK|ntfy|bucket' /root/data/cf-mcp --include='*.json' --include='*.env' --include='*.yml' --include='*.yaml' --include='*.py' --include='*.mjs' --include='*.js' 2>/dev/null | head -10 || true
echo "== network =="
curl -fsS -m 10 -o /dev/null -w 'ntfy:%{http_code}\n' https://ntfy.sh/ 2>&1 || true
curl -fsS -m 10 -o /dev/null -w 'github-api:%{http_code}\n' https://api.github.com/ 2>&1 || true
echo "== done =="
