import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_AUTH_PORT || 8893);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-auth-it-'));
const base = `http://127.0.0.1:${PORT}`;
const USER = 'tester';
const PASS = 's3cret-pass';
const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

let child;

const waitForHealth = async () => {
  // Fresh data seeds demo assets/illustrations on boot; allow for parallel
  // suite CPU contention on busy Windows hosts.
  for (let attempt = 0; attempt < 360; attempt++) {
    try {
      const response = await fetch(base + '/api/health');
      if (response.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('auth-enabled server did not become healthy');
};

before(async () => {
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_USER: USER,
      DEVFLOW_AUTH_PASS: PASS,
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

test('health check stays open for containers and orchestrators', async () => {
  const response = await fetch(base + '/api/health');
  assert.equal(response.status, 200);
});

test('API and frontend require credentials once Basic Auth is enabled', async () => {
  const page = await fetch(base + '/');
  assert.equal(page.status, 401);
  assert.match(page.headers.get('www-authenticate') || '', /^Basic realm="devflow"/);

  const api = await fetch(base + '/api/bootstrap');
  assert.equal(api.status, 401);
  const body = await api.json();
  assert.equal(body.message, '需要登录认证。');
});

test('wrong credentials are rejected', async () => {
  const response = await fetch(base + '/api/bootstrap', {
    headers: { Authorization: basic(USER, 'nope') },
  });
  assert.equal(response.status, 401);

  const wrongUser = await fetch(base + '/api/bootstrap', {
    headers: { Authorization: basic('someone-else', PASS) },
  });
  assert.equal(wrongUser.status, 401);
});

test('valid credentials unlock API responses', async () => {
  const response = await fetch(base + '/api/bootstrap', {
    headers: { Authorization: basic(USER, PASS) },
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.ok(Array.isArray(data.avatars));
});

test('the SSE events endpoint is protected too', async () => {
  const controller = new AbortController();
  const anonymous = await fetch(base + '/api/events', { signal: controller.signal });
  assert.equal(anonymous.status, 401);
  controller.abort();

  const second = new AbortController();
  const authed = await fetch(base + '/api/events', {
    headers: { Authorization: basic(USER, PASS) },
    signal: second.signal,
  });
  assert.equal(authed.status, 200);
  assert.match(authed.headers.get('content-type') || '', /^text\/event-stream/);
  second.abort();
});
