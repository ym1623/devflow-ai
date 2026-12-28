/**
 * T-48/T-51 MotionTimeline data contract and pure layout/timing helpers.
 *
 * Safe-area geometry mirrors `media.ts` (`ratioSize`/`titleLayout`) so the
 * motion engine never covers the ASS title, conservative PiP or subtitle band.
 */
import { createHash } from 'node:crypto';
import type { Ratio } from './types.ts';

export type StoryboardKind = 'hand-drawn' | 'ppt-steps' | 'ppt-compare-cards' | 'ppt-metrics' | 'ppt-quote' | 'ppt-matrix' | 'custom';
export type MotionStyleResolved = 'business' | 'sketch';
export type MotionLevelResolved = 'basic' | 'rich';
export type ElementAnimation =
  | 'none'
  | 'fade'
  | 'slide-up'
  | 'slide-left'
  | 'slide-right'
  | 'scale-in'
  | 'wipe'
  | 'typewriter'
  | 'highlight'
  | 'underline'
  | 'pulse'
  | 'count-up'
  | 'progress'
  | 'arrow-draw'
  | 'path-draw'
  | 'stamp';
export type ShotTransition = 'fade' | 'slide' | 'zoom' | 'wipe';

export const ELEMENT_ANIMATIONS: ElementAnimation[] = [
  'none', 'fade', 'slide-up', 'slide-left', 'slide-right', 'scale-in', 'wipe',
  'typewriter', 'highlight', 'underline', 'pulse', 'count-up', 'progress',
  'arrow-draw', 'path-draw', 'stamp',
];
export const SHOT_TRANSITIONS: ShotTransition[] = ['fade', 'slide', 'zoom', 'wipe'];

export interface MotionElementStyle {
  color?: string;
  accent?: string;
  fill?: string;
  fillEnd?: string;
  fontScale?: number;
  fontSize?: number;
  lineHeight?: number;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  radius?: number;
  border?: string;
  borderWidth?: number;
  shadow?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetY?: number;
  glow?: string;
  glowBlur?: number;
  activeBorder?: string;
  activeBorderWidth?: number;
  bulletColor?: string;
  bulletInset?: number;
  unitFontSize?: number;
  shape?: 'circle' | 'pill';
}

export interface MotionElementBase {
  id: string;
  kind: 'background' | 'image' | 'shape' | 'text' | 'badge' | 'metric' | 'line' | 'arrow' | 'character';
  layer: number;
  x: number;
  y: number;
  w: number;
  h: number;
  at: number;
  duration: number;
  hold: number;
  animation: ElementAnimation;
  style?: MotionElementStyle;
  text?: string;
  textLines?: string[];
  asset?: string;
  value?: number;
  unit?: string;
  activeFrom?: number;
  activeTo?: number;
  emphasis?: ElementAnimation;
  emphasisAt?: number;
  emphasisDuration?: number;
  exitAnimation?: ElementAnimation;
  safe?: boolean;
  /** optional frame sequence for the character loop (relative to layers-dir) */
  framesDir?: string;
  frames?: number;
  frameFps?: number;
  /** logical timing group used for stagger validation */
  group?: number;
  /** custom upload Ken Burns transform */
  kenBurns?: { fromScale: number; toScale: number; panX: number; panY: number };
}

export interface MotionTimeline {
  version: 1;
  projectId: string;
  shotId: string;
  kind: StoryboardKind;
  style: MotionStyleResolved;
  motionLevel: MotionLevelResolved;
  width: number;
  height: number;
  fps: 25;
  seed: number;
  window: { start: number; end: number; duration: number };
  background: {
    color: string;
    glow?: { color: string; alpha: number; cx?: number; cy?: number; rx?: number; ry?: number };
  };
  elements: MotionElementBase[];
  transition?: { in: ShotTransition; out: ShotTransition };
  meta: {
    scene?: string;
    template?: string;
    custom?: boolean;
    labels?: string[];
    expression?: string;
    sourceHash?: string;
    templateVersion?: number;
  };
}

