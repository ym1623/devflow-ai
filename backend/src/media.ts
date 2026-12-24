import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findBinary, TMP_DIR } from './config.ts';
import { createProbeCache } from './probe-cache.ts';
import { subtitleFontFamily } from './fonts.ts';
import type { Project, Ratio, Shot } from './types.ts';
import { allocateSubtitleCueTimings, countChars, round1, runWithConcurrency, wrapSubtitle, wrapSubtitleCues } from './utils.ts';
import type { Language } from './utils.ts';

export function ffmpegBin(): string {
  return findBinary('ffmpeg') || process.env.FFMPEG_PATH || 'ffmpeg';
}

export function ffprobeBin(): string {
  return findBinary('ffprobe') || process.env.FFPROBE_PATH || 'ffprobe';
}

async function probeFfmpegReady(): Promise<{ ok: boolean; path: string; version?: string; message?: string }> {
  const bin = ffmpegBin();
  return new Promise((resolve) => {
    const child = spawn(bin, ['-version'], { windowsHide: true });
    let out = '';
    const timer = setTimeout(() => child.kill(), 8000);
    child.stdout.on('data', (chunk) => (out += chunk.toString()));
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ ok: false, path: bin, message: '未找到 ffmpeg，请放入 tools/ffmpeg/bin 或加入 PATH' });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const version = out.split(/\r?\n/)[0] || '';
      resolve(code === 0 ? { ok: true, path: bin, version } : { ok: false, path: bin, message: 'ffmpeg 无法执行' });
    });
  });
}

// Health/bootstrap probes are cached with a short TTL; see probe-cache.ts.
const ffmpegReadyCache = createProbeCache(probeFfmpegReady);

export function ffmpegReady(options: { force?: boolean } = {}): Promise<{ ok: boolean; path: string; version?: string; message?: string }> {
  return ffmpegReadyCache.get(Boolean(options.force));
}

export function runFfmpeg(
  args: string[],
  options: { cwd?: string; onProgress?: (seconds: number) => void } = {},
): Promise<{ stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin(), args, { cwd: options.cwd, windowsHide: true });
    let stderr = '';
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      if (options.onProgress) {
        const matches = stdout.match(/out_time_ms=(\d+)/g);
        if (matches && matches.length) {
          const last = matches[matches.length - 1];
          const ms = Number(last.split('=')[1]);
          options.onProgress(ms / 1_000_000);
          stdout = '';
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 60000) stderr = stderr.slice(-30000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stderr });
      else reject(new Error(stderr.slice(-1200) || `ffmpeg 退出码 ${code}`));
    });
  });
}

export async function probeDuration(file: string): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(ffprobeBin(), [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      file,
    ], { windowsHide: true });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk.toString()));
    child.on('error', () => resolve(0));
    child.on('close', () => {
      const value = Number.parseFloat(out.trim());
      resolve(Number.isFinite(value) ? value : 0);
    });
  });
}

/** Normalize one audio file to 24kHz mono PCM wav so tracks can be concatenated. */
export async function normalizeAudio(input: string, output: string): Promise<void> {
  await runFfmpeg(['-y', '-i', input, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', output]);
}

export async function makeSilence(file: string, seconds: number): Promise<void> {
  await runFfmpeg([
    '-y',
    '-f',
    'lavfi',
    '-i',
    `anullsrc=r=24000:cl=mono`,
    '-t',
    seconds.toFixed(3),
    '-c:a',
    'pcm_s16le',
    file,
  ]);
}

export interface VoiceSegment {
  file: string;
  duration: number;
}

export interface VoiceTrack {
  wav: string;
  m4a: string;
  duration: number;
  segments: { shotId: string; start: number; end: number }[];
}

/** Concatenate normalized shot audio with configurable gaps into one voice track. */
export async function buildVoiceTrack(
  segments: { shotId: string; file: string; duration: number }[],
  opts: { workDir: string; gap: number; outBase: string },
): Promise<VoiceTrack> {
  const silence = path.join(opts.workDir, 'silence.wav');
  await makeSilence(silence, opts.gap);
  const listLines: string[] = [];
  const timed: { shotId: string; start: number; end: number }[] = [];
  let cursor = 0;
  segments.forEach((segment, index) => {
    listLines.push(`file '${segment.file.replace(/'/g, "'\\''")}'`);
    timed.push({ shotId: segment.shotId, start: round1(cursor), end: round1(cursor + segment.duration) });
    cursor += segment.duration;
    if (index < segments.length - 1) {
      listLines.push(`file '${silence.replace(/'/g, "'\\''")}'`);
      cursor += opts.gap;
    }
  });
  const listFile = path.join(opts.workDir, 'concat.txt');
  fs.writeFileSync(listFile, listLines.join('\n'), 'utf8');
  const wav = `${opts.outBase}.wav`;
  const m4a = `${opts.outBase}.m4a`;
  await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'pcm_s16le', wav]);
  await runFfmpeg(['-y', '-i', wav, '-c:a', 'aac', '-b:a', '160k', m4a]);
  return { wav, m4a, duration: cursor, segments: timed };
}

function ratioSize(ratio: Ratio, resolution: '720p' | '1080p' = '1080p'): { width: number; height: number; subtitleMargin: number; fontScale: number } {
  const scale = resolution === '720p' ? 2 / 3 : 1;
  const sized = (width: number, height: number, subtitleMargin: number, fontScale: number) => ({
    width: Math.round(width * scale / 2) * 2,
    height: Math.round(height * scale / 2) * 2,
    subtitleMargin: Math.round(subtitleMargin * scale),
    fontScale: fontScale * scale,
  });
  switch (ratio) {
    case '16:9':
      return sized(1920, 1080, 96, 0.8);
    case '1:1':
      return sized(1080, 1080, 160, 0.92);
    default:
      return sized(1080, 1920, 360, 1);
  }
}

export interface SubtitleWrapMetrics {
  width: number;
  fontSize: number;
  maxChars: number;
  sideMargin: number;
}

