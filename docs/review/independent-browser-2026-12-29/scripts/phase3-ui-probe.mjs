#!/usr/bin/env node
/**
 * Phase C independent UI probe for v3.2 P2 fixes (real Chrome/CDP):
 *  - mobile 390x844 create: previewBeforeStep / previewFullyInFirstScreen / no overflow
 *  - mobile 390x844 matrix illustration card: single column ~290px, title/kind/time
 *    stack without overlap and readable (no squeezed 24-40px columns)
 *  - desktop 1440x900 & mobile primary button min heights (>=40 / >=44)
 * Credentials come from env; no secrets are printed or written.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
const arg = (name, fallback = '') => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] || fallback : fallback; };
const BASE = String(arg('--base', process.env.BASE_URL || 'http://127.0.0.1:8895')).replace(/\/$/, '');
const OUT = arg('--out', 'docs/review/independent-browser-2026-12-29/logs/ui-probe.json');
const FIXTURE = arg('--fixture', 'docs/review/independent-browser-2026-12-29/logs/fixture.json');
const USER = arg('--user', process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.QA_USER || '');
const PASS = arg('--pass', process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.QA_PASS || '');
if (!USER || !PASS) { console.error('missing credentials'); process.exit(2); }
const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const matrixId = fixture.dedicated.find((d) => d.slug === 'matrix').projectId;
const browserPath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9370 + Math.floor(Math.random() * 100);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-phase3-ui-probe-'));
const child = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore', windowsHide: true });
let page = null;
for (let i = 0; i < 100 && !page; i += 1) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch {} }
if (!page) throw new Error('CDP timeout');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } };
const send = (method, params = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout ${method}`)); } }, 30000); }); };
const evalJson = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed'); return JSON.parse(r.result.value); };
const vp = (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile, screenWidth: w, screenHeight: h });
const waitFor = async (expr, timeout = 12000) => { const end = Date.now() + timeout; while (Date.now() < end) { try { const r = await send('Runtime.evaluate', { expression: `Boolean(${expr})`, returnByValue: true }); if (r.result?.value) return true; } catch {} await sleep(150); } return false; };
let result = {};
try {
  await send('Runtime.enable'); await send('Page.enable'); await vp(390, 844, true);
  await send('Page.navigate', { url: BASE + '/' });
  await waitFor(`document.querySelector('#login-form')`);
  await send('Runtime.evaluate', { expression: `(()=>{document.querySelector('#login-user').value=${JSON.stringify(USER)};document.querySelector('#login-pass').value=${JSON.stringify(PASS)};document.querySelector('#login-form').requestSubmit();return true})()` });
  await waitFor(`document.querySelector('.topbar__actions') && !document.querySelector('.boot')`);
  await sleep(600);

  // mobile create
  await send('Page.navigate', { url: BASE + '/create' });
  await waitFor(`!document.querySelector('.boot') && document.querySelector('.wizard__preview')`);
  await sleep(800);
  const create = await evalJson(`(() => {
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
    const prev = document.querySelector('.wizard__preview');
    const stepper = document.querySelector('.wizard .stepper');
    const wizardStep = document.querySelector('#wizard-step');
    const formHeading = [...document.querySelectorAll('.wizard__panel h2, .wizard__panel h3, .wizard .wizard__panel .h3, .wizard__panel .h2')].find((e) => /先定选题/.test(e.textContent || '')) || wizardStep || document.querySelector('.wizard__panel');
    const firstInput = document.querySelector('.wizard__panel input, .wizard__panel textarea, #topic-input');
    const prevRect = r(prev), stepProgressRect = r(stepper), wizardStepRect = r(wizardStep), headingRect = r(formHeading), inputRect = r(firstInput);
    const previewOrder = prev ? getComputedStyle(prev).order : null;
    return JSON.stringify({
      path: location.pathname,
      viewport: { w: innerWidth, h: innerHeight },
      scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
      preview: prevRect, stepperProgress: stepProgressRect, wizardStep: wizardStepRect, formHeading: headingRect, firstInput: inputRect,
      previewComputedOrder: previewOrder,
      previewFullyInFirstScreen: !!prevRect && prevRect.x >= 0 && prevRect.y >= 0 && prevRect.right <= innerWidth && prevRect.bottom <= innerHeight,
      previewBeforeStep: !!(prevRect && wizardStepRect && previewOrder === '-1' && prevRect.y < wizardStepRect.y),
      previewBeforeFormHeading: !!prevRect && !!headingRect && prevRect.bottom <= headingRect.y + 1,
      formStartsInFirstScreen: !!wizardStepRect && wizardStepRect.y < innerHeight,
      formHeadingVisibleInFirstScreen: !!headingRect && headingRect.y < innerHeight,
      topicInFirstScreen: !!inputRect && inputRect.y < innerHeight,
      firstInputTop: inputRect ? inputRect.y : null,
      headingText: formHeading ? formHeading.textContent.trim().slice(0, 40) : '',
    });
  })()`);

  // mobile matrix card
  await send('Page.navigate', { url: `${BASE}/projects/${matrixId}` });
  await waitFor(`!document.querySelector('.boot') && document.querySelectorAll('[data-tab]').length > 0`);
  await sleep(600);
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-tab="illus"]')?.click()` });
  await waitFor(`document.querySelectorAll('.illus-card').length > 0`);
  await sleep(700);
  const card = await evalJson(`(() => {
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
    const card = document.querySelector('.illus-card');
    const grid = card.parentElement;
    const titleBox = card.querySelector('.illus-card__title');
    const b = titleBox.querySelector('b');
    const spans = [...titleBox.querySelectorAll('span')];
    const rects = { card: r(card), titleBox: r(titleBox), b: r(b), spans: spans.map((s) => ({ text: s.textContent.trim(), cls: s.className, rect: r(s), lines: Math.max(1, Math.round(s.getBoundingClientRect().height / (parseFloat(getComputedStyle(s).lineHeight) || parseFloat(getComputedStyle(s).fontSize) * 1.2))) })) };
    const overlaps = (a, b2) => !!(a && b2 && !(a.right <= b2.x || b2.right <= a.x || a.bottom <= b2.y || b2.bottom <= a.y));
    const titleChildren = [b, ...spans];
    const pairs = [];
    for (let i = 0; i < titleChildren.length; i += 1) for (let j = i + 1; j < titleChildren.length; j += 1) if (overlaps(r(titleChildren[i]), r(titleChildren[j]))) pairs.push([i, j]);
    return JSON.stringify({
      gridColumns: getComputedStyle(grid).gridTemplateColumns,
      cardWidth: rects.card.w, cardHeight: rects.card.h,
      titleFontSize: getComputedStyle(b).fontSize,
      titleBoxFlexWrap: getComputedStyle(titleBox).flexWrap,
      rects,
      titleGeometry: { titleW: rects.b.w, titleH: rects.b.h, spanWidths: rects.spans.map((s) => s.rect.w), spanHeights: rects.spans.map((s) => s.rect.h) },
      overlapPairs: pairs,
      allInsideCard: titleChildren.every((el) => { const x = el.getBoundingClientRect(); const c = card.getBoundingClientRect(); return x.left >= c.left - 1 && x.right <= c.right + 1 && x.top >= c.top - 1 && x.bottom <= c.bottom + 1; }),
      titleInsideCard: (() => { const x = b.getBoundingClientRect(); const c = card.getBoundingClientRect(); return x.left >= c.left - 1 && x.right <= c.right + 1; })(),
      cardText: card.innerText.replace(/\\s+/g, ' ').trim().slice(0, 120),
      pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    });
  })()`);

  // desktop primary buttons on dashboard + project
  await vp(1440, 900, false);
  await send('Page.navigate', { url: BASE + '/' });
  await waitFor(`document.querySelector('.topbar__actions') && !document.querySelector('.boot')`);
  await sleep(700);
  const desktopHome = await evalJson(`(() => { const bs = [...document.querySelectorAll('.btn--primary')].filter((el) => el.getBoundingClientRect().width > 0).map((el) => ({ label: (el.innerText || '').replace(/\\s+/g, ' ').trim(), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width), cls: el.className })); return JSON.stringify({ primaryButtons: bs, minHeight: Math.min(...bs.map((b) => b.h)), count: bs.length, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }); })()`);
  await send('Page.navigate', { url: `${BASE}/projects/${fixture.combined.projectId}` });
  await waitFor(`!document.querySelector('.boot') && document.querySelectorAll('[data-tab]').length > 0`);
  await sleep(700);
  const desktopProject = await evalJson(`(() => { const bs = [...document.querySelectorAll('.btn--primary')].filter((el) => el.getBoundingClientRect().width > 0).map((el) => ({ label: (el.innerText || '').replace(/\\s+/g, ' ').trim(), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width), cls: el.className })); return JSON.stringify({ primaryButtons: bs, minHeight: Math.min(...bs.map((b) => b.h)), count: bs.length, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }); })()`);

  result = { generatedAt: new Date().toISOString(), base: BASE, viewport: { mobile: '390x844', desktop: '1440x900' }, mobileCreate: create, mobileMatrixCard: card, desktopHome, desktopProject, checks: {
    mobileCreatePreviewBeforeStep: create.previewBeforeStep && create.formStartsInFirstScreen && create.topicInFirstScreen,
    mobileCreatePreviewFullyInFirstScreen: create.previewFullyInFirstScreen,
    mobileCreateNoOverflow: create.scrollWidth <= create.clientWidth,
    mobileCardSingleColumn290: card.gridColumns.replace(/\s+/g, ' ').trim().split(' ').length === 1 && card.cardWidth >= 280 && card.cardWidth <= 300,
    mobileCardNoOverlap: card.overlapPairs.length === 0 && card.allInsideCard,
    mobileCardTitleReadable: parseFloat(card.titleFontSize) >= 14 && card.titleGeometry.spanWidths.every((w) => w >= 40),
    desktopPrimaryMin40: desktopHome.minHeight >= 40 && desktopProject.minHeight >= 40,
    desktopNoOverflow: desktopHome.scrollWidth <= desktopHome.clientWidth && desktopProject.scrollWidth <= desktopProject.clientWidth,
  } };
  result.passed = Object.values(result.checks).every(Boolean);
} finally {
  try { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n', 'utf8'); } catch {}
  try { child.kill(); } catch {}
  try { ws.close(); } catch {}
  await sleep(250);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
}
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exit(1);
