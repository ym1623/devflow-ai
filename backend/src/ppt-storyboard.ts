/**
 * T-51 structured PPT-style storyboards (ppt-steps / ppt-compare-cards).
 * Pure planning: deterministic classification, text extraction, safe-area
 * layouts with wrapped text, element timings and rich/basic animation levels.
 */
import path from 'node:path';
import { getSettings } from './settings.ts';
import {
  measureTextWidth,
  motionSeed,
  resolveMotionStyle,
  safeArea,
  sentenceSegments,
  validateTimeline,
  wrapElementText,
} from './motion-spec.ts';
import type {
  ElementAnimation,
  MotionElementBase,
  MotionTimeline,
  StoryboardKind,
} from './motion-spec.ts';
import type { MotionLevel, MotionStyle, PptRenderer } from './enhancements.ts';
import { renderRevealPpt, supportsRevealTemplate, RevealRenderError } from './ppt-reveal.ts';
import type { RevealRenderResult } from './ppt-reveal.ts';
import type { Project, Ratio, Shot } from './types.ts';
import type { PlanItem, ShotTiming } from './illustration.ts';
import { renderTimelinePreview } from './storyboard-motion.ts';
import { normalizeMixedSpacing, truncateSmart } from './utils.ts';

export const PPT_TEMPLATES = [
  { id: 'ppt-steps', name: '流程步骤' },
  { id: 'ppt-compare-cards', name: '要点卡片/对比' },
  { id: 'ppt-metrics', name: '关键数据' },
  { id: 'ppt-quote', name: '金句观点' },
  { id: 'ppt-matrix', name: '四象限矩阵' },
] as const;

export type PptTemplateId = (typeof PPT_TEMPLATES)[number]['id'];

const STEPS_KEYWORDS = [
  '第一步', '第二步', '第三步', '第四步', '步骤', '流程', '顺序', '先', '再',
  '然后', '接着', '最后', '阶段', '清单', '路线', '1.', '2.', '3.',
];
const COMPARE_KEYWORDS = [
  '但', '而', '对比', '取舍', '区别', '前者', '后者', '不是', '而是', '一边',
  '另一边', '优劣势', '方案', '原因', '结果', '；', ';', '以前', '过去', '现在', '相比', 'VS',
];
const METRIC_KEYWORDS = [
  '数据', '指标', '留存', '完播率', '转化', '播放', '涨粉', '增长', '提升', '降到', '降至', '达到', '倍', '%', '％',
];
const QUOTE_KEYWORDS = ['金句', '记住', '一句话', '本质', '核心观点', '观点', '说到底', '归根结底', '才是'];
const MATRIX_KEYWORDS = ['矩阵', '四象限', '四宫格', '2×2', '2x2', '两个维度', '四个象限', '四类', '四种'];

export interface PptScore {
  template: PptTemplateId;
  score: number;
  signals: string[];
}

export function scorePptTemplate(shot: Shot): PptScore {
  const text = String(shot?.text || '').trim();
  const compact = text.replace(/[\s，。！？、；：,.!?;:]/g, '');
  if (!text || compact.length < 4) {
    return { template: 'ppt-steps', score: 0, signals: [] };
  }
  const purpose = String(shot?.purpose || '');
  const stepHits = STEPS_KEYWORDS.filter((word) => text.includes(word));
  const compareHits = COMPARE_KEYWORDS.filter((word) => text.includes(word));
  let stepsScore = stepHits.length * 2;
  let compareScore = compareHits.length * 2;
  if (purpose === '方法' || purpose === '说明') stepsScore += 3;
  if (purpose === '案例' || purpose === '痛点' || purpose === '补充') compareScore += 2;

  const metrics = extractMetrics(text);
  let metricsScore = 0;
  if (metrics.length >= 2) {
    const metricHits = METRIC_KEYWORDS.filter((word) => text.includes(word));
    metricsScore = metrics.length * 2 + (metricHits.length ? 2 : 0);
    if (['数据', '复盘', '结果', '成果', '总结', '成绩', '报告'].includes(purpose)) metricsScore += 2;
    if (metricHits.length >= 2) metricsScore += 1;
    if (/第[一二三四五六七八九十\d]+步/.test(text)) metricsScore -= 6;
    if (/(以前|现在|一边是|另一边|对比|相比)/.test(text) && metrics.length < 4) metricsScore -= 2;
  }

  const quote = extractQuote(text);
  let quoteScore = 0;
  if (quote && quote.quote.length >= 6 && quote.quote.length <= 42) {
    const quoteHits = QUOTE_KEYWORDS.filter((word) => text.includes(word));
    if (purpose === '金句') quoteScore += 8;
    quoteScore += quoteHits.length * 2;
    if (/[“”「」『』]/.test(text)) quoteScore += 2;
    if (text.length <= 48) quoteScore += 2;
    if (stepHits.length >= 2 || compareHits.length >= 2) quoteScore -= 4;
  }

  const matrix = extractMatrix(text);
  let matrixScore = 0;
  if (matrix.length >= 4) {
    const matrixHits = MATRIX_KEYWORDS.filter((word) => text.includes(word));
    matrixScore = 6 + matrixHits.length * 2;
    if (['框架', '分类', '矩阵', '分析', '盘点', '总结'].includes(purpose)) matrixScore += 2;
    if (/第[一二三四五六七八九十\d]+步/.test(text)) matrixScore -= 6;
    if (compareHits.length >= 2) matrixScore -= 2;
  }

  const candidates: PptScore[] = [
    { template: 'ppt-metrics', score: Math.max(0, metricsScore), signals: metrics.slice(0, 5).map((item) => `${item.numeric}${item.unit}`) },
    { template: 'ppt-quote', score: Math.max(0, quoteScore), signals: quote ? [quote.quote.slice(0, 12)] : [] },
    { template: 'ppt-matrix', score: Math.max(0, matrixScore), signals: matrix.slice(0, 4).map((item) => item.title) },
    { template: 'ppt-steps', score: Math.max(0, stepsScore), signals: stepHits.slice(0, 5) },
    { template: 'ppt-compare-cards', score: Math.max(0, compareScore), signals: compareHits.slice(0, 5) },
  ];
  candidates.sort((a, b) => b.score - a.score || templateRank(a.template) - templateRank(b.template));
  const best = candidates[0];
  if (!best || best.score <= 0) return { template: 'ppt-steps', score: 0, signals: [] };
  return best;
}

function templateRank(template: PptTemplateId): number {
  const order: PptTemplateId[] = ['ppt-steps', 'ppt-compare-cards', 'ppt-metrics', 'ppt-matrix', 'ppt-quote'];
  return Math.max(0, order.indexOf(template));
}

function clipText(value: string, maxChars: number): string {
  const clean = normalizeMixedSpacing(String(value || '').replace(/\s+/g, ' ').trim());
  if ([...clean].length <= maxChars) return clean;
  return truncateSmart(clean, maxChars);
}

const STEP_TITLE_MAX_CHARS = 26;
const STEP_DETAIL_MAX_CHARS = 48;
const STEP_LEADING_LABEL = /^(?:(?:第[一二三四五六七八九十\d]+步|首先|然后|接着|最后)[，,、：:\s]*)+/;
const STEP_SPLIT_MARKERS = '拆成|拆解成|拆为|做成|分成|分为|变成|改成|转成|整理成|归纳为|写成|落到|然后|接着|最后|再|先';

function splitStepClause(clause: string): string[] {
  const clean = clause.replace(/[。！？!?；;，,]+$/, '').trim();
  if (!clean) return [];
  const split = clean.match(new RegExp(`^(.{2,}?)((?:${STEP_SPLIT_MARKERS})(?:.{2,}))$`));
  if (!split) return [clean];
  const before = split[1].trim();
  const after = split[2].trim();
  if (before.length < 2 || after.length < 2) return [clean];
  return [before, after];
}

export interface ExtractedStep {
  title: string;
  detail: string;
  /** True when a single-clause step's detail duplicates its title and is hidden. */
  detailHidden?: boolean;
}

const STEP_SENTENCE_START = /^(?:第[一二三四五六七八九十\d]+步|首先|然后|接着|最后|\d+[.、)])/;

export function extractSteps(text: string): ExtractedStep[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  let parts = clean.split(/[。！？!?；;\n]+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2 && parts.some((part) => STEP_SENTENCE_START.test(part))) {
    const merged: string[] = [];
    for (const part of parts) {
      if (STEP_SENTENCE_START.test(part) || merged.length === 0) merged.push(part);
      else merged[merged.length - 1] = `${merged[merged.length - 1].replace(/[，,、]+$/, '')}，${part}`;
    }
    parts = merged;
  }
  if (parts.length < 2) parts = clean.split(/[，,]/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) parts = [clean];
  const strippedParts = parts
    .map((part) => part
      .replace(STEP_LEADING_LABEL, '')
      .replace(/[。！？!?；;，,]+$/, '')
      .trim())
    .filter((part) => part.length > 0);
  const sourceParts = strippedParts.length ? strippedParts : parts;
  const steps: ExtractedStep[] = sourceParts.slice(0, 5).map((stripped) => {
    let clauses = stripped.split(/[，,：:]/).map((item) => item.replace(/[。！？!?；;，,]+$/, '').trim()).filter(Boolean);
    if (clauses.length <= 1) clauses = splitStepClause(clauses[0] || stripped);
    const title = clipText((clauses[0] || stripped).replace(/[。！？!?；;，,]+$/, ''), STEP_TITLE_MAX_CHARS);
    let detail = clipText((clauses.slice(1).join('，') || stripped).replace(/[。！？!?；;，,]+$/, ''), STEP_DETAIL_MAX_CHARS);
    let detailHidden = false;
    if (detail === title) {
      // A single-clause step repeats its title in detail; keep any distinct
      // remaining clause, otherwise hide the duplicate so the card stays clean.
      const remaining = clauses.slice(1).filter((clause) => clause && clause !== title).join('，');
      if (remaining) detail = clipText(remaining.replace(/[。！？!?；;，,]+$/, ''), STEP_DETAIL_MAX_CHARS);
      else detailHidden = true;
    }
    return detailHidden ? { title, detail, detailHidden } : { title, detail };
  });
  while (steps.length < 2) {
    const last = steps[steps.length - 1];
    const source = last?.detail && last.detail !== last.title
      ? `${last.detail}要点`
      : (last?.title || clean).slice(0, 12);
    steps.push({ title: clipText(source, STEP_TITLE_MAX_CHARS), detail: clipText(source, STEP_DETAIL_MAX_CHARS) });
  }
  return steps.slice(0, 5);
}

export interface ExtractedCompareCard {
  title: string;
  points: string[];
}

export function extractCompare(text: string): ExtractedCompareCard[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  let pieces = clean.split(/[；;。\n]+/).map((part) => part.trim().replace(/[。！？!?；;，,]+$/, '')).filter(Boolean);
  if (pieces.length < 2) {
    const split = clean.split(/(?:但|然而|而是|而|一边是|另一边|对比)/).map((part) => part.trim().replace(/[。！？!?；;，,]+$/, '')).filter(Boolean);
    if (split.length >= 2) pieces = [split[0], split.slice(1).join('，')];
  }
  if (pieces.length < 2) {
    const clauses = clean.split(/[，,]/).map((part) => part.trim()).filter(Boolean);
    if (clauses.length >= 2) {
      const mid = Math.ceil(clauses.length / 2);
      pieces = [clauses.slice(0, mid).join('，'), clauses.slice(mid).join('，')];
    }
  }
  if (pieces.length < 2) pieces = [clean, clean];
  return pieces.slice(0, 2).map((piece, index) => {
    const cleaned = piece.replace(/^(但|然而|而|不过|同时|另一边|一边是|一边)[，,、\s]*/, '').trim();
    const clauses = cleaned
      .split(/[，,、]/)
      .map((part) => part.trim().replace(/^(但|然而|而|一边是|另一边|一边|不是|而是|前者|后者)[，,、\s]*/, '').trim())
      .filter(Boolean);
    const title = clipText((clauses[0] || `要点${index + 1}`).replace(/[。！？!?；;，,]+$/, ''), 12);
    const points = clauses.slice(1).map((part) => clipText(part.replace(/[。！？!?；;，,]+$/, ''), 28)).filter(Boolean);
    if (points.length < 2) {
      const fragments = clean
        .split(/[；;。！？!?，,]/)
        .map((part) => part.replace(/^(但|然而|而|一边是|另一边|一边|不是|而是|前者|后者)[，,、\s]*/, '').trim())
        .filter((part) => part.length > 0 && part !== title && !points.includes(clipText(part, 28)));
      for (const fragment of fragments) {
        if (points.length >= 2) break;
        points.push(clipText(fragment, 28));
      }
      if (points.length < 2) {
        const base = (clauses[0] || cleaned || title).replace(/[。！？!?；;，,]+$/, '');
        if (base && !points.includes(clipText(base, 28))) points.push(clipText(base, 28));
        const ellipsis = clipText(base, 15);
        if (points.length < 2 && !points.includes(ellipsis)) points.push(ellipsis);
      }
      while (points.length < 2) points.push(`${title.slice(0, 10)}…`);
    }
    return { title, points: (points.length ? points : [title, `${title}…`]).slice(0, 4) };
  });
}

export interface ExtractedMetric {
  value: number;
  numeric: string;
  unit: string;
  label: string;
}

const METRIC_UNIT_SOURCE = '%|％|步|秒|分钟|小时|天|周|个月|月|年|条|个|次|倍|万|亿|人|位|元|块|页|款|种|类|份|张|场|轮|级';
const METRIC_NUM_SOURCE = '\\d+(?:\\.\\d+)?';

function normalizeMetricUnit(unit: string): string {
  return String(unit || '').replace(/％/g, '%');
}

function cleanMetricLabel(raw: string): string {
  let label = normalizeMixedSpacing(String(raw || ''))
    .replace(/^[，,。；;：:、\s]+|[，,。；;：:、\s]+$/g, '')
    .trim();
  label = label.replace(/^(?:其中|另外|同时|而且|并且|还有|我们|我|目前|现在|如今|经过|做内容[^，,。；;]*[后以来]?[，,]?)/, '').trim();
  for (let index = 0; index < 4; index++) {
    const next = label
      .replace(/(?:从|达到|提升到|提升了?|增长到|增长了?|降到|降至|降低到|减少到|控制在|下降到|为|是|有|约|近|超过|不足|用了|耗时)$/u, '')
      .trim();
    if (next === label) break;
    label = next;
  }
  label = label.replace(/[（(][^）)]*[）)]$/u, '').trim();
  label = label.replace(/^[，,。；;：:、\s]+|[，,。；;：:、\s]+$/g, '');
  if ([...label].length > 12) label = truncateSmart(label, 12);
  return label || '关键指标';
}

export function extractMetrics(text: string): ExtractedMetric[] {
  const clean = normalizeMixedSpacing(String(text || '').replace(/\s+/g, ' ').trim());
  if (!clean) return [];
  const collected: { index: number; value: number; numeric: string; unit: string; label: string }[] = [];
  const skipped: [number, number][] = [];
  const fromToRe = new RegExp(
    `([^，,。；;：:！!？?\\n]{2,18}?)\\s*从\\s*(${METRIC_NUM_SOURCE})\\s*(?:(?:${METRIC_UNIT_SOURCE}))?\\s*(?:降到|降至|降低到|减少到|缩短到|压缩到|变成|提升到|提升了?|升到|涨到|增加到)\\s*(${METRIC_NUM_SOURCE})\\s*(${METRIC_UNIT_SOURCE})`,
    'g',
  );
  let rangeMatch: RegExpExecArray | null;
  while ((rangeMatch = fromToRe.exec(clean)) !== null) {
    const numeric = rangeMatch[3];
    const unit = normalizeMetricUnit(rangeMatch[4]);
    const label = cleanMetricLabel(rangeMatch[1]);
    collected.push({ index: rangeMatch.index, value: Number(numeric), numeric, unit, label });
    skipped.push([rangeMatch.index, rangeMatch.index + rangeMatch[0].length]);
  }
  const simpleRe = new RegExp(`(${METRIC_NUM_SOURCE})\\s*(${METRIC_UNIT_SOURCE})`, 'g');
  let match: RegExpExecArray | null;
  while ((match = simpleRe.exec(clean)) !== null) {
    const start = match.index;
    if (skipped.some(([from, to]) => start >= from && start < to)) continue;
    const numeric = match[1];
    const unit = normalizeMetricUnit(match[2]);
    const before = clean.slice(0, start).split(/[，,。；;：:！!？?\n]/).pop() || '';
    const after = clean.slice(start + match[0].length).split(/[，,。；;：:！!？?\n]/)[0] || '';
    let rawLabel = before.trim().length >= 2 ? before : after;
    rawLabel = rawLabel.replace(/[（(][^）)]*[）)]/g, '').trim();
    const label = cleanMetricLabel(rawLabel);
    collected.push({ index: start, value: Number(numeric), numeric, unit, label });
  }
  collected.sort((a, b) => a.index - b.index);
  const out: ExtractedMetric[] = [];
  const seen = new Set<string>();
  for (const item of collected) {
    const key = `${item.numeric}|${item.unit}|${item.label}`;
    if (seen.has(key)) continue;
    if (!Number.isFinite(item.value)) continue;
    seen.add(key);
    out.push({ value: item.value, numeric: item.numeric, unit: item.unit, label: item.label });
    if (out.length >= 4) break;
  }
  return out;
}

export interface ExtractedQuote {
  quote: string;
  support: string;
}

export function extractQuote(text: string): ExtractedQuote | null {
  let clean = normalizeMixedSpacing(String(text || '').replace(/\s+/g, ' ').trim());
  if (!clean) return null;
  const quoted = clean.match(/[“"「『]([^”"」』]{4,42})[”"」』]/);
  if (quoted && quoted[1].trim().length >= 4) {
    const quote = quoted[1].trim().replace(/[，,。；;！!？?]+$/u, '');
    const rest = clean.replace(quoted[0], '').replace(/[，,。；;！!？?\s]+/g, ' ').trim();
    return { quote, support: rest && rest !== quote ? clipText(rest, 28) : '' };
  }
  clean = clean.replace(/^(?:(?:记住|请记住|记住一句话|一句话|金句|核心观点|观点|说到底|归根结底)[：:，,\s]*)+/u, '').trim();
  const sentences = clean.split(/[。！？!?；;\n]+/).map((part) => part.trim()).filter(Boolean);
  if (!sentences.length) return null;
  const candidates = sentences.map((sentence, index) => {
    let value = sentence.replace(/^(?:(?:记住|请记住|记住一句话|一句话|金句|核心观点|观点|说到底|归根结底)[：:，,\s]*)+/u, '').trim();
    value = value.replace(/[，,。；;！!？?]+$/u, '');
    const length = [...value].length;
    let score = 0;
    if (length >= 6 && length <= 42) score += 2;
    if (length <= 24) score += 2;
    if (/(不是|而是|才是|本质|关键|真正|从来|永远|一定|必须|只是)/.test(value)) score += 3;
    if (/[，,]/.test(value)) score += 1;
    if (/(记住|然后|把|请你|我们|你可以)/.test(value) && index > 0) score -= 1;
    return { value, index, score };
  }).filter((item) => [...item.value].length >= 4);
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  const chosen = candidates[0];
  const quote = clipText(chosen.value, 42);
  const supportRaw = sentences.filter((_, index) => index !== chosen.index).join('，')
    .replace(/^(?:(?:记住|请记住|记住一句话|一句话|金句)[：:，,\s]*)+/u, '')
    .replace(/^(?:这句话|这一句)[，,、：:\s]*/u, '')
    .trim();
  return { quote, support: supportRaw && supportRaw !== quote ? clipText(supportRaw, 28) : '' };
}

export interface ExtractedMatrixItem {
  title: string;
  detail: string;
}

export function extractMatrix(text: string): ExtractedMatrixItem[] {
  let clean = normalizeMixedSpacing(String(text || '').trim());
  if (!clean) return [];
  const colon = clean.search(/[：:]/);
  if (colon >= 0) {
    const tail = clean.slice(colon + 1).trim();
    if (tail) clean = tail;
  }
  const clauses = clean
    .split(/[；;。！？!?\n]+/)
    .flatMap((part) => part.split(/[，,、]/))
    .map((part) => part.trim().replace(/^[，,。；;：:、\s]+|[，,。；;：:、\s]+$/g, ''))
    .filter((part) => [...part].length >= 3);
  if (clauses.length < 4) return [];
  const items = clauses.slice(0, 4).map((raw) => {
    const clause = raw
      .replace(/^(?:第[一二三四１-４1-4][象限类]?|[左右][上下]|[上下][左右]|[①②③④]|\d+[.、)])\s*[：:，,]?\s*/u, '')
      .trim();
    const paired = clause.match(/^(.{2,14}?)(?:是|代表|意味着|就是|等于|对应)(.+)$/u);
    let title = '';
    let detail = '';
    if (paired) {
      title = paired[1].trim();
      detail = paired[2].trim();
    } else if (/[：:]/.test(clause)) {
      const split = clause.split(/[：:]/);
      title = split[0].trim();
      detail = split.slice(1).join('：').trim();
    } else {
      const chars = [...clause];
      title = chars.slice(0, 6).join('');
      detail = chars.slice(6).join('');
    }
    if (!detail) detail = title;
    return { title: clipText(title, 10), detail: clipText(detail, 26) };
  });
  return items.length >= 4 ? items : [];
}


export const PPT_STORYBOARD_VERSION = 3;

const WIDE_SCALE_1080 = 0.8;

