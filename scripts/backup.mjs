#!/usr/bin/env node
/**
 * Create a restorable backup of the runtime database and media.
 *
 *   node scripts/backup.mjs [--out <dir>] [--keep <n>]
 *
 * Layout:
 *   <out>/devflow-backup-YYYYMMDD-HHMMSS/
 *     voicestage.db   consistent SQLite snapshot (VACUUM INTO, WAL-safe)
 *     media/          data/media (videos, posters, illustrations, avatars…)
 *     uploads/        data/uploads (if present)
 *     manifest.json   sizes, sha256, migrations, table counts, restore hint
 *
 * The backup is staged under a `.tmp-*` directory and renamed into place only
 * after the database integrity check and all copies succeed.
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, DB_FILE, MEDIA_DIR, UPLOAD_DIR } from '../backend/src/config.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index < 0) return '';
  return process.argv[index + 1] || '';
}

// Default inside the data volume: in Docker /app/data is the persistent mount,
// so a plain `node scripts/backup.mjs` inside the container survives redeploys.
const outArg = argValue('--out') || process.env.VOICESTAGE_BACKUP_DIR || path.join(DATA_DIR, 'backups');
const outDir = path.resolve(outArg);
const keepRaw = argValue('--keep') || process.env.VOICESTAGE_BACKUP_KEEP || '7';
const keep = Number.isFinite(Number(keepRaw)) ? Math.max(0, Math.trunc(Number(keepRaw))) : 7;

function sha256File(file) {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!read) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function dirStats(dir) {
  if (!fs.existsSync(dir)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const stat = fs.lstatSync(full);
      if (stat.isDirectory()) walk(full);
      else {
        files += 1;
        bytes += stat.size;
      }
    }
  };
  walk(dir);
  return { files, bytes };
}

function uniqueBackupName() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  let name = `devflow-backup-${stamp}`;
  for (let suffix = 2; fs.existsSync(path.join(outDir, name)); suffix++) {
    name = `devflow-backup-${stamp}-${suffix}`;
  }
  return name;
}

function pruneBackups(currentDir) {
  if (keep <= 0) return [];
  const backups = fs
    .readdirSync(outDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^devflow-backup-\d{8}-\d{6}(-\d+)?$/.test(entry.name))
    .map((entry) => {
      const full = path.join(outDir, entry.name);
      return { full, mtime: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => a.mtime - b.mtime);
  const removed = [];
  while (backups.length > keep) {
    const oldest = backups[0];
    if (oldest.full === currentDir) break;
    backups.shift();
    fs.rmSync(oldest.full, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    removed.push(path.basename(oldest.full));
  }
  return removed;
}

function main() {
  if (!fs.existsSync(DB_FILE)) {
    console.error(`[backup] 失败：数据库不存在 ${DB_FILE}`);
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const name = uniqueBackupName();
  const finalDir = path.join(outDir, name);
  const tempDir = path.join(outDir, `.tmp-${name}-${process.pid}-${randomUUID().slice(0, 8)}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const snapshotFile = path.join(tempDir, 'voicestage.db');
    const source = new DatabaseSync(DB_FILE);
    try {
      source.exec(`VACUUM INTO '${snapshotFile.replace(/'/g, "''")}'`);
    } finally {
      source.close();
    }

    const check = new DatabaseSync(snapshotFile, { readOnly: true });
    let integrity = '';
    let migrations = [];
    let counts = { projects: 0, jobs: 0, publishPlans: 0 };
    try {
      const integrityRow = check.prepare('PRAGMA integrity_check').get();
      integrity = String(integrityRow?.integrity_check ?? Object.values(integrityRow || {})[0] ?? '');
      if (integrity !== 'ok') throw new Error(`数据库快照完整性检查失败：${integrity}`);
      migrations = check
        .prepare('SELECT version FROM schema_migrations ORDER BY version')
        .all()
        .map((row) => row.version);
      counts = {
        projects: Number(check.prepare('SELECT COUNT(*) as n FROM projects').get()?.n || 0),
        jobs: Number(check.prepare('SELECT COUNT(*) as n FROM jobs').get()?.n || 0),
        publishPlans: Number(check.prepare('SELECT COUNT(*) as n FROM publish_plans').get()?.n || 0),
      };
    } finally {
      check.close();
    }

    fs.mkdirSync(path.join(tempDir, 'media'), { recursive: true });
    if (fs.existsSync(MEDIA_DIR)) {
      fs.cpSync(MEDIA_DIR, path.join(tempDir, 'media'), { recursive: true, preserveTimestamps: true });
    }
    if (fs.existsSync(UPLOAD_DIR)) {
      fs.cpSync(UPLOAD_DIR, path.join(tempDir, 'uploads'), { recursive: true, preserveTimestamps: true });
    }

    const mediaStats = dirStats(path.join(tempDir, 'media'));
    const uploadStats = dirStats(path.join(tempDir, 'uploads'));
    const dbBytes = fs.statSync(snapshotFile).size;
    const manifest = {
      format: 'devflow-backup-v1',
      createdAt: new Date().toISOString(),
      source: { dataDir: DATA_DIR, dbFile: DB_FILE },
      database: {
        file: 'voicestage.db',
        bytes: dbBytes,
        sha256: sha256File(snapshotFile),
        integrity,
        migrations,
        counts,
      },
      media: { dir: 'media', ...mediaStats },
      uploads: { dir: 'uploads', ...uploadStats },
      restore:
        '停止服务；将 voicestage.db、media/、uploads/ 复制回 data/；删除旧的 voicestage.db-wal 与 voicestage.db-shm；启动服务。',
    };
    fs.writeFileSync(path.join(tempDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    fs.renameSync(tempDir, finalDir);
    const pruned = pruneBackups(finalDir);

    console.log(`backup: ${finalDir}`);
    console.log(`database: ${dbBytes} bytes, ${manifest.database.migrations.length} migrations, integrity ok`);
    console.log(`media: ${mediaStats.files} files / ${mediaStats.bytes} bytes`);
    console.log(`uploads: ${uploadStats.files} files / ${uploadStats.bytes} bytes`);
    if (pruned.length) console.log(`pruned: ${pruned.join(', ')}`);
    console.log(JSON.stringify({
      ok: true,
      dir: finalDir,
      database: manifest.database,
      media: manifest.media,
      uploads: manifest.uploads,
      pruned,
    }));
  } catch (error) {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    console.error(`[backup] 失败：${(error && error.message) || error}`);
    process.exit(1);
  }
}

main();
