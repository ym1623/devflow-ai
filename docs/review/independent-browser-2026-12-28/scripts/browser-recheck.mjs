#!/usr/bin/env node
/**
 * Independent real-browser UI re-verification for item 39 Phase A.
 *
 * Launches headless Chrome/Edge over CDP (no product code changes), drives the
 * real local UI in users mode and checks at 1440x900 (desktop) and 390x844
 * (mobile):
 *   - login page (default + wrong-password error), real form login;
 *   - dashboard, projects library, project detail (shots + illustrations),
 *     dedicated PPT metrics/quote/matrix projects, create wizard, settings;
 *   - no horizontal overflow (document + visible elements), no console errors,
 *     no page exceptions, no unexpected failed/4xx/5xx requests, no broken
 *     images; mobile touch targets >= 44px, topbar not clipped, crumbs on one
 *     line, h1 no orphan character; primary button sizes;
 *   - the 3 newer PPT template labels (关键数据 / 金句观点 / 四象限矩阵) are
 *     present in /api/bootstrap meta + rendered in the project illustrations
 *     panel for the fixture projects.
 *
 * Writes PNG screenshots and measurements.json under --out.
 *
 *   node docs/review/independent-browser-2026-12-28/scripts/browser-recheck.mjs \
 *     --base http://127.0.0.1:8895 \
 *     --fixture docs/review/independent-browser-2026-12-28/logs/fixture.json \
 *     --user qa_review --pass <local-temp-password> \
 *     --out docs/review/independent-browser-2026-12-28/screenshots
 *
 * Credentials fall back to DEVFLOW_BOOTSTRAP_ADMIN_USER / DEVFLOW_BOOTSTRAP_ADMIN_PASS
 * or DEVFLOW_AUTH_USER / DEVFLOW_AUTH_PASS. Secrets are never printed.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REVIEW_DIR = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || '' : '';
};
const BASE = String(argValue('--base') || process.env.BASE_URL || 'http://127.0.0.1:8895').replace(/\/$/, '');
const OUT = path.resolve(argValue('--out') || path.join(REVIEW_DIR, 'screenshots'));
const FIXTURE_PATH = path.resolve(argValue('--fixture') || path.join(REVIEW_DIR, 'logs', 'fixture.json'));
const MEASURE_OUT = path.resolve(argValue('--measure-out') || path.join(REVIEW_DIR, 'logs', 'browser-measurements.json'));
const USER = argValue('--user') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const PASS = argValue('--pass') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const PROXY = argValue('--proxy') || process.env.BROWSER_PROXY || '';
const WANT_DESKTOP = !args.includes('--mobile-only');
const WANT_MOBILE = !args.includes('--desktop-only');
if (!USER || !PASS) {
  console.error('missing credentials: pass --user/--pass or DEVFLOW_BOOTSTRAP_ADMIN_USER/PASS');
  process.exit(2);
}
const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
const combinedId = fixture.combined?.projectId;
const dedicated = Object.fromEntries((fixture.dedicated || []).map((item) => [item.slug, item]));
if (!combinedId || !dedicated.metrics || !dedicated.quote || !dedicated.matrix) {
  console.error('fixture.json is missing combined/dedicated project ids; run create-fixture.mjs first');
  process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.dirname(MEASURE_OUT), { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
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
  const port = 9350 + Math.floor(Math.random() * 200);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-browser-recheck-'));
  const proxyArgs = PROXY ? [`--proxy-server=${PROXY}`, '--proxy-bypass-list=127.0.0.1;localhost;::1'] : [];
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
  for (let attempt = 0; attempt < 100 && !targets; attempt += 1) {
    await sleep(200);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const list = await response.json();
        if (list.some((item) => item.type === 'page')) targets = list;
      }
    } catch { /* keep polling */ }
  }
  if (!targets) {
    try { child.kill(); } catch { /* ignore */ }
    throw new Error('headless 浏览器 CDP 启动超时');
  }
  const page = targets.find((item) => item.type === 'page');
  return {
    child,
    profile,
    browser,
    port,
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
let currentStep = 'init';
const problems = [];
const addProblem = (kind, message) => {
  problems.push({ step: currentStep, kind, message: String(message || '').slice(0, 300) });
};
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const item = pending.get(message.id);
    pending.delete(message.id);
    message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    addProblem('exception', message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'exception');
  } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    addProblem('console.error', message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '));
  } else if (message.method === 'Network.responseReceived') {
    const response = message.params.response || {};
    const status = Number(response.status);
    const url = response.url || '';
    if (status >= 400) {
      const expectedAuthProbe = /\/api\/auth\/me$/.test(url) && status === 401;
      const expectedLoginError = /\/api\/auth\/login$/.test(url) && status === 401;
      addProblem('http', `${status} ${message.params.type || ''} ${url}${expectedAuthProbe ? ' [expected unauth probe]' : expectedLoginError ? ' [expected login error]' : ''}`);
    }
  } else if (message.method === 'Network.loadingFailed') {
    const failure = message.params;
    if (failure.canceled || failure.errorText === 'net::ERR_ABORTED') return;
    addProblem('network', `${failure.errorText || 'failed'} ${failure.type || ''}`);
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
    }, 90_000);
  });
};
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'eval failed');
  return result.result.value;
};
const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
    screenWidth: width, screenHeight: height,
  });
};
const waitFor = async (expression, timeoutMs = 12_000, interval = 150) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await evaluate(expression)) return true;
    } catch { /* navigation in flight */ }
    await sleep(interval);
  }
  return false;
};
const navigate = async (urlPath, waitMs = 800) => {
  await send('Page.navigate', { url: BASE + urlPath });
  await waitFor(`document.readyState === 'complete' && !document.querySelector('.boot') && (!!document.querySelector('#login-form') || (document.querySelector('#view')?.innerText?.trim().length || 0) > 10)`, 15_000);
  await sleep(waitMs);
};
const waitImages = async () => {
  await evaluate(`(async () => {
    const imgs = [...document.images];
    for (const img of imgs) img.loading = 'eager';
    await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise((resolve) => {
      const done = () => resolve();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      setTimeout(done, 4000);
    })));
    return imgs.length;
  })()`);
};
const shot = async (name, fullPage = false) => {
  const file = path.join(OUT, `${name}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const params = { format: 'png' };
  if (fullPage) {
    const metrics = await send('Page.getLayoutMetrics');
    const size = metrics.cssContentSize || metrics.contentSize;
    params.captureBeyondViewport = true;
    params.clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
  }
  const image = await send('Page.captureScreenshot', params);
  fs.writeFileSync(file, Buffer.from(image.data, 'base64'));
  return path.relative(OUT, file).replace(/\\/g, '/');
};

const MEASURE = `(() => {
  const clientWidth = document.documentElement.clientWidth;
  const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  const visible = (el) => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const labelOf = (el) => (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) };
  };
  const scrollableAncestor = (el) => {
    let node = el.parentElement;
    while (node && node !== document.body) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1) return true;
      node = node.parentElement;
    }
    return false;
  };
  const overflows = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el)) continue;
    if (scrollableAncestor(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > clientWidth + 1 || r.left < -1) {
      overflows.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 70), label: labelOf(el), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) });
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
    interactive.push({ label: labelOf(el), tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 70), w: Math.round(r.width), h: Math.round(r.height), sw: el.scrollWidth, cw: el.clientWidth });
  }
  const smallTargets = interactive.filter((item) => item.h < 44 || item.w < 44);
  const clippedInteractive = interactive.filter((item) => item.sw > item.cw + 2 && item.cls.includes('btn')).slice(0, 12);
  const primaryButtons = [...document.querySelectorAll('.btn--primary')].filter(visible).map((el) => ({ label: labelOf(el), ...rectOf(el) }));
  const h1Lines = [];
  const lineTexts = (el) => {
    const lines = new Map();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let node;
    while ((node = walker.nextNode())) {
      for (let i = 0; i < node.textContent.length; i += 1) {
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
    h1Lines.push({ text: (h1.innerText || '').trim().slice(0, 90), lines, lastLength: lines.length ? [...lines[lines.length - 1]].length : 0, fontSize: getComputedStyle(h1).fontSize });
  }
  const topbar = document.querySelector('.topbar');
  const crumbs = document.querySelector('.topbar__crumbs');
  const actions = document.querySelector('.topbar__actions');
  const topbarInfo = {
    rect: rectOf(topbar),
    crumbs: rectOf(crumbs),
    crumbsText: (crumbs?.innerText || '').replace(/\\s+/g, ' ').trim(),
    crumbsHeight: crumbs ? Math.round(crumbs.getBoundingClientRect().height) : 0,
    actions: rectOf(actions),
    actionsScrollWidth: actions?.scrollWidth || 0,
    actionsClientWidth: actions?.clientWidth || 0,
    actionsChildren: actions ? [...actions.children].map((child) => ({ label: labelOf(child), rect: rectOf(child) })) : [],
    clippedChildren: actions ? [...actions.children].filter((child) => { if (!visible(child)) return false; const r = child.getBoundingClientRect(); return r.right > clientWidth + 1 || r.left < -1; }).map(labelOf) : [],
  };
  const projectActions = [...document.querySelectorAll('.page-actions .btn, .page-actions button')].filter(visible).map((el) => ({ label: labelOf(el), action: el.getAttribute('data-action') || '', rect: rectOf(el) }));
  const images = [...document.images].filter(visible).map((img) => ({ src: img.getAttribute('src') || '', alt: img.alt || '', complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, rendered: rectOf(img) }));
  const brokenImages = images.filter((img) => !img.complete || img.naturalWidth === 0);
  const tabs = [...document.querySelectorAll('[data-tab]')].map((el) => el.textContent.trim());
  const illusCards = [...document.querySelectorAll('.illus-card')].map((card) => ({
    shotId: card.getAttribute('data-illus') || '',
    title: card.querySelector('.illus-card__title')?.innerText?.replace(/\\s+/g, ' ').trim() || '',
    text: (card.innerText || '').replace(/\\s+/g, ' ').trim(),
    img: (() => { const img = card.querySelector('img'); return img ? { src: img.getAttribute('src'), complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight } : null; })(),
    rect: rectOf(card),
  }));
  const bodyText = (document.body.innerText || '').replace(/\\s+/g, ' ').trim();
  const login = {
    hasForm: !!document.querySelector('#login-form'),
    hasUser: !!document.querySelector('#login-user'),
    hasPass: !!document.querySelector('#login-pass'),
    errorText: (document.querySelector('#login-error')?.innerText || '').trim(),
    submitDisabled: document.querySelector('#login-submit')?.disabled ?? null,
    formRect: rectOf(document.querySelector('#login-form')),
  };
  const pageError = /页面加载失败|无法连接本地服务/.test(bodyText);
  const headings = [...document.querySelectorAll('h1, h2')].filter(visible).map((el) => el.innerText.trim()).slice(0, 12);
  return JSON.stringify({
    path: location.pathname,
    clientWidth,
    scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    clientHeight: document.documentElement.clientHeight,
    overflowCount: overflows.length,
    overflows: overflows.slice(0, 10),
    interactiveCount: interactive.length,
    smallTargets: smallTargets.slice(0, 30),
    clippedInteractive,
    primaryButtons,
    h1Lines,
    topbar: topbarInfo,
    projectActions,
    images: { total: images.length, broken: brokenImages.slice(0, 10) },
    tabs,
    illusCards,
    login,
    pageError,
    headings,
    bodyText: bodyText.slice(0, 400),
    shotCount: document.querySelectorAll('[data-edit-text]').length,
    hasLoginForm: login.hasForm,
    hasShell: !!document.querySelector('.topbar__actions'),
  });
})()`;

const results = [];
const measurements = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  browser: { path: browser.browser, port: browser.port, userAgent: '' },
  fixture: { combinedId, dedicated: { metrics: dedicated.metrics.projectId, quote: dedicated.quote.projectId, matrix: dedicated.matrix.projectId } },
  expectedLabels: ['关键数据', '金句观点', '四象限矩阵'],
  viewports: {},
  api: {},
  checks: results,
};

const isExpectedProblem = (p) => p.message.includes('[expected unauth probe]') || p.message.includes('[expected login error]');
const stepProblemsFor = (step) => problems.filter((p) => p.step === step && !isExpectedProblem(p));

const record = (viewport, page, name, ok, detail = '') => {
  results.push({ viewport, page, name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${viewport} ${page}] ${name}${detail ? ' — ' + detail : ''}`);
};

