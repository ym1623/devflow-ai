#!/usr/bin/env node
/**
 * T-67 targeted real-browser probe (read-only against product code).
 *
 * Complements browser-recheck.mjs / mobile-check.mjs with measurements that
 * directly cover the three v3.2 UI P2 fixes:
 *   P2-1 mobile 390x844 illustration cards: single column, title <= 2 lines,
 *        kind/time labels no longer squeezed or overlapping.
 *   P2-2 desktop 1440x900 primary buttons (incl. compact .btn--primary.btn--sm):
 *        height >= 40px.
 *   P2-3 mobile 390x844 create wizard: phone preview rendered first and fully
 *        visible in the first screen while the step-1 form starts in the first
 *        screen and remains fillable/submittable.
 *
 * Writes measurements JSON + 3 focused PNG screenshots under --out-dir.
 * Credentials come from --user/--pass or DEVFLOW_BOOTSTRAP_ADMIN_USER/PASS.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || '' : '';
};
const BASE = String(argValue('--base') || 'http://127.0.0.1:8897').replace(/\/$/, '');
const OUT_DIR = path.resolve(argValue('--out-dir') || 'docs/review/v32-ui-2026-12-29/probe');
const FIXTURE_PATH = path.resolve(argValue('--fixture') || 'docs/review/v32-ui-2026-12-29/logs/fixture.json');
const USER = argValue('--user') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const PASS = argValue('--pass') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
if (!USER || !PASS) {
  console.error('missing credentials: pass --user/--pass or DEVFLOW_BOOTSTRAP_ADMIN_USER/PASS');
  process.exit(2);
}
const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
const combinedId = fixture.combined.projectId;
const dedicated = Object.fromEntries(fixture.dedicated.map((item) => [item.slug, item.projectId]));
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const browserPath = [
  process.env.BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((candidate) => fs.existsSync(candidate));
if (!browserPath) throw new Error('no Chrome/Edge found');
const port = 9370 + Math.floor(Math.random() * 80);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-v32-probe-'));
const child = spawn(browserPath, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore', windowsHide: true });
let page = null;
for (let i = 0; i < 100 && !page; i += 1) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    page = list.find((item) => item.type === 'page');
  } catch { /* wait */ }
}
if (!page) throw new Error('CDP timeout');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let seq = 0;
const pending = new Map();
const problems = [];
socket.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const item = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? item.reject(new Error(msg.error.message)) : item.resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    problems.push(`exception: ${msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || ''}`.slice(0, 200));
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    problems.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`.slice(0, 200));
  }
};
const send = (method, params = {}) => {
  const id = ++seq;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout ${method}`)); }
    }, 60_000);
  });
};
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'eval failed');
  return result.result.value;
};
const waitFor = async (expression, timeout = 12_000, interval = 150) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await evaluate(expression)) return true; } catch { /* nav */ }
    await sleep(interval);
  }
  return false;
};
const viewport = (width, height, mobile) => send('Emulation.setDeviceMetricsOverride', {
  width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height,
});
const navigate = async (urlPath, waitMs = 900) => {
  await send('Page.navigate', { url: BASE + urlPath });
  await waitFor(`document.readyState === 'complete' && !document.querySelector('.boot')`, 15_000);
  await sleep(waitMs);
};
const waitImages = async () => {
  await evaluate(`(async () => {
    const imgs = [...document.images];
    for (const img of imgs) img.loading = 'eager';
    await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 4000);
    })));
    return imgs.length;
  })()`);
};
const shot = async (name, fullPage = false) => {
  const params = { format: 'png' };
  if (fullPage) {
    const metrics = await send('Page.getLayoutMetrics');
    const size = metrics.cssContentSize || metrics.contentSize;
    params.captureBeyondViewport = true;
    params.clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
  }
  const image = await send('Page.captureScreenshot', params);
  const file = path.join(OUT_DIR, `${name}.png`);
  fs.writeFileSync(file, Buffer.from(image.data, 'base64'));
  return file;
};

