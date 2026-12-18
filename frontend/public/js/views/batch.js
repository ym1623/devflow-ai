import { api } from '../api.js';
import { toast } from '../ui.js';
import { esc, icon } from '../util.js';

let state = null;

function pad(value) {
  return String(value).padStart(2, '0');
}

function defaultStart() {
  const date = new Date(Date.now() + 86400000);
  date.setHours(20, 0, 0, 0);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ensureState(ctx, accounts) {
  if (state) return state;
  const boot = ctx.state.boot;
  const edgeVoice = boot.voices.find((voice) => voice.engine === 'edge') || boot.voices[0];
  const firstStyle = accounts[0]?.style || {};
  state = {
    topics: '',
    platform: '抖音',
    duration: 45,
    tone: firstStyle.tone || '干货',
    sentenceStyle: firstStyle.sentenceStyle || 'balanced',
    goldenLineDensity: firstStyle.goldenLineDensity || 'medium',
    language: firstStyle.language || boot.settings.content?.language || 'zh',
    avatarId: boot.avatars[0]?.id || '',
    voiceId: edgeVoice?.id || '',
    subtitleStyle: 'impact',
    ratio: '9:16',
    bgm: 'none',
    outroEnabled: true,
    outroText: boot.settings.brand.ctaText || '',
    scheduleEnabled: true,
    accountId: accounts[0]?.id || '',
    startAt: defaultStart(),
    intervalHours: 24,
    render: false,
    busy: false,
    result: null,
  };
  return state;
}

function topicsOf() {
  return state.topics.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function formatSchedule(iso) {
  return new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function previewMarkup(ctx) {
  const topics = topicsOf();
  const accounts = ctx.accounts || [];
  const account = accounts.find((item) => item.id === state.accountId);
  const start = new Date(state.startAt || Date.now());
  const rows = topics.slice(0, 12).map((topic, index) => {
    const at = new Date(start.getTime() + index * state.intervalHours * 3600_000);
    return `<div class="batch-topic-row">
      <span class="mono faint">${String(index + 1).padStart(2, '0')}</span>
      <span class="batch-topic-row__text">${esc(topic)}</span>
      ${state.scheduleEnabled ? `<span class="tiny faint mono">${formatSchedule(at.toISOString())}</span>` : ''}
    </div>`;
  }).join('');

  if (state.result) {
    return `<div class="panel">
      <div class="panel__head"><div class="h3">已创建</div><span class="badge badge--green">${icon('check', 'icon--sm')} 成功</span></div>
      <div class="panel__body" style="display:flex;flex-direction:column;gap:10px">
        <div class="grid-2">
          <div class="stat"><div class="stat__label">新项目</div><div class="stat__value mono">${state.result.projects.length}</div></div>
          <div class="stat"><div class="stat__label">发布排期</div><div class="stat__value mono">${state.result.planCount}</div></div>
        </div>
        <div class="result-list">
          ${state.result.projects.map((project) => `<a class="result-row" href="/projects/${project.id}" data-link>
            <span>${esc(project.title)}</span>
            <span class="tiny faint">${project.status === 'queued' ? '排队渲染' : '草稿'}</span>
          </a>`).join('')}
        </div>
        ${state.result.jobs.length ? `<div class="badge badge--gold" style="align-self:flex-start">${icon('bolt', 'icon--sm')} ${state.result.jobs.length} 个渲染任务已排队</div>` : ''}
        ${state.result.projects.some((project) => project.status === 'draft') ? `<button class="btn btn--sm btn--soft" data-action="render-batch" style="align-self:flex-start">${icon('film', 'icon--sm')} 立即生成这 ${state.result.projects.filter((project) => project.status !== 'queued').length} 条成片</button>` : ''}
        <div style="display:flex;gap:8px;margin-top:2px">
          <a class="btn btn--sm btn--primary" href="/projects" data-link>查看作品库</a>
          <a class="btn btn--sm btn--ghost" href="/publish" data-link>去发布台</a>
        </div>
      </div>
    </div>`;
  }

  return `<div class="panel">
    <div class="panel__head"><div class="h3">排产预览</div><span class="tiny faint">${topics.length} 条</span></div>
    <div class="panel__body" style="display:flex;flex-direction:column;gap:10px">
      ${rows || '<p class="small muted">在左侧粘贴选题，每行一条。</p>'}
      ${topics.length > 12 ? `<div class="tiny faint">还有 ${topics.length - 12} 条未展示</div>` : ''}
      <div class="meta-list" style="margin-top:2px">
        <div class="meta-row"><span>账号</span><b>${esc(account ? `${account.platform} · ${account.name}` : '不排期')}</b></div>
        ${account?.style ? `<div class="meta-row"><span>内容配方</span><b>${esc(`${account.style.tone} · ${account.style.sentenceStyle} · 金句${account.style.goldenLineDensity}`)}</b></div>` : ''}
        <div class="meta-row"><span>节奏</span><b>${state.scheduleEnabled ? `每 ${state.intervalHours} 小时一条` : '仅创建草稿'}</b></div>
        <div class="meta-row"><span>预计总时长</span><b>${topics.length * state.duration}s</b></div>
        <div class="meta-row"><span>立即渲染</span><b>${state.render ? '是（排队）' : '否，先出草稿'}</b></div>
      </div>
    </div>
  </div>`;
}

function renderPreview(ctx, root) {
  const container = root.querySelector('#batch-preview');
  if (container) container.innerHTML = previewMarkup(ctx);
}

export async function batchView(ctx) {
  const accounts = (await api.accounts()).items;
  ctx.accounts = accounts;
  ensureState(ctx, accounts);
  if (!state.accountId) state.accountId = accounts[0]?.id || '';
  const boot = ctx.state.boot;

  const html = `<div>
    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow">批量排产</div>
        <h1>一次排好一周的口播</h1>
        <p>粘贴一组选题，批量生成脚本、排进发布日历；需要时直接排队渲染。</p>
      </div>
      <div class="page-actions">
        <button class="btn btn--ghost btn--sm" data-action="examples">${icon('spark', 'icon--sm')} 填入示例选题</button>
        <a class="btn btn--ghost btn--sm" href="/create" data-link>${icon('plus', 'icon--sm')} 单条精修</a>
      </div>
    </div>
    <div class="batch-layout">
      <div class="panel">
        <div class="panel__body" style="display:flex;flex-direction:column;gap:16px">
          <div class="field">
            <label class="field__label">选题列表 <span>每行一条，最多 20 条</span></label>
            <textarea class="textarea" id="batch-topics" style="min-height:160px" placeholder="AI 数字人探店怎么接第一单商单&#10;口播视频的前三秒怎么写&#10;一个人怎么跑通探店商单">${esc(state.topics)}</textarea>
            <div class="tiny faint" id="batch-count">${topicsOf().length} 条选题</div>
          </div>
          <div class="grid-2">
            <div class="field"><label class="field__label">平台</label>
              <select class="select" data-field="platform">${boot.meta.platforms.map((item) => `<option ${state.platform === item ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select>
            </div>
            <div class="field"><label class="field__label">单条时长</label>
              <select class="select" data-field="duration">${[30, 45, 60, 90].map((item) => `<option value="${item}" ${Number(state.duration) === item ? 'selected' : ''}>${item} 秒</option>`).join('')}</select>
            </div>
            <div class="field"><label class="field__label">语气</label>
              <select class="select" data-field="tone">${boot.meta.tones.map((item) => `<option ${state.tone === item ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select>
            </div>
            <div class="field"><label class="field__label">脚本语言</label>
              <select class="select" data-field="language">${(boot.meta.contentOptions?.languages || [{ id: 'zh', label: '中文' }, { id: 'en', label: 'English' }]).map((item) => `<option value="${item.id}" ${state.language === item.id ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}</select>
            </div>
            <div class="field"><label class="field__label">画幅</label>
              <select class="select" data-field="ratio">${boot.meta.ratios.map((item) => `<option value="${item.id}" ${state.ratio === item.id ? 'selected' : ''}>${item.label}</option>`).join('')}</select>
            </div>
            <div class="field"><label class="field__label">数字人形象</label>
              <select class="select" data-field="avatarId">${boot.avatars.map((avatar) => `<option value="${avatar.id}" ${state.avatarId === avatar.id ? 'selected' : ''}>${esc(avatar.name)} · ${esc(avatar.role)}</option>`).join('')}</select>
            </div>
            <div class="field"><label class="field__label">音色</label>
              <select class="select" data-field="voiceId">${boot.voices.map((voice) => `<option value="${voice.id}" ${state.voiceId === voice.id ? 'selected' : ''}>${esc(voice.name)}</option>`).join('')}</select>
            </div>
            <div class="field"><label class="field__label">画面模板</label>
              <select class="select" data-field="subtitleStyle">${boot.meta.templates.map((template) => `<option value="${template.id}" ${state.subtitleStyle === template.id ? 'selected' : ''}>${esc(template.name)}</option>`).join('')}</select>
            </div>
            <div class="field"><label class="field__label">背景音乐</label>
              <select class="select" data-field="bgm">
                <option value="none" ${state.bgm === 'none' ? 'selected' : ''}>无音乐</option>
                ${(boot.meta.bgm || []).map((track) => `<option value="${track.id}" ${state.bgm === track.id ? 'selected' : ''}>${esc(track.name)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field">
            <label class="field__label">片尾 CTA</label>
            <div class="outro-row">
              <button class="switch ${state.outroEnabled ? 'is-on' : ''}" type="button" data-toggle="outro" aria-label="片尾 CTA"></button>
              <input class="input" id="batch-outro-text" value="${esc(state.outroText)}" ${state.outroEnabled ? '' : 'disabled'} />
            </div>
          </div>
          <div class="panel" style="background:rgba(255,255,255,.015)">
            <div class="panel__body" style="display:flex;flex-direction:column;gap:14px">
              <div style="display:flex;align-items:center;gap:10px">
                <button class="switch ${state.scheduleEnabled ? 'is-on' : ''}" type="button" data-toggle="schedule" aria-label="自动排期"></button>
                <div>
                  <div class="small" style="font-weight:600">自动排进发布日历</div>
                  <div class="tiny faint">按固定节奏为每条成片创建发布计划</div>
                </div>
              </div>
              <div class="grid-2" style="opacity:${state.scheduleEnabled ? 1 : 0.45};pointer-events:${state.scheduleEnabled ? 'auto' : 'none'}">
                <div class="field"><label class="field__label">发布账号</label>
                  <select class="select" data-field="accountId">${accounts.map((account) => `<option value="${account.id}" ${state.accountId === account.id ? 'selected' : ''}>${esc(account.platform)} · ${esc(account.name)}</option>`).join('')}</select>
                </div>
                <div class="field"><label class="field__label">首条发布时间</label>
                  <input class="input" type="datetime-local" id="batch-start" value="${esc(state.startAt)}" />
                </div>
                <div class="field"><label class="field__label">发布间隔</label>
                  <select class="select" data-field="intervalHours">${[[12, '每 12 小时'], [24, '每天'], [48, '每 2 天'], [168, '每周']].map(([value, label]) => `<option value="${value}" ${Number(state.intervalHours) === value ? 'selected' : ''}>${label}</option>`).join('')}</select>
                </div>
              </div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <button class="switch ${state.render ? 'is-on' : ''}" type="button" data-toggle="render" aria-label="立即渲染"></button>
            <div>
              <div class="small" style="font-weight:600">生成后立即排队渲染</div>
              <div class="tiny faint">渲染在本机排队执行；关闭则先保留草稿，稍后逐条生成</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--line);padding-top:14px">
            <span class="tiny faint">${topicsOf().length ? `将生成 ${topicsOf().length} 个项目${state.scheduleEnabled ? '，并排入日历' : ''}` : '还没有选题'}</span>
            <button class="btn btn--primary" data-action="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? '<span class="spinner"></span> 创建中…' : `${icon('layers', 'icon--sm')} 批量生成${state.scheduleEnabled ? '并排期' : ''}`}</button>
          </div>
        </div>
      </div>
      <div class="batch-preview" id="batch-preview">${previewMarkup(ctx)}</div>
    </div>
  </div>`;

  function updatePreview(root) {
    renderPreview(ctx, root);
    const count = root.querySelector('#batch-count');
    if (count) count.textContent = `${topicsOf().length} 条选题`;
  }

  return {
    html,
    mount(root) {
      const topicsArea = root.querySelector('#batch-topics');
      topicsArea?.addEventListener('input', () => {
        state.topics = topicsArea.value;
        updatePreview(root);
      });
      root.querySelectorAll('[data-field]').forEach((select) => {
        select.addEventListener('change', () => {
          const field = select.dataset.field;
          state[field] = field === 'duration' || field === 'intervalHours' ? Number(select.value) : select.value;
          if (field === 'accountId') {
            const account = (ctx.accounts || []).find((item) => item.id === state.accountId);
            if (account?.style) {
              state.tone = account.style.tone;
              state.sentenceStyle = account.style.sentenceStyle;
              state.goldenLineDensity = account.style.goldenLineDensity;
              state.language = account.style.language || 'zh';
              const toneSelect = root.querySelector('[data-field="tone"]');
              if (toneSelect) toneSelect.value = state.tone;
              const languageSelect = root.querySelector('[data-field="language"]');
              if (languageSelect) languageSelect.value = state.language;
            }
          }
          updatePreview(root);
        });
      });
      root.querySelector('#batch-start')?.addEventListener('change', (event) => {
        state.startAt = event.target.value;
        updatePreview(root);
      });
      root.querySelector('#batch-outro-text')?.addEventListener('input', (event) => {
        state.outroText = event.target.value;
      });
      root.querySelectorAll('[data-toggle]').forEach((button) => {
        button.addEventListener('click', () => {
          const key = button.dataset.toggle;
          const prop = key === 'schedule' ? 'scheduleEnabled' : key;
          state[prop] = !state[prop];
          button.classList.toggle('is-on', state[prop]);
          if (key === 'outro') {
            const input = root.querySelector('#batch-outro-text');
            if (input) input.disabled = !state.outroEnabled;
          }
          if (key === 'schedule') ctx.refresh();
          else updatePreview(root);
        });
      });
      root.querySelector('[data-action="examples"]')?.addEventListener('click', () => {
        state.topics = [
          'AI 数字人探店怎么接第一单商单',
          '口播视频的前三秒怎么写',
          '普通人做自媒体的三个误区',
          '一条视频讲清报价与交付',
          '数字人形象怎么选才不违和',
          '为什么你的口播没人看',
          '一周内容排期怎么做',
        ].join('\n');
        state.result = null;
        ctx.refresh();
      });
      root.querySelector('[data-action="submit"]')?.addEventListener('click', async () => {        const topics = topicsOf();
        if (!topics.length) {
          toast('先填写至少一个选题', 'error');
          return;
        }
        if (topics.length > 20) {
          toast('一次最多 20 条', 'error');
          return;
        }
        state.busy = true;
        const button = root.querySelector('[data-action="submit"]');
        button.disabled = true;
        button.innerHTML = '<span class="spinner"></span> 创建中…';
        try {
          const result = await api.batch({
            topics,
            platform: state.platform,
            duration: state.duration,
            tone: state.tone,
            accountId: state.accountId || undefined,
            recipe: {
              tone: state.tone,
              sentenceStyle: state.sentenceStyle,
              goldenLineDensity: state.goldenLineDensity,
              language: state.language,
            },
            language: state.language,
            avatarId: state.avatarId,
            voiceId: state.voiceId,
            subtitleStyle: state.subtitleStyle,
            ratio: state.ratio,
            bgm: state.bgm,
            outroEnabled: state.outroEnabled,
            outroText: state.outroText,
            render: state.render,
            schedule: state.scheduleEnabled && state.accountId
              ? { accountId: state.accountId, startAt: new Date(state.startAt).toISOString(), intervalHours: state.intervalHours }
              : null,
          });
          state.result = result;
          state.busy = false;
          toast(`已生成 ${result.projects.length} 个项目${result.planCount ? '，并排入日历' : ''}`, 'success');
          await ctx.reloadBoot();
          ctx.refresh();
        } catch (error) {
          state.busy = false;
          toast(error.message, 'error');
          button.disabled = false;
          button.innerHTML = `${icon('layers', 'icon--sm')} 批量生成`;
        }
      });
      root.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-action="render-batch"]');
        if (!button || !state.result) return;
        const pending = state.result.projects.filter((project) => project.status === 'draft');
        if (!pending.length) return;
        button.disabled = true;
        button.innerHTML = '<span class="spinner"></span> 排队中…';
        let queued = 0;
        for (const project of pending) {
          try {
            await api.renderProject(project.id);
            queued += 1;
            project.status = 'queued';
          } catch (error) {
            /* skip failures, report below */
          }
        }
        toast(queued ? `已排队 ${queued} 条成片，可在任务中心查看进度` : '排队失败，请稍后重试', queued ? 'success' : 'error');
        await ctx.reloadBoot();
        ctx.refresh();
      });
    },
  };
}