export interface SafeRect {
  x: number;
  y: number;
  w: number;
  h: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface SafeArea {
  canvas: SafeRect;
  title: SafeRect;
  pip: SafeRect;
  subtitle: SafeRect;
  margin: number;
  gap: number;
  subtitleMargin: number;
  subtitleFontSize: number;
  subtitleLineHeight: number;
  subtitleLines: number;
}

export interface LayerAssetElement {
  id: string;
  kind: string;
  file: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  labelIndex?: number;
}

export interface LayerAssetManifest {
  version: 1;
  scene: string;
  base: { file: string; width: number; height: number };
  elements: LayerAssetElement[];
  /** optional 36-frame character loop copied under `<layersDir>/<dir>/` */
  characterFrames?: { dir: string; frames: number; fps: number; x: number; y: number; w: number; h: number };
}

/** Default per-scene element animation mapping (all 20 hand-drawn scenes). */
export const SCENE_ELEMENT_ANIMATIONS: Record<string, Record<string, ElementAnimation>> = {
  steps: { stairs: 'wipe', flag: 'slide-up' },
  pit: { pit: 'wipe', arrow: 'arrow-draw' },
  toolbox: { chest: 'slide-up', tools: 'fade' },
  chart: { axes: 'fade', curve: 'path-draw' },
  clock: { clock: 'wipe', hands: 'pulse' },
  bulb: { bulb: 'scale-in', rays: 'pulse' },
  scale: { scale: 'slide-up', beam: 'wipe' },
  target: { target: 'pulse', arrow: 'arrow-draw' },
  bridge: { bridge: 'path-draw', planks: 'wipe' },
  loop: { loop: 'path-draw' },
  magnifier: { magnifier: 'slide-left', lens: 'pulse' },
  filter: { funnel: 'wipe' },
  door: { door: 'scale-in', arrow: 'arrow-draw' },
  stack: { stack: 'slide-up' },
  split: { paths: 'path-draw' },
  conveyor: { belt: 'slide-left', boxes: 'slide-up' },
  mail: { mailbox: 'slide-up' },
  magnet: { magnet: 'pulse' },
  ladder: { ladder: 'wipe' },
  gear: { gear: 'pulse' },
};

const CANVAS_PRESETS: Record<Ratio, Record<'720p' | '1080p', { width: number; height: number; subtitleMargin: number; fontScale: number }>> = {
  '9:16': {
    '1080p': { width: 1080, height: 1920, subtitleMargin: 360, fontScale: 1 },
    '720p': { width: 720, height: 1280, subtitleMargin: 240, fontScale: 2 / 3 },
  },
  '16:9': {
    '1080p': { width: 1920, height: 1080, subtitleMargin: 96, fontScale: 0.8 },
    '720p': { width: 1280, height: 720, subtitleMargin: 64, fontScale: 0.8 * 2 / 3 },
  },
  '1:1': {
    '1080p': { width: 1080, height: 1080, subtitleMargin: 160, fontScale: 0.92 },
    '720p': { width: 720, height: 720, subtitleMargin: 107, fontScale: 0.92 * 2 / 3 },
  },
};

function rect(x: number, y: number, w: number, h: number): SafeRect {
  return { x, y, w, h, width: w, height: h, right: x + w, bottom: y + h };
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

interface TitleMetrics {
  left: number;
  right: number;
  top: number;
  fontSize: number;
  pipLeft: number;
  pipWidth: number;
  gap: number;
}

function titleMetrics(ratio: Ratio, resolution: '720p' | '1080p'): { size: { width: number; height: number; subtitleMargin: number; fontScale: number }; title: TitleMetrics } {
  const size = CANVAS_PRESETS[ratio][resolution];
  const pipWidth = Math.round(size.width * (ratio === '16:9' ? 0.15 : 0.20));
  const pipMargin = Math.round(size.width * 0.028);
  const gap = Math.max(8, Math.round(size.width * 0.012));
  const left = Math.round(72 * size.fontScale);
  const pipLeft = size.width - pipWidth - pipMargin;
  const right = Math.max(left + Math.round(220 * size.fontScale), pipLeft - gap);
  const fontSize = Math.round(54 * size.fontScale);
  const top = Math.round(90 * size.fontScale);
  return { size, title: { left, right, top, fontSize, pipLeft, pipWidth, gap } };
}

export function safeArea(ratio: Ratio = '9:16', resolution: '720p' | '1080p' = '1080p'): SafeArea {
  const { size, title } = titleMetrics(ratio, resolution);
  const gap = title.gap;
  const margin = Math.round(size.width * 0.04);
  const titleRect = rect(title.left, title.top, title.right - title.left, Math.round(title.fontSize * 3.2));
  // Conservative PiP union across the built-in (4:3) and photo-driver
  // (source-aspect) overlays; keep the 20%-wide envelope used by the
  // historical title-safe guard so all render paths stay covered.
  const pipMargin = Math.round(size.width * 0.028);
  const builtinPipW = Math.round(size.width * (ratio === '16:9' ? 0.115 : ratio === '1:1' ? 0.17 : 0.20));
  const builtinPipH = Math.round((builtinPipW * 4) / 3);
  const builtinPipY = Math.round(size.height * 0.055);
  const driverPipW = Math.round(size.width * (ratio === '16:9' ? 0.15 : 0.20));
  const driverPipH = Math.round((driverPipW * size.height) / size.width);
  const driverPipY = Math.round(size.height * 0.05);
  const pipW = Math.max(builtinPipW, driverPipW, Math.round(size.width * 0.20));
  const pipH = Math.max(builtinPipH, driverPipH);
  const pipX = size.width - pipW - pipMargin;
  const pipY = Math.min(builtinPipY, driverPipY);
  const pipRect = rect(pipX - gap, pipY - gap, size.width - (pipX - gap), pipH + gap * 2);
  // ASS subtitles are bottom-aligned with MarginV=subtitleMargin; reserve the
  // margin plus up to three rendered subtitle lines so cards/footers/hand-drawn
  // elements never sit under real 3-line subtitles.
  const subtitleFontSize = Math.round(58 * size.fontScale);
  const subtitleLineHeight = Math.ceil(subtitleFontSize * 1.25);
  const subtitleLines = 3;
  const subtitleTop = Math.max(0, size.height - size.subtitleMargin - subtitleLineHeight * subtitleLines);
  const subtitle = rect(0, subtitleTop, size.width, size.height - subtitleTop);
  return {
    canvas: rect(0, 0, size.width, size.height),
    title: titleRect,
    pip: pipRect,
    subtitle,
    margin,
    gap,
    subtitleMargin: size.subtitleMargin,
    subtitleFontSize,
    subtitleLineHeight,
    subtitleLines,
  };
}

/** Safe content box below title/PiP and above the 3-line subtitle band. */
export function safeContentBox(area: SafeArea, gap = area.gap): SafeRect {
  const x = area.margin;
  const y = Math.max(area.title.bottom, area.pip.bottom) + gap;
  const w = Math.max(1, area.canvas.width - area.margin * 2);
  const h = Math.max(1, area.subtitle.y - gap - y);
  return rect(x, y, w, h);
}

function canvasKind(width: number, height: number): { ratio: Ratio; resolution: '720p' | '1080p' } {
  const ratio: Ratio = width > height * 1.2 ? '16:9' : Math.abs(width - height) < 8 ? '1:1' : '9:16';
  const resolution: '720p' | '1080p' = (height === 720 || height === 1280 || (ratio === '1:1' && width === 720)) ? '720p' : '1080p';
  return { ratio, resolution };
}

export function intersects(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function charWidthEm(char: string): number {
  if (/\s/.test(char)) return 0.35;
  if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1.02;
  return 0.6;
}

export function measureTextWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const char of String(text || '')) width += charWidthEm(char);
  return width * fontSize;
}

function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let word = '';
  for (const char of text) {
    if (/[A-Za-z0-9]/.test(char)) {
      word += char;
      continue;
    }
    if (word) {
      tokens.push(word);
      word = '';
    }
    tokens.push(char);
  }
  if (word) tokens.push(word);
  return tokens;
}

