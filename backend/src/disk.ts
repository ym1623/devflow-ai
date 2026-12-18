import fs from 'node:fs';
import { DATA_DIR } from './config.ts';

export interface DiskHealth {
  ok: boolean;
  path: string;
  freeBytes: number;
  totalBytes: number;
  freePercent: number;
  minFreeBytes: number;
  message: string;
}

/** Disk space guard for DATA_DIR (override threshold with DEVFLOW_MIN_FREE_MB). */
export function diskHealth(dir: string = DATA_DIR): DiskHealth {
  const minFreeMbRaw = Number(process.env.DEVFLOW_MIN_FREE_MB || 500);
  const minFreeMb = Number.isFinite(minFreeMbRaw) && minFreeMbRaw >= 0 ? minFreeMbRaw : 500;
  const minFreeBytes = Math.round(minFreeMb * 1024 * 1024);
  try {
    const stats = fs.statfsSync(dir);
    const totalBytes = Number(stats.blocks) * Number(stats.bsize);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    const freePercent = totalBytes > 0 ? Math.round((freeBytes / totalBytes) * 1000) / 10 : 0;
    const ok = freeBytes >= minFreeBytes;
    return {
      ok,
      path: dir,
      freeBytes: Math.round(freeBytes),
      totalBytes: Math.round(totalBytes),
      freePercent,
      minFreeBytes,
      message: ok ? '' : `磁盘剩余空间不足（需要至少 ${Math.round(minFreeMb)} MB）`,
    };
  } catch (error) {
    return {
      ok: false,
      path: dir,
      freeBytes: 0,
      totalBytes: 0,
      freePercent: 0,
      minFreeBytes,
      message: (error as Error).message,
    };
  }
}
