import { api } from './api.js';
import { modal, toast } from './ui.js';
import { esc } from './util.js';

export async function playAvatarPreview(avatar) {
  if (!avatar) return;
  if (avatar.kind !== 'builtin') {
    toast('上传的真人形象暂不支持内置动画，可在设置中接入驱动服务', 'info');
    return;
  }
  void modal({
    title: `试演 · ${avatar.name}`,
    desc: '用现成音色生成一段口型与动作试演，首次约 15–25 秒，之后直接复用。',
    body: `<div style="max-width:300px;margin:0 auto">
      <div id="avatar-preview-slot" style="aspect-ratio:9/16;border-radius:16px;overflow:hidden;background:#0d0d10;display:grid;place-items:center">
        <div style="display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted)">
          <span class="spinner" style="width:24px;height:24px;border-width:3px"></span>
          <span class="small">正在生成口型试演…</span>
        </div>
      </div>
    </div>`,
    width: 400,
    actions: [{ label: '关闭', value: null, variant: 'ghost' }],
    onMount(overlay) {
      const slot = overlay.querySelector('#avatar-preview-slot');
      api.previewAvatar(avatar.id)
        .then(({ url }) => {
          if (!slot) return;
          slot.innerHTML = `<video src="${esc(url)}" controls autoplay loop playsinline style="width:100%;height:100%;object-fit:cover;background:#000"></video>`;
        })
        .catch((error) => {
          if (!slot) return;
          slot.innerHTML = `<div class="small muted" style="padding:18px;text-align:center;line-height:1.7">${esc(error.message)}</div>`;
        });
    },
  });
}
