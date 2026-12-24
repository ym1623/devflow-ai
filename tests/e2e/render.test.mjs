/**
 * End-to-end: create a project, render it with the real media pipeline and
 * assert the artifacts. Slow (minutes) — opt in with E2E=1.
 *
 *   E2E=1 node --test tests/e2e
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const enabled = process.env.E2E === '1';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.E2E_PORT || 8892);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-e2e-'));
const base = `http://127.0.0.1:${PORT}`;
const TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_MS || 900_000);

let child;

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, data: await response.json() };
};

before(async () => {
  if (!enabled) return;
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), VOICESTAGE_DATA: DATA },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => undefined);
  for (let attempt = 0; attempt < 120; attempt++) {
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
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('a project renders to a playable mp4', { skip: !enabled && 'set E2E=1 to run', timeout: TIMEOUT_MS + 60_000 }, async () => {
  const created = await call('POST', '/api/projects', {
    topic: '端到端渲染验证',
    platform: '抖音',
    duration: 30,
    tone: '干货',
    title: '端到端渲染验证',
  });
  assert.equal(created.status, 201);
  const id = created.data.project.id;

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
  assert.ok(job, 'a render job was created');
  assert.equal(job.status, 'done', `render failed: ${job.error || ''}`);
  assert.equal(job.progress, 100);
  const timingLine = job.logs.map((line) => line.message).find((message) => message.startsWith('耗时分解：'));
  assert.ok(timingLine, 'job log contains the pipeline timing breakdown');
  assert.match(timingLine, /配音 .*插图 .*人物动画 .*合成 .*总耗时/);

  const project = await call('GET', `/api/projects/${id}`);
  assert.ok(project.data.project.media.videoUrl, 'video url recorded on the project');
  assert.match(project.data.project.media.videoUrl, /\/video\.mp4\?v=[a-z0-9]+$/, 'video URL carries the render version');
  assert.match(project.data.project.media.posterUrl, /\/poster\.jpg\?v=[a-z0-9]+$/, 'poster URL carries the render version');
  assert.match(project.data.project.media.assUrl, /\/subtitles\.ass\?v=[a-z0-9]+$/, 'ASS subtitle URL carries the render version');
  assert.ok(project.data.project.media.illustrations.every((item) => /\?v=[a-z0-9]+/.test(item.url)), 'illustration URLs carry the render version');

  const video = path.join(DATA, 'media', 'projects', id, 'video.mp4');
  const stats = fs.statSync(video);
  assert.ok(stats.size > 100_000, `video is suspiciously small: ${stats.size} bytes`);

  const assets = fs.readdirSync(path.join(DATA, 'media', 'projects', id));
  assert.ok(assets.includes('subtitles.srt'));
  assert.ok(assets.includes('subtitles.ass'));
  assert.match(fs.readFileSync(path.join(DATA, 'media', 'projects', id, 'subtitles.ass'), 'utf8'), /\[Script Info\]/);
  assert.ok(assets.filter((name) => name.startsWith('illustration-')).length > 0);
});
