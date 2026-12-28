/**
 * PPT v3.1 evidence renderer (2026-12-29).
 *
 * Renders 5 templates (steps 4 / steps 5 / compare / metrics / quote / matrix)
 * across 4 canvases (9:16 1080p, 9:16 720p, 16:9 1080p, 1:1 1080p) and both
 * business + sketch styles into docs/review/ppt-upgrade-2026-12-25/v31/.
 * The v3 `after/` and `before/` evidence is intentionally left untouched.
 *
 * Usage: node docs/review/ppt-upgrade-2026-12-25/render-v31-fixtures.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  planPptStoryboard,
  PPT_TEMPLATES,
  PPT_STORYBOARD_VERSION,
} from '../../../backend/src/ppt-storyboard.ts';
import { validateTimeline } from '../../../backend/src/motion-spec.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const TEMP = path.join(os.tmpdir(), 'ppt-eval', 'v31-render');
const OUT = path.join(HERE, 'v31');
const TIMELINE_DIR = path.join(OUT, 'timelines');
const SHEET_DIR = path.join(OUT, 'contact-sheets');
fs.mkdirSync(TIMELINE_DIR, { recursive: true });
fs.mkdirSync(SHEET_DIR, { recursive: true });
fs.mkdirSync(TEMP, { recursive: true });

const PY = fs.existsSync(path.join(ROOT, '.tools', 'pyenv', 'Scripts', 'python.exe'))
  ? path.join(ROOT, '.tools', 'pyenv', 'Scripts', 'python.exe')
  : 'python';
const ENGINE = path.join(ROOT, 'backend', 'engines', 'motion-engine.py');
const FONT = 'C:/Windows/Fonts/msyhbd.ttc';
const now = () => new Date().toISOString();

const steps4 = {
  id: 'shot_steps_4', purpose: '方法',
  text: '第一步，先拆解目标。把选题拆成三个可执行的小问题，写清楚每个问题的读者痛点。第二步，再搭好脚本框架。用开头钩子、三个要点和结尾行动组成完整结构，控制在六十秒以内。第三步，完成配音和画面。用统一音色录制口播，再配上字幕和关键帧插图。第四步，最后复盘数据。看前五秒留存、完播率和评论，把表现好的结构整理成模板。',
  visual: '', seconds: 10,
};
const steps5 = { ...steps4, id: 'shot_steps_5', text: `${steps4.text}第五步，每周检查结果持续迭代。` };
const compare4 = {
  id: 'shot_compare_4', purpose: '案例',
  text: '以前做内容全靠灵感，每条都要从零开始写文案、找素材、改标题，效率低还不稳定；现在用固定流程，把选题拆成脚本模板，再按清单拍摄和剪辑，每周稳定产出五条。',
  visual: '', seconds: 10,
};
const metrics4 = {
  id: 'shot_metrics_4', purpose: '复盘',
  text: '做内容三个月后，前五秒留存达到 38%，完播率提升到 45%，每周稳定产出 5 条，单条制作时间从 180 分钟降到 40 分钟。',
  visual: '', seconds: 10,
};
const quoteShot = {
  id: 'shot_quote', purpose: '金句',
  text: '好内容不是灵感，是流程。记住这句话，然后把选题拆成可执行的清单。',
  visual: '', seconds: 8,
};
const matrixShot = {
  id: 'shot_matrix', purpose: '框架',
  text: '用两个维度看内容：高流量高信任是品牌资产，高流量低信任是标题党，低流量高信任是深度内容，低流量低信任是无效更新。',
  visual: '', seconds: 10,
};

const templateScenarios = [
  { templateKey: 'steps-4', shot: steps4, expectedTemplate: 'ppt-steps' },
  { templateKey: 'steps-5', shot: steps5, expectedTemplate: 'ppt-steps' },
  { templateKey: 'compare-4', shot: compare4, expectedTemplate: 'ppt-compare-cards' },
  { templateKey: 'metrics-4', shot: metrics4, expectedTemplate: 'ppt-metrics' },
  { templateKey: 'quote', shot: quoteShot, expectedTemplate: 'ppt-quote' },
  { templateKey: 'matrix-4', shot: matrixShot, expectedTemplate: 'ppt-matrix' },
];
const canvases = [
  { ratio: '9:16', resolution: '1080p', ratioKey: '9x16' },
  { ratio: '9:16', resolution: '720p', ratioKey: '9x16' },
  { ratio: '16:9', resolution: '1080p', ratioKey: '16x9' },
  { ratio: '1:1', resolution: '1080p', ratioKey: '1x1' },
];
const styles = ['business', 'sketch'];

function projectFor(shot, ratio) {
  return {
    id: 'prj_ppt_v31', title: '别再用灵感做内容了', ratio, subtitleStyle: 'impact',
    script: { title: '别再用灵感做内容了', tone: '干货', persona: '主理人', hook: '', shots: [shot] },
    media: {}, renderOverrides: {},
  };
}

function renderPreview(timeline, outPng, time) {
  const timelineFile = path.join(TEMP, `${path.basename(outPng)}.timeline.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  const args = [ENGINE, '--timeline', timelineFile, '--preview', outPng, '--width', String(timeline.width), '--height', String(timeline.height), '--fps', String(timeline.fps || 25), '--font-file', FONT];
  if (time !== undefined) args.push('--time', String(time));
  const t0 = Date.now();
  const res = spawnSync(PY, args, { cwd: ROOT, encoding: 'utf8', timeout: 60000, windowsHide: true });
  return { status: res.status, ms: Date.now() - t0, stderr: (res.stderr || '').slice(-300) };
}

const startedAt = Date.now();
const summary = [];
const rendered = [];
const allRenderMs = [];
let failed = 0;

for (const style of styles) {
  for (const canvas of canvases) {
    const groupKey = `${style}-${canvas.ratioKey}-${canvas.resolution}`;
    for (const tpl of templateScenarios) {
      const key = `${tpl.templateKey}-${canvas.ratioKey}-${canvas.resolution}-${style}`;
      const shot = tpl.shot;
      const plan = planPptStoryboard(projectFor(shot, canvas.ratio), shot, { shotId: shot.id, start: 0, end: 12 }, {
        style, motionLevel: 'rich', seed: 42, resolution: canvas.resolution,
      });
      if (!plan) {
        failed += 1;
        summary.push({ key, group: groupKey, style, ratio: canvas.ratio, resolution: canvas.resolution, planned: false, templateVersion: PPT_STORYBOARD_VERSION });
        continue;
      }
      const tl = plan.timeline;
      const validation = validateTimeline(tl);
      const time = Math.min(tl.window.duration - 0.15, Math.max(0.5, tl.window.duration * 0.86));
      const tempPng = path.join(TEMP, `${key}.png`);
      fs.rmSync(tempPng, { force: true });
      const r = renderPreview(tl, tempPng, time);
      allRenderMs.push(r.ms);
      if (r.status !== 0 || !fs.existsSync(tempPng)) {
        failed += 1;
        summary.push({ key, group: groupKey, planned: true, template: plan.template, style, ratio: canvas.ratio, resolution: canvas.resolution, render: r, pngBytes: 0, failed: true });
        continue;
      }
      const dest = path.join(OUT, `${key}.png`);
      fs.copyFileSync(tempPng, dest);
      const elements = tl.elements;
      const fonts = elements.filter((e) => e.style?.fontSize).map((e) => e.style.fontSize);
      const cards = elements.filter((e) => /^(card-\d+|metric-card-\d+|matrix-card-\d+|quote-card)$/.test(e.id) && e.kind === 'shape')
        .map((e) => ({ id: e.id, x: e.x, y: e.y, w: e.w, h: e.h }));
      const stepDetails = elements.filter((e) => /^step-detail-\d+$/.test(e.id))
        .map((e) => ({ id: e.id, fontSize: e.style?.fontSize, lineHeight: e.style?.lineHeight, lines: e.textLines || [], truncated: (e.textLines || []).some((line) => line.endsWith('…')) }));
      const stepTitles = elements.filter((e) => /^step-title-\d+$/.test(e.id))
        .map((e) => ({ id: e.id, text: e.text || '' }));
      const duplicateTexts = [];
      for (const el of elements) {
        if (el.kind !== 'text' || !el.text) continue;
        if (/^(title|eyebrow|step-title|card-title|matrix-title|metric-label)/.test(el.id)) continue;
        const twin = elements.find((other) => other.id !== el.id && other.kind === 'text' && other.text === el.text && /^(title|step-title)$/.test(other.id));
        if (twin) duplicateTexts.push({ id: el.id, twin: twin.id, text: el.text });
      }
      const textOrder = (ids) => ids.map((id) => { const e = elements.find((item) => item.id === id); return e ? { id, y: e.y, text: e.text || '' } : null; }).filter(Boolean);
      const footer = elements.find((e) => e.id === 'footer');
      const minHold = elements.length ? Math.min(...elements.map((e) => e.hold)) : null;
      const item = {
        key,
        group: groupKey,
        planned: true,
        template: plan.template,
        expectedTemplate: tpl.expectedTemplate,
        templateMatches: plan.template === tpl.expectedTemplate,
        style,
        ratio: canvas.ratio,
        resolution: canvas.resolution,
        width: tl.width,
        height: tl.height,
        elementCount: elements.length,
        time: Math.round(time * 1000) / 1000,
        fonts: { min: Math.min(...fonts), max: Math.max(...fonts), distinct: [...new Set(fonts)].sort((a, b) => a - b) },
        cards,
        stepTitles,
        stepDetails,
        duplicateTexts,
        quoteOrder: plan.template === 'ppt-quote' ? textOrder(['quote-text', 'quote-support', 'quote-attribution']) : undefined,
        footer: footer ? { y: footer.y, h: footer.h, text: footer.text } : null,
        valid: validation.ok,
        issues: validation.issues || [],
        entranceEnd: elements.length ? Math.round(Math.max(...elements.map((e) => e.at + e.duration)) * 1000) / 1000 : 0,
        minHold,
        render: r,
        png: `v31/${key}.png`,
        pngBytes: fs.statSync(dest).size,
      };
      fs.writeFileSync(path.join(TIMELINE_DIR, `${key}.json`), JSON.stringify(tl, null, 1), 'utf8');
      summary.push(item);
      rendered.push({ key, group: groupKey, style, ratio: canvas.ratio, resolution: canvas.resolution, label: key, tempPng, dest });
    }
  }
}

const contactSheets = [];
const makeSheet = (name, items, cols = 3, cellW = 440, cellH = 470) => {
  if (!items.length) return;
  const specFile = path.join(TEMP, `${name}.sheet.json`);
  const outTemp = path.join(TEMP, `${name}.jpg`);
  fs.writeFileSync(specFile, JSON.stringify({ cols, cellW, cellH, items }), 'utf8');
  const res = spawnSync(PY, [path.join(TEMP, 'make-v31-sheet.py'), specFile, outTemp], { cwd: ROOT, encoding: 'utf8', timeout: 90000, windowsHide: true });
  if (!fs.existsSync(outTemp)) {
    contactSheets.push({ name, error: (res.stderr || res.stdout || '').slice(-300) });
    return;
  }
  const dest = path.join(SHEET_DIR, `${name}.jpg`);
  fs.copyFileSync(outTemp, dest);
  contactSheets.push({
    name,
    path: `v31/contact-sheets/${name}.jpg`,
    items: items.length,
    bytes: fs.statSync(dest).size,
    pillow: (res.stdout || '').trim(),
  });
};

const sheetPy = `import sys, json
from PIL import Image, ImageDraw
spec = json.load(open(sys.argv[1], 'r', encoding='utf-8'))
out = sys.argv[2]
cols = int(spec.get('cols', 3))
cell_w, cell_h = int(spec.get('cellW', 440)), int(spec.get('cellH', 470))
items = spec['items']
rows = max(1, (len(items) + cols - 1) // cols)
sheet = Image.new('RGB', (cols * cell_w, rows * cell_h), (10, 12, 16))
draw = ImageDraw.Draw(sheet)
for i, item in enumerate(items):
    im = Image.open(item['path']).convert('RGB')
    im.thumbnail((cell_w - 20, cell_h - 46))
    x = (i % cols) * cell_w + (cell_w - im.width) // 2
    y = (i // cols) * cell_h + 10
    sheet.paste(im, (x, y))
    draw.text(((i % cols) * cell_w + 10, (i // cols) * cell_h + cell_h - 28), item['label'][:56], fill=(210, 215, 225))
sheet.save(out, 'JPEG', quality=86)
print(json.dumps({'size': list(sheet.size), 'items': len(items)}))
`;
fs.writeFileSync(path.join(TEMP, 'make-v31-sheet.py'), sheetPy, 'utf8');

const groups = [...new Set(rendered.map((item) => item.group))];
for (const group of groups) {
  const items = rendered.filter((item) => item.group === group).map((item) => ({ path: item.tempPng, label: item.label }));
  makeSheet(group, items, 3, 440, 470);
}
for (const style of styles) {
  const items = rendered.filter((item) => item.style === style).map((item) => ({ path: item.tempPng, label: item.label }));
  makeSheet(`all-${style}`, items, 6, 320, 360);
}

const wallMs = Date.now() - startedAt;
const meta = {
  phase: 'v31',
  generatedAt: now(),
  repoRoot: ROOT,
  templateVersion: PPT_STORYBOARD_VERSION,
  templates: PPT_TEMPLATES,
  command: 'node docs/review/ppt-upgrade-2026-12-25/render-v31-fixtures.mjs',
  font: FONT,
  canvases,
  styles,
  totals: {
    scenarios: templateScenarios.length * canvases.length * styles.length,
    rendered: rendered.length,
    failed,
    wallMs,
    previewCalls: allRenderMs.length,
    previewMsTotal: allRenderMs.reduce((sum, ms) => sum + ms, 0),
    previewMsMin: allRenderMs.length ? Math.min(...allRenderMs) : null,
    previewMsMax: allRenderMs.length ? Math.max(...allRenderMs) : null,
    previewMsAvg: allRenderMs.length ? Math.round(allRenderMs.reduce((sum, ms) => sum + ms, 0) / allRenderMs.length) : null,
  },
  contactSheets,
  scenarios: summary,
};
fs.writeFileSync(path.join(OUT, 'render-summary.json'), JSON.stringify(meta, null, 2), 'utf8');
console.log(JSON.stringify({
  phase: 'v31',
  rendered: rendered.length,
  failed,
  wallMs,
  previewMsTotal: meta.totals.previewMsTotal,
  previewMsAvg: meta.totals.previewMsAvg,
  contactSheets: contactSheets.map((sheet) => `${sheet.name}:${sheet.items}`),
  invalid: summary.filter((item) => item.planned && !item.valid).map((item) => item.key),
  truncatedSteps: summary.filter((item) => (item.stepDetails || []).some((detail) => detail.truncated)).map((item) => item.key),
  duplicateTexts: summary.filter((item) => (item.duplicateTexts || []).length).map((item) => `${item.key}:${item.duplicateTexts.map((d) => d.id).join(',')}`),
}, null, 2));