export function wrapElementText(
  text: string,
  options: { width: number; height?: number; fontScale?: number; fontSize?: number; maxLines?: number; lineHeight?: number },
): string[] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const fontSize = Math.max(8, options.fontSize ?? Math.round(22 * (options.fontScale ?? 1)));
  const lineHeight = options.lineHeight ?? fontSize * 1.35;
  const maxWidth = Math.max(1, options.width);
  const heightLines = options.height ? Math.max(1, Math.floor(options.height / lineHeight)) : Infinity;
  const maxLines = Math.max(1, Math.min(options.maxLines ?? 3, heightLines === Infinity ? (options.maxLines ?? 3) : heightLines));
  const tokens = tokenize(clean);
  const closingPunctuation = /^[，。！？、；：,.!?;:…）」』】》”’]$/;
  const lines: string[] = [];
  let current = '';

  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) lines.push(trimmed);
    current = '';
  };

  for (const token of tokens) {
    if (!current && token === ' ') continue;
    const tokenWidth = measureTextWidth(token, fontSize);
    if (current && measureTextWidth(current + token, fontSize) > maxWidth) {
      if (closingPunctuation.test(token) && [...current].length > 1) {
        const chars = [...current];
        const carry = chars.pop() || '';
        current = chars.join('');
        flush();
        current = carry + token;
        continue;
      }
      flush();
      if (token === ' ') continue;
    }
    if (tokenWidth > maxWidth) {
      for (const char of token) {
        if (current && measureTextWidth(current + char, fontSize) > maxWidth) flush();
        current += char;
      }
      continue;
    }
    current += token;
  }
  flush();
  if (lines.length <= maxLines) return lines;

  const head = lines.slice(0, maxLines - 1);
  let rest = lines.slice(maxLines - 1).join('');
  const ellipsis = '…';
  while (rest && measureTextWidth(rest + ellipsis, fontSize) > maxWidth) rest = rest.slice(0, -1);
  head.push(`${rest}${ellipsis}`);
  return head;
}

