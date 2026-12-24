import type {
  CostEstimate,
  Platform,
  Project,
  PublishPack,
  QcCheck,
  QcReport,
  ScriptPayload,
  Shot,
  TopicAngle,
} from './types.ts';
import { countChars, countWords, detectLanguage, estimateSeconds, hashString, normalizeMixedSpacing, pick, round1, truncate, truncateSmart } from './utils.ts';
import { id } from './utils.ts';
import { DEFAULT_RECIPE, normalizeRecipe } from './recipe.ts';
import type { ContentRecipe, GoldenLineDensity, Language, SentenceStyle } from './recipe.ts';

export interface AngleInput {
  theme: string;
  platform: Platform;
  duration: number;
  audience?: string;
  tone?: string;
  language?: Language;
}

interface Formula {
  key: string;
  format: string;
  title: (theme: string) => string;
  hook: (theme: string) => string;
  promise: string;
  reason: string;
  retention: number;
}

const FORMULAS: Formula[] = [
  {
    key: 'counter',
    format: '反常识 · 先劝退再给方法',
    title: (t) => `关于${t}，我劝你先别急着开始`,
    hook: (t) => `如果你正准备做${t}，先花 60 秒看完这条，能帮你省掉至少三个月的试错。`,
    promise: '先避开最常见的错误起点，再给一个可以立刻执行的替代方案。',
    reason: '开场先否定观众的默认动作，制造认知缺口，完播率通常高于平铺直叙。',
    retention: 46,
  },
  {
    key: 'checklist',
    format: '清单 · 三步可执行',
    title: (t) => `${t}拆成 3 步，今天就能动手`,
    hook: (t) => `别再收藏一堆${t}的教程了，真正有用的只有 3 步。`,
    promise: '把模糊的大目标拆成今天就能完成的三个动作。',
    reason: '收藏率与转发率高，适合做账号的“方法论名片”。',
    retention: 41,
  },
  {
    key: 'postmortem',
    format: '复盘 · 踩坑记录',
    title: (t) => `我把${t}跑了一遍，坑都在这`,
    hook: (t) => `我用一周时间把${t}完整跑了一遍，有 4 个坑必须提前告诉你。`,
    promise: '用真实过程替代正确废话，让观众看到可复用的路径。',
    reason: '过程感强、可信度高，涨粉质量好于纯口播说教。',
    retention: 44,
  },
  {
    key: 'audience',
    format: '人群 · 给普通人的实话',
    title: (t) => `想靠${t}变现的人，先听一句实话`,
    hook: (t) => `如果你也想靠${t}赚到第一笔钱，先听一句实话：难的不是工具，是选题和交付。`,
    promise: '把注意力从“工具焦虑”拉回到真正决定结果的两件事。',
    reason: '身份标签开场，精准命中目标人群，评论区互动率高。',
    retention: 39,
  },
  {
    key: 'compare',
    format: '对比 · 两条路线怎么选',
    title: (t) => `${t}的两条路，选错很致命`,
    hook: (t) => `${t}现在有两套完全不同的做法，90% 的人第一步就选错了。`,
    promise: '给出两条路线的适用边界，帮观众做一次低成本决策。',
    reason: '天然带对立结构，适合口播节奏，也方便做封面标题。',
    retention: 43,
  },
  {
    key: 'story',
    format: '故事 · 第 N 天的变化',
    title: (t) => `做${t}的第 30 天，我变了什么`,
    hook: (t) => `第 30 天，我终于把${t}跑通了。回头看，真正起作用的只有三件事。`,
    promise: '用时间线承载变化，把方法藏进故事里。',
    reason: '叙事留存好，适合做个人 IP 的第一条置顶视频。',
    retention: 45,
  },
];

const FORMULAS_EN: Formula[] = [
  {
    key: 'counter',
    format: 'Counter-intuitive · stop before you start',
    title: (t) => `Before you start ${t}, read this first`,
    hook: (t) => `If you are about to work on ${t}, give me 60 seconds. It can save you months of trial and error.`,
    promise: 'Avoid the most common wrong start, then get one replacement action you can run today.',
    reason: 'Opening with a gentle disagreement creates an information gap and improves retention.',
    retention: 46,
  },
  {
    key: 'checklist',
    format: 'Checklist · three steps you can run today',
    title: (t) => `${t} in 3 steps you can start today`,
    hook: (t) => `Stop saving random tutorials about ${t}. Only three steps actually matter.`,
    promise: 'Turn a vague goal into three actions you can finish today.',
    reason: 'High save and share rate; works as a method showcase for the account.',
    retention: 41,
  },
  {
    key: 'postmortem',
    format: 'Postmortem · what actually went wrong',
    title: (t) => `I ran ${t} for a week. Here are the traps.`,
    hook: (t) => `I spent a week running ${t} end to end. There are four traps you need to hear about first.`,
    promise: 'Replace generic advice with a real process you can reuse.',
    reason: 'Process-driven stories feel credible and attract higher-quality followers.',
    retention: 44,
  },
  {
    key: 'audience',
    format: 'Audience · honest advice for beginners',
    title: (t) => `Want to profit from ${t}? Hear this first.`,
    hook: (t) => `If you want your first result with ${t}, here is the truth: tools are not the bottleneck. Topic and delivery are.`,
    promise: 'Move attention from tool anxiety back to the two things that decide the outcome.',
    reason: 'Identity-based openings hit the target audience and lift comments.',
    retention: 39,
  },
  {
    key: 'compare',
    format: 'Compare · two paths, one choice',
    title: (t) => `Two ways to do ${t}. One is a trap.`,
    hook: (t) => `There are two completely different ways to approach ${t}, and 90% of people pick wrong on step one.`,
    promise: 'Show the boundary of each path so the audience can make a low-cost decision.',
    reason: 'Built-in contrast works well for spoken rhythm and cover titles.',
    retention: 43,
  },
  {
    key: 'story',
    format: 'Story · what changed after 30 days',
    title: (t) => `30 days into ${t}, what actually changed`,
    hook: (t) => `On day 30 I finally made ${t} work. Looking back, only three things mattered.`,
    promise: 'Carry the method inside a timeline so the lesson sticks.',
    reason: 'Narrative retention is strong and makes a good pinned first video.',
    retention: 45,
  },
];

function pickFormulas(theme: string, count: number, language: Language = 'zh'): Formula[] {
  const pool = language === 'en' ? FORMULAS_EN : FORMULAS;
  const seed = hashString(theme);
  const offset = seed % pool.length;
  const ordered = [...pool.slice(offset), ...pool.slice(0, offset)];
  return ordered.slice(0, count);
}

function shortSubjectEnglish(theme: string): string {
  const clean = String(theme || '').replace(/[.!?;:,]+/g, ' ').replace(/\s+/g, ' ').trim();
  const subject = clean.slice(0, 48) || 'your topic';
  const stripped = subject
    .replace(/^(how to|how do i|how can i|why should i|why|what is|what are|should i|is it worth)\s+/i, '')
    .trim();
  return stripped.length >= 2 ? stripped : subject;
}

const SUBJECT_MAX_CHARS = 20;
const SUBJECT_HARD_MAX_CHARS = 28;
const SUBJECT_UNIT_SOURCE = '秒钟?|分钟|小时|个月|月|天|周|年|次|条|个|步(?:流程|方法|拆解|骤)?|章|节|期|点|倍|元|块|万|千|百|%|％|岁|位|件|套';
const SUBJECT_NUMBER_SOURCE = '\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百千万]+';
const SUBJECT_QUANTIFIER = new RegExp(`(?:${SUBJECT_NUMBER_SOURCE})\\s*(?:${SUBJECT_UNIT_SOURCE})`);
const SUBJECT_QUANTIFIER_AT_END = new RegExp(`(?:${SUBJECT_NUMBER_SOURCE})\\s*(?:${SUBJECT_UNIT_SOURCE})$`);
const SUBJECT_NUMBER_UNIT_TOKEN = new RegExp(`^(?:${SUBJECT_NUMBER_SOURCE})(?:\\s*(?:${SUBJECT_UNIT_SOURCE}))?$`);
const SUBJECT_PROTECTED_WORDS = [
  '短视频', '数字人', '生产线', '路线图', '小红书', '自动化', '口播', '主播', '视频', '成片', '手绘', '文案',
  '选题', '脚本', '流程', '步骤', '公式', '标题', '封面', '模板', '指南', '完整', '实战', '入门', '接单',
  '零基础', '笔记', '矩阵', '数据', '分析', '搭建', '生产', '个人', '制作', '拍摄', '发布', '复盘', '运营',
  '账号', '粉丝', '转化', '变现', '内容', '拆解', '方法', '清单', '案例', '痛点', '金句', '行动', '补充',
].sort((a, b) => b.length - a.length);
const SUBJECT_DANGLING_END = /(?:的|和|与|及|或|从|把|在|对|为|到|以及|并且|然后|接着)$/;

