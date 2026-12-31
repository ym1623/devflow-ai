/**
 * T-72: reveal.js PPT storyboard renderer.
 *
 * Generates a reveal.js deck for a MotionTimeline (reveal.js HTML structure +
 * vendored dist CSS/JS), serves it from an ephemeral local Node HTTP server
 * (never file://), loads it in local headless Chrome/Edge through CDP, waits
 * for fonts/layout/reveal initialization, checks overflow diagnostics and
 * captures a PNG at the exact storyboard canvas size.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PROJECT_ROOT } from './config.ts';
import type { MotionElementBase, MotionTimeline } from './motion-spec.ts';

export const REVEAL_VERSION = '6.0.2';
export const REVEAL_COMMIT = '75dff6f515d2d08df0c32cf2b7328b89425c6f25';
export const REVEAL_VENDOR_DIR = path.join(PROJECT_ROOT, 'frontend', 'public', 'vendor', 'reveal');
export const REVEAL_VENDOR_FILES = ['reveal.js', 'reveal.css', 'reset.css'] as const;
/** Templates rendered through reveal.js. All five built-in templates share the timeline layout model. */
export const REVEAL_SUPPORTED_TEMPLATES = [
  'ppt-steps',
  'ppt-compare-cards',
  'ppt-metrics',
  'ppt-quote',
  'ppt-matrix',
] as const;

export class RevealRenderError extends Error {
  code: string;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'RevealRenderError';
    this.code = code;
    this.details = details;
  }
}

export interface RevealDiagnostics {
  ready: boolean;
  revealVersion: string;
  slideCount: number;
  activeSlide: boolean;
  elements: number;
  renderedElements: number;
  missing: string[];
  overflowing: Record<string, unknown>[];
  overflowCount: number;
  viewport: { width: number; height: number };
  readyAtMs?: number;
}

export interface RevealRenderResult {
  renderer: 'reveal-js';
  template: string;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
  durationMs: number;
  chromePath: string;
  chromeVersion: string;
  elementCount: number;
  htmlBytes: number;
  htmlSha256: string;
  diagnostics: RevealDiagnostics;
}

export interface RevealRenderOptions {
  chromePath?: string;
  timeoutMs?: number;
  /** Optional override for tests; defaults to the repo vendor directory. */
  vendorDir?: string;
}

export function supportsRevealTemplate(template: unknown): boolean {
  return typeof template === 'string' && (REVEAL_SUPPORTED_TEMPLATES as readonly string[]).includes(template);
}

function chromeCandidates(): string[] {
  const list: string[] = [];
  if (process.platform === 'win32') {
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    list.push(
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    );
  } else if (process.platform === 'darwin') {
    list.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    list.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
      '/usr/bin/microsoft-edge-stable',
    );
  }
  return list;
}

/** Locate a local Chrome/Edge binary. Returns null when none exists. */
export function findChrome(explicitPath?: string): string | null {
  if (explicitPath !== undefined && explicitPath !== null) {
    const candidate = String(explicitPath).trim();
    if (candidate && fs.existsSync(candidate)) return path.resolve(candidate);
    return null;
  }
  // An explicit DEVFLOW_CHROME_PATH / CHROME_PATH override is authoritative:
  // an invalid explicit path must fail/fallback visibly instead of silently
  // picking a different installed browser.
  const envPath = String(process.env.DEVFLOW_CHROME_PATH || process.env.CHROME_PATH || '').trim();
  if (envPath) return fs.existsSync(envPath) ? path.resolve(envPath) : null;
  for (const candidate of chromeCandidates()) {
    if (candidate && fs.existsSync(candidate)) return path.resolve(candidate);
  }
  return null;
}

