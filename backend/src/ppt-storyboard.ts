/**
 * T-51 structured PPT-style storyboards (ppt-steps / ppt-compare-cards).
 * Pure planning: deterministic classification, text extraction, safe-area
 * layouts with wrapped text, element timings and rich/basic animation levels.
 */
import path from 'node:path';
import { getSettings } from './settings.ts';
import {
  buildElementTimings,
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
import type { MotionLevel, MotionStyle } from './enhancements.ts';
import type { Project, Shot } from './types.ts';
import type { PlanItem, ShotTiming } from './illustration.ts';
import { renderTimelinePreview } from './storyboard-motion.ts';

export const PPT_TEMPLATES = [
  { id: 'ppt-steps', name: '流程步骤' },
  { id: 'ppt-compare-cards', name: '要点卡片/对比' },
] as const;

export type PptTemplateId = (typeof PPT_TEMPLATES)[number]['id'];

const STEPS_KEYWORDS = [
  '第一步', '第二步', '第三步', '第四步', '步骤', '流程', '顺序', '先', '再',
  '然后', '接着', '最后', '阶段', '清单', '路线', '1.', '2.', '3.',
];
const COMPARE_KEYWORDS = [
  '但', '而', '对比', '取舍', '区别', '前者', '后者', '不是', '而是', '一边',
  '另一边', '优劣势', '方案', '原因', '结果', '；', ';',
];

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
  if (purpose === '案例' || purpose === '痛点' || purpose === '补充' || purpose === '金句') compareScore += 2;
  if (stepsScore >= compareScore && stepsScore > 0) {
    return { template: 'ppt-steps', score: stepsScore, signals: stepHits.slice(0, 5) };
  }
  if (compareScore > 0) {
    return { template: 'ppt-compare-cards', score: compareScore, signals: compareHits.slice(0, 5) };
  }
  return { template: 'ppt-steps', score: 0, signals: [] };
}

export interface ExtractedStep {
  title: string;
  detail: string;
}

export function extractSteps(text: string): ExtractedStep[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  let parts = clean.split(/[。！？!?；;\n]+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) parts = clean.split(/[，,]/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) parts = [clean];
  const strippedParts = parts
    .map((part) => part
      .replace(/^(第[一二三四五六七八九十\d]+步|首先|然后|接着|最后|再)[，,、：:\s]*/, '')
      .replace(/[。！？!?；;，,]+$/, '')
      .trim())
    .filter((part) => part.length > 0);
  const sourceParts = strippedParts.length ? strippedParts : parts;
  const steps: ExtractedStep[] = sourceParts.slice(0, 5).map((stripped) => {
    const clauses = stripped.split(/[，,：:]/).map((item) => item.replace(/[。！？!?；;，,]+$/, '').trim()).filter(Boolean);
    const title = (clauses[0] || stripped).replace(/[。！？!?；;，,]+$/, '').slice(0, 12);
    const detail = (clauses.slice(1).join('，') || stripped).replace(/[。！？!?；;，,]+$/, '').slice(0, 28);
    return { title, detail };
  });
  while (steps.length < 2) {
    const last = steps[steps.length - 1];
    const source = last?.detail && last.detail !== last.title
      ? `${last.detail}要点`
      : (last?.title || clean).slice(0, 12);
    steps.push({ title: source.slice(0, 12), detail: source.slice(0, 28) });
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
    const title = (clauses[0] || `要点${index + 1}`).replace(/[。！？!?；;，,]+$/, '').slice(0, 12);
    const points = clauses.slice(1).map((part) => part.replace(/[。！？!?；;，,]+$/, '').slice(0, 28)).filter(Boolean);
    if (points.length < 2) {
      const fragments = clean
        .split(/[；;。！？!?，,]/)
        .map((part) => part.replace(/^(但|然而|而|一边是|另一边|一边|不是|而是|前者|后者)[，,、\s]*/, '').trim())
        .filter((part) => part.length > 0 && part !== title && !points.includes(part.slice(0, 28)));
      for (const fragment of fragments) {
        if (points.length >= 2) break;
        points.push(fragment.slice(0, 28));
      }
      if (points.length < 2) {
        const base = (clauses[0] || cleaned || title).replace(/[。！？!?；;，,]+$/, '');
        if (base && !points.includes(base.slice(0, 28))) points.push(base.slice(0, 28));
        const ellipsis = `${base.slice(0, Math.max(4, 14))}…`;
        if (points.length < 2 && !points.includes(ellipsis)) points.push(ellipsis);
      }
      while (points.length < 2) points.push(`${title.slice(0, 10)}…`);
    }
    return { title, points: (points.length ? points : [title, `${title}…`]).slice(0, 4) };
  });
}