export function sentenceSegments(text: string, duration: number): { text: string; start: number; end: number }[] {
  const total = Math.max(0.2, Number.isFinite(duration) ? duration : 4);
  const clean = String(text || '').trim();
  if (!clean) return [{ text: '', start: 0, end: roundTo(total, 3) }];
  let parts = clean.split(/(?<=[。！？!?；;])/).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= 1) {
    const comma = clean.split(/[，,、]/).map((part) => part.trim()).filter(Boolean);
    if (comma.length >= 2) parts = comma;
  }
  if (parts.length <= 1) parts = [clean];
  const weights = parts.map((part) => {
    let weight = 0;
    for (const char of part.replace(/\s+/g, '')) {
      if (/[A-Za-z0-9]/.test(char)) weight += 0.55;
      else if (/[\u2e80-\u9fff]/.test(char)) weight += 1;
      else weight += 0.25;
    }
    return Math.max(0.5, weight);
  });
  const sum = weights.reduce((acc, value) => acc + value, 0) || 1;
  const minDuration = Math.min(0.4, total / parts.length);
  let durations = weights.map((weight) => Math.max(minDuration, (weight / sum) * total));
  const scale = total / durations.reduce((acc, value) => acc + value, 0);
  durations = durations.map((value) => value * scale);
  if (total / parts.length >= 0.4) {
    for (let iteration = 0; iteration < 6; iteration++) {
      let deficit = 0;
      durations = durations.map((value) => {
        if (value < 0.4) {
          deficit += 0.4 - value;
          return 0.4;
        }
        return value;
      });
      if (deficit <= 1e-6) break;
      const flex = durations.map((value) => Math.max(0, value - 0.4));
      const flexTotal = flex.reduce((acc, value) => acc + value, 0);
      if (flexTotal <= 1e-6) break;
      durations = durations.map((value, index) => value - flex[index] * (deficit / flexTotal));
    }
  }
  let cursor = 0;
  const segments: { text: string; start: number; end: number }[] = [];
  for (let index = 0; index < parts.length; index++) {
    const end = index === parts.length - 1 ? total : Math.min(total, cursor + durations[index]);
    segments.push({ text: parts[index], start: roundTo(cursor, 3), end: roundTo(end, 3) });
    cursor = end;
  }
  return segments;
}

