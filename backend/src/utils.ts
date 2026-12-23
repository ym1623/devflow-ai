import { randomUUID } from 'node:crypto';

export function id(prefix = ''): string {
  return (prefix ? prefix + '_' : '') + randomUUID().replace(/-/g, '').slice(0, 12);
}

export type Language = 'zh' | 'en';

/** Chinese-friendly character count: CJK chars + latin words. */
export function countChars(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (text.match(/[a-zA-Z0-9]+/g) || []).length;
  const punct = (text.match(/[，。！？、；：""''（）《》…—]/g) || []).length;
  return cjk + latin + Math.round(punct * 0.2);
}

/** Count English words (letters/digits with optional inner apostrophes). */
export function countWords(text: string): number {
  return (String(text || '').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
}

/** Detect whether a line is primarily Chinese or English. */
export function detectLanguage(text: string): Language {
  const value = String(text || '');
  const cjk = (value.match(/[\u4e00-\u9fa5]/g) || []).length;
  const words = countWords(value);
  if (cjk === 0 && words > 0) return 'en';
  if (words === 0) return 'zh';
  return cjk >= words * 0.5 ? 'zh' : 'en';
}

/** Rough speaking duration in seconds at a natural pace (zh chars or en words). */
export function estimateSeconds(text: string, speed = 1, language: Language | 'auto' = 'zh'): number {
  const lang = language === 'auto' ? detectLanguage(text) : language;
  if (lang === 'en') {
    const words = countWords(text);
    return Math.max(1.2, round1((words / 2.6) * (1 / speed) + 0.35));
  }
  const chars = countChars(text);
  return Math.max(1.2, round1((chars / 4.6) * (1 / speed) + 0.35));
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function slugify(text: string): string {
  return text
    .trim()
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'untitled';
}

/** Split long Chinese text into subtitle lines of a maximum width. */
export function wrapText(text: string, maxChars: number, maxLines = 3): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const lines: string[] = [];
  let current = '';
  for (const char of clean) {
    current += char;
    const width = countChars(current);
    if (width >= maxChars && /[，。！？、；：,.!?;:]/.test(char)) {
      lines.push(current.trim());
      current = '';
    } else if (width >= maxChars + 4) {
      lines.push(current.trim());
      current = '';
    }
  }
  if (current.trim()) lines.push(current.trim());
  // never start a subtitle line with punctuation
  for (let index = 1; index < lines.length; index++) {
    while (lines[index] && /^[，。！？、；：,.!?;:…]/.test(lines[index]) && countChars(lines[index - 1]) < maxChars + 6) {
      lines[index - 1] += lines[index][0];
      lines[index] = lines[index].slice(1).trimStart();
    }
  }
  const cleaned = lines.filter(Boolean);
  if (cleaned.length <= maxLines) return cleaned;
  const head = cleaned.slice(0, maxLines - 1);
  head.push(cleaned.slice(maxLines - 1).join(''));
  return head;
}

/** Approximate visual width of English text in CJK-character units. */
function latinUnits(text: string): number {
  let width = 0;
  for (const char of text) {
    if (/\s/.test(char)) width += 0.34;
    else if (/[A-Z]/.test(char)) width += 0.68;
    else if (/[a-z0-9]/.test(char)) width += 0.58;
    else width += 0.38;
  }
  return width;
}

/**
 * Word-boundary wrapping for English subtitles. `maxUnits` uses the same unit
 * passed to wrapText (one CJK glyph = 1 unit); Latin glyphs are narrower, so
 * the same pixel width fits roughly 1.7× as many characters.
 */
export function wrapEnglish(text: string, maxUnits: number, maxLines = 3): string[] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const limit = Math.max(4, maxUnits);
  const lines: string[] = [];
  let current = '';
  let width = 0;
  const flush = () => {
    if (current.trim()) lines.push(current.trim());
    current = '';
    width = 0;
  };
  const splitLongWord = (word: string) => {
    flush();
    let piece = '';
    for (const char of word) {
      if (piece && latinUnits(piece + char) > limit) {
        lines.push(piece);
        piece = char;
      } else {
        piece += char;
      }
    }
    if (piece) {
      current = piece;
      width = latinUnits(piece);
    }
  };
  for (const word of clean.split(' ')) {
    if (!word) continue;
    const wordWidth = latinUnits(word);
    if (wordWidth > limit) {
      splitLongWord(word);
      continue;
    }
    if (!current) {
      current = word;
      width = wordWidth;
      continue;
    }
    if (width + 0.34 + wordWidth <= limit) {
      current += ` ${word}`;
      width += 0.34 + wordWidth;
    } else {
      flush();
      current = word;
      width = wordWidth;
    }
  }
  flush();
  if (lines.length <= maxLines) return lines;
  const head = lines.slice(0, maxLines - 1);
  head.push(lines.slice(maxLines - 1).join(' '));
  return head;
}

