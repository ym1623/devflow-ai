#!/usr/bin/env node
/**
 * Daily encrypted offsite backup + restore drill (T-39).
 *
 * Runs on the Docker host (has docker, git/SSH, openssl, tar, python3, node):
 *   1. calls the container's scripts/backup.mjs (VACUUM INTO + media/uploads);
 *   2. encrypts the backup archive with openssl AES-256-CBC/PBKDF2 (passphrase
 *      stored only in the server .env);
 *   3. pushes up to 7 encrypted archives into a private GitHub repo
 *      (created automatically via the server's existing gh token; default
 *      ym1623/devflow-backups) on a single bounded snapshot commit;
 *   4. decrypts the just-pushed archive and performs a real restore drill
 *      (SQLite integrity + table counts + media/uploads file counts) before
 *      reporting success. Failure sends an alert and exits non-zero.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sendAlert } from './alert.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function parseEnvText(text) {
  const env = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[match[1]] = value;
  }
  return env;
}

export const OFFSITE_PART_MAX_BYTES = 90 * 1024 * 1024;

export function backupArchiveBase(name) {
  const match = String(name || '').match(/^(.*\.tar\.gz\.enc)(?:\.part\d+)?$/);
  return match ? match[1] : '';
}

export function rotateBackupNames(names, keep = 7) {
  const limit = Math.max(1, Math.floor(Number(keep) || 7));
  const bases = [...new Set([...names].map(backupArchiveBase).filter(Boolean))].sort();
  return bases.slice(-limit);
}

export function splitFileIntoParts(filePath, outDir, baseName, maxBytes = OFFSITE_PART_MAX_BYTES) {
  fs.mkdirSync(outDir, { recursive: true });
  const totalBytes = fs.statSync(filePath).size;
  const chunkSize = Math.max(1, Math.floor(Number(maxBytes) || OFFSITE_PART_MAX_BYTES));
  if (totalBytes <= chunkSize) {
    const dest = path.join(outDir, baseName);
    fs.copyFileSync(filePath, dest);
    return [{ name: baseName, path: dest, bytes: totalBytes, sha256: sha256File(dest) }];
  }
  const fd = fs.openSync(filePath, 'r');
  const parts = [];
  try {
    let offset = 0;
    let index = 1;
    const buffer = Buffer.allocUnsafe(Math.min(chunkSize, 8 * 1024 * 1024));
    while (offset < totalBytes) {
      const partName = `${baseName}.part${String(index).padStart(3, '0')}`;
      const dest = path.join(outDir, partName);
      const out = fs.openSync(dest, 'w');
      let written = 0;
      try {
        while (written < chunkSize && offset < totalBytes) {
          const want = Math.min(buffer.length, chunkSize - written, totalBytes - offset);
          const read = fs.readSync(fd, buffer, 0, want, offset);
          if (!read) break;
          fs.writeSync(out, buffer, 0, read);
          offset += read;
          written += read;
        }
      } finally {
        fs.closeSync(out);
      }
      parts.push({ name: partName, path: dest, bytes: written, sha256: sha256File(dest) });
      index += 1;
    }
  } finally {
    fs.closeSync(fd);
  }
  return parts;
}

export function assembleParts(partFiles, outFile) {
  const out = fs.openSync(outFile, 'w');
  try {
    for (const part of partFiles) {
      const fd = fs.openSync(part, 'r');
      try {
        const buffer = Buffer.allocUnsafe(8 * 1024 * 1024);
        for (;;) {
          const read = fs.readSync(fd, buffer, 0, buffer.length, null);
          if (!read) break;
          fs.writeSync(out, buffer, 0, read);
        }
      } finally {
        fs.closeSync(fd);
      }
    }
  } finally {
    fs.closeSync(out);
  }
  return sha256File(outFile);
}

export function backupPartFileName(names, base) {
  return [...names].filter((name) => backupArchiveBase(name) === base).sort();
}

export const OFFSITE_CLONE_TIMEOUT_MS = 240000;
export const OFFSITE_PUSH_TIMEOUT_MS = 300000;

/**
 * Build the git steps for a bounded offsite snapshot. When the existing remote
 * was cloned we keep its object database (so unchanged old archives are not
 * re-uploaded) and create an orphan snapshot commit containing only the kept
 * backups. A fresh init (fallback when clone fails / repo is empty) uploads
 * the full snapshot once and is kept for compatibility.
 */
