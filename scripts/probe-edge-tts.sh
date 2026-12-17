#!/usr/bin/env bash
# Diagnostic (temporary): reproduce the backend's edge-tts spawn from Node
# inside the running app container and print the FULL stderr. Always exits 0.
set -u
APP_SLUG="${APP_SLUG:-devflow-ai}"

echo "=== node-spawned edge-tts repro ==="
docker exec -i "${APP_SLUG}-app" sh -c 'cat > /tmp/tts-repro.mjs' <<'JS'
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';

const text = '你好，这是配音测试。';
const hash = crypto.createHash('sha1').update(`${text}|vo_xiaoxiao|1`).digest('hex').slice(0, 16);
const dir = '/app/data/media/tts';
fs.mkdirSync(dir, { recursive: true });
const out = `${dir}/${hash}.raw`;
console.log('cwd', process.cwd());
console.log('target', out, 'existsBefore', fs.existsSync(out));
try {
  fs.accessSync(dir, fs.constants.W_OK);
  console.log('dir writable: yes');
} catch (e) {
  console.log('dir writable: no', String(e));
}
console.log('env keys', Object.keys(process.env).sort().join(','));
const args = ['-m', 'edge_tts', '--voice', 'zh-CN-XiaoxiaoNeural', '--text', text,
  '--write-media', out, '--rate=+0%', '--volume=+0%'];
console.log('args', JSON.stringify(args));
const p = spawn('/usr/bin/python3', args, { windowsHide: true });
let so = '', se = '';
p.stdout.on('data', (d) => (so += d));
p.stderr.on('data', (d) => (se += d));
p.on('error', (e) => console.log('spawn error', String(e)));
p.on('close', (code, sig) => {
  console.log('exit', code, sig);
  console.log('STDOUT:', so.slice(0, 1000));
  console.log('STDERR:', se.slice(0, 4000));
  try {
    console.log('file', fs.existsSync(out), fs.existsSync(out) ? fs.statSync(out).size : 0);
  } catch (e) { console.log('stat err', String(e)); }
});
JS
docker exec -i "${APP_SLUG}-app" node /tmp/tts-repro.mjs 2>&1 || true

echo "=== dir perms ==="
docker exec -i "${APP_SLUG}-app" sh -c 'ls -ld /app/data /app/data/media /app/data/media/tts 2>&1; touch /app/data/media/tts/.probe && echo WRITABLE && rm -f /app/data/media/tts/.probe' || true

echo "=== done ==="
exit 0