/** Health summary for /api/health and /api/bootstrap. */
export function revealRendererHealth(): {
  ready: boolean;
  vendor: boolean;
  version: string;
  commit: string;
  chrome: string;
  supportedTemplates: string[];
  message: string;
} {
  const vendor = REVEAL_VENDOR_FILES.every((name) => fs.existsSync(path.join(REVEAL_VENDOR_DIR, name)));
  const chrome = findChrome();
  const envPath = String(process.env.DEVFLOW_CHROME_PATH || process.env.CHROME_PATH || '').trim();
  const message = !vendor
    ? `缺少 reveal.js 发行文件（${path.join('frontend', 'public', 'vendor', 'reveal')}）`
    : chrome
      ? `reveal.js ${REVEAL_VERSION} · ${path.basename(chrome)}`
      : envPath
        ? `指定的 Chrome/Edge 不存在：${envPath}`
        : '未找到本机 Chrome/Edge（可用 DEVFLOW_CHROME_PATH 指定）';
  return {
    ready: Boolean(vendor && chrome),
    vendor,
    version: REVEAL_VERSION,
    commit: REVEAL_COMMIT,
    chrome: chrome || '',
    supportedTemplates: [...REVEAL_SUPPORTED_TEMPLATES],
    message,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function px(value: unknown): string {
  const n = Number(value);
  return `${Number.isFinite(n) ? Math.round(n) : 0}px`;
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function rgba(hex: unknown, alpha = 1): string {
  const raw = String(hex || '').trim();
  const match = raw.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (!match) return raw || `rgba(255,255,255,${alpha})`;
  const rgb = match[1];
  const r = parseInt(rgb.slice(0, 2), 16);
  const g = parseInt(rgb.slice(2, 4), 16);
  const b = parseInt(rgb.slice(4, 6), 16);
  const a = match[2] ? parseInt(match[2], 16) / 255 : alpha;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(4)})`;
}

function boxStyle(element: MotionElementBase): string {
  return `left:${px(element.x)};top:${px(element.y)};width:${px(element.w)};height:${px(element.h)};`;
}

function shapeStyle(element: MotionElementBase): string {
  const style = (element.style || {}) as Record<string, any>;
  const w = Math.max(1, Number(element.w) || 1);
  const h = Math.max(1, Number(element.h) || 1);
  const radiusRaw = style.radius;
  const radius = radiusRaw !== undefined
    ? Math.max(0, Math.min(Number(radiusRaw) || 0, Math.min(w, h) / 2))
    : Math.max(0, Math.min(w, h) / 12);
  const fill = style.fill || style.accent || '#1E232B';
  const parts = [`border-radius:${px(radius)};`, `background:${fill};`];
  if (style.fillEnd && style.fillEnd !== fill) {
    parts.push(`background:linear-gradient(180deg, ${fill}, ${style.fillEnd});`);
  }
  if (style.border) {
    parts.push(`border:${Math.max(1, Number(style.borderWidth) || 1)}px solid ${style.border};`);
  }
  const shadows: string[] = [];
  if (style.shadow) {
    const blur = Math.max(0, Number(style.shadowBlur) || 16);
    const offsetY = Number(style.shadowOffsetY) || 0;
    const color = style.shadowColor || 'rgba(0,0,0,0.35)';
    shadows.push(`0 ${px(offsetY)} ${px(blur)} ${color}`);
  }
  if (style.glow) {
    const blur = Math.max(0, Number(style.glowBlur) || 18);
    shadows.push(`0 0 ${px(blur)} ${style.glow}`);
  }
  if (shadows.length) parts.push(`box-shadow:${shadows.join(',')};`);
  return parts.join('');
}

function textElementHtml(element: MotionElementBase, timeline: MotionTimeline): string {
  const style = (element.style || {}) as Record<string, any>;
  const fontSize = Math.max(8, Number(style.fontSize) || 24);
  const lineHeight = Number(style.lineHeight) > 0 ? Number(style.lineHeight) : 1.35;
  const color = style.color || '#F8F5EF';
  const align = style.align === 'center' ? 'center' : style.align === 'right' ? 'right' : 'left';
  const bold = Boolean(style.bold);
  const lines = Array.isArray(element.textLines) && element.textLines.length
    ? element.textLines.map((line) => String(line))
    : [String(element.text || '')];
  const bulletColor = style.bulletColor ? String(style.bulletColor) : '';
  const bulletInset = bulletColor ? Math.max(0, Number(style.bulletInset) || 0) : 0;
  const underline = element.emphasis === 'underline';
  const accent = style.accent || '#FF5A3C';
  const fontStyle = [
    `font-size:${px(fontSize)};`,
    `line-height:${lineHeight};`,
    `color:${color};`,
    `text-align:${align};`,
    `font-weight:${bold ? 800 : 500};`,
    bulletInset ? `padding-left:${px(bulletInset)};` : '',
    element.id === 'eyebrow' ? 'letter-spacing:0.04em;' : '',
  ].join('');
  const lineStyle = underline
    ? `text-decoration:underline;text-decoration-color:${accent};text-decoration-thickness:${px(Math.max(2, Math.round(fontSize * 0.055)))};text-underline-offset:${px(Math.max(5, Math.round(fontSize * 0.16)))};text-decoration-skip-ink:none;`
    : '';
  const inner = lines
    .map((line) => `<div class="ppt-line" style="${lineStyle}">${escapeHtml(line)}</div>`)
    .join('');
  let bullet = '';
  if (bulletColor) {
    const radius = Math.max(2, Math.min(7, Math.round(fontSize * 0.18)));
    const lineHeightPx = fontSize * lineHeight;
    const centerX = Math.max(4 + radius, bulletInset * 0.5);
    const centerY = lineHeightPx / 2;
    bullet = `<span class="ppt-bullet" style="left:${px(centerX - radius)};top:${px(centerY - radius)};width:${px(radius * 2)};height:${px(radius * 2)};background:${bulletColor};"></span>`;
  }
  return `<div class="ppt-el ppt-text" data-el-id="${escapeHtml(element.id)}" data-kind="text" style="${boxStyle(element)}${fontStyle}">${bullet}${inner}</div>`;
}

function metricElementHtml(element: MotionElementBase): string {
  const style = (element.style || {}) as Record<string, any>;
  const fontSize = Math.max(8, Number(style.fontSize) || 40);
  const unitFontSize = Math.max(8, Number(style.unitFontSize) || Math.round(fontSize * 0.5));
  const color = style.color || '#F8F5EF';
  const unit = String(element.unit || '');
  let raw = String(element.text ?? element.value ?? '');
  let number = raw;
  if (unit && raw.endsWith(unit)) number = raw.slice(0, raw.length - unit.length).trim();
  if (!number && element.value !== undefined) number = String(element.value);
  const align = style.align === 'left' ? 'flex-start' : style.align === 'right' ? 'flex-end' : 'center';
  const parts = [
    `<span class="ppt-metric-num">${escapeHtml(number)}</span>`,
    ...(unit ? [`<span class="ppt-metric-unit">${escapeHtml(unit)}</span>`] : []),
  ].join('');
  return `<div class="ppt-el ppt-metric" data-el-id="${escapeHtml(element.id)}" data-kind="metric" style="${boxStyle(element)}font-size:${px(fontSize)};color:${color};justify-content:${align};font-weight:${style.bold === false ? 500 : 800};">${parts}</div>`;
}

function badgeElementHtml(element: MotionElementBase): string {
  const style = (element.style || {}) as Record<string, any>;
  const w = Math.max(1, Number(element.w) || 1);
  const h = Math.max(1, Number(element.h) || 1);
  const fontSize = Math.max(8, Number(style.fontSize) || Math.round(Math.min(w, h) * 0.45));
  const fill = style.fill || style.accent || '#FF5A3C';
  const color = style.color || '#FFFFFF';
  const pill = style.shape === 'pill' || (style.radius !== undefined && Number(style.radius) < Math.min(w, h) / 2 - 1);
  const radius = pill
    ? Math.max(0, Math.min(Number(style.radius ?? Math.min(w, h) / 2), Math.min(w, h) / 2))
    : Math.min(w, h) / 2;
  const border = style.border
    ? `border:${Math.max(1, Number(style.borderWidth) || 1)}px solid ${style.border};`
    : '';
  return `<div class="ppt-el ppt-badge" data-el-id="${escapeHtml(element.id)}" data-kind="badge" style="${boxStyle(element)}border-radius:${px(radius)};background:${fill};color:${color};font-size:${px(fontSize)};${border}">${escapeHtml(element.text || '')}</div>`;
}

function arrowElementHtml(element: MotionElementBase): string {
  const style = (element.style || {}) as Record<string, any>;
  const w = Math.max(1, Number(element.w) || 1);
  const h = Math.max(1, Number(element.h) || 1);
  const color = style.color || style.accent || '#FF5A3C';
  const vertical = h > w * 1.35;
  let svg = '';
  if (vertical) {
    const stroke = Math.max(2, Math.min(w, 6));
    const head = Math.min(h * 0.12, w * 0.45);
    const cx = w / 2;
    svg = `<line x1="${cx}" y1="0" x2="${cx}" y2="${h}" stroke="${color}" stroke-width="${stroke}" />`
      + `<polygon points="${cx},${h} ${cx - head * 0.6},${h - head} ${cx + head * 0.6},${h - head}" fill="${color}" />`;
  } else {
    const stroke = Math.max(2, Math.min(h, 6));
    const head = Math.min(w * 0.12, h * 0.45);
    const cy = h / 2;
    svg = `<line x1="0" y1="${cy}" x2="${w}" y2="${cy}" stroke="${color}" stroke-width="${stroke}" />`
      + `<polygon points="${w},${cy} ${w - head},${cy - head * 0.6} ${w - head},${cy + head * 0.6}" fill="${color}" />`;
  }
  return `<div class="ppt-el ppt-arrow" data-el-id="${escapeHtml(element.id)}" data-kind="arrow" style="${boxStyle(element)}"><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${svg}</svg></div>`;
}

function lineElementHtml(element: MotionElementBase): string {
  const style = (element.style || {}) as Record<string, any>;
  const w = Math.max(1, Number(element.w) || 1);
  const h = Math.max(1, Number(element.h) || 1);
  const lineWidth = Math.max(2, Math.min(h, 8));
  const color = style.color || style.accent || '#FF5A3C';
  return `<div class="ppt-el ppt-line-el" data-el-id="${escapeHtml(element.id)}" data-kind="line" style="left:${px(element.x)};top:${px(Number(element.y) + (h - lineWidth) / 2)};width:${px(w)};height:${px(lineWidth)};background:${color};"></div>`;
}

function elementHtml(element: MotionElementBase, timeline: MotionTimeline): string {
  const kind = element.kind;
  if (kind === 'shape') {
    return `<div class="ppt-el ppt-shape" data-el-id="${escapeHtml(element.id)}" data-kind="shape" style="${boxStyle(element)}${shapeStyle(element)}"></div>`;
  }
  if (kind === 'text') return textElementHtml(element, timeline);
  if (kind === 'metric') return metricElementHtml(element);
  if (kind === 'badge') return badgeElementHtml(element);
  if (kind === 'arrow') return arrowElementHtml(element);
  if (kind === 'line') return lineElementHtml(element);
  return '';
}

function buildBaseCss(timeline: MotionTimeline): string {
  const width = Math.round(Number(timeline.width) || 1080);
  const height = Math.round(Number(timeline.height) || 1920);
  return `
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: ${timeline.background?.color || '#14161A'}; }
.reveal { font-family: "Microsoft YaHei", "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", "Source Han Sans SC", "WenQuanYi Micro Hei", sans-serif; }
.reveal .slides { text-align: left; }
.reveal .slides > section.ppt-slide {
  position: relative; width: ${width}px; height: ${height}px; padding: 0; margin: 0;
  top: 0 !important; text-align: left; overflow: hidden; box-sizing: border-box;
  -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision;
}
.ppt-slide .ppt-glow { position: absolute; inset: 0; pointer-events: none; }
.ppt-slide .ppt-grain { position: absolute; inset: 0; pointer-events: none; opacity: 0.55; display: none; }
.ppt-slide.sketch .ppt-grain {
  display: block;
  background-image:
    radial-gradient(rgba(120, 88, 48, 0.06) 1px, transparent 1px),
    radial-gradient(rgba(120, 88, 48, 0.04) 1px, transparent 1px);
  background-size: 7px 7px, 11px 11px;
  background-position: 0 0, 3px 5px;
}
.ppt-el { position: absolute; box-sizing: border-box; }
.ppt-text { display: flex; flex-direction: column; justify-content: center; white-space: nowrap; }
.ppt-line { white-space: nowrap; }
.ppt-bullet { position: absolute; border-radius: 50%; display: block; }
.ppt-metric { display: flex; align-items: baseline; white-space: nowrap; line-height: 1; font-variant-numeric: tabular-nums; }
.ppt-metric-unit { font-size: 0.55em; margin-left: 0.08em; font-weight: 700; }
.ppt-badge { display: flex; align-items: center; justify-content: center; line-height: 1; white-space: nowrap; font-weight: 700; }
.ppt-arrow { line-height: 0; }
.ppt-arrow svg { display: block; overflow: visible; }
.ppt-line-el { border-radius: 999px; }
`;
}

/**
 * Build the complete reveal.js deck HTML for one PPT storyboard timeline.
 * Uses reveal.js's `.reveal > .slides > section` structure and the vendored
 * reveal.css/reveal.js assets served through the local HTTP server.
 */
export function buildRevealPptHtml(timeline: MotionTimeline, options: { assetBase?: string } = {}): string {
  const width = Math.round(Number(timeline.width) || 1080);
  const height = Math.round(Number(timeline.height) || 1920);
  const template = String(timeline.kind || timeline.meta?.template || 'ppt');
  if (!supportsRevealTemplate(template)) {
    throw new RevealRenderError('REVEAL_UNSUPPORTED_TEMPLATE', `reveal.js 模式暂不支持模板 ${template}`);
  }
  const assetBase = options.assetBase ?? '/vendor/reveal';
  const elements = Array.isArray(timeline.elements) ? timeline.elements : [];
  const ordered = elements
    .map((element, index) => ({ element, index }))
    .sort((a, b) => (Number(a.element.layer) || 0) - (Number(b.element.layer) || 0) || a.index - b.index)
    .map((item) => item.element);
  const rendered = ordered.map((element) => elementHtml(element, timeline)).filter(Boolean).join('\n      ');
  const meta = {
    template,
    shotId: timeline.shotId || '',
    width,
    height,
    style: timeline.style || 'business',
    elementCount: elements.length,
    elementIds: ordered.map((element) => element.id),
  };
  const background = timeline.background || { color: '#14161A' };
  const bgColor = background.color || '#14161A';
  const glow = (background as Record<string, any>).glow;
  let glowCss = '';
  if (glow && Number(glow.alpha) > 0) {
    const cx = Math.round((Number(glow.cx ?? 0.5)) * width);
    const cy = Math.round((Number(glow.cy ?? 0.34)) * height);
    const rx = Math.max(1, Math.round((Number(glow.rx ?? 0.72)) * width));
    const ry = Math.max(1, Math.round((Number(glow.ry ?? 0.42)) * height));
    const glowColor = rgba(glow.color || '#FF5A3C', Number(glow.alpha) || 0.06);
    glowCss = `background:radial-gradient(${rx}px ${ry}px at ${cx}px ${cy}px, ${glowColor} 0%, transparent 72%);`;
  }
  const styleClass = timeline.style === 'sketch' ? 'sketch' : 'business';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${width}, height=${height}, initial-scale=1" />
<title>reveal.js PPT ${escapeHtml(template)} ${escapeHtml(timeline.shotId || '')}</title>
<link rel="stylesheet" href="${assetBase}/reset.css" />
<link rel="stylesheet" href="${assetBase}/reveal.css" />
<style>${buildBaseCss(timeline)}</style>
</head>
<body>
<div class="reveal" data-reveal-template="${escapeHtml(template)}">
  <div class="slides">
    <section class="ppt-slide ppt-${escapeHtml(template)} ${styleClass}" data-template="${escapeHtml(template)}" data-shot-id="${escapeHtml(timeline.shotId || '')}" data-renderer="reveal-js" style="background:${bgColor};width:${width}px;height:${height}px;">
      <div class="ppt-glow" style="${glowCss}"></div>
      <div class="ppt-grain"></div>
      ${rendered}
    </section>
  </div>
</div>
<script>window.__PPT_REVEAL_META__ = ${safeJsonForScript(meta)};</script>
<script src="${assetBase}/reveal.js"></script>
<script>
(function () {
  'use strict';
  var meta = window.__PPT_REVEAL_META__ || {};
  var report = {
    ready: false,
    revealVersion: '',
    slideCount: 0,
    activeSlide: false,
    elements: 0,
    renderedElements: 0,
    missing: [],
    overflowing: [],
    overflowCount: 0,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    readyAtMs: 0
  };
  window.__PPT_REVEAL_REPORT__ = report;
  window.__PPT_REVEAL_READY__ = false;
  window.__PPT_REVEAL_ERROR__ = null;

  function near(a, b, tolerance) { return Math.abs(a - b) <= tolerance; }

  function collectDiagnostics() {
    var slide = document.querySelector('.ppt-slide');
    var slides = Array.prototype.slice.call(document.querySelectorAll('.reveal .slides > section'));
    var els = Array.prototype.slice.call(document.querySelectorAll('.ppt-el'));
    var slideRect = slide ? slide.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    report.ready = true;
    report.revealVersion = (window.Reveal && (window.Reveal.VERSION || (window.Reveal.getConfig && (window.Reveal.getConfig().version || '')))) || '';
    report.slideCount = slides.length;
    report.activeSlide = slides.some(function (item) { return item.classList.contains('present'); });
    report.elements = els.length;
    report.renderedElements = 0;
    report.missing = [];
    report.overflowing = [];
    report.viewport = { width: window.innerWidth, height: window.innerHeight };
    report.readyAtMs = Math.round(performance.now());
    var found = {};
    els.forEach(function (el) {
      var id = el.getAttribute('data-el-id') || el.className;
      found[id] = true;
      var cs = window.getComputedStyle(el);
      var rect = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || rect.width < 1 || rect.height < 1) {
        report.missing.push(id);
        return;
      }
      report.renderedElements += 1;
      var tolerance = 3;
      if (rect.left < slideRect.left - tolerance || rect.right > slideRect.right + tolerance || rect.top < slideRect.top - tolerance || rect.bottom > slideRect.bottom + tolerance) {
        report.overflowing.push({ id: id, axis: 'slide', rect: { left: Math.round(rect.left), top: Math.round(rect.top), right: Math.round(rect.right), bottom: Math.round(rect.bottom) }, slide: { left: Math.round(slideRect.left), top: Math.round(slideRect.top), right: Math.round(slideRect.right), bottom: Math.round(slideRect.bottom) } });
      }
      if (el.classList.contains('ppt-text') || el.classList.contains('ppt-metric')) {
        if (el.scrollWidth > el.clientWidth + tolerance) {
          report.overflowing.push({ id: id, axis: 'box-width', scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
        }
        var parts = Array.prototype.slice.call(el.querySelectorAll('.ppt-line, .ppt-metric-num, .ppt-metric-unit'));
        parts.forEach(function (part) {
          var pr = part.getBoundingClientRect();
          if (pr.left < rect.left - tolerance || pr.right > rect.right + tolerance || pr.top < rect.top - tolerance || pr.bottom > rect.bottom + tolerance) {
            report.overflowing.push({ id: id, axis: 'line', text: String(part.textContent || '').slice(0, 40), part: { left: Math.round(pr.left), top: Math.round(pr.top), right: Math.round(pr.right), bottom: Math.round(pr.bottom) }, box: { left: Math.round(rect.left), top: Math.round(rect.top), right: Math.round(rect.right), bottom: Math.round(rect.bottom) } });
          }
        });
      }
    });
    (meta.elementIds || []).forEach(function (id) {
      if (!found[id]) report.missing.push(id);
    });
    report.overflowCount = report.overflowing.length;
    return report;
  }

  function start() {
    try {
      if (!window.Reveal || typeof window.Reveal.initialize !== 'function') {
        throw new Error('reveal.js 未加载（缺少 Reveal.initialize）');
      }
      window.Reveal.initialize({
        width: meta.width,
        height: meta.height,
        margin: 0,
        minScale: 1,
        maxScale: 1,
        center: false,
        controls: false,
        controlsTutorial: false,
        progress: false,
        slideNumber: false,
        hash: false,
        history: false,
        transition: 'none',
        backgroundTransition: 'none',
        touch: false,
        keyboard: false,
        overview: false,
        help: false,
        pause: false,
        autoSlide: 0,
        fragments: false,
        autoAnimate: false,
        view: 'slide',
        scrollActivationWidth: null,
        embedded: false,
        disableLayout: false,
        pdfSeparateFragments: false
      }).then(function () {
        return document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      }).then(function () {
        if (window.Reveal && typeof window.Reveal.layout === 'function') window.Reveal.layout();
        return new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(resolve); }); });
      }).then(function () {
        var diag = collectDiagnostics();
        window.__PPT_REVEAL_REPORT__ = diag;
        window.__PPT_REVEAL_READY__ = true;
      }).catch(function (error) {
        window.__PPT_REVEAL_ERROR__ = String(error && (error.stack || error.message) || error);
      });
    } catch (error) {
      window.__PPT_REVEAL_ERROR__ = String(error && (error.stack || error.message) || error);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
</script>
</body>
</html>`;
}