export function snapshotGitSteps({ cloned, encryptedName }) {
  const config = [
    ['config', ['user.email', 'devflow-ops@users.noreply.github.com']],
    ['config', ['user.name', 'devflow-ops']],
  ];
  return cloned
    ? {
      prepare: [...config, ['checkout', ['--orphan', 'backup-snapshot']]],
      finalize: [
        ['add', ['-A']],
        ['commit', ['-m', `backup: ${encryptedName}`]],
        ['push', ['--force', 'origin', 'backup-snapshot:main']],
      ],
    }
    : {
      prepare: [['init', ['-b', 'main']], ...config, ['remote', ['add', 'origin', '__REMOTE__']]],
      finalize: [
        ['add', ['-A']],
        ['commit', ['-m', `backup: ${encryptedName}`]],
        ['push', ['--force', 'origin', 'main']],
      ],
    };
}

export function extractGithubToken(text) {
  const match = String(text || '').match(/oauth_token:\s*['"]?([A-Za-z0-9_]+)['"]?/)
    || String(text || '').match(/\btoken:\s*['"]?([A-Za-z0-9_]+)['"]?/);
  return match ? match[1] : '';
}

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : '';
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

function httpsJson(url, { method = 'GET', headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const request = https.request(
      target,
      { method, headers: { 'User-Agent': 'devflow-ops', ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) } },
      (response) => {
        let data = '';
        response.on('data', (chunk) => { data += chunk; });
        response.on('end', () => {
          let json = null;
          try { json = data ? JSON.parse(data) : null; } catch { /* ignore */ }
          resolve({ status: response.statusCode || 0, json, text: data });
        });
      },
    );
    request.on('error', reject);
    request.setTimeout(20000, () => request.destroy(new Error('https timeout')));
    if (body) request.write(body);
    request.end();
  });
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: options.timeout || 180000,
    env: { ...process.env, ...(options.env || {}) },
    cwd: options.cwd,
  });
  if (result.status !== 0) {
    const detail = `${result.stdout || ''}${result.stderr || ''}${result.error ? String(result.error) : ''}`.trim().slice(-400);
    throw new Error(`${cmd} ${args[0] || ''} failed (${result.status}): ${detail}`);
  }
  return result;
}

async function ensureRepo(repo, token) {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
  const existing = await httpsJson(`https://api.github.com/repos/${repo}`, { headers });
  if (existing.status === 200) {
    if (existing.json?.private !== true) throw new Error(`offsite backup repo ${repo} exists but is not private; refusing to upload`);
    return 'exists';
  }
  if (existing.status !== 404) throw new Error(`GitHub repo check failed: HTTP ${existing.status}`);
  const name = repo.split('/')[1];
  const created = await httpsJson('https://api.github.com/user/repos', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, private: true, auto_init: true, description: 'VoiceStage encrypted offsite backups (automated)' }),
  });
  if (![201, 422].includes(created.status)) throw new Error(`GitHub repo create failed: HTTP ${created.status}`);
  for (let attempt = 0; attempt < 10; attempt++) {
    const check = await httpsJson(`https://api.github.com/repos/${repo}`, { headers });
    if (check.status === 200) {
      if (check.json?.private !== true) throw new Error(`offsite backup repo ${repo} is not private`);
      return 'created';
    }
    await sleep(1500);
  }
  return 'created-pending';
}

