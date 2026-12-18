import { api } from '../api.js';
import { playAvatarPreview } from '../avatar-preview.js';
import { avatarCard, costTable, templateBackground, templateCard, voiceRow } from '../components.js';
import { emptyState, speak, toast } from '../ui.js';
import { esc, estimateSeconds, fmtChars, fmtDuration, icon, uid } from '../util.js';

let draft = null;

function newDraft(overrides = {}) {
  return {
    step: 1,
    topic: '',
    platform: '抖音',
    duration: 60,
    tone: '干货',
    accountId: '',
    sentenceStyle: 'balanced',
    goldenLineDensity: 'medium',
    language: 'zh',
    audience: '',
    angles: [],
    angle: null,
    script: null,
    avatarId: '',
    voiceId: '',
    template: 'impact',
    ratio: '9:16',
    speed: 1,
    bgm: 'none',
    outroEnabled: true,
    outroText: '',
    busy: '',
    ...overrides,
  };
}

function ensureDraft(ctx, query) {
  const topic = query.get('topic') || '';
  const defaultRecipe = ctx.state.boot.settings.content || { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium', language: 'zh' };
  const recipeDefaults = {
    tone: defaultRecipe.tone || '干货',
    sentenceStyle: defaultRecipe.sentenceStyle || 'balanced',
    goldenLineDensity: defaultRecipe.goldenLineDensity || 'medium',
    language: defaultRecipe.language || 'zh',
  };
  if (topic) {
    draft = newDraft({
      topic,
      platform: query.get('platform') || '抖音',
      duration: Number(query.get('duration')) || 60,
      ...recipeDefaults,
      avatarId: query.get('avatar') || ctx.state.boot.avatars[0]?.id || '',
      voiceId: (ctx.state.boot.voices.find((voice) => voice.engine === 'edge') || ctx.state.boot.voices[0])?.id || '',
      outroText: ctx.state.boot.settings.brand.ctaText || '关注我，每周拆一个能上手的实战方法',
    });
    return;
  }
  if (!draft) {
    draft = newDraft({
      ...recipeDefaults,
      avatarId: ctx.state.boot.avatars[0]?.id || '',
      voiceId: (ctx.state.boot.voices.find((voice) => voice.engine === 'edge') || ctx.state.boot.voices[0])?.id || '',
    });
  }
  if (!draft.avatarId) draft.avatarId = ctx.state.boot.avatars[0]?.id || '';
  if (!draft.voiceId) draft.voiceId = ctx.state.boot.voices[0]?.id || '';
  if (!draft.outroText) draft.outroText = ctx.state.boot.settings.brand.ctaText || '关注我，每周拆一个能上手的实战方法';
  const presetAvatar = query.get('avatar');
  if (presetAvatar && ctx.state.boot.avatars.some((avatar) => avatar.id === presetAvatar)) {
    draft.avatarId = presetAvatar;
  }
}

function totalSeconds(script) {
  return (script?.shots || []).reduce((sum, shot) => sum + (Number(shot.seconds) || 0), 0);
}

function estimateCost(script, settings) {
  const seconds = totalSeconds(script);
  const chars = (script?.shots || []).reduce((sum, shot) => sum + fmtChars(shot.text), 0);
  const costs = settings.costs;
  return {
    seconds,
    chars,
    local: 0,
    cloud: Math.round((seconds * costs.cloudAvatarPerSecond + (chars / 1000) * costs.ttsPerThousandChars + costs.llmPerCall + costs.editingPerVideo) * 100) / 100,
  };
}

/* ---------------- preview ---------------- */
function previewMarkup(ctx) {
  const avatar = ctx.state.boot.avatars.find((item) => item.id === draft.avatarId);
  const shot = draft.script?.shots?.[0];
  const title = draft.script?.title || draft.angle?.title || draft.topic || '你的口播标题会显示在这里';
  const subtitle = shot?.text ? shot.text.slice(0, 46) : '字幕会跟随配音节奏自动对齐';
  return `<div class="wizard__preview">
    <div class="phone">
      <div class="phone__screen" style="background-image:url('${templateBackground(draft.template)}')">
        <div class="phone__notch"></div>
        <span class="phone__tag">${esc(draft.ratio)} · ${esc(draft.platform)}</span>
        ${avatar ? `<img class="phone__avatar" src="${esc(avatar.image)}" alt="" />` : ''}
        <div class="phone__title">${esc(title)}</div>
        <div class="phone__sub" id="preview-sub">${esc(subtitle)}</div>
        <div class="phone__bar"><i></i></div>
      </div>
    </div>
    <div class="preview-meta">
      <div class="preview-meta__row"><span>时长</span><b class="mono" id="preview-duration">${fmtDuration(totalSeconds(draft.script))}</b></div>
      <div class="preview-meta__row"><span>镜头</span><b class="mono">${draft.script?.shots?.length || 0} 个</b></div>
      <div class="preview-meta__row"><span>形象</span><b>${avatar ? esc(avatar.name) : '未选择'}</b></div>
      <div class="preview-meta__row"><span>画面</span><b>${esc(draft.template)}</b></div>
    </div>
  </div>`;
}

/* ---------------- steps ---------------- */
function stepTopic(ctx) {
  const boot = ctx.state.boot;
  const contentOptions = boot.meta?.contentOptions || {
    languages: [{ id: 'zh', label: '中文' }, { id: 'en', label: 'English' }],
    sentenceStyles: [
      { id: 'balanced', label: '均衡', note: '原句长短结合，信息与节奏平衡' },
      { id: 'short', label: '短句', note: '拆短句子、去掉口头赘词' },
      { id: 'story', label: '叙事', note: '加入第一人称叙事铺垫' },
    ],
    goldenDensities: [
      { id: 'low', label: '少', note: '几乎不放金句' },
      { id: 'medium', label: '适中', note: '每个结构段留一句' },
      { id: 'high', label: '高', note: '每段多给一句金句' },
    ],
  };
  const accounts = boot.accounts || [];
  const activeAccount = accounts.find((account) => account.id === draft.accountId);
  return `<div class="wizard__panel">
    <h2>先定选题</h2>
    <p class="lede">写清楚“对谁、说什么”，工场会把它拆成 3 个可拍的角度。</p>
    <div style="display:flex;flex-direction:column;gap:18px;margin-top:20px">
      <div class="field">
        <label class="field__label">主题 / 选题 <span>一句话即可</span></label>
        <textarea class="textarea" id="topic-input" placeholder="例如：AI 数字人探店怎么接第一单商单">${esc(draft.topic)}</textarea>
      </div>
      <div class="field">
        <label class="field__label">目标平台</label>
        <div class="segmented" data-group="platform">
          ${boot.meta.platforms.map((item) => `<button type="button" data-value="${esc(item)}" class="${draft.platform === item ? 'is-active' : ''}">${esc(item)}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label class="field__label">目标时长</label>
        <div class="segmented" data-group="duration">
          ${[30, 45, 60, 90, 600].map((item) => `<button type="button" data-value="${item}" class="${Number(draft.duration) === item ? 'is-active' : ''}">${item} 秒</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label class="field__label">语气</label>
        <div class="segmented" data-group="tone">
          ${boot.meta.tones.map((item) => `<button type="button" data-value="${esc(item)}" class="${draft.tone === item ? 'is-active' : ''}">${esc(item)}</button>`).join('')}
        </div>
      </div>
      <div class="inline-fields">
        <div class="field">
          <label class="field__label">脚本语言</label>
          <select class="select" id="language-select">
            ${(contentOptions.languages || [{ id: 'zh', label: '中文' }, { id: 'en', label: 'English' }]).map((item) => `<option value="${esc(item.id)}" ${(draft.language || 'zh') === item.id ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field__label">内容配方 <span>账号风格 / 全局默认</span></label>
          <select class="select" id="account-select">
            <option value="">不指定账号（使用全局内容配方）</option>
            ${accounts.map((account) => `<option value="${esc(account.id)}" ${draft.accountId === account.id ? 'selected' : ''}>${esc(account.platform)} · ${esc(account.name)}${account.style ? `（${esc(account.style.tone)} / ${esc(account.style.sentenceStyle)} / ${esc(account.style.goldenLineDensity)}）` : ''}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field__label">句式</label>
          <select class="select" id="sentence-style-select">
            ${contentOptions.sentenceStyles.map((item) => `<option value="${esc(item.id)}" ${draft.sentenceStyle === item.id ? 'selected' : ''}>${esc(item.label)} · ${esc(item.note)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field__label">金句密度</label>
          <select class="select" id="golden-density-select">
            ${contentOptions.goldenDensities.map((item) => `<option value="${esc(item.id)}" ${draft.goldenLineDensity === item.id ? 'selected' : ''}>${esc(item.label)} · ${esc(item.note)}</option>`).join('')}
          </select>
        </div>
      </div>
      ${activeAccount?.style ? `<p class="tiny faint">已载入账号「${esc(activeAccount.name)}」的配方：${esc(activeAccount.style.tone)} · ${esc(activeAccount.style.sentenceStyle)} · 金句${esc(activeAccount.style.goldenLineDensity)}；可继续微调。</p>` : ''}
      <div class="field">
        <label class="field__label">目标人群 <span>可留空</span></label>
        <input class="input" id="audience-input" placeholder="例如：想用 AI 做副业的上班族" value="${esc(draft.audience)}" />
      </div>
    </div>
    <div class="wizard__foot">
      <span class="tiny faint">${draft.angles.length ? `已生成 ${draft.angles.length} 个角度` : '生成后可以选择一个角度继续'}</span>
      <button class="btn btn--primary" data-action="angles" ${draft.busy === 'angles' ? 'disabled' : ''}>
        ${draft.busy === 'angles' ? '<span class="spinner"></span> 策划中…' : `${icon('wand', 'icon--sm')} 生成 3 个角度`}
      </button>
    </div>
    ${draft.angles.length ? `<div class="angle-grid">
      ${draft.angles.map((angle) => `<button type="button" class="angle ${draft.angle?.id === angle.id ? 'is-active' : ''}" data-angle="${esc(angle.id)}">
        <div class="angle__top">
          <span class="angle__title">${esc(angle.title)}</span>
          <span class="badge badge--muted">预计完播 ${Math.min(99, angle.retention || 40)}%</span>
        </div>
        <div class="angle__hook">“${esc(angle.hook)}”</div>
        <div class="angle__meta"><span>${esc(angle.format)}</span><span>·</span><span>${esc(angle.promise)}</span></div>
      </button>`).join('')}
    </div>` : ''}
    <div class="wizard__foot" style="margin-top:14px">
      <a class="link-btn" href="/" data-link>${icon('arrow-left', 'icon--sm')} 返回工作台</a>
      <button class="btn btn--primary" data-action="to-script" ${!draft.angle ? 'disabled' : ''}>下一步：生成脚本 ${icon('arrow-right', 'icon--sm')}</button>
    </div>
  </div>`;
}

function shotEditor(shot, index, total) {
  return `<div class="shot" data-shot="${shot.id}">
    <div class="shot__index">
      <span class="shot__num mono">${String(index + 1).padStart(2, '0')}</span>
      <span class="shot__purpose">${esc(shot.purpose)}</span>
    </div>
    <textarea data-shot-text="${shot.id}" spellcheck="false">${esc(shot.text)}</textarea>
    <div class="shot__side">
      <span class="shot__secs mono" data-shot-secs="${shot.id}">${(Number(shot.seconds) || 0).toFixed(1)}s</span>
      <div class="shot__ops">
        <button class="btn btn--icon btn--sm btn--ghost" data-shot-up="${shot.id}" title="上移" ${index === 0 ? 'disabled' : ''}>${icon('arrow-left', 'icon--sm')}</button>
        <button class="btn btn--icon btn--sm btn--ghost" data-shot-down="${shot.id}" title="下移" ${index === total - 1 ? 'disabled' : ''}>${icon('arrow-right', 'icon--sm')}</button>
        <button class="btn btn--icon btn--sm btn--ghost" data-shot-del="${shot.id}" title="删除">${icon('trash', 'icon--sm')}</button>
      </div>
    </div>
  </div>`;
}

function durationMeter(ctx) {
  const total = totalSeconds(draft.script);
  const target = Number(draft.duration);
  const ratio = target ? total / target : 0;
  const color = ratio > 1.25 ? 'var(--danger)' : ratio < 0.75 ? 'var(--gold)' : 'var(--green)';
  return `<div style="display:flex;align-items:center;gap:12px;padding:10px 13px;border:1px solid var(--line);border-radius:11px;background:rgba(255,255,255,.02)">
    <span class="tiny muted">脚本时长</span>
    <b class="mono" id="total-seconds" style="color:${color}">${fmtDuration(total)}</b>
    <div class="progress" style="flex:1;max-width:220px"><div class="progress__bar" style="width:${Math.min(100, (total / Math.max(1, target)) * 100)}%;background:${color}"></div></div>
    <span class="tiny faint">目标 ${target}s</span>
    <span class="tiny faint" style="margin-left:auto">${(draft.script?.shots || []).reduce((sum, shot) => sum + fmtChars(shot.text), 0)} 字</span>
  </div>`;
}

function stepScript(ctx) {
  if (!draft.script) {
    return `<div class="wizard__panel" style="display:grid;place-items:center;min-height:420px">
      <div style="text-align:center">
        <div class="spinner" style="width:26px;height:26px;border-width:3px"></div>
        <p class="muted small" style="margin-top:14px">正在把角度写成口播脚本…</p>
      </div>
    </div>`;
  }
  const script = draft.script;
  return `<div class="wizard__panel">
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">
      <div>
        <h2>口播脚本</h2>
        <p class="lede">${esc(script.tone)}语气 · ${script.shots.length} 个镜头 · 直接改文字，时长会自动重算</p>
      </div>
      <button class="btn btn--ghost btn--sm" data-action="regen-script">${icon('refresh', 'icon--sm')} 重新生成</button>
    </div>
    <div class="field" style="margin-top:16px">
      <label class="field__label">标题</label>
      <input class="input" id="script-title" value="${esc(script.title)}" />
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:14px">
      <button class="btn btn--sm btn--ghost" data-rewrite="hook">${icon('bolt', 'icon--sm')} 强化钩子</button>
      <button class="btn btn--sm btn--ghost" data-rewrite="spoken">${icon('mic', 'icon--sm')} 转口语</button>
      <button class="btn btn--sm btn--ghost" data-rewrite="trim">${icon('scissors', 'icon--sm')} 精简</button>
      <button class="btn btn--sm btn--ghost" data-rewrite="punch">${icon('spark', 'icon--sm')} 加金句</button>
      <button class="btn btn--sm btn--ghost" data-rewrite="cta">${icon('target', 'icon--sm')} 加 CTA</button>
    </div>
    <div style="margin-top:14px">${durationMeter(ctx)}</div>
    <div class="shot-list" id="shot-list">
      ${script.shots.map((shot, index) => shotEditor(shot, index, script.shots.length)).join('')}
    </div>
    <div class="wizard__foot">
      <button class="btn btn--ghost btn--sm" data-action="prev">${icon('arrow-left', 'icon--sm')} 上一步</button>
      <div style="display:flex;gap:8px">
        <button class="btn btn--ghost btn--sm" data-action="add-shot">${icon('plus', 'icon--sm')} 加镜头</button>
        <button class="btn btn--primary" data-action="to-look" ${script.shots.length ? '' : 'disabled'}>下一步：选形象 ${icon('arrow-right', 'icon--sm')}</button>
      </div>
    </div>
  </div>`;
}

function stepLook(ctx) {
  const boot = ctx.state.boot;
  return `<div class="wizard__panel">
    <h2>选形象、音色与画面</h2>
    <p class="lede">形象决定第一印象，音色决定观众停留，画面模板决定账号气质。</p>
    <div class="field" style="margin-top:18px">
      <label class="field__label">数字人形象 <span>${boot.avatars.length} 个可用</span></label>
      <div class="avatar-grid">
        ${boot.avatars.map((avatar) => avatarCard(avatar, avatar.id === draft.avatarId)).join('')}
        <button class="avatar-card" type="button" data-action="upload-avatar" style="display:grid;place-items:center;min-height:150px;border-style:dashed">
          <div style="text-align:center;color:var(--muted)">
            ${icon('upload', 'icon--lg')}
            <div class="tiny" style="margin-top:8px">上传真人形象</div>
          </div>
        </button>
      </div>
      <input type="file" id="avatar-file" accept="image/png,image/jpeg,image/webp" style="display:none" />
      <div class="tiny faint">内置形象会做口型同步、眨眼与头部微动；上传的真人照片${ctx.state.boot.health?.wav2lip?.ready ? '会走 Wav2Lip 照片级口型（较慢）' : '走静态合成'}，也可接入真实驱动服务。</div>
    </div>
    <div class="field" style="margin-top:18px">
      <label class="field__label">音色 <span>点击 ▶ 试听系统语音</span></label>
      <div class="voice-list">
        ${boot.voices.map((voice) => voiceRow(voice, voice.id === draft.voiceId)).join('')}
      </div>
    </div>
    <div class="field" style="margin-top:18px">
      <label class="field__label">画面模板</label>
      <div class="template-grid">
        ${boot.meta.templates.map((template) => templateCard(template, template.id === draft.template)).join('')}
      </div>
    </div>
    <div class="field" style="margin-top:18px">
      <label class="field__label">背景音乐 <span>本地免版权 · 自动闪避人声</span></label>
      <div class="bgm-grid">
        <div class="bgm-card ${draft.bgm === 'none' ? 'is-active' : ''}" data-bgm="none" role="button" tabindex="0">
          <span class="bgm-card__icon" style="color:var(--faint)">${icon('x')}</span>
          <span class="bgm-card__text"><b>无音乐</b><small>纯人声输出</small></span>
        </div>
        ${(boot.meta.bgm || []).map((track) => `<div class="bgm-card ${draft.bgm === track.id ? 'is-active' : ''}" data-bgm="${track.id}" role="button" tabindex="0">
          <span class="bgm-card__icon" style="color:${track.accent}">${icon('music')}</span>
          <span class="bgm-card__text"><b>${esc(track.name)}</b><small>${esc(track.note)}</small></span>
          <button class="bgm-card__play" type="button" data-bgm-play="${track.id}" title="试听">${icon('play', 'icon--sm')}</button>
        </div>`).join('')}
      </div>
    </div>
    <div class="field" style="margin-top:18px">
      <label class="field__label">片尾 CTA <span>最后几秒显示关注引导</span></label>
      <div class="outro-row">
        <button class="switch ${draft.outroEnabled ? 'is-on' : ''}" type="button" data-toggle="outro" aria-label="片尾 CTA"></button>
        <input class="input" id="outro-text" value="${esc(draft.outroText)}" ${draft.outroEnabled ? '' : 'disabled'} placeholder="例如：关注我，每周拆一个实战方法" />
      </div>
    </div>
    <div class="grid-2" style="margin-top:18px">
      <div class="field">
        <label class="field__label">画幅</label>
        <div class="segmented" data-group="ratio">
          ${boot.meta.ratios.map((item) => `<button type="button" data-value="${item.id}" class="${draft.ratio === item.id ? 'is-active' : ''}">${item.label}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label class="field__label">语速 <span id="speed-label">${Number(draft.speed).toFixed(2)}x</span></label>
        <input type="range" class="range" id="speed-range" min="0.8" max="1.2" step="0.05" value="${draft.speed}" />
      </div>
    </div>
    <div class="wizard__foot">
      <button class="btn btn--ghost btn--sm" data-action="prev">${icon('arrow-left', 'icon--sm')} 上一步</button>
      <button class="btn btn--primary" data-action="to-confirm">下一步：确认费用 ${icon('arrow-right', 'icon--sm')}</button>
    </div>
  </div>`;
}

function stepConfirm(ctx) {
  const script = draft.script;
  const avatar = ctx.state.boot.avatars.find((item) => item.id === draft.avatarId);
  const voice = ctx.state.boot.voices.find((item) => item.id === draft.voiceId);
  const cost = estimateCost(script, ctx.state.boot.settings);
  const tempProject = {
    engine: 'local',
    total: 0,
    cloudTotal: cost.cloud,
    lines: [
      { label: 'AI 选题与脚本', qty: '1 次', unit: '本地规则引擎', amount: 0, note: `云端约 ¥${ctx.state.boot.settings.costs.llmPerCall.toFixed(2)}` },
      { label: '配音合成', qty: `${cost.chars} 字`, unit: 'Edge 神经音色', amount: 0, note: `云端约 ¥${((cost.chars / 1000) * ctx.state.boot.settings.costs.ttsPerThousandChars).toFixed(2)}` },
      { label: '数字人驱动', qty: `${cost.seconds.toFixed(1)}s`, unit: '本地合成', amount: 0, note: `云端约 ¥${(cost.seconds * ctx.state.boot.settings.costs.cloudAvatarPerSecond).toFixed(2)}` },
      { label: '字幕与成片包装', qty: '1 条', unit: 'FFmpeg', amount: 0, note: `云端约 ¥${ctx.state.boot.settings.costs.editingPerVideo.toFixed(2)}` },
    ],
  };
  return `<div class="wizard__panel">
    <h2>确认与出片</h2>
    <p class="lede">成片在本机合成，不消耗云端额度。确认后开始配音与渲染。</p>
    <div class="grid-2" style="margin-top:18px">
      <div class="panel"><div class="panel__body" style="display:flex;gap:12px;align-items:center">
        ${avatar ? `<img src="${esc(avatar.image)}" style="width:62px;height:78px;object-fit:contain;background:#101013;border-radius:10px" />` : ''}
        <div>
          <div class="small" style="font-weight:600">${esc(draft.script?.title || '')}</div>
          <div class="tiny faint" style="margin-top:3px">${esc(avatar?.name || '形象')} · ${esc(voice?.name || '音色')}</div>
          <div class="tiny faint">${esc(draft.platform)} · ${esc(draft.ratio)} · ${fmtDuration(cost.seconds)}</div>
        </div>
      </div></div>
      <div class="panel"><div class="panel__body">
        <div class="tiny muted">镜头</div>
        <div class="h2 mono">${script?.shots?.length || 0}</div>
        <div class="tiny faint">${cost.chars} 字 · ${esc(draft.tone)}语气</div>
      </div></div>
    </div>
    ${costTable(tempProject)}
    <div class="confirm-box">
      <label class="check"><input type="checkbox" id="confirm-check" />
        <span>我已核对脚本与发布信息，确认使用当前脚本出片，并遵守平台内容规范（不含绝对化用语与违规承诺）。</span></label>
      <label class="check"><input type="checkbox" id="save-check" checked />
        <span>同时保留一份草稿，方便后续二次剪辑或换形象重出。</span></label>
    </div>
    <div class="wizard__foot">
      <button class="btn btn--ghost btn--sm" data-action="prev">${icon('arrow-left', 'icon--sm')} 上一步</button>
      <button class="btn btn--primary btn--lg" data-action="render" id="render-btn" disabled>${icon('film', 'icon--sm')} 生成成片</button>
    </div>
  </div>`;
}

/* ---------------- controller ---------------- */
export async function createView(ctx) {
  ensureDraft(ctx, new URLSearchParams(location.search));
  const steps = [
    { index: 1, name: '选题' },
    { index: 2, name: '脚本' },
    { index: 3, name: '形象与声音' },
    { index: 4, name: '确认出片' },
  ];

  const html = `<div class="wizard">
    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow">创作向导</div>
        <h1>把一个选题，做成一条口播</h1>
        <p>四步完成：选题 → 脚本 → 形象音色 → 出片，全程可回头修改。</p>
      </div>
      <div class="page-actions">
        <button class="btn btn--ghost btn--sm" data-action="reset">${icon('refresh', 'icon--sm')} 重新开始</button>
      </div>
    </div>
    <div class="stepper">
      ${steps.map((step, index) => `<div class="stepper__item ${draft.step === step.index ? 'is-active' : draft.step > step.index ? 'is-done' : ''}">
        <span class="stepper__num mono">${draft.step > step.index ? icon('check', 'icon--sm') : step.index}</span>
        <span>${step.name}</span>
      </div>${index < steps.length - 1 ? '<span class="stepper__line"></span>' : ''}`).join('')}
    </div>
    <div class="wizard__layout">
      <div id="wizard-step">
        ${draft.step === 1 ? stepTopic(ctx) : draft.step === 2 ? stepScript(ctx) : draft.step === 3 ? stepLook(ctx) : stepConfirm(ctx)}
      </div>
      ${previewMarkup(ctx)}
    </div>
  </div>`;

  function rerender(root) {
    const stepRoot = root.querySelector('#wizard-step');
    stepRoot.innerHTML = draft.step === 1 ? stepTopic(ctx) : draft.step === 2 ? stepScript(ctx) : draft.step === 3 ? stepLook(ctx) : stepConfirm(ctx);
    const preview = root.querySelector('.wizard__preview');
    if (preview) preview.outerHTML = previewMarkup(ctx);
    bind(root);
    updateStepper(root);
  }

  function updateStepper(root) {
    const items = root.querySelectorAll('.stepper__item');
    items.forEach((item, index) => {
      const step = index + 1;
      item.classList.toggle('is-active', draft.step === step);
      item.classList.toggle('is-done', draft.step > step);
      const num = item.querySelector('.stepper__num');
      if (num) num.innerHTML = draft.step > step ? icon('check', 'icon--sm') : String(step);
    });
  }

  async function loadScript() {
    draft.busy = 'script';
    rerender(viewEl);
    try {
      const result = await api.script({
        theme: draft.topic,
        angleTitle: draft.angle?.title,
        hook: draft.angle?.hook,
        platform: draft.platform,
        duration: draft.duration,
        tone: draft.tone,
        accountId: draft.accountId || undefined,
        recipe: {
          tone: draft.tone,
          sentenceStyle: draft.sentenceStyle,
          goldenLineDensity: draft.goldenLineDensity,
          language: draft.language,
        },
        language: draft.language,
        format: draft.angle?.format,
      });
      draft.script = result.script;
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      draft.busy = '';
      rerender(viewEl);
    }
  }

  function syncShotText(id, value) {
    const shot = draft.script.shots.find((item) => item.id === id);
    if (!shot) return;
    shot.text = value;
    shot.seconds = estimateSeconds(value, draft.speed);
    const secs = viewEl.querySelector(`[data-shot-secs="${id}"]`);
    if (secs) secs.textContent = `${shot.seconds.toFixed(1)}s`;
    const meter = viewEl.querySelector('#total-seconds');
    if (meter) meter.textContent = fmtDuration(totalSeconds(draft.script));
    const sub = viewEl.querySelector('#preview-sub');
    if (sub && draft.script.shots[0]) sub.textContent = draft.script.shots[0].text.slice(0, 46);
  }

  const viewEl = document.getElementById('view');

  function bind(root) {
    root.querySelector('#topic-input')?.addEventListener('input', (event) => {
      draft.topic = event.target.value;
    });
    root.querySelector('#audience-input')?.addEventListener('input', (event) => {
      draft.audience = event.target.value;
    });
    root.querySelector('#account-select')?.addEventListener('change', (event) => {
      draft.accountId = event.target.value;
      const account = (ctx.state.boot.accounts || []).find((item) => item.id === draft.accountId);
      if (account?.style) {
        draft.tone = account.style.tone;
        draft.sentenceStyle = account.style.sentenceStyle;
        draft.goldenLineDensity = account.style.goldenLineDensity;
        draft.language = account.style.language || 'zh';
        const sentence = root.querySelector('#sentence-style-select');
        if (sentence) sentence.value = draft.sentenceStyle;
        const golden = root.querySelector('#golden-density-select');
        if (golden) golden.value = draft.goldenLineDensity;
        const language = root.querySelector('#language-select');
        if (language) language.value = draft.language;
        root.querySelectorAll('[data-group="tone"] button').forEach((button) => {
          button.classList.toggle('is-active', button.dataset.value === draft.tone);
        });
      }
    });
    root.querySelector('#language-select')?.addEventListener('change', (event) => {
      draft.language = event.target.value;
      const voices = ctx.state.boot.voices || [];
      const preferred = draft.language === 'en'
        ? voices.find((voice) => /^en/i.test(voice.lang || '') || /^en-/i.test(voice.voiceKey))
        : voices.find((voice) => voice.engine === 'edge' && !/^en/i.test(voice.lang || '')) || voices.find((voice) => !/^en/i.test(voice.lang || ''));
      if (preferred) draft.voiceId = preferred.id;
    });
    root.querySelector('#sentence-style-select')?.addEventListener('change', (event) => {
      draft.sentenceStyle = event.target.value;
    });
    root.querySelector('#golden-density-select')?.addEventListener('change', (event) => {
      draft.goldenLineDensity = event.target.value;
    });
    root.querySelectorAll('[data-group]').forEach((group) => {
      group.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-value]');
        if (!button) return;
        const key = group.dataset.group;
        const raw = button.dataset.value;
        draft[key] = key === 'duration' ? Number(raw) : raw;
        group.querySelectorAll('button').forEach((item) => item.classList.toggle('is-active', item === button));
      });
    });
    root.querySelectorAll('[data-angle]').forEach((button) => {
      button.addEventListener('click', () => {
        draft.angle = draft.angles.find((angle) => angle.id === button.dataset.angle) || null;
        root.querySelectorAll('[data-angle]').forEach((item) => item.classList.toggle('is-active', item === button));
        const next = root.querySelector('[data-action="to-script"]');
        if (next) next.disabled = !draft.angle;
      });
    });
    root.querySelector('[data-action="angles"]')?.addEventListener('click', async () => {
      if (!draft.topic.trim()) {
        toast('先写一个选题', 'error');
        root.querySelector('#topic-input')?.focus();
        return;
      }
      draft.busy = 'angles';
      rerender(root);
      try {
        const result = await api.angles({
          theme: draft.topic,
          platform: draft.platform,
          duration: draft.duration,
          audience: draft.audience,
          tone: draft.tone,
          accountId: draft.accountId || undefined,
          recipe: {
            tone: draft.tone,
            sentenceStyle: draft.sentenceStyle,
            goldenLineDensity: draft.goldenLineDensity,
            language: draft.language,
          },
          language: draft.language,
        });
        draft.angles = result.angles;
        draft.angle = result.angles[0] || null;
      } catch (error) {
        toast(error.message, 'error');
      } finally {
        draft.busy = '';
        rerender(root);
      }
    });
    root.querySelector('[data-action="to-script"]')?.addEventListener('click', () => {
      draft.step = 2;
      void loadScript();
    });
    root.querySelector('[data-action="prev"]')?.addEventListener('click', () => {
      draft.step = Math.max(1, draft.step - 1);
      rerender(root);
    });
    root.querySelector('[data-action="to-look"]')?.addEventListener('click', () => {
      draft.step = 3;
      rerender(root);
    });
    root.querySelector('[data-action="to-confirm"]')?.addEventListener('click', () => {
      draft.step = 4;
      rerender(root);
    });
    root.querySelector('[data-action="regen-script"]')?.addEventListener('click', () => void loadScript());
    root.querySelector('[data-action="add-shot"]')?.addEventListener('click', () => {
      draft.script.shots.push({
        id: uid('shot'),
        purpose: '补充',
        text: '在这里补充一个新的镜头文案。',
        visual: '正面半身，眼神看镜头',
        seconds: 5,
      });
      rerender(root);
    });
    root.querySelectorAll('[data-shot-text]').forEach((area) => {
      area.addEventListener('input', () => syncShotText(area.dataset.shotText, area.value));
    });
    root.querySelectorAll('[data-shot-up]').forEach((button) => {
      button.addEventListener('click', () => {
        const index = draft.script.shots.findIndex((shot) => shot.id === button.dataset.shotUp);
        if (index > 0) {
          const [item] = draft.script.shots.splice(index, 1);
          draft.script.shots.splice(index - 1, 0, item);
          rerender(root);
        }
      });
    });
    root.querySelectorAll('[data-shot-down]').forEach((button) => {
      button.addEventListener('click', () => {
        const index = draft.script.shots.findIndex((shot) => shot.id === button.dataset.shotDown);
        if (index >= 0 && index < draft.script.shots.length - 1) {
          const [item] = draft.script.shots.splice(index, 1);
          draft.script.shots.splice(index + 1, 0, item);
          rerender(root);
        }
      });
    });
    root.querySelectorAll('[data-shot-del]').forEach((button) => {
      button.addEventListener('click', () => {
        draft.script.shots = draft.script.shots.filter((shot) => shot.id !== button.dataset.shotDel);
        rerender(root);
      });
    });
    root.querySelectorAll('[data-rewrite]').forEach((button) => {
      button.addEventListener('click', async () => {
        try {
          const result = await api.rewrite({ script: draft.script, op: button.dataset.rewrite });
          draft.script = result.script;
          rerender(root);
          toast('脚本已优化', 'success');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
    root.querySelector('#script-title')?.addEventListener('input', (event) => {
      draft.script.title = event.target.value;
    });
    root.querySelectorAll('[data-avatar]').forEach((button) => {
      button.addEventListener('click', (event) => {
        if (event.target.closest('[data-avatar-play]')) {
          const avatar = ctx.state.boot.avatars.find((item) => item.id === button.dataset.avatar);
          void playAvatarPreview(avatar);
          return;
        }
        draft.avatarId = button.dataset.avatar;
        rerender(root);
      });
    });
    root.querySelectorAll('[data-voice]').forEach((row) => {
      row.addEventListener('click', (event) => {
        if (event.target.closest('[data-voice-play]')) return;
        draft.voiceId = row.dataset.voice;
        rerender(root);
      });
    });
    root.querySelectorAll('[data-voice-play]').forEach((button) => {
      button.addEventListener('click', async (event) => {
        event.stopPropagation();
        const voice = ctx.state.boot.voices.find((item) => item.id === button.dataset.voicePlay);
        const sample = draft.script?.shots?.[0]?.text || '你好，这里是口播工场，这是一段音色试听。';
        await speak(sample.slice(0, 40), { rate: draft.speed, voiceName: voice?.name });
      });
    });
    root.querySelectorAll('[data-template]').forEach((button) => {
      button.addEventListener('click', () => {
        draft.template = button.dataset.template;
        rerender(root);
      });
    });
    root.querySelectorAll('[data-bgm]').forEach((card) => {
      card.addEventListener('click', (event) => {
        if (event.target.closest('[data-bgm-play]')) return;
        draft.bgm = card.dataset.bgm;
        rerender(root);
      });
    });
    root.querySelectorAll('[data-bgm-play]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        const track = (ctx.state.boot.meta.bgm || []).find((item) => item.id === button.dataset.bgmPlay);
        if (!track) return;
        if (!window.__vsAudio) window.__vsAudio = new Audio();
        const audio = window.__vsAudio;
        if (audio.src.endsWith(track.url) && !audio.paused) {
          audio.pause();
          button.innerHTML = icon('play', 'icon--sm');
          return;
        }
        audio.src = track.url;
        audio.volume = 0.7;
        audio.currentTime = 0;
        void audio.play();
        button.innerHTML = icon('pause', 'icon--sm');
        audio.onended = () => { button.innerHTML = icon('play', 'icon--sm'); };
      });
    });
    root.querySelector('[data-toggle="outro"]')?.addEventListener('click', (event) => {
      draft.outroEnabled = !draft.outroEnabled;
      const button = event.currentTarget;
      button.classList.toggle('is-on', draft.outroEnabled);
      const input = root.querySelector('#outro-text');
      if (input) input.disabled = !draft.outroEnabled;
    });
    root.querySelector('#outro-text')?.addEventListener('input', (event) => {
      draft.outroText = event.target.value;
    });
    root.querySelector('#speed-range')?.addEventListener('input', (event) => {
      draft.speed = Number(event.target.value);
      const label = root.querySelector('#speed-label');
      if (label) label.textContent = `${draft.speed.toFixed(2)}x`;
    });
    root.querySelector('[data-action="upload-avatar"]')?.addEventListener('click', () => {
      root.querySelector('#avatar-file')?.click();
    });
    root.querySelector('#avatar-file')?.addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const form = new FormData();
      form.append('name', file.name.replace(/\.[^.]+$/, '').slice(0, 12) || '自定义形象');
      form.append('role', '上传形象');
      form.append('file', file);
      try {
        const result = await api.uploadAvatar(form);
        const boot = await api.bootstrap();
        ctx.state.boot = boot;
        draft.avatarId = result.avatar.id;
        toast('形象已上传', 'success');
        rerender(root);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
    root.querySelector('#confirm-check')?.addEventListener('change', (event) => {
      const btn = root.querySelector('#render-btn');
      if (btn) btn.disabled = !event.target.checked;
    });
    root.querySelector('#render-btn')?.addEventListener('click', async () => {
      if (!root.querySelector('#confirm-check')?.checked) {
        toast('请先勾选确认', 'error');
        return;
      }
      const btn = root.querySelector('#render-btn');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> 正在创建任务…';
      try {
        const { project } = await api.createProject({
          topic: draft.topic,
          title: draft.script.title,
          platform: draft.platform,
          duration: draft.duration,
          ratio: draft.ratio,
          tone: draft.tone,
          accountId: draft.accountId || undefined,
          recipe: {
            tone: draft.tone,
            sentenceStyle: draft.sentenceStyle,
            goldenLineDensity: draft.goldenLineDensity,
            language: draft.language,
          },
          language: draft.language,
          angleTitle: draft.angle?.title || '',
          avatarId: draft.avatarId,
          voiceId: draft.voiceId,
          subtitleStyle: draft.template,
          speed: draft.speed,
          bgm: draft.bgm,
          outroEnabled: draft.outroEnabled,
          outroText: draft.outroText,
          script: draft.script,
        });
        await api.confirmCost(project.id);
        await api.renderProject(project.id);
        draft = null;
        toast('任务已开始，正在生成成片', 'success');
        ctx.navigate(`/projects/${project.id}`);
      } catch (error) {
        toast(error.message, 'error');
        btn.disabled = false;
        btn.innerHTML = `${icon('film', 'icon--sm')} 生成成片`;
      }
    });
    root.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
      const content = ctx.state.boot.settings.content || {};
      draft = newDraft({
        tone: content.tone || '干货',
        sentenceStyle: content.sentenceStyle || 'balanced',
        goldenLineDensity: content.goldenLineDensity || 'medium',
        language: content.language || 'zh',
        avatarId: ctx.state.boot.avatars[0]?.id || '',
        voiceId: ctx.state.boot.voices[0]?.id || '',
      });
      ctx.navigate('/create', { replace: true });
      ctx.refresh();
    });
  }

  const result = {
    html,
    mount(root) {
      bind(root);
    },
    softRefresh: null,
  };
  if (draft.step === 2 && !draft.script && draft.busy !== 'script') {
    void loadScript();
  }
  return result;
}