export const PPT_CANVAS_SCALES = {
  '9:16': { '720p': 2 / 3, '1080p': 1 },
  '16:9': { '720p': WIDE_SCALE_1080 * 2 / 3, '1080p': WIDE_SCALE_1080 },
  '1:1': { '720p': WIDE_SCALE_1080 * 2 / 3, '1080p': WIDE_SCALE_1080 },
} as const;

export const PPT_TOKENS = {
  version: PPT_STORYBOARD_VERSION,
  colors: {
    business: {
      background: '#14161A',
      glow: '#FF5A3C',
      glowAlpha: 0.06,
      cardTop: '#1E232B',
      cardBottom: '#181C22',
      cardBorder: '#FFFFFF1A',
      accent: '#FF5A3C',
      accentSoft: '#FF7A5C',
      accentGlow: '#FF5A3C59',
      text: '#F8F5EF',
      body: '#CBD5E1',
      muted: '#94A3B8',
      neutralCard: '#1A1E25',
      neutralBorder: '#FFFFFF1A',
      neutralTitle: '#E5E7EB',
      neutralBody: '#C9D0DA',
      neutralBadgeFill: '#242B35',
      neutralBadgeBorder: '#94A3B8',
      nowCardTop: '#241E1D',
      nowCardBottom: '#181C22',
      nowCardBorder: '#FF5A3C',
      nowTitle: '#FFFFFF',
      nowBody: '#F1F5F9',
      nowBadgeFill: '#FF5A3C',
      badgeTextOnAccent: '#14161A',
      vsFill: '#14161A',
      vsBorder: '#FF5A3C',
      vsText: '#FF5A3C',
      rail: '#FF5A3C',
      connector: '#FF5A3C',
      highlight: '#FF5A3C',
      shadow: '#00000059',
      tagNeutralFill: '#242B35',
      tagNeutralText: '#CBD5E1',
      glyph: '#3A2620',
    },
    sketch: {
      background: '#F6EFE0',
      glow: '#C2410C',
      glowAlpha: 0,
      cardTop: '#FFFDF4',
      cardBottom: '#FFFDF4',
      cardBorder: '#5C4A3A',
      accent: '#C2410C',
      accentSoft: '#9A3412',
      accentGlow: '#C2410C55',
      text: '#1C1917',
      body: '#292524',
      muted: '#57534E',
      neutralCard: '#F1EADB',
      neutralBorder: '#8A7A66',
      neutralTitle: '#1C1917',
      neutralBody: '#292524',
      neutralBadgeFill: '#F1EADB',
      neutralBadgeBorder: '#57534E',
      nowCardTop: '#FFF7ED',
      nowCardBottom: '#FFFDF4',
      nowCardBorder: '#C2410C',
      nowTitle: '#1C1917',
      nowBody: '#1C1917',
      nowBadgeFill: '#C2410C',
      badgeTextOnAccent: '#FFFDF4',
      vsFill: '#FFFDF4',
      vsBorder: '#C2410C',
      vsText: '#C2410C',
      rail: '#C2410C',
      connector: '#C2410C',
      highlight: '#C2410C',
      shadow: '#00000000',
      tagNeutralFill: '#F1EADB',
      tagNeutralText: '#57534E',
      glyph: '#E7D8BE',
    },
  },
  typography: {
    display: { fontSize: 66, lineHeight: 1.18, maxLines: 2 },
    eyebrow: { fontSize: 26, lineHeight: 1.3, letterSpacing: 0.04 },
    cardTitle: { fontSize: 42, lineHeight: 1.25, denseLineHeight: 1.2, maxLines: 2 },
    body: { fontSize: 33, lineHeight: 1.5, denseLineHeight: 1.35, extremeLineHeight: 1.3, compactLineHeight: 1.2, maxLines: 2, maxLinesExtreme: 3 },
    badge: { fontSize: 28, diameter: 50 },
    compareBadge: { fontSize: 28, diameter: 52 },
    tag: { fontSize: 26, lineHeight: 1.2, height: 32 },
    metric: { fontSize: 60, lineHeight: 1.0, unitFontSize: 32 },
    vs: { fontSize: 28, diameter: 64 },
    footer: { fontSize: 24, lineHeight: 1.15 },
  },
  spacing: {
    marginX: 56,
    contentBand: { y: 430, bottom: 1360, height: 930 },
    eyebrowTitleGap: 10,
    titleHighlightGap: 12,
    headerToBodyGap: 28,
    cardGap: 16,
    cardGapCompact5: 8,
    compact5HeaderGap: 14,
    compact5PaddingY: 16,
    compact5PaddingMin: 12,
    wrapGuard: 10,
    bulletGuard: 4,
    vsSidePad: 8,
    cardPaddingX: 30,
    cardPaddingY: 24,
    badgeGap: 14,
    compareBadgeGap: 12,
    tagGap: 10,
    titleDetailGap: 10,
    denseTitleDetailGap: 8,
    extremeTitleDetailGap: 6,
    compactTitleDetailGap: 4,
    titlePointsGap: 10,
    pointGap: 10,
    footerGap: 8,
    highlightWidth: 300,
    highlightHeight: 6,
    vsGap: 40,
    railWidth: 6,
    bulletInset: 24,
    bulletDiameter: 10,
    metricWidth: 180,
    metricGap: 24,
    titleMaxWidth: 800,
  },
  sizing: {
    compareMinH: 240,
    compareMaxH: 360,
    stepsMinBlockH: 512,
    stepsMinCardH: 176,
    stepsCardMinH: 144,
    stepsCardMaxH: 168,
    compact5CardMinH: 142,
    compact5CardMaxH: 150,
    compact5HeaderMinH: 140,
    compact5HeaderMaxH: 155,
    denseCardPaddingMin: 12,
    extremeCardPaddingMin: 8,
    extremeDetailMinFont: 22,
    extremeHardCardPaddingMin: 5,
    extremeHardDetailMinFont: 16,
    fiveStepCompactTitleFont: 40,
    fiveStepCompactDetailFont: 30,
    fiveStepCompactMinDetailFont: 26,
    fiveStepCompactPaddingX: 15,
    fiveStepCompactBadgeGap: 10,
    fiveStepCompactPaddingMin: 6,
    minCardHeight: 12,
    maxPointLines: 2,
    titleMaxLines: 2,
  },
  contentRatio: { steps: 0.75, compare: 0.7 },
  templates: {
    metrics: { valueFontSize: 88, unitFontSize: 38, labelFontSize: 33, radius: 20, padX: 26, padY: 24, gap: 18, barW: 56, barH: 6 },
    quote: { baseFontSize: 84, maxLines: 3, radius: 24, padX: 40, padY: 30, glyphFontSize: 132, barW: 120, barH: 6, maxQuoteChars: 42 },
    matrix: { radius: 20, padX: 26, padY: 22, gap: 18, barW: 48, barH: 5 },
  },
  radius: { card: 18, highlight: 3, badge: 25, compareBadge: 26, vs: 32, pill: 16, rail: 3 },
  shadow: { blur: 32, offsetY: 12, alpha: 0.35 },
  glow: { blur: 20, alpha: 0.2 },
  motion: {
    headerWipe: 0.4,
    headerIn: 0.4,
    cardIn: 0.45,
    elementIn: 0.35,
    connectorIn: 0.35,
    detailIn: 0.25,
    footerIn: 0.3,
    basicHeaderIn: 0.3,
    basicCardIn: 0.35,
    basicDetailIn: 0.25,
    basicElementIn: 0.3,
    groupStagger: 0.2,
    groupStaggerCompact: 0.15,
    stepsMaxEntrance: 7,
    compareMaxEntrance: 5,
    entranceSafety: 0.05,
    holdMin: 1.2,
    holdMargin: 0.1,
    minGroupSpacing: 0.35,
    minGroupGap: 0.2,
    compareMinGroupGap: 0.55,
    compareMaxStart: 3.6,
    groupBaseStart: 0.4,
    compareMaxAStart: 2.0,
    compareMinABGap: 0.25,
    scheduleGap: 0.15,
    footerStartOffset: 0.2,
    activeFade: 0.2,
    activeFadeSec: 0.2,
    newTemplateMaxEntrance: 6,
    quoteMaxEntrance: 5,
  },
} as const;

export function pptCanvasScale(ratio: Ratio | string, resolution: '720p' | '1080p' = '1080p'): number {
  const key = ratio === '16:9' ? '16:9' : ratio === '1:1' ? '1:1' : '9:16';
  const table = PPT_CANVAS_SCALES[key];
  return table[resolution] ?? table['1080p'];
}

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const scaled = (value: number, scale: number, min = 1) => Math.max(min, Math.round(value * scale));
const lineBox = (fontSize: number, lineHeight: number, lines = 1) => Math.ceil(fontSize * lineHeight * Math.max(1, lines));
const round3 = (value: number) => Math.round(value * 1000) / 1000;

function stripComparePrefix(value: string): string {
  let text = String(value || '').trim();
  for (let index = 0; index < 4; index++) {
    const next = text
      .replace(/^(以前是|以前|过去是|过去|现在是|现在|有人靠?|多数人|一边是|一边|前者|后者|不是|而是|但|然而|而|不过)[，,、\s]*/, '')
      .trim();
    if (next === text) break;
    text = next;
  }
  return text.replace(/[。！？!?；;，,]+$/g, '').trim();
}

function topicThemeFrom(topic: string): string {
  const clean = normalizeMixedSpacing(String(topic || '').replace(/\s+/g, ' ').trim());
  if (!clean) return '';
  const parts = clean.split(/[：:]/);
  if (parts.length > 1) {
    const tail = parts.slice(1).join('：').trim();
    if (tail.length >= 2 && tail.length <= 18) return tail;
  }
  return '';
}

export function deriveStepsPageTitle(
  shot: Shot,
  steps: ExtractedStep[],
  context?: { topic?: string; title?: string },
): string {
  const count = Math.max(1, Math.min(5, steps.length || 2));
  const firstTitle = String(steps[0]?.title || '').trim();
  const firstDetail = String(steps[0]?.detail || '').trim();
  const source = String(shot?.text || '').trim();
  const marker = source.search(/第[一二三四五六七八九十\d]+步|首先|然后|接着|最后/);
  let theme = '';
  if (marker > 0) {
    theme = source
      .slice(0, marker)
      .replace(/^[，,。！？!?；;：:、\s]+/g, '')
      .replace(/[，,。！？!?；;：:、\s]+$/g, '')
      .trim();
    if (theme.length > 18) theme = truncateSmart(theme, 18);
    if (theme.length < 2) theme = '';
  }
  const topicTheme = topicThemeFrom(context?.topic || context?.title || '');
  if (!theme) {
    const afterLabel = source.replace(STEP_LEADING_LABEL, '').trim();
    if (afterLabel && afterLabel !== source) {
      const colon = afterLabel.split(/[：:]/)[0].trim();
      if (colon.length >= 2 && colon.length <= 18) theme = normalizeMixedSpacing(colon);
    }
    if (!theme) theme = topicTheme;
    if (!theme && !/第[一二三四五六七八九十\d]+步/.test(afterLabel)) {
      const verb = afterLabel.match(/^(?:把|将)?(.{2,}?)(?:拆成|拆解成|拆为|做成|分成|分为|变成|改成|转成|整理成|归纳为|写成)/);
      if (verb) {
        const candidate = normalizeMixedSpacing(verb[1].trim());
        if (candidate.length >= 2) theme = candidate.length <= 18 ? candidate : truncateSmart(candidate, 18);
      }
    }
  }
  const candidates = [theme, topicTheme, `${count} 步流程`, `${count} 步方法`, `${count} 步拆解`, `${count} 步执行清单`];
  for (const candidate of candidates) {
    const value = normalizeMixedSpacing(String(candidate || '').trim());
    if (!value) continue;
    if (value === firstTitle || value === firstDetail) continue;
    return value;
  }
  return `${count} 步流程`;
}

export function deriveComparePageTitle(cards: ExtractedCompareCard[]): string {
  const rawA = String(cards[0]?.title || '').trim();
  const rawB = String(cards[1]?.title || '').trim();
  const shorten = (value: string, fallback: string) => {
    const cleaned = stripComparePrefix(value) || value || fallback;
    const chars = [...cleaned];
    return chars.length > 8 ? `${chars.slice(0, 7).join('')}…` : cleaned;
  };
  const a = shorten(rawA, '方案 A');
  const b = shorten(rawB, '方案 B');
  if (a === b) return '以前 vs 现在';
  let candidate = `${a} vs ${b}`;
  if (candidate === rawA || candidate === rawB) candidate = `对比：${a} → ${b}`;
  return candidate;
}

export function derivePptMetric(
  template: PptTemplateId,
  counts: { steps?: number; compare?: number; count?: number } = {},
): { value: number; unit: string; text: string } {
  if (template === 'ppt-steps') {
    const value = Math.max(1, Math.min(5, Math.floor(counts.steps || 2)));
    return { value, unit: '步', text: `${value} 步` };
  }
  if (template === 'ppt-quote') {
    const value = Math.max(1, Math.min(9, Math.floor(counts.count || 1)));
    return { value, unit: '句', text: `${value} 句` };
  }
  if (template === 'ppt-metrics') {
    const value = Math.max(2, Math.min(4, Math.floor(counts.count || 2)));
    return { value, unit: '项', text: `${value} 项` };
  }
  if (template === 'ppt-matrix') {
    const value = Math.max(2, Math.min(4, Math.floor(counts.count || 4)));
    return { value, unit: '项', text: `${value} 项` };
  }
  const value = Math.max(1, Math.min(2, Math.floor(counts.compare || 2)));
  return { value, unit: '组', text: `${value} 组` };
}

interface Palette {
  bg: string;
  glow: string;
  glowAlpha: number;
  cardTop: string;
  cardBottom: string;
  cardBorder: string;
  accent: string;
  accentSoft: string;
  accentGlow: string;
  text: string;
  body: string;
  muted: string;
  neutralCard: string;
  neutralBorder: string;
  neutralTitle: string;
  neutralBody: string;
  neutralBadgeFill: string;
  neutralBadgeBorder: string;
  nowCardTop: string;
  nowCardBottom: string;
  nowCardBorder: string;
  nowTitle: string;
  nowBody: string;
  nowBadgeFill: string;
  badgeText: string;
  vsFill: string;
  vsBorder: string;
  vsText: string;
  rail: string;
  connector: string;
  highlight: string;
  shadow: string;
  tagNeutralFill: string;
  tagNeutralText: string;
  glyph: string;
}

function paletteFor(motionStyle: 'business' | 'sketch'): Palette {
  const source = motionStyle === 'sketch' ? PPT_TOKENS.colors.sketch : PPT_TOKENS.colors.business;
  return {
    bg: source.background,
    glow: source.glow,
    glowAlpha: source.glowAlpha,
    cardTop: source.cardTop,
    cardBottom: source.cardBottom,
    cardBorder: source.cardBorder,
    accent: source.accent,
    accentSoft: source.accentSoft,
    accentGlow: source.accentGlow,
    text: source.text,
    body: source.body,
    muted: source.muted,
    neutralCard: source.neutralCard,
    neutralBorder: source.neutralBorder,
    neutralTitle: source.neutralTitle,
    neutralBody: source.neutralBody,
    neutralBadgeFill: source.neutralBadgeFill,
    neutralBadgeBorder: source.neutralBadgeBorder,
    nowCardTop: source.nowCardTop,
    nowCardBottom: source.nowCardBottom,
    nowCardBorder: source.nowCardBorder,
    nowTitle: source.nowTitle,
    nowBody: source.nowBody,
    nowBadgeFill: source.nowBadgeFill,
    badgeText: source.badgeTextOnAccent,
    vsFill: source.vsFill,
    vsBorder: source.vsBorder,
    vsText: source.vsText,
    rail: source.rail,
    connector: source.connector,
    highlight: source.highlight,
    shadow: source.shadow,
    tagNeutralFill: source.tagNeutralFill,
    tagNeutralText: source.tagNeutralText,
    glyph: source.glyph,
  };
}

interface ElementSpec {
  id: string;
  kind: MotionElementBase['kind'];
  x: number;
  y: number;
  w: number;
  h: number;
  animation: ElementAnimation;
  style?: MotionElementBase['style'];
  text?: string;
  textLines?: string[];
  value?: number;
  unit?: string;
  emphasis?: ElementAnimation;
  emphasisAt?: number;
  emphasisDuration?: number;
  group: number;
  segment?: number;
  key?: boolean;
  layer: number;
  activeFrom?: number;
  activeTo?: number;
  at?: number;
  duration?: number;
  hold?: number;
}

interface PptFrame {
  canvasWidth: number;
  canvasHeight: number;
  contentLeft: number;
  contentRight: number;
  contentW: number;
  bandTop: number;
  pipX: number;
  pipBottom: number;
  safeTop: number;
  bodyTop: number;
  bodyBottom: number;
  footerY: number;
  subtitleTop: number;
  scale: number;
  resolution: '720p' | '1080p';
  ratio: Ratio;
  palette: Palette;
  business: boolean;
  rich: boolean;
  fonts: {
    display: number;
    eyebrow: number;
    cardTitle: number;
    body: number;
    badge: number;
    compareBadge: number;
    tag: number;
    metric: number;
    vs: number;
    footer: number;
  };
  gaps: {
    eyebrowTitle: number;
    titleHighlight: number;
    headerToBody: number;
    cardGap: number;
    cardGapCompact5: number;
    compact5HeaderGap: number;
    compact5PaddingY: number;
    compact5PaddingMin: number;
    cardPaddingX: number;
    cardPaddingY: number;
    badgeGap: number;
    compareBadgeGap: number;
    tagGap: number;
    titleDetail: number;
    titlePoints: number;
    point: number;
    footerGap: number;
    vsGap: number;
    bulletInset: number;
    metricGap: number;
  };
  sizes: {
    highlightW: number;
    highlightH: number;
    metricW: number;
    metricH: number;
    cardRadius: number;
    badgeSize: number;
    compareBadgeSize: number;
    tagH: number;
    vsSize: number;
  };
}

function makeFrame(project: Project, resolution: '720p' | '1080p', motionStyle: 'business' | 'sketch', rich: boolean): PptFrame {
  const ratio = (project.ratio || '9:16') as Ratio;
  const scale = pptCanvasScale(ratio, resolution);
  const area = safeArea(ratio, resolution);
  const width = area.canvas.width;
  const height = area.canvas.height;
  const margin = Math.max(scaled(PPT_TOKENS.spacing.marginX, scale), area.margin);
  const contentLeft = margin;
  const contentRight = width - margin;
  const contentW = contentRight - contentLeft;
  const safeTop = Math.max(area.title.bottom, area.pip.bottom) + area.gap;
  // The 430px content band sits above the title safe area; on 9:16 the header
  // width stops before the PiP box and the right metric is placed below PiP.
  const bandTop = ratio === '9:16'
    ? Math.max(scaled(PPT_TOKENS.spacing.contentBand.y, scale), area.title.bottom)
    : area.title.bottom;
  const subtitleTop = area.subtitle.y;
  const footerFont = scaled(PPT_TOKENS.typography.footer.fontSize, scale);
  const footerH = lineBox(footerFont, PPT_TOKENS.typography.footer.lineHeight, 1);
  const footerY = subtitleTop - footerH;
  const footerGap = scaled(PPT_TOKENS.spacing.footerGap, scale);
  const bodyBottom = footerY - footerGap;
  const fonts = {
    display: scaled(PPT_TOKENS.typography.display.fontSize, scale),
    eyebrow: scaled(PPT_TOKENS.typography.eyebrow.fontSize, scale),
    cardTitle: scaled(PPT_TOKENS.typography.cardTitle.fontSize, scale),
    body: scaled(PPT_TOKENS.typography.body.fontSize, scale),
    badge: scaled(PPT_TOKENS.typography.badge.fontSize, scale),
    compareBadge: scaled(PPT_TOKENS.typography.compareBadge.fontSize, scale),
    tag: scaled(PPT_TOKENS.typography.tag.fontSize, scale),
    metric: scaled(PPT_TOKENS.typography.metric.fontSize, scale),
    vs: scaled(PPT_TOKENS.typography.vs.fontSize, scale),
    footer: footerFont,
  };
  const metricW = scaled(PPT_TOKENS.spacing.metricWidth, scale);
  const metricH = Math.ceil(fonts.metric * 1.2);
  return {
    canvasWidth: width,
    canvasHeight: height,
    contentLeft,
    contentRight,
    contentW,
    bandTop,
    pipX: area.pip.x,
    pipBottom: area.pip.bottom,
    safeTop,
    bodyTop: bandTop,
    bodyBottom,
    footerY,
    subtitleTop,
    scale,
    resolution,
    ratio,
    palette: paletteFor(motionStyle),
    business: motionStyle === 'business',
    rich,
    fonts,
    gaps: {
      eyebrowTitle: scaled(PPT_TOKENS.spacing.eyebrowTitleGap, scale),
      titleHighlight: scaled(PPT_TOKENS.spacing.titleHighlightGap, scale),
      headerToBody: scaled(PPT_TOKENS.spacing.headerToBodyGap, scale),
      cardGap: scaled(PPT_TOKENS.spacing.cardGap, scale),
      cardGapCompact5: scaled(PPT_TOKENS.spacing.cardGapCompact5, scale),
      compact5HeaderGap: scaled(PPT_TOKENS.spacing.compact5HeaderGap, scale),
      compact5PaddingY: scaled(PPT_TOKENS.spacing.compact5PaddingY, scale),
      compact5PaddingMin: scaled(PPT_TOKENS.spacing.compact5PaddingMin, scale),
      cardPaddingX: scaled(PPT_TOKENS.spacing.cardPaddingX, scale),
      cardPaddingY: scaled(PPT_TOKENS.spacing.cardPaddingY, scale),
      badgeGap: scaled(PPT_TOKENS.spacing.badgeGap, scale),
      compareBadgeGap: scaled(PPT_TOKENS.spacing.compareBadgeGap, scale),
      tagGap: scaled(PPT_TOKENS.spacing.tagGap, scale),
      titleDetail: scaled(PPT_TOKENS.spacing.titleDetailGap, scale),
      titlePoints: scaled(PPT_TOKENS.spacing.titlePointsGap, scale),
      point: scaled(PPT_TOKENS.spacing.pointGap, scale),
      footerGap,
      vsGap: scaled(PPT_TOKENS.spacing.vsGap, scale),
      bulletInset: scaled(PPT_TOKENS.spacing.bulletInset, scale),
      metricGap: scaled(PPT_TOKENS.spacing.metricGap, scale),
    },
    sizes: {
      highlightW: scaled(PPT_TOKENS.spacing.highlightWidth, scale),
      highlightH: scaled(PPT_TOKENS.spacing.highlightHeight, scale, 2),
      metricW,
      metricH,
      cardRadius: scaled(PPT_TOKENS.radius.card, scale),
      badgeSize: scaled(PPT_TOKENS.typography.badge.diameter, scale),
      compareBadgeSize: scaled(PPT_TOKENS.typography.compareBadge.diameter, scale),
      tagH: scaled(PPT_TOKENS.typography.tag.height, scale),
      vsSize: scaled(PPT_TOKENS.typography.vs.diameter, scale),
    },
  };
}

