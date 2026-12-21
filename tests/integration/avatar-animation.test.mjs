/**
 * T-47 integration: /api/health and /api/bootstrap expose animation.ready=true
 * when Python has PIL/numpy/pypinyin installed. Skips cleanly when the host
 * Python lacks the avatar dependencies.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_AVATAR_ANIMATION_PORT || 8904);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-avatar-animation-it-'));
const base = `http://127.0.0.1:${PORT}`;
let child;

// Reuse prepared database/placeholder artwork to avoid spawning asset engines
// in parallel with the other integration servers.
const prepareData = (dir) => {
  const repoDb = path.join(root, 'data', 'voicestage.db');
  if (fs.existsSync(repoDb)) {
    for (const suffix of ['', '-wal', '-shm']) {
      const source = repoDb + suffix;
      if (!fs.existsSync(source)) continue;
      fs.writeFileSync(path.join(dir, `voicestage.db${suffix}`), fs.readFileSync(source));
    }
  }
  fs.mkdirSync(path.join(dir, 'media', 'avatars'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media', 'bgm'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'avatars', 'placeholder.png'), '');
  fs.writeFileSync(path.join(dir, 'media', 'bgm', 'placeholder.wav'), '');
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const pythonCandidates = () => {
  const list = [
    process.env.VOICESTAGE_PYTHON,
    path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'pyenv', 'bin', 'python'),
    'python3',
    'python',
  ].filter(Boolean);
  return [...new Set(list)];
};

const findAvatarPython = () => {
  for (const candidate of pythonCandidates()) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL, numpy, pypinyin; print("ok")'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};

const avatarPython = findAvatarPython();
const skipNoDeps = avatarPython ? false : 'requires Python with PIL, numpy and pypinyin';

const stopChild = async (proc) => {
  if (proc && proc.exitCode === null) {
    proc.kill();
    await Promise.race([
      new Promise((resolve) => proc.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
};

const waitForServer = async () => {
  for (let attempt = 0; attempt < 160; attempt++) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.status > 0) return;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error(`server did not respond on ${base}`);
};

before(async () => {
  prepareData(DATA);
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
      ...(avatarPython ? { VOICESTAGE_PYTHON: avatarPython } : {}),
    },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(async () => {
  await stopChild(child);
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('health reports animation.ready=true with an available Python', { skip: skipNoDeps }, async () => {
  const response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.ok(payload.animation, 'health includes animation');
  assert.equal(payload.animation.ready, true);
  assert.equal(typeof payload.animation.python, 'string');
  assert.ok(payload.animation.python.length > 0);
  assert.match(payload.animation.message, /2D|口型动画|可用/);
});

test('bootstrap health reports the same animation readiness', { skip: skipNoDeps }, async () => {
  const response = await fetch(`${base}/api/bootstrap`);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.ok(payload.health?.animation, 'bootstrap health includes animation');
  assert.equal(payload.health.animation.ready, true);
  assert.equal(typeof payload.health.animation.python, 'string');
  assert.ok(payload.health.animation.message.length > 0);
});
