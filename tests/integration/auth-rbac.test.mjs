/**
 * T-37: multi-user auth, sessions, CSRF, login rate limiting and RBAC.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_AUTH_PORT || 8896);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-auth-it-'));
const base = `http://127.0.0.1:${PORT}`;
const ADMIN = { username: 'rootadmin', password: 'AdminPass123' };
let child;

const waitForHealth = async () => {
  for (let attempt = 0; attempt < 360; attempt++) {
    try {
      if ((await fetch(base + '/api/health')).ok) return;
    } catch { /* wait */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not become healthy');
};

before(async () => {
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'users',
      DEVFLOW_BOOTSTRAP_ADMIN_USER: ADMIN.username,
      DEVFLOW_BOOTSTRAP_ADMIN_PASS: ADMIN.password,
      DEVFLOW_LOGIN_MAX_ATTEMPTS: '3',
      DEVFLOW_LOGIN_WINDOW_MINUTES: '10',
      DEVFLOW_LOGIN_LOCK_MINUTES: '10',
      DEVFLOW_SESSION_HOURS: '168',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => undefined);
  await waitForHealth();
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
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: response.status, data, setCookie, headers: response.headers };
  }
  async login(username, password, extraHeaders = {}) {
    const result = await this.call('POST', '/api/auth/login', { username, password }, extraHeaders);
    if (result.status === 200) this.csrf = result.data.csrfToken || '';
    return result;
  }
}

const callPublic = async (method, url, body, extraHeaders = {}) => {
  const headers = { ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, headers: response.headers };
};

