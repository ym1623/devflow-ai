import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_DIR, MEDIA_DIR, PYTHON_CANDIDATES, TMP_DIR, TOOLS_DIR } from './config.ts';
import { chatJson, llmStatus } from './llm.ts';
import { getSettings } from './settings.ts';
import { updateProject } from './store.ts';
import { resolvePptRenderer, resolveRenderEnhancements } from './enhancements.ts';
import type { PptRenderer, RenderEnhancements } from './enhancements.ts';
import { SCENE_ELEMENT_ANIMATIONS, validateTimeline } from './motion-spec.ts';
import type { LayerAssetManifest, MotionTimeline } from './motion-spec.ts';
import { withPptStoryboards, buildPptPreviewPng, PPT_TEMPLATES } from './ppt-storyboard.ts';
import { planMotionTimeline } from './storyboard-motion.ts';
import type { Project, Shot } from './types.ts';
import { withMediaVersion } from './utils.ts';

export { SCENE_ELEMENT_ANIMATIONS };

export interface SceneMeta {
  id: string;
  name: string;
  note: string;
}

/** Scenes implemented by backend/engines/stick_illustration.py (keep both lists in sync). */
export const SCENES: SceneMeta[] = [
  { id: 'steps', name: '台阶', note: '一步一步、进阶、阶段' },
  { id: 'pit', name: '坑', note: '误区、踩雷、失败' },
  { id: 'toolbox', name: '工具箱', note: '方法、工具、模板' },
  { id: 'chart', name: '增长曲线', note: '增长、复利、数据' },
  { id: 'clock', name: '时钟', note: '时间、效率、拖延' },
  { id: 'bulb', name: '灯泡', note: '想法、灵感、思路' },
  { id: 'scale', name: '天平', note: '取舍、权衡、成本' },
  { id: 'target', name: '靶心', note: '聚焦、目标、关键' },
  { id: 'bridge', name: '桥', note: '承接、跨越、断点' },
  { id: 'loop', name: '飞轮', note: '循环、坚持、习惯' },
  { id: 'magnifier', name: '放大镜', note: '细节、洞察、本质' },
  { id: 'filter', name: '漏斗', note: '筛选、精简、留下' },
  { id: 'door', name: '门', note: '开始、第一步、机会' },
  { id: 'stack', name: '纸箱堆', note: '过载、太多、忙乱' },
  { id: 'split', name: '岔路', note: '选择、分岔、两条路' },
  { id: 'conveyor', name: '传送带', note: '产能、稳定、流水线' },
  { id: 'mail', name: '邮筒', note: '交付、承接、下一步' },
  { id: 'magnet', name: '磁铁', note: '吸引、留存、粉丝' },
  { id: 'ladder', name: '梯子', note: '借力、方法、成长' },
  { id: 'gear', name: '齿轮', note: '系统、协作、机制' },
];

const KEYWORDS: Record<string, string[]> = {
  pit: ['坑', '误区', '错误', '踩雷', '失败', '翻车', '别再', '不要', '避'],
  steps: ['第一步', '第二步', '步骤', '流程', '阶段', '循序渐进', '从0到1', '一步一步', '先', '然后'],
  toolbox: ['工具', '方法', '技巧', '模板', '公式', '清单', '套用', '照着做'],
  chart: ['增长', '复利', '翻倍', '数据', '涨', '指标', '曲线', '转化率', '提升'],
  clock: ['时间', '效率', '分钟', '小时', '拖延', '来不及', '快', '慢', '节奏'],
  bulb: ['想法', '灵感', '创意', '思路', '点子', '脑洞', '一句话'],
  scale: ['取舍', '权衡', '成本', '值得', '优先级', '性价比', '代价'],
  target: ['聚焦', '目标', '专注', '核心', '关键', '只做', '一个点'],
  bridge: ['承接', '跨越', '断点', '衔接', '过渡', '接住', '路径'],
  loop: ['循环', '坚持', '每天', '习惯', '飞轮', '持续', '长期'],
  magnifier: ['细节', '洞察', '发现', '看懂', '本质', '放大', '深挖'],
  filter: ['筛选', '过滤', '精选', '留下', '精简', '只留', '删掉'],
  door: ['开始', '第一步', '机会', '入口', '启动', '从今天'],
  stack: ['太多', '堆', '过载', '焦虑', '忙', '乱', '全都'],
  split: ['岔路', '两条路', '还是', '选择', '要么', '二选一'],
  conveyor: ['产能', '批量', '稳定', '流水线', '生产', '内容工厂', '日更'],
  mail: ['交付', '发送', '私信', '引导', '关注', '承接', '下一步'],
  magnet: ['吸引', '留存', '粉丝', '流量', '粘性', '留人', '关注我'],
  ladder: ['借力', '学习', '进阶', '成长', '高手', '捷径', '底层'],
  gear: ['系统', '协作', '运转', '机制', '自动化', '闭环', '飞轮'],
};