/** Shared ASS/SRT subtitle wrap metrics (strict 86% column; >=56px side margins at 1080p 9:16). */
export function subtitleWrapMetrics(ratio: Ratio, resolution: '720p' | '1080p' = '1080p'): SubtitleWrapMetrics {
  const size = ratioSize(ratio, resolution);
  const fontSize = Math.round(58 * size.fontScale);
  const width = Math.round(size.width * 0.86);
  const maxChars = Math.max(12, Math.floor(width / (fontSize * 1.05)));
  return { width, fontSize, maxChars, sideMargin: Math.round((size.width - width) / 2) };
}

export interface TitleLayout {
  fontSize: number;
  maxChars: number;
  /** left edge of the title-safe area (ASS canvas pixels) */
  left: number;
  /** right edge of the title-safe area, left of the PiP window and its gap */
  right: number;
  top: number;
  centerX: number;
  /** minimum horizontal gap kept between the title and the PiP frame */
  gap: number;
  /** left edge of the conservative PiP box used for the title-safe area */
  pipLeft: number;
  pipWidth: number;
}

/**
 * Reserve the top-right corner for the presenter PiP: the title may only use
 * the area left of the PiP frame. Uses the widest PiP across the built-in and
 * driver render paths so the title never intrudes in either mode.
 */
export function titleLayout(ratio: Ratio, resolution: '720p' | '1080p' = '1080p'): TitleLayout {
  const size = ratioSize(ratio, resolution);
  const pipWidth = Math.round(size.width * (ratio === '16:9' ? 0.15 : 0.20));
  const pipMargin = Math.round(size.width * 0.028);
  const gap = Math.max(8, Math.round(size.width * 0.012));
  const left = Math.round(72 * size.fontScale);
  const pipLeft = size.width - pipWidth - pipMargin;
  const right = Math.max(left + Math.round(220 * size.fontScale), pipLeft - gap);
  const fontSize = Math.round(54 * size.fontScale);
  const maxChars = Math.max(6, Math.floor((right - left) / (fontSize * 1.02)));
  const top = Math.round(90 * size.fontScale);
  return {
    fontSize,
    maxChars,
    left,
    right,
    top,
    centerX: Math.round((left + right) / 2),
    gap,
    pipLeft,
    pipWidth,
  };
}

/** Approximate em-width of one character in the subtitle font (CJK = full width). */
function charWidthEm(char: string): number {
  if (/\s/.test(char)) return 0.35;
  if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1.02;
  return 0.6;
}

function textWidthEm(text: string): number {
  let width = 0;
  for (const char of text) width += charWidthEm(char);
  return width;
}

/**
 * Wrap the title strictly inside `maxEm` em-widths (CJK glyph = 1em), keeping
 * Latin words together. Overflow beyond `maxLines` is shortened with an
 * ellipsis so the clip rectangle never cuts a glyph in half.
 */
export function wrapTitleLines(text: string, maxEm: number, maxLines = 3): string[] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const tokens: string[] = [];
  let word = '';
  for (const char of clean) {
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

  const closingPunctuation = /^[，。！？、；：,.!?;:…）」』】》”’]$/;
  const lines: string[] = [];
  let current = '';
  let width = 0;
  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) lines.push(trimmed);
    current = '';
    width = 0;
  };
  for (const token of tokens) {
    if (!current && token === ' ') continue;
    const tokenWidth = textWidthEm(token);
    if (current && width + tokenWidth > maxEm) {
      if (closingPunctuation.test(token) && [...current].length > 1) {
        // keep closing punctuation with the preceding glyph instead of starting a line with it
        const chars = [...current];
        const carry = chars.pop() || '';
        current = chars.join('');
        flush();
        current = carry + token;
        width = textWidthEm(current);
        continue;
      }
      flush();
      if (token === ' ') continue;
    }
    if (tokenWidth > maxEm) {
      // an over-long Latin word: split it by character
      for (const char of token) {
        const cw = charWidthEm(char);
        if (current && width + cw > maxEm) flush();
        current += char;
        width += cw;
      }
      continue;
    }
    current += token;
    width += tokenWidth;
  }
  flush();
  if (lines.length <= maxLines) return lines;
  const head = lines.slice(0, maxLines - 1);
  let rest = lines.slice(maxLines - 1).join('');
  const ellipsis = '…';
  while (rest && textWidthEm(rest) + charWidthEm(ellipsis) > maxEm) rest = rest.slice(0, -1);
  head.push(rest + ellipsis);
  return head;
}

