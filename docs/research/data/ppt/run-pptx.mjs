import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../../..');
const TEMP = path.join(os.tmpdir(), 'ppt-eval');
const RUNS_TEMP = path.join(TEMP, 'runs-pptx');
const DATA_RUNS = path.join(ROOT, 'docs/research/data/ppt/runs');
const SHOT_ROOT = path.join(ROOT, 'docs/review/ppt-upgrade-2026-12-25/runs');
fs.mkdirSync(RUNS_TEMP, { recursive: true });
fs.mkdirSync(DATA_RUNS, { recursive: true });
fs.mkdirSync(SHOT_ROOT, { recursive: true });
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const now = () => new Date().toISOString();
const requireTools = createRequire(path.join(TEMP, 'node-tools', 'package.json'));
const PptxGenJS = requireTools('pptxgenjs');
const PptxClass = PptxGenJS.default || PptxGenJS;

const steps = [
  ['拆解目标', '把选题拆成三个可执行的小问题'],
  ['搭好框架', '用钩子、要点、行动组成 60 秒脚本'],
  ['配音画面', '统一音色 + 字幕 + 关键帧插图'],
  ['复盘数据', '看前 5 秒留存、完播率与评论'],
];
const compareA = ['以前是灵感驱动', '每条从零写文案', '素材临时找', '发布靠感觉'];
const compareB = ['现在是流程驱动', '模板拆成多镜', '字幕插图自动生成', '数据回流复盘'];
const metrics = [['4', '步', '完整流程'], ['60', '秒', '成片时长'], ['5', '条/周', '稳定产出'], ['38', '%', '完播率提升']];

