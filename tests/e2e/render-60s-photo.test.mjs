/**
 * End-to-end: upload a real portrait photo, render a 60s talking-head project
 * through the REAL Wav2Lip ONNX path (no fake/fallback) and verify the final
 * mp4. Slow (several minutes on CPU) — opt in with E2E=1.
 *
 *   E2E=1 node --test tests/e2e/render-60s-photo.test.mjs
 *
 * Isolated temp data dir, isolated lip-sync cache and a dedicated port
 * (default 8894, `E2E_60_PHOTO_PORT`). The local Windows SAPI voice
 * (`vo_huihui`) is used so the test never depends on external network access.
 *
 * Environment (all optional; resolved from env / repo `.tools` / sibling
 * `hermit/.tools` when present):
 *   E2E_LIPSYNC_MODEL_DIR      dir with wav2lip.onnx, recognition.onnx,
 *                              scrfd_2.5g_bnkps.onnx and SHA256SUMS
 *   E2E_LIPSYNC_PYTHON         Python with onnxruntime/numpy/cv2/librosa/Pillow
 *   FFMPEG_PATH / FFPROBE_PATH
 *   VOICESTAGE_TOOLS           toolchain root override
 *   E2E_60_PHOTO_IMAGE         default docs/research/data/lipsync/samples/face-480x640.jpg
 *   E2E_60_PHOTO_VOICE         default vo_huihui
 *   E2E_60_PHOTO_TIMEOUT_MS    render wait budget (default 1_200_000)
 *   E2E_60_PHOTO_REPORT_PATH   write the measured JSON report to this file
 *   E2E_60_PHOTO_EVIDENCE_DIR  save report/log/contact sheet/poster (+ small mp4)
 *   E2E_60_PHOTO_SAVE_VIDEO=1  force copying the final mp4 into evidence dir
 *   E2E_60_PHOTO_KEEP_DATA=1   keep the temp data dir (printed in the log)
 *
 * When the model/Python/ffmpeg environment is missing the test skips cleanly
 * (exit 0) and still writes a skipped report when E2E_60_PHOTO_REPORT_PATH or
 * E2E_60_PHOTO_EVIDENCE_DIR is set.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const enabled = process.env.E2E === '1';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.E2E_60_PHOTO_PORT || 8894);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-e2e-60s-photo-'));
const base = `http://127.0.0.1:${PORT}`;
const TIMEOUT_MS = Number(process.env.E2E_60_PHOTO_TIMEOUT_MS || 1_200_000);
const VOICE = process.env.E2E_60_PHOTO_VOICE || 'vo_huihui';
const IMAGE = process.env.E2E_60_PHOTO_IMAGE
  ? path.resolve(process.env.E2E_60_PHOTO_IMAGE)
  : path.join(root, 'docs', 'research', 'data', 'lipsync', 'samples', 'face-480x640.jpg');
const REPORT_PATH = process.env.E2E_60_PHOTO_REPORT_PATH || '';
const EVIDENCE_DIR = process.env.E2E_60_PHOTO_EVIDENCE_DIR || '';
const KEEP_DATA = process.env.E2E_60_PHOTO_KEEP_DATA === '1';
const SAVE_VIDEO_FORCE = process.env.E2E_60_PHOTO_SAVE_VIDEO === '1';
const MAX_COMMIT_VIDEO_BYTES = 8 * 1024 * 1024;
const REQUIRED_MODELS = ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx'];
const MODEL_COPY = path.join(DATA, 'models', 'wav2lip-onnx-hq');
const LIPSYNC_CACHE = path.join(DATA, 'cache', 'lipsync');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const firstExisting = (candidates) => candidates.filter(Boolean).find((candidate) => fs.existsSync(candidate)) || '';

const sha256Buffer = (data) => createHash('sha256').update(data).digest('hex');
const sha256File = (file) => {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let read = 0;
    while ((read = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, read));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
};
const writeJson = (file, payload) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
};

const toolsDir = process.env.VOICESTAGE_TOOLS ? path.resolve(process.env.VOICESTAGE_TOOLS) : '';
const FFMPEG = firstExisting([
  process.env.FFMPEG_PATH,
  toolsDir && path.join(toolsDir, 'ffmpeg', 'bin', 'ffmpeg.exe'),
  path.join(root, '.tools', 'ffmpeg', 'bin', 'ffmpeg.exe'),
]);
const FFPROBE = firstExisting([
  process.env.FFPROBE_PATH,
  toolsDir && path.join(toolsDir, 'ffmpeg', 'bin', 'ffprobe.exe'),
  path.join(root, '.tools', 'ffmpeg', 'bin', 'ffprobe.exe'),
]);
const PYTHON = firstExisting([
  process.env.E2E_LIPSYNC_PYTHON,
  process.env.DEVFLOW_LIP_SYNC_PYTHON,
  process.env.VOICESTAGE_PYTHON,
  toolsDir && path.join(toolsDir, 'wav2lip', 'env', 'Scripts', 'python.exe'),
  path.join(root, '.tools', 'wav2lip', 'env', 'Scripts', 'python.exe'),
  path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
]);
const MODEL_SOURCE = firstExisting([
  process.env.E2E_LIPSYNC_MODEL_DIR,
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR,
  path.join(root, 'data', 'models', 'wav2lip-onnx-hq'),
  path.resolve(root, '..', 'hermit', '.tools', 'research-lipsync', 'models', 'wav2lip-onnx-hq'),
]);

const probePythonDeps = () => {
  if (!PYTHON) return { ok: false, reason: 'python interpreter missing' };
  const probe = spawnSync(PYTHON, ['-c', 'import onnxruntime, numpy, cv2, librosa, PIL'], {
    encoding: 'utf8',
    timeout: 20_000,
    windowsHide: true,
  });
  if (probe.status === 0) return { ok: true, reason: '' };
  return {
    ok: false,
    reason: `python lacks Wav2Lip dependencies (onnxruntime/numpy/cv2/librosa/Pillow): ${String(probe.stderr || probe.error?.message || '').trim().slice(-300)}`,
  };
};

let skipReason = '';
if (!enabled) {
  skipReason = 'set E2E=1 to run';
} else if (!fs.existsSync(IMAGE)) {
  skipReason = `sample portrait photo missing: ${IMAGE}`;
} else if (!FFMPEG || !FFPROBE) {
  skipReason = `ffmpeg/ffprobe missing (set FFMPEG_PATH/FFPROBE_PATH or VOICESTAGE_TOOLS); ffmpeg=${FFMPEG || 'missing'} ffprobe=${FFPROBE || 'missing'}`;
} else if (!PYTHON) {
  skipReason = 'Python for Wav2Lip missing (set E2E_LIPSYNC_PYTHON or VOICESTAGE_PYTHON)';
} else if (!MODEL_SOURCE) {
  skipReason = 'Wav2Lip model dir missing (set E2E_LIPSYNC_MODEL_DIR or DEVFLOW_LIP_SYNC_MODEL_DIR)';
} else {
  const missing = REQUIRED_MODELS.filter((file) => !fs.existsSync(path.join(MODEL_SOURCE, file)));
  if (missing.length || !fs.existsSync(path.join(MODEL_SOURCE, 'SHA256SUMS'))) {
    skipReason = `Wav2Lip model files missing in ${MODEL_SOURCE}: ${[...missing, ...(fs.existsSync(path.join(MODEL_SOURCE, 'SHA256SUMS')) ? [] : ['SHA256SUMS'])].join(', ')}`;
  } else {
    const deps = probePythonDeps();
    if (!deps.ok) skipReason = deps.reason;
  }
}

if (enabled && skipReason) {
  console.log(`E2E60PHOTO_SKIP ${skipReason}`);
  const skippedReport = {
    measuredAt: new Date().toISOString(),
    skipped: true,
    skipReason,
    requestedDurationSec: 60,
    image: IMAGE,
    modelSource: MODEL_SOURCE || null,
    python: PYTHON || null,
    ffmpeg: FFMPEG || null,
    ffprobe: FFPROBE || null,
  };
  if (REPORT_PATH) writeJson(REPORT_PATH, skippedReport);
  if (EVIDENCE_DIR) writeJson(path.join(EVIDENCE_DIR, 'e2e-60s-photo-report.json'), skippedReport);
}

let child;
let serverLog = '';
let lipSyncStatus = null;
let modelInfo = null;

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, data: await response.json() };
};

const uploadAvatar = async (imageFile) => {
  const boundary = '----devflow-t69-photo-boundary';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n真人照片\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\n口播\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="face-480x640.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
    fs.readFileSync(imageFile),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const response = await fetch(`${base}/api/avatars`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: payload,
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  assert.equal(response.status, 201, `avatar upload failed: ${text}`);
  return data.avatar;
};

const run = (command, args, timeout, encoding = 'utf8') => {
  const started = Date.now();
  const result = spawnSync(command, args, { encoding, timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString('utf8') : String(result.stderr || '');
  return { ...result, stderr, elapsedMs: Date.now() - started };
};

// Frame checks on the final 1080x1920 mp4 scaled to 270x480 (1/4):
// - central ROI excludes the top-right PiP and the bottom subtitle band
// - mouth ROI maps the source photo's mouth region into the output crop
const FRAME_W = 270;
const FRAME_H = 480;
const CENTER_ROI = { x1: 30, y1: 40, x2: 200, y2: 350 };
const MOUTH_ROI = { x1: 88, y1: 274, x2: 184, y2: 344 };

const extractFrame = (video, atSec) => {
  const result = spawnSync(FFMPEG, [
    '-v', 'error',
    '-ss', atSec.toFixed(3),
    '-i', video,
    '-frames:v', '1',
    '-vf', `scale=${FRAME_W}:${FRAME_H}`,
    '-f', 'rawvideo',
    '-pix_fmt', 'rgb24',
    '-',
  ], { encoding: null, maxBuffer: 4 * 1024 * 1024, timeout: 60_000, windowsHide: true });
  assert.equal(result.status, 0, `frame extraction failed at ${atSec}s: ${String(result.stderr || '')}`);
  const data = result.stdout;
  assert.equal(data.length, FRAME_W * FRAME_H * 3, `unexpected frame byte size at ${atSec}s: ${data.length}`);
  return data;
};

const roiStats = (frame, roi) => {
  let pixels = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumGray = 0;
  let sumGraySq = 0;
  let skin = 0;
  let grad = 0;
  for (let y = roi.y1; y < roi.y2; y++) {
    for (let x = roi.x1; x < roi.x2; x++) {
      const i = (y * FRAME_W + x) * 3;
      const r = frame[i];
      const g = frame[i + 1];
      const b = frame[i + 2];
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      sumR += r; sumG += g; sumB += b;
      sumGray += gray; sumGraySq += gray * gray;
      if (r > 60 && r > g && g >= b - 4 && r - b > 14) skin += 1;
      if (x + 1 < roi.x2) {
        const j = (y * FRAME_W + x + 1) * 3;
        grad += Math.abs(r - frame[j]) + Math.abs(g - frame[j + 1]) + Math.abs(b - frame[j + 2]);
      }
      if (y + 1 < roi.y2) {
        const j = ((y + 1) * FRAME_W + x) * 3;
        grad += Math.abs(r - frame[j]) + Math.abs(g - frame[j + 1]) + Math.abs(b - frame[j + 2]);
      }
      pixels += 1;
    }
  }
  const meanGray = sumGray / pixels;
  return {
    meanRgb: [Number((sumR / pixels).toFixed(1)), Number((sumG / pixels).toFixed(1)), Number((sumB / pixels).toFixed(1))],
    grayStd: Number(Math.sqrt(Math.max(0, sumGraySq / pixels - meanGray * meanGray)).toFixed(2)),
    skinRatio: Number((skin / pixels).toFixed(4)),
    meanGradient: Number((grad / pixels).toFixed(2)),
  };
};

const roiMeanAbsDiff = (frameA, frameB, roi) => {
  let total = 0;
  let pixels = 0;
  for (let y = roi.y1; y < roi.y2; y++) {
    for (let x = roi.x1; x < roi.x2; x++) {
      const i = (y * FRAME_W + x) * 3;
      total += Math.abs(frameA[i] - frameB[i]) + Math.abs(frameA[i + 1] - frameB[i + 1]) + Math.abs(frameA[i + 2] - frameB[i + 2]);
      pixels += 1;
    }
  }
  return Number((total / (pixels * 3)).toFixed(3));
};

const parseTiming = (timingLine) => {
  const parts = {};
  for (const match of timingLine.matchAll(/(配音|插图|人物动画|数字人|口型同步|分镜动画|字幕|合成|整理|总耗时) ([0-9.]+)s/g)) {
    parts[match[1]] = Number(match[2]);
  }
  return parts;
};

before(async () => {
  if (!enabled || skipReason) return;
  // Copy the model set into the test's temp data dir (Node makes readable
  // copies for the Python runner regardless of the tools mount) and keep the
  // SHA256SUMS manifest so the server's weight validation runs unchanged.
  fs.mkdirSync(MODEL_COPY, { recursive: true });
  for (const file of [...REQUIRED_MODELS, 'SHA256SUMS']) {
    fs.copyFileSync(path.join(MODEL_SOURCE, file), path.join(MODEL_COPY, file));
  }
  modelInfo = {
    sourceDir: MODEL_SOURCE,
    usedDir: MODEL_COPY,
    files: REQUIRED_MODELS.map((file) => ({
      file,
      bytes: fs.statSync(path.join(MODEL_COPY, file)).size,
      sha256: sha256File(path.join(MODEL_COPY, file)),
    })),
  };

  const env = {
    ...process.env,
    PORT: String(PORT),
    VOICESTAGE_DATA: DATA,
    DEVFLOW_AUTH_MODE: 'off',
    FFMPEG_PATH: FFMPEG,
    FFPROBE_PATH: FFPROBE,
    VOICESTAGE_PYTHON: PYTHON,
    DEVFLOW_LIP_SYNC_PYTHON: PYTHON,
    DEVFLOW_LIP_SYNC_MODEL_DIR: MODEL_COPY,
    DEVFLOW_LIP_SYNC_CACHE_DIR: LIPSYNC_CACHE,
    DEVFLOW_HEALTH_PROBE_BUDGET_MS: process.env.E2E_60_PHOTO_HEALTH_BUDGET_MS || '15000',
  };
  delete env.DEVFLOW_LIP_SYNC_FAKE;
  delete env.DEVFLOW_LIP_SYNC_PROVIDER;
  if (toolsDir) env.VOICESTAGE_TOOLS = toolsDir;

  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const capture = (chunk) => {
    serverLog = (serverLog + chunk.toString()).slice(-16_000);
  };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);

  for (let attempt = 0; attempt < 240; attempt++) {
    try {
      const response = await fetch(base + '/api/health');
      if (response.ok) break;
    } catch {
      /* keep waiting */
    }
    await sleep(250);
    if (attempt === 239) throw new Error(`server did not become healthy on ${base}: ${serverLog.slice(-1000)}`);
  }

  // Wait for the real Wav2Lip status to turn ready (probe + weight hashing).
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const bootstrap = await call('GET', '/api/bootstrap');
    lipSyncStatus = bootstrap.data?.health?.lipSync || null;
    if (lipSyncStatus?.ready) return;
    await sleep(1000);
  }
  throw new Error(`Wav2Lip status never became ready: ${JSON.stringify(lipSyncStatus)}; server log tail: ${serverLog.slice(-1000)}`);
});