function assTimestamp(seconds: number): string {
  const total = Math.max(0, seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

interface SubtitleOutroOptions {
  enabled: boolean;
  text: string;
  brand?: string;
  seconds: number;
}

/** Shared subtitle cutoff: SRT and ASS both stop/trim at the outro start. */
function subtitleOutroStart(
  timings: { shotId: string; start: number; end: number }[],
  outro?: SubtitleOutroOptions,
): number {
  const totalEnd = timings[timings.length - 1]?.end || 30;
  if (!outro?.enabled || !outro.text || !outro.text.trim()) return Number.POSITIVE_INFINITY;
  const outroSeconds = Math.max(1.6, Math.min(8, outro.seconds || 3.2));
  return Math.max(0.4, totalEnd - outroSeconds);
}

export function writeAssFile(
  shots: Shot[],
  timings: { shotId: string; start: number; end: number }[],
  opts: {
    ratio: Ratio;
    title: string;
    watermark: string;
    outFile: string;
    subtitleStyle: string;
    resolution?: '720p' | '1080p';
    language?: Language;
    outro?: { enabled: boolean; text: string; brand: string; seconds: number };
  },
): void {
  const size = ratioSize(opts.ratio, opts.resolution || '1080p');
  const language: Language = opts.language || 'zh';
  const title = titleLayout(opts.ratio, opts.resolution || '1080p');
  const fontFamily = subtitleFontFamily();
  const wrapMetrics = subtitleWrapMetrics(opts.ratio, opts.resolution || '1080p');
  const fontSize = wrapMetrics.fontSize;
  const maxChars = wrapMetrics.maxChars;
  const paper = opts.subtitleStyle === 'paper';
  const primary = paper ? '202020' : 'FFFFFF';
  const styleLine = {
    impact: `Style: Sub,${fontFamily},${fontSize},&H00FFFFFF,&H000000FF,&H00101010,&H64000000,1,0,0,0,100,100,0,0,1,3,2,2,120,120,${size.subtitleMargin},1`,
    cinema: `Style: Sub,${fontFamily},${fontSize},&H00F5F0E8,&H000000FF,&H00000000,&H78000000,1,0,0,0,100,100,0,0,1,2,1,2,120,120,${size.subtitleMargin},1`,
    paper: `Style: Sub,${fontFamily},${fontSize},&H0020201F,&H000000FF,&H00EFE7D8,&H00EFE7D8,1,0,0,0,100,100,0,0,1,0,0,2,120,120,${size.subtitleMargin},1`,
    neon: `Style: Sub,${fontFamily},${fontSize},&H00F7F5FF,&H000000FF,&H00301A4D,&H90000000,1,0,0,0,100,100,0,0,1,3,1,2,120,120,${size.subtitleMargin},1`,
  }[opts.subtitleStyle] || `Style: Sub,${fontFamily},${fontSize},&H00FFFFFF,&H000000FF,&H00101010,&H64000000,1,0,0,0,100,100,0,0,1,3,2,2,120,120,${size.subtitleMargin},1`;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${size.width}
PlayResY: ${size.height}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.601

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,${fontFamily},${title.fontSize},&H00FFFFFF,&H000000FF,&H00181818,&H70000000,1,0,0,0,100,100,1,0,1,2,1,8,${title.left},${size.width - title.right},${title.top},1
Style: Brand,${fontFamily},${Math.round(26 * size.fontScale)},&H88FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,9,40,40,${Math.round(56 * size.fontScale)},1
Style: CtaBrand,${fontFamily},${Math.round(50 * size.fontScale)},&H00FFFFFF,&H000000FF,&H00000000,&H64000000,1,0,0,0,100,100,1,0,1,0,0,5,80,80,0,1
Style: CtaText,${fontFamily},${Math.round(32 * size.fontScale)},&H004CB4E8,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,0,0,5,80,80,0,1
${styleLine}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Text
`;

  const events: string[] = [];
  const titleEnd = Math.min(3.4, Math.max(1.8, (timings[0]?.end || 3) * 0.8));
  const titleLines = wrapTitleLines(opts.title, (title.right - title.left) / title.fontSize, 3);
  if (titleLines.length) {
    const titleText = titleLines.map(escapeAss).join('\\N');
    events.push(
      `Dialogue: 1,0:00:00.40,${assTimestamp(titleEnd)},Title,,0,0,0,` +
        `{\\an8\\pos(${title.centerX},${title.top})\\clip(${title.left},0,${title.right},${size.height})\\fad(260,320)}${titleText}`,
    );
  }
  const totalEnd = timings[timings.length - 1]?.end || 30;
  if (opts.watermark) {
    events.push(`Dialogue: 2,0:00:00.00,${assTimestamp(totalEnd + 2)},Brand,,0,0,0,${escapeAss(opts.watermark)}`);
  }

  const subtitleY = size.height - size.subtitleMargin;
  const outroStart = subtitleOutroStart(timings, opts.outro);
  for (const timing of timings) {
    const shot = shots.find((item) => item.id === timing.shotId);
    if (!shot) continue;
    // subtitles stop when the end card takes over
    if (timing.start >= outroStart) continue;
    const end = Math.min(timing.end, outroStart);
    if (end - timing.start < 0.4) continue;
    const cuePlan = allocateSubtitleCueTimings(wrapSubtitleCues(shot.text, maxChars, 3, language), timing.start, end, 0.8);
    const intro = opts.subtitleStyle === 'cinema' || opts.subtitleStyle === 'paper'
      ? `{\\fad(150,90)}`
      : `{\\fad(90,70)\\move(${Math.round(size.width / 2)},${Math.round(subtitleY + 14)},${Math.round(size.width / 2)},${Math.round(subtitleY)},0,180)}`;
    for (const cue of cuePlan) {
      const text = cue.lines.map((line) => highlightNumbers(escapeAss(line), primary)).join('\\N');
      events.push(
        `Dialogue: 0,${assTimestamp(cue.start)},${assTimestamp(cue.end)},Sub,,0,0,0,${intro}${text}`,
      );
    }
  }

  if (opts.outro?.enabled && opts.outro.text.trim()) {
    const start = outroStart;
    const brandY = Math.round(size.height * 0.46);
    const textY = Math.round(size.height * 0.53);
    if (opts.outro.brand) {
      events.push(
        `Dialogue: 6,${assTimestamp(start)},${assTimestamp(totalEnd)},CtaBrand,,0,0,0,` +
          `{\\an5\\pos(${Math.round(size.width / 2)},${brandY})\\fad(320,240)}${escapeAss(opts.outro.brand)}`,
      );
    }
    events.push(
      `Dialogue: 6,${assTimestamp(start)},${assTimestamp(totalEnd)},CtaText,,0,0,0,` +
        `{\\an5\\pos(${Math.round(size.width / 2)},${textY})\\fad(420,240)}${escapeAss(opts.outro.text)}`,
    );
  }

  fs.writeFileSync(opts.outFile, header + events.join('\n') + '\n', 'utf8');
}

/** Highlight numbers with the gold accent so key figures pop while reading. */
function highlightNumbers(text: string, primary: string): string {
  return text.replace(/(\d+(?:\.\d+)?%?)/g, `{\\c&H4CB4E8&}$1{\\c&H${primary}&}`);
}

/** Mix a looped BGM bed under the voice track with gentle ducking. */
export async function mixBgm(
  voiceWav: string,
  bgmFile: string,
  outFile: string,
  duration: number,
  volume: number,
): Promise<void> {
  const fadeStart = Math.max(0.2, duration - 1.6);
  const filter =
    `[0:a]aformat=sample_rates=24000:channel_layouts=mono,apad=whole_dur=${duration.toFixed(3)},asplit=2[v1][v2];` +
    `[1:a]volume=${volume.toFixed(3)},atrim=0:${duration.toFixed(3)},aformat=sample_rates=24000:channel_layouts=mono,` +
    `afade=t=in:st=0:d=0.8,afade=t=out:st=${fadeStart.toFixed(3)}:d=1.6[bg];` +
    `[bg][v1]sidechaincompress=threshold=0.035:ratio=5:attack=15:release=320[duck];` +
    `[v2][duck]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]`;
  await runFfmpeg([
    '-y',
    '-i',
    voiceWav,
    '-stream_loop',
    '-1',
    '-i',
    bgmFile,
    '-filter_complex',
    filter,
    '-map',
    '[a]',
    '-c:a',
    'pcm_s16le',
    outFile,
  ]);
}

function escapeAss(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/{/g, '\\{').replace(/}/g, '\\}').replace(/\r?\n/g, '\\N');
}

export function writeSrtFile(
  shots: Shot[],
  timings: { shotId: string; start: number; end: number }[],
  outFile: string,
  maxChars = 18,
  language: Language = 'zh',
  outro?: SubtitleOutroOptions,
): void {
  const blocks: string[] = [];
  let cueIndex = 0;
  const outroStart = subtitleOutroStart(timings, outro);
  for (const timing of timings) {
    const shot = shots.find((item) => item.id === timing.shotId);
    if (!shot) continue;
    if (timing.start >= outroStart) continue;
    const end = Math.min(timing.end, outroStart);
    if (end - timing.start < 0.4) continue;
    const cuePlan = allocateSubtitleCueTimings(wrapSubtitleCues(shot.text, maxChars, 3, language), timing.start, end, 0.8);
    for (const cue of cuePlan) {
      cueIndex += 1;
      blocks.push(`${cueIndex}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.lines.join('\n')}\n`);
    }
  }
  fs.writeFileSync(outFile, blocks.join('\n'), 'utf8');
}

function srtTime(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rest = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rest).padStart(3, '0')}`;
}

