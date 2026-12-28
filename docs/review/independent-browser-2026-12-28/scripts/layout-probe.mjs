#!/usr/bin/env node
/**
 * Targeted layout probe used to substantiate visual observations from
 * browser-recheck.mjs (sidebar bottom item at 1440x900, mobile
 * illustration-card title wrapping). Read-only against product code.
 *
 *   node docs/review/independent-browser-2026-12-28/scripts/layout-probe.mjs \
 *     --base http://127.0.0.1:8895 --matrix prj_... --metrics prj_... --quote prj_...
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', 'logs', 'layout-probe.json');
const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || '' : '';
};
const BASE = String(argValue('--base') || process.env.BASE_URL || 'http://127.0.0.1:8895').replace(/\/$/, '');
const USER = argValue('--user') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || '';
const PASS = argValue('--pass') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || '';
const fixturePath = path.resolve(argValue('--fixture') || path.join(HERE, '..', 'logs', 'fixture.json'));
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const targets = {
  matrix: argValue('--matrix') || fixture.dedicated.find((item) => item.slug === 'matrix')?.projectId,
  metrics: argValue('--metrics') || fixture.dedicated.find((item) => item.slug === 'metrics')?.projectId,
  quote: argValue('--quote') || fixture.dedicated.find((item) => item.slug === 'quote')?.projectId,
};
if (!USER || !PASS) {
  console.error('missing credentials');
  process.exit(2);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const browserPath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
if (!browserPath) throw new Error('no Chrome/Edge');
const port = 9360 + Math.floor(Math.random() * 100);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-layout-probe-'));
const child = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore', windowsHide: true });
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
socket.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const item = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? item.reject(new Error(msg.error.message)) : item.resolve(msg.result);
  }
};
const send = (method, params = {}) => {
  const id = ++seq;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout ${method}`)); } }, 30_000);
  });
};
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'eval failed');
  return result.result.value;
};
const waitFor = async (expr, timeout = 12_000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await evaluate(expr)) return true; } catch { /* nav */ }
    await sleep(150);
  }
  return false;
};
const viewport = async (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile, screenWidth: w, screenHeight: h });

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await viewport(1440, 900, false);
  await send('Page.navigate', { url: BASE + '/' });
  await waitFor(`!!document.querySelector('#login-form')`);
  await evaluate(`(() => { document.querySelector('#login-user').value=${JSON.stringify(USER)}; document.querySelector('#login-pass').value=${JSON.stringify(PASS)}; document.querySelector('#login-form').requestSubmit(); return true; })()`);
  await waitFor(`!!document.querySelector('.topbar__actions') && !document.querySelector('.boot')`);
  await sleep(700);

  const sidebar = JSON.parse(await evaluate(`(() => {
    const doc = document.documentElement;
    const side = document.querySelector('.sidebar');
    const style = getComputedStyle(side);
    const items = [...document.querySelectorAll('.sidebar .nav__item')].map((el) => {
      const r = el.getBoundingClientRect();
      const label = (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
      const centerY = Math.round(r.top + r.height / 2);
      const hit = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.min(centerY, innerHeight - 1));
      return { label, top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), fullyInViewport: r.top >= 0 && r.bottom <= innerHeight, hitSelf: hit === el || el.contains(hit), hitTag: hit ? hit.tagName : null };
    });
    return JSON.stringify({
      viewport: { w: innerWidth, h: innerHeight },
      documentScrollHeight: doc.scrollHeight,
      sidebar: { rect: (() => { const r = side.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; })(), clientHeight: side.clientHeight, scrollHeight: side.scrollHeight, overflowY: style.overflowY, paddingBottom: style.paddingBottom },
      items,
      outOfViewport: items.filter((item) => !item.fullyInViewport),
      scrollableDoc: doc.scrollHeight > innerHeight,
    });
  })()`));

  await viewport(1440, 980, false);
  await sleep(400);
  const sidebar980 = JSON.parse(await evaluate(`(() => {
    const doc = document.documentElement;
    const items = [...document.querySelectorAll('.sidebar .nav__item')].map((el) => { const r = el.getBoundingClientRect(); return { label: (el.innerText || '').replace(/\\s+/g, ' ').trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), fullyInViewport: r.top >= 0 && r.bottom <= innerHeight }; });
    return JSON.stringify({ viewport: { w: innerWidth, h: innerHeight }, documentScrollHeight: doc.scrollHeight, outOfViewport: items.filter((item) => !item.fullyInViewport), lastItem: items[items.length - 1] });
  })()`));

  // mobile illustration card wrapping for the three new templates
  await viewport(390, 844, true);
  const cards = {};
  for (const [slug, id] of Object.entries(targets)) {
    if (!id) continue;
    await send('Page.navigate', { url: `${BASE}/projects/${id}` });
    await waitFor(`!document.querySelector('.boot') && document.querySelectorAll('[data-tab]').length > 0`);
    await sleep(500);
    await evaluate(`document.querySelector('[data-tab="illus"]')?.click()`);
    await waitFor(`document.querySelectorAll('.illus-card').length > 0`);
    await sleep(500);
    cards[slug] = JSON.parse(await evaluate(`(() => {
      const card = document.querySelector('.illus-card');
      if (!card) return JSON.stringify({ found: false });
      const title = card.querySelector('.illus-card__title');
      const lines = (el) => { const style = getComputedStyle(el); const r = el.getBoundingClientRect(); const lh = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2; return { text: (el.innerText || '').replace(/\\s+/g, ' ').trim(), w: Math.round(r.width), h: Math.round(r.height), lines: Math.max(1, Math.round(r.height / lh)), fontSize: style.fontSize }; };
      const children = [...title.children].map((el) => ({ cls: String(el.className), ...lines(el) }));
      const caption = card.querySelector('figcaption');
      const body = card.querySelector('figcaption .tiny.faint:last-child');
      return JSON.stringify({
        found: true,
        cardWidth: Math.round(card.getBoundingClientRect().width),
        gridColumns: getComputedStyle(card.parentElement).gridTemplateColumns,
        title: { text: title.innerText.replace(/\\s+/g, ' ').trim(), w: Math.round(title.getBoundingClientRect().width), h: Math.round(title.getBoundingClientRect().height), children },
        caption: { h: Math.round(caption.getBoundingClientRect().height), text: caption.innerText.replace(/\\s+/g, ' ').trim() },
        detailLines: body ? lines(body) : null,
      });
    })()`));
  }

  const result = { generatedAt: new Date().toISOString(), base: BASE, targets, sidebar1440x900: sidebar, sidebar1440x980: sidebar980, mobileCards: cards };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(result, null, 2));
} finally {
  try { child.kill(); } catch { /* ignore */ }
  try { socket.close(); } catch { /* ignore */ }
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
}