/** Fallback order used when a shot's keyword scenes are already taken. */
const GENERIC_ORDER = [
  'door', 'ladder', 'loop', 'bridge', 'gear', 'mail', 'magnet', 'filter',
  'clock', 'chart', 'scale', 'bulb', 'steps', 'toolbox', 'pit', 'target',
  'magnifier', 'stack', 'split', 'conveyor',
];

const PURPOSE_BOOST: Record<string, number> = {
  方法: 3,
  案例: 2,
  金句: 2,
  痛点: 1,
  钩子: 0,
  行动: 0,
};

export interface ShotTiming {
  shotId: string;
  start: number;
  end: number;
}

export const EXPRESSIONS = ['blank', 'smile', 'happy', 'laugh', 'surprised', 'confused', 'focused', 'worried'] as const;

export const EXPRESSION_LABELS: Record<string, string> = {
  blank: '无表情',
  smile: '微笑',
  happy: '开心',
  laugh: '大笑',
  surprised: '惊讶',
  confused: '疑惑',
  focused: '认真',
  worried: '担心',
};

const EXPRESSION_KEYWORDS: [string, string[]][] = [
  ['laugh', ['大笑', '笑死', '哈哈哈', '笑不活', '爆笑', '哈哈']],
  ['surprised', ['竟然', '居然', '没想到', '突然', '意外', '原来', '惊']],
  ['confused', ['为什么', '难道', '不解', '懵', '卡住', '坑', '误区', '看不懂']],
  ['worried', ['难', '焦虑', '害怕', '风险', '失败', '压力', '亏', '踩雷']],
  ['happy', ['赚', '成功', '搞定', '太好了', '轻松', '终于', '爆']],
  ['focused', ['关键', '必须', '核心', '记住', '第一步', '方法', '重点']],
  ['smile', ['关注', '收藏', '评论', '下一条', '一起']],
];

const PURPOSE_EXPRESSION: Record<string, string> = {
  钩子: 'surprised',
  痛点: 'confused',
  方法: 'focused',
  案例: 'focused',
  金句: 'smile',
  行动: 'smile',
};

/** Pick the face for this line: keywords first, then the shot's purpose. */
export function chooseExpression(shot: Shot): string {
  const text = `${shot.text} ${shot.visual || ''}`;
  for (const [expression, words] of EXPRESSION_KEYWORDS) {
    if (words.some((word) => text.includes(word))) return expression;
  }
  return PURPOSE_EXPRESSION[shot.purpose] || 'blank';
}

export interface PlanItem {
  shotId: string;
  scene: string;
  labels: string[];
  expression: string;
  reason: string;
  start: number;
  end: number;
  source: 'llm' | 'rule';
  /** storyboard kind (Task 4/5): hand-drawn (default), PPT templates or custom */
  kind?: 'hand-drawn' | 'ppt-steps' | 'ppt-compare-cards' | 'ppt-metrics' | 'ppt-quote' | 'ppt-matrix' | 'custom';
  template?: string;
  timeline?: MotionTimeline;
  sceneName?: string;
  /** original hand-drawn plan kept for static fallback when a PPT preview fails */
  fallbackScene?: string;
  fallbackLabels?: string[];
  fallbackExpression?: string;
  /** explicit manual hand-drawn override; excluded from automatic PPT replacement */
  savedOverride?: boolean;
  /** T-72: actual/requested PPT renderer and explicit fallback reason */
  renderer?: PptRenderer;
  rendererRequested?: PptRenderer;
  rendererFallbackReason?: string;
}

export interface Illustration extends PlanItem {
  sceneName: string;
  url: string;
  file: string;
  layersDir?: string;
  layers?: LayerAssetManifest;
}

export interface SavedIllustrationOverride {
  shotId: string;
  scene?: string;
  labels?: string[];
  expression?: string;
  savedOverride?: boolean;
}

/**
 * Preserve hand-edited illustration settings (scene / 2-8 char labels /
 * expression) that were saved on the project via POST /projects/:id/illustrations
 * when the render pipeline re-plans the illustrations. Without this the render
 * would silently overwrite manual annotations with auto-extracted labels.
 */