export interface IllustrationMotion {
  dir: string;
  x: number;
  y: number;
}

export interface AnimatedIllustration {
  dir: string;
  frames: number;
  fps: number;
  /** true when in/out transitions are baked into the RGBA frames */
  bakedTransition: boolean;
}

export interface RenderIllustration {
  file: string;
  start: number;
  end: number;
  motion?: IllustrationMotion;
  animated?: AnimatedIllustration;
}

export interface IllustrationInput extends RenderIllustration {
  pngIndex: number;
  motionIndex?: number;
}

export interface PosterTimelineInput {
  window?: { start?: number; end?: number; duration?: number };
  elements?: { at?: number; duration?: number }[];
}

export interface PosterIllustrationInput {
  start: number;
  end: number;
  animated?: boolean;
  timeline?: PosterTimelineInput | null;
}

export const POSTER_STABLE_HOLD_SEC = 1.2;
export const POSTER_FADE_SEC = 0.34;
export const POSTER_OUTRO_MARGIN_SEC = 0.5;

/**
 * Pick a clean, stable poster frame time (T-60 P1-4):
 * - wait until the opening illustration/PPT entrance has finished;
 * - hold at least 1.2s after entrance so cross-fades and entrance elements are complete;
 * - stay before the overlay fade-out and the outro card.
 * Falls through to the next illustration when the first window is too short.
 */
export function pickPosterTime(input: {
  duration: number;
  illustrations?: PosterIllustrationInput[];
  outroStart?: number;
}): number {
  const duration = Math.max(0.1, Number(input.duration) || 0.1);
  const outroCap = input.outroStart != null && Number.isFinite(input.outroStart)
    ? input.outroStart - POSTER_OUTRO_MARGIN_SEC
    : Number.POSITIVE_INFINITY;
  const fadeOutCap = duration > 1.4 ? duration - 0.7 : duration;
  const hardEnd = Math.max(0.2, Math.min(fadeOutCap, outroCap, duration));
  const clampTime = (value: number) => {
    const finite = Number.isFinite(value) ? value : 0;
    return Math.max(0, Math.min(finite, hardEnd));
  };
  const items = (input.illustrations || [])
    .filter((item) => item && Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start)
    .slice()
    .sort((a, b) => a.start - b.start);
  const windows = items.map((item) => {
    const end = Math.min(item.end, hardEnd);
    const start = Math.max(0, Math.min(item.start, end));
    const timeline = item.timeline || null;
    const windowDuration = Math.max(0.2, Number(timeline?.window?.duration) || (end - start));
    let entranceSec = POSTER_FADE_SEC;
    if (timeline) {
      const inDur = Math.min(0.45, Math.max(0.08, windowDuration * 0.25));
      const elementEnd = Math.max(0, ...(timeline.elements || []).map((el) => (Number(el.at) || 0) + (Number(el.duration) || 0)));
      entranceSec = Math.max(POSTER_FADE_SEC, inDur, elementEnd);
    } else if (item.animated) {
      entranceSec = Math.max(POSTER_FADE_SEC, 2.0);
    }
    const safeFrom = start + entranceSec;
    const safeTo = end - 0.5;
    return { start, end, entranceSec, safeFrom, safeTo };
  });
  for (const window of windows) {
    if (window.safeTo - window.safeFrom >= POSTER_STABLE_HOLD_SEC - 1e-6) {
      const target = window.safeFrom + POSTER_STABLE_HOLD_SEC;
      if (target <= window.safeTo + 1e-6) return clampTime(target);
    }
  }
  const best = windows
    .filter((window) => window.safeTo > window.safeFrom + 0.2)
    .sort((a, b) => (b.safeTo - b.safeFrom) - (a.safeTo - a.safeFrom))[0];
  if (best) {
    return clampTime(best.safeFrom + Math.min(POSTER_STABLE_HOLD_SEC, (best.safeTo - best.safeFrom) * 0.6));
  }
  const plain = Math.min(3.0, Math.max(0.8, duration * 0.25));
  return clampTime(plain);
}

