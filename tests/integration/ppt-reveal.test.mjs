/**
 * T-72 integration: real server API for pptRenderer precedence (project >
 * global > default), validation, reveal.js project creation, explicit
 * fallback metadata absent on success, and builtin default regression.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../../backend/src/ppt-reveal.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_PPT_REVEAL_PORT || 8918);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-ppt-reveal-it-'));
const base = `http://127.0.0.1:${PORT}`;
let child;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
};

function detectPython() {
  const candidates = [
    process.env.VOICESTAGE_PYTHON,
    path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
    'python3',
    'python',
  ].filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL, numpy, sys; print("ok:" + sys.executable)'], {
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok:')) {
      const resolved = probe.stdout.trim().split('ok:').pop();
      return resolved && fs.existsSync(resolved) ? resolved : candidate;
    }
  }
  return null;
}

const python = detectPython();
const chrome = findChrome();
const skip = python ? false : 'requires Python with Pillow and numpy';
const skipChrome = chrome ? false : 'requires local Chrome/Edge for real reveal.js screenshots';

function pngInfo(file) {
  const buffer = fs.readFileSync(file);
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), bytes: buffer.length };
}

const stepsShot = {
  id: 'shot_steps',
  purpose: '方法',
  text: '第一步，先把目标写清楚。第二步，再做一个小样。第三步，复盘再放大。第四步，形成固定流程。',
  visual: '',
  seconds: 8,
};
const quoteShot = {
  id: 'shot_quote',
  purpose: '金句',
  text: '记住：“好内容不是灵感，是流程”，把每一步都写下来。',
  visual: '',
  seconds: 8,
};
const makeScript = () => ({
  title: '好内容不是灵感，是流程',
  tone: '干货',
  persona: '主理人',
  hook: stepsShot.text,
  shots: [{ ...stepsShot }, { ...quoteShot }],
});

const createProject = async (renderOverrides) => {
  const body = {
    topic: '好内容不是灵感，是流程',
    title: '好内容不是灵感，是流程',
    platform: '抖音',
    duration: 60,
    ratio: '9:16',
    avatarId: 'av_linlan',
    voiceId: 'vo_xiaoxiao',
    outroEnabled: false,
    script: makeScript(),
    ...(renderOverrides ? { renderOverrides } : {}),
  };
  return await call('POST', '/api/projects', body);
};

before(async () => {
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
      ...(python ? { VOICESTAGE_PYTHON: python } : {}),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr?.on('data', () => undefined);
  let up = false;
  for (let attempt = 0; attempt < 360; attempt++) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.status > 0) { up = true; break; }
    } catch { /* wait */ }
    await sleep(250);
  }
  if (!up) throw new Error('server did not start');
  const saved = await call('PUT', '/api/settings', {
    render: {
      resolution: '1080p',
      illustrations: true,
      illustrationMode: 'per-shot',
      illustrationCount: 2,
      motion: 'rich',
      motionStyle: 'business',
      pptStoryboard: true,
    },
    digitalHuman: { animation: 'static', photoMode: 'static' },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('health/bootstrap expose reveal.js renderer health and option catalogue; default stays builtin', { skip }, async () => {
  const health = await call('GET', '/api/health');
  assert.ok(health.status === 200 || health.status === 503);
  assert.ok(health.data.reveal, 'health.reveal present');
  assert.equal(health.data.reveal.version, '6.0.2');
  assert.equal(health.data.reveal.vendor, true);
  assert.deepEqual(health.data.reveal.supportedTemplates, ['ppt-steps', 'ppt-compare-cards', 'ppt-metrics', 'ppt-quote', 'ppt-matrix']);
  if (chrome) assert.equal(health.data.reveal.ready, true);
  const boot = await call('GET', '/api/bootstrap');
  assert.equal(boot.status, 200);
  assert.ok(boot.data.health.reveal, 'bootstrap health.reveal present');
  assert.deepEqual(boot.data.meta.enhancementOptions.pptRenderer.map((item) => item.id), ['builtin', 'reveal-js']);
  assert.equal(boot.data.settings.render.pptRenderer, 'builtin', 'builtin default preserved');
});

test('project renderOverrides.pptRenderer=reveal-js generates reveal.js PNGs for steps and quote', { skip: skip || skipChrome, timeout: 120_000 }, async () => {
  const created = await createProject({ pptRenderer: 'reveal-js' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const project = created.data.project;
  assert.deepEqual(project.renderOverrides, { pptRenderer: 'reveal-js' });
  const illustrations = project.media.illustrations;
  assert.equal(illustrations.length, 2);
  assert.deepEqual(illustrations.map((item) => item.kind).sort(), ['ppt-quote', 'ppt-steps']);
  for (const item of illustrations) {
    assert.equal(item.renderer, 'reveal-js');
    assert.equal(item.rendererRequested, 'reveal-js');
    assert.equal(item.rendererFallbackReason, undefined, 'no fallback on successful reveal.js render');
    assert.ok(item.url?.startsWith(`/media/projects/${project.id}/`));
    const file = path.join(DATA, item.url.split('?')[0]);
    assert.ok(fs.existsSync(file), `${item.shotId} reveal PNG exists`);
    const png = pngInfo(file);
    assert.equal(png.width, 1080);
    assert.equal(png.height, 1920);
    assert.ok(png.bytes > 50_000, `reveal PNG is not a blank/empty screenshot (${png.bytes}B)`);
  }
});

test('global pptRenderer, project override/null precedence, invalid rejection and builtin regression', { skip: skip || skipChrome, timeout: 180_000 }, async () => {
  // Invalid values rejected without changing state.
  const badGlobal = await call('PUT', '/api/settings', { render: { pptRenderer: 'puppeteer' } });
  assert.equal(badGlobal.status, 400);
  assert.match(badGlobal.data.message, /pptRenderer/);
  assert.equal((await call('GET', '/api/bootstrap')).data.settings.render.pptRenderer, 'builtin');

  const saved = await call('PUT', '/api/settings', { render: { pptRenderer: 'reveal-js' } });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.settings.render.pptRenderer, 'reveal-js');
  assert.equal((await call('GET', '/api/bootstrap')).data.settings.render.pptRenderer, 'reveal-js');

  // Project with no override inherits global reveal-js.
  const inherited = await createProject();
  assert.equal(inherited.status, 201, JSON.stringify(inherited.data));
  const inheritedProject = inherited.data.project;
  assert.deepEqual(inheritedProject.renderOverrides, {});
  assert.ok(inheritedProject.media.illustrations.every((item) => item.renderer === 'reveal-js'));

  // Project explicit builtin beats global reveal-js.
  const explicit = await createProject({ pptRenderer: 'builtin' });
  assert.equal(explicit.status, 201, JSON.stringify(explicit.data));
  const explicitProject = explicit.data.project;
  assert.deepEqual(explicitProject.renderOverrides, { pptRenderer: 'builtin' });
  assert.ok(explicitProject.media.illustrations.every((item) => item.renderer === 'builtin'));
  assert.ok(explicitProject.media.illustrations.every((item) => item.rendererRequested === 'builtin'));
  assert.ok(explicitProject.media.illustrations.every((item) => item.rendererFallbackReason === undefined));

  // Invalid override rejected; null clears and inherits global reveal-js on regenerate.
  const badPatch = await call('PATCH', `/api/projects/${explicitProject.id}`, { renderOverrides: { pptRenderer: 'web' } });
  assert.equal(badPatch.status, 400);
  assert.match(badPatch.data.message, /pptRenderer/);
  const patched = await call('PATCH', `/api/projects/${explicitProject.id}`, { renderOverrides: { pptRenderer: null } });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  assert.deepEqual(patched.data.project.renderOverrides, {});
  const regenerated = await call('POST', `/api/projects/${explicitProject.id}/illustrations`, {});
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.data));
  assert.ok(regenerated.data.illustrations.length >= 1);
  assert.ok(regenerated.data.illustrations.filter((item) => String(item.kind || '').startsWith('ppt-')).every((item) => item.renderer === 'reveal-js'));

  // Global back to builtin restores the default path with no reveal metadata.
  const reset = await call('PUT', '/api/settings', { render: { pptRenderer: 'builtin' } });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.settings.render.pptRenderer, 'builtin');
  const builtin = await createProject();
  assert.equal(builtin.status, 201, JSON.stringify(builtin.data));
  assert.ok(builtin.data.project.media.illustrations.length >= 1);
  assert.ok(builtin.data.project.media.illustrations.every((item) => item.renderer === 'builtin'));
  assert.ok(builtin.data.project.media.illustrations.every((item) => item.rendererRequested === 'builtin'));
});
