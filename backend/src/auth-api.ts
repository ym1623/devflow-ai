import type http from 'node:http';
import {
  clearLoginFailures,
  clearSessionCookie,
  clientIp,
  createSession,
  createUser,
  deleteSessionByToken,
  deleteUser,
  dummyVerify,
  getSession,
  getUserById,
  getUserByUsername,
  getUserPasswordHash,
  listUsers,
  markLogin,
  originAllowed,
  passwordPolicyError,
  checkLoginRateLimit,
  recordLoginFailure,
  requestAuth,
  sessionCookie,
  sessionTokenFromRequest,
  syntheticUser,
  updateUser,
  verifyCsrf,
  verifyPassword,
} from './auth.ts';
import { AuthError, authMode } from './auth.ts';

export interface AuthApiDeps {
  json: (res: http.ServerResponse, status: number, body: unknown) => void;
  fail: (res: http.ServerResponse, status: number, message: string) => void;
  readJson: (req: http.IncomingMessage) => Promise<any>;
}

type AuthRoute = [string, RegExp, (params: string[], req: http.IncomingMessage, res: http.ServerResponse, query: URLSearchParams) => Promise<void>];

export function authRoutes(deps: AuthApiDeps): AuthRoute[] {
  const { json, fail, readJson } = deps;
  return [
    ['POST', /^\/api\/auth\/login$/, async (_p, req, r) => {
      const mode = authMode();
      if (mode === 'off') {
        json(r, 200, { user: syntheticUser('local', 'admin'), csrfToken: null, expiresAt: null, mode, source: 'off' });
        return;
      }
      if (!originAllowed(req)) {
        fail(r, 403, '请求来源不被允许');
        return;
      }
      const body = await readJson(req);
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!username || !password) {
        fail(r, 400, '请填写用户名和密码');
        return;
      }
      const ip = clientIp(req);
      const limit = checkLoginRateLimit(ip, username);
      if (!limit.allowed) {
        r.setHeader('Retry-After', String(limit.retryAfterSec));
        fail(r, 429, '登录尝试过于频繁，请稍后再试');
        return;
      }
      const user = getUserByUsername(username);
      if (!user) {
        await dummyVerify(password);
        recordLoginFailure(ip, username);
        fail(r, 401, '用户名或密码错误');
        return;
      }
      const verified = await verifyPassword(password, getUserPasswordHash(user.id));
      if (!verified || user.status !== 'active') {
        recordLoginFailure(ip, username);
        fail(r, 401, '用户名或密码错误');
        return;
      }
      clearLoginFailures(ip, username);
      markLogin(user.id);
      const session = createSession(user, req);
      r.setHeader('Set-Cookie', sessionCookie(session.token, req));
      json(r, 200, {
        user: getUserById(user.id) || user,
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
        mode,
        source: 'session',
      });
    }],
    ['GET', /^\/api\/auth\/me$/, async (_p, req, r) => {
      const auth = requestAuth(req);
      if (!auth.user) {
        fail(r, 401, '未登录');
        return;
      }
      json(r, 200, {
        user: auth.user,
        csrfToken: auth.csrfToken || null,
        expiresAt: auth.session?.expiresAt || null,
        mode: auth.mode,
        source: auth.source,
      });
    }],
    ['POST', /^\/api\/auth\/logout$/, async (_p, req, r) => {
      const auth = requestAuth(req);
      const token = sessionTokenFromRequest(req);
      const session = auth.session || (token ? getSession(token) : null);
      if (session) {
        if (!originAllowed(req) || !verifyCsrf(req, session)) {
          fail(r, 403, 'CSRF 校验失败');
          return;
        }
        deleteSessionByToken(token);
      }
      r.setHeader('Set-Cookie', clearSessionCookie(req));
      json(r, 200, { ok: true });
    }],
    ['POST', /^\/api\/auth\/password$/, async (_p, req, r) => {
      const auth = requestAuth(req);
      if (!auth.user || auth.source !== 'session') {
        fail(r, 401, '需要登录后修改密码');
        return;
      }
      if (!originAllowed(req) || !verifyCsrf(req, auth.session)) {
        fail(r, 403, 'CSRF 校验失败');
        return;
      }
      const body = await readJson(req);
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (currentPassword === newPassword) {
        fail(r, 400, '新密码不能与当前密码相同');
        return;
      }
      const policyError = passwordPolicyError(newPassword);
      if (policyError) {
        fail(r, 400, policyError);
        return;
      }
      if (!(await verifyPassword(currentPassword, getUserPasswordHash(auth.user.id)))) {
        fail(r, 400, '当前密码不正确');
        return;
      }
      try {
        await updateUser(auth.user.id, { password: newPassword });
      } catch (error) {
        if (error instanceof AuthError) return fail(r, error.status, error.message);
        throw error;
      }
      r.setHeader('Set-Cookie', clearSessionCookie(req));
      json(r, 200, { ok: true, relogin: true });
    }],
    ['GET', /^\/api\/users$/, async (_p, _req, r) => json(r, 200, { items: listUsers() })],
    ['POST', /^\/api\/users$/, async (_p, req, r) => {
      const body = await readJson(req);
      try {
        const user = await createUser({
          username: body.username,
          password: body.password,
          role: body.role,
          displayName: body.displayName,
        });
        json(r, 201, { user });
      } catch (error) {
        if (error instanceof AuthError) return fail(r, error.status, error.message);
        throw error;
      }
    }],
    ['PATCH', /^\/api\/users\/([^/]+)$/, async (p, req, r) => {
      const target = getUserById(p[0]);
      if (!target) return fail(r, 404, '用户不存在');
      const body = await readJson(req);
      const patch: Record<string, unknown> = {};
      for (const key of ['role', 'status', 'displayName', 'password'] as const) {
        if (body[key] !== undefined) patch[key] = body[key];
      }
      try {
        const user = await updateUser(p[0], patch);
        if (!user) return fail(r, 404, '用户不存在');
        const auth = requestAuth(req);
        if (patch.password !== undefined && auth.user?.id === p[0]) {
          r.setHeader('Set-Cookie', clearSessionCookie(req));
        }
        json(r, 200, { user });
      } catch (error) {
        if (error instanceof AuthError) return fail(r, error.status, error.message);
        throw error;
      }
    }],
    ['DELETE', /^\/api\/users\/([^/]+)$/, async (p, req, r) => {
      const target = getUserById(p[0]);
      if (!target) return fail(r, 404, '用户不存在');
      const auth = requestAuth(req);
      if (auth.user?.id === p[0]) return fail(r, 400, '不能删除当前登录账号');
      try {
        deleteUser(p[0]);
        json(r, 200, { ok: true });
      } catch (error) {
        if (error instanceof AuthError) return fail(r, error.status, error.message);
        throw error;
      }
    }],
  ];
}
