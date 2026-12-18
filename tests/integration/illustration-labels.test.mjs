/**
 * Regression: manually saved illustration labels/scene/expression must survive
 * a real render (previously the pipeline re-planned illustrations and silently
 * replaced hand-edited annotations with auto-extracted labels).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_ILLUSTRATION_LABEL_PORT || 8899);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-illus-label-it-'));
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
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
};

before(async () => {
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), VOICESTAGE_DATA: DATA },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => undefined);
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      if ((await fetch(base + '/api/health')).ok) return;
    } catch { /* wait */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not become healthy');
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

test('manual illustration annotations persist through render', { timeout: 150_000 }, async () => {
  assert.equal((await call('PUT', '/api/settings', {
    render: { resolution: '720p', illustrations: true, illustrationMotion: false },
    digitalHuman: { animation: 'static' },
    tts: { fallback: true },
  })).status, 200);

  const created = await call('POST', '/api/projects', {
    topic: '手动批注持久化测试',
    platform: '抖音',
    duration: 15,
    tone: '干货',
    title: '手动批注持久化测试',
    voiceId: 'vo_huihui',
    outroEnabled: false,
    script: {
      title: '手动批注持久化测试',
      tone: '干货',
      persona: '主理人',
      hook: '为什么你的口播总是留不住人？',
      shots: [
        { id: 'shot_label_1', purpose: '钩子', text: '为什么你的口播总是留不住人？', visual: '开场提问' },
      ],
    },
  });
  assert.equal(created.status, 201);
  const projectId = created.data.project.id;
  const shotId = created.data.project.script.shots[0].id;

  const manual = await call('POST', `/api/projects/${projectId}/illustrations`, {
    shotId,
    scene: 'target',
    labels: ['留不住人'],
    expression: 'focused',
  });
  assert.equal(manual.status, 200);
  assert.deepEqual(manual.data.project.media.illustrations[0].labels, ['留不住人']);
  assert.equal(manual.data.project.media.illustrations[0].scene, 'target');

  const queued = await call('POST', `/api/projects/${projectId}/render`);
  assert.equal(queued.status, 202);
  const jobId = queued.data.job.id;

  let job;
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const fetched = await call('GET', `/api/jobs/${jobId}`);
    job = fetched.data.job;
    if (job && (job.status === 'done' || job.status === 'failed')) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(job);
  assert.equal(job.status, 'done', `render failed: ${job.error || ''}`);

  const project = await call('GET', `/api/projects/${projectId}`);
  const rendered = project.data.project.media.illustrations[0];
  assert.deepEqual(rendered.labels, ['留不住人'], 'manual label must not be replaced by auto extraction');
  assert.equal(rendered.scene, 'target', 'manual scene must survive render');
  assert.equal(rendered.expression, 'focused', 'manual expression must survive render');
  assert.ok(fs.existsSync(path.join(DATA, 'media', 'projects', projectId, 'video.mp4')));
});
