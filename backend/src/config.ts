import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** backend/ — works both from src/ during dev and from a packaged build. */
export const BACKEND_ROOT = path.resolve(here, '..');
/** repository root: backend/.. */
export const PROJECT_ROOT = path.resolve(BACKEND_ROOT, '..');

export const DATA_DIR = process.env.VOICESTAGE_DATA
  ? path.resolve(process.env.VOICESTAGE_DATA)
  : path.join(PROJECT_ROOT, 'data');

export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const ASSET_DIR = path.join(DATA_DIR, 'assets');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const DB_FILE = process.env.VOICESTAGE_DB
  ? path.resolve(process.env.VOICESTAGE_DB)
  : path.join(DATA_DIR, 'voicestage.db');

/** Versioned SQL migrations, applied in file-name order at boot. */
export const MIGRATIONS_DIR = path.join(PROJECT_ROOT, 'database', 'migrations');
export const SEEDS_DIR = path.join(PROJECT_ROOT, 'database', 'seeds');

export const WEB_DIR = path.join(PROJECT_ROOT, 'frontend', 'public');

/**
 * Local binaries (ffmpeg, the Python venv, Wav2Lip checkpoints) — never committed.
 * Set VOICESTAGE_TOOLS when the toolchain lives outside the repository.
 */
export const TOOLS_DIR = process.env.VOICESTAGE_TOOLS
  ? path.resolve(process.env.VOICESTAGE_TOOLS)
  : path.join(PROJECT_ROOT, '.tools');

/** Python media engines that ship with the backend (versioned source). */
export const ENGINE_DIR = path.join(BACKEND_ROOT, 'engines');

export const PORT = Number(process.env.PORT || 8787);
export const HOST = process.env.HOST || '127.0.0.1';

export const FONT_FILE = fs.existsSync('C:/Windows/Fonts/msyhbd.ttc')
  ? 'C:/Windows/Fonts/msyhbd.ttc'
  : 'C:/Windows/Fonts/msyh.ttc';

for (const dir of [DATA_DIR, MEDIA_DIR, ASSET_DIR, UPLOAD_DIR, TMP_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

/** Resolve ffmpeg / ffprobe from env, the local toolchain or PATH. */
export function findBinary(name: 'ffmpeg' | 'ffprobe'): string | null {
  const envKey = name === 'ffmpeg' ? process.env.FFMPEG_PATH : process.env.FFPROBE_PATH;
  const candidates: string[] = [];
  if (envKey) candidates.push(envKey);
  candidates.push(
    path.join(TOOLS_DIR, 'ffmpeg', 'bin', `${name}.exe`),
    path.join(TOOLS_DIR, 'ffmpeg', `${name}.exe`),
  );
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  // fall back to PATH lookup done lazily by callers (spawn handles it), report null
  return null;
}

/** Python used by the optional edge-tts engine and the media engines. */
export const PYTHON_CANDIDATES = [
  process.env.VOICESTAGE_PYTHON,
  path.join(TOOLS_DIR, 'pyenv', 'Scripts', 'python.exe'),
  path.join(TOOLS_DIR, 'pyenv', 'bin', 'python'),
].filter(Boolean) as string[];
