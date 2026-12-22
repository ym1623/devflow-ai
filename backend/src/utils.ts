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

function subtitleCharUnits(char: string): number {
  if (/\s/.test(char)) return 0.35;
  if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1.02;
  return 0.6;
}

function subtitleUnits(text: string): number {
  let total = 0;
  for (const char of text) total += subtitleCharUnits(char);
  return total;
}

/**
 * Strict subtitle wrapping for burned-in ASS captions: every line fits within
 * maxUnits (CJK em-width) and closing punctuation stays attached to its
 * preceding character so no line starts with punctuation. Long narration is
 * split into sequential cues of at most maxLines lines so text is never
 * concatenated into an overflowing last line (T-57 P1).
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
  const lang = language === 'en' ? 'en' : language === 'zh' ? 'zh' : detectLanguage(clean);
  let tokens: string[] = [];
  if (lang === 'en') {
    tokens = clean.split(' ').filter(Boolean);
  } else {
    for (const char of clean) {
      if (SUBTITLE_CLOSING_PUNCT.test(char) && tokens.length) {
        let index = tokens.length - 1;
        while (index >= 0 && tokens[index] === ' ') index -= 1;
        if (index >= 0) {
          tokens[index] += char;
          continue;
        }
      }
      tokens.push(char);
    }
  }
  const lines: string[] = [];
  let lineTokens: string[] = [];
  let lineUnits = 0;
  const flush = () => {
    const joined = lang === 'en' ? lineTokens.join(' ').trim() : lineTokens.join('').trim();
    if (joined) lines.push(joined);
    lineTokens = [];
    lineUnits = 0;
  };
  for (const rawToken of tokens) {
    const token = lang === 'en' ? rawToken : rawToken;
    if (lang === 'zh' && token === ' ' && !lineTokens.length) continue;
    const tokenUnits = subtitleUnits(token);
    if (lineTokens.length && lineUnits + tokenUnits > limit + 1e-6) {
      flush();
      if (lang === 'zh' && token === ' ') continue;
    }
    if (tokenUnits > limit && !lineTokens.length) {
      // Very long single token: split by characters so no line overflows.
      let chunk = '';
      let chunkUnits = 0;
      for (const char of token) {
        const unit = subtitleCharUnits(char);
        if (chunk && chunkUnits + unit > limit + 1e-6) {
          lines.push(chunk);
          chunk = '';
          chunkUnits = 0;
        }
        chunk += char;
        chunkUnits += unit;
      }
      if (chunk) lines.push(chunk);
      continue;
    }
    lineTokens.push(token);
    lineUnits += tokenUnits;
  }
  flush();
  const perCue = Math.max(1, Math.floor(maxLines) || 3);
  const cues: string[][] = [];
  for (let index = 0; index < lines.length; index += perCue) {
    cues.push(lines.slice(index, index + perCue));
  }
  return cues;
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
