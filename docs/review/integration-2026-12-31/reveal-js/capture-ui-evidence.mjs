/**
 * T-72 UI evidence capture (real Chrome/CDP, desktop 1440x900 + mobile 390x844).
 * Starts isolated devflow servers (temp data, ports 8933/8934), sets
 * pptRenderer=reveal-js, opens the new Settings/Project selectors and captures
 * screenshots (including a server with an invalid Chrome path for the
 * unavailable state). Writes PNGs next to this script.
 *
 * Usage (from worktree root, tools from main repo via env):
 *   node docs/review/integration-2026-12-31/reveal-js/capture-ui-evidence.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const toolsDir = process.env.VOICESTAGE_TOOLS || path.join(ROOT, '.tools');
const python = process.env.VOICESTAGE_PYTHON || path.join(toolsDir, 'pyenv', 'Scripts', 'python.exe');
const ffmpeg = process.env.FFMPEG_PATH || path.join(toolsDir, 'ffmpeg', 'bin', 'ffmpeg.exe');
const ffprobe = process.env.FFPROBE_PATH || path.join(toolsDir, 'ffmpeg', 'bin', 'ffprobe.exe');
const chromePath = process.env.DEVFLOW_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const port = s.address().port;
    s.close(() => resolve(port));
  });
});

const api = async (base, method, url, body) => {
  const res = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
};

const startServer = async (port, dataDir, extraEnv = {}) => {
  const child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      VOICESTAGE_DATA: dataDir,
      DEVFLOW_AUTH_MODE: 'off',
      VOICESTAGE_TOOLS: toolsDir,
      VOICESTAGE_PYTHON: python,
      FFMPEG_PATH: ffmpeg,
      FFPROBE_PATH: ffprobe,
      DEVFLOW_HEALTH_PROBE_BUDGET_MS: '15000',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout?.on('data', (chunk) => { log = (log + chunk.toString()).slice(-6000); });
  child.stderr?.on('data', (chunk) => { log = (log + chunk.toString()).slice(-6000); });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 240; i++) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.status > 0) return { child, base, log: () => log };
    } catch { /* wait */ }
    await sleep(250);
  }
  child.kill();
  throw new Error(`server ${port} did not start: ${log.slice(-1000)}`);
};

const stopServer = async (server) => {
  if (!server?.child || server.child.exitCode !== null) return;
  server.child.kill();
  await Promise.race([
    new Promise((resolve) => server.child.once('exit', resolve)),
    sleep(3000),
  ]);
};

