/**
 * T-46 integration: uploaded-photo lip-sync pipeline wiring.
 * Covers: off never spawns/never adds lip-sync timing; auto with missing
 * weights skips without spawning; on with missing weights warns and falls
 * back; fake failure modes (fail / no_face / bad_output / timeout) warn and
 * still produce a playable video; cache hits reuse the generated clip;
 * changing inputs invalidates; user text/API keys never appear in job logs;
 * and the rendered base video really comes from the lip-sync output.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MAIN_PORT = Number(process.env.IT_LIPSYNC_FALLBACK_PORT || 8905);
const SCENARIO_PORTS = [8910, 8911, 8912, 8913];
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-lipsync-fallback-it-'));
const REQUIRED = ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx'];
const SECRET = 'sk-m2-pipeline-secret-987654';
const SHOT_TEXT = '口型同步缓存测试第一段。';
const SHOT_TEXT_2 = '口型同步缓存二次渲染测试。';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const findBinary = (name) => {
  const envKey = name === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH';
  const candidates = [
    process.env[envKey],
    path.join(root, '.tools', 'ffmpeg', 'bin', `${name}.exe`),
    path.join(root, '.tools', 'ffmpeg', `${name}.exe`),
    path.join(root, '.tools', 'ffmpeg', 'bin', name),
    name,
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

const FFMPEG = findBinary('ffmpeg');
const FFPROBE = findBinary('ffprobe');

const writeModels = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (const file of REQUIRED) {
    const content = Buffer.from(`fallback-model-${file}-${Math.random().toString(36).slice(2, 6)}`);
    fs.writeFileSync(path.join(dir, file), content);
    lines.push(`${sha256(content)}  ${file}`);
  }
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), `${lines.join('\n')}\n`);
};

const ensureBackground = (file, color) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const result = spawnSync(FFMPEG, [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=${color}:s=1080x1920`,
    '-frames:v',
    '1',
    file,
  ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
};

const prepareData = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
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
  fs.mkdirSync(path.join(dir, 'media', 'projects'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'avatars', 'placeholder.png'), '');
  fs.writeFileSync(path.join(dir, 'media', 'bgm', 'placeholder.wav'), '');
  const repoBackgrounds = path.join(root, 'data', 'media', 'backgrounds');
  const targetBackgrounds = path.join(dir, 'media', 'backgrounds');
  if (fs.existsSync(repoBackgrounds)) {
    fs.cpSync(repoBackgrounds, targetBackgrounds, { recursive: true });
  }
  for (const [style, color] of [['impact', '0x14161a'], ['cinema', '0x101827'], ['paper', '0xece5d8'], ['neon', '0x160f2a']]) {
    const target = path.join(targetBackgrounds, `bg-${style}.png`);
    if (!fs.existsSync(target)) ensureBackground(target, color);
  }
};

const makeAvatarImage = (file) => {
  const result = spawnSync(FFMPEG, [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x2244cc:s=720x960',
    '-frames:v',
    '1',
    file,
  ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
};

const uploadAvatar = async (baseUrl, imageFile) => {
  const boundary = '----devflow-m2-avatar-boundary';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n测试照片\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\n口播\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="avatar.png"\r\nContent-Type: image/png\r\n\r\n`),
    fs.readFileSync(imageFile),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const response = await fetch(`${baseUrl}/api/avatars`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: payload,
  });
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  assert.equal(response.status, 201, `avatar upload failed: ${text}`);
  return data.avatar;
};

const call = async (baseUrl, method, url, body) => {
  const response = await fetch(baseUrl + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data };
};

const waitForServer = async (baseUrl) => {
  for (let attempt = 0; attempt < 240; attempt++) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.status > 0) return;
    } catch {
      /* wait */
    }
    await sleep(250);
  }
  throw new Error(`server did not respond on ${baseUrl}`);
};

const startServer = async ({ port, dataDir, env = {} }) => {
  const child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      VOICESTAGE_DATA: dataDir,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_TTS_SIMULATE_EDGE_FAILURE: '1',
      ...env,
    },
    stdio: 'ignore',
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServer(baseUrl);
  return { child, baseUrl };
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

