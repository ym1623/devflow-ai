import { api } from '../../api.js';
import { modal, toast } from '../../ui.js';
import { esc } from '../../util.js';

export function openProjectSettings(project, boot, ctx) {
  const tracks = boot.meta.bgm || [];
  const body = `<div style="display:flex;flex-direction:column;gap:14px">
    <div class="field">
      <label class="field__label">背景音乐 <span>重新生成后生效</span></label>
      <select class="select" id="ps-bgm">
        <option value="none" ${project.bgm === 'none' ? 'selected' : ''}>无音乐（纯人声）</option>
        ${tracks.map((track) => `<option value="${track.id}" ${project.bgm === track.id ? 'selected' : ''}>${esc(track.name)} · ${esc(track.note)}</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label class="field__label">片尾 CTA</label>
      <div class="outro-row">
        <input type="checkbox" id="ps-outro" ${project.outroEnabled ? 'checked' : ''} />
        <input class="input" id="ps-outro-text" value="${esc(project.outroText || boot.settings.brand.ctaText)}" />
      </div>
    </div>
    <div class="inline-fields">
      <div class="field">
        <label class="field__label">画幅</label>
        <select class="select" id="ps-ratio">
          ${boot.meta.ratios.map((ratio) => `<option value="${ratio.id}" ${project.ratio === ratio.id ? 'selected' : ''}>${ratio.label}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label class="field__label">语速</label>
        <input class="input" id="ps-speed" type="number" min="0.8" max="1.2" step="0.05" value="${project.speed}" />
      </div>
    </div>
    <p class="tiny faint">修改后点击「重新生成成片」即可应用；只改视频无需重写脚本。</p>
  </div>`;
  void modal({
    title: '成片设置',
    desc: '背景音乐、片尾引导与画幅都可以单独调整。',
    body,
    width: 520,
    actions: [
      { label: '取消', value: null, variant: 'ghost' },
      { label: '保存设置', value: 'submit', variant: 'primary' },
    ],
    onMount(overlay, close) {
      const submit = overlay.querySelector('[data-modal-action="1"]');
      submit.addEventListener('click', async (event) => {
        event.stopPropagation();
        submit.disabled = true;
        try {
          await api.updateProject(project.id, {
            bgm: overlay.querySelector('#ps-bgm').value,
            outroEnabled: overlay.querySelector('#ps-outro').checked,
            outroText: overlay.querySelector('#ps-outro-text').value,
            ratio: overlay.querySelector('#ps-ratio').value,
            speed: Number(overlay.querySelector('#ps-speed').value) || 1,
          });
          close('saved');
          toast('成片设置已保存，重新生成后生效', 'success');
          ctx.refresh();
        } catch (error) {
          toast(error.message, 'error');
          submit.disabled = false;
        }
      });
    },
  });
}