const buildSummary = (viewport, label, data, expected) => {
  const issues = {
    overflow: data.scrollWidth <= data.clientWidth,
    elementOverflow: data.overflows.length === 0,
    pageError: !data.pageError,
    brokenImages: data.images.broken.length === 0,
    topbarClipped: viewport === 'mobile' ? data.topbar.clippedChildren.length === 0 : true,
    crumbsOneLine: viewport === 'mobile' ? (!data.topbar.crumbs || data.topbar.crumbsHeight <= 36) : true,
    touchTargets: viewport === 'mobile' ? data.smallTargets.length === 0 : true,
    primarySize: data.primaryButtons.every((b) => b.h >= (viewport === 'mobile' ? 44 : 40)),
    h1NoOrphan: data.h1Lines.every((item) => !(item.lines.length > 1 && item.lastLength <= 1)),
    buttonsNotClipped: data.clippedInteractive.length === 0,
    stepProblems: stepProblemsFor(`${viewport}:${label}`).length === 0,
  };
  record(viewport, label, 'no horizontal overflow', issues.overflow, `scrollWidth=${data.scrollWidth} clientWidth=${data.clientWidth}`);
  record(viewport, label, 'no visible element overflow', issues.elementOverflow, data.overflows.length ? JSON.stringify(data.overflows.slice(0, 3)) : 'clean');
  record(viewport, label, 'page rendered without error view', issues.pageError, data.headings.slice(0, 3).join(' | '));
  if (data.images.total > 0 || expected.images) {
    record(viewport, label, 'visible images loaded', issues.brokenImages, `${data.images.total} imgs, broken=${data.images.broken.length}`);
  }
  record(viewport, label, 'no console errors/exceptions/failed requests', issues.stepProblems,
    stepProblemsFor(`${viewport}:${label}`).slice(0, 3).map((p) => `${p.kind}:${p.message}`).join(' || ') || 'clean');
  if (viewport === 'mobile') {
    record('mobile', label, 'topbar actions not clipped', issues.topbarClipped, `children=${data.topbar.actionsChildren.map((c) => `${c.label}:${c.rect?.w}x${c.rect?.h}`).join(',')}`);
    record('mobile', label, 'crumbs stay on one line', issues.crumbsOneLine, `h=${data.topbar.crumbsHeight} text="${data.topbar.crumbsText}"`);
    record('mobile', label, 'touch targets >= 44px', issues.touchTargets,
      data.smallTargets.length ? JSON.stringify(data.smallTargets.slice(0, 8)) : `${data.interactiveCount} targets ok`);
  }
  record(viewport, label, 'primary buttons meet min height', issues.primarySize,
    data.primaryButtons.map((b) => `${b.label}:${b.w}x${b.h}`).join(', ') || 'no visible primary buttons');
  record(viewport, label, 'no clipped button labels', issues.buttonsNotClipped, data.clippedInteractive.length ? JSON.stringify(data.clippedInteractive.slice(0, 3)) : 'clean');
  if (data.h1Lines.length) {
    record(viewport, label, 'h1 has no orphan character', issues.h1NoOrphan, data.h1Lines.map((item) => `"${item.text}" lines=${JSON.stringify(item.lines)} font=${item.fontSize}`).join(' | '));
  }
  return issues;
};

