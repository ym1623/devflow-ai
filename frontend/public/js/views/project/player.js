import { esc, fmtDuration, icon } from '../../util.js';
import { templateBackground } from './common.js';

export function playerPane(project, boot, avatar, ui) {
  if (project.media?.videoUrl) {
    return `<div class="player-card">
      <video src="${esc(project.media.videoUrl)}" poster="${esc(project.media.posterUrl || '')}" controls playsinline></video>
      <div class="player-bar">
        <span class="badge badge--green">${icon('check', 'icon--sm')} 成片已就绪</span>
        <span class="player-bar__time mono">${fmtDuration(project.media.durationSec)} · ${esc(project.ratio)}</span>
        <div class="player-bar__spacer"></div>
        <a class="btn btn--sm btn--ghost" href="${esc(project.media.videoUrl)}" download>${icon('download', 'icon--sm')} 下载</a>
        ${project.media.srtUrl ? `<a class="btn btn--sm btn--ghost" href="${esc(project.media.srtUrl)}" download>${icon('file', 'icon--sm')} 字幕</a>` : ''}
        ${project.media.assUrl ? `<a class="btn btn--sm btn--ghost" href="${esc(project.media.assUrl)}" download>${icon('file', 'icon--sm')} 字幕 ASS</a>` : ''}
      </div>
    </div>`;
  }
  const shot = project.script.shots[ui.playIndex] || project.script.shots[0];
  return `<div class="player-card">
    <div class="player-card__empty" style="background-image:url('${templateBackground(project.subtitleStyle)}');background-size:cover;background-position:center">
      ${avatar ? `<img class="avatar-lg" src="${esc(avatar.image)}" alt="" />` : ''}
      <div style="position:relative;z-index:2;text-align:center;padding:0 24px">
        <div class="h3" style="text-shadow:0 2px 12px rgba(0,0,0,.6)">${esc(project.title)}</div>
        <p style="margin-top:6px">${project.status === 'rendering' || project.status === 'queued' ? '正在合成，请稍候…' : '分镜试听：用系统语音预演节奏，成片请点击生成。'}</p>
        <button class="btn btn--primary btn--sm" data-action="preview-play" style="margin-top:12px">
          ${icon(ui.playing ? 'pause' : 'play', 'icon--sm')} ${ui.playing ? '停止预演' : '试听分镜'}
        </button>
        ${shot ? `<div class="phone__sub" id="preview-subtitle" style="position:static;margin-top:14px;max-width:420px">${esc(shot.text)}</div>` : ''}
      </div>
    </div>
    <div class="player-bar">
      <span class="badge badge--muted">${icon('clock', 'icon--sm')} 草稿</span>
      <span class="player-bar__time mono">${fmtDuration(project.script.shots.reduce((sum, item) => sum + (item.seconds || 0), 0))} · ${esc(project.ratio)}</span>
      <div class="player-bar__spacer"></div>
      <span class="tiny faint">语音预览由浏览器合成，最终音色以出片为准</span>
    </div>
  </div>`;
}