function stripLeadingQuestionWord(value: string): string {
  let text = String(value || '').trim();
  for (let pass = 0; pass < 2; pass += 1) {
    const next = text
      .replace(/^(请问|想问一下|想问下|怎么做|如何做|怎么|如何|为什么|为啥|能不能|可不可以|该不该|要不要|有哪些|是什么|靠什么|用什么)\s*/, '')
      .trim();
    if (next === text) break;
    text = next;
  }
  return text;
}

function subjectWordEndAt(ranges: { index: number; end: number; wordLike: boolean }[], index: number): number | null {
  for (const range of ranges) {
    if (index >= range.index && index < range.end) {
      if (!range.wordLike) return null;
      return range.end;
    }
    if (range.index > index) break;
  }
  return null;
}

/** Tokenize a Chinese/mixed title so numeric+unit phrases stay atomic. */
function tokenizeSubject(text: string): string[] {
  const source = normalizeMixedSpacing(text).replace(/\s+/g, ' ').trim();
  if (!source) return [];
  let ranges: { index: number; end: number; wordLike: boolean }[] = [];
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    try {
      const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
      for (const part of segmenter.segment(source)) {
        const item = part as unknown as { segment: string; index: number; isWordLike?: boolean };
        ranges.push({ index: item.index, end: item.index + item.segment.length, wordLike: Boolean(item.isWordLike) });
      }
    } catch {
      ranges = [];
    }
  }
  const tokens: string[] = [];
  const numberUnit = new RegExp(`^(?:${SUBJECT_NUMBER_SOURCE})(?:\\s*(?:${SUBJECT_UNIT_SOURCE}))?`);
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      if (tokens.length && tokens[tokens.length - 1] !== ' ') tokens.push(' ');
      index += 1;
      continue;
    }
    const rest = source.slice(index);
    const numeric = rest.match(numberUnit);
    if (numeric) {
      tokens.push(numeric[0]);
      index += numeric[0].length;
      continue;
    }
    const ascii = rest.match(/^[A-Za-z][A-Za-z0-9]*(?:[-_.][A-Za-z0-9]+)*/);
    if (ascii) {
      tokens.push(ascii[0]);
      index += ascii[0].length;
      continue;
    }
    const protectedWord = SUBJECT_PROTECTED_WORDS.find((word) => rest.startsWith(word));
    if (protectedWord) {
      tokens.push(protectedWord);
      index += protectedWord.length;
      continue;
    }
    let end = subjectWordEndAt(ranges, index) || index + 1;
    if (end > index + 1) {
      for (let probe = index + 1; probe < end; probe += 1) {
        const tail = source.slice(probe);
        if (new RegExp(`^(?:${SUBJECT_NUMBER_SOURCE})`).test(tail) || SUBJECT_PROTECTED_WORDS.some((word) => tail.startsWith(word))) {
          end = probe;
          break;
        }
      }
    }
    tokens.push(source.slice(index, end));
    index = end;
  }
  return tokens;
}

function trimSubjectEnd(value: string): string {
  let text = String(value || '').replace(/\s+/g, ' ').trim();
  text = text.replace(/[，。！？、；：,.!?;:]+$/g, '');
  for (let pass = 0; pass < 2; pass += 1) {
    const next = text.replace(SUBJECT_DANGLING_END, '').trim();
    if (next === text) break;
    text = next;
  }
  if (/\d$/.test(text)) {
    const trimmed = text.replace(/\s*\d+(?:\.\d+)?$/, '').replace(/\s+$/, '');
    if (trimmed.length >= 2) text = trimmed;
  }
  return text.trim();
}

function truncateSubject(text: string, maxChars: number): string {
  const tokens = tokenizeSubject(text);
  let out = '';
  let index = 0;
  const append = (token: string) => {
    if (token === ' ') {
      if (out && !out.endsWith(' ')) out += ' ';
    } else {
      out += token;
    }
  };
  while (index < tokens.length) {
    const token = tokens[index];
    const candidate = out + (token === ' ' ? (out.endsWith(' ') ? '' : ' ') : token);
    if (candidate.trim().length <= maxChars) {
      append(token);
      index += 1;
      continue;
    }
    const trimmedOut = out.trim();
    const numericToken = SUBJECT_NUMBER_UNIT_TOKEN.test(token);
    const completingQuantifier = SUBJECT_QUANTIFIER_AT_END.test(trimmedOut) && /^[\u4e00-\u9fa5]{1,4}$/.test(token);
    if ((numericToken || completingQuantifier) && candidate.trim().length <= SUBJECT_HARD_MAX_CHARS) {
      append(token);
      index += 1;
      const next = tokens[index];
      if (completingQuantifier && next && /^[\u4e00-\u9fa5]{1,4}$/.test(next)
        && !/^(?:的|和|与|及|或|从|把|在|对|为|到|以及|并且|然后|接着|先|再|用|做|让|给|能|会|要|可|被|将|是|就|也|都|而|但)$/.test(next)
        && candidate.trim().length + next.length <= SUBJECT_HARD_MAX_CHARS) {
        append(next);
        index += 1;
      }
      continue;
    }
    break;
  }
  const result = trimSubjectEnd(out);
  if (result.length >= 2) return result;
  return trimSubjectEnd(tokens.slice(0, 3).join(''));
}

function fullTitleSubject(theme: string): string {
  const raw = String(theme || '').replace(/\s+/g, ' ').trim();
  return normalizeMixedSpacing(raw) || '你的赛道';
}

