/**
 * T-38: simulate Edge TTS failure and verify the pipeline degrades to a local
 * offline engine, still renders a real video, and reports the degraded state
 * in /api/health and job logs.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_TTS_FALLBACK_PORT || 8897);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-tts-fallback-it-'));
const base = `http://127.0.0.1:${PORT}`;
let child;

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data };
};

const waitForHealth = async () => {
  for (let attempt = 0; attempt < 360; attempt++) {
    try {
      if ((await fetch(base + '/api/health')).ok) return;
    } catch { /* wait */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not become healthy');
};

before(async () => {
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_TTS_SIMULATE_EDGE_FAILURE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => undefined);
  await waitForHealth();
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('health exposes local fallback availability and runtime TTS status shape', async () => {
  const { status, data } = await call('GET', '/api/health');
  assert.equal(status, 200);
  assert.equal(typeof data.tts.edge, 'boolean');
  assert.equal(typeof data.tts.local.available, 'boolean');
  assert.ok(['sapi', 'espeak', 'none'].includes(data.tts.local.provider));
  assert.equal(data.tts.retries, 1);
  assert.ok(data.tts.runtime);
  assert.equal(typeof data.tts.runtime.degraded, 'boolean');
});

test('Edge failure degrades to local TTS and still renders a video with degraded logs', { timeout: 150_000 }, async () => {
  // Avoid slow optional stages and offline network dependencies.
  const settings = await call('PUT', '/api/settings', {
    render: { resolution: '720p', illustrations: false, illustrationMotion: false },
    digitalHuman: { animation: 'static' },
    tts: { fallback: true },
  });
  assert.equal(settings.status, 200);
  const localBefore = await call('GET', '/api/health');
  assert.equal(
    localBefore.data.tts.local.available,
    true,
    'a local offline TTS provider must be available (SAPI on Windows / espeak-ng on Linux)',
  );

  const created = await call('POST', '/api/projects', {
    topic: '离线配音兜底测试',
    platform: '抖音',
    duration: 15,
    tone: '干货',
    title: '离线配音兜底测试',
    voiceId: 'vo_xiaoxiao',
    outroEnabled: false,
    script: {
      title: '离线配音兜底测试',
      tone: '干货',
      persona: '主理人',
      hook: '这是一段离线配音兜底测试。',
      shots: [
        { id: 'shot_tts_1', purpose: '钩子', text: '这是一段离线配音兜底测试。', visual: '测试', seconds: 1.5 },
      ],
    },
  });
  assert.equal(created.status, 201);
  const id = created.data.project.id;
  const queued = await call('POST', `/api/projects/${id}/render`);
  assert.equal(queued.status, 202);
  const jobId = queued.data.job.id;

  let job;
  const deadline = Date.now() + 130_000;
  while (Date.now() < deadline) {
    const fetched = await call('GET', `/api/jobs/${jobId}`);
    job = fetched.data.job;
    if (job && (job.status === 'done' || job.status === 'failed')) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(job);
  assert.equal(job.status, 'done', `degraded render failed: ${job.error || ''}`);
  const messages = job.logs.map((line) => line.message);
  assert.ok(messages.some((message) => /已降级到本地离线 TTS/.test(message)), 'fallback warning is logged');
  assert.ok(messages.some((message) => /配音引擎状态：provider=(sapi|espeak) · 重试 1 次 · 降级=是/.test(message)), 'summary log has provider/retries/degraded');
  assert.ok(messages.some((message) => /provider=(sapi|espeak)/.test(message) && /尝试 2 次/.test(message)));
  assert.ok(fs.existsSync(path.join(DATA, 'media', 'projects', id, 'video.mp4')), 'video produced after degrade');

  const health = await call('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.tts.runtime.degraded, true);
  assert.ok(['sapi', 'espeak'].includes(health.data.tts.runtime.provider));
  assert.equal(health.data.tts.runtime.attempts, 2);
  assert.equal(health.data.tts.runtime.retries, 1);
  assert.match(health.data.tts.runtime.reason, /模拟故障|不可用/);
});