export interface ElementTimingItem {
  id: string;
  key?: boolean;
  group?: number;
  /** optional sentence index for alignment; defaults to group */
  segment?: number;
}

export interface ElementTimingResult {
  id: string;
  at: number;
  duration: number;
  hold: number;
  group: number;
}

export interface TimingIssue {
  code: string;
  elementId?: string;
  message: string;
}

export function buildElementTimings(
  items: ElementTimingItem[],
  segments: { text: string; start: number; end: number }[],
  options: { start: number; end: number; level: 'basic' | 'rich'; stagger?: number },
): { timings: ElementTimingResult[]; issues: TimingIssue[] } {
  const duration = Math.max(0.2, options.end - options.start);
  const segsTotal = Math.max(1e-6, segments.length ? segments[segments.length - 1].end : duration);
  const scale = duration / segsTotal;
  const level = options.level === 'basic' ? 'basic' : 'rich';
  const stagger = Math.min(0.4, Math.max(0.15, options.stagger ?? (level === 'basic' ? 0.15 : 0.2)));
  const issues: TimingIssue[] = [];
  const groupCounts = new Map<number, number>();
  for (const item of items) {
    const group = item.group ?? 0;
    groupCounts.set(group, (groupCounts.get(group) || 0) + 1);
  }
  const groupPositions = new Map<number, number>();
  const groupSteps = new Map<number, number>();
  const groupStarts = new Map<number, number>();
  const timings: ElementTimingResult[] = [];
  for (const item of items) {
    const group = item.group ?? 0;
    const positionInGroup = groupPositions.get(group) || 0;
    groupPositions.set(group, positionInGroup + 1);
    const segIndex = Math.min(
      Math.max(0, typeof item.segment === 'number' ? item.segment : group),
      Math.max(0, segments.length - 1),
    );
    const seg = segments.length
      ? segments[segIndex]
      : { start: 0, end: segsTotal };
    const target = Math.max(0, Math.min(duration, (seg.start || 0) * scale));
    const count = groupCounts.get(group) || 1;
    let step = groupSteps.get(group);
    if (step === undefined) {
      step = stagger;
      if (count > 1) {
        const maxSpan = duration >= 2
          ? Math.max(0, duration - 1.3 - target)
          : Math.max(0, duration - 0.2 - target);
        const fit = maxSpan / (count - 1);
        if (fit < step) step = Math.max(0.15, Math.floor(fit * 100) / 100);
      }
      groupSteps.set(group, step);
      let start = target;
      if (count > 1) {
        const maxLast = duration >= 2 ? Math.max(0, duration - 1.3) : Math.max(0, duration - 0.2);
        const lastAt = target + step * (count - 1);
        if (lastAt > maxLast) start = Math.max(0, target - (lastAt - maxLast));
      }
      groupStarts.set(group, start);
    }
    const groupStart = groupStarts.get(group) ?? target;
    let at = groupStart + positionInGroup * step;
    at = Math.max(0, Math.min(at, Math.max(0, duration - 0.2)));
    let hold = Math.max(0, duration - at - 0.1);
    if (hold < 1.2 - 1e-6) {
      if (duration >= 2) {
        issues.push({
          code: 'short_hold',
          elementId: item.id,
          message: `元素 ${item.id} 在 ${duration.toFixed(2)}s 窗口内保持时间不足 1.2s（${hold.toFixed(2)}s）`,
        });
      } else {
        issues.push({
          code: 'short_window',
          elementId: item.id,
          message: `元素 ${item.id} 在 ${duration.toFixed(2)}s 短窗口内保持时间不足 1.2s（${hold.toFixed(2)}s）`,
        });
      }
    }
    if (item.key && Math.abs(at - target) > 1.0) {
      issues.push({
        code: 'key_alignment',
        elementId: item.id,
        message: `关键元素 ${item.id} 与对应句首偏差超过 1.0s`,
      });
    }
    timings.push({
      id: item.id,
      at: roundTo(at, 3),
      duration: roundTo(Math.min(level === 'basic' ? 0.35 : 0.45, Math.max(0.2, duration / 3)), 3),
      hold: roundTo(Math.max(0, hold), 3),
      group,
    });
  }
  return { timings, issues };
}

