import { api } from '../api.js';
import { confirmDialog, modal, toast } from '../ui.js';
import { esc, fmtDuration, fmtRelative, icon } from '../util.js';

const PLATFORM_COLOR = { 抖音: '#FF5A3C', 视频号: '#4FD1A0', 小红书: '#FF7AB6', 快手: '#E8B44C', B站: '#5AA9FF' };
const STATUS_META = {
  scheduled: { label: '待发布', cls: 'badge--gold' },
  published: { label: '已发布', cls: 'badge--green' },
  canceled: { label: '已取消', cls: 'badge--muted' },
};

const SENTENCE_STYLE_LABELS = { balanced: '均衡句式', short: '短句', story: '叙事' };
const GOLDEN_LABELS = { low: '金句少', medium: '金句适中', high: '金句高密度' };
const TONE_OPTIONS = ['干货', '犀利', '温柔', '幽默'];

function accountStyle(account) {
  return account?.style || { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium', language: 'zh' };
}

function styleText(style) {
  const language = style.language === 'en' ? 'English' : '中文';
  return `${language} · ${style.tone} · ${SENTENCE_STYLE_LABELS[style.sentenceStyle] || style.sentenceStyle} · ${GOLDEN_LABELS[style.goldenLineDensity] || style.goldenLineDensity}`;
}

let tab = 'calendar';
let cursor = startOfMonth(new Date());
let selectedKey = dateKey(new Date());
let rangeDays = 30;

function pad(value) {
  return String(value).padStart(2, '0');
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function keyOfIso(iso) {
  return iso ? dateKey(new Date(iso)) : '';
}

function fmtNum(value) {
  const n = Number(value) || 0;
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(n);
}

function fmtPercent(value, digits = 1) {
  return `${((Number(value) || 0) * 100).toFixed(digits)}%`;
}

function formatDateTime(iso) {
  const date = new Date(iso);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toLocalInput(iso) {
  const date = iso ? new Date(iso) : new Date(Date.now() + 86400000);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultScheduleTime() {
  const date = new Date(Date.now() + 86400000);
  date.setHours(20, 0, 0, 0);
  return toLocalInput(date.toISOString());
}

function platformDot(platform) {
  return `<span class="dot" style="background:${PLATFORM_COLOR[platform] || '#8f8b83'};box-shadow:none"></span>`;
}

function planChip(plan) {
  const meta = STATUS_META[plan.status] || STATUS_META.scheduled;
  return `<div class="cal-chip ${plan.status === 'published' ? 'is-published' : ''}" title="${esc(plan.title)}">
    ${platformDot(plan.platform)}
    <span>${esc(plan.title.length > 10 ? plan.title.slice(0, 10) + '…' : plan.title)}</span>
  </div>`;
}

function calendarMarkup(plans) {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7; // Monday first
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();
  const cells = [];
  const byDay = new Map();
  for (const plan of plans) {
    const key = keyOfIso(plan.scheduledAt);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(plan);
  }

  for (let index = 0; index < firstWeekday; index++) {
    const day = prevMonthDays - firstWeekday + index + 1;
    cells.push(`<div class="cal-cell is-muted"><span class="cal-day">${day}</span></div>`);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${year}-${pad(month + 1)}-${pad(day)}`;
    const dayPlans = byDay.get(key) || [];
    const isToday = key === dateKey(new Date());
    cells.push(`<div class="cal-cell ${key === selectedKey ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}" data-day="${key}">
      <span class="cal-day">${day}</span>
      <div class="cal-chips">
        ${dayPlans.slice(0, 2).map(planChip).join('')}
        ${dayPlans.length > 2 ? `<span class="cal-more">+${dayPlans.length - 2}</span>` : ''}
      </div>
    </div>`);
  }
  const trailing = (7 - ((firstWeekday + daysInMonth) % 7)) % 7;
  for (let index = 1; index <= trailing; index++) {
    cells.push(`<div class="cal-cell is-muted"><span class="cal-day">${index}</span></div>`);
  }

  const monthPlans = plans.filter((plan) => {
    const date = new Date(plan.scheduledAt);
    return date.getFullYear() === year && date.getMonth() === month;
  });
  const monthPublished = monthPlans.filter((plan) => plan.status === 'published').length;
  const monthScheduled = monthPlans.filter((plan) => plan.status === 'scheduled').length;

  return `<div class="panel cal-panel">
    <div class="panel__head cal-head">
      <div style="display:flex;align-items:center;gap:8px">
        <button class="btn btn--icon btn--sm btn--ghost" data-month="-1" aria-label="上个月">${icon('arrow-left', 'icon--sm')}</button>
        <b style="font-size:15px;margin:0 6px">${year} 年 ${month + 1} 月</b>
        <button class="btn btn--icon btn--sm btn--ghost" data-month="1" aria-label="下个月">${icon('arrow-right', 'icon--sm')}</button>
        <button class="link-btn" data-month="today" style="margin-left:6px">回到本月</button>
      </div>
      <span class="tiny faint">本月已发布 ${monthPublished} 条 · 待发布 ${monthScheduled} 条</span>
    </div>
    <div class="cal-weekdays">
      ${['一', '二', '三', '四', '五', '六', '日'].map((label) => `<span>周${label}</span>`).join('')}
    </div>
    <div class="cal-grid">${cells.join('')}</div>
  </div>`;
}

function planCard(plan) {
  const meta = STATUS_META[plan.status] || STATUS_META.scheduled;
  const metric = plan.metric;
  return `<div class="plan-card">
    <div class="plan-card__top">
      <span class="plan-card__time mono">${new Date(plan.scheduledAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
      <span class="badge ${meta.cls}">${meta.label}</span>
      <span class="tiny faint" style="margin-left:auto">${esc(plan.platform)} · ${esc(plan.accountName || '未指定账号')}</span>
    </div>
    <div class="plan-card__title">${esc(plan.title)}</div>
    ${metric ? `<div class="plan-card__stats">
      <span><b>${fmtNum(metric.views)}</b> 播放</span>
      <span><b>${fmtNum(metric.likes)}</b> 点赞</span>
      <span><b>${fmtPercent(metric.completionRate, 0)}</b> 完播</span>
      <span><b>+${metric.followerGain}</b> 粉丝</span>
    </div>` : `<div class="plan-card__meta">${esc(plan.body || '').slice(0, 60)}</div>`}
    <div class="plan-card__actions">
      ${plan.status === 'scheduled' ? `<button class="btn btn--sm btn--soft" data-plan-publish="${plan.id}">${icon('send', 'icon--sm')} 标记已发布</button>` : ''}
      <button class="btn btn--sm btn--ghost" data-plan-metrics="${plan.id}">${icon('chart', 'icon--sm')} 回填数据</button>
      <button class="btn btn--icon btn--sm btn--ghost" data-plan-edit="${plan.id}" title="编辑">${icon('edit', 'icon--sm')}</button>
      <a class="btn btn--icon btn--sm btn--ghost" href="${api.exportPlanUrl(plan.id)}" title="导出发布包">${icon('download', 'icon--sm')}</a>
      <button class="btn btn--icon btn--sm btn--ghost" data-plan-delete="${plan.id}" title="删除">${icon('trash', 'icon--sm')}</button>
    </div>
  </div>`;
}

function dayPanel(plans) {
  const list = plans.filter((plan) => keyOfIso(plan.scheduledAt) === selectedKey)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  const date = new Date(`${selectedKey}T00:00:00`);
  return `<div class="panel">
    <div class="panel__head">
      <div>
        <div class="h3">${date.getMonth() + 1} 月 ${date.getDate()} 日 · 周${'日一二三四五六'[date.getDay()]}</div>
        <div class="tiny faint">${list.length ? `${list.length} 条计划` : '这一天还没有安排'}</div>
      </div>
      <button class="btn btn--sm btn--primary" data-new-plan="${selectedKey}">${icon('plus', 'icon--sm')} 安排</button>
    </div>
    <div class="panel__body" style="display:flex;flex-direction:column;gap:10px">
      ${list.length ? list.map(planCard).join('') : `<div class="empty" style="padding:28px 16px">
        <div class="empty__icon">${icon('calendar', 'icon--lg')}</div>
        <h3>暂无发布计划</h3>
        <p>选一条已完成的成片，把它排进日历，到点复制文案发布。</p>
      </div>`}
    </div>
  </div>`;
}

function upcomingPanel(plans) {
  const upcoming = plans
    .filter((plan) => plan.status === 'scheduled' && new Date(plan.scheduledAt).getTime() >= Date.now() - 3600_000)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())
    .slice(0, 5);
  return `<div class="panel">
    <div class="panel__head"><div class="h3">即将发布</div><span class="badge badge--muted">${upcoming.length}</span></div>
    <div class="panel__body" style="display:flex;flex-direction:column;gap:9px">
      ${upcoming.length ? upcoming.map((plan) => `<button class="upcoming-row" data-jump="${keyOfIso(plan.scheduledAt)}">
        <span class="upcoming-row__time mono">${formatDateTime(plan.scheduledAt)}</span>
        <span class="upcoming-row__title">${esc(plan.title)}</span>
        <span class="badge ${STATUS_META[plan.status].cls}">${plan.platform}</span>
      </button>`).join('') : '<p class="small muted">没有待发布的计划。先安排一条，让账号保持节奏。</p>'}
    </div>
  </div>`;
}

function accountsMarkup(accounts, plans) {
  const countOf = (accountId) => plans.filter((plan) => plan.accountId === accountId).length;
  return `<div>
    <div class="toolbar">
      <span class="small muted">管理矩阵账号，把成片排到对应账号的发布日历。</span>
      <div class="toolbar__spacer"></div>
      <button class="btn btn--primary btn--sm" data-action="new-account">${icon('plus', 'icon--sm')} 添加账号</button>
    </div>
    <div class="grid-3">
      ${accounts.map((account) => `<div class="panel account-card">
        <div class="account-card__top">
          <span class="account-card__platform" style="--pc:${PLATFORM_COLOR[account.platform] || '#8f8b83'}">${esc(account.platform)}</span>
          <span class="badge ${account.status === 'paused' ? 'badge--muted' : 'badge--green'}">${account.status === 'paused' ? '暂停' : '运营中'}</span>
        </div>
        <div class="account-card__name">${esc(account.name)}</div>
        <div class="account-card__handle">${esc(account.handle)}</div>
        <div class="account-card__stats">
          <span><b>${fmtNum(account.followers)}</b> 粉丝</span>
          <span><b>${countOf(account.id)}</b> 条计划</span>
        </div>
        <p class="tiny faint" style="margin-top:6px">${esc(account.note || '—')}</p>
        <p class="tiny faint">内容配方：${esc(styleText(accountStyle(account)))}</p>
        <div style="display:flex;gap:6px;margin-top:10px">
          <button class="btn btn--sm btn--ghost" data-account-edit="${account.id}">${icon('edit', 'icon--sm')} 编辑</button>
          <button class="btn btn--icon btn--sm btn--ghost" data-account-delete="${account.id}" title="删除">${icon('trash', 'icon--sm')}</button>
        </div>
      </div>`).join('')}
    </div>
  </div>`;
}

function viewsChart(series) {
  const width = 720;
  const height = 190;
  const padding = { top: 18, right: 12, bottom: 26, left: 34 };
  const max = Math.max(1, ...series.map((point) => point.views));
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const barWidth = Math.max(3, innerWidth / series.length - 3);
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const y = padding.top + innerHeight * ratio;
    return `<line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="rgba(255,255,255,.06)" stroke-width="1"/>
      <text x="6" y="${y + 3}" fill="#6b6862" font-size="9">${fmtNum(Math.round(max * (1 - ratio)))}</text>`;
  }).join('');
  const labelStep = Math.max(1, Math.ceil(series.length / 7));
  const labels = series.map((point, index) => index % labelStep === 0
    ? `<text x="${(padding.left + (innerWidth / series.length) * (index + 0.5)).toFixed(1)}" y="${height - 8}" fill="#6b6862" font-size="9" text-anchor="middle">${point.label}</text>`
    : '').join('');
  const bars = series.map((point, index) => {
    const barHeight = Math.max(point.views > 0 ? 2 : 0.6, (point.views / max) * innerHeight);
    const x = padding.left + (innerWidth / series.length) * index + 1.5;
    const y = padding.top + innerHeight - barHeight;
    const color = point.views > 0 ? (index === series.length - 1 ? '#FF8A5C' : '#FF5A3C') : 'rgba(255,255,255,.07)';
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${barHeight.toFixed(1)}" rx="2" fill="${color}" opacity="${point.views > 0 ? 0.9 : 1}">
      <title>${point.label} · ${point.views} 播放 · ${point.count} 条</title>
    </rect>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" class="line-chart" preserveAspectRatio="none">
    ${gridLines}${bars}${labels}
  </svg>`;
}

function analyticsMarkup(data) {
  const summary = data.summary;
  const maxViews = Math.max(1, ...data.byPlatform.map((item) => item.views));
  return `<div>
    <div class="toolbar">
      <span class="small muted">回填的播放、互动与涨粉数据会聚合成下面的复盘视图。</span>
      <div class="toolbar__spacer"></div>
      <div class="segmented">
        ${[7, 30, 90].map((days) => `<button class="${rangeDays === days ? 'is-active' : ''}" data-range="${days}">近 ${days} 天</button>`).join('')}
      </div>
    </div>
    <div class="grid-4">
      <div class="stat"><div class="stat__label">播放量</div><div class="stat__value mono">${fmtNum(summary.views)}</div><div class="stat__foot">${summary.published} 条已发布</div></div>
      <div class="stat"><div class="stat__label">互动率</div><div class="stat__value mono">${fmtPercent(summary.engagementRate)}</div><div class="stat__foot">赞评藏转 / 播放</div></div>
      <div class="stat"><div class="stat__label">平均完播</div><div class="stat__value mono">${fmtPercent(summary.avgCompletion, 0)}</div><div class="stat__foot">按播放加权</div></div>
      <div class="stat"><div class="stat__label">新增粉丝</div><div class="stat__value mono">+${fmtNum(summary.followers)}</div><div class="stat__foot">每万播放涨粉 ${summary.views ? ((summary.followers / summary.views) * 10000).toFixed(0) : 0} 人</div></div>
    </div>
    <div class="panel" style="margin-top:14px">
      <div class="panel__head"><div class="h3">播放趋势</div><span class="tiny faint">近 ${data.days} 天 · 按发布日统计</span></div>
      <div class="panel__body">${viewsChart(data.series)}</div>
    </div>
    <div class="grid-2" style="margin-top:14px">
      <div class="panel">
        <div class="panel__head"><div class="h3">平台表现</div></div>
        <div class="panel__body" style="display:flex;flex-direction:column;gap:14px">
          ${data.byPlatform.length ? data.byPlatform.map((item) => `<div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px">
              <span>${platformDot(item.platform)} ${esc(item.platform)} <span class="faint">· ${item.count} 条</span></span>
              <span class="mono">${fmtNum(item.views)} 播放 · 互动 ${fmtPercent(item.engagementRate)}</span>
            </div>
            <div class="progress"><div class="progress__bar" style="width:${(item.views / maxViews) * 100}%;background:${PLATFORM_COLOR[item.platform]}"></div></div>
          </div>`).join('') : '<p class="small muted">暂无已发布数据。</p>'}
        </div>
      </div>
      <div class="panel">
        <div class="panel__head"><div class="h3">账号矩阵</div></div>
        <div class="panel__body" style="display:flex;flex-direction:column;gap:9px">
          ${data.byAccount.length ? data.byAccount.map((item) => `<div style="display:flex;align-items:center;gap:9px;font-size:12.5px">
            <span>${platformDot(item.platform)}</span>
            <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.accountName)}</span>
            <span class="mono">${fmtNum(item.views)}</span>
            <span class="faint tiny">${item.count} 条</span>
          </div>`).join('') : '<p class="small muted">还没有账号数据。</p>'}
        </div>
      </div>
    </div>
    <div class="grid-2" style="margin-top:14px">
      <div class="panel">
        <div class="panel__head"><div class="h3">Top 作品</div><span class="tiny faint">按播放排序</span></div>
        <div class="panel__body" style="display:flex;flex-direction:column;gap:8px">
          ${data.top.length ? data.top.map((item, index) => `<a class="top-work" href="/projects/${item.projectId}" data-link>
            <span class="top-work__rank">${String(index + 1).padStart(2, '0')}</span>
            <span class="top-work__cover" style="background-image:url('${esc(item.cover)}')"></span>
            <span class="top-work__title">${esc(item.title)}</span>
            <span class="tiny faint">${esc(item.platform)}</span>
            <span class="mono small">${fmtNum(item.views)}</span>
          </a>`).join('') : '<p class="small muted">暂无作品数据。</p>'}
        </div>
      </div>
      <div class="panel">
        <div class="panel__head"><div class="h3">复盘洞察</div><span class="badge badge--accent">${icon('spark', 'icon--sm')} 自动</span></div>
        <div class="panel__body" style="display:flex;flex-direction:column;gap:10px">
          ${data.insights.map((text) => `<div style="display:flex;gap:9px;font-size:12.5px;line-height:1.65;color:var(--text-2)">
            <span class="accent">·</span><span>${esc(text)}</span>
          </div>`).join('')}
        </div>
      </div>
    </div>
  </div>`;
}

export async function publishView(ctx) {
  const [plansRes, accountsRes, projectsRes] = await Promise.all([api.plans(), api.accounts(), api.projects()]);
  const plans = plansRes.items;
  const accounts = accountsRes.items;
  const projects = projectsRes.items;
  ctx.state.projects = projects;
  const analytics = tab === 'analytics' ? await api.analytics(rangeDays) : null;

  const scheduledCount = plans.filter((plan) => plan.status === 'scheduled').length;
  const publishedCount = plans.filter((plan) => plan.status === 'published').length;

  const html = `<div>
    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow">发布台</div>
        <h1>把成片排进日历，让数据说话</h1>
        <p>${plans.length} 条发布计划 · ${scheduledCount} 条待发布 · ${publishedCount} 条已回填数据</p>
      </div>
      <div class="page-actions">
        <button class="btn btn--primary" data-action="new-plan">${icon('plus', 'icon--sm')} 安排发布</button>
      </div>
    </div>
    <div class="tabs" style="margin-bottom:18px">
      <button class="tab ${tab === 'calendar' ? 'is-active' : ''}" data-pub-tab="calendar">发布排期</button>
      <button class="tab ${tab === 'accounts' ? 'is-active' : ''}" data-pub-tab="accounts">账号矩阵</button>
      <button class="tab ${tab === 'analytics' ? 'is-active' : ''}" data-pub-tab="analytics">数据复盘</button>
    </div>
    ${tab === 'calendar'
      ? `<div class="publish-layout">
          ${calendarMarkup(plans)}
          <div class="side-stack">${dayPanel(plans)}${upcomingPanel(plans)}</div>
        </div>`
      : tab === 'accounts'
        ? accountsMarkup(accounts, plans)
        : analyticsMarkup(analytics)}
  </div>`;

  function openPlanModal(plan = null, presetDate = selectedKey, presetProjectId = '') {
    const doneProjects = projects.filter((project) => project.status === 'done');
    const initialProject = plan
      ? projects.find((item) => item.id === plan.projectId)
      : doneProjects.find((item) => item.id === presetProjectId) || doneProjects[0];
    const publish = initialProject?.publish;
    const body = `<div style="display:flex;flex-direction:column;gap:14px">
      <div class="field">
        <label class="field__label">选择成片 <span>仅列出已渲染完成的项目</span></label>
        <select class="select" id="pf-project" ${plan ? 'disabled' : ''}>
          ${doneProjects.map((project) => `<option value="${project.id}" ${initialProject?.id === project.id ? 'selected' : ''}>${esc(project.title)}</option>`).join('')}
        </select>
      </div>
      <div class="inline-fields">
        <div class="field">
          <label class="field__label">发布账号</label>
          <select class="select" id="pf-account">
            ${accounts.map((account) => `<option value="${account.id}" ${(plan ? plan.accountId === account.id : account.platform === initialProject?.platform) ? 'selected' : ''}>${esc(account.platform)} · ${esc(account.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field__label">发布时间</label>
          <input class="input" id="pf-time" type="datetime-local" value="${plan ? toLocalInput(plan.scheduledAt) : toLocalInput(`${presetDate}T20:00:00`)}" />
        </div>
      </div>
      <div class="field">
        <label class="field__label">标题</label>
        <input class="input" id="pf-title" value="${esc(plan?.title || publish?.titles?.[0] || initialProject?.title || '')}" />
      </div>
      <div class="field">
        <label class="field__label">正文</label>
        <textarea class="textarea" id="pf-body" style="min-height:96px">${esc(plan?.body || publish?.description || '')}</textarea>
      </div>
      <div class="field">
        <label class="field__label">话题 <span>用逗号分隔，不需要 #</span></label>
        <input class="input" id="pf-tags" value="${esc((plan?.tags || publish?.tags || []).join(', '))}" />
      </div>
      <div class="field">
        <label class="field__label">备注</label>
        <input class="input" id="pf-note" value="${esc(plan?.note || '')}" placeholder="例如：需要补一张封面图" />
      </div>
    </div>`;
    void modal({
      title: plan ? '编辑发布计划' : '安排一条发布',
      desc: plan ? '调整时间或文案，不会影响成片本身。' : '选择成片与账号，排进发布日历。',
      body,
      width: 560,
      actions: [
        { label: '取消', value: null, variant: 'ghost' },
        { label: plan ? '保存' : '加入日历', value: 'submit', variant: 'primary' },
      ],
      onMount(overlay, close) {
        const projectSelect = overlay.querySelector('#pf-project');
        const syncProject = () => {
          const project = projects.find((item) => item.id === projectSelect.value);
          if (!project) return;
          overlay.querySelector('#pf-title').value = project.publish?.titles?.[0] || project.title;
          overlay.querySelector('#pf-body').value = project.publish?.description || '';
          overlay.querySelector('#pf-tags').value = (project.publish?.tags || []).join(', ');
          const accountSelect = overlay.querySelector('#pf-account');
          const matched = accounts.find((account) => account.platform === project.platform);
          if (matched) accountSelect.value = matched.id;
        };
        projectSelect?.addEventListener('change', syncProject);
        const submit = overlay.querySelector('[data-modal-action="1"]');
        submit.addEventListener('click', async (event) => {
          event.stopPropagation();
          const accountId = overlay.querySelector('#pf-account').value;
          const account = accounts.find((item) => item.id === accountId);
          const payload = {
            projectId: projectSelect.value,
            accountId,
            platform: account?.platform,
            title: overlay.querySelector('#pf-title').value.trim(),
            body: overlay.querySelector('#pf-body').value,
            tags: overlay.querySelector('#pf-tags').value.split(/[,，#\s]+/).filter(Boolean),
            scheduledAt: new Date(overlay.querySelector('#pf-time').value).toISOString(),
            note: overlay.querySelector('#pf-note').value,
          };
          if (!payload.title) {
            toast('请填写标题', 'error');
            return;
          }
          submit.disabled = true;
          try {
            if (plan) await api.updatePlan(plan.id, payload);
            else await api.createPlan(payload);
            close('saved');
            toast(plan ? '发布计划已更新' : '已加入发布日历', 'success');
            await ctx.reloadBoot();
            ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            submit.disabled = false;
          }
        });
      },
    });
  }

  function openMetricsModal(plan) {
    const metric = plan.metric || {};
    const body = `<div style="display:flex;flex-direction:column;gap:14px">
      <div class="tiny faint">${esc(plan.title)} · ${esc(plan.platform)} · ${formatDateTime(plan.scheduledAt)}</div>
      <div class="inline-fields">
        <div class="field"><label class="field__label">播放量</label><input class="input" id="mt-views" type="number" min="0" value="${metric.views || 0}" /></div>
        <div class="field"><label class="field__label">点赞</label><input class="input" id="mt-likes" type="number" min="0" value="${metric.likes || 0}" /></div>
        <div class="field"><label class="field__label">评论</label><input class="input" id="mt-comments" type="number" min="0" value="${metric.comments || 0}" /></div>
        <div class="field"><label class="field__label">转发</label><input class="input" id="mt-shares" type="number" min="0" value="${metric.shares || 0}" /></div>
        <div class="field"><label class="field__label">收藏</label><input class="input" id="mt-saves" type="number" min="0" value="${metric.saves || 0}" /></div>
        <div class="field"><label class="field__label">新增粉丝</label><input class="input" id="mt-followers" type="number" min="0" value="${metric.followerGain || 0}" /></div>
        <div class="field"><label class="field__label">完播率（%）</label><input class="input" id="mt-completion" type="number" min="0" max="100" step="0.1" value="${((metric.completionRate || 0) * 100).toFixed(1)}" /></div>
        <div class="field"><label class="field__label">平均播放时长（秒）</label><input class="input" id="mt-watch" type="number" min="0" step="0.1" value="${(metric.avgWatchSeconds || 0).toFixed(1)}" /></div>
      </div>
      <p class="tiny faint">数据以平台后台为准，回填后用于复盘聚合；再次回填会覆盖旧数据。</p>
    </div>`;
    void modal({
      title: '回填发布数据',
      desc: '记录这条成片在各平台的真实表现。',
      body,
      width: 620,
      actions: [
        { label: '取消', value: null, variant: 'ghost' },
        { label: '保存数据', value: 'submit', variant: 'primary' },
      ],
      onMount(overlay, close) {
        const submit = overlay.querySelector('[data-modal-action="1"]');
        submit.addEventListener('click', async (event) => {
          event.stopPropagation();
          const value = (id) => Number(overlay.querySelector(id).value) || 0;
          submit.disabled = true;
          try {
            await api.saveMetrics(plan.id, {
              views: value('#mt-views'),
              likes: value('#mt-likes'),
              comments: value('#mt-comments'),
              shares: value('#mt-shares'),
              saves: value('#mt-saves'),
              followerGain: value('#mt-followers'),
              completionRate: value('#mt-completion') / 100,
              avgWatchSeconds: value('#mt-watch'),
            });
            close('saved');
            toast('数据已回填', 'success');
            ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            submit.disabled = false;
          }
        });
      },
    });
  }

  function openAccountModal(account = null) {
    const style = accountStyle(account);
    const body = `<div style="display:flex;flex-direction:column;gap:14px">
      <div class="inline-fields">
        <div class="field"><label class="field__label">平台</label>
          <select class="select" id="ac-platform">
            ${ctx.state.boot.meta.platforms.map((platform) => `<option ${account?.platform === platform ? 'selected' : ''}>${esc(platform)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label class="field__label">状态</label>
          <select class="select" id="ac-status">
            <option value="active" ${account?.status !== 'paused' ? 'selected' : ''}>运营中</option>
            <option value="paused" ${account?.status === 'paused' ? 'selected' : ''}>暂停</option>
          </select>
        </div>
      </div>
      <div class="field"><label class="field__label">账号名称</label><input class="input" id="ac-name" value="${esc(account?.name || '')}" placeholder="例如：林岚 · 口播工场" /></div>
      <div class="field"><label class="field__label">主页 ID / 昵称</label><input class="input" id="ac-handle" value="${esc(account?.handle || '')}" placeholder="@koubo_linlan" /></div>
      <div class="field"><label class="field__label">粉丝数</label><input class="input" id="ac-followers" type="number" min="0" value="${account?.followers || 0}" /></div>
      <div class="field"><label class="field__label">备注</label><input class="input" id="ac-note" value="${esc(account?.note || '')}" placeholder="内容方向、更新频率等" /></div>
      <div class="field">
        <label class="field__label">内容配方 <span>这个账号的默认风格（语气 / 句式 / 金句密度）</span></label>
        <div class="inline-fields">
          <select class="select" id="ac-language">
            <option value="zh" ${(style.language || 'zh') === 'zh' ? 'selected' : ''}>语言：中文</option>
            <option value="en" ${style.language === 'en' ? 'selected' : ''}>Language: English</option>
          </select>
          <select class="select" id="ac-tone">
            ${TONE_OPTIONS.map((tone) => `<option value="${esc(tone)}" ${style.tone === tone ? 'selected' : ''}>语气：${esc(tone)}</option>`).join('')}
          </select>
          <select class="select" id="ac-sentence">
            ${Object.entries(SENTENCE_STYLE_LABELS).map(([value, label]) => `<option value="${value}" ${style.sentenceStyle === value ? 'selected' : ''}>${esc(label)}</option>`).join('')}
          </select>
          <select class="select" id="ac-golden">
            ${Object.entries(GOLDEN_LABELS).map(([value, label]) => `<option value="${value}" ${style.goldenLineDensity === value ? 'selected' : ''}>${esc(label)}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>`;
    void modal({
      title: account ? '编辑账号' : '添加矩阵账号',
      body,
      width: 520,
      actions: [
        { label: '取消', value: null, variant: 'ghost' },
        { label: account ? '保存' : '添加', value: 'submit', variant: 'primary' },
      ],
      onMount(overlay, close) {
        const submit = overlay.querySelector('[data-modal-action="1"]');
        submit.addEventListener('click', async (event) => {
          event.stopPropagation();
          const payload = {
            platform: overlay.querySelector('#ac-platform').value,
            status: overlay.querySelector('#ac-status').value,
            name: overlay.querySelector('#ac-name').value.trim(),
            handle: overlay.querySelector('#ac-handle').value.trim(),
            followers: Number(overlay.querySelector('#ac-followers').value) || 0,
            note: overlay.querySelector('#ac-note').value,
            style: {
              language: overlay.querySelector('#ac-language').value,
              tone: overlay.querySelector('#ac-tone').value,
              sentenceStyle: overlay.querySelector('#ac-sentence').value,
              goldenLineDensity: overlay.querySelector('#ac-golden').value,
            },
          };
          if (!payload.name) {
            toast('请填写账号名称', 'error');
            return;
          }
          submit.disabled = true;
          try {
            if (account) await api.updateAccount(account.id, payload);
            else await api.createAccount(payload);
            close('saved');
            toast(account ? '账号已更新' : '账号已添加', 'success');
            ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            submit.disabled = false;
          }
        });
      },
    });
  }

  return {
    html,
    mount(root) {
      root.querySelectorAll('[data-pub-tab]').forEach((button) => {
        button.addEventListener('click', () => {
          tab = button.dataset.pubTab;
          ctx.refresh();
        });
      });
      root.querySelectorAll('[data-month]').forEach((button) => {
        button.addEventListener('click', () => {
          if (button.dataset.month === 'today') {
            cursor = startOfMonth(new Date());
            selectedKey = dateKey(new Date());
          } else {
            cursor = new Date(cursor.getFullYear(), cursor.getMonth() + Number(button.dataset.month), 1);
          }
          ctx.refresh();
        });
      });
      root.querySelectorAll('[data-day]').forEach((cell) => {
        cell.addEventListener('click', () => {
          selectedKey = cell.dataset.day;
          ctx.refresh();
        });
      });
      root.querySelectorAll('[data-jump]').forEach((button) => {
        button.addEventListener('click', () => {
          selectedKey = button.dataset.jump;
          const date = new Date(`${selectedKey}T00:00:00`);
          cursor = startOfMonth(date);
          ctx.refresh();
        });
      });
      root.querySelectorAll('[data-action="new-plan"]').forEach((button) => {
        button.addEventListener('click', () => {
          if (!projects.some((project) => project.status === 'done')) {
            toast('先完成一条成片，再来安排发布', 'info');
            return;
          }
          openPlanModal(null, button.dataset.newPlan || selectedKey);
        });
      });
      root.querySelectorAll('[data-plan-edit]').forEach((button) => {
        button.addEventListener('click', () => {
          const plan = plans.find((item) => item.id === button.dataset.planEdit);
          if (plan) openPlanModal(plan);
        });
      });
      root.querySelectorAll('[data-plan-metrics]').forEach((button) => {
        button.addEventListener('click', () => {
          const plan = plans.find((item) => item.id === button.dataset.planMetrics);
          if (plan) openMetricsModal(plan);
        });
      });
      root.querySelectorAll('[data-plan-publish]').forEach((button) => {
        button.addEventListener('click', async () => {
          await api.publishPlan(button.dataset.planPublish);
          toast('已标记为发布，记得回填数据', 'success');
          ctx.refresh();
        });
      });
      root.querySelectorAll('[data-plan-delete]').forEach((button) => {
        button.addEventListener('click', async () => {
          const ok = await confirmDialog({ title: '删除发布计划', message: '删除后对应的数据记录也会一并移除。', confirmText: '删除', danger: true });
          if (!ok) return;
          await api.deletePlan(button.dataset.planDelete);
          toast('已删除', 'success');
          ctx.refresh();
        });
      });
      root.querySelectorAll('[data-action="new-account"]').forEach((button) => {
        button.addEventListener('click', () => openAccountModal());
      });
      root.querySelectorAll('[data-account-edit]').forEach((button) => {
        button.addEventListener('click', () => {
          const account = accounts.find((item) => item.id === button.dataset.accountEdit);
          if (account) openAccountModal(account);
        });
      });
      root.querySelectorAll('[data-account-delete]').forEach((button) => {
        button.addEventListener('click', async () => {
          const ok = await confirmDialog({ title: '删除账号', message: '账号下的发布计划会保留，但不再关联账号。', confirmText: '删除', danger: true });
          if (!ok) return;
          await api.deleteAccount(button.dataset.accountDelete);
          toast('账号已删除', 'success');
          ctx.refresh();
        });
      });
      root.querySelectorAll('[data-range]').forEach((button) => {
        button.addEventListener('click', () => {
          rangeDays = Number(button.dataset.range);
          ctx.refresh();
        });
      });

      const presetProject = new URLSearchParams(location.search).get('project');
      if (presetProject && tab === 'calendar') {
        history.replaceState({}, '', '/publish');
        if (projects.some((project) => project.id === presetProject && project.status === 'done')) {
          openPlanModal(null, selectedKey, presetProject);
        }
      }
    },
  };
}
