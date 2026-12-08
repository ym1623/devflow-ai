import { esc, fmtDuration, fmtRelative, icon, statusMeta } from './util.js';

export function templateBackground(style) {
  return `/media/backgrounds/bg-${style || 'impact'}.png`;
}

export function posterStyle(project) {
  if (project.media?.posterUrl) return project.media.posterUrl;
  return templateBackground(project.subtitleStyle);
}

export function projectCard(project, avatars = [], { showAvatar = true } = {}) {
  const meta = statusMeta(project.status);
  const avatar = avatars.find((item) => item.id === project.avatarId);
  const duration = project.media?.durationSec || project.script?.shots?.reduce((sum, shot) => sum + shot.seconds, 0) || 0;
  return `<a class="project-card" href="/projects/${project.id}" data-link>
    <div class="project-card__media" style="background-image:url('${posterStyle(project)}')">
      <span class="badge ${meta.cls}">${icon(meta.icon, 'icon--sm')}${meta.label}</span>
      ${duration ? `<span class="project-card__dur mono">${fmtDuration(duration)}</span>` : ''}
      ${showAvatar && !project.media?.posterUrl && avatar ? `<img class="project-card__avatar" src="${esc(avatar.image)}" alt="" onerror="this.style.display='none'">` : ''}
    </div>
    <div class="project-card__body">
      <div class="project-card__title">${esc(project.title)}</div>
      <div class="project-card__meta">
        <span>${esc(project.platform)}</span><span class="sep"></span>
        <span>${esc(project.ratio)}</span><span class="sep"></span>
        <span>${fmtRelative(project.updatedAt)}</span>
      </div>
    </div>
  </a>`;
}

export function jobMini(job, projectTitle) {
  const running = job.status === 'running';
  return `<div class="job-mini">
    <div class="job-mini__top">
      <span class="job-mini__title">${esc(projectTitle || '生成任务')}</span>
      <span class="tiny ${running ? 'accent' : 'muted'}">${esc(job.stage)}</span>
    </div>
    ${progressMarkup(job)}
    <div class="tiny faint">${job.progress}% · ${fmtRelative(job.createdAt)}</div>
  </div>`;
}

export function progressMarkup(job) {
  const done = job.status === 'done';
  const failed = job.status === 'failed';
  const percent = job.progress || 0;
  const modifier = done ? 'progress__bar--green' : failed ? '' : '';
  const color = failed ? 'background:linear-gradient(90deg,#a13a3a,#ff5d5d)' : '';
  return `<div class="progress"><div class="progress__bar ${modifier}" style="width:${Math.max(2, Math.min(100, percent))}%;${color}"></div></div>`;
}

export function costTable(cost) {
  if (!cost) return '<p class="muted small">尚未计算费用</p>';
  return `<table class="cost-table">
    <thead><tr><th>项目</th><th>用量</th><th>费用</th></tr></thead>
    <tbody>
      ${cost.lines.map((line) => `<tr>
        <td>${esc(line.label)}<div class="tiny faint">${esc(line.note || line.unit)}</div></td>
        <td class="tiny muted">${esc(line.qty)}</td>
        <td class="amount">${line.amount === 0 ? '本地' : `¥${line.amount.toFixed(2)}`}</td>
      </tr>`).join('')}
    </tbody>
  </table>
  <div class="cost-total">
    <div>
      <div class="tiny muted">本地引擎实际扣费</div>
      <b>¥${Number(cost.total || 0).toFixed(2)}</b>
    </div>
    <div style="text-align:right">
      <div class="tiny muted">若走云端引擎</div>
      <div class="small">约 ¥${Number(cost.cloudTotal || 0).toFixed(2)}</div>
    </div>
  </div>`;
}

export function avatarCard(avatar, active) {
  return `<button class="avatar-card ${active ? 'is-active' : ''}" data-avatar="${avatar.id}" type="button">
    <span class="avatar-card__check">${icon('check', 'icon--sm')}</span>
    ${avatar.kind === 'builtin' ? `<span class="badge badge--accent avatar-card__badge">${icon('mic', 'icon--sm')}口型同步</span>` : ''}
    <div class="avatar-card__img" style="background:radial-gradient(120% 90% at 50% 10%, ${avatarsGlow(avatar.accent)}, transparent 62%), #141418">
      <img src="${esc(avatar.image)}" alt="${esc(avatar.name)}" loading="lazy" />
    </div>
    <div class="avatar-card__info">
      <div class="avatar-card__name">${esc(avatar.name)}</div>
      <div class="avatar-card__role">${esc(avatar.role)}${avatar.kind === 'builtin' ? `<span class="avatar-card__play" data-avatar-play="${avatar.id}">试演</span>` : ''}</div>
    </div>
  </button>`;
}

function avatarsGlow(accent) {
  return `${accent}33`;
}

export function voiceRow(voice, active) {
  return `<div class="voice-row ${active ? 'is-active' : ''}" data-voice="${voice.id}" role="button" tabindex="0">
    <button class="voice-row__play" data-voice-play="${voice.id}" type="button" title="试听">${icon('play', 'icon--sm')}</button>
    <div style="min-width:0;flex:1">
      <div class="voice-row__name">${esc(voice.name)}
        <span class="badge badge--muted">${voice.engine === 'edge' ? '神经音色' : '本地离线'}</span>
      </div>
      <div class="voice-row__desc">${esc(voice.description)}</div>
    </div>
    ${active ? `<span class="badge badge--accent">已选</span>` : ''}
  </div>`;
}

export function templateCard(template, active) {
  return `<button class="template-card ${active ? 'is-active' : ''}" data-template="${template.id}" type="button">
    <div class="template-card__img" style="background-image:url('${templateBackground(template.id)}')"></div>
    <span class="template-card__name">${esc(template.name)}</span>
  </button>`;
}
