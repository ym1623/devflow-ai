/**
 * T-46 / M1 review: startup prewarms lipSyncStatus and the health endpoint
 * never blocks longer than its probe budget while a slow Python/weights probe
 * is still running; once the background probe settles, status becomes ready.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_LIPSYNC_HEALTH_PORT || 8907);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-lipsync-health-it-'));
const STUBS = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-lipsync-health-stubs-'));
const MODEL_DIR = path.join(DATA, 'models', 'wav2lip-onnx-hq');
const MARKER = path.join(DATA, 'probe-marker.txt');
const base = `http://127.0.0.1:${PORT}`;
let child;

const REQUIRED = ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx'];
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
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

const findPython = () => {
  for (const candidate of pythonCandidates()) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'print("ok")'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};

const python = findPython();
const skip = python ? false : 'requires a Python interpreter';

const writeModels = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (const file of REQUIRED) {
    const content = Buffer.from(`health-model-${file}`);
    fs.writeFileSync(path.join(dir, file), content);
    lines.push(`${sha256(content)}  ${file}`);
  }
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), `${lines.join('\n')}\n`);
};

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

const stopChild = async (proc) => {
  if (proc && proc.exitCode === null) {
    proc.kill();
    await Promise.race([
      new Promise((resolve) => proc.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
};

const waitForShell = async () => {
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      const response = await fetch(`${base}/`);
      if (response.status === 200) return;
    } catch {
      /* wait */
    }
    await sleep(200);
  }
  throw new Error('server shell did not respond');
};

before(async () => {
  prepareData(DATA);
  writeModels(MODEL_DIR);
  fs.writeFileSync(
    path.join(STUBS, 'onnxruntime.py'),
    [
      'import os, time',
      'marker = os.environ.get("DEVFLOW_PROBE_MARKER_FILE")',
      'if marker:',
      '    with open(marker, "a", encoding="utf-8") as handle:',
      '        handle.write("probe\\n")',
      'time.sleep(max(0.0, float(os.environ.get("DEVFLOW_PROBE_STUB_DELAY_MS", "2500")) / 1000.0))',
      '__version__ = "1.19.2"',
      'def get_available_providers():',
      '    return ["CPUExecutionProvider"]',
    ].join('\n'),
  );
  fs.writeFileSync(path.join(STUBS, 'numpy.py'), '__version__ = "1.26.4"\n');
  fs.writeFileSync(path.join(STUBS, 'cv2.py'), '__version__ = "4.10.0"\n');
  fs.writeFileSync(path.join(STUBS, 'librosa.py'), '__version__ = "0.10.2.post1"\n');
  fs.writeFileSync(path.join(STUBS, 'PIL.py'), '__version__ = "9.4.0"\n');

  if (!python) return;
  const pythonPath = STUBS + path.delimiter + (process.env.PYTHONPATH || '');
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
      DEVFLOW_HEALTH_PROBE_BUDGET_MS: '400',
      DEVFLOW_LIP_SYNC_MODEL_DIR: MODEL_DIR,
      DEVFLOW_LIP_SYNC_PYTHON: python,
      DEVFLOW_PROBE_MARKER_FILE: MARKER,
      DEVFLOW_PROBE_STUB_DELAY_MS: '2500',
      PYTHONPATH: pythonPath,
    },
    stdio: 'ignore',
  });
  await waitForShell();
});

after(async () => {
  await stopChild(child);
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  fs.rmSync(STUBS, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('startup prewarms lipSyncStatus and health stays bounded while probe runs', { skip, timeout: 60_000 }, async () => {
  // Wait for the background prewarm to start without calling /api/health yet.
  let markerSeen = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    if (fs.existsSync(MARKER) && fs.readFileSync(MARKER, 'utf8').includes('probe')) {
      markerSeen = true;
      break;
    }
    await sleep(100);
  }
  assert.equal(markerSeen, true, 'lipSync Python probe starts during startup prewarm before health is called');

  const started = Date.now();
  const response = await fetch(`${base}/api/health`);
  const elapsedMs = Date.now() - started;
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true, 'health stays ok while lipSync is still probing');
  assert.equal(payload.lipSync.provider, 'wav2lip-onnx');
  assert.equal(payload.lipSync.ready, false);
  assert.equal(payload.lipSync.degraded, true);
  assert.equal(payload.lipSync.models.length, 3);
  assert.match(payload.lipSync.message, /探测|进行中|准备/);
  assert.ok(elapsedMs < 1500, `first health probe must be bounded by budget, took ${elapsedMs}ms`);

  // /api/bootstrap uses the same bounded probes, so a slow lip-sync probe
  // cannot block the first screen either (same pending degraded shape).
  const bootStarted = Date.now();
  const bootRes = await fetch(`${base}/api/bootstrap`);
  const bootElapsed = Date.now() - bootStarted;
  assert.equal(bootRes.status, 200);
  const boot = await bootRes.json();
  assert.ok(bootElapsed < 1500, `first bootstrap probe must be bounded by budget, took ${bootElapsed}ms`);
  assert.equal(boot.health.lipSync.provider, 'wav2lip-onnx');
  assert.equal(boot.health.lipSync.ready, false);
  assert.equal(boot.health.lipSync.degraded, true);
  assert.match(boot.health.lipSync.message, /探测|进行中|准备/);
  // PPT v3 adds metrics/quote/matrix alongside steps/compare.
  assert.equal(boot.health.storyboard.templates.length, 5);
  assert.ok(boot.health.motionEngine);

  // Once the background probe finishes, the cached status reports ready.
  let ready = false;
  let lastPayload = null;
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    await sleep(500);
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    lastPayload = await res.json();
    if (lastPayload.lipSync.ready === true) {
      ready = true;
      break;
    }
  }
  assert.equal(ready, true, `lipSync should become ready after probe: ${JSON.stringify(lastPayload?.lipSync)}`);
  assert.equal(lastPayload.lipSync.degraded, false);
  assert.equal(lastPayload.lipSync.python.ok, true);
  assert.ok(lastPayload.lipSync.models.every((model) => model.ok === true));
  assert.match(lastPayload.lipSync.message, /可用/);
});