export function applySavedIllustrations(
  plans: PlanItem[],
  saved: SavedIllustrationOverride[] | undefined,
): PlanItem[] {
  const byShot = new Map<string, SavedIllustrationOverride>();
  for (const item of saved || []) {
    if (item && typeof item.shotId === 'string' && item.shotId) byShot.set(item.shotId, item);
  }
  if (!byShot.size) return plans;
  const validScenes = new Set(SCENES.map((item) => item.id));
  const validExpressions = new Set<string>(EXPRESSIONS);
  return plans.map((plan) => {
    const override = byShot.get(plan.shotId);
    if (!override) return plan;
    const scene = override.scene && validScenes.has(override.scene) ? override.scene : plan.scene;
    const labels = Array.isArray(override.labels)
      ? override.labels.map((label) => String(label ?? '').trim().slice(0, 8)).filter(Boolean).slice(0, 2)
      : [];
    const expression = override.expression && validExpressions.has(override.expression)
      ? override.expression
      : plan.expression;
    return {
      ...plan,
      scene,
      labels: labels.length ? labels : plan.labels,
      expression,
      reason: '沿用已保存的手绘配置',
      ...(override.savedOverride === true ? { savedOverride: true } : {}),
    };
  });
}

function pythonCandidates(): string[] {
  return [
    process.env.VOICESTAGE_PYTHON,
    path.join(TOOLS_DIR, 'pyenv', 'Scripts', 'python.exe'),
    path.join(TOOLS_DIR, 'pyenv', 'bin', 'python'),
    ...PYTHON_CANDIDATES,
  ].filter(Boolean) as string[];
}

export function illustrationEngine(): { python: string; script: string; ready: boolean; message: string } {
  const script = path.join(ENGINE_DIR, 'stick_illustration.py');
  const python = pythonCandidates().find((item) => fs.existsSync(item)) || '';
  if (!fs.existsSync(script)) return { python, script, ready: false, message: '缺少 backend/engines/stick_illustration.py' };
  if (!python) return { python, script, ready: false, message: '未找到 Python 运行环境' };
  return { python, script, ready: true, message: '火柴人手绘图引擎可用（本地绘制）' };
}

export function illustrationSize(ratio: Project['ratio'], resolution: '720p' | '1080p' = '1080p'): { width: number; height: number } {
  const scale = resolution === '720p' ? 2 / 3 : 1;
  const base = ratio === '16:9' ? [1920, 1080] : ratio === '1:1' ? [1080, 1080] : [1080, 1920];
  return {
    width: Math.round((base[0] * scale) / 2) * 2,
    height: Math.round((base[1] * scale) / 2) * 2,
  };
}

