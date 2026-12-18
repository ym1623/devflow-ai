#!/usr/bin/env node
/**
 * Build a single-file portable executable with Node's Single Executable
 * Application (SEA) support.
 *
 *   node scripts/build-portable.mjs [--out dist] [--prepare-only]
 *
 * The executable embeds all runtime source files (backend, frontend,
 * database migrations/seeds, engines, skills) as one SEA asset. The launcher
 * extracts them to the user's cache directory on first run, bootstraps ffmpeg
 * if needed, and starts the server without requiring a system Node install.
 *
 * Build-time only dependency: `postject` (devDependency, used to inject the
 * SEA blob into a copy of the Node executable). Runtime still has zero npm
 * dependencies. Set POSTJECT_CLI to override the postject CLI path.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const argValue = (name) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : '';
};
const prepareOnly = process.argv.includes('--prepare-only');
const outDir = path.resolve(argValue('--out') || path.join(root, 'dist'));
const platform = process.platform;
const arch = process.arch;
const exeSuffix = platform === 'win32' ? '.exe' : '';

const INCLUDE_FILES = [
  'backend/src',
  'backend/engines',
  'backend/skills',
  'frontend/public',
  'database/migrations',
  'database/seeds',
  'scripts/backup.mjs',
  'scripts/portable-launcher.cjs',
  'package.json',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'licenses',
];
const SKIP_NAMES = new Set(['__pycache__', '.pytest_cache', '.DS_Store', 'Thumbs.db']);

function walk(relativePath, files) {
  const full = path.join(root, relativePath);
  if (!fs.existsSync(full)) throw new Error(`missing packaging input: ${relativePath}`);
  const stat = fs.statSync(full);
  if (stat.isFile()) {
    files.push(relativePath.split(path.sep).join('/'));
    return;
  }
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (SKIP_NAMES.has(entry.name) || entry.name.endsWith('.pyc')) continue;
    walk(path.join(relativePath, entry.name), files);
  }
}

function collectFiles() {
  const files = [];
  for (const item of INCLUDE_FILES) walk(item, files);
  return [...new Set(files)].sort();
}

function buildBundle() {
  const files = collectFiles();
  const entries = {};
  let sourceBytes = 0;
  for (const relative of files) {
    const data = fs.readFileSync(path.join(root, ...relative.split('/')));
    sourceBytes += data.length;
    entries[relative] = data.toString('base64');
  }
  const bundle = {
    format: 'devflow-app-bundle-v1',
    version: pkg.version,
    platform,
    arch,
    builtAt: new Date().toISOString(),
    files: entries,
  };
  return { bundle, count: files.length, sourceBytes };
}

function findPostject() {
  const candidates = [
    process.env.POSTJECT_CLI,
    path.join(root, 'node_modules', 'postject', 'dist', 'cli.js'),
  ].filter(Boolean);
  try {
    const pkgPath = require.resolve('postject/package.json');
    candidates.push(path.join(path.dirname(pkgPath), 'dist', 'cli.js'));
  } catch {
    /* postject is not installed */
  }
  return candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  }) || '';
}

function runNode(args, label, options = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd: options.cwd || root,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: options.capture ? 'utf8' : undefined,
    env: { ...process.env, ...(options.env || {}) },
  });
  if (result.status !== 0) {
    const detail = options.capture ? `${result.stdout || ''}${result.stderr || ''}`.trim() : '';
    throw new Error(`${label} failed${detail ? `: ${detail.slice(-400)}` : ''}`);
  }
  return result;
}

function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const { bundle, count, sourceBytes } = buildBundle();
  const workDir = fs.mkdtempSync(path.join(outDir, '.pkg-'));
  const bundleFile = path.join(workDir, 'app-bundle.json');
  const bundleJson = JSON.stringify(bundle);
  fs.writeFileSync(bundleFile, bundleJson, 'utf8');
  const mainFile = path.join(workDir, 'main.cjs');
  fs.copyFileSync(path.join(root, 'scripts', 'portable-launcher.cjs'), mainFile);
  const blobFile = path.join(workDir, 'app.blob');
  const configFile = path.join(workDir, 'sea-config.json');
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      main: mainFile,
      output: blobFile,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
      assets: { 'app-bundle.json': bundleFile },
    }, null, 2),
    'utf8',
  );
  runNode(['--experimental-sea-config', configFile], 'SEA blob generation');
  if (!fs.existsSync(blobFile)) throw new Error('SEA blob was not created');
  const blobBytes = fs.statSync(blobFile).size;

  if (prepareOnly) {
    const target = path.join(outDir, `prepared-${platform}-${arch}`);
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(workDir, target);
    const summary = {
      ok: true,
      prepared: true,
      dir: target,
      files: count,
      sourceBytes,
      bundleBytes: Buffer.byteLength(bundleJson),
      blobBytes,
    };
    console.log(JSON.stringify(summary));
    return;
  }

  const artifact = path.join(outDir, `devflow-ai-${platform}-${arch}${exeSuffix}`);
  fs.copyFileSync(process.execPath, artifact);
  const postjectCli = findPostject();
  if (!postjectCli) {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    throw new Error(
      '缺少构建期工具 postject。请先执行 `npm install --no-save postject`（或 `npm install`），或设置 POSTJECT_CLI 指向 postject/dist/cli.js',
    );
  }
  runNode([
    postjectCli,
    artifact,
    'NODE_SEA_BLOB',
    blobFile,
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ], 'SEA blob injection');
  if (platform === 'darwin') {
    spawnSync('codesign', ['--remove-signature', artifact], { stdio: 'ignore' });
    spawnSync('codesign', ['--sign', '-', artifact], { stdio: 'ignore' });
  }
  if (platform !== 'win32') fs.chmodSync(artifact, 0o755);
  fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  // Ship the license/notice bundle next to the executable as well; the same
  // files are embedded in the SEA asset and extracted on first run.
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(outDir, 'LICENSE'));
  fs.copyFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(outDir, 'THIRD_PARTY_NOTICES.md'));
  const noticesDir = path.join(outDir, 'licenses');
  fs.rmSync(noticesDir, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'licenses'), noticesDir, { recursive: true });
  const summary = {
    ok: true,
    prepared: false,
    artifact,
    bytes: fs.statSync(artifact).size,
    files: count,
    sourceBytes,
    blobBytes,
    notices: {
      license: path.join(outDir, 'LICENSE'),
      thirdParty: path.join(outDir, 'THIRD_PARTY_NOTICES.md'),
      licenses: noticesDir,
      licenseFiles: fs.readdirSync(noticesDir).length,
    },
  };
  console.log(JSON.stringify(summary));
}

try {
  main();
} catch (error) {
  console.error(`[build-portable] ${(error && error.message) || error}`);
  process.exit(1);
}
