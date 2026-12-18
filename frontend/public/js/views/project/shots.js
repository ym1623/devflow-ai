import { esc, fmtDuration, icon } from '../../util.js';

export function shotsPane(project, boot, ui) {
  const script = ui.project?.script || project.script;
  const arts = new Map((project.media?.illustrations || []).map((item) => [item.shotId, item]));
  const scenes = boot?.meta?.illustrationScenes || [];
  return `<div class="tab-pane">
    <div class="toolbar">
      <span class="tiny faint">${script.shots.length} 个镜头 · 约 ${fmtDuration(script.shots.reduce((sum, shot) => sum + (shot.seconds || 0), 0))}</span>
      <div class="toolbar__spacer"></div>
      <button class="btn btn--sm btn--ghost" data-edit="add">${icon('plus', 'icon--sm')} 加镜头</button>
      <button class="btn btn--sm btn--primary" data-edit="save" ${ui.dirty ? '' : 'disabled'}>${icon('check', 'icon--sm')} 保存脚本</button>
    </div>
    <div class="shot-list" id="edit-shots">
      ${script.shots.map((shot, index) => {
        const art = arts.get(shot.id);
        return `<div class="shot" data-shot="${shot.id}">
        <div class="shot__index">
          <span class="shot__num mono">${String(index + 1).padStart(2, '0')}</span>
          <span class="shot__purpose">${esc(shot.purpose)}</span>
        </div>
        <div class="shot__art">
          ${art
            ? `<img src="${esc(art.url)}" alt="${esc(art.sceneName)}" loading="lazy" title="${esc((art.labels || []).join(' · '))}" />`
            : '<span class="shot__art-empty tiny faint">未配图</span>'}
          ${art?.custom ? '<span class="badge badge--sm badge--blue">自定义</span>' : ''}
          <select class="select select--mini" data-illus-scene="${shot.id}" title="换一张手绘图">
            ${scenes.map((item) => `<option value="${item.id}" ${art?.scene === item.id ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}
          </select>
          <div class="shot__art-ops">
            <button class="btn btn--icon btn--sm btn--ghost" data-upload-illus="${shot.id}" title="上传自己的图片替换这一段的配图">${icon('image', 'icon--sm')}</button>
            ${art?.custom ? `<button class="btn btn--icon btn--sm btn--ghost" data-reset-illus="${shot.id}" title="恢复自动生成">${icon('refresh', 'icon--sm')}</button>` : ''}
          </div>
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-illus-file="${shot.id}" />
        </div>
        <textarea data-edit-text="${shot.id}" spellcheck="false">${esc(shot.text)}</textarea>
        <div class="shot__side">
          <span class="shot__secs mono">${(shot.seconds || 0).toFixed(1)}s</span>
          <div class="shot__ops">
            <button class="btn btn--icon btn--sm btn--ghost" data-move="-1" data-id="${shot.id}" ${index === 0 ? 'disabled' : ''}>${icon('arrow-left', 'icon--sm')}</button>
            <button class="btn btn--icon btn--sm btn--ghost" data-move="1" data-id="${shot.id}" ${index === script.shots.length - 1 ? 'disabled' : ''}>${icon('arrow-right', 'icon--sm')}</button>
            <button class="btn btn--icon btn--sm btn--ghost" data-del="${shot.id}">${icon('trash', 'icon--sm')}</button>
          </div>
        </div>
      </div>`;
      }).join('')}
    </div>
  </div>`;
}