after(async () => {
  if (!enabled) {
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    return;
  }
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
  if (KEEP_DATA) {
    console.log(`E2E60PHOTO_DATA ${DATA}`);
  } else {
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  }
});

test('a 60s uploaded-photo project renders through real Wav2Lip ONNX into a playable 1080x1920 mp4', {
  skip: skipReason || false,
  timeout: TIMEOUT_MS + 300_000,
}, async () => {
  const testStarted = Date.now();

  // 1) Upload the real portrait photo and force the real lip-sync path.
  const avatar = await uploadAvatar(IMAGE);
  assert.equal(avatar.kind, 'upload', 'uploaded avatar must be an upload kind');
  assert.match(avatar.image, /\/media\/avatars\/upload-[0-9a-f]+\.jpg$/);

  const settings = await call('PUT', '/api/settings', {
    render: { lipSync: 'on' },
    digitalHuman: { provider: 'local' },
  });
  assert.equal(settings.status, 200, JSON.stringify(settings.data));

  // 2) Create a 60s project bound to the uploaded photo and the local SAPI voice.
  const created = await call('POST', '/api/projects', {
    topic: '60秒上传照片口型端到端验证',
    platform: '抖音',
    duration: 60,
    tone: '干货',
    title: '60秒上传照片口型端到端验证',
    voiceId: VOICE,
    avatarId: avatar.id,
    bgm: 'none',
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const project = created.data.project;
  assert.equal(project.targetDuration, 60);
  assert.equal(project.avatarId, avatar.id);
  assert.ok(project.script.shots.length > 0, 'project has a 60s script');
  const id = project.id;

  // 3) Render and wait for the real job.
  const renderStarted = Date.now();
  const queued = await call('POST', `/api/projects/${id}/render`);
  assert.equal(queued.status, 202, JSON.stringify(queued.data));
  const jobId = queued.data.job.id;
  const deadline = Date.now() + TIMEOUT_MS;
  let job;
  while (Date.now() < deadline) {
    const fetched = await call('GET', `/api/jobs/${jobId}`);
    job = fetched.data?.job;
    if (job && ['done', 'failed', 'canceled', 'interrupted'].includes(job.status)) break;
    await sleep(2000);
  }
  const renderWallMs = Date.now() - renderStarted;
  assert.ok(job, 'a render job was created');
  assert.equal(
    job.status,
    'done',
    `render failed: ${job.error || ''}; last logs: ${(job.logs || []).slice(-5).map((line) => line.message).join(' | ')}`,
  );
  assert.equal(job.progress, 100);

  const messages = job.logs.map((line) => line.message);
  const lipStartLog = messages.find((message) => message.includes('口型同步开始：Wav2Lip 照片口型（CPU）'));
  const lipDoneLog = messages.find((message) => message.includes('照片级口型合成完成（Wav2Lip，CPU）'));
  assert.ok(lipStartLog, `job log must show the real Wav2Lip lip-sync start; logs=${JSON.stringify(messages)}`);
  assert.ok(lipDoneLog, `job log must show Wav2Lip completion; logs=${JSON.stringify(messages.slice(-8))}`);
  assert.ok(
    !messages.some((message) => /口型同步缓存命中/.test(message)),
    'fresh isolated cache must not report a cache hit on the first 60s render',
  );
  const lipWarnings = job.logs.filter((line) => line.level === 'warn' && /口型同步|回退静态角色/.test(line.message));
  assert.deepEqual(lipWarnings, [], 'no lip-sync failure/fallback warnings allowed on the real path');
  assert.ok(!messages.some((message) => /口型同步未就绪/.test(message)), 'lip-sync must not be auto-skipped');

  const timingLine = messages.find((message) => message.startsWith('耗时分解：'));
  assert.ok(timingLine, 'job log contains the pipeline timing breakdown');
  assert.match(timingLine, /口型同步 [0-9]+\.[0-9]s/, `timing breakdown must include lip-sync: ${timingLine}`);
  assert.match(timingLine, /总耗时 [0-9]+\.[0-9]s/, `timing breakdown must include total: ${timingLine}`);
  const timingParts = parseTiming(timingLine);
  assert.ok(timingParts['口型同步'] > 0, 'lip-sync timing must be positive');

  // 4) Project media must label the Wav2Lip photo path (not the 2D avatar).
  const detail = await call('GET', `/api/projects/${id}`);
  assert.equal(detail.status, 200);
  const savedProject = detail.data.project;
  const renderedWith = String(savedProject.media?.renderedWith || '');
  assert.match(renderedWith, /Wav2Lip 照片口型/, `renderedWith must include Wav2Lip photo lip-sync: ${renderedWith}`);
  assert.ok(!/2D 口型动画/.test(renderedWith), `renderedWith must not label 2D animation: ${renderedWith}`);
  assert.match(savedProject.media.videoUrl || '', /\/video\.mp4\?v=[a-z0-9]+$/);
  assert.match(savedProject.media.posterUrl || '', /\/poster\.jpg\?v=[a-z0-9]+$/);
  assert.match(savedProject.media.assUrl || '', /\/subtitles\.ass\?v=[a-z0-9]+$/);

  // 5) Inspect the final artifacts.
  const projectDir = path.join(DATA, 'media', 'projects', id);
  const video = path.join(projectDir, 'video.mp4');
  const stats = fs.statSync(video);
  assert.ok(stats.size > 200_000, `video is suspiciously small: ${stats.size} bytes`);
  const assets = fs.readdirSync(projectDir).filter((name) => !name.endsWith('.tmp')).sort();
  for (const required of ['video.mp4', 'poster.jpg', 'subtitles.srt', 'subtitles.ass', 'voice.m4a']) {
    assert.ok(assets.includes(required), `missing artifact ${required}; assets=${JSON.stringify(assets)}`);
  }

  const probe = run(FFPROBE, [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    video,
  ], 120_000);
  assert.equal(probe.status, 0, `ffprobe failed: ${probe.stderr}`);
  const info = JSON.parse(probe.stdout);
  const streams = Array.isArray(info.streams) ? info.streams : [];
  const videoStream = streams.find((stream) => stream.codec_type === 'video');
  const audioStream = streams.find((stream) => stream.codec_type === 'audio');
  assert.ok(videoStream, 'output mp4 has a video stream');
  assert.ok(audioStream, 'output mp4 has an audio stream');
  const duration = Number(info.format?.duration || videoStream.duration || 0);
  assert.ok(Number.isFinite(duration) && duration >= 55, `expected >=55s video, got ${duration}s`);
  assert.equal(Number(videoStream.width), 1080, `expected 1080 width, got ${videoStream.width}`);
  assert.equal(Number(videoStream.height), 1920, `expected 1920 height, got ${videoStream.height}`);
  assert.equal(videoStream.codec_name, 'h264', `expected h264, got ${videoStream.codec_name}`);
  assert.equal(audioStream.codec_name, 'aac', `expected aac, got ${audioStream.codec_name}`);
  assert.ok(Number(audioStream.channels) > 0, 'audio stream has channels');
  assert.ok(Number(audioStream.sample_rate) > 0, 'audio stream has sample_rate');
  const fpsRational = String(videoStream.avg_frame_rate || videoStream.r_frame_rate || '0/1');
  const [fpsNum, fpsDen] = fpsRational.split('/').map(Number);
  const fps = fpsDen ? fpsNum / fpsDen : Number(fpsRational) || 0;
  assert.ok(Math.abs(fps - 25) < 0.2, `expected 25fps, got ${fps}`);

  // Full decode: proves the mp4 is playable end to end.
  const decode = run(FFMPEG, ['-v', 'error', '-i', video, '-f', 'null', '-'], 300_000);
  assert.equal(decode.status, 0, `ffmpeg decode failed: ${decode.stderr}`);
  assert.equal(String(decode.stderr || '').trim(), '', `ffmpeg reported decode errors: ${decode.stderr}`);

  // 6) Frame checks: sample the whole timeline because illustrations overlay
  //    most of each shot; the portrait base (with its Wav2Lip mouth motion) is
  //    visible in the lead-ins/gaps between illustration windows. For every
  //    sampled frame compute central-ROI portrait stats, then measure temporal
  //    change 0.25s later for portrait-visible samples.
  const sampleTimes = [];
  for (let at = 1.5; at <= duration - 4.5; at += 2.5) sampleTimes.push(Number(at.toFixed(2)));
  const frameChecks = [];
  const motionChecks = [];
  for (const at of sampleTimes) {
    const frame = extractFrame(video, at);
    const center = roiStats(frame, CENTER_ROI);
    const mouth = roiStats(frame, MOUTH_ROI);
    const portraitLikely = center.skinRatio >= 0.15 && center.grayStd >= 8 && center.meanGradient >= 2;
    frameChecks.push({ atSec: at, center, mouth, portraitLikely });
    if (portraitLikely && motionChecks.length < 12) {
      const laterAt = Number((at + 0.25).toFixed(2));
      const later = extractFrame(video, laterAt);
      const laterCenter = roiStats(later, CENTER_ROI);
      if (laterCenter.skinRatio >= 0.12) {
        motionChecks.push({
          atSec: at,
          laterAtSec: laterAt,
          laterSkinRatio: laterCenter.skinRatio,
          centerMeanAbsDiff: roiMeanAbsDiff(frame, later, CENTER_ROI),
          mouthMeanAbsDiff: roiMeanAbsDiff(frame, later, MOUTH_ROI),
        });
      }
    }
  }
  const portraitFrames = frameChecks.filter((item) => item.portraitLikely);

  // 7) Contact sheet + poster evidence (written to temp first, copied by Node).
  const sheet = path.join(DATA, 'contact-sheet.jpg');
  const contact = run(FFMPEG, [
    '-y', '-v', 'error',
    '-i', video,
    '-vf', 'fps=1/10,scale=270:-2,tile=4x2',
    '-frames:v', '1',
    sheet,
  ], 120_000);
  assert.equal(contact.status, 0, `contact sheet failed: ${contact.stderr}`);

  const evidenceDir = EVIDENCE_DIR;
  const saveVideo = SAVE_VIDEO_FORCE || stats.size < MAX_COMMIT_VIDEO_BYTES;
  let evidenceVideoPath = null;
  if (evidenceDir) {
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.copyFileSync(sheet, path.join(evidenceDir, 'e2e-60s-photo-contact-sheet.jpg'));
    const poster = path.join(projectDir, 'poster.jpg');
    if (fs.existsSync(poster)) fs.copyFileSync(poster, path.join(evidenceDir, 'e2e-60s-photo-poster.jpg'));
    if (saveVideo) {
      evidenceVideoPath = path.join(evidenceDir, 'e2e-60s-photo.mp4');
      fs.copyFileSync(video, evidenceVideoPath);
    }
  }

  const jobLogText = job.logs
    .map((line) => `${line.at} [${line.level}] ${line.message}`)
    .join('\n');
  const testTotalMs = Date.now() - testStarted;
  const report = {
    measuredAt: new Date().toISOString(),
    test: 'tests/e2e/render-60s-photo.test.mjs',
    projectId: id,
    jobId,
    requestedDurationSec: 60,
    projectDurationSec: savedProject.media?.durationSec ?? null,
    durationSec: Number(duration.toFixed(3)),
    renderWallMs,
    renderWallSec: Number((renderWallMs / 1000).toFixed(2)),
    testTotalMs,
    sizeBytes: stats.size,
    width: Number(videoStream.width),
    height: Number(videoStream.height),
    fps: Number(fps.toFixed(3)),
    videoCodec: videoStream.codec_name || '',
    pixelFormat: videoStream.pix_fmt || '',
    audioCodec: audioStream.codec_name || '',
    audioChannels: Number(audioStream.channels),
    audioSampleRate: Number(audioStream.sample_rate),
    audioDurationSec: Number(Number(audioStream.duration || 0).toFixed(3)),
    timingLine,
    timingBreakdownSec: timingParts,
    engine: {
      avatarKind: avatar.kind,
      avatarId: avatar.id,
      renderedWith,
      lipSyncProvider: lipSyncStatus?.provider || 'wav2lip-onnx',
      lipSyncReady: Boolean(lipSyncStatus?.ready),
      lipSyncMessage: lipSyncStatus?.message || '',
      startedLog: lipStartLog,
      completedLog: lipDoneLog,
      cached: false,
      fallback: false,
      warnings: lipWarnings.map((line) => line.message),
    },
    model: modelInfo,
    environment: {
      python: PYTHON,
      ffmpeg: FFMPEG,
      ffprobe: FFPROBE,
      image: IMAGE,
      imageSha256: sha256File(IMAGE),
      voiceId: VOICE,
    },
    decodeCheck: {
      command: 'ffmpeg -v error -i video.mp4 -f null -',
      exitCode: decode.status,
      elapsedMs: decode.elapsedMs,
      stderr: String(decode.stderr || '').trim(),
      passed: decode.status === 0 && String(decode.stderr || '').trim() === '',
    },
    ffprobeMs: probe.elapsedMs,
    frameCheckSummary: {
      sampledFrames: frameChecks.length,
      portraitFrames: portraitFrames.length,
      portraitFrameTimes: portraitFrames.map((item) => item.atSec),
      motionPairs: motionChecks.length,
      maxMouthMeanAbsDiff: motionChecks.length ? Math.max(...motionChecks.map((item) => item.mouthMeanAbsDiff)) : 0,
      maxCenterMeanAbsDiff: motionChecks.length ? Math.max(...motionChecks.map((item) => item.centerMeanAbsDiff)) : 0,
    },
    frameChecks,
    motionChecks,
    assets,
    jobLogLines: job.logs.length,
    jobMessages: messages,
    outputPath: video,
    evidenceDir: evidenceDir || null,
    evidenceVideoPath: evidenceVideoPath ? path.relative(root, evidenceVideoPath).split(path.sep).join('/') : null,
    videoSavedToEvidence: Boolean(evidenceVideoPath),
    videoCommittedHint: stats.size < MAX_COMMIT_VIDEO_BYTES
      ? 'under 8MB: may be committed as evidence'
      : 'over 8MB: do not commit the mp4; keep report/log/contact sheet/poster only',
    voiceId: VOICE,
  };
  console.log(`E2E60PHOTO_RESULT ${JSON.stringify(report)}`);

  if (REPORT_PATH) writeJson(REPORT_PATH, report);
  if (evidenceDir) {
    writeJson(path.join(evidenceDir, 'e2e-60s-photo-report.json'), report);
    fs.writeFileSync(
      path.join(evidenceDir, 'e2e-60s-photo.log'),
      `${jobLogText}\nE2E60PHOTO_RESULT ${JSON.stringify(report)}\n`,
      'utf8',
    );
  }

  // 8) Final assertions on the recorded frame evidence.
  assert.ok(
    portraitFrames.length >= 2,
    `portrait/skin-tone composition not detected in enough sampled frames: ${JSON.stringify(frameChecks.map((item) => ({ atSec: item.atSec, ...item.center, portraitLikely: item.portraitLikely })))}`,
  );
  assert.ok(
    portraitFrames.every((item) => item.center.grayStd >= 8 && item.center.meanGradient >= 2),
    `portrait frame texture looks flat: ${JSON.stringify(portraitFrames.map((item) => ({ atSec: item.atSec, ...item.center })))}`,
  );
  assert.ok(
    motionChecks.some((item) => item.mouthMeanAbsDiff >= 0.05 && item.centerMeanAbsDiff >= 0.05),
    `no lip/portrait motion detected between portrait-visible samples: ${JSON.stringify(motionChecks)}`,
  );
});
