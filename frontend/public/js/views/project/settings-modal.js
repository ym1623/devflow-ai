import { api } from '../../api.js';
import { modal, toast } from '../../ui.js';
import { esc } from '../../util.js';
import {
  DEFAULT_EFFECTIVE_ENHANCEMENTS,
  effectiveSummaryHtml,
  enhancementFieldsHtml,
  enhancementHealthHtml,
  readProjectEnhancementPatch,
  resolvePptRendererDisplay,
} from '../enhancements-ui.js';

function fallbackEffective(boot, overrides = {}) {
  const global = boot?.settings?.render || {};
  const fields = ['lipSync', 'motion', 'motionStyle', 'pptStoryboard'];
  const effective = { ...DEFAULT_EFFECTIVE_ENHANCEMENTS };
  const sources = {};
  for (const field of fields) {
    const pv = overrides?.[field];
    const gv = global?.[field];
    const validProject = pv !== undefined && pv !== null;
    const validGlobal = gv !== undefined && gv !== null;
    if (validProject) {
      effective[field] = pv;
      sources[field] = 'project';
    } else if (validGlobal) {
      effective[field] = gv;
      sources[field] = 'global';
    } else {
      sources[field] = 'default';
    }
  }
  return { effective, sources };
}

export function openProjectSettings(project, boot, ctx, effectiveInfo) {
  const tracks = boot.meta.bgm || [];
  const baseInfo = effectiveInfo || fallbackEffective(boot, project.renderOverrides);
  const pptInfo = resolvePptRendererDisplay(boot, project.renderOverrides || {});
  const info = {
    effective: { ...baseInfo.effective, pptRenderer: pptInfo.renderer },
    sources: { ...baseInfo.sources, pptRenderer: pptInfo.source },
  };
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
    <div class="field" data-project-enhancements>
      <label class="field__label">口型同步与分镜增强 <span>项目显式设置优先于全局；选择「继承全局」即清除项目覆盖</span></label>
      ${enhancementFieldsHtml({
        idPrefix: 'ps',
        boot,
        effective: info.effective,
        sources: info.sources,
        overrides: project.renderOverrides || {},
        allowInherit: true,
      })}
    </div>
    <div class="field">
      <label class="field__label">当前生效状态</label>
      ${effectiveSummaryHtml(boot, info, boot.health || {})}
      ${enhancementHealthHtml(boot.health || {})}
    </div>
    <p class="tiny faint">修改后点击「重新生成成片」即可应用；只改视频无需重写脚本。</p>
  </div>`;
  void modal({
    title: '成片设置',
    desc: '背景音乐、片尾引导、画幅与渲染增强（项目级可继承或覆盖全局）。',
    body,
    width: 620,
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
            renderOverrides: readProjectEnhancementPatch(overlay),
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