const TITLE_UNIT_SOURCE = '秒钟?|分钟|小时|个月|月|天|周|年|次|条|个|步(?:流程|方法|步骤|拆解)?|章|节|期|点|倍|元|块|万|千|百|%|％|岁|位|件|套|页|款|种|类|份|张|场|轮|级|字';
const TITLE_NUMBER_SOURCE = '\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百千万]+';
const TITLE_QUANTIFIER_ATOM = new RegExp(`^(?:\\d+(?:\\.\\d+)?(?:\\s*(?:${TITLE_UNIT_SOURCE}))?|[零〇一二两三四五六七八九十百千万]+\\s*(?:${TITLE_UNIT_SOURCE}))`);
const TITLE_PROTECTED_WORDS = [
  '短视频', '数字人', '完整流程', '路线图', '小红书', '自动化', '生产线', '封面设计', '标题公式', '数据分析',
  '口播', '主播', '视频', '成片', '手绘', '文案', '选题', '脚本', '流程', '步骤', '公式', '标题', '封面',
  '模板', '指南', '完整', '实战', '入门', '接单', '零基础', '笔记', '矩阵', '数据', '分析', '搭建', '生产',
  '个人', '制作', '拍摄', '发布', '复盘', '运营', '账号', '粉丝', '转化', '变现', '内容', '拆解', '方法',
  '清单', '案例', '痛点', '金句', '行动', '补充', '排期', '产线', '手工', '现在', '以前',
].sort((a, b) => b.length - a.length);

function titleWordEndAt(ranges: { index: number; end: number; wordLike: boolean }[], index: number): number | null {
  for (const range of ranges) {
    if (index >= range.index && index < range.end) {
      if (!range.wordLike) return null;
      return range.end;
    }
    if (range.index > index) break;
  }
  return null;
}

const DETAIL_PROTECTED_WORDS = [
  '开头钩子', '结尾行动', '真实案例', '具体人群', '表现好的', '关键帧', '可执行', '完播率',
  '读者', '痛点', '留存', '评论', '案例', '人群', '口播', '字幕', '画面', '配音',
  '表现', '结构', '模板', '流程', '脚本', '选题', '复盘', '每个',
].sort((a, b) => b.length - a.length);

