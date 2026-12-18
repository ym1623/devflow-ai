/**
 * T-24: portable packaging — prepare-only bundle + (when postject is
 * installed) build and run the real single executable with no system Node on
 * PATH.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const portable = require('../../scripts/portable-launcher.cjs');
const tempDirs = [];
const tempDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const postjectCli = [
  process.env.POSTJECT_CLI,
  path.join(root, 'node_modules', 'postject', 'dist', 'cli.js'),
].filter(Boolean).find((candidate) => fs.existsSync(candidate)) || '';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('prepare-only build embeds the full app bundle and produces a SEA blob', { timeout: 120_000 }, () => {
  const out = tempDir('devflow-portable-prepare-');
  const result = spawnSync(process.execPath, ['scripts/build-portable.mjs', '--prepare-only', '--out', out], {
    cwd: root,
    encoding: 'utf8',
    timeout: 90_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const summary = JSON.parse(result.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1));
  assert.equal(summary.ok, true);
  assert.equal(summary.prepared, true);
  assert.ok(summary.files >= 50, `expected a full bundle, got ${summary.files} files`);
  assert.ok(summary.blobBytes > 100_000, `unexpectedly small SEA blob: ${summary.blobBytes}`);

  const prepared = summary.dir;
  assert.ok(fs.existsSync(path.join(prepared, 'main.cjs')));
  assert.ok(fs.existsSync(path.join(prepared, 'app.blob')));
  const bundle = JSON.parse(fs.readFileSync(path.join(prepared, 'app-bundle.json'), 'utf8'));
  assert.equal(bundle.format, 'devflow-app-bundle-v1');
  for (const required of [
    'backend/src/server.ts',
    'backend/engines/stick_illustration.py',
    'backend/engines/stick_animate.py',
    'frontend/public/index.html',
    'frontend/public/js/app.js',
    'database/migrations/0001_init.sql',
    'database/migrations/0003_content_recipe.sql',
    'database/seeds/avatars.json',
    'database/seeds/voices.json',
    'scripts/portable-launcher.cjs',
    'package.json',
    'LICENSE',
    'THIRD_PARTY_NOTICES.md',
    'licenses/README.md',
    'licenses/Node-MIT.txt',
    'licenses/GPL-2.0.txt',
    'licenses/GPL-3.0.txt',
    'licenses/LGPL-3.0.txt',
    'licenses/edge-tts-LICENSE.txt',
    'licenses/Noto-OFL-1.1.txt',
  ]) {
    assert.ok(bundle.files[required], `bundle includes ${required}`);
  }

  // Extract with the launcher and verify the server entry + notices can be parsed.
  const extracted = tempDir('devflow-portable-extract-');
  const count = portable.extractBundle(Buffer.from(JSON.stringify(bundle)), extracted);
  assert.equal(count, summary.files);
  assert.ok(fs.existsSync(path.join(extracted, 'backend', 'src', 'server.ts')));
  assert.ok(fs.existsSync(path.join(extracted, 'frontend', 'public', 'index.html')));
  assert.ok(fs.existsSync(path.join(extracted, 'LICENSE')));
  assert.ok(fs.existsSync(path.join(extracted, 'THIRD_PARTY_NOTICES.md')));
  assert.ok(fs.existsSync(path.join(extracted, 'licenses', 'Node-MIT.txt')));
  assert.ok(fs.existsSync(path.join(extracted, 'licenses', 'GPL-2.0.txt')));
  assert.ok(fs.existsSync(path.join(extracted, 'licenses', 'GPL-3.0.txt')));
  assert.ok(fs.existsSync(path.join(extracted, 'licenses', 'Noto-OFL-1.1.txt')));
  const parsed = spawnSync(process.execPath, ['--check', path.join(extracted, 'backend', 'src', 'server.ts')], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(parsed.status, 0, parsed.stderr);
});

test('the built single executable starts the full app without Node on PATH', {
  skip: !postjectCli && 'postject is not installed (run npm install or set POSTJECT_CLI)',
  timeout: 180_000,
}, async () => {
  const out = tempDir('devflow-portable-exe-');
  const build = spawnSync(process.execPath, ['scripts/build-portable.mjs', '--out', out], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, POSTJECT_CLI: postjectCli },
  });
  assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`);
  const summary = JSON.parse(build.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1));
  assert.equal(summary.ok, true);
  assert.equal(summary.prepared, false);
  assert.ok(fs.statSync(summary.artifact).size > 10_000_000, 'executable embeds the Node runtime');
  // Portable distribution ships LICENSE + third-party notices + full license texts next to the exe.
  assert.ok(fs.existsSync(path.join(out, 'LICENSE')));
  assert.ok(fs.existsSync(path.join(out, 'THIRD_PARTY_NOTICES.md')));
  assert.ok(fs.existsSync(path.join(out, 'licenses', 'Node-MIT.txt')));
  assert.ok(fs.existsSync(path.join(out, 'licenses', 'GPL-2.0.txt')));
  assert.ok(fs.existsSync(path.join(out, 'licenses', 'GPL-3.0.txt')));
  assert.ok(fs.existsSync(path.join(out, 'licenses', 'LGPL-3.0.txt')));
  assert.ok(fs.existsSync(path.join(out, 'licenses', 'Noto-OFL-1.1.txt')));
  assert.ok(summary.notices.licenseFiles >= 9, 'license text bundle has at least 9 files');

  const home = tempDir('devflow-portable-home-');
  const port = Number(process.env.IT_PORTABLE_PORT || 8898);
  const ffmpeg = path.join(root, '.tools', 'ffmpeg', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  const python = process.platform === 'win32'
    ? path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe')
    : path.join(root, '.tools', 'pyenv', 'bin', 'python');
  const env = {
    ...process.env,
    DEVFLOW_HOME: home,
    DEVFLOW_OPEN_BROWSER: '0',
    PORT: String(port),
    PATH: process.platform === 'win32'
      ? 'C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\WindowsPowerShell\\v1.0'
      : '/usr/bin:/bin',
    ...(fs.existsSync(ffmpeg) ? { FFMPEG_PATH: ffmpeg } : {}),
    ...(fs.existsSync(python) ? { VOICESTAGE_PYTHON: python } : {}),
  };
  const child = spawn(summary.artifact, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk.toString()));
  child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
  try {
    let bootstrap = null;
    for (let attempt = 0; attempt < 240; attempt++) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/bootstrap`);
        if (response.ok) {
          bootstrap = await response.json();
          break;
        }
      } catch { /* not up yet */ }
      await sleep(500);
    }
    assert.ok(bootstrap, `portable server did not start:\n${stdout.slice(-1500)}\n${stderr.slice(-1500)}`);
    assert.ok(bootstrap.avatars.length >= 5, 'seeds and migrations ran from the embedded bundle');
    assert.ok(bootstrap.voices.length >= 5);
    assert.ok(bootstrap.stats.projects >= 1, 'sample projects were seeded');
    const page = await fetch(`http://127.0.0.1:${port}/`).then((response) => response.text());
    assert.ok(/VoiceStage|口播/.test(page), 'frontend is served from the extracted bundle');
    const appDirs = fs.readdirSync(home).filter((name) => name.startsWith('app-'));
    assert.equal(appDirs.length, 1, 'bundle extracted once into the per-version cache dir');
    assert.ok(fs.existsSync(path.join(home, 'data', 'voicestage.db')), 'data lives under DEVFLOW_HOME');
    const appDir = path.join(home, appDirs[0]);
    assert.ok(fs.existsSync(path.join(appDir, 'LICENSE')), 'LICENSE embedded and extracted');
    assert.ok(fs.existsSync(path.join(appDir, 'THIRD_PARTY_NOTICES.md')), 'THIRD_PARTY_NOTICES embedded and extracted');
    assert.ok(fs.existsSync(path.join(appDir, 'licenses', 'Node-MIT.txt')), 'license texts embedded and extracted');
    assert.ok(fs.existsSync(path.join(appDir, 'licenses', 'GPL-3.0.txt')), 'GPL-3 text embedded and extracted');
    if (fs.existsSync(ffmpeg) && fs.existsSync(python)) {
      const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((response) => response.json());
      assert.equal(health.ok, true, `health should be green when tools are provided: ${JSON.stringify(health)}`);
      assert.equal(health.illustration.ok, true);
    }
  } finally {
    if (child.exitCode === null) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGKILL');
      await sleep(500);
    }
  }
});