const HELPERS = `
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) };
  };
  const visible = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const labelOf = (el) => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
  const lineCount = (el) => {
    if (!el) return 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const tops = [];
    let node;
    while ((node = walker.nextNode())) {
      for (let i = 0; i < node.textContent.length; i += 1) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        const top = Math.round(r.top);
        const key = tops.find((k) => Math.abs(k - top) < 4);
        if (key === undefined) tops.push(top);
      }
    }
    return tops.length;
  };
  const overlap = (a, b) => {
    if (!a || !b) return false;
    return !(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y);
  };
  const textInfo = (el) => el ? {
    text: (el.innerText || '').replace(/\\s+/g, ' ').trim(),
    lines: lineCount(el),
    fontSize: getComputedStyle(el).fontSize,
    ...rectOf(el),
  } : null;
`;

const measurePrimaryAndLayout = `(() => {
  ${HELPERS}
  const primary = [...document.querySelectorAll('.btn--primary')].filter(visible).map((el) => ({
    label: labelOf(el), cls: el.className, ...rectOf(el),
  }));
  const layout = document.querySelector('.wizard__layout');
  const preview = document.querySelector('.wizard__preview');
  const step = document.querySelector('#wizard-step');
  const phone = document.querySelector('.phone');
  const meta = document.querySelector('.preview-meta');
  const topic = document.querySelector('#topic-input');
  return JSON.stringify({
    path: location.pathname,
    viewport: { w: innerWidth, h: innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    primary,
    primaryMinHeight: primary.length ? Math.min(...primary.map((b) => b.h)) : null,
    wizard: layout ? {
      columns: getComputedStyle(layout).gridTemplateColumns,
      previewOrder: preview ? getComputedStyle(preview).order : null,
      previewDirection: preview ? getComputedStyle(preview).flexDirection : null,
      step: rectOf(step),
      preview: rectOf(preview),
      phone: rectOf(phone),
      meta: rectOf(meta),
      topicInput: rectOf(topic),
      previewBeforeStep: !!(preview && step && getComputedStyle(preview).order === '-1' && preview.getBoundingClientRect().top < step.getBoundingClientRect().top),
      previewFullyInFirstScreen: !!(preview && preview.getBoundingClientRect().bottom <= innerHeight + 1),
      formStartsInFirstScreen: !!(step && step.getBoundingClientRect().top < innerHeight),
      topicInFirstScreen: !!(topic && topic.getBoundingClientRect().top < innerHeight),
    } : null,
  });
})()`;

const measureIllustrations = `(() => {
  ${HELPERS}
  const grid = document.querySelector('.illus-grid');
  const cards = [...document.querySelectorAll('.illus-card')].map((card) => {
    const title = card.querySelector('.illus-card__title');
    const titleB = title?.querySelector('b');
    const kindEl = title && title.children.length > 1 ? title.querySelector('span:not(.mono)') : null;
    const timeEl = title?.querySelector('.mono');
    const img = card.querySelector('img');
    const kind = textInfo(kindEl);
    const time = textInfo(timeEl);
    const titleInfo = textInfo(titleB);
    const detail = textInfo(card.querySelector('figcaption .tiny.faint:last-child'));
    return {
      shotId: card.getAttribute('data-illus') || '',
      card: rectOf(card),
      image: img ? { loaded: img.complete && img.naturalWidth > 0, natural: img.naturalWidth + 'x' + img.naturalHeight, rect: rectOf(img) } : null,
      titleRow: { rect: rectOf(title), flexWrap: title ? getComputedStyle(title).flexWrap : null },
      title: titleInfo,
      kind,
      time,
      kindTimeOverlap: overlap(kind, time),
      titleKindOverlap: overlap(titleInfo, kind),
      titleTimeOverlap: overlap(titleInfo, time),
      detail,
    };
  });
  return JSON.stringify({
    path: location.pathname,
    viewport: { w: innerWidth, h: innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    grid: grid ? { columns: getComputedStyle(grid).gridTemplateColumns, gap: getComputedStyle(grid).gap, rect: rectOf(grid) } : null,
    cards,
    cardsOk: cards.every((c) => c.card.w >= 200
      && c.title && c.title.lines <= 2
      && c.title.w >= 180
      && (!c.kind || (c.kind.lines <= 2 && c.kind.w >= 40))
      && (!c.time || (c.time.lines <= 2 && c.time.w >= 40))
      && !c.kindTimeOverlap && !c.titleKindOverlap && !c.titleTimeOverlap
      && c.image && c.image.loaded),
  });
})()`;

