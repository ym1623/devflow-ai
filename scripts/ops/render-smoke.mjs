#!/usr/bin/env node
/**
 * Real-render smoke check for the deployed container:
 *   docker exec devflow-ai-app node /app/scripts/ops/render-smoke.mjs --duration 30
 *
 * Logs in to the local API with the container's admin credentials, creates a
 * brand-new validation project, queues a render and waits for the job to
 * reach `done`, then checks the artifact duration and file size. It never
 * edits or deletes existing projects. Passwords, cookies and CSRF tokens are
 * never printed.
 *
 * Options:
 *   --duration <seconds>   target project duration (15-120, default 30)
 *   --timeout-seconds <n>  max wait for the render job (default 600)
 */
import process from 'node:process';

const arg = (name, fallback = '') => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || fallback : fallback;
};
const port = Number(process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const targetDuration = Math.max(15, Math.min(120, Number(arg('--duration', '30')) || 30));
const timeoutSeconds = Math.max(60, Math.min(1200, Number(arg('--timeout-seconds', '600')) || 600));
const startedAt = Date.now();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let cookie = '';
let csrf = '';

async function request(method, path, { body, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && cookie) headers.Cookie = `devflow_session=${cookie}`;
  if (method !== 'GET' && method !== 'HEAD') headers.Origin = base;
  if (auth && csrf && method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = csrf;
  const response = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data, setCookie: response.headers.get('set-cookie') || '' };
}

function fail(message) {
  console.error(JSON.stringify({ ok: false, error: message }));
  process.exit(1);
}

function check(condition, message) {
  if (!condition) fail(message);
}

try {
  if (!username || !password) fail('缺少管理员凭据环境变量（DEVFLOW_BOOTSTRAP_ADMIN_* 或 DEVFLOW_AUTH_*）');

  const health = await request('GET', '/api/health', { auth: false });
  check(health.status === 200 && health.data?.ok === true, `health 检查失败: status=${health.status}`);
  const ffmpegVersion = health.data?.ffmpeg?.version || '';
  console.log(JSON.stringify({ phase: 'health', ok: true, ffmpegVersion }));

  const login = await request('POST', '/api/auth/login', { body: { username, password } });
  check(login.status === 200 && login.data?.user?.role, `登录失败: status=${login.status}`);
  const match = login.setCookie.match(/devflow_session=([^;]*)/);
  check(Boolean(match && match[1]), '登录未返回会话 Cookie');
  cookie = match[1];
  csrf = login.data.csrfToken || '';

  const created = await request('POST', '/api/projects', {
    body: {
      topic: 'FFmpeg 容器渲染回归验证',
      title: `FFmpeg 5.1 容器渲染验证 ${new Date().toISOString().slice(0, 19)}`,
      platform: '抖音',
      duration: targetDuration,
      tone: '干货',
      bgm: 'morning',
    },
  });
  const project = created.data?.project;
  check(created.status === 201 && project?.id, `创建验证项目失败: status=${created.status} ${created.data?.error?.message || ''}`);
  console.log(JSON.stringify({
    phase: 'project',
    ok: true,
    projectId: project.id,
    targetDuration,
    shots: project.script?.shots?.length || 0,
  }));

  const queued = await request('POST', `/api/projects/${project.id}/render`, { body: {} });
  check(queued.status === 202 && queued.data?.job?.id, `入队渲染失败: status=${queued.status}`);
  const jobId = queued.data.job.id;
  console.log(JSON.stringify({ phase: 'render', ok: true, jobId, projectId: project.id }));

  let job = queued.data.job;
  let lastProgress = -1;
  let lastStage = '';
  while (Date.now() - startedAt < timeoutSeconds * 1000) {
    const fetched = await request('GET', `/api/jobs/${jobId}`);
    check(fetched.status === 200 && fetched.data?.job, `查询任务失败: status=${fetched.status}`);
    job = fetched.data.job;
    if (job.progress !== lastProgress || job.stage !== lastStage) {
      lastProgress = job.progress;
      lastStage = job.stage;
      console.log(JSON.stringify({ phase: 'progress', jobId, status: job.status, progress: job.progress, stage: job.stage }));
    }
    if (['done', 'failed', 'canceled', 'interrupted'].includes(job.status)) break;
    await sleep(2000);
  }
  check(
    job.status === 'done' && job.progress === 100,
    `渲染未成功: status=${job.status} stage=${job.stage} progress=${job.progress} error=${job.error || ''}`,
  );

  const detail = await request('GET', `/api/projects/${project.id}`);
  const rendered = detail.data?.project;
  check(detail.status === 200 && rendered, `读取验证项目失败: status=${detail.status}`);
  const durationSec = Number(rendered.media?.durationSec || 0);
  check(durationSec >= 15, `成片时长不足 15 秒: ${durationSec}s`);
  const videoUrl = rendered.media?.videoUrl || '';
  check(Boolean(videoUrl), '成片缺少 videoUrl');
  const video = await fetch(base + videoUrl, { headers: { Cookie: `devflow_session=${cookie}` } });
  const bytes = (await video.arrayBuffer()).byteLength;
  check(video.status === 200, `成片不可访问: status=${video.status}`);
  check(bytes > 100_000, `成片文件过小: ${bytes} bytes`);

  const timing = (job.logs || [])
    .map((line) => line.message || '')
    .find((message) => message.startsWith('耗时分解：')) || '';
  console.log(JSON.stringify({
    ok: true,
    jobId,
    projectId: project.id,
    status: job.status,
    progress: job.progress,
    durationSec,
    videoUrl,
    videoBytes: bytes,
    renderedWith: rendered.media?.renderedWith || '',
    ffmpegVersion,
    timing,
    elapsedSec: Math.round((Date.now() - startedAt) / 100) / 10,
  }));
} catch (error) {
  fail(error?.message || String(error));
}
