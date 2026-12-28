/**
 * End-to-end: create a 60s project, render it with the real media pipeline and
 * assert the artifacts. Slow (minutes) — opt in with E2E=1.
 *
 *   E2E=1 node --test tests/e2e/render-60s.test.mjs
 *
 * Uses the local Windows SAPI voice (`vo_huihui`) so the test never depends on
 * external network access. Isolated temp data dir and port (default 8893).
 * Optional:
 *   E2E_60_REPORT_PATH   write the measured JSON report to this file
 *   E2E_60_EVIDENCE_DIR  save poster.jpg + a contact sheet of the final mp4
 *   E2E_60_KEEP_DATA=1   keep the temp data dir (printed in the log)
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
const PORT = Number(process.env.E2E_60_PORT || 8893);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-e2e-60s-'));
const base = `http://127.0.0.1:${PORT}`;
const TIMEOUT_MS = Number(process.env.E2E_60_TIMEOUT_MS || 1_200_000);
const FFMPEG = process.env.FFMPEG_PATH || path.join(root, '.tools', 'ffmpeg', 'bin', 'ffmpeg.exe');
const FFPROBE = process.env.FFPROBE_PATH || path.join(root, '.tools', 'ffmpeg', 'bin', 'ffprobe.exe');

let child;

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, data: await response.json() };
};

const run = (command, args, timeout) => {
  const started = Date.now();
  const result = spawnSync(command, args, { encoding: 'utf8', timeout, windowsHide: true });
  return { ...result, elapsedMs: Date.now() - started };
};

before(async () => {
  if (!enabled) return;
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), VOICESTAGE_DATA: DATA },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr?.on('data', () => undefined);
  for (let attempt = 0; attempt < 240; attempt++) {
    try {
      if ((await fetch(base + '/api/health')).ok) return;
    } catch {
      /* keep waiting */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not become healthy');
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
  if (process.env.E2E_60_KEEP_DATA === '1') {
    console.log(`E2E60_DATA ${DATA}`);
  } else {
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('a 60s project renders to a playable mp4 with audio', { skip: !enabled && 'set E2E=1 to run', timeout: TIMEOUT_MS + 240_000 }, async () => {
  const testStarted = Date.now();
  const created = await call('POST', '/api/projects', {
    topic: '60秒端到端渲染验证',
    platform: '抖音',
    duration: 60,
    tone: '干货',
    title: '60秒端到端渲染验证',
    voiceId: process.env.E2E_60_VOICE || 'vo_huihui',
  });
  assert.equal(created.status, 201);
  const project = created.data.project;
  assert.equal(project.targetDuration, 60);
  const id = project.id;

  const renderStarted = Date.now();
  const queued = await call('POST', `/api/projects/${id}/render`);
  assert.equal(queued.status, 202);

  const deadline = Date.now() + TIMEOUT_MS;
  let job;
  while (Date.now() < deadline) {
    const jobs = await call('GET', '/api/jobs');
    job = jobs.data.items.find((item) => item.projectId === id);
    if (job && (job.status === 'done' || job.status === 'failed')) break;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  const renderWallMs = Date.now() - renderStarted;
  assert.ok(job, 'a render job was created');
  assert.equal(job.status, 'done', `render failed: ${job.error || ''}`);
  assert.equal(job.progress, 100);
  const timingLine = job.logs.map((line) => line.message).find((message) => message.startsWith('耗时分解：'));
  assert.ok(timingLine, 'job log contains the pipeline timing breakdown');
  assert.match(timingLine, /配音 .*插图 .*人物动画 .*合成 .*总耗时/);

  const fetched = await call('GET', `/api/projects/${id}`);
  assert.ok(fetched.data.project.media.videoUrl, 'video url recorded on the project');
  assert.match(fetched.data.project.media.videoUrl, /\/video\.mp4\?v=[a-z0-9]+$/);
  assert.match(fetched.data.project.media.posterUrl, /\/poster\.jpg\?v=[a-z0-9]+$/);
  assert.match(fetched.data.project.media.assUrl, /\/subtitles\.ass\?v=[a-z0-9]+$/);
  assert.ok(fetched.data.project.media.illustrations.every((item) => /\?v=[a-z0-9]+/.test(item.url)));

  const projectDir = path.join(DATA, 'media', 'projects', id);
  const video = path.join(projectDir, 'video.mp4');
  const stats = fs.statSync(video);
  assert.ok(stats.size > 200_000, `video is suspiciously small: ${stats.size} bytes`);

  const assets = fs.readdirSync(projectDir);
  assert.ok(assets.includes('subtitles.srt'));
  assert.ok(assets.includes('subtitles.ass'));
  assert.match(fs.readFileSync(path.join(projectDir, 'subtitles.ass'), 'utf8'), /\[Script Info\]/);
  assert.ok(assets.filter((name) => name.startsWith('illustration-')).length > 0);

  // Container/stream metadata: duration >= 55s, video + audio track present.
  const probe = run(FFPROBE, [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    video,
  ], 60_000);
  assert.equal(probe.status, 0, `ffprobe failed: ${probe.stderr}`);
  const info = JSON.parse(probe.stdout);
  const streams = Array.isArray(info.streams) ? info.streams : [];
  const videoStream = streams.find((stream) => stream.codec_type === 'video');
  const audioStream = streams.find((stream) => stream.codec_type === 'audio');
  assert.ok(videoStream, 'output mp4 has a video stream');
  assert.ok(audioStream, 'output mp4 has an audio stream');
  const duration = Number(info.format?.duration || videoStream.duration || 0);
  assert.ok(Number.isFinite(duration) && duration >= 55, `expected >=55s video, got ${duration}s`);
  assert.ok(Number(videoStream.width) > 0 && Number(videoStream.height) > 0, 'video stream has dimensions');
  assert.ok(Number(audioStream.channels) > 0 && Number(audioStream.sample_rate) > 0, 'audio stream has channels/sample rate');
  const fpsRational = String(videoStream.avg_frame_rate || videoStream.r_frame_rate || '0/1');
  const [fpsNum, fpsDen] = fpsRational.split('/').map(Number);
  const fps = fpsDen ? fpsNum / fpsDen : Number(fpsRational) || 0;

  // Full decode: proves the mp4 is actually playable from start to end.
  const decode = run(FFMPEG, ['-v', 'error', '-i', video, '-f', 'null', '-'], 240_000);
  assert.equal(decode.status, 0, `ffmpeg decode failed: ${decode.stderr}`);
  assert.equal(String(decode.stderr || '').trim(), '', `ffmpeg reported decode errors: ${decode.stderr}`);

  const report = {
    measuredAt: new Date().toISOString(),
    projectId: id,
    requestedDurationSec: 60,
    projectDurationSec: fetched.data.project.media.durationSec ?? null,
    renderWallMs,
    renderWallSec: Number((renderWallMs / 1000).toFixed(2)),
    testTotalMs: Date.now() - testStarted,
    sizeBytes: stats.size,
    durationSec: Number(duration.toFixed(3)),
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
    logLines: job.logs.length,
    ffprobeMs: probe.elapsedMs,
    decodeCheckMs: decode.elapsedMs,
    assets: assets.filter((name) => !name.endsWith('.tmp')).sort(),
    voiceId: project.voiceId,
  };
  console.log(`E2E60_RESULT ${JSON.stringify(report)}`);

  if (process.env.E2E_60_REPORT_PATH) {
    fs.mkdirSync(path.dirname(process.env.E2E_60_REPORT_PATH), { recursive: true });
    fs.writeFileSync(process.env.E2E_60_REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  if (process.env.E2E_60_EVIDENCE_DIR) {
    const dir = process.env.E2E_60_EVIDENCE_DIR;
    fs.mkdirSync(dir, { recursive: true });
    const sheet = path.join(dir, '60s-contact-sheet.jpg');
    const contact = run(FFMPEG, [
      '-y', '-v', 'error',
      '-i', video,
      '-vf', 'fps=1/8,scale=270:-2,tile=4x2',
      '-frames:v', '1',
      sheet,
    ], 60_000);
    assert.equal(contact.status, 0, `contact sheet failed: ${contact.stderr}`);
    const poster = path.join(projectDir, 'poster.jpg');
    if (fs.existsSync(poster)) fs.copyFileSync(poster, path.join(dir, '60s-poster.jpg'));
  }
});
