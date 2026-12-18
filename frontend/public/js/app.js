import { api, connectEvents, setCsrfToken } from './api.js';
import { icon, debounce } from './util.js';
import { toast } from './ui.js';
import { dashboardView } from './views/dashboard.js';
import { createView } from './views/create.js';
import { batchView } from './views/batch.js';
import { liveView } from './views/live.js';
import { projectsView } from './views/projects.js';
import { projectView } from './views/project.js';
import { publishView } from './views/publish.js';
import { libraryView } from './views/library.js';
import { jobsView } from './views/jobs.js';
import { settingsView } from './views/settings.js';
import { usersView } from './views/users.js';

export const state = {
  boot: null,
  projects: [],
  jobs: [],
  scheduledPlans: null,
  auth: null,
  user: null,
  startTime: Date.now(),
};

const routes = [
  { match: /^\/$/, view: dashboardView, nav: 'home', title: '工作台' },
  { match: /^\/create$/, view: createView, nav: 'create', title: '新建口播' },
  { match: /^\/batch$/, view: batchView, nav: 'batch', title: '批量排产' },
  { match: /^\/live$/, view: liveView, nav: 'live', title: '实时演播' },
  { match: /^\/projects$/, view: projectsView, nav: 'projects', title: '作品库' },
  { match: /^\/projects\/([^/]+)$/, view: projectView, nav: 'projects', title: '项目详情' },
  { match: /^\/publish$/, view: publishView, nav: 'publish', title: '发布台' },
  { match: /^\/library$/, view: libraryView, nav: 'library', title: '素材库' },
  { match: /^\/jobs$/, view: jobsView, nav: 'jobs', title: '任务中心' },
  { match: /^\/users$/, view: usersView, nav: 'users', title: '用户管理' },
  { match: /^\/settings$/, view: settingsView, nav: 'settings', title: '设置' },
];

const appEl = document.getElementById('app');
const viewEl = document.getElementById('view');
const sidebarEl = document.getElementById('sidebar');
const topbarEl = document.getElementById('topbar');

let currentView = null;
let currentNav = 'home';

export function navigate(path, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', path);
  else history.pushState({}, '', path);
  void renderRoute();
}

export async function refreshBoot() {
  const boot = await api.bootstrap();
  applyBoot(boot);
  renderShell();
}

function applyBoot(boot) {
  state.boot = boot;
  state.projects = boot.items || state.projects;
  if (Array.isArray(boot.scheduledPlans)) state.scheduledPlans = boot.scheduledPlans;
}

function navItem(id, href, iconName, label, badge = '') {
  const active = currentNav === id;
  return `<a class="nav__item ${active ? 'is-active' : ''}" href="${href}" data-nav="${id}">
    ${icon(iconName)}
    <span class="label">${label}</span>
    ${badge ? `<span class="nav__badge ${badge.live ? 'nav__badge--live' : ''}">${badge.text}</span>` : ''}
  </a>`;
}