const storePage = (viewport, label, data, okFlags = {}) => {
  measurements.viewports[viewport] = measurements.viewports[viewport] || {};
  measurements.viewports[viewport][label] = { ...data, okFlags };
};

async function loginWithForm({ expectError = false } = {}) {
  const hasForm = await evaluate(`!!document.querySelector('#login-form')`);
  if (!hasForm) throw new Error('login form not found');
  await evaluate(`(() => {
    const user = document.querySelector('#login-user');
    const pass = document.querySelector('#login-pass');
    user.value = ${JSON.stringify(USER)};
    pass.value = ${JSON.stringify(expectError ? 'wrong-password-000' : PASS)};
    user.dispatchEvent(new Event('input', { bubbles: true }));
    pass.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#login-form').requestSubmit();
    return true;
  })()`);
  if (expectError) {
    const got = await waitFor(`(document.querySelector('#login-error')?.innerText || '').trim().length > 0 && document.querySelector('#login-submit')?.disabled === false`, 10_000);
    if (!got) throw new Error('login error state did not appear');
    return;
  }
  const ok = await waitFor(`!document.querySelector('#login-form') && !document.querySelector('.boot') && !!document.querySelector('.topbar__actions')`, 15_000);
  if (!ok) throw new Error('browser login timed out');
  await sleep(600);
}