function tokenizePptTitle(text: string, protectedWords: string[] = TITLE_PROTECTED_WORDS): string[] {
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
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    if (/^\s/.test(rest)) {
      tokens.push(' ');
      index += 1;
      while (index < source.length && /\s/.test(source[index])) index += 1;
      continue;
    }
    const quantifier = rest.match(TITLE_QUANTIFIER_ATOM);
    if (quantifier && quantifier[0].length > 0) {
      tokens.push(quantifier[0]);
      index += quantifier[0].length;
      continue;
    }
    const ascii = rest.match(/^[A-Za-z][A-Za-z0-9]*(?:[-_.][A-Za-z0-9]+)*/);
    if (ascii) {
      tokens.push(ascii[0]);
      index += ascii[0].length;
      continue;
    }
    const protectedWord = protectedWords.find((word) => rest.startsWith(word));
    if (protectedWord) {
      tokens.push(protectedWord);
      index += protectedWord.length;
      continue;
    }
    let end = titleWordEndAt(ranges, index) || index + 1;
    if (end > index + 1) {
      for (let probe = index + 1; probe < end; probe += 1) {
        const tail = source.slice(probe);
        if (/^\d/.test(tail) || protectedWords.some((word) => tail.startsWith(word))) {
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

/**
 * T-60: balanced, phrase-aware PPT page title wrapping (shared by ppt-steps and
 * ppt-compare-cards). Keeps numeric+unit phrases intact, prefers breaks at
 * spaces/punctuation, and never leaves a single-character orphan last line.
 */
export function wrapPptTitleLines(
  text: string,
  width: number,
  fontSize: number,
  lineHeightPx = Math.ceil(fontSize * PPT_TOKENS.typography.display.lineHeight),
  maxLines = PPT_TOKENS.typography.display.maxLines,
): string[] {
  const clean = normalizeMixedSpacing(String(text || '').replace(/\s+/g, ' ').trim());
  if (!clean) return [];
  const maxWidth = Math.max(8, width - PPT_TOKENS.spacing.wrapGuard);
  const unit = Math.max(8, Number(fontSize) || 8);
  if (measureTextWidth(clean, unit) <= maxWidth) return [clean];
  const maxLineCount = Math.max(1, Math.min(Math.floor(Number(maxLines) || 2), PPT_TOKENS.typography.display.maxLines));
  const tokens = tokenizePptTitle(clean);
  if (!tokens.length) return [clean];
  const size = tokens.length;
  const limitEm = maxWidth / unit;
  const segment = (from: number, to: number) => {
    let start = from;
    let end = to;
    while (start < end && /^\s+$/.test(tokens[start])) start += 1;
    while (end > start && /^\s+$/.test(tokens[end - 1])) end -= 1;
    if (start >= end) return null;
    let lineText = '';
    for (let index = start; index < end; index += 1) lineText += tokens[index];
    const lineWidth = measureTextWidth(lineText, unit);
    if (lineWidth > maxWidth + 0.01) return null;
    return { start, end, text: lineText, width: lineWidth, chars: [...lineText.replace(/\s+/g, '')].length };
  };
  const ORPHAN_PENALTY = 10000;
  const BAD_START_PENALTY = 1000;
  for (let lineCount = 1; lineCount <= maxLineCount; lineCount += 1) {
    const dp: number[][] = Array.from({ length: lineCount + 1 }, () => Array(size + 1).fill(Number.POSITIVE_INFINITY));
    const prev: number[][] = Array.from({ length: lineCount + 1 }, () => Array(size + 1).fill(-1));
    dp[0][0] = 0;
    for (let line = 1; line <= lineCount; line += 1) {
      for (let end = 1; end <= size; end += 1) {
        for (let start = line - 1; start < end; start += 1) {
          if (!Number.isFinite(dp[line - 1][start])) continue;
          const info = segment(start, end);
          if (!info) continue;
          const widthEm = info.width / unit;
          let cost = (limitEm - widthEm) ** 2;
          if (line === lineCount && lineCount > 1 && info.chars <= 1) cost += ORPHAN_PENALTY;
          if (line > 1 && /^(?:的|了|地|得|和|与|及|或)/.test(info.text)) cost += BAD_START_PENALTY;
          if (lineCount > 1 && end < size && !/[\s，。；：、,.;:]$/.test(tokens[end - 1])) cost += 0.15;
          if (end < size && /^\s+$/.test(tokens[end])) cost -= 25;
          const total = dp[line - 1][start] + cost;
          if (total < dp[line][end]) {
            dp[line][end] = total;
            prev[line][end] = start;
          }
        }
      }
    }
    if (!Number.isFinite(dp[lineCount][size])) continue;
    const lines: string[] = [];
    let end = size;
    let valid = true;
    for (let line = lineCount; line >= 1; line -= 1) {
      const start = prev[line][end];
      if (start < 0) {
        valid = false;
        break;
      }
      const info = segment(start, end);
      if (!info) {
        valid = false;
        break;
      }
      lines.unshift(info.text);
      end = start;
    }
    if (!valid) continue;
    const last = lines[lines.length - 1] || '';
    if (lineCount > 1 && [...last.replace(/\s+/g, '')].length <= 1) continue;
    return lines;
  }
  return wrapPptText(clean, width, unit, lineHeightPx, maxLines);
}

function wrapPptText(text: string, width: number, fontSize: number, lineHeightPx: number, maxLines: number): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const wrapped = wrapElementText(clean, {
    width: Math.max(8, width - PPT_TOKENS.spacing.wrapGuard),
    height: lineHeightPx * Math.max(1, maxLines),
    fontSize,
    lineHeight: lineHeightPx,
    maxLines,
  });
  return wrapped.filter((line) => line.length > 0);
}

const DETAIL_BAD_START = /^[，。！？、；：,.!?;:…）」』】》”’]/;
const DETAIL_PAUSE_END = /[\s，。；：、,.;:!?！？]$/;
const DETAIL_SOFT_START = /^(?:的|了|地|得|和|与|及|或)/;

/**
 * T-56 v3.1: up to two-line balanced body text for PPT step details.
 * Prefers breaking at punctuation/phrase boundaries, never starts the second
 * line with closing punctuation and avoids single-character orphans. Only
 * text that cannot fit within two lines falls back to greedy ellipsis.
 */
export function wrapPptDetailLines(
  text: string,
  width: number,
  fontSize: number,
  lineHeightPx = Math.ceil(fontSize * PPT_TOKENS.typography.body.lineHeight),
  maxLines = 2,
): string[] {
  const clean = normalizeMixedSpacing(String(text || '').replace(/\s+/g, ' ').trim());
  if (!clean) return [];
  const maxWidth = Math.max(8, width - PPT_TOKENS.spacing.wrapGuard);
  const unit = Math.max(8, Number(fontSize) || 8);
  if (measureTextWidth(clean, unit) <= maxWidth) return [clean];
  const lineCap = Math.max(1, Math.min(Number(maxLines) || 2, PPT_TOKENS.typography.body.maxLinesExtreme));
  if (lineCap < 2) return wrapPptText(clean, width, unit, lineHeightPx, lineCap);
  const tokens = tokenizePptTitle(clean, DETAIL_PROTECTED_WORDS);
  if (!tokens.length) return wrapPptText(clean, width, unit, lineHeightPx, lineCap);
  const size = tokens.length;
  const limitEm = maxWidth / unit;
  const segment = (from: number, to: number) => {
    let start = from;
    let end = to;
    while (start < end && /^\s+$/.test(tokens[start])) start += 1;
    while (end > start && /^\s+$/.test(tokens[end - 1])) end -= 1;
    if (start >= end) return null;
    let lineText = '';
    for (let index = start; index < end; index += 1) lineText += tokens[index];
    const lineWidth = measureTextWidth(lineText, unit);
    if (lineWidth > maxWidth + 0.01) return null;
    return { start, end, text: lineText, width: lineWidth, chars: [...lineText.replace(/\s+/g, '')].length };
  };
  const ORPHAN_PENALTY = 10000;
  const BAD_START_PENALTY = 100000;
  const SOFT_START_PENALTY = 2000;
  for (let lineCount = 2; lineCount <= lineCap; lineCount += 1) {
    const dp: number[][] = Array.from({ length: lineCount + 1 }, () => Array(size + 1).fill(Number.POSITIVE_INFINITY));
    const prev: number[][] = Array.from({ length: lineCount + 1 }, () => Array(size + 1).fill(-1));
    dp[0][0] = 0;
    for (let line = 1; line <= lineCount; line += 1) {
      for (let end = 1; end <= size; end += 1) {
        for (let start = line - 1; start < end; start += 1) {
          if (!Number.isFinite(dp[line - 1][start])) continue;
          const info = segment(start, end);
          if (!info) continue;
          const widthEm = info.width / unit;
          let cost = (limitEm - widthEm) ** 2;
          if (line === lineCount && lineCount > 1 && info.chars <= 1) cost += ORPHAN_PENALTY;
          if (line > 1 && DETAIL_BAD_START.test(info.text)) cost += BAD_START_PENALTY;
          if (line > 1 && DETAIL_SOFT_START.test(info.text)) cost += SOFT_START_PENALTY;
          if (end < size) {
            if (DETAIL_PAUSE_END.test(tokens[end - 1])) cost -= 1.5;
            else cost += 1.5;
          }
          const total = dp[line - 1][start] + cost;
          if (total < dp[line][end]) {
            dp[line][end] = total;
            prev[line][end] = start;
          }
        }
      }
    }
    if (!Number.isFinite(dp[lineCount][size])) continue;
    const lines: string[] = [];
    let end = size;
    let valid = true;
    for (let line = lineCount; line >= 1; line -= 1) {
      const start = prev[line][end];
      if (start < 0) {
        valid = false;
        break;
      }
      const info = segment(start, end);
      if (!info) {
        valid = false;
        break;
      }
      lines.unshift(info.text);
      end = start;
    }
    if (!valid) continue;
    const last = lines[lines.length - 1] || '';
    if (lineCount > 1 && [...last.replace(/\s+/g, '')].length <= 1) continue;
    return lines;
  }
  return wrapPptText(clean, width, unit, lineHeightPx, lineCap);
}

function stepDetailBox(frame: PptFrame, cardX: number, cardW: number, textX: number, textW: number): { x: number; w: number } {
  if (frame.ratio === '9:16') return { x: textX, w: textW };
  const padX = frame.gaps.cardPaddingX;
  return { x: cardX + padX, w: Math.max(20, cardW - padX * 2) };
}

function stepDetailFontSize(frame: PptFrame): number {
  if (frame.ratio === '16:9') return frame.resolution === '720p' ? 16 : 24;
  return frame.fonts.body;
}

function headerElementSpecs(
  frame: PptFrame,
  input: {
    eyebrowText: string;
    titleText: string;
    template: PptTemplateId;
    metric: { value: number; unit: string; text: string };
    includeHighlight: boolean;
    includeKicker?: boolean;
    headerGap?: number;
  },
): { elements: ElementSpec[]; headerBottom: number; bodyTop: number; titleLines: string[] } {
  const { palette, fonts, gaps, sizes, scale, rich, business } = frame;
  let headerTextWBase = Math.min(
    scaled(PPT_TOKENS.spacing.titleMaxWidth, scale),
    Math.max(scaled(120, scale), frame.contentW - sizes.metricW - gaps.metricGap),
  );
  if (frame.ratio !== '9:16') {
    const pipCap = frame.pipX - frame.contentLeft - sizes.metricW - gaps.metricGap - 1;
    headerTextWBase = Math.min(headerTextWBase, Math.max(scaled(80, scale), pipCap));
  }
  const headerTextW = frame.ratio === '9:16' && frame.bandTop < frame.safeTop
    ? Math.min(headerTextWBase, Math.max(scaled(80, scale), frame.pipX - frame.contentLeft - 1))
    : headerTextWBase;
  const kickerW = input.includeKicker ? Math.max(4, scaled(6, scale)) : 0;
  const kickerGap = input.includeKicker ? scaled(12, scale) : 0;
  const eyebrowX = frame.contentLeft + kickerW + kickerGap;
  const eyebrowW = Math.max(scaled(60, scale), headerTextW - kickerW - kickerGap);
  const eyebrowLinesRaw = wrapPptText(input.eyebrowText, eyebrowW, fonts.eyebrow, fonts.eyebrow * PPT_TOKENS.typography.eyebrow.lineHeight, 1);
  const eyebrowLines = eyebrowLinesRaw.length ? eyebrowLinesRaw : [input.eyebrowText];
  const eyebrowH = lineBox(fonts.eyebrow, PPT_TOKENS.typography.eyebrow.lineHeight, eyebrowLines.length);
  const titleY = frame.bandTop + eyebrowH + gaps.eyebrowTitle;
  const titleLinesRaw = wrapPptTitleLines(input.titleText, headerTextW, fonts.display, fonts.display * PPT_TOKENS.typography.display.lineHeight, 2);
  const titleLines = titleLinesRaw.length ? titleLinesRaw : [input.titleText];
  const titleH = lineBox(fonts.display, PPT_TOKENS.typography.display.lineHeight, titleLines.length);
  const headerVisualH = eyebrowH + gaps.eyebrowTitle + titleH;
  const centeredMetricY = frame.bandTop + Math.max(0, Math.floor((headerVisualH - sizes.metricH) / 2));
  const metricY = frame.ratio === '9:16' ? Math.max(centeredMetricY, frame.pipBottom + 1) : centeredMetricY;
  const metricX = frame.ratio === '9:16'
    ? frame.contentRight - sizes.metricW
    : Math.min(frame.contentRight - sizes.metricW, frame.contentLeft + headerTextW + gaps.metricGap);
  const elements: ElementSpec[] = [];
  const headerAnimText = frame.rich ? (business ? 'wipe' : 'typewriter') : 'fade';
  if (input.includeKicker) {
    const kickerH = Math.max(10, scaled(24, scale));
    elements.push({
      id: 'eyebrow-bar',
      kind: 'shape',
      x: frame.contentLeft,
      y: frame.bandTop + Math.max(0, Math.round((eyebrowH - kickerH) / 2)),
      w: kickerW,
      h: kickerH,
      animation: frame.rich ? (business ? 'wipe' : 'fade') : 'fade',
      style: { fill: palette.accent, radius: Math.max(2, Math.round(kickerW / 2)) },
      group: 0,
      layer: 9,
    });
  }
  elements.push({
    id: 'eyebrow',
    kind: 'text',
    x: eyebrowX,
    y: frame.bandTop,
    w: eyebrowW,
    h: eyebrowH,
    animation: headerAnimText,
    style: {
      fontSize: fonts.eyebrow,
      lineHeight: PPT_TOKENS.typography.eyebrow.lineHeight,
      color: palette.accent,
      align: 'left',
      bold: true,
    },
    text: eyebrowLines.join(' '),
    textLines: eyebrowLines,
    group: 0,
    layer: 10,
  });
  elements.push({
    id: 'title',
    kind: 'text',
    x: frame.contentLeft,
    y: titleY,
    w: headerTextW,
    h: titleH,
    animation: headerAnimText,
    style: {
      fontSize: fonts.display,
      lineHeight: PPT_TOKENS.typography.display.lineHeight,
      color: palette.text,
      align: 'left',
      bold: true,
      accent: palette.accent,
    },
    text: titleLines.join(' '),
    textLines: titleLines,
    group: 0,
    key: true,
    layer: 11,
  });
  let headerBottom = titleY + titleH;
  if (input.includeHighlight) {
    const highlightY = titleY + titleH + gaps.titleHighlight;
    elements.push({
      id: 'highlight',
      kind: 'shape',
      x: frame.contentLeft,
      y: highlightY,
      w: sizes.highlightW,
      h: sizes.highlightH,
      animation: frame.rich ? 'highlight' : 'fade',
      style: { fill: palette.highlight, accent: palette.accent, radius: Math.round(sizes.highlightH / 2) },
      group: 0,
      layer: 12,
    });
    headerBottom = highlightY + sizes.highlightH;
  }
  elements.push({
    id: 'metric',
    kind: 'metric',
    x: metricX,
    y: metricY,
    w: sizes.metricW,
    h: sizes.metricH,
    animation: frame.rich ? 'count-up' : 'fade',
    style: {
      fontSize: fonts.metric,
      unitFontSize: scaled(PPT_TOKENS.typography.metric.unitFontSize, scale),
      color: palette.accent,
      align: 'center',
      bold: true,
    },
    value: input.metric.value,
    unit: input.metric.unit,
    text: input.metric.text,
    group: 0,
    key: false,
    layer: 13,
  });
  const resolvedHeaderGap = input.headerGap ?? gaps.headerToBody;
  return { elements, headerBottom, bodyTop: Math.max(headerBottom + resolvedHeaderGap, frame.pipBottom + 1), titleLines };
}

function footerTextFor(project: Project, shot: Shot): string {
  return `${project.title || '分镜脚本'} · ${shot.purpose || '要点'}`;
}

function quoteAttributionSource(project: Project, shot: Shot): string {
  return `${project.title || '分镜脚本'}${shot.purpose ? ` · ${shot.purpose}` : ''}`;
}

function pushFooterIfDistinct(
  elements: ElementSpec[],
  frame: PptFrame,
  project: Project,
  shot: Shot,
  titleText: string,
  extraDuplicates: string[] = [],
): void {
  const footerText = footerTextFor(project, shot);
  const duplicates = [String(titleText || '').trim(), ...extraDuplicates.map((item) => String(item || '').trim())].filter(Boolean);
  if (duplicates.includes(footerText)) return;
  elements.push(footerSpec(frame, project, shot));
}

function footerSpec(frame: PptFrame, project: Project, shot: Shot): ElementSpec {
  const linesRaw = wrapPptText(
    footerTextFor(project, shot),
    frame.contentW,
    frame.fonts.footer,
    frame.fonts.footer * PPT_TOKENS.typography.footer.lineHeight,
    1,
  );
  const lines = linesRaw.length ? linesRaw : ['分镜脚本'];
  const h = lineBox(frame.fonts.footer, PPT_TOKENS.typography.footer.lineHeight, 1);
  return {
    id: 'footer',
    kind: 'text',
    x: frame.contentLeft,
    y: frame.footerY,
    w: frame.contentW,
    h,
    animation: 'fade',
    style: {
      fontSize: frame.fonts.footer,
      lineHeight: PPT_TOKENS.typography.footer.lineHeight,
      color: frame.palette.muted,
      align: 'left',
    },
    text: lines.join(' '),
    textLines: lines,
    group: 50,
    layer: 90,
  };
}

interface StepMeasureOptions {
  detailW?: number;
  detailFont?: number;
  titleLineHeight?: number;
  detailLineHeight?: number;
  detailGap?: number;
}

interface MeasuredStep {
  titleLines: string[];
  detailLines: string[];
  titleH: number;
  detailH: number;
  rowH: number;
  contentH: number;
  titleLineHeight: number;
  detailLineHeight: number;
  detailFontSize: number;
  detailGap: number;
}

function measureStep(
  step: ExtractedStep,
  textW: number,
  frame: PptFrame,
  titleBudget: number,
  detailBudget: number,
  opts: StepMeasureOptions = {},
): MeasuredStep {
  const titleLineHeight = opts.titleLineHeight ?? PPT_TOKENS.typography.cardTitle.lineHeight;
  const detailLineHeight = opts.detailLineHeight ?? PPT_TOKENS.typography.body.lineHeight;
  const detailFontSize = opts.detailFont ?? frame.fonts.body;
  const detailW = Math.max(20, opts.detailW ?? textW);
  const detailGap = opts.detailGap ?? frame.gaps.titleDetail;
  const titleLinesRaw = wrapPptTitleLines(
    step.title || step.detail || '—',
    textW,
    frame.fonts.cardTitle,
    frame.fonts.cardTitle * titleLineHeight,
    titleBudget,
  );
  const titleLines = titleLinesRaw.length ? titleLinesRaw : [step.title || '—'];
  const detailText = String(step.detail || '').trim();
  const hasDetail = !step.detailHidden && detailText.length > 0 && detailText !== String(step.title || '').trim();
  const detailLinesRaw = hasDetail
    ? wrapPptDetailLines(detailText, detailW, detailFontSize, detailFontSize * detailLineHeight, detailBudget)
    : [];
  const detailLines = hasDetail ? (detailLinesRaw.length ? detailLinesRaw : [detailText]) : [];
  const titleH = lineBox(frame.fonts.cardTitle, titleLineHeight, titleLines.length);
  const detailH = detailLines.length ? lineBox(detailFontSize, detailLineHeight, detailLines.length) : 0;
  const rowH = Math.max(frame.sizes.badgeSize, titleH);
  const contentH = rowH + (detailH > 0 ? detailGap : 0) + detailH;
  return {
    titleLines,
    detailLines,
    titleH,
    detailH,
    rowH,
    contentH,
    titleLineHeight,
    detailLineHeight,
    detailFontSize,
    detailGap,
  };
}

function measureAllSteps(
  steps: ExtractedStep[],
  textW: number,
  frame: PptFrame,
  titleBudget: number,
  detailBudget: number,
  opts: StepMeasureOptions = {},
): { items: MeasuredStep[]; maxContentH: number; maxNatural: number; minMaxByRatio: number } {
  const items = steps.map((step) => measureStep(step, textW, frame, titleBudget, detailBudget, opts));
  const maxContentH = Math.max(...items.map((item) => item.contentH));
  const maxNatural = maxContentH + frame.gaps.cardPaddingY * 2;
  // Title-only cards (duplicate detail hidden) intentionally carry little
  // content; bound the card height using cards that actually show a detail.
  const ratioItems = items.filter((item) => item.detailLines.length > 0);
  const pool = ratioItems.length ? ratioItems : items;
  const minMaxByRatio = Math.min(...pool.map((item) => item.contentH / PPT_TOKENS.contentRatio.steps + frame.gaps.cardPaddingY * 2));
  return { items, maxContentH, maxNatural, minMaxByRatio };
}

function pushStepCard(
  elements: ElementSpec[],
  input: {
    index: number;
    cardX: number;
    cardY: number;
    cardW: number;
    cardH: number;
    frame: PptFrame;
    measured: MeasuredStep;
    group: number;
    layerStart: number;
    connector?: { x: number; y: number; w: number; h: number };
  },
): { cardSpec: ElementSpec; railSpec: ElementSpec } {
  const { index, cardX, cardY, cardW, cardH, frame, measured, group, layerStart } = input;
  const { palette, fonts, gaps, sizes, scale, rich, business } = frame;
  const padX = gaps.cardPaddingX;
  const padTop = Math.max(4, Math.floor((cardH - measured.contentH) / 2));
  const badgeSize = sizes.badgeSize;
  const badgeX = cardX + padX;
  const firstTitleLineH = lineBox(fonts.cardTitle, PPT_TOKENS.typography.cardTitle.lineHeight, 1);
  const badgeY = cardY + padTop + Math.max(0, Math.round((Math.min(firstTitleLineH, measured.titleH) - badgeSize) / 2));
  const textX = cardX + padX + badgeSize + gaps.badgeGap;
  const textW = Math.max(20, cardX + cardW - padX - textX);
  const detailBox = stepDetailBox(frame, cardX, cardW, textX, textW);
  const titleY = cardY + padTop;
  const detailY = titleY + measured.titleH + measured.detailGap;
  const radius = sizes.cardRadius;

  const cardSpec: ElementSpec = {
    id: `card-${index}`,
    kind: 'shape',
    x: cardX,
    y: cardY,
    w: cardW,
    h: cardH,
    animation: rich ? (business ? 'slide-up' : 'scale-in') : 'fade',
    style: {
      fill: palette.cardTop,
      ...(palette.cardTop !== palette.cardBottom ? { fillEnd: palette.cardBottom } : {}),
      accent: palette.accent,
      radius,
      border: palette.cardBorder,
      borderWidth: business ? 1 : 2,
      ...(business
        ? {
          shadow: true,
          shadowColor: palette.shadow,
          shadowBlur: scaled(PPT_TOKENS.shadow.blur, scale),
          shadowOffsetY: scaled(PPT_TOKENS.shadow.offsetY, scale),
        }
        : {}),
      activeBorder: palette.accent,
      activeBorderWidth: Math.max(1, scaled(2, scale)),
    },
    group,
    layer: layerStart,
  };
  elements.push(cardSpec);
  const railW = Math.max(2, scaled(PPT_TOKENS.spacing.railWidth, scale));
  const railSpec: ElementSpec = {
    id: `step-rail-${index}`,
    kind: 'shape',
    x: cardX + scaled(4, scale),
    y: cardY + radius,
    w: railW,
    h: Math.max(4, cardH - radius * 2),
    animation: rich ? (business ? 'wipe' : 'fade') : 'fade',
    style: { fill: palette.rail, ...(business ? { fillEnd: palette.accentSoft } : {}), accent: palette.accent, radius: Math.max(1, Math.round(railW / 2)) },
    group,
    layer: layerStart + 1,
  };
  elements.push(railSpec);
  elements.push({
    id: `badge-${index}`,
    kind: 'badge',
    x: badgeX,
    y: badgeY,
    w: badgeSize,
    h: badgeSize,
    animation: rich ? (business ? 'scale-in' : 'stamp') : 'fade',
    style: {
      fill: palette.accent,
      color: palette.badgeText,
      fontSize: fonts.badge,
    },
    text: String(index),
    group,
    layer: layerStart + 2,
  });
  elements.push({
    id: `step-title-${index}`,
    kind: 'text',
    x: textX,
    y: titleY,
    w: textW,
    h: measured.titleH,
    animation: rich ? (business ? 'slide-up' : 'typewriter') : 'fade',
    style: {
      fontSize: fonts.cardTitle,
      lineHeight: measured.titleLineHeight,
      color: palette.text,
      align: 'left',
      bold: true,
      accent: palette.accent,
    },
    text: measured.titleLines.join(' '),
    textLines: measured.titleLines,
    group,
    key: index === 1,
    layer: layerStart + 3,
    emphasis: rich ? (business ? 'underline' : 'pulse') : undefined,
  });
  if (measured.detailLines.length > 0) {
    elements.push({
      id: `step-detail-${index}`,
      kind: 'text',
      x: detailBox.x,
      y: detailY,
      w: detailBox.w,
      h: measured.detailH,
      animation: 'fade',
      style: {
        fontSize: measured.detailFontSize,
        lineHeight: measured.detailLineHeight,
        color: palette.body,
        align: 'left',
      },
      text: measured.detailLines.join(' '),
      textLines: measured.detailLines,
      group,
      layer: layerStart + 4,
    });
  }
  if (input.connector) {
    elements.push({
      id: `arrow-${index}`,
      kind: 'arrow',
      x: input.connector.x,
      y: input.connector.y,
      w: input.connector.w,
      h: input.connector.h,
      animation: rich ? (business ? 'path-draw' : 'arrow-draw') : 'fade',
      style: { color: palette.connector, accent: palette.accent },
      group,
      layer: layerStart + 5,
    });
  }
  return { cardSpec, railSpec };
}

function hasTruncatedStepDetail(steps: ExtractedStep[], items: MeasuredStep[]): boolean {
  return items.some((item, index) => {
    if (!item.detailLines.length) return false;
    const original = String(steps[index]?.detail || '').replace(/\s+/g, '');
    const joined = item.detailLines.join('').replace(/\s+/g, '');
    return joined !== original || item.detailLines.some((line) => line.endsWith('…'));
  });
}

function pickStepDetailFont(
  steps: ExtractedStep[],
  textW: number,
  frame: PptFrame,
  titleBudget: number,
  detailBudget: number,
  baseOpts: StepMeasureOptions,
  startFont: number,
  minFont: number,
): number {
  const floor = Math.min(startFont, minFont);
  for (let fontSize = startFont; fontSize >= floor; fontSize -= 1) {
    const measured = measureAllSteps(steps, textW, frame, titleBudget, detailBudget, { ...baseOpts, detailFont: fontSize });
    if (!hasTruncatedStepDetail(steps, measured.items)) return fontSize;
  }
  return floor;
}

function buildExtremeVerticalSteps(
  steps: ExtractedStep[],
  frame: PptFrame,
  elements: ElementSpec[],
  input: {
    bodyTop: number;
    avail: number;
    gap: number;
    count: number;
    titleBudget: number;
    cardX: number;
    cardW: number;
    padX: number;
    badgeSize: number;
    textW: number;
  },
): { cardShapes: ElementSpec[]; railSpecs: ElementSpec[]; cardGroups: number[] } | null {
  const { bodyTop, avail, gap, count, titleBudget, cardX, cardW, padX, badgeSize, textW } = input;
  const totalSpace = avail - gap * (count - 1);
  if (totalSpace <= 0) return null;
  // v3.2: when the v3.1 dense 2-line pass does not fit, keep the detail
  // readable (up to 3 balanced lines, ellipsis only beyond 3) by tightening
  // line height/gap/padding first, then shrinking the detail font stepwise.
  const profiles = [
    {
      lineHeight: PPT_TOKENS.typography.body.extremeLineHeight,
      detailGap: scaled(PPT_TOKENS.spacing.extremeTitleDetailGap, frame.scale),
      padMin: scaled(PPT_TOKENS.sizing.extremeCardPaddingMin, frame.scale),
      minFont: scaled(PPT_TOKENS.sizing.extremeDetailMinFont, frame.scale),
    },
    {
      lineHeight: PPT_TOKENS.typography.body.compactLineHeight,
      detailGap: scaled(PPT_TOKENS.spacing.compactTitleDetailGap, frame.scale),
      padMin: scaled(PPT_TOKENS.sizing.extremeHardCardPaddingMin, frame.scale),
      minFont: scaled(PPT_TOKENS.sizing.extremeHardDetailMinFont, frame.scale),
    },
  ];
  const detailBudget = PPT_TOKENS.typography.body.maxLinesExtreme;
  for (const profile of profiles) {
    const minFont = Math.min(frame.fonts.body, Math.max(12, profile.minFont));
    for (let fontSize = frame.fonts.body; fontSize >= minFont; fontSize -= 1) {
      const opts: StepMeasureOptions = {
        detailW: textW,
        detailFont: fontSize,
        titleLineHeight: PPT_TOKENS.typography.cardTitle.denseLineHeight,
        detailLineHeight: profile.lineHeight,
        detailGap: profile.detailGap,
      };
      const measured = measureAllSteps(steps, textW, frame, titleBudget, detailBudget, opts);
      const contentSum = measured.items.reduce((sum, item) => sum + item.contentH, 0);
      if (contentSum + 2 * profile.padMin * count > totalSpace + 0.5) continue;
      const pad = Math.max(profile.padMin, Math.min(
        frame.gaps.compact5PaddingY,
        Math.floor((totalSpace - contentSum) / (2 * count)),
      ));
      const heights = measured.items.map((item) => item.contentH + pad * 2);
      const used = heights.reduce((sum, height) => sum + height, 0) + gap * (count - 1);
      const leftover = Math.max(0, Math.floor(avail - used));
      if (leftover > 0) {
        const add = Math.floor(leftover / count);
        if (add > 0) for (let index = 0; index < count; index += 1) heights[index] += add;
      }
      const cardShapes: ElementSpec[] = [];
      const railSpecs: ElementSpec[] = [];
      const cardGroups: number[] = [];
      const arrowW = Math.max(4, scaled(8, frame.scale));
      const arrowH = Math.max(6, gap - 2);
      let cursor = bodyTop;
      for (let index = 0; index < count; index += 1) {
        const cardH = heights[index];
        const cardY = cursor;
        const connector = index < count - 1
          ? {
            x: frame.contentLeft + padX + Math.round(badgeSize / 2) - Math.round(arrowW / 2),
            y: cardY + cardH + Math.max(1, Math.round((gap - arrowH) / 2)),
            w: arrowW,
            h: arrowH,
          }
          : undefined;
        const pushed = pushStepCard(elements, {
          index: index + 1,
          cardX,
          cardY,
          cardW,
          cardH,
          frame,
          measured: measured.items[index],
          group: index + 1,
          layerStart: 20 + index * 10,
          connector,
        });
        cardShapes.push(pushed.cardSpec);
        railSpecs.push(pushed.railSpec);
        cardGroups.push(index + 1);
        cursor = cardY + cardH + gap;
      }
      return { cardShapes, railSpecs, cardGroups };
    }
  }
  return null;
}

function fitStepBudgets(
  steps: ExtractedStep[],
  textW: number,
  frame: PptFrame,
  maxCellH: number,
  initialTitle: number,
  initialDetail: number,
  minCardH = 0,
  baseOpts: StepMeasureOptions = {},
): { budgets: { title: number; detail: number }; items: MeasuredStep[]; cardH: number } | null {
  const denseOpts: StepMeasureOptions = {
    ...baseOpts,
    titleLineHeight: baseOpts.titleLineHeight ?? PPT_TOKENS.typography.cardTitle.denseLineHeight,
    detailLineHeight: baseOpts.detailLineHeight ?? PPT_TOKENS.typography.body.denseLineHeight,
    detailGap: baseOpts.detailGap ?? scaled(PPT_TOKENS.spacing.denseTitleDetailGap, frame.scale),
  };
  const denseMinPad = scaled(PPT_TOKENS.sizing.denseCardPaddingMin, frame.scale);
  let titleBudget = initialTitle;
  let detailBudget = initialDetail;
  for (let iteration = 0; iteration < 5; iteration++) {
    const measured = measureAllSteps(steps, textW, frame, titleBudget, detailBudget, baseOpts);
    if (measured.maxNatural <= maxCellH + 0.5) {
      const naturalCardH = Math.ceil(measured.maxNatural);
      const safeCap = Math.floor(measured.minMaxByRatio);
      const finalH = Math.min(maxCellH, Math.max(naturalCardH, Math.min(minCardH, safeCap)));
      return { budgets: { title: titleBudget, detail: detailBudget }, items: measured.items, cardH: Math.max(naturalCardH, finalH) };
    }
    if (detailBudget > 1) {
      const dense = measureAllSteps(steps, textW, frame, titleBudget, detailBudget, denseOpts);
      if (dense.maxContentH + 2 * denseMinPad <= maxCellH + 0.5) {
        const naturalCardH = Math.ceil(dense.maxContentH + 2 * denseMinPad);
        const safeCap = Math.floor(dense.minMaxByRatio);
        const finalH = Math.min(maxCellH, Math.max(naturalCardH, Math.min(minCardH, safeCap)));
        return {
          budgets: { title: titleBudget, detail: detailBudget },
          items: dense.items,
          cardH: Math.max(Math.ceil(dense.maxContentH), finalH),
        };
      }
      detailBudget = 1;
      continue;
    }
    if (titleBudget > 1) {
      titleBudget = 1;
      continue;
    }
    if (measured.maxContentH <= maxCellH - 4) {
      const guard = PPT_TOKENS.spacing.wrapGuard;
      const cardH = Math.max(Math.ceil(measured.maxContentH + 8), Math.min(maxCellH, Math.floor(measured.minMaxByRatio) - guard));
      return { budgets: { title: titleBudget, detail: detailBudget }, items: measured.items, cardH: Math.min(maxCellH, cardH) };
    }
    return null;
  }
  return null;
}

function buildStepsBody(
  steps: ExtractedStep[],
  frame: PptFrame,
  elements: ElementSpec[],
  headerBottom: number,
  bodyTop: number,
): { cardShapes: ElementSpec[]; railSpecs: ElementSpec[]; cardGroups: number[] } | null {
  const count = steps.length;
  const avail = frame.bodyBottom - bodyTop;
  if (count < 2 || count > 5 || avail <= 0) return null;
  const cardShapes: ElementSpec[] = [];
  const railSpecs: ElementSpec[] = [];
  const cardGroups: number[] = [];

  if (frame.ratio === '9:16') {
    const gap = count === 5 ? frame.gaps.cardGapCompact5 : frame.gaps.cardGap;
    const cardW = frame.contentW;
    const badgeSize = frame.sizes.badgeSize;
    const padX = frame.gaps.cardPaddingX;
    const badgeGap = frame.gaps.badgeGap;
    const textW = Math.max(20, cardW - padX * 2 - badgeSize - badgeGap);
    const maxAvailCardH = Math.floor((avail - gap * (count - 1)) / count);
    if (maxAvailCardH < PPT_TOKENS.sizing.minCardHeight) return null;
    const titleBudget = count <= 3 ? 2 : 1;
    const baseOpts: StepMeasureOptions = { detailW: textW };
    const denseOpts: StepMeasureOptions = {
      detailW: textW,
      titleLineHeight: PPT_TOKENS.typography.cardTitle.denseLineHeight,
      detailLineHeight: PPT_TOKENS.typography.body.denseLineHeight,
      detailGap: scaled(PPT_TOKENS.spacing.denseTitleDetailGap, frame.scale),
    };
    const denseMinPad = scaled(PPT_TOKENS.sizing.denseCardPaddingMin, frame.scale);
    const normalMeasured = measureAllSteps(steps, textW, frame, titleBudget, 2, baseOpts);
    const normalPad = count === 5 ? frame.gaps.compact5PaddingMin : denseMinPad;
    const normalFits = normalMeasured.maxContentH + 2 * normalPad <= maxAvailCardH + 0.5;
    if (!normalFits) {
      // v3.1 dense mode: keep two-line details by tightening line height and
      // letting cards take their own content height within the content band.
      const denseMeasured = measureAllSteps(steps, textW, frame, titleBudget, 2, denseOpts);
      const totalSpace = avail - gap * (count - 1);
      const contentSum = denseMeasured.items.reduce((sum, item) => sum + item.contentH, 0);
      if (contentSum + 2 * denseMinPad * count <= totalSpace + 0.5) {
        const pad = Math.max(denseMinPad, Math.min(
          frame.gaps.compact5PaddingY,
          Math.floor((totalSpace - contentSum) / (2 * count)),
        ));
        const heights = denseMeasured.items.map((item) => item.contentH + pad * 2);
        const used = heights.reduce((sum, height) => sum + height, 0) + gap * (count - 1);
        const leftover = Math.max(0, Math.floor(avail - used));
        if (leftover > 0) {
          const add = Math.floor(leftover / count);
          if (add > 0) for (let index = 0; index < count; index++) heights[index] += add;
        }
        let cursor = bodyTop;
        for (let index = 0; index < count; index++) {
          const cardH = heights[index];
          const cardY = cursor;
          const arrowW = Math.max(4, scaled(8, frame.scale));
          const arrowH = Math.max(6, gap - 2);
          const connector = index < count - 1
            ? {
              x: frame.contentLeft + padX + Math.round(badgeSize / 2) - Math.round(arrowW / 2),
              y: cardY + cardH + Math.max(1, Math.round((gap - arrowH) / 2)),
              w: arrowW,
              h: arrowH,
            }
            : undefined;
          const pushed = pushStepCard(elements, {
            index: index + 1,
            cardX: frame.contentLeft,
            cardY,
            cardW,
            cardH,
            frame,
            measured: denseMeasured.items[index],
            group: index + 1,
            layerStart: 20 + index * 10,
            connector,
          });
          cardShapes.push(pushed.cardSpec);
          railSpecs.push(pushed.railSpec);
          cardGroups.push(index + 1);
          cursor = cardY + cardH + gap;
        }
        return { cardShapes, railSpecs, cardGroups };
      }
      if (count >= 4) {
        const extreme = buildExtremeVerticalSteps(steps, frame, elements, {
          bodyTop,
          avail,
          gap,
          count,
          titleBudget,
          cardX: frame.contentLeft,
          cardW,
          padX,
          badgeSize,
          textW,
        });
        if (extreme) return extreme;
      }
    }
    if (count === 5) {
      const compactMin = scaled(PPT_TOKENS.sizing.compact5CardMinH, frame.scale);
      const compactMax = scaled(PPT_TOKENS.sizing.compact5CardMaxH, frame.scale);
      const cardH = Math.min(compactMax, Math.max(maxAvailCardH, compactMin));
      if (cardH > maxAvailCardH + 0.5) return null;
      const measured = measureAllSteps(steps, textW, frame, 1, 1, baseOpts);
      const padMin = frame.gaps.compact5PaddingMin;
      const pad = Math.max(padMin, Math.floor((cardH - measured.maxContentH) / 2));
      if (measured.maxContentH + 2 * pad > cardH) return null;
      for (let index = 0; index < count; index++) {
        const cardY = bodyTop + index * (cardH + gap);
        const arrowW = Math.max(4, scaled(8, frame.scale));
        const arrowH = Math.max(6, gap - 2);
        const connector = index < count - 1
          ? {
            x: frame.contentLeft + padX + Math.round(badgeSize / 2) - Math.round(arrowW / 2),
            y: cardY + cardH + Math.max(1, Math.round((gap - arrowH) / 2)),
            w: arrowW,
            h: arrowH,
          }
          : undefined;
        const pushed = pushStepCard(elements, {
          index: index + 1,
          cardX: frame.contentLeft,
          cardY,
          cardW,
          cardH,
          frame,
          measured: measured.items[index],
          group: index + 1,
          layerStart: 20 + index * 10,
          connector,
        });
        cardShapes.push(pushed.cardSpec);
        railSpecs.push(pushed.railSpec);
        cardGroups.push(index + 1);
      }
      return { cardShapes, railSpecs, cardGroups };
    }
    let cardH = maxAvailCardH;
    let budgets = { title: titleBudget, detail: 2 };
    let measured = measureAllSteps(steps, textW, frame, budgets.title, budgets.detail, baseOpts);
    for (let iteration = 0; iteration < 5; iteration++) {
      if (count <= 3) {
        const headerBlockH = headerBottom - frame.bandTop;
        const headerGap = frame.gaps.headerToBody;
        const minHForBlock = Math.ceil((PPT_TOKENS.sizing.stepsMinBlockH * frame.scale - headerBlockH - headerGap - gap * (count - 1)) / count);
        const desired = Math.max(measured.maxNatural, scaled(PPT_TOKENS.sizing.stepsMinCardH, frame.scale), minHForBlock);
        const safeCap = Math.floor(measured.minMaxByRatio);
        cardH = Math.min(maxAvailCardH, safeCap, desired);
      } else {
        cardH = maxAvailCardH;
      }
      if (cardH < PPT_TOKENS.sizing.minCardHeight) return null;
      const canFit = measured.maxContentH + 8 <= cardH;
      if (measured.maxNatural <= cardH + 0.5) break;
      if (!canFit) {
        if (budgets.detail > 1) budgets = { ...budgets, detail: 1 };
        else if (budgets.title > 1) budgets = { ...budgets, title: 1 };
        else return null;
        measured = measureAllSteps(steps, textW, frame, budgets.title, budgets.detail, baseOpts);
        continue;
      }
      // shrink padding instead of lines when content itself fits inside the cell
      if (count <= 3) {
        const headerBlockH = headerBottom - frame.bandTop;
        const headerGap = frame.gaps.headerToBody;
        const minHForBlock = Math.ceil((PPT_TOKENS.sizing.stepsMinBlockH * frame.scale - headerBlockH - headerGap - gap * (count - 1)) / count);
        const desired = Math.max(measured.maxContentH + 8, scaled(PPT_TOKENS.sizing.stepsMinCardH, frame.scale), minHForBlock);
        const safeCap = Math.floor(measured.minMaxByRatio);
        const natural = Math.max(measured.maxNatural, Math.min(desired, safeCap));
        if (natural <= maxAvailCardH + 0.5) {
          cardH = natural;
          break;
        }
      }
      break;
    }
    measured = measureAllSteps(steps, textW, frame, budgets.title, budgets.detail, baseOpts);
    if (measured.maxContentH > cardH - 4) {
      budgets = { title: 1, detail: 1 };
      measured = measureAllSteps(steps, textW, frame, budgets.title, budgets.detail, baseOpts);
      if (measured.maxContentH > cardH - 4) return null;
    }
    for (let index = 0; index < count; index++) {
      const cardY = bodyTop + index * (cardH + gap);
      const connector = index < count - 1
        ? (() => {
          const arrowW = Math.max(4, scaled(8, frame.scale));
          const arrowH = Math.max(6, gap - 2);
          return {
            x: frame.contentLeft + padX + Math.round(badgeSize / 2) - Math.round(arrowW / 2),
            y: cardY + cardH + Math.max(1, Math.round((gap - arrowH) / 2)),
            w: arrowW,
            h: arrowH,
          };
        })()
        : undefined;
      const group = index + 1;
      const layerStart = 20 + index * 10;
      const pushed = pushStepCard(elements, {
        index: index + 1,
        cardX: frame.contentLeft,
        cardY,
        cardW,
        cardH,
        frame,
        measured: measured.items[index],
        group,
        layerStart,
        connector,
      });
      cardShapes.push(pushed.cardSpec);
      railSpecs.push(pushed.railSpec);
      cardGroups.push(group);
    }
    return { cardShapes, railSpecs, cardGroups };
  }

  if (frame.ratio === '16:9') {
    const gap = frame.gaps.cardGap;
    const cardW = Math.floor((frame.contentW - gap * (count - 1)) / count);
    const badgeSize = frame.sizes.badgeSize;
    const padX = frame.gaps.cardPaddingX;
    const textW = Math.max(20, cardW - padX * 2 - badgeSize - frame.gaps.badgeGap);
    const baseOpts: StepMeasureOptions = {
      detailW: Math.max(20, cardW - padX * 2),
      detailFont: stepDetailFontSize(frame),
    };
    let detailBudget = 2;
    if (count === 5) {
      // v3.2: let 5-step wide headers/details use up to 3 balanced lines and
      // shrink the detail font only when the widest card still overflows 3 lines.
      detailBudget = PPT_TOKENS.typography.body.maxLinesExtreme;
      const startFont = baseOpts.detailFont || frame.fonts.body;
      const minFont = Math.min(startFont, Math.max(16, scaled(PPT_TOKENS.sizing.fiveStepCompactMinDetailFont, frame.scale)));
      baseOpts.detailFont = pickStepDetailFont(steps, textW, frame, 2, detailBudget, baseOpts, startFont, minFont);
    }
    const fitted = fitStepBudgets(steps, textW, frame, avail, 2, detailBudget, 0, baseOpts);
    if (!fitted) return null;
    const cardH = fitted.cardH;
    for (let index = 0; index < count; index++) {
      const group = index + 1;
      const layerStart = 20 + index * 10;
      const pushed = pushStepCard(elements, {
        index: index + 1,
        cardX: frame.contentLeft + index * (cardW + gap),
        cardY: bodyTop,
        cardW,
        cardH,
        frame,
        measured: fitted.items[index],
        group,
        layerStart,
      });
      cardShapes.push(pushed.cardSpec);
      railSpecs.push(pushed.railSpec);
      cardGroups.push(group);
    }
    return { cardShapes, railSpecs, cardGroups };
  }

  if (count === 5) {
    // v3.2: 5-step 1:1 stays a compact 3x2 grid; tighter horizontal padding,
    // 2-line title budget and up to 3 balanced detail lines show the fixture
    // details in full without pushing cards into the footer/subtitle band.
    const cols5 = 3;
    const rows5 = 2;
    const gap5 = frame.gaps.cardGap;
    const cardW5 = Math.floor((frame.contentW - gap5 * (cols5 - 1)) / cols5);
    const maxCellH5 = Math.floor((avail - gap5 * (rows5 - 1)) / rows5);
    if (maxCellH5 >= PPT_TOKENS.sizing.minCardHeight) {
      const compactFrame: PptFrame = {
        ...frame,
        fonts: { ...frame.fonts, cardTitle: scaled(PPT_TOKENS.sizing.fiveStepCompactTitleFont, frame.scale) },
        gaps: {
          ...frame.gaps,
          cardPaddingX: scaled(PPT_TOKENS.sizing.fiveStepCompactPaddingX, frame.scale),
          badgeGap: scaled(PPT_TOKENS.sizing.fiveStepCompactBadgeGap, frame.scale),
        },
      };
      const padX5 = compactFrame.gaps.cardPaddingX;
      const badgeSize5 = compactFrame.sizes.badgeSize;
      const textW5 = Math.max(20, cardW5 - padX5 * 2 - badgeSize5 - compactFrame.gaps.badgeGap);
      const detailW5 = Math.max(20, cardW5 - padX5 * 2);
      const startFont5 = scaled(PPT_TOKENS.sizing.fiveStepCompactDetailFont, frame.scale);
      const minFont5 = Math.min(startFont5, Math.max(16, scaled(PPT_TOKENS.sizing.fiveStepCompactMinDetailFont, frame.scale)));
      const compactOpts: StepMeasureOptions = {
        detailW: detailW5,
        titleLineHeight: PPT_TOKENS.typography.cardTitle.denseLineHeight,
        detailLineHeight: PPT_TOKENS.typography.body.compactLineHeight,
        detailGap: scaled(PPT_TOKENS.spacing.compactTitleDetailGap, frame.scale),
      };
      const detailBudget5 = PPT_TOKENS.typography.body.maxLinesExtreme;
      compactOpts.detailFont = pickStepDetailFont(steps, textW5, compactFrame, 2, detailBudget5, compactOpts, startFont5, minFont5);
      const measured5 = measureAllSteps(steps, textW5, compactFrame, 2, detailBudget5, compactOpts);
      const padMin5 = scaled(PPT_TOKENS.sizing.fiveStepCompactPaddingMin, frame.scale);
      if (measured5.maxContentH + 2 * padMin5 <= maxCellH5 + 0.5) {
        const cardShapes5: ElementSpec[] = [];
        const railSpecs5: ElementSpec[] = [];
        const cardGroups5: number[] = [];
        for (let index = 0; index < count; index += 1) {
          const row = Math.floor(index / cols5);
          const col = index % cols5;
          const group = index + 1;
          const pushed = pushStepCard(elements, {
            index: index + 1,
            cardX: frame.contentLeft + col * (cardW5 + gap5),
            cardY: bodyTop + row * (maxCellH5 + gap5),
            cardW: cardW5,
            cardH: maxCellH5,
            frame: compactFrame,
            measured: measured5.items[index],
            group,
            layerStart: 20 + index * 10,
          });
          cardShapes5.push(pushed.cardSpec);
          railSpecs5.push(pushed.railSpec);
          cardGroups5.push(group);
        }
        return { cardShapes: cardShapes5, railSpecs: railSpecs5, cardGroups: cardGroups5 };
      }
    }
  }

  // 1:1: single column for 2 steps, 2-column grid for 3-4 steps, 3-column for 5 steps.
  const cols = count === 2 ? 1 : count === 5 ? 3 : 2;
  const rows = Math.ceil(count / cols);
  const gap = frame.gaps.cardGap;
  const cardW = cols === 1 ? frame.contentW : Math.floor((frame.contentW - gap * (cols - 1)) / cols);
  const maxCellH = Math.floor((avail - gap * (rows - 1)) / rows);
  if (maxCellH < PPT_TOKENS.sizing.minCardHeight) return null;
  const badgeSize = frame.sizes.badgeSize;
  const padX = frame.gaps.cardPaddingX;
  const textW = Math.max(20, cardW - padX * 2 - badgeSize - frame.gaps.badgeGap);
  const baseOpts: StepMeasureOptions = {
    detailW: Math.max(20, cardW - padX * 2),
    detailFont: stepDetailFontSize(frame),
  };
  const fitted = fitStepBudgets(steps, textW, frame, maxCellH, 1, 2, 0, baseOpts);
  if (!fitted) return null;
  const cardH = fitted.cardH;
  for (let index = 0; index < count; index++) {
    const row = Math.floor(index / cols);
    const col = index % cols;
    const group = index + 1;
    const layerStart = 20 + index * 10;
    const pushed = pushStepCard(elements, {
      index: index + 1,
      cardX: frame.contentLeft + col * (cardW + gap),
      cardY: bodyTop + row * (cardH + gap),
      cardW,
      cardH,
      frame,
      measured: fitted.items[index],
      group,
      layerStart,
    });
    cardShapes.push(pushed.cardSpec);
    railSpecs.push(pushed.railSpec);
    cardGroups.push(group);
  }
  return { cardShapes, railSpecs, cardGroups };
}

interface MeasuredCompare {
  titleLines: string[];
  pointLines: string[][];
  pointHeights: number[];
  titleH: number;
  rowH: number;
  contentH: number;
}

function measureCompareCard(card: ExtractedCompareCard, pointTextW: number, titleW: number, frame: PptFrame, maxPointLines: number[]): MeasuredCompare {
  const titleLinesRaw = wrapPptText(
    card.title || '—',
    titleW,
    frame.fonts.cardTitle,
    frame.fonts.cardTitle * PPT_TOKENS.typography.cardTitle.lineHeight,
    1,
  );
  const titleLines = titleLinesRaw.length ? titleLinesRaw : [card.title || '—'];
  const titleH = lineBox(frame.fonts.cardTitle, PPT_TOKENS.typography.cardTitle.lineHeight, titleLines.length);
  const rowH = Math.max(frame.sizes.compareBadgeSize, frame.sizes.tagH, titleH);
  const pointLines: string[][] = [];
  const pointHeights: number[] = [];
  const points = card.points.length ? card.points : [card.title || '—'];
  for (let index = 0; index < points.length; index++) {
    const budget = Math.max(1, maxPointLines[index] ?? 2);
    const wrapped = wrapPptText(
      points[index],
      pointTextW - frame.gaps.bulletInset,
      frame.fonts.body,
      frame.fonts.body * PPT_TOKENS.typography.body.lineHeight,
      budget,
    );
    const lines = wrapped.length ? wrapped : [points[index]];
    pointLines.push(lines);
    pointHeights.push(lineBox(frame.fonts.body, PPT_TOKENS.typography.body.lineHeight, lines.length));
  }
  const pointsBlockH = pointHeights.reduce((sum, h) => sum + h, 0) + Math.max(0, points.length - 1) * frame.gaps.point;
  const contentH = rowH + frame.gaps.titlePoints + pointsBlockH;
  return { titleLines, pointLines, pointHeights, titleH, rowH, contentH };
}

function fitCompareCard(
  card: ExtractedCompareCard,
  pointTextW: number,
  titleW: number,
  frame: PptFrame,
): { measured: MeasuredCompare; cardH: number; padY: number } | null {
  const minH = scaled(PPT_TOKENS.sizing.compareMinH, frame.scale);
  const maxH = scaled(PPT_TOKENS.sizing.compareMaxH, frame.scale);
  const padToken = frame.gaps.cardPaddingY;
  const maxPointLines = card.points.map(() => PPT_TOKENS.sizing.maxPointLines);
  let measured = measureCompareCard(card, pointTextW, titleW, frame, maxPointLines);
  let cardH = clamp(Math.ceil(measured.contentH + padToken * 2), minH, maxH);
  let guard = 0;
  const compareRatio = PPT_TOKENS.contentRatio.compare;
  while (measured.contentH + padToken * 2 > maxH && guard < 8) {
    // reduce a 2-line point to 1 line, preferring the longest wrapped point
    let target = -1;
    let longest = 0;
    for (let index = 0; index < maxPointLines.length; index++) {
      if (maxPointLines[index] > 1 && measured.pointHeights[index] > longest) {
        longest = measured.pointHeights[index];
        target = index;
      }
    }
    if (target < 0) break;
    maxPointLines[target] = 1;
    measured = measureCompareCard(card, pointTextW, titleW, frame, maxPointLines);
    cardH = clamp(Math.ceil(measured.contentH + padToken * 2), minH, maxH);
    guard += 1;
  }
  if (measured.contentH + 8 > maxH) return null;
  if (measured.contentH + padToken * 2 > maxH) {
    // Content fits only with tighter padding; clamp upper bound still holds.
    const padY = Math.max(4, Math.floor((maxH - measured.contentH) / 2));
    return { measured, cardH: maxH, padY };
  }
  const padY = Math.max(4, Math.floor((cardH - measured.contentH) / 2));
  return { measured, cardH, padY };
}

function measureTagWidth(frame: PptFrame, text: string, fontSize: number): number {
  return Math.max(scaled(76, frame.scale), Math.ceil(measureTextWidth(text, fontSize)) + scaled(24, frame.scale));
}

function pushCompareCard(
  elements: ElementSpec[],
  input: {
    index: number;
    card: ExtractedCompareCard;
    cardX: number;
    cardY: number;
    cardW: number;
    cardH: number;
    frame: PptFrame;
    measured: MeasuredCompare;
    pointTitleX: number;
    pointTitleW: number;
    pointTextX: number;
    pointTextW: number;
    group: number;
    layerStart: number;
  },
): void {
  const { index, card, cardX, cardY, cardW, cardH, frame, measured, pointTitleX, pointTitleW, pointTextX, pointTextW, group, layerStart } = input;
  const { palette, fonts, gaps, sizes, scale, rich, business } = frame;
  const isA = index === 1;
  const padX = gaps.cardPaddingX;
  const padTop = Math.max(4, Math.floor((cardH - measured.contentH) / 2));
  const radius = sizes.cardRadius;
  const borderColor = isA ? palette.neutralBorder : palette.nowCardBorder;
  const badgeFill = isA ? palette.neutralBadgeFill : palette.nowBadgeFill;
  const titleColor = isA ? palette.neutralTitle : palette.nowTitle;
  const bodyColor = isA ? palette.neutralBody : palette.nowBody;
  const badgeSize = sizes.compareBadgeSize;
  const tagH = sizes.tagH;
  const tagText = isA ? '以前' : '现在';
  const tagW = measureTagWidth(frame, tagText, fonts.tag);
  const titleY = cardY + padTop;
  const badgeX = cardX + padX;
  const badgeY = titleY + Math.max(0, Math.round((Math.min(measured.titleH, lineBox(fonts.cardTitle, PPT_TOKENS.typography.cardTitle.lineHeight, 1)) - badgeSize) / 2));
  const tagX = badgeX + badgeSize + gaps.compareBadgeGap;
  const tagY = titleY + Math.max(0, Math.round((Math.min(measured.titleH, lineBox(fonts.cardTitle, PPT_TOKENS.typography.cardTitle.lineHeight, 1)) - tagH) / 2));
  const titleX = pointTitleX;
  const titleW = pointTitleW;
  const pointsTop = titleY + measured.rowH + gaps.titlePoints;

  elements.push({
    id: `card-${index}`,
    kind: 'shape',
    x: cardX,
    y: cardY,
    w: cardW,
    h: cardH,
    animation: rich ? (business ? 'slide-up' : 'scale-in') : 'fade',
    style: {
      fill: isA ? palette.neutralCard : palette.nowCardTop,
      ...(!isA && palette.nowCardTop !== palette.nowCardBottom ? { fillEnd: palette.nowCardBottom } : {}),
      accent: palette.accent,
      radius,
      border: borderColor,
      borderWidth: isA ? 1 : 2,
      ...(business ? {
        shadow: true,
        shadowColor: palette.shadow,
        shadowBlur: scaled(PPT_TOKENS.shadow.blur, scale),
        shadowOffsetY: scaled(PPT_TOKENS.shadow.offsetY, scale),
      } : {}),
      ...(!isA && business ? { glow: palette.accentGlow, glowBlur: scaled(PPT_TOKENS.glow.blur, scale) } : {}),
    },
    group,
    layer: layerStart,
  });
  elements.push({
    id: `badge-${index}`,
    kind: 'badge',
    x: badgeX,
    y: badgeY,
    w: badgeSize,
    h: badgeSize,
    animation: rich ? (business ? 'scale-in' : 'stamp') : 'fade',
    style: {
      fill: badgeFill,
      color: isA ? palette.neutralTitle : palette.badgeText,
      fontSize: fonts.compareBadge,
      ...(isA ? { border: palette.neutralBadgeBorder, borderWidth: Math.max(1, scaled(2, scale)) } : {}),
    },
    text: isA ? 'A' : 'B',
    group,
    layer: layerStart + 1,
  });
  elements.push({
    id: `card-tag-${index}`,
    kind: 'badge',
    x: tagX,
    y: tagY,
    w: tagW,
    h: tagH,
    animation: rich ? 'fade' : 'fade',
    style: {
      fill: isA ? palette.tagNeutralFill : palette.nowBadgeFill,
      color: isA ? palette.tagNeutralText : palette.badgeText,
      fontSize: fonts.tag,
      shape: 'pill',
      radius: scaled(PPT_TOKENS.radius.pill, scale),
      ...(isA ? { border: palette.neutralBorder, borderWidth: 1 } : {}),
    },
    text: tagText,
    group,
    layer: layerStart + 2,
  });
  elements.push({
    id: `card-title-${index}`,
    kind: 'text',
    x: titleX,
    y: titleY,
    w: titleW,
    h: measured.titleH,
    animation: rich ? (business ? 'slide-up' : 'typewriter') : 'fade',
    style: {
      fontSize: fonts.cardTitle,
      lineHeight: PPT_TOKENS.typography.cardTitle.lineHeight,
      color: titleColor,
      align: 'left',
      bold: true,
      accent: palette.accent,
    },
    text: measured.titleLines.join(' '),
    textLines: measured.titleLines,
    group,
    key: isA,
    layer: layerStart + 3,
    emphasis: rich ? (business ? 'underline' : 'pulse') : undefined,
  });
  let pointY = pointsTop;
  for (let pointIndex = 0; pointIndex < measured.pointLines.length; pointIndex++) {
    const lines = measured.pointLines[pointIndex];
    const h = measured.pointHeights[pointIndex];
    elements.push({
      id: `card-points-${index}-${pointIndex + 1}`,
      kind: 'text',
      x: pointTextX,
      y: pointY,
      w: pointTextW,
      h,
      animation: rich ? (business ? 'fade' : 'slide-up') : 'fade',
      style: {
        fontSize: fonts.body,
        lineHeight: PPT_TOKENS.typography.body.lineHeight,
        color: bodyColor,
        align: 'left',
        bulletColor: palette.accent,
        bulletInset: gaps.bulletInset,
      },
      text: lines.join(' '),
      textLines: lines,
      group,
      layer: layerStart + 4 + pointIndex,
    });
    pointY += h + gaps.point;
  }
  void card;
}

function fitCompareCardCompact(
  card: ExtractedCompareCard,
  pointTextW: number,
  titleW: number,
  frame: PptFrame,
  padY: number,
): { measured: MeasuredCompare; cardH: number; padY: number } | null {
  const minH = scaled(PPT_TOKENS.sizing.compareMinH, frame.scale);
  const maxH = scaled(PPT_TOKENS.sizing.compareMaxH, frame.scale);
  const maxPointLines = card.points.map(() => PPT_TOKENS.sizing.maxPointLines);
  let measured = measureCompareCard(card, pointTextW, titleW, frame, maxPointLines);
  let guard = 0;
  while (measured.contentH + padY * 2 > maxH && guard < 8) {
    let target = -1;
    let longest = 0;
    for (let index = 0; index < maxPointLines.length; index++) {
      if (maxPointLines[index] > 1 && measured.pointHeights[index] > longest) {
        longest = measured.pointHeights[index];
        target = index;
      }
    }
    if (target < 0) break;
    maxPointLines[target] = 1;
    measured = measureCompareCard(card, pointTextW, titleW, frame, maxPointLines);
    guard += 1;
  }
  if (measured.contentH + 8 > maxH) return null;
  const cardH = clamp(Math.ceil(measured.contentH + padY * 2), minH, maxH);
  return { measured, cardH, padY: Math.max(4, Math.floor((cardH - measured.contentH) / 2)) };
}

function buildCompareBody(
  cards: ExtractedCompareCard[],
  frame: PptFrame,
  elements: ElementSpec[],
): { cards: ElementSpec[]; vs: ElementSpec; cardGroups: number[] } | null {
  if (cards.length !== 2) return null;
  // Display titles drop repeated before/now prefixes; the pill tag already
  // carries "以前/现在" so the card title stays concise.
  const strippedTitles = cards.map((card) => stripComparePrefix(card.title) || String(card.title || '').trim());
  const sameStrippedTitle = strippedTitles[0] === strippedTitles[1];
  const displayCards = cards.map((card, index) => {
    let title = strippedTitles[index] || String(card.title || '').trim();
    if (sameStrippedTitle) {
      const raw = String(card.title || '').trim() || title;
      const otherRaw = String(cards[1 - index]?.title || '').trim();
      title = raw === otherRaw ? `${index === 0 ? '以前' : '现在'} · ${raw}` : raw;
      title = clipText(title, 12);
    }
    return { ...card, title };
  });
  const padX = frame.gaps.cardPaddingX;
  const badgeSize = frame.sizes.compareBadgeSize;
  const tagH = frame.sizes.tagH;
  const tagTexts = ['以前', '现在'];
  const tagWidths = tagTexts.map((text) => measureTagWidth(frame, text, frame.fonts.tag));
  const cardGroups = [1, 3];

  const layoutCard = (rank: number, cardX: number, cardW: number) => {
    const tagW = tagWidths[rank];
    const titleX = cardX + padX + badgeSize + frame.gaps.compareBadgeGap + tagW + frame.gaps.tagGap;
    const titleW = Math.max(40, cardX + cardW - padX - titleX);
    const pointTextX = cardX + padX;
    const pointTextW = Math.max(40, cardW - padX * 2);
    return { titleX, titleW, pointTextX, pointTextW };
  };
  const measureFor = (card: ExtractedCompareCard, rank: number, cardX: number, cardW: number) => {
    const box = layoutCard(rank, cardX, cardW);
    const fitted = fitCompareCard(card, box.pointTextW, box.titleW, frame);
    if (!fitted) return null;
    return { box, fitted };
  };

  if (frame.ratio === '9:16') {
    const vsSize = frame.sizes.vsSize;
    const cardW = frame.contentW;
    const a = measureFor(displayCards[0], 0, frame.contentLeft, cardW);
    const b = measureFor(displayCards[1], 1, frame.contentLeft, cardW);
    let aFitted = a?.fitted;
    let bFitted = b?.fitted;
    let boxA = a?.box;
    let boxB = b?.box;
    let gap = frame.gaps.vsGap;
    if (!boxA || !boxB) {
      boxA = layoutCard(0, frame.contentLeft, cardW);
      boxB = layoutCard(1, frame.contentLeft, cardW);
    }
    if (!aFitted || !bFitted || frame.bodyTop + aFitted.cardH + gap + bFitted.cardH > frame.bodyBottom + 1) {
      const padY = scaled(12, frame.scale);
      const ca = fitCompareCardCompact(displayCards[0], boxA.pointTextW, boxA.titleW, frame, padY);
      const cb = fitCompareCardCompact(displayCards[1], boxB.pointTextW, boxB.titleW, frame, padY);
      if (!ca || !cb) return null;
      aFitted = ca;
      bFitted = cb;
      gap = Math.max(scaled(22, frame.scale), 16);
    }
    const aY = frame.bodyTop;
    const aH = aFitted.cardH;
    const bH = bFitted.cardH;
    const bY = aY + aH + gap;
    if (bY + bH > frame.bodyBottom + 1) return null;
    pushCompareCard(elements, {
      index: 1,
      card: displayCards[0],
      cardX: frame.contentLeft,
      cardY: aY,
      cardW,
      cardH: aH,
      frame,
      measured: aFitted.measured,
      pointTitleX: boxA.titleX,
      pointTitleW: boxA.titleW,
      pointTextX: boxA.pointTextX,
      pointTextW: boxA.pointTextW,
      group: 1,
      layerStart: 20,
    });
    pushCompareCard(elements, {
      index: 2,
      card: displayCards[1],
      cardX: frame.contentLeft,
      cardY: bY,
      cardW,
      cardH: bH,
      frame,
      measured: bFitted.measured,
      pointTitleX: boxB.titleX,
      pointTitleW: boxB.titleW,
      pointTextX: boxB.pointTextX,
      pointTextW: boxB.pointTextW,
      group: 3,
      layerStart: 30,
    });
    const vsY = aY + aH + Math.round((gap - vsSize) / 2);
    const vsX = frame.contentLeft + Math.round((cardW - vsSize) / 2);
    const ringSize = vsSize + scaled(20, frame.scale);
    const ring: ElementSpec = {
      id: 'vs-ring',
      kind: 'badge',
      x: frame.contentLeft + Math.round((cardW - ringSize) / 2),
      y: vsY + Math.round((vsSize - ringSize) / 2),
      w: ringSize,
      h: ringSize,
      animation: frame.rich ? (frame.business ? 'scale-in' : 'fade') : 'fade',
      style: {
        fill: frame.palette.bg,
        color: frame.palette.vsText,
        fontSize: frame.fonts.compareBadge,
        border: frame.palette.vsBorder,
        borderWidth: Math.max(1, scaled(1, frame.scale)),
      },
      text: '',
      group: 2,
      layer: 44,
    };
    elements.push(ring);
    const vs: ElementSpec = {
      id: 'vs',
      kind: 'badge',
      x: vsX,
      y: vsY,
      w: vsSize,
      h: vsSize,
      animation: frame.rich ? (frame.business ? 'path-draw' : 'stamp') : 'fade',
      style: {
        fill: frame.palette.vsFill,
        color: frame.palette.vsText,
        fontSize: frame.fonts.vs,
        border: frame.palette.vsBorder,
        borderWidth: Math.max(1, scaled(2, frame.scale)),
      },
      text: 'VS',
      group: 2,
      layer: 45,
    };
    elements.push(vs);
    return { cards: [elById(elements, 'card-1'), elById(elements, 'card-2')], vs, cardGroups };
  }

  // 16:9 / 1:1: side by side with adaptive heights.
  const vsSize = frame.sizes.vsSize;
  const gap = Math.max(frame.gaps.vsGap, vsSize + scaled(PPT_TOKENS.spacing.vsSidePad, frame.scale));
  const cardW = Math.floor((frame.contentW - gap) / 2);
  const a = measureFor(displayCards[0], 0, frame.contentLeft, cardW);
  const b = measureFor(displayCards[1], 1, frame.contentLeft + cardW + gap, cardW);
  if (!a || !b) return null;
  let maxH = Math.max(a.fitted.cardH, b.fitted.cardH);
  if (frame.bodyTop + maxH > frame.bodyBottom + 1) {
    const padY = scaled(10, frame.scale);
    const ca = fitCompareCardCompact(displayCards[0], a.box.pointTextW, a.box.titleW, frame, padY);
    const cb = fitCompareCardCompact(displayCards[1], b.box.pointTextW, b.box.titleW, frame, padY);
    if (!ca || !cb) return null;
    a.fitted = ca;
    b.fitted = cb;
    maxH = Math.max(ca.cardH, cb.cardH);
    if (frame.bodyTop + maxH > frame.bodyBottom + 1) return null;
  }
  pushCompareCard(elements, {
    index: 1,
    card: cards[0],
    cardX: frame.contentLeft,
    cardY: frame.bodyTop,
    cardW,
    cardH: a.fitted.cardH,
    frame,
    measured: a.fitted.measured,
    pointTitleX: a.box.titleX,
    pointTitleW: a.box.titleW,
    pointTextX: a.box.pointTextX,
    pointTextW: a.box.pointTextW,
    group: 1,
    layerStart: 20,
  });
  pushCompareCard(elements, {
    index: 2,
    card: cards[1],
    cardX: frame.contentLeft + cardW + gap,
    cardY: frame.bodyTop,
    cardW,
    cardH: b.fitted.cardH,
    frame,
    measured: b.fitted.measured,
    pointTitleX: b.box.titleX,
    pointTitleW: b.box.titleW,
    pointTextX: b.box.pointTextX,
    pointTextW: b.box.pointTextW,
    group: 3,
    layerStart: 30,
  });
  const sideVsX = frame.contentLeft + cardW + Math.round((gap - vsSize) / 2);
  const sideVsY = frame.bodyTop + Math.round((maxH - vsSize) / 2);
  const sideRingSize = vsSize + scaled(20, frame.scale);
  elements.push({
    id: 'vs-ring',
    kind: 'badge',
    x: frame.contentLeft + cardW + Math.round((gap - sideRingSize) / 2),
    y: frame.bodyTop + Math.round((maxH - sideRingSize) / 2),
    w: sideRingSize,
    h: sideRingSize,
    animation: frame.rich ? (frame.business ? 'scale-in' : 'fade') : 'fade',
    style: {
      fill: frame.palette.bg,
      color: frame.palette.vsText,
      fontSize: frame.fonts.compareBadge,
      border: frame.palette.vsBorder,
      borderWidth: Math.max(1, scaled(1, frame.scale)),
    },
    text: '',
    group: 2,
    layer: 44,
  });
  const vs: ElementSpec = {
    id: 'vs',
    kind: 'badge',
    x: sideVsX,
    y: sideVsY,
    w: vsSize,
    h: vsSize,
    animation: frame.rich ? (frame.business ? 'path-draw' : 'stamp') : 'fade',
    style: {
      fill: frame.palette.vsFill,
      color: frame.palette.vsText,
      fontSize: frame.fonts.vs,
      border: frame.palette.vsBorder,
      borderWidth: Math.max(1, scaled(2, frame.scale)),
    },
    text: 'VS',
    group: 2,
    layer: 45,
  };
  elements.push(vs);
  return { cards: [elById(elements, 'card-1'), elById(elements, 'card-2')], vs, cardGroups };
}

function elById(elements: ElementSpec[], id: string): ElementSpec {
  const found = elements.find((item) => item.id === id);
  if (!found) throw new Error(`missing element ${id}`);
  return found;
}

function elementDuration(spec: ElementSpec, rich: boolean): number {
  const m = PPT_TOKENS.motion;
  if (/^(step-detail|card-points)-/.test(spec.id)) return rich ? m.detailIn : m.basicDetailIn;
  if (spec.id === 'footer') return rich ? m.footerIn : m.basicDetailIn;
  if (/^(eyebrow|title|highlight|metric)$/.test(spec.id)) return rich ? m.headerIn : m.basicHeaderIn;
  if (/^card-\d+$/.test(spec.id)) return rich ? m.cardIn : m.basicCardIn;
  if (/^(arrow-\d+|vs)$/.test(spec.id)) return rich ? m.connectorIn : m.basicElementIn;
  return rich ? m.elementIn : m.basicElementIn;
}

function balanceVerticalBlock(elements: ElementSpec[], frame: PptFrame): void {
  if (frame.ratio === '9:16') return;
  const blockElements = elements.filter((item) => item.group !== 50);
  if (!blockElements.length) return;
  const top = Math.min(...blockElements.map((item) => item.y));
  const bottom = Math.max(...blockElements.map((item) => item.y + item.h));
  const available = frame.bodyBottom - frame.bandTop;
  const blockH = bottom - top;
  const offset = Math.max(0, Math.floor((available - blockH) / 2));
  if (offset > 0) {
    for (const item of blockElements) item.y += offset;
  }
}

function scheduleSteps(
  elements: ElementSpec[],
  input: {
    duration: number;
    segments: { start: number; end: number }[];
    count: number;
    rich: boolean;
  },
): boolean {
  const { duration, segments, count, rich } = input;
  const motion = PPT_TOKENS.motion;
  const header = elements.filter((item) => item.group === 0);
  const cardGroups = Array.from({ length: count }, (_, index) => index + 1);
  const groupItems = (group: number) => elements.filter((item) => item.group === group);
  const footer = elements.find((item) => item.group === 50);

  const tryStagger = (stagger: number): boolean => {
    for (const item of elements) item.duration = round3(elementDuration(item, rich));
    for (const item of header.sort((a, b) => a.layer - b.layer)) {
      const idx = header.indexOf(item);
      item.at = round3(idx * motion.groupStagger);
    }
    const groupEnds = cardGroups.map((group) => {
      const items = groupItems(group);
      return items.reduce((max, item, order) => Math.max(max, order * stagger + (item.duration ?? motion.elementIn)), 0);
    });
    const groupAtEnds = cardGroups.map((group) => Math.max(0, groupItems(group).length - 1) * stagger);
    // Active highlight must cover this card's own card/title/detail entrance
    //; connectors (arrow-*) are not part of the card's highlight coverage.
    const activeSpans = cardGroups.map((group) => {
      let span = 0;
      groupItems(group).forEach((item, order) => {
        if (/^arrow-\d+$/.test(item.id)) return;
        span = Math.max(span, order * stagger + (item.duration ?? motion.elementIn));
      });
      return span;
    });
    const spanLast = groupEnds[groupEnds.length - 1] ?? motion.cardIn;
    const atLast = groupAtEnds[groupAtEnds.length - 1] ?? 0;
    const maxLastStart = Math.min(
      motion.stepsMaxEntrance - motion.entranceSafety - spanLast,
      duration - atLast - motion.holdMin - motion.holdMargin,
    );
    const base = Math.min(motion.groupBaseStart, maxLastStart);
    if (maxLastStart < base + 1e-6) return false;
    if (count > 1 && maxLastStart - base < (count - 1) * motion.minGroupGap - 1e-6) return false;
    const desired: number[] = [];
    for (let index = 0; index < count; index++) {
      const seg = segments[Math.min(index, Math.max(0, segments.length - 1))];
      const raw = Math.max(0, Number(seg?.start) || 0);
      if (index === 0) desired.push(Math.max(base, raw));
      else desired.push(Math.max(raw, desired[index - 1] + motion.minGroupSpacing));
    }
    let starts = desired.slice();
    const lastDesired = desired[desired.length - 1];
    if (lastDesired > maxLastStart + 1e-6) {
      const rawSpan = lastDesired - desired[0];
      if (rawSpan > 1e-6) {
        const factor = (maxLastStart - base) / rawSpan;
        starts = desired.map((value) => round3(base + (value - desired[0]) * factor));
      } else {
        starts = desired.map((_, index) => round3(base + (count > 1 ? (index / (count - 1)) * (maxLastStart - base) : 0)));
      }
    }
    // Hand off the active card only after the previous card/title/detail
    // entrance completes (and never before the next card is due to start).
    for (let index = 1; index < starts.length; index++) {
      const earliest = round3(starts[index - 1] + (activeSpans[index - 1] ?? 0));
      if (starts[index] < earliest) starts[index] = earliest;
    }
    if (starts[starts.length - 1] > maxLastStart + 1e-6) return false;
    for (let index = 1; index < starts.length; index++) {
      if (starts[index] <= starts[index - 1] + 1e-6) return false;
    }
    for (let index = 0; index < count; index++) {
      const group = cardGroups[index];
      const items = groupItems(group);
      items.forEach((item, order) => {
        item.at = round3(starts[index] + order * stagger);
      });
    }
    for (const item of elements) {
      if (item.group === 50) {
        item.at = round3(Math.min(duration - motion.holdMin - motion.holdMargin, (starts[starts.length - 1] ?? base) + motion.footerStartOffset));
      }
      const at = item.at ?? 0;
      const hold = round3(Math.max(0.4, duration - at - motion.holdMargin));
      if (duration >= 2 && hold < motion.holdMin - 1e-6) return false;
      item.hold = hold;
      if (at + (item.duration ?? motion.elementIn) > motion.stepsMaxEntrance + 0.001) return false;
    }
    // Active window: card i stays active until the next card begins.
    for (let index = 0; index < count; index++) {
      const card = elById(elements, `card-${index + 1}`);
      const rail = elById(elements, `step-rail-${index + 1}`);
      const next = index < count - 1 ? elById(elements, `card-${index + 2}`) : null;
      card.activeTo = next ? round3(next.at ?? starts[index + 1]) : round3(duration);
      const revealAt = round3(starts[index] + 3 * stagger);
      card.activeFrom = round3(Math.min(revealAt, Math.max(starts[index], card.activeTo - 0.05)));
      rail.activeFrom = card.activeFrom;
      rail.activeTo = card.activeTo;
    }
    if (footer) footer.hold = round3(Math.max(0.4, duration - (footer.at ?? 0) - motion.holdMargin));
    return true;
  };

  for (const stagger of [motion.groupStagger, motion.groupStaggerCompact]) {
    const snapshot = elements.map((item) => ({ ...item }));
    if (tryStagger(stagger)) return true;
    for (let index = 0; index < elements.length; index++) Object.assign(elements[index], snapshot[index]);
  }
  return false;
}

function scheduleCompare(
  elements: ElementSpec[],
  input: { duration: number; segments: { start: number; end: number }[]; rich: boolean },
): boolean {
  const { duration, segments, rich } = input;
  const motion = PPT_TOKENS.motion;
  const header = elements.filter((item) => item.group === 0).sort((a, b) => a.layer - b.layer);
  const groupA = elements.filter((item) => item.group === 1);
  const groupB = elements.filter((item) => item.group === 3);
  const vs = elements.find((item) => item.group === 2 && item.id === 'vs') || elements.find((item) => item.group === 2);
  const footer = elements.find((item) => item.group === 50);
  if (!vs || !groupA.length || !groupB.length) return false;

  const tryStagger = (stagger: number): boolean => {
    for (const item of elements) item.duration = round3(elementDuration(item, rich));
    for (const item of header) item.at = round3(header.indexOf(item) * motion.groupStagger);
    const aEnd = Math.max(...groupA.map((item, index) => index * stagger + (item.duration ?? motion.elementIn)));
    const aAtEnd = Math.max(0, groupA.length - 1) * stagger;
    const bEnd = Math.max(...groupB.map((item, index) => index * stagger + (item.duration ?? motion.elementIn)));
    const bAtEnd = Math.max(0, groupB.length - 1) * stagger;
    const capB = Math.min(
      motion.compareMaxEntrance - motion.entranceSafety - bEnd,
      duration - bAtEnd - motion.holdMin - motion.holdMargin,
      motion.compareMaxStart,
    );
    if (capB < motion.groupBaseStart) return false;
    const rawA = Math.max(0, Number(segments[0]?.start) || 0);
    const aStart = round3(clamp(rawA, motion.groupBaseStart, Math.max(motion.groupBaseStart, Math.min(motion.compareMaxAStart, capB - aAtEnd - motion.compareMinGroupGap))));
    const rawB = Math.max(0, Number(segments[Math.min(1, Math.max(0, segments.length - 1))]?.start) || 0);
    const bStart = round3(clamp(Math.max(rawB, aStart + aAtEnd + motion.compareMinGroupGap), Math.min(aStart + aAtEnd + motion.compareMinABGap, capB), capB));
    if (bStart < aStart + motion.scheduleGap) return false;
    const aLast = aStart + aAtEnd;
    const vsAt = round3(Math.min(bStart - motion.scheduleGap, Math.max(aLast + motion.scheduleGap, (aLast + bStart) / 2)));
    if (vsAt <= aLast - 1e-6) return false;
    groupA.forEach((item, index) => { item.at = round3(aStart + index * stagger); });
    groupB.forEach((item, index) => { item.at = round3(bStart + index * stagger); });
    vs.at = vsAt;
    const vsRing = elements.find((item) => item.id === 'vs-ring');
    if (vsRing) vsRing.at = round3(Math.max(0.05, vsAt - 0.15));
    if (footer) footer.at = round3(clamp(bStart, motion.groupBaseStart, duration - motion.holdMin - motion.holdMargin));
    for (const item of elements) {
      const at = item.at ?? 0;
      const hold = round3(Math.max(0.4, duration - at - motion.holdMargin));
      if (duration >= 2 && hold < motion.holdMin - 1e-6) return false;
      item.hold = hold;
      if (at + (item.duration ?? motion.elementIn) > motion.compareMaxEntrance + 0.001) return false;
    }
    void aEnd;
    return true;
  };

  for (const stagger of [motion.groupStaggerCompact, motion.groupStagger]) {
    const snapshot = elements.map((item) => ({ ...item }));
    if (tryStagger(stagger)) return true;
    for (let index = 0; index < elements.length; index++) Object.assign(elements[index], snapshot[index]);
  }
  return false;
}

function pushTemplateCard(
  elements: ElementSpec[],
  input: {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    hot: boolean;
    frame: PptFrame;
    group: number;
    layer: number;
    animation: ElementAnimation;
  },
): void {
  const { id, x, y, w, h, hot, frame, group, layer, animation } = input;
  const { palette, sizes, scale, business } = frame;
  const fill = hot ? palette.nowCardTop : palette.cardTop;
  const fillEnd = hot ? palette.nowCardBottom : palette.cardBottom;
  elements.push({
    id,
    kind: 'shape',
    x,
    y,
    w,
    h,
    animation,
    style: {
      fill,
      ...(fill !== fillEnd ? { fillEnd } : {}),
      accent: palette.accent,
      radius: sizes.cardRadius,
      border: hot ? palette.nowCardBorder : palette.cardBorder,
      borderWidth: hot ? 2 : (business ? 1 : 2),
      ...(business ? {
        shadow: true,
        shadowColor: palette.shadow,
        shadowBlur: scaled(PPT_TOKENS.shadow.blur, scale),
        shadowOffsetY: scaled(PPT_TOKENS.shadow.offsetY, scale),
      } : {}),
      ...(hot && business ? { glow: palette.accentGlow, glowBlur: scaled(PPT_TOKENS.glow.blur, scale) } : {}),
    },
    group,
    layer,
  });
}

function pushTemplatePill(
  elements: ElementSpec[],
  input: {
    id: string;
    x: number;
    y: number;
    text: string;
    hot: boolean;
    frame: PptFrame;
    group: number;
    layer: number;
    animation: ElementAnimation;
  },
): { w: number; h: number } {
  const { id, x, y, text, hot, frame, group, layer, animation } = input;
  const { palette, scale, rich, business } = frame;
  const font = frame.fonts.tag;
  const w = Math.max(scaled(52, scale), Math.ceil(measureTextWidth(text, font)) + scaled(24, scale));
  const h = Math.max(scaled(30, scale), scaled(PPT_TOKENS.typography.tag.height, scale) + scaled(4, scale));
  elements.push({
    id,
    kind: 'badge',
    x,
    y,
    w,
    h,
    animation,
    style: {
      fill: hot ? palette.nowBadgeFill : palette.neutralBadgeFill,
      color: hot ? palette.badgeText : palette.neutralTitle,
      fontSize: font,
      shape: 'pill',
      radius: scaled(PPT_TOKENS.radius.pill, scale),
      ...(hot ? {} : { border: palette.neutralBadgeBorder, borderWidth: 1 }),
    },
    text,
    group,
    layer,
  });
  return { w, h };
}

function pushAccentBar(
  elements: ElementSpec[],
  input: {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    hot: boolean;
    frame: PptFrame;
    group: number;
    layer: number;
    rich: boolean;
  },
): void {
  const { id, x, y, w, h, hot, frame, group, layer, rich } = input;
  const { palette, business } = frame;
  elements.push({
    id,
    kind: 'shape',
    x,
    y,
    w,
    h,
    animation: rich ? (business ? 'wipe' : 'fade') : 'fade',
    style: {
      fill: hot ? palette.accent : palette.neutralBadgeFill,
      radius: Math.max(1, Math.round(h / 2)),
    },
    group,
    layer,
  });
}

function scheduleTemplateSequence(
  elements: ElementSpec[],
  input: { duration: number; groupOrder: number[]; rich: boolean; maxEntrance: number },
): boolean {
  const motion = PPT_TOKENS.motion;
  const header = elements.filter((item) => item.group === 0).sort((a, b) => a.layer - b.layer);
  if (!header.length) return false;
  const maxAt = round3(input.duration - motion.holdMin - motion.holdMargin);
  for (const stagger of [motion.groupStagger, motion.groupStaggerCompact]) {
    const snapshot = elements.map((item) => ({ ...item }));
    for (const item of elements) item.duration = round3(elementDuration(item, input.rich));
    header.forEach((item, index) => { item.at = round3(index * motion.groupStagger); });
    const headerEnd = Math.max(...header.map((item) => (item.at ?? 0) + (item.duration ?? 0.4)));
    const groups = input.groupOrder.filter((group) => elements.some((item) => item.group === group));
    const spans = new Map<number, { list: ElementSpec[]; span: number }>();
    for (const group of groups) {
      const list = elements.filter((item) => item.group === group).sort((a, b) => a.layer - b.layer);
      spans.set(group, { list, span: Math.max(0, list.length - 1) * stagger });
    }
    const base = round3(Math.max(motion.groupBaseStart, (header[header.length - 1].at ?? 0) + 0.2));
    let ok = true;
    let interval = 0.35;
    if (groups.length) {
      const lastGroup = groups[groups.length - 1];
      const spanLast = spans.get(lastGroup)?.span ?? 0;
      const lastAt = base + (groups.length - 1) * interval + spanLast;
      if (lastAt > maxAt + 1e-6) {
        const available = maxAt - base - spanLast;
        if (available < -1e-6 || (groups.length > 1 && available < (groups.length - 1) * 0.2 - 1e-6)) ok = false;
        else interval = groups.length > 1 ? Math.min(0.35, Math.max(0.2, available / (groups.length - 1))) : 0.35;
      }
    }
    if (ok) {
      groups.forEach((group, index) => {
        const start = base + index * interval;
        const entry = spans.get(group)!;
        entry.list.forEach((item, order) => { item.at = round3(start + order * stagger); });
      });
      const lastAt = Math.max(
        header[header.length - 1].at ?? 0,
        ...groups.map((group) => {
          const entry = spans.get(group)!;
          return (entry.list[0].at ?? 0) + entry.span;
        }),
      );
      const entranceEnd = Math.max(
        headerEnd,
        ...groups.map((group) => spans.get(group)!.list.reduce((max, item) => Math.max(max, (item.at ?? 0) + (item.duration ?? 0.35)), 0)),
      );
      if (lastAt > maxAt + 1e-6 || entranceEnd > input.maxEntrance + 1e-6) ok = false;
    }
    const footer = elements.find((item) => item.group === 50);
    if (ok && footer) {
      footer.at = round3(Math.min(maxAt, base + 0.2));
      footer.duration = round3(elementDuration(footer, input.rich));
    }
    if (ok) {
      for (const item of elements) {
        const at = item.at ?? 0;
        const hold = round3(Math.max(0.4, input.duration - at - motion.holdMargin));
        if (input.duration >= 2 && hold < motion.holdMin - 1e-6) { ok = false; break; }
        if (at + (item.duration ?? 0.35) > input.maxEntrance + 1e-3) { ok = false; break; }
        item.hold = hold;
      }
    }
    if (ok) return true;
    for (let index = 0; index < elements.length; index++) Object.assign(elements[index], snapshot[index]);
  }
  return false;
}

function buildMetricsBody(
  metrics: ExtractedMetric[],
  frame: PptFrame,
  elements: ElementSpec[],
  bodyTop: number,
  bodyBottom: number,
): number {
  const count = Math.min(4, metrics.length);
  if (count < 2) return 0;
  const { palette, fonts, scale, rich, business } = frame;
  const t = PPT_TOKENS.templates.metrics;
  const gap = scaled(t.gap, scale);
  const padX = scaled(t.padX, scale);
  const padY = scaled(t.padY, scale);
  const radius = scaled(t.radius, scale);
  const barH = Math.max(3, scaled(t.barH, scale));
  const barW = scaled(t.barW, scale);
  const valueFont = scaled(t.valueFontSize, scale);
  const unitFont = scaled(t.unitFontSize, scale);
  const labelFont = fonts.body;
  const avail = bodyBottom - bodyTop;
  if (avail < scaled(180, scale)) return 0;
  const hotIndex = Math.max(0, metrics.findIndex((item) => item.unit === '%' || item.unit === '％'));
  let rows: number[][] = [];
  if (frame.ratio === '9:16') {
    if (count === 2) rows = [[0], [1]];
    else if (count === 3) rows = [[0, 1], [2]];
    else rows = [[0, 1], [2, 3]];
  } else {
    rows = [Array.from({ length: count }, (_, index) => index)];
  }
  const rowCount = rows.length;
  const maxCardH = frame.ratio === '9:16' ? scaled(330, scale) : scaled(340, scale);
  const cardH = Math.min(maxCardH, Math.floor((avail - gap * (rowCount - 1)) / rowCount));
  if (cardH < scaled(168, scale)) return 0;
  const totalH = cardH * rowCount + gap * (rowCount - 1);
  const offset = frame.ratio === '9:16' ? Math.max(0, Math.floor((avail - totalH) / 2)) : 0;
  let group = 1;
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    const cardW = row.length === 1 ? frame.contentW : Math.floor((frame.contentW - gap * (row.length - 1)) / row.length);
    for (let colIndex = 0; colIndex < row.length; colIndex++) {
      const metricIndex = row[colIndex];
      const metric = metrics[metricIndex];
      const hot = metricIndex === hotIndex;
      const x = frame.contentLeft + colIndex * (cardW + gap);
      const y = bodyTop + offset + rowIndex * (cardH + gap);
      const layerStart = 20 + (group - 1) * 10;
      pushTemplateCard(elements, {
        id: `metric-card-${metricIndex + 1}`, x, y, w: cardW, h: cardH, hot, frame, group, layer: layerStart,
        animation: rich ? (business ? 'slide-up' : 'scale-in') : 'fade',
      });
      const badgeH = Math.max(scaled(30, scale), scaled(PPT_TOKENS.typography.tag.height, scale));
      const metricH = Math.ceil(valueFont * 1.18);
      const labelLines = wrapPptDetailLines(metric.label, cardW - padX * 2, labelFont, labelFont * 1.35, 2);
      const lines = labelLines.length ? labelLines : [metric.label];
      const labelH = lineBox(labelFont, 1.35, lines.length);
      const badgeGap = scaled(10, scale);
      const labelGap = scaled(8, scale);
      const barSpace = barH + scaled(12, scale);
      const contentH = badgeH + badgeGap + metricH + labelGap + labelH;
      if (contentH > cardH - padY * 2 - barSpace) return 0;
      const startY = y + padY + Math.max(0, Math.floor((cardH - padY * 2 - barSpace - contentH) / 2));
      pushTemplatePill(elements, {
        id: `metric-badge-${metricIndex + 1}`, x: x + padX, y: startY, text: String(metricIndex + 1).padStart(2, '0'),
        hot, frame, group, layer: layerStart + 1, animation: rich ? (business ? 'scale-in' : 'stamp') : 'fade',
      });
      elements.push({
        id: `metric-value-${metricIndex + 1}`,
        kind: 'metric',
        x: x + padX,
        y: startY + badgeH + badgeGap,
        w: cardW - padX * 2,
        h: metricH,
        animation: rich ? 'count-up' : 'fade',
        style: {
          fontSize: valueFont,
          unitFontSize: unitFont,
          color: hot ? palette.accentSoft : palette.accent,
          align: 'center',
          bold: true,
        },
        value: metric.value,
        unit: metric.unit,
        text: `${metric.numeric}${metric.unit}`,
        group,
        layer: layerStart + 2,
      });
      elements.push({
        id: `metric-label-${metricIndex + 1}`,
        kind: 'text',
        x: x + padX,
        y: startY + badgeH + badgeGap + metricH + labelGap,
        w: cardW - padX * 2,
        h: labelH,
        animation: rich ? 'fade' : 'fade',
        style: {
          fontSize: labelFont,
          lineHeight: 1.35,
          color: hot ? palette.nowBody : palette.body,
          align: 'center',
        },
        text: lines.join(' '),
        textLines: lines,
        group,
        layer: layerStart + 3,
      });
      pushAccentBar(elements, {
        id: `metric-bar-${metricIndex + 1}`,
        x: x + Math.round((cardW - barW) / 2),
        y: y + cardH - padY - barH,
        w: barW, h: barH, hot, frame, group, layer: layerStart + 4, rich,
      });
      group += 1;
    }
  }
  return group - 1;
}

function buildMatrixBody(
  items: ExtractedMatrixItem[],
  frame: PptFrame,
  elements: ElementSpec[],
  bodyTop: number,
  bodyBottom: number,
): number {
  const count = Math.min(4, items.length);
  if (count < 4) return 0;
  const { palette, fonts, scale, rich, business } = frame;
  const t = PPT_TOKENS.templates.matrix;
  const gap = scaled(t.gap, scale);
  const padX = scaled(t.padX, scale);
  const padY = scaled(t.padY, scale);
  const barH = Math.max(3, scaled(t.barH, scale));
  const barW = scaled(t.barW, scale);
  const titleFont = fonts.cardTitle;
  const detailFont = fonts.body;
  const avail = bodyBottom - bodyTop;
  if (avail < scaled(150, scale)) return 0;
  const rows = frame.ratio === '9:16' ? [[0, 1], [2, 3]] : [[0, 1, 2, 3]];
  const rowCount = rows.length;
  const maxCardH = scaled(340, scale);
  const cardH = Math.min(maxCardH, Math.floor((avail - gap * (rowCount - 1)) / rowCount));
  if (cardH < scaled(132, scale)) return 0;
  const totalH = cardH * rowCount + gap * (rowCount - 1);
  const offset = frame.ratio === '9:16' ? Math.max(0, Math.floor((avail - totalH) / 2)) : 0;
  let group = 1;
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    const cardW = Math.floor((frame.contentW - gap * (row.length - 1)) / row.length);
    for (let colIndex = 0; colIndex < row.length; colIndex++) {
      const itemIndex = row[colIndex];
      const item = items[itemIndex];
      const hot = itemIndex === 0;
      const x = frame.contentLeft + colIndex * (cardW + gap);
      const y = bodyTop + offset + rowIndex * (cardH + gap);
      const layerStart = 20 + (group - 1) * 10;
      pushTemplateCard(elements, {
        id: `matrix-card-${itemIndex + 1}`, x, y, w: cardW, h: cardH, hot, frame, group, layer: layerStart,
        animation: rich ? (business ? 'slide-up' : 'scale-in') : 'fade',
      });
      const textW = cardW - padX * 2;
      const titleLinesRaw = wrapPptTitleLines(item.title, textW, titleFont, titleFont * PPT_TOKENS.typography.cardTitle.lineHeight, 2);
      const titleLines = titleLinesRaw.length ? titleLinesRaw : [item.title];
      const titleH = lineBox(titleFont, PPT_TOKENS.typography.cardTitle.lineHeight, titleLines.length);
      const detailLinesRaw = wrapPptDetailLines(item.detail, textW, detailFont, detailFont * 1.45, 2);
      const detailLines = detailLinesRaw.length ? detailLinesRaw : [item.detail];
      const detailH = lineBox(detailFont, 1.45, detailLines.length);
      const badgeH = Math.max(scaled(30, scale), scaled(PPT_TOKENS.typography.tag.height, scale));
      const badgeGap = scaled(10, scale);
      const titleGap = scaled(8, scale);
      const barSpace = barH + scaled(12, scale);
      const contentH = badgeH + badgeGap + titleH + titleGap + detailH;
      if (contentH > cardH - padY * 2 - barSpace) return 0;
      const startY = y + padY + Math.max(0, Math.floor((cardH - padY * 2 - barSpace - contentH) / 2));
      pushTemplatePill(elements, {
        id: `matrix-badge-${itemIndex + 1}`, x: x + padX, y: startY, text: String(itemIndex + 1).padStart(2, '0'),
        hot, frame, group, layer: layerStart + 1, animation: rich ? (business ? 'scale-in' : 'stamp') : 'fade',
      });
      elements.push({
        id: `matrix-title-${itemIndex + 1}`,
        kind: 'text',
        x: x + padX,
        y: startY + badgeH + badgeGap,
        w: textW,
        h: titleH,
        animation: rich ? (business ? 'slide-up' : 'typewriter') : 'fade',
        style: {
          fontSize: titleFont,
          lineHeight: PPT_TOKENS.typography.cardTitle.lineHeight,
          color: hot ? palette.nowTitle : palette.text,
          align: 'left',
          bold: true,
          accent: palette.accent,
        },
        text: titleLines.join(' '),
        textLines: titleLines,
        group,
        layer: layerStart + 2,
      });
      elements.push({
        id: `matrix-detail-${itemIndex + 1}`,
        kind: 'text',
        x: x + padX,
        y: startY + badgeH + badgeGap + titleH + titleGap,
        w: textW,
        h: detailH,
        animation: rich ? 'fade' : 'fade',
        style: {
          fontSize: detailFont,
          lineHeight: 1.45,
          color: hot ? palette.nowBody : palette.body,
          align: 'left',
        },
        text: detailLines.join(' '),
        textLines: detailLines,
        group,
        layer: layerStart + 3,
      });
      pushAccentBar(elements, {
        id: `matrix-bar-${itemIndex + 1}`,
        x: x + padX,
        y: y + cardH - padY - barH,
        w: barW, h: barH, hot, frame, group, layer: layerStart + 4, rich,
      });
      group += 1;
    }
  }
  return group - 1;
}

function buildQuoteBody(
  quote: ExtractedQuote,
  frame: PptFrame,
  elements: ElementSpec[],
  project: Project,
  shot: Shot,
  bodyTop: number,
  bodyBottom: number,
): boolean {
  const { palette, fonts, scale, rich, business } = frame;
  const t = PPT_TOKENS.templates.quote;
  const avail = bodyBottom - bodyTop;
  if (avail < scaled(180, scale)) return false;
  const padX = scaled(t.padX, scale);
  const padY = scaled(t.padY, scale);
  const radius = scaled(t.radius, scale);
  const textW = frame.contentW - padX * 2;
  const maxLines = frame.ratio === '9:16' ? 3 : 2;
  const attrText = `—— ${quoteAttributionSource(project, shot)}`;
  const attrLines = wrapPptText(attrText, textW, fonts.body, fonts.body * 1.3, 1);
  const attrH = lineBox(fonts.body, 1.3, 1);
  const supportLines = quote.support
    ? wrapPptText(quote.support, textW, fonts.body, fonts.body * 1.4, frame.ratio === '9:16' ? 2 : 1)
    : [];
  const supportH = supportLines.length ? lineBox(fonts.body, 1.4, supportLines.length) : 0;
  const barH = Math.max(3, scaled(t.barH, scale));
  const barW = scaled(t.barW, scale);
  const openGap = scaled(52, scale);
  const quoteGap = scaled(20, scale);
  const attrGap = scaled(18, scale);
  const supportGap = scaled(12, scale);
  const sizes = [84, 74, 64, 56, 50, 44, 38, 34];
  let chosen: { fontSize: number; lines: string[]; quoteH: number; contentH: number; withSupport: boolean } | null = null;
  for (const baseSize of sizes) {
    const fontSize = Math.max(20, scaled(baseSize, scale));
    const lines = wrapPptTitleLines(quote.quote, textW, fontSize, fontSize * 1.38, maxLines);
    if (!lines.length || lines.length > maxLines) continue;
    if (lines.some((line) => line.endsWith('…'))) continue;
    const quoteH = lineBox(fontSize, 1.38, lines.length);
    const withSupport = supportLines.length > 0;
    const metaHeight = (withSupport ? supportGap + supportH : 0) + attrGap + attrH;
    const contentH = openGap + quoteH + quoteGap + barH + metaHeight;
    if (contentH + padY * 2 <= avail) {
      chosen = { fontSize, lines, quoteH, contentH, withSupport };
      break;
    }
    if (withSupport) {
      const noSupportH = openGap + quoteH + quoteGap + barH + attrGap + attrH;
      if (noSupportH + padY * 2 <= avail) {
        chosen = { fontSize, lines, quoteH, contentH: noSupportH, withSupport: false };
        break;
      }
    }
  }
  if (!chosen) return false;
  const cardH = Math.min(avail, chosen.contentH + padY * 2 + scaled(10, scale));
  const cardY = bodyTop + Math.max(0, Math.floor((avail - cardH) / 2));
  const cardX = frame.contentLeft;
  const cardW = frame.contentW;
  const groupCard = 1;
  const groupQuote = 2;
  const groupMeta = 3;
  const layerBase = 20;
  pushTemplateCard(elements, {
    id: 'quote-card', x: cardX, y: cardY, w: cardW, h: cardH, hot: true, frame, group: groupCard, layer: layerBase,
    animation: rich ? (business ? 'slide-up' : 'scale-in') : 'fade',
  });
  const dotSize = Math.max(6, scaled(10, scale));
  const dotGap = Math.max(4, scaled(8, scale));
  for (let index = 0; index < 3; index++) {
    const size = index === 0 ? dotSize : Math.max(5, dotSize - 2);
    elements.push({
      id: `quote-dot-${index + 1}`,
      kind: 'shape',
      x: cardX + cardW - padX - (3 - index) * (dotSize + dotGap) + (dotSize - size),
      y: cardY + padY + Math.round((dotSize - size) / 2),
      w: size,
      h: size,
      animation: rich ? 'scale-in' : 'fade',
      style: { fill: index === 0 ? palette.accent : palette.neutralBadgeFill, radius: Math.round(size / 2) },
      group: groupCard,
      layer: layerBase + 1 + index,
    });
  }
  const contentTop = cardY + padY;
  elements.push({
    id: 'quote-glyph',
    kind: 'text',
    x: cardX + padX - scaled(4, scale),
    y: contentTop - scaled(12, scale),
    w: scaled(170, scale),
    h: Math.ceil(scaled(120, scale) * 1.06),
    animation: rich ? 'fade' : 'fade',
    style: {
      fontSize: scaled(120, scale),
      lineHeight: 1.0,
      color: palette.glyph,
      align: 'left',
      bold: true,
    },
    text: '“',
    group: groupQuote,
    layer: layerBase + 4,
  });
  const quoteY = contentTop + openGap;
  elements.push({
    id: 'quote-text',
    kind: 'text',
    x: cardX + padX,
    y: quoteY,
    w: textW,
    h: chosen.quoteH,
    animation: rich ? (business ? 'slide-up' : 'typewriter') : 'fade',
    style: {
      fontSize: chosen.fontSize,
      lineHeight: 1.38,
      color: palette.text,
      align: 'left',
      bold: true,
      accent: palette.accent,
    },
    text: chosen.lines.join(' '),
    textLines: chosen.lines,
    group: groupQuote,
    layer: layerBase + 5,
  });
  const barY = quoteY + chosen.quoteH + quoteGap;
  elements.push({
    id: 'quote-bar',
    kind: 'shape',
    x: cardX + padX,
    y: barY,
    w: barW,
    h: barH,
    animation: rich ? (business ? 'highlight' : 'fade') : 'fade',
    style: { fill: palette.highlight, radius: Math.round(barH / 2) },
    group: groupQuote,
    layer: layerBase + 6,
  });
  // Reading order for v3.1: quote -> support sentence -> attribution/source.
  if (chosen.withSupport) {
    const supportY = barY + barH + supportGap;
    elements.push({
      id: 'quote-support',
      kind: 'text',
      x: cardX + padX,
      y: supportY,
      w: textW,
      h: supportH,
      animation: rich ? 'fade' : 'fade',
      style: {
        fontSize: fonts.body,
        lineHeight: 1.4,
        color: palette.muted,
        align: 'left',
      },
      text: supportLines.join(' '),
      textLines: supportLines,
      group: groupMeta,
      layer: layerBase + 7,
    });
  }
  const attrY = barY + barH + (chosen.withSupport ? supportGap + supportH : 0) + attrGap;
  elements.push({
    id: 'quote-attribution',
    kind: 'text',
    x: cardX + padX,
    y: attrY,
    w: textW,
    h: attrH,
    animation: rich ? 'fade' : 'fade',
    style: {
      fontSize: fonts.body,
      lineHeight: 1.3,
      color: palette.body,
      align: 'left',
    },
    text: attrLines.join(' ') || attrText,
    textLines: attrLines.length ? attrLines : [attrText],
    group: groupMeta,
    layer: layerBase + 8,
  });
  return true;
}

export interface PlanPptOptions {
  style: MotionStyle;
  motionLevel: MotionLevel;
  seed: number;
  resolution?: '720p' | '1080p';
  window?: { start: number; end: number };
}

export function planPptStoryboard(
  project: Project,
  shot: Shot,
  timing: ShotTiming,
  options: PlanPptOptions,
): { kind: PptTemplateId; template: PptTemplateId; labels: string[]; timeline: MotionTimeline; reason: string } | null {
  const score = scorePptTemplate(shot);
  if (!score || score.score <= 0) return null;
  const template = score.template;
  if (options.motionLevel === 'off') return null;
  const motionLevel = options.motionLevel === 'basic' ? 'basic' : 'rich';
  const resolution = options.resolution || '1080p';
  const start = options.window?.start ?? timing.start;
  const endRaw = options.window?.end ?? timing.end;
  const end = Math.max(start + 0.8, endRaw);
  const duration = Math.round((end - start) * 1000) / 1000;
  if (duration < 1.6) return null;
  const motionStyle = resolveMotionStyle(options.style, template);
  const rich = motionLevel === 'rich';
  const frame = makeFrame(project, resolution, motionStyle, rich);
  const segments = sentenceSegments(shot.text, duration);

  const elements: ElementSpec[] = [];
  let labels: string[] = [];
  let cardShapes: ElementSpec[] = [];
  let railSpecs: ElementSpec[] = [];
  let cardGroups: number[] = [];

  if (template === 'ppt-steps') {
    const allSteps = extractSteps(shot.text);
    if (allSteps.length < 2) return null;
    const titleText = deriveStepsPageTitle(shot, allSteps, { topic: project.topic, title: project.title });
    labels = allSteps.map((step) => step.title).slice(0, 5);
    const compact5 = frame.ratio === '9:16' && allSteps.length === 5;
    if (compact5) frame.bodyBottom = frame.subtitleTop;
    const header = headerElementSpecs(frame, {
      eyebrowText: `流程步骤 · ${shot.purpose || '方法'}`,
      titleText,
      template,
      metric: derivePptMetric('ppt-steps', { steps: allSteps.length }),
      includeHighlight: true,
      includeKicker: true,
      headerGap: compact5 ? frame.gaps.compact5HeaderGap : undefined,
    });
    elements.push(...header.elements);
    frame.bodyTop = header.bodyTop;
    const body = buildStepsBody(allSteps, frame, elements, header.headerBottom, header.bodyTop);
    if (!body) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT steps body null', resolution, allSteps.length, frame.bodyTop, frame.bodyBottom);
      return null;
    }
    cardShapes = body.cardShapes;
    railSpecs = body.railSpecs;
    cardGroups = body.cardGroups;
    if (!compact5) pushFooterIfDistinct(elements, frame, project, shot, titleText);
    if (!scheduleSteps(elements, { duration, segments, count: allSteps.length, rich })) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT steps schedule failed', resolution, allSteps.length, duration);
      return null;
    }
  } else if (template === 'ppt-compare-cards') {
    const cards = extractCompare(shot.text);
    if (cards.length !== 2) return null;
    const titleText = deriveComparePageTitle(cards);
    labels = cards.map((card) => card.title).slice(0, 2);
    const header = headerElementSpecs(frame, {
      eyebrowText: `要点对比 · ${shot.purpose || '要点'}`,
      titleText,
      template,
      metric: derivePptMetric('ppt-compare-cards', { compare: 2 }),
      includeHighlight: false,
    });
    elements.push(...header.elements);
    frame.bodyTop = header.bodyTop;
    const body = buildCompareBody(cards, frame, elements);
    if (!body) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT compare body null', resolution, cards.map((c) => c.points.length));
      return null;
    }
    cardShapes = body.cards;
    cardGroups = body.cardGroups;
    pushFooterIfDistinct(elements, frame, project, shot, titleText);
    if (!scheduleCompare(elements, { duration, segments, rich })) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT compare schedule failed', resolution, duration);
      return null;
    }
  } else if (template === 'ppt-metrics') {
    const metrics = extractMetrics(shot.text);
    if (metrics.length < 2) return null;
    labels = metrics.map((item) => `${item.numeric}${item.unit}`);
    const header = headerElementSpecs(frame, {
      eyebrowText: `关键数据 · ${shot.purpose || '结果'}`,
      titleText: '关键数据一览',
      template,
      metric: derivePptMetric('ppt-metrics', { count: metrics.length }),
      includeHighlight: true,
    });
    elements.push(...header.elements);
    frame.bodyTop = header.bodyTop;
    const groupCount = buildMetricsBody(metrics, frame, elements, header.bodyTop, frame.bodyBottom);
    if (!groupCount) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT metrics body null', resolution, metrics.length);
      return null;
    }
    pushFooterIfDistinct(elements, frame, project, shot, '关键数据一览');
    const groupOrder = Array.from({ length: groupCount }, (_, index) => index + 1);
    if (!scheduleTemplateSequence(elements, { duration, groupOrder, rich, maxEntrance: PPT_TOKENS.motion.newTemplateMaxEntrance })) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT metrics schedule failed', resolution, duration);
      return null;
    }
  } else if (template === 'ppt-quote') {
    const quote = extractQuote(shot.text);
    if (!quote || !quote.quote) return null;
    labels = [quote.quote.slice(0, 12)];
    const header = headerElementSpecs(frame, {
      eyebrowText: `金句观点 · ${shot.purpose || '观点'}`,
      titleText: '核心观点',
      template,
      metric: derivePptMetric('ppt-quote', { count: 1 }),
      includeHighlight: true,
    });
    elements.push(...header.elements);
    frame.bodyTop = header.bodyTop;
    if (!buildQuoteBody(quote, frame, elements, project, shot, header.bodyTop, frame.bodyBottom)) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT quote body null', resolution, frame.bodyTop, frame.bodyBottom);
      return null;
    }
    pushFooterIfDistinct(elements, frame, project, shot, '核心观点', [quoteAttributionSource(project, shot)]);
    if (!scheduleTemplateSequence(elements, { duration, groupOrder: [1, 2, 3], rich, maxEntrance: PPT_TOKENS.motion.quoteMaxEntrance })) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT quote schedule failed', resolution, duration);
      return null;
    }
  } else if (template === 'ppt-matrix') {
    const items = extractMatrix(shot.text);
    if (items.length < 4) return null;
    labels = items.map((item) => item.title);
    const header = headerElementSpecs(frame, {
      eyebrowText: `四象限矩阵 · ${shot.purpose || '框架'}`,
      titleText: '四象限矩阵',
      template,
      metric: derivePptMetric('ppt-matrix', { count: 4 }),
      includeHighlight: true,
    });
    elements.push(...header.elements);
    frame.bodyTop = header.bodyTop;
    const groupCount = buildMatrixBody(items, frame, elements, header.bodyTop, frame.bodyBottom);
    if (!groupCount) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT matrix body null', resolution, items.length);
      return null;
    }
    pushFooterIfDistinct(elements, frame, project, shot, '四象限矩阵');
    const groupOrder = Array.from({ length: groupCount }, (_, index) => index + 1);
    if (!scheduleTemplateSequence(elements, { duration, groupOrder, rich, maxEntrance: PPT_TOKENS.motion.newTemplateMaxEntrance })) {
      if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT matrix schedule failed', resolution, duration);
      return null;
    }
  } else {
    return null;
  }
  balanceVerticalBlock(elements, frame);
    void cardShapes;
  void railSpecs;
  void cardGroups;

  const timelineElements: MotionElementBase[] = elements.map((spec) => {
    const timingItem = {
      at: spec.at ?? 0,
      duration: spec.duration ?? 0.45,
      hold: spec.hold ?? Math.max(0.4, duration - (spec.at ?? 0) - 0.1),
    };
    const element: MotionElementBase = {
      id: spec.id,
      kind: spec.kind,
      layer: spec.layer,
      x: Math.round(spec.x),
      y: Math.round(spec.y),
      w: Math.max(1, Math.round(spec.w)),
      h: Math.max(1, Math.round(spec.h)),
      at: timingItem.at,
      duration: timingItem.duration,
      hold: Math.round(timingItem.hold * 1000) / 1000,
      animation: spec.animation,
      ...(spec.style ? { style: { ...spec.style } } : {}),
      ...(spec.text !== undefined ? { text: spec.text } : {}),
      ...(spec.textLines ? { textLines: spec.textLines } : {}),
      ...(spec.value !== undefined ? { value: spec.value } : {}),
      ...(spec.unit !== undefined ? { unit: spec.unit } : {}),
      group: spec.group,
      ...(rich ? { exitAnimation: 'fade' as const } : {}),
      safe: true,
    };
    if (rich && spec.emphasis) {
      element.emphasis = spec.emphasis;
      element.emphasisAt = round3(Math.min(
        duration - 0.15,
        Math.max(0, timingItem.at + timingItem.duration + 0.18),
      ));
      element.emphasisDuration = Math.min(0.5, Math.max(0.2, duration - element.emphasisAt));
    }
    if (spec.activeFrom !== undefined) element.activeFrom = spec.activeFrom;
    if (spec.activeTo !== undefined) element.activeTo = spec.activeTo;
    return element;
  });

  const transitions = (frame.business
    ? ['slide', 'zoom', 'fade', 'wipe']
    : ['wipe', 'fade', 'slide', 'zoom']) as readonly ('fade' | 'slide' | 'zoom' | 'wipe')[];
  const transition = rich
    ? {
      in: transitions[Math.abs(options.seed) % transitions.length],
      out: transitions[(Math.abs(options.seed) + 1) % transitions.length],
    }
    : { in: 'fade' as const, out: 'fade' as const };

  const background = frame.business
    ? {
      color: frame.palette.bg,
      glow: {
        color: frame.palette.glow,
        alpha: frame.palette.glowAlpha,
        cx: 0.5,
        cy: 0.34,
        rx: 0.72,
        ry: 0.42,
      },
    }
    : { color: frame.palette.bg };

  const timeline: MotionTimeline = {
    version: 1,
    projectId: project.id,
    shotId: shot.id,
    kind: template,
    style: motionStyle,
    motionLevel,
    width: frame.canvasWidth,
    height: frame.canvasHeight,
    fps: 25,
    seed: options.seed,
    window: { start, end, duration },
    background,
    elements: timelineElements,
    transition,
    meta: {
      scene: template,
      template,
      labels,
      expression: '',
      templateVersion: PPT_STORYBOARD_VERSION,
    },
  };
  const validation = validateTimeline(timeline);
  if (!validation.ok) {
    if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT validation failed', template, project.ratio, resolution, validation.issues);
    return null;
  }
  const reason = score.signals.length
    ? `命中信号：${score.signals.join('、')}`
    : `按镜头用途（${shot.purpose || '要点'}）生成`;
  return { kind: template, template, labels, timeline, reason };
}

