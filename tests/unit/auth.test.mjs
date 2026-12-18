import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-auth-unit-'));
process.env.VOICESTAGE_DATA = DATA;
process.env.DEVFLOW_AUTH_MODE = 'users';

const auth = await import('../../backend/src/auth.ts');
const dbModule = await import('../../backend/src/db.ts');
const { get, run } = dbModule;

after(() => {
  try { dbModule.db.close(); } catch { /* ignore */ }
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const strong = 'StrongPass123';
const ip = '203.0.113.10';

test('password hashing uses scrypt with random salt and never stores plaintext', async () => {
  const hash1 = await auth.hashPassword(strong);
  const hash2 = await auth.hashPassword(strong);
  assert.match(hash1, /^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.ok(!hash1.includes(strong));
  assert.notEqual(hash1, hash2, 'independent random salts');
  assert.equal(await auth.verifyPassword(strong, hash1), true);
  assert.equal(await auth.verifyPassword(strong, hash2), true);
  assert.equal(await auth.verifyPassword('WrongPass123', hash1), false);
  assert.equal(await auth.verifyPassword(strong, 'plaintext-password'), false);
  assert.equal(await auth.verifyPassword(strong, 'scrypt$bad$params$1$x$y'), false);
  assert.match(auth.passwordPolicyError('short'), /至少 8 位/);
  assert.match(auth.passwordPolicyError('alllettersonly'), /字母和数字/);
  assert.equal(auth.passwordPolicyError('StrongPass123'), null);
});

test('users: create, duplicate rejection, policy enforcement and last-admin guard', async () => {
  await assert.rejects(auth.createUser({ username: 'weak', password: 'short', role: 'editor' }), /至少 8 位/);
  const admin = await auth.createUser({ username: 'Admin1', password: strong, role: 'admin', displayName: '管理员' });
  assert.equal(admin.username, 'admin1');
  assert.equal(admin.role, 'admin');
  assert.equal('passwordHash' in admin, false);
  await assert.rejects(auth.createUser({ username: 'admin1', password: strong, role: 'viewer' }), /已存在/);
  await assert.rejects(auth.updateUser(admin.id, { role: 'viewer' }), /至少保留一个启用的管理员/);
  await assert.rejects(auth.updateUser(admin.id, { status: 'disabled' }), /至少保留一个启用的管理员/);
  assert.throws(() => auth.deleteUser(admin.id), /至少保留一个启用的管理员/);

  const admin2 = await auth.createUser({ username: 'admin2', password: strong, role: 'admin' });
  const downgraded = await auth.updateUser(admin2.id, { role: 'editor' });
  assert.equal(downgraded.role, 'editor');
  const deleted = auth.deleteUser(admin2.id);
  assert.equal(deleted, true);
  assert.equal(auth.getUserById(admin2.id), null);
});

test('sessions store only token hashes, expire, rotate and invalidate on user changes', async () => {
  const user = await auth.createUser({ username: 'sessionuser', password: strong, role: 'editor' });
  const session1 = auth.createSession(user);
  const session2 = auth.createSession(user);
  assert.notEqual(session1.token, session2.token);
  const row = get('SELECT id, csrf_token FROM sessions WHERE id = ?', session1.sessionId);
  assert.ok(row);
  assert.notEqual(row.id, session1.token, 'raw session token is never stored');
  assert.equal(row.id, (await import('node:crypto')).createHash('sha256').update(session1.token).digest('hex'));
  assert.ok(session1.csrfToken.length >= 20);

  const loaded = auth.getSession(session1.token);
  assert.equal(loaded.user.username, 'sessionuser');
  assert.equal(loaded.sessionId, session1.sessionId);

  // expiry
  run('UPDATE sessions SET expires_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), session2.sessionId);
  assert.equal(auth.getSession(session2.token), null);

  // password change revokes existing sessions
  await auth.updateUser(user.id, { password: 'NewStrongPass456' });
  assert.equal(auth.getSession(session1.token), null);

  const fresh = auth.createSession(user);
  assert.ok(auth.getSession(fresh.token));
  auth.deleteSessionByToken(fresh.token);
  assert.equal(auth.getSession(fresh.token), null);
});

test('login rate limit locks after configured failures, clears on success and resets by window', () => {
  process.env.DEVFLOW_LOGIN_MAX_ATTEMPTS = '3';
  process.env.DEVFLOW_LOGIN_WINDOW_MINUTES = '10';
  process.env.DEVFLOW_LOGIN_LOCK_MINUTES = '10';
  const start = Date.now();
  assert.equal(auth.checkLoginRateLimit(ip, 'rate-user', start).allowed, true);
  auth.recordLoginFailure(ip, 'rate-user', start);
  auth.recordLoginFailure(ip, 'rate-user', start + 1000);
  assert.equal(auth.checkLoginRateLimit(ip, 'rate-user', start + 2000).allowed, true);
  const third = auth.recordLoginFailure(ip, 'rate-user', start + 3000);
  assert.equal(third.locked, true);
  const blocked = auth.checkLoginRateLimit(ip, 'rate-user', start + 4000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec > 0);
  // a different username or IP is unaffected
  assert.equal(auth.checkLoginRateLimit(ip, 'other-user', start + 4000).allowed, true);
  assert.equal(auth.checkLoginRateLimit('203.0.113.11', 'rate-user', start + 4000).allowed, true);
  // after lock + window passes, requests are allowed again
  assert.equal(auth.checkLoginRateLimit(ip, 'rate-user', start + 11 * 60_000).allowed, true);
  // success clears counters
  auth.recordLoginFailure('203.0.113.12', 'clear-user', start);
  auth.clearLoginFailures('203.0.113.12', 'clear-user');
  assert.equal(auth.checkLoginRateLimit('203.0.113.12', 'clear-user', start + 1000).allowed, true);
});

test('CSRF, origin and cookie helpers behave safely', () => {
  const session = { csrfToken: 'csrf-secret-token' };
  assert.equal(auth.verifyCsrf({ headers: { 'x-csrf-token': 'csrf-secret-token' } }, session), true);
  assert.equal(auth.verifyCsrf({ headers: { 'x-csrf-token': 'wrong' } }, session), false);
  assert.equal(auth.verifyCsrf({ headers: {} }, session), false);
  assert.equal(auth.verifyCsrf({ headers: { 'x-csrf-token': 'csrf-secret-token' } }, null), false);
  assert.equal(auth.originAllowed({ headers: { origin: 'https://devflow.codit.top', host: 'devflow.codit.top' } }), true);
  assert.equal(auth.originAllowed({ headers: { origin: 'https://evil.example', host: 'devflow.codit.top' } }), false);
  assert.equal(auth.originAllowed({ headers: { host: 'devflow.codit.top' } }), true);
  const cookie = auth.sessionCookie('tok', { headers: { 'x-forwarded-proto': 'https' }, socket: {} });
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /Secure/);
  const plain = auth.sessionCookie('tok', { headers: {}, socket: {} });
  assert.ok(!/Secure/.test(plain));
  assert.equal(auth.parseCookies('devflow_session=abc%2Fdef; other=1').devflow_session, 'abc/def');
});

test('bootstrap admin is created once from environment credentials', async () => {
  run('DELETE FROM sessions');
  run('DELETE FROM users');
  process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER = 'bootstrap-admin';
  process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS = 'BootstrapPass123';
  const first = await auth.ensureBootstrapAdmin();
  assert.equal(first.created, true);
  const user = auth.getUserByUsername('bootstrap-admin');
  assert.equal(user.role, 'admin');
  const second = await auth.ensureBootstrapAdmin();
  assert.equal(second.created, false);
});
