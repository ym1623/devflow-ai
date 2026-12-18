/**
 * Regression test for the health/bootstrap probe TTL cache:
 * - repeated /api/health, /api/bootstrap and /api/projects requests must not
 *   spawn python again within the TTL;
 * - /api/health keeps its 503 semantics when a probe reports a real failure;
 * - `/` gets a short cache while JS assets stay revalidated, and the shell
 *   preloads the entry module.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findEdgePython } from '../../backend/src/tts.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_HEALTH_CACHE_PORT || 8892);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-health-cache-it-'));
const PRELOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-probe-preload-'));
const COUNT_FILE = path.join(PRELOAD_DIR, 'python-spawns.txt');
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const HAS_PYTHON = Boolean(findEdgePython());
let child;

const readCount = () => {
  try {
    return Number(fs.readFileSync(COUNT_FILE, 'utf8').trim()) || 0;
  } catch {
    return 0;
  }
};

// Reuse the repository's already-seeded database and placeholder artwork so
// this test does not trigger 15+ python illustration/asset runs at startup
// (which would contend with the other integration servers in the same run).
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

const waitForServer = async (url) => {
  for (let attempt = 0; attempt < 160; attempt++) {
    try {
      const response = await fetch(url);
      if (response.status > 0) return response.status;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error(`server did not respond on ${url}`);
};

const stopChild = async (proc) => {
  if (proc && proc.exitCode === null) {
    proc.kill();
    await Promise.race([
      new Promise((resolve) => proc.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
};

before(async () => {
  prepareData(DATA);
  fs.writeFileSync(
    path.join(PRELOAD_DIR, 'sitecustomize.py'),
    [
      'import os',
      'path = os.environ.get("DEVFLOW_PROBE_COUNT_FILE")',
      'if path:',
      '    try:',
      '        value = int(open(path, "r", encoding="utf-8").read().strip() or "0")',
      '    except Exception:',
      '        value = 0',
      '    with open(path, "w", encoding="utf-8") as handle:',
      '        handle.write(str(value + 1))',
      '',
    ].join('\n'),
  );
  const pythonPath = PRELOAD_DIR + (process.env.PYTHONPATH ? path.delimiter + process.env.PYTHONPATH : '');
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
      PYTHONPATH: pythonPath,
      DEVFLOW_PROBE_COUNT_FILE: COUNT_FILE,
    },
    stdio: 'ignore',
  });
  await waitForServer(`${base}/api/health`);
});

after(async () => {
  await stopChild(child);
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  fs.rmSync(PRELOAD_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('second health/bootstrap request hits the TTL cache and does not respawn python', { skip: !HAS_PYTHON }, async () => {
  // The first bootstrap waits for all cached probes (including the avatar
  // python check); after it resolves no probe for the TTL should spawn again.
  const bootstrap = await fetch(`${base}/api/bootstrap`);
  assert.equal(bootstrap.status, 200);
  await bootstrap.arrayBuffer();
  await sleep(200);
  const settled = readCount();
  assert.ok(settled >= 1, `expected the probe path to spawn python at least once, got ${settled}`);

  for (let index = 0; index < 3; index++) {
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    await health.arrayBuffer();
  }
  for (let index = 0; index < 2; index++) {
    const boot = await fetch(`${base}/api/bootstrap`);
    assert.equal(boot.status, 200);
    await boot.arrayBuffer();
  }
  const projects = await fetch(`${base}/api/projects`);
  assert.equal(projects.status, 200);
  await projects.arrayBuffer();

  assert.equal(readCount(), settled, 'repeated requests must reuse cached probes without spawning python');
});

test('html gets a short cache, js stays revalidated, and the entry module is preloaded', async () => {
  const html = await fetch(`${base}/`);
  assert.equal(html.status, 200);
  assert.match(html.headers.get('cache-control') || '', /max-age=30/);
  const body = await html.text();
  assert.match(body, /rel="modulepreload"[^>]*\/js\/app\.js/);

  const js = await fetch(`${base}/js/app.js`);
  assert.equal(js.status, 200);
  assert.equal(js.headers.get('cache-control'), 'no-cache');
  await js.arrayBuffer();

  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  await health.arrayBuffer();
});

test('bootstrap embeds project items and scheduled plans for a single frontend round', async () => {
  const boot = await fetch(`${base}/api/bootstrap`);
  assert.equal(boot.status, 200);
  const payload = await boot.json();
  assert.ok(Array.isArray(payload.items), 'items is a list');
  assert.ok(payload.items.length >= 1, 'seeded projects are present');
  assert.ok(Array.isArray(payload.scheduledPlans), 'scheduledPlans is a list');
  const list = await fetch(`${base}/api/projects`);
  assert.equal(list.status, 200);
  const listPayload = await list.json();
  assert.equal(payload.items.length, listPayload.items.length, 'items matches /api/projects');
});

test('health keeps 503 semantics when a cached local probe fails (disk below threshold)', async () => {
  const port = Number(process.env.IT_HEALTH_503_PORT || 8902);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-health-503-it-'));
  prepareData(dataDir);
  const proc = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      VOICESTAGE_DATA: dataDir,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_MIN_FREE_MB: '999999999',
      DEVFLOW_PROBE_TTL_MS: '60000',
    },
    stdio: 'ignore',
  });
  try {
    const url = `http://127.0.0.1:${port}/api/health`;
    let status = 0;
    for (let attempt = 0; attempt < 120; attempt++) {
      try {
        const response = await fetch(url);
        status = response.status;
        const payload = await response.json();
        if (response.status === 503) {
          assert.equal(payload.ok, false);
          assert.equal(payload.disk.ok, false);
          assert.match(payload.disk.message, /磁盘剩余空间不足/);
          break;
        }
        if (response.status === 200) {
          await sleep(250);
          continue;
        }
        assert.fail(`unexpected health status ${response.status}: ${JSON.stringify(payload)}`);
      } catch (error) {
        if (error instanceof assert.AssertionError) throw error;
        await sleep(250);
      }
    }
    assert.equal(status, 503, 'health must return 503 while disk is below the threshold');
    const again = await fetch(url);
    assert.equal(again.status, 503, 'cached failure still reports 503');
    const body = await again.json();
    assert.equal(body.ok, false);
    assert.equal(body.disk.ok, false);
  } finally {
    await stopChild(proc);
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