export function selectPptShots(
  project: Project,
  timings: ShotTiming[],
  options: { enabled: boolean; max?: number; excludeCustomShotIds?: string[] },
): { shotId: string; template: PptTemplateId; reason: string }[] {
  if (!options.enabled) return [];
  const max = Math.max(1, Math.min(options.max ?? 2, 5));
  const excluded = new Set<string>(options.excludeCustomShotIds || []);
  for (const item of project.media?.illustrations || []) {
    if (!item) continue;
    if (item.custom) excluded.add(item.shotId);
    // Only explicit manual hand-drawn overrides are protected from automatic
    // PPT replacement; auto-generated hand-drawn fallbacks can be upgraded
    // again when pptStoryboard is switched off -> on.
    else if (item.savedOverride === true) excluded.add(item.shotId);
  }
  const timingMap = new Map(timings.map((item) => [item.shotId, item]));
  const candidates = project.script.shots
    .map((shot, index) => ({ shot, index, timing: timingMap.get(shot.id) }))
    .filter((item) => item.timing && !excluded.has(item.shot.id))
    .map((item) => ({ ...item, score: scorePptTemplate(item.shot) }))
    .filter((item) => item.score.score > 0)
    .sort((a, b) => b.score.score - a.score.score || a.index - b.index);
  return candidates
    .slice(0, max)
    .sort((a, b) => a.index - b.index)
    .map((item) => ({
      shotId: item.shot.id,
      template: item.score.template,
      reason: item.score.signals.length
        ? `命中信号：${item.score.signals.join('、')}`
        : `按镜头用途（${item.shot.purpose || '要点'}）生成`,
    }));
}

