export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function icon(name, cls = '') {
  return `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

export function fmtDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtMinutes(seconds) {
  const minutes = (Number(seconds) || 0) / 60;
  if (minutes < 1) return `${Math.round((Number(seconds) || 0))}s`;
  return `${minutes.toFixed(minutes < 10 ? 1 : 0)} 分钟`;
}

export function fmtRelative(iso) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return '—';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} 天前`;
  return new Date(iso).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

export function fmtMoney(amount) {
  const value = Number(amount) || 0;
  return value === 0 ? '¥0.00' : `¥${value.toFixed(2)}`;
}

export function fmtChars(text) {
  const cjk = (String(text).match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (String(text).match(/[a-zA-Z0-9]+/g) || []).length;
  return cjk + latin;
}

export function estimateSeconds(text, speed = 1) {
  const chars = fmtChars(text);
  return Math.max(1.2, Math.round(((chars / 4.6) * (1 / speed) + 0.35) * 10) / 10);
}

export function debounce(fn, wait = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function todayLabel() {
  const now = new Date();
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
  return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${week}`;
}

export function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function statusMeta(status) {
  const map = {
    draft: { label: '草稿', cls: 'badge--muted', icon: 'file' },
    queued: { label: '排队中', cls: 'badge--gold', icon: 'clock' },
    rendering: { label: '生成中', cls: 'badge--accent', icon: 'bolt' },
    done: { label: '已完成', cls: 'badge--green', icon: 'check' },
    failed: { label: '失败', cls: 'badge--red', icon: 'alert' },
    canceled: { label: '已取消', cls: 'badge--muted', icon: 'x' },
    interrupted: { label: '已中断', cls: 'badge--gold', icon: 'alert' },
  };
  return map[status] || map.draft;
}

export function ratioAspect(ratio) {
  if (ratio === '16:9') return '16 / 9';
  if (ratio === '1:1') return '1 / 1';
  return '9 / 16';
}

export function truncate(text, max = 40) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
