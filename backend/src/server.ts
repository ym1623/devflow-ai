import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { HOST, MEDIA_DIR, PORT, WEB_DIR } from './config.ts';
import { buildAnalytics } from './analytics.ts';
import { avatarEngineStatus } from './avatar.ts';
import { lipSyncStatus } from './lip-sync.ts';
import { driverStatus, testDriver } from './driver.ts';
import { buildCarousel, carouselDir } from './carousel.ts';
import { applySavedIllustrations, attachIllustrations, buildIllustrations, chooseExpression, EXPRESSIONS, extractLabels, illustrationEngine, illustrationSize, planIllustrations, SCENES as ILLUSTRATION_SCENES, timingsFromShots } from './illustration.ts';
import { listBgmTracks } from './bgm.ts';
import { estimateCost, generateAngles, generatePublish, generateScript, rewriteScript, runQc } from './content.ts';
import type { RewriteOp } from './content.ts';
import { db, get, nowIso, run } from './db.ts';
import { bus, emit } from './events.ts';
import { HttpError, json, parseMultipart, readJson, readRaw, safeJoin, sendText, serveFile, sniffImageType } from './http-utils.ts';
import { llmStatus, testConnection } from './llm.ts';
import { ffmpegReady } from './media.ts';
import { cancelJob } from './pipeline.ts';
import {
  ENHANCEMENT_OPTIONS,
  mergeRenderOverrides,
  normalizeRenderOverrides,
  resolvePptRenderer,
  resolveRenderEnhancements,
  validateRenderEnhancementsPatch,
} from './enhancements.ts';
import { lipSyncPendingStatus, statusWithinBudget } from './lip-sync.ts';
import { motionEngineStatus, planMotionTimeline } from './storyboard-motion.ts';
import { validateTimeline } from './motion-spec.ts';
import { PPT_TEMPLATES, buildPptPreviewPng } from './ppt-storyboard.ts';
import { revealRendererHealth } from './ppt-reveal.ts';
import { cancelActiveJob, enqueueJob, queueSnapshot, waitForQueueIdle } from './queue.ts';
import { ensureArtwork, ensureAssets, seedIfEmpty, seedPublishIfEmpty } from './seed.ts';
import { getSettings, saveSettings } from './settings.ts';
import {
  deletePlan,
  deleteProject,
  getAccount,
  getJob,
  getPlan,
  getProject,
  getVoice,
  insertAccount,
  insertAvatar,
  insertJob,
  insertPlan,
  insertProject,
  listAccounts,
  listAvatars,
  listJobs,
  listPlans,
  listPlanCounts,
  listProjects,
  listVoices,
  saveJob,
  updateAccount,
  updatePlan,
  updateProject,
  upsertMetric,
} from './store.ts';
import { edgeAvailable, sapiAvailable, synthesize, ttsEdgeRetries, ttsLocalStatus, ttsRuntimeStatus } from './tts.ts';
import { probeDuration, runFfmpeg } from './media.ts';
import type { Account, Job, Metric, Platform, Project, PublishPlan, Ratio } from './types.ts';
import { id, mediaFilePath, round1, withMediaVersion } from './utils.ts';
import { normalizeRecipe, recipeOptions, resolveRecipe } from './recipe.ts';
import { createZip } from './zip.ts';
import { ensureAvatarPreview } from './preview.ts';
import { createRealtimeSession, proxyRealtimeStream, realtimeStatus, shutdownRealtime } from './realtime.ts';
import { recoverInterruptedJobs } from './recovery.ts';
import { cleanupStaleTemp } from './maintenance.ts';
import { createShutdownController } from './lifecycle.ts';
import { localChecks } from './health.ts';
import { logJson } from './observability.ts';
import {
  AuthError,
} from './auth.ts';
import {
  authMode,
  cleanupLoginAttempts,
  ensureBootstrapAdmin,
  getSession,
  isBasicAuthorized,
  originAllowed,
  requestAuth,
  sessionTokenFromRequest,
  setRequestAuth,
  syntheticUser,
  verifyCsrf,
} from './auth.ts';
import type { RequestAuth } from './auth.ts';
import { authRoutes } from './auth-api.ts';

const PLATFORMS: Platform[] = ['抖音', '视频号', '小红书', '快手', 'B站'];
const RATIOS: { id: Ratio; label: string; note: string }[] = [
  { id: '9:16', label: '竖屏 9:16', note: '抖音 / 视频号 / 快手' },
  { id: '16:9', label: '横屏 16:9', note: 'B 站 / 横版内容' },
  { id: '1:1', label: '方形 1:1', note: '小红书 / 朋友圈' },
];
const TEMPLATES = [
  { id: 'impact', name: '墨黑冲击', note: '深色渐变 + 暖橙光晕，适合观点与干货', accent: '#FF5A3C' },
  { id: 'cinema', name: '冷调胶片', note: '冷蓝电影感，适合科技与测评', accent: '#4FA8FF' },
  { id: 'paper', name: '暖纸留白', note: '纸质质感，适合知识与生活方式', accent: '#E8B44C' },
  { id: 'neon', name: '霓虹夜色', note: '紫蓝霓虹，适合潮流与品牌内容', accent: '#B18CFF' },
];
const TONES = ['干货', '犀利', '温柔', '幽默'];

