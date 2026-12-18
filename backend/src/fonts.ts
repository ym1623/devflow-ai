import fs from 'node:fs';
import path from 'node:path';
import { probeTtlMs } from './probe-cache.ts';

/**
 * Cross-platform font discovery for burned-in subtitles.
 *
 * ffmpeg's libass resolves the family name written into the ASS stylesheet, so
 * we both copy the matching font files into the job's `fonts/` directory and
 * write the *actual* family name that belongs to the chosen file. Hardcoding
 * "Microsoft YaHei" worked on Windows but broke Linux/Docker deployments where
 * only Noto CJK is installed.
 */

const LINUX_FONTS = [
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
  '/usr/share/fonts/truetype/arphic/ukai.ttc',
  '/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf',
];

const WINDOWS_FONTS = [
  'C:/Windows/Fonts/msyhbd.ttc',
  'C:/Windows/Fonts/msyh.ttc',
  'C:/Windows/Fonts/simhei.ttf',
  'C:/Windows/Fonts/simkai.ttf',
];

const MAC_FONTS = [
  '/System/Library/Fonts/PingFang.ttc',
  '/System/Library/Fonts/Hiragino Sans GB.ttc',
  '/System/Library/Fonts/STHeiti Medium.ttc',
  '/Library/Fonts/Arial Unicode.ttf',
];

function extraFontFiles(): string[] {
  const dirs = [process.env.DEVFLOW_FONTS_DIR, process.env.VOICESTAGE_FONTS_DIR]
    .filter(Boolean)
    .map((dir) => path.resolve(String(dir)));
  const out: string[] = [];
  for (const dir of dirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir).sort()) {
        if (/\.(ttc|ttf|otf)$/i.test(name)) out.push(path.join(dir, name));
      }
    } catch {
      // unreadable font directory: keep looking at the standard locations
    }
  }
  return out;
}

/** Ordered font candidates: explicit env override, platform fonts, custom dirs. */
export function candidateFontPaths(): string[] {
  const envFont = (process.env.DEVFLOW_FONT || process.env.VOICESTAGE_FONT || '').trim();
  const ordered = [
    ...(envFont ? [path.resolve(envFont)] : []),
    ...(process.platform === 'win32' ? WINDOWS_FONTS : []),
    ...(process.platform === 'darwin' ? MAC_FONTS : []),
    ...(process.platform === 'linux' ? LINUX_FONTS : []),
    // always keep all platform lists at the tail so a repo copied across OSes
    // (or a test pointing env at a simulated path) can still find a font
    ...WINDOWS_FONTS,
    ...MAC_FONTS,
    ...LINUX_FONTS,
    ...extraFontFiles(),
  ];
  return [...new Set(ordered)];
}

/** Map a font file name to the family name fontconfig/libass expects. */
export function fontFamilyFor(file: string, explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim();
  const base = path.basename(file).toLowerCase();
  const rules: [RegExp, string][] = [
    [/^msyh/, 'Microsoft YaHei'],
    [/^simhei/, 'SimHei'],
    [/^simkai/, 'KaiTi'],
    [/^simsun/, 'SimSun'],
    [/^notosanscjk.*\.ttc$/, 'Noto Sans CJK SC'],
    [/^notosanscjk.*\.otf$/, 'Noto Sans CJK SC'],
    [/^notoserifcjk/, 'Noto Serif CJK SC'],
    [/^notosanssc/, 'Noto Sans SC'],
    [/^notoserifsc/, 'Noto Serif SC'],
    [/^wqy-zenhei/, 'WenQuanYi Zen Hei'],
    [/^wqy-microhei/, 'WenQuanYi Micro Hei'],
    [/^ukai/, 'AR PL UKai CN'],
    [/^uming/, 'AR PL UMing CN'],
    [/^pingfang/, 'PingFang SC'],
    [/^hiragino sans gb/, 'Hiragino Sans GB'],
    [/^stheiti/, 'STHeiti'],
    [/^arial unicode/, 'Arial Unicode MS'],
  ];
  for (const [pattern, family] of rules) {
    if (pattern.test(base)) return family;
  }
  const explicitFamily = (process.env.DEVFLOW_FONT_FAMILY || process.env.VOICESTAGE_FONT_FAMILY || '').trim();
  if (explicitFamily) return explicitFamily;
  const stem = path.basename(file, path.extname(file)).replace(/[-_]+/g, ' ').trim();
  return stem || 'sans-serif';
}

export interface MediaFonts {
  /** Family name to write into ASS styles (or sans-serif when nothing was found). */
  family: string;
  /** Existing font files copied into the render work dir for libass. */
  files: string[];
  ok: boolean;
}

/**
 * Pick the primary subtitle font and the files to ship into the job work dir.
 * Optional `candidates` makes this testable without touching the real system.
 */
export function resolveMediaFonts(candidates: string[] = candidateFontPaths()): MediaFonts {
  const files = [...new Set(candidates.filter((file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  }))];
  if (!files.length) return { family: 'sans-serif', files: [], ok: false };
  const primary = files[0];
  const explicitFamily = (process.env.DEVFLOW_FONT_FAMILY || process.env.VOICESTAGE_FONT_FAMILY || '').trim();
  return {
    family: fontFamilyFor(primary, process.env.DEVFLOW_FONT ? explicitFamily : undefined),
    files,
    ok: true,
  };
}

/** Cached variant used during rendering; re-probed after the probe TTL so a missing font surfaces in /api/health. */
let cached: MediaFonts | null = null;
let cachedAt = 0;
export function mediaFonts(force = false): MediaFonts {
  if (force || !cached || Date.now() - cachedAt >= probeTtlMs()) {
    cached = resolveMediaFonts();
    cachedAt = Date.now();
  }
  return cached;
}

export function subtitleFontFamily(): string {
  return mediaFonts().family;
}

export function mediaFontFiles(): string[] {
  return mediaFonts().files;
}