/** Turn a long prompt into the short subject used inside spoken sentences. */
export function shortSubject(theme: string): string {
  const raw = String(theme || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '你的赛道';
  const cut = raw.split(/怎么|如何|为什么|能不能|该不该|有哪些|是什么|靠什么|吗/)[0].trim();
  const baseRaw = cut.length >= 2 ? cut : raw;
  const cleanedBase = baseRaw.replace(/[，。！？、；：,.!?;:]/g, ' ').replace(/\s+/g, ' ').trim();
  const strippedBase = stripLeadingQuestionWord(cleanedBase);
  let subject = normalizeMixedSpacing(strippedBase.length >= 2 ? strippedBase : cleanedBase);
  if (subject.length > SUBJECT_MAX_CHARS) {
    const clauses = baseRaw
      .split(/[：:；;，,。！？!?]/)
      .map((part) => normalizeMixedSpacing(stripLeadingQuestionWord(part.replace(/\s+/g, ' ').trim())))
      .filter((part) => part.length >= 2);
    const fitting = clauses.filter((part) => part.length <= SUBJECT_MAX_CHARS);
    const quantifierClauses = fitting.filter((part) => SUBJECT_QUANTIFIER.test(part));
    if (quantifierClauses.length) {
      subject = quantifierClauses.sort((a, b) => b.length - a.length)[0];
    } else if (fitting.length) {
      subject = fitting.sort((a, b) => b.length - a.length)[0];
    } else {
      subject = truncateSubject(subject, SUBJECT_MAX_CHARS);
    }
  }
  subject = trimSubjectEnd(subject);
  subject = normalizeMixedSpacing(subject);
  if (!subject || subject.length < 2) {
    const fallback = trimSubjectEnd(normalizeMixedSpacing(cleanedBase));
    return fallback || '你的赛道';
  }
  return subject;
}

export function generateAngles(input: AngleInput): TopicAngle[] {
  const language = input.language === 'en' ? 'en' : 'zh';
  const theme = language === 'en' ? shortSubjectEnglish(input.theme) : shortSubject(input.theme);
  const titleTheme = language === 'en' ? theme : fullTitleSubject(input.theme);
  const polish = (value: string) => (language === 'en' ? value : normalizeMixedSpacing(value));
  const audience = input.audience?.trim();
  return pickFormulas(theme, 3, language).map((formula, index) => {
    const angle: TopicAngle = {
      id: `angle_${index}_${formula.key}`,
      title: polish(formula.title(titleTheme)),
      hook: polish(formula.hook(theme)),
      promise: polish(formula.promise),
      format: formula.format,
      reason: formula.reason,
      retention: Math.min(58, formula.retention + (index === 0 ? 3 : 0)),
    };
    if (audience) {
      angle.promise = `${angle.promise}（面向：${audience}）`;
    }
    return angle;
  });
}

interface ScriptInput {
  theme: string;
  angleTitle?: string;
  hook?: string;
  platform: Platform;
  duration: number;
  tone?: string;
  persona?: string;
  format?: string;
  /** account/workspace content recipe; tone falls back to `input.tone` */
  recipe?: Partial<ContentRecipe>;
}

const TONE_RULES: Record<string, { opener: string; closer: string; connector: string }> = {
  犀利: { opener: '说白了，', closer: '别急着反驳，先去试一次。', connector: '注意，' },
  温柔: { opener: '其实，', closer: '慢慢来，你会找到自己的节奏。', connector: '另外，' },
  幽默: { opener: '说个扎心的，', closer: '别慌，我也是这么过来的。', connector: '更离谱的是，' },
  干货: { opener: '直接上结论：', closer: '建议先收藏，再对照着做一遍。', connector: '第二点，' },
};

const VISUALS = [
  '正面半身，眼神看镜头，右手小幅比划',
  '中景，身体略向左侧，配合关键词点头',
  '近景，语速放慢，手指画面右侧列出要点',
  '正面，停顿半秒后开口，语气加重',
  '半身，说到数字时抬起手势',
  '正面，收尾微笑，视线不移开镜头',
];

const STRUCTURE: { purpose: string; text: (theme: string) => string }[] = [
  {
    purpose: '钩子',
    text: (t) => `很多人做${t}，第一步就错了。不是不够努力，而是一直在用别人的答案，解自己的题。`,
  },
  {
    purpose: '痛点',
    text: (t) => `真正的卡点有三个：不知道给谁看、不知道怎么开始、以及做完之后没人反馈。这三个问题不解决，工具再好也白搭。`,
  },
  {
    purpose: '方法',
    text: (t) => `第一步，把${t}拆成一个今天就能做完的小动作。小到你不需要准备，做完就能拿到真实反馈。`,
  },
  {
    purpose: '方法',
    text: () => `第二步，给自己定一个可验证的标准：这件事做完，我能不能用一句话说清它带来的变化？说不清，就说明还没做透。`,
  },
  {
    purpose: '案例',
    text: (t) => `我见过跑得最快的人，做法都很朴素：先做一个最小版本，拿真实反馈改一轮，然后才谈放大。${t}也一样。`,
  },
  {
    purpose: '金句',
    text: (t) => `记住，${t}拼的不是灵感，是你把灵感变成流程的能力。`,
  },
  {
    purpose: '行动',
    text: () => `把你现在卡住的那一步，打在评论区。下一条视频，我按你们的问题一条一条拆。`,
  },
  {
    purpose: '补充',
    text: (t) => `还有一点容易被忽略：${t}不是一次性的爆发，而是每周固定产出、固定复盘，让结果可以被累积。`,
  },
];

/** Long-form (3-15 min) chapters: intro + three beats + a golden line each. */
const LONG_CHAPTERS: {
  intro: (t: string, n: number) => string;
  beats: { purpose: string; text: (t: string) => string }[];
  line: (t: string) => string;
}[] = [
  {
    intro: (t, n) => `第${n}部分，选题。${t}的内容不是想出来的，是从“谁在什么场景下卡住”里捞出来的。`,
    beats: [
      { purpose: '方法', text: (t) => `具体做法是，先把你想服务的人写成一句话：他现在的状态、他想去的状态、中间差的那一步。这三个信息一出来，${t}的选题就有了方向。` },
      { purpose: '案例', text: (t) => `我见过跑得快的账号，选题库不是靠灵感，而是靠记录：评论区的问题、私信的原话、同行的爆款结构，全部进一个表，每周挑三条出来做${t}。` },
      { purpose: '补充', text: () => `注意，选题不要贪大。一个小到能当天验证的题目，比一个听起来很宏大的题目更有用，因为它能马上给你反馈。` },
    ],
    line: () => `选题不是找爆款，是找那个你愿意反复回答的问题。`,
  },
  {
    intro: (t, n) => `第${n}部分，结构。同样的内容，结构不同，完播率能差一倍。`,
    beats: [
      { purpose: '方法', text: () => `一条口播只需要三段：前三秒给一个信息缺口，中间用两到三个证据把它填上，最后给一个明确的下一步。多余的铺垫全部删掉。` },
      { purpose: '案例', text: (t) => `你看那些完播高的${t}视频，几乎都在前五秒就交代了这条内容能帮人解决什么，然后每一句都在推进，没有一句是在自我介绍。` },
      { purpose: '补充', text: () => `还有一个细节：每段只讲一个点。你想讲的第二点，留到下一条，观众记不住三件事。` },
    ],
    line: () => `结构不是模板，是让观众不用费力就能跟上的路径。`,
  },
  {
    intro: (t, n) => `第${n}部分，交付。${t}真正的分水岭，是你有没有把东西做完并交出去。`,
    beats: [
      { purpose: '方法', text: () => `给自己设一个很小的交付：一条视频、一页文档、一次直播，形式不限，但必须在固定时间窗口内完成，做完就发，不回头改第三遍。` },
      { purpose: '案例', text: () => `我认识的一个团队，把发布时间钉在每周三晚上八点，不管准备到什么程度都发。三个月后，他们的稳定度超过了绝大多数“等准备好”的人。` },
      { purpose: '补充', text: () => `交付的标准不是完美，是“可被检验”。只要有人能看到、能评论、能指出问题，这次交付就成立。` },
    ],
    line: (t) => `${t}不是准备好了才开始，是开始了才会慢慢准备好。`,
  },
  {
    intro: (t, n) => `第${n}部分，反馈。没有反馈的创作，本质上是在自嗨。`,
    beats: [
      { purpose: '方法', text: () => `每天花十分钟记录三个数：完播、评论里的高频词、以及你自己不满意的那一段。三个数放在一起，问题基本就定位了。` },
      { purpose: '案例', text: () => `有个做知识口播的朋友，靠评论区关键词改了三版开场，完播从 18% 提到 34%。他没换设备，也没换选题，只是把开头那句废话删了。` },
      { purpose: '补充', text: () => `反馈要当天记。隔一天再回忆，你会自动美化自己的表现，然后把真正的问题漏掉。` },
    ],
    line: () => `反馈不是打击，是别人免费帮你做的用户调研。`,
  },
  {
    intro: (t, n) => `第${n}部分，放大。单条内容靠运气，稳定的产出靠系统。`,
    beats: [
      { purpose: '方法', text: (t) => `把一条${t}内容拆成可复用的零件：一个观点、三个例子、一个结尾。同一套零件换顺序、换例子，就能变成三条不同平台的内容。` },
      { purpose: '案例', text: () => `成熟的做法是一鱼多吃：一条长视频拆成三条短视频，再拆成图文和直播提纲。前提是你在做之前就想好了拆分方式。` },
      { purpose: '补充', text: () => `放大的前提是单点跑通。一条都做不好就批量，只会把问题放大，不会把结果放大。` },
    ],
    line: () => `先跑通一条，再复制一百条。`,
  },
  {
    intro: (t, n) => `第${n}部分，长期。${t}这件事，拼的是节奏和资产。`,
    beats: [
      { purpose: '方法', text: () => `给自己定一个能坚持一年的频率，而不是一个能坚持一周的频率。每周两条，比每天三条然后断更，结果好得多。` },
      { purpose: '案例', text: () => `那些做了两年还在的人，共同点是有一个自己的素材库和复盘表。他们不是在重复劳动，是在给下一次积累素材。` },
      { purpose: '补充', text: () => `还有一点：把公开表达当成长期资产。今天没人看的东西，半年后可能会被搜到，前提是它还在。` },
    ],
    line: () => `时间不会辜负稳定的产出，只会惩罚反复的开始。`,
  },
  {
    intro: (t, n) => `第${n}部分，定位。别人为什么要点开你，而不是划过去，答案通常不在内容里，而在“你是谁”。`,
    beats: [
      { purpose: '方法', text: () => `给自己写一句定位：我帮谁，解决什么问题，用什么方式。三个空填完，你会发现很多选题自动被排除掉，剩下的才是你的。` },
      { purpose: '案例', text: () => `有个做职场内容的账号，定位从“职场干货”改成“帮 30 岁转行的人改简历”，粉丝没变多，但咨询量翻了五倍，因为人群具体了。` },
      { purpose: '补充', text: () => `定位不是标签，是取舍。你每放弃一个方向，观众对你的记忆就清楚一分。` },
    ],
    line: () => `定位不是说自己多厉害，是让别人一眼知道什么时候该找你。`,
  },
  {
    intro: (t, n) => `第${n}部分，画面。口播不是把稿子念完，画面要替观众省力气。`,
    beats: [
      { purpose: '方法', text: () => `画面只需要三件事：人清楚、字幕清楚、重点有变化。每 5 到 8 秒给一次视觉变化，观众才不会走神。` },
      { purpose: '案例', text: () => `同一条内容，把关键数字做成大字、把手绘解释图插在讲方法的段落，完播通常会比纯口播高出一截。` },
      { purpose: '补充', text: () => `别在画面上堆信息。观众看字幕的时候听不到你说话，画面越干净，注意力越集中在内容上。` },
    ],
    line: () => `画面不是装饰，是帮观众理解的那只手。`,
  },
  {
    intro: (t, n) => `第${n}部分，工具链。工具不会让你变专业，但会让你稳定。`,
    beats: [
      { purpose: '方法', text: () => `把流程固定成四步：写稿、配音、出片、发布。每一步只用一个工具，不要在工具之间来回切换。` },
      { purpose: '案例', text: () => `我见过很高效的做法，是一台普通笔记本加一套固定模板，一天能出三条，因为他们把重复动作都变成了默认设置。` },
      { purpose: '补充', text: () => `工具选型的标准只有一条：它能不能让你今天就把这条内容发出去。不能，就换掉。` },
    ],
    line: () => `工具的价值不在先进，在于让你少做决定。`,
  },
  {
    intro: (t, n) => `第${n}部分，数据与变现。看懂三个数，比看一百个教程有用。`,
    beats: [
      { purpose: '方法', text: () => `先看完播，再看互动，再看转化。完播说明内容有人看完，互动说明有人愿意说话，转化说明有人愿意付钱。三个数依次递进，不要跳步。` },
      { purpose: '案例', text: () => `有人播放很高但没转化，问题往往在结尾：他只说了“关注我”，没说关注之后能得到什么。把下一步讲清楚，转化会立刻不一样。` },
      { purpose: '补充', text: () => `变现不要等粉丝多。先想清楚你能交付什么，再去找需要它的人，哪怕只有十个。` },
    ],
    line: () => `数据不是成绩单，是告诉你下一步该改哪里的地图。`,
  },
  {
    intro: (t, n) => `第${n}部分，表达。稿子写得好，不等于说得出来。`,
    beats: [
      { purpose: '方法', text: () => `把书面语改成人话：每句话不超过二十个字，多用“你”少用“我们”，把抽象词换成具体动作。念一遍，拗口的地方就是观众会走神的地方。` },
      { purpose: '案例', text: () => `同一个开头，“本视频将介绍三个方法”和“先说第一个，很多人第一步就错了”，后者完播明显更高，因为它像人在说话。` },
      { purpose: '补充', text: () => `停顿也是表达。讲到关键句之前停半秒，观众的注意力会被拉回来。` },
    ],
    line: () => `口播不是朗读，是面对面说话。`,
  },
  {
    intro: (t, n) => `第${n}部分，素材。灵感会枯竭，素材库不会。`,
    beats: [
      { purpose: '方法', text: () => `建三个表：案例表、数据表、金句表。每天往里丢一条，来源可以是评论区、行业报告、你自己的生活。写稿时先翻表，不要先坐着想。` },
      { purpose: '案例', text: () => `有人一周能写五条稿，靠的就是素材表：每条内容只需要从表里挑一个案例、一个观点、一句金句，剩下的就是排列组合。` },
      { purpose: '补充', text: () => `素材要带出处。没有出处的数据，宁可不用，也别在口播里说得像真的。` },
    ],
    line: () => `素材库是你和灵感之间的缓冲垫。`,
  },
  {
    intro: (t, n) => `第${n}部分，合作。一个人做内容，天花板是你的时间和视角。`,
    beats: [
      { purpose: '方法', text: () => `合作从很小的动作开始：帮别人转一条、在评论区认真回一句、约一次十分钟的连线。不要一上来就谈资源互换。` },
      { purpose: '案例', text: () => `我见过两个账号互相客串，各自涨了几千粉，成本只是两小时。前提是他们的观众重叠但不冲突。` },
      { purpose: '补充', text: () => `合作要选人，不选号。人靠谱，数据差一点也能做出东西；人不靠谱，流量再大也是一次性的。` },
    ],
    line: () => `合作不是借流量，是借视角。`,
  },
  {
    intro: (t, n) => `第${n}部分，复盘。不复盘的人，做一百条和做一条没区别。`,
    beats: [
      { purpose: '方法', text: () => `每周花半小时，回答三个问题：哪条数据更好、为什么、下周复用哪一点。不要写长篇总结，写三行就够。` },
      { purpose: '案例', text: () => `有人把复盘写成一张表：选题、开头、结构、数据、下次改什么。三个月后，他翻表就知道什么有效，不用再猜。` },
      { purpose: '补充', text: () => `复盘要对着数据，不是对着情绪。感觉这条很好但数据差，就承认判断错了，这比找理由有用。` },
    ],
    line: () => `复盘不是总结过去，是给下一次少踩一个坑。`,
  },
];

const STORY_OPENERS = ['说个真实的感受。', '我自己的体会是，', '后来我才明白，', '回头看，'];
const STORY_OPENERS_EN = ['Honestly, ', 'Here is what I learned: ', 'Later I realized that ', 'Looking back, '];

function shortenEnglishText(text: string): string {
  const sentences = String(text || '').split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
  const out: string[] = [];
  for (const sentence of sentences) {
    const cleaned = sentence
      .replace(/\bin order to\b/gi, 'to')
      .replace(/\b(really|very|basically|actually|simply|just)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const parts = cleaned.split(/[,;:]\s*/).map((part) => part.trim()).filter(Boolean);
    if (parts.length <= 1) {
      out.push(cleaned || sentence);
      continue;
    }
    for (const part of parts) {
      out.push(/[.!?]$/.test(part) ? part : `${part}.`);
    }
  }
  return out.join(' ');
}

function shortenText(text: string): string {
  const sentences = text.split(/(?<=[。！？!?])/).map((part) => part.trim()).filter(Boolean);
  const out: string[] = [];
  for (const sentence of sentences) {
    const cleaned = sentence.replace(/其实|非常|真的|基本上|可以说是|同时|此外/g, '').trim();
    const parts = cleaned.split(/[，；：、]/).map((part) => part.trim()).filter(Boolean);
    if (parts.length <= 1) {
      out.push(cleaned || sentence);
      continue;
    }
    for (const part of parts) {
      out.push(/[。！？!?]$/.test(part) ? part : `${part}。`);
    }
  }
  return out.join('');
}

/** Apply the recipe's sentence style in place after the script structure is built. */
function applySentenceStyle(shots: Shot[], style: SentenceStyle, language: Language = 'zh'): void {
  if (style === 'short') {
    for (const shot of shots) shot.text = language === 'en' ? shortenEnglishText(shot.text) : shortenText(shot.text);
    return;
  }
  if (style === 'story') {
    let cue = 0;
    const openers = language === 'en' ? STORY_OPENERS_EN : STORY_OPENERS;
    const stripPrefix = language === 'en' ? /^(stop for a second\.\s*|do not scroll yet\.\s*)/i : /^先别划走。/;
    shots.forEach((shot, index) => {
      if (shot.purpose === '行动' || index % 3 !== 0) return;
      const prefix = openers[cue % openers.length];
      cue += 1;
      shot.text = `${prefix}${shot.text.replace(stripPrefix, '')}`;
    });
  }
}

function goldenTarget(density: GoldenLineDensity, target: number): number {
  if (density === 'low') return 0;
  if (density === 'high') return Math.min(3, Math.max(2, Math.round(target / 45)));
  return 1;
}

/** Add golden-line shots before the CTA until the recipe's target count is met. */
function insertGoldenShots(shots: Shot[], targetCount: number, theme: string, language: Language = 'zh'): void {
  const pool = language === 'en' ? GOLDEN_LINES_EN : GOLDEN_LINES;
  let current = shots.filter((shot) => shot.purpose === '金句').length;
  let lineIndex = 0;
  while (current < targetCount) {
    const line = pool[lineIndex % pool.length](theme);
    const actionIndex = shots.map((shot) => shot.purpose).lastIndexOf('行动');
    const insertAt = actionIndex > 0 ? actionIndex : shots.length;
    shots.splice(insertAt, 0, {
      id: id('shot'),
      purpose: '金句',
      text: line,
      visual: '近景，停顿一秒，语气放慢',
      seconds: 0,
    });
    current += 1;
    lineIndex += 1;
  }
}

const GOLDEN_LINES = [
  (t: string) => `${t}最后拼的，是你能不能不靠情绪、只靠流程把事做完。`,
  (t: string) => `真正的门槛不在${t}本身，而在你愿不愿意做满一百次无聊的重复。`,
  (t: string) => `别把${t}当风口，把它当一门需要交付的手艺。`,
];

const CTA_LINES = [
  '如果这条对你有用，点个赞，让更多需要的人看到。',
  '把你卡住的那一步写在评论区，下一条视频我按你们的问题拆。',
  '关注我，每周拆一个能立刻上手的实战方法。',
];

/** 3-15 minute monologue: hook + chapters + CTA, sized to the target duration. */
function generateLongScript(input: ScriptInput): ScriptPayload {
  const theme = shortSubject(input.theme);
  const target = Math.max(240, Math.min(900, input.duration || 600));
  const recipe = normalizeRecipe(input.recipe, { ...DEFAULT_RECIPE, tone: input.tone as any });
  const tone = recipe.tone;
  const toneRule = TONE_RULES[tone] || TONE_RULES['干货'];
  const chapterCount = Math.max(3, Math.min(LONG_CHAPTERS.length, Math.round(target / 43)));
  const minutes = Math.max(3, Math.round(target / 60));

  const shots: Shot[] = [];
  const hookText =
    input.hook?.trim() ||
    `先别划走。这条视频我会用 ${minutes} 分钟，把${theme}从头到尾拆一遍：哪一步常常卡住、每一步具体怎么做、以及怎么判断自己有没有做对。建议先收藏，跟着做一遍。`;

  const pushShots = (purpose: string, text: string, visual: string) => {
    const sentences = text
      .split(/(?<=[。！？])/)
      .map((part) => part.trim())
      .filter(Boolean);
    for (const part of sentences.length ? sentences : [text]) {
      shots.push({ id: id('shot'), purpose, text: part, visual, seconds: 0 });
    }
  };

  pushShots('钩子', hookText, VISUALS[0]);

  for (let c = 0; c < chapterCount; c++) {
    const chapter = LONG_CHAPTERS[c];
    shots.push({
      id: id('shot'),
      purpose: '说明',
      text: chapter.intro(theme, c + 1),
      visual: VISUALS[(c + 1) % VISUALS.length],
      seconds: 0,
    });
    chapter.beats.forEach((beat, index) => {
      shots.push({
        id: id('shot'),
        purpose: beat.purpose,
        text: beat.text(theme),
        visual: VISUALS[(c + index + 2) % VISUALS.length],
        seconds: 0,
      });
    });
    const includeChapterLine =
      recipe.goldenLineDensity === 'medium'
      || recipe.goldenLineDensity === 'high'
      || (recipe.goldenLineDensity === 'low' && c % 2 === 0);
    if (includeChapterLine) {
      shots.push({
        id: id('shot'),
        purpose: '金句',
        text: chapter.line(theme),
        visual: VISUALS[4],
        seconds: 0,
      });
    }
    if (recipe.goldenLineDensity === 'high') {
      shots.push({
        id: id('shot'),
        purpose: '金句',
        text: GOLDEN_LINES[c % GOLDEN_LINES.length](theme),
        visual: VISUALS[4],
        seconds: 0,
      });
    }
  }

  shots.push({
    id: id('shot'),
    purpose: '行动',
    text: `如果这条视频对你有用，点个关注。把你现在卡住的那一步打在评论区，下一条我按问题一条条拆。`,
    visual: VISUALS[VISUALS.length - 1],
    seconds: 0,
  });

  applySentenceStyle(shots, recipe.sentenceStyle, recipe.language);
  for (const shot of shots) shot.text = normalizeMixedSpacing(shot.text);
  const estimated = shots.reduce((sum, shot) => sum + estimateSeconds(shot.text, 1, recipe.language), 0);
  const scale = target / Math.max(1, estimated);
  shots.forEach((shot) => {
    shot.seconds = round1(Math.max(4, Math.min(14, estimateSeconds(shot.text, 1, recipe.language) * scale)));
  });
  // converge on the requested duration (clamping can drift a few percent)
  for (let pass = 0; pass < 3; pass++) {
    const total = shots.reduce((sum, shot) => sum + shot.seconds, 0);
    if (Math.abs(total - target) <= Math.max(1, target * 0.01)) break;
    const k = target / Math.max(1, total);
    shots.forEach((shot) => {
      shot.seconds = round1(Math.max(4, Math.min(14, shot.seconds * k)));
    });
  }

  return {
    title: truncateSmart(input.angleTitle ? normalizeMixedSpacing(input.angleTitle) : `${fullTitleSubject(input.theme)}｜${minutes} 分钟完整拆解`, 34),
    tone,
    persona: input.persona || '主理人',
    hook: shots[0].text,
    shots,
  };
}

const TONE_RULES_EN: Record<string, { opener: string; closer: string; connector: string }> = {
  犀利: { opener: 'Let me be blunt: ', closer: ' Try it once before you argue.', connector: 'Listen. ' },
  温柔: { opener: 'Honestly, ', closer: ' Take your time and find your own pace.', connector: 'Also, ' },
  幽默: { opener: 'Here is the awkward truth: ', closer: ' Relax, I have been there too.', connector: 'And somehow, ' },
  干货: { opener: 'Short answer first: ', closer: ' Save this and run through it once.', connector: 'Second, ' },
};

const STRUCTURE_EN: { purpose: string; text: (theme: string) => string }[] = [
  {
    purpose: '钩子',
    text: (t) => `Stop for a second. Most people get ${t} wrong on the very first step. Not because they are lazy, but because they keep using someone else's answers for their own problem.`,
  },
  {
    purpose: '痛点',
    text: () => `There are three real blockers: you do not know who it is for, you do not know where to start, and nobody gives you feedback after you finish. Until those are solved, better tools will not help.`,
  },
  {
    purpose: '方法',
    text: (t) => `Step one: shrink ${t} into one small action you can finish today. Small enough that you need no preparation, and concrete enough to get real feedback.`,
  },
  {
    purpose: '方法',
    text: () => `Step two: define a testable standard. When this is done, can you explain in one sentence what changed? If not, it is not done yet.`,
  },
  {
    purpose: '案例',
    text: (t) => `The fastest creators I know do the same plain thing: ship a tiny version, learn from real feedback, then scale. ${t} works the same way.`,
  },
  {
    purpose: '金句',
    text: (t) => `Remember: ${t} is not about inspiration. It is about turning inspiration into a repeatable process.`,
  },
  {
    purpose: '行动',
    text: () => `Put the step you are stuck on in the comments. In the next video I will break down your questions one by one.`,
  },
  {
    purpose: '补充',
    text: (t) => `One more thing people miss: ${t} is not a one-time burst. It is a weekly routine of shipping and reviewing so the results compound.`,
  },
];

const GOLDEN_LINES_EN = [
  (t: string) => `In the end, ${t} is about doing the work without waiting for the mood to arrive.`,
  (t: string) => `The real barrier in ${t} is not talent. It is doing the boring repetition a hundred times.`,
  (t: string) => `Do not treat ${t} as a lottery ticket. Treat it as a craft you deliver.`,
];

const CTA_LINES_EN = [
  'If this helped, like it so more people can see it.',
  'Put the step you are stuck on in the comments and I will cover it next.',
  'Follow for one practical breakdown every week.',
];

const LONG_CHAPTERS_EN: { label: string; line: (theme: string) => string }[] = [
  { label: 'topic selection', line: (t) => `A topic is not a trend to chase; it is a question about ${t} you are willing to answer again and again.` },
  { label: 'structure', line: () => `Structure is not a template. It is a path the audience can follow without extra effort.` },
  { label: 'delivery', line: (t) => `${t} does not start when you feel ready. It gets easier because you started.` },
  { label: 'feedback', line: () => `Feedback is not an attack. It is free user research.` },
  { label: 'scaling', line: () => `Prove one version first. Then copy it a hundred times.` },
  { label: 'consistency', line: () => `Time rewards steady output and punishes repeated restarts.` },
  { label: 'positioning', line: () => `Positioning is not saying how good you are. It is making it obvious when someone should call you.` },
  { label: 'visuals', line: () => `Visuals are not decoration. They are a hand that helps the audience understand.` },
  { label: 'toolchain', line: () => `A tool is valuable when it helps you decide less, not when it looks advanced.` },
  { label: 'data and monetization', line: () => `Data is not a report card. It is a map that tells you what to change next.` },
  { label: 'speaking', line: () => `A spoken script is not a reading. It is a face-to-face conversation.` },
  { label: 'content assets', line: () => `An asset library is the cushion between you and inspiration.` },
  { label: 'collaboration', line: () => `Collaboration is not borrowing traffic. It is borrowing perspective.` },
  { label: 'review', line: () => `A review is not a summary of the past. It is one fewer pitfall next time.` },
];

function generateEnglishLongScript(input: ScriptInput, recipe: ContentRecipe): ScriptPayload {
  const theme = shortSubjectEnglish(input.theme);
  const target = Math.max(240, Math.min(900, input.duration || 600));
  const tone = recipe.tone;
  const chapterCount = Math.max(3, Math.min(LONG_CHAPTERS_EN.length, Math.round(target / 43)));
  const minutes = Math.max(3, Math.round(target / 60));
  const shots: Shot[] = [];
  const pushShots = (purpose: string, text: string, visual: string) => {
    const sentences = text
      .split(/(?<=[.!?])\s+/)
      .map((part) => part.trim())
      .filter(Boolean);
    for (const part of sentences.length ? sentences : [text]) {
      shots.push({ id: id('shot'), purpose, text: part, visual, seconds: 0 });
    }
  };
  const hookText =
    input.hook?.trim() ||
    `Do not scroll yet. In the next ${minutes} minutes I will break down ${theme} end to end: where people get stuck, what to do at each step, and how to tell whether it is working. Save this and follow along.`;
  pushShots('钩子', hookText, VISUALS[0]);
  for (let c = 0; c < chapterCount; c++) {
    const chapter = LONG_CHAPTERS_EN[c];
    shots.push({
      id: id('shot'),
      purpose: '说明',
      text: `Part ${c + 1}: ${chapter.label}. Let's look at how ${chapter.label} changes the result for ${theme}.`,
      visual: VISUALS[(c + 1) % VISUALS.length],
      seconds: 0,
    });
    const beats = [
      { purpose: '方法', text: `A practical way to handle ${chapter.label}: start with one small, testable action tied to ${theme}, then review what changed.` },
      { purpose: '案例', text: `The creators who get ${chapter.label} right usually keep it simple: they document what worked for ${theme}, repeat it weekly, and cut what did not.` },
      { purpose: '补充', text: `Keep ${chapter.label} specific. A narrow action you can verify today beats a grand plan you never start.` },
    ];
    beats.forEach((beat, index) => {
      shots.push({
        id: id('shot'),
        purpose: beat.purpose,
        text: beat.text,
        visual: VISUALS[(c + index + 2) % VISUALS.length],
        seconds: 0,
      });
    });
    const includeChapterLine =
      recipe.goldenLineDensity === 'medium'
      || recipe.goldenLineDensity === 'high'
      || (recipe.goldenLineDensity === 'low' && c % 2 === 0);
    if (includeChapterLine) {
      shots.push({
        id: id('shot'),
        purpose: '金句',
        text: chapter.line(theme),
        visual: VISUALS[4],
        seconds: 0,
      });
    }
    if (recipe.goldenLineDensity === 'high') {
      shots.push({
        id: id('shot'),
        purpose: '金句',
        text: GOLDEN_LINES_EN[c % GOLDEN_LINES_EN.length](theme),
        visual: VISUALS[4],
        seconds: 0,
      });
    }
  }
  shots.push({
    id: id('shot'),
    purpose: '行动',
    text: `If this was useful, follow for more. Put the step you are stuck on in the comments and I will cover it next.`,
    visual: VISUALS[VISUALS.length - 1],
    seconds: 0,
  });
  applySentenceStyle(shots, recipe.sentenceStyle, 'en');
  const estimated = shots.reduce((sum, shot) => sum + estimateSeconds(shot.text, 1, 'en'), 0);
  const scale = target / Math.max(1, estimated);
  shots.forEach((shot) => {
    shot.seconds = round1(Math.max(4, Math.min(14, estimateSeconds(shot.text, 1, 'en') * scale)));
  });
  for (let pass = 0; pass < 3; pass++) {
    const total = shots.reduce((sum, shot) => sum + shot.seconds, 0);
    if (Math.abs(total - target) <= Math.max(1, target * 0.01)) break;
    const k = target / Math.max(1, total);
    shots.forEach((shot) => {
      shot.seconds = round1(Math.max(4, Math.min(14, shot.seconds * k)));
    });
  }
  return {
    title: truncate(input.angleTitle || `${theme} | ${minutes}-minute deep dive`, 42),
    tone,
    persona: input.persona || 'Creator',
    hook: shots[0].text,
    shots,
  };
}

function generateEnglishShortScript(input: ScriptInput, recipe: ContentRecipe): ScriptPayload {
  const theme = shortSubjectEnglish(input.theme);
  const target = Math.max(20, Math.min(900, input.duration || 60));
  const tone = recipe.tone;
  const toneRule = TONE_RULES_EN[tone] || TONE_RULES_EN['干货'];
  const structure = [...STRUCTURE_EN];
  const hookShot: Shot = {
    id: id('shot'),
    purpose: '钩子',
    text: input.hook?.trim() || `Stop for a second. Most people get ${theme} wrong for a reason nobody talks about.`,
    visual: VISUALS[0],
    seconds: 0,
  };
  const body = structure.slice(1, -1);
  const desiredShots = Math.max(3, Math.min(9, Math.round(target / 10)));
  const bodyCount = Math.max(1, desiredShots - 2);
  let chosen = body.slice(0, bodyCount);
  if (recipe.goldenLineDensity === 'low') {
    chosen = chosen.filter((item) => item.purpose !== '金句');
    if (!chosen.length) chosen = [structure[7] || structure[1]];
  } else if (recipe.goldenLineDensity === 'medium') {
    if (!chosen.some((item) => item.purpose === '金句')) chosen[chosen.length - 1] = structure[5];
  }
  const action = structure.find((item) => item.purpose === '行动') || structure[structure.length - 1];
  const shots: Shot[] = [hookShot];
  chosen.forEach((item, index) => {
    let text = item.text(theme);
    if (index === 0) text = toneRule.opener + text;
    shots.push({
      id: id('shot'),
      purpose: item.purpose,
      text,
      visual: VISUALS[(index + 1) % VISUALS.length],
      seconds: 0,
    });
  });
  shots.push({
    id: id('shot'),
    purpose: action.purpose,
    text: tone === '犀利' ? action.text(theme) : action.text(theme) + toneRule.closer,
    visual: VISUALS[VISUALS.length - 1],
    seconds: 0,
  });
  if (recipe.goldenLineDensity === 'low') {
    for (let index = shots.length - 1; index >= 0; index--) {
      if (shots[index].purpose === '金句') shots.splice(index, 1);
    }
  } else {
    insertGoldenShots(shots, goldenTarget(recipe.goldenLineDensity, target), theme, 'en');
  }
  applySentenceStyle(shots, recipe.sentenceStyle, 'en');
  const estimated = shots.reduce((sum, shot) => sum + estimateSeconds(shot.text, 1, 'en'), 0);
  const scale = target / Math.max(1, estimated);
  shots.forEach((shot) => {
    shot.seconds = round1(Math.max(2.4, Math.min(18, estimateSeconds(shot.text, 1, 'en') * scale)));
  });
  return {
    title: truncate(input.angleTitle || `${theme} | ${input.format || 'a clear breakdown'}`, 42),
    tone,
    persona: input.persona || 'Creator',
    hook: shots[0].text,
    shots,
  };
}

export function generateScript(input: ScriptInput): ScriptPayload {
  const recipe = normalizeRecipe(input.recipe, { ...DEFAULT_RECIPE, tone: input.tone as any });
  if (recipe.language === 'en') {
    return (input.duration || 60) > 180
      ? generateEnglishLongScript(input, recipe)
      : generateEnglishShortScript(input, recipe);
  }
  if ((input.duration || 60) > 180) return generateLongScript(input);
  const theme = shortSubject(input.theme);
  const target = Math.max(20, Math.min(900, input.duration || 60));
  const tone = recipe.tone;
  const toneRule = TONE_RULES[tone] || TONE_RULES['干货'];
  const seed = hashString(theme + tone + target);
  const structure = [...STRUCTURE];
  const hookShot: Shot = {
    id: id('shot'),
    purpose: '钩子',
    text: input.hook?.trim() || `先别划走。关于${theme}，有一条几乎没人明说的事实。`,
    visual: VISUALS[0],
    seconds: 0,
  };

  const body = structure.slice(1, -1);
  // roughly one shot per 10 seconds, keeping hook and action shots
  const desiredShots = Math.max(3, Math.min(9, Math.round(target / 10)));
  const bodyCount = Math.max(1, desiredShots - 2);
  let chosen = body.slice(0, bodyCount);
  if (recipe.goldenLineDensity === 'low') {
    chosen = chosen.filter((item) => item.purpose !== '金句');
    if (!chosen.length) chosen = [structure[7] || structure[1]];
  } else if (recipe.goldenLineDensity === 'medium') {
    if (!chosen.some((item) => item.purpose === '金句')) {
      chosen[chosen.length - 1] = structure[5];
    }
  }
  const action = structure.find((item) => item.purpose === '行动') || structure[structure.length - 1];

  const shots: Shot[] = [hookShot];
  chosen.forEach((item, index) => {
    let text = item.text(theme);
    if (index === 0) text = toneRule.opener + text;
    if (item.purpose === '方法' && tone === '幽默') text = text.replace('第一步', '最笨但最有效的第一步');
    shots.push({
      id: id('shot'),
      purpose: item.purpose,
      text,
      visual: VISUALS[(index + 1) % VISUALS.length],
      seconds: 0,
    });
  });
  shots.push({
    id: id('shot'),
    purpose: action.purpose,
    text: tone === '犀利' ? action.text(theme) : action.text(theme) + toneRule.closer,
    visual: VISUALS[VISUALS.length - 1],
    seconds: 0,
  });

  if (recipe.goldenLineDensity === 'low') {
    for (let index = shots.length - 1; index >= 0; index--) {
      if (shots[index].purpose === '金句') shots.splice(index, 1);
    }
  } else {
    insertGoldenShots(shots, goldenTarget(recipe.goldenLineDensity, target), theme, recipe.language);
  }
  applySentenceStyle(shots, recipe.sentenceStyle, recipe.language);
  for (const shot of shots) shot.text = normalizeMixedSpacing(shot.text);

  const estimated = shots.reduce((sum, shot) => sum + estimateSeconds(shot.text, 1, recipe.language), 0);
  const scale = target / Math.max(1, estimated);
  shots.forEach((shot) => {
    shot.seconds = round1(Math.max(2.4, Math.min(18, estimateSeconds(shot.text, 1, recipe.language) * scale)));
  });

  const hook = shots[0].text;
  return {
    title: truncateSmart(input.angleTitle ? normalizeMixedSpacing(input.angleTitle) : `${fullTitleSubject(input.theme)}｜${input.format || '一条讲透'}`, 34),
    tone,
    persona: input.persona || '主理人',
    hook,
    shots,
  };
}

export type RewriteOp = 'hook' | 'trim' | 'spoken' | 'cta' | 'punch' | 'tighten';

export function rewriteScript(script: ScriptPayload, op: RewriteOp): ScriptPayload {
  const next: ScriptPayload = JSON.parse(JSON.stringify(script));
  const language = detectLanguage(next.shots.map((shot) => shot.text).join(' '));
  switch (op) {
    case 'hook': {
      const first = next.shots[0];
      if (first) {
        first.text = language === 'en'
          ? `Here is the short answer: most people misunderstand this from day one. ${first.text.replace(/^(stop for a second\.\s*|do not scroll yet\.\s*)/i, '')}`
          : `先说结论：大多数人对这件事的理解，从一开始就偏了。${first.text.replace(/^先别划走。/, '')}`;
      }
      break;
    }
    case 'trim': {
      next.shots = next.shots
        .filter((shot) => shot.purpose !== '补充')
        .map((shot) => {
          const sentences = language === 'en'
            ? shot.text.split(/(?<=[.!?])\s+/).filter(Boolean)
            : shot.text.split(/(?<=[。！？])/).filter(Boolean);
          const kept = sentences.slice(0, Math.max(1, sentences.length - 1)).join(language === 'en' ? ' ' : '');
          return { ...shot, text: kept || shot.text };
        });
      break;
    }
    case 'spoken': {
      const replacements: [RegExp, string][] = language === 'en'
        ? [
            [/\btherefore\b/gi, 'so'],
            [/\bhowever\b/gi, 'but'],
            [/\bfurthermore\b/gi, 'also'],
            [/\bmoreover\b/gi, 'also'],
            [/\butilize\b/gi, 'use'],
            [/\bin order to\b/gi, 'to'],
          ]
        : [
            [/因此/g, '所以'],
            [/综上(所述)?/g, '也就是说'],
            [/进行/g, '做'],
            [/是否/g, '是不是'],
            [/如何/g, '怎么'],
            [/以及/g, '还有'],
            [/基于/g, '根据'],
          ];
      next.shots = next.shots.map((shot) => ({
        ...shot,
        text: replacements.reduce((text, [pattern, value]) => text.replace(pattern, value), shot.text),
      }));
      break;
    }
    case 'cta': {
      const last = next.shots[next.shots.length - 1];
      const line = pick(language === 'en' ? CTA_LINES_EN : CTA_LINES, next.shots.length);
      const hasCta = language === 'en' ? /comment|follow|like|save/i.test(last?.text || '') : (last?.text || '').includes('评论');
      if (last && !hasCta) last.text = `${last.text}${language === 'en' ? ' ' : ''}${line}`;
      break;
    }
    case 'punch': {
      const line = pick(GOLDEN_LINES_EN, next.shots.length)(next.title.replace(/[｜|].*/, '').trim());
      const fallback = pick(GOLDEN_LINES, next.shots.length)(next.title.replace(/[｜|].*/, '').trim());
      next.shots.splice(Math.max(1, next.shots.length - 1), 0, {
        id: id('shot'),
        purpose: '金句',
        text: language === 'en' ? line : fallback,
        visual: '近景，停顿一秒，语气放慢',
        seconds: round1(estimateSeconds(language === 'en' ? line : fallback, 1, language)),
      });
      break;
    }
    case 'tighten': {
      next.shots = next.shots.map((shot) => ({
        ...shot,
        text: language === 'en'
          ? shot.text.replace(/\b(really|very|basically|actually|simply|just)\b/gi, '').replace(/\s+/g, ' ').trim()
          : shot.text.replace(/其实|非常|真的|基本上|可以说是/g, ''),
      }));
      break;
    }
  }
  next.shots.forEach((shot) => {
    shot.seconds = round1(Math.max(2, estimateSeconds(shot.text, 1, language)));
  });
  if (language !== 'en') {
    next.title = normalizeMixedSpacing(next.title || '');
    for (const shot of next.shots) shot.text = normalizeMixedSpacing(shot.text);
  }
  next.hook = next.shots[0]?.text || '';
  return next;
}

export function generatePublish(project: Pick<Project, 'platform' | 'topic' | 'angle' | 'script'>): PublishPack {
  const theme = normalizeMixedSpacing(project.topic.trim() || '这个赛道');
  const base = normalizeMixedSpacing(project.angle.replace(/^.*?·\s*/, '').trim() || '一条讲透');
  const titles = [
    truncateSmart(`${theme}｜${base}`, 30),
    truncateSmart(`别急着做${theme}，先看这 3 点`, 30),
    truncateSmart(`我把${theme}跑了一遍，方法很土但有效`, 30),
  ];
  const tags = buildTags(theme, project.platform);
  const platformTips: Record<Platform, string[]> = {
    抖音: ['前 3 秒必须出现钩子句，字幕常驻', '封面用大字 + 强对比，标题控制在 20 字内', '发布后 30 分钟置顶一条引导评论'],
    视频号: ['标题偏口语、带情绪，适合朋友圈转发', '结尾加一句「转发给需要的人」提升社交推荐', '正文第一行重复核心结论，便于折叠前展示'],
    小红书: ['封面标题 8-12 字，正文分点 + emoji', '首图放结论，次图放步骤拆解', '评论区引导「求模板」提升互动'],
    快手: ['开场用方言或生活化场景切入', '语速可略快，情绪要更外放', '标题突出「普通人也能做」'],
    B站: ['建议同时导出一版 16:9 横屏', '简介写清章节时间点，提升完播', '标题可带数量词与结果承诺'],
  };
  const hookPreview = truncateSmart(project.script.shots[0]?.text || '', 50);
  return {
    titles,
    description: `${titles[0]}\n\n${hookPreview}\n\n${tags.map((t) => '#' + t).join(' ')}`,
    tags,
    coverText: truncateSmart(`${theme}的 3 个真相`, 14),
    bestTime: platformBestTime(project.platform),
    platformTips: platformTips[project.platform] || platformTips['抖音'],
  };
}

function buildTags(theme: string, platform: Platform): string[] {
  const words = theme
    .split(/[\s,，。、｜|/]+/)
    .map((word) => word.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, ''))
    .filter((word) => word.length >= 2)
    .slice(0, 4);
  const extra: Record<Platform, string[]> = {
    抖音: ['干货分享', '自媒体', 'AI工具'],
    视频号: ['职场成长', '认知升级', '个人IP'],
    小红书: ['干货', '自我提升', '经验分享'],
    快手: ['普通人逆袭', '实话实说', '副业'],
    B站: ['知识分享', '效率工具', '成长'],
  };
  return [...new Set([...words, ...extra[platform]])].slice(0, 7);
}

function platformBestTime(platform: Platform): string {
  const map: Record<Platform, string> = {
    抖音: '工作日 12:00-13:00 或 20:00-22:30',
    视频号: '工作日 7:30-8:30 或 21:00-22:00',
    小红书: '工作日 12:00-14:00 / 周末 20:00-23:00',
    快手: '18:00-22:00，周末全天',
    B站: '周五 20:00 后或周末 10:00-12:00',
  };
  return map[platform];
}

const SENSITIVE_PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: '最…（最高级表述）', pattern: /最(好|佳|强|优|大|小|便宜|低|高|快|安全|有效|先进|专业)/ },
  { label: '国家级', pattern: /国家级/ },
  { label: '绝对化用语', pattern: /绝对(有效|安全|可靠|领先)/ },
  { label: '顶级 / 第一品牌', pattern: /(顶级|第一品牌|全国第一|销量第一|行业第一)/ },
  { label: '100% 承诺', pattern: /100%(有效|安全|成功)|百分百(有效|成功)/ },
  { label: '收益承诺', pattern: /(稳赚|包赚|躺赚|保本|零风险|无风险)/ },
  { label: '功效承诺', pattern: /包治|根治|药到病除/ },
];