/** Score scenes by keyword hits, keeping a stable preference order on ties. */
export function rankScenes(text: string): { scene: string; hits: string[] }[] {
  const ranked: { scene: string; hits: string[]; score: number }[] = [];
  for (const [scene, words] of Object.entries(KEYWORDS)) {
    const hits = words.filter((word) => text.includes(word));
    if (!hits.length) continue;
    const score = hits.reduce((sum, word) => sum + word.length, 0);
    ranked.push({ scene, hits, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.map((item) => ({ scene: item.scene, hits: item.hits }));
}

/**
 * Default hand-written labels per scene. Kept identical to SCENE_META in
 * backend/engines/stick_illustration.py (enforced by tests/unit/stick-engine).
 */
export const SCENE_DEFAULTS: Record<string, string[]> = {
  steps: ['先做', '再做', '一直做'],
  pit: ['大坑', '绕开'],
  toolbox: ['工具箱', '顺手'],
  chart: ['增长', '复利'],
  clock: ['时间', '先做哪件'],
  bulb: ['想法', '一句话'],
  scale: ['取舍', '更重的那个'],
  target: ['聚焦', '一个点'],
  bridge: ['断点', '搭一段'],
  loop: ['飞轮', '每天转一圈'],
  magnifier: ['看细节', '问题在这'],
  filter: ['筛一遍', '留下'],
  door: ['第一步', '开始'],
  stack: ['太多了', '先减'],
  split: ['选一条', '别都做'],
  conveyor: ['一条线', '稳定产出'],
  mail: ['接住', '下一步'],
  magnet: ['吸引', '留人'],
  ladder: ['方法', '借力'],
  gear: ['系统', '转起来'],
};

/** Pull 2-6 character Chinese phrases out of a spoken line. */
export function extractLabels(text: string, scene: string, keywords: string[] = []): string[] {
  const labels: string[] = [];
  const quoted = [...text.matchAll(/[「“"]([^」”"]{2,8})[」”"]/g)].map((m) => m[1]);
  for (const item of quoted) {
    if (labels.length < 2) labels.push(item.slice(0, 6));
  }
  if (!labels.length) {
    const keyword = keywords.find((item) => item.length >= 2 && item.length <= 6);
    if (keyword) labels.push(keyword);
  }
  if (!labels.length) {
    const first = text.split(/[，。！？；、,.!?;\s]/).map((part) => part.trim()).find((part) => part.length >= 2);
    if (first) labels.push(first.slice(0, 6));
  }
  const defaults = SCENE_DEFAULTS[scene] || ['这一步', '看懂'];
  for (const item of defaults) {
    if (labels.length >= 3) break;
    if (!labels.includes(item)) labels.push(item);
  }
  return labels.slice(0, 3);
}

export type IllustrationMode = 'per-shot' | 'key' | 'off';

export interface PlanOptions {
  mode: IllustrationMode;
  count: number;
  /** false keeps every face blank */
  expressions?: boolean;
  /** 每个镜头先给主播多少秒，再切到手绘图 */
  leadIn?: number;
  /** 片尾卡开始时间，最后一张图在此之前结束 */
  outroStart?: number;
  /** effective render enhancements: when provided, PPT storyboards may replace hand-drawn plans */
  enhancements?: RenderEnhancements;
  resolution?: '720p' | '1080p';
}

function illustrationWindow(timing: ShotTiming, options: PlanOptions): { start: number; end: number } {
  const leadIn = options.leadIn ?? 0.9;
  const hardEnd = options.outroStart != null ? Math.min(timing.end, options.outroStart) : timing.end;
  let start = round1(timing.start + leadIn);
  let end = round1(hardEnd - 0.12);
  if (end - start < 1.2) {
    start = round1(timing.start + 0.4);
    end = round1(Math.max(start + 1.0, hardEnd - 0.06));
  }
  return { start, end: Math.max(start + 0.8, end) };
}

/** One illustration per shot: pick the best unused scene for every segment. */
export function planPerShot(
  project: Project,
  timings: ShotTiming[],
  options: PlanOptions,
): PlanItem[] {
  const timingMap = new Map(timings.map((item) => [item.shotId, item]));
  const usage = new Map<string, number>();
  return project.script.shots.map((shot, index) => {
    const timing = timingMap.get(shot.id) || {
      shotId: shot.id,
      start: 0,
      end: Math.max(2.4, shot.seconds || 4),
    };
    const text = `${shot.text} ${shot.visual || ''} ${shot.purpose}`;
    const ranked = rankScenes(text);
    const unused = ranked.find((entry) => !usage.has(entry.scene));
    const generic = GENERIC_ORDER.find((scene) => !usage.has(scene));
    const leastUsed = ranked
      .slice()
      .sort((a, b) => (usage.get(a.scene) || 0) - (usage.get(b.scene) || 0))[0];
    const chosen = unused
      || (generic ? { scene: generic, hits: [] as string[] } : leastUsed)
      || { scene: index === 0 ? 'door' : 'bulb', hits: [] as string[] };
    usage.set(chosen.scene, (usage.get(chosen.scene) || 0) + 1);
    const { start, end } = illustrationWindow(timing, options);
    return {
      shotId: shot.id,
      scene: chosen.scene,
      labels: extractLabels(shot.text, chosen.scene, chosen.hits),
      expression: options.expressions === false ? 'blank' : chooseExpression(shot),
      reason: chosen.hits.length ? `命中关键词：${chosen.hits.join('、')}` : '按镜头意图匹配',
      start,
      end,
      source: 'rule' as const,
    };
  });
}

export function planByRules(
  project: Project,
  timings: ShotTiming[],
  max: number,
  options?: PlanOptions,
): PlanItem[] {
  const shots = project.script.shots;
  const timingMap = new Map(timings.map((item) => [item.shotId, item]));
  const candidates = shots
    .map((shot, index) => ({ shot, index, timing: timingMap.get(shot.id) }))
    .filter((item) => item.timing && item.index > 0 && item.index < shots.length - 1)
    .filter((item) => (item.timing!.end - item.timing!.start) >= 2.4);

  const scored = candidates.map((item) => {
    const text = `${item.shot.text} ${item.shot.visual || ''} ${item.shot.purpose}`;
    const ranked = rankScenes(text);
    const boost = PURPOSE_BOOST[item.shot.purpose] ?? 1;
    const length = (item.timing!.end - item.timing!.start);
    const score = (ranked.length ? 10 : 0) + boost * 3 + Math.min(3, length / 3) + (ranked[0] ? ranked[0].hits.length : 0);
    return { ...item, ranked, score };
  }).sort((a, b) => b.score - a.score);

  const used = new Set<string>();
  const picks: { item: (typeof scored)[number]; scene: string }[] = [];
  for (const item of scored) {
    if (picks.length >= max) break;
    const scene = item.ranked.find((entry) => !used.has(entry.scene))?.scene || item.ranked[0]?.scene || 'bulb';
    picks.push({ item, scene });
    used.add(scene);
  }
  picks.sort((a, b) => a.item.index - b.item.index);

  return picks.map(({ item, scene }) => {
    const chosen = item.ranked.find((entry) => entry.scene === scene) || { scene, hits: [] as string[] };
    const labels = extractLabels(item.shot.text, scene, chosen.hits);
    const timing = item.timing!;
    if (options) {
      const { start, end } = illustrationWindow(timing, { ...options, leadIn: 0.35 });
      return {
        shotId: item.shot.id,
        scene,
        labels,
        expression: options.expressions === false ? 'blank' : chooseExpression(item.shot),
        reason: chosen.hits.length ? `命中关键词：${chosen.hits.join('、')}` : '按镜头意图匹配',
        start,
        end: Math.max(start + 1.4, Math.min(end, start + 4.2)),
        source: 'rule' as const,
      };
    }
    const start = round1(timing.start + 0.35);
    const end = round1(Math.min(timing.end - 0.25, start + 4.2));
    return {
      shotId: item.shot.id,
      scene,
      labels,
      expression: options?.expressions === false ? 'blank' : chooseExpression(item.shot),
      reason: chosen.hits.length ? `命中关键词：${chosen.hits.join('、')}` : '按镜头意图匹配',
      start,
      end: Math.max(start + 1.6, end),
      source: 'rule' as const,
    };
  });
}

const LLM_SYSTEM = `你是中文口播视频的插画导演。你会为分镜选择手绘解释图。
可用场景（scene 只能从这些 id 里选）：
${SCENES.map((item) => `${item.id}=${item.name}（${item.note}）`).join('\n')}
规则：
- 一张图只讲一个动作或结构，选最贴合该句核心意思的场景；同一条视频里尽量不重复同一个场景。
- labels 是 2 条中文手写批注，每条 2-6 个字，要像人随手写的，不要句子。
还要为这一句选一个表情（只能从这些里选）：${Object.entries(EXPRESSION_LABELS).map(([id, name]) => `${id}=${name}`).join('、')}。
只有情绪明确时才给表情，平铺直叙的句子用 blank。
只返回 JSON：{"items":[{"shotId":"...","scene":"...","labels":["...","..."],"expression":"blank"}]}`;

export async function planWithLlm(
  project: Project,
  targets: Shot[],
): Promise<{ shotId: string; scene: string; labels: string[]; expression: string }[] | null> {
  if (!llmStatus().configured || !targets.length) return null;
  const lines = targets
    .map((shot) => `- ${shot.id}｜${shot.purpose}｜${shot.text}`)
    .join('\n');
  try {
    const reply = await chatJson<{ items?: { shotId: string; scene: string; labels?: string[]; expression?: string }[] }>(
      LLM_SYSTEM,
      `请为下面 ${targets.length} 个分镜各配 1 张。分镜如下：\n${lines}`,
      30000,
    );
    const valid = new Set(SCENES.map((item) => item.id));
    const expressions = new Set<string>(EXPRESSIONS as unknown as string[]);
    const items = (reply.items || [])
      .filter((item) => item && typeof item.shotId === 'string' && valid.has(item.scene))
      .slice(0, targets.length)
      .map((item) => ({
        shotId: item.shotId,
        scene: item.scene,
        labels: (item.labels || []).map((label) => String(label).slice(0, 6)).filter(Boolean).slice(0, 2),
        expression: expressions.has(String(item.expression)) ? String(item.expression) : '',
      }));
    return items.length ? items : null;
  } catch {
    return null;
  }
}

export async function planIllustrations(
  project: Project,
  timings: ShotTiming[],
  options: PlanOptions,
): Promise<PlanItem[]> {
  if (options.mode === 'off') return [];
  const base = options.mode === 'per-shot'
    ? planPerShot(project, timings, options)
    : planByRules(project, timings, Math.max(1, options.count), options);
  const targets = options.mode === 'per-shot'
    ? project.script.shots
    : project.script.shots.slice(1, -1).slice(0, 8);
  const llm = await planWithLlm(project, targets);
  let merged = base;
  if (llm) {
    const byId = new Map(llm.map((item) => [item.shotId, item]));
    merged = base.map((item) => {
      const hit = byId.get(item.shotId);
      if (!hit) return item;
      return {
        ...item,
        scene: hit.scene,
        labels: hit.labels.length ? hit.labels : item.labels,
        expression: hit.expression || item.expression,
        reason: 'AI 语义匹配',
        source: 'llm' as const,
      };
    });
  }
  if (options.enhancements) {
    const effective = options.enhancements;
    const enabled = effective.motion !== 'off' && effective.pptStoryboard !== false;
    const motionLevel = effective.motion === 'off' ? 'basic' : effective.motion;
    merged = withPptStoryboards(merged, project, timings, {
      enabled,
      style: effective.motionStyle || 'auto',
      motionLevel,
      resolution: options.resolution,
    });
  }
  return merged;
}

export interface RenderSpecItem {
  scene: string;
  out: string;
  width: number;
  height: number;
  labels: string[];
  seed: number;
  expression?: string;
  /** render props + labels only, so a video can overlay an animated figure */
  hide_character?: boolean;
  /** also emit transparent element layers + `<out>.elements.json` manifest */
  layers?: boolean;
}

export interface RenderedLayerManifest {
  out: string;
  manifestFile: string;
  layersDir: string;
  manifest: LayerAssetManifest;
}

export async function renderIllustrations(
  items: RenderSpecItem[],
  timeoutMs = 90000,
): Promise<void> {
  const engine = illustrationEngine();
  if (!engine.ready) throw new Error(engine.message);
  if (!items.length) return;
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const specFile = path.join(TMP_DIR, `illustration-${Date.now()}.json`);
  fs.writeFileSync(specFile, JSON.stringify({ items }), 'utf8');
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(engine.python, [engine.script, '--spec', specFile], { windowsHide: true });
      let stderr = '';
      let stdout = '';
      child.stdout.on('data', (chunk) => (stdout += chunk.toString()));
      child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
      const timer = setTimeout(() => child.kill(), timeoutMs);
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(stderr.slice(-600) || `手绘图引擎退出码 ${code}`));
      });
    });
  } finally {
    fs.rm(specFile, { force: true }, () => undefined);
  }
}

