#!/usr/bin/env node
/**
 * D1 online verification + real 30s smoke render (runs inside the deployed
 * container via `docker exec devflow-ai-app node /app/scripts/ops/d1-online-verify.mjs`).
 *
 * It logs in with the container's admin credentials (never printed), verifies
 * /api/health and /api/bootstrap fields, checks the default effective render
 * enhancements for a fresh project, renders a new 30s smoke project (built-in
 * 2D avatar + PPT/hand-drawn storyboard; no uploaded photo), extracts frames and
 * timelines, snapshots the existing prj_0212f0d7b9 without modifying it, and
 * prints a gzipped/base64 evidence payload between BEGIN/END markers.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

const port = Number(process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const publicBase = (process.env.D1_PUBLIC_BASE || 'https://devflow.codit.top').replace(/\/$/, '');
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const dataDir = process.env.VOICESTAGE_DATA || '/app/data';
const smokeTimeoutMs = Math.max(120_000, Number(process.env.D1_SMOKE_TIMEOUT_MS || 780_000));
const EXISTING_PROJECT_ID = 'prj_0212f0d7b9';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const failures = [];
const notes = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
  return Boolean(condition);
};
const log = (message) => console.log(`[d1-verify] ${message}`);

let cookie = '';
let csrf = '';

async function request(root, method, urlPath, { body, auth = true, origin = root } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && cookie) headers.Cookie = `devflow_session=${cookie}`;
  if (method !== 'GET' && method !== 'HEAD' && origin) headers.Origin = origin;
  if (auth && csrf && method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = csrf;
  const response = await fetch(root + urlPath, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, setCookie: response.headers.get('set-cookie') || '' };
}

function parseSessionCookie(setCookie) {
  const match = String(setCookie || '').match(/devflow_session=([^;]*)/);
  return match && match[1] ? match[1] : '';
}

const pickRender = (render) => {
  if (!render || typeof render !== 'object') return null;
  return {
    lipSync: render.lipSync ?? null,
    motion: render.motion ?? null,
    motionStyle: render.motionStyle ?? null,
    pptStoryboard: render.pptStoryboard ?? null,
    illustrationMotion: render.illustrationMotion ?? null,
    resolution: render.resolution ?? null,
    illustrationMode: render.illustrationMode ?? null,
    illustrations: render.illustrations ?? null,
  };
};

const healthSnapshot = (health) => {
  if (!health) return null;
  return {
    ok: health.ok,
    db: health.db,
    ffmpeg: health.ffmpeg,
    tts: health.tts,
    animation: health.animation,
    lipSync: health.lipSync,
    motionEngine: health.motionEngine,
    storyboard: health.storyboard,
    illustration: health.illustration,
    disk: health.disk,
  };
};

const probeVideo = (videoPath) => {
  const probe = spawnSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate',
    '-of', 'json', videoPath,
  ], { encoding: 'utf8', timeout: 30000 });
  if (probe.status !== 0) throw new Error(`ffprobe failed: ${probe.stderr.slice(-400)}`);
  return JSON.parse(probe.stdout);
};

const extractFrame = (videoPath, atSec, index) => {
  const out = path.join(os.tmpdir(), `d1-smoke-frame-${index}-${process.pid}.jpg`);
  const result = spawnSync('ffmpeg', [
    '-y', '-v', 'error', '-ss', String(atSec), '-i', videoPath, '-frames:v', '1',
    '-vf', 'scale=320:-2', '-q:v', '6', out,
  ], { encoding: 'utf8', timeout: 30000 });
  if (result.status !== 0 || !fs.existsSync(out)) {
    throw new Error(`ffmpeg frame extract failed: ${result.stderr.slice(-400)}`);
  }
  const bytes = fs.readFileSync(out);
  fs.rmSync(out, { force: true });
  return {
    atSec: Number(atSec.toFixed(2)),
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    base64: bytes.toString('base64'),
  };
};

async function main() {
  const evidence = {
    generatedAt: new Date().toISOString(),
    base,
    publicBase,
    health: null,
    bootstrap: null,
    defaults: null,
    smoke: null,
    existingProject: null,
    publicChecks: null,
    failures,
    notes,
  };
  if (!username || !password) throw new Error('missing admin credentials in container environment');

  // 1) public health (best effort; also checked from outside after deploy)
  const publicChecks = {};
  try {
    const res = await fetch(`${publicBase}/api/health`, { signal: AbortSignal.timeout(15000) });
    publicChecks.healthStatus = res.status;
    const body = await res.json().catch(() => null);
    publicChecks.healthOk = body?.ok === true;
    publicChecks.healthMigrations = body?.db?.migrations ?? null;
  } catch (error) {
    publicChecks.healthError = error.message;
  }
  try {
    const unauth = await fetch(`${publicBase}/api/bootstrap`, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    publicChecks.bootstrapUnauthenticatedStatus = unauth.status;
    const loginRes = await fetch(`${publicBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: publicBase },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(15000),
    });
    publicChecks.loginStatus = loginRes.status;
    if (loginRes.status === 200) {
      const session = parseSessionCookie(loginRes.headers.get('set-cookie') || '');
      if (session) {
        const boot = await fetch(`${publicBase}/api/bootstrap`, {
          headers: { Cookie: `devflow_session=${session}` },
          signal: AbortSignal.timeout(20000),
        });
        publicChecks.bootstrapAuthenticatedStatus = boot.status;
      }
    }
  } catch (error) {
    publicChecks.bootstrapError = error.message;
  }
  evidence.publicChecks = publicChecks;

  // 2) local health / login / bootstrap
  const healthRes = await request(base, 'GET', '/api/health', { auth: false });
  check(healthRes.status === 200 && healthRes.data?.ok === true, `health status=${healthRes.status} ok=${healthRes.data?.ok}`);
  const health = healthRes.data;
  evidence.health = { status: healthRes.status, ...healthSnapshot(health) };
  check(health?.db?.migrations === 5, `expected migrations=5, got ${health?.db?.migrations}`);
  check(health?.lipSync?.provider === 'wav2lip-onnx', `lipSync provider=${health?.lipSync?.provider}`);
  check(health?.lipSync?.ready === true && health?.lipSync?.degraded === false,
    `lipSync ready=${health?.lipSync?.ready} degraded=${health?.lipSync?.degraded}`);
  check(health?.animation?.ready === true, `animation.ready=${health?.animation?.ready}`);
  check(health?.motionEngine?.ready === true, `motionEngine.ready=${health?.motionEngine?.ready}`);
  check(health?.storyboard?.ready === true, `storyboard.ready=${health?.storyboard?.ready}`);
  check(Array.isArray(health?.storyboard?.templates) && health.storyboard.templates.includes('ppt-steps')
    && health.storyboard.templates.includes('ppt-compare-cards'), `storyboard.templates=${JSON.stringify(health?.storyboard?.templates)}`);

  const loginRes = await request(base, 'POST', '/api/auth/login', { body: { username, password }, auth: false });
  check(loginRes.status === 200, `local login status=${loginRes.status}`);
  if (loginRes.status !== 200) throw new Error(`local login failed: status=${loginRes.status}`);
  cookie = parseSessionCookie(loginRes.setCookie);
  csrf = loginRes.data.csrfToken || '';
  check(Boolean(cookie), 'login did not return session cookie');

  const bootstrapRes = await request(base, 'GET', '/api/bootstrap');
  check(bootstrapRes.status === 200, `local bootstrap status=${bootstrapRes.status}`);
  const bootstrap = bootstrapRes.data;
  evidence.bootstrap = {
    status: bootstrapRes.status,
    serverTime: bootstrap?.serverTime || null,
    settingsRender: pickRender(bootstrap?.settings?.render),
    pptTemplates: bootstrap?.meta?.pptTemplates || null,
    healthKey: healthSnapshot(bootstrap?.health),
    itemsCount: Array.isArray(bootstrap?.items) ? bootstrap.items.length : null,
    avatars: Array.isArray(bootstrap?.avatars) ? bootstrap.avatars.length : null,
    voices: Array.isArray(bootstrap?.voices) ? bootstrap.voices.length : null,
  };

  // 3) snapshot existing project (must remain untouched)
  const existingBeforeRes = await request(base, 'GET', `/api/projects/${EXISTING_PROJECT_ID}`);
  const existingBefore = existingBeforeRes.status === 200
    ? {
      id: existingBeforeRes.data.project.id,
      status: existingBeforeRes.data.project.status,
      updatedAt: existingBeforeRes.data.project.updatedAt,
    }
    : { status: existingBeforeRes.status };

  // 4) create 30s smoke project using a built-in avatar and mixed storyboard
  const avatars = Array.isArray(bootstrap?.avatars) ? bootstrap.avatars : [];
  const voices = Array.isArray(bootstrap?.voices) ? bootstrap.voices : [];
  const avatar = avatars.find((item) => item.kind === 'builtin' && item.id === 'av_linlan')
    || avatars.find((item) => item.kind === 'builtin')
    || avatars[0];
  const voice = voices.find((item) => item.id === 'vo_xiaoxiao') || voices[0];
  if (!avatar || !voice) throw new Error('no avatar/voice available for smoke project');
  const shots = [
    {
      id: 'shot_d1_steps',
      purpose: '方法',
      text: '第一步，先把目标写清楚，再列出三个关键指标。第二步，做一个小样验证核心假设。第三步，复盘数据并放大有效动作。',
      visual: '步骤',
      seconds: 6,
    },
    {
      id: 'shot_d1_compare',
      purpose: '案例',
      text: '有人靠日更涨粉，但多数人输在没复盘；一边是持续产出，一边是每次重来。',
      visual: '对比',
      seconds: 6,
    },
    {
      id: 'shot_d1_hook',
      purpose: '钩子',
      text: '为什么你的口播总是留不住人？',
      visual: '钩子',
      seconds: 4,
    },
  ];
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const created = await request(base, 'POST', '/api/projects', {
    body: {
      topic: `D1 线上冒烟 ${stamp}`,
      title: `D1 线上冒烟 ${stamp}`,
      platform: '抖音',
      duration: 30,
      ratio: '9:16',
      avatarId: avatar.id,
      voiceId: voice.id,
      outroEnabled: true,
      outroText: '关注我，每周拆一个能上手的实战方法',
      bgm: 'none',
      script: { title: `D1 线上冒烟 ${stamp}`, tone: '干货', persona: '主理人', hook: shots[0].text, shots },
    },
  });
  check(created.status === 201, `create smoke project status=${created.status} ${created.data?.error?.message || ''}`);
  if (created.status !== 201) throw new Error(`create smoke project failed: status=${created.status}`);
  const projectId = created.data.project.id;
  let detailRes = await request(base, 'GET', `/api/projects/${projectId}`);
  let detail = detailRes.data;
  const effective = detail.effectiveEnhancements?.effective || null;
  const sources = detail.effectiveEnhancements?.sources || null;
  const defaultsMatchDesign = Boolean(
    effective
    && (effective.lipSync === 'auto' || effective.lipSync === 'on')
    && effective.motion === 'rich'
    && effective.motionStyle === 'auto'
    && effective.pptStoryboard === true,
  );
  evidence.defaults = {
    projectId,
    avatarId: avatar.id,
    avatarName: avatar.name,
    voiceId: voice.id,
    renderOverrides: detail.project?.renderOverrides || {},
    effective,
    sources,
    defaultsMatchDesign,
    enableCommand: defaultsMatchDesign ? null
      : 'PUT /api/settings (admin+CSRF) body {"render":{"lipSync":"auto","motion":"rich","motionStyle":"auto","pptStoryboard":true}}',
  };
  if (!defaultsMatchDesign) {
    notes.push('default effective enhancements differ from design; smoke project override applied only to this smoke project');
    const patched = await request(base, 'PATCH', `/api/projects/${projectId}`, {
      body: { renderOverrides: { lipSync: 'auto', motion: 'rich', motionStyle: 'auto', pptStoryboard: true } },
    });
    check(patched.status === 200, `smoke project override patch status=${patched.status}`);
    detailRes = await request(base, 'GET', `/api/projects/${projectId}`);
    detail = detailRes.data;
    evidence.defaults.smokeEffective = detail.effectiveEnhancements?.effective || null;
  }

  // 5) queue render and poll
  const queued = await request(base, 'POST', `/api/projects/${projectId}/render`, { body: {} });
  check(queued.status === 202, `queue render status=${queued.status}`);
  if (queued.status !== 202) throw new Error(`queue render failed: status=${queued.status}`);
  const jobId = queued.data.job.id;
  log(`smoke project=${projectId} job=${jobId} avatar=${avatar.id} voice=${voice.id} defaultsMatchDesign=${defaultsMatchDesign}`);
  const startedAt = Date.now();
  let job = null;
  let lastStage = '';
  while (Date.now() - startedAt < smokeTimeoutMs) {
    const fetched = await request(base, 'GET', `/api/jobs/${jobId}`);
    job = fetched.data.job;
    if (!job) break;
    if (job.stage !== lastStage) {
      lastStage = job.stage;
      log(`job ${jobId} status=${job.status} stage=${job.stage} progress=${job.progress} elapsed=${Math.round((Date.now() - startedAt) / 1000)}s`);
    }
    if (['done', 'failed', 'canceled'].includes(job.status)) break;
    await sleep(2000);
  }
  const elapsedMs = Date.now() - startedAt;
  if (!job) throw new Error('smoke job not found');
  check(job.status === 'done', `smoke job status=${job.status} error=${job.error || ''}`);
  const messages = (job.logs || []).map((line) => line.message);
  const timingLine = messages.find((message) => message.startsWith('耗时分解：')) || '';
  check(Boolean(timingLine), 'timing breakdown log missing');
  check(/分镜动画/.test(timingLine), `timing breakdown lacks 分镜动画: ${timingLine}`);

  const finalDetail = await request(base, 'GET', `/api/projects/${projectId}`);
  const project = finalDetail.data.project;
  const renderedWith = project.media?.renderedWith || '';
  check(Boolean(renderedWith), 'renderedWith missing');
  const illustrations = Array.isArray(project.media?.illustrations) ? project.media.illustrations : [];
  check(illustrations.length >= 1, `illustrations missing (${illustrations.length})`);
  const kinds = illustrations.map((item) => item.kind || 'hand-drawn');
  check(kinds.some((kind) => kind === 'ppt-steps' || kind === 'ppt-compare-cards'), `no PPT storyboard in smoke: ${JSON.stringify(kinds)}`);
  check(illustrations.some((item) => item.timeline), 'timeline missing on smoke illustrations');
  check(renderedWith.includes('PPT 风分镜') || renderedWith.includes('分镜动效') || renderedWith.includes('2D 口型动画'),
    `renderedWith has no expected feature tag: ${renderedWith}`);

  const videoPath = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
  check(fs.existsSync(videoPath), `video.mp4 missing at ${videoPath}`);
  let videoInfo = null;
  let frames = [];
  let timelines = [];
  if (fs.existsSync(videoPath)) {
    const stat = fs.statSync(videoPath);
    const probe = probeVideo(videoPath);
    const durationSec = Number(probe.format?.duration || 0);
    videoInfo = {
      path: videoPath,
      bytes: stat.size,
      durationSec,
      streams: probe.streams || [],
      url: project.media?.videoUrl || null,
    };
    check(durationSec >= 15, `smoke video duration ${durationSec}s < 15s`);
    check(stat.size > 100_000, `smoke video too small: ${stat.size} bytes`);
    try {
      const videoUrl = project.media?.videoUrl || `/media/projects/${projectId}/video.mp4`;
      const videoRes = await fetch(base + videoUrl, { headers: { Cookie: `devflow_session=${cookie}` } });
      const videoBuf = Buffer.from(await videoRes.arrayBuffer());
      videoInfo.httpStatus = videoRes.status;
      videoInfo.httpBytes = videoBuf.length;
      check(videoRes.status === 200 && videoBuf.length === stat.size, `video HTTP check failed: status=${videoRes.status} bytes=${videoBuf.length}/${stat.size}`);
    } catch (error) {
      notes.push(`video HTTP check error: ${error.message}`);
    }
    const times = [Math.min(1.2, durationSec * 0.2), durationSec * 0.5, Math.max(0.5, durationSec - 1.4)];
    frames = times.map((at, index) => ({ label: `frame-${index + 1}`, ...extractFrame(videoPath, at, index + 1) }));
    try {
      for (const illustrationItem of illustrations) {
        const motionFile = path.join(dataDir, 'media', 'projects', projectId, `motion-${illustrationItem.shotId}.json`);
        let motionJson = null;
        if (fs.existsSync(motionFile)) {
          try { motionJson = JSON.parse(fs.readFileSync(motionFile, 'utf8')); } catch { motionJson = null; }
        }
        check(Boolean(motionJson), `motion JSON missing/unreadable for ${illustrationItem.shotId}`);
        timelines.push({
          shotId: illustrationItem.shotId,
          kind: illustrationItem.kind || 'hand-drawn',
          template: illustrationItem.template || null,
          start: illustrationItem.start,
          end: illustrationItem.end,
          timeline: illustrationItem.timeline || motionJson,
          motionFile: motionJson ? `motion-${illustrationItem.shotId}.json` : null,
          motionFileBytes: fs.existsSync(motionFile) ? fs.statSync(motionFile).size : 0,
        });
      }
    } catch (error) {
      notes.push(`timeline collection error: ${error.message}`);
    }
  }

  const existingAfterRes = await request(base, 'GET', `/api/projects/${EXISTING_PROJECT_ID}`);
  const existingAfter = existingAfterRes.status === 200
    ? {
      id: existingAfterRes.data.project.id,
      status: existingAfterRes.data.project.status,
      updatedAt: existingAfterRes.data.project.updatedAt,
    }
    : { status: existingAfterRes.status };
  const existingUntouched = existingBeforeRes.status === 200 && existingAfterRes.status === 200
    ? existingBefore.updatedAt === existingAfter.updatedAt && existingBefore.status === existingAfter.status
    : true;
  check(existingUntouched, 'existing prj_0212f0d7b9 changed during smoke');
  evidence.existingProject = { id: EXISTING_PROJECT_ID, before: existingBefore, after: existingAfter, untouched: existingUntouched };

  evidence.smoke = {
    projectId,
    jobId,
    elapsedMs,
    status: job.status,
    timingLine,
    renderedWith,
    illustrationKinds: kinds,
    timelineCount: timelines.length,
    timelines,
    video: videoInfo,
    frames,
    logsTail: (job.logs || []).slice(-25),
  };

  // re-check health after render for readiness stability
  const healthAfter = await request(base, 'GET', '/api/health', { auth: false });
  evidence.healthAfter = { status: healthAfter.status, lipSyncReady: healthAfter.data?.lipSync?.ready, degraded: healthAfter.data?.lipSync?.degraded, motionEngineReady: healthAfter.data?.motionEngine?.ready };

  const summary = {
    projectId,
    jobId,
    elapsedMs,
    jobStatus: job.status,
    timingLine,
    renderedWith,
    illustrationKinds: kinds,
    videoDurationSec: videoInfo?.durationSec ?? null,
    videoBytes: videoInfo?.bytes ?? null,
    defaultsEffective: evidence.defaults?.effective,
    defaultsMatchDesign,
    migrationCount: health?.db?.migrations,
    lipSyncReady: health?.lipSync?.ready,
    animationReady: health?.animation?.ready,
    motionEngineReady: health?.motionEngine?.ready,
    storyboardReady: health?.storyboard?.ready,
    publicHealthStatus: publicChecks.healthStatus ?? null,
    publicBootstrapAuthStatus: publicChecks.bootstrapAuthenticatedStatus ?? null,
    failures,
    notes,
  };

  const encoded = zlib.gzipSync(Buffer.from(JSON.stringify(evidence), 'utf8'), { level: 9 }).toString('base64');
  console.log('D1_EVIDENCE_B64_BEGIN');
  for (let offset = 0; offset < encoded.length; offset += 1800) {
    console.log(`D1B64:${encoded.slice(offset, offset + 1800)}`);
  }
  console.log('D1_EVIDENCE_B64_END');
  console.log(`D1_SUMMARY=${JSON.stringify(summary)}`);
  if (failures.length) {
    console.error(`[d1-verify] FAILED checks: ${failures.join(' | ')}`);
    process.exitCode = 1;
  } else {
    log('all online checks passed');
  }
}

main().catch((error) => {
  console.error(`[d1-verify] ERROR: ${error?.message || error}`);
  process.exit(1);
});
