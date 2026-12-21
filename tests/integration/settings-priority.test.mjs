/**
 * T-46 integration: global render settings persistence, project overrides and
 * three-level precedence (project explicit > global > default), strict 400
 * validation, RBAC and bootstrap metadata/effective values.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_SETTINGS_PRIORITY_PORT || 8906);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-settings-priority-it-'));
const MODEL_DIR = path.join(DATA, 'models', 'wav2lip-onnx-hq');
const base = `http://127.0.0.1:${PORT}`;
const ADMIN = { username: 'rootadmin', password: 'AdminPass123' };
const EDITOR = { username: 'editor1', password: 'EditorPass123' };
const SECRET_LLM = 'sk-m2-secret-llm-key-123456';
const SECRET_DH = 'dh-m2-secret-key-abcdef';
let child;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const prepareData = (dir) => {
  const repoDb = path.join(root, 'data', 'voicestage.db');
  if (fs.existsSync(repoDb)) {
    for (const suffix of ['', '-wal', '-shm']) {
      const source = repoDb + suffix;
      if (!fs.existsSync(source)) continue;
      fs.writeFileSync(path.join(dir, `voicestage.db${suffix}`), fs.readFileSync(source));
    }
  }
  fs.mkdirSync(path.join(dir, 'media', 'avatars'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media', 'bgm'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'avatars', 'placeholder.png'), '');
  fs.writeFileSync(path.join(dir, 'media', 'bgm', 'placeholder.wav'), '');
  fs.mkdirSync(MODEL_DIR, { recursive: true });
};

const stopChild = async (proc) => {
  if (proc && proc.exitCode === null) {
    proc.kill();
    await Promise.race([
      new Promise((resolve) => proc.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
};

const startServer = async () => {
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'users',
      DEVFLOW_BOOTSTRAP_ADMIN_USER: ADMIN.username,
      DEVFLOW_BOOTSTRAP_ADMIN_PASS: ADMIN.password,
      DEVFLOW_PROBE_TTL_MS: '60000',
      DEVFLOW_LIP_SYNC_MODEL_DIR: MODEL_DIR,
    },
    stdio: 'ignore',
  });
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.status > 0) return;
    } catch {
      /* wait */
    }
    await sleep(250);
  }
  throw new Error(`server did not respond on ${base}`);
};

class Browser {
  constructor() {
    this.cookie = '';
    this.csrf = '';
  }

  async call(method, url, body, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    if (this.csrf && !['GET', 'HEAD', 'OPTIONS'].includes(method)) headers['X-CSRF-Token'] = this.csrf;
    const response = await fetch(base + url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const setCookie = response.headers.get('set-cookie') || '';
    if (setCookie) {
      const match = setCookie.match(/devflow_session=([^;]*)/);
      if (match) this.cookie = match[1] ? `devflow_session=${match[1]}` : '';
    }
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: response.status, data, headers: response.headers };
  }

  async login(username, password) {
    this.csrf = '';
    const result = await this.call('POST', '/api/auth/login', { username, password });
    if (result.status === 200) this.csrf = result.data.csrfToken || '';
    return result;
  }
}

let admin;
let editor;
let projectId;
let bootstrapAdmin;

const getBootstrap = async () => {
  const response = await admin.call('GET', '/api/bootstrap');
  assert.equal(response.status, 200);
  return response.data;
};

