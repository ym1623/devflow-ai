#!/usr/bin/env node
/**
 * Endpoint latency probe for VoiceStage / devflow-ai.
 *
 * Measures TTFB and total time for the first-screen endpoints, optionally
 * logging in with the deployment admin credentials so authenticated endpoints
 * (/api/bootstrap, /api/projects) are measured with a real session cookie.
 * Credentials and the session token are never printed.
 *
 * Example:
 *   node scripts/ops/perf-probe.mjs --base http://127.0.0.1:8121 --rounds 10
 *   node scripts/ops/perf-probe.mjs --base http://127.0.0.1:8121 \
 *     --public-base https://devflow.codit.top --rounds 5 --json
 *
 * Credentials come from --user/--pass or DEVFLOW_PROBE_USER/PASS, falling back
 * to DEVFLOW_BOOTSTRAP_ADMIN_* / DEVFLOW_AUTH_* (the names deploy.sh already
 * has in its environment).
 */
import process from 'node:process';
import { performance } from 'node:perf_hooks';

const arg = (name, fallback = '') => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : fallback;
};
const hasFlag = (name) => process.argv.includes(name);

const DEFAULT_ENDPOINTS = ['/api/bootstrap', '/api/health', '/api/projects', '/', '/js/app.js'];
const endpoints = arg('--endpoints') ? arg('--endpoints').split(',').map((item) => item.trim()).filter(Boolean) : DEFAULT_ENDPOINTS;
const rounds = Math.max(1, Math.min(100, Number(arg('--rounds', '5')) || 5));
const jsonMode = hasFlag('--json') || arg('--format') === 'json';

const user = arg('--user')
  || process.env.DEVFLOW_PROBE_USER
  || process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER
  || process.env.DEVFLOW_AUTH_USER
  || '';
const pass = arg('--pass')
  || process.env.DEVFLOW_PROBE_PASS
  || process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS
  || process.env.DEVFLOW_AUTH_PASS
  || '';

const targets = [];
const base = arg('--base', 'http://127.0.0.1:8787');
if (base) targets.push({ name: arg('--label', 'local'), base: base.replace(/\/+$/, '') });
const publicBase = arg('--public-base', '');
if (publicBase && publicBase !== 'none') {
  targets.push({ name: 'public', base: publicBase.replace(/\/+$/, '') });
}
if (!targets.length) {
  console.error('perf-probe: no --base or --public-base provided');
  process.exit(2);
}

const round1 = (value) => Math.round(value * 10) / 10;
const percentile = (sorted, p) => {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
};

async function timedFetch(url, init) {
  const started = performance.now();
  const response = await fetch(url, init);
  const ttfb = performance.now() - started;
  const body = await response.arrayBuffer();
  const total = performance.now() - started;
  return { status: response.status, ttfb, total, bytes: body.byteLength, headers: response.headers };
}

async function login(baseUrl) {
  if (!user || !pass) return { cookie: '', note: 'no credentials (authenticated endpoints may be 401)' };
  try {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Referer: `${baseUrl}/`,
      },
      body: JSON.stringify({ username: user, password: pass }),
      redirect: 'manual',
    });
    const body = await response.arrayBuffer();
    if (!response.ok) return { cookie: '', note: `login HTTP ${response.status}` };
    const rawCookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie') || ''];
    const match = rawCookies.join('; ').match(/devflow_session=([^;]+)/);
    if (!match) return { cookie: '', note: 'login ok but no session cookie (mode off?)' };
    return { cookie: `devflow_session=${match[1]}`, note: 'ok' };
  } catch (error) {
    return { cookie: '', note: `login failed: ${(error && error.message) || error}` };
  }
}

function summarize(records, cold) {
  const ttfb = records.map((item) => item.ttfb).sort((a, b) => a - b);
  const total = records.map((item) => item.total).sort((a, b) => a - b);
  const statuses = [...new Set(records.map((item) => item.status))];
  return {
    statuses,
    cold: cold ? { status: cold.status, ttfbMs: round1(cold.ttfb), totalMs: round1(cold.total) } : null,
    ttfbMs: {
      min: round1(ttfb[0] || 0),
      p50: round1(percentile(ttfb, 50)),
      p95: round1(percentile(ttfb, 95)),
      max: round1(ttfb[ttfb.length - 1] || 0),
    },
    totalMs: {
      min: round1(total[0] || 0),
      p50: round1(percentile(total, 50)),
      p95: round1(percentile(total, 95)),
      max: round1(total[total.length - 1] || 0),
    },
  };
}

const report = { at: new Date().toISOString(), rounds, user: user ? 'configured' : 'anonymous', targets: [] };
for (const target of targets) {
  const auth = await login(target.base);
  const result = { name: target.name, base: target.base, login: auth.note, endpoints: {} };
  for (const endpoint of endpoints) {
    const headers = auth.cookie ? { Cookie: auth.cookie } : {};
    let cold = null;
    let records = [];
    try {
      cold = await timedFetch(target.base + endpoint, { headers, redirect: 'manual' });
      for (let index = 0; index < rounds; index++) {
        records.push(await timedFetch(target.base + endpoint, { headers, redirect: 'manual' }));
      }
    } catch (error) {
      result.endpoints[endpoint] = { error: (error && error.message) || String(error) };
      continue;
    }
    result.endpoints[endpoint] = summarize(records, cold);
  }
  report.targets.push(result);
}

if (jsonMode) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

console.log(`[perf] ${report.at} rounds=${rounds} credentials=${report.user}`);
for (const target of report.targets) {
  console.log(`\n[perf] ${target.name} base=${target.base} login=${target.login}`);
  console.log('endpoint            status   cold_total  p50_ttfb  p95_ttfb  p50_total  p95_total');
  for (const endpoint of endpoints) {
    const item = target.endpoints[endpoint];
    if (!item || item.error) {
      console.log(`${endpoint.padEnd(19)} ERROR    ${(item && item.error) || 'unknown'}`);
      continue;
    }
    console.log([
      endpoint.padEnd(19),
      item.statuses.join(',').padEnd(8),
      `${item.cold ? item.cold.totalMs : '-'}ms`.padEnd(11),
      `${item.ttfbMs.p50}ms`.padEnd(9),
      `${item.ttfbMs.p95}ms`.padEnd(9),
      `${item.totalMs.p50}ms`.padEnd(10),
      `${item.totalMs.p95}ms`,
    ].join(' '));
  }
}
