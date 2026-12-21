import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR, TMP_DIR } from './config.ts';
import { logJson } from './observability.ts';

export interface CleanupOptions {
  tmpDir?: string;
  cacheDir?: string;
  /** entries in tmp/ older than this are removed */
  maxAgeMs?: number;
  now?: number;
}

export interface CleanupResult {
  removed: string[];
  freedBytes: number;
  cacheTempRemoved: number;
}

function safeReadDir(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Recursively measure a file or directory without following symlinks. */
export function entrySizeBytes(target: string): number {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(target);
  } catch {
    return 0;
  }
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  for (const entry of safeReadDir(target)) {
    total += entrySizeBytes(path.join(target, entry.name));
  }
  return total;
}

/**
 * Startup housekeeping: remove expired render work dirs from `data/tmp` and
 * leftover `.tmp-*` staging directories in the motion cache (a crash during a
 * cache write can leave these behind; they are never valid cache entries).
 */
export function cleanupStaleTemp(options: CleanupOptions = {}): CleanupResult {
  const tmpDir = options.tmpDir || TMP_DIR;
  const cacheDir = options.cacheDir || CACHE_DIR;
  const ttlHoursRaw = Number(process.env.VOICESTAGE_TMP_TTL_HOURS || 24);
  const ttlHours = Number.isFinite(ttlHoursRaw) && ttlHoursRaw > 0 ? ttlHoursRaw : 24;
  const maxAgeMs = options.maxAgeMs ?? ttlHours * 3600_000;
  const now = options.now ?? Date.now();

  const removed: string[] = [];
  let freedBytes = 0;
  for (const entry of safeReadDir(tmpDir)) {
    const full = path.join(tmpDir, entry.name);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (now - stat.mtimeMs < maxAgeMs) continue;
    freedBytes += entrySizeBytes(full);
    try {
      fs.rmSync(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      removed.push(full);
    } catch {
      // keep going: one locked file must not block startup
    }
  }

  let cacheTempRemoved = 0;
  for (const cacheName of ['motion', 'lipsync', 'storyboard-frames']) {
    const cacheDirPath = path.join(cacheDir, cacheName);
    for (const entry of safeReadDir(cacheDirPath)) {
      if (!entry.name.startsWith('.tmp-')) continue;
      const full = path.join(cacheDirPath, entry.name);
      freedBytes += entrySizeBytes(full);
      try {
        fs.rmSync(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        cacheTempRemoved += 1;
      } catch {
        // ignore locked entries; the next startup will try again
      }
    }
  }

  const result: CleanupResult = { removed, freedBytes, cacheTempRemoved };
  if (removed.length || cacheTempRemoved) {
    logJson('cleanup', {
      removed: removed.length,
      cacheTempRemoved,
      freedBytes,
    });
  }
  return result;
}