/** Language-aware subtitle wrapping (CJK char breaks vs English word breaks). */
export function wrapSubtitle(text: string, maxUnits: number, maxLines = 3, language: Language = 'zh'): string[] {
  const lang = language === 'en' ? 'en' : language === 'zh' ? 'zh' : detectLanguage(text);
  return lang === 'en' ? wrapEnglish(text, maxUnits, maxLines) : wrapText(text, maxUnits, maxLines);
}

const SUBTITLE_CLOSING_PUNCT = /^[，。！？、；：,.!?;:…）】》」』”’]$/;
const SUBTITLE_PROTECTED_TOKEN = /^(?:[A-Za-z0-9]+(?:[–—\-./:+%][A-Za-z0-9]+)*|[零一二三四五六七八九十百千万两0-9]+(?:到[零一二三四五六七八九十百千万两0-9]+)?(?:分钟|小时|秒钟?|天|周|个月|月|年|步|组|个|次|件|条|套|岁|位|倍|元|块|万|千|百)?)/;

function subtitleCharUnits(char: string): number {
  if (/\s/.test(char)) return 0.35;
  if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1.02;
  return 0.6;
}

export function subtitleUnits(text: string): number {
  let total = 0;
  for (const char of text) total += subtitleCharUnits(char);
  return total;
}

interface SubtitleToken {
  text: string;
  units: number;
}

function tokenizeSubtitle(clean: string): SubtitleToken[] {
  const tokens: SubtitleToken[] = [];
  const appendToken = (text: string) => {
    if (!text) return;
    tokens.push({ text, units: subtitleUnits(text) });
  };
  let index = 0;
  while (index < clean.length) {
    const char = clean[index];
    if (SUBTITLE_CLOSING_PUNCT.test(char) && tokens.length) {
      let target = tokens.length - 1;
      while (target >= 0 && /^\s+$/.test(tokens[target].text)) target -= 1;
      if (target >= 0) {
        tokens[target].text += char;
        tokens[target].units = subtitleUnits(tokens[target].text);
        index += 1;
        continue;
      }
    }
    if (/\s/.test(char)) {
      appendToken(' ');
      index += 1;
      continue;
    }
    const rest = clean.slice(index);
    const protectedMatch = rest.match(SUBTITLE_PROTECTED_TOKEN);
    if (protectedMatch) {
      appendToken(protectedMatch[0]);
      index += protectedMatch[0].length;
      continue;
    }
    appendToken(char);
    index += 1;
  }
  return tokens;
}

function lineText(tokens: SubtitleToken[]): string {
  return tokens.map((token) => token.text).join('').trim();
}

function lineUnits(tokens: SubtitleToken[]): number {
  return tokens.reduce((sum, token) => sum + token.units, 0);
}

function splitLongToken(token: SubtitleToken, limit: number): SubtitleToken[] {
  const chunks: SubtitleToken[] = [];
  let current = '';
  let currentUnits = 0;
  for (const char of token.text) {
    const unit = subtitleCharUnits(char);
    if (current && currentUnits + unit > limit + 1e-6) {
      chunks.push({ text: current, units: currentUnits });
      current = '';
      currentUnits = 0;
    }
    current += char;
    currentUnits += unit;
  }
  if (current) chunks.push({ text: current, units: currentUnits });
  return chunks;
}

/**
 * Strict subtitle wrapping for burned-in captions (T-57 P1):
 * - every line fits within maxUnits (CJK em-width; actual pixel width is
 *   validated by tests with the 86% column / >=56px side margins);
 * - punctuation stays attached to its preceding character;
 * - ASCII words and number/unit runs (AI, 3–5, 1080p, 三到五分钟) are not split;
 * - long narration splits into sequential cues of at most maxLines lines;
 * - short orphan last lines are rebalanced when tokens allow.
 */
