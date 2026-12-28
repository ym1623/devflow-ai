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

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const TEMP = path.join(os.tmpdir(), 'ppt-eval', 'upgrade-render');
const phaseArg = process.argv.find((a) => a.startsWith('--phase='));
const phase = phaseArg ? phaseArg.split('=')[1] : 'after';
const OUT = path.join(HERE, phase);
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'timelines'), { recursive: true });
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

const scenarios = [
  { key: 'steps-4-9x16', shot: steps4, ratio: '9:16', resolution: '1080p' },
  { key: 'compare-4-9x16', shot: compare4, ratio: '9:16', resolution: '1080p' },
  { key: 'metrics-4-9x16', shot: metrics4, ratio: '9:16', resolution: '1080p' },
  { key: 'quote-9x16', shot: quoteShot, ratio: '9:16', resolution: '1080p' },
  { key: 'matrix-4-9x16', shot: matrixShot, ratio: '9:16', resolution: '1080p' },
  { key: 'steps-4-16x9', shot: steps4, ratio: '16:9', resolution: '1080p' },
  { key: 'compare-4-16x9', shot: compare4, ratio: '16:9', resolution: '1080p' },
  { key: 'steps-4-1x1', shot: steps4, ratio: '1:1', resolution: '1080p' },
  { key: 'compare-4-1x1', shot: compare4, ratio: '1:1', resolution: '1080p' },
  { key: 'steps-4-9x16-720p', shot: steps4, ratio: '9:16', resolution: '720p' },
  { key: 'steps-5-9x16', shot: { ...steps4, text: steps4.text + '第五步，每周检查结果持续迭代。' }, ratio: '9:16', resolution: '1080p' },
];

function projectFor(shot, ratio) {
  return {
    id: 'prj_ppt_upgrade', title: '别再用灵感做内容了', ratio, subtitleStyle: 'impact',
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

const summary = [];
const renderedPngs = [];
for (const sc of scenarios) {
  const plan = planPptStoryboard(projectFor(sc.shot, sc.ratio), sc.shot, { shotId: sc.shot.id, start: 0, end: 12 }, {
    style: 'business', motionLevel: 'rich', seed: 42, resolution: sc.resolution,
  });
  if (!plan) {
    summary.push({ key: sc.key, planned: false, templates: PPT_TEMPLATES.map((t) => t.id), version: PPT_STORYBOARD_VERSION });
    continue;
  }
  const tl = plan.timeline;
  const time = Math.min(tl.window.duration - 0.15, Math.max(0.5, tl.window.duration * 0.86));
  const png = path.join(TEMP, `${phase}-${sc.key}.png`);
  fs.rmSync(png, { force: true });
  const r = renderPreview(tl, png, time);
  // geometry summary
  const elements = tl.elements;
  const fonts = elements.filter((e) => e.style?.fontSize).map((e) => e.style.fontSize);
  const cards = elements.filter((e) => /^card-\d+$/.test(e.id) && e.kind === 'shape').map((e) => ({ id: e.id, x: e.x, y: e.y, w: e.w, h: e.h }));
  const minHold = Math.min(...elements.map((e) => e.hold));
  const summaryItem = {
    key: sc.key, planned: true, template: plan.template, ratio: sc.ratio, resolution: sc.resolution,
    width: tl.width, height: tl.height, elements: elements.length, time: Math.round(time * 1000) / 1000,
    fonts: { min: Math.min(...fonts), max: Math.max(...fonts), distinct: [...new Set(fonts)].sort((a, b) => a - b) },
    cards, entranceEnd: Math.max(...elements.map((e) => Math.round((e.at + e.duration) * 1000) / 1000)), minHold,
    render: r, png: path.relative(ROOT, path.join(OUT, `${sc.key}.png`)).replace(/\\/g, '/'),
  };
  if (fs.existsSync(png)) {
    const dest = path.join(OUT, `${sc.key}.png`);
    fs.copyFileSync(png, dest);
    summaryItem.pngBytes = fs.statSync(dest).size;
    renderedPngs.push({ key: sc.key, path: png, dest });
  } else {
    summaryItem.pngBytes = 0;
  }
  fs.writeFileSync(path.join(OUT, 'timelines', `${sc.key}.json`), JSON.stringify(tl, null, 1), 'utf8');
  summary.push(summaryItem);
}

// Contact sheet via PIL on temp copies
const sheetPath = path.join(OUT, 'contact-sheet.jpg');
if (renderedPngs.length) {
  const pyCode = `
import sys, math
from PIL import Image
items = sys.argv[2:]
thumbs = []
for p in items:
    im = Image.open(p).convert('RGB')
    im.thumbnail((420, 420))
    thumbs.append((p, im))
cols = min(4, len(thumbs))
rows = math.ceil(len(thumbs) / cols)
cell_w, cell_h = 440, 460
sheet = Image.new('RGB', (cols * cell_w, rows * cell_h), (10, 12, 16))
from PIL import ImageDraw
draw = ImageDraw.Draw(sheet)
for i, (p, im) in enumerate(thumbs):
    x = (i % cols) * cell_w + (cell_w - im.width) // 2
    y = (i // cols) * cell_h + 16
    sheet.paste(im, (x, y))
    label = p.split('-', 2)[-1].replace('.png', '') if False else p.split('\\\\')[-1].replace('.png', '')
    draw.text(((i % cols) * cell_w + 12, (i // cols) * cell_h + 430), label[:42], fill=(210, 215, 225))
sheet.save(sys.argv[1], 'JPEG', quality=86)
print('sheet', sheet.size)
`;
  const pyFile = path.join(TEMP, 'make-sheet.py');
  fs.writeFileSync(pyFile, pyCode, 'utf8');
  const sheetTemp = path.join(TEMP, `${phase}-contact.jpg`);
  const res = spawnSync(PY, [pyFile, sheetTemp, ...renderedPngs.map((r) => r.path)], { encoding: 'utf8', timeout: 60000 });
  if (fs.existsSync(sheetTemp)) fs.copyFileSync(sheetTemp, sheetPath);
  summary.push({ contactSheet: path.relative(ROOT, sheetPath).replace(/\\/g, '/'), sheetPillow: (res.stdout || '').trim(), sheetStderr: (res.stderr || '').slice(-200) });
}

const meta = {
  phase, generatedAt: now(), repoRoot: ROOT, templateVersion: PPT_STORYBOARD_VERSION,
  templates: PPT_TEMPLATES, command: `node docs/review/ppt-upgrade-2026-12-25/render-upgrade-fixtures.mjs --phase=${phase}`,
  font: FONT, scenarios: summary,
};
fs.writeFileSync(path.join(OUT, 'render-summary.json'), JSON.stringify(meta, null, 2), 'utf8');
console.log(JSON.stringify({ phase, planned: summary.filter((s) => s.planned).length, total: scenarios.length, templates: PPT_TEMPLATES.map((t) => t.id), items: summary.filter((s) => s.planned).map((s) => `${s.key}:${s.template}:n=${s.elements}:${s.pngBytes}B`) }, null, 2));