export async function renderIllustrationLayers(
  items: RenderSpecItem[],
  timeoutMs = 90000,
): Promise<RenderedLayerManifest[]> {
  if (!items.length) return [];
  await renderIllustrations(items.map((item) => ({ ...item, layers: true })), timeoutMs);
  return items.map((item) => {
    const manifestFile = `${item.out}.elements.json`;
    const layersDir = `${item.out}.layers`;
    if (!fs.existsSync(manifestFile)) throw new Error(`分层插图缺少 manifest：${manifestFile}`);
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as LayerAssetManifest;
    return { out: item.out, manifestFile, layersDir, manifest };
  });
}

export function timingsFromShots(project: Project, gap = 0.32): ShotTiming[] {
  let cursor = 0;
  return project.script.shots.map((shot) => {
    const start = cursor;
    const end = start + Math.max(0.8, shot.seconds || 3);
    cursor = end + gap;
    return { shotId: shot.id, start: round1(start), end: round1(end) };
  });
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export interface PptPreviewOutcome {
  renderer?: PptRenderer;
  requested?: PptRenderer;
  fallbackReason?: string;
}

export interface BuildIllustrationsOptions {
  layers?: boolean;
  /** optional `?v=` cache-busting tag appended to generated illustration URLs */
  urlVersion?: string;
  /** T-72: PPT renderer requested for this build (default builtin). */
  pptRenderer?: PptRenderer;
  renderPptPreview?: (plan: PlanItem, outFile: string) => Promise<PptPreviewOutcome | void>;
  warnings?: string[];
  /** optional test seams; production defaults to the real Python engines */
  renderLayers?: (items: RenderSpecItem[], timeoutMs?: number) => Promise<RenderedLayerManifest[]>;
  renderStatic?: (items: RenderSpecItem[], timeoutMs?: number) => Promise<void>;
}

/** Render the planned illustrations into a directory and return media entries. */
export async function buildIllustrations(
  project: Project,
  plans: PlanItem[],
  outDir: string,
  publicPrefix: string,
  resolution: '720p' | '1080p' = '1080p',
  fileIndexes?: number[],
  options: BuildIllustrationsOptions = {},
): Promise<Illustration[]> {
  if (!plans.length) return [];
  const warnings = options.warnings || [];
  const mediaUrl = (suffix: string) => {
    const base = `${publicPrefix}${suffix}`;
    return options.urlVersion ? withMediaVersion(base, options.urlVersion) : base;
  };
  const renderLayers = options.renderLayers || renderIllustrationLayers;
  const renderStatic = options.renderStatic || renderIllustrations;
  const size = illustrationSize(project.ratio, resolution);
  const indexes = fileIndexes && fileIndexes.length === plans.length
    ? plans.map((_, index) => fileIndexes[index])
    : plans.map((_, index) => index + 1);
  fs.mkdirSync(outDir, { recursive: true });
  const isPpt = (plan: PlanItem) => String(plan.kind || '').startsWith('ppt-');
  const specs: RenderSpecItem[] = plans
    .map((plan, index) => ({ plan, index }))
    .filter(({ plan }) => !isPpt(plan))
    .map(({ plan, index }) => ({
      scene: plan.scene,
      out: path.join(outDir, `illustration-${indexes[index]}.png`),
      width: size.width,
      height: size.height,
      labels: plan.labels,
      expression: plan.expression,
      seed: indexes[index] * 17 + plan.scene.length,
      ...(options.layers ? { layers: true } : {}),
    }));
  const layerManifests = new Map<string, RenderedLayerManifest>();
  const failedSpecs = new Set<string>();
  if (specs.length && options.layers) {
    try {
      const rendered = await renderLayers(specs);
      for (const item of rendered) layerManifests.set(item.out, item);
    } catch (batchError) {
      warnings.push(`分层插图批量渲染失败，逐镜回退重试：${(batchError as Error).message}`);
      for (const spec of specs) {
        try {
          const rendered = await renderLayers([spec]);
          for (const item of rendered) layerManifests.set(item.out, item);
          continue;
        } catch (layerError) {
          warnings.push(`镜头 ${spec.scene} 分层渲染失败，回退静态手绘：${(layerError as Error).message}`);
        }
        try {
          await renderStatic([{ ...spec, layers: false }]);
        } catch (staticError) {
          warnings.push(`镜头 ${spec.scene} 静态手绘也失败，跳过该镜：${(staticError as Error).message}`);
          failedSpecs.add(spec.out);
        }
      }
    }
  } else if (specs.length) {
    try {
      await renderStatic(specs);
    } catch (batchError) {
      warnings.push(`手绘图批量渲染失败，逐镜回退重试：${(batchError as Error).message}`);
      for (const spec of specs) {
        try {
          await renderStatic([spec]);
        } catch (staticError) {
          warnings.push(`镜头 ${spec.scene} 手绘渲染失败，跳过该镜：${(staticError as Error).message}`);
          failedSpecs.add(spec.out);
        }
      }
    }
  }
  const entries: Illustration[] = [];
  for (let index = 0; index < plans.length; index++) {
    const plan = plans[index];
    if (isPpt(plan)) {
      const outFile = path.join(outDir, `ppt-${plan.shotId}.png`);
      let previewOk = true;
      let previewOutcome: PptPreviewOutcome = {};
      if (options.renderPptPreview) {
        try {
          const outcome = await options.renderPptPreview(plan, outFile);
          if (outcome) previewOutcome = outcome;
          if (!fs.existsSync(outFile) || fs.statSync(outFile).size <= 0) {
            throw new Error('PPT 预览文件未生成');
          }
        } catch (previewError) {
          previewOk = false;
          warnings.push(`PPT 预览/动效失败（${plan.shotId}），回退静态手绘：${(previewError as Error).message}`);
        }
      }
      if (!previewOk) {
        const fallbackScene = plan.fallbackScene && SCENES.some((item) => item.id === plan.fallbackScene)
          ? plan.fallbackScene
          : 'bulb';
        const fallbackFile = path.join(outDir, `illustration-${indexes[index]}.png`);
        const fallbackSpec: RenderSpecItem = {
          scene: fallbackScene,
          out: fallbackFile,
          width: size.width,
          height: size.height,
          labels: plan.fallbackLabels || plan.labels,
          expression: plan.fallbackExpression || plan.expression,
          seed: indexes[index] * 17 + fallbackScene.length,
        };
        try {
          await renderStatic([fallbackSpec]);
          entries.push({
            ...plan,
            kind: 'hand-drawn',
            template: undefined,
            timeline: undefined,
            scene: fallbackScene,
            sceneName: SCENES.find((item) => item.id === fallbackScene)?.name || fallbackScene,
            labels: fallbackSpec.labels,
            expression: fallbackSpec.expression,
            file: fallbackFile,
            url: mediaUrl(`/illustration-${indexes[index]}.png`),
          });
        } catch (fallbackError) {
          warnings.push(`PPT 回退静态手绘也失败（${plan.shotId}），跳过该镜：${(fallbackError as Error).message}`);
        }
        continue;
      }
      const template = PPT_TEMPLATES.find((item) => item.id === plan.template || item.id === plan.kind);
      const requestedRenderer = previewOutcome.requested || options.pptRenderer || 'builtin';
      const actualRenderer = previewOutcome.renderer || options.pptRenderer || 'builtin';
      entries.push({
        ...plan,
        kind: plan.kind,
        template: plan.template || plan.kind,
        renderer: actualRenderer,
        rendererRequested: requestedRenderer,
        ...(previewOutcome.fallbackReason ? { rendererFallbackReason: previewOutcome.fallbackReason } : {}),
        sceneName: template?.name || plan.sceneName || 'PPT 分镜',
        file: outFile,
        url: mediaUrl(`/${path.basename(outFile)}`),
      });
      continue;
    }
    const outFile = path.join(outDir, `illustration-${indexes[index]}.png`);
    if (failedSpecs.has(outFile) || (specs.some((item) => item.out === outFile) && !fs.existsSync(outFile))) continue;
    const manifest = layerManifests.get(outFile);
    entries.push({
      ...plan,
      sceneName: SCENES.find((item) => item.id === plan.scene)?.name || plan.scene,
      file: outFile,
      url: mediaUrl(`/illustration-${indexes[index]}.png`),
      ...(manifest
        ? {
          layersDir: manifest.layersDir,
          layers: manifest.manifest,
        }
        : {}),
    });
  }
  return entries;
}

/**
 * Generate one hand-drawn illustration per shot right after content is created.
 * Shared by the create route and the demo seed so both look identical.
 */
export async function attachIllustrations(project: Project): Promise<Project> {
  const settings = getSettings();
  const mode = settings.render.illustrationMode || 'per-shot';
  if (settings.render.illustrations === false || mode === 'off') return project;
  const engine = illustrationEngine();
  if (!engine.ready || !project.script.shots.length) return project;
  try {
    const timings = timingsFromShots(project, settings.render.gapSec || 0.32);
    const effective = resolveRenderEnhancements(settings.render, project.renderOverrides).effective;
    const plans = await planIllustrations(project, timings, {
      mode,
      count: Math.max(1, Math.min(3, settings.render.illustrationCount || 2)),
      expressions: settings.render.illustrationExpression !== false,
      leadIn: mode === 'per-shot' ? 0.9 : 0.35,
      enhancements: effective,
      resolution: settings.render.resolution,
    });
    if (!plans.length) return project;
    const dir = path.join(MEDIA_DIR, 'projects', project.id);
    fs.mkdirSync(dir, { recursive: true });
    const warnings: string[] = [];
    const pptRenderer = resolvePptRenderer(settings.render as unknown as Record<string, unknown>, project.renderOverrides).renderer;
    const built = await buildIllustrations(
      project,
      plans,
      dir,
      `/media/projects/${project.id}`,
      settings.render.resolution,
      plans.map((plan) => Math.max(1, project.script.shots.findIndex((shot) => shot.id === plan.shotId) + 1)),
      {
        layers: effective.motion !== 'off',
        warnings,
        pptRenderer,
        urlVersion: Date.now().toString(36),
        renderPptPreview: async (plan, outFile) => {
          if (!plan.timeline) return;
          return buildPptPreviewPng(plan.timeline, outFile, dir, plan.shotId, {
            renderer: pptRenderer,
            onFallback: (reason) => { warnings.push(reason); },
          });
        },
      },
    );
    for (const warning of warnings) console.warn('[illustrations]', warning);
    if (!built.length) return project;
    const size = illustrationSize(project.ratio, settings.render.resolution);
    for (const entry of built) {
      try {
        if (entry.timeline) {
          if (validateTimeline(entry.timeline).ok) {
            fs.writeFileSync(path.join(dir, `motion-${entry.shotId}.json`), `${JSON.stringify(entry.timeline, null, 2)}\n`, 'utf8');
          } else {
            delete entry.timeline;
          }
        } else if (effective.motion !== 'off' && entry.layers && entry.layersDir) {
          const shot = project.script.shots.find((item) => item.id === entry.shotId);
          const timing = timings.find((item) => item.shotId === entry.shotId) || {
            shotId: entry.shotId,
            start: entry.start,
            end: entry.end,
          };
          if (shot) {
            const timeline = await planMotionTimeline({
              project,
              illustration: entry,
              timing,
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
            } else {
              entry.kind = entry.kind || 'hand-drawn';
              delete entry.timeline;
            }
          }
        }
      } catch {
        delete entry.timeline;
        entry.kind = entry.kind || 'hand-drawn';
      }
    }
    const illustrations = built.map(({ file: _file, ...rest }) => rest);
    return updateProject(project.id, { media: { ...project.media, illustrations } }) || project;
  } catch (error) {
    console.warn('[illustrations] attach failed:', (error as Error).message);
    return project;
  }
}
