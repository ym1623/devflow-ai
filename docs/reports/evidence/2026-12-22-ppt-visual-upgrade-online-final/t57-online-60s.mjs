#!/usr/bin/env node
/**
 * T-57 online 60s real sample (runs inside the deployed devflow-ai container).
 * Uploads a clear frontal face photo, creates a new 9-shot ~60s project with
 * an explicit script that auto-selects ppt-steps + ppt-compare-cards + hand-drawn,
 * renders it to done on the deployed main, verifies AC8 timeline/lip-sync timing,
 * extracts real 1080p frames + 390px mobile previews, copies motion timelines,
 * and snapshots existing projects before/after (read-only). Never mutates
 * existing projects.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const port = Number(process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const publicBase = (process.env.T57_PUBLIC_BASE || 'https://devflow-ai.codit.top').replace(/\/$/, '');
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const dataDir = process.env.VOICESTAGE_DATA || '/app/data';
const faceImage = process.env.T57_FACE_IMAGE || '/tmp/t57-face.jpg';
const outDir = process.env.T57_OUT_DIR || path.join(dataDir, 't57-evidence', '60s');
const existingProjectId = process.env.T57_EXISTING_PROJECT || '';
const existingJobId = process.env.T57_EXISTING_JOB || '';
const reuseExisting = Boolean(existingProjectId && existingJobId);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (m) => console.log(`[t57-60s] ${m}`);
const failures = [];
const checks = [];
const check = (ok, m) => { checks.push({ ok: Boolean(ok), message: m }); if (!ok) failures.push(m); return Boolean(ok); };
const sha = (b) => createHash('sha256').update(b).digest('hex');
let cookie = '';
let csrf = '';

async function request(method, urlPath, { body, raw, contentType } = {}) {
  const headers = {};
  if (raw !== undefined) headers['Content-Type'] = contentType;
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = `devflow_session=${cookie}`;
  if (method !== 'GET' && method !== 'HEAD') {
    headers.Origin = base;
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  let res = null;
  let lastError = null;
  for (let attempt = 0; attempt < 4 && !res; attempt++) {
    try {
      res = await fetch(base + urlPath, {
        method,
        headers,
        body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
      });
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(800 * (attempt + 1));
    }
  }
  if (!res) throw new Error(`${method} ${urlPath} fetch failed (${lastError?.cause?.code || lastError?.message || lastError})`);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') || '' };
}

async function uploadFace() {
  const boundary = `----t57-${Date.now()}`;
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nT57 60秒正脸样例\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\n口播\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="t57-face.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
    fs.readFileSync(faceImage),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return request('POST', '/api/avatars', { raw: payload, contentType: `multipart/form-data; boundary=${boundary}` });
}

const probe = (video) => {
  const r = spawnSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate',
    '-of', 'json', video,
  ], { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0) throw new Error(r.stderr.slice(-300));
  return JSON.parse(r.stdout);
};

const runFfmpeg = (args) => {
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...args], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error(r.stderr.slice(-400));
};

const extractFrame = (video, at, relFile, width = 0, quality = 2) => {
  const dest = path.join(outDir, relFile);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const vf = width > 0 ? `scale=${width}:-2` : 'null';
  runFfmpeg([
    '-ss', String(Math.max(0, Number(at.toFixed(2)))), '-i', video,
    '-frames:v', '1', '-vf', vf, '-q:v', String(quality), dest,
  ]);
  const bytes = fs.readFileSync(dest);
  return { file: relFile, atSec: Number(at.toFixed(2)), bytes: bytes.length, sha256: sha(bytes) };
};

const safeHealth = (h) => h ? ({
  ok: h.ok, uptime: h.uptime,
  db: h.db, ffmpeg: h.ffmpeg,
  tts: h.tts ? { ok: h.tts.ok, provider: h.tts.provider, degraded: h.tts.degraded } : null,
  animation: h.animation, lipSync: h.lipSync, motionEngine: h.motionEngine, storyboard: h.storyboard,
  illustration: h.illustration, disk: h.disk,
}) : null;

const parseSeconds = (timingLine, label) => {
  const m = timingLine.match(new RegExp(`${label}\\s+([\\d.]+)s`));
  return m ? Number(m[1]) : null;
};

async function main() {
  fs.mkdirSync(path.join(outDir, 'frames'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'mobile-390'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'timelines'), { recursive: true });
  const summary = {
    generatedAt: new Date().toISOString(),
    publicBase,
    failures,
    checks,
    healthBefore: null,
    healthAfter: null,
    bootstrapSummary: null,
    existingProjects: [],
    project: null,
    job: null,
    timingLine: '',
    storyboardSec: null,
    lipSyncSec: null,
    concurrency: null,
    concurrencyLine: '',
    stepsCompact: null,
    compareLong: null,
    subtitleAnalysis: null,
    subtitleCues: null,
    video: null,
    illustrations: [],
    frames: [],
    mobileFrames: [],
    timelines: [],
  };
  if (!username || !password) throw new Error('missing admin credentials in container environment');
  if (!reuseExisting && !fs.existsSync(faceImage)) throw new Error(`face image missing: ${faceImage}`);

  const login = await request('POST', '/api/auth/login', { body: { username, password }, auth: false });
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  cookie = (String(login.setCookie || '').match(/devflow_session=([^;]*)/) || [])[1] || '';
  csrf = login.data.csrfToken || '';
  if (!cookie) throw new Error('login did not return a session cookie');

  const healthBefore = await request('GET', '/api/health');
  summary.healthBefore = safeHealth(healthBefore.data);
  check(healthBefore.status === 200 && healthBefore.data?.ok === true, `health before status=${healthBefore.status} ok=${healthBefore.data?.ok}`);
  check(healthBefore.data?.db?.migrations === 5, `migrations expected 5 got ${healthBefore.data?.db?.migrations}`);
  check(Boolean(healthBefore.data?.lipSync?.ready), `lipSync ready=${healthBefore.data?.lipSync?.ready}`);
  check(Boolean(healthBefore.data?.animation?.ready), `animation ready=${healthBefore.data?.animation?.ready}`);
  check(Boolean(healthBefore.data?.motionEngine?.ready), `motionEngine ready=${healthBefore.data?.motionEngine?.ready}`);
  check(Boolean(healthBefore.data?.storyboard?.ready), `storyboard ready=${healthBefore.data?.storyboard?.ready}`);

  const bootstrap = await request('GET', '/api/bootstrap');
  const boot = bootstrap.data || {};
  const outroSeconds = boot.settings?.render?.outroSeconds ?? null;
  const renderSettings = boot.settings?.render || {};
  summary.bootstrapSummary = {
    status: bootstrap.status,
    outroSeconds,
    render: {
      resolution: renderSettings.resolution,
      motion: renderSettings.motion,
      motionStyle: renderSettings.motionStyle,
      pptStoryboard: renderSettings.pptStoryboard,
      lipSync: renderSettings.lipSync,
      illustrations: renderSettings.illustrations,
      illustrationMotion: renderSettings.illustrationMotion,
    },
    health: {
      ok: boot.health?.ok,
      migrations: boot.health?.db?.migrations,
      lipSyncReady: boot.health?.lipSync?.ready,
      animationReady: boot.health?.animation?.ready,
      motionEngineReady: boot.health?.motionEngine?.ready,
      storyboardReady: boot.health?.storyboard?.ready,
      storyboardTemplates: boot.health?.storyboard?.templates,
    },
  };
  check(bootstrap.status === 200, `bootstrap status=${bootstrap.status}`);

  const existingIds = ['prj_119a022d28', 'prj_0212f0d7b9', 'prj_9f405b81f3', 'prj_fa92775e1f'];
  const snapshotExisting = async () => {
    const out = {};
    for (const id of existingIds) {
      const r = await request('GET', `/api/projects/${id}`);
      out[id] = r.status === 200 && r.data?.project
        ? {
          status: r.data.project.status,
          updatedAt: r.data.project.updatedAt,
          title: r.data.project.title,
          durationSec: r.data.project.media?.durationSec ?? null,
          videoUrl: r.data.project.media?.videoUrl ?? null,
        }
        : { status: r.status };
    }
    return out;
  };
  const existingBefore = await snapshotExisting();

  let projectId = existingProjectId;
  let jobId = existingJobId;
  let job = null;
  let wallMs = 0;
  let effective = null;
  let plannedKinds = [];
  if (reuseExisting) {
    const fetched = await request('GET', `/api/jobs/${jobId}`);
    job = fetched.data?.job || null;
    if (!job) throw new Error(`existing job not found: ${jobId}`);
    wallMs = Number(job.elapsedMs) || 0;
    const detail0 = await request('GET', `/api/projects/${projectId}`);
    effective = detail0.data?.effectiveEnhancements || null;
    plannedKinds = (detail0.data?.project?.media?.illustrations || []).map((item) => item.kind || 'hand-drawn');
    log(`reusing existing project=${projectId} job=${jobId} status=${job.status} wallMs=${wallMs} planned=${JSON.stringify(plannedKinds)} effective=${JSON.stringify(effective?.effective || null)}`);
  } else {
      const voice = (boot.voices || []).find((v) => v.id === 'vo_xiaoxiao') || (boot.voices || [])[0];
      if (!voice) throw new Error('no voice available');
      const upload = await uploadFace();
      check(upload.status === 201 || upload.status === 200, `face upload status=${upload.status}`);
      const avatar = upload.data?.avatar;
      if (!avatar?.id) throw new Error(`face avatar upload failed: ${JSON.stringify(upload.data)}`);

      const shots = [
        { id: 'shot_t57_hook', purpose: '钩子', text: '别再靠灵感做内容，靠系统。', visual: '', seconds: 4 },
        { id: 'shot_t57_bg', purpose: '背景', text: '今天没选题，明天没方向。', visual: '', seconds: 4 },
        { id: 'shot_t57_steps', purpose: '方法', text: '第一步，定目标，列指标。第二步，做小样，验证核心假设和关键指标数据并记录真实用户反馈与完整复盘结论。第三步，复盘数据，放大动作。第四步，写成清单，持续执行。第五步，每周检查，持续优化。', visual: '步骤', seconds: 14 },
        { id: 'shot_t57_compare', purpose: '案例', text: '以前手工排期，每天反复确认标题配图发布时间和复盘数据导致整体效率非常低效，复盘全靠感觉；现在内容产线，一次拆多镜，自动生成分镜。', visual: '对比', seconds: 13 },
        { id: 'shot_t57_line', purpose: '观点', text: '选题、脚本、拍摄、复盘串成线。', visual: '', seconds: 5 },
        { id: 'shot_t57_shoot', purpose: '建议', text: '正脸光线，收音清楚，结尾给指令。', visual: '', seconds: 5 },
        { id: 'shot_t57_trans', purpose: '过渡', text: '工具多不等于好，稳定产线更重要。', visual: '', seconds: 5 },
        { id: 'shot_t57_quote', purpose: '观点', text: '灵感会枯竭，系统会复利。', visual: '', seconds: 3 },
        { id: 'shot_t57_end', purpose: '结尾', text: '从今天起，把下条内容交给系统。', visual: '', seconds: 4 },
      ];
      const title = '别再用灵感做内容了（复评修复样片）';
      const topic = 'T57 线上 60 秒样例 v2：别再用灵感做内容了';
      const created = await request('POST', '/api/projects', {
        body: {
          topic, title, platform: '抖音', duration: 60, ratio: '9:16',
          avatarId: avatar.id, voiceId: voice.id,
          outroEnabled: true, outroText: '关注我，每周拆一个能上手的实战方法',
          bgm: 'none',
          script: { title, tone: '干货', persona: '主理人', hook: shots[0].text, shots },
        },
      });
      check(created.status === 201, `create project status=${created.status} ${created.data?.error?.message || ''}`);
      if (created.status !== 201) throw new Error('create project failed');
      projectId = created.data.project.id;
      const detail0 = await request('GET', `/api/projects/${projectId}`);
      effective = detail0.data?.effectiveEnhancements || null;
      plannedKinds = (detail0.data?.project?.media?.illustrations || []).map((item) => item.kind || 'hand-drawn');
      log(`created project=${projectId} avatar=${avatar.id} voice=${voice.id} planned=${JSON.stringify(plannedKinds)} effective=${JSON.stringify(effective?.effective || null)}`);

      const queued = await request('POST', `/api/projects/${projectId}/render`, { body: {} });
      check(queued.status === 202, `queue status=${queued.status}`);
      if (queued.status !== 202) throw new Error('queue render failed');
      jobId = queued.data.job.id;
      log(`render job=${jobId} started`);

      const started = Date.now();
      let lastStage = '';
      while (Date.now() - started < 18 * 60 * 1000) {
        const fetched = await request('GET', `/api/jobs/${jobId}`);
        job = fetched.data?.job || null;
        if (job && job.stage !== lastStage) {
          lastStage = job.stage;
          log(`job=${jobId} status=${job.status} stage=${job.stage} progress=${job.progress} elapsed=${Math.round((Date.now() - started) / 1000)}s`);
        }
        if (job && ['done', 'failed', 'canceled'].includes(job.status)) break;
        await sleep(3000);
      }
      wallMs = Date.now() - started;
  }
  const detail = await request('GET', `/api/projects/${projectId}`);
  const project = detail.data?.project;
  const messages = (job?.logs || []).map((line) => line.message || '');
  const timingLine = messages.find((m) => m.startsWith('耗时分解：')) || '';
  const motionSummary = messages.find((m) => /分镜动效已生成（\d+ 镜/.test(m)) || '';
  const concurrencyLine = messages.find((m) => /分镜动效并发 \d+/.test(m)) || '';
  const concurrencyMatch = concurrencyLine.match(/分镜动效并发 (\d+)/);
  const warnings = messages.filter((m) => /失败|回退|warn|未检测|降级/.test(m));
  const renderedWith = project?.media?.renderedWith || '';
  const illustrations = project?.media?.illustrations || [];
  const kinds = illustrations.map((item) => item.kind || 'hand-drawn');
  const storyboardSec = parseSeconds(timingLine, '分镜动画');
  const lipSyncSec = parseSeconds(timingLine, '口型同步');
  const totalSec = parseSeconds(timingLine, '总耗时');
  summary.project = {
    id: projectId,
    title: project?.title,
    status: project?.status,
    durationSec: project?.media?.durationSec ?? null,
    videoUrl: project?.media?.videoUrl || `/media/projects/${projectId}/video.mp4`,
    videoCacheBustUrl: `${project?.media?.videoUrl || `/media/projects/${projectId}/video.mp4`}?v=${jobId}`,
    publicVideoUrl: `${publicBase}${project?.media?.videoUrl || `/media/projects/${projectId}/video.mp4`}?v=${jobId}`,
    renderedWith,
    outroEnabled: project?.outroEnabled ?? null,
    outroText: project?.outroText || '',
    effectiveEnhancements: effective,
    plannedKinds,
    illustrationCount: illustrations.length,
    illustrationKinds: kinds,
    warnings,
  };
  summary.job = {
    id: jobId,
    status: job?.status,
    stage: job?.stage,
    progress: job?.progress,
    startedAt: job?.startedAt || null,
    finishedAt: job?.finishedAt || null,
    wallMs,
    elapsedMs: job?.elapsedMs || null,
    error: job?.error || null,
    motionSummary,
    timingLine,
    storyboardSec,
    lipSyncSec,
    totalSec,
  };
  summary.timingLine = timingLine;
  summary.storyboardSec = storyboardSec;
  summary.lipSyncSec = lipSyncSec;
  summary.concurrencyLine = concurrencyLine;
  summary.concurrency = concurrencyMatch ? Number(concurrencyMatch[1]) : null;

  check(job?.status === 'done', `60s job status=${job?.status} error=${job?.error || ''}`);
  check(kinds.includes('ppt-steps'), `kinds includes ppt-steps: ${JSON.stringify(kinds)}`);
  check(kinds.includes('ppt-compare-cards'), `kinds includes ppt-compare-cards: ${JSON.stringify(kinds)}`);
  check(kinds.filter((k) => k === 'hand-drawn').length >= 1, `kinds includes hand-drawn: ${JSON.stringify(kinds)}`);
  check(illustrations.filter((item) => item.kind === 'ppt-steps').length >= 1, 'at least 1 ppt-steps illustration');
  check(illustrations.filter((item) => item.kind === 'ppt-compare-cards').length >= 1, 'at least 1 ppt-compare-cards illustration');
  check(Boolean(motionSummary), `motion summary log present: ${motionSummary}`);
  check(Boolean(concurrencyLine), `concurrency log present: ${concurrencyLine}`);
  check(storyboardSec !== null && storyboardSec <= 180, `AC8 60s storyboard ${storyboardSec}s <= 180s`);
  check(lipSyncSec !== null && lipSyncSec > 0, `lipSync stage recorded: ${lipSyncSec}s`);
  check(/Wav2Lip/.test(renderedWith), `renderedWith includes Wav2Lip: ${renderedWith}`);
  check(/PPT 风分镜/.test(renderedWith), `renderedWith includes PPT: ${renderedWith}`);
  check(outroSeconds === 3.2, `outroSeconds expected 3.2 got ${outroSeconds}`);
  // T-56 review-fix sample requirements: real 5-step compact + long compare point ellipsis.
  const stepsItem = illustrations.find((item) => item.kind === 'ppt-steps');
  const compareItem = illustrations.find((item) => item.kind === 'ppt-compare-cards');
  const stepsEls = stepsItem?.timeline?.elements || [];
  const stepsTitles = stepsEls.filter((e) => /^step-title-/.test(e.id));
  const stepsDetails = stepsEls.filter((e) => /^step-detail-/.test(e.id));
  const stepsCards = stepsEls.filter((e) => e.kind === 'shape' && /^card-\d+$/.test(e.id)).sort((a, b) => a.y - b.y);
  const stepsFooter = stepsEls.find((e) => e.id === 'footer');
  const stepsEyebrow = stepsEls.find((e) => e.id === 'eyebrow');
  const stepsTitle = stepsEls.find((e) => e.id === 'title');
  const stepsMetric = stepsEls.find((e) => e.kind === 'metric');
  const stepsPads = stepsCards.map((card, index) => {
    const title = stepsEls.find((e) => e.id === `step-title-${index + 1}`);
    return title ? title.y - card.y : null;
  });
  const stepsGaps = stepsCards.slice(1).map((card, index) => Number((card.y - (stepsCards[index].y + stepsCards[index].h)).toFixed(2)));
  const stepsHeaderH = stepsCards.length && stepsEyebrow ? Number((stepsCards[0].y - stepsEyebrow.y).toFixed(2)) : null;
  const stepsBlockH = stepsCards.length && stepsEyebrow
    ? Number((Math.max(...stepsCards.map((e) => e.y + e.h)) - stepsEyebrow.y).toFixed(2))
    : null;
  const stepsDetailLines = stepsDetails.flatMap((e) => e.textLines || []);
  summary.stepsCompact = {
    stepCount: stepsTitles.length,
    cardHeights: stepsCards.map((e) => e.h),
    cardPads: stepsPads,
    cardGaps: stepsGaps,
    headerH: stepsHeaderH,
    blockH: stepsBlockH,
    footerPresent: Boolean(stepsFooter),
    titleFont: stepsTitle?.style?.fontSize ?? null,
    eyebrowFont: stepsEyebrow?.style?.fontSize ?? null,
    metricFont: stepsMetric?.style?.fontSize ?? null,
    titleFonts: [...new Set(stepsTitles.map((e) => e.style?.fontSize))],
    bodyFonts: [...new Set(stepsDetails.map((e) => e.style?.fontSize))],
    longDetailEllipsis: stepsDetailLines.some((line) => line.endsWith('…')),
  };
  check(stepsTitles.length === 5, `online sample has real 5-step ppt-steps: ${stepsTitles.length}`);
  check(!stepsFooter, '5-step compact omits footer above subtitle safe area');
  check(stepsTitle?.style?.fontSize === 66, `9:16 1080p page title font=66: ${stepsTitle?.style?.fontSize}`);
  check(stepsEyebrow?.style?.fontSize === 26, `9:16 1080p eyebrow font=26: ${stepsEyebrow?.style?.fontSize}`);
  check(stepsMetric?.style?.fontSize === 60, `9:16 1080p metric font=60: ${stepsMetric?.style?.fontSize}`);
  check(stepsTitles.every((e) => e.style?.fontSize === 42), `9:16 1080p card title font=42: ${stepsTitles.map((e) => e.style?.fontSize).join(',')}`);
  check(stepsDetails.every((e) => e.style?.fontSize === 33), `9:16 1080p body font=33: ${stepsDetails.map((e) => e.style?.fontSize).join(',')}`);
  check(stepsDetailLines.some((line) => line.endsWith('…')), '5-step long detail clipped with ellipsis in timeline');
  check(stepsCards.length === 5, `5-step cards count=5: ${stepsCards.length}`);
  if (stepsCards.length) {
    check(stepsCards.every((e) => e.h >= 142 && e.h <= 150), `5-step card heights 142-150: ${stepsCards.map((e) => e.h).join(',')}`);
    check(stepsCards.every((e, index) => {
      const cardTitle = stepsEls.find((x) => x.id === `step-title-${index + 1}`);
      const cardDetail = stepsEls.find((x) => x.id === `step-detail-${index + 1}`);
      return Boolean(cardTitle && cardDetail
        && cardTitle.x >= e.x && cardDetail.x >= e.x
        && cardTitle.x + cardTitle.w <= e.x + e.w + 0.01
        && cardTitle.y + cardTitle.h <= e.y + e.h && cardDetail.y + cardDetail.h <= e.y + e.h);
    }), '5-step content stays inside cards (no clipping)');
    check(stepsPads.every((p) => p !== null && p >= 16 && p <= 20), `5-step vertical paddings 16-20: ${stepsPads.join(',')}`);
    check(stepsGaps.every((g) => g >= 8 && g <= 12), `5-step card gaps 8-12: ${stepsGaps.join(',')}`);
    check(stepsHeaderH !== null && stepsHeaderH >= 140 && stepsHeaderH <= 155, `5-step header height 140-155: ${stepsHeaderH}`);
    check(stepsBlockH !== null && stepsBlockH >= 651 && stepsBlockH <= 930, `5-step block height 651-930: ${stepsBlockH}`);
  }
  const compareEls = compareItem?.timeline?.elements || [];
  const comparePointEls = compareEls.filter((e) => /^card-points-/.test(e.id));
  const compareLongLines = comparePointEls.flatMap((e) => e.textLines || []);
  const compareCards = compareEls.filter((e) => e.kind === 'shape' && /^card-\d+$/.test(e.id)).sort((a, b) => a.y - b.y);
  const compareTitle = compareEls.find((e) => e.id === 'title');
  const compareEyebrow = compareEls.find((e) => e.id === 'eyebrow');
  const compareFooter = compareEls.find((e) => e.id === 'footer');
  const compareMetric = compareEls.find((e) => e.kind === 'metric');
  const compareCardTitles = compareEls.filter((e) => /^card-title-/.test(e.id));
  const pointsPerCard = [1, 2].map((n) => comparePointEls.filter((e) => e.id.startsWith(`card-points-${n}-`)).length);
  summary.compareLong = {
    pointCount: comparePointEls.length,
    pointsPerCard,
    hasEllipsisLine: compareLongLines.some((line) => line.endsWith('…')),
    lines: compareLongLines,
    cardHeights: compareCards.map((e) => e.h),
    titleFont: compareTitle?.style?.fontSize ?? null,
    eyebrowFont: compareEyebrow?.style?.fontSize ?? null,
    footerFont: compareFooter?.style?.fontSize ?? null,
    metricFont: compareMetric?.style?.fontSize ?? null,
    cardTitleFonts: [...new Set(compareCardTitles.map((e) => e.style?.fontSize))],
    bodyFonts: [...new Set(comparePointEls.map((e) => e.style?.fontSize))],
    footerBottom: compareFooter ? compareFooter.y + compareFooter.h : null,
  };
  check(compareCards.length === 2, `compare has 2 cards: ${compareCards.length}`);
  check(pointsPerCard.every((n) => n >= 2 && n <= 4), `compare points per card 2-4: ${pointsPerCard.join(',')}`);
  check(compareCards.every((e) => e.h >= 240 && e.h <= 360), `compare card heights 240-360: ${compareCards.map((e) => e.h).join(',')}`);
  check(compareLongLines.some((line) => line.endsWith('…')), 'compare long point has visible ellipsis in timeline');
  check(compareTitle?.style?.fontSize === 66 && compareEyebrow?.style?.fontSize === 26 && compareMetric?.style?.fontSize === 60, `compare header fonts 66/26/60: ${compareTitle?.style?.fontSize}/${compareEyebrow?.style?.fontSize}/${compareMetric?.style?.fontSize}`);
  check(compareCardTitles.every((e) => e.style?.fontSize === 42) && comparePointEls.every((e) => e.style?.fontSize === 33), `compare card title/body 42/33: ${compareCardTitles.map((e) => e.style?.fontSize).join(',')} / ${[...new Set(comparePointEls.map((e) => e.style?.fontSize))].join(',')}`);
  check(compareFooter?.style?.fontSize === 24, `9:16 1080p footer font=24: ${compareFooter?.style?.fontSize}`);
  check(!warnings.some((w) => /分镜动效生成失败|口型同步失败|回退/.test(w)), `unexpected fallback warning: ${warnings.join(' | ')}`);

  for (const item of illustrations) {
    const entry = {
      shotId: item.shotId,
      kind: item.kind || 'hand-drawn',
      template: item.template || null,
      start: item.start,
      end: item.end,
      elements: item.timeline?.elements?.length || 0,
      templateVersion: item.timeline?.meta?.templateVersion || null,
      fonts: item.timeline ? [...new Set(item.timeline.elements.filter((e) => e.kind === 'text').map((e) => e.style?.fontSize))].sort((a, b) => b - a) : [],
      titleText: item.timeline?.elements?.find((e) => e.id === 'title')?.text || null,
      metricText: item.timeline?.elements?.find((e) => e.kind === 'metric')?.text || null,
    };
    summary.illustrations.push(entry);
    if (item.timeline) {
      const tlFile = `timelines/motion-${item.shotId}.json`;
      fs.writeFileSync(path.join(outDir, tlFile), `${JSON.stringify(item.timeline, null, 2)}\n`, 'utf8');
      summary.timelines.push({ shotId: item.shotId, kind: item.kind, file: tlFile });
    }
  }

  const videoPath = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
  let durationSec = 0;
  if (fs.existsSync(videoPath)) {
    const stat = fs.statSync(videoPath);
    const p = probe(videoPath);
    durationSec = Number(p.format?.duration || 0);
    const videoUrl = project?.media?.videoUrl || `/media/projects/${projectId}/video.mp4`;
    const res = await fetch(base + videoUrl, { headers: { Cookie: `devflow_session=${cookie}` }, signal: AbortSignal.timeout(120000) });
    const buf = Buffer.from(await res.arrayBuffer());
    summary.video = {
      file: videoPath,
      bytes: stat.size,
      durationSec,
      streams: p.streams || [],
      httpStatus: res.status,
      httpBytes: buf.length,
      sha256: sha(buf),
    };
    check(res.status === 200 && buf.length === stat.size, `video HTTP status/bytes ${res.status} ${buf.length}/${stat.size}`);
    check(durationSec >= 58 && durationSec <= 62, `60s sample video duration=${durationSec}s in 58-62s`);
    check(stat.size > 1_000_000, `60s sample video bytes=${stat.size} (>1MB)`);

    const steps = illustrations.find((i) => i.kind === 'ppt-steps');
    const compare = illustrations.find((i) => i.kind === 'ppt-compare-cards');
    const hand = illustrations.find((i) => i.kind === 'hand-drawn');
    const timelineOf = (item) => item?.timeline || null;
    const stableLocal = (timeline) => {
      if (!timeline) return 0.65;
      const maxEntranceEnd = Math.max(...timeline.elements.map((e) => Number(e.at || 0) + Number(e.duration || 0.45)));
      const duration = Number(timeline.window?.duration || 1);
      return Math.max(0.6, Math.min(duration - 0.45, maxEntranceEnd + 0.3));
    };
    const addFrame = (videoAt, relFile, meta) => {
      const frame = extractFrame(videoPath, videoAt, relFile, 0, 2);
      summary.frames.push({ ...meta, ...frame });
    };
    const addMobile = (videoAt, relFile, meta) => {
      const frame = extractFrame(videoPath, videoAt, relFile, 390, 3);
      summary.mobileFrames.push({ ...meta, ...frame });
    };
    for (const [label, item] of [['steps', steps], ['compare', compare]]) {
      if (!item) continue;
      const tl = timelineOf(item);
      const duration = Number(tl?.window?.duration || (item.end - item.start));
      const localEntrance = label === 'steps' ? 1.1 : 1.6;
      const localStable = stableLocal(tl);
      const localExit = Math.max(0.2, duration - 0.15);
      const vsAt = tl?.elements?.find((e) => e.id === 'vs')?.at;
      const phases = [['entrance', localEntrance], ['stable', localStable], ['exit', localExit]];
      if (label === 'compare' && vsAt !== undefined) phases.splice(1, 0, ['vs', Number(vsAt) + 0.1]);
      for (const [phase, localAt] of phases) {
        const videoAt = item.start + Number(localAt);
        const rel = `frames/60s-${label}-1080p-${phase}.jpg`;
        addFrame(videoAt, rel, { label, kind: item.kind, phase, videoAtSec: Number(videoAt.toFixed(2)), illustrationStart: item.start, illustrationEnd: item.end });
        const mobileRel = `mobile-390/mobile-390-60s-${label}-${phase}.jpg`;
        addMobile(videoAt, mobileRel, { label, kind: item.kind, phase, videoAtSec: Number(videoAt.toFixed(2)) });
      }
    }
    if (hand) {
      const at = hand.start + (hand.end - hand.start) * 0.55;
      addFrame(at, 'frames/60s-hand-drawn-1080p-stable.jpg', { label: 'hand-drawn', kind: 'hand-drawn', phase: 'stable', videoAtSec: Number(at.toFixed(2)) });
      addMobile(at, 'mobile-390/mobile-390-60s-hand-drawn-stable.jpg', { label: 'hand-drawn', kind: 'hand-drawn', phase: 'stable', videoAtSec: Number(at.toFixed(2)) });
    }
    addFrame(0.8, 'frames/60s-intro-1080p.jpg', { label: 'intro', kind: 'intro', phase: 'intro', videoAtSec: 0.8 });
    addMobile(0.8, 'mobile-390/mobile-390-60s-intro.jpg', { label: 'intro', kind: 'intro', phase: 'intro', videoAtSec: 0.8 });
    addFrame(Math.max(1, durationSec - 1.2), 'frames/60s-outro-1080p.jpg', { label: 'outro', kind: 'outro', phase: 'outro', videoAtSec: Number(Math.max(1, durationSec - 1.2).toFixed(2)) });
    addMobile(Math.max(1, durationSec - 1.2), 'mobile-390/mobile-390-60s-outro.jpg', { label: 'outro', kind: 'outro', phase: 'outro', videoAtSec: Number(Math.max(1, durationSec - 1.2).toFixed(2)) });
    check(summary.frames.filter((f) => f.label === 'steps').length >= 3, 'steps has >=3 real frames');
    check(summary.frames.filter((f) => f.label === 'compare').length >= 3, 'compare has >=3 real frames');
    check(summary.frames.some((f) => f.label === 'hand-drawn'), 'hand-drawn frame extracted');
    check(summary.frames.some((f) => f.label === 'intro') && summary.frames.some((f) => f.label === 'outro'), 'intro/outro frames extracted');
  } else {
    check(false, `video missing: ${videoPath}`);
  }

  // Subtitles P1 evidence: read the project's SRT (same cue plan as ASS) and
  // measure real video pixels in the compare shot for <=3 lines, >=56px side
  // margins, footer->subtitle gap >=40px and sequential cue timing.
  if (fs.existsSync(videoPath)) {
    const compareItem = illustrations.find((i) => i.kind === 'ppt-compare-cards');
    const compareFooterEl = compareItem?.timeline?.elements?.find((e) => e.id === 'footer');
    const footerBottom = compareFooterEl ? Number(compareFooterEl.y) + Number(compareFooterEl.h) : null;
    const compareStart = Number(compareItem?.start ?? 0);
    const compareEnd = Number(compareItem?.end ?? 0);

    const srtPath = path.join(dataDir, 'media', 'projects', projectId, 'subtitles.srt');
    if (fs.existsSync(srtPath)) {
      fs.copyFileSync(srtPath, path.join(outDir, 'subtitles.srt'));
      const parseSrt = (value) => {
        const [hms, ms] = value.split(',');
        const [h, m, ss] = hms.split(':');
        return Number(h) * 3600 + Number(m) * 60 + Number(ss) + Number(ms) / 1000;
      };
      const srtCues = fs.readFileSync(srtPath, 'utf8').trim().split(/\n\n+/).map((block) => {
        const [indexLine, timeLine, ...textLines] = block.split(/\r?\n/);
        const [a, b] = timeLine.split(' --> ');
        return { index: Number(indexLine), start: parseSrt(a), end: parseSrt(b), lines: textLines.filter(Boolean) };
      }).filter((cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end));
      // Illustration window starts 0.9s after the TTS shot start (lead-in) and ends 0.1s
      // before the audio segment end; match SRT cues overlapping the compare shot.
      const inCompare = srtCues.filter((cue) => cue.end > compareStart - 1.2 && cue.start < compareEnd + 0.4);
      summary.subtitleCues = {
        file: 'subtitles.srt',
        total: srtCues.length,
        compareCues: inCompare.map((cue) => ({ ...cue, duration: Number((cue.end - cue.start).toFixed(3)) })),
        maxLines: Math.max(0, ...inCompare.map((cue) => cue.lines.length)),
        minCueDuration: inCompare.length ? Number(Math.min(...inCompare.map((cue) => cue.end - cue.start)).toFixed(3)) : null,
      };
      check(inCompare.length >= 2, `compare long narration split into sequential cues: ${inCompare.length}`);
      check(inCompare.every((cue) => cue.lines.length >= 1 && cue.lines.length <= 3), `online SRT cues <=3 lines: ${inCompare.map((cue) => cue.lines.length).join(',')}`);
      check(inCompare.every((cue) => cue.end - cue.start >= 0.8 - 0.011), `online SRT cue min duration >=0.8s: ${inCompare.map((cue) => (cue.end - cue.start).toFixed(2)).join(',')}`);
      check(inCompare.every((cue, index) => index === 0 || cue.start >= inCompare[index - 1].end - 0.02), 'online SRT cues non-overlapping');
      if (inCompare.length) {
        check(inCompare[0].start >= compareStart - 1.2 && inCompare[0].start <= compareStart + 0.3
          && inCompare[inCompare.length - 1].end >= compareEnd - 0.3
          && inCompare[inCompare.length - 1].end <= compareEnd + 0.5,
          `online SRT cues aligned to compare shot segment ${compareStart}-${compareEnd}: ${inCompare[0].start}-${inCompare[inCompare.length - 1].end}`);
      }
    } else {
      check(false, `subtitles.srt missing: ${srtPath}`);
    }

    const subtitleFrame = path.join(outDir, 'frames', '60s-subtitle-3line.jpg');
    const py = [
      'import cv2, json, sys, numpy as np',
      'video, out_jpg = sys.argv[1], sys.argv[2]',
      'compare_start, compare_end = float(sys.argv[3]), float(sys.argv[4])',
      'cap = cv2.VideoCapture(video)',
      'fps = cap.get(cv2.CAP_PROP_FPS) or 25.0',
      'total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))',
      'w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)); h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))',
      'step = max(1, int(round(fps * 0.25)))',
      'start_i = max(0, int((compare_start - 0.15) * fps)); end_i = min(total, int((compare_end + 0.15) * fps))',
      'samples = 0; frames_with_text = 0; max_lines = 0; min_left = None; min_right = None; max_bottom = 0; best = None; best_score = None; best_frame = None; three_line_frames = 0; frames = []',
      'for idx in range(start_i, end_i, step):',
      '    cap.set(cv2.CAP_PROP_POS_FRAMES, idx)',
      '    ok, frame = cap.read()',
      '    if not ok: continue',
      '    samples += 1',
      '    t = idx / fps',
      '    b, g, r = frame[:, :, 0], frame[:, :, 1], frame[:, :, 2]',
      '    mask = (b > 235) & (g > 235) & (r > 235)',
      '    y0 = 1341; y1 = min(h, 1660)',
      '    sub = mask[y0:y1, :]',
      '    rows = np.where(sub.sum(axis=1) >= 25)[0] + y0',
      '    if len(rows) == 0: continue',
      '    lines = []',
      '    start = prev = int(rows[0])',
      '    for yy in rows[1:]:',
      '        yy = int(yy)',
      '        if yy > prev + 7:',
      '            lines.append((start, prev)); start = yy',
      '        prev = yy',
      '    lines.append((start, prev))',
      '    lines = [(a, bb) for a, bb in lines if 15 <= bb - a <= 85]',
      '    if not lines: continue',
      '    frames_with_text += 1',
      '    xs_min = w; xs_max = 0',
      '    for a, bb in lines:',
      '        xs = np.where(mask[a:bb + 1, :].any(axis=0))[0]',
      '        if len(xs): xs_min = min(xs_min, int(xs.min())); xs_max = max(xs_max, int(xs.max()))',
      '    n = len(lines)',
      '    max_lines = max(max_lines, n); max_bottom = max(max_bottom, int(lines[-1][1]))',
      '    min_left = int(xs_min) if min_left is None else min(min_left, int(xs_min))',
      '    min_right = (int(w) - int(xs_max)) if min_right is None else min(min_right, int(w) - int(xs_max))',
      '    if n >= 3: three_line_frames += 1',
      '    entry = {"atSec": round(t, 2), "lines": n, "top": int(lines[0][0]), "bottom": int(lines[-1][1]), "left": int(xs_min), "right": int(w) - int(xs_max)}',
      '    frames.append(entry)',
      '    score = (n, -abs(t - (compare_start + compare_end) / 2))',
      '    if best_score is None or score > best_score:',
      '        best_score = score; best = entry; best_frame = frame.copy()',
      'if best_frame is not None: cv2.imwrite(out_jpg, best_frame, [int(cv2.IMWRITE_JPEG_QUALITY), 92])',
      'cap.release()',
      'print(json.dumps({"best": best, "maxLines": max_lines, "framesWithText": frames_with_text, "threeLineFrames": three_line_frames, "minLeft": min_left, "minRight": min_right, "maxBottom": max_bottom, "samples": samples, "fps": fps, "totalFrames": total, "frames": frames}))',
    ].join('\n');
    const subRun = spawnSync('python3', ['-c', py, videoPath, subtitleFrame, String(compareStart), String(compareEnd)], { encoding: 'utf8', timeout: 120000 });
    let subData = null;
    try { subData = JSON.parse(String(subRun.stdout || '').trim().split(/\r?\n/).filter(Boolean).at(-1) || 'null'); } catch { subData = null; }
    const best = subData?.best || null;
    const gap = best && footerBottom !== null ? best.top - footerBottom : null;
    summary.subtitleAnalysis = {
      source: 'real video frames sampled every 0.25s in compare shot; white subtitle pixels in y=1341..1660',
      compareWindow: [compareStart, compareEnd],
      footerBottom,
      footerSource: footerBottom !== null ? 'compare timeline footer y+h' : null,
      gapToFooterBottom: gap,
      marginLeft: subData?.minLeft ?? null,
      marginRight: subData?.minRight ?? null,
      maxBottom: subData?.maxBottom ?? null,
      best,
      maxLinesObserved: subData?.maxLines ?? null,
      threeLineFrames: subData?.threeLineFrames ?? null,
      framesWithText: subData?.framesWithText ?? null,
      samples: subData?.samples ?? null,
      frame: best ? 'frames/60s-subtitle-3line.jpg' : null,
      stderr: subRun.status === 0 ? '' : String(subRun.stderr || '').slice(-300),
    };
    check(subRun.status === 0 && Boolean(best), `subtitle frame analysis ok: ${subRun.status} ${summary.subtitleAnalysis.stderr}`);
    if (best) {
      const bytes = fs.readFileSync(subtitleFrame);
      summary.frames.push({ label: 'subtitle-3line', kind: 'subtitle', phase: 'compare', videoAtSec: best.atSec, file: 'frames/60s-subtitle-3line.jpg', bytes: bytes.length, sha256: sha(bytes) });
      const mobileSub = extractFrame(videoPath, best.atSec, 'mobile-390/mobile-390-60s-subtitle-3line.jpg', 390, 3);
      summary.mobileFrames.push({ label: 'subtitle-3line', kind: 'subtitle', phase: 'compare', videoAtSec: Number(best.atSec), ...mobileSub });
      check(best.lines >= 2 && best.lines <= 3, `selected subtitle frame lines 2-3: ${best.lines} at ${best.atSec}s`);
      check(subData?.framesWithText > 0 && subData?.maxLines <= 3, `compare subtitle lines never exceed 3: max=${subData?.maxLines}`);
      check(subData?.minLeft !== null && subData.minLeft >= 56, `subtitle bbox left x>=56: minLeft=${subData?.minLeft}`);
      check(subData?.minRight !== null && subData.minRight >= 56, `subtitle bbox right<=1024 (margin>=56): minRight=${subData?.minRight}`);
      check(best.top > (footerBottom ?? 0), `subtitle top ${best.top} below footer bottom ${footerBottom}`);
      check(gap !== null && gap >= 40, `footer bottom ${footerBottom} -> 3-line subtitle top ${best.top} gap=${gap}px >=40px`);
    }
  }

  const healthAfter = await request('GET', '/api/health');
  summary.healthAfter = safeHealth(healthAfter.data);
  check(healthAfter.status === 200 && healthAfter.data?.ok === true, `health after status=${healthAfter.status}`);
  const existingAfter = await snapshotExisting();
  summary.existingProjects = existingIds.map((id) => ({ id, before: existingBefore[id], after: existingAfter[id] }));
  for (const item of summary.existingProjects) {
    if (item.before?.updatedAt) {
      check(item.before.updatedAt === item.after.updatedAt && item.before.status === item.after.status,
        `existing project ${item.id} unchanged (${JSON.stringify(item.before)} -> ${JSON.stringify(item.after)})`);
    }
  }

  fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'failures.txt'), failures.length ? `${failures.join('\n')}\n` : 'none\n', 'utf8');
  log(`summary written: ${outDir}/summary.json (${summary.frames.length} frames, ${summary.mobileFrames.length} mobile, ${summary.timelines.length} timelines)`);
  log(`project=${projectId} job=${jobId} storyboardSec=${storyboardSec} lipSyncSec=${lipSyncSec} totalSec=${totalSec} duration=${durationSec}s`);
  if (failures.length) {
    console.error(`[t57-60s] FAILED: ${failures.join(' | ')}`);
    process.exitCode = 1;
  } else {
    log('all 60s online sample checks passed');
  }
}

main().catch((error) => {
  console.error(`[t57-60s] ERROR: ${error?.stack || error}`);
  process.exit(1);
});