// Legacy HTTP Basic Auth remains as an outer deployment protection mode
// (`basic`/`hybrid`); `users` switches to app-level sessions + RBAC.
function unauthorizedBasic(res: http.ServerResponse): void {
  res.writeHead(401, {
    'WWW-Authenticate': 'Basic realm="devflow", charset="UTF-8"',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({ message: '需要登录认证。', error: { message: '需要登录认证。' } }));
}

function unauthorizedJson(res: http.ServerResponse, message = '请先登录'): void {
  res.writeHead(401, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({ message, error: { message } }));
}

function forbiddenJson(res: http.ServerResponse, message = '权限不足'): void {
  res.writeHead(403, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({ message, error: { message } }));
}

function fail(res: http.ServerResponse, status: number, message: string): void {
  // Keep the legacy top-level `message` for the bundled frontend while also
  // matching the documented `{ error: { message } }` contract for API clients.
  json(res, status, { message, error: { message } });
}

function sanitizeSettings() {
  const settings = getSettings();
  return {
    ...settings,
    llm: {
      ...settings.llm,
      apiKey: settings.llm.apiKey ? '••••••••' : '',
      hasKey: Boolean(settings.llm.apiKey),
    },
    digitalHuman: {
      ...settings.digitalHuman,
      apiKey: settings.digitalHuman.apiKey ? '••••••••' : '',
      hasKey: Boolean(settings.digitalHuman.apiKey),
    },
  };
}

function probeBudgetMs(): number {
  const raw = Number(process.env.DEVFLOW_HEALTH_PROBE_BUDGET_MS || 3000);
  return Number.isFinite(raw) && raw > 0 ? raw : 3000;
}

async function bootstrapPayload() {
  const budgetMs = probeBudgetMs();
  const [ffmpeg, edge, animation, realtime, lipSync, motionEngine] = await Promise.all([
    ffmpegReady(),
    statusWithinBudget(edgeAvailable(), false, budgetMs),
    statusWithinBudget(
      avatarEngineStatus(),
      { ready: false, python: '', message: '内置 2D 口型动画状态探测中' },
      budgetMs,
    ),
    realtimeStatus(),
    statusWithinBudget(lipSyncStatus(), lipSyncPendingStatus(), budgetMs),
    statusWithinBudget(
      motionEngineStatus(),
      { ready: false, python: '', script: '', message: '分镜动效引擎状态探测中' },
      budgetMs,
    ),
  ]);
  const settings = getSettings();
  const items = listProjects().map((project) => ({
    ...project,
    effectiveEnhancements: resolveRenderEnhancements(settings.render, project.renderOverrides),
  }));
  const checks = localChecks();
  const statsRow = get<{ total: number; done: number }>(
    `SELECT COUNT(*) as total, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as done FROM projects`,
  );
  const weekRow = get<{ n: number }>(`SELECT COUNT(*) as n FROM projects WHERE created_at >= datetime('now','-7 days')`);
  const durationRow = get<{ seconds: number }>(
    `SELECT COALESCE(SUM(CAST(json_extract(media_json,'$.durationSec') AS REAL)), 0) as seconds FROM projects WHERE status = 'done'`,
  );
  return {
    settings: sanitizeSettings(),
    health: {
      ffmpeg: { ok: ffmpeg.ok, path: ffmpeg.path, version: ffmpeg.version || '', message: ffmpeg.message || '' },
      tts: { edge, sapi: sapiAvailable(), local: ttsLocalStatus(), runtime: ttsRuntimeStatus(), retries: ttsEdgeRetries() },
      llm: llmStatus(),
      driver: driverStatus(),
      animation,
      lipSync,
      motionEngine,
      reveal: revealRendererHealth(),
      storyboard: {
        ready: Boolean(motionEngine.ready && PPT_TEMPLATES.length > 0),
        templates: PPT_TEMPLATES.map((item) => item.id),
      },
      wav2lip: lipSync,
      illustration: checks.illustration,
      db: checks.db,
      fonts: checks.fonts,
      disk: checks.disk,
      realtime,
    },
    items,
    scheduledPlans: listPlans({ status: 'scheduled' }),
    avatars: listAvatars(),
    voices: listVoices(),
    stats: {
      projects: statsRow?.total || 0,
      done: statsRow?.done || 0,
      weekNew: weekRow?.n || 0,
      seconds: round1(durationRow?.seconds || 0),
      plans: listPlanCounts(),
      accounts: listAccounts().length,
    },
    queue: queueSnapshot(),
    accounts: listAccounts(),
    meta: {
      platforms: PLATFORMS,
      ratios: RATIOS,
      templates: TEMPLATES,
      tones: TONES,
      bgm: listBgmTracks(),
      illustrationScenes: ILLUSTRATION_SCENES,
      contentOptions: recipeOptions(),
      enhancementOptions: ENHANCEMENT_OPTIONS,
      pptTemplates: PPT_TEMPLATES,
    },
    serverTime: nowIso(),
  };
}

function createProjectFromBody(body: any): Project | { error: string } {
  const settings = getSettings();
  let renderOverrides: Project['renderOverrides'] = {};
  if (body.renderOverrides !== undefined && body.renderOverrides !== null) {
    try {
      renderOverrides = normalizeRenderOverrides(body.renderOverrides);
    } catch (error) {
      return { error: (error as Error).message };
    }
  }
  const avatars = listAvatars();
  const voices = listVoices();
  const topic = String(body.topic || '').trim();
  if (!topic) return { error: '请填写选题' };
  const platform: Platform = PLATFORMS.includes(body.platform) ? body.platform : '抖音';
  const duration = Math.max(15, Math.min(900, Number(body.duration) || 60));
  const account = body.accountId ? getAccount(String(body.accountId)) : null;
  const recipe = resolveRecipe({
    base: settings.content,
    accountStyle: account?.style,
    override: body.recipe,
    tone: TONES.includes(body.tone) ? body.tone : undefined,
    language: body.language,
  });
  const script = body.script && Array.isArray(body.script.shots) && body.script.shots.length
    ? body.script
    : generateScript({
        theme: topic,
        angleTitle: body.angleTitle,
        hook: body.hook,
        platform,
        duration,
        tone: recipe.tone,
        persona: body.persona,
        format: body.format,
        recipe,
      });
  const project: Project = {
    id: 'prj_' + randomUUID().replace(/-/g, '').slice(0, 10),
    title: String(body.title || script.title || topic).slice(0, 60),
    status: 'draft',
    topic,
    angle: String(body.angleTitle || ''),
    platform,
    ratio: RATIOS.some((item) => item.id === body.ratio) ? body.ratio : '9:16',
    targetDuration: duration,
    avatarId: body.avatarId || avatars[0]?.id || '',
    voiceId: body.voiceId || (recipe.language === 'en' ? (voices.find((item) => item.engine === 'edge' && /^en/i.test(item.lang || '')) || voices.find((item) => /^en/i.test(item.lang || '')) || voices[0])?.id : voices[0]?.id) || '',
    subtitleStyle: TEMPLATES.some((item) => item.id === body.subtitleStyle) ? body.subtitleStyle : 'impact',
    bgm: listBgmTracks().some((track) => track.id === body.bgm) ? body.bgm : 'none',
    speed: Number(body.speed) || 1,
    outroEnabled: body.outroEnabled === undefined ? true : Boolean(body.outroEnabled),
    outroText: String(body.outroText ?? settings.brand.ctaText).slice(0, 80),
    script,
    recipe,
    publish: generatePublish({ platform, topic, angle: String(body.angleTitle || ''), script }),
    qc: null,
    cost: null,
    media: {},
    renderOverrides,
    error: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  project.qc = runQc(project);
  project.cost = estimateCost(project, settings.costs);
  insertProject(project);
  emit('project', project);
  return project;
}

function safeFileName(input: string): string {
  return String(input || 'voicestage').replace(/[\\/:*?"<>|\r\n]+/g, '-').slice(0, 48) || 'voicestage';
}

function createPlanFromBody(body: any): PublishPlan | { error: string } {
  const project = body.projectId ? getProject(String(body.projectId)) : null;
  if (!project) return { error: '请选择成片项目' };
  const accounts = listAccounts();
  const account = accounts.find((item) => item.id === body.accountId)
    || accounts.find((item) => item.platform === project.platform)
    || accounts[0];
  const platform: Platform = PLATFORMS.includes(body.platform)
    ? body.platform
    : account?.platform || project.platform;
  const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : new Date(Date.now() + 86400000);
  if (Number.isNaN(scheduledAt.getTime())) return { error: '发布时间格式不正确' };
  const publish = project.publish || { titles: [], description: '', tags: [] };
  const title = String(body.title || publish.titles?.[0] || project.title).slice(0, 80);
  const plan: PublishPlan = {
    id: 'plan_' + randomUUID().replace(/-/g, '').slice(0, 10),
    projectId: project.id,
    accountId: account?.id || '',
    platform,
    title,
    body: String(body.body ?? publish.description ?? ''),
    tags: Array.isArray(body.tags) ? body.tags.map((tag: string) => String(tag).replace(/^#/, '')).slice(0, 12) : publish.tags || [],
    scheduledAt: scheduledAt.toISOString(),
    status: body.status === 'published' ? 'published' : 'scheduled',
    publishedAt: body.status === 'published' ? scheduledAt.toISOString() : null,
    note: String(body.note || ''),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  insertPlan(plan);
  const created = getPlan(plan.id);
  if (created) emit('plan', created);
  return plan;
}

function buildExportZip(planId: string): { buffer: Buffer; fileName: string } | null {
  const plan = getPlan(planId);
  if (!plan) return null;
  const project = getProject(plan.projectId);
  const entries: { name: string; data: Buffer }[] = [];
  const base = safeFileName(plan.title || plan.projectTitle || project?.title || '口播成片');

  if (project) {
    const media = project.media || {};
    const readMedia = (url?: string) => {
      if (!url) return null;
      const file = safeJoin(MEDIA_DIR, mediaFilePath(url));
      if (!file) return null;
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    };
    const video = readMedia(media.videoUrl);
    if (video) entries.push({ name: `${base}.mp4`, data: video });
    const cover = readMedia(media.posterUrl);
    if (cover) entries.push({ name: `${base}-封面.jpg`, data: cover });
    const srt = readMedia(media.srtUrl);
    if (srt) entries.push({ name: `${base}-字幕.srt`, data: srt });
    const ass = readMedia(media.assUrl);
    if (ass) entries.push({ name: `${base}-字幕.ass`, data: ass });
  }

  const publish = project?.publish;
  const copyText = [
    `标题：${plan.title}`,
    `平台：${plan.platform}`,
    `账号：${plan.accountName}${plan.accountHandle ? ` (${plan.accountHandle})` : ''}`,
    `计划发布时间：${new Date(plan.scheduledAt).toLocaleString('zh-CN', { hour12: false })}`,
    '',
    '正文：',
    plan.body,
    '',
    `话题：${plan.tags.map((tag) => '#' + tag).join(' ')}`,
    publish?.bestTime ? `\n建议发布时间：${publish.bestTime}` : '',
    publish?.platformTips?.length ? `\n平台提示：\n${publish.platformTips.map((tip) => '· ' + tip).join('\n')}` : '',
    plan.note ? `\n备注：${plan.note}` : '',
  ].join('\n');
  entries.push({ name: `${base}-发布文案.txt`, data: Buffer.from(copyText, 'utf8') });
  entries.push({
    name: 'meta.json',
    data: Buffer.from(JSON.stringify({
      plan: {
        id: plan.id,
        title: plan.title,
        platform: plan.platform,
        account: plan.accountName,
        scheduledAt: plan.scheduledAt,
        status: plan.status,
        tags: plan.tags,
      },
      project: project ? { id: project.id, title: project.title, ratio: project.ratio, duration: project.media?.durationSec || 0 } : null,
      exportedAt: nowIso(),
      generator: 'VoiceStage',
    }, null, 2), 'utf8'),
  });

  return { buffer: createZip(entries), fileName: `${base}-发布包.zip` };
}

function createRenderJob(projectId: string): Job {
  const job: Job = {
    id: 'job_' + randomUUID().replace(/-/g, '').slice(0, 10),
    projectId,
    type: 'render',
    status: 'queued',
    stage: '排队中',
    progress: 1,
    logs: [{ at: nowIso(), level: 'info', message: '任务已创建，等待队列' }],
    error: null,
    createdAt: nowIso(),
    startedAt: null,
    finishedAt: null,
  };
  insertJob(job);
  updateProject(projectId, { status: 'queued', error: null });
  emit('job', job);
  emit('project', getProject(projectId));
  enqueueJob(job.id);
  return job;
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL, pathname: string): Promise<void> {
  const method = req.method || 'GET';
  const auth = requestAuth(req);
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  if (pathname === '/api/users' || pathname.startsWith('/api/users/')) {
    if (auth.user?.role !== 'admin') return fail(res, 403, '权限不足');
  } else if (method === 'PUT' && pathname === '/api/settings') {
    if (auth.user?.role !== 'admin') return fail(res, 403, '权限不足');
  } else if (isWrite && !pathname.startsWith('/api/auth/') && !['admin', 'editor'].includes(auth.user?.role || '')) {
    return fail(res, 403, '权限不足');
  }
  const routes: Array<[string, RegExp, (params: string[], req: http.IncomingMessage, res: http.ServerResponse, query: URLSearchParams) => Promise<void>]> = [
    ...authRoutes({ json, fail, readJson }),
    ['GET', /^\/api\/health$/, async (_p, _req, r) => {
      const budgetMs = probeBudgetMs();
      const [ffmpeg, edge, animation, lipSync, motionEngine] = await Promise.all([
        ffmpegReady(),
        statusWithinBudget(edgeAvailable(), false, budgetMs),
        statusWithinBudget(
          avatarEngineStatus(),
          { ready: false, python: '', message: '内置 2D 口型动画状态探测中' },
          budgetMs,
        ),
        statusWithinBudget(lipSyncStatus(), lipSyncPendingStatus(), budgetMs),
        statusWithinBudget(
          motionEngineStatus(),
          { ready: false, python: '', script: '', message: '分镜动效引擎状态探测中' },
          budgetMs,
        ),
      ]);
      const checks = localChecks();
      const tts = { edge, sapi: sapiAvailable(), local: ttsLocalStatus(), runtime: ttsRuntimeStatus(), retries: ttsEdgeRetries() };
      const ok = Boolean(ffmpeg.ok && checks.ok);
      json(r, ok ? 200 : 503, {
        ok, uptime: round1(process.uptime()), ffmpeg,
        db: checks.db, fonts: checks.fonts, illustration: checks.illustration, disk: checks.disk,
        animation, lipSync, motionEngine,
        reveal: revealRendererHealth(),
        storyboard: {
          ready: Boolean(motionEngine.ready && PPT_TEMPLATES.length > 0),
          templates: PPT_TEMPLATES.map((item) => item.id),
        },
        tts, llm: llmStatus(), queue: queueSnapshot(),
      });
    }],
    ['GET', /^\/api\/bootstrap$/, async (_p, _req, r) => json(r, 200, await bootstrapPayload())],
    ['GET', /^\/api\/projects$/, async (_p, _req, r, q) => {
      const settings = getSettings();
      const items = listProjects({ status: q.get('status') || undefined, q: q.get('q') || undefined }).map((project) => ({
        ...project,
        effectiveEnhancements: resolveRenderEnhancements(settings.render, project.renderOverrides),
      }));
      json(r, 200, { items });
    }],
    ['GET', /^\/api\/projects\/([^/]+)$/, async (p, _req, r) => {
      const project = getProject(p[0]);
      if (!project) return fail(r, 404, '项目不存在');
      const effectiveEnhancements = resolveRenderEnhancements(getSettings().render, project.renderOverrides);
      json(r, 200, { project, jobs: listJobs(50).filter((job) => job.projectId === p[0]), effectiveEnhancements });
    }],
    ['POST', /^\/api\/projects$/, async (_p, req, r) => {
      const body = await readJson(req);
      const created = createProjectFromBody(body);
      if (!('id' in created)) return fail(r, 400, created.error || '创建失败');
      // content is generated with its illustrations: every shot gets one up front
      const project = await attachIllustrations(created);
      if (project !== created) emit('project', project);
      json(r, 201, { project });
    }],
    ['PATCH', /^\/api\/projects\/([^/]+)$/, async (p, req, r) => {
      const existing = getProject(p[0]);
      if (!existing) return fail(r, 404, '项目不存在');
      const body = await readJson(req);
      const patch: Record<string, unknown> = { ...body };
      if (Object.prototype.hasOwnProperty.call(body, 'renderOverrides')) {
        try {
          patch.renderOverrides = mergeRenderOverrides(existing.renderOverrides, body.renderOverrides);
        } catch (error) {
          return fail(r, 400, (error as Error).message);
        }
      }
      const project = updateProject(p[0], patch);
      if (!project) return fail(r, 404, '项目不存在');
      emit('project', project);
      const effectiveEnhancements = resolveRenderEnhancements(getSettings().render, project.renderOverrides);
      json(r, 200, { project, effectiveEnhancements });
    }],
    ['DELETE', /^\/api\/projects\/([^/]+)$/, async (p, _req, r) => {
      deleteProject(p[0]);
      const dir = safeJoin(path.join(MEDIA_DIR, 'projects'), p[0]);
      if (dir) fs.rm(dir, { recursive: true, force: true }, () => undefined);
      json(r, 200, { ok: true });
    }],
    ['POST', /^\/api\/projects\/([^/]+)\/duplicate$/, async (p, _req, r) => {
      const source = getProject(p[0]);
      if (!source) return fail(r, 404, '项目不存在');
      const project: Project = {
        ...JSON.parse(JSON.stringify(source)),
        id: 'prj_' + randomUUID().replace(/-/g, '').slice(0, 10),
        title: `${source.title} 副本`.slice(0, 60),
        status: 'draft',
        media: {},
        cost: null,
        error: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      project.script.shots = project.script.shots.map((shot) => ({ ...shot, id: id('shot') }));
      project.qc = runQc(project);
      project.cost = estimateCost(project, getSettings().costs);
      insertProject(project);
      json(r, 201, { project });
    }],
    ['GET', /^\/api\/illustrations$/, async (_p, _req, r) => json(r, 200, {
      scenes: ILLUSTRATION_SCENES,
      engine: illustrationEngine(),
      templates: PPT_TEMPLATES,
    })],
    ['POST', /^\/api\/projects\/([^/]+)\/illustrations$/, async (p, req, r) => {
      const project = getProject(p[0]);
      if (!project) return fail(r, 404, '项目不存在');
      if (!project.script.shots.length) return fail(r, 400, '脚本为空，先生成分镜');
      const engine = illustrationEngine();
      if (!engine.ready) return fail(r, 400, engine.message);
      const settings = getSettings();
      const effective = resolveRenderEnhancements(settings.render, project.renderOverrides).effective;
      const pptRenderer = resolvePptRenderer(settings.render as unknown as Record<string, unknown>, project.renderOverrides).renderer;
      const body = (await readJson(req).catch(() => ({}))) as {
        shotId?: string;
        scene?: string;
        labels?: string[];
        expression?: string;
        mode?: 'per-shot' | 'key';
      };
      try {
        const timings = timingsFromShots(project, settings.render.gapSec || 0.32);
        const dir = path.join(MEDIA_DIR, 'projects', project.id);
        fs.mkdirSync(dir, { recursive: true });
        const prefix = `/media/projects/${project.id}`;
        const mediaVersion = Date.now().toString(36);
        const size = illustrationSize(project.ratio, settings.render.resolution);
        const renderPptPreview = async (planItem: any, outFile: string) => {
          if (planItem?.timeline) {
            return buildPptPreviewPng(planItem.timeline, outFile, dir, planItem.shotId, {
              renderer: pptRenderer,
              onFallback: (reason) => { warnings.push(reason); },
            });
          }
        };
        const attachTimeline = async (entry: any, shotTiming: any) => {
          if (entry.timeline) {
            if (!validateTimeline(entry.timeline).ok) {
              delete entry.timeline;
              if (entry.kind && String(entry.kind).startsWith('ppt-')) {
                entry.kind = 'hand-drawn';
                entry.template = undefined;
              }
              return;
            }
            fs.writeFileSync(path.join(dir, `motion-${entry.shotId}.json`), `${JSON.stringify(entry.timeline, null, 2)}\n`, 'utf8');
            return;
          }
          if (effective.motion !== 'off' && entry.layers && entry.layersDir) {
            const timeline = await planMotionTimeline({
              project,
              illustration: entry,
              timing: shotTiming,
              effective,
              layers: entry.layers,
              layersDir: entry.layersDir,
              resolution: settings.render.resolution,
              width: size.width,
              height: size.height,
            });
            if (timeline && validateTimeline(timeline).ok) {
              entry.kind = entry.kind || 'hand-drawn';
              entry.timeline = timeline;
              fs.writeFileSync(path.join(dir, `motion-${entry.shotId}.json`), `${JSON.stringify(timeline, null, 2)}\n`, 'utf8');
            }
          } else if (effective.motion !== 'off') {
            entry.kind = entry.kind || 'hand-drawn';
          }
        };
        const warnings: string[] = [];

        // one segment: re-render just this shot with the chosen metaphor
        if (body.shotId) {
          const index = project.script.shots.findIndex((shot) => shot.id === body.shotId);
          if (index < 0) return fail(r, 404, '镜头不存在');
          const shot = project.script.shots[index];
          const existing = (project.media.illustrations || []).find((item) => item.shotId === shot.id);
          const scene = ILLUSTRATION_SCENES.some((item) => item.id === body.scene)
            ? String(body.scene)
            : existing?.scene || 'bulb';
          const labels = Array.isArray(body.labels) && body.labels.length
            ? body.labels.map((label) => String(label).slice(0, 8)).slice(0, 2)
            : extractLabels(shot.text, scene, []);
          const timing = timings[index];
          const start = existing?.start ?? Math.round((timing.start + 0.9) * 10) / 10;
          const end = existing?.end ?? Math.round((timing.end - 0.12) * 10) / 10;
          const expression = body.expression && (EXPRESSIONS as readonly string[]).includes(body.expression)
            ? body.expression
            : existing?.expression || chooseExpression(shot);
          const plan = {
            shotId: shot.id,
            scene,
            labels,
            expression,
            reason: '手动指定',
            start,
            end: Math.max(start + 0.8, end),
            source: 'rule' as const,
            savedOverride: true,
          };
          const built = await buildIllustrations(project, [plan], dir, prefix, settings.render.resolution, [index + 1], {
            layers: effective.motion !== 'off',
            pptRenderer,
            renderPptPreview,
            warnings,
            urlVersion: mediaVersion,
          });
          if (!built.length) {
            return json(r, 200, { project, illustrations: project.media.illustrations || [], warnings });
          }
          try {
            await attachTimeline(built[0], timing);
          } catch (error) {
            warnings.push(`时间轴规划失败，保留静态插图（${shot.id}）：${(error as Error).message}`);
            delete built[0].timeline;
          }
          const entry = (({ file: _file, ...rest }) => rest)(built[0]);
          const illustrations = [...(project.media.illustrations || [])];
          const at = illustrations.findIndex((item) => item.shotId === shot.id);
          if (at >= 0) illustrations[at] = entry;
          else illustrations.push(entry);
          illustrations.sort((a, b) => a.start - b.start);
          const updated = updateProject(project.id, { media: { ...project.media, illustrations } });
          if (updated) emit('project', updated);
          return json(r, 200, { project: updated, illustrations, warnings });
        }

        const mode = body.mode || settings.render.illustrationMode || 'per-shot';
        const planned = await planIllustrations(project, timings, {
          mode,
          count: Math.max(1, Math.min(3, settings.render.illustrationCount || 2)),
          expressions: settings.render.illustrationExpression !== false,
          leadIn: mode === 'per-shot' ? 0.9 : 0.35,
          enhancements: effective,
          resolution: settings.render.resolution,
        });
        const plans = applySavedIllustrations(planned, project.media.illustrations);
        const built = await buildIllustrations(
          project,
          plans,
          dir,
          prefix,
          settings.render.resolution,
          plans.map((plan) => Math.max(1, project.script.shots.findIndex((shot) => shot.id === plan.shotId) + 1)),
          {
            layers: effective.motion !== 'off',
            pptRenderer,
            renderPptPreview,
            warnings,
            urlVersion: mediaVersion,
          },
        );
        if (!built.length) {
          return json(r, 200, { project, illustrations: project.media.illustrations || [], warnings });
        }
        for (const entry of built) {
          const timing = timings.find((item) => item.shotId === entry.shotId) || {
            shotId: entry.shotId,
            start: entry.start,
            end: entry.end,
          };
          try {
            await attachTimeline(entry, timing);
          } catch (error) {
            warnings.push(`时间轴规划失败，保留静态插图（${entry.shotId}）：${(error as Error).message}`);
            delete entry.timeline;
          }
        }
        const existingCustom = new Map(
          (project.media.illustrations || [])
            .filter((item) => item.custom && item.url)
            .map((item) => [item.shotId, item]),
        );
        const illustrations = built.map((item) => {
          const custom = existingCustom.get(item.shotId);
          if (custom) return custom;
          const { file: _file, ...rest } = item;
          return rest;
        });
        const updated = updateProject(project.id, { media: { ...project.media, illustrations } });
        if (updated) emit('project', updated);
        json(r, 200, { project: updated, illustrations, warnings });
      } catch (error) {
        // Unexpected route errors stay 500 and are logged; per-illustration
        // generation/preview failures are caught in buildIllustrations and
        // surfaced as 200 + warnings without dropping the existing batch.
        console.error('[illustrations] route failed:', (error as Error).message);
        return fail(r, 500, (error as Error).message);
      }
    }],
    ['POST', /^\/api\/projects\/([^/]+)\/shots\/([^/]+)\/illustration$/, async (p, req, r) => {
      const project = getProject(p[0]);
      if (!project) return fail(r, 404, '项目不存在');
      const shot = project.script.shots.find((item) => item.id === p[1]);
      if (!shot) return fail(r, 404, '镜头不存在');
      const raw = await readRaw(req);
      const { files } = parseMultipart(raw, String(req.headers['content-type'] || ''));
      const file = files.find((item) => item.field === 'file') || files[0];
      if (!file) return fail(r, 400, '请上传图片');
      const detected = sniffImageType(file.data);
      if (!/^image\/(png|jpeg|webp)$/.test(file.contentType) || !detected) return fail(r, 400, '仅支持 PNG / JPG / WebP');
      const ext = detected;
      const dir = path.join(MEDIA_DIR, 'projects', project.id);
      fs.mkdirSync(dir, { recursive: true });
      const fileName = `custom-${shot.id}.png`;
      const rawPath = path.join(dir, `custom-${shot.id}-raw.${ext}`);
      fs.writeFileSync(rawPath, file.data);
      // pad onto a full-frame white canvas so it overlays like a generated drawing
      const size = illustrationSize(project.ratio, getSettings().render.resolution);
      await runFfmpeg([
        '-y', '-i', rawPath,
        '-vf', `scale=${size.width}:${size.height}:force_original_aspect_ratio=decrease,pad=${size.width}:${size.height}:(ow-iw)/2:(oh-ih)/2:color=white`,
        '-frames:v', '1', path.join(dir, fileName),
      ]);
      fs.rm(rawPath, { force: true }, () => undefined);
      const mediaVersion = Date.now().toString(36);
      const illustrations = [...(project.media.illustrations || [])];
      const at = illustrations.findIndex((item) => item.shotId === shot.id);
      const timing = timingsFromShots(project, getSettings().render.gapSec || 0.32)[project.script.shots.indexOf(shot)];
      const entry = {
        shotId: shot.id,
        scene: illustrations[at]?.scene || 'custom',
        sceneName: '自定义',
        labels: illustrations[at]?.labels || [],
        expression: illustrations[at]?.expression,
        start: illustrations[at]?.start ?? Math.round((timing.start + 0.9) * 10) / 10,
        end: illustrations[at]?.end ?? Math.round((timing.end - 0.12) * 10) / 10,
        url: withMediaVersion(`/media/projects/${project.id}/${fileName}`, mediaVersion),
        custom: true,
        kind: 'custom',
      };
      if (at >= 0) illustrations[at] = entry;
      else illustrations.push(entry);
      illustrations.sort((a, b) => a.start - b.start);
      const updated = updateProject(project.id, { media: { ...project.media, illustrations } });
      if (updated) emit('project', updated);
      json(r, 200, { project: updated, illustrations });
    }],
    ['POST', /^\/api\/projects\/([^/]+)\/carousel$/, async (p, _req, r) => {
      const project = getProject(p[0]);
      if (!project) return fail(r, 404, '项目不存在');
      try {
        const carousel = await buildCarousel(project);
        const updated = updateProject(project.id, { media: { ...project.media, carousel } });
        if (updated) emit('project', updated);
        json(r, 200, { project: updated, carousel });
      } catch (error) {
        fail(r, 500, (error as Error).message);
      }
    }],
    ['GET', /^\/api\/projects\/([^/]+)\/carousel\.zip$/, async (p, _req, r) => {
      const project = getProject(p[0]);
      if (!project) return fail(r, 404, '项目不存在');
      if (!project.media.carousel?.pages?.length) return fail(r, 400, '先生成图文版');
      const dir = carouselDir(project.id);
      if (!fs.existsSync(dir)) return fail(r, 404, '图文版文件不存在');
      const entries = fs
        .readdirSync(dir)
        .filter((file) => /^page-\d+\.png$/.test(file) || file === 'caption.txt')
        .sort()
        .map((file) => ({ name: file, data: fs.readFileSync(path.join(dir, file)) }));
      const buffer = createZip(entries);
      r.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': buffer.length,
        'Content-Disposition': `attachment; filename="carousel.zip"; filename*=UTF-8''${encodeURIComponent(`${project.title}-图文版.zip`)}`,
        'Cache-Control': 'no-store',
      });
      r.end(buffer);
    }],
    ['POST', /^\/api\/projects\/([^/]+)\/qc$/, async (p, _req, r) => {
      const project = getProject(p[0]);
      if (!project) return fail(r, 404, '项目不存在');
      const qc = runQc(project);
      const cost = estimateCost(project, getSettings().costs);
      updateProject(p[0], { qc, cost });
      json(r, 200, { qc, cost });
    }],
    ['POST', /^\/api\/projects\/([^/]+)\/confirm$/, async (p, _req, r) => {
      const project = getProject(p[0]);
      if (!project) return fail(r, 404, '项目不存在');
      const cost = estimateCost(project, getSettings().costs);
      cost.confirmedAt = nowIso();
      updateProject(p[0], { cost });
      json(r, 200, { cost });
    }],
    ['POST', /^\/api\/projects\/([^/]+)\/render$/, async (p, _req, r) => {
      const project = getProject(p[0]);
      if (!project) return fail(r, 404, '项目不存在');
      if (project.status === 'rendering' || project.status === 'queued') return fail(r, 409, '该项目正在生成中');
      if (!project.script.shots.length) return fail(r, 400, '脚本为空');
      const job = createRenderJob(p[0]);
      json(r, 202, { job });
    }],
    ['POST', /^\/api\/batch$/, async (_p, req, r) => {
      const body = await readJson(req);
      const rawTopics: string[] = Array.isArray(body.topics) ? body.topics : String(body.topics || '').split(/\r?\n/);
      const topics = [...new Set(rawTopics.map((topic) => String(topic).trim()).filter(Boolean))];
      if (!topics.length) return fail(r, 400, '请至少填写一个选题');
      if (topics.length > 20) return fail(r, 400, '一次最多批量生成 20 条');

      const created: Project[] = [];
      for (const topic of topics) {
        const project = createProjectFromBody({
          topic,
          platform: body.platform,
          duration: body.duration,
          tone: body.tone,
          accountId: body.accountId,
          recipe: body.recipe,
          language: body.language,
          avatarId: body.avatarId,
          voiceId: body.voiceId,
          subtitleStyle: body.subtitleStyle,
          ratio: body.ratio,
          bgm: body.bgm,
          outroEnabled: body.outroEnabled,
          outroText: body.outroText,
        });
        if ('id' in project) created.push(project);
      }
      if (!created.length) return fail(r, 500, '批量创建失败');

      let planCount = 0;
      if (body.schedule?.accountId && body.schedule?.startAt) {
        const start = new Date(body.schedule.startAt);
        if (Number.isNaN(start.getTime())) return fail(r, 400, '排期开始时间格式不正确');
        const intervalHours = Math.max(1, Math.min(24 * 14, Number(body.schedule.intervalHours) || 24));
        for (let index = 0; index < created.length; index++) {
          const project = created[index];
          const scheduledAt = new Date(start.getTime() + index * intervalHours * 3600_000).toISOString();
          const plan = createPlanFromBody({
            projectId: project.id,
            accountId: body.schedule.accountId,
            scheduledAt,
            title: project.publish?.titles?.[0] || project.title,
            body: project.publish?.description || '',
            tags: project.publish?.tags || [],
          });
          if ('id' in plan) planCount += 1;
        }
      }

      const jobs: Job[] = [];
      if (body.render) {
        for (const project of created) jobs.push(createRenderJob(project.id));
      }
      json(r, 201, {
        projects: created.map((project) => ({ id: project.id, title: project.title, status: project.status })),
        planCount,
        jobs: jobs.map((job) => ({ id: job.id, projectId: job.projectId })),
      });
    }],
    ['GET', /^\/api\/jobs$/, async (_p, _req, r) => json(r, 200, { items: listJobs(50) })],
    ['GET', /^\/api\/jobs\/([^/]+)$/, async (p, _req, r) => {
      const job = getJob(p[0]);
      if (!job) return fail(r, 404, '任务不存在');
      json(r, 200, { job });
    }],
    ['POST', /^\/api\/jobs\/([^/]+)\/cancel$/, async (p, _req, r) => {
      const job = getJob(p[0]);
      if (!job) return fail(r, 404, '任务不存在');
      if (job.status === 'queued') {
        job.status = 'canceled';
        job.stage = '已取消';
        job.finishedAt = nowIso();
        saveJob(job);
        emit('job', job);
        updateProject(job.projectId, { status: 'draft' });
        return json(r, 200, { ok: true });
      }
      cancelJob(p[0]);
      json(r, 200, { ok: true });
    }],
    ['POST', /^\/api\/jobs\/([^/]+)\/retry$/, async (p, _req, r) => {
      const job = getJob(p[0]);
      if (!job) return fail(r, 404, '任务不存在');
      const next: Job = {
        ...job,
        id: 'job_' + randomUUID().replace(/-/g, '').slice(0, 10),
        status: 'queued',
        stage: '排队中',
        progress: 1,
        logs: [{ at: nowIso(), level: 'info', message: '重试任务已创建' }],
        error: null,
        createdAt: nowIso(),
        startedAt: null,
        finishedAt: null,
      };
      insertJob(next);
      updateProject(job.projectId, { status: 'queued', error: null });
      emit('job', next);
      enqueueJob(next.id);
      json(r, 202, { job: next });
    }],
    ['POST', /^\/api\/ai\/angles$/, async (_p, req, r) => {
      const body = await readJson(req);
      const theme = String(body.theme || '').trim();
      if (!theme) return fail(r, 400, '请填写主题');
      const platform: Platform = PLATFORMS.includes(body.platform) ? body.platform : '抖音';
      const duration = Number(body.duration) || 60;
      const settings = getSettings();
      const account = body.accountId ? getAccount(String(body.accountId)) : null;
      const recipe = resolveRecipe({
        base: settings.content,
        accountStyle: account?.style,
        override: body.recipe,
        tone: TONES.includes(body.tone) ? body.tone : undefined,
        language: body.language,
      });
      if (llmStatus().configured) {
        try {
          const { chatJson } = await import('./llm.ts');
          const result = await chatJson<{ angles: any[] }>(
            recipe.language === 'en'
            `主题：${theme}\n平台：${platform}\n目标时长：${duration} 秒\n请给出 3 个差异化选题角度，返回 JSON：{"angles":[{"title":"20字内标题","hook":"开场第一句口播，30字内","promise":"观众能获得什么","format":"形式说明","reason":"为什么有效","retention":预估完播率数字}]}`,
          );
          const angles = (result.angles || []).slice(0, 3).map((angle, index) => ({
            id: `angle_llm_${index}`,
            title: String(angle.title || '').slice(0, 40),
            hook: String(angle.hook || ''),
            promise: String(angle.promise || ''),
            format: String(angle.format || ''),
            reason: String(angle.reason || ''),
            retention: Number(angle.retention) || 40,
          }));
          if (angles.length) return json(r, 200, { angles, source: 'llm' });
        } catch {
          // fall through to local generation
        }
      }
      json(r, 200, { angles: generateAngles({ theme, platform, duration, audience: body.audience, tone: body.tone, language: recipe.language }), recipe, source: 'local' });
    }],
    ['POST', /^\/api\/ai\/script$/, async (_p, req, r) => {
      const body = await readJson(req);
      const theme = String(body.theme || '').trim();
      if (!theme) return fail(r, 400, '请填写主题');
      const platform: Platform = PLATFORMS.includes(body.platform) ? body.platform : '抖音';
      const duration = Number(body.duration) || 60;
      const settings = getSettings();
      const account = body.accountId ? getAccount(String(body.accountId)) : null;
      const recipe = resolveRecipe({
        base: settings.content,
        accountStyle: account?.style,
        override: body.recipe,
        tone: TONES.includes(body.tone) ? body.tone : undefined,
        language: body.language,
      });
      const tone = recipe.tone;
      if (llmStatus().configured) {
        try {
          const { chatJson } = await import('./llm.ts');
          const languageRule = recipe.language === 'en'
            ? `Write the script in natural English. Sentence style: ${recipe.sentenceStyle}. Golden-line density: ${recipe.goldenLineDensity}.`
            : `语气：${tone}；句式：${recipe.sentenceStyle}；金句密度：${recipe.goldenLineDensity}。`;
          const systemPrompt = recipe.language === 'en'
            ? 'You are a senior short-video scriptwriter. Write natural, spoken English with concrete ideas. Return JSON only.'
            : '你是一位资深短视频口播编导，写中文口播稿。要求：口语化、句子短、有信息量，不要书面语，不要空话。只返回 JSON。';
          const userPrompt = recipe.language === 'en'
            ? `Topic: ${theme}\nAngle: ${body.angleTitle || ''}\nOpening hook: ${body.hook || ''}\nPlatform: ${platform}\nTarget duration: ${duration} seconds\n${languageRule}\n` +
              `Return JSON: {"title":"title","shots":[{"purpose":"hook/pain/method/case/golden/action","text":"spoken line","visual":"visual cue","seconds":number}]}\n` +
              `Rules: 4-8 shots, total near ${duration}s; first shot is the hook; last shot has a call to action.`
            : `主题：${theme}\n角度：${body.angleTitle || ''}\n开场钩子：${body.hook || ''}\n平台：${platform}\n目标时长：${duration} 秒\n语气：${tone}\n${languageRule}` +
              `返回 JSON：{"title":"标题","shots":[{"purpose":"钩子/痛点/方法/案例/金句/行动","text":"口播文案","visual":"画面与动作提示","seconds":数字}]}\n` +
              `要求：4-8 个镜头，总时长接近 ${duration} 秒；第一句必须是钩子；最后一句必须有行动号召。`;
          const result = await chatJson<{ title: string; shots: any[] }>(systemPrompt, userPrompt);
          const shots = (result.shots || []).map((shot) => ({
            id: id('shot'),
            purpose: String(shot.purpose || '方法'),
            text: String(shot.text || '').trim(),
            visual: String(shot.visual || '正面半身，眼神看镜头'),
            seconds: Number(shot.seconds) || 6,
          })).filter((shot) => shot.text);
          if (shots.length >= 2) {
            return json(r, 200, {
              script: { title: String(result.title || theme).slice(0, 40), tone, persona: body.persona || '主理人', hook: shots[0].text, shots },
              recipe,
              source: 'llm',
            });
          }
        } catch {
          // fall through
        }
      }
      json(r, 200, {
        script: generateScript({
          theme,
          angleTitle: body.angleTitle,
          hook: body.hook,
          platform,
          duration,
          tone,
          persona: body.persona,
          format: body.format,
          recipe,
        }),
        recipe,
        source: 'local',
      });
    }],
    ['POST', /^\/api\/ai\/rewrite$/, async (_p, req, r) => {
      const body = await readJson(req);
      const ops: RewriteOp[] = ['hook', 'trim', 'spoken', 'cta', 'punch', 'tighten'];
      if (!body.script || !ops.includes(body.op)) return fail(r, 400, '参数错误');
      json(r, 200, { script: rewriteScript(body.script, body.op as RewriteOp), op: body.op });
    }],
    ['POST', /^\/api\/ai\/publish$/, async (_p, req, r) => {
      const body = await readJson(req);
      const project = body.projectId ? getProject(body.projectId) : null;
      if (project) {
        const publish = generatePublish(project);
        updateProject(project.id, { publish });
        return json(r, 200, { publish });
      }
      if (!body.topic || !body.script) return fail(r, 400, '参数错误');
      json(r, 200, {
        publish: generatePublish({
          platform: PLATFORMS.includes(body.platform) ? body.platform : '抖音',
          topic: String(body.topic),
          angle: String(body.angle || ''),
          script: body.script,
        }),
      });
    }],
    ['GET', /^\/api\/ai\/status$/, async (_p, _req, r) => json(r, 200, llmStatus())],
    ['POST', /^\/api\/ai\/test$/, async (_p, _req, r) => json(r, 200, await testConnection())],
    ['POST', /^\/api\/driver\/test$/, async (_p, _req, r) => json(r, 200, await testDriver())],
    ['POST', /^\/api\/tts$/, async (_p, req, r) => {
      const body = await readJson(req);
      const text = String(body.text || '').trim().slice(0, 800);
      if (!text) return fail(r, 400, '请输入要合成的文案');
      const voice = getVoice(String(body.voiceId || '')) || listVoices()[0];
      if (!voice) return fail(r, 500, '没有可用音色');
      const speed = Math.max(0.8, Math.min(1.2, Number(body.speed) || 1));
      const hash = createHash('sha1').update(`${text}|${voice.id}|${speed}`).digest('hex').slice(0, 16);
      const dir = path.join(MEDIA_DIR, 'tts');
      fs.mkdirSync(dir, { recursive: true });
      const target = path.join(dir, `${hash}.m4a`);
      if (!fs.existsSync(target)) {
        const raw = path.join(dir, `${hash}.raw`);
        await synthesize({
          text,
          voiceKey: voice.voiceKey,
          engine: voice.engine,
          speed,
          volume: 1,
          outFile: raw,
          tmpDir: dir,
        });
        await runFfmpeg(['-y', '-i', raw, '-c:a', 'aac', '-b:a', '160k', target]);
        fs.rmSync(raw, { force: true });
      }
      const duration = await probeDuration(target);
      json(r, 200, { url: `/media/tts/${hash}.m4a`, duration, text, voice: voice.name });
    }],
    ['PUT', /^\/api\/settings$/, async (_p, req, r) => {
      const body = await readJson(req);
      if (body.render !== undefined && body.render !== null) {
        try {
          validateRenderEnhancementsPatch(body.render);
        } catch (error) {
          return fail(r, 400, (error as Error).message);
        }
      }
      const current = getSettings();
      const next: any = { ...current };
      for (const key of ['brand', 'llm', 'tts', 'render', 'costs', 'quota', 'digitalHuman', 'content'] as const) {
        if (body[key]) next[key] = { ...current[key], ...body[key] };
      }
      if (body.content) next.content = normalizeRecipe(body.content, current.content);
      const renderPatch: Record<string, unknown> = body.render && typeof body.render === 'object' && !Array.isArray(body.render)
        ? { ...body.render }
        : {};
      // Old clients only send illustrationMotion; map it onto the new motion field.
      if (renderPatch.motion === undefined && typeof renderPatch.illustrationMotion === 'boolean') {
        renderPatch.motion = renderPatch.illustrationMotion ? 'rich' : 'off';
      }
      // Old clients only send digitalHuman photoMode/animation; map both static -> off.
      if (renderPatch.lipSync === undefined && body.digitalHuman && typeof body.digitalHuman === 'object') {
        const digitalHuman = { ...current.digitalHuman, ...body.digitalHuman };
        if (digitalHuman.photoMode === 'static' && digitalHuman.animation === 'static') {
          renderPatch.lipSync = 'off';
        } else if (
          current.render.lipSync === 'off'
          && (body.digitalHuman.animation === '2d' || body.digitalHuman.photoMode === 'wav2lip')
        ) {
          renderPatch.lipSync = 'auto';
        }
      }
      if (Object.keys(renderPatch).length) next.render = { ...current.render, ...renderPatch };
      if (next.llm?.apiKey === '••••••••') next.llm.apiKey = current.llm.apiKey;
      if (next.digitalHuman?.apiKey === '••••••••') next.digitalHuman.apiKey = current.digitalHuman.apiKey;
      saveSettings(next);
      emit('settings', sanitizeSettings());
      json(r, 200, { settings: sanitizeSettings() });
    }],
    ['POST', /^\/api\/avatars$/, async (_p, req, r) => {
      const raw = await readRaw(req);
      const { fields, files } = parseMultipart(raw, String(req.headers['content-type'] || ''));
      const file = files.find((item) => item.field === 'file') || files[0];
      if (!file) return fail(r, 400, '请上传形象图片');
      const detected = sniffImageType(file.data);
      if (!/^image\/(png|jpeg|webp)$/.test(file.contentType) || !detected) return fail(r, 400, '仅支持 PNG / JPG / WebP');
      const ext = detected;
      const fileName = `upload-${randomUUID().slice(0, 8)}.${ext}`;
      fs.mkdirSync(path.join(MEDIA_DIR, 'avatars'), { recursive: true });
      fs.writeFileSync(path.join(MEDIA_DIR, 'avatars', fileName), file.data);
      const avatar = {
        id: 'av_up_' + randomUUID().replace(/-/g, '').slice(0, 8),
        name: String(fields.name || '自定义形象').slice(0, 20),
        role: String(fields.role || '自定义').slice(0, 20),
        kind: 'upload' as const,
        image: `/media/avatars/${fileName}`,
        accent: '#8B8F98',
        tags: ['自定义'],
        description: '上传的真人形象素材，用于本地合成。',
        createdAt: nowIso(),
      };
      insertAvatar(avatar);
      json(r, 201, { avatar });
    }],
    ['POST', /^\/api\/avatars\/([^/]+)\/preview$/, async (p, _req, r) => {
      const avatar = listAvatars().find((item) => item.id === p[0]);
      if (!avatar) return fail(r, 404, '形象不存在');
      if (avatar.kind !== 'builtin') return fail(r, 400, '上传形象暂不支持内置动画，请上传内置形象或接入驱动服务');
      try {
        const url = await ensureAvatarPreview(avatar);
        json(r, 200, { url });
      } catch (error) {
        fail(r, 500, (error as Error).message || '试演生成失败');
      }
    }],
    ['DELETE', /^\/api\/avatars\/([^/]+)$/, async (p, _req, r) => {      const avatar = listAvatars().find((item) => item.id === p[0]);
      if (!avatar || avatar.kind !== 'upload') return fail(r, 400, '内置形象不可删除');
      run('DELETE FROM avatars WHERE id = ?', p[0]);
      const avatarFile = safeJoin(MEDIA_DIR, avatar.image.replace(/^\/media\//, ''));
      if (avatarFile) fs.rm(avatarFile, { force: true }, () => undefined);
      json(r, 200, { ok: true });
    }],
    ['GET', /^\/api\/realtime\/status$/, async (_p, _req, r) => json(r, 200, await realtimeStatus())],
    ['POST', /^\/api\/realtime\/session$/, async (_p, req, r) => {
      const body = await readJson(req);
      try {
        const session = await createRealtimeSession(body);
        json(r, 200, session);
      } catch (error) {
        fail(r, 503, (error as Error).message || '实时引擎不可用');
      }
    }],
    ['GET', /^\/api\/realtime\/stream$/, async (_p, req, r, q) => {
      const id = q.get('id') || '';
      if (!id) return fail(r, 400, '缺少会话 ID');
      await proxyRealtimeStream(req, r, id);
    }],
    ['GET', /^\/api\/accounts$/, async (_p, _req, r) => json(r, 200, { items: listAccounts() })],    ['POST', /^\/api\/accounts$/, async (_p, req, r) => {
      const body = await readJson(req);
      if (!PLATFORMS.includes(body.platform)) return fail(r, 400, '请选择平台');
      const account: Account = {
        id: 'acc_' + randomUUID().replace(/-/g, '').slice(0, 10),
        platform: body.platform,
        handle: String(body.handle || '').slice(0, 60),
        name: String(body.name || body.handle || '未命名账号').slice(0, 40),
        followers: Math.max(0, Number(body.followers) || 0),
        note: String(body.note || ''),
        status: body.status === 'paused' ? 'paused' : 'active',
        style: normalizeRecipe(body.style || {
          tone: body.tone,
          sentenceStyle: body.sentenceStyle,
          goldenLineDensity: body.goldenLineDensity,
          language: body.language,
        }),
        createdAt: nowIso(),
      };
      insertAccount(account);
      json(r, 201, { account });
    }],
    ['PATCH', /^\/api\/accounts\/([^/]+)$/, async (p, req, r) => {
      const body = await readJson(req);
      if (body.platform && !PLATFORMS.includes(body.platform)) return fail(r, 400, '平台不支持');
      const existing = getAccount(p[0]);
      if (!existing) return fail(r, 404, '账号不存在');
      const patch: any = { ...body };
      if (body.style || body.tone || body.sentenceStyle || body.goldenLineDensity) {
        patch.style = normalizeRecipe({
          ...existing.style,
          ...(body.style || {}),
          ...(body.tone ? { tone: body.tone } : {}),
          ...(body.sentenceStyle ? { sentenceStyle: body.sentenceStyle } : {}),
          ...(body.goldenLineDensity ? { goldenLineDensity: body.goldenLineDensity } : {}),
          ...(body.language ? { language: body.language } : {}),
        }, existing.style);
      }
      const account = updateAccount(p[0], patch);
      if (!account) return fail(r, 404, '账号不存在');
      json(r, 200, { account });
    }],
    ['DELETE', /^\/api\/accounts\/([^/]+)$/, async (p, _req, r) => {
      run("UPDATE publish_plans SET account_id = '' WHERE account_id = ?", p[0]);
      run('DELETE FROM accounts WHERE id = ?', p[0]);
      json(r, 200, { ok: true });
    }],
    ['GET', /^\/api\/plans$/, async (_p, _req, r, q) => {
      json(r, 200, {
        items: listPlans({
          from: q.get('from') || undefined,
          to: q.get('to') || undefined,
          status: q.get('status') || undefined,
          projectId: q.get('projectId') || undefined,
        }),
      });
    }],
    ['POST', /^\/api\/plans$/, async (_p, req, r) => {
      const body = await readJson(req);
      const plan = createPlanFromBody(body);
      if ('error' in plan) return fail(r, 400, plan.error);
      json(r, 201, { plan: getPlan(plan.id) });
    }],
    ['PATCH', /^\/api\/plans\/([^/]+)$/, async (p, req, r) => {
      const body = await readJson(req);
      if (!getPlan(p[0])) return fail(r, 404, '发布计划不存在');
      const patch: Partial<PublishPlan> = {};
      for (const key of ['accountId', 'platform', 'title', 'body', 'scheduledAt', 'status', 'publishedAt', 'note'] as const) {
        if (body[key] !== undefined) (patch as any)[key] = body[key];
      }
      if (body.tags !== undefined) patch.tags = body.tags;
      if (patch.scheduledAt) {
        const date = new Date(patch.scheduledAt);
        if (Number.isNaN(date.getTime())) return fail(r, 400, '发布时间格式不正确');
        patch.scheduledAt = date.toISOString();
      }
      const plan = updatePlan(p[0], patch);
      if (plan) emit('plan', plan);
      json(r, 200, { plan });
    }],
    ['DELETE', /^\/api\/plans\/([^/]+)$/, async (p, _req, r) => {
      deletePlan(p[0]);
      json(r, 200, { ok: true });
    }],
    ['POST', /^\/api\/plans\/([^/]+)\/publish$/, async (p, req, r) => {
      if (!getPlan(p[0])) return fail(r, 404, '发布计划不存在');
      const body = await readJson(req).catch(() => ({}));
      const publishedAt = body?.publishedAt ? new Date(body.publishedAt) : new Date();
      if (Number.isNaN(publishedAt.getTime())) return fail(r, 400, '发布时间格式不正确');
      const plan = updatePlan(p[0], { status: 'published', publishedAt: publishedAt.toISOString() });
      if (plan) emit('plan', plan);
      json(r, 200, { plan });
    }],
    ['POST', /^\/api\/plans\/([^/]+)\/metrics$/, async (p, req, r) => {
      const plan = getPlan(p[0]);
      if (!plan) return fail(r, 404, '发布计划不存在');
      const body = await readJson(req);
      const number = (value: unknown) => Math.max(0, Math.round(Number(value) || 0));
      let completion = Number(body.completionRate) || 0;
      if (completion > 1) completion = Math.min(1, completion / 100);
      const metric: Metric = {
        planId: plan.id,
        projectId: plan.projectId,
        platform: plan.platform,
        views: number(body.views),
        likes: number(body.likes),
        comments: number(body.comments),
        shares: number(body.shares),
        saves: number(body.saves),
        followerGain: number(body.followerGain),
        completionRate: Math.min(1, completion),
        avgWatchSeconds: Math.max(0, Number(body.avgWatchSeconds) || 0),
        collectedAt: nowIso(),
      };
      upsertMetric(metric);
      if (plan.status === 'scheduled') {
        updatePlan(plan.id, { status: 'published', publishedAt: plan.publishedAt || new Date().toISOString() });
      }
      emit('plan', getPlan(plan.id));
      json(r, 200, { plan: getPlan(plan.id), metric });
    }],
    ['GET', /^\/api\/plans\/([^/]+)\/export$/, async (p, _req, r) => {
      const result = buildExportZip(p[0]);
      if (!result) return fail(r, 404, '发布计划不存在');
      r.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': result.buffer.length,
        'Content-Disposition': `attachment; filename="voicestage-export.zip"; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
        'Cache-Control': 'no-store',
      });
      r.end(result.buffer);
    }],
    ['GET', /^\/api\/analytics$/, async (_p, _req, r, q) => {
      const days = Math.max(7, Math.min(180, Number(q.get('days')) || 30));
      json(r, 200, buildAnalytics(days));
    }],
  ];

  for (const [routeMethod, pattern, handler] of routes) {
    if (routeMethod !== method) continue;
    const match = pathname.match(pattern);
    if (match) {
      await handler(match.slice(1), req, res, url.searchParams);
      return;
    }
  }
  fail(res, 404, '接口不存在');
}

function handleEvents(req: http.IncomingMessage, res: http.ServerResponse): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: hello\ndata: ${JSON.stringify({ at: nowIso() })}\n\n`);
  const listener = (payload: any) => {
    res.write(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  bus.on('event', listener);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(heartbeat);
    bus.off('event', listener);
  });
}

const INDEX_CACHE_SECONDS = 30;

function handleStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
  if (pathname.startsWith('/media/')) {
    // pathname was decoded once while routing; decode again would turn %252e into '..'
    const relative = pathname.slice('/media/'.length);
    const file = safeJoin(MEDIA_DIR, relative);
    if (!file) return fail(res, 403, '禁止访问');
    if (serveFile(req, res, file, 3600)) return;
    return fail(res, 404, '文件不存在');
  }
  const safe = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = safeJoin(WEB_DIR, safe);
  if (!file) return fail(res, 403, '禁止访问');
  const fileCache = safe === 'index.html' ? INDEX_CACHE_SECONDS : 0;
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    if (serveFile(req, res, file, fileCache)) return;
  }
  const indexFile = path.join(WEB_DIR, 'index.html');
  if (serveFile(req, res, indexFile, INDEX_CACHE_SECONDS)) return;
  sendText(res, 404, '前端未构建：缺少 frontend/public/index.html', 'text/plain; charset=utf-8');
}

const server = http.createServer((req, res) => {
  const started = Date.now();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.on('finish', () => {
    if (process.env.VOICESTAGE_LOG === '1') {
      console.log(JSON.stringify({ at: new Date(started).toISOString(), kind: 'http', method: req.method, url: req.url, status: res.statusCode, ms: Date.now() - started }));
    }
  });
  let url: URL;
  let pathname: string;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    pathname = decodeURIComponent(url.pathname);
  } catch {
    fail(res, 400, '请求路径不合法');
    return;
  }
  // Health stays open for container/orchestrator probes. In `users` mode the
  // SPA shell is public (so the login page can render) while API/media need a
  // session; in `basic`/`hybrid` the external Basic protection stays active.
  const mode = authMode();
  const openHealth = req.method === 'GET' && pathname === '/api/health';
  const authPath = pathname === '/api/auth/login' || pathname === '/api/auth/me' || pathname === '/api/auth/logout' || pathname === '/api/auth/password';
  const isRead = req.method === 'GET' || req.method === 'HEAD';
  const staticPublic = mode === 'users' && isRead && !pathname.startsWith('/api/') && !pathname.startsWith('/media/');
  const token = sessionTokenFromRequest(req);
  const session = token ? getSession(token) : null;
  let auth: RequestAuth = { mode, user: null, source: 'none' };
  if (mode === 'off') {
    auth = { mode, user: syntheticUser('local', 'admin'), source: 'off' };
  } else if (mode === 'users') {
    if (session) {
      auth = { mode, user: session.user, source: 'session', session, csrfToken: session.csrfToken };
    } else if (!(openHealth || authPath || staticPublic)) {
      unauthorizedJson(res);
      return;
    }
  } else {
    const basicOk = isBasicAuthorized(req);
    if (openHealth) {
      auth = { mode, user: null, source: 'none' };
    } else if (basicOk) {
      auth = { mode, user: syntheticUser(process.env.DEVFLOW_AUTH_USER || 'admin', 'admin'), source: 'basic' };
    } else if (mode === 'hybrid' && session && pathname !== '/api/auth/login') {
      auth = { mode, user: session.user, source: 'session', session, csrfToken: session.csrfToken };
    } else {
      unauthorizedBasic(res);
      return;
    }
  }
  const mutating = !isRead && req.method !== 'OPTIONS';
  if (mutating && auth.source === 'session' && !authPath) {
    if (!originAllowed(req) || !verifyCsrf(req, auth.session)) {
      forbiddenJson(res, 'CSRF 校验失败');
      return;
    }
  }
  setRequestAuth(req, auth);
  if (pathname === '/api/events') return handleEvents(req, res);
  if (pathname.startsWith('/api/')) {
    handleApi(req, res, url, pathname).catch((error) => {
      const httpError = error instanceof HttpError ? error : null;
      const authError = error instanceof AuthError ? error : null;
      const status = httpError?.status || authError?.status || 500;
      const clientMessage = httpError?.message || authError?.message || (status >= 500 ? '服务器内部错误' : (error as Error)?.message || '请求失败');
      if (!res.headersSent) fail(res, status, clientMessage);
      if (status >= 500) console.error('[api-error]', req.method, pathname, String(error), (error as Error)?.stack);
    });
    return;
  }
  handleStatic(req, res, pathname);
});

const shutdown = createShutdownController({
  server,
  cancelActiveJob,
  waitForIdle: waitForQueueIdle,
  shutdownRealtime,
  checkpointDb: () => db.exec('PRAGMA wal_checkpoint(TRUNCATE);'),
  closeDb: () => db.close(),
  log: (event, fields = {}) => {
    logJson(event, fields);
    if (event === 'shutdown' && fields.phase === 'start') console.log(`[shutdown] 收到 ${fields.signal}，正在安全停止…`);
    if (event === 'shutdown' && fields.phase === 'done') console.log('[shutdown] 数据已落盘，进程退出');
  },
  exit: (code) => process.exit(code),
});
process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });

const recovered = recoverInterruptedJobs();
const cleanup = cleanupStaleTemp();
ensureAssets();
const artwork = await ensureArtwork();
const seeded = await seedIfEmpty();
seedPublishIfEmpty();
const bootstrapAdmin = await ensureBootstrapAdmin();
cleanupLoginAttempts();
process.on('exit', () => shutdownRealtime());
// Warm the expensive probes in the background so the first health/bootstrap
// request does not pay for python/ffmpeg spawns (concurrent requests join it).
void Promise.allSettled([ffmpegReady(), edgeAvailable(), avatarEngineStatus(), realtimeStatus(), lipSyncStatus(), motionEngineStatus()]);

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  VoiceStage 口播工场');
  console.log(`  Web    http://${HOST}:${PORT}/`);
  console.log(`  API    http://${HOST}:${PORT}/api/bootstrap`);
  const startupMode = authMode();
  const modeLabel = startupMode === 'off'
    ? 'disabled (local mode)'
    : startupMode === 'users'
      ? 'multi-user sessions + RBAC'
      : startupMode === 'hybrid'
        ? 'hybrid (Basic or session)'
        : `Basic (user: ${process.env.DEVFLOW_AUTH_USER || ''})`;
  console.log(`  Auth   ${modeLabel}`);
  if (bootstrapAdmin.created) console.log(`  初始管理员：${bootstrapAdmin.username}（密码来自部署环境变量，已哈希存储）`);
  console.log(seeded.seeded ? '  首次启动：已写入形象、音色与示例项目' : '');
  if (recovered.jobs) console.log(`  启动恢复：${recovered.jobs} 个中断任务已标记为可重试`);
  if (cleanup.removed.length || cleanup.cacheTempRemoved) console.log(`  启动清理：移除 ${cleanup.removed.length} 个过期临时目录、${cleanup.cacheTempRemoved} 个缓存暂存目录`);
  if (artwork.generated.length) console.log(`  首次启动：已生成${artwork.generated.join('、')}`);
  for (const skipped of artwork.skipped) console.log(`  ! 静态素材未生成：${skipped}`);
  console.log('');
});
