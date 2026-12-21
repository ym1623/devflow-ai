import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ENGINE_DIR, MEDIA_DIR, PYTHON_CANDIDATES, SEEDS_DIR } from './config.ts';
import { generateAngles, generatePublish, generateScript, estimateCost, runQc } from './content.ts';
import { all, get, nowIso } from './db.ts';
import { attachIllustrations } from './illustration.ts';
import { getSettings, saveSettings } from './settings.ts';
import {
  getAvatar,
  insertAccount,
  insertAvatar,
  insertPlan,
  insertProject,
  insertVoice,
  listAccounts,
  listAvatars,
  listVoices,
  upsertMetric,
} from './store.ts';
import type { Account, Avatar, Platform, Project, PublishPlan, Voice } from './types.ts';

export const AVATARS: Omit<Avatar, 'createdAt'>[] = [
  {
    id: 'av_linlan',
    name: '林岚',
    role: '知性主播',
    kind: 'builtin',
    image: '/media/avatars/av_linlan.png',
    accent: '#FF6B4A',
    tags: ['知识口播', '商业', '女性'],
    description: '温柔但结论明确，适合讲认知、方法论与职场内容。',
  },
  {
    id: 'av_chenmo',
    name: '陈默',
    role: '科技极客',
    kind: 'builtin',
    image: '/media/avatars/av_chenmo.png',
    accent: '#4FA8FF',
    tags: ['AI', '数码', '测评'],
    description: '语速偏快、逻辑强，适合 AI 工具与产品测评。',
  },
  {
    id: 'av_surui',
    name: '苏芮',
    role: '财经姐姐',
    kind: 'builtin',
    image: '/media/avatars/av_surui.png',
    accent: '#E8B44C',
    tags: ['财经', '商业分析', '口播'],
    description: '专业稳重，适合财经解读与行业分析。',
  },
  {
    id: 'av_ayou',
    name: '阿柚',
    role: '生活主理人',
    kind: 'builtin',
    image: '/media/avatars/av_ayou.png',
    accent: '#7BD3A8',
    tags: ['生活方式', '探店', 'vlog'],
    description: '亲和自然，适合探店、生活记录与种草。',
  },
  {
    id: 'av_zhouye',
    name: '周野',
    role: '知识青年',
    kind: 'builtin',
    image: '/media/avatars/av_zhouye.png',
    accent: '#B18CFF',
    tags: ['成长', '读书', '观点'],
    description: '克制、有观点，适合读书分享与深度观点输出。',
  },
  {
    id: 'av_aurora',
    name: 'Aurora',
    role: '品牌代言',
    kind: 'builtin',
    image: '/media/avatars/av_aurora.png',
    accent: '#FF7AB6',
    tags: ['品牌', '美妆', '时尚'],
    description: '时尚感强，适合品牌宣传、美妆与新品发布。',
  },
  {
    id: 'av_stick',
    name: '小火',
    role: '火柴人主播',
    kind: 'builtin',
    image: '/media/avatars/av_stick.png',
    accent: '#2A56A0',
    tags: ['手绘', '科普', '火柴人'],
    description: '白纸手绘风的火柴人主播，配手绘图讲清一个方法或结构。',
  },
];

export const VOICES: Voice[] = [
  {
    id: 'vo_xiaoxiao',
    name: '晓晓',
    engine: 'edge',
    voiceKey: 'zh-CN-XiaoxiaoNeural',
    lang: 'zh-CN',
    gender: 'female',
    accent: '#FF6B4A',
    description: '自然亲和，适合大多数口播场景。',
    tags: ['通用', '亲和'],
  },
  {
    id: 'vo_yunxi',
    name: '云希',
    engine: 'edge',
    voiceKey: 'zh-CN-YunxiNeural',
    lang: 'zh-CN',
    gender: 'male',
    accent: '#4FA8FF',
    description: '清朗青年音，适合科技与测评内容。',
    tags: ['科技', '青年'],
  },
  {
    id: 'vo_yunyang',
    name: '云扬',
    engine: 'edge',
    voiceKey: 'zh-CN-YunyangNeural',
    lang: 'zh-CN',
    gender: 'male',
    accent: '#E8B44C',
    description: '新闻播报质感，适合财经与行业解读。',
    tags: ['财经', '播报'],
  },
  {
    id: 'vo_xiaoyi',
    name: '晓伊',
    engine: 'edge',
    voiceKey: 'zh-CN-XiaoyiNeural',
    lang: 'zh-CN',
    gender: 'female',
    accent: '#FF7AB6',
    description: '元气明亮，适合种草与生活方式内容。',
    tags: ['种草', '活力'],
  },
  {
    id: 'vo_huihui',
    name: '慧慧（本地）',
    engine: 'sapi',
    voiceKey: 'Microsoft Huihui Desktop',
    lang: 'zh-CN',
    gender: 'female',
    accent: '#8B8F98',
    description: 'Windows 内置离线音色，无网络也能出片。',
    tags: ['离线', '兜底'],
  },
];