const results = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  fixture: { combinedId, dedicated },
  desktop: {},
  mobile: {},
  interactions: {},
  problems: [],
  checks: [],
};
const check = (name, ok, detail = '') => {
  results.checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await viewport(1440, 900, false);
  await navigate('/', 600);
  await waitFor(`!!document.querySelector('#login-form')`);
  const loginData = JSON.parse(await evaluate(measurePrimaryAndLayout));
  results.desktop.login = loginData;
  check('desktop login primary button >= 40px', loginData.primary.length > 0 && loginData.primaryMinHeight >= 40,
    `min=${loginData.primaryMinHeight} (${loginData.primary.map((b) => `${b.label}:${b.h}`).join(', ')})`);
  await evaluate(`(() => {
    document.querySelector('#login-user').value = ${JSON.stringify(USER)};
    document.querySelector('#login-pass').value = ${JSON.stringify(PASS)};
    document.querySelector('#login-form').requestSubmit();
    return true;
  })()`);
  await waitFor(`!document.querySelector('#login-form') && !document.querySelector('.boot') && !!document.querySelector('.topbar__actions')`, 15_000);
  await sleep(700);

  // --- desktop: login page measured before login is not available now; measure authenticated pages ---
  for (const [label, urlPath] of [['dashboard', '/'], ['projects', '/projects'], ['project', `/projects/${combinedId}`], ['create', '/create'], ['settings', '/settings']]) {
    await navigate(urlPath, label === 'create' ? 1300 : 1000);
    const data = JSON.parse(await evaluate(measurePrimaryAndLayout));
    results.desktop[label] = data;
    check(`desktop ${label} primary buttons >= 40px`, data.primary.length > 0 && data.primaryMinHeight >= 40,
      `min=${data.primaryMinHeight} (${data.primary.map((b) => `${b.label}:${b.h}`).join(', ')})`);
    check(`desktop ${label} no horizontal overflow`, data.scrollWidth <= data.clientWidth, `scrollWidth=${data.scrollWidth} clientWidth=${data.clientWidth}`);
  }
  const desktopCreate = results.desktop.create.wizard;
  check('desktop create keeps side-by-side form + preview', desktopCreate
    && desktopCreate.columns.split(' ').length === 2
    && desktopCreate.previewOrder === '0'
    && Math.abs(desktopCreate.step.y - desktopCreate.preview.y) < 5
    && desktopCreate.preview.x > desktopCreate.step.right,
  JSON.stringify({ columns: desktopCreate?.columns, step: desktopCreate?.step, preview: desktopCreate?.preview }));
  await shot('desktop-create');

  // --- mobile illustration cards ---
  await viewport(390, 844, true);
  await sleep(300);
  for (const [slug, projectId] of Object.entries({ combined: combinedId, metrics: dedicated.metrics, quote: dedicated.quote, matrix: dedicated.matrix })) {
    await navigate(`/projects/${projectId}`, 1000);
    await waitImages();
    await evaluate(`document.querySelector('[data-tab="illus"]')?.click()`);
    await waitFor(`document.querySelectorAll('.illus-card').length > 0`, 10_000);
    await waitImages();
    await sleep(500);
    const data = JSON.parse(await evaluate(measureIllustrations));
    results.mobile[`illus-${slug}`] = data;
    check(`mobile illustration cards (${slug}) readable, no squeeze`, data.cardsOk,
      `cards=${data.cards.length} cols="${data.grid?.columns}" titleLines=${data.cards.map((c) => c.title?.lines).join('/')} kindW=${data.cards.map((c) => c.kind?.w ?? '-').join('/')} timeW=${data.cards.map((c) => c.time?.w ?? '-').join('/')}`);
    check(`mobile illustration cards (${slug}) no horizontal overflow`, data.scrollWidth <= data.clientWidth, `scrollWidth=${data.scrollWidth} clientWidth=${data.clientWidth}`);
    if (slug === 'matrix') {
      await evaluate(`document.querySelector('.illus-grid')?.scrollIntoView({ block: 'start' })`);
      await sleep(200);
      await shot('mobile-matrix-card');
      await shot('mobile-matrix-card-full', true);
    }
  }

  // --- mobile create wizard: preview first + form usable in first screen ---
  await navigate('/create', 1300);
  await waitImages();
  let createData = JSON.parse(await evaluate(measurePrimaryAndLayout));
  results.mobile.create = createData;
  const cw = createData.wizard;
  check('mobile create preview is ordered first', Boolean(cw?.previewBeforeStep && cw.previewOrder === '-1'), JSON.stringify({ order: cw?.previewOrder }));
  check('mobile create preview is fully visible in first screen', Boolean(cw?.previewFullyInFirstScreen), `previewBottom=${cw?.preview?.bottom} viewportH=844`);
  check('mobile create form starts within first screen', Boolean(cw?.formStartsInFirstScreen), `stepTop=${cw?.step?.y}`);
  check('mobile create primary buttons >= 44px', createData.primary.length > 0 && createData.primaryMinHeight >= 44,
    `min=${createData.primaryMinHeight} (${createData.primary.map((b) => `${b.label}:${b.h}`).join(', ')})`);
  check('mobile create no horizontal overflow', createData.scrollWidth <= createData.clientWidth, `scrollWidth=${createData.scrollWidth} clientWidth=${createData.clientWidth}`);
  await shot('mobile-create-first-screen');

  // Form interaction probe: fill topic, select platform/duration/tone, submit angles.
  const filled = await evaluate(`(() => {
    const topic = document.querySelector('#topic-input');
    topic.value = 'v3.2 移动端新建表单可用性验证';
    topic.dispatchEvent(new Event('input', { bubbles: true }));
    const click = (group, value) => {
      const groupEl = document.querySelector('[data-group="' + group + '"]');
      const btn = groupEl && [...groupEl.querySelectorAll('button')].find((b) => b.dataset.value === String(value));
      btn?.click();
      return !!btn;
    };
    const picked = {
      platform: click('platform', '视频号'),
      duration: click('duration', '45'),
      tone: click('tone', '幽默'),
    };
    const submitBtn = document.querySelector('[data-action="angles"]');
    const submitVisible = !!submitBtn && submitBtn.getBoundingClientRect().height >= 44;
    submitBtn?.scrollIntoView({ block: 'center' });
    submitBtn?.click();
    return JSON.stringify({ picked, submitVisible });
  })()`);
  const fillInfo = JSON.parse(filled);
  const gotAngles = await waitFor(`document.querySelectorAll('.angle-grid [data-angle]').length >= 3`, 20_000);
  const angleInfo = JSON.parse(await evaluate(`(() => {
    const angles = [...document.querySelectorAll('.angle-grid [data-angle]')];
    const next = document.querySelector('[data-action="to-script"]');
    angles[0]?.click();
    return JSON.stringify({
      count: angles.length,
      titles: angles.map((a) => (a.querySelector('.angle__title')?.innerText || '').trim()).slice(0, 3),
      nextEnabledAfterPick: !!next && next.disabled === false,
      activeAngle: document.querySelectorAll('.angle.is-active').length,
    });
  })()`));
  results.interactions.mobileCreate = { ...fillInfo, gotAngles, ...angleInfo };
  check('mobile create form fields selectable (platform/duration/tone)', Object.values(fillInfo.picked).every(Boolean), JSON.stringify(fillInfo.picked));
  check('mobile create submit generates 3 angles and enables next step', gotAngles && angleInfo.count >= 3 && angleInfo.nextEnabledAfterPick,
    JSON.stringify({ count: angleInfo.count, titles: angleInfo.titles, nextEnabled: angleInfo.nextEnabledAfterPick }));
  await shot('mobile-create-angles');

  results.problems = problems;
  check('no console errors/exceptions in probe run', problems.length === 0, problems.slice(0, 3).join(' | '));
  results.summary = {
    total: results.checks.length,
    passed: results.checks.filter((c) => c.ok).length,
    failed: results.checks.filter((c) => !c.ok).length,
  };
  fs.writeFileSync(path.join(OUT_DIR, 'probe-measurements.json'), JSON.stringify(results, null, 2) + '\n', 'utf8');
  console.log(`\n${results.summary.passed}/${results.summary.total} probe checks passed — ${path.join(OUT_DIR, 'probe-measurements.json')}`);
  process.exitCode = results.summary.failed ? 1 : 0;
} catch (error) {
  console.error(`[ui-v32-probe] ${error.message}\n${error.stack || ''}`);
  results.problems = problems;
  results.error = error.message;
  fs.writeFileSync(path.join(OUT_DIR, 'probe-measurements.json'), JSON.stringify(results, null, 2) + '\n', 'utf8');
  process.exitCode = 1;
} finally {
  try { socket.close(); } catch { /* ignore */ }
  try { child.kill(); } catch { /* ignore */ }
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
}
