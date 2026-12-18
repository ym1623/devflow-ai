/**
 * T-36: backup script produces a consistent, integrity-checked snapshot of the
 * SQLite database plus media/uploads that can be restored into a fresh data dir.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-backup-data-'));
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-backup-out-'));
const EMPTY = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-backup-empty-'));
const env = { ...process.env, VOICESTAGE_DATA: DATA };

const run = (args, extraEnv = {}) => spawnSync(process.execPath, args, {
  cwd: root,
  encoding: 'utf8',
  timeout: 120_000,
  env: { ...env, ...extraEnv },
});

const backupDirs = (dir = OUT) => fs.readdirSync(dir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('devflow-backup-'))
  .map((entry) => path.join(dir, entry.name))
  .sort();

const runBackup = (dir = OUT, keep = '7') => {
  const result = run(['scripts/backup.mjs', '--out', dir, '--keep', String(keep)]);
  assert.equal(result.status, 0, `backup failed:\n${result.stdout}\n${result.stderr}`);
  const jsonLine = result.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
  return JSON.parse(jsonLine);
};

before(() => {
  const migrated = run(['scripts/migrate.mjs']);
  assert.equal(migrated.status, 0, migrated.stderr);
  const dbFile = path.join(DATA, 'voicestage.db');
  const db = new DatabaseSync(dbFile);
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO projects (id, title, status, topic, created_at, updated_at) VALUES (?, ?, 'draft', ?, ?, ?)",
  ).run('prj_backup_test', '备份测试项目', '备份主题', now, now);
  db.close();

  const mediaDir = path.join(DATA, 'media', 'projects', 'prj_backup_test');
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.writeFileSync(path.join(mediaDir, 'video.mp4'), Buffer.from('fake-mp4-payload-for-backup'));
  fs.writeFileSync(path.join(mediaDir, 'poster.jpg'), Buffer.alloc(2048, 7));
  fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });
  fs.writeFileSync(path.join(DATA, 'uploads', 'custom.png'), Buffer.from('upload-payload'));
});

after(() => {
  for (const dir of [DATA, OUT, EMPTY]) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('backup snapshots the database, media and uploads with an integrity manifest', () => {
  const summary = runBackup(OUT, 7);
  assert.equal(summary.ok, true);
  assert.equal(summary.database.integrity, 'ok');
  assert.ok(summary.database.migrations.includes('0001_init'));
  assert.equal(summary.database.counts.projects, 1);
  assert.equal(summary.media.files, 2);
  assert.ok(summary.media.bytes > 2000);
  assert.equal(summary.uploads.files, 1);

  const dir = summary.dir;
  assert.ok(fs.existsSync(dir));
  assert.deepEqual(fs.readdirSync(OUT).filter((name) => name.startsWith('.tmp-')), [], 'no staging leftovers');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.format, 'devflow-backup-v1');
  assert.equal(manifest.database.integrity, 'ok');
  const snapshot = path.join(dir, 'voicestage.db');
  const hash = createHash('sha256').update(fs.readFileSync(snapshot)).digest('hex');
  assert.equal(manifest.database.sha256, hash);
  const check = new DatabaseSync(snapshot, { readOnly: true });
  assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(check.prepare("SELECT title FROM projects WHERE id = 'prj_backup_test'").get().title, '备份测试项目');
  check.close();
  assert.deepEqual(
    fs.readFileSync(path.join(dir, 'media', 'projects', 'prj_backup_test', 'video.mp4')),
    Buffer.from('fake-mp4-payload-for-backup'),
  );
  assert.equal(fs.readFileSync(path.join(dir, 'uploads', 'custom.png'), 'utf8'), 'upload-payload');
  assert.match(manifest.restore, /voicestage\.db/);
});

test('a backup can be restored into a fresh data directory', () => {
  const summary = runBackup(OUT, 7);
  const backupDir = summary.dir;
  const restored = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-restore-'));
  try {
    fs.copyFileSync(path.join(backupDir, 'voicestage.db'), path.join(restored, 'voicestage.db'));
    fs.cpSync(path.join(backupDir, 'media'), path.join(restored, 'media'), { recursive: true });
    fs.cpSync(path.join(backupDir, 'uploads'), path.join(restored, 'uploads'), { recursive: true });
    const db = new DatabaseSync(path.join(restored, 'voicestage.db'), { readOnly: true });
    try {
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      assert.equal(db.prepare("SELECT COUNT(*) as n FROM projects WHERE id = 'prj_backup_test'").get().n, 1);
      assert.ok(db.prepare("SELECT version FROM schema_migrations WHERE version = '0001_init'").get());
    } finally {
      db.close();
    }
    assert.equal(
      fs.readFileSync(path.join(restored, 'media', 'projects', 'prj_backup_test', 'video.mp4'), 'utf8'),
      'fake-mp4-payload-for-backup',
    );
  } finally {
    fs.rmSync(restored, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('--keep prunes older backups and never deletes the newest', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-backup-keep-'));
  try {
    const first = runBackup(out, 5);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = runBackup(out, 5);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const third = runBackup(out, 1);
    const dirs = backupDirs(out);
    assert.equal(dirs.length, 1, `expected one retained backup, found ${dirs.map((d) => path.basename(d)).join(', ')}`);
    assert.equal(path.resolve(dirs[0]), path.resolve(third.dir));
    assert.notEqual(first.dir, second.dir);
    assert.notEqual(second.dir, third.dir);
  } finally {
    fs.rmSync(out, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('the default backup directory lives inside the data volume', () => {
  const result = run(['scripts/backup.mjs', '--keep', '2']);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const summary = JSON.parse(result.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1));
  assert.equal(path.dirname(path.resolve(summary.dir)), path.join(DATA, 'backups'));
  assert.ok(fs.existsSync(path.join(summary.dir, 'manifest.json')));
});

test('backup fails clearly when the database does not exist', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-backup-missing-'));
  try {
    const result = run(['scripts/backup.mjs', '--out', out], { VOICESTAGE_DATA: EMPTY });
    assert.notEqual(result.status, 0);
    assert.match(`${result.stderr}${result.stdout}`, /数据库不存在/);
    assert.deepEqual(backupDirs(out), []);
  } finally {
    fs.rmSync(out, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
