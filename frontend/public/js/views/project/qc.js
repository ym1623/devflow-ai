import { emptyState } from '../../ui.js';
import { esc, icon } from '../../util.js';
import { scoreRing } from './common.js';

export function qcPane(project) {
  const qc = project.qc;
  if (!qc) {
    return `<div class="tab-pane">${emptyState('target', '还没有质检报告', '保存脚本后运行一次质检，系统会检查钩子、时长、风险词与口播节奏。', '<button class="btn btn--primary btn--sm" data-action="run-qc">运行质检</button>')}</div>`;
  }
  const iconMap = { pass: 'check', warn: 'alert', fail: 'x' };
  return `<div class="tab-pane">
    <div class="panel" style="margin-bottom:14px">
      <div class="score">
        ${scoreRing(qc.score)}
        <div>
          <div class="h3">质检得分 ${qc.score}</div>
          <div class="small muted" style="margin-top:3px">${qc.checks.filter((item) => item.status === 'pass').length} 项通过 · ${qc.checks.filter((item) => item.status === 'warn').length} 项建议 · ${qc.checks.filter((item) => item.status === 'fail').length} 项风险</div>
        </div>
        <div style="margin-left:auto;display:flex;gap:8px">
          <button class="btn btn--ghost btn--sm" data-action="run-qc">${icon('refresh', 'icon--sm')} 重新质检</button>
        </div>
      </div>
    </div>
    <div class="qc-list">
      ${qc.checks.map((check) => `<div class="qc-item qc-item--${check.status}">
        <div class="qc-item__icon">${icon(iconMap[check.status], 'icon--sm')}</div>
        <div style="min-width:0">
          <div class="qc-item__title">${esc(check.label)}
            <span class="badge ${check.status === 'pass' ? 'badge--green' : check.status === 'warn' ? 'badge--gold' : 'badge--red'}">${check.status === 'pass' ? '通过' : check.status === 'warn' ? '建议' : '风险'}</span>
          </div>
          <div class="qc-item__detail">${esc(check.detail)}</div>
          ${check.fix ? `<div class="qc-item__fix"><button class="btn btn--sm btn--soft" data-fix="${esc(check.id)}">${icon('wand', 'icon--sm')} ${esc(check.fix)}</button></div>` : ''}
        </div>
      </div>`).join('')}
    </div>
  </div>`;
}
