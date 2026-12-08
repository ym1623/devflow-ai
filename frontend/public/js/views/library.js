import { api } from '../api.js';
import { playAvatarPreview } from '../avatar-preview.js';
import { avatarCard, templateBackground } from '../components.js';
import { confirmDialog, speak, toast } from '../ui.js';
import { esc, icon } from '../util.js';

let tab = 'avatars';

export async function libraryView(ctx) {
  const boot = ctx.state.boot;
  const avatars = boot.avatars || [];
  const voices = boot.voices || [];

  const tabsBar = `<div class="tabs" style="margin-bottom:18px">
    ${[['avatars', `数字人形象 ${avatars.length}`], ['voices', `音色 ${voices.length}`], ['templates', '画面模板']].map(([id, label]) => `<button class="tab ${tab === id ? 'is-active' : ''}" data-lib-tab="${id}">${label}</button>`).join('')}
  </div>`;

  function avatarsPane() {
    const photoReady = Boolean(boot.health?.wav2lip?.ready);
    return `<div class="tip-card" style="margin-bottom:14px">
      <div class="tip-card__title">${icon('user', 'icon--sm')} 数字人怎么选</div>
      <p>内置形象支持 2D 口型同步、眨眼与头部动作，可直接试演；上传真人照片${photoReady ? '会走 Wav2Lip 照片级口型（CPU，较慢）' : '目前走静态合成'}，需要更强的动作与表情可接入 HTTP 驱动服务。</p>
    </div>
    <div class="lib-grid">
      ${avatars.map((avatar) => `<div class="lib-card">
        <div class="lib-card__img" style="background:radial-gradient(120% 90% at 50% 8%, ${avatar.accent}2e, transparent 62%), #141418">
          <img src="${esc(avatar.image)}" alt="${esc(avatar.name)}" loading="lazy" />
        </div>
        <div class="lib-card__body">
          <div class="lib-card__name">${esc(avatar.name)}
            ${avatar.kind === 'upload'
              ? `<span class="badge ${photoReady ? 'badge--accent' : 'badge--blue'}">${photoReady ? '照片口型' : '静态合成'}</span>`
              : '<span class="badge badge--accent">口型同步</span>'}
          </div>
          <div class="lib-card__desc">${esc(avatar.description)}</div>
          <div class="tag-row" style="margin-top:4px">${avatar.tags.map((tag) => `<span class="tiny faint">#${esc(tag)}</span>`).join(' ')}</div>
          <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
            <a class="btn btn--sm btn--ghost" href="/create?avatar=${avatar.id}" data-link>${icon('spark', 'icon--sm')} 用它创作</a>
            ${avatar.kind === 'builtin' ? `<button class="btn btn--sm btn--ghost" data-preview-avatar="${avatar.id}">${icon('play', 'icon--sm')} 试演</button>` : ''}
            ${avatar.kind === 'upload' ? `<button class="btn btn--icon btn--sm btn--ghost" data-del-avatar="${avatar.id}" title="删除">${icon('trash', 'icon--sm')}</button>` : ''}
          </div>
        </div>
      </div>`).join('')}
      <button class="lib-card" data-action="upload" style="border-style:dashed;min-height:200px;justify-content:center;align-items:center;background:transparent">
        <div style="text-align:center;color:var(--muted);padding:20px">
          <div style="display:grid;place-items:center;width:44px;height:44px;border-radius:14px;border:1px dashed var(--line-strong);margin:0 auto 10px">${icon('upload')}</div>
          <div class="small">创建数字人</div>
          <div class="tiny faint" style="margin-top:4px">上传真人形象照片，用于静态合成或外部驱动</div>
        </div>
      </button>
      <input type="file" id="lib-avatar-file" accept="image/png,image/jpeg,image/webp" style="display:none" />
    </div>`;
  }

  function voicesPane() {
    return `<div style="max-width:760px;display:flex;flex-direction:column;gap:10px">
      ${voices.map((voice) => `<div class="panel"><div class="panel__body" style="display:flex;align-items:center;gap:14px">
        <button class="voice-row__play" data-play-voice="${voice.id}" style="width:38px;height:38px">${icon('play')}</button>
        <div style="flex:1;min-width:0">
          <div class="voice-row__name" style="font-size:14px">${esc(voice.name)}
            <span class="badge ${voice.engine === 'edge' ? 'badge--accent' : 'badge--muted'}">${voice.engine === 'edge' ? '神经网络' : '系统离线'}</span>
          </div>
          <div class="voice-row__desc">${esc(voice.description)}</div>
        </div>
        <div class="tag-row">${voice.tags.map((tag) => `<span class="chip chip--static">${esc(tag)}</span>`).join('')}</div>
      </div></div>`).join('')}
      <div class="tip-card" style="margin-top:6px">
        <div class="tip-card__title">${icon('mic', 'icon--sm')} 音色说明</div>
        <p>Edge 神经音色需要联网合成，失败时自动回退到 Windows 本地语音。若想使用自己的声音，可在设置中接入云端 TTS 服务。</p>
      </div>
    </div>`;
  }

  function templatesPane() {
    return `<div class="grid-2" style="max-width:900px">
      ${boot.meta.templates.map((template) => `<div class="panel" style="overflow:hidden">
        <div style="aspect-ratio:16/10;background:url('${templateBackground(template.id)}') center/cover;position:relative">
          <span class="badge" style="position:absolute;left:12px;top:12px;background:rgba(0,0,0,.5)">${esc(template.accent)}</span>
        </div>
        <div class="panel__body">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <div class="h3">${esc(template.name)}</div>
            <span class="tiny faint">${esc(template.id)}</span>
          </div>
          <p class="small muted" style="margin-top:5px">${esc(template.note)}</p>
          <div style="margin-top:10px"><a class="btn btn--sm btn--ghost" href="/create" data-link>用这个模板开始 ${icon('arrow-right', 'icon--sm')}</a></div>
        </div>
      </div>`).join('')}
    </div>`;
  }

  const html = `<div>
    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow">素材库</div>
        <h1>形象、声音与画面</h1>
        <p>所有素材都在本地，选择一次即可在创作向导中复用。</p>
      </div>
      <div class="page-actions">
        <a class="btn btn--primary" href="/create" data-link>${icon('plus', 'icon--sm')} 新建口播</a>
      </div>
    </div>
    ${tabsBar}
    <div id="lib-content">${tab === 'avatars' ? avatarsPane() : tab === 'voices' ? voicesPane() : templatesPane()}</div>
  </div>`;

  function bind(root) {
    root.querySelectorAll('[data-lib-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        tab = button.dataset.libTab;
        ctx.refresh();
      });
    });
    root.querySelector('[data-action="upload"]')?.addEventListener('click', () => root.querySelector('#lib-avatar-file')?.click());
    root.querySelector('#lib-avatar-file')?.addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const form = new FormData();
      form.append('name', file.name.replace(/\.[^.]+$/, '').slice(0, 12) || '自定义形象');
      form.append('role', '上传形象');
      form.append('file', file);
      try {
        await api.uploadAvatar(form);
        await ctx.reloadBoot();
        toast('形象已上传', 'success');
        ctx.refresh();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
    root.querySelectorAll('[data-del-avatar]').forEach((button) => {
      button.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: '删除形象', message: '删除后，引用该形象的项目需要重新选择形象。', confirmText: '删除', danger: true });
        if (!ok) return;
        await api.deleteAvatar(button.dataset.delAvatar);
        await ctx.reloadBoot();
        toast('已删除', 'success');
        ctx.refresh();
      });
    });
    root.querySelectorAll('[data-play-voice]').forEach((button) => {
      button.addEventListener('click', async () => {
        const voice = voices.find((item) => item.id === button.dataset.playVoice);
        await speak('这是音色试听，用来判断它是否适合你的内容。', { voiceName: voice?.name });
      });
    });
    root.querySelectorAll('[data-preview-avatar]').forEach((button) => {
      button.addEventListener('click', () => {
        const avatar = avatars.find((item) => item.id === button.dataset.previewAvatar);
        void playAvatarPreview(avatar);
      });
    });
  }

  return { html, mount: bind };
}
