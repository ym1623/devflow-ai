/**
 * T-49 UI helpers shared by the global settings page and the project-level
 * enhancement controls. Pure render/payload helpers so they can be unit-tested
 * without a browser.
 */
import { esc } from '../util.js';

export const ENHANCEMENT_FALLBACK_OPTIONS = {
  lipSync: [
    { id: 'auto', label: '自动（就绪时启用）' },
    { id: 'on', label: '开启' },
    { id: 'off', label: '关闭' },
  ],
  motion: [
    { id: 'rich', label: '丰富（元素级动效）' },
    { id: 'basic', label: '基础（淡入/滑入）' },
    { id: 'off', label: '关闭（静态插图）' },
  ],
  motionStyle: [
    { id: 'auto', label: '自动（按版式匹配）' },
    { id: 'business', label: '商务 PPT' },
    { id: 'sketch', label: '手绘' },
  ],
  pptStoryboard: true,
  pptRenderer: [
    { id: 'builtin', label: '内置 Pillow（默认）' },
    { id: 'reveal-js', label: 'reveal.js（Chrome 截图）' },
  ],
};

export const DEFAULT_EFFECTIVE_ENHANCEMENTS = {
  lipSync: 'auto',
  motion: 'rich',
  motionStyle: 'auto',
  pptStoryboard: true,
};

export function enhancementOptions(boot) {
  const supplied = boot?.meta?.enhancementOptions || {};
  return {
    lipSync: supplied.lipSync?.length ? supplied.lipSync : ENHANCEMENT_FALLBACK_OPTIONS.lipSync,
    motion: supplied.motion?.length ? supplied.motion : ENHANCEMENT_FALLBACK_OPTIONS.motion,
    motionStyle: supplied.motionStyle?.length ? supplied.motionStyle : ENHANCEMENT_FALLBACK_OPTIONS.motionStyle,
    pptStoryboard: true,
    pptRenderer: supplied.pptRenderer?.length ? supplied.pptRenderer : ENHANCEMENT_FALLBACK_OPTIONS.pptRenderer,
  };
}

/** Resolve PPT renderer display from global settings + project overrides (no backend call). */
export function resolvePptRendererDisplay(boot, overrides = {}) {
  const projectValue = overrides?.pptRenderer;
  if (projectValue === 'builtin' || projectValue === 'reveal-js') return { renderer: projectValue, source: 'project' };
  const globalValue = boot?.settings?.render?.pptRenderer;
  if (globalValue === 'builtin' || globalValue === 'reveal-js') return { renderer: globalValue, source: 'global' };
  return { renderer: 'builtin', source: 'default' };
}

export function enhancementLabels(boot) {
  const options = enhancementOptions(boot);
  const labelOf = (list, value) => list.find((item) => item.id === value)?.label || String(value ?? '');
  return {
    lipSync: (value) => labelOf(options.lipSync, value),
    motion: (value) => labelOf(options.motion, value),
    motionStyle: (value) => labelOf(options.motionStyle, value),
    pptStoryboard: (value) => (value === false ? '关闭' : '开启'),
    pptRenderer: (value) => (value === 'reveal-js' ? 'reveal.js' : '内置 Pillow'),
  };
}

export function healthBadge(ok, label = '就绪') {
  return `<span class="badge ${ok ? 'badge--green' : 'badge--muted'}">${esc(ok ? label : '未就绪')}</span>`;
}

export function enhancementHealthHtml(health = {}) {
  const lip = health.lipSync || {};
  const motion = health.motionEngine || {};
  const animation = health.animation || {};
  const story = health.storyboard || {};
  const reveal = health.reveal || {};
  const card = (title, ok, note, badge) => `<div class="health-card" data-health-enhancement="${esc(title)}">
    <div class="health-card__name">
      <span class="dot ${ok ? 'dot--ok' : 'dot--off'}"></span>${esc(title)}
      <span style="margin-left:auto">${badge || healthBadge(ok)}</span>
    </div>
    <div class="health-card__note">${esc(note)}</div>
  </div>`;
  return `<div class="health-grid" data-enhancement-health>
    ${card('口型同步', Boolean(lip.ready), lip.message || (lip.provider ? `provider=${lip.provider}` : '未探测'),
      lip.ready && lip.degraded ? '<span class="badge badge--gold">降级</span>' : healthBadge(Boolean(lip.ready), lip.provider || '就绪'))}
    ${card('2D 形象动画', Boolean(animation.ready), animation.message || 'PIL/numpy/pypinyin')}
    ${card('分镜动效引擎', Boolean(motion.ready), motion.message || 'motion-engine.py')}
    ${card('分镜模板', Boolean(story.ready), (story.templates || []).join(' · ') || 'ppt-steps / ppt-compare-cards')}
    ${card('reveal.js PPT 渲染', Boolean(reveal.ready), reveal.message || (reveal.chrome ? `reveal.js ${reveal.version || ''} · ${reveal.chrome}` : '未探测'), reveal.ready ? '<span class="badge badge--green">可用</span>' : '<span class="badge badge--muted">未就绪</span>')}
  </div>`;
}