export function wrapSubtitleCues(
  text: string,
  maxUnits: number,
  maxLines = 3,
  language: Language = 'zh',
): string[][] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const limit = Math.max(4, Number(maxUnits) || 15);
  void language;
  const rawTokens = tokenizeSubtitle(clean);
  const lineTokenGroups: SubtitleToken[][] = [];
  let current: SubtitleToken[] = [];
  let currentUnits = 0;
  const flush = () => {
    if (lineText(current)) lineTokenGroups.push(current);
    current = [];
    currentUnits = 0;
  };
  for (const token of rawTokens) {
    if (/^\s+$/.test(token.text) && !current.length) continue;
    if (token.units > limit + 1e-6) {
      flush();
      for (const chunk of splitLongToken(token, limit)) {
        if (lineText([chunk])) lineTokenGroups.push([chunk]);
      }
      continue;
    }
    if (current.length && currentUnits + token.units > limit + 1e-6) {
      flush();
      if (/^\s+$/.test(token.text)) continue;
    }
    current.push(token);
    currentUnits += token.units;
  }
  flush();
  const perCue = Math.max(1, Math.floor(maxLines) || 3);
  const cueGroups: SubtitleToken[][][] = [];
  for (let index = 0; index < lineTokenGroups.length; index += perCue) {
    const cue = lineTokenGroups.slice(index, index + perCue).map((line) => line.slice());
    // Avoid 1-2 char orphan last lines by pulling a trailing non-space token
    // from the previous line when it still fits and no whitespace is crossed.
    for (let lineIndex = cue.length - 1; lineIndex >= 1; lineIndex--) {
      let guard = 0;
      while (guard++ < 6) {
        const last = cue[lineIndex];
        const prev = cue[lineIndex - 1];
        const lastUnits = lineUnits(last);
        const lastChars = [...lineText(last)].length;
        if (lastChars > 2 && lastUnits >= 3) break;
        if (prev.length <= 2) break;
        const tail = prev[prev.length - 1];
        const head = last[0];
        if (/^\s+$/.test(tail.text) || (head && /^\s+$/.test(head.text))) break;
        if (lastUnits + tail.units > limit + 1e-6) break;
        prev.pop();
        last.unshift(tail);
        if (!lineText(prev)) {
          prev.push(last.shift()!);
          break;
        }
      }
    }
    cueGroups.push(cue.map((tokens) => tokens).filter((tokens) => lineText(tokens).length > 0));
  }
  return cueGroups
    .filter((cue) => cue.length > 0)
    .map((cue) => cue.map((tokens) => lineText(tokens)));
}

export interface SubtitleCueTiming {
  lines: string[];
  start: number;
  end: number;
}

/**
 * Allocate sequential cue windows within [start, end] proportional to text
 * length, raising short cues to at least minDuration when the shot has enough
 * total time. Cues never overlap and the last cue ends exactly at end.
 */
export function allocateSubtitleCueTimings(
  cues: string[][],
  start: number,
  end: number,
  minDuration = 0.8,
): SubtitleCueTiming[] {
  if (!cues.length) return [];
  const from = Math.max(0, Number(start) || 0);
  const to = Math.max(from, Number(end) || from);
  const total = to - from;
  const weights = cues.map((cue) => Math.max(1, [...cue.join('').replace(/\s+/g, '')].length));
  const weightSum = weights.reduce((sum, value) => sum + value, 0) || 1;
  let durations = weights.map((weight) => (total * weight) / weightSum);
  const targetMin = Math.max(0, Number(minDuration) || 0);
  if (cues.length > 1 && total >= targetMin * cues.length) {
    for (let guard = 0; guard < cues.length * 3; guard++) {
      const shortIndex = durations.findIndex((value) => value < targetMin - 1e-9);
      if (shortIndex < 0) break;
      const need = targetMin - durations[shortIndex];
      durations[shortIndex] = targetMin;
      const donors = durations
        .map((value, index) => ({ value, index }))
        .filter((item) => item.index !== shortIndex && item.value > targetMin + 1e-9)
        .sort((a, b) => b.value - a.value);
      let remaining = need;
      for (const donor of donors) {
        if (remaining <= 1e-9) break;
        const take = Math.min(remaining, donor.value - targetMin);
        durations[donor.index] -= take;
        remaining -= take;
      }
      if (remaining > 1e-9) {
        // Extremely constrained shot: fall back to an even split.
        durations = cues.map(() => total / cues.length);
        break;
      }
    }
  } else if (cues.length > 1 && total < targetMin * cues.length) {
    durations = cues.map(() => total / cues.length);
  }
  const result: SubtitleCueTiming[] = [];
  let cursor = from;
  for (let index = 0; index < cues.length; index++) {
    const cueEnd = index === cues.length - 1 ? to : Math.min(to, cursor + durations[index]);
    result.push({ lines: cues[index], start: cursor, end: cueEnd });
    cursor = cueEnd;
  }
  return result;
}

/**
 * Run `worker` over `items` with at most `limit` in flight. On the first
 * failure no new items are started; in-flight work settles before rejecting so
 * callers can clean up temp files safely.
 */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  if (!items.length) return;
  const concurrency = Math.max(1, Math.min(items.length, Math.floor(Number(limit) || 1)));
  let next = 0;
  let firstError: unknown = null;
  const run = async () => {
    while (!firstError) {
      const index = next++;
      if (index >= items.length) return;
      try {
        await worker(items[index], index);
      } catch (error) {
        if (!firstError) firstError = error;
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => run()));
  if (firstError) throw firstError;
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1) + '…';
}

/** Simple deterministic hash for stable pseudo-random choices. */
export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function pick<T>(items: T[], seed: number): T {
  return items[seed % items.length];
}

export function timeOfDay(): string {
  const h = new Date().getHours();
  if (h < 6) return '凌晨';
  if (h < 11) return '上午';
  if (h < 14) return '中午';
  if (h < 18) return '下午';
  return '晚上';
}
