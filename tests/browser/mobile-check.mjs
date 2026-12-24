#!/usr/bin/env node
/**
 * Reusable responsive / touch-target check (T-60 P1-3).
 *
 * Drives a real headless Chrome/Edge over CDP, logs in when the server runs in
 * users mode, and verifies at 390x844 (and 1440x900 for desktop regression):
 *   - document scrollWidth <= clientWidth (no horizontal page scroll);
 *   - mobile topbar actions wrap without clipping and crumbs stay on one line;
 *   - primary buttons / segmented chips / tabs / nav items have >=44px targets;
 *   - project page action row (publish/copy/delete/render) is fully visible;
 *   - no h1 leaves a single orphan character on its last line.
 * Screenshots and measurements.json are written to --out (or BROWSER_SHOT_DIR).
 *
 * Usage:
 *   node tests/browser/mobile-check.mjs [baseUrl] [--out dir] [--project prj_x]
 *     [--user admin --pass secret] [--desktop] [--mobile-only]
 * Credentials fall back to DEVFLOW_BOOTSTRAP_ADMIN_USER / DEVFLOW_BOOTSTRAP_ADMIN_PASS
 * or DEVFLOW_AUTH_USER / DEVFLOW_AUTH_PASS. No secrets are printed.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const argValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] || '' : '';
};
if (args[0] && !args[0].startsWith('--')) args.splice(0, 1);
const baseArg = (process.argv[2] && !process.argv[2].startsWith('--') && !args.includes(process.argv[2]))
  ? process.argv[2]
  : '';
const BASE = String(baseArg || argValue('--base') || process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = path.resolve(argValue('--out') || process.env.BROWSER_SHOT_DIR || path.join(root, 'data', 'tmp', 'mobile-check'));
const USER = argValue('--user') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const PASS = argValue('--pass') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const projectArg = argValue('--project') || process.env.CHECK_PROJECT_ID || '';
const PROXY = argValue('--proxy') || process.env.BROWSER_PROXY || process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';
const wantDesktop = !args.includes('--mobile-only');
const wantMobile = !args.includes('--desktop-only');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || '';
}

async function launchBrowser() {
  const browser = findBrowser();
  if (!browser) throw new Error('未找到 Chrome/Edge 可执行文件，可用 BROWSER_PATH 指定');
  const port = 9300 + Math.floor(Math.random() * 500);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-mobile-check-'));
  const proxyArgs = PROXY
    ? [`--proxy-server=${PROXY}`, '--proxy-bypass-list=127.0.0.1;localhost;::1']
    : [];
  const child = spawn(browser, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,900',
    ...proxyArgs,
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let targets = null;
  for (let attempt = 0; attempt < 80 && !targets; attempt++) {
    await sleep(250);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const list = await response.json();
        if (list.some((item) => item.type === 'page')) targets = list;
      }
    } catch {
      /* keep polling */
    }
  }
  if (!targets) {
    child.kill();
    throw new Error('headless 浏览器 CDP 启动超时');
  }
  const page = targets.find((item) => item.type === 'page');
  return {
    child,
    profile,
    page,
    async close() {
      try { child.kill(); } catch { /* ignore */ }
      await sleep(300);
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
    },
  };
}

const browser = await launchBrowser();
const socket = new WebSocket(browser.page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});

let seq = 0;
const pending = new Map();
const consoleErrors = [];
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const item = pending.get(message.id);
    pending.delete(message.id);
    message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    consoleErrors.push((message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || '').slice(0, 200));
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ').slice(0, 200));
  }
};
const send = (method, params = {}) => {
  const id = ++seq;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }
    }, 60_000);
  });
};
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'eval failed');
  return result.result.value;
};
const navigate = async (urlPath, waitMs = 900) => {
  await send('Page.navigate', { url: BASE + urlPath });
  for (let attempt = 0; attempt < 80; attempt++) {
    await sleep(150);
    try {
      const ready = await evaluate(`document.readyState === 'complete' && !document.querySelector('.boot')`);
      if (ready) break;
    } catch { /* navigation in flight */ }
  }
  await sleep(waitMs);
};
const shot = async (name) => {
  const image = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(image.data, 'base64'));
};

