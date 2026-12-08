import { esc, icon, statusMeta } from './util.js';

const overlays = () => document.getElementById('overlays');

export function toast(message, type = 'info', timeout = 3200) {
  let stack = document.querySelector('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  const node = document.createElement('div');
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'alert' : 'spark';
  node.className = `toast toast--${type}`;
  node.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
  stack.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translateY(8px)';
    node.style.transition = 'all .25s ease';
    setTimeout(() => node.remove(), 260);
  }, timeout);
}

export function modal({ title, desc = '', body = '', actions = [{ label: '知道了', variant: 'primary', value: 'ok' }], width, onMount }) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `
      <div class="modal" ${width ? `style="max-width:${width}px"` : ''} role="dialog" aria-modal="true">
        <div class="modal__head">
          <div>
            <h3>${esc(title)}</h3>
            ${desc ? `<p>${esc(desc)}</p>` : ''}
          </div>
          <button class="btn btn--icon btn--ghost" data-modal-close aria-label="关闭">${icon('x')}</button>
        </div>
        <div class="modal__body">${body}</div>
        <div class="modal__foot">
          ${actions.map((action, index) => `<button class="btn ${action.variant === 'primary' ? 'btn--primary' : action.variant === 'danger' ? 'btn--danger' : 'btn--ghost'}" data-modal-action="${index}">${esc(action.label)}</button>`).join('')}
        </div>
      </div>`;
    const close = (value) => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') close(null);
    };
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close(null);
      const closeBtn = event.target.closest('[data-modal-close]');
      if (closeBtn) close(null);
      const actionBtn = event.target.closest('[data-modal-action]');
      if (actionBtn) {
        const action = actions[Number(actionBtn.dataset.modalAction)];
        close(action?.value ?? null);
      }
    });
    document.addEventListener('keydown', onKey);
    overlays().appendChild(overlay);
    onMount?.(overlay, close);
    const focusable = overlay.querySelector('input, textarea, select, button');
    setTimeout(() => focusable?.focus(), 60);
  });
}

export function confirmDialog({ title, message, confirmText = '确认', danger = false }) {
  return modal({
    title,
    body: `<p style="font-size:13px;color:var(--text-2);line-height:1.7;margin:0">${esc(message)}</p>`,
    actions: [
      { label: '取消', value: false, variant: 'ghost' },
      { label: confirmText, value: true, variant: danger ? 'danger' : 'primary' },
    ],
  });
}

export async function copyText(text, label = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label, 'success');
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    toast(label, 'success');
  }
}

/* ---------- browser speech preview ---------- */
let activeUtterance = null;

export function stopSpeaking() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    activeUtterance = null;
  }
}

function pickVoice(nameHint) {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const zh = voices.filter((voice) => /zh|Chinese|Xiaoxiao|Yunxi|Huihui/i.test(`${voice.lang} ${voice.name}`));
  if (!zh.length) return null;
  if (nameHint) {
    const hint = nameHint.toLowerCase();
    const matched = zh.find((voice) => `${voice.name}`.toLowerCase().includes(hint));
    if (matched) return matched;
  }
  return zh.find((voice) => /Xiaoxiao|Huihui|Ting/i.test(voice.name)) || zh[0];
}

export function speak(text, { rate = 1, voiceName = '' } = {}) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) {
      toast('当前浏览器不支持语音预览', 'error');
      return resolve(false);
    }
    stopSpeaking();
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickVoice(voiceName);
    if (voice) utterance.voice = voice;
    utterance.lang = 'zh-CN';
    utterance.rate = Math.min(1.6, Math.max(0.6, rate));
    utterance.pitch = 1;
    utterance.onend = () => {
      activeUtterance = null;
      resolve(true);
    };
    utterance.onerror = () => {
      activeUtterance = null;
      resolve(false);
    };
    activeUtterance = utterance;
    window.speechSynthesis.speak(utterance);
  });
}

export function isSpeaking() {
  return Boolean(activeUtterance) || Boolean(window.speechSynthesis?.speaking);
}

/* ---------- small render helpers ---------- */
export function statusBadge(status, extra = '') {
  const meta = statusMeta(status);
  return `<span class="badge ${meta.cls} ${extra}">${icon(meta.icon, 'icon--sm')}${meta.label}</span>`;
}

export function scoreRing(score, size = 74) {
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.max(0, Math.min(100, score)) / 100);
  const color = score >= 85 ? 'var(--green)' : score >= 70 ? 'var(--gold)' : 'var(--danger)';
  return `<div class="score__ring" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="6"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="${color}" stroke-width="6"
        stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"/>
    </svg>
    <div class="score__ring-value" style="color:${color}">${Math.round(score)}</div>
  </div>`;
}

export function emptyState(iconName, title, text, action = '') {
  return `<div class="empty">
    <div class="empty__icon">${icon(iconName, 'icon--lg')}</div>
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    ${action}
  </div>`;
}

export function progressBar(percent, modifier = '') {
  return `<div class="progress"><div class="progress__bar ${modifier}" style="width:${Math.max(2, Math.min(100, percent))}%"></div></div>`;
}
