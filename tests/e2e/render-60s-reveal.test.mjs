/**
 * E2E (opt-in, T-72): 60s 9:16 1080x1920 reveal.js PPT integration video.
 *
 * Uses the real devflow server with isolated temp data, uploads the 主理人
 * photo, renders the 7-shot 《好内容不是灵感，是流程》 script with vo_yunxi
 * (Edge TTS) + real Wav2Lip photo lip-sync + reveal.js PPT storyboards
 * (project renderOverrides.pptRenderer = 'reveal-js'), then verifies:
 * - at least ppt-steps and ppt-quote rendered by reveal.js via local Chrome
 *   appear in the final mp4 (reveal.js PNG in media.illustrations + logs +
 *   renderedWith), with no fallback warnings;
 * - ffprobe 1080x1920 / H.264 + AAC / 55-65s / full decode has no errors;
 * - poster + 12-frame contact sheet + per-frame checks; evidence is copied to
 *   E2E_REVEAL_EVIDENCE_DIR (video itself stays in temp data).
 *
 * Run (Windows this repo):
 *   E2E=1 node --test tests/e2e/render-60s-reveal.test.mjs
 *
 * Environment:
 *   E2E_REVEAL_EVIDENCE_DIR   output dir for report/contact sheet/poster/frames
 *   E2E_REVEAL_REPORT_PATH    optional extra report.json path
 *   E2E_REVEAL_KEEP_DATA=1    keep the temp data dir (printed in report)
 *   E2E_REVEAL_IMAGE          default 主理人 avatar jpg
 *   E2E_LIPSYNC_MODEL_DIR / DEVFLOW_LIP_SYNC_MODEL_DIR
 *   E2E_LIPSYNC_PYTHON / DEVFLOW_LIP_SYNC_PYTHON
 *   VOICESTAGE_TOOLS / VOICESTAGE_PYTHON / FFMPEG_PATH / FFPROBE_PATH
 *   E2E_REVEAL_TIMEOUT_MS     render wait budget (default 1_200_000)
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
const PORT = Number(process.env.E2E_REVEAL_PORT || 8931);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-e2e-60s-reveal-'));
const base = `http://127.0.0.1:${PORT}`;
const TIMEOUT_MS = Number(process.env.E2E_REVEAL_TIMEOUT_MS || 1_200_000);
const EVIDENCE_DIR = process.env.E2E_REVEAL_EVIDENCE_DIR || '';
const REPORT_PATH = process.env.E2E_REVEAL_REPORT_PATH || '';
const KEEP_DATA = process.env.E2E_REVEAL_KEEP_DATA === '1';
const VOICE = process.env.E2E_REVEAL_VOICE || 'vo_yunxi';
const IMAGE = process.env.E2E_REVEAL_IMAGE
  ? path.resolve(process.env.E2E_REVEAL_IMAGE)
  : path.join(root, 'data', 'media', 'avatars', 'upload-bc401f38.jpg');
const REQUIRED_MODELS = ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx'];
const MODEL_COPY = path.join(DATA, 'models', 'wav2lip-onnx-hq');
const LIPSYNC_CACHE = path.join(DATA, 'cache', 'lipsync');
const MAX_EVIDENCE_VIDEO_BYTES = 8 * 1024 * 1024;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const firstExisting = (candidates) => candidates.filter(Boolean).find((candidate) => fs.existsSync(candidate)) || '';
const sha256File = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sha256Buffer = (buffer) => createHash('sha256').update(buffer).digest('hex');
const writeJson = (file, payload) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
};
const round2 = (value) => Math.round(value * 100) / 100;

const toolsDir = process.env.VOICESTAGE_TOOLS
  ? path.resolve(process.env.VOICESTAGE_TOOLS)
  : path.join(root, '.tools');
const FFMPEG = firstExisting([
  process.env.FFMPEG_PATH,
  path.join(toolsDir, 'ffmpeg', 'bin', 'ffmpeg.exe'),
  path.join(toolsDir, 'ffmpeg', 'bin', 'ffmpeg'),
  path.join(root, '.tools', 'ffmpeg', 'bin', 'ffmpeg.exe'),
]);
const FFPROBE = firstExisting([
  process.env.FFPROBE_PATH,
  path.join(toolsDir, 'ffmpeg', 'bin', 'ffprobe.exe'),
  path.join(toolsDir, 'ffmpeg', 'bin', 'ffprobe'),
  path.join(root, '.tools', 'ffmpeg', 'bin', 'ffprobe.exe'),
]);
const APP_PYTHON = firstExisting([
  process.env.VOICESTAGE_PYTHON,
  path.join(toolsDir, 'pyenv', 'Scripts', 'python.exe'),
  path.join(toolsDir, 'pyenv', 'bin', 'python'),
  path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
]);
const LIP_PYTHON = firstExisting([
  process.env.E2E_LIPSYNC_PYTHON,
  process.env.DEVFLOW_LIP_SYNC_PYTHON,
  path.join(toolsDir, 'wav2lip', 'env', 'Scripts', 'python.exe'),
  path.join(toolsDir, 'wav2lip', 'env', 'bin', 'python'),
  path.join(root, '.tools', 'wav2lip', 'env', 'Scripts', 'python.exe'),
]);
const MODEL_SOURCE = firstExisting([
  process.env.E2E_LIPSYNC_MODEL_DIR,
  process.env.DEVFLOW_LIP_SYNC_MODEL_DIR,
  path.join(root, 'data', 'models', 'wav2lip-onnx-hq'),
]);

const probe = (python, code) => {
  if (!python) return { ok: false, reason: 'python missing' };
  const result = spawnSync(python, ['-c', code], { encoding: 'utf8', timeout: 20000, windowsHide: true });
  return { ok: result.status === 0, reason: String(result.stderr || result.error?.message || '').trim().slice(-300) };
};

let skipReason = '';
if (!enabled) {
  skipReason = 'set E2E=1 to run';
} else if (!fs.existsSync(IMAGE)) {
  skipReason = `avatar image missing: ${IMAGE} (set E2E_REVEAL_IMAGE)`;
} else if (!FFMPEG || !FFPROBE) {
  skipReason = `ffmpeg/ffprobe missing (set VOICESTAGE_TOOLS or FFMPEG_PATH/FFPROBE_PATH)`;
} else if (!APP_PYTHON || !LIP_PYTHON) {
  skipReason = `python missing: app=${APP_PYTHON || 'missing'} lipsync=${LIP_PYTHON || 'missing'}`;
} else if (!MODEL_SOURCE) {
  skipReason = 'Wav2Lip model dir missing (set E2E_LIPSYNC_MODEL_DIR / DEVFLOW_LIP_SYNC_MODEL_DIR)';
} else {
  const missing = REQUIRED_MODELS.filter((file) => !fs.existsSync(path.join(MODEL_SOURCE, file)));
  if (missing.length) skipReason = `Wav2Lip model files missing: ${missing.join(', ')}`;
  else if (!probe(APP_PYTHON, 'import edge_tts, PIL, numpy, pypinyin').ok) skipReason = 'app Python lacks edge_tts/Pillow/numpy/pypinyin';
  else if (!probe(LIP_PYTHON, 'import onnxruntime, numpy, cv2, librosa, PIL').ok) skipReason = 'lip-sync Python lacks onnxruntime/cv2/librosa/PIL';
}

if (enabled && skipReason) {
  console.log(`E2E60REVEAL_SKIP ${skipReason}`);
  const skipped = { measuredAt: new Date().toISOString(), skipped: true, skipReason };
  if (REPORT_PATH) writeJson(REPORT_PATH, skipped);
  if (EVIDENCE_DIR) writeJson(path.join(EVIDENCE_DIR, 'e2e-60s-reveal-report.json'), skipped);
}

const scriptShots = [
  {
    id: 'shot-01',
    purpose: '开场',
    visual: '误区',
    seconds: 8.2,
    text: '先别划走。你的口播没人看，不是不努力，而是每次从零开始，重复造轮子。',
  },
  {
    id: 'shot-02',
    purpose: '方法',
    visual: '四步流程',
    seconds: 9.9,
    text: '第一步，锁定一个人群；第二步，拆出真实痛点；第三步，写成六十秒脚本；第四步，用模板出片。',
  },
  {
    id: 'shot-03',
    purpose: '数据',
    visual: '增长曲线',
    seconds: 12.5,
    text: '一条口播，过去靠灵感要三小时；现在按流程，三十分钟出片，成本还是零。同样的时间，别人还在等灵感，你已经发完三条。',
  },
  {
    id: 'shot-04',
    purpose: '金句',
    visual: '金句观点',
    seconds: 4.9,
    text: '记住这句话：好内容不是灵感，是流程。',
  },
  {
    id: 'shot-05',
    purpose: '案例',
    visual: '传送带',
    seconds: 10.8,
    text: '选题有清单，脚本有结构，画面有模板，一个人也能稳定日更。流程跑顺以后，创意才真正用来决定说什么。',
  },
  {
    id: 'shot-06',
    purpose: '方法',
    visual: '天平',
    seconds: 5.4,
    text: '先做高价值、低难度的事，把重复动作交给流程。',
  },
  {
    id: 'shot-07',
    purpose: '行动',
    visual: '磁铁',
    seconds: 5.9,
    text: '别再等灵感。关注我，每周拆一个能上手的口播方法。',
  },
];

let child;
let serverLog = '';
let lipSyncStatus = null;

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
};

const run = (command, args, timeout = 120_000) => {
  const started = Date.now();
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { ...result, elapsedMs: Date.now() - started, stderr: String(result.stderr || '') };
};

const uploadAvatar = async (imageFile) => {
  const ext = path.extname(imageFile).toLowerCase() || '.jpg';
  const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
  const boundary = '----devflow-t72-reveal-boundary';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n主理人\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\n主理人\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="zhuliren${ext}"\r\nContent-Type: ${mime}\r\n\r\n`),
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
  assert.equal(response.status, 201, `avatar upload failed: ${text.slice(0, 500)}`);
  return data.avatar;
};

const pngInfo = (file) => {
  const buffer = fs.readFileSync(file);
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bytes: buffer.length,
    sha256: sha256Buffer(buffer),
  };
};

const parseTiming = (timingLine) => {
  const parts = {};
  for (const match of timingLine.matchAll(/(配音|插图|人物动画|数字人|口型同步|分镜动画|字幕|合成|整理|总耗时) ([0-9.]+)s/g)) {
    parts[match[1]] = Number(match[2]);
  }
  return parts;
};

// Extract a small RGB frame and measure luminance/colour variance so blank or
// white frames are caught automatically (slides/PPT frames must have content).
const frameStats = (video, atSec) => {
  const result = spawnSync(FFMPEG, [
    '-v', 'error',
    '-ss', atSec.toFixed(3),
    '-i', video,
    '-frames:v', '1',
    '-vf', 'scale=90:160',
    '-f', 'rawvideo',
    '-pix_fmt', 'rgb24',
    '-',
  ], { encoding: null, maxBuffer: 4 * 1024 * 1024, timeout: 60_000, windowsHide: true });
  if (result.status !== 0) {
    return { ok: false, error: String(result.stderr || '').slice(0, 300) };
  }
  const data = result.stdout;
  const pixels = 90 * 160;
  if (!data || data.length !== pixels * 3) return { ok: false, error: `bad frame size ${data?.length || 0}` };
  let sum = 0;
  let sumSq = 0;
  let bright = 0;
  const colors = new Set();
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += l;
    sumSq += l * l;
    if (l > 150) bright += 1;
    colors.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
  }
  const mean = sum / pixels;
  const std = Math.sqrt(Math.max(0, sumSq / pixels - mean * mean));
  return {
    ok: true,
    meanLuma: Number(mean.toFixed(2)),
    stdLuma: Number(std.toFixed(2)),
    brightRatio: Number((bright / pixels).toFixed(4)),
    colorBuckets: colors.size,
  };
};

before(async () => {
  if (!enabled || skipReason) return;
  fs.mkdirSync(MODEL_COPY, { recursive: true });
  for (const file of [...REQUIRED_MODELS, 'SHA256SUMS']) {
    fs.copyFileSync(path.join(MODEL_SOURCE, file), path.join(MODEL_COPY, file));
  }
  const env = {
    ...process.env,
    PORT: String(PORT),
    VOICESTAGE_DATA: DATA,
    DEVFLOW_AUTH_MODE: 'off',
    VOICESTAGE_TOOLS: toolsDir,
    VOICESTAGE_PYTHON: APP_PYTHON,
    FFMPEG_PATH: FFMPEG,
    FFPROBE_PATH: FFPROBE,
    DEVFLOW_LIP_SYNC_PYTHON: LIP_PYTHON,
    DEVFLOW_LIP_SYNC_MODEL_DIR: MODEL_COPY,
    DEVFLOW_LIP_SYNC_CACHE_DIR: LIPSYNC_CACHE,
    DEVFLOW_HEALTH_PROBE_BUDGET_MS: process.env.E2E_REVEAL_HEALTH_BUDGET_MS || '15000',
  };
  delete env.DEVFLOW_LIP_SYNC_FAKE;
  delete env.DEVFLOW_LIP_SYNC_PROVIDER;
  delete env.DEVFLOW_CHROME_PATH;
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const capture = (chunk) => { serverLog = (serverLog + chunk.toString()).slice(-20000); };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);
  for (let attempt = 0; attempt < 240; attempt++) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) break;
    } catch { /* wait */ }
    await sleep(250);
    if (attempt === 239) throw new Error(`server did not become healthy on ${base}: ${serverLog.slice(-1200)}`);
  }
  // Wait for real Wav2Lip readiness (weight hashing/probe) and reveal.js health.
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const bootstrap = await call('GET', '/api/bootstrap');
    lipSyncStatus = bootstrap.data?.health?.lipSync || null;
    const reveal = bootstrap.data?.health?.reveal || null;
    if (lipSyncStatus?.ready && reveal?.ready) return;
    await sleep(1000);
  }
  throw new Error(`Wav2Lip/reveal not ready: lipSync=${JSON.stringify(lipSyncStatus)}; serverLog=${serverLog.slice(-1000)}`);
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
  if (KEEP_DATA && !skipReason) {
    console.log(`E2E60REVEAL_DATA ${DATA}`);
  } else if (!skipReason) {
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  }
});

