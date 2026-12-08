import { randomUUID } from 'node:crypto';

export function id(prefix = ''): string {
  return (prefix ? prefix + '_' : '') + randomUUID().replace(/-/g, '').slice(0, 12);
}

/** Chinese-friendly character count: CJK chars + latin words. */
export function countChars(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (text.match(/[a-zA-Z0-9]+/g) || []).length;
  const punct = (text.match(/[，。！？、；：""''（）《》…—]/g) || []).length;
  return cjk + latin + Math.round(punct * 0.2);
}

/** Rough speaking duration in seconds for Mandarin at a natural pace. */
export function estimateSeconds(text: string, speed = 1): number {
  const chars = countChars(text);
  return Math.max(1.2, round1((chars / 4.6) * (1 / speed) + 0.35));
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function slugify(text: string): string {
  return text
    .trim()
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'untitled';
}

/** Split long Chinese text into subtitle lines of a maximum width. */
export function wrapText(text: string, maxChars: number, maxLines = 3): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const lines: string[] = [];
  let current = '';
  for (const char of clean) {
    current += char;
    const width = countChars(current);
    if (width >= maxChars && /[，。！？、；：,.!?;:]/.test(char)) {
      lines.push(current.trim());
      current = '';
    } else if (width >= maxChars + 4) {
      lines.push(current.trim());
      current = '';
    }
  }
  if (current.trim()) lines.push(current.trim());
  // never start a subtitle line with punctuation
  for (let index = 1; index < lines.length; index++) {
    while (lines[index] && /^[，。！？、；：,.!?;:…]/.test(lines[index]) && countChars(lines[index - 1]) < maxChars + 6) {
      lines[index - 1] += lines[index][0];
      lines[index] = lines[index].slice(1).trimStart();
    }
  }
  const cleaned = lines.filter(Boolean);
  if (cleaned.length <= maxLines) return cleaned;
  const head = cleaned.slice(0, maxLines - 1);
  head.push(cleaned.slice(maxLines - 1).join(''));
  return head;
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1) + '…';
}

/** Simple deterministic hash for stable pseudo-random choices. */
export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function pick<T>(items: T[], seed: number): T {
  return items[seed % items.length];
}

export function timeOfDay(): string {
  const h = new Date().getHours();
  if (h < 6) return '凌晨';
  if (h < 11) return '上午';
  if (h < 14) return '中午';
  if (h < 18) return '下午';
  return '晚上';
}