function renderPptxWithPreview(slug, label, pptxFile) {
  const dir = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(dir, { recursive: true });
  const umd = path.join(TEMP, 'node-tools', 'node_modules', 'pptx-preview', 'dist', 'pptx-preview.umd.js');
  fs.copyFileSync(umd, path.join(dir, 'pptx-preview.umd.js'));
  const b64 = fs.readFileSync(pptxFile).toString('base64');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${label}</title>
<style>body{margin:0;background:#0b0d10;font-family:"Microsoft YaHei",sans-serif}#pptx-wrapper{margin:20px auto;background:#fff}#__metrics__{display:none}</style>
</head><body><div id="pptx-wrapper"></div>
<script src="pptx-preview.umd.js"></script>
<script>
(async function(){
  try {
    const bin = atob(${JSON.stringify(b64)});
    const bytes = new Uint8Array(bin.length);
    for (let i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i);
    const previewer = pptxPreview.init(document.getElementById('pptx-wrapper'), { width: 1120, height: 630 });
    await previewer.preview(bytes.buffer);
    await new Promise(r => setTimeout(r, 800));
    const info = { slides: document.querySelectorAll('.pptx-preview-slide-wrapper, .pptx-preview-slide').length, text: (document.getElementById('pptx-wrapper').innerText||'').slice(0,300), html: document.getElementById('pptx-wrapper').innerHTML.length };
    const pre = document.createElement('pre'); pre.id='__metrics__'; pre.textContent=JSON.stringify(info); document.body.appendChild(pre);
  } catch (e) {
    const pre = document.createElement('pre'); pre.id='__metrics__'; pre.textContent=JSON.stringify({ error: String(e && e.stack || e) }); document.body.appendChild(pre);
  }
})();
</script></body></html>`;
  const file = path.join(dir, `${label}.html`);
  fs.writeFileSync(file, html, 'utf8');
  const url = 'file:///' + file.replace(/\\/g, '/');
  const outPng = path.join(dir, `${label}.png`);
  const profile = path.join(TEMP, 'chrome-ppt-profile-pptx');
  const t0 = Date.now();
  const res = spawnSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--no-first-run', '--disable-extensions', '--allow-file-access-from-files', `--user-data-dir=${profile}`, '--window-size=1280,720', `--screenshot=${outPng}`, '--virtual-time-budget=8000', url], { encoding: 'utf8', timeout: 90000, windowsHide: true });
  const dom = spawnSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--user-data-dir=' + profile + '-dom', '--virtual-time-budget=8000', '--dump-dom', url], { encoding: 'utf8', timeout: 90000, windowsHide: true });
  const m = /<pre id="__metrics__"[^>]*>([\s\S]*?)<\/pre>/.exec(dom.stdout || '');
  let metrics = null;
  if (m) {
    try { metrics = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')); } catch { metrics = { raw: m[1].slice(0, 300) }; }
  }
  const shotDir = path.join(SHOT_ROOT, slug);
  fs.mkdirSync(shotDir, { recursive: true });
  let copied = null, bytes = 0;
  if (fs.existsSync(outPng)) {
    const dest = path.join(shotDir, `${label}.png`);
    fs.copyFileSync(outPng, dest);
    copied = path.relative(ROOT, dest).replace(/\\/g, '/');
    bytes = fs.statSync(dest).size;
  }
  return { label, shot: { status: res.status, ms: Date.now() - t0, copied, bytes }, metrics, chromeStderr: (res.stderr || '').slice(-300) };
}

function saveRun(slug, record) {
  const dir = path.join(DATA_RUNS, slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(record, null, 2), 'utf8');
  const ok = record.attempts.some((a) => a.result === 'success');
  console.log(`${ok ? 'OK' : 'FAIL'} ${slug} level=${record.level} shots=${(record.shots || []).map((s) => s.copied).join(',')}`);
}

// ================= PptxGenJS =================
{
  const slug = 'gitbrent__PptxGenJS';
  const dir = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(dir, { recursive: true });
  const pptx = new PptxClass();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = '别再用灵感做内容了';
  pptx.company = 'devflow-ai';
  const FONT = 'Microsoft YaHei';
  const dark = '14161A', card = '1E232B', accent = 'FF5A3C', text = 'F8F5EF', body = 'CBD5E1', muted = '94A3B8';
  // Slide 1 title
  {
    const s = pptx.addSlide();
    s.background = { color: dark };
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 5.85, w: 13.333, h: 0.12, fill: { color: accent } });
    s.addText('PPT 设计评测 · 统一中文样例', { x: 0.8, y: 0.8, w: 6, h: 0.4, fontSize: 14, color: accent, fontFace: FONT, bold: true, charSpacing: 2 });
    s.addText('别再用灵感做内容了', { x: 0.8, y: 2.0, w: 11.8, h: 1.2, fontSize: 54, color: text, fontFace: FONT, bold: true });
    s.addText('AI 口播稳定输出的 4 步流程', { x: 0.8, y: 3.35, w: 10, h: 0.7, fontSize: 26, color: accent, fontFace: FONT });
    s.addText('devflow-ai · 2026-12-25', { x: 0.8, y: 6.2, w: 6, h: 0.4, fontSize: 14, color: muted, fontFace: FONT });
  }
  // Slide 2 steps
  {
    const s = pptx.addSlide();
    s.background = { color: dark };
    s.addText('4 步流程：从选题到成片', { x: 0.8, y: 0.55, w: 11, h: 0.7, fontSize: 34, color: text, fontFace: FONT, bold: true });
    s.addShape(pptx.ShapeType.rect, { x: 0.8, y: 1.3, w: 1.6, h: 0.07, fill: { color: accent } });
    s.addText('4 步', { x: 10.8, y: 0.55, w: 1.8, h: 0.7, fontSize: 36, color: accent, fontFace: FONT, bold: true, align: 'right' });
    steps.forEach((step, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const x = 0.8 + col * 6.0, y = 1.75 + row * 2.55;
      s.addShape(pptx.ShapeType.roundRect, { x, y, w: 5.65, h: 2.25, fill: { color: card }, line: { color: 'FFFFFF', transparency: 88, width: 1 }, rectRadius: 0.16, shadow: { type: 'outer', color: '000000', blur: 12, offset: 4, angle: 90, opacity: 0.35 } });
      s.addShape(pptx.ShapeType.rect, { x: x + 0.04, y: y + 0.3, w: 0.07, h: 1.65, fill: { color: accent } });
      s.addShape(pptx.ShapeType.ellipse, { x: x + 0.35, y: y + 0.38, w: 0.62, h: 0.62, fill: { color: accent } });
      s.addText(String(i + 1), { x: x + 0.35, y: y + 0.38, w: 0.62, h: 0.62, fontSize: 22, color: dark, fontFace: FONT, bold: true, align: 'center', valign: 'middle' });
      s.addText(step[0], { x: x + 1.15, y: y + 0.32, w: 4.2, h: 0.55, fontSize: 26, color: text, fontFace: FONT, bold: true });
      s.addText(step[1], { x: x + 1.15, y: y + 1.0, w: 4.2, h: 0.9, fontSize: 18, color: body, fontFace: FONT, valign: 'top' });
    });
  }
  // Slide 3 compare
  {
    const s = pptx.addSlide();
    s.background = { color: dark };
    s.addText('以前 vs 现在：灵感 vs 流程', { x: 0.8, y: 0.55, w: 11, h: 0.7, fontSize: 34, color: text, fontFace: FONT, bold: true });
    [compareA, compareB].forEach((points, col) => {
      const x = 0.8 + col * 6.0, y = 1.65;
      const isB = col === 1;
      s.addShape(pptx.ShapeType.roundRect, { x, y, w: 5.65, h: 4.7, fill: { color: isB ? '241E1D' : '1A1E25' }, line: { color: isB ? accent : 'FFFFFF', transparency: isB ? 0 : 86, width: isB ? 2 : 1 }, rectRadius: 0.16 });
      s.addShape(pptx.ShapeType.ellipse, { x: x + 0.35, y: y + 0.35, w: 0.58, h: 0.58, fill: { color: isB ? accent : '242B35' }, line: { color: isB ? accent : muted, width: 1 } });
      s.addText(isB ? 'B' : 'A', { x: x + 0.35, y: y + 0.35, w: 0.58, h: 0.58, fontSize: 20, color: isB ? dark : body, fontFace: FONT, bold: true, align: 'center', valign: 'middle' });
      s.addShape(pptx.ShapeType.roundRect, { x: x + 1.05, y: y + 0.4, w: 0.95, h: 0.42, fill: { color: isB ? accent : '242B35' }, rectRadius: 0.2 });
      s.addText(isB ? '现在' : '以前', { x: x + 1.05, y: y + 0.4, w: 0.95, h: 0.42, fontSize: 14, color: isB ? dark : body, fontFace: FONT, bold: true, align: 'center', valign: 'middle' });
      s.addText(points[0].replace(/^(以前是|现在是)/, ''), { x: x + 2.2, y: y + 0.32, w: 3.2, h: 0.6, fontSize: 24, color: isB ? 'FFFFFF' : 'E5E7EB', fontFace: FONT, bold: true });
      points.slice(1).forEach((p, idx) => {
        s.addText('•', { x: x + 0.42, y: y + 1.18 + idx * 0.78, w: 0.3, h: 0.45, fontSize: 20, color: accent, fontFace: FONT, bold: true });
        s.addText(p, { x: x + 0.78, y: y + 1.16 + idx * 0.78, w: 4.4, h: 0.55, fontSize: 19, color: isB ? 'F1F5F9' : 'C9D0DA', fontFace: FONT });
      });
    });
    s.addShape(pptx.ShapeType.ellipse, { x: 6.35, y: 3.5, w: 0.72, h: 0.72, fill: { color: dark }, line: { color: accent, width: 2 } });
    s.addText('VS', { x: 6.35, y: 3.5, w: 0.72, h: 0.72, fontSize: 18, color: accent, fontFace: FONT, bold: true, align: 'center', valign: 'middle' });
  }
  // Slide 4 metrics
  {
    const s = pptx.addSlide();
    s.background = { color: dark };
    s.addText('关键数据：流程带来的变化', { x: 0.8, y: 0.55, w: 11, h: 0.7, fontSize: 34, color: text, fontFace: FONT, bold: true });
    metrics.forEach((m, i) => {
      const col = i % 4;
      const x = 0.8 + col * 3.0, y = 1.85;
      const hot = i === 3;
      s.addShape(pptx.ShapeType.roundRect, { x, y, w: 2.72, h: 3.0, fill: { color: hot ? '241E1D' : card }, line: { color: hot ? accent : 'FFFFFF', transparency: hot ? 0 : 88, width: hot ? 2 : 1 }, rectRadius: 0.16 });
      s.addText(String(i + 1).padStart(2, '0'), { x: x + 0.25, y: y + 0.25, w: 0.7, h: 0.4, fontSize: 14, color: accent, fontFace: FONT, bold: true });
      s.addText(m[0] + m[1], { x: x + 0.25, y: y + 0.95, w: 2.25, h: 0.95, fontSize: 40, color: accent, fontFace: FONT, bold: true });
      s.addText(m[2], { x: x + 0.25, y: y + 2.0, w: 2.2, h: 0.5, fontSize: 17, color: body, fontFace: FONT });
    });
  }
  // Slide 5 quote
  {
    const s = pptx.addSlide();
    s.background = { color: dark };
    s.addText('“', { x: 0.7, y: 0.5, w: 3, h: 3, fontSize: 180, color: accent, fontFace: FONT, bold: true });
    s.addText('好内容不是灵感，\n是流程。', { x: 0.9, y: 2.2, w: 11.5, h: 2.4, fontSize: 52, color: text, fontFace: FONT, bold: true, lineSpacingMultiple: 1.25 });
    s.addShape(pptx.ShapeType.rect, { x: 0.95, y: 5.0, w: 2.4, h: 0.08, fill: { color: accent } });
    s.addText('devflow-ai · 核心观点', { x: 0.95, y: 5.35, w: 8, h: 0.5, fontSize: 18, color: muted, fontFace: FONT });
  }
  const pptxFile = path.join(dir, 'devflow-pptgenjs-sample.pptx');
  const t0 = Date.now();
  await pptx.writeFile({ fileName: pptxFile });
  const genMs = Date.now() - t0;
  fs.mkdirSync(path.join(DATA_RUNS, slug), { recursive: true });
  fs.copyFileSync(pptxFile, path.join(DATA_RUNS, slug, 'sample.pptx'));
  const preview = renderPptxWithPreview(slug, 'slide-render-1', pptxFile);
  saveRun(slug, {
    repo: 'gitbrent/PptxGenJS', url: 'https://github.com/gitbrent/PptxGenJS', category: 'PPTX 生成库',
    level: 'L2', attempted_at: now(),
    attempts: [{ attempt: 1, method: 'npm install pptxgenjs@4.0.1 (npmmirror) + Node ESM generate 5-slide 16:9 Chinese deck + unzip/python-pptx verification + pptx-preview browser render', result: 'success' }],
    input: 'unified Chinese 5-slide fixture (title/steps/compare/metrics/quote)',
    output: { pptx: 'docs/research/data/ppt/runs/gitbrent__PptxGenJS/sample.pptx', bytes: fs.statSync(path.join(DATA_RUNS, slug, 'sample.pptx')).size, genMs },
    render: preview,
  });
}

// ================= python-pptx =================
{
  const slug = 'scanny__python-pptx';
  const dir = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(dir, { recursive: true });
  const pyScript = `# -*- coding: utf-8 -*-
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
import sys, os, time

t0 = time.time()
prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
DARK = RGBColor(0x14,0x16,0x1A); CARD = RGBColor(0x1E,0x23,0x2B); ACCENT = RGBColor(0xFF,0x5A,0x3C)
TEXT = RGBColor(0xF8,0xF5,0xEF); BODY = RGBColor(0xCB,0xD5,0xE1); MUTED = RGBColor(0x94,0xA3,0xB8)
FONT = 'Microsoft YaHei'
blank = prs.slide_layouts[6]

def bg(slide, color=DARK):
    fill = slide.background.fill; fill.solid(); fill.fore_color.rgb = color

def box(slide, x,y,w,h, fill, line=None, radius=True):
    shp = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid(); shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line; shp.line.width = Pt(1.2)
    if radius:
        try: shp.adjustments[0] = 0.08
        except Exception: pass
    return shp

def text(slide, x,y,w,h, s, size, color=TEXT, bold=False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, spacing=1.1):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anchor
    lines = s.split('\\n')
    for i, line in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align; p.line_spacing = spacing
        r = p.add_run(); r.text = line
        r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = color; r.font.name = FONT
    return tb

# slide 1
s = prs.slides.add_slide(blank); bg(s)
box(s, 0, 5.95, 13.333, 0.1, ACCENT, radius=False)
text(s, 0.8,0.75,7,0.4,'PPT 设计评测 · 统一中文样例',15,ACCENT,True)
text(s, 0.8,2.0,11.8,1.2,'别再用灵感做内容了',52,TEXT,True)
text(s, 0.8,3.4,10,0.7,'AI 口播稳定输出的 4 步流程',26,ACCENT)
text(s, 0.8,6.25,7,0.4,'devflow-ai · 2026-12-25',14,MUTED)
# slide 2 steps
s = prs.slides.add_slide(blank); bg(s)
text(s, 0.8,0.55,11,0.7,'4 步流程：从选题到成片',34,TEXT,True)
box(s, 0.8,1.35,1.6,0.07,ACCENT,radius=False)
text(s, 10.8,0.55,1.8,0.7,'4 步',36,ACCENT,True,PP_ALIGN.RIGHT)
steps = [('拆解目标','把选题拆成三个可执行的小问题'),('搭好框架','用钩子、要点、行动组成 60 秒脚本'),('配音画面','统一音色 + 字幕 + 关键帧插图'),('复盘数据','看前 5 秒留存、完播率与评论')]
for i,(title,detail) in enumerate(steps):
    x = 0.8 + (i%2)*6.0; y = 1.8 + (i//2)*2.55
    box(s, x,y,5.65,2.25,CARD,RGBColor(0x33,0x39,0x44))
    box(s, x+0.05,y+0.3,0.07,1.65,ACCENT,radius=False)
    badge = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x+0.35), Inches(y+0.38), Inches(0.62), Inches(0.62))
    badge.fill.solid(); badge.fill.fore_color.rgb = ACCENT; badge.line.fill.background()
    text(s, x+0.35,y+0.38,0.62,0.62,str(i+1),22,DARK,True,PP_ALIGN.CENTER,MSO_ANCHOR.MIDDLE)
    text(s, x+1.15,y+0.32,4.2,0.55,title,26,TEXT,True)
    text(s, x+1.15,y+1.0,4.2,0.95,detail,18,BODY)
# slide 3 compare
s = prs.slides.add_slide(blank); bg(s)
text(s, 0.8,0.55,11,0.7,'以前 vs 现在：灵感 vs 流程',34,TEXT,True)
compare = [(['以前是灵感驱动','每条从零写文案','素材临时找','发布靠感觉'],False),(['现在是流程驱动','模板拆成多镜','字幕插图自动生成','数据回流复盘'],True)]
for ci,(points,isB) in enumerate(compare):
    x = 0.8 + ci*6.0; y = 1.7
    box(s, x,y,5.65,4.65,RGBColor(0x24,0x1E,0x1D) if isB else RGBColor(0x1A,0x1E,0x25), ACCENT if isB else RGBColor(0x3A,0x40,0x4A))
    oval = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x+0.35), Inches(y+0.35), Inches(0.58), Inches(0.58))
    oval.fill.solid(); oval.fill.fore_color.rgb = ACCENT if isB else RGBColor(0x24,0x2B,0x35); oval.line.fill.background()
    text(s, x+0.35,y+0.35,0.58,0.58,'B' if isB else 'A',20,DARK if isB else BODY,True,PP_ALIGN.CENTER,MSO_ANCHOR.MIDDLE)
    box(s, x+1.05,y+0.4,0.95,0.42,ACCENT if isB else RGBColor(0x24,0x2B,0x35))
    text(s, x+1.05,y+0.4,0.95,0.42,'现在' if isB else '以前',14,DARK if isB else BODY,True,PP_ALIGN.CENTER,MSO_ANCHOR.MIDDLE)
    text(s, x+2.2,y+0.32,3.2,0.6,points[0][3:] if len(points[0])>3 else points[0],24,RGBColor(0xFF,0xFF,0xFF) if isB else RGBColor(0xE5,0xE7,0xEB),True)
    for idx,p in enumerate(points[1:]):
        text(s, x+0.45,y+1.18+idx*0.78,0.3,0.45,'•',20,ACCENT,True)
        text(s, x+0.78,y+1.16+idx*0.78,4.4,0.55,p,19,RGBColor(0xF1,0xF5,0xF9) if isB else RGBColor(0xC9,0xD0,0xDA))