/**
 * Seed rows live in database/seeds so the built-in hosts and voices can change
 * without touching code. The arrays below stay as the fallback.
 */
function loadSeed<T>(fileName: string, fallback: T[]): T[] {
  const candidate = path.join(SEEDS_DIR, fileName);
  if (!fs.existsSync(candidate)) return fallback;
  try {
    const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
    return Array.isArray(parsed) && parsed.length ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

const SEED_AVATARS = loadSeed<Omit<Avatar, 'createdAt'>>('avatars.json', AVATARS);
const SEED_VOICES = loadSeed<Voice>('voices.json', VOICES);

const SAMPLE_PROJECTS: {
  title: string;
  topic: string;
  platform: Platform;
  duration: number;
  avatarId: string;
  voiceId: string;
  style: string;
  tone: string;
}[] = [
  {
    title: 'AI 数字人探店：普通人怎么用一条视频拿到商单',
    topic: 'AI 数字人探店',
    platform: '抖音',
    duration: 60,
    avatarId: 'av_linlan',
    voiceId: 'vo_xiaoxiao',
    style: 'impact',
    tone: '干货',
  },
  {
    title: '为什么你的第一条口播视频没人看',
    topic: '口播视频没人看',
    platform: '视频号',
    duration: 45,
    avatarId: 'av_chenmo',
    voiceId: 'vo_yunxi',
    style: 'cinema',
    tone: '犀利',
  },
  {
    title: '把口播脚本写成爆款结构的 3 个动作',
    topic: '口播脚本结构',
    platform: '小红书',
    duration: 45,
    avatarId: 'av_surui',
    voiceId: 'vo_yunyang',
    style: 'paper',
    tone: '干货',
  },
];

/**
 * A fresh data directory has no artwork. Generate it with the bundled Python
 * engines instead of shipping binary assets in the repository.
 */
function runPythonEngine(scriptName: string): Promise<void> {
  const python = PYTHON_CANDIDATES.find((candidate) => fs.existsSync(candidate));
  const script = path.join(ENGINE_DIR, scriptName);
  if (!python || !fs.existsSync(script)) {
    return Promise.reject(new Error(`${scriptName} 或 Python 不可用`));
  }
  return new Promise<void>((resolve, reject) => {
    const child = spawn(python, [script], { stdio: 'ignore' });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${scriptName} 退出码 ${code}`))));
  });
}

const hasFiles = (dir: string, extension: string): boolean =>
  fs.existsSync(dir) && fs.readdirSync(dir).some((name) => name.endsWith(extension));

export async function ensureArtwork(): Promise<{ generated: string[]; skipped: string[] }> {
  const generated: string[] = [];
  const skipped: string[] = [];
  const jobs: { dir: string; extension: string; engine: string; label: string }[] = [
    { dir: path.join(MEDIA_DIR, 'avatars'), extension: '.png', engine: 'make-assets.py', label: '形象与背景' },
    { dir: path.join(MEDIA_DIR, 'bgm'), extension: '.wav', engine: 'make-bgm.py', label: '背景音乐' },
  ];
  for (const job of jobs) {
    if (hasFiles(job.dir, job.extension)) continue;
    try {
      await runPythonEngine(job.engine);
      generated.push(job.label);
    } catch (error) {
      skipped.push(`${job.label}（${(error as Error).message}）`);
    }
  }
  return { generated, skipped };
}

export function ensureAssets(): void {
  fs.mkdirSync(path.join(MEDIA_DIR, 'avatars'), { recursive: true });
  fs.mkdirSync(path.join(MEDIA_DIR, 'backgrounds'), { recursive: true });
  fs.mkdirSync(path.join(MEDIA_DIR, 'projects'), { recursive: true });
}

export async function seedIfEmpty(): Promise<{ seeded: boolean }> {
  ensureAssets();
  const avatarCount = get<{ n: number }>('SELECT COUNT(*) as n FROM avatars')?.n || 0;
  if (!avatarCount) {
    for (const avatar of SEED_AVATARS) insertAvatar({ ...avatar, createdAt: nowIso() });
  } else {
    // keep newly shipped built-in hosts available in existing databases
    for (const avatar of SEED_AVATARS) {
      if (!getAvatar(avatar.id)) insertAvatar({ ...avatar, createdAt: nowIso() });
    }
  }
  const voiceCount = get<{ n: number }>('SELECT COUNT(*) as n FROM voices')?.n || 0;
  if (!voiceCount) {
    for (const voice of SEED_VOICES) insertVoice(voice);
  }

  const settings = getSettings();
  if (!settings.brand.name) saveSettings({ brand: { ...settings.brand, name: 'VoiceStage 口播工场' } });

  const projectCount = get<{ n: number }>('SELECT COUNT(*) as n FROM projects')?.n || 0;
  if (projectCount === 0) {
    for (const sample of SAMPLE_PROJECTS) {
      const angles = generateAngles({
        theme: sample.topic,
        platform: sample.platform,
        duration: sample.duration,
      });
      const angle = angles[0];
      const script = generateScript({
        theme: sample.topic,
        angleTitle: angle.title,
        hook: angle.hook,
        platform: sample.platform,
        duration: sample.duration,
        tone: sample.tone,
        persona: '主理人',
        format: angle.format,
      });
      const project: Project = {
        id: 'prj_' + Math.random().toString(36).slice(2, 10),
        title: sample.title,
        status: 'draft',
        topic: sample.topic,
        angle: angle.title,
        platform: sample.platform,
        ratio: '9:16',
        targetDuration: sample.duration,
        avatarId: sample.avatarId,
        voiceId: sample.voiceId,
        subtitleStyle: sample.style,
        bgm: sample.tone === '犀利' ? 'night' : sample.platform === '小红书' ? 'story' : 'morning',
        speed: 1,
        outroEnabled: true,
        outroText: getSettings().brand.ctaText,
        script,
        publish: generatePublish({ platform: sample.platform, topic: sample.topic, angle: angle.title, script }),
        qc: null,
        cost: null,
        media: {},
        renderOverrides: {},
        error: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      project.qc = runQc(project);
      project.cost = estimateCost(project, getSettings().costs);
      insertProject(project);
      // demo projects should look like a finished first run: give them illustrations
      await attachIllustrations(project);
    }
    return { seeded: true };
  }
  return { seeded: false };
}

export function assetsStatus(): { avatars: number; voices: number; projects: number } {
  return {
    avatars: listAvatars().length,
    voices: listVoices().length,
    projects: all('SELECT id FROM projects').length,
  };
}

const ACCOUNTS: Omit<Account, 'createdAt'>[] = [
  { id: 'acc_douyin_main', platform: '抖音', handle: '@koubo_linlan', name: '林岚 · 口播工场', followers: 12800, note: '主账号，工作日晚 8 点更新', status: 'active' },
  { id: 'acc_shipinhao', platform: '视频号', handle: '@koubo_studio', name: '口播工场 · 视频号', followers: 6400, note: '同步长版本，偏职场人群', status: 'active' },
  { id: 'acc_xiaohongshu', platform: '小红书', handle: '@koubo_notes', name: '口播工场 · 小红书', followers: 3100, note: '图文 + 短视频，做干货合集', status: 'active' },
  { id: 'acc_kuaishou', platform: '快手', handle: '@koubo_ks', name: '口播工场 · 快手', followers: 2200, note: '生活化表达，测试下沉人群', status: 'active' },
  { id: 'acc_bilibili', platform: 'B站', handle: '@koubo_bili', name: '口播工场 · B站', followers: 1800, note: '横屏知识区，周更', status: 'paused' },
];

function daysAgo(days: number, hour = 20, minute = 0): Date {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, minute, 0, 0);
  return date;
}

function daysAhead(days: number, hour = 20, minute = 0): Date {
  return daysAgo(-days, hour, minute);
}

/** Seed the publishing desk (accounts + plans + metrics) once. */
export function seedPublishIfEmpty(): void {
  if (!listAccounts().length) {
    for (const account of ACCOUNTS) insertAccount({ ...account, createdAt: nowIso() });
  }

  const planCount = get<{ n: number }>('SELECT COUNT(*) as n FROM publish_plans')?.n || 0;
  if (planCount > 0) return;

  const done = all<{ id: string; title: string; platform: string }>(
    "SELECT id, title, platform FROM projects WHERE status = 'done' ORDER BY updated_at DESC LIMIT 8",
  );
  if (!done.length) return;

  const findProject = (keyword: string) => done.find((project) => project.title.includes(keyword)) || done[0];
  const first = findProject('数字人探店');
  const second = findProject('口播视频没人看') || done.find((project) => project.id !== first.id) || done[0];

  const plan = (input: Partial<PublishPlan> & Pick<PublishPlan, 'projectId' | 'accountId' | 'platform' | 'title' | 'scheduledAt' | 'status'>): PublishPlan => ({
    id: 'plan_' + Math.random().toString(36).slice(2, 10),
    body: '',
    tags: [],
    publishedAt: null,
    note: '',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    ...input,
  } as PublishPlan);

  const publishedPlan: PublishPlan = plan({
    projectId: first.id,
    accountId: 'acc_douyin_main',
    platform: '抖音',
    title: 'AI 数字人探店：普通人怎么用一条视频拿到商单',
    body: '一个人也能跑通探店商单。先把最小闭环跑完，再谈放大。',
    tags: ['AI数字人', '探店', '自媒体变现'],
    scheduledAt: daysAgo(4, 20, 30).toISOString(),
    status: 'published',
    publishedAt: daysAgo(4, 20, 30).toISOString(),
    note: '首发，数据最好的一条',
  });
  insertPlan(publishedPlan);
  upsertMetric({
    planId: publishedPlan.id,
    projectId: publishedPlan.projectId,
    platform: publishedPlan.platform,
    views: 52300,
    likes: 3180,
    comments: 286,
    shares: 412,
    saves: 1180,
    followerGain: 186,
    completionRate: 0.46,
    avgWatchSeconds: 28.4,
    collectedAt: nowIso(),
  });

  const secondPlan: PublishPlan = plan({
    projectId: second.id,
    accountId: 'acc_shipinhao',
    platform: '视频号',
    title: '为什么你的第一条口播视频没人看',
    body: '不是设备问题，也不是颜值问题。前 3 秒没有给出“继续看”的理由，后面再努力也没用。',
    tags: ['口播', '短视频运营', '内容创作'],
    scheduledAt: daysAgo(2, 21, 0).toISOString(),
    status: 'published',
    publishedAt: daysAgo(2, 21, 0).toISOString(),
    note: '视频号测试，长尾流量',
  });
  insertPlan(secondPlan);
  upsertMetric({
    planId: secondPlan.id,
    projectId: secondPlan.projectId,
    platform: secondPlan.platform,
    views: 18700,
    likes: 642,
    comments: 97,
    shares: 231,
    saves: 356,
    followerGain: 64,
    completionRate: 0.38,
    avgWatchSeconds: 17.2,
    collectedAt: nowIso(),
  });

  const olderPlan: PublishPlan = plan({
    projectId: first.id,
    accountId: 'acc_xiaohongshu',
    platform: '小红书',
    title: '普通人做 AI 数字人探店，第一步不是买设备',
    body: '先想清楚你要帮商家解决什么问题，再决定拍什么。',
    tags: ['副业', 'AI工具', '探店'],
    scheduledAt: daysAgo(9, 12, 30).toISOString(),
    status: 'published',
    publishedAt: daysAgo(9, 12, 30).toISOString(),
    note: '图文版本，收藏率不错',
  });
  insertPlan(olderPlan);
  upsertMetric({
    planId: olderPlan.id,
    projectId: olderPlan.projectId,
    platform: olderPlan.platform,
    views: 9400,
    likes: 520,
    comments: 63,
    shares: 88,
    saves: 740,
    followerGain: 41,
    completionRate: 0.41,
    avgWatchSeconds: 19.6,
    collectedAt: nowIso(),
  });

  const scheduled: PublishPlan = plan({
    projectId: first.id,
    accountId: 'acc_xiaohongshu',
    platform: '小红书',
    title: 'AI 数字人探店｜一条视频讲清报价与交付',
    body: '把报价、交付周期、素材要求一次说清，减少来回沟通。',
    tags: ['AI数字人', '商单', '报价'],
    scheduledAt: daysAhead(2, 12, 30).toISOString(),
    status: 'scheduled',
    note: '待发布：需要补一张封面图',
  });
  insertPlan(scheduled);
}