function contentType(file: string): string {
  if (file.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  return 'application/octet-stream';
}

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function pngDimensions(buffer: Buffer): { width: number; height: number; signatureOk: boolean } {
  const signatureOk = buffer.length >= 24
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
  if (!signatureOk) return { width: 0, height: 0, signatureOk };
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), signatureOk };
}

interface CdpClient {
  send(method: string, params?: Record<string, unknown>): Promise<any>;
  close(): void;
  errors: string[];
}

async function connectCdp(wsUrl: string, timeoutMs: number): Promise<CdpClient> {
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP WebSocket 连接超时')), Math.min(timeoutMs, 10000));
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', (event) => { clearTimeout(timer); reject(new Error(`CDP WebSocket 连接失败：${String((event as any)?.message || 'error')}`)); }, { once: true });
  });
  let seq = 0;
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
  const errors: string[] = [];
  ws.addEventListener('message', (event) => {
    let message: any;
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.id && pending.has(message.id)) {
      const item = pending.get(message.id)!;
      pending.delete(message.id);
      clearTimeout(item.timer);
      if (message.error) item.reject(new Error(String(message.error.message || JSON.stringify(message.error))));
      else item.resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params?.exceptionDetails || {};
      errors.push(String(details.exception?.description || details.text || 'page exception').slice(0, 400));
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error') {
      const text = (message.params.args || []).map((arg: any) => arg?.value ?? arg?.description ?? '').join(' ');
      if (text) errors.push(`console.error: ${text}`.slice(0, 400));
    }
  });
  const send = (method: string, params: Record<string, unknown> = {}): Promise<any> => {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP 超时：${method}`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };
  return {
    send,
    close() {
      for (const item of pending.values()) clearTimeout(item.timer);
      pending.clear();
      try { ws.close(); } catch { /* ignore */ }
    },
    errors,
  };
}

function killProcess(child: ReturnType<typeof spawn>): void {
  try { child.kill(); } catch { /* ignore */ }
  if (process.platform === 'win32' && child.pid) {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } catch { /* ignore */ }
  }
}

/**
 * Render one PPT timeline to PNG via reveal.js + headless Chrome/Edge.
 * Throws RevealRenderError with an explicit code on unavailable Chrome,
 * unsupported template, timeout, page error, overflow or invalid PNG.
 */
export async function renderRevealPpt(
  timeline: MotionTimeline,
  outFile: string,
  options: RevealRenderOptions = {},
): Promise<RevealRenderResult> {
  const started = Date.now();
  const timeoutMs = Math.max(2000, Number(options.timeoutMs) || 30000);
  const template = String(timeline.kind || timeline.meta?.template || '');
  if (!supportsRevealTemplate(template)) {
    throw new RevealRenderError('REVEAL_UNSUPPORTED_TEMPLATE', `reveal.js 模式暂不支持模板 ${template || '(unknown)'}`);
  }
  const vendorDir = options.vendorDir || REVEAL_VENDOR_DIR;
  for (const file of REVEAL_VENDOR_FILES) {
    if (!fs.existsSync(path.join(vendorDir, file))) {
      throw new RevealRenderError('REVEAL_VENDOR_MISSING', `缺少 reveal.js 发行文件：${path.join(vendorDir, file)}`);
    }
  }
  const chromePath = findChrome(options.chromePath);
  if (!chromePath) {
    const requested = options.chromePath !== undefined ? `（指定路径：${options.chromePath}）` : '';
    throw new RevealRenderError(
      'REVEAL_CHROME_UNAVAILABLE',
      `未找到本机 Chrome/Edge，无法使用 reveal.js 渲染${requested}；可设置 DEVFLOW_CHROME_PATH`,
      { candidates: chromeCandidates(), requested: options.chromePath || null },
    );
  }

  const width = Math.max(1, Math.round(Number(timeline.width) || 1080));
  const height = Math.max(1, Math.round(Number(timeline.height) || 1920));
  const html = buildRevealPptHtml(timeline);
  const htmlBuffer = Buffer.from(html, 'utf8');
  const htmlSha256 = crypto.createHash('sha256').update(htmlBuffer).digest('hex');
  const token = crypto.randomBytes(8).toString('hex');

  let server: http.Server | null = null;
  let child: ReturnType<typeof spawn> | null = null;
  let cdp: CdpClient | null = null;
  let userDataDir = '';
  try {
    // Serve deck HTML + vendored reveal assets from Node memory/disk so Chrome
    // never reads file:// paths directly.
    server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === `/deck/${token}.html`) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(htmlBuffer);
        return;
      }
      const vendorMatch = url.pathname.match(/^\/vendor\/reveal\/([a-zA-Z0-9._-]+)$/);
      if (vendorMatch && (REVEAL_VENDOR_FILES as readonly string[]).includes(vendorMatch[1])) {
        const file = path.join(vendorDir, vendorMatch[1]);
        try {
          const body = fs.readFileSync(file);
          res.writeHead(200, { 'Content-Type': contentType(file), 'Cache-Control': 'no-store', 'Content-Length': body.length });
          res.end(body);
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(String((error as Error).message));
        }
        return;
      }
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
    });
    await new Promise<void>((resolve, reject) => {
      server!.once('error', reject);
      server!.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    const httpPort = typeof address === 'object' && address ? address.port : 0;
    if (!httpPort) throw new RevealRenderError('REVEAL_HTTP_FAILED', '无法启动本地 reveal.js HTTP 服务');

    const cdpPort = await freePort();
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-reveal-chrome-'));
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-default-apps',
      '--disable-sync',
      '--metrics-recording-only',
      '--no-first-run',
      '--mute-audio',
      '--force-device-scale-factor=1',
      `--window-size=${width},${height}`,
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${cdpPort}`,
      '--remote-allow-origins=*',
      'about:blank',
    ];
    let chromeStderr = '';
    child = spawn(chromePath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stderr?.on('data', (chunk) => { chromeStderr = (chromeStderr + chunk.toString()).slice(-2000); });
    child.stdout?.on('data', () => { /* drain */ });
    let spawnError: Error | null = null;
    child.once('error', (error) => { spawnError = error; });

    let versionInfo: any = null;
    for (let attempt = 0; attempt < 180; attempt++) {
      if (spawnError) throw new RevealRenderError('REVEAL_CHROME_FAILED', `Chrome 启动失败：${spawnError.message}`);
      if (child.exitCode !== null) {
        throw new RevealRenderError('REVEAL_CHROME_FAILED', `Chrome 提前退出（code=${child.exitCode}）：${chromeStderr.trim().slice(-500)}`);
      }
      try {
        const response = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
        if (response.ok) {
          versionInfo = await response.json();
          break;
        }
      } catch { /* wait */ }
      await sleep(100);
    }
    if (!versionInfo) {
      throw new RevealRenderError('REVEAL_CHROME_TIMEOUT', `等待 Chrome 调试端口超时（${timeoutMs}ms）：${chromeStderr.trim().slice(-500)}`);
    }
    const targetsResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
    const targets = await targetsResponse.json() as any[];
    const pageTarget = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
      || targets.find((item) => item.webSocketDebuggerUrl);
    if (!pageTarget) throw new RevealRenderError('REVEAL_CHROME_FAILED', 'Chrome 没有可用的页面 target');
    cdp = await connectCdp(pageTarget.webSocketDebuggerUrl, timeoutMs);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: width,
      screenHeight: height,
    });
    const deckUrl = `http://127.0.0.1:${httpPort}/deck/${token}.html`;
    await cdp.send('Page.navigate', { url: deckUrl });

    const deadline = Date.now() + timeoutMs;
    let state: any = null;
    let lastStateError = '';
    while (Date.now() < deadline) {
      try {
        const evaluated = await cdp.send('Runtime.evaluate', {
          expression: `(function(){
            var report = window.__PPT_REVEAL_REPORT__ || null;
            return {
              href: location.href,
              ready: window.__PPT_REVEAL_READY__ === true,
              error: window.__PPT_REVEAL_ERROR__ || null,
              report: report ? JSON.parse(JSON.stringify(report)) : null,
              readyState: document.readyState
            };
          })()`,
          returnByValue: true,
        });
        state = evaluated?.result?.value || null;
        if (state?.error) {
          throw new RevealRenderError('REVEAL_PAGE_ERROR', `reveal.js 页面错误：${state.error}`);
        }
        if (state?.ready) break;
      } catch (error) {
        if (error instanceof RevealRenderError) throw error;
        lastStateError = (error as Error).message;
      }
      await sleep(100);
    }
    if (!state?.ready) {
      const detail = [
        cdp.errors.length ? `页面错误：${cdp.errors.join(' | ')}` : '',
        chromeStderr.trim() ? `Chrome stderr：${chromeStderr.trim().slice(-400)}` : '',
        lastStateError ? `轮询错误：${lastStateError}` : '',
      ].filter(Boolean).join('；');
      throw new RevealRenderError('REVEAL_TIMEOUT', `reveal.js 渲染超时（${timeoutMs}ms）${detail ? `：${detail}` : ''}`);
    }
    if (cdp.errors.length) {
      throw new RevealRenderError('REVEAL_PAGE_ERROR', `reveal.js 页面报错：${cdp.errors.join(' | ')}`);
    }
    const diagnostics = state.report as RevealDiagnostics;
    if (!diagnostics || !diagnostics.slideCount || !diagnostics.activeSlide) {
      throw new RevealRenderError('REVEAL_NOT_READY', 'reveal.js 未激活幻灯片，拒绝截图', { diagnostics });
    }
    if (diagnostics.missing?.length) {
      throw new RevealRenderError('REVEAL_MISSING_ELEMENTS', `reveal.js 缺少元素：${diagnostics.missing.join(', ')}`, { diagnostics });
    }
    if (diagnostics.overflowing?.length) {
      throw new RevealRenderError('REVEAL_OVERFLOW', `reveal.js 渲染溢出/越界（${diagnostics.overflowing.length} 处）`, { diagnostics });
    }
    await cdp.send('Runtime.evaluate', {
      expression: 'new Promise(function(resolve){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ resolve(true); }); }); })',
      awaitPromise: true,
      returnByValue: true,
    });
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const buffer = Buffer.from(String(shot?.data || ''), 'base64');
    const png = pngDimensions(buffer);
    if (!png.signatureOk) throw new RevealRenderError('REVEAL_INVALID_PNG', 'Chrome 返回的不是 PNG 数据');
    if (png.width !== width || png.height !== height) {
      throw new RevealRenderError('REVEAL_WRONG_SIZE', `reveal.js 截图尺寸不符：${png.width}x${png.height}，期望 ${width}x${height}`);
    }
    if (buffer.length < 4096) throw new RevealRenderError('REVEAL_EMPTY_PNG', `reveal.js 截图为空或过小（${buffer.length}B）`);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, buffer);
    return {
      renderer: 'reveal-js',
      template,
      width,
      height,
      bytes: buffer.length,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
      durationMs: Date.now() - started,
      chromePath,
      chromeVersion: String(versionInfo?.Browser || ''),
      elementCount: diagnostics.elements,
      htmlBytes: htmlBuffer.length,
      htmlSha256,
      diagnostics,
    };
  } catch (error) {
    if (error instanceof RevealRenderError) throw error;
    throw new RevealRenderError('REVEAL_RENDER_FAILED', `reveal.js 渲染失败：${(error as Error).message}`);
  } finally {
    try { cdp?.close(); } catch { /* ignore */ }
    if (child) killProcess(child);
    if (server) {
      try { (server as any).closeAllConnections?.(); } catch { /* ignore */ }
      await new Promise<void>((resolve) => { try { server!.close(() => resolve()); } catch { resolve(); } });
    }
    if (userDataDir) {
      try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 }); } catch { /* ignore */ }
    }
  }
}