async function expectLoginPage() {
  const ok = await waitFor(`!!document.querySelector('#login-form')`, 10_000);
  if (!ok) throw new Error('login form did not render');
  await sleep(500);
}

async function runViewport(viewport, width, height, mobile) {
  await setViewport(width, height, mobile);
  const dir = viewport;
  const pageData = {};

  // --- login (unauthenticated) ---
  currentStep = `${viewport}:login`;
  await send('Network.clearBrowserCookies');
  await navigate('/', 700);
  await expectLoginPage();
  let data = JSON.parse(await evaluate(MEASURE));
  data.screenshot = await shot(`${dir}/01-login`);
  record(viewport, 'login', 'login form rendered with username/password/submit', data.login.hasForm && data.login.hasUser && data.login.hasPass, JSON.stringify({ form: data.login.formRect, submitDisabled: data.login.submitDisabled }));
  let flags = buildSummary(viewport, 'login', data, {});
  storePage(viewport, 'login', data, flags);

  // --- login error state (wrong password) ---
  currentStep = `${viewport}:login-error`;
  await loginWithForm({ expectError: true });
  data = JSON.parse(await evaluate(MEASURE));
  data.screenshot = await shot(`${dir}/01b-login-error`);
  record(viewport, 'login-error', 'wrong password shows inline error and re-enables submit', data.login.errorText.length > 0 && data.login.submitDisabled === false, `error="${data.login.errorText}"`);
  flags = buildSummary(viewport, 'login-error', data, {});
  storePage(viewport, 'login-error', data, flags);

  // --- real login ---
  currentStep = `${viewport}:login-submit`;
  await loginWithForm();
  await waitFor(`document.readyState === 'complete' && !document.querySelector('.boot') && !!document.querySelector('.topbar__actions') && (document.querySelector('#view')?.innerText?.trim().length || 0) > 10`, 15_000);
  await sleep(800);

  // API label evidence via the logged-in browser session
  if (!measurements.api.bootstrap) {
    const apiData = await evaluate(`(async () => {
      const boot = await (await fetch('/api/bootstrap')).json();
      const illus = await (await fetch('/api/illustrations')).json();
      return JSON.stringify({
        metaPptTemplates: boot?.meta?.pptTemplates || [],
        storyboardTemplates: boot?.health?.storyboard?.templates || [],
        illustrationsTemplates: illus?.templates || [],
        illustrationsTemplatesChinese: (illus?.templates || []).map((item) => item.name),
      });
    })()`);
    const parsed = JSON.parse(apiData);
    measurements.api = parsed;
    const names = parsed.metaPptTemplates.map((item) => item.name);
    record('all', 'api', 'meta.pptTemplates exposes 5 templates incl. 3 new labels',
      names.length === 5 && ['关键数据', '金句观点', '四象限矩阵'].every((label) => names.includes(label)),
      JSON.stringify(names));
    record('all', 'api', '/api/illustrations exposes 5 templates incl. 3 new labels',
      parsed.illustrationsTemplates.length === 5 && ['关键数据', '金句观点', '四象限矩阵'].every((label) => parsed.illustrationsTemplatesChinese.includes(label)),
      JSON.stringify(parsed.illustrationsTemplates.map((item) => item.id)));
  }

  // --- dashboard ---
  currentStep = `${viewport}:dashboard`;
  await navigate('/', 900);
  await waitImages();
  data = JSON.parse(await evaluate(MEASURE));
  data.screenshot = await shot(`${dir}/02-dashboard`);
  record(viewport, 'dashboard', 'dashboard greeting rendered', /今天，想说什么|工作台/.test(data.bodyText), data.headings.slice(0, 2).join(' | '));
  flags = buildSummary(viewport, 'dashboard', data, {});
  storePage(viewport, 'dashboard', data, flags);

  // --- projects library ---
  currentStep = `${viewport}:projects`;
  await navigate('/projects', 900);
  await waitImages();
  data = JSON.parse(await evaluate(MEASURE));
  data.screenshot = await shot(`${dir}/03-projects`);
  const projectCards = await evaluate(`document.querySelectorAll('a[href^="/projects/"]').length`);
  record(viewport, 'projects', 'project cards listed', projectCards >= 4, `${projectCards} project links`);
  flags = buildSummary(viewport, 'projects', data, {});
  storePage(viewport, 'projects', data, flags);

  // --- combined project: shots tab ---
  currentStep = `${viewport}:project-combined-shots`;
  await navigate(`/projects/${combinedId}`, 1200);
  await waitImages();
  data = JSON.parse(await evaluate(MEASURE));
  data.screenshot = await shot(`${dir}/04-project-combined-shots`);
  record(viewport, 'project-combined-shots', 'shot editor rendered with tabs', data.shotCount >= 5 && data.tabs.length >= 6,
    `${data.shotCount} text inputs; tabs=${data.tabs.join(',')}`);
  flags = buildSummary(viewport, 'project-combined-shots', data, { images: true });
  storePage(viewport, 'project-combined-shots', data, flags);

  // --- combined project: illustrations tab ---
  currentStep = `${viewport}:project-combined-illustrations`;
  await evaluate(`(() => { const tab = document.querySelector('[data-tab="illus"]'); tab?.click(); return true; })()`);
  await waitFor(`!!document.querySelector('.illus-grid') && document.querySelectorAll('.illus-card').length >= 1`, 10_000);
  await waitImages();
  await sleep(500);
  data = JSON.parse(await evaluate(MEASURE));
  data.screenshot = await shot(`${dir}/05-project-combined-illustrations`, true);
  const combinedCardText = data.illusCards.map((c) => c.text).join(' || ');
  record(viewport, 'project-combined-illustrations', 'combined project shows 5 illustration cards', data.illusCards.length === 5, `${data.illusCards.length} cards`);
  record(viewport, 'project-combined-illustrations', 'PPT kind labels rendered for selected templates (流程步骤/金句观点)',
    combinedCardText.includes('流程步骤') && combinedCardText.includes('金句观点'),
    data.illusCards.map((c) => c.title).join(' || '));
  flags = buildSummary(viewport, 'project-combined-illustrations', data, { images: true });
  storePage(viewport, 'project-combined-illustrations', data, flags);

  // --- dedicated projects for the 3 newer template labels ---
  for (const [slug, spec] of Object.entries({ metrics: dedicated.metrics, quote: dedicated.quote, matrix: dedicated.matrix })) {
    const label = `project-${slug}-illustrations`;
    currentStep = `${viewport}:${label}`;
    await navigate(`/projects/${spec.projectId}`, 1000);
    await waitImages();
    await evaluate(`(() => { const tab = document.querySelector('[data-tab="illus"]'); tab?.click(); return true; })()`);
    await waitFor(`!!document.querySelector('.illus-grid') && document.querySelectorAll('.illus-card').length >= 1`, 10_000);
    await waitImages();
    await sleep(500);
    data = JSON.parse(await evaluate(MEASURE));
    data.screenshot = await shot(`${dir}/06-project-${slug}-illustrations`, true);
    const card = data.illusCards[0];
    const cardText = data.illusCards.map((c) => c.text).join(' || ');
    record(viewport, label, `new template label "${spec.expectedLabel}" rendered in illustration card`,
      Boolean(card) && cardText.includes(spec.expectedLabel) && data.illusCards.length === 1,
      card ? card.title : 'no card');
    record(viewport, label, 'illustration preview image loaded',
      data.illusCards.every((c) => c.img && c.img.complete && c.img.naturalWidth > 0),
      data.illusCards.map((c) => `${c.img?.naturalWidth}x${c.img?.naturalHeight}`).join(','));
    flags = buildSummary(viewport, label, data, { images: true });
    storePage(viewport, label, data, flags);
  }

  // --- create wizard ---
  currentStep = `${viewport}:create`;
  await navigate('/create', 1400);
  await waitImages();
  data = JSON.parse(await evaluate(MEASURE));
  data.screenshot = await shot(`${dir}/07-create`);
  const createInputs = await evaluate(`document.querySelectorAll('input, textarea, select').length`);
  record(viewport, 'create', 'create wizard form rendered', createInputs > 0, `${createInputs} controls`);
  flags = buildSummary(viewport, 'create', data, {});
  storePage(viewport, 'create', data, flags);

  // --- settings ---
  currentStep = `${viewport}:settings`;
  await navigate('/settings', 1200);
  await waitImages();
  data = JSON.parse(await evaluate(MEASURE));
  data.screenshot = await shot(`${dir}/08-settings`);
  const settingsControls = await evaluate(`JSON.stringify({
    lip: !!document.querySelector('#set-lip-sync'),
    motion: !!document.querySelector('#set-motion'),
    style: !!document.querySelector('#set-motion-style'),
    ppt: !!document.querySelector('#set-ppt-storyboard'),
    labels: ['关键数据','金句观点','四象限矩阵'].filter((label) => (document.body.innerText || '').includes(label)),
    hasStoryboardTemplates: ['ppt-steps','ppt-compare-cards','ppt-metrics','ppt-quote','ppt-matrix'].every((id) => (document.body.innerText || '').includes(id)),
  })`);
  const sc = JSON.parse(settingsControls);
  record(viewport, 'settings', 'enhancement controls rendered', sc.lip && sc.motion && sc.style && sc.ppt, JSON.stringify(sc));
  record(viewport, 'settings', 'PPT storyboard template ids shown in health card', sc.hasStoryboardTemplates, sc.labels.join(' / '));
  flags = buildSummary(viewport, 'settings', data, {});
  storePage(viewport, 'settings', data, flags);
}

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Log.enable');
  const ua = await evaluate('navigator.userAgent');
  measurements.browser.userAgent = ua;
  console.log(`browser: ${browser.browser}`);
  console.log(`user-agent: ${ua}`);
  console.log(`base: ${BASE} fixture combined=${combinedId} dedicated=${dedicated.metrics.projectId}/${dedicated.quote.projectId}/${dedicated.matrix.projectId}`);

  if (WANT_DESKTOP) await runViewport('desktop', 1440, 900, false);
  if (WANT_MOBILE) await runViewport('mobile', 390, 844, true);

  const unexpectedProblems = problems.filter((p) => !isExpectedProblem(p));
  record('all', 'console', 'no unexpected console/network problems across run', unexpectedProblems.length === 0,
    unexpectedProblems.slice(0, 5).map((p) => `${p.step}:${p.kind}:${p.message}`).join(' || ') || `0 problems (raw events: ${problems.length})`);

  const failed = results.filter((item) => !item.ok);
  measurements.problems = problems;
  measurements.summary = { total: results.length, passed: results.length - failed.length, failed: failed.length };
  fs.writeFileSync(MEASURE_OUT, JSON.stringify(measurements, null, 2) + '\n', 'utf8');
  console.log(`\n${results.length - failed.length}/${results.length} checks passed — measurements: ${MEASURE_OUT}`);
  console.log(`screenshots: ${OUT}`);
  if (failed.length) console.log('failed checks:\n' + failed.map((f) => ` - [${f.viewport} ${f.page}] ${f.name}: ${f.detail}`).join('\n'));
  await browser.close();
  socket.close();
  process.exit(failed.length ? 1 : 0);
} catch (error) {
  console.error(`[browser-recheck] ${error.message}\n${error.stack || ''}`);
  measurements.problems = problems;
  measurements.summary = { error: error.message, total: results.length, passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
  try { fs.writeFileSync(MEASURE_OUT, JSON.stringify(measurements, null, 2) + '\n', 'utf8'); } catch { /* ignore */ }
  try { await browser.close(); } catch { /* ignore */ }
  try { socket.close(); } catch { /* ignore */ }
  process.exit(1);
}
