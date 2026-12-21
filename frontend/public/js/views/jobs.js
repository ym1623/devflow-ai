import { api } from '../api.js';
import { progressMarkup } from '../components.js';
import { emptyState, toast } from '../ui.js';
import { esc, fmtRelative, icon, statusMeta } from '../util.js';
import { timingBreakdown } from './enhancements-ui.js';

let showActive = false;

export async function jobsView(ctx) {
  const boot = ctx.state.boot;
  let jobs = [];
  try {
    jobs = (await api.jobs()).items;
  } catch (error) {
    toast(error.message, 'error');
  }
  ctx.state.jobs = jobs;
  const projects = ctx.state.projects || [];
  const titleOf = (projectId) => projects.find((project) => project.id === projectId)?.title || '未命名项目';
  const active = jobs.filter((job) => ['running', 'queued'].includes(job.status));

  const visible = showActive ? active : jobs;

  function row(job) {
    const meta = statusMeta(job.status);
    return `<div class="job-row" data-job="${job.id}">
      <div>
        <div class="job-row__title">
          ${esc(titleOf(job.projectId))}
          <span class="badge ${meta.cls}">${icon(meta.icon, 'icon--sm')}${meta.label}</span>
        </div>
        <div class="job-row__sub">${esc(job.stage)} · 创建于 ${fmtRelative(job.createdAt)}${job.finishedAt ? ` · 结束于 ${fmtRelative(job.finishedAt)}` : ''}${timingBreakdown(job.logs) ? ` · 耗时：${esc(timingBreakdown(job.logs))}` : ''}</div>
      </div>
      <div>
        ${progressMarkup(job)}
        <div class="tiny faint" style="margin-top:6px">${job.progress}% ${job.error ? `· ${esc(job.error)}` : ''}</div>
      </div>
      <div class="job-row__right">
        <a class="btn btn--sm btn--ghost" href="/projects/${job.projectId}" data-link>打开</a>
        ${['running', 'queued'].includes(job.status) ? `<button class="btn btn--sm btn--ghost" data-cancel="${job.id}">取消</button>` : ''}
        ${job.status === 'failed' || job.status === 'interrupted' ? `<button class="btn btn--sm btn--soft" data-retry="${job.id}">${icon('refresh', 'icon--sm')} 重试</button>` : ''}
      </div>
    </div>`;
  }

  const html = `<div>
    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow">任务中心</div>
        <h1>生成队列</h1>
        <p>${active.length ? `${active.length} 个任务正在运行，成片会自动出现在作品库。` : '当前没有运行中的任务。'}</p>
      </div>
      <div class="page-actions">
        <div class="segmented">
          <button class="${showActive ? '' : 'is-active'}" data-scope="all">全部 ${jobs.length}</button>
          <button class="${showActive ? 'is-active' : ''}" data-scope="active">进行中 ${active.length}</button>
        </div>
      </div>
    </div>
    <div id="job-list">
      ${visible.length ? `<div class="job-list">${visible.map(row).join('')}</div>` : emptyState('list', '队列是空的', '从作品库打开一个项目，点击「生成成片」就会出现在这里。', `<a class="btn btn--primary btn--sm" href="/create" data-link>${icon('plus', 'icon--sm')} 新建口播</a>`)}
    </div>
  </div>`;

  function bindRows(root) {
    root.querySelectorAll('[data-cancel]').forEach((button) => {
      button.addEventListener('click', async () => {
        await api.cancelJob(button.dataset.cancel);
        toast('已请求取消任务', 'info');
      });
    });
    root.querySelectorAll('[data-retry]').forEach((button) => {
      button.addEventListener('click', async () => {
        await api.retryJob(button.dataset.retry);
        toast('已重新排队', 'success');
        ctx.refresh();
      });
    });
  }

  return {
    html,
    mount(root) {
      root.querySelectorAll('[data-scope]').forEach((button) => {
        button.addEventListener('click', () => {
          showActive = button.dataset.scope === 'active';
          ctx.refresh();
        });
      });
      bindRows(root);
    },
    onEvent(payload) {
      if (payload.event !== 'job') return;
      const job = payload.payload;
      const index = ctx.state.jobs.findIndex((item) => item.id === job.id);
      if (index >= 0) ctx.state.jobs[index] = job;
      else ctx.state.jobs.unshift(job);
      const listRoot = document.getElementById('job-list');
      if (!listRoot) return;
      const projects = ctx.state.projects || [];
      const titleOf = (projectId) => projects.find((project) => project.id === projectId)?.title || '未命名项目';
      const visible = showActive ? ctx.state.jobs.filter((item) => ['running', 'queued'].includes(item.status)) : ctx.state.jobs;
      const row = (item) => {
        const meta = statusMeta(item.status);
        return `<div class="job-row" data-job="${item.id}">
          <div>
            <div class="job-row__title">${esc(titleOf(item.projectId))}<span class="badge ${meta.cls}">${icon(meta.icon, 'icon--sm')}${meta.label}</span></div>
            <div class="job-row__sub">${esc(item.stage)} · ${fmtRelative(item.createdAt)}${timingBreakdown(item.logs) ? ` · 耗时：${esc(timingBreakdown(item.logs))}` : ''}</div>
          </div>
          <div>${progressMarkup(item)}<div class="tiny faint" style="margin-top:6px">${item.progress}% ${item.error ? `· ${esc(item.error)}` : ''}</div></div>
          <div class="job-row__right">
            <a class="btn btn--sm btn--ghost" href="/projects/${item.projectId}" data-link>打开</a>
            ${['running', 'queued'].includes(item.status) ? `<button class="btn btn--sm btn--ghost" data-cancel="${item.id}">取消</button>` : ''}
            ${item.status === 'failed' || item.status === 'interrupted' ? `<button class="btn btn--sm btn--soft" data-retry="${item.id}">${icon('refresh', 'icon--sm')} 重试</button>` : ''}
          </div>
        </div>`;
      };
      listRoot.innerHTML = visible.length
        ? `<div class="job-list">${visible.map(row).join('')}</div>`
        : emptyState('list', '队列是空的', '从作品库打开一个项目，点击「生成成片」就会出现在这里。');
      bindRows(listRoot);
    },
  };
}