interface Palette {
  bg: string;
  card: string;
  accent: string;
  text: string;
  muted: string;
}

function paletteFor(style: string, motionStyle: 'business' | 'sketch' = 'business'): Palette {
  if (motionStyle === 'sketch') {
    // Hand-drawn sketch theme: warm paper, ink text and crayon accent.
    return { bg: '#f6efe0', card: '#fffdf4', accent: '#c2410c', text: '#1c1917', muted: '#57534e' };
  }
  if (style === 'paper') {
    return { bg: '#f4efe4', card: '#fffaf0', accent: '#b45309', text: '#2b241b', muted: '#6b5e4d' };
  }
  if (style === 'cinema') {
    return { bg: '#0f172a', card: '#172033', accent: '#4fa8ff', text: '#f5f0e8', muted: '#a7b3c8' };
  }
  if (style === 'neon') {
    return { bg: '#160f2a', card: '#24173f', accent: '#b18cff', text: '#f7f5ff', muted: '#b8a8d9' };
  }
  return { bg: '#14161a', card: '#1f242c', accent: '#ff5a3c', text: '#f8f5ef', muted: '#a8adb7' };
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
  emphasis?: ElementAnimation;
  group: number;
  segment?: number;
  key?: boolean;
  layer: number;
}

function extractFirstNumber(text: string): number | null {
  const match = String(text || '').match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function lineCountHeight(lines: string[], fontSize: number): number {
  return Math.max(fontSize * 1.35, lines.length * fontSize * 1.35) + 2;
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
  const motionLevel = options.motionLevel === 'basic' ? 'basic' : 'rich';
  if (options.motionLevel === 'off') return null;
  const resolution = options.resolution || '1080p';
  const area = safeArea(project.ratio || '9:16', resolution);
  const width = area.canvas.width;
  const height = area.canvas.height;
  const start = options.window?.start ?? timing.start;
  const endRaw = options.window?.end ?? timing.end;
  const end = Math.max(start + 0.8, endRaw);
  const duration = Math.round((end - start) * 1000) / 1000;
  if (duration < 1.6) return null;
  const style = resolveMotionStyle(options.style, template);
  const seed = options.seed;
  const palette = paletteFor(project.subtitleStyle || 'impact', style);
  const business = style === 'business';
  const wide = width > height * 1.2;
  const margin = Math.max(area.margin, Math.round(width * 0.05));
  const gap = Math.max(8, Math.round(Math.min(width, height) * 0.02));
  const contentLeft = margin;
  const contentRight = width - margin;
  const contentW = contentRight - contentLeft;
  const contentTop = Math.max(area.title.bottom, area.pip.bottom) + gap;
  const contentBottom = area.subtitle.y - gap;
  const contentH = contentBottom - contentTop;
  if (contentH < height * 0.16 || contentW < width * 0.5) return null;

  const baseFont = wide ? Math.max(12, Math.round(height * 0.022)) : Math.max(12, Math.round(width * 0.028));
  const titleFont = Math.max(12, Math.round(baseFont * 1.35));
  const eyebrowFont = Math.max(9, Math.round(baseFont * 0.7));
  const footerFont = Math.max(9, Math.round(baseFont * 0.8));
  const metricW = Math.max(48, Math.round(contentW * 0.16));
  const headerTextW = contentW - metricW - gap;
  const eyebrowLines = wrapElementText(
    `${PPT_TEMPLATES.find((item) => item.id === template)?.name || template} · ${shot.purpose || '要点'}`,
    { width: headerTextW - 10, height: eyebrowFont * 1.35, fontSize: eyebrowFont, maxLines: 1 },
  );
  const eyebrowH = lineCountHeight(eyebrowLines, eyebrowFont);
  const titleSource = (() => {
    const stripped = String(shot.text || '')
      .trim()
      .replace(/^(第[一二三四五六七八九十\d]+步|首先|然后|接着|最后)[，,、：:\s]*/, '');
    const first = stripped.split(/[。！？!?；;\n，,]/)[0].trim();
    return (first || shot.purpose || project.title || '分镜').slice(0, 18);
  })();
  const titleLines = wrapElementText(titleSource, {
    width: headerTextW - 10,
    height: titleFont * 1.35,
    fontSize: titleFont,
    maxLines: 1,
  });
  const titleH = lineCountHeight(titleLines, titleFont);
  const titleY = contentTop + eyebrowH + 2;
  const highlightH = Math.max(4, Math.round(titleFont * 0.12));
  const highlightY = titleY + titleH + 2;
  const bodyTop = highlightY + highlightH + gap;
  const footerLines = wrapElementText(
    `${project.title || '分镜脚本'} · ${shot.purpose || '要点'}`,
    { width: contentW - 10, height: footerFont * 1.35, fontSize: footerFont, maxLines: 1 },
  );
  const footerH = lineCountHeight(footerLines, footerFont);
  const footerY = contentBottom - footerH;
  const bodyBottom = footerY - Math.max(4, Math.round(gap * 0.4));
  const bodyH = bodyBottom - bodyTop;
  if (bodyH < baseFont * 2) return null;

  const rich = motionLevel === 'rich';
  const elements: ElementSpec[] = [];
  let layer = 2;
  elements.push({
    id: 'eyebrow',
    kind: 'text',
    x: contentLeft,
    y: contentTop,
    w: headerTextW,
    h: eyebrowH,
    animation: rich ? (business ? 'wipe' : 'typewriter') : 'fade',
    style: { fontSize: eyebrowFont, color: palette.accent, align: 'left', bold: true },
    text: eyebrowLines.join(' '),
    textLines: eyebrowLines,
    group: 0,
    layer: layer++,
  });
  elements.push({
    id: 'title',
    kind: 'text',
    x: contentLeft,
    y: titleY,
    w: headerTextW,
    h: titleH,
    animation: rich ? (business ? 'wipe' : 'typewriter') : 'fade',
    style: { fontSize: titleFont, color: palette.text, align: 'left', bold: true },
    text: titleLines.join(' '),
    textLines: titleLines,
    group: 0,
    key: true,
    layer: layer++,
  });
  const highlightWidth = Math.max(24, Math.min(Math.round(headerTextW * 0.35), Math.round(titleFont * 6)));
  elements.push({
    id: 'highlight',
    kind: 'shape',
    x: contentLeft,
    y: highlightY,
    w: highlightWidth,
    h: highlightH,
    animation: rich ? 'highlight' : 'fade',
    style: { fill: palette.accent, accent: palette.accent, radius: Math.round(highlightH / 2) },
    group: 0,
    layer: layer++,
  });
  const metricValue = extractFirstNumber(shot.text) ?? (template === 'ppt-steps' ? extractSteps(shot.text).length : 2);
  elements.push({
    id: 'metric',
    kind: 'metric',
    x: contentRight - metricW,
    y: contentTop,
    w: metricW,
    h: Math.max(titleFont * 1.35, eyebrowH + titleH),
    animation: rich ? 'count-up' : 'fade',
    style: { fontSize: Math.round(titleFont * 0.95), color: palette.accent, align: 'center', bold: true },
    value: metricValue,
    group: 0,
    layer: layer++,
  });

  let labels: string[] = [];
  if (template === 'ppt-steps') {
    const allSteps = extractSteps(shot.text);
    let steps = allSteps;
    let count = steps.length;
    labels = allSteps.map((step) => step.title).slice(0, 3);
    if (!wide && count > 2) {
      const estimateGap = Math.max(4, Math.round(bodyH * 0.02));
      const estimateH = Math.floor((bodyH - estimateGap * (count - 1)) / count);
      if (estimateH < 76) {
        // Tight square/portrait canvases use a compact two-card layout so
        // each card keeps a readable detail line (PRD allows 2-5 steps).
        steps = steps.slice(0, 2);
        count = 2;
      }
    }
    if (wide) {
      const cardGap = Math.max(8, Math.round(contentW * 0.02));
      const cardW = Math.floor((contentW - cardGap * (count - 1)) / count);
      const cardH = bodyH;
      for (let index = 0; index < count; index++) {
        const step = steps[index];
        const x = contentLeft + index * (cardW + cardGap);
        const y = bodyTop;
        addCardElements(elements, {
          idPrefix: `card-${index + 1}`,
          x, y, w: cardW, h: cardH,
          badge: String(index + 1),
          title: step.title,
          lines: [step.detail],
          fontSize: baseFont,
          palette,
          rich,
          motionStyle: style,
          group: index + 1,
          layerStart: layer,
        });
        layer += 5;
        elements[elements.length - 1].key = true;
        if (rich) {
          const titleElement = elements.find((item) => item.id === `step-title-${index + 1}`);
          if (titleElement) titleElement.emphasis = business ? 'underline' : 'pulse';
        }
        if (index < count - 1) {
          const arrowW = Math.max(10, cardGap - 4);
          elements.push({
            id: `arrow-${index + 1}`,
            kind: 'arrow',
            x: x + cardW + 2,
            y: y + Math.round(cardH * 0.45),
            w: arrowW,
            h: Math.max(10, Math.round(cardH * 0.14)),
            animation: rich ? (business ? 'path-draw' : 'arrow-draw') : 'fade',
            style: { color: palette.accent, accent: palette.accent },
            group: index + 1,
            layer: layer++,
          });
        }
      }
    } else {
      const cardGap = Math.max(4, Math.round(bodyH * 0.02));
      const cardH = Math.floor((bodyH - cardGap * (count - 1)) / count);
      if (cardH < Math.max(18, baseFont * 1.2)) return null;
      for (let index = 0; index < count; index++) {
        const step = steps[index];
        const x = contentLeft;
        const y = bodyTop + index * (cardH + cardGap);
        addCardElements(elements, {
          idPrefix: `card-${index + 1}`,
          x, y, w: contentW, h: cardH,
          badge: String(index + 1),
          title: step.title,
          lines: [step.detail],
          fontSize: baseFont,
          palette,
          rich,
          motionStyle: style,
          group: index + 1,
          layerStart: layer,
        });
        layer += 5;
        if (rich) {
          const titleElement = elements.find((item) => item.id === `step-title-${index + 1}`);
          if (titleElement) titleElement.emphasis = business ? 'underline' : 'pulse';
        }
        if (index < count - 1) {
          const arrowX = x + Math.round(contentW * 0.08);
          const arrowY = y + cardH + 2;
          const arrowH = Math.max(4, cardGap - 4);
          elements.push({
            id: `arrow-${index + 1}`,
            kind: 'arrow',
            x: arrowX,
            y: arrowY,
            w: Math.max(16, Math.round(contentW * 0.22)),
            h: arrowH,
            animation: rich ? (business ? 'path-draw' : 'arrow-draw') : 'fade',
            style: { color: palette.accent, accent: palette.accent },
            group: index + 1,
            layer: layer++,
          });
        }
      }
    }
  } else {
    const cards = extractCompare(shot.text);
    labels = cards.map((card) => card.title).slice(0, 3);    const cardGap = Math.max(10, Math.round(contentW * 0.03));
    const cardW = Math.floor((contentW - cardGap) / 2);
    const cardH = bodyH;
    for (let index = 0; index < cards.length; index++) {
      const card = cards[index];
      const x = contentLeft + index * (cardW + cardGap);
      const y = bodyTop;
      addCardElements(elements, {
        idPrefix: `card-${index + 1}`,
        x, y, w: cardW, h: cardH,
        badge: index === 0 ? 'A' : 'B',
        title: card.title,
        lines: card.points,
        fontSize: baseFont,
        palette,
        rich,
        motionStyle: style,
        group: index + 1,
        layerStart: layer,
        bullet: true,
      });
      layer += 6;
      if (rich) {
        const titleElement = elements.find((item) => item.id === `card-title-${index + 1}`);
        if (titleElement) titleElement.emphasis = business ? 'underline' : 'pulse';
      }
      if (index === 0) {
        elements.push({
          id: 'divider',
          kind: 'arrow',
          x: x + cardW + Math.round(cardGap * 0.25),
          y: y + Math.round(cardH * 0.28),
          w: Math.max(8, Math.round(cardGap * 0.5)),
          h: Math.max(16, Math.round(cardH * 0.44)),
          animation: rich ? (business ? 'path-draw' : 'arrow-draw') : 'fade',
          style: { color: palette.accent, accent: palette.accent },
          group: 1,
          layer: layer++,
        });
      }
    }
  }
  elements.push({
    id: 'footer',
    kind: 'text',
    x: contentLeft,
    y: footerY,
    w: contentW,
    h: footerH,
    animation: rich ? 'fade' : 'fade',
    style: { fontSize: footerFont, color: palette.muted, align: 'left' },
    text: footerLines.join(' '),
    textLines: footerLines,
    group: 50,
    layer: layer++,
  });

  const segments = sentenceSegments(shot.text, duration);
  const built = buildElementTimings(
    elements.map((element) => ({
      id: element.id,
      group: element.group,
      segment: element.group === 50
        ? Math.max(0, sentenceSegments(shot.text, duration).length - 1)
        : Math.min(element.group - 1, Math.max(0, sentenceSegments(shot.text, duration).length - 1)),
      key: element.key,
    })),
    segments,
    { start, end, level: motionLevel },
  );
  const timingById = new Map(built.timings.map((item) => [item.id, item]));
  const segmentsCount = Math.max(0, sentenceSegments(shot.text, duration).length - 1);
  const elementsWithSegment = elements.map((element) => ({
    ...element,
    segment: element.group === 50 ? segmentsCount : Math.min(element.segment ?? element.group, segmentsCount),
  }));
  const timelineElements: MotionElementBase[] = elementsWithSegment.map((spec) => {
    const timingItem = timingById.get(spec.id) || {
      id: spec.id,
      at: 0,
      duration: 0.4,
      hold: Math.max(0.4, duration),
    };
    const hold = Math.max(0.4, Math.min(duration - timingItem.at, timingItem.hold));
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
      hold: Math.round(hold * 1000) / 1000,
      animation: spec.animation,
      ...(spec.style ? { style: { ...spec.style } } : {}),
      ...(spec.text !== undefined ? { text: spec.text } : {}),
      ...(spec.textLines ? { textLines: spec.textLines } : {}),
      ...(spec.value !== undefined ? { value: spec.value } : {}),
      group: spec.group,
      ...(rich ? { exitAnimation: 'fade' as const } : {}),
      safe: true,
    };
    if (rich && spec.emphasis) {
      element.emphasis = spec.emphasis;
      element.emphasisAt = Math.min(
        duration - 0.15,
        Math.max(0, timingItem.at + timingItem.duration + 0.18),
      );
      element.emphasisDuration = Math.min(0.5, Math.max(0.2, duration - element.emphasisAt));
    }
    return element;
  });

  const transitions = (business
    ? ['slide', 'zoom', 'fade', 'wipe']
    : ['wipe', 'fade', 'slide', 'zoom']) as readonly ('fade' | 'slide' | 'zoom' | 'wipe')[];
  const transition = rich
    ? {
      in: transitions[Math.abs(seed) % transitions.length],
      out: transitions[(Math.abs(seed) + 1) % transitions.length],
    }
    : { in: 'fade' as const, out: 'fade' as const };

  const timeline: MotionTimeline = {
    version: 1,
    projectId: project.id,
    shotId: shot.id,
    kind: template,
    style,
    motionLevel,
    width,
    height,
    fps: 25,
    seed,
    window: { start, end, duration },
    background: { color: palette.bg },
    elements: timelineElements,
    transition,
    meta: {
      scene: template,
      template,
      labels,
      expression: '',
    },
  };
  const validation = validateTimeline(timeline);
  if (!validation.ok) {
    if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT validation failed', template, project.ratio, resolution, validation.issues);
    return null;
  }
  if (duration >= 2 && built.issues.some((issue) => issue.code === 'short_hold' || issue.code === 'key_alignment')) {
    if (process.env.DEVFLOW_DEBUG_MOTION) console.error('PPT timing issues', template, project.ratio, resolution, built.issues);
    return null;
  }
  const reason = score.signals.length
    ? `命中信号：${score.signals.join('、')}`
    : `按镜头用途（${shot.purpose || '要点'}）生成`;
  return { kind: template, template, labels, timeline, reason };
}

