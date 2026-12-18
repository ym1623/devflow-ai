#!/usr/bin/env node
/**
 * Post-deploy auth verification, run inside the container:
 *   docker exec devflow-ai-app node scripts/verify-auth-deploy.mjs --mode users
 *
 * It only uses credentials already present in the container environment and
 * never prints passwords or session tokens. Exit code != 0 fails deployment
 * so deploy.sh can roll back / keep the external Basic protection.
 */
import process from 'node:process';

const arg = (name) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : '';
};
const mode = arg('--mode') || 'users';
const port = Number(process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const checks = [];

function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
  if (!condition) throw new Error(`${name}${detail ? `: ${detail}` : ''}`);
}

function basicHeader(user, pass) {
  return `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
}

function cookieValue(response) {
  const setCookie = response.headers.get('set-cookie') || '';
  const match = setCookie.match(/devflow_session=([^;]*)/);
  return match ? match[1] : '';
}

async function request(method, path, { body, headers = {}, cookie = '' } = {}) {
  const finalHeaders = { ...headers };
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
  if (cookie) finalHeaders.Cookie = `devflow_session=${cookie}`;
  const response = await fetch(base + path, {
    method,
    headers: finalHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { response, data, status: response.status, setCookie: response.headers.get('set-cookie') || '' };
}

try {
  if (!username || !password) throw new Error('缺少管理员凭据环境变量（DEVFLOW_AUTH_USER/DEVFLOW_AUTH_PASS 或 DEVFLOW_BOOTSTRAP_ADMIN_*）');
  const health = await request('GET', '/api/health');
  check('health 200', health.status === 200 && health.data?.ok === true, `status=${health.status}`);

  if (mode === 'basic') {
    const open = await request('GET', '/api/projects');
    check('protected API requires Basic', open.status === 401 && /Basic/.test(open.response.headers.get('www-authenticate') || ''));
    const authed = await request('GET', '/api/projects', { headers: { Authorization: basicHeader(username, password) } });
    check('Basic credentials accepted', authed.status === 200);
    console.log(JSON.stringify({ ok: true, mode, checks }));
    process.exit(0);
  }

  if (mode === 'hybrid') {
    const open = await request('GET', '/api/projects');
    check('hybrid keeps Basic protection', open.status === 401 && /Basic/.test(open.response.headers.get('www-authenticate') || ''));
    const openPage = await request('GET', '/');
    check('hybrid keeps external protection on frontend', openPage.status === 401);
    const login = await request('POST', '/api/auth/login', {
      body: { username, password },
      headers: { Authorization: basicHeader(username, password), Origin: base },
    });
    check('hybrid login succeeds', login.status === 200 && login.data?.user?.role === 'admin', `status=${login.status}`);
    const cookie = cookieValue(login.response);
    check('session cookie issued HttpOnly', Boolean(cookie) && /HttpOnly/.test(login.setCookie));
    const me = await request('GET', '/api/auth/me', { cookie });
    check('session works without Basic', me.status === 200 && me.data?.user?.username === username, `status=${me.status}`);
    const projects = await request('GET', '/api/projects', { cookie });
    check('session can read projects', projects.status === 200);
    const csrf = login.data?.csrfToken || '';
    const logout = await request('POST', '/api/auth/logout', { cookie, headers: { Origin: base, 'X-CSRF-Token': csrf } });
    check('hybrid session logout works', logout.status === 200);
    console.log(JSON.stringify({ ok: true, mode, checks }));
    process.exit(0);
  }

  // users mode: app-level sessions replace external Basic Auth
  const openApi = await request('GET', '/api/projects');
  check(
    'unauthenticated API is 401 JSON (no Basic challenge)',
    openApi.status === 401 && !openApi.response.headers.get('www-authenticate'),
    `status=${openApi.status}`,
  );
  const openPage = await request('GET', '/');
  check('SPA shell is public for login page', openPage.status === 200);
  const login = await request('POST', '/api/auth/login', {
    body: { username, password },
    headers: { Origin: base },
  });
  check('admin login succeeds', login.status === 200 && login.data?.user?.role === 'admin', `status=${login.status}`);
  const cookie = cookieValue(login.response);
  check('session cookie issued HttpOnly SameSite', Boolean(cookie) && /HttpOnly/.test(login.setCookie) && /SameSite=Lax/.test(login.setCookie));
  const me = await request('GET', '/api/auth/me', { cookie });
  check('session /api/auth/me works', me.status === 200 && me.data?.user?.username === username, `status=${me.status}`);
  const projects = await request('GET', '/api/projects', { cookie });
  check('session can read projects', projects.status === 200);
  const noCsrf = await request('POST', '/api/auth/logout', { cookie, headers: { Origin: base } });
  check('logout without CSRF is rejected', noCsrf.status === 403, `status=${noCsrf.status}`);
  const csrf = login.data?.csrfToken || '';
  const logout = await request('POST', '/api/auth/logout', { cookie, headers: { Origin: base, 'X-CSRF-Token': csrf } });
  check('logout with CSRF succeeds', logout.status === 200, `status=${logout.status}`);
  const replay = await request('GET', '/api/auth/me', { cookie });
  check('old session rejected after logout', replay.status === 401, `status=${replay.status}`);
  console.log(JSON.stringify({ ok: true, mode, checks }));
} catch (error) {
  console.error(JSON.stringify({ ok: false, mode, error: error.message, checks }));
  process.exit(1);
}