function posterSourceFor(illustrations: RenderIllustration[] | undefined): PosterIllustrationInput[] {
  return (illustrations || []).map((item) => ({
    start: item.start,
    end: item.end,
    animated: Boolean(item.animated),
  }));
}

export interface RenderInput {
  project: Project;
  background: string;
  avatar: string;
  audio: string;
  assFile: string;
  fontsDir: string;
  output: string;
  poster: string;
  /** stable frame timestamp chosen by the pipeline (defaults to pickPosterTime) */
  posterAt?: number;
  duration: number;
  watermark: string;
  resolution?: '720p' | '1080p';
  outro?: { enabled: boolean; start: number };
  avatarFramesDir?: string;
  illustrations?: RenderIllustration[];
  onProgress?: (ratio: number) => void;
}

/** Fade an illustration in/out over its window, then overlay it full-frame. */
export function illustrationChain(items: IllustrationInput[], fps: number, startLabel: string): { filter: string; last: string } {
  let filter = '';
  let last = startLabel;
  const needsIndexes = items.some((item) => typeof item.pngIndex !== 'number');
  const resolvedItems: IllustrationInput[] = needsIndexes
    ? illustrationInputs(items, startLabel === 'o1' ? 3 : startLabel === 'base1' ? 2 : startLabel === 'b' ? 1 : 0)
    : items;
  resolvedItems.forEach((item) => {
    const fadeIn = Math.max(0.05, item.start);
    const fadeOut = Math.max(fadeIn + 0.2, item.end - 0.34);
    if (item.animated) {
      const startAt = Math.max(0, item.start);
      const endAt = Math.max(startAt + 0.05, item.end);
      const sequenceDuration = Math.max(0.1, endAt - startAt);
      const fadeOutAt = Math.max(0.34, startAt + sequenceDuration - 0.34);
      filter += `[${item.pngIndex}:v]format=rgba,fps=${fps},setpts=PTS+${startAt.toFixed(2)}/TB`;
      if (!item.animated.bakedTransition) {
        filter +=
          `,fade=t=in:st=${startAt.toFixed(2)}:d=0.34:alpha=1,` +
          `fade=t=out:st=${fadeOutAt.toFixed(2)}:d=0.34:alpha=1`;
      }
      filter += `[i${item.pngIndex}];`;
      filter +=
        `[${last}][i${item.pngIndex}]overlay=0:0:eval=frame:format=auto:` +
        `enable='between(t,${startAt.toFixed(2)},${endAt.toFixed(2)})'[o${item.pngIndex}];`;
      last = `o${item.pngIndex}`;
    } else {
      filter +=
        `[${item.pngIndex}:v]format=rgba,fps=${fps},fade=t=in:st=${fadeIn.toFixed(2)}:d=0.34:alpha=1,` +
        `fade=t=out:st=${fadeOut.toFixed(2)}:d=0.34:alpha=1[i${item.pngIndex}];`;
      filter += `[${last}][i${item.pngIndex}]overlay=0:0:eval=frame:format=auto[o${item.pngIndex}];`;
      last = `o${item.pngIndex}`;
    }
    if (item.motion && item.motionIndex !== undefined) {
      const m = item.motion;
      const mi = item.motionIndex;
      filter +=
        `[${mi}:v]format=rgba,fps=${fps},fade=t=in:st=${fadeIn.toFixed(2)}:d=0.34:alpha=1,` +
        `fade=t=out:st=${fadeOut.toFixed(2)}:d=0.34:alpha=1[m${mi}];`;
      filter += `[${last}][m${mi}]overlay=x=${Math.round(m.x)}:y=${Math.round(m.y)}:eval=frame:format=auto[mm${mi}];`;
      last = `mm${mi}`;
    }
  });
  return { filter, last };
}

export function illustrationInputs(items: RenderIllustration[], firstIndex: number): IllustrationInput[] {
  let next = firstIndex;
  return items.map((item) => {
    const pngIndex = next++;
    const motionIndex = item.motion ? next++ : undefined;
    return { ...item, pngIndex, motionIndex };
  });
}

export function illustrationArgs(items: RenderIllustration[], duration: number, rel: (file: string) => string): string[] {
  return items.flatMap((item) => {
    const primary = item.animated
      ? [
        '-framerate', String(item.animated.fps || 25), '-start_number', '1',
        '-i', rel(path.join(item.animated.dir, 'frame-%05d.png')),
      ]
      : ['-loop', '1', '-framerate', '25', '-t', duration.toFixed(3), '-i', rel(item.file)];
    const motion = item.motion
      ? ['-stream_loop', '-1', '-framerate', '12', '-start_number', '1', '-i', rel(path.join(item.motion.dir, 'frame-%05d.png'))]
      : [];
    return [...primary, ...motion];
  });
}

/** Small presenter thumbnail in the corner while an illustration fills the frame. */
function pipChain(
  items: RenderIllustration[],
  pipLabel: string,
  first: string,
  pipW: number,
  pipH: number,
  canvasW: number,
  margin: number,
  top: number,
): { filter: string; last: string } {
  if (!items.length) return { filter: '', last: first };
  const n = items.length;
  const x = canvasW - pipW - margin;
  let filter = n === 1
    ? ''
    : `[${pipLabel}]split=${n}` + items.map((_, index) => `[${pipLabel}${index}]`).join('') + ';';
  let last = first;
  items.forEach((item, index) => {
    const src = n === 1 ? pipLabel : `${pipLabel}${index}`;
    const out = `pp${index}`;
    const framed = `pf${index}`;
    filter +=
      `[${last}][${src}]overlay=x=${x}:y=${top}:eval=frame:` +
      `enable='between(t,${item.start.toFixed(2)},${item.end.toFixed(2)})'[${out}];`;
    // thin ink frame so the presenter window reads on the white illustration
    filter +=
      `[${out}]drawbox=x=${x}:y=${top}:w=${pipW}:h=${pipH}:` +
      `color=0x1C1C1C@0.9:t=2:enable='between(t,${item.start.toFixed(2)},${item.end.toFixed(2)})'[${framed}];`;
    last = framed;
  });
  return { filter, last };
}