const FAST_SETTINGS = {
  render: { resolution: '720p', illustrations: false, illustrationMotion: false, gapSec: 0.2 },
  digitalHuman: { provider: 'local' },
  tts: { fallback: true },
};

const setUpUploadedProject = async (baseUrl, dataDir, text = SHOT_TEXT) => {
  const settings = await call(baseUrl, 'PUT', '/api/settings', FAST_SETTINGS);
  assert.equal(settings.status, 200, JSON.stringify(settings.data));
  const avatarFile = path.join(dataDir, 'upload-avatar.png');
  makeAvatarImage(avatarFile);
  const avatar = await uploadAvatar(baseUrl, avatarFile);
  const created = await call(baseUrl, 'POST', '/api/projects', {
    topic: '口型同步管线测试',
    title: '口型同步管线测试',
    platform: '抖音',
    duration: 15,
    avatarId: avatar.id,
    voiceId: 'vo_xiaoxiao',
    outroEnabled: false,
    bgm: 'none',
    script: {
      title: '口型同步管线测试',
      tone: '干货',
      persona: '主理人',
      hook: text,
      shots: [{ id: 'shot_lipsync_1', purpose: '钩子', text, visual: '测试', seconds: 2 }],
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  return { projectId: created.data.project.id, avatarId: avatar.id };
};

const renderAndWait = async (baseUrl, projectId, timeoutMs = 120_000) => {
  const queued = await call(baseUrl, 'POST', `/api/projects/${projectId}/render`);
  assert.equal(queued.status, 202, JSON.stringify(queued.data));
  const jobId = queued.data.job.id;
  const deadline = Date.now() + timeoutMs;
  let job = null;
  while (Date.now() < deadline) {
    const fetched = await call(baseUrl, 'GET', `/api/jobs/${jobId}`);
    job = fetched.data.job;
    if (job && ['done', 'failed', 'canceled', 'interrupted'].includes(job.status)) return job;
    await sleep(500);
  }
  throw new Error(`render job ${jobId} timed out`);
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

const probeVideo = (file) => {
  const result = spawnSync(FFPROBE, [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=codec_name,width,height,r_frame_rate:format=duration',
    '-of',
    'json',
    file,
  ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const averageRgb = (video, atSec) => {
  const result = spawnSync(FFMPEG, [
    '-v',
    'error',
    '-ss',
    String(atSec),
    '-i',
    video,
    '-frames:v',
    '1',
    '-vf',
    'scale=16:16',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    '-',
  ], { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
  assert.equal(result.status, 0, String(result.stderr));
  const data = result.stdout;
  assert.equal(data.length, 16 * 16 * 3, 'expected one 16x16 RGB frame');
  let r = 0;
  let g = 0;
  let b = 0;
  for (let index = 0; index < data.length; index += 3) {
    r += data[index];
    g += data[index + 1];
    b += data[index + 2];
  }
  const pixels = 16 * 16;
  return { r: r / pixels, g: g / pixels, b: b / pixels };
};

const assertPlayable = (dataDir, projectId) => {
  const video = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
  assert.ok(fs.existsSync(video), 'video.mp4 exists');
  assert.ok(fs.statSync(video).size > 1000, 'video.mp4 is not empty');
  const probe = probeVideo(video);
  const duration = Number(probe.format?.duration);
  assert.ok(Number.isFinite(duration) && duration > 1, `video duration must be >1s, got ${duration}`);
  return { video, duration };
};

const messagesOf = (job) => job.logs.map((line) => line.message);
const warnMessagesOf = (job) => job.logs.filter((line) => line.level === 'warn').map((line) => line.message);
const timingLineOf = (job) => messagesOf(job).find((message) => message.startsWith('耗时分解：')) || '';
const renderedWithOf = async (baseUrl, projectId) => {
  const detail = await call(baseUrl, 'GET', `/api/projects/${projectId}`);
  return detail.data.project.media?.renderedWith || '';
};
const assertNoLeak = (job, shotText) => {
  const serialized = JSON.stringify(job.logs);
  assert.ok(!serialized.includes(shotText), 'job logs must not leak user script text');
  assert.ok(!serialized.includes(SECRET), 'job logs must not leak API keys');
};

const mainData = path.join(TMP_ROOT, 'main');
const mainModels = path.join(mainData, 'models', 'wav2lip-onnx-hq');
const mainCache = path.join(mainData, 'lipsync-cache');
const mainCount = path.join(mainData, 'lipsync-count.txt');
let mainServer;
let mainProjectId;

before(async () => {
  prepareData(mainData);
  writeModels(mainModels);
  mainServer = await startServer({
    port: MAIN_PORT,
    dataDir: mainData,
    env: {
      DEVFLOW_PROBE_TTL_MS: '0',
      DEVFLOW_LIP_SYNC_FAKE: 'ok',
      DEVFLOW_LIP_SYNC_MODEL_DIR: mainModels,
      DEVFLOW_LIP_SYNC_CACHE_DIR: mainCache,
      DEVFLOW_LIP_SYNC_STUB_COUNT_FILE: mainCount,
    },
  });
  const setup = await setUpUploadedProject(mainServer.baseUrl, mainData);
  mainProjectId = setup.projectId;
});

after(async () => {
  await stopChild(mainServer?.child);
  fs.rmSync(TMP_ROOT, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('lipSync off skips without spawning or timing and still renders a playable static video', { timeout: 120_000 }, async () => {
  const saved = await call(mainServer.baseUrl, 'PUT', '/api/settings', { render: { lipSync: 'off' } });
  assert.equal(saved.status, 200);
  const job = await renderAndWait(mainServer.baseUrl, mainProjectId);
  assert.equal(job.status, 'done', job.error || '');
  assert.equal(countSpawns(mainCount), 0, 'off must not spawn/increment the lip-sync stub even with ready weights');
  const warnings = warnMessagesOf(job);
  assert.ok(warnings.some((message) => /口型同步已关闭/.test(message)), `expected off warn, got ${JSON.stringify(warnings)}`);
  const timing = timingLineOf(job);
  assert.ok(timing.startsWith('耗时分解：'));
  assert.ok(!timing.includes('口型同步'), `off timing must not include lipSync: ${timing}`);
  const renderedWith = await renderedWithOf(mainServer.baseUrl, mainProjectId);
  assert.ok(!/Wav2Lip/.test(renderedWith), `off renderedWith must not mention Wav2Lip: ${renderedWith}`);
  assertPlayable(mainData, mainProjectId);
  assertNoLeak(job, SHOT_TEXT);
});

const clearModels = () => {
  for (const file of [...REQUIRED, 'SHA256SUMS']) {
    fs.rmSync(path.join(mainModels, file), { force: true });
  }
};

test('lipSync auto with missing weights skips without spawning', { timeout: 120_000 }, async () => {
  clearModels();
  await call(mainServer.baseUrl, 'PUT', '/api/settings', { render: { lipSync: 'auto' } });
  const job = await renderAndWait(mainServer.baseUrl, mainProjectId);
  assert.equal(job.status, 'done', job.error || '');
  assert.equal(countSpawns(mainCount), 0, 'auto + not-ready must not spawn');
  const messages = messagesOf(job);
  assert.ok(messages.some((message) => /口型同步未就绪/.test(message)), 'skip reason is logged');
  const timing = timingLineOf(job);
  assert.ok(!timing.includes('口型同步'), `auto-skip timing must not include lipSync: ${timing}`);
  const renderedWith = await renderedWithOf(mainServer.baseUrl, mainProjectId);
  assert.ok(!/Wav2Lip/.test(renderedWith));
  assertPlayable(mainData, mainProjectId);
  assertNoLeak(job, SHOT_TEXT);
});

test('lipSync on with missing weights warns with model_missing and falls back', { timeout: 120_000 }, async () => {
  await call(mainServer.baseUrl, 'PUT', '/api/settings', { render: { lipSync: 'on' } });
  const job = await renderAndWait(mainServer.baseUrl, mainProjectId);
  assert.equal(job.status, 'done', job.error || '');
  assert.equal(countSpawns(mainCount), 0, 'missing weights must fail before stub generation');
  const warnings = warnMessagesOf(job);
  assert.ok(
    warnings.some((message) => /口型同步失败/.test(message) && /code=model_missing/.test(message)),
    `expected model_missing warn, got ${JSON.stringify(warnings)}`,
  );
  const renderedWith = await renderedWithOf(mainServer.baseUrl, mainProjectId);
  assert.ok(!/Wav2Lip/.test(renderedWith));
  assertPlayable(mainData, mainProjectId);
  assertNoLeak(job, SHOT_TEXT);
});

test('uploaded photo enters lip-sync, cache hit reuses output, input change invalidates', { timeout: 180_000 }, async () => {
  writeModels(mainModels);
  const settings = await call(mainServer.baseUrl, 'PUT', '/api/settings', {
    render: { lipSync: 'auto' },
    llm: { apiKey: SECRET },
  });
  assert.equal(settings.status, 200);

  // 1) cache miss -> pipeline uses the generated lip-sync video as base
  const first = await renderAndWait(mainServer.baseUrl, mainProjectId);
  assert.equal(first.status, 'done', first.error || '');
  assert.equal(countSpawns(mainCount), 1);
  assert.ok(messagesOf(first).some((message) => /照片级口型合成完成/.test(message)), 'completion log present');
  assert.ok(messagesOf(first).some((message) => /口型同步/.test(message)), 'job log mentions 口型同步 stage');
  const renderedFirst = await renderedWithOf(mainServer.baseUrl, mainProjectId);
  assert.match(renderedFirst, /Wav2Lip 照片口型/);
  assertNoLeak(first, SHOT_TEXT);
  const { video: firstVideo, duration: firstDuration } = assertPlayable(mainData, mainProjectId);
  const sampleAt = Math.min(1.2, firstDuration / 2);
  const rgb = averageRgb(firstVideo, sampleAt);
  assert.ok(
    rgb.g > rgb.r + 30 && rgb.g > rgb.b + 30 && rgb.g > 80,
    `rendered base should be the green fake lip-sync video, got rgb=${JSON.stringify(rgb)}`,
  );
  assert.deepEqual(listTmpLeftovers(mainCache), [], 'no .tmp-* staging dir after first render');

  // 2) same project/photo/audio/params -> cache hit, runner not invoked again
  const second = await renderAndWait(mainServer.baseUrl, mainProjectId);
  assert.equal(second.status, 'done', second.error || '');
  assert.equal(countSpawns(mainCount), 1, 'second render must hit cache');
  assert.ok(
    messagesOf(second).some((message) => /口型同步缓存命中（[0-9a-f]{8}）/.test(message)),
    `expected cache hit log, got ${JSON.stringify(messagesOf(second))}`,
  );
  const renderedSecond = await renderedWithOf(mainServer.baseUrl, mainProjectId);
  assert.match(renderedSecond, /Wav2Lip 照片口型/);
  assertNoLeak(second, SHOT_TEXT);
  const { video: secondVideo, duration: secondDuration } = assertPlayable(mainData, mainProjectId);
  const rgbSecond = averageRgb(secondVideo, Math.min(1.2, secondDuration / 2));
  assert.ok(rgbSecond.g > rgbSecond.r + 30 && rgbSecond.g > rgbSecond.b + 30, 'cache hit still renders dynamic base');
  assert.deepEqual(listTmpLeftovers(mainCache), []);

  // 3) changing the script/audio invalidates the cache
  const detail = await call(mainServer.baseUrl, 'GET', `/api/projects/${mainProjectId}`);
  const script = detail.data.project.script;
  script.shots[0].text = SHOT_TEXT_2;
  script.hook = SHOT_TEXT_2;
  const patched = await call(mainServer.baseUrl, 'PATCH', `/api/projects/${mainProjectId}`, { script });
  assert.equal(patched.status, 200);
  const third = await renderAndWait(mainServer.baseUrl, mainProjectId);
  assert.equal(third.status, 'done', third.error || '');
  assert.equal(countSpawns(mainCount), 2, 'changed audio/script must regenerate');
  assert.ok(
    !messagesOf(third).some((message) => /口型同步缓存命中/.test(message)),
    'changed input must not report a cache hit',
  );
  const renderedThird = await renderedWithOf(mainServer.baseUrl, mainProjectId);
  assert.match(renderedThird, /Wav2Lip 照片口型/);
  assertNoLeak(third, SHOT_TEXT_2);
  assertPlayable(mainData, mainProjectId);
  assert.deepEqual(listTmpLeftovers(mainCache), []);

  const cacheEntries = fs.readdirSync(mainCache).filter((name) => !name.startsWith('.tmp-'));
  assert.ok(cacheEntries.length >= 2, 'cache contains entries for both inputs');
  const meta = JSON.parse(fs.readFileSync(path.join(mainCache, cacheEntries[0], 'meta.json'), 'utf8'));
  assert.equal(typeof meta.key, 'string');
});

test('failure modes warn with their code, clean temp files and still produce playable video', { timeout: 300_000 }, async () => {
  const scenarios = [
    { mode: 'fail', code: 'runner_failed' },
    { mode: 'no_face', code: 'no_face' },
    { mode: 'bad_output', code: 'invalid_output' },
    { mode: 'timeout', code: 'timeout', timeoutMs: '200' },
  ];
  for (let index = 0; index < scenarios.length; index++) {
    const scenario = scenarios[index];
    const dataDir = path.join(TMP_ROOT, `scenario-${scenario.mode}`);
    const models = path.join(dataDir, 'models', 'wav2lip-onnx-hq');
    const cacheDir = path.join(dataDir, 'lipsync-cache');
    const countFile = path.join(dataDir, 'lipsync-count.txt');
    prepareData(dataDir);
    writeModels(models);
    const server = await startServer({
      port: SCENARIO_PORTS[index],
      dataDir,
      env: {
        DEVFLOW_PROBE_TTL_MS: '60000',
        DEVFLOW_LIP_SYNC_FAKE: scenario.mode,
        DEVFLOW_LIP_SYNC_MODEL_DIR: models,
        DEVFLOW_LIP_SYNC_CACHE_DIR: cacheDir,
        DEVFLOW_LIP_SYNC_STUB_COUNT_FILE: countFile,
        ...(scenario.timeoutMs ? { DEVFLOW_LIP_SYNC_TIMEOUT_MS: scenario.timeoutMs } : {}),
      },
    });
    try {
      const scenarioText = '口型异常测试。';
      const { projectId } = await setUpUploadedProject(server.baseUrl, dataDir, scenarioText);
      const saved = await call(server.baseUrl, 'PUT', '/api/settings', { render: { lipSync: 'on' } });
      assert.equal(saved.status, 200);
      const started = Date.now();
      const job = await renderAndWait(server.baseUrl, projectId);
      const elapsedMs = Date.now() - started;
      assert.equal(job.status, 'done', `${scenario.mode}: ${job.error || ''}`);
      const warnings = warnMessagesOf(job);
      assert.ok(
        warnings.some((message) => /口型同步失败/.test(message) && new RegExp(`code=${scenario.code}`).test(message)),
        `${scenario.mode}: expected code=${scenario.code} warn, got ${JSON.stringify(warnings)}`,
      );
      const renderedWith = await renderedWithOf(server.baseUrl, projectId);
      assert.ok(!/Wav2Lip/.test(renderedWith), `${scenario.mode}: fallback must not label Wav2Lip`);
      assertPlayable(dataDir, projectId);
      assert.equal(countSpawns(countFile), 1, `${scenario.mode}: fake generation counted once`);
      assert.deepEqual(listTmpLeftovers(cacheDir), [], `${scenario.mode}: no .tmp-* leftovers`);
      assertNoLeak(job, scenarioText);
      if (scenario.mode === 'timeout') {
        assert.ok(elapsedMs < 20_000, `timeout fallback must finish fast, took ${elapsedMs}ms`);
        const timing = timingLineOf(job);
        assert.match(timing, /口型同步 \d+\.\ds/, `timeout attempt should appear in timing breakdown: ${timing}`);
      }
    } finally {
      await stopChild(server.child);
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  }
});
