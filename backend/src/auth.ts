import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type http from 'node:http';
import { all, get, run } from './db.ts';

const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: Record<string, number>,
) => Promise<Buffer>;

export const ROLES = ['admin', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];
export type AuthMode = 'off' | 'basic' | 'hybrid' | 'users';
export type AuthSource = 'off' | 'basic' | 'session' | 'none';

export interface AuthUser {
  id: string;
  username: string;
  role: Role;
  displayName: string;
  status: 'active' | 'disabled';
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface RequestAuth {
  mode: AuthMode;
  user: AuthUser | null;
  source: AuthSource;
  session?: SessionInfo;
  csrfToken?: string;
}

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTIONS = { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 };
const COOKIE_NAME = 'devflow_session';
const DUMMY_SALT = Buffer.from('devflow-auth-dummy-salt-v1');

export function authMode(): AuthMode {
  const raw = (process.env.DEVFLOW_AUTH_MODE || '').trim().toLowerCase();
  if (raw === 'off' || raw === 'basic' || raw === 'hybrid' || raw === 'users') return raw;
  if (process.env.DEVFLOW_AUTH_USER && process.env.DEVFLOW_AUTH_PASS) return 'basic';
  return 'off';
}

export function passwordPolicyError(password: string): string | null {
  if (typeof password !== 'string') return '密码格式不正确';
  if (password.length < 8) return '密码至少 8 位';
  if (password.length > 200) return '密码过长';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return '密码需同时包含字母和数字';
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(String(password).normalize('NFKC'), salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const n = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isFinite(n) || n < 1024 || n > 1048576 || !Number.isFinite(r) || r < 1 || r > 32 || !Number.isFinite(p) || p < 1 || p > 16) {
      return false;
    }
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    if (!salt.length || !expected.length) return false;
    const derived = await scryptAsync(String(password).normalize('NFKC'), salt, expected.length, {
      N: n,
      r,
      p,
      maxmem: 128 * 1024 * 1024,
    });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/** Spend comparable CPU when the username does not exist (avoid user enumeration by timing). */
export async function dummyVerify(password: string): Promise<void> {
  try {
    await scryptAsync(String(password || ''), DUMMY_SALT, SCRYPT_KEYLEN, SCRYPT_OPTIONS);
  } catch {
    /* ignore */
  }
}

function normalizeUsername(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as string[]).includes(value);
}

function rowToUser(row: any): AuthUser {
  return {
    id: row.id,
    username: row.username,
    role: isRole(row.role) ? row.role : 'viewer',
    displayName: row.display_name || row.username,
    status: row.status === 'disabled' ? 'disabled' : 'active',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at || null,
  };
}

export function listUsers(): AuthUser[] {
  return all<any>('SELECT * FROM users ORDER BY created_at ASC, username ASC').map(rowToUser);
}

export function getUserById(id: string): AuthUser | null {
  const row = get<any>('SELECT * FROM users WHERE id = ?', id);
  return row ? rowToUser(row) : null;
}

export function getUserByUsername(username: string): AuthUser | null {
  const normalized = normalizeUsername(username);
  const row = get<any>('SELECT * FROM users WHERE username = ?', normalized);
  return row ? rowToUser(row) : null;
}

export function getUserPasswordHash(id: string): string {
  return get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', id)?.password_hash || '';
}

function activeAdminCount(): number {
  return get<{ n: number }>("SELECT COUNT(*) as n FROM users WHERE role = 'admin' AND status = 'active'")?.n || 0;
}

export interface CreateUserInput {
  username: string;
  password: string;
  role?: string;
  displayName?: string;
}

export async function createUser(input: CreateUserInput, options: { skipPolicy?: boolean } = {}): Promise<AuthUser> {
  const username = normalizeUsername(input.username);
  if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)) {
    throw new AuthError(400, '用户名需为 3–32 位小写字母、数字、点、下划线或连字符');
  }
  const password = String(input.password || '');
  if (!options.skipPolicy) {
    const policyError = passwordPolicyError(password);
    if (policyError) throw new AuthError(400, policyError);
  } else if (!password) {
    throw new AuthError(400, '密码不能为空');
  }
  if (getUserByUsername(username)) throw new AuthError(409, '用户名已存在');
  const role: Role = isRole(input.role) ? input.role : 'viewer';
  const now = new Date().toISOString();
  const id = `usr_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const hash = await hashPassword(password);
  run(
    `INSERT INTO users (id, username, password_hash, role, display_name, status, created_at, updated_at, last_login_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?, NULL)`,
    id,
    username,
    hash,
    role,
    String(input.displayName || username).trim().slice(0, 40) || username,
    now,
    now,
  );
  return getUserById(id)!;
}

export interface UpdateUserInput {
  role?: string;
  status?: string;
  displayName?: string;
  password?: string;
}

export async function updateUser(id: string, patch: UpdateUserInput): Promise<AuthUser | null> {
  const existing = getUserById(id);
  if (!existing) return null;
  const nextRole = patch.role === undefined ? existing.role : isRole(patch.role) ? patch.role : null;
  if (!nextRole) throw new AuthError(400, '角色不合法');
  const nextStatus = patch.status === undefined ? existing.status : patch.status === 'disabled' ? 'disabled' : patch.status === 'active' ? 'active' : null;
  if (!nextStatus) throw new AuthError(400, '状态不合法');
  if (existing.role === 'admin' && existing.status === 'active' && (nextRole !== 'admin' || nextStatus !== 'active') && activeAdminCount() <= 1) {
    throw new AuthError(400, '至少保留一个启用的管理员');
  }
  let nextHash = getUserPasswordHash(existing.id);
  let passwordChanged = false;
  if (patch.password !== undefined) {
    const policyError = passwordPolicyError(String(patch.password));
    if (policyError) throw new AuthError(400, policyError);
    nextHash = await hashPassword(String(patch.password));
    passwordChanged = true;
  }
  const displayName = patch.displayName === undefined
    ? existing.displayName
    : String(patch.displayName).trim().slice(0, 40) || existing.username;
  const now = new Date().toISOString();
  run(
    'UPDATE users SET role = ?, status = ?, display_name = ?, password_hash = ?, updated_at = ? WHERE id = ?',
    nextRole,
    nextStatus,
    displayName,
    nextHash,
    now,
    existing.id,
  );
  if (passwordChanged) deleteUserSessions(existing.id);
  return getUserById(existing.id);
}

export function deleteUser(id: string): boolean {
  const existing = getUserById(id);
  if (!existing) return false;
  if (existing.role === 'admin' && existing.status === 'active' && activeAdminCount() <= 1) {
    throw new AuthError(400, '至少保留一个启用的管理员');
  }
  run('DELETE FROM sessions WHERE user_id = ?', id);
  run('DELETE FROM users WHERE id = ?', id);
  return true;
}

export function markLogin(userId: string): void {
  run('UPDATE users SET last_login_at = ? WHERE id = ?', new Date().toISOString(), userId);
}

// ---------------------------------------------------------------------------
// sessions
// ---------------------------------------------------------------------------

export interface SessionInfo {
  user: AuthUser;
  sessionId: string;
  csrfToken: string;
  expiresAt: string;
}

export function sessionTtlMs(): number {
  const sec = Number(process.env.DEVFLOW_SESSION_TTL_SECONDS || 0);
  if (Number.isFinite(sec) && sec > 0) return sec * 1000;
  const hours = Number(process.env.DEVFLOW_SESSION_HOURS || 168);
  return (Number.isFinite(hours) && hours > 0 ? hours : 168) * 3600_000;
}

export function idleTtlMs(): number {
  const sec = Number(process.env.DEVFLOW_SESSION_IDLE_SECONDS || 0);
  if (Number.isFinite(sec) && sec > 0) return sec * 1000;
  const hours = Number(process.env.DEVFLOW_SESSION_IDLE_HOURS || 24);
  const idle = (Number.isFinite(hours) && hours > 0 ? hours : 24) * 3600_000;
  return Math.min(idle, sessionTtlMs());
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function clientIp(req?: http.IncomingMessage): string {
  const direct = String(req?.headers['cf-connecting-ip'] || '').trim();
  if (direct) return direct;
  const forwarded = String(req?.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (forwarded) return forwarded;
  return req?.socket?.remoteAddress || 'unknown';
}

export function createSession(
  user: AuthUser,
  req?: http.IncomingMessage,
): { token: string; csrfToken: string; expiresAt: string; sessionId: string } {
  const token = randomBytes(32).toString('base64url');
  const sessionId = tokenHash(token);
  const csrfToken = randomBytes(24).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + sessionTtlMs());
  run('DELETE FROM sessions WHERE expires_at <= ?', now.toISOString());
  run(
    `INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at, last_seen_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    sessionId,
    user.id,
    csrfToken,
    now.toISOString(),
    expires.toISOString(),
    now.toISOString(),
    clientIp(req),
    String(req?.headers['user-agent'] || '').slice(0, 200),
  );
  return { token, csrfToken, expiresAt: expires.toISOString(), sessionId };
}