/**
 * Build the ffmpeg filter-graph arguments.
 *
 * Windows caps command lines around 32k chars, so there we write the graph to
 * a file and use FFmpeg 7+'s `-/filter_complex <file>` option-file syntax.
 * Linux/macOS have a ~2MB ARG_MAX and the distro ffmpeg may still be 5.1,
 * which does not understand `-/filter_complex` (and 7+ dropped
 * `-filter_complex_script`), so pass the graph inline via `-filter_complex`.
 */
export function filterScript(
  workDir: string,
  name: string,
  filter: string,
  platform: NodeJS.Platform = process.platform,
): string[] {
  if (platform === 'win32') {
    const file = path.join(workDir, name);
    fs.writeFileSync(file, filter, 'utf8');
    return ['-/filter_complex', file];
  }
  return ['-filter_complex', filter];
}

/**
 * Number of segment ffmpeg processes to run in parallel. Defaults to 2–3 based
 * on CPU count (leaving one core for the main process); override with
 * DEVFLOW_SEGMENT_CONCURRENCY=1..4.
 */
export function segmentConcurrency(): number {
  const override = Number(process.env.DEVFLOW_SEGMENT_CONCURRENCY || 0);
  if (Number.isFinite(override) && override >= 1) return Math.min(4, Math.floor(override));
  const cpus = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  return Math.max(2, Math.min(3, cpus - 1));
}

/**
 * Long videos: render in segments so each frame only passes through one
 * illustration overlay, then concat. Segments are independent ffmpeg calls,
 * so 2–3 run concurrently while the concat list preserves timeline order.
 */
export async function renderVideoSegmented(input: RenderInput): Promise<void> {
  const { project } = input;
  const size = ratioSize(project.ratio, input.resolution || '1080p');
  const fps = 25;
  const workDir = path.dirname(input.assFile);
  const rel = (file: string) => path.relative(workDir, file).split(path.sep).join('/');
  const items = input.illustrations || [];
  const duration = input.duration;
  const avatarWidth = Math.round(
    project.ratio === '16:9' ? size.width * 0.26 : project.ratio === '1:1' ? size.width * 0.44 : size.width * 0.56,
  );
  const avatarY = Math.round(
    project.ratio === '16:9' ? size.height * 0.12 : project.ratio === '1:1' ? size.height * 0.15 : size.height * 0.26,
  );
  const pipW = Math.round(size.width * (project.ratio === '16:9' ? 0.115 : project.ratio === '1:1' ? 0.17 : 0.2));
  const pipH = Math.round((pipW * 4) / 3);
  const margin = Math.round(size.width * 0.028);
  const pipTop = Math.round(size.height * 0.055);

  // 1) base plate: background + avatar, no subtitles / illustrations
  const baseFile = path.join(workDir, 'base.mp4');
  const baseFilter =
    `[0:v]scale=${size.width}:${size.height}:force_original_aspect_ratio=increase,crop=${size.width}:${size.height},` +
    `zoompan=z='min(1+0.00020*on,1.12)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${size.width}x${size.height}:fps=${fps},setsar=1[bg];` +
    `[1:v]scale=${avatarWidth}:-1:force_original_aspect_ratio=decrease[av];` +
    `[bg][av]overlay=x=(W-w)/2:y=${avatarY}+10*sin(t*0.9):eval=frame:format=auto:shortest=1,format=yuv420p[v]`;
  await runFfmpeg([
    '-y',
    '-loop', '1', '-framerate', String(fps), '-t', duration.toFixed(3), '-i', rel(input.background),
    ...(input.avatarFramesDir
      ? ['-framerate', String(fps), '-start_number', '1', '-i', rel(path.join(input.avatarFramesDir, '%05d.png'))]
      : ['-loop', '1', '-framerate', String(fps), '-t', duration.toFixed(3), '-i', rel(input.avatar)]),
    ...filterScript(workDir, 'filter-base.txt', baseFilter),
    '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-r', String(fps), '-an', rel(baseFile),
  ], { cwd: workDir });

  // 2) cut the timeline at illustration windows
  const segments: { from: number; to: number; item?: RenderIllustration }[] = [];
  let cursor = 0;
  for (const item of items) {
    const start = Math.max(0, item.start - 0.4);
    const end = Math.min(duration, item.end + 0.2);
    if (start > cursor + 0.05) segments.push({ from: cursor, to: start });
    segments.push({ from: Math.max(cursor, start), to: end, item });
    cursor = Math.max(cursor, end);
  }
  if (cursor < duration - 0.05) segments.push({ from: cursor, to: duration });

  const listLines = new Array<string>(segments.length);
  let completed = 0;
  const concurrency = segmentConcurrency();
  await runWithConcurrency(segments, concurrency, async (seg, index) => {
    const segDur = Math.max(1 / fps, Math.round((seg.to - seg.from) * fps) / fps);
    const out = path.join(workDir, `seg-${String(index).padStart(3, '0')}.mp4`);
    const encode = [
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
      '-r', String(fps), '-t', segDur.toFixed(3), '-an', rel(out),
    ];
    if (!seg.item) {
      await runFfmpeg([
        '-y', '-ss', seg.from.toFixed(3), '-t', segDur.toFixed(3), '-i', rel(baseFile), ...encode,
      ], { cwd: workDir });
    } else {
      const item = seg.item;
      const localStart = Math.max(0.05, item.start - seg.from);
      const localEndGlobal = Math.max(localStart + 0.2, item.end - seg.from);
      const segItem: RenderIllustration = {
        ...item,
        start: localStart,
        end: localEndGlobal,
      };
      const segInputs = illustrationInputs([segItem], 1);
      const chain = illustrationChain(segInputs, fps, 'b');
      const args = [
        '-y', '-ss', seg.from.toFixed(3), '-t', segDur.toFixed(3), '-i', rel(baseFile),
        ...illustrationArgs([segItem], segDur, rel),
      ];
      let filter = `[0:v]setsar=1[b];${chain.filter}`;
      let last = chain.last;
      const pipIndex = args.filter((token) => token === '-i').length;
      if (input.avatarFramesDir) {
        args.push('-start_number', String(Math.round(seg.from * fps) + 1), '-framerate', String(fps),
          '-t', segDur.toFixed(3), '-i', rel(path.join(input.avatarFramesDir, '%05d.png')));
      } else {
        args.push('-loop', '1', '-framerate', String(fps), '-t', segDur.toFixed(3), '-i', rel(input.avatar));
      }
      filter +=
        `;[${pipIndex}:v]scale=${pipW}:${pipH}:force_original_aspect_ratio=decrease,format=rgba[p];` +
        `[${last}][p]overlay=x=${size.width - pipW - margin}:y=${pipTop}:eval=frame:` +
        `enable='between(t,${localStart.toFixed(2)},${(item.end - seg.from).toFixed(2)})'[op]`;
      last = 'op';
      await runFfmpeg([...args, ...filterScript(workDir, `filter-seg-${index}.txt`, filter), '-map', `[${last}]`, ...encode], {
        cwd: workDir,
      });
    }
    listLines[index] = `file '${path.basename(out)}'`;
    completed += 1;
    input.onProgress?.((completed / segments.length) * 0.9);
  });

  const listFile = path.join(workDir, 'segments.txt');
  fs.writeFileSync(listFile, listLines.join('\n'), 'utf8');
  const joined = path.join(workDir, 'joined.mp4');
  await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', rel(listFile), '-c', 'copy', rel(joined)], { cwd: workDir });

  // 3) final pass: outro panel, subtitles, fades, audio
  const fadeOutStart = Math.max(0, duration - 0.7);
  const outroFilter = input.outro?.enabled
    ? `drawbox=x=iw*0.08:y=ih*0.38:w=iw*0.84:h=ih*0.22:color=0x0B0B0D@0.93:t=fill:enable='gte(t,${input.outro.start.toFixed(2)})'` +
      `,drawbox=x=iw*0.08:y=ih*0.38:w=iw*0.84:h=4:color=0xE8B44C@0.9:t=fill:enable='gte(t,${input.outro.start.toFixed(2)})',`
    : '';
  const finalFilter =
    `[0:v]${outroFilter}subtitles=${rel(input.assFile)}:fontsdir=${rel(input.fontsDir)},` +
    `fade=t=in:st=0:d=0.45,fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.7,format=yuv420p[v]`;
  await runFfmpeg([
    '-y', '-i', rel(joined), '-i', rel(input.audio),
    ...filterScript(workDir, 'filter-final.txt', finalFilter),
    '-map', '[v]', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-r', String(fps),
    '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart',
    '-t', duration.toFixed(3), rel(input.output),
  ], { cwd: workDir });

  const posterTime = input.posterAt ?? pickPosterTime({
    duration,
    illustrations: posterSourceFor(input.illustrations),
    outroStart: input.outro?.enabled ? input.outro.start : undefined,
  });
  await runFfmpeg([
    '-y', '-ss', String(Math.min(duration, Math.max(0, posterTime)).toFixed(3)), '-i', rel(input.output),
    '-frames:v', '1', '-q:v', '3', rel(input.poster),
  ], { cwd: workDir });
  if (!fs.existsSync(input.poster)) throw new Error('封面截帧失败');
}