async function main() {
  const uiScript = path.join(HERE, 'capture-ui-evidence.mjs');
  if (!fs.existsSync(uiScript)) { /* self */ }
  for (const file of [python, ffmpeg, ffprobe, chromePath]) {
    if (!fs.existsSync(file)) throw new Error(`missing required binary: ${file}`);
  }
  const dataA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-reveal-ui-'));
  const dataB = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-reveal-ui-unavailable-'));
  const portA = 8933;
  const portB = 8934;
  const serverA = await startServer(portA, dataA);
  const serverB = await startServer(portB, dataB, { DEVFLOW_CHROME_PATH: 'C:/definitely-missing/Chrome/chrome.exe' });
  const cdpPort = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-reveal-ui-chrome-'));
  const chrome = spawn(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--no-first-run', '--disable-extensions', '--disable-background-networking',
    '--disable-sync', '--mute-audio',
    `--remote-debugging-port=${cdpPort}`, '--remote-allow-origins=*',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let ws;
  try {
    let pageTarget = null;
    for (let i = 0; i < 180; i++) {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
        pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (pageTarget) break;
      } catch { /* wait */ }
      await sleep(100);
    }
    if (!pageTarget) throw new Error('CDP page target not available');
    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let seq = 0;
    const pending = new Map();
    const errors = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(String(msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || 'exception'));
      }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`timeout ${method}`)); }, 60000);
      pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'eval error');
      return r.result.value;
    };
    const goto = async (url, wait = 1800) => {
      await send('Page.navigate', { url });
      await sleep(wait);
    };
    const shot = async (name) => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      const file = path.join(HERE, name);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return { file, bytes: fs.statSync(file).size };
    };
    const setViewport = async (width, height, mobile) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
    };
    await send('Page.enable');
    await send('Runtime.enable');

    // --- Normal server: global reveal-js + a project overriding reveal-js ---
    await api(serverA.base, 'PUT', '/api/settings', {
      render: { resolution: '1080p', motion: 'rich', motionStyle: 'business', pptStoryboard: true, pptRenderer: 'reveal-js', lipSync: 'auto' },
      digitalHuman: { provider: 'local', animation: '2d', photoMode: 'wav2lip' },
    });
    const shots = [
      { id: 'shot-ui-1', purpose: '方法', text: '第一步，先把目标写清楚。第二步，再做一个小样。第三步，复盘再放大。第四步，形成固定流程。', visual: '', seconds: 8 },
      { id: 'shot-ui-2', purpose: '金句', text: '记住：“好内容不是灵感，是流程”，把每一步都写下来。', visual: '', seconds: 8 },
    ];
    const created = await api(serverA.base, 'POST', '/api/projects', {
      topic: '好内容不是灵感，是流程',
      title: '好内容不是灵感，是流程',
      platform: '抖音',
      duration: 60,
      ratio: '9:16',
      avatarId: 'av_linlan',
      voiceId: 'vo_yunxi',
      subtitleStyle: 'impact',
      bgm: 'none',
      outroEnabled: false,
      renderOverrides: { pptRenderer: 'reveal-js' },
      script: { title: '好内容不是灵感，是流程', tone: '干货', persona: '主理人', hook: shots[0].text, shots },
    });
    if (created.status !== 201) throw new Error(`project create failed: ${JSON.stringify(created.data).slice(0, 500)}`);
    const projectId = created.data.project.id;

    // Desktop 1440x900
    await setViewport(1440, 900, false);
    await goto(`${serverA.base}/settings`, 2400);
    const settingsInfo = await evaluate(`(function(){
      const sel = document.querySelector('#set-ppt-renderer');
      if (sel) sel.scrollIntoView({block:'center'});
      const card = sel && sel.closest('.setting-card');
      if (card) card.scrollIntoView({block:'start'});
      window.scrollBy(0, -20);
      return {
        exists: !!sel,
        value: sel ? sel.value : null,
        optionLabels: sel ? Array.from(sel.options).map(o => o.textContent.trim()) : [],
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        healthText: (document.querySelector('[data-enhancement-health]') || {}).innerText || ''
      };
    })()`);
    await sleep(500);
    const s1 = await shot('ui-settings-desktop-1440x900.png');

    await goto(`${serverA.base}/projects/${projectId}`, 2400);
    const detailInfo = await evaluate(`(function(){
      const row = document.querySelector('[data-effective-row="pptRenderer"]');
      if (row) row.scrollIntoView({block:'center'});
      return { row: row ? row.innerText : null, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 };
    })()`);
    await sleep(400);
    const s2 = await shot('ui-project-detail-desktop-1440x900.png');

    await evaluate(`document.querySelector('[data-action="project-settings"]')?.click(); true`);
    await sleep(700);
    const modalInfo = await evaluate(`(function(){
      const sel = document.querySelector('#ps-ppt-renderer');
      if (sel) sel.scrollIntoView({block:'center'});
      const summary = document.querySelector('[data-effective-row="pptRenderer"]');
      return {
        exists: !!sel,
        value: sel ? sel.value : null,
        optionLabels: sel ? Array.from(sel.options).map(o => o.textContent.trim()) : [],
        summary: summary ? summary.innerText : null,
        modalOverflowX: (function(){ const m = document.querySelector('.modal'); return m ? m.scrollWidth > m.clientWidth + 1 : null; })(),
        viewport: { w: window.innerWidth, h: window.innerHeight }
      };
    })()`);
    await sleep(400);
    const s3 = await shot('ui-project-modal-desktop-1440x900.png');

    // Mobile 390x844
    await setViewport(390, 844, true);
    await goto(`${serverA.base}/settings`, 2400);
    await evaluate(`(function(){
      const sel = document.querySelector('#set-ppt-renderer');
      if (sel) sel.scrollIntoView({block:'center'});
      window.scrollBy(0, -60);
      return true;
    })()`);
    await sleep(500);
    const s4 = await shot('ui-settings-mobile-390x844.png');
    const mobileSettingsInfo = await evaluate(`(function(){
      const sel = document.querySelector('#set-ppt-renderer');
      const r = sel ? sel.getBoundingClientRect() : null;
      return { exists: !!sel, value: sel ? sel.value : null, rect: r ? {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)} : null, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 };
    })()`);

    await goto(`${serverA.base}/projects/${projectId}`, 2400);
    await evaluate(`document.querySelector('[data-action="project-settings"]')?.click(); true`);
    await sleep(900);
    const mobileModalInfo = await evaluate(`(function(){
      const sel = document.querySelector('#ps-ppt-renderer');
      if (sel) sel.scrollIntoView({block:'center'});
      const r = sel ? sel.getBoundingClientRect() : null;
      const m = document.querySelector('.modal');
      return {
        exists: !!sel,
        value: sel ? sel.value : null,
        rect: r ? {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)} : null,
        modalRect: m ? (function(){const b=m.getBoundingClientRect(); return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)};})() : null,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    })()`);
    await sleep(500);
    const s5 = await shot('ui-project-modal-mobile-390x844.png');

    // --- Unavailable Chrome server (explicit invalid DEVFLOW_CHROME_PATH) ---
    await setViewport(1440, 900, false);
    await api(serverB.base, 'PUT', '/api/settings', { render: { pptRenderer: 'reveal-js' } });
    await goto(`${serverB.base}/settings`, 2400);
    const unavailableInfo = await evaluate(`(function(){
      const sel = document.querySelector('#set-ppt-renderer');
      if (sel) sel.scrollIntoView({block:'center'});
      const card = sel && sel.closest('.setting-card');
      if (card) card.scrollIntoView({block:'start'});
      const health = document.querySelector('[data-enhancement-health]');
      return {
        exists: !!sel,
        value: sel ? sel.value : null,
        healthText: health ? health.innerText : '',
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    })()`);
    await sleep(500);
    const s6 = await shot('ui-settings-unavailable-desktop-1440x900.png');

    const summary = {
      capturedAt: new Date().toISOString(),
      viewportDesktop: '1440x900',
      viewportMobile: '390x844',
      browsers: { chromePath, cdpPort },
      projectId,
      screenshots: [s1, s2, s3, s4, s5, s6].map((s) => path.basename(s.file)),
      settingsInfo,
      detailInfo,
      modalInfo,
      mobileSettingsInfo,
      mobileModalInfo,
      unavailableInfo,
      consoleErrors: errors,
      checks: {
        settingsSelectExists: settingsInfo.exists === true,
        settingsSelectRevealJs: settingsInfo.value === 'reveal-js',
        projectOverrideRevealJs: modalInfo.exists === true && modalInfo.value === 'reveal-js',
        unavailableStateVisible: /未就绪|不存在/.test(unavailableInfo.healthText),
        noHorizontalOverflowDesktop: !settingsInfo.overflowX && !detailInfo.overflowX && modalInfo.modalOverflowX !== true,
        noHorizontalOverflowMobile: !mobileSettingsInfo.overflowX && !mobileModalInfo.overflowX,
      },
    };
    fs.writeFileSync(path.join(HERE, 'ui-evidence.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify(summary, null, 2));
    if (!Object.values(summary.checks).every(Boolean)) throw new Error('UI evidence checks failed');
    if (errors.length) throw new Error(`console errors: ${errors.join(' | ')}`);
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    try { chrome.kill(); } catch { /* ignore */ }
    await stopServer(serverA);
    await stopServer(serverB);
    await sleep(600);
    for (const dir of [profile, dataA, dataB]) {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); } catch { /* ignore */ }
    }
  }
}

main().catch((error) => {
  console.error(error?.stack || String(error));
  process.exitCode = 1;
});