function renderShell() {
  const boot = state.boot;
  if (!boot) return;
  const projects = state.projects || [];
  const done = projects.filter((project) => project.status === 'done').length;
  const running = (state.jobs || []).filter((job) => job.status === 'running' || job.status === 'queued').length;
  const scheduled = boot.stats?.plans?.scheduled || 0;
  const health = boot.health || {};
  const user = state.user || { username: 'local', role: 'admin', displayName: '本地主理人' };
  const roleLabel = { admin: '管理员', editor: '编辑', viewer: '查看' }[user.role] || user.role;
  const canWrite = ['admin', 'editor'].includes(user.role);
  const canAdmin = user.role === 'admin';
  const localTts = health.tts?.local || { available: health.tts?.sapi, provider: health.tts?.sapi ? 'sapi' : 'none' };
  const engineRows = [
    { label: 'FFmpeg 渲染', ok: health.ffmpeg?.ok, text: health.ffmpeg?.ok ? '就绪' : '缺失' },
    { label: 'Edge 神经音色', ok: health.tts?.edge, text: health.tts?.edge ? '可用' : '离线' },
    { label: '本地离线语音', ok: localTts.available, text: localTts.available ? (localTts.provider === 'espeak' ? 'espeak-ng' : '系统语音') : '不可用' },
    { label: 'AI 脚本引擎', ok: health.llm?.configured || true, text: health.llm?.configured ? health.llm.model : '本地规则' },
  ];

  sidebarEl.innerHTML = `
    <a class="brand" href="/" data-link>
      <span class="brand__mark">
        <svg viewBox="0 0 24 24"><path d="M5 14v-4M9.5 18V6M14 20V4M18.5 15V9"/></svg>
      </span>
      <span class="brand__text">
        <span class="brand__name">口播工场</span>
        <span class="brand__tag">VoiceStage</span>
      </span>
    </a>
    <nav class="nav">
      <div class="nav__label">工作区</div>
      ${navItem('home', '/', 'home', '工作台')}
      ${canWrite ? navItem('create', '/create', 'spark', '新建口播') : ''}
      ${canWrite ? navItem('batch', '/batch', 'layers', '批量排产') : ''}
      ${canWrite ? navItem('live', '/live', 'bolt', '实时演播') : ''}
      ${navItem('projects', '/projects', 'film', '作品库', { text: String(projects.length) })}
      ${navItem('publish', '/publish', 'calendar', '发布台', scheduled ? { text: String(scheduled), live: true } : '')}
      ${navItem('library', '/library', 'library', '素材库')}
      ${navItem('jobs', '/jobs', 'list', '任务中心', running ? { text: String(running), live: true } : '')}
    </nav>
    <div class="sidebar__foot">
      <div class="engine-card">
        <div class="engine-card__title">本地引擎</div>
        ${engineRows.map((row) => `<div class="engine-row">
          <span class="dot ${row.ok ? 'dot--ok' : 'dot--off'}"></span>
          <span>${row.label}</span><span>${row.text}</span>
        </div>`).join('')}
        <div class="engine-row" style="margin-top:6px;border-top:1px solid var(--line);padding-top:8px">
          <span class="dot dot--warn"></span><span>数字人驱动</span><span>${health.driver?.provider && health.driver.provider !== 'local' ? (health.driver.provider === 'http' ? 'HTTP 驱动' : '本地命令') : health.wav2lip?.ready ? '2D / 照片' : health.animation?.ready ? '2D 动画' : '静态合成'}</span>
        </div>
      </div>
      ${canAdmin ? navItem('users', '/users', 'user', '用户管理') : ''}
      ${canAdmin ? navItem('settings', '/settings', 'settings', '设置') : ''}
    </div>`;

  topbarEl.innerHTML = `
    <div class="topbar__crumbs">
      ${icon('home', 'icon--sm')}
      <span>口播工场</span>
      <span style="opacity:.5">/</span>
      <b id="crumb-title">${routeTitle()}</b>
    </div>
    <div class="topbar__spacer"></div>
    <div class="topbar__actions">
      <span class="badge badge--muted" title="所有渲染在本机完成">${icon('bolt', 'icon--sm')} 本地出片</span>
      ${canWrite ? `<a class="btn btn--primary btn--sm" href="/create" data-link>${icon('plus', 'icon--sm')} 新建口播</a>` : ''}
      <div class="profile">
        <div class="profile__avatar">VS</div>
        <div class="profile__meta">
          <div class="profile__name">${escapeHtml(user.displayName || user.username)}</div>
          <div class="profile__role">${roleLabel}</div>
        </div>
      </div>
      <button class="btn btn--ghost btn--sm" data-action="logout" title="退出登录">${icon('x', 'icon--sm')} 退出</button>
    </div>`;
  topbarEl.querySelector('[data-action="logout"]')?.addEventListener('click', async () => {
    try { await api.logout(); } catch { /* ignore */ }
    setCsrfToken('');
    location.reload();
  });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function routeTitle() {
  const path = location.pathname;
  const route = routes.find((item) => item.match.test(path));
  if (route) return route.title;
  return '工作台';
}

function setActiveNav(id) {
  currentNav = id;
  for (const link of sidebarEl.querySelectorAll('[data-nav]')) {
    link.classList.toggle('is-active', link.dataset.nav === id);
  }
  const crumb = document.getElementById('crumb-title');
  if (crumb) crumb.textContent = routeTitle();
}

async function renderRoute() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const route = routes.find((item) => item.match.test(path)) || routes[0];
  const match = path.match(route.match);
  const params = match ? match.slice(1) : [];
  stopCurrentPreview();
  currentView = null;
  viewEl.innerHTML = `<div class="boot"><div class="boot__mark"></div><p>正在载入…</p></div>`;
  const ctx = {
    state,
    params,
    navigate,
    refresh: () => renderRoute(),
    reloadBoot: async () => {
      const boot = await api.bootstrap();
      applyBoot(boot);
      renderShell();
    },
  };
  try {
    const result = await route.view(ctx);
    if (!result) return;
    viewEl.innerHTML = result.html;
    currentView = result;
    result.mount?.(viewEl, ctx);
    setActiveNav(route.nav);
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  } catch (error) {
    console.error(error);
    viewEl.innerHTML = `<div class="empty" style="margin-top:40px">
      <div class="empty__icon">${icon('alert', 'icon--lg')}</div>
      <h3>页面加载失败</h3>
      <p>${error.message || '未知错误'}</p>
      <button class="btn btn--ghost" data-action="retry">重新加载</button>
    </div>`;
    viewEl.querySelector('[data-action="retry"]')?.addEventListener('click', () => renderRoute());
  }
}

function stopCurrentPreview() {
  if (currentView?.destroy) currentView.destroy();
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
}

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-link]');
  if (link && link.getAttribute('href')?.startsWith('/')) {
    event.preventDefault();
    navigate(link.getAttribute('href'));
  }
});

window.addEventListener('popstate', () => void renderRoute());