export function runQc(project: Project): QcReport {
  const shots = project.script.shots || [];
  const total = shots.reduce((sum, shot) => sum + shot.seconds, 0);
  const checks: QcCheck[] = [];
  const fullText = shots.map((shot) => shot.text).join('');
  const chars = countChars(fullText);
  const words = countWords(fullText);
  const language = project.recipe?.language === 'en' ? 'en' : 'zh';

  const first = shots[0]?.text || '';
  const hookOk = language === 'en'
    ? first.length <= 90 || /stop|wait|most people|here is|why|truth|wrong|before|do not/i.test(first)
    : first.length <= 42 || /先别|别急|如果你|很多人|结论|为什么|别再|注意/.test(first);
  checks.push({
    id: 'hook',
    label: '前 3 秒钩子',
    status: hookOk ? 'pass' : 'warn',
    detail: hookOk ? '开场句具备明确的信息缺口，适合作为第一屏。' : '开场句偏长或缺少钩子词，前 3 秒容易流失。',
    fix: hookOk ? undefined : '强化开场钩子',
  });

  const longShot = shots.find((shot) => shot.seconds > 14);
  checks.push({
    id: 'shot-length',
    label: '单镜头时长',
    status: longShot ? 'warn' : 'pass',
    detail: longShot
      ? `第 ${shots.indexOf(longShot) + 1} 个镜头约 ${longShot.seconds}s，超过 14s 容易让画面疲劳。`
      : '所有镜头控制在 14s 内，剪辑节奏稳定。',
    fix: longShot ? '拆分长镜头' : undefined,
  });

  const deviation = Math.abs(total - project.targetDuration) / Math.max(1, project.targetDuration);
  checks.push({
    id: 'duration',
    label: '总时长匹配',
    status: deviation <= 0.15 ? 'pass' : deviation <= 0.3 ? 'warn' : 'fail',
    detail: `当前脚本约 ${round1(total)}s，目标 ${project.targetDuration}s，偏差 ${(deviation * 100).toFixed(0)}%。`,
  });

  const hits = SENSITIVE_PATTERNS.filter((item) => item.pattern.test(fullText)).map((item) => item.label);
  checks.push({
    id: 'compliance',
    label: '广告法风险词',
    status: hits.length ? 'fail' : 'pass',
    detail: hits.length ? `检测到可能触发平台限流的绝对化用语：${hits.join('、')}。` : '未检测到绝对化用语与违规承诺。',
    fix: hits.length ? '一键替换风险词' : undefined,
  });

  const written = language === 'en'
    ? /\b(therefore|however|furthermore|moreover|utilize|in order to)\b/i.test(fullText)
    : /因此|综上所述|鉴于|基于|是否|如何/.test(fullText);
  checks.push({
    id: 'spoken',
    label: '口语化程度',
    status: written ? 'warn' : 'pass',
    detail: written ? '存在书面语连接词，口播时容易卡顿，建议改成口语表达。' : '用词口语化，适合直接口播。',
    fix: written ? '转成口语表达' : undefined,
  });

  const hasCta = language === 'en'
    ? /comment|follow|like|save|subscribe/i.test(shots[shots.length - 1]?.text || '')
    : /评论|关注|点赞|收藏|转发|关注我/.test(shots[shots.length - 1]?.text || '');
  checks.push({
    id: 'cta',
    label: '结尾行动号召',
    status: hasCta ? 'pass' : 'warn',
    detail: hasCta ? '结尾包含明确互动引导。' : '结尾缺少行动号召，互动率可能偏低。',
    fix: hasCta ? undefined : '补充 CTA',
  });

  const subtitleTooLong = language === 'en'
    ? shots.some((shot) => shot.text.length / 60 > 4)
    : shots.some((shot) => countChars(shot.text) / 18 > 4);
  checks.push({
    id: 'subtitle',
    label: '字幕可读性',
    status: subtitleTooLong ? 'warn' : 'pass',
    detail: subtitleTooLong ? '部分镜头文案过长，竖屏字幕会超过 4 行。' : '字幕行数在安全范围内。',
  });

  const densityOk = language === 'en'
    ? words >= project.targetDuration * 2
    : chars >= project.targetDuration * 3;
  checks.push({
    id: 'wordcount',
    label: '信息密度',
    status: densityOk ? 'pass' : 'warn',
    detail: language === 'en'
      ? `共 ${words} words，约 ${(words / Math.max(1, total)).toFixed(1)} words/s，${densityOk ? '信息密度适中' : '内容偏薄，可补充案例或数据'}。`
      : `共 ${chars} 字，约 ${(chars / Math.max(1, total)).toFixed(1)} 字/秒，${densityOk ? '信息密度适中' : '内容偏薄，可补充案例或数据'}。`,
  });

  const penalty = checks.reduce((sum, check) => sum + (check.status === 'fail' ? 18 : check.status === 'warn' ? 7 : 0), 0);
  return { score: Math.max(40, 100 - penalty), checks, generatedAt: new Date().toISOString() };
}