test('users mode protects API/media with session JSON 401 while keeping health and SPA shell public', async () => {
  const health = await callPublic('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  const html = await callPublic('GET', '/');
  assert.equal(html.status, 200);
  assert.match(html.data, /VoiceStage/);
  const js = await callPublic('GET', '/js/app.js');
  assert.equal(js.status, 200);
  const projects = await callPublic('GET', '/api/projects');
  assert.equal(projects.status, 401);
  assert.match(projects.data.error.message, /登录/);
  assert.equal(projects.headers.get('www-authenticate'), null, 'no Basic Auth challenge in users mode');
  const me = await callPublic('GET', '/api/auth/me');
  assert.equal(me.status, 401);
  const events = await callPublic('GET', '/api/events');
  assert.equal(events.status, 401);
  const media = await callPublic('GET', '/media/avatars/a.png');
  assert.equal(media.status, 401);
});

test('admin bootstrap, login cookie hardening, session rotation and generic error messages', async () => {
  const wrong = await callPublic('POST', '/api/auth/login', { username: ADMIN.username, password: 'WrongPass999' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.message, '用户名或密码错误');
  const unknown = await callPublic('POST', '/api/auth/login', { username: 'no-such-user', password: 'WrongPass999' });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.data.message, '用户名或密码错误');

  const browser = new Browser();
  const login = await browser.login(ADMIN.username, ADMIN.password);
  assert.equal(login.status, 200);
  assert.equal(login.data.user.role, 'admin');
  assert.ok(login.data.csrfToken.length > 20);
  assert.match(login.setCookie, /HttpOnly/);
  assert.match(login.setCookie, /SameSite=Lax/);
  assert.match(login.setCookie, /Path=\//);
  assert.ok(!/Secure/.test(login.setCookie), 'plain local HTTP does not force Secure');
  const token1 = browser.cookie;

  const me = await browser.call('GET', '/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, ADMIN.username);
  assert.equal(me.data.csrfToken, login.data.csrfToken);

  const secureBrowser = new Browser();
  const secureLogin = await secureBrowser.login(ADMIN.username, ADMIN.password, { 'X-Forwarded-Proto': 'https' });
  assert.equal(secureLogin.status, 200);
  assert.match(secureLogin.setCookie, /Secure/, 'HTTPS-terminated requests receive Secure cookies');

  const otherBrowser = new Browser();
  const login2 = await otherBrowser.login(ADMIN.username, ADMIN.password);
  assert.equal(login2.status, 200);
  assert.notEqual(token1, otherBrowser.cookie, 'every login issues a fresh session token (no fixation)');
});

test('CSRF token is required for session-authenticated writes and origin is checked', async () => {
  const admin = new Browser();
  await admin.login(ADMIN.username, ADMIN.password);
  const savedCsrf = admin.csrf;
  admin.csrf = '';
  const blocked = await admin.call('POST', '/api/projects', { topic: 'csrf should block', duration: 30 });
  assert.equal(blocked.status, 403);
  assert.match(blocked.data.error.message, /CSRF/);
  admin.csrf = 'wrong-token';
  const wrongToken = await admin.call('POST', '/api/projects', { topic: 'csrf wrong', duration: 30 });
  assert.equal(wrongToken.status, 403);
  const badOrigin = await admin.call('PUT', '/api/settings', { brand: { name: 'x' } }, { Origin: 'https://evil.example' });
  admin.csrf = savedCsrf;
  const forbiddenOrigin = await admin.call('PUT', '/api/settings', { brand: { name: 'x' } }, { Origin: 'https://evil.example' });
  assert.equal(forbiddenOrigin.status, 403);
  assert.equal(badOrigin.status, 403);
  const allowed = await admin.call('POST', '/api/projects', { topic: 'csrf ok', duration: 30 }, { Origin: base });
  assert.equal(allowed.status, 201);
});

test('RBAC: editor writes content but cannot manage users/settings; viewer is read-only', async () => {
  const admin = new Browser();
  await admin.login(ADMIN.username, ADMIN.password);
  const editorCreate = await admin.call('POST', '/api/users', { username: 'editor1', password: 'EditorPass123', role: 'editor', displayName: '编辑一号' });
  assert.equal(editorCreate.status, 201);
  assert.equal(editorCreate.data.user.role, 'editor');
  const viewerCreate = await admin.call('POST', '/api/users', { username: 'viewer1', password: 'ViewerPass123', role: 'viewer' });
  assert.equal(viewerCreate.status, 201);
  const duplicate = await admin.call('POST', '/api/users', { username: 'viewer1', password: 'ViewerPass123', role: 'viewer' });
  assert.equal(duplicate.status, 409);
  const weak = await admin.call('POST', '/api/users', { username: 'weak1', password: 'short', role: 'viewer' });
  assert.equal(weak.status, 400);
  assert.equal((await admin.call('GET', '/api/users')).status, 200);

  const editor = new Browser();
  assert.equal((await editor.login('editor1', 'EditorPass123')).status, 200);
  assert.equal((await editor.call('GET', '/api/projects')).status, 200);
  assert.equal((await editor.call('POST', '/api/projects', { topic: 'editor project', duration: 30 })).status, 201);
  assert.equal((await editor.call('PUT', '/api/settings', { brand: { name: 'editor-edit' } })).status, 403);
  assert.equal((await editor.call('GET', '/api/users')).status, 403);
  assert.equal((await editor.call('POST', '/api/users', { username: 'sneaky', password: 'SneakyPass123', role: 'admin' })).status, 403);

  const viewer = new Browser();
  assert.equal((await viewer.login('viewer1', 'ViewerPass123')).status, 200);
  assert.equal((await viewer.call('GET', '/api/projects')).status, 200);
  assert.equal((await viewer.call('GET', '/api/bootstrap')).status, 200);
  assert.equal((await viewer.call('GET', '/api/analytics?days=30')).status, 200);
  assert.equal((await viewer.call('POST', '/api/projects', { topic: 'viewer blocked', duration: 30 })).status, 403);
  assert.equal((await viewer.call('PUT', '/api/settings', { brand: { name: 'viewer-edit' } })).status, 403);
  assert.equal((await viewer.call('GET', '/api/users')).status, 403);
  const projects = await viewer.call('GET', '/api/projects');
  const firstId = projects.data.items[0].id;
  assert.equal((await viewer.call('DELETE', `/api/projects/${firstId}`)).status, 403);

  const users = await admin.call('GET', '/api/users');
  const viewerUser = users.data.items.find((item) => item.username === 'viewer1');
  assert.equal(viewerUser.role, 'viewer');
  // last admin guard + self-delete guard
  const adminUser = users.data.items.find((item) => item.username === ADMIN.username);
  assert.equal((await admin.call('PATCH', `/api/users/${adminUser.id}`, { role: 'viewer' })).status, 400);
  assert.equal((await admin.call('DELETE', `/api/users/${adminUser.id}`)).status, 400);
  // delete viewer invalidates their sessions immediately
  assert.equal((await admin.call('DELETE', `/api/users/${viewerUser.id}`)).status, 200);
  assert.equal((await viewer.call('GET', '/api/auth/me')).status, 401);
});

test('logout requires CSRF, clears cookie and invalidates the server-side session', async () => {
  const browser = new Browser();
  await browser.login(ADMIN.username, ADMIN.password);
  assert.equal((await browser.call('GET', '/api/auth/me')).status, 200);
  const savedCsrf = browser.csrf;
  const oldCookie = browser.cookie;
  browser.csrf = '';
  assert.equal((await browser.call('POST', '/api/auth/logout')).status, 403);
  browser.csrf = savedCsrf;
  const logout = await browser.call('POST', '/api/auth/logout');
  assert.equal(logout.status, 200);
  assert.match(logout.setCookie, /Max-Age=0/);
  // replaying the old session cookie after logout must fail server-side
  const replay = await callPublic('GET', '/api/auth/me', undefined, { Cookie: oldCookie });
  assert.equal(replay.status, 401);
});

test('password change enforces policy and revokes sessions; admin reset invalidates target sessions', async () => {
  const admin = new Browser();
  await admin.login(ADMIN.username, ADMIN.password);
  const created = await admin.call('POST', '/api/users', { username: 'pwuser', password: 'StartPass123', role: 'editor' });
  assert.equal(created.status, 201);
  const user = new Browser();
  await user.login('pwuser', 'StartPass123');
  assert.equal((await user.call('POST', '/api/auth/password', { currentPassword: 'WrongPass123', newPassword: 'NewPass456' })).status, 400);
  assert.equal((await user.call('POST', '/api/auth/password', { currentPassword: 'StartPass123', newPassword: 'short' })).status, 400);
  const changed = await user.call('POST', '/api/auth/password', { currentPassword: 'StartPass123', newPassword: 'NewPass4567' });
  assert.equal(changed.status, 200);
  const token = user.cookie;
  const replay = await callPublic('GET', '/api/auth/me', undefined, { Cookie: token });
  assert.equal(replay.status, 401, 'old session is revoked after password change');
  const fresh = new Browser();
  assert.equal((await fresh.login('pwuser', 'StartPass123')).status, 401);
  assert.equal((await fresh.login('pwuser', 'NewPass4567')).status, 200);
  // admin reset invalidates the target user's current session
  const reset = await admin.call('PATCH', `/api/users/${created.data.user.id}`, { password: 'ResetPass789' });
  assert.equal(reset.status, 200);
  assert.equal((await fresh.call('GET', '/api/auth/me')).status, 401);
  assert.equal((await new Browser().login('pwuser', 'ResetPass789')).status, 200);
});

test('repeated failed logins are rate limited with 429 and Retry-After', async () => {
  const username = 'rate-limit-target';
  for (let index = 0; index < 3; index++) {
    const attempt = await callPublic('POST', '/api/auth/login', { username, password: 'WrongPass123' });
    assert.equal(attempt.status, 401);
  }
  const blocked = await callPublic('POST', '/api/auth/login', { username, password: 'WrongPass123' });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.match(blocked.data.error.message, /过于频繁/);
  // another username is not affected by the lock
  const other = await callPublic('POST', '/api/auth/login', { username: 'another-user', password: 'WrongPass123' });
  assert.equal(other.status, 401);
});