const handleEvent = debounce(async (payload) => {
  if (!state.boot) return;
  if (payload.event === 'job') {
    const job = payload.payload;
    const index = state.jobs.findIndex((item) => item.id === job.id);
    if (index >= 0) state.jobs[index] = job;
    else state.jobs.unshift(job);
    if (currentView?.onEvent) currentView.onEvent(payload);
    if (location.pathname.startsWith('/jobs')) {
      renderShell();
    }
    if (currentView?.softRefresh) currentView.softRefresh();
  }
  if (payload.event === 'project') {
    const project = payload.payload;
    const index = state.projects.findIndex((item) => item.id === project.id);
    if (index >= 0) state.projects[index] = project;
    else state.projects.unshift(project);
    if (currentView?.onEvent) currentView.onEvent(payload);
  }
}, 160);

function applyAuth(auth) {
  state.auth = auth;
  state.user = auth?.user || null;
  setCsrfToken(auth?.csrfToken || '');
  document.body.dataset.role = auth?.user?.role || '';
}

function showLogin(message = '') {
  sidebarEl.style.display = 'none';
  topbarEl.style.display = 'none';
  appEl.style.display = 'block';
  appEl.classList.add('auth-active');
  viewEl.innerHTML = `<div class="auth-screen" style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px">
    <form id="login-form" class="panel" style="width:min(380px,100%);padding:28px;display:flex;flex-direction:column;gap:14px">
      <div>
        <div style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--text-2);margin-bottom:4px">VoiceStage</div>
        <h2 style="margin:0;font-size:22px">登录口播工场</h2>
        <p style="margin:6px 0 0;font-size:13px;color:var(--text-2)">使用管理员分配的账号登录</p>
      </div>
      <div class="field"><label class="field__label" for="login-user">用户名</label><input class="input" id="login-user" name="username" autocomplete="username" required></div>
      <div class="field"><label class="field__label" for="login-pass">密码</label><input class="input" id="login-pass" name="password" type="password" autocomplete="current-password" required></div>
      <div id="login-error" style="color:var(--danger,#ff6b6b);font-size:13px;min-height:18px">${escapeHtml(message)}</div>
      <button class="btn btn--primary" type="submit" id="login-submit">登录</button>
    </form>
  </div>`;
  const form = viewEl.querySelector('#login-form');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const username = viewEl.querySelector('#login-user').value.trim();
    const password = viewEl.querySelector('#login-pass').value;
    const errorEl = viewEl.querySelector('#login-error');
    const button = viewEl.querySelector('#login-submit');
    if (button) { button.disabled = true; button.textContent = '登录中…'; }
    try {
      const result = await api.login(username, password);
      setCsrfToken(result.csrfToken || '');
      location.reload();
    } catch (error) {
      if (errorEl) errorEl.textContent = error.message || '登录失败';
      if (button) { button.disabled = false; button.textContent = '登录'; }
    }
  });
}

function showBootError(error) {
  sidebarEl.style.display = '';
  topbarEl.style.display = '';
  appEl.style.display = '';
  viewEl.innerHTML = `<div class="empty" style="margin-top:40px">
    <div class="empty__icon">${icon('alert', 'icon--lg')}</div>
    <h3>无法连接本地服务</h3>
    <p>${escapeHtml(error.message || '')}</p>
    <button class="btn btn--primary" onclick="location.reload()">重试</button>
  </div>`;
}

async function boot() {
  try {
    const auth = await api.me();
    applyAuth(auth);
  } catch (error) {
    if (error.status === 401) {
      showLogin(error.message === '未登录' ? '' : error.message);
      return;
    }
    showBootError(error);
    return;
  }
  try {
    const [bootData, jobs] = await Promise.all([api.bootstrap(), api.jobs()]);
    applyBoot(bootData);
    state.jobs = jobs.items;
    renderShell();
    connectEvents((payload) => {
      if (payload.event === 'job') {
        const job = payload.payload;
        const index = state.jobs.findIndex((item) => item.id === job.id);
        if (index >= 0) state.jobs[index] = job;
        else state.jobs.unshift(job);
        if (currentView?.onEvent) currentView.onEvent(payload);
        else handleEvent(payload);
        if (currentView?.softRefresh) currentView.softRefresh();
        return;
      }
      if (payload.event === 'project') {
        const project = payload.payload;
        const index = state.projects.findIndex((item) => item.id === project.id);
        if (index >= 0) state.projects[index] = project;
        else state.projects.unshift(project);
        if (currentView?.onEvent) currentView.onEvent(payload);
      }
    });
    await renderRoute();
  } catch (error) {
    if (error.status === 401) {
      showLogin();
      return;
    }
    showBootError(error);
  }
}

window.addEventListener('devflow:unauthorized', () => showLogin('登录已过期，请重新登录'));
window.addEventListener('error', (event) => {
  if (event.message && !event.message.includes('ResizeObserver')) {
    console.error(event.error || event.message);
  }
});

export { renderShell, renderRoute, appEl, toast };
void boot();
