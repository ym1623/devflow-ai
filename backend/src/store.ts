import { all, get, jsonParse, nowIso, run } from './db.ts';
import { normalizeRecipe } from './recipe.ts';
import { normalizeRenderOverrides } from './enhancements.ts';
import type { RenderOverrides } from './enhancements.ts';
import type {
  Account,
  Avatar,
  Job,
  JobLogLine,
  Metric,
  PlanWithMeta,
  Project,
  PublishPack,
  PublishPlan,
  QcReport,
  ScriptPayload,
  Voice,
} from './types.ts';

type Row = Record<string, any>;

function parseStoredOverrides(value: unknown): RenderOverrides {
  const parsed = typeof value === 'string' ? jsonParse<unknown>(value, {}) : value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  try {
    return normalizeRenderOverrides(parsed);
  } catch {
    return {};
  }
}

export function rowToProject(row: Row): Project {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    topic: row.topic,
    angle: row.angle,
    platform: row.platform,
    ratio: row.ratio,
    targetDuration: row.target_duration,
    avatarId: row.avatar_id,
    voiceId: row.voice_id,
    subtitleStyle: row.subtitle_style,
    bgm: row.bgm,
    speed: row.speed,
    outroEnabled: Boolean(row.outro_enabled),
    outroText: row.outro_text || '',
    script: jsonParse<ScriptPayload>(row.script_json, { title: '', tone: '干货', persona: '主理人', hook: '', shots: [] }),
    recipe: normalizeRecipe(jsonParse(row.recipe_json, {})),
    publish: jsonParse<PublishPack>(row.publish_json, { titles: [], description: '', tags: [], coverText: '', bestTime: '', platformTips: [] }),
    qc: row.qc_json ? jsonParse<QcReport>(row.qc_json, null as any) : null,
    cost: row.cost_json ? jsonParse<Project['cost']>(row.cost_json, null as any) : null,
    media: jsonParse<Project['media']>(row.media_json, {}),
    renderOverrides: parseStoredOverrides(row.render_overrides_json),
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listProjects(filter: { status?: string; q?: string; limit?: number } = {}): Project[] {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.status && filter.status !== 'all') {
    clauses.push('status = ?');
    params.push(filter.status);
  }
  if (filter.q) {
    clauses.push('(title LIKE ? OR topic LIKE ? OR angle LIKE ?)');
    const like = `%${filter.q}%`;
    params.push(like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = all<Row>(
    `SELECT * FROM projects ${where} ORDER BY updated_at DESC LIMIT ${Math.min(200, filter.limit || 60)}`,
    ...params,
  );
  return rows.map(rowToProject);
}

export function getProject(id: string): Project | null {
  const row = get<Row>('SELECT * FROM projects WHERE id = ?', id);
  return row ? rowToProject(row) : null;
}

export function insertProject(project: Project): Project {
  run(
    `INSERT INTO projects (id, title, status, topic, angle, platform, ratio, target_duration, avatar_id, voice_id,
      subtitle_style, bgm, speed, outro_enabled, outro_text, script_json, recipe_json, publish_json, qc_json, cost_json, media_json, render_overrides_json, error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    project.id,
    project.title,
    project.status,
    project.topic,
    project.angle,
    project.platform,
    project.ratio,
    project.targetDuration,
    project.avatarId,
    project.voiceId,
    project.subtitleStyle,
    project.bgm,
    project.speed,
    project.outroEnabled ? 1 : 0,
    project.outroText,
    JSON.stringify(project.script),
    JSON.stringify(normalizeRecipe(project.recipe)),
    JSON.stringify(project.publish),
    project.qc ? JSON.stringify(project.qc) : null,
    project.cost ? JSON.stringify(project.cost) : null,
    JSON.stringify(project.media),
    JSON.stringify(project.renderOverrides || {}),
    project.error,
    project.createdAt,
    project.updatedAt,
  );
  return project;
}

const UPDATABLE: Record<string, string> = {
  title: 'title',
  status: 'status',
  topic: 'topic',
  angle: 'angle',
  platform: 'platform',
  ratio: 'ratio',
  targetDuration: 'target_duration',
  avatarId: 'avatar_id',
  voiceId: 'voice_id',
  subtitleStyle: 'subtitle_style',
  bgm: 'bgm',
  speed: 'speed',
  outroEnabled: 'outro_enabled',
  outroText: 'outro_text',
  script: 'script_json',
  recipe: 'recipe_json',
  publish: 'publish_json',
  qc: 'qc_json',
  cost: 'cost_json',
  media: 'media_json',
  renderOverrides: 'render_overrides_json',
  error: 'error',
};

export function updateProject(id: string, patch: Partial<Project>): Project | null {
  const keys = Object.keys(patch).filter((key) => key in UPDATABLE);
  if (!keys.length) return getProject(id);
  const assignments = keys.map((key) => `${UPDATABLE[key]} = ?`).join(', ');
  const values = keys.map((key) => {
    const value = (patch as any)[key];
    if (key === 'outroEnabled') return value ? 1 : 0;
    if (key === 'recipe') return JSON.stringify(normalizeRecipe(value));
    if (key === 'renderOverrides') return JSON.stringify(value || {});
    if (key === 'script' || key === 'publish' || key === 'qc' || key === 'cost' || key === 'media') {
      return value === null ? null : JSON.stringify(value);
    }
    return value;
  });
  run(`UPDATE projects SET ${assignments}, updated_at = ? WHERE id = ?`, ...values, nowIso(), id);
  return getProject(id);
}

export function deleteProject(id: string): void {
  run('DELETE FROM metrics WHERE project_id = ?', id);
  run('DELETE FROM publish_plans WHERE project_id = ?', id);
  run('DELETE FROM jobs WHERE project_id = ?', id);
  run('DELETE FROM projects WHERE id = ?', id);
}

export function listAvatars(): Avatar[] {
  return all<Row>('SELECT * FROM avatars ORDER BY created_at ASC').map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role,
    kind: row.kind,
    image: row.image,
    accent: row.accent,
    tags: jsonParse<string[]>(row.tags_json, []),
    description: row.description,
    createdAt: row.created_at,
  }));
}

export function getAvatar(id: string): Avatar | null {
  const row = get<Row>('SELECT * FROM avatars WHERE id = ?', id);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    kind: row.kind,
    image: row.image,
    accent: row.accent,
    tags: jsonParse<string[]>(row.tags_json, []),
    description: row.description,
    createdAt: row.created_at,
  };
}

export function insertAvatar(avatar: Avatar): void {
  run(
    'INSERT INTO avatars (id, name, role, kind, image, accent, tags_json, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    avatar.id,
    avatar.name,
    avatar.role,
    avatar.kind,
    avatar.image,
    avatar.accent,
    JSON.stringify(avatar.tags),
    avatar.description,
    avatar.createdAt,
  );
}

export function listVoices(): Voice[] {
  return all<Row>('SELECT * FROM voices ORDER BY rowid ASC').map((row) => ({
    id: row.id,
    name: row.name,
    engine: row.engine,
    voiceKey: row.voice_key,
    lang: row.lang,
    gender: row.gender,
    accent: row.accent,
    description: row.description,
    tags: jsonParse<string[]>(row.tags_json, []),
  }));
}

export function getVoice(id: string): Voice | null {
  const row = get<Row>('SELECT * FROM voices WHERE id = ?', id);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    engine: row.engine,
    voiceKey: row.voice_key,
    lang: row.lang,
    gender: row.gender,
    accent: row.accent,
    description: row.description,
    tags: jsonParse<string[]>(row.tags_json, []),
  };
}

export function insertVoice(voice: Voice): void {
  run(
    'INSERT INTO voices (id, name, engine, voice_key, lang, gender, accent, description, tags_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    voice.id,
    voice.name,
    voice.engine,
    voice.voiceKey,
    voice.lang,
    voice.gender,
    voice.accent,
    voice.description,
    JSON.stringify(voice.tags),
  );
}

export function rowToJob(row: Row): Job {
  return {
    id: row.id,
    projectId: row.project_id,
    type: row.type,
    status: row.status,
    stage: row.stage,
    progress: row.progress,
    logs: jsonParse<JobLogLine[]>(row.logs_json, []),
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export function insertJob(job: Job): void {
  run(
    'INSERT INTO jobs (id, project_id, type, status, stage, progress, logs_json, error, created_at, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    job.id,
    job.projectId,
    job.type,
    job.status,
    job.stage,
    job.progress,
    JSON.stringify(job.logs),
    job.error,
    job.createdAt,
    job.startedAt,
    job.finishedAt,
  );
}

export function getJob(id: string): Job | null {
  const row = get<Row>('SELECT * FROM jobs WHERE id = ?', id);
  return row ? rowToJob(row) : null;
}

export function listJobs(limit = 40): Job[] {
  return all<Row>('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?', limit).map(rowToJob);
}

export function saveJob(job: Job): void {
  run(
    'UPDATE jobs SET status = ?, stage = ?, progress = ?, logs_json = ?, error = ?, started_at = ?, finished_at = ? WHERE id = ?',
    job.status,
    job.stage,
    job.progress,
    JSON.stringify(job.logs.slice(-200)),
    job.error,
    job.startedAt,
    job.finishedAt,
    job.id,
  );
}

/* ---------------- accounts ---------------- */
function rowToAccount(row: Row): Account {
  return {
    id: row.id,
    platform: row.platform,
    handle: row.handle,
    name: row.name,
    followers: row.followers,
    note: row.note,
    status: row.status,
    style: normalizeRecipe(jsonParse(row.style_json, {})),
    createdAt: row.created_at,
  };
}

export function listAccounts(): Account[] {
  return all<Row>('SELECT * FROM accounts ORDER BY created_at ASC').map(rowToAccount);
}

export function getAccount(id: string): Account | null {
  const row = get<Row>('SELECT * FROM accounts WHERE id = ?', id);
  return row ? rowToAccount(row) : null;
}

export function insertAccount(account: Account): void {
  run(
    'INSERT INTO accounts (id, platform, handle, name, followers, note, status, style_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    account.id,
    account.platform,
    account.handle,
    account.name,
    account.followers,
    account.note,
    account.status,
    JSON.stringify(normalizeRecipe(account.style)),
    account.createdAt,
  );
}

export function updateAccount(id: string, patch: Partial<Account>): Account | null {
  const map: Record<string, string> = {
    platform: 'platform',
    handle: 'handle',
    name: 'name',
    followers: 'followers',
    note: 'note',
    status: 'status',
    style: 'style_json',
  };
  const keys = Object.keys(patch).filter((key) => key in map);
  if (keys.length) {
    run(
      `UPDATE accounts SET ${keys.map((key) => `${map[key]} = ?`).join(', ')} WHERE id = ?`,
      ...keys.map((key) => (key === 'style' ? JSON.stringify(normalizeRecipe((patch as any).style)) : (patch as any)[key])),
      id,
    );
  }
  return getAccount(id);
}

export function deleteAccount(id: string): void {
  run('DELETE FROM accounts WHERE id = ?', id);
}

export function countPlansByAccount(accountId: string): number {
  return get<{ n: number }>('SELECT COUNT(*) as n FROM publish_plans WHERE account_id = ?', accountId)?.n || 0;
}

/* ---------------- publish plans ---------------- */
function rowToMetric(row: Row): Metric {
  return {
    planId: row.plan_id,
    projectId: row.project_id,
    platform: row.platform,
    views: row.views,
    likes: row.likes,
    comments: row.comments,
    shares: row.shares,
    saves: row.saves,
    followerGain: row.follower_gain,
    completionRate: row.completion_rate,
    avgWatchSeconds: row.avg_watch_seconds,
    collectedAt: row.collected_at,
  };
}

export function rowToPlan(row: Row): PlanWithMeta {
  return {
    id: row.id,
    projectId: row.project_id,
    accountId: row.account_id,
    platform: row.platform,
    title: row.title,
    body: row.body,
    tags: jsonParse<string[]>(row.tags_json, []),
    scheduledAt: row.scheduled_at,
    status: row.status,
    publishedAt: row.published_at,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    projectTitle: row.project_title || '',
    projectCover: row.project_cover || '',
    projectDuration: row.project_duration || 0,
    accountName: row.account_name || '',
    accountHandle: row.account_handle || '',
    metric: row.plan_id_metric ? rowToMetric({
      plan_id: row.plan_id_metric,
      project_id: row.metric_project_id,
      platform: row.metric_platform,
      views: row.views,
      likes: row.likes,
      comments: row.comments,
      shares: row.shares,
      saves: row.saves,
      follower_gain: row.follower_gain,
      completion_rate: row.completion_rate,
      avg_watch_seconds: row.avg_watch_seconds,
      collected_at: row.collected_at,
    }) : null,
  };
}

const PLAN_SELECT = `
  SELECT p.*,
    pr.title as project_title,
    pr.media_json as project_media_json,
    a.name as account_name,
    a.handle as account_handle,
    m.plan_id as plan_id_metric,
    m.project_id as metric_project_id,
    m.platform as metric_platform,
    m.views, m.likes, m.comments, m.shares, m.saves, m.follower_gain,
    m.completion_rate, m.avg_watch_seconds, m.collected_at
  FROM publish_plans p
  LEFT JOIN projects pr ON pr.id = p.project_id
  LEFT JOIN accounts a ON a.id = p.account_id
  LEFT JOIN metrics m ON m.plan_id = p.id
`;

function hydratePlan(row: Row): PlanWithMeta {
  const plan = rowToPlan(row);
  const media = jsonParse<Project['media']>(row.project_media_json, {});
  plan.projectCover = media.posterUrl || '';
  plan.projectDuration = media.durationSec || 0;
  return plan;
}

export function listPlans(filter: { from?: string; to?: string; status?: string; projectId?: string } = {}): PlanWithMeta[] {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.from) {
    clauses.push('p.scheduled_at >= ?');
    params.push(filter.from);
  }
  if (filter.to) {
    clauses.push('p.scheduled_at <= ?');
    params.push(filter.to);
  }
  if (filter.status && filter.status !== 'all') {
    clauses.push('p.status = ?');
    params.push(filter.status);
  }
  if (filter.projectId) {
    clauses.push('p.project_id = ?');
    params.push(filter.projectId);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return all<Row>(`${PLAN_SELECT} ${where} ORDER BY p.scheduled_at ASC LIMIT 400`, ...params).map(hydratePlan);
}

export function getPlan(id: string): PlanWithMeta | null {
  const row = get<Row>(`${PLAN_SELECT} WHERE p.id = ?`, id);
  return row ? hydratePlan(row) : null;
}

export function insertPlan(plan: PublishPlan): void {
  run(
    `INSERT INTO publish_plans (id, project_id, account_id, platform, title, body, tags_json, scheduled_at, status, published_at, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    plan.id,
    plan.projectId,
    plan.accountId,
    plan.platform,
    plan.title,
    plan.body,
    JSON.stringify(plan.tags),
    plan.scheduledAt,
    plan.status,
    plan.publishedAt,
    plan.note,
    plan.createdAt,
    plan.updatedAt,
  );
}

export function updatePlan(id: string, patch: Partial<PublishPlan>): PlanWithMeta | null {
  const map: Record<string, string> = {
    accountId: 'account_id',
    platform: 'platform',
    title: 'title',
    body: 'body',
    tags: 'tags_json',
    scheduledAt: 'scheduled_at',
    status: 'status',
    publishedAt: 'published_at',
    note: 'note',
  };
  const keys = Object.keys(patch).filter((key) => key in map);
  if (keys.length) {
    const values = keys.map((key) => (key === 'tags' ? JSON.stringify(patch.tags) : (patch as any)[key]));
    run(
      `UPDATE publish_plans SET ${keys.map((key) => `${map[key]} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      ...values,
      nowIso(),
      id,
    );
  }
  return getPlan(id);
}

export function deletePlan(id: string): void {
  run('DELETE FROM metrics WHERE plan_id = ?', id);
  run('DELETE FROM publish_plans WHERE id = ?', id);
}

/* ---------------- metrics ---------------- */
export function getMetric(planId: string): Metric | null {
  const row = get<Row>('SELECT * FROM metrics WHERE plan_id = ?', planId);
  return row ? rowToMetric(row) : null;
}

export function listMetrics(): Metric[] {
  return all<Row>('SELECT * FROM metrics ORDER BY collected_at DESC').map(rowToMetric);
}

export function upsertMetric(metric: Metric): void {
  run(
    `INSERT INTO metrics (plan_id, project_id, platform, views, likes, comments, shares, saves, follower_gain, completion_rate, avg_watch_seconds, collected_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(plan_id) DO UPDATE SET
       views = excluded.views, likes = excluded.likes, comments = excluded.comments,
       shares = excluded.shares, saves = excluded.saves, follower_gain = excluded.follower_gain,
       completion_rate = excluded.completion_rate, avg_watch_seconds = excluded.avg_watch_seconds,
       collected_at = excluded.collected_at`,
    metric.planId,
    metric.projectId,
    metric.platform,
    metric.views,
    metric.likes,
    metric.comments,
    metric.shares,
    metric.saves,
    metric.followerGain,
    metric.completionRate,
    metric.avgWatchSeconds,
    metric.collectedAt,
  );
}

export function listPlanCounts(): { scheduled: number; published: number } {
  const row = get<{ scheduled: number; published: number }>(
    `SELECT
      SUM(CASE WHEN status = 'scheduled' THEN 1 ELSE 0 END) as scheduled,
      SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) as published
     FROM publish_plans`,
  );
  return { scheduled: row?.scheduled || 0, published: row?.published || 0 };
}