function optionOptions(list, selected, inheritLabel) {
  const prefix = inheritLabel !== undefined
    ? `<option value="" ${selected === '' ? 'selected' : ''}>${esc(inheritLabel)}</option>`
    : '';
  return prefix + list.map((item) => `<option value="${esc(item.id)}" ${selected === item.id ? 'selected' : ''}>${esc(item.label)}</option>`).join('');
}

/**
 * Global settings controls (no inherit option) or project override controls
 * (allowInherit=true, select value '' means inherit global).
 */
export function enhancementFieldsHtml({
  idPrefix = 'set',
  boot,
  effective = DEFAULT_EFFECTIVE_ENHANCEMENTS,
  sources = {},
  overrides = null,
  allowInherit = false,
}) {
  const options = enhancementOptions(boot);
  const labels = enhancementLabels(boot);
  const eff = { ...DEFAULT_EFFECTIVE_ENHANCEMENTS, ...(effective || {}) };
  const ov = overrides || {};
  const sourceLabel = (field) => {
    const source = sources?.[field];
    if (source === 'project') return '项目覆盖';
    if (source === 'global') return '全局';
    if (source === 'default') return '默认';
    return '';
  };
  const selected = (field) => {
    if (!allowInherit) return eff[field];
    const value = ov[field];
    if (value === undefined || value === null) return '';
    return value === true ? 'true' : value === false ? 'false' : String(value);
  };
  const inherit = (field) => `继承全局（当前：${labels[field](eff[field])}${sourceLabel(field) ? ` · ${sourceLabel(field)}` : ''}）`;
  const pptSelected = allowInherit
    ? selected('pptStoryboard')
    : (eff.pptStoryboard === false ? 'false' : 'true');
  const pptOptions = [
    ...(allowInherit ? [`<option value="" ${pptSelected === '' ? 'selected' : ''}>${esc(inherit('pptStoryboard'))}</option>`] : []),
    `<option value="true" ${pptSelected === 'true' ? 'selected' : ''}>开启</option>`,
    `<option value="false" ${pptSelected === 'false' ? 'selected' : ''}>关闭</option>`,
  ].join('');
  const globalPptRenderer = boot?.settings?.render?.pptRenderer === 'reveal-js' ? 'reveal-js' : 'builtin';
  const rawPptRenderer = effective?.pptRenderer;
  const effectivePptRenderer = rawPptRenderer === 'reveal-js' || rawPptRenderer === 'builtin' ? rawPptRenderer : globalPptRenderer;
  const pptRendererSelected = allowInherit ? selected('pptRenderer') : effectivePptRenderer;
  const pptRendererOptions = optionOptions(
    options.pptRenderer,
    pptRendererSelected,
    allowInherit ? inherit('pptRenderer') : undefined,
  );
  return `
    <div class="setting-row">
      <div class="setting-row__label">口型同步<small>照片级口型推理；auto 在模型就绪时启用，失败回退静态不阻断出片</small></div>
      <div class="setting-row__control"><select class="select" id="${idPrefix}-lip-sync" data-enhancement="lipSync">${optionOptions(options.lipSync, selected('lipSync'), allowInherit ? inherit('lipSync') : undefined)}</select></div>
    </div>
    <div class="setting-row">
      <div class="setting-row__label">分镜动效<small>rich 元素级入场/绘制/强调/转场；basic 仅基础淡入滑入；off 静态</small></div>
      <div class="setting-row__control"><select class="select" id="${idPrefix}-motion" data-enhancement="motion">${optionOptions(options.motion, selected('motion'), allowInherit ? inherit('motion') : undefined)}</select></div>
    </div>
    <div class="setting-row">
      <div class="setting-row__label">动效风格<small>商务 PPT（干净卡片/路径绘制）或手绘（纸纹/轻微抖动/蜡笔色）</small></div>
      <div class="setting-row__control"><select class="select" id="${idPrefix}-motion-style" data-enhancement="motionStyle">${optionOptions(options.motionStyle, selected('motionStyle'), allowInherit ? inherit('motionStyle') : undefined)}</select></div>
    </div>
    <div class="setting-row">
      <div class="setting-row__label">PPT 风分镜<small>按镜头文本/用途自动生成流程步骤或要点对比卡片；关闭后回退手绘/静态</small></div>
      <div class="setting-row__control"><select class="select" id="${idPrefix}-ppt-storyboard" data-enhancement="pptStoryboard">${pptOptions}</select></div>
    </div>
    <div class="setting-row">
      <div class="setting-row__label">PPT 渲染器<small>内置 Pillow 最快；reveal.js 由本机 Chrome/Edge 无头截图，失败或超时会显式回退内置并记录</small></div>
      <div class="setting-row__control"><select class="select" id="${idPrefix}-ppt-renderer" data-enhancement="pptRenderer">${pptRendererOptions}</select></div>
    </div>`;
}

