/**
 * T-45: lip-sync provider status, weight manifest verification, cache key and
 * timeout policy. All fixtures are tiny temp files; real Wav2Lip weights are
 * never committed or required for these tests.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  LipSyncError,
  buildLipSyncCacheKey,
  lipSyncModelDir,
  lipSyncStatus,
  lipSyncTimeoutMs,
  renderLipSync,
} from '../../backend/src/lip-sync.ts';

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

const restoreEnv = () => {
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
};

const clearLipSyncEnv = () => {
  for (const key of envKeys) delete process.env[key];
};

after(() => {
  restoreEnv();
  for (const dir of tmpRoots) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const writeModelDir = (dir, { manifest = true, mutate = null } = {}) => {
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (const file of REQUIRED) {
    const content = Buffer.from(`fake-model-${file}-v1`);
    fs.writeFileSync(path.join(dir, file), content);
    lines.push(`${sha256(content)}  ${file}`);
  }
  if (mutate) {
    const target = path.join(dir, mutate.file);
    fs.writeFileSync(target, Buffer.concat([fs.readFileSync(target), Buffer.from(`-${mutate.suffix}`)]));
  }
  if (manifest) fs.writeFileSync(path.join(dir, 'SHA256SUMS'), `${lines.join('\n')}\n`);
  return lines;
};

test('empty model dir reports degraded lipSync without throwing', async () => {
  const dir = makeTmp('lipsync-status-empty-');
  const status = await lipSyncStatus({
    force: true,
    deps: { modelDir: dir, probePython: async () => ({ ok: true, path: 'python3' }) },
  });
  assert.equal(status.provider, 'wav2lip-onnx');
  assert.equal(status.ready, false);
  assert.equal(status.degraded, true);
  assert.equal(status.timeoutMs, 1_200_000);
  assert.equal(status.modelDir, dir);
  assert.equal(status.python.ok, true);
  assert.equal(status.python.path, 'python3');
  assert.deepEqual(status.models.map((model) => model.file), REQUIRED);
  assert.ok(status.models.every((model) => model.ok === false && model.bytes === 0));
  assert.match(status.message, /权重|缺失/);
});

test('valid model files with matching SHA256SUMS report ready', async () => {
  const dir = makeTmp('lipsync-status-valid-');
  writeModelDir(dir);
  const status = await lipSyncStatus({
    force: true,
    deps: { modelDir: dir, probePython: async () => ({ ok: true, path: 'python3' }) },
  });
  assert.equal(status.ready, true);
  assert.equal(status.degraded, false);
  assert.ok(status.models.every((model) => model.ok && model.bytes > 0 && /^[0-9a-f]{64}$/.test(model.sha256)));
  assert.match(status.message, /可用/);
});

test('SHA256SUMS mismatch marks not ready with checksum reason', async () => {
  const dir = makeTmp('lipsync-status-mismatch-');
  writeModelDir(dir, { mutate: { file: 'wav2lip.onnx', suffix: 'tampered' } });
  const status = await lipSyncStatus({
    force: true,
    deps: { modelDir: dir, probePython: async () => ({ ok: true, path: 'python3' }) },
  });
  assert.equal(status.ready, false);
  assert.equal(status.degraded, true);
  const model = status.models.find((item) => item.file === 'wav2lip.onnx');
  assert.equal(model.ok, false);
  assert.match(model.message, /校验|不匹配/);
  assert.match(status.message, /校验|不匹配/);
});

test('missing SHA256SUMS is reported as not ready', async () => {
  const dir = makeTmp('lipsync-status-no-sums-');
  writeModelDir(dir, { manifest: false });
  const status = await lipSyncStatus({
    force: true,
    deps: { modelDir: dir, probePython: async () => ({ ok: true, path: 'python3' }) },
  });
  assert.equal(status.ready, false);
  assert.equal(status.degraded, true);
  assert.ok(status.models.every((model) => model.ok === false));
  assert.match(status.message, /SHA256SUMS|校验/);
});

test('cache key changes with image, audio, model hash and params', async () => {
  const root = makeTmp('lipsync-key-');
  const modelDir = path.join(root, 'models');
  writeModelDir(modelDir);
  const imagePath = path.join(root, 'avatar.png');
  const audioPath = path.join(root, 'voice.wav');
  fs.writeFileSync(imagePath, Buffer.from('image-v1'));
  fs.writeFileSync(audioPath, Buffer.from('audio-v1'));
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR = modelDir;

  const input = { imagePath, audioPath, params: { fps: 25, pads: 4, faceMode: 0, maxSide: 1280, model: 'wav2lip.onnx' } };
  const key1 = await buildLipSyncCacheKey(input);
  const key1Again = await buildLipSyncCacheKey(input);
  assert.match(key1, /^[0-9a-f]{64}$/);
  assert.equal(key1, key1Again, 'same input produces a stable key');

  fs.writeFileSync(imagePath, Buffer.from('image-v2-changed'));
  const keyImage = await buildLipSyncCacheKey(input);
  assert.notEqual(keyImage, key1, 'image change invalidates key');

  fs.writeFileSync(imagePath, Buffer.from('image-v1'));
  fs.writeFileSync(audioPath, Buffer.from('audio-v2-changed'));
  const keyAudio = await buildLipSyncCacheKey(input);
  assert.notEqual(keyAudio, key1, 'audio change invalidates key');

  fs.writeFileSync(audioPath, Buffer.from('audio-v1'));
  writeModelDir(modelDir);
  for (const file of REQUIRED) {
    const target = path.join(modelDir, file);
    fs.writeFileSync(target, Buffer.concat([fs.readFileSync(target), Buffer.from('-model-v2')]));
  }
  const lines = REQUIRED.map((file) => `${sha256(fs.readFileSync(path.join(modelDir, file)))}  ${file}`);
  fs.writeFileSync(path.join(modelDir, 'SHA256SUMS'), `${lines.join('\n')}\n`);
  const keyModel = await buildLipSyncCacheKey(input);
  assert.notEqual(keyModel, key1, 'model manifest/file hash change invalidates key');

  const keyParams = await buildLipSyncCacheKey({ ...input, params: { ...input.params, pads: 0 } });
  assert.notEqual(keyParams, keyModel, 'params change invalidates key');
  const keyFps = await buildLipSyncCacheKey({ ...input, params: { ...input.params, fps: 30 } });
  assert.notEqual(keyFps, keyModel, 'fps change invalidates key');
});

test('cache key refuses tampered model files', async () => {
  const root = makeTmp('lipsync-key-bad-');
  const modelDir = path.join(root, 'models');
  writeModelDir(modelDir, { mutate: { file: 'recognition.onnx', suffix: 'tampered' } });
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR = modelDir;
  const imagePath = path.join(root, 'avatar.png');
  const audioPath = path.join(root, 'voice.wav');
  fs.writeFileSync(imagePath, Buffer.from('image'));
  fs.writeFileSync(audioPath, Buffer.from('audio'));
  await assert.rejects(
    () => buildLipSyncCacheKey({ imagePath, audioPath }),
    (error) => error instanceof LipSyncError && error.code === 'checksum_mismatch',
  );
});

test('timeout env override is clamped', () => {
  clearLipSyncEnv();
  assert.equal(lipSyncTimeoutMs(), 1_200_000);
  process.env.DEVFLOW_LIP_SYNC_TIMEOUT_MS = '200';
  assert.equal(lipSyncTimeoutMs(), 200);
  process.env.DEVFLOW_LIP_SYNC_TIMEOUT_MS = '50';
  assert.equal(lipSyncTimeoutMs(), 100);
  process.env.DEVFLOW_LIP_SYNC_TIMEOUT_MS = '99999999';
  assert.equal(lipSyncTimeoutMs(), 3_600_000);
  process.env.DEVFLOW_LIP_SYNC_TIMEOUT_MS = '0';
  assert.equal(lipSyncTimeoutMs(), 1_200_000);
  process.env.DEVFLOW_LIP_SYNC_TIMEOUT_MS = 'NaN';
  assert.equal(lipSyncTimeoutMs(), 1_200_000);
  process.env.DEVFLOW_LIP_SYNC_TIMEOUT_MS = 'abc';
  assert.equal(lipSyncTimeoutMs(), 1_200_000);
});

test('model dir env override and provider none', async () => {
  clearLipSyncEnv();
  const dir = makeTmp('lipsync-env-');
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR = dir;
  assert.equal(lipSyncModelDir(), dir);
  process.env.DEVFLOW_LIP_SYNC_PROVIDER = 'none';
  writeModelDir(dir);
  const status = await lipSyncStatus({
    force: true,
    deps: { modelDir: dir, probePython: async () => ({ ok: true, path: 'python3' }) },
  });
  assert.equal(status.provider, 'none');
  assert.equal(status.ready, false);
  assert.equal(status.degraded, true);
});

const setupFake = (mode, imagePath, audioPath) => {
  clearLipSyncEnv();
  const root = path.dirname(imagePath);
  const modelDir = path.join(root, `models-${mode}`);
  writeModelDir(modelDir);
  const cacheDir = path.join(root, `cache-${mode}`);
  const countFile = path.join(root, `count-${mode}.txt`);
  const outPath = path.join(root, `out-${mode}.mp4`);
  const workDir = path.join(root, `work-${mode}`);
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR = modelDir;
  process.env.DEVFLOW_LIP_SYNC_CACHE_DIR = cacheDir;
  process.env.DEVFLOW_LIP_SYNC_STUB_COUNT_FILE = countFile;
  if (mode !== 'ok') process.env.DEVFLOW_LIP_SYNC_FAKE = mode;
  else process.env.DEVFLOW_LIP_SYNC_FAKE = 'ok';
  return { modelDir, cacheDir, countFile, outPath, workDir };
};

const countSpawns = (countFile) => {
  try {
    return Number(fs.readFileSync(countFile, 'utf8').trim()) || 0;
  } catch {
    return 0;
  }
};

test('fake ok render writes cache, copies output and hits cache on repeat', async () => {
  clearLipSyncEnv();
  const root = makeTmp('lipsync-fake-ok-');
  const imagePath = path.join(root, 'avatar.png');
  const audioPath = path.join(root, 'voice.wav');
  fs.writeFileSync(imagePath, Buffer.from('fake-photo'));
  fs.writeFileSync(audioPath, Buffer.from('fake-audio'));
  const env = setupFake('ok', imagePath, audioPath);

  const input = {
    imagePath,
    audioPath,
    outPath: env.outPath,
    workDir: env.workDir,
    duration: 2,
    projectId: 'prj_test',
    jobId: 'job_test',
  };
  const first = await renderLipSync(input);
  assert.equal(first.provider, 'wav2lip-onnx');
  assert.equal(first.cached, false);
  assert.equal(first.path, env.outPath);
  assert.match(first.cacheKey, /^[0-9a-f]{64}$/);
  assert.equal(first.info.fps, 25);
  assert.equal(first.info.frames, 50);
  assert.ok(fs.existsSync(env.outPath) && fs.statSync(env.outPath).size > 0);
  const entry = path.join(env.cacheDir, first.cacheKey);
  assert.ok(fs.existsSync(path.join(entry, 'result.mp4')));
  const meta = JSON.parse(fs.readFileSync(path.join(entry, 'meta.json'), 'utf8'));
  assert.equal(meta.key, first.cacheKey);
  assert.equal(meta.cacheVersion, 1);
  assert.equal(meta.params.fps, 25);
  assert.equal(meta.params.pads, 4);
  assert.equal(countSpawns(env.countFile), 1);

  const second = await renderLipSync({ ...input, outPath: path.join(root, 'out-second.mp4') });
  assert.equal(second.cached, true);
  assert.equal(second.cacheKey, first.cacheKey);
  assert.ok(fs.existsSync(second.path));
  assert.equal(countSpawns(env.countFile), 1, 'cache hit does not invoke runner again');

  fs.writeFileSync(audioPath, Buffer.from('fake-audio-changed'));
  const third = await renderLipSync({ ...input, outPath: path.join(root, 'out-third.mp4') });
  assert.equal(third.cached, false);
  assert.notEqual(third.cacheKey, first.cacheKey);
  assert.equal(countSpawns(env.countFile), 2);
});

test('fake failure modes map to LipSyncError codes and clean temp dirs', async () => {
  const expected = {
    fail: 'runner_failed',
    no_face: 'no_face',
    timeout: 'timeout',
    bad_output: 'invalid_output',
  };
  for (const [mode, code] of Object.entries(expected)) {
    const root = makeTmp(`lipsync-fake-${mode}-`);
    const imagePath = path.join(root, 'avatar.png');
    const audioPath = path.join(root, 'voice.wav');
    fs.writeFileSync(imagePath, Buffer.from('fake-photo'));
    fs.writeFileSync(audioPath, Buffer.from('fake-audio'));
    const env = setupFake(mode, imagePath, audioPath);
    await assert.rejects(
      () => renderLipSync({
        imagePath,
        audioPath,
        outPath: env.outPath,
        workDir: env.workDir,
        duration: 1,
        projectId: 'prj_test',
        jobId: 'job_test',
      }),
      (error) => error instanceof LipSyncError && error.code === code,
      `fake ${mode} should map to ${code}`,
    );
    const leftovers = fs.existsSync(env.cacheDir)
      ? fs.readdirSync(env.cacheDir).filter((name) => name.startsWith('.tmp-'))
      : [];
    assert.deepEqual(leftovers, [], `${mode} leaves no .tmp-* staging directory`);
  }
});

test('fake mode still refuses missing models without spawning', async () => {
  clearLipSyncEnv();
  const root = makeTmp('lipsync-fake-missing-');
  const imagePath = path.join(root, 'avatar.png');
  const audioPath = path.join(root, 'voice.wav');
  fs.writeFileSync(imagePath, Buffer.from('fake-photo'));
  fs.writeFileSync(audioPath, Buffer.from('fake-audio'));
  process.env.DEVFLOW_LIP_SYNC_FAKE = 'ok';
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR = path.join(root, 'empty-models');
  process.env.DEVFLOW_LIP_SYNC_CACHE_DIR = path.join(root, 'cache');
  const countFile = path.join(root, 'count.txt');
  process.env.DEVFLOW_LIP_SYNC_STUB_COUNT_FILE = countFile;
  await assert.rejects(
    () => renderLipSync({
      imagePath,
      audioPath,
      outPath: path.join(root, 'out.mp4'),
      workDir: path.join(root, 'work'),
      duration: 1,
      projectId: 'prj_test',
      jobId: 'job_test',
    }),
    (error) => error instanceof LipSyncError && error.code === 'model_missing',
  );
  assert.equal(countSpawns(countFile), 0);
});

test('provider none rejects render with disabled', async () => {
  clearLipSyncEnv();
  const root = makeTmp('lipsync-disabled-');
  const imagePath = path.join(root, 'avatar.png');
  const audioPath = path.join(root, 'voice.wav');
  fs.writeFileSync(imagePath, Buffer.from('fake-photo'));
  fs.writeFileSync(audioPath, Buffer.from('fake-audio'));
  process.env.DEVFLOW_LIP_SYNC_PROVIDER = 'none';
  await assert.rejects(
    () => renderLipSync({
      imagePath,
      audioPath,
      outPath: path.join(root, 'out.mp4'),
      workDir: path.join(root, 'work'),
      duration: 1,
      projectId: 'prj_test',
      jobId: 'job_test',
    }),
    (error) => error instanceof LipSyncError && error.code === 'disabled',
  );
});
