/**
 * M3 review item coverage (opt-in E2E=1): uploaded photo lip-sync driver path
 * (renderDriverVideo) combined with animated PPT storyboard overlays, PiP,
 * full-screen illustration transition and outro overlay; asserts frame pixels
 * for full-screen driver, PiP green driver thumbnail, dark PPT center and dark
 * outro CTA band.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const enabled = process.env.E2E === '1';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.E2E_DRIVER_STORYBOARD_PORT || 8916);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-e2e-driver-storyboard-'));
const MODEL_DIR = path.join(DATA, 'models', 'wav2lip-onnx-hq');
const base = `http://127.0.0.1:${PORT}`;
const TIMEOUT_MS = Number(process.env.E2E_DRIVER_STORYBOARD_TIMEOUT_MS || 300_000);
let child;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const findBinary = (name) => {
  const envKey = name === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH';
  const candidates = [
    process.env[envKey],
    path.join(root, '.tools', 'ffmpeg', 'bin', `${name}.exe`),
    path.join(root, '.tools', 'ffmpeg', `${name}.exe`),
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
  fs.mkdirSync(path.join(dir, 'media', 'projects'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'avatars', 'placeholder.png'), '');
  fs.writeFileSync(path.join(dir, 'media', 'bgm', 'placeholder.wav'), '');
  const repoBackgrounds = path.join(root, 'data', 'media', 'backgrounds');
  if (fs.existsSync(repoBackgrounds)) {
    fs.cpSync(repoBackgrounds, path.join(dir, 'media', 'backgrounds'), { recursive: true });
  }
  const fallbackBg = path.join(dir, 'media', 'backgrounds', 'bg-impact.png');
  if (!fs.existsSync(fallbackBg)) {
    fs.mkdirSync(path.dirname(fallbackBg), { recursive: true });
    const result = spawnSync(FFMPEG, [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x14161a:s=720x1280', '-frames:v', '1', fallbackBg,
    ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
  }
};

const writeModels = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (const file of ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx']) {
    const content = Buffer.from(`driver-storyboard-model-${file}`);
    fs.writeFileSync(path.join(dir, file), content);
    lines.push(`${sha256(content)}  ${file}`);
  }
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), `${lines.join('\n')}\n`);
};

const makeAvatarPng = (file) => {
  const result = spawnSync(FFMPEG, [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x2244cc:s=720x960', '-frames:v', '1', file,
  ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
};

const uploadAvatar = async (imageFile) => {
  const boundary = '----devflow-driver-storyboard-boundary';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n驱动测试照片\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\n口播\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="avatar.png"\r\nContent-Type: image/png\r\n\r\n`),
    fs.readFileSync(imageFile),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const response = await fetch(`${base}/api/avatars`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: payload,
  });
  const text = await response.text();
  assert.equal(response.status, 201, text);
  return JSON.parse(text).avatar;
};

const probeDuration = (video) => {
  const probe = spawnSync(FFPROBE, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', video,
  ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
  assert.equal(probe.status, 0, probe.stderr);
  return Number(probe.stdout.trim());
};

const sampleColor = (video, atSec, crop) => {
  const result = spawnSync(FFMPEG, [
    '-v', 'error', '-ss', String(atSec), '-i', video, '-frames:v', '1',
    '-vf', `crop=${crop},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
  ], { windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, String(result.stderr));
  assert.equal(result.stdout.length, 3, `expected one RGB pixel, got ${result.stdout.length}`);
  return { r: result.stdout[0], g: result.stdout[1], b: result.stdout[2] };
};

before(async () => {
  if (!enabled) return;
  prepareData(DATA);
  writeModels(MODEL_DIR);
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
      DEVFLOW_TTS_SIMULATE_EDGE_FAILURE: '1',
      DEVFLOW_LIP_SYNC_FAKE: 'ok',
      DEVFLOW_LIP_SYNC_MODEL_DIR: MODEL_DIR,
      DEVFLOW_LIP_SYNC_CACHE_DIR: path.join(DATA, 'lipsync-cache'),
      DEVFLOW_LIP_SYNC_STUB_COUNT_FILE: path.join(DATA, 'lipsync-count.txt'),
    },
    stdio: 'ignore',
  });
  for (let attempt = 0; attempt < 240; attempt++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break;
    } catch { /* wait */ }
    await sleep(250);
  }
  const saved = await call('PUT', '/api/settings', {
    render: {
      resolution: '720p',
      illustrations: true,
      motion: 'rich',
      motionStyle: 'auto',
      pptStoryboard: true,
      lipSync: 'auto',
      gapSec: 0.2,
      outroSeconds: 1.6,
    },
    digitalHuman: { provider: 'local' },
    tts: { fallback: true },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
});

