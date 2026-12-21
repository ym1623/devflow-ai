import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_HARDENING_PORT || 8894);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-hardening-it-'));
const base = `http://127.0.0.1:${PORT}`;
let child;

const call = async (method, url, body, headers = {}) => {
  const response = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json', ...headers } : headers,
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data, headers: response.headers };
};

const rawRequest = (method, rawPath) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: PORT, method, path: rawPath }, (res) => {
    let body = '';
    res.on('data', (chunk) => (body += chunk));
    res.on('end', () => resolve({ status: res.statusCode, body }));
  });
  req.on('error', reject);
  req.end();
});

const waitForHealth = async () => {
  // Fresh data seeds demo assets/illustrations on boot; allow for parallel
  // suite CPU contention on busy Windows hosts.
  for (let attempt = 0; attempt < 360; attempt++) {
    try {
      if ((await fetch(base + '/api/health')).ok) return;
    } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not become healthy');
};

before(async () => {
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), VOICESTAGE_DATA: DATA },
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

test('security headers are sent on API responses', async () => {
  const { status, headers } = await call('GET', '/api/health');
  assert.equal(status, 200);
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('referrer-policy'), 'no-referrer');
  assert.equal(headers.get('x-frame-options'), 'SAMEORIGIN');
});

test('malformed percent-encoding returns 400 without crashing the server', async () => {
  const bad = await rawRequest('GET', '/%E0%A4%A');
  assert.equal(bad.status, 400);
  const health = await call('GET', '/api/health');
  assert.equal(health.status, 200, 'server stays alive after a malformed URL');
});

test('path traversal is rejected for media and frontend files', async () => {
  // %2f survives WHATWG URL segment normalisation, then decodeURIComponent turns it into '/'
  const media = await rawRequest('GET', '/media/..%2f..%2fpackage.json');
  assert.equal(media.status, 403, `media traversal status ${media.status}`);
  assert.ok(!media.body.includes('"name": "devflow-ai"'));

  const web = await rawRequest('GET', '/..%2f..%2fpackage.json');
  assert.equal(web.status, 403, `web traversal status ${web.status}`);
  assert.ok(!web.body.includes('"name": "devflow-ai"'));

  // dot segments are normalised by the URL parser to the SPA entry — never to repo files
  const normalized = await rawRequest('GET', '/media/%2e%2e/%2e%2e/package.json');
  assert.ok(!normalized.body.includes('"name": "devflow-ai"'));
});

test('DELETE with a traversal project id does not remove media data', async () => {
  const sentinel = path.join(DATA, 'media', 'sentinel.txt');
  fs.writeFileSync(sentinel, 'keep');
  await rawRequest('DELETE', '/api/projects/%2e%2e');
  assert.equal(fs.existsSync(sentinel), true);
  assert.equal(fs.existsSync(path.join(DATA, 'media')), true);
});

test('oversized JSON bodies are rejected with 413', async () => {
  const huge = JSON.stringify({ topic: 'x'.repeat(2 * 1024 * 1024 + 1024) });
  const { status, data } = await call('POST', '/api/projects', huge);
  assert.equal(status, 413);
  assert.match(String(data?.message || data), /过大/);
  assert.match(String(data?.error?.message || ''), /过大/);
  const health = await call('GET', '/api/health');
  assert.equal(health.status, 200);
});

test('invalid JSON is rejected with 400', async () => {
  const { status, data } = await call('POST', '/api/ai/angles', '{not json');
  assert.equal(status, 400);
  assert.match(String(data?.message || data), /JSON/);
  assert.match(String(data?.error?.message || ''), /JSON/);
});

test('uploads must contain a real image payload, not just an image Content-Type', async () => {
  const boundary = '----devflow-boundary';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fake.png"\r\nContent-Type: image/png\r\n\r\n`),
    Buffer.from('this is not a png'),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const response = await fetch(base + '/api/avatars', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: payload,
  });
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.match(body.message, /PNG/);
});