export function withPptStoryboards(
  plans: PlanItem[],
  project: Project,
  timings: ShotTiming[],
  options: { enabled: boolean; style: MotionStyle; motionLevel: MotionLevel; resolution?: '720p' | '1080p' },
): PlanItem[] {
  if (!options.enabled || options.motionLevel === 'off') return plans;
  const customIds = (project.media?.illustrations || [])
    .filter((item) => item && item.custom)
    .map((item) => item.shotId);
  const selected = selectPptShots(project, timings, {
    enabled: true,
    max: 2,
    excludeCustomShotIds: customIds,
  });
  if (!selected.length) return plans;
  const selectedByShot = new Map(selected.map((item) => [item.shotId, item]));
  const timingByShot = new Map(timings.map((item) => [item.shotId, item]));
  const resolution = options.resolution || '1080p';
  return plans.map((plan) => {
    const picked = selectedByShot.get(plan.shotId);
    if (!picked) return plan;
    const shot = project.script.shots.find((item) => item.id === plan.shotId);
    if (!shot) return plan;
    const timing = timingByShot.get(plan.shotId) || {
      shotId: plan.shotId,
      start: plan.start,
      end: plan.end,
    };
    const templateName = PPT_TEMPLATES.find((item) => item.id === picked.template)?.name || picked.template;
    const seed = motionSeed(project.id, shot.id, picked.template, shot.purpose ? [shot.purpose] : [], '', options.style);
    const ppt = planPptStoryboard(project, shot, timing, {
      style: options.style,
      motionLevel: options.motionLevel,
      seed,
      resolution,
      window: { start: plan.start, end: plan.end },
    });
    if (!ppt) return plan;
    return {
      ...plan,
      kind: ppt.kind,
      template: ppt.template,
      scene: ppt.template,
      sceneName: templateName,
      labels: ppt.labels.length ? ppt.labels : plan.labels,
      reason: ppt.reason,
      timeline: ppt.timeline,
      fallbackScene: plan.scene,
      fallbackLabels: plan.labels,
      fallbackExpression: plan.expression,
    };
  });
}