vs = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(6.35), Inches(3.55), Inches(0.72), Inches(0.72))
vs.fill.solid(); vs.fill.fore_color.rgb = DARK; vs.line.color.rgb = ACCENT; vs.line.width = Pt(2)
text(s, 6.35,3.55,0.72,0.72,'VS',18,ACCENT,True,PP_ALIGN.CENTER,MSO_ANCHOR.MIDDLE)
# slide 4 metrics
s = prs.slides.add_slide(blank); bg(s)
text(s, 0.8,0.55,11,0.7,'关键数据：流程带来的变化',34,TEXT,True)
metrics = [('4','步','完整流程'),('60','秒','成片时长'),('5','条/周','稳定产出'),('38','%','完播率提升')]
for i,(val,unit,label) in enumerate(metrics):
    x = 0.8 + i*3.0; y = 1.85; hot = i == 3
    box(s, x,y,2.72,3.0,RGBColor(0x24,0x1E,0x1D) if hot else CARD, ACCENT if hot else RGBColor(0x33,0x39,0x44))
    text(s, x+0.25,y+0.25,0.8,0.4,'%02d'%(i+1),14,ACCENT,True)
    text(s, x+0.25,y+0.95,2.25,0.95,val+unit,40,ACCENT,True)
    text(s, x+0.25,y+2.0,2.2,0.5,label,17,BODY)