export function getSession(token: string): SessionInfo | null {
  if (!token) return null;
  const sessionId = tokenHash(token);
  const row = get<any>(
    `SELECT s.*, u.id AS uid, u.username, u.role, u.display_name, u.status AS user_status,
            u.created_at AS user_created_at, u.updated_at AS user_updated_at, u.last_login_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    sessionId,
  );
  if (!row) return null;
  const now = Date.now();
  if (Date.parse(row.expires_at) <= now) {
    run('DELETE FROM sessions WHERE id = ?', sessionId);
    return null;
  }
  if (row.user_status !== 'active') {
    run('DELETE FROM sessions WHERE id = ?', sessionId);
    return null;
  }
  const idle = idleTtlMs();
  if (idle > 0 && now - Date.parse(row.last_seen_at) > idle) {
    run('DELETE FROM sessions WHERE id = ?', sessionId);
    return null;
  }
  run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', new Date(now).toISOString(), sessionId);
  const user: AuthUser = {
    id: row.uid,
    username: row.username,
    role: isRole(row.role) ? row.role : 'viewer',
    displayName: row.display_name || row.username,
    status: 'active',
    createdAt: row.user_created_at,
    updatedAt: row.user_updated_at,
    lastLoginAt: row.last_login_at || null,
  };
  return { user, sessionId, csrfToken: row.csrf_token, expiresAt: row.expires_at };
}

export function deleteSessionByToken(token: string): void {
  if (!token) return;
  run('DELETE FROM sessions WHERE id = ?', tokenHash(token));
}

export function deleteUserSessions(userId: string, exceptSessionId?: string): void {
  if (exceptSessionId) {
    run('DELETE FROM sessions WHERE user_id = ? AND id != ?', userId, exceptSessionId);
  } else {
    run('DELETE FROM sessions WHERE user_id = ?', userId);
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

export function sessionTokenFromRequest(req: http.IncomingMessage): string {
  return parseCookies(req.headers.cookie)[COOKIE_NAME] || '';
}

function cookieSecure(req?: http.IncomingMessage): boolean {
  const explicit = String(process.env.DEVFLOW_COOKIE_SECURE || '').trim();
  if (explicit === '1' || explicit.toLowerCase() === 'true') return true;
  if (explicit === '0' || explicit.toLowerCase() === 'false') return false;
  if (!req) return false;
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (forwarded === 'https') return true;
  return Boolean((req.socket as any)?.encrypted);
}

export function sessionCookie(token: string, req?: http.IncomingMessage, maxAgeSeconds?: number): string {
  const maxAge = maxAgeSeconds ?? Math.max(1, Math.floor(sessionTtlMs() / 1000));
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${cookieSecure(req) ? '; Secure' : ''}`;
}

export function clearSessionCookie(req?: http.IncomingMessage): string {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${cookieSecure(req) ? '; Secure' : ''}`;
}

export function verifyCsrf(req: http.IncomingMessage, session?: SessionInfo | null): boolean {
  if (!session?.csrfToken) return false;
  const supplied = String(req.headers['x-csrf-token'] || '');
  if (!supplied) return false;
  const left = Buffer.from(supplied);
  const right = Buffer.from(session.csrfToken);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function originAllowed(req: http.IncomingMessage): boolean {
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expected = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expected) && originHost === expected;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// login rate limiting
// ---------------------------------------------------------------------------

export function loginPolicy(): { maxAttempts: number; windowMinutes: number; lockMinutes: number } {
  const maxAttempts = Number(process.env.DEVFLOW_LOGIN_MAX_ATTEMPTS || 5);
  const windowMinutes = Number(process.env.DEVFLOW_LOGIN_WINDOW_MINUTES || 15);
  const lockMinutes = Number(process.env.DEVFLOW_LOGIN_LOCK_MINUTES || 15);
  return {
    maxAttempts: Number.isFinite(maxAttempts) && maxAttempts >= 1 ? Math.min(50, Math.floor(maxAttempts)) : 5,
    windowMinutes: Number.isFinite(windowMinutes) && windowMinutes > 0 ? Math.min(1440, windowMinutes) : 15,
    lockMinutes: Number.isFinite(lockMinutes) && lockMinutes > 0 ? Math.min(1440, lockMinutes) : 15,
  };
}

function attemptKey(ip: string, username: string): string {
  return createHash('sha256').update(`${ip}\0${normalizeUsername(username)}`).digest('hex');
}

export function checkLoginRateLimit(ip: string, username: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
  const policy = loginPolicy();
  const key = attemptKey(ip, username);
  const row = get<any>('SELECT * FROM login_attempts WHERE attempt_key = ?', key);
  if (!row) return { allowed: true, retryAfterSec: 0 };
  if (row.locked_until && Date.parse(row.locked_until) > now) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((Date.parse(row.locked_until) - now) / 1000)) };
  }
  if (now - Date.parse(row.window_start) > policy.windowMinutes * 60000) {
    run('DELETE FROM login_attempts WHERE attempt_key = ?', key);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (row.attempts >= policy.maxAttempts) {
    const lockedUntil = new Date(now + policy.lockMinutes * 60000).toISOString();
    run('UPDATE login_attempts SET locked_until = ? WHERE attempt_key = ?', lockedUntil, key);
    return { allowed: false, retryAfterSec: Math.ceil(policy.lockMinutes * 60) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ip: string, username: string, now = Date.now()): { locked: boolean } {
  const policy = loginPolicy();
  const key = attemptKey(ip, username);
  const row = get<any>('SELECT * FROM login_attempts WHERE attempt_key = ?', key);
  const nowIso = new Date(now).toISOString();
  if (!row || now - Date.parse(row.window_start) > policy.windowMinutes * 60000) {
    run(
      'INSERT INTO login_attempts (attempt_key, ip, username, attempts, window_start, locked_until) VALUES (?, ?, ?, 1, ?, NULL) ON CONFLICT(attempt_key) DO UPDATE SET attempts = 1, window_start = excluded.window_start, locked_until = NULL',
      key,
      ip,
      normalizeUsername(username),
      nowIso,
    );
    return { locked: 1 >= policy.maxAttempts };
  }
  const attempts = Number(row.attempts) + 1;
  const locked = attempts >= policy.maxAttempts;
  const lockedUntil = locked ? new Date(now + policy.lockMinutes * 60000).toISOString() : null;
  run('UPDATE login_attempts SET attempts = ?, locked_until = ? WHERE attempt_key = ?', attempts, lockedUntil, key);
  return { locked };
}

export function clearLoginFailures(ip: string, username: string): void {
  run('DELETE FROM login_attempts WHERE attempt_key = ?', attemptKey(ip, username));
}

export function cleanupLoginAttempts(): void {
  const policy = loginPolicy();
  const cutoff = new Date(Date.now() - policy.windowMinutes * 60000).toISOString();
  run('DELETE FROM login_attempts WHERE window_start < ? AND (locked_until IS NULL OR locked_until < ?)', cutoff, new Date().toISOString());
}

// ---------------------------------------------------------------------------
// request auth context
// ---------------------------------------------------------------------------

export function syntheticUser(username: string, role: Role = 'admin'): AuthUser {
  return {
    id: `synthetic_${username || 'local'}`,
    username: username || 'local',
    role,
    displayName: username || '本地主理人',
    status: 'active',
    createdAt: '',
    updatedAt: '',
    lastLoginAt: null,
  };
}

export function setRequestAuth(req: http.IncomingMessage, auth: RequestAuth): void {
  (req as any).__auth = auth;
}

export function requestAuth(req: http.IncomingMessage): RequestAuth {
  return (req as any).__auth || { mode: authMode(), user: null, source: 'none' };
}

export function parseBasicAuth(req: http.IncomingMessage): { user: string; pass: string } | null {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Basic ')) return null;
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const index = decoded.indexOf(':');
    if (index < 0) return null;
    return { user: decoded.slice(0, index), pass: decoded.slice(index + 1) };
  } catch {
    return null;
  }
}

export function basicAuthConfigured(): boolean {
  return Boolean(process.env.DEVFLOW_AUTH_USER && process.env.DEVFLOW_AUTH_PASS);
}

export function isBasicAuthorized(req: http.IncomingMessage): boolean {
  if (!basicAuthConfigured()) return false;
  const parsed = parseBasicAuth(req);
  if (!parsed) return false;
  const expectedUser = String(process.env.DEVFLOW_AUTH_USER || '');
  const expectedPass = String(process.env.DEVFLOW_AUTH_PASS || '');
  const left = Buffer.from(parsed.user);
  const right = Buffer.from(expectedUser);
  const passLeft = Buffer.from(parsed.pass);
  const passRight = Buffer.from(expectedPass);
  return left.length === right.length && timingSafeEqual(left, right)
    && passLeft.length === passRight.length && timingSafeEqual(passLeft, passRight);
}

export async function ensureBootstrapAdmin(): Promise<{ created: boolean; username?: string }> {
  const count = get<{ n: number }>('SELECT COUNT(*) as n FROM users')?.n || 0;
  if (count > 0) return { created: false };
  const username = normalizeUsername(process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '');
  const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
  if (!username || !password) return { created: false };
  try {
    await createUser({ username, password, role: 'admin', displayName: '管理员' }, { skipPolicy: true });
    console.log(`[auth] 已初始化管理员账号：${username}`);
    return { created: true, username };
  } catch (error) {
    if (error instanceof AuthError && error.status === 409) return { created: false, username };
    throw error;
  }
}