export interface PptPreviewOptions {
  /** T-72: requested renderer; default builtin keeps the v3.2 Pillow path unchanged. */
  renderer?: PptRenderer;
  chromePath?: string;
  timeoutMs?: number;
  vendorDir?: string;
  /** Called with a human-readable reason before an explicit fallback to builtin. */
  onFallback?: (reason: string) => void;
  /** Test seam: propagate reveal errors instead of falling back to builtin. */
  strictReveal?: boolean;
}

export interface PptPreviewResult {
  /** Renderer that actually produced the PNG. */
  renderer: PptRenderer;
  /** Renderer requested by the caller (differs when an explicit fallback happened). */
  requested: PptRenderer;
  fallbackReason?: string;
  durationMs: number;
  reveal?: RevealRenderResult;
}

/**
 * Render the static PPT preview PNG.
 * Default path: one representative motion-engine Pillow frame (v3.2 unchanged).
 * reveal-js path: headless Chrome/Edge screenshots a real reveal.js deck; if
 * Chrome/vendor is unavailable or the reveal render fails/times out/overflows,
 * the failure is reported through onFallback and the builtin Pillow frame is
 * rendered instead (never silently claimed as reveal.js).
 */
export async function buildPptPreviewPng(
  timeline: MotionTimeline,
  outFile: string,
  _outDir?: string,
  _shotId?: string,
  options: PptPreviewOptions = {},
): Promise<PptPreviewResult> {
  const requested: PptRenderer = options.renderer === 'reveal-js' ? 'reveal-js' : 'builtin';
  const started = Date.now();
  if (requested === 'builtin') {
    await renderTimelinePreview(timeline, outFile);
    return { renderer: 'builtin', requested, durationMs: Date.now() - started };
  }
  let fallbackReason = '';
  const template = timeline.kind || timeline.meta?.template || '';
  if (!supportsRevealTemplate(template)) {
    fallbackReason = `reveal.js 当前不支持模板 ${template || '(unknown)'}，已回退内置 Pillow 渲染`;
  } else {
    try {
      const reveal = await renderRevealPpt(timeline, outFile, {
        chromePath: options.chromePath,
        timeoutMs: options.timeoutMs,
        vendorDir: options.vendorDir,
      });
      return { renderer: 'reveal-js', requested, durationMs: Date.now() - started, reveal };
    } catch (error) {
      if (options.strictReveal) throw error;
      const code = error instanceof RevealRenderError ? error.code : 'REVEAL_RENDER_FAILED';
      fallbackReason = `reveal.js 渲染失败（${code}），已回退内置 Pillow：${(error as Error).message}`;
    }
  }
  if (options.strictReveal) {
    throw new RevealRenderError('REVEAL_UNSUPPORTED_TEMPLATE', fallbackReason || 'reveal.js 不支持该模板');
  }
  options.onFallback?.(fallbackReason);
  await renderTimelinePreview(timeline, outFile);
  return { renderer: 'builtin', requested, fallbackReason, durationMs: Date.now() - started };
}