export function resolveMotionStyle(
  style: string | undefined | null,
  kind: StoryboardKind,
): MotionStyleResolved {
  if (style === 'business' || style === 'sketch') return style;
  return String(kind).startsWith('ppt-') ? 'business' : 'sketch';
}

export function motionSeed(
  projectId: string,
  shotId: string,
  kind: StoryboardKind | string,
  labels: string[] = [],
  expression = 'blank',
  style = 'auto',
): number {
  const seedText = [projectId, shotId, kind, labels.map(String).join('/'), expression || 'blank', style || 'auto'].join('|');
  const hex = cryptoHash(seedText);
  const value = Number.parseInt(hex.slice(0, 8), 16) >>> 0;
  return value % 2_000_000_000;
}

function cryptoHash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
}

export function motionTimelineKey(timeline: MotionTimeline, engineHash = ''): string {
  const hash = createHash('sha256');
  hash.update('storyboard-v1|');
  hash.update(engineHash || '');
  hash.update('|');
  hash.update(canonicalJson(timeline));
  return hash.digest('hex').slice(0, 40);
}

export function validateTimeline(
  timeline: MotionTimeline,
  _opts: { safe?: boolean } = {},
): { ok: boolean; issues: TimingIssue[] } {
  const issues: TimingIssue[] = [];
  const push = (code: string, message: string, elementId?: string) => issues.push({ code, elementId, message });
  if (!timeline || typeof timeline !== 'object') {
    push('invalid_timeline', 'timeline 必须为对象');
    return { ok: false, issues };
  }
  if (timeline.version !== 1) push('invalid_version', 'timeline.version 必须为 1');
  if (timeline.style !== 'business' && timeline.style !== 'sketch') {
    push('invalid_style', `timeline.style ${String(timeline.style)} 无效`);
  }
  const width = Number(timeline.width);
  const height = Number(timeline.height);
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    push('invalid_canvas', 'timeline 宽高无效');
    return { ok: false, issues };
  }
  if (!Array.isArray(timeline.elements)) {
    push('invalid_elements', 'timeline.elements 必须为数组');
    return { ok: false, issues };
  }
  if (timeline.elements.length > 60) push('too_many_elements', `元素数量 ${timeline.elements.length} 超过 60`);
  if (timeline.transition) {
    if (!SHOT_TRANSITIONS.includes(timeline.transition.in)) push('invalid_transition', '无效的入场转场');
    if (!SHOT_TRANSITIONS.includes(timeline.transition.out)) push('invalid_transition', '无效的退场转场');
  }
  const { ratio, resolution } = canvasKind(width, height);
  const area = safeArea(ratio, resolution);
  const zones = [area.title, area.pip, area.subtitle];
  const seen = new Set<string>();
  const windowDuration = Number(timeline.window?.duration) || 0;
  for (const element of timeline.elements) {
    if (!element || typeof element !== 'object') {
      push('invalid_element', '元素必须为对象');
      continue;
    }
    if (!element.id) push('invalid_element', '元素缺少 id');
    else if (seen.has(element.id)) push('duplicate_element_id', `元素 id 重复：${element.id}`, element.id);
    else seen.add(element.id);
    if (!ELEMENT_ANIMATIONS.includes(element.animation)) {
      push('invalid_animation', `元素 ${element.id} 动画 ${String(element.animation)} 无效`, element.id);
    }
    if (element.emphasis && !ELEMENT_ANIMATIONS.includes(element.emphasis)) {
      push('invalid_animation', `元素 ${element.id} 强调动画无效`, element.id);
    }
    if (element.exitAnimation && !ELEMENT_ANIMATIONS.includes(element.exitAnimation)) {
      push('invalid_animation', `元素 ${element.id} 退场动画无效`, element.id);
    }
    if (element.style?.lineHeight !== undefined) {
      const lh = Number(element.style.lineHeight);
      if (!Number.isFinite(lh) || lh < 0.8 || lh > 2.2) {
        push('invalid_line_height', `元素 ${element.id} lineHeight 无效`, element.id);
      }
    }
    if (element.activeFrom !== undefined || element.activeTo !== undefined) {
      const from = Number(element.activeFrom);
      const to = element.activeTo === undefined ? from : Number(element.activeTo);
      const outOfWindow = windowDuration > 0 && to > windowDuration + 1e-6;
      if (!Number.isFinite(from) || from < 0 || !Number.isFinite(to) || to < from || outOfWindow) {
        push('invalid_active_range', `元素 ${element.id} active 区间无效`, element.id);
      }
    }
    const x = Number(element.x);
    const y = Number(element.y);
    const w = Number(element.w);
    const h = Number(element.h);
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) {
      push('invalid_bounds', `元素 ${element.id} 坐标/尺寸无效`, element.id);
      continue;
    }
    if (element.kind !== 'background' && (x < -1 || y < -1 || x + w > width + 1 || y + h > height + 1)) {
      push('out_of_bounds', `元素 ${element.id} 超出画布`, element.id);
    }
    if (element.safe !== false && element.kind !== 'background') {
      if (x < area.margin || y < area.margin || x + w > width - area.margin || y + h > height - area.margin) {
        push('safe_margin', `元素 ${element.id} 超出 ${Math.round((area.margin / width) * 100)}% 画布边距`, element.id);
      }
      for (const zone of zones) {
        if (intersects({ x, y, w, h }, zone)) {
          push('safe_area_overlap', `元素 ${element.id} 侵入安全区`, element.id);
          break;
        }
      }
    }
    if (element.textLines || (element.kind === 'text' && element.text && !element.asset)) {
      const lines = element.textLines || [String(element.text || '')];
      const fontSize = Math.max(8, Number(element.style?.fontSize) || Math.round(width * 0.028 * (Number(element.style?.fontScale) || 1)));
      const lhFactor = Number(element.style?.lineHeight);
      const lineHeight = fontSize * (Number.isFinite(lhFactor) && lhFactor > 0 ? lhFactor : 1.35);
      const bulletInset = Number(element.style?.bulletInset);
      const bulletGuard = Number.isFinite(bulletInset) && bulletInset > 0 ? bulletInset + 4 : 0;
      const textWidthLimit = w - 6 - bulletGuard;
      if (lines.some((line) => measureTextWidth(line, fontSize) > textWidthLimit) || lines.length * lineHeight > h + 2) {
        push('text_overflow', `元素 ${element.id} 文本溢出`, element.id);
      }
    }
    if (Number(element.at) < 0 || Number(element.duration) < 0 || Number(element.hold) < 0) {
      push('invalid_timing', `元素 ${element.id} 时间参数为负`, element.id);
    }
    if (windowDuration > 0 && Number.isFinite(Number(element.hold)) && Number(element.hold) < 1.2 - 1e-6 && windowDuration >= 2) {
      push('short_hold', `元素 ${element.id} 保持时间不足 1.2s`, element.id);
    }
  }
  const groups = new Map<number, { id: string; at: number }[]>();
  for (const element of timeline.elements) {
    if (typeof element.group === 'number' && Number.isFinite(element.group)) {
      const list = groups.get(element.group) || [];
      list.push({ id: element.id, at: Number(element.at) || 0 });
      groups.set(element.group, list);
    }
  }
  for (const [group, list] of groups) {
    const sorted = [...list].sort((a, b) => a.at - b.at);
    for (let index = 1; index < sorted.length; index++) {
      const delta = sorted[index].at - sorted[index - 1].at;
      if (delta < 0.149 || delta > 0.401) {
        push('stagger_out_of_range', `同组元素 ${sorted[index - 1].id}/${sorted[index].id} 错峰 ${delta.toFixed(2)}s 不在 0.15-0.4s`, sorted[index].id);
      }
    }
    void group;
  }
  return { ok: issues.length === 0, issues };
}