export function estimateCost(project: Project, rates: {
  cloudAvatarPerSecond: number;
  ttsPerThousandChars: number;
  llmPerCall: number;
  editingPerVideo: number;
}): CostEstimate {
  const seconds = project.script.shots.reduce((sum, shot) => sum + shot.seconds, 0);
  const chars = countChars(project.script.shots.map((shot) => shot.text).join(''));
  const cloudAvatar = round2(seconds * rates.cloudAvatarPerSecond);
  const tts = round2((chars / 1000) * rates.ttsPerThousandChars);
  const llm = round2(rates.llmPerCall);
  const editing = round2(rates.editingPerVideo);
  return {
    currency: 'CNY',
    engine: 'local',
    total: 0,
    cloudTotal: round2(cloudAvatar + tts + llm + editing),
    lines: [
      { label: 'AI 选题与脚本', qty: '1 次', unit: '本地引擎', amount: 0, note: `云端约 ¥${llm.toFixed(2)}` },
      { label: '配音合成', qty: `${chars} 字`, unit: '本地 TTS', amount: 0, note: `云端约 ¥${tts.toFixed(2)}` },
      { label: '数字人驱动', qty: `${round1(seconds)}s`, unit: '本地合成', amount: 0, note: `云端约 ¥${cloudAvatar.toFixed(2)}` },
      { label: '字幕与成片包装', qty: '1 条', unit: 'FFmpeg', amount: 0, note: `云端约 ¥${editing.toFixed(2)}` },
    ],
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
