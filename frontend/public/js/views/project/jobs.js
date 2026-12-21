import { progressMarkup } from '../../components.js';
import { emptyState } from '../../ui.js';
import { esc, icon, statusMeta } from '../../util.js';
import { timingBreakdown } from '../enhancements-ui.js';

export function jobsPane(project, jobs) {
  const list = jobs.filter((job) => job.projectId === project.id);
  if (!list.length) {
    return `<div class="tab-pane">${emptyState('list', '还没有生成记录', '点击右上角「生成成片」，这里会记录每个阶段与耗时。')}</div>`;
  }
  return `<div class="tab-pane">${list.map((job) => `<div class="panel" style="margin-bottom:12px">
    <div class="panel__head">
      <div style="display:flex;align-items:center;gap:9px">
        ${statusMeta(job.status).label === '已完成' ? `<span class="badge badge--green">${icon('check', 'icon--sm')} 已完成</span>` : job.status === 'failed' ? `<span class="badge badge--red">${icon('alert', 'icon--sm')} 失败</span>` : job.status === 'interrupted' ? `<span class="badge badge--gold">${icon('alert', 'icon--sm')} 已中断</span>` : `<span class="badge badge--accent">${icon('bolt', 'icon--sm')} ${esc(job.stage)}</span>`}
        <span class="small muted">${esc(job.stage)}</span>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        ${job.status === 'running' || job.status === 'queued' ? `<button class="btn btn--sm btn--ghost" data-cancel-job="${job.id}">取消</button>` : ''}
        ${job.status === 'failed' || job.status === 'interrupted' ? `<button class="btn btn--sm btn--ghost" data-retry-job="${job.id}">重试</button>` : ''}
        <span class="tiny faint">${job.progress}%</span>
      </div>
    </div>
    <div class="panel__body">
      ${progressMarkup(job)}
      ${timingBreakdown(job.logs) ? `<div class="tiny muted" data-job-timing style="margin-top:6px">耗时分解：${esc(timingBreakdown(job.logs))}</div>` : ''}
      <div class="timeline" style="margin-top:12px">
        ${(job.logs || []).slice(-10).map((log) => `<div class="timeline__item timeline__item--${log.level === 'success' ? 'success' : log.level === 'error' ? 'error' : log.level === 'warn' ? 'warn' : 'info'}">
          <span class="timeline__time">${new Date(log.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          <span class="timeline__dot"></span>
          <span class="timeline__text">${esc(log.message)}</span>
        </div>`).join('')}
      </div>
      ${job.error ? `<div class="badge badge--red" style="margin-top:8px">${esc(job.error)}</div>` : ''}
    </div>
  </div>`).join('')}</div>`;
}