async function main() {
  const appDir = path.resolve(argValue('--app-dir') || root);
  const container = argValue('--container') || process.env.DEVFLOW_APP_CONTAINER || 'devflow-ai-app';
  const envPath = path.join(appDir, '.env');
  const fileEnv = fs.existsSync(envPath) ? parseEnvText(fs.readFileSync(envPath, 'utf8')) : {};
  const env = { ...process.env, ...fileEnv };
  const repo = argValue('--repo') || env.DEVFLOW_BACKUP_REPO || 'ym1623/devflow-backups';
  const keep = Number(argValue('--keep') || env.DEVFLOW_OFFSITE_KEEP || 7);
  const keepLocal = Number(argValue('--keep-local') || env.DEVFLOW_LOCAL_BACKUP_KEEP || 3);
  const passphrase = env.DEVFLOW_BACKUP_PASSPHRASE || '';
  const doDrill = !process.argv.includes('--no-drill');
  const sshEnv = { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new' };
  if (!passphrase) throw new Error('DEVFLOW_BACKUP_PASSPHRASE is not configured in the server .env');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-offsite-'));
  let cleanup = true;
  try {
    // 1. consistent local backup via the running container
    const backupRun = run('docker', ['exec', container, 'node', 'scripts/backup.mjs', '--out', '/app/data/backups', '--keep', String(keepLocal)], { timeout: 120000 });
    const backupLines = String(backupRun.stdout || '').trim().split(/\r?\n/).filter(Boolean);
    const backup = JSON.parse(backupLines.at(-1));
    if (!backup?.dir?.startsWith('/app/data/')) throw new Error('unexpected backup output path');
    const backupName = path.basename(backup.dir);
    const hostBackupDir = path.join(appDir, 'data', backup.dir.slice('/app/data/'.length));
    if (!fs.existsSync(path.join(hostBackupDir, 'manifest.json'))) throw new Error('backup manifest missing on host');

    // 2. tar + encrypt
    const archive = path.join(tmpRoot, `${backupName}.tar.gz`);
    const encrypted = path.join(tmpRoot, `${backupName}.tar.gz.enc`);
    run('tar', ['-czf', archive, '-C', hostBackupDir, '.'], { timeout: 120000 });
    run('openssl', ['enc', '-aes-256-cbc', '-salt', '-pbkdf2', '-iter', '200000', '-in', archive, '-out', encrypted, '-pass', 'env:DEVFLOW_BACKUP_PASSPHRASE'], {
      timeout: 120000,
      env: { DEVFLOW_BACKUP_PASSPHRASE: passphrase },
    });
    const archiveStat = fs.statSync(encrypted);
    const archiveSha = sha256File(encrypted);
    fs.rmSync(archive, { force: true });
    const partsDir = path.join(tmpRoot, 'parts');
    const archiveParts = splitFileIntoParts(encrypted, partsDir, `${backupName}.tar.gz.enc`, OFFSITE_PART_MAX_BYTES);
    fs.rmSync(encrypted, { force: true });

    // 3. ensure private GitHub repo, push a bounded 7-snapshot tree
    let repoState = 'ssh';
    const tokenFile = env.DEVFLOW_GH_HOSTS || '/root/.config/gh/hosts.yml';
    const token = fs.existsSync(tokenFile) ? extractGithubToken(fs.readFileSync(tokenFile, 'utf8')) : '';
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      if (token) repoState = await ensureRepo(repo, token);
    }
    const repoRemote = repo.includes('://') || repo.startsWith('git@') ? repo : `git@github.com:${repo}.git`;
    const cloneDir = path.join(tmpRoot, 'repo');
    let cloned = false;
    for (let attempt = 0; attempt < 2 && !cloned; attempt++) {
      const clone = spawnSync('git', ['clone', '--depth', '1', '--branch', 'main', repoRemote, cloneDir], {
        encoding: 'utf8',
        timeout: OFFSITE_CLONE_TIMEOUT_MS,
        env: { ...process.env, ...sshEnv },
      });
      if (clone.status === 0) cloned = true;
      else if (fs.existsSync(cloneDir)) fs.rmSync(cloneDir, { recursive: true, force: true });
      if (!cloned) await sleep(2000);
    }
    if (!cloned) {
      fs.mkdirSync(path.join(cloneDir, 'backups'), { recursive: true });
    }
    const backupsDir = path.join(cloneDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const encryptedName = `${backupName}.tar.gz.enc`;
    const gitSteps = snapshotGitSteps({ cloned, encryptedName });
    // Prepare git state before changing the worktree: an orphan branch switch
    // on a clean tree avoids index conflict, and keeping the clone's .git
    // object database lets git push reuse unchanged old archive blobs.
    for (const [cmd, args] of gitSteps.prepare) {
      const resolved = args.map((arg) => (arg === '__REMOTE__' ? repoRemote : arg));
      run('git', [cmd, ...resolved], { cwd: cloneDir, timeout: 120000 });
    }
    for (const part of archiveParts) {
      fs.copyFileSync(part.path, path.join(backupsDir, part.name));
    }
    const kept = rotateBackupNames(fs.readdirSync(backupsDir), keep);
    for (const name of fs.readdirSync(backupsDir)) {
      const base = backupArchiveBase(name);
      if (!base || !kept.includes(base)) fs.rmSync(path.join(backupsDir, name), { force: true });
    }
    const manifest = {
      format: 'devflow-offsite-backup-v1',
      repo,
      updatedAt: new Date().toISOString(),
      encryption: 'openssl aes-256-cbc pbkdf2 200000',
      partMaxBytes: OFFSITE_PART_MAX_BYTES,
      backups: kept.map((base) => {
        const files = backupPartFileName(fs.readdirSync(backupsDir), base);
        if (files.length === 1 && files[0] === base) {
          return {
            name: base,
            bytes: fs.statSync(path.join(backupsDir, base)).size,
            sha256: sha256File(path.join(backupsDir, base)),
          };
        }
        const partFiles = files.map((name) => ({
          name,
          bytes: fs.statSync(path.join(backupsDir, name)).size,
          sha256: sha256File(path.join(backupsDir, name)),
        }));
        return {
          name: base,
          bytes: partFiles.reduce((sum, part) => sum + part.bytes, 0),
          parts: partFiles,
        };
      }),
    };
    fs.writeFileSync(path.join(cloneDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    for (const [cmd, args] of gitSteps.finalize) {
      run('git', [cmd, ...args], {
        cwd: cloneDir,
        env: cmd === 'push' ? sshEnv : undefined,
        timeout: cmd === 'push' ? OFFSITE_PUSH_TIMEOUT_MS : 120000,
      });
    }
    const commit = run('git', ['rev-parse', 'HEAD'], { cwd: cloneDir }).stdout.trim();

    // 4. real restore drill from the pushed archive
    let drill = { ok: false, skipped: true };
    if (doDrill) {
      const decrypt = path.join(tmpRoot, 'restore.tar.gz');
      const restoredEncrypted = path.join(tmpRoot, 'restore.tar.gz.enc');
      const pushedParts = archiveParts.map((part) => path.join(backupsDir, part.name));
      if (!pushedParts.length) throw new Error('restore drill could not locate pushed archive parts');
      const reassembledSha = assembleParts(pushedParts, restoredEncrypted);
      if (reassembledSha !== archiveSha) {
        throw new Error(`restore drill reassembled sha mismatch: ${reassembledSha} vs ${archiveSha}`);
      }
      for (const part of archiveParts) {
        if (sha256File(path.join(backupsDir, part.name)) !== part.sha256) {
          throw new Error(`restore drill part checksum mismatch: ${part.name}`);
        }
      }
      run('openssl', ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-in', restoredEncrypted, '-out', decrypt, '-pass', 'env:DEVFLOW_BACKUP_PASSPHRASE'], {
        timeout: 120000,
        env: { DEVFLOW_BACKUP_PASSPHRASE: passphrase },
      });
      const restoreDir = path.join(tmpRoot, 'restore');
      fs.mkdirSync(restoreDir, { recursive: true });
      run('tar', ['-xzf', decrypt, '-C', restoreDir], { timeout: 120000 });
      const restoreManifest = path.join(restoreDir, 'manifest.json');
      const restoreDb = path.join(restoreDir, 'voicestage.db');
      const python = `
import json, os, sqlite3, sys
db, manifest_path, root = sys.argv[1:4]
manifest = json.load(open(manifest_path))
con = sqlite3.connect('file:' + db + '?mode=ro', uri=True)
integrity = con.execute('PRAGMA integrity_check').fetchone()[0]
migrations = [r[0] for r in con.execute('SELECT version FROM schema_migrations ORDER BY version')]
counts = {
  'projects': con.execute('SELECT COUNT(*) FROM projects').fetchone()[0],
  'jobs': con.execute('SELECT COUNT(*) FROM jobs').fetchone()[0],
  'publishPlans': con.execute('SELECT COUNT(*) FROM publish_plans').fetchone()[0],
}
has_users = con.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='users'").fetchone()[0]
users = con.execute('SELECT COUNT(*) FROM users').fetchone()[0] if has_users else 0
def count_files(p):
  n = 0
  for _, _, files in os.walk(p):
    n += len(files)
  return n
print(json.dumps({
  'integrity': integrity,
  'migrations': migrations,
  'counts': counts,
  'users': users,
  'mediaFiles': count_files(os.path.join(root, 'media')),
  'uploadsFiles': count_files(os.path.join(root, 'uploads')),
  'manifest': {
    'counts': manifest['database']['counts'],
    'migrations': manifest['database']['migrations'],
    'media': manifest['media']['files'],
    'uploads': manifest['uploads']['files'],
  },
}))
`;
      const py = run('python3', ['-c', python, restoreDb, restoreManifest, restoreDir], { timeout: 60000 });
      const result = JSON.parse(String(py.stdout).trim().split(/\r?\n/).filter(Boolean).at(-1));
      if (result.integrity !== 'ok') throw new Error(`restore drill integrity failed: ${result.integrity}`);
      if (JSON.stringify(result.counts) !== JSON.stringify(result.manifest.counts)) {
        throw new Error(`restore drill counts mismatch: ${JSON.stringify(result.counts)} vs ${JSON.stringify(result.manifest.counts)}`);
      }
      if (JSON.stringify(result.migrations) !== JSON.stringify(result.manifest.migrations)) throw new Error('restore drill migrations mismatch');
      if (result.mediaFiles !== result.manifest.media || result.uploadsFiles !== result.manifest.uploads) {
        throw new Error(`restore drill file counts mismatch: media ${result.mediaFiles}/${result.manifest.media}, uploads ${result.uploadsFiles}/${result.manifest.uploads}`);
      }
      drill = {
        ok: true,
        skipped: false,
        archive: encryptedName,
        integrity: result.integrity,
        migrations: result.migrations,
        counts: result.counts,
        users: result.users,
        mediaFiles: result.mediaFiles,
        uploadsFiles: result.uploadsFiles,
      };
    }

    console.log(JSON.stringify({
      ok: true,
      backup: { name: backupName, database: backup.database, media: backup.media, uploads: backup.uploads },
      archive: {
        name: encryptedName,
        bytes: archiveStat.size,
        sha256: archiveSha,
        parts: archiveParts.map((part) => ({ name: part.name, bytes: part.bytes, sha256: part.sha256 })),
      },
      remote: { repo, repoState, commit, kept: kept.length, keptNames: kept },
      restoreDrill: drill,
    }));
    cleanup = true;
  } finally {
    if (cleanup) fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    await main();
  } catch (error) {
    const message = String(error?.message || error);
    console.error(JSON.stringify({ ok: false, error: message.slice(0, 500) }));
    try {
      const appDir = path.resolve(argValue('--app-dir') || root);
      const envPath = path.join(appDir, '.env');
      const fileEnv = fs.existsSync(envPath) ? parseEnvText(fs.readFileSync(envPath, 'utf8')) : {};
      if (typeof fetch === 'function') {
        const result = await sendAlert({
          title: 'VoiceStage 异地备份失败',
          message: `每日异地备份或恢复演练失败：${message.slice(0, 400)}`,
          severity: 'critical',
        }, { ...process.env, ...fileEnv });
        console.error(JSON.stringify({ ok: false, alert: result }));
      }
    } catch { /* alerting is best-effort here; cron log still records failure */ }
    process.exit(1);
  }
}