before(async () => {
  prepareData(DATA);
  await startServer();
  admin = new Browser();
  const login = await admin.login(ADMIN.username, ADMIN.password);
  assert.equal(login.status, 200);
  bootstrapAdmin = admin;

  const settings = await admin.call('PUT', '/api/settings', {
    render: { illustrations: false, illustrationMotion: false, resolution: '720p' },
  });
  assert.equal(settings.status, 200);

  const editorCreate = await admin.call('POST', '/api/users', {
    username: EDITOR.username,
    password: EDITOR.password,
    role: 'editor',
  });
  assert.equal(editorCreate.status, 201);
  editor = new Browser();
  assert.equal((await editor.login(EDITOR.username, EDITOR.password)).status, 200);

  const created = await admin.call('POST', '/api/projects', {
    topic: '设置优先级测试',
    title: '设置优先级测试',
    platform: '抖音',
    duration: 15,
    outroEnabled: false,
    script: {
      title: '设置优先级测试',
      tone: '干货',
      persona: '主理人',
      hook: '测试设置优先级。',
      shots: [{ id: 'shot_settings_1', purpose: '钩子', text: '测试设置优先级。', visual: '测试', seconds: 1.5 }],
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  projectId = created.data.project.id;
});

after(async () => {
  await stopChild(child);
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('admin saves render fields; bootstrap exposes options/status and masks secrets', async () => {
  const saved = await admin.call('PUT', '/api/settings', {
    render: {
      lipSync: 'on',
      motion: 'basic',
      motionStyle: 'business',
      pptStoryboard: false,
    },
    llm: { apiKey: SECRET_LLM },
    digitalHuman: { apiKey: SECRET_DH },
  });
  assert.equal(saved.status, 200);
  const render = saved.data.settings.render;
  assert.equal(render.lipSync, 'on');
  assert.equal(render.motion, 'basic');
  assert.equal(render.motionStyle, 'business');
  assert.equal(render.pptStoryboard, false);
  assert.equal(render.illustrationMotion, true, 'legacy illustrationMotion stays in sync');
  assert.equal(saved.data.settings.digitalHuman.photoMode, 'wav2lip', 'legacy photoMode stays in sync');
  assert.equal(saved.data.settings.digitalHuman.animation, '2d', 'legacy animation stays in sync');
  assert.equal(saved.data.settings.llm.apiKey, '••••••••');
  assert.equal(saved.data.settings.digitalHuman.apiKey, '••••••••');
  const serialized = JSON.stringify(saved.data);
  assert.ok(!serialized.includes(SECRET_LLM), 'raw LLM key is never returned');
  assert.ok(!serialized.includes(SECRET_DH), 'raw driver key is never returned');

  const boot = await getBootstrap();
  assert.equal(boot.settings.render.lipSync, 'on');
  assert.equal(boot.settings.render.motion, 'basic');
  assert.equal(boot.settings.render.motionStyle, 'business');
  assert.equal(boot.settings.render.pptStoryboard, false);
  assert.ok(!JSON.stringify(boot).includes(SECRET_LLM));
  assert.ok(!JSON.stringify(boot).includes(SECRET_DH));

  const options = boot.meta?.enhancementOptions;
  assert.ok(options, 'bootstrap exposes meta.enhancementOptions');
  assert.deepEqual(options.lipSync.map((item) => item.id), ['auto', 'on', 'off']);
  assert.deepEqual(options.motion.map((item) => item.id), ['rich', 'basic', 'off']);
  assert.deepEqual(options.motionStyle.map((item) => item.id), ['auto', 'business', 'sketch']);
  assert.equal(options.pptStoryboard, true);
  assert.ok(options.lipSync.every((item) => typeof item.label === 'string' && item.label.length > 0));
  assert.ok(Array.isArray(boot.items));
  assert.ok(boot.items.every((item) => item.effectiveEnhancements?.effective && item.effectiveEnhancements?.sources));

  const healthResponse = await fetch(`${base}/api/health`);
  assert.equal(healthResponse.status, 200, 'missing weights must not turn health into 503');
  const health = await healthResponse.json();
  assert.equal(health.ok, true);
  assert.equal(health.lipSync.ready, false);
  assert.equal(health.lipSync.degraded, true);
  assert.equal(boot.health.lipSync.ready, false);
  assert.equal(boot.health.lipSync.degraded, true);
});

test('legacy field writes map to new fields and invalid enums are rejected with 400', async () => {
  // legacy motion mapping
  const legacyMotion = await admin.call('PUT', '/api/settings', {
    render: { illustrationMotion: false, illustrationExpression: false },
  });
  assert.equal(legacyMotion.status, 200);
  assert.equal(legacyMotion.data.settings.render.motion, 'off');
  assert.equal(legacyMotion.data.settings.render.illustrationMotion, false);
  assert.equal(legacyMotion.data.settings.render.illustrationExpression, false);

  // legacy digitalHuman mapping: both static -> lipSync off; switching back restores auto
  await admin.call('PUT', '/api/settings', { render: { lipSync: 'auto' } });
  const legacyOff = await admin.call('PUT', '/api/settings', {
    digitalHuman: { photoMode: 'static', animation: 'static' },
  });
  assert.equal(legacyOff.status, 200);
  assert.equal(legacyOff.data.settings.render.lipSync, 'off');
  assert.equal(legacyOff.data.settings.digitalHuman.photoMode, 'static');
  assert.equal(legacyOff.data.settings.digitalHuman.animation, 'static');
  const legacyOn = await admin.call('PUT', '/api/settings', {
    digitalHuman: { photoMode: 'wav2lip', animation: '2d' },
  });
  assert.equal(legacyOn.status, 200);
  assert.equal(legacyOn.data.settings.render.lipSync, 'auto');
  assert.equal(legacyOn.data.settings.digitalHuman.photoMode, 'wav2lip');
  assert.equal(legacyOn.data.settings.digitalHuman.animation, '2d');

  const invalidCases = [
    [{ render: { lipSync: 'always' } }, /lipSync/],
    [{ render: { motion: 'ultra' } }, /motion/],
    [{ render: { motionStyle: 'weird' } }, /motionStyle/],
    [{ render: { pptStoryboard: 'yes' } }, /pptStoryboard/],
  ];
  for (const [body, pattern] of invalidCases) {
    const response = await admin.call('PUT', '/api/settings', body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.match(String(response.data?.message || ''), pattern);
    assert.match(String(response.data?.error?.message || ''), pattern);
  }
  const boot = await getBootstrap();
  assert.equal(boot.settings.render.lipSync, 'auto', 'invalid writes must not change stored settings');

  const restored = await admin.call('PUT', '/api/settings', {
    render: { lipSync: 'on', motion: 'rich', motionStyle: 'auto', pptStoryboard: true },
  });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.settings.render.motion, 'rich');
});

test('project overrides beat global, null clears and unset inherits across API and bootstrap', async () => {
  const globalOff = await admin.call('PUT', '/api/settings', {
    render: { lipSync: 'off', motion: 'off', motionStyle: 'sketch', pptStoryboard: false },
  });
  assert.equal(globalOff.status, 200);

  let detail = await admin.call('GET', `/api/projects/${projectId}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.data.project.renderOverrides, {});
  assert.deepEqual(detail.data.effectiveEnhancements.effective, {
    lipSync: 'off',
    motion: 'off',
    motionStyle: 'sketch',
    pptStoryboard: false,
  });
  assert.equal(detail.data.effectiveEnhancements.sources.lipSync, 'global');

  // global off + project on -> project on
  let patched = await admin.call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { lipSync: 'on' } });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.project.renderOverrides.lipSync, 'on');
  assert.equal(patched.data.effectiveEnhancements.effective.lipSync, 'on');
  assert.equal(patched.data.effectiveEnhancements.sources.lipSync, 'project');
  assert.equal(patched.data.effectiveEnhancements.effective.motion, 'off', 'unset field inherits global');

  // global on + project explicit off -> project off; null clears and inherits global
  await admin.call('PUT', '/api/settings', {
    render: { lipSync: 'on', motion: 'rich', motionStyle: 'auto', pptStoryboard: true },
  });
  patched = await admin.call('PATCH', `/api/projects/${projectId}`, {
    renderOverrides: { lipSync: 'off', motion: 'off', motionStyle: null, pptStoryboard: null },
  });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.data.project.renderOverrides, { lipSync: 'off', motion: 'off' });
  assert.deepEqual(patched.data.effectiveEnhancements.effective, {
    lipSync: 'off',
    motion: 'off',
    motionStyle: 'auto',
    pptStoryboard: true,
  });
  assert.equal(patched.data.effectiveEnhancements.sources.lipSync, 'project');
  assert.equal(patched.data.effectiveEnhancements.sources.motion, 'project');
  assert.equal(patched.data.effectiveEnhancements.sources.motionStyle, 'global');
  assert.equal(patched.data.effectiveEnhancements.sources.pptStoryboard, 'global');

  // clear one key with null -> inherits global again
  patched = await admin.call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { lipSync: null } });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.data.project.renderOverrides, { motion: 'off' });
  assert.equal(patched.data.effectiveEnhancements.effective.lipSync, 'on');
  assert.equal(patched.data.effectiveEnhancements.sources.lipSync, 'global');

  detail = await admin.call('GET', `/api/projects/${projectId}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.data.project.renderOverrides, { motion: 'off' });
  assert.equal(detail.data.effectiveEnhancements.effective.lipSync, 'on');
  assert.equal(detail.data.effectiveEnhancements.sources.motion, 'project');

  const boot = await getBootstrap();
  const item = boot.items.find((row) => row.id === projectId);
  assert.ok(item, 'project appears in bootstrap items');
  assert.deepEqual(item.effectiveEnhancements, detail.data.effectiveEnhancements);

  const invalidOverrides = [
    { renderOverrides: { lipSync: 'sometimes' } },
    { renderOverrides: { unknown: true } },
    { renderOverrides: null },
    { renderOverrides: 'bad' },
  ];
  for (const body of invalidOverrides) {
    const response = await admin.call('PATCH', `/api/projects/${projectId}`, body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.ok(response.data?.message);
    assert.ok(response.data?.error?.message);
  }
  const unchanged = await admin.call('GET', `/api/projects/${projectId}`);
  assert.deepEqual(unchanged.data.project.renderOverrides, { motion: 'off' });
});

test('editor can patch project overrides but not global settings; values survive restart', async () => {
  const forbidden = await editor.call('PUT', '/api/settings', { render: { lipSync: 'off' } });
  assert.equal(forbidden.status, 403);
  const allowed = await editor.call('PATCH', `/api/projects/${projectId}`, {
    renderOverrides: { lipSync: 'off' },
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.data.effectiveEnhancements.effective.lipSync, 'off');

  const globalSaved = await admin.call('PUT', '/api/settings', {
    render: { lipSync: 'on', motion: 'basic', motionStyle: 'sketch', pptStoryboard: false },
  });
  assert.equal(globalSaved.status, 200);
  const projectSaved = await admin.call('PATCH', `/api/projects/${projectId}`, {
    renderOverrides: { lipSync: 'on', motion: 'basic' },
  });
  assert.equal(projectSaved.status, 200);
  assert.deepEqual(projectSaved.data.project.renderOverrides, { lipSync: 'on', motion: 'basic' });

  await stopChild(child);
  await startServer();
  admin = new Browser();
  const login = await admin.login(ADMIN.username, ADMIN.password);
  assert.equal(login.status, 200);

  const boot = await getBootstrap();
  assert.equal(boot.settings.render.lipSync, 'on');
  assert.equal(boot.settings.render.motion, 'basic');
  assert.equal(boot.settings.render.motionStyle, 'sketch');
  assert.equal(boot.settings.render.pptStoryboard, false);
  assert.equal(boot.settings.llm.apiKey, '••••••••');

  const detail = await admin.call('GET', `/api/projects/${projectId}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.data.project.renderOverrides, { lipSync: 'on', motion: 'basic' });
  assert.deepEqual(detail.data.effectiveEnhancements.effective, {
    lipSync: 'on',
    motion: 'basic',
    motionStyle: 'sketch',
    pptStoryboard: false,
  });
  assert.equal(detail.data.effectiveEnhancements.sources.motionStyle, 'global');
  assert.ok(bootstrapAdmin);
});