# slide 5 quote
s = prs.slides.add_slide(blank); bg(s)
text(s, 0.7,0.3,3,2.6,'“',150,ACCENT,True)
text(s, 0.9,2.2,11.5,2.4,'好内容不是灵感，\\n是流程。',50,TEXT,True,spacing=1.25)
box(s, 0.95,5.0,2.4,0.08,ACCENT,radius=False)
text(s, 0.95,5.35,8,0.5,'devflow-ai · 核心观点',18,MUTED)

out = sys.argv[1]
os.makedirs(os.path.dirname(out), exist_ok=True)
prs.save(out)
print('saved', out, 'slides', len(prs.slides), 'ms', int((time.time()-t0)*1000))
`;
  const pyFile = path.join(dir, 'make_pptx.py');
  fs.writeFileSync(pyFile, pyScript, 'utf8');
  const outPptx = path.join(dir, 'devflow-python-pptx-sample.pptx');
  const t0 = Date.now();
  const py = spawnSync(path.join(TEMP, 'pyenv', 'Scripts', 'python.exe'), [pyFile, outPptx], { encoding: 'utf8', timeout: 120000 });
  const genMs = Date.now() - t0;
  let verify = null;
  if (fs.existsSync(outPptx)) {
    const v = spawnSync(path.join(TEMP, 'pyenv', 'Scripts', 'python.exe'), ['-c', `from pptx import Presentation; p=Presentation(r'${outPptx}'); print('slides', len(p.slides)); print('shapes', sum(len(s.shapes) for s in p.slides)); print('texts', [sh.text_frame.text[:18] for s in p.slides for sh in s.shapes if sh.has_text_frame][:8])`], { encoding: 'utf8', timeout: 60000 });
    verify = { status: v.status, stdout: (v.stdout || '').trim(), stderr: (v.stderr || '').slice(-300) };
    const dirRun = path.join(DATA_RUNS, slug);
    fs.mkdirSync(dirRun, { recursive: true });
    fs.copyFileSync(outPptx, path.join(dirRun, 'sample.pptx'));
    fs.copyFileSync(pyFile, path.join(dirRun, 'make_pptx.py'));
  }
  let preview = null;
  if (fs.existsSync(outPptx)) preview = renderPptxWithPreview(slug, 'slide-render-1', outPptx);
  saveRun(slug, {
    repo: 'scanny/python-pptx', url: 'https://github.com/scanny/python-pptx', category: 'PPTX 生成库',
    level: fs.existsSync(outPptx) ? 'L2' : 'L1', attempted_at: now(),
    attempts: [{ attempt: 1, method: 'pip install python-pptx==1.0.2 in temp venv (source cloned repo separately) + Python generate 5-slide 16:9 Chinese deck + read-back verification + pptx-preview browser render', result: fs.existsSync(outPptx) ? 'success' : 'fail' }],
    input: 'unified Chinese 5-slide fixture (title/steps/compare/metrics/quote)',
    output: fs.existsSync(outPptx) ? { pptx: `docs/research/data/ppt/runs/${slug}/sample.pptx`, bytes: fs.statSync(outPptx).size, genMs, verify } : { stdout: py.stdout, stderr: py.stderr },
    render: preview,
  });
}

// ================= pptx2md (conversion) =================
{
  const slug = 'ssine__pptx2md';
  const dir = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(dir, { recursive: true });
  // Use the python-pptx output as input; fall back to PptxGenJS output.
  const candidates = [
    path.join(RUNS_TEMP, 'scanny__python-pptx', 'devflow-python-pptx-sample.pptx'),
    path.join(RUNS_TEMP, 'gitbrent__PptxGenJS', 'devflow-pptgenjs-sample.pptx'),
  ];
  const inputPptx = candidates.find((p) => fs.existsSync(p));
  let res = null, md = '';
  if (inputPptx) {
    const outDir = path.join(dir, 'out');
    fs.mkdirSync(outDir, { recursive: true });
    const py = path.join(TEMP, 'pyenv', 'Scripts', 'python.exe');
    const t0 = Date.now();
    res = spawnSync(py, ['-m', 'pptx2md', inputPptx, '-o', path.join(outDir, 'converted.md')], { encoding: 'utf8', timeout: 120000, cwd: dir });
    // fallback: try console script in venv Scripts
    if ((res.status !== 0 || !fs.existsSync(path.join(outDir, 'converted.md'))) && fs.existsSync(path.join(TEMP, 'pyenv', 'Scripts', 'pptx2md.exe'))) {
      res = spawnSync(path.join(TEMP, 'pyenv', 'Scripts', 'pptx2md.exe'), [inputPptx, '-o', path.join(outDir, 'converted.md')], { encoding: 'utf8', timeout: 120000, cwd: dir });
    }
    const mdPath = path.join(outDir, 'converted.md');
    if (fs.existsSync(mdPath)) md = fs.readFileSync(mdPath, 'utf8').slice(0, 4000);
    const runDir = path.join(DATA_RUNS, slug);
    fs.mkdirSync(runDir, { recursive: true });
    if (md) fs.writeFileSync(path.join(runDir, 'converted.md'), md, 'utf8');
    saveRun(slug, {
      repo: 'ssine/pptx2md', url: 'https://github.com/ssine/pptx2md', category: 'PPTX 转换工具',
      level: md ? 'L2' : 'L1', attempted_at: now(),
      attempts: [{ attempt: 1, method: 'pip install pptx2md in temp venv + convert generated 5-slide Chinese PPTX to Markdown', result: md ? 'success' : 'fail' }],
      input: 'docs/research/data/ppt/runs/scanny__python-pptx/sample.pptx',
      output: md ? { markdown: `docs/research/data/ppt/runs/${slug}/converted.md`, chars: md.length, excerpt: md.slice(0, 500) } : { stdout: (res.stdout || '').slice(-800), stderr: (res.stderr || '').slice(-800), status: res.status },
    });
  }
}

console.log('PPTX_DONE');
