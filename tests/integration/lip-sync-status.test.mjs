/**
 * T-45 integration: with no Wav2Lip weights installed, /api/health stays 200
 * with ok:true and reports a degraded lipSync provider; animation status is
 * exposed on both health and bootstrap; bootstrap keeps the legacy wav2lip alias.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_LIPSYNC_PORT || 8903);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-lipsync-status-it-'));
const MODEL_DIR = path.join(DATA, 'models', 'wav2lip-onnx-hq');
const base = `http://127.0.0.1:${PORT}`;
let child;

// Reuse the repository's seeded database and placeholder artwork so this
// server does not regenerate avatar/BGM assets while other integration tests
// run in parallel (same fixture as health-cache.test.mjs).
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
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
      DEVFLOW_LIP_SYNC_MODEL_DIR: MODEL_DIR,
    },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(async () => {
  await stopChild(child);
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('health returns 200 with degraded lipSync and animation status', async () => {
  const response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  const lipSync = payload.lipSync;
  assert.ok(lipSync, 'health includes lipSync');
  assert.equal(lipSync.provider, 'wav2lip-onnx');
  assert.equal(lipSync.ready, false);
  assert.equal(lipSync.degraded, true);
  assert.equal(lipSync.timeoutMs, 1_200_000);
  assert.equal(lipSync.modelDir, MODEL_DIR);
  assert.equal(typeof lipSync.python?.ok, 'boolean');
  assert.equal(typeof lipSync.python?.path, 'string');
  assert.deepEqual(
    lipSync.models.map((model) => model.file),
    ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx'],
  );
  assert.ok(lipSync.models.every((model) => model.ok === false));
  assert.equal(typeof lipSync.message, 'string');
  assert.ok(payload.animation && typeof payload.animation.ready === 'boolean');
  assert.equal(typeof payload.animation.message, 'string');
});

test('bootstrap health carries the same lipSync plus legacy wav2lip alias and animation', async () => {
  const [healthRes, bootstrapRes] = await Promise.all([
    fetch(`${base}/api/health`),
    fetch(`${base}/api/bootstrap`),
  ]);
  assert.equal(healthRes.status, 200);
  assert.equal(bootstrapRes.status, 200);
  const health = await healthRes.json();
  const bootstrap = await bootstrapRes.json();
  const lipSync = bootstrap.health?.lipSync;
  assert.ok(lipSync, 'bootstrap health includes lipSync');
  assert.equal(lipSync.provider, 'wav2lip-onnx');
  assert.equal(lipSync.ready, false);
  assert.equal(lipSync.degraded, true);
  assert.equal(lipSync.timeoutMs, 1_200_000);
  assert.equal(lipSync.modelDir, health.lipSync.modelDir);
  assert.deepEqual(lipSync.models, health.lipSync.models);
  const legacy = bootstrap.health?.wav2lip;
  assert.ok(legacy, 'bootstrap keeps legacy wav2lip alias');
  assert.equal(legacy.provider, 'wav2lip-onnx');
  assert.equal(legacy.ready, false);
  assert.equal(legacy.degraded, true);
  assert.ok(bootstrap.health?.animation, 'bootstrap health includes animation');
  assert.equal(typeof bootstrap.health.animation.ready, 'boolean');
});