function addCardElements(
  elements: ElementSpec[],
  input: {
    idPrefix: string;
    x: number;
    y: number;
    w: number;
    h: number;
    badge: string;
    title: string;
    lines: string[];
    fontSize: number;
    palette: Palette;
    rich: boolean;
    motionStyle: 'business' | 'sketch';
    group: number;
    layerStart: number;
    bullet?: boolean;
  },
): void {
  const { idPrefix, x, y, w, h, badge, title, lines, fontSize, palette, rich, motionStyle, group, layerStart, bullet } = input;
  const business = motionStyle === 'business';
  const padding = Math.max(4, Math.round(Math.min(w, h) * 0.05));
  const badgeSize = Math.max(16, Math.min(Math.round(h * 0.24), Math.round(fontSize * 1.9), Math.round(w * 0.18)));
  const textX = x + padding + badgeSize + Math.max(4, Math.round(padding * 0.6));
  const textW = Math.max(24, x + w - padding - textX);
  const compact = h < 84;
  const titleFont = Math.max(10, Math.round(fontSize * (compact ? 0.74 : 0.95)));
  const detailFont = Math.max(8, Math.round(fontSize * (compact ? 0.58 : 0.78)));
  const availableH = h - padding * 2;
  const maxTitleLines = Math.max(1, Math.min(compact ? 1 : 2, Math.floor(availableH / (titleFont * 1.35))));
  const titleLines = wrapElementText(title, {
    width: textW - 10,
    height: titleFont * 1.35 * maxTitleLines,
    fontSize: titleFont,
    maxLines: maxTitleLines,
  });
  const titleH = lineCountHeight(titleLines, titleFont);
  const detailTop = y + padding + titleH + 2;
  const detailAvail = Math.max(0, y + h - padding - detailTop);
  const maxDetailLines = Math.max(0, Math.min(4, Math.floor(Math.max(0, detailAvail - 2) / (detailFont * 1.35))));
  let detailLines: string[] = [];
  if (maxDetailLines > 0) {
    if (bullet) {
      for (const point of lines) {
        if (detailLines.length >= maxDetailLines) break;
        const wrapped = wrapElementText(`· ${point}`, {
          width: textW - 10,
          height: detailAvail,
          fontSize: detailFont,
          maxLines: Math.max(1, maxDetailLines - detailLines.length),
        });
        detailLines.push(...wrapped);
      }
      detailLines = detailLines.slice(0, maxDetailLines);
      if (lines.length && detailLines.length === 0) {
        detailLines = wrapElementText(`· ${lines[0]}`, {
          width: textW - 10,
          height: detailAvail,
          fontSize: detailFont,
          maxLines: 1,
        });
      }
    } else {
      detailLines = wrapElementText(lines.join(' ') || title, {
        width: textW - 10,
        height: detailAvail,
        fontSize: detailFont,
        maxLines: maxDetailLines,
      });
    }
  }
  const detailH = detailLines.length ? lineCountHeight(detailLines, detailFont) : 0;
  elements.push({
    id: `${idPrefix}`,
    kind: 'shape',
    x,
    y,
    w,
    h,
    animation: rich ? (business ? 'slide-up' : 'scale-in') : 'fade',
    style: { fill: palette.card, accent: palette.accent, radius: Math.round(Math.min(w, h) * 0.06) },
    group,
    layer: layerStart,
  });
  elements.push({
    id: `${idPrefix.replace(/^card-/, 'badge-')}`,
    kind: 'badge',
    x: x + padding,
    y: y + padding,
    w: badgeSize,
    h: badgeSize,
    animation: rich ? (business ? 'scale-in' : 'stamp') : 'fade',
    style: { fill: palette.accent, color: palette.bg, fontSize: Math.max(10, Math.round(badgeSize * 0.5)) },
    text: badge,
    group,
    layer: layerStart + 1,
  });
  const titleId = idPrefix.startsWith('card-') && input.bullet
    ? `card-title-${idPrefix.replace(/^card-/, '')}`
    : `step-title-${idPrefix.replace(/^card-/, '')}`;
  elements.push({
    id: titleId,
    kind: 'text',
    x: textX,
    y: y + padding,
    w: textW,
    h: Math.min(titleH, Math.max(1, y + h - padding - (y + padding))),
    animation: rich ? (business ? 'slide-up' : 'typewriter') : 'fade',
    style: { fontSize: titleFont, color: palette.text, align: 'left', bold: true },
    text: titleLines.join(' '),
    textLines: titleLines,
    group,
    key: true,
    layer: layerStart + 2,
  });
  if (detailLines.length) {
    const detailId = idPrefix.startsWith('card-') && input.bullet
      ? `card-points-${idPrefix.replace(/^card-/, '')}`
      : `step-detail-${idPrefix.replace(/^card-/, '')}`;
    elements.push({
      id: detailId,
      kind: 'text',
      x: textX,
      y: detailTop,
      w: textW,
      h: Math.min(detailH, Math.max(1, y + h - padding - detailTop)),
      animation: rich ? 'fade' : 'fade',
      style: { fontSize: detailFont, color: palette.muted, align: 'left' },
      text: lines.join(' '),
      textLines: detailLines,
      group,
      layer: layerStart + 3,
    });
  }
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

/** Render the static PPT preview PNG (one representative motion-engine frame). */
export async function buildPptPreviewPng(
  timeline: MotionTimeline,
  outFile: string,
  _outDir?: string,
  _shotId?: string,
): Promise<void> {
  await renderTimelinePreview(timeline, outFile);
}
