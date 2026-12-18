import { DB_FILE } from './config.ts';
import { get } from './db.ts';
import { diskHealth } from './disk.ts';
import { mediaFonts } from './fonts.ts';
import { illustrationEngine } from './illustration.ts';

export { diskHealth } from './disk.ts';
export type { DiskHealth } from './disk.ts';

export interface DbHealth {
  ok: boolean;
  path: string;
  migrations: number;
  message?: string;
}

export function dbHealth(): DbHealth {
  try {
    const probe = get<{ ok: number }>('SELECT 1 as ok');
    const row = get<{ n: number }>('SELECT COUNT(*) as n FROM schema_migrations');
    return { ok: probe?.ok === 1, path: DB_FILE, migrations: row?.n || 0 };
  } catch (error) {
    return { ok: false, path: DB_FILE, migrations: 0, message: (error as Error).message };
  }
}

export function fontsHealth(): {
  ok: boolean;
  family: string;
  files: number;
  path: string;
  message: string;
} {
  const fonts = mediaFonts();
  return {
    ok: fonts.ok,
    family: fonts.family,
    files: fonts.files.length,
    path: fonts.files[0] || '',
    message: fonts.ok ? `已解析 ${fonts.files.length} 个中文字体文件` : '未找到可用中文字体，字幕可能显示为方块',
  };
}

export function illustrationHealth(): {
  ok: boolean;
  ready: boolean;
  python: string;
  script: string;
  message: string;
} {
  const engine = illustrationEngine();
  return { ...engine, ok: engine.ready };
}

/** Sync checks used by both /api/health and /api/bootstrap. */
export function localChecks() {
  const db = dbHealth();
  const fonts = fontsHealth();
  const illustration = illustrationHealth();
  const disk = diskHealth();
  return {
    db,
    fonts,
    illustration,
    disk,
    ok: Boolean(db.ok && fonts.ok && illustration.ok && disk.ok),
  };
}