test('60s reveal.js project renders a 1080x1920 mp4 with steps+quote slides and real Wav2Lip', {
  skip: skipReason || false,
  timeout: TIMEOUT_MS + 300_000,
}, async () => {
  const testStarted = Date.now();
  assert.match(lipSyncStatus.provider || '', /wav2lip/i, `real Wav2Lip provider required: ${JSON.stringify(lipSyncStatus)}`);
  const avatar = await uploadAvatar(IMAGE);
  assert.equal(avatar.kind, 'upload');
  assert.match(avatar.image, /\/media\/avatars\/upload-[0-9a-f]+\.(jpg|jpeg|png)$/i);

  const settings = await call('PUT', '/api/settings', {
    render: {
      fps: 25,
      resolution: '1080p',
      subtitleStyle: 'impact',
      gapSec: 0.32,
      illustrations: true,
      illustrationMode: 'per-shot',
      illustrationCount: 2,
      illustrationExpression: true,
      lipSync: 'on',
      motion: 'rich',
      motionStyle: 'business',
      pptStoryboard: true,
      pptRenderer: 'reveal-js',
    },
    digitalHuman: { provider: 'local', animation: '2d', photoMode: 'wav2lip' },
    tts: { engine: 'auto', rate: 1, volume: 1, fallback: true },
  });
  assert.equal(settings.status, 200, JSON.stringify(settings.data));
  assert.equal(settings.data.settings.render.pptRenderer, 'reveal-js');

  const created = await call('POST', '/api/projects', {
    topic: '好内容不是灵感，是流程',
    title: '好内容不是灵感，是流程',
    platform: '抖音',
    duration: 60,
    ratio: '9:16',
    tone: '干货',
    subtitleStyle: 'impact',
    bgm: 'none',
    avatarId: avatar.id,
    voiceId: VOICE,
    outroEnabled: false,
    speed: 1,
    renderOverrides: { pptRenderer: 'reveal-js' },
    script: {
      title: '好内容不是灵感，是流程',
      tone: '干货',
      persona: '主理人',
      hook: scriptShots[0].text,
      shots: scriptShots.map((shot) => ({ ...shot })),
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data).slice(0, 1000));
  const project = created.data.project;
  const id = project.id;
  assert.deepEqual(project.renderOverrides, { pptRenderer: 'reveal-js' });
  assert.equal(project.avatarId, avatar.id);
  assert.equal(project.voiceId, VOICE);
  assert.equal(project.ratio, '9:16');
  assert.equal(project.subtitleStyle, 'impact');
  assert.equal(project.bgm, 'none');
  const createdAtIllustrations = project.media?.illustrations || [];
  const createdPpt = createdAtIllustrations.filter((item) => String(item.kind || '').startsWith('ppt-'));
  assert.ok(createdPpt.some((item) => item.kind === 'ppt-steps'), `creation includes ppt-steps: ${JSON.stringify(createdAtIllustrations.map((i) => i.kind))}`);
  assert.ok(createdPpt.some((item) => item.kind === 'ppt-quote'), `creation includes ppt-quote: ${JSON.stringify(createdAtIllustrations.map((i) => i.kind))}`);
  for (const item of createdPpt) {
    assert.equal(item.renderer, 'reveal-js');
    assert.equal(item.rendererFallbackReason, undefined);
  }

  const renderStarted = Date.now();
  const queued = await call('POST', `/api/projects/${id}/render`);
  assert.equal(queued.status, 202, JSON.stringify(queued.data));
  const jobId = queued.data.job.id;
  let job;
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    const fetched = await call('GET', `/api/jobs/${jobId}`);
    job = fetched.data?.job;
    if (job && ['done', 'failed', 'canceled', 'interrupted'].includes(job.status)) break;
    await sleep(2000);
  }
  const renderWallMs = Date.now() - renderStarted;
  assert.ok(job, 'render job exists');
  assert.equal(
    job.status,
    'done',
    `render failed: ${job.error || ''}; last logs: ${(job.logs || []).slice(-6).map((line) => line.message).join(' | ')}`,
  );
  assert.equal(job.progress, 100);
  const messages = (job.logs || []).map((line) => line.message);
  const warnings = (job.logs || []).filter((line) => line.level === 'warn');
  const revealLog = messages.find((message) => /reveal\.js 已渲染 2 个 PPT 分镜/.test(message));
  assert.ok(revealLog, `job log must show reveal.js rendering 2 PPT shots: ${JSON.stringify(messages)}`);
  assert.ok(!warnings.some((line) => /reveal\.js/.test(line.message)), `no reveal.js fallback warnings allowed: ${JSON.stringify(warnings)}`);
  assert.ok(!warnings.some((line) => /口型同步失败|回退静态角色/.test(line.message)), `no lip-sync fallback warnings allowed: ${JSON.stringify(warnings)}`);
  const lipStartLog = messages.find((message) => message.includes('口型同步开始：Wav2Lip 照片口型（CPU）'));
  const lipDoneLog = messages.find((message) => message.includes('照片级口型合成完成（Wav2Lip，CPU）'));
  assert.ok(lipStartLog, 'job log shows Wav2Lip start');
  assert.ok(lipDoneLog, 'job log shows Wav2Lip completion');
  assert.ok(!messages.some((message) => /口型同步缓存命中/.test(message)), 'isolated cache must not hit on first render');
  const timingLine = messages.find((message) => message.startsWith('耗时分解：'));
  assert.ok(timingLine, 'job log contains timing breakdown');
  const timingParts = parseTiming(timingLine);
  assert.ok(timingParts['口型同步'] > 0, `lip-sync timing > 0: ${timingLine}`);
  assert.ok(timingParts['总耗时'] > 0, `total timing > 0: ${timingLine}`);

  const detail = await call('GET', `/api/projects/${id}`);
  assert.equal(detail.status, 200);
  const savedProject = detail.data.project;
  const renderedWith = String(savedProject.media?.renderedWith || '');
  assert.match(renderedWith, /reveal\.js/, `renderedWith must include reveal.js: ${renderedWith}`);
  assert.match(renderedWith, /Wav2Lip 照片口型/, `renderedWith must include Wav2Lip: ${renderedWith}`);
  const finalIllustrations = savedProject.media?.illustrations || [];
  const pptEntries = finalIllustrations
    .filter((item) => String(item.kind || '').startsWith('ppt-'))
    .sort((a, b) => a.start - b.start);
  assert.equal(pptEntries.length, 2, `final media has 2 PPT storyboards: ${JSON.stringify(finalIllustrations.map((i) => i.kind))}`);
  assert.deepEqual(pptEntries.map((item) => item.kind).sort(), ['ppt-quote', 'ppt-steps']);
  for (const item of pptEntries) {
    assert.equal(item.renderer, 'reveal-js');
    assert.equal(item.rendererRequested, 'reveal-js');
    assert.equal(item.rendererFallbackReason, undefined);
    assert.match(item.url || '', /\/ppt-shot-\d+\.png\?v=[a-z0-9]+$/);
    assert.ok(item.timeline, `${item.shotId} keeps timeline for audit`);
  }

  const projectDir = path.join(DATA, 'media', 'projects', id);
  const video = path.join(projectDir, 'video.mp4');
  const stats = fs.statSync(video);
  assert.ok(stats.size > 200_000, `video suspiciously small: ${stats.size}`);
  const assets = fs.readdirSync(projectDir).sort();
  for (const required of ['video.mp4', 'poster.jpg', 'subtitles.srt', 'subtitles.ass', 'voice.m4a']) {
    assert.ok(assets.includes(required), `missing artifact ${required}; assets=${JSON.stringify(assets)}`);
  }
  const pptPreviews = [];
  for (const item of pptEntries) {
    const previewFile = path.join(projectDir, `ppt-${item.shotId}.png`);
    assert.ok(fs.existsSync(previewFile), `copied reveal.js preview missing: ${previewFile}`);
    const info = pngInfo(previewFile);
    assert.equal(info.width, 1080);
    assert.equal(info.height, 1920);
    assert.ok(info.bytes > 50_000, `reveal preview too small: ${info.bytes}`);
    pptPreviews.push({ shotId: item.shotId, kind: item.kind, file: previewFile, ...info, start: item.start, end: item.end });
  }

  const ffprobeCmd = [
    '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', video,
  ];
  const probeResult = run(FFPROBE, ffprobeCmd, 120_000);
  assert.equal(probeResult.status, 0, `ffprobe failed: ${probeResult.stderr}`);
  const info = JSON.parse(probeResult.stdout);
  const streams = Array.isArray(info.streams) ? info.streams : [];
  const videoStream = streams.find((stream) => stream.codec_type === 'video');
  const audioStream = streams.find((stream) => stream.codec_type === 'audio');
  assert.ok(videoStream && audioStream, 'video + audio streams present');
  const duration = Number(info.format?.duration || videoStream.duration || 0);
  assert.ok(duration >= 55 && duration <= 65, `duration must be 55-65s, got ${duration}s`);
  assert.equal(Number(videoStream.width), 1080);
  assert.equal(Number(videoStream.height), 1920);
  assert.equal(videoStream.codec_name, 'h264');
  assert.equal(audioStream.codec_name, 'aac');
  assert.ok(Number(audioStream.channels) > 0);
  assert.ok(Number(audioStream.sample_rate) > 0);
  const fpsRational = String(videoStream.avg_frame_rate || videoStream.r_frame_rate || '0/1');
  const [fpsNum, fpsDen] = fpsRational.split('/').map(Number);
  const fps = fpsDen ? fpsNum / fpsDen : Number(fpsRational) || 0;
  assert.ok(Math.abs(fps - 25) < 0.2, `expected 25fps, got ${fps}`);

  const decode = run(FFMPEG, ['-v', 'error', '-i', video, '-f', 'null', '-'], 300_000);
  assert.equal(decode.status, 0, `ffmpeg decode failed: ${decode.stderr}`);
  assert.equal(decode.stderr.trim(), '', `ffmpeg reported decode errors: ${decode.stderr}`);

  // 12-frame evidence plan: opening base frame + mid frame of every shot
  // (7) + enter/late frames for each reveal.js PPT shot (4) = 12.
  const frames = [];
  frames.push({ at: 0.45, shotId: '', kind: 'base', label: 'opening base' });
  for (const item of finalIllustrations.slice().sort((a, b) => a.start - b.start)) {
    const start = Number(item.start) || 0;
    const end = Number(item.end) || start + 1;
    const mid = Math.max(start + 0.5, Math.min(end - 0.5, (start + end) / 2));
    frames.push({ at: round2(Math.min(duration - 0.4, mid)), shotId: item.shotId, kind: item.kind || 'hand-drawn', label: `${item.shotId} ${item.kind || 'hand-drawn'} mid` });
  }
  for (const item of pptEntries) {
    const start = Number(item.start) || 0;
    const end = Number(item.end) || start + 1;
    frames.push({ at: round2(Math.min(duration - 0.4, start + Math.min(1.5, (end - start) * 0.3))), shotId: item.shotId, kind: item.kind, label: `${item.shotId} ${item.kind} enter` });
    frames.push({ at: round2(Math.min(duration - 0.4, end - 0.7)), shotId: item.shotId, kind: item.kind, label: `${item.shotId} ${item.kind} late` });
  }
  frames.sort((a, b) => a.at - b.at);
  const framesDir = path.join(DATA, 'review-frames');
  fs.mkdirSync(framesDir, { recursive: true });
  const frameEvidence = [];
  for (let index = 0; index < frames.length; index++) {
    const frame = frames[index];
    const outFile = path.join(framesDir, `frame-${String(index + 1).padStart(2, '0')}.jpg`);
    const extracted = run(FFMPEG, [
      '-y', '-v', 'error',
      '-ss', frame.at.toFixed(3),
      '-i', video,
      '-frames:v', '1',
      '-vf', 'scale=360:640',
      '-q:v', '2',
      outFile,
    ], 60_000);
    assert.equal(extracted.status, 0, `frame extraction failed at ${frame.at}s: ${extracted.stderr}`);
    assert.ok(fs.existsSync(outFile) && fs.statSync(outFile).size > 3000, `frame ${index + 1} missing/small`);
    const statsFrame = frameStats(video, frame.at);
    assert.equal(statsFrame.ok, true, `frame stats failed: ${statsFrame.error || ''}`);
    assert.ok(statsFrame.stdLuma >= 6, `frame ${frame.label} looks flat/blank (std=${statsFrame.stdLuma})`);
    if (String(frame.kind).startsWith('ppt-')) {
      assert.ok(statsFrame.meanLuma < 235, `PPT frame ${frame.label} looks white (mean=${statsFrame.meanLuma})`);
      assert.ok(statsFrame.stdLuma >= 12, `PPT frame ${frame.label} has low contrast (std=${statsFrame.stdLuma})`);
      assert.ok(statsFrame.brightRatio > 0.01, `PPT frame ${frame.label} lacks bright text pixels`);
    }
    frameEvidence.push({ index: index + 1, ...frame, file: `frames/frame-${String(index + 1).padStart(2, '0')}.jpg`, ...statsFrame });
  }
  assert.equal(frameEvidence.length, 12, 'contact sheet must have 12 frames');

  const contactSheet = path.join(DATA, 'contact-sheet.jpg');
  const sheet = run(FFMPEG, [
    '-y', '-v', 'error',
    '-framerate', '1',
    '-start_number', '1',
    '-i', path.join(framesDir, 'frame-%02d.jpg'),
    '-vf', 'tile=4x3',
    '-frames:v', '1',
    '-q:v', '2',
    contactSheet,
  ], 120_000);
  assert.equal(sheet.status, 0, `contact sheet failed: ${sheet.stderr}`);
  assert.ok(fs.existsSync(contactSheet) && fs.statSync(contactSheet).size > 20_000);

  // Evidence copies (small artifacts only; the >8MB video stays in temp data).
  let evidence = null;
  if (EVIDENCE_DIR) {
    fs.mkdirSync(path.join(EVIDENCE_DIR, 'frames'), { recursive: true });
    for (const frame of frameEvidence) {
      fs.copyFileSync(path.join(framesDir, `frame-${String(frame.index).padStart(2, '0')}.jpg`), path.join(EVIDENCE_DIR, frame.file));
    }
    fs.copyFileSync(contactSheet, path.join(EVIDENCE_DIR, 'contact-sheet.jpg'));
    fs.copyFileSync(path.join(projectDir, 'poster.jpg'), path.join(EVIDENCE_DIR, 'poster.jpg'));
    for (const preview of pptPreviews) {
      const evidenceName = `reveal-${preview.kind.replace(/^ppt-/, '')}.png`;
      fs.copyFileSync(preview.file, path.join(EVIDENCE_DIR, evidenceName));
      preview.evidenceFile = evidenceName;
    }
    evidence = {
      dir: EVIDENCE_DIR,
      contactSheet: 'contact-sheet.jpg',
      poster: 'poster.jpg',
      frames: frameEvidence.map((frame) => frame.file),
      revealPreviews: pptPreviews.map((preview) => preview.evidenceFile),
    };
  }

  const jobLogText = (job.logs || []).map((line) => `${line.at} [${line.level}] ${line.message}`).join('\n');
  const report = {
    measuredAt: new Date().toISOString(),
    test: 'tests/e2e/render-60s-reveal.test.mjs',
    projectId: id,
    jobId,
    dataDir: DATA,
    outputPath: video,
    videoUrl: savedProject.media?.videoUrl || '',
    posterPath: path.join(projectDir, 'poster.jpg'),
    requestedDurationSec: 60,
    projectDurationSec: savedProject.media?.durationSec ?? null,
    durationSec: Number(duration.toFixed(3)),
    renderWallMs,
    renderWallSec: Number((renderWallMs / 1000).toFixed(2)),
    testTotalMs: Date.now() - testStarted,
    sizeBytes: stats.size,
    width: Number(videoStream.width),
    height: Number(videoStream.height),
    fps: Number(fps.toFixed(3)),
    videoCodec: videoStream.codec_name || '',
    pixelFormat: videoStream.pix_fmt || '',
    audioCodec: audioStream.codec_name || '',
    audioChannels: Number(audioStream.channels),
    audioSampleRate: Number(audioStream.sample_rate),
    timingLine,
    timingBreakdownSec: timingParts,
    voiceId: VOICE,
    avatar: {
      id: avatar.id,
      kind: avatar.kind,
      name: avatar.name,
      uploadedImage: IMAGE,
      uploadedImageSha256: sha256File(IMAGE),
    },
    settings: {
      render: settings.data.settings.render,
      projectRenderOverrides: savedProject.renderOverrides,
    },
    renderedWith,
    reveal: {
      requested: 'reveal-js',
      health: (await call('GET', '/api/bootstrap')).data?.health?.reveal || null,
      renderLog: revealLog,
      fallbackWarnings: warnings.filter((line) => /reveal\.js/.test(line.message)).map((line) => line.message),
      previews: pptPreviews,
      frameEvidence: frameEvidence.filter((frame) => String(frame.kind).startsWith('ppt-')),
    },
    lipSync: {
      provider: lipSyncStatus?.provider || '',
      ready: Boolean(lipSyncStatus?.ready),
      startedLog: lipStartLog,
      completedLog: lipDoneLog,
      fallbackWarnings: warnings.filter((line) => /口型同步|回退静态角色/.test(line.message)).map((line) => line.message),
    },
    script: {
      shotCount: scriptShots.length,
      totalChars: scriptShots.reduce((sum, shot) => sum + [...shot.text].length, 0),
      shots: savedProject.script.shots.map((shot) => ({ id: shot.id, purpose: shot.purpose, seconds: shot.seconds, text: shot.text })),
    },
    finalIllustrations: finalIllustrations.map((item) => ({
      shotId: item.shotId,
      kind: item.kind,
      renderer: item.renderer || null,
      rendererRequested: item.rendererRequested || null,
      rendererFallbackReason: item.rendererFallbackReason || null,
      start: item.start,
      end: item.end,
      url: item.url,
      template: item.template || null,
    })),
    frames: frameEvidence,
    decodeCheck: {
      command: 'ffmpeg -v error -i video.mp4 -f null -',
      exitCode: decode.status,
      elapsedMs: decode.elapsedMs,
      stderr: decode.stderr.trim(),
      passed: decode.status === 0 && decode.stderr.trim() === '',
    },
    ffprobe: {
      elapsedMs: probeResult.elapsedMs,
      formatName: info.format?.format_name || '',
      duration: Number(duration.toFixed(3)),
      bitRate: Number(info.format?.bit_rate || 0),
      video: {
        codec: videoStream.codec_name,
        profile: videoStream.profile,
        pixFmt: videoStream.pix_fmt,
        width: Number(videoStream.width),
        height: Number(videoStream.height),
        avgFrameRate: fpsRational,
      },
      audio: {
        codec: audioStream.codec_name,
        channels: Number(audioStream.channels),
        sampleRate: Number(audioStream.sample_rate),
        duration: Number(Number(audioStream.duration || 0).toFixed(3)),
      },
    },
    assets,
    evidence,
    videoKeptInTempData: !evidence || !evidence.video,
    videoCommittable: stats.size < MAX_EVIDENCE_VIDEO_BYTES,
    jobLogLines: (job.logs || []).length,
    jobMessages: messages,
    jobWarnings: warnings.map((line) => line.message),
  };
  console.log(`E2E60REVEAL_RESULT ${JSON.stringify(report)}`);
  if (REPORT_PATH) writeJson(REPORT_PATH, report);
  if (EVIDENCE_DIR) {
    writeJson(path.join(EVIDENCE_DIR, 'e2e-60s-reveal-report.json'), report);
    fs.writeFileSync(path.join(EVIDENCE_DIR, 'e2e-60s-reveal-job-log.txt'), `${jobLogText}\nE2E60REVEAL_RESULT ${JSON.stringify(report)}\n`, 'utf8');
  }
});
