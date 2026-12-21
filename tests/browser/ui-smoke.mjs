#!/usr/bin/env node
/**
 * Browser smoke test: drives the real UI through a headless Chromium/Edge over CDP
 * and asserts what a user would see. Complements tests/e2e (which checks the API).
 *
 * Requires a browser already listening for CDP, e.g.
 *   msedge --headless=new --remote-debugging-port=9333 --user-data-dir=/tmp/edge about:blank
 *
 *   node tests/browser/ui-smoke.mjs [baseUrl] [cdpPort]
 *
 * Screenshots go to data/tmp/browser-checks/ (override with BROWSER_SHOT_DIR).
 * Exits 1 when any check fails.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:8787';
const CDP = Number(process.argv[3] || process.env.CDP_PORT || 9333);
const OUT = process.env.BROWSER_SHOT_DIR || path.join(root, 'data', 'tmp', 'browser-checks');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error(`no CDP page target on ${CDP} — start a headless browser first`);

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});

let seq = 0;
const pending = new Map();
const problems = [];
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    problems.push('[console.error] ' + message.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
  }
  if (message.method === 'Runtime.exceptionThrown') {
    problems.push('[exception] ' + (message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text || '').slice(0, 200));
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
        reject(new Error(`timeout ${method}`));
      }
    }, 120_000);
  });
};

const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'eval failed');
  return result.result.value;
};

const shot = async (name) => {
  const image = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(image.data, 'base64'));
};

const goto = async (url, wait = 2200) => {
  await send('Page.navigate', { url });
  await sleep(wait);
};

const api = async (pathname) => (await fetch(BASE + pathname)).json();

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 980, deviceScaleFactor: 1, mobile: false });

// 1. 工作台
await goto(BASE + '/');
const home = JSON.parse(await evaluate(`JSON.stringify({
  hasGreeting: /今天，想说什么/.test(document.body.innerText),
  path: location.pathname
})`));
check('工作台加载', home.hasGreeting, home.path);
await shot('01-home');

// 2. 作品库
await goto(BASE + '/projects');
const library = await evaluate(`document.querySelectorAll('a[href^="/projects/"]').length`);
check('作品库列出项目', library > 0, `${library} 个入口`);
await shot('02-library');

// 3. 新建向导
await goto(BASE + '/create', 2600);
const wizard = await evaluate(`!!document.querySelector('input, textarea')`);
check('新建口播向导可打开', wizard);
await shot('03-create');

// 4. 项目详情
const list = await api('/api/projects');
const target =
  list.items.find((item) => item.status === 'draft' && item.media?.illustrations?.length) ||
  list.items.find((item) => item.media?.illustrations?.length) ||
  list.items[0];
if (!target) throw new Error('no project to test — create one first');
const projectId = target.id;

await goto(`${BASE}/projects/${projectId}`, 3000);
const detail = JSON.parse(await evaluate(`JSON.stringify({
  shots: document.querySelectorAll('[data-edit-text]').length,
  art: document.querySelectorAll('.shot__art img').length,
  selects: document.querySelectorAll('[data-illus-scene]').length,
  tabs: [...document.querySelectorAll('[data-tab]')].map(t => t.textContent.trim())
})`));
check('分镜逐镜可编辑', detail.shots > 0, `${detail.shots} 文本框 / ${detail.art} 配图 / ${detail.selects} 选择框`);
check('分镜标签齐全', detail.tabs.length >= 6, detail.tabs.join(' '));
await shot('04-shots');

// 5. 改文案并保存
const probe = `浏览器冒烟 ${Date.now() % 100000}`;
await evaluate(`(() => {
  const box = document.querySelector('[data-edit-text]');
  box.value = ${JSON.stringify(probe)};
  box.dispatchEvent(new Event('input', { bubbles: true }));
  [...document.querySelectorAll('button')].find(b => /保存脚本/.test(b.textContent))?.click();
  return true;
})()`);
await sleep(2500);
const saved = (await api(`/api/projects/${projectId}`)).project.script.shots[0].text;
check('改文案→保存→落库', saved === probe, saved.slice(0, 16));
await shot('05-edited');

// 6. 换配图
const before = (await api(`/api/projects/${projectId}`)).project.media.illustrations[0];
const nextScene = before.scene === 'clock' ? 'bulb' : 'clock';
await evaluate(`(() => {
  const select = document.querySelector('[data-illus-scene]');
  select.value = ${JSON.stringify(nextScene)};
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`);
await sleep(6000);
const after = (await api(`/api/projects/${projectId}`)).project.media.illustrations[0];
check('换场景重绘配图', after.scene === nextScene, `${before.scene} → ${after.scene}`);

// 7. 手绘图 / 8. 质检
await evaluate(`document.querySelectorAll('[data-tab]')[1].click()`);
await sleep(2500);
const cards = await evaluate(`document.querySelectorAll('.illus-card, .illus-grid > *').length`);
check('手绘图标签页有内容', cards > 0, `${cards} 张`);
await shot('06-illustrations');
await evaluate(`document.querySelectorAll('[data-tab]')[3].click()`);
await sleep(1500);
check('质检标签页可渲染', await evaluate(`/质检/.test(document.body.innerText)`));
await shot('07-qc');

// 9. 设置
await goto(BASE + '/settings', 3000);
const switches = await evaluate(`document.querySelectorAll('input[type=checkbox], .switch, [role=switch]').length`);
check('设置页可打开', switches > 0, `${switches} 个开关`);
await shot('08-settings');

// 10. 渲染并等待
const queued = await fetch(`${BASE}/api/projects/${projectId}/render`, { method: 'POST' }).then((r) => r.json());
const jobId = queued.job?.id;
check('渲染任务入队', Boolean(jobId), jobId || '');
await goto(`${BASE}/projects/${projectId}`, 2500);
let job = null;
const deadline = Date.now() + 15 * 60 * 1000;
while (Date.now() < deadline) {
  const jobs = await api('/api/jobs');
  job = jobs.items.find((item) => item.id === jobId);
  if (job && (job.status === 'done' || job.status === 'failed')) break;
  await sleep(3000);
}
check('渲染完成', job?.status === 'done', `${job?.status} @ ${job?.progress}% ${job?.error || ''}`.trim());
await shot('09-rendered');

// 11. 成片能播
const playback = JSON.parse(await evaluate(`(async () => {
  const video = document.querySelector('video');
  if (!video) return JSON.stringify({ found: false });
  video.muted = true;
  try { await video.play(); } catch (e) {}
  await new Promise(r => setTimeout(r, 2500));
  return JSON.stringify({
    found: true,
    duration: Math.round(video.duration * 10) / 10,
    readyState: video.readyState,
    width: video.videoWidth,
    height: video.videoHeight
  });
})()`));
check('成片在浏览器里播放', playback.found && playback.readyState >= 2 && playback.duration > 0,
  `${playback.width}x${playback.height} ${playback.duration}s readyState=${playback.readyState}`);
await shot('10-playback');

// 12. 图文版（注意：不要点到顶部的「重新生成成片」）
await evaluate(`document.querySelectorAll('[data-tab]')[2].click()`);
await sleep(1500);
await evaluate(`(() => {
  const pane = [...document.querySelectorAll('*')].find(el => /下载图文包/.test(el.textContent || '') && el.querySelectorAll('button').length <= 3);
  const target = [...document.querySelectorAll('button')].find(b => /生成图文/.test(b.textContent))
    || (pane && [...pane.querySelectorAll('button')].find(b => /重新生成/.test(b.textContent)));
  target?.click();
  return true;
})()`);
let carousel = (await api(`/api/projects/${projectId}`)).project.media.carousel;
const carouselDeadline = Date.now() + 90_000;
while ((!carousel?.pages?.length || carousel.pages.length < 2) && Date.now() < carouselDeadline) {
  await sleep(2500);
  carousel = (await api(`/api/projects/${projectId}`)).project.media.carousel;
}
check('图文版生成', Boolean(carousel?.pages?.length), `${carousel?.pages?.length || 0} 页`);
await shot('11-carousel');

// 13. 发布包 / 14. 任务中心
await evaluate(`document.querySelectorAll('[data-tab]')[4].click()`);
await sleep(2000);
check('发布包标签页可渲染', await evaluate(`/标题|话题|文案|封面/.test(document.body.innerText)`));
await shot('12-publish');
await goto(BASE + '/jobs', 2500);
const jobsPage = JSON.parse(await evaluate(`JSON.stringify({
  rows: document.querySelectorAll('.job, .job-row, tbody tr, .card').length,
  hasDone: /已完成|done|100%/.test(document.body.innerText),
  hasTiming: /耗时|口型同步|分镜动效|分镜动画/.test(document.body.innerText)
})`));
check('任务中心显示任务', jobsPage.rows > 0 && jobsPage.hasDone, `${jobsPage.rows} 行`);
check('任务中心展示阶段/耗时', jobsPage.hasTiming, '耗时/口型/分镜');
await shot('13-jobs');

// 15. T-49 全局口型/动效设置：可见、可保存、持久化并可恢复
await goto(BASE + '/settings', 2500);
const enhanceControls = JSON.parse(await evaluate(`JSON.stringify({
  lip: !!document.querySelector('#set-lip-sync'),
  motion: !!document.querySelector('#set-motion'),
  style: !!document.querySelector('#set-motion-style'),
  ppt: !!document.querySelector('#set-ppt-storyboard'),
  health: !!document.querySelector('[data-enhancement-health]'),
  statusText: /口型同步|分镜动效引擎|分镜模板/.test(document.body.innerText)
})`));
check('设置页显示口型/动效控制与状态', enhanceControls.lip && enhanceControls.motion && enhanceControls.style && enhanceControls.ppt && enhanceControls.health && enhanceControls.statusText,
  JSON.stringify(enhanceControls));
await evaluate(`(() => {
  const ppt = document.querySelector('#set-ppt-storyboard');
  ppt.value = 'false';
  ppt.dispatchEvent(new Event('change', { bubbles: true }));
  const motion = document.querySelector('#set-motion');
  motion.value = 'basic';
  motion.dispatchEvent(new Event('change', { bubbles: true }));
  [...document.querySelectorAll('button')].find(b => /保存设置/.test(b.textContent))?.click();
  return true;
})()`);
await sleep(2200);
const savedSettings = await api('/api/bootstrap');
check('全局设置保存 pptStoryboard/motion 且派生旧字段', savedSettings.settings?.render?.pptStoryboard === false
  && savedSettings.settings?.render?.motion === 'basic'
  && savedSettings.settings?.render?.illustrationMotion === true,
  JSON.stringify({ ppt: savedSettings.settings?.render?.pptStoryboard, motion: savedSettings.settings?.render?.motion, legacy: savedSettings.settings?.render?.illustrationMotion }));
await goto(BASE + '/settings', 2000);
const persisted = JSON.parse(await evaluate(`JSON.stringify({ ppt: document.querySelector('#set-ppt-storyboard')?.value, motion: document.querySelector('#set-motion')?.value })`));
check('设置页刷新后保持保存值', persisted.ppt === 'false' && persisted.motion === 'basic', JSON.stringify(persisted));
await evaluate(`(() => {
  const ppt = document.querySelector('#set-ppt-storyboard');
  ppt.value = 'true';
  ppt.dispatchEvent(new Event('change', { bubbles: true }));
  const motion = document.querySelector('#set-motion');
  motion.value = 'rich';
  motion.dispatchEvent(new Event('change', { bubbles: true }));
  [...document.querySelectorAll('button')].find(b => /保存设置/.test(b.textContent))?.click();
  return true;
})()`);
await sleep(1800);

// 16. T-49 项目级覆盖：继承/显式覆盖/清除与状态展示
await goto(`${BASE}/projects/${projectId}`, 2600);
const projectSummary = await evaluate(`/data-effective-row="motion"/.test(document.body.outerHTML) && /data-effective-row="lipSync"/.test(document.body.outerHTML)`);
check('项目页展示有效增强状态与来源', projectSummary);
await evaluate(`document.querySelector('[data-action="project-settings"]')?.click()`);
await sleep(900);
const modalBody = JSON.parse(await evaluate(`JSON.stringify({
  open: !!document.querySelector('[data-project-enhancements]'),
  controls: ['ps-lip-sync', 'ps-motion', 'ps-motion-style', 'ps-ppt-storyboard'].every(id => !!document.getElementById(id)),
  inherit: [...document.querySelectorAll('#ps-motion option')].some(o => o.value === '' && /继承全局/.test(o.textContent)),
  summary: /当前生效状态|项目/.test(document.querySelector('[data-modal]')?.innerText || document.body.innerText)
})`));
check('项目设置展示增强控件/继承/生效状态', modalBody.open && modalBody.controls && modalBody.inherit && modalBody.summary, JSON.stringify(modalBody));
await evaluate(`(() => {
  document.querySelector('#ps-motion').value = 'basic';
  document.querySelector('#ps-motion').dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector('#ps-ppt-storyboard').value = 'false';
  document.querySelector('#ps-ppt-storyboard').dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector('[data-modal-action="1"]')?.click();
  return true;
})()`);
await sleep(1800);
let projectDetail = await api(`/api/projects/${projectId}`);
check('项目级覆盖写入并优先于全局', projectDetail.project.renderOverrides?.motion === 'basic'
  && projectDetail.project.renderOverrides?.pptStoryboard === false
  && projectDetail.effectiveEnhancements?.effective?.motion === 'basic'
  && projectDetail.effectiveEnhancements?.sources?.motion === 'project'
  && projectDetail.effectiveEnhancements?.sources?.pptStoryboard === 'project',
  JSON.stringify({ overrides: projectDetail.project.renderOverrides, sources: projectDetail.effectiveEnhancements?.sources }));
await evaluate(`document.querySelector('[data-action="project-settings"]')?.click()`);
await sleep(700);
await evaluate(`(() => {
  for (const id of ['ps-motion', 'ps-ppt-storyboard']) {
    const select = document.getElementById(id);
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  document.querySelector('[data-modal-action="1"]')?.click();
  return true;
})()`);
await sleep(1600);
projectDetail = await api(`/api/projects/${projectId}`);
check('项目继承全局清除 override 后回落', !projectDetail.project.renderOverrides?.motion
  && !projectDetail.project.renderOverrides?.pptStoryboard
  && projectDetail.effectiveEnhancements?.effective?.motion === 'rich'
  && projectDetail.effectiveEnhancements?.sources?.motion === 'global',
  JSON.stringify({ overrides: projectDetail.project.renderOverrides, effective: projectDetail.effectiveEnhancements?.effective }));

// 17. 控制台干净
check('无前端异常', problems.length === 0, problems.slice(0, 3).join(' | '));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed — screenshots in ${OUT}`);
socket.close();
process.exit(failed.length ? 1 : 0);