export async function renderVideo(input: RenderInput): Promise<void> {
  const { project } = input;
  const size = ratioSize(project.ratio, input.resolution || '1080p');
  const fps = 25;
  const avatarWidth = Math.round(
    project.ratio === '16:9' ? size.width * 0.26 : project.ratio === '1:1' ? size.width * 0.44 : size.width * 0.56,
  );
  const avatarY = Math.round(
    project.ratio === '16:9' ? size.height * 0.12 : project.ratio === '1:1' ? size.height * 0.15 : size.height * 0.26,
  );
  const fadeOutStart = Math.max(0, input.duration - 0.7);
  const workDir = path.dirname(input.assFile);
  const rel = (file: string) => path.relative(workDir, file).split(path.sep).join('/');
  const outroFilter = input.outro?.enabled
    ? `drawbox=x=iw*0.08:y=ih*0.38:w=iw*0.84:h=ih*0.22:color=0x0B0B0D@0.93:t=fill:enable='gte(t,${input.outro.start.toFixed(2)})'` +
      `,drawbox=x=iw*0.08:y=ih*0.38:w=iw*0.84:h=4:color=0xE8B44C@0.9:t=fill:enable='gte(t,${input.outro.start.toFixed(2)})',`
    : '';

  const items = illustrationInputs(input.illustrations || [], 3);
  const illChain = illustrationChain(items, fps, 'o1');
  const pipW = Math.round(size.width * (project.ratio === '16:9' ? 0.115 : project.ratio === '1:1' ? 0.17 : 0.20));
  const pipH = Math.round(pipW * 4 / 3);
  const pip = pipChain(items, 'pip', illChain.last, pipW, pipH, size.width, Math.round(size.width * 0.028), Math.round(size.height * 0.055));
  const avatarPrep = items.length
    ? `[1:v]scale=${avatarWidth}:-1:force_original_aspect_ratio=decrease,split=2[av][avpip];` +
      `[avpip]scale=${pipW}:${pipH}:force_original_aspect_ratio=decrease[pip];`
    : `[1:v]scale=${avatarWidth}:-1:force_original_aspect_ratio=decrease[av];`;

  const filter = [
    `[0:v]scale=${size.width}:${size.height}:force_original_aspect_ratio=increase,crop=${size.width}:${size.height},` +
      `zoompan=z='min(1+0.00020*on,1.12)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${size.width}x${size.height}:fps=${fps},setsar=1[bg];`,
    avatarPrep,
    `[bg][av]overlay=x=(W-w)/2:y=${avatarY}+10*sin(t*0.9):eval=frame:format=auto:shortest=1[o1];`,
    illChain.filter,
    pip.filter,
    `[${pip.last}]${outroFilter}subtitles=${rel(input.assFile)}:fontsdir=${rel(input.fontsDir)},` +
      `fade=t=in:st=0:d=0.45,fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.7,format=yuv420p[v]`,
  ].join('');

  const args = [
    '-y',
    '-loop',
    '1',
    '-framerate',
    String(fps),
    '-t',
    input.duration.toFixed(3),
    '-i',
    rel(input.background),
    ...(input.avatarFramesDir
      ? ['-framerate', String(fps), '-start_number', '1', '-i', rel(path.join(input.avatarFramesDir, '%05d.png'))]
      : ['-loop', '1', '-framerate', String(fps), '-t', input.duration.toFixed(3), '-i', rel(input.avatar)]),
    '-i',
    rel(input.audio),
    ...illustrationArgs(items, input.duration, rel),
    ...filterScript(workDir, 'filter-video.txt', filter),
    '-map',
    '[v]',
    '-map',
    '2:a',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-r',
    String(fps),
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-shortest',
    '-movflags',
    '+faststart',
    '-t',
    input.duration.toFixed(3),
    '-progress',
    'pipe:1',
    '-nostats',
    rel(input.output),
  ];

  await runFfmpeg(args, {
    cwd: workDir,
    onProgress: (seconds) => input.onProgress?.(Math.min(1, seconds / Math.max(1, input.duration))),
  });

  const posterTime = input.posterAt ?? pickPosterTime({
    duration: input.duration,
    illustrations: posterSourceFor(input.illustrations),
    outroStart: input.outro?.enabled ? input.outro.start : undefined,
  });
  await runFfmpeg([
    '-y',
    '-ss',
    String(Math.min(input.duration, Math.max(0, posterTime)).toFixed(3)),
    '-i',
    input.output,
    '-frames:v',
    '1',
    '-q:v',
    '3',
    input.poster,
  ]);
  if (!fs.existsSync(input.poster)) {
    throw new Error('封面截帧失败');
  }
}

