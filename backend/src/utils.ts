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

/**
 * Attach a cache-busting `?v=` query to a media URL (replacing any previous
 * version). Rendered media keeps a stable path, so without versioning a CDN or
 * browser may keep serving the previous video after a re-render.
 */
export function withMediaVersion(url: string | null | undefined, version: string | number): string {
  if (!url) return '';
  const [base, query = ''] = String(url).split('?');
  const params = new URLSearchParams(query);
  params.set('v', String(version));
  return `${base}?${params.toString()}`;
}

/** Convert a public `/media/...` URL (with optional `?v=` query) to a relative file path. */
export function mediaFilePath(url: string | null | undefined): string {
  return String(url || '').split('?')[0].split('#')[0].replace(/^\/media\//, '');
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
const SUBTITLE_OPENING_PUNCT = /^[（【《「『“‘]$/;
const SUBTITLE_STRONG_END = /[。！？!?；;…]/;
const SUBTITLE_CLAUSE_END = /[，。！？、；：,.!?;:…]/;
const SUBTITLE_LINE_START_PUNCT = /^[，。！？、；：,.!?;:…）】》」』”’]/;
// V-01g generic numeric token model: number (ASCII/Chinese, decimals,
// thousands separators) + unit + range connector are one atomic token.
// These rules do not rely on the sample vocabulary table below.
const SUBTITLE_NUMBER_PATTERN = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万亿]+)`;
const SUBTITLE_UNIT_PATTERN = String.raw`(?:秒钟?|分钟|小时|天|周|个月|月|年|次|条|个|步|章|节|期|点|倍|元|块|万|千|百|%|％|℃|度|岁|位|件|套)`;
const SUBTITLE_RANGE_PATTERN = String.raw`(?:[-–—~～到至])`;
const SUBTITLE_TIME_TOKEN = /^\d{1,2}:\d{2}(?::\d{2})?/;
const SUBTITLE_CURRENCY_TOKEN = new RegExp(`^[¥￥$€£]${SUBTITLE_NUMBER_PATTERN}(?:${SUBTITLE_UNIT_PATTERN})?`);
const SUBTITLE_STEP_TOKEN = new RegExp(`^第${SUBTITLE_NUMBER_PATTERN}(?:${SUBTITLE_UNIT_PATTERN})?`);
const SUBTITLE_RANGE_TOKEN = new RegExp(`^${SUBTITLE_NUMBER_PATTERN}(?:${SUBTITLE_UNIT_PATTERN})?${SUBTITLE_RANGE_PATTERN}${SUBTITLE_NUMBER_PATTERN}(?:${SUBTITLE_UNIT_PATTERN})?`);
const SUBTITLE_NUMBER_UNIT_TOKEN = new RegExp(`^${SUBTITLE_NUMBER_PATTERN}${SUBTITLE_UNIT_PATTERN}`);
const SUBTITLE_PLAIN_NUMBER_TOKEN = new RegExp(`^${SUBTITLE_NUMBER_PATTERN}`);
const SUBTITLE_ASCII_TOKEN = /^[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*(?:[–—\-./:'’][A-Za-z0-9]+)*/;

// High-frequency Chinese words / domain compounds that ICU may split into
// single characters. They are atomic for subtitle line/cue wrapping.
const SUBTITLE_PROTECTED_WORDS = [...new Set([
  // 第X步 / numeric ranges are handled generically by SUBTITLE_STEP_TOKEN and
  // SUBTITLE_RANGE_TOKEN; only high-frequency compounds live in this lexicon.
  '反馈', '检查', '感觉', '确认', '复盘', '标题', '配图', '自动', '数据', '稳定', '重要',
  '内容', '产线', '用户', '核心', '假设', '指标', '记录', '真实', '完整', '结论', '验证',
  '关键', '排期', '手工', '反复', '发布', '时间', '导致', '整体', '效率', '非常', '低效',
  '动作', '清单', '执行', '优化', '每周', '选题', '脚本', '拍摄', '正脸', '光线', '收音',
  '清楚', '结尾', '指令', '工具', '未必', '灵感', '枯竭', '系统', '复利', '今天', '明天',
  '方向', '拆多镜', '多镜', '分镜', '生成', '内容产线', '真实用户', '用户反馈', '核心假设',
  '关键指标', '复盘数据', '整体效率', '发布时间', '标点符号', '标点', '符号', '超长', '中文',
  '句子', '拆分', '完整', '词语', '宽度', '均衡', '特别', '平衡', '并且', '不会', '文字',
  '中间', '切开', '需要', '保持', '每行', '三行', '超过', '单句', '是否', '保留', '高效', '宽度', '数字', '单位', '范围', '金币', '价格', '预算', '温度', '方法',
  '产出', '定时', '动作', '写两次', '要写两次', '标题要写两次', '等半天', '盯时间', '还要', '还要盯时间', '全凭', '没数据', '没选题',
  '没方向', '靠灵感', '靠系统', '下条', '交给', '拆解', '可执行', '系统化', '标准化', '实战',
  // T-60 P1-2: frequent short-video / spoken-video compounds that ICU may
  // split into single characters (口|播, 主|播, 短|视|频).
  '口播', '主播', '短视频', '视频', '数字人', '成片', '手绘', '文案', '开头', '流程', '步骤', '拆成', '拆解成', '选题库',
].filter((word) => [...word].length >= 2))].sort((a, b) => [...b].length - [...a].length);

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
  clauseEnd?: boolean;
  strongEnd?: boolean;
  /** True only for punctuation that was literally at the start of the input. */
  leadingPunct?: boolean;
}

interface IcuRange {
  index: number;
  end: number;
  wordLike: boolean;
}

function subtitleIcuRanges(text: string, language: Language): IcuRange[] {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return [];
  try {
    const segmenter = new Intl.Segmenter(language === 'en' ? 'en' : 'zh', { granularity: 'word' });
    const ranges: IcuRange[] = [];
    for (const part of segmenter.segment(text)) {
      const item = part as unknown as { segment: string; index: number; isWordLike?: boolean };
      ranges.push({
        index: item.index,
        end: item.index + item.segment.length,
        wordLike: Boolean(item.isWordLike),
      });
    }
    return ranges;
  } catch {
    return [];
  }
}

function subtitleIcuWordEndAt(ranges: IcuRange[], index: number): number | null {
  for (const range of ranges) {
    if (index >= range.index && index < range.end) {
      if (!range.wordLike) return null;
      return range.end;
    }
    if (range.index > index) break;
  }
  return null;
}

function matchSubtitleProtectedToken(rest: string): string | null {
  const time = rest.match(SUBTITLE_TIME_TOKEN);
  if (time) return time[0];
  const currency = rest.match(SUBTITLE_CURRENCY_TOKEN);
  if (currency) return currency[0];
  const step = rest.match(SUBTITLE_STEP_TOKEN);
  if (step) return step[0];
  const range = rest.match(SUBTITLE_RANGE_TOKEN);
  if (range) return range[0];
  const numberUnit = rest.match(SUBTITLE_NUMBER_UNIT_TOKEN);
  if (numberUnit) return numberUnit[0];
  const ascii = rest.match(SUBTITLE_ASCII_TOKEN);
  if (ascii) return ascii[0];
  for (const word of SUBTITLE_PROTECTED_WORDS) {
    if (rest.startsWith(word)) return word;
  }
  const plainNumber = rest.match(SUBTITLE_PLAIN_NUMBER_TOKEN);
  if (plainNumber && ([...plainNumber[0]].length > 1 || /[0-9]/.test(plainNumber[0]))) return plainNumber[0];
  return null;
}

/**
 * Tokenize Chinese/mixed narration into semantic word tokens:
 * - ASCII words, numbers/ranges/units and common Chinese compounds are atomic;
 * - punctuation attaches to the preceding token (never starts a line);
 * - opening quotes/brackets attach to the following token.
 */
function tokenizeSubtitle(clean: string, language: Language): SubtitleToken[] {
  const tokens: SubtitleToken[] = [];
  const icuRanges = subtitleIcuRanges(clean, language);
  const appendToken = (token: SubtitleToken) => {
    if (!token.text) return;
    tokens.push(token);
  };
  const lastNonSpace = (): SubtitleToken | null => {
    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      if (!/^\s+$/.test(tokens[index].text)) return tokens[index];
    }
    return null;
  };
  const markPunctuation = (token: SubtitleToken, char: string) => {
    if (SUBTITLE_CLAUSE_END.test(char)) token.clauseEnd = true;
    if (SUBTITLE_STRONG_END.test(char)) token.strongEnd = true;
    token.units = subtitleUnits(token.text);
  };
  let pendingPrefix = '';
  let pendingLeadingPunct = false;
  const hasMeaningfulToken = () => tokens.some((token) => !/^\s+$/.test(token.text));
  let index = 0;
  while (index < clean.length) {
    const char = clean[index];
    if (SUBTITLE_CLOSING_PUNCT.test(char)) {
      const target = lastNonSpace();
      if (target) {
        target.text += char;
        markPunctuation(target, char);
      } else {
        // Leading punctuation (e.g. "，你好" / "……对") must be preserved. Attach it
        // to the next token instead of silently dropping it.
        pendingPrefix += char;
        if (!hasMeaningfulToken()) pendingLeadingPunct = true;
      }
      index += 1;
      continue;
    }
    if (SUBTITLE_OPENING_PUNCT.test(char)) {
      pendingPrefix += char;
      index += 1;
      continue;
    }
    if (/\s/.test(char)) {
      if (!tokens.length || !/^\s+$/.test(tokens[tokens.length - 1].text)) {
        appendToken({ text: ' ', units: subtitleCharUnits(' ') });
      }
      index += 1;
      continue;
    }
    const rest = clean.slice(index);
    const protectedText = matchSubtitleProtectedToken(rest);
    let text = '';
    let consumed = 0;
    if (protectedText) {
      text = protectedText;
      consumed = protectedText.length;
    } else {
      const icuEnd = subtitleIcuWordEndAt(icuRanges, index);
      let boundary = icuEnd && icuEnd > index ? icuEnd : index + 1;
      if (boundary > index + 1) {
        // Do not let an ICU word swallow the start of a protected compound
        // (e.g. ICU "要写" must yield "要" + protected "写两次").
        for (let probe = index + 1; probe < boundary; probe += 1) {
          if (matchSubtitleProtectedToken(clean.slice(probe))) {
            boundary = probe;
            break;
          }
        }
      }
      text = clean.slice(index, boundary);
      consumed = text.length;
    }
    const leadingPunct = pendingLeadingPunct && !hasMeaningfulToken();
    if (pendingPrefix) {
      text = pendingPrefix + text;
      pendingPrefix = '';
      pendingLeadingPunct = false;
    }
    appendToken({ text, units: subtitleUnits(text), ...(leadingPunct ? { leadingPunct: true } : {}) });
    index += consumed;
  }
  if (pendingPrefix) {
    const target = lastNonSpace();
    if (target) {
      target.text += pendingPrefix;
      target.units = subtitleUnits(target.text);
    } else {
      appendToken({ text: pendingPrefix, units: subtitleUnits(pendingPrefix), leadingPunct: true });
    }
  }
  // "86%宽度": keep a percentage number plus its immediately following
  // protected Chinese noun together (without swallowing general verbs).
  const merged: SubtitleToken[] = [];
  for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex += 1) {
    const token = tokens[tokenIndex];
    const next = tokens[tokenIndex + 1];
    if (
      /(?:%|％)$/.test(token.text)
      && next
      && !/^\s+$/.test(next.text)
      && SUBTITLE_PROTECTED_WORDS.includes(next.text)
      && [...(token.text + next.text)].length <= 8
    ) {
      merged.push({
        ...token,
        text: token.text + next.text,
        units: subtitleUnits(token.text + next.text),
        clauseEnd: next.clauseEnd || token.clauseEnd,
        strongEnd: next.strongEnd || token.strongEnd,
      });
      tokenIndex += 1;
      continue;
    }
    merged.push(token);
  }
  return merged;
}

function lineText(tokens: SubtitleToken[]): string {
  return tokens.map((token) => token.text).join('').trim();
}

function lineUnits(tokens: SubtitleToken[]): number {
  return tokens.reduce((sum, token) => sum + token.units, 0);
}

function trimSpaceTokens(tokens: SubtitleToken[]): SubtitleToken[] {
  let start = 0;
  let end = tokens.length;
  while (start < end && /^\s+$/.test(tokens[start].text)) start += 1;
  while (end > start && /^\s+$/.test(tokens[end - 1].text)) end -= 1;
  return tokens.slice(start, end);
}

/**
 * V-01g: semantic tokens are never split character-by-character. If one token
 * alone is wider than the line limit it is kept intact on its own line (an
 * explicit overflow guard) and an "oversized" warning is emitted so callers
 * can detect the case instead of silently losing boundaries.
 */
function splitOversizedTokens(tokens: SubtitleToken[], limit: number): SubtitleToken[] {
  for (const token of tokens) {
    if (/^\s+$/.test(token.text) || token.units <= limit + 1e-6) continue;
    console.warn('[subtitle] oversized token kept intact (' + token.text + ', ' + token.units.toFixed(1) + 'u > ' + limit + 'u)');
  }
  return tokens;
}

/**
 * Partition tokens into at most maxLines balanced lines no wider than limit.
 * Returns the fewest-line feasible layout (avoiding 1-2 char orphan last
 * lines when extra lines are allowed), or null when it cannot fit.
 */
function planSubtitleLines(tokens: SubtitleToken[], limit: number, maxLines: number): SubtitleToken[][] | null {
  const prepared = splitOversizedTokens(tokens, limit);
  const seq = trimSpaceTokens(prepared);
  if (!seq.length) return null;
  const size = seq.length;
  const segmentInfo = (from: number, to: number) => {
    let start = from;
    let end = to;
    while (start < end && /^\s+$/.test(seq[start].text)) start += 1;
    while (end > start && /^\s+$/.test(seq[end - 1].text)) end -= 1;
    if (start >= end) return null;
    let units = 0;
    let text = '';
    for (let index = start; index < end; index += 1) {
      units += seq[index].units;
      text += seq[index].text;
    }
    if (units > limit + 1e-6) {
      const meaningful = seq.slice(start, end).filter((token) => !/^\s+$/.test(token.text));
      if (meaningful.length !== 1) return null;
    }
    const allowsLeadingPunct = start === 0 && Boolean(seq[start].leadingPunct);
    if (SUBTITLE_LINE_START_PUNCT.test(text) && !allowsLeadingPunct) return null;
    return { start, end, units, text, chars: [...text].length };
  };
  const ORPHAN_PENALTY = 10000;
  const limitLines = Math.max(1, Math.min(maxLines, size));
  let fallback: SubtitleToken[][] | null = null;
  for (let lineCount = 1; lineCount <= limitLines; lineCount += 1) {
    const dp: number[][] = Array.from({ length: lineCount + 1 }, () => Array(size + 1).fill(Number.POSITIVE_INFINITY));
    const prev: number[][] = Array.from({ length: lineCount + 1 }, () => Array(size + 1).fill(-1));
    dp[0][0] = 0;
    for (let line = 1; line <= lineCount; line += 1) {
      for (let end = 1; end <= size; end += 1) {
        for (let start = line - 1; start < end; start += 1) {
          if (!Number.isFinite(dp[line - 1][start])) continue;
          const info = segmentInfo(start, end);
          if (!info) continue;
          let cost = (limit - info.units) ** 2;
          if (line === lineCount && lineCount > 1 && info.chars < 3) cost += ORPHAN_PENALTY;
          // T-60 optional P2: avoid starting a continuation line with the
          // standalone particle 的 (e.g. …到成片 / 的 4 步流程) when a
          // feasible layout can keep it on the previous line.
          if (line > 1 && /^的/.test(info.text)) cost += 120;
          if (lineCount > 1 && end < size && !SUBTITLE_CLAUSE_END.test(seq[end - 1].text.slice(-1))) {
            // V-01g: prefer punctuation/clause boundaries whenever a feasible
            // layout exists; word-boundary breaks are the fallback for a long clause.
            cost += 25;
          }
          const total = dp[line - 1][start] + cost;
          if (total < dp[line][end]) {
            dp[line][end] = total;
            prev[line][end] = start;
          }
        }
      }
    }
    const bestCost = dp[lineCount][size];
    if (!Number.isFinite(bestCost)) continue;
    const lines: SubtitleToken[][] = [];
    let end = size;
    for (let line = lineCount; line >= 1; line -= 1) {
      const start = prev[line][end];
      if (start < 0) {
        lines.length = 0;
        break;
      }
      const info = segmentInfo(start, end);
      if (!info) {
        lines.length = 0;
        break;
      }
      lines.unshift(seq.slice(info.start, info.end));
      end = start;
    }
    if (lines.length !== lineCount) continue;
    if (!fallback || bestCost < ORPHAN_PENALTY) fallback = lines;
    if (bestCost < ORPHAN_PENALTY) return lines;
  }
  return fallback;
}

function splitTokensIntoSubCues(tokens: SubtitleToken[], limit: number, maxLines: number): SubtitleToken[][] {
  const prepared = trimSpaceTokens(splitOversizedTokens(tokens, limit));
  const chunks: SubtitleToken[][] = [];
  let current: SubtitleToken[] = [];
  for (const token of prepared) {
    if (/^\s+$/.test(token.text)) {
      if (current.length) current.push(token);
      continue;
    }
    const candidate = [...current, token];
    if (current.length && !planSubtitleLines(candidate, limit, maxLines)) {
      const settled = trimSpaceTokens(current);
      if (settled.length) chunks.push(settled);
      current = [token];
    } else {
      current = candidate;
    }
  }
  const settled = trimSpaceTokens(current);
  if (settled.length) chunks.push(settled);
  return chunks;
}

/**
 * Strict semantic subtitle wrapping for burned-in captions (T-57 V-01):
 * - narration is split into clauses at punctuation; sentences and whole
 *   clauses are packed into sequential cues of at most maxLines lines instead
 *   of slicing by character capacity;
 * - line breaks happen only at semantic word boundaries, with balanced line
 *   widths and no line-start punctuation;
 * - punctuation attaches to its preceding character; ASCII words, number/unit
 *   runs and high-frequency Chinese compounds stay intact;
 * - only a single clause longer than maxLines is split internally at word
 *   boundaries (keeping tokens whole).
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
  const maxCueLines = Math.max(1, Math.floor(Number(maxLines) || 3));
  const tokens = tokenizeSubtitle(clean, language);
  if (!tokens.length) return [];

  const clauses: SubtitleToken[][] = [];
  let clause: SubtitleToken[] = [];
  for (const token of tokens) {
    clause.push(token);
    if (token.clauseEnd) {
      clauses.push(clause);
      clause = [];
    }
  }
  if (clause.length) {
    if (clauses.length && clause.every((token) => /^\s+$/.test(token.text))) {
      clauses[clauses.length - 1].push(...clause);
    } else {
      clauses.push(clause);
    }
  }

  const sentences: SubtitleToken[][][] = [];
  let sentenceClauses: SubtitleToken[][] = [];
  for (const item of clauses) {
    sentenceClauses.push(item);
    const last = item[item.length - 1];
    if (last?.strongEnd) {
      sentences.push(sentenceClauses);
      sentenceClauses = [];
    }
  }
  if (sentenceClauses.length) sentences.push(sentenceClauses);

  const chunks: SubtitleToken[][] = [];
  const pushChunks = (seq: SubtitleToken[]) => {
    const settled = trimSpaceTokens(seq);
    if (!settled.length) return;
    if (planSubtitleLines(settled, limit, maxCueLines)) {
      chunks.push(settled);
    } else {
      chunks.push(...splitTokensIntoSubCues(settled, limit, maxCueLines));
    }
  };
  for (const sentence of sentences) {
    const whole = trimSpaceTokens(sentence.flatMap((item) => item));
    if (planSubtitleLines(whole, limit, maxCueLines)) {
      chunks.push(whole);
      continue;
    }
    let current: SubtitleToken[] = [];
    for (const item of sentence) {
      const clauseTokens = trimSpaceTokens(item);
      if (!clauseTokens.length) continue;
      const candidate = trimSpaceTokens([...current, ...clauseTokens]);
      if (current.length && planSubtitleLines(candidate, limit, maxCueLines)) {
        current = candidate;
      } else {
        if (current.length) pushChunks(current);
        current = [];
        if (planSubtitleLines(clauseTokens, limit, maxCueLines)) {
          current = clauseTokens;
        } else {
          const subCues = splitTokensIntoSubCues(clauseTokens, limit, maxCueLines);
          for (let index = 0; index < subCues.length - 1; index += 1) chunks.push(subCues[index]);
          current = subCues[subCues.length - 1] || [];
        }
      }
    }
    if (current.length) chunks.push(current);
  }

  const cueGroups: string[][][] = [];
  let pending: SubtitleToken[] = [];
  for (const chunk of chunks) {
    const candidate = trimSpaceTokens([...pending, ...chunk]);
    if (pending.length && !planSubtitleLines(candidate, limit, maxCueLines)) {
      const lines = planSubtitleLines(pending, limit, maxCueLines);
      if (lines) cueGroups.push(lines);
      pending = chunk;
    } else {
      pending = candidate;
    }
  }
  if (pending.length) {
    const lines = planSubtitleLines(pending, limit, maxCueLines);
    if (lines) cueGroups.push(lines);
  }
  return cueGroups
    .map((cue) => cue.map((line) => lineText(line)).filter((line) => line.length > 0))
    .filter((cue) => cue.length > 0);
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
  // Explicit V-01g short-shot rule:
  // - total >= minDuration * cueCount: every cue keeps the strict >= minDuration floor;
  // - total <  minDuration * cueCount: the floor is relaxed to the equal share
  //   total / cueCount (and a single cue simply keeps its real duration), so
  //   timings stay sequential, non-overlapping, sum exactly to the real shot and
  //   never invent or truncate time.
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
        // Strict floor cannot be satisfied even though total >= min * count
        // (defensive guard): use the documented equal-share short-shot rule.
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

/**
 * Insert a single space between CJK and ASCII alphanumeric runs so mixed
 * Chinese/English/numeric copy never glues tokens together (e.g. "4拆成").
 */
export function normalizeMixedSpacing(text: string): string {
  return String(text ?? '')
    .replace(/([\u4e00-\u9fa5])([A-Za-z0-9])/g, '$1 $2')
    .replace(/([A-Za-z0-9])([\u4e00-\u9fa5])/g, '$1 $2')
    .replace(/[ \t]{2,}/g, ' ');
}

/**
 * Truncate on a word/punctuation boundary without leaving a bare trailing
 * number or dangling connector. Adds an ellipsis only when the text is cut.
 */
export function truncateSmart(text: string, max: number): string {
  const clean = normalizeMixedSpacing(String(text ?? '').replace(/\s+/g, ' ').trim());
  if (clean.length <= max) return clean;
  const budget = Math.max(2, max - 1);
  let cut = clean.slice(0, budget);
  const boundaries = [cut.lastIndexOf(' '), ...['，', '。', '；', '：', '、', ',', ';', ':'].map((char) => cut.lastIndexOf(char))];
  const boundary = Math.max(...boundaries);
  if (boundary >= Math.floor(budget * 0.6)) cut = cut.slice(0, boundary);
  cut = cut.replace(/[\s，。；：、,;:]+$/, '');
  if (/\d$/.test(cut)) {
    const trimmed = cut.replace(/\s*\d+(?:\.\d+)?$/, '').replace(/\s+$/, '');
    if (trimmed.length >= 2) cut = trimmed;
  }
  cut = cut.replace(/(?:的|和|与|及|或|从|把|在|对|为|到|以及|并且|然后|接着)$/, '').trim();
  return `${cut || clean.slice(0, budget)}…`;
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
