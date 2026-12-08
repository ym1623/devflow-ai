import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_FILE, MIGRATIONS_DIR } from './config.ts';

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

/**
 * Apply every `database/migrations/*.sql` file once, in file-name order, and
 * record it in `schema_migrations`. Migrations are the single source of truth
 * for the schema: the application never issues DDL at runtime.
 */
export function migrate(): { applied: string[]; skipped: string[] } {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  );`);
  const applied: string[] = [];
  const skipped: string[] = [];
  if (!fs.existsSync(MIGRATIONS_DIR)) return { applied, skipped };

  const done = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as { version: string }[]).map((row) => row.version),
  );
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (done.has(version)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    try {
      db.exec('BEGIN');
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(version, new Date().toISOString());
      db.exec('COMMIT');
      applied.push(version);
    } catch (error) {
      db.exec('ROLLBACK');
      const message = (error as Error).message || '';
      // a database created before migrations were introduced already has the change
      if (/duplicate column name/i.test(message)) {
        db.prepare('INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
          version,
          new Date().toISOString(),
        );
        skipped.push(version);
        continue;
      }
      throw new Error(`migration ${file} failed: ${message}`);
    }
  }
  return { applied, skipped };
}

export const migrationResult = migrate();

export function all<T = any>(sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as any[])) as T[];
}

export function get<T = any>(sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...(params as any[])) as T | undefined;
}

export function run(sql: string, ...params: unknown[]): void {
  db.prepare(sql).run(...(params as any[]));
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function jsonParse<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