export interface DriverRenderInput {
  video: string;
  audio: string;
  assFile: string;
  fontsDir: string;
  output: string;
  poster: string;
  posterAt?: number;
  duration: number;
  ratio: Ratio;
  resolution?: '720p' | '1080p';
  outro?: { enabled: boolean; start: number };
  illustrations?: RenderIllustration[];
}

/** Render with a real talking-head video as the base layer (subtitles + branding on top). */
export async function renderDriverVideo(input: DriverRenderInput): Promise<void> {
  const size = ratioSize(input.ratio, input.resolution || '1080p');
  const workDir = path.dirname(input.assFile);
  const rel = (file: string) => path.relative(workDir, file).split(path.sep).join('/');
  const fadeOutStart = Math.max(0, input.duration - 0.7);
  const outroFilter = input.outro?.enabled
    ? `drawbox=x=iw*0.08:y=ih*0.38:w=iw*0.84:h=ih*0.22:color=0x0B0B0D@0.93:t=fill:enable='gte(t,${input.outro.start.toFixed(2)})'` +
      `,drawbox=x=iw*0.08:y=ih*0.38:w=iw*0.84:h=4:color=0xE8B44C@0.9:t=fill:enable='gte(t,${input.outro.start.toFixed(2)})',`
    : '';
  const items = illustrationInputs(input.illustrations || [], 2);
  const illChain = illustrationChain(items, 25, items.length ? 'base1' : 'base');
  const pipW = Math.round(size.width * (input.ratio === '16:9' ? 0.15 : input.ratio === '1:1' ? 0.20 : 0.20));
  const pipH = Math.round((pipW * size.height) / size.width);
  const pip = pipChain(items, 'pip', illChain.last, pipW, pipH, size.width, Math.round(size.width * 0.028), Math.round(size.height * 0.05));
  const baseSplit = items.length ? `[base]split=2[base1][braw];[braw]scale=${pipW}:${pipH}[pip];` : '';
  const filter =
    `[0:v]tpad=stop_mode=clone:stop_duration=8,scale=${size.width}:${size.height}:force_original_aspect_ratio=increase,` +
    `crop=${size.width}:${size.height},` +
    `zoompan=z='min(1+0.030*on/${Math.max(1, Math.round(input.duration * 25))},1.035)':d=1:` +
    `x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${size.width}x${size.height}:fps=25,setsar=1[base];` +
    baseSplit +
    illChain.filter +
    pip.filter +
    `[${pip.last}]${outroFilter}subtitles=${rel(input.assFile)}:fontsdir=${rel(input.fontsDir)},` +
    `fade=t=in:st=0:d=0.45,fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.7,format=yuv420p[v]`;
  await runFfmpeg([
    '-y',
    '-i',
    rel(input.video),
    '-i',
    rel(input.audio),
    ...illustrationArgs(items, input.duration, rel),
    ...filterScript(workDir, 'filter-driver.txt', filter),
    '-map',
    '[v]',
    '-map',
    '1:a',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-r',
    '25',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-shortest',
    '-movflags',
    '+faststart',
    '-t',
    input.duration.toFixed(3),
    rel(input.output),
  ], { cwd: workDir });
  const posterTime = input.posterAt ?? pickPosterTime({
    duration: input.duration,
    illustrations: posterSourceFor(input.illustrations),
    outroStart: input.outro?.enabled ? input.outro.start : undefined,
  });
  await runFfmpeg([
    '-y',
    '-ss',
    String(Math.min(input.duration, Math.max(0, posterTime)).toFixed(3)),
    '-i',
    input.output,
    '-frames:v',
    '1',
    '-q:v',
    '3',
    input.poster,
  ]);
}

export function prepareWorkDir(projectId: string, jobId: string): string {  const dir = path.join(TMP_DIR, `${projectId}-${jobId}`);
  fs.mkdirSync(path.join(dir, 'txt'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'fonts'), { recursive: true });
  return dir;
}

export function assetBackground(style: string): string {
  const map: Record<string, string> = {
    impact: 'bg-impact.png',
    cinema: 'bg-cinema.png',
    paper: 'bg-paper.png',
    neon: 'bg-neon.png',
  };
  return path.resolve(process.cwd(), 'data', 'assets', 'backgrounds', map[style] || map.impact);
}

export function shotChars(shots: Shot[]): number {
  return shots.reduce((sum, shot) => sum + countChars(shot.text), 0);
}
