/**
 * T-46: lip-sync cache reuse/invalidation, fake MP4 output, cancellation and
 * cleanup, probe helpers, model parameter restriction and real subprocess
 * timeout/kill contract (M1 review follow-ups).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LipSyncError,
  parseRunnerProgress,
  probeLipSyncFace,
  renderLipSync,
  runRunnerProcess,
} from '../../backend/src/lip-sync.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REQUIRED = ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx'];
const tmpRoots = [];
const envKeys = [
  'DEVFLOW_LIP_SYNC_MODEL_DIR',
  'DEVFLOW_LIP_SYNC_PYTHON',
  'DEVFLOW_LIP_SYNC_TIMEOUT_MS',
  'DEVFLOW_LIP_SYNC_PROVIDER',
  'DEVFLOW_LIP_SYNC_CACHE_DIR',
  'DEVFLOW_LIP_SYNC_FAKE',
  'DEVFLOW_LIP_SYNC_STUB_COUNT_FILE',
];
const savedEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
};

const clearEnv = () => {
  for (const key of envKeys) delete process.env[key];
};

const restoreEnv = () => {
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
};

after(() => {
  restoreEnv();
  for (const dir of tmpRoots) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
});

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const writeModelDir = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (const file of REQUIRED) {
    const content = Buffer.from(`m2-fake-model-${file}`);
    fs.writeFileSync(path.join(dir, file), content);
    lines.push(`${sha256(content)}  ${file}`);
  }
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), `${lines.join('\n')}\n`);
};

const toolsDirForTest = () => process.env.VOICESTAGE_TOOLS ?? path.join(root, '.tools');

const findFfprobe = () => {
  const toolsDir = toolsDirForTest();
  const candidates = [
    process.env.FFPROBE_PATH,
    path.join(toolsDir, 'ffmpeg', 'bin', 'ffprobe.exe'),
    path.join(toolsDir, 'ffmpeg', 'ffprobe.exe'),
    path.join(toolsDir, 'ffmpeg', 'bin', 'ffprobe'),
    'ffprobe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate.includes(path.sep) || candidate.includes('/')) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      const probe = spawnSync(candidate, ['-version'], { windowsHide: true, encoding: 'utf8', timeout: 5000 });
      if (probe.status === 0) return candidate;
    }
  }
  return null;
};

const findFfmpeg = () => {
  const toolsDir = toolsDirForTest();
  const candidates = [
    process.env.FFMPEG_PATH,
    path.join(toolsDir, 'ffmpeg', 'bin', 'ffmpeg.exe'),
    path.join(toolsDir, 'ffmpeg', 'ffmpeg.exe'),
    path.join(toolsDir, 'ffmpeg', 'bin', 'ffmpeg'),
    'ffmpeg',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate.includes(path.sep) || candidate.includes('/')) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      const probe = spawnSync(candidate, ['-version'], { windowsHide: true, encoding: 'utf8', timeout: 5000 });
      if (probe.status === 0) return candidate;
    }
  }
  return null;
};

const probeVideo = (file) => {
  const ffprobe = findFfprobe();
  if (!ffprobe) return null;
  const result = spawnSync(ffprobe, [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=codec_name,width,height,r_frame_rate:format=duration',
    '-of',
    'json',
    file,
  ], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const setupFakeEnv = (mode, rootDir, extra = {}) => {
  clearEnv();
  const modelDir = path.join(rootDir, `models-${mode}-${Math.random().toString(36).slice(2, 7)}`);
  writeModelDir(modelDir);
  const cacheDir = path.join(rootDir, `cache-${mode}-${Math.random().toString(36).slice(2, 7)}`);
  const countFile = path.join(rootDir, `count-${mode}-${Math.random().toString(36).slice(2, 7)}.txt`);
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR = modelDir;
  process.env.DEVFLOW_LIP_SYNC_CACHE_DIR = cacheDir;
  process.env.DEVFLOW_LIP_SYNC_FAKE = mode;
  process.env.DEVFLOW_LIP_SYNC_STUB_COUNT_FILE = countFile;
  for (const [key, value] of Object.entries(extra)) process.env[key] = value;
  return { modelDir, cacheDir, countFile };
};

const countSpawns = (countFile) => {
  try {
    return Number(fs.readFileSync(countFile, 'utf8').trim()) || 0;
  } catch {
    return 0;
  }
};

const listTmpLeftovers = (cacheDir) => {
  if (!fs.existsSync(cacheDir)) return [];
  return fs.readdirSync(cacheDir).filter((name) => name.startsWith('.tmp-'));
};

const makeInput = (rootDir, name, extra = {}) => {
  const imagePath = path.join(rootDir, `avatar-${name}.png`);
  const audioPath = path.join(rootDir, `voice-${name}.wav`);
  fs.writeFileSync(imagePath, Buffer.from(`fake-photo-${name}`));
  fs.writeFileSync(audioPath, Buffer.from(`fake-audio-${name}`));
  return {
    imagePath,
    audioPath,
    outPath: path.join(rootDir, `out-${name}.mp4`),
    workDir: path.join(rootDir, `work-${name}`),
    duration: 2,
    projectId: 'prj_test',
    jobId: 'job_test',
    ...extra,
  };
};

test('fake ok produces a real playable MP4, caches meta and reuses it', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-ok-');
  const env = setupFakeEnv('ok', rootDir);
  const input = makeInput(rootDir, 'ok');

  const first = await renderLipSync(input);
  assert.equal(first.provider, 'wav2lip-onnx');
  assert.equal(first.cached, false);
  assert.equal(first.path, input.outPath);
  assert.match(first.cacheKey, /^[0-9a-f]{64}$/);
  assert.equal(first.info.fps, 25);
  assert.equal(first.info.frames, 50);
  assert.equal(first.info.durationSec, 2);
  assert.equal(countSpawns(env.countFile), 1);

  const output = fs.readFileSync(input.outPath);
  const hasFfmpeg = Boolean(findFfmpeg());
  if (hasFfmpeg) {
    assert.ok(output.length > 100, 'fake output is a real file');
    assert.equal(output.subarray(4, 8).toString('latin1'), 'ftyp', 'fake ok output must be a valid MP4 container');
    const probed = probeVideo(input.outPath);
    if (probed) {
      assert.equal(probed.streams[0].codec_name, 'h264');
      assert.equal(probed.streams[0].width % 2, 0, 'fake MP4 width is even for libx264/yuv420p');
      assert.equal(probed.streams[0].height % 2, 0, 'fake MP4 height is even for libx264/yuv420p');
    }
  } else {
    // CI / hosts without ffmpeg: fake-lipsync writes the deterministic fallback marker.
    assert.match(output.toString('utf8'), /^FAKE-LIPSYNC-MP4 v1 frames=50 key=[0-9a-f]{64}\n$/);
  }

  const entry = path.join(env.cacheDir, first.cacheKey);
  assert.ok(fs.existsSync(path.join(entry, 'result.mp4')));
  const meta = JSON.parse(fs.readFileSync(path.join(entry, 'meta.json'), 'utf8'));
  assert.equal(meta.cacheVersion, 1);
  assert.equal(meta.key, first.cacheKey);
  assert.match(meta.imageSha256, /^[0-9a-f]{64}$/);
  assert.match(meta.audioSha256, /^[0-9a-f]{64}$/);
  assert.equal(Object.keys(meta.modelSha256).sort().join(','), [...REQUIRED].sort().join(','));
  assert.match(meta.runnerVersion, /^[0-9a-f]{64}$/);
  assert.match(meta.paramsVersion, /fps=25,pads=4,face_mode=0,max_side=1280,model=wav2lip\.onnx/);
  assert.equal(meta.params.fps, 25);
  assert.equal(meta.bytes, output.length);
  assert.equal(meta.sha256, sha256(output));
  assert.ok(meta.createdAt);
  assert.deepEqual(listTmpLeftovers(env.cacheDir), []);

  const second = await renderLipSync({ ...input, outPath: path.join(rootDir, 'out-ok-second.mp4') });
  assert.equal(second.cached, true);
  assert.equal(second.cacheKey, first.cacheKey);
  assert.equal(countSpawns(env.countFile), 1, 'cache hit must not invoke generation again');
  assert.ok(fs.existsSync(second.path));
  assert.equal(fs.statSync(second.path).size, output.length);
});

test('cache key invalidates on audio, image and parameter changes', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-invalidate-');
  const env = setupFakeEnv('ok', rootDir);
  const input = makeInput(rootDir, 'inv');

  const first = await renderLipSync(input);
  assert.equal(first.cached, false);
  assert.equal(countSpawns(env.countFile), 1);

  fs.writeFileSync(input.audioPath, Buffer.from('fake-audio-inv-changed'));
  const audioChanged = await renderLipSync({ ...input, outPath: path.join(rootDir, 'out-audio.mp4') });
  assert.equal(audioChanged.cached, false);
  assert.notEqual(audioChanged.cacheKey, first.cacheKey);
  assert.equal(countSpawns(env.countFile), 2);

  fs.writeFileSync(input.imagePath, Buffer.from('fake-photo-inv-changed'));
  const imageChanged = await renderLipSync({ ...input, outPath: path.join(rootDir, 'out-image.mp4') });
  assert.equal(imageChanged.cached, false);
  assert.notEqual(imageChanged.cacheKey, audioChanged.cacheKey);
  assert.equal(countSpawns(env.countFile), 3);

  const paramsChanged = await renderLipSync({
    ...input,
    outPath: path.join(rootDir, 'out-params.mp4'),
    params: { pads: 2 },
  });
  assert.equal(paramsChanged.cached, false);
  assert.notEqual(paramsChanged.cacheKey, imageChanged.cacheKey);
  assert.equal(countSpawns(env.countFile), 4);
});

test('unsupported model parameter is restricted to wav2lip.onnx so cache key matches runner', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-model-');
  const env = setupFakeEnv('ok', rootDir);
  const input = makeInput(rootDir, 'model');
  const first = await renderLipSync({ ...input, params: { model: 'wav2lip.onnx' } });
  const gan = await renderLipSync({ ...input, params: { model: 'wav2lip_gan.onnx' } });
  assert.equal(gan.cacheKey, first.cacheKey, 'only the shipped wav2lip.onnx model is allowed');
  assert.equal(gan.cached, true);
  const meta = JSON.parse(fs.readFileSync(path.join(env.cacheDir, first.cacheKey, 'meta.json'), 'utf8'));
  assert.equal(meta.params.model, 'wav2lip.onnx');
});

test('damaged cache entries are rebuilt instead of reused', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-damaged-');
  const env = setupFakeEnv('ok', rootDir);
  const input = makeInput(rootDir, 'damaged');

  const first = await renderLipSync(input);
  const entry = path.join(env.cacheDir, first.cacheKey);
  const resultFile = path.join(entry, 'result.mp4');
  fs.writeFileSync(resultFile, Buffer.from('corrupted-cache-bytes'));
  const rebuilt = await renderLipSync({ ...input, outPath: path.join(rootDir, 'out-rebuilt.mp4') });
  assert.equal(rebuilt.cached, false);
  assert.equal(rebuilt.cacheKey, first.cacheKey);
  assert.equal(countSpawns(env.countFile), 2);
  if (findFfmpeg()) {
    assert.equal(fs.readFileSync(rebuilt.path).subarray(4, 8).toString('latin1'), 'ftyp');
  } else {
    assert.match(fs.readFileSync(rebuilt.path, 'utf8'), /^FAKE-LIPSYNC-MP4 v1 frames=50 key=[0-9a-f]{64}\n$/);
  }

  // corrupt meta.json too -> rebuild again
  fs.writeFileSync(path.join(entry, 'meta.json'), '{not valid json');
  const rebuiltAgain = await renderLipSync({ ...input, outPath: path.join(rootDir, 'out-rebuilt2.mp4') });
  assert.equal(rebuiltAgain.cached, false);
  assert.equal(countSpawns(env.countFile), 3);
});

test('concurrent renders for the same key coalesce to a single generation', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-concurrent-');
  const env = setupFakeEnv('ok', rootDir);
  const input = makeInput(rootDir, 'concurrent');
  const [a, b] = await Promise.all([
    renderLipSync({ ...input, outPath: path.join(rootDir, 'out-concurrent-a.mp4') }),
    renderLipSync({ ...input, outPath: path.join(rootDir, 'out-concurrent-b.mp4') }),
  ]);
  assert.equal(a.cacheKey, b.cacheKey);
  assert.equal(countSpawns(env.countFile), 1, 'same-key concurrent renders share one generation');
  assert.ok(fs.existsSync(a.path) && fs.existsSync(b.path));
  assert.ok([a.cached, b.cached].includes(false));
});

test('cache hit does not probe Python on a cached result', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-nopython-');
  const env = setupFakeEnv('ok', rootDir);
  const input = makeInput(rootDir, 'cached');
  const first = await renderLipSync(input);
  assert.equal(first.cached, false);

  // Reproduce a cache hit in non-fake mode with an injected Python probe that
  // must never be consulted before checking the on-disk cache.
  delete process.env.DEVFLOW_LIP_SYNC_FAKE;
  let probes = 0;
  const hit = await renderLipSync(
    { ...input, outPath: path.join(rootDir, 'out-cached-nopython.mp4') },
    {
      probePython: async () => {
        probes += 1;
        return { ok: false, path: 'should-not-run' };
      },
    },
  );
  assert.equal(hit.cached, true);
  assert.equal(hit.cacheKey, first.cacheKey);
  assert.equal(probes, 0, 'python probe must run only after cache miss');
  assert.equal(countSpawns(env.countFile), 1);
});

test('failure modes map to LipSyncError codes, stay fast and clean .tmp-* dirs', async () => {
  const expected = {
    fail: 'runner_failed',
    no_face: 'no_face',
    timeout: 'timeout',
    bad_output: 'invalid_output',
  };
  for (const [mode, code] of Object.entries(expected)) {
    clearEnv();
    const rootDir = makeTmp(`lipsync-cache-${mode}-`);
    const env = setupFakeEnv(mode, rootDir, mode === 'timeout' ? { DEVFLOW_LIP_SYNC_TIMEOUT_MS: '200' } : {});
    const input = makeInput(rootDir, mode);
    const started = Date.now();
    await assert.rejects(
      () => renderLipSync(input),
      (error) => error instanceof LipSyncError && error.code === code,
      `fake ${mode} should map to ${code}`,
    );
    if (mode === 'timeout') {
      assert.ok(Date.now() - started < 5000, 'fake timeout is bounded and fast');
    }
    assert.equal(countSpawns(env.countFile), 1);
    assert.deepEqual(listTmpLeftovers(env.cacheDir), [], `${mode} leaves no .tmp-* staging dir`);
    assert.equal(fs.existsSync(input.outPath), false);
  }
});

test('missing models refuse to render with model_missing and zero generation count', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-modelmissing-');
  const env = setupFakeEnv('ok', rootDir);
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR = path.join(rootDir, 'empty-models');
  const input = makeInput(rootDir, 'missing');
  await assert.rejects(
    () => renderLipSync(input),
    (error) => error instanceof LipSyncError && error.code === 'model_missing',
  );
  assert.equal(countSpawns(env.countFile), 0);
  assert.deepEqual(listTmpLeftovers(env.cacheDir), []);
});

test('pre-aborted signal rejects with canceled and writes nothing', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-aborted-');
  const env = setupFakeEnv('ok', rootDir);
  const input = makeInput(rootDir, 'aborted');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => renderLipSync({ ...input, signal: controller.signal }),
    (error) => error instanceof LipSyncError && error.code === 'canceled',
  );
  assert.equal(countSpawns(env.countFile), 0);
  assert.deepEqual(listTmpLeftovers(env.cacheDir), []);
  assert.equal(fs.existsSync(input.outPath), false);
});

test('aborting during an in-flight fake timeout removes staging dirs', async () => {
  clearEnv();
  const rootDir = makeTmp('lipsync-cache-abort-flight-');
  const env = setupFakeEnv('timeout', rootDir, { DEVFLOW_LIP_SYNC_TIMEOUT_MS: '2000' });
  const input = makeInput(rootDir, 'abort-flight');
  const controller = new AbortController();
  const pending = renderLipSync({ ...input, signal: controller.signal });
  void pending.catch(() => {});
  // Wait until the fake generation has actually started (model validation and
  // cache-key hashing time varies under parallel test load) before aborting.
  let startedSpawns = 0;
  for (let attempt = 0; attempt < 400; attempt++) {
    startedSpawns = countSpawns(env.countFile);
    if (startedSpawns > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(startedSpawns, 1, 'fake timeout generation should have started before abort');
  controller.abort();
  await assert.rejects(
    () => pending,
    (error) => error instanceof LipSyncError && error.code === 'canceled',
  );
  assert.deepEqual(listTmpLeftovers(env.cacheDir), []);
  assert.equal(fs.existsSync(input.outPath), false);
  assert.equal(countSpawns(env.countFile), 1);
});

test('parseRunnerProgress forwards only documented progress lines', () => {
  assert.equal(parseRunnerProgress('progress 口型推理 3/47'), '口型推理 3/47');
  assert.equal(parseRunnerProgress('  progress 人脸预检  '), '人脸预检');
  assert.equal(parseRunnerProgress('[wav2lip] inference 3'), null);
  assert.equal(parseRunnerProgress('progress '), null);
  assert.equal(parseRunnerProgress(''), null);
});

test('probeLipSyncFace reports model_missing, python_missing and parses probe JSON', async () => {
  const rootDir = makeTmp('lipsync-probe-');
  const image = path.join(rootDir, 'face.png');
  fs.writeFileSync(image, Buffer.from('image'));

  const missing = await probeLipSyncFace(image, {
    modelDir: path.join(rootDir, 'empty'),
    probePython: async () => ({ ok: true, path: 'python3' }),
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'model_missing');

  const modelDir = path.join(rootDir, 'models');
  writeModelDir(modelDir);
  const noPython = await probeLipSyncFace(image, {
    modelDir,
    probePython: async () => ({ ok: false, path: '' }),
  });
  assert.equal(noPython.ok, false);
  assert.equal(noPython.reason, 'python_missing');

  const ok = await probeLipSyncFace(image, {
    modelDir,
    probePython: async () => ({ ok: true, path: 'python3' }),
    runProbe: async () => ({
      code: 0,
      stdout: 'some log\n{"ok": true, "faces": 1, "score": 0.83, "eyeAngleDeg": 0.4, "mouthSpanPx": 120, "bbox": [1, 2, 3, 4]}\n',
      stderr: '',
    }),
  });
  assert.deepEqual(ok, {
    ok: true,
    faces: 1,
    score: 0.83,
    eyeAngleDeg: 0.4,
    mouthSpanPx: 120,
    bbox: [1, 2, 3, 4],
    reason: undefined,
  });

  const rejected = await probeLipSyncFace(image, {
    modelDir,
    probePython: async () => ({ ok: true, path: 'python3' }),
    runProbe: async () => ({ code: 4, stdout: '{"ok": false, "faces": 0, "reason": "no_face"}\n', stderr: 'REASON=no_face' }),
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.faces, 0);
  assert.equal(rejected.reason, 'no_face');

  const garbage = await probeLipSyncFace(image, {
    modelDir,
    probePython: async () => ({ ok: true, path: 'python3' }),
    runProbe: async () => ({ code: 5, stdout: 'not json', stderr: 'boom' }),
  });
  assert.equal(garbage.ok, false);
  assert.equal(garbage.reason, 'runner_failed');
});

test('runRunnerProcess kills a real child on timeout and forwards progress', { timeout: 20_000 }, async () => {
  const progress = [];
  const result = await runRunnerProcess({
    command: process.execPath,
    args: ['-e', "console.error('progress 口型推理 1/2'); setInterval(() => {}, 1000);"],
    timeoutMs: 1000,
    killGraceMs: 300,
    onProgress: (message) => progress.push(message),
  });
  assert.equal(result.timedOut, true);
  assert.ok(result.elapsedMs >= 200 && result.elapsedMs < 8000, `elapsed=${result.elapsedMs}`);
  assert.equal(result.canceled, false);
  assert.deepEqual(progress, ['口型推理 1/2']);
});

test('runRunnerProcess aborts an active child when the signal fires', { timeout: 20_000 }, async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 120);
  const started = Date.now();
  const result = await runRunnerProcess({
    command: process.execPath,
    args: ['-e', 'setInterval(() => {}, 1000);'],
    timeoutMs: 10_000,
    killGraceMs: 200,
    signal: controller.signal,
  });
  assert.equal(result.canceled, true);
  assert.equal(result.timedOut, false);
  assert.ok(Date.now() - started < 5000, 'abort terminates child promptly');
});

test('runRunnerProcess escalates SIGTERM to SIGKILL after the grace period', { skip: process.platform === 'win32' ? 'POSIX signal semantics' : false, timeout: 20_000 }, async () => {
  const result = await runRunnerProcess({
    command: process.execPath,
    args: ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);"],
    timeoutMs: 150,
    killGraceMs: 1200,
  });
  assert.equal(result.timedOut, true);
  assert.ok(result.elapsedMs >= 1200, `expected SIGKILL after grace, elapsed=${result.elapsedMs}`);
  assert.ok(result.elapsedMs < 8000, `child must not outlive SIGKILL, elapsed=${result.elapsedMs}`);
});
