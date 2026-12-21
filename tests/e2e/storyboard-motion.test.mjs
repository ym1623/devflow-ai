/**
 * T-48/T-51 E2E (opt-in with E2E=1): render a short mixed storyboard with one
 * hand-drawn shot + two PPT shots, verifying the motion engine frame pipeline,
 * FFmpeg animated overlays, timeline exports, renderedWith tags and playable
 * output.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const enabled = process.env.E2E === '1';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.E2E_STORYBOARD_PORT || 8915);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-e2e-storyboard-'));
const base = `http://127.0.0.1:${PORT}`;
const TIMEOUT_MS = Number(process.env.E2E_STORYBOARD_TIMEOUT_MS || 600_000);
let child;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

const FFPROBE = findBinary('ffprobe');
const FFMPEG = findBinary('ffmpeg');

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
  const repoAvatars = path.join(root, 'data', 'media', 'avatars');
  if (fs.existsSync(repoAvatars)) {
    for (const name of fs.readdirSync(repoAvatars)) {
      const source = path.join(repoAvatars, name);
      if (fs.statSync(source).isFile()) fs.copyFileSync(source, path.join(dir, 'media', 'avatars', name));
    }
  }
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

before(async () => {
  if (!enabled) return;
  prepareData(DATA);
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
      DEVFLOW_TTS_SIMULATE_EDGE_FAILURE: '1',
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
      lipSync: 'off',
    },
    digitalHuman: { animation: 'static' },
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

test('mixed hand-drawn + PPT storyboard renders a playable motion video', {
  skip: !enabled && 'set E2E=1 to run',
  timeout: TIMEOUT_MS + 60_000,
}, async () => {
  const shots = [
    {
      id: 'shot_story_steps',
      purpose: '方法',
      text: '第一步，先把目标写清楚，再列出三个关键指标。第二步，做一个小样验证核心假设。第三步，复盘数据并放大有效动作。',
      visual: '',
      seconds: 6,
    },
    {
      id: 'shot_story_compare',
      purpose: '案例',
      text: '有人靠日更涨粉，但多数人输在没复盘；一边是持续产出，一边是每次重来。',
      visual: '',
      seconds: 6,
    },
    {
      id: 'shot_story_hook',
      purpose: '钩子',
      text: '为什么你的口播总是留不住人？',
      visual: '',
      seconds: 4,
    },
  ];
  const created = await call('POST', '/api/projects', {
    topic: '分镜动效端到端验证',
    title: '分镜动效端到端验证',
    platform: '抖音',
    duration: 20,
    ratio: '9:16',
    avatarId: 'av_linlan',
    voiceId: 'vo_xiaoxiao',
    outroEnabled: false,
    bgm: 'none',
    script: { title: '分镜动效端到端验证', tone: '干货', persona: '主理人', hook: shots[0].text, shots },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const projectId = created.data.project.id;
  const kinds = created.data.project.media.illustrations.map((item) => item.kind);
  assert.ok(kinds.includes('ppt-steps'), `expected ppt-steps, got ${JSON.stringify(kinds)}`);
  assert.ok(kinds.includes('ppt-compare-cards'), `expected ppt-compare-cards, got ${JSON.stringify(kinds)}`);
  assert.ok(kinds.includes('hand-drawn'), `expected a hand-drawn shot, got ${JSON.stringify(kinds)}`);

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
  assert.equal(job.status, 'done', `render failed: ${job.error || ''}\n${(job.logs || []).map((line) => line.message).join('\n')}`);
  const messages = (job.logs || []).map((line) => line.message);
  assert.ok(messages.some((message) => /分镜动效已生成（\d+ 镜/.test(message)), 'motion summary log present');
  const timingLine = messages.find((message) => message.startsWith('耗时分解：')) || '';
  assert.match(timingLine, /分镜动画 \d+\.\ds/);

  const detail = await call('GET', `/api/projects/${projectId}`);
  const project = detail.data.project;
  assert.match(project.media.renderedWith || '', /PPT 风分镜/);
  assert.match(project.media.renderedWith || '', /分镜动效/);
  for (const item of project.media.illustrations) {
    assert.ok(item.timeline, `${item.shotId} media carries a timeline; logs:\n${messages.filter((line) => /warn|失败|动效|时间轴/.test(line)).join('\n')}`);
    assert.ok(fs.existsSync(path.join(DATA, 'media', 'projects', projectId, `motion-${item.shotId}.json`)), `${item.shotId} motion JSON exported`);
  }
  const video = path.join(DATA, 'media', 'projects', projectId, 'video.mp4');
  assert.ok(fs.existsSync(video) && fs.statSync(video).size > 10_000);
  const probe = spawnSync(FFPROBE, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', video,
  ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
  assert.equal(probe.status, 0, probe.stderr);
  const duration = Number(probe.stdout.trim());
  assert.ok(duration > 10, `video duration should exceed 10s, got ${probe.stdout}`);

  const evidenceDir = process.env.E2E_EVIDENCE_DIR;
  if (evidenceDir) {
    fs.mkdirSync(evidenceDir, { recursive: true });
    for (const name of fs.readdirSync(path.join(DATA, 'media', 'projects', projectId))) {
      if (/^motion-.+\.json$/.test(name)) {
        fs.copyFileSync(
          path.join(DATA, 'media', 'projects', projectId, name),
          path.join(evidenceDir, name),
        );
      }
    }
    const steps = project.media.illustrations.find((item) => item.kind === 'ppt-steps');
    const compare = project.media.illustrations.find((item) => item.kind === 'ppt-compare-cards');
    const handDrawn = project.media.illustrations.find((item) => item.kind === 'hand-drawn');
    const midOf = (item, fallback, fraction = 0.5) => (item ? item.start + (item.end - item.start) * fraction : fallback);
    const times = [
      2,
      midOf(steps, 6, 0.8),
      midOf(compare, Math.max(7, Math.round(duration * 0.45)), 0.65),
      midOf(handDrawn, Math.round(duration - 1.5)),
    ];
    const frames = [];
    for (let index = 0; index < times.length; index++) {
      const out = path.join(evidenceDir, `frame-${index + 1}.jpg`);
      const extract = spawnSync(FFMPEG, [
        '-y', '-v', 'error', '-ss', String(times[index]), '-i', video,
        '-frames:v', '1', '-vf', 'scale=360:-2', out,
      ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
      if (extract.status === 0) frames.push(`${path.basename(out)}@${times[index]}s`);
    }
    fs.writeFileSync(path.join(evidenceDir, 'e2e-summary.txt'), [
      `projectId=${projectId}`,
      `videoDuration=${duration}`,
      `videoBytes=${fs.statSync(video).size}`,
      `renderedWith=${project.media.renderedWith}`,
      `illustrationKinds=${project.media.illustrations.map((item) => item.kind).join(',')}`,
      `timing=${timingLine}`,
      `motionLog=${messages.find((message) => /分镜动效已生成/.test(message)) || ''}`,
      `frames=${frames.join(', ')}`,
      `serverLogs=${messages.filter((line) => /分镜|手绘|PPT|耗时/.test(line)).join(' || ')}`,
      '',
    ].join('\n'), 'utf8');
  }
});
