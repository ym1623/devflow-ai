/**
 * T-32: startup recovery of jobs left running/queued by a previous process,
 * retry of the recovered job, and the timing breakdown written to job logs.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_RECOVERY_PORT || 8895);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-recovery-it-'));
const base = `http://127.0.0.1:${PORT}`;

let firstChild;
let child;
let stdout = '';
let projectId = '';
let runningJobId = '';
let queuedJobId = '';
let completedJobId = '';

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
    } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not become healthy');
};

const waitForExit = (proc) => new Promise((resolve) => {
  if (proc.exitCode !== null) return resolve();
  proc.once('exit', () => resolve());
});

const startServer = (extraEnv = {}) => {
  const proc = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), VOICESTAGE_DATA: DATA, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  stdout = '';
  proc.stdout.on('data', (chunk) => (stdout += chunk.toString()));
  proc.stderr.on('data', () => undefined);
  return proc;
};

const stopServer = async (proc) => {
  if (!proc || proc.exitCode !== null) return;
  proc.kill();
  await Promise.race([
    waitForExit(proc),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
};

before(async () => {
  firstChild = startServer();
  await waitForHealth();
  const created = await call('POST', '/api/projects', {
    topic: '重启恢复测试',
    platform: '抖音',
    duration: 30,
    tone: '干货',
    title: '重启恢复测试',
  });
  assert.equal(created.status, 201);
  projectId = created.data.project.id;
  await stopServer(firstChild);

  // Simulate a database left behind by a crashed/redeployed process.
  const db = new DatabaseSync(path.join(DATA, 'voicestage.db'));
  const now = new Date().toISOString();
  const insertJob = db.prepare(
    `INSERT INTO jobs (id, project_id, type, status, stage, progress, logs_json, error, created_at, started_at, finished_at)
     VALUES (?, ?, 'render', ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  runningJobId = 'job_running_recovered';
  insertJob.run(
    runningJobId, projectId, 'running', '画面渲染', 63,
    JSON.stringify([{ at: now, level: 'info', message: '开始处理' }]),
    null, now, now, null,
  );
  queuedJobId = 'job_queued_recovered';
  insertJob.run(
    queuedJobId, projectId, 'queued', '排队中', 1,
    JSON.stringify([{ at: now, level: 'info', message: '任务已创建，等待队列' }]),
    null, now, null, null,
  );
  completedJobId = 'job_done_untouched';
  insertJob.run(
    completedJobId, projectId, 'done', '已完成', 100,
    JSON.stringify([{ at: now, level: 'success', message: '成片已生成' }]),
    null, now, now, now,
  );
  db.prepare("UPDATE projects SET status = 'rendering', error = NULL WHERE id = ?").run(projectId);
  // Empty script makes the retried pipeline fail fast without spawning media tools.
  db.prepare("UPDATE projects SET script_json = ? WHERE id = ?").run(
    JSON.stringify({ title: '', tone: '干货', persona: '', hook: '', shots: [] }),
    projectId,
  );
  db.close();

  child = startServer({ VOICESTAGE_LOG: '1' });
  await waitForHealth();
});

after(async () => {
  await stopServer(firstChild);
  await stopServer(child);
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('startup marks stale running/queued jobs as interrupted', async () => {
  const running = await call('GET', `/api/jobs/${runningJobId}`);
  assert.equal(running.status, 200);
  assert.equal(running.data.job.status, 'interrupted');
  assert.equal(running.data.job.stage, '已中断');
  assert.match(running.data.job.error, /中断/);
  assert.ok(running.data.job.finishedAt, 'finishedAt is stamped');
  const lastLog = running.data.job.logs.at(-1);
  assert.match(lastLog.message, /重试/);

  const queued = await call('GET', `/api/jobs/${queuedJobId}`);
  assert.equal(queued.data.job.status, 'interrupted');

  const done = await call('GET', `/api/jobs/${completedJobId}`);
  assert.equal(done.data.job.status, 'done', 'finished jobs are untouched');
});

test('the stuck project is released from rendering', async () => {
  const { status, data } = await call('GET', `/api/projects/${projectId}`);
  assert.equal(status, 200);
  assert.equal(data.project.status, 'failed');
  assert.match(data.project.error, /中断/);
});

test('structured JSON recovery log is emitted when VOICESTAGE_LOG=1', () => {
  const lines = stdout.split(/\r?\n/).filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
  const recovery = lines.find((line) => line.kind === 'recovery');
  assert.ok(recovery, 'a recovery JSON line was logged');
  assert.equal(recovery.jobs, 2);
  assert.ok(Array.isArray(recovery.jobIds));
  assert.ok(recovery.jobIds.includes(runningJobId));
});

test('an interrupted job can be retried', async () => {
  const retried = await call('POST', `/api/jobs/${runningJobId}/retry`);
  assert.equal(retried.status, 202);
  const next = retried.data.job;
  assert.ok(next.id && next.id !== runningJobId);
  assert.equal(next.status, 'queued');
  let job = next;
  for (let attempt = 0; attempt < 80; attempt++) {
    const fetched = await call('GET', `/api/jobs/${next.id}`);
    job = fetched.data.job;
    if (job.status === 'failed' || job.status === 'done') break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(job.status, 'failed');
  assert.match(job.error, /脚本为空/, 'the retried job actually ran the pipeline');
});

test('a rendered job log contains the timing breakdown', { timeout: 120_000 }, async () => {
  // Disable the slow optional stages so this stays a fast integration render.
  const settings = await call('PUT', '/api/settings', {
    render: {
      resolution: '720p',
      illustrations: false,
      illustrationMotion: false,
    },
    digitalHuman: { animation: 'static' },
  });
  assert.equal(settings.status, 200);

  const created = await call('POST', '/api/projects', {
    topic: '耗时分解测试',
    platform: '抖音',
    duration: 15,
    tone: '干货',
    title: '耗时分解测试',
    voiceId: 'vo_huihui',
    outroEnabled: false,
    script: {
      title: '耗时分解测试',
      tone: '干货',
      persona: '主理人',
      hook: '一句话验证耗时分解。',
      shots: [
        { id: 'shot_timing_1', purpose: '钩子', text: '一句话验证耗时分解。', visual: '测试', seconds: 1.5 },
      ],
    },
  });
  assert.equal(created.status, 201);
  const id = created.data.project.id;

  const queued = await call('POST', `/api/projects/${id}/render`);
  assert.equal(queued.status, 202);
  const jobId = queued.data.job.id;

  let job;
  const deadline = Date.now() + 100_000;
  while (Date.now() < deadline) {
    const fetched = await call('GET', `/api/jobs/${jobId}`);
    job = fetched.data.job;
    if (job && (job.status === 'done' || job.status === 'failed')) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(job, 'render job exists');
  assert.equal(job.status, 'done', `render failed: ${job.error || ''}`);
  const timingLine = job.logs.map((line) => line.message).find((message) => message.startsWith('耗时分解：'));
  assert.ok(timingLine, 'job log has a timing breakdown line');
  for (const label of ['配音', '插图', '人物动画', '合成', '总耗时']) {
    assert.ok(timingLine.includes(label), `timing line mentions ${label}`);
  }
});