const results = [];
const measurements = { base: BASE, generatedAt: new Date().toISOString(), checks: results, desktop: {}, mobile: {} };
const record = (viewport, page, name, ok, detail = '') => {
  results.push({ viewport, page, name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${viewport} ${page}] ${name}${detail ? ' — ' + detail : ''}`);
};

const measureScript = `(() => {
  const clientWidth = document.documentElement.clientWidth;
  const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  const visible = (el) => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const labelOf = (el) => (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim().slice(0, 24);
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) };
  };
  const overflows = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > clientWidth + 1 || r.left < -1) {
      if (el.closest('.tabs') && el.closest('.tabs').scrollWidth > el.closest('.tabs').clientWidth) continue;
      overflows.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 60), label: labelOf(el), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) });
    }
  }
  overflows.sort((a, b) => (b.right - clientWidth) - (a.right - clientWidth));
  const interactive = [];
  const selector = 'button, a.btn, .btn, .segmented button, .chip:not(.chip--static), .tab, .link-btn, .nav__item';
  const seen = new Set();
  for (const el of document.querySelectorAll(selector)) {
    if (seen.has(el) || !visible(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > document.documentElement.scrollHeight) continue;
    interactive.push({ label: labelOf(el), tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 60), w: Math.round(r.width), h: Math.round(r.height), sw: el.scrollWidth, cw: el.clientWidth });
  }
  const smallTargets = interactive.filter((item) => item.h < 44 || item.w < 44);
  const h1Lines = [];
  const lineTexts = (el) => {
    const lines = new Map();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let node;
    while ((node = walker.nextNode())) {
      for (let i = 0; i < node.textContent.length; i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        const top = Math.round(r.top);
        let key = [...lines.keys()].find((k) => Math.abs(k - top) < 4);
        if (key === undefined) key = top;
        lines.set(key, (lines.get(key) || '') + node.textContent[i]);
      }
    }
    return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, text]) => text.replace(/\\s+/g, ' ').trim()).filter(Boolean);
  };
  for (const h1 of document.querySelectorAll('h1')) {
    if (!visible(h1)) continue;
    const lines = lineTexts(h1);
    h1Lines.push({ text: (h1.innerText || '').trim().slice(0, 80), lines, lastLength: lines.length ? [...lines[lines.length - 1]].length : 0, fontSize: getComputedStyle(h1).fontSize });
  }
  const topbar = document.querySelector('.topbar');
  const crumbs = document.querySelector('.topbar__crumbs');
  const actions = document.querySelector('.topbar__actions');
  const topbarInfo = {
    rect: rectOf(topbar),
    crumbs: rectOf(crumbs),
    crumbsText: (crumbs?.innerText || '').replace(/\\s+/g, ' ').trim(),
    crumbsWhiteSpace: crumbs ? getComputedStyle(crumbs).whiteSpace : '',
    crumbsOverflow: crumbs ? getComputedStyle(crumbs).overflow : '',
    actions: rectOf(actions),
    actionsScrollWidth: actions?.scrollWidth || 0,
    actionsClientWidth: actions?.clientWidth || 0,
    actionsChildren: actions ? [...actions.children].map((child) => ({ label: labelOf(child), rect: rectOf(child) })) : [],
    clippedChildren: actions ? [...actions.children].filter((child) => { if (!visible(child)) return false; const r = child.getBoundingClientRect(); return r.right > clientWidth + 1 || r.left < -1; }).map(labelOf) : [],
  };
  const projectActions = [...document.querySelectorAll('.page-actions .btn, .page-actions button')].filter(visible).map((el) => ({ label: labelOf(el), action: el.getAttribute('data-action') || '', rect: rectOf(el) }));
  return JSON.stringify({
    path: location.pathname,
    clientWidth,
    scrollWidth,
    overflowCount: overflows.length,
    overflows: overflows.slice(0, 8),
    smallTargets: smallTargets.slice(0, 20),
    interactiveCount: interactive.length,
    h1Lines,
    topbar: topbarInfo,
    projectActions,
    bodyText: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 120),
  });
})()`;

async function loginIfNeeded() {
  await navigate('/', 400);
  const hasLogin = await evaluate(`!!document.querySelector('#login-form')`);
  if (!hasLogin) return;
  if (!USER || !PASS) throw new Error('站点需要登录：请通过 --user/--pass 或 DEVFLOW_BOOTSTRAP_ADMIN_USER/PASS 提供管理员凭据');
  await evaluate(`(() => {
    const user = document.querySelector('#login-user');
    const pass = document.querySelector('#login-pass');
    user.value = ${JSON.stringify(USER)};
    pass.value = ${JSON.stringify(PASS)};
    user.dispatchEvent(new Event('input', { bubbles: true }));
    pass.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#login-form').requestSubmit();
    return true;
  })()`);
  for (let attempt = 0; attempt < 120; attempt++) {
    await sleep(250);
    try {
      const done = await evaluate(`!document.querySelector('#login-form') && !document.querySelector('.boot') && !!document.querySelector('.topbar__actions')`);
      if (done) return;
    } catch { /* reload in flight */ }
  }
  throw new Error('浏览器登录超时');
}

async function resolveProjectId() {
  if (projectArg) return projectArg;
  try {
    const response = await fetch(`${BASE}/api/projects`, { headers: { Accept: 'application/json' } });
    if (response.ok) {
      const data = await response.json();
      const items = data.items || [];
      const target = items.find((item) => item.id === 'prj_8e21ee91bc')
        || items.find((item) => item.status === 'done' && item.media?.videoUrl)
        || items.find((item) => item.media?.illustrations?.length)
        || items[0];
      if (target) return target.id;
    }
  } catch { /* fall back to browser-side fetch */ }
  const viaBrowser = await evaluate(`(async () => {
    try {
      const res = await fetch('/api/projects');
      if (!res.ok) return '';
      const data = await res.json();
      const items = data.items || [];
      const target = items.find((item) => item.status === 'done' && item.media?.videoUrl) || items[0];
      return target?.id || '';
    } catch { return ''; }
  })()`);
  return viaBrowser || '';
}

async function setViewport(width, height, mobile) {
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
    screenWidth: width, screenHeight: height,
  });
}

const loginState = { done: false };
async function ensureLogin() {
  if (loginState.done) return;
  await loginIfNeeded();
  loginState.done = true;
}

const projectId = projectArg || await (async () => {
  // The project id is resolved after login in users mode; resolve lazily below.
  return '';
})();

let resolvedProjectId = projectId;
async function runViewport(label, width, height, mobile) {
  await setViewport(width, height, mobile);
  await ensureLogin();
  if (!resolvedProjectId) resolvedProjectId = await resolveProjectId();
  const projectPath = resolvedProjectId ? `/projects/${resolvedProjectId}` : '';
  const pages = ['/', '/create', '/projects', ...(projectPath ? [projectPath] : []), '/settings', '/jobs', '/publish', '/library', '/users'];
  const store = measurements[label];
  let pageIndex = 0;
  for (const urlPath of pages) {
    pageIndex += 1;
    await navigate(urlPath, 900);
    // Re-login if a session expired or the page landed on login.
    if (await evaluate(`!!document.querySelector('#login-form')`)) {
      if (USER && PASS) {
        await loginIfNeeded();
        await navigate(urlPath, 900);
      }
    }
    const data = JSON.parse(await evaluate(measureScript));
    const slug = urlPath === '/' ? 'dashboard' : urlPath === '/create' ? 'create' : urlPath === '/projects' ? 'projects'
      : urlPath.startsWith('/projects/') ? 'project' : urlPath.slice(1);
    const shotName = `${String(pageIndex).padStart(2, '0')}-${slug}-${width}`;
    if (label === 'mobile' || ['/', '/create', '/projects', projectPath].includes(urlPath)) {
      await shot(shotName);
    }
    data.screenshot = `${shotName}.png`;
    store[urlPath] = data;
    record(label, urlPath, 'no horizontal overflow', data.scrollWidth <= data.clientWidth,
      `scrollWidth=${data.scrollWidth} clientWidth=${data.clientWidth}${data.overflows.length ? ' overflows=' + JSON.stringify(data.overflows.slice(0, 3)) : ''}`);
    if (label === 'mobile') {
      record(label, urlPath, 'topbar actions not clipped', data.topbar.clippedChildren.length === 0,
        `children=${data.topbar.actionsChildren.map((item) => `${item.label}:${item.rect?.w}x${item.rect?.h}`).join(',')}`);
      record(label, urlPath, 'crumbs stay on one line', !data.topbar.crumbs || data.topbar.crumbs.h <= 36,
        `crumbs=${data.topbar.crumbs?.w}x${data.topbar.crumbs?.h} text="${data.topbar.crumbsText}"`);
      record(label, urlPath, 'touch targets >= 44px', data.smallTargets.length === 0,
        data.smallTargets.length ? JSON.stringify(data.smallTargets.slice(0, 6)) : `${data.interactiveCount} targets ok`);
      if (data.h1Lines.length) {
        const badH1 = data.h1Lines.filter((item) => item.lines.length > 1 && item.lastLength <= 1);
        record(label, urlPath, 'h1 has no orphan character', badH1.length === 0,
          data.h1Lines.map((item) => `"${item.text}" lines=${JSON.stringify(item.lines)} font=${item.fontSize}`).join(' | '));
      }
      if (urlPath.startsWith('/projects/')) {
        const actions = data.projectActions;
        const labels = actions.map((item) => item.label || item.action);
        const clipped = actions.filter((item) => !item.rect || item.rect.x < 0 || item.rect.right > data.clientWidth + 1);
        record(label, urlPath, 'project action row complete and visible', actions.length >= 4 && clipped.length === 0,
          labels.join(',') + (clipped.length ? ` clipped=${JSON.stringify(clipped)}` : ''));
      }
    } else if (urlPath.startsWith('/projects/')) {
      const actions = data.projectActions;
      const clipped = actions.filter((item) => !item.rect || item.rect.x < 0 || item.rect.right > data.clientWidth + 1);
      record(label, urlPath, 'project action row complete and visible', actions.length >= 4 && clipped.length === 0, actions.map((item) => item.label).join(','));
    }
  }
}

try {
  await send('Runtime.enable');
  await send('Page.enable');
  if (wantMobile) await runViewport('mobile', 390, 844, true);
  if (wantDesktop) await runViewport('desktop', 1440, 900, false);
  record('all', 'console', 'no frontend runtime errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  const failed = results.filter((item) => !item.ok);
  measurements.summary = { total: results.length, failed: failed.length, passed: results.length - failed.length };
  measurements.projectId = resolvedProjectId;
  fs.writeFileSync(path.join(OUT, 'measurements.json'), JSON.stringify(measurements, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed — screenshots + measurements.json in ${OUT}`);
  await browser.close();
  socket.close();
  process.exit(failed.length ? 1 : 0);
} catch (error) {
  console.error(`[mobile-check] ${error.message}`);
  measurements.summary = { error: error.message };
  try { fs.writeFileSync(path.join(OUT, 'measurements.json'), JSON.stringify(measurements, null, 2)); } catch { /* ignore */ }
  await browser.close();
  socket.close();
  process.exit(1);
}