export function readEnhancementSelects(root, idPrefix = 'set') {
  const valueOf = (selectorName) => {
    const element = root.querySelector(`#${idPrefix}-${selectorName}`);
    return element ? element.value : undefined;
  };
  const field = (selectorName, key) => {
    const value = valueOf(selectorName);
    if (value === undefined) return undefined;
    if (value === '') return null;
    if (key === 'pptStoryboard') return value === 'true';
    return value;
  };
  return {
    lipSync: field('lip-sync', 'lipSync'),
    motion: field('motion', 'motion'),
    motionStyle: field('motion-style', 'motionStyle'),
    pptStoryboard: field('ppt-storyboard', 'pptStoryboard'),
    pptRenderer: field('ppt-renderer', 'pptRenderer'),
  };
}

/** Global settings render payload additions (keeps legacy illustrationMotion in sync). */
export function readGlobalEnhancementPayload(root) {
  const values = readEnhancementSelects(root, 'set');
  const lipSync = values.lipSync || 'auto';
  const motion = values.motion || 'rich';
  return {
    lipSync,
    motion,
    motionStyle: values.motionStyle || 'auto',
    pptStoryboard: values.pptStoryboard === null ? true : values.pptStoryboard,
    ...(values.pptRenderer !== undefined ? { pptRenderer: values.pptRenderer || 'builtin' } : {}),
    illustrationMotion: motion !== 'off',
  };
}

/** Project-level override patch: '' inherits (null clears), explicit values persist. */
export function readProjectEnhancementPatch(root) {
  const values = readEnhancementSelects(root, 'ps');
  const patch = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    if (value === null) patch[key] = null;
    else patch[key] = value;
  }
  return patch;
}

export function effectiveSummaryHtml(boot, effectiveInfo, health = {}) {
  const eff = { ...DEFAULT_EFFECTIVE_ENHANCEMENTS, ...(effectiveInfo?.effective || {}) };
  const labels = enhancementLabels(boot);
  const sources = effectiveInfo?.sources || {};
  const sourceLabel = (field) => ({ project: '项目', global: '全局', default: '默认' }[sources[field]] || '默认');
  const lip = health.lipSync || {};
  const motion = health.motionEngine || {};
  const story = health.storyboard || {};
  const explicitPpt = effectiveInfo?.effective?.pptRenderer;
  const pptDisplay = explicitPpt === 'builtin' || explicitPpt === 'reveal-js'
    ? { renderer: explicitPpt, source: effectiveInfo?.sources?.pptRenderer || 'global' }
    : resolvePptRendererDisplay(boot, effectiveInfo?.overrides || {});
  const revealReady = Boolean(health.reveal?.ready);
  const pptSourceText = { project: '项目', global: '全局', default: '默认' }[pptDisplay.source] || '默认';
  return `<div class="meta-list" data-effective-summary>
    <div class="meta-row"><span>口型同步</span><b>${esc(labels.lipSync(eff.lipSync))} · ${esc(sourceLabel('lipSync'))} · ${lip.ready ? (lip.degraded ? '降级' : '就绪') : '未就绪'}</b></div>
    <div class="meta-row"><span>分镜动效</span><b>${esc(labels.motion(eff.motion))} / ${esc(labels.motionStyle(eff.motionStyle))} · ${esc(sourceLabel('motion'))}</b></div>
    <div class="meta-row"><span>PPT 分镜</span><b>${eff.pptStoryboard ? '开启' : '关闭'} · ${esc(sourceLabel('pptStoryboard'))} · ${story.ready ? '模板就绪' : '未就绪'}</b></div>
    <div class="meta-row" data-effective-row="pptRenderer"><span>PPT 渲染器</span><b>${esc(labels.pptRenderer(pptDisplay.renderer))} · ${esc(pptSourceText)}${pptDisplay.renderer === 'reveal-js' ? ` · ${revealReady ? 'Chrome 就绪' : 'Chrome 未就绪'}` : ''}</b></div>
  </div>`;
}

export function timingBreakdown(logs = []) {
  const line = (logs || []).map((log) => String(log?.message || log || '')).find((message) => message.startsWith('耗时分解：'));
  if (!line) return '';
  return line.replace(/^耗时分解：/, '');
}