after(async () => {
  if (!enabled) return;
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('driver lip-sync path renders animated PPT overlay, PiP and outro into a playable video', {
  skip: !enabled && 'set E2E=1 to run',
  timeout: TIMEOUT_MS + 60_000,
}, async () => {
  const avatarFile = path.join(DATA, 'avatar.png');
  makeAvatarPng(avatarFile);
  const avatar = await uploadAvatar(avatarFile);
  const text = '第一步，先把目标写清楚。第二步，再做一个小样。第三步，复盘再放大。';
  const created = await call('POST', '/api/projects', {
    topic: '驱动口型与分镜动效合成验证',
    title: '驱动口型与分镜动效合成验证',
    platform: '抖音',
    duration: 20,
    ratio: '9:16',
    avatarId: avatar.id,
    voiceId: 'vo_xiaoxiao',
    outroEnabled: true,
    outroText: '关注我，每周拆一个方法',
    bgm: 'none',
    script: {
      title: '驱动口型与分镜动效合成验证',
      tone: '干货',
      persona: '主理人',
      hook: text,
      shots: [{ id: 'shot_driver_1', purpose: '方法', text, visual: '', seconds: 6 }],
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const projectId = created.data.project.id;
  const illustration = created.data.project.media.illustrations[0];
  assert.equal(illustration.kind, 'ppt-steps');
  assert.ok(illustration.timeline);

  const queued = await call('POST', `/api/projects/${projectId}/render`);
  assert.equal(queued.status, 202, JSON.stringify(queued.data));
  const jobId = queued.data.job.id;
  const deadline = Date.now() + TIMEOUT_MS;
  let job;
  while (Date.now() < deadline) {
    const fetched = await call('GET', `/api/jobs/${jobId}`);
    job = fetched.data.job;
    if (job && ['done', 'failed', 'canceled'].includes(job.status)) break;
    await sleep(1000);
  }
  assert.ok(job, 'job exists');
  const messages = (job.logs || []).map((line) => line.message);
  assert.equal(job.status, 'done', `render failed: ${job.error || ''}\n${messages.join('\n')}`);
  assert.ok(messages.some((message) => /照片级口型合成完成/.test(message)), 'driver lip-sync ran');
  assert.ok(messages.some((message) => /分镜动效已生成（1 镜/.test(message)), 'storyboard motion ran');
  const timingLine = messages.find((message) => message.startsWith('耗时分解：')) || '';
  assert.match(timingLine, /口型同步 \d+\.\ds/);
  assert.match(timingLine, /分镜动画 \d+\.\ds/);

  const detail = await call('GET', `/api/projects/${projectId}`);
  const project = detail.data.project;
  assert.match(project.media.renderedWith || '', /Wav2Lip 照片口型/);
  assert.match(project.media.renderedWith || '', /PPT 风分镜/);
  const video = path.join(DATA, 'media', 'projects', projectId, 'video.mp4');
  assert.ok(fs.existsSync(video) && fs.statSync(video).size > 10_000);
  const duration = probeDuration(video);
  assert.ok(duration > 2, `video duration should exceed 2s, got ${duration}`);
  const start = Number(illustration.start) || 0.9;
  const end = Math.max(start + 0.8, Number(illustration.end) || duration);
  const tFull = Math.max(0.3, Math.min(0.75, start - 0.15));
  const tPiP = start + Math.max(0.5, (end - start) * 0.4);
  const tOutro = duration - 0.35;

  // 1) Before the illustration window, the full frame is the fake green driver video.
  const full = sampleColor(video, tFull, '720:1280:0:0');
  assert.ok(full.g > full.r + 25 && full.g > full.b + 25 && full.g > 70,
    `full-screen driver frame should be green before illustration, got ${JSON.stringify(full)} at ${tFull}s`);

  // 2) During the illustration window: PPT dark card in the center, green lip-sync PiP top-right.
  const pip = sampleColor(video, tPiP, '144:256:556:64');
  assert.ok(pip.g > pip.r + 25 && pip.g > pip.b + 25 && pip.g > 60,
    `PiP region should show the green driver video, got ${JSON.stringify(pip)} at ${tPiP}s`);
  const center = sampleColor(video, tPiP, '200:160:260:520');
  assert.ok(center.g < center.r + 35 && center.g < 110,
    `PPT overlay center should not be the green full-screen driver, got ${JSON.stringify(center)} at ${tPiP}s`);

  // 3) Outro band: dark CTA panel over the center at the end of the video.
  const outro = sampleColor(video, tOutro, '60:40:80:500');
  assert.ok(Math.max(outro.r, outro.g, outro.b) < 70,
    `outro CTA band should be dark overlay, got ${JSON.stringify(outro)} at ${tOutro}s`);

  const evidenceDir = process.env.E2E_DRIVER_EVIDENCE_DIR;
  if (evidenceDir) {
    fs.mkdirSync(evidenceDir, { recursive: true });
    for (const name of fs.readdirSync(path.join(DATA, 'media', 'projects', projectId))) {
      if (/^motion-.+\.json$/.test(name)) {
        fs.copyFileSync(
          path.join(DATA, 'media', 'projects', projectId, name),
          path.join(evidenceDir, `driver-${name}`),
        );
      }
    }
    const times = [['full', tFull], ['pip', tPiP], ['outro', tOutro]];
    const frames = [];
    for (const [label, at] of times) {
      const out = path.join(evidenceDir, `driver-frame-${label}.jpg`);
      const extract = spawnSync(FFMPEG, [
        '-y', '-v', 'error', '-ss', String(at), '-i', video,
        '-frames:v', '1', '-vf', 'scale=360:-2', out,
      ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
      if (extract.status === 0) frames.push(`${path.basename(out)}@${Number(at).toFixed(2)}s`);
    }
    fs.writeFileSync(path.join(evidenceDir, 'driver-e2e-summary.txt'), [
      `projectId=${projectId}`,
      `videoDuration=${duration}`,
      `videoBytes=${fs.statSync(video).size}`,
      `renderedWith=${project.media.renderedWith}`,
      `illustration=${illustration.kind} start=${illustration.start} end=${illustration.end}`,
      `timing=${timingLine}`,
      `fullFrame=${JSON.stringify(full)} @${tFull.toFixed(2)}s`,
      `pipRegion=${JSON.stringify(pip)} @${tPiP.toFixed(2)}s`,
      `centerRegion=${JSON.stringify(center)} @${tPiP.toFixed(2)}s`,
      `outroRegion=${JSON.stringify(outro)} @${tOutro.toFixed(2)}s`,
      `frames=${frames.join(', ')}`,
      '',
    ].join('\n'), 'utf8');
  }
});
