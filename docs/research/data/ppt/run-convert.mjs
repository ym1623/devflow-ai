import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../../..');
const TEMP = path.join(os.tmpdir(), 'ppt-eval');
const RUNS_TEMP = path.join(TEMP, 'runs-convert');
const DATA_RUNS = path.join(ROOT, 'docs/research/data/ppt/runs');
const SHOT_ROOT = path.join(ROOT, 'docs/review/ppt-upgrade-2026-12-25/runs');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PY = path.join(TEMP, 'pyenv', 'Scripts', 'python.exe');
fs.mkdirSync(RUNS_TEMP, { recursive: true });
fs.mkdirSync(DATA_RUNS, { recursive: true });
fs.mkdirSync(SHOT_ROOT, { recursive: true });
const now = () => new Date().toISOString();
const meta = { ...process.env, PYTHONIOENCODING: 'utf-8' };

function chrome(url, args, timeout = 90000) {
  const profile = path.join(TEMP, 'chrome-convert-profile');
  return spawnSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--no-first-run', '--disable-extensions', '--allow-file-access-from-files', `--user-data-dir=${profile}`, ...args, url], { encoding: 'utf8', timeout, windowsHide: true });
}

function renderWithPreview(slug, htmlPath, pngPath) {
  const profile = path.join(TEMP, 'chrome-pptx-preview-conv');
  const res = spawnSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--no-first-run', '--user-data-dir=' + profile, '--window-size=1280,720', `--screenshot=${pngPath}`, '--virtual-time-budget=10000', 'file:///' + htmlPath.replace(/\\/g, '/')], { encoding: 'utf8', timeout: 90000, windowsHide: true });
  return { status: res.status, png: fs.existsSync(pngPath) ? fs.statSync(pngPath).size : 0 };
}

function makePreviewHtml(pptxFile, outHtml, titleText) {
  const umd = path.join(TEMP, 'node-tools', 'node_modules', 'pptx-preview', 'dist', 'pptx-preview.umd.js');
  const b64 = fs.readFileSync(pptxFile).toString('base64');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${titleText}</title><style>body{margin:0;background:#0b0d10;font-family:"Microsoft YaHei",sans-serif}#pptx-wrapper{margin:20px auto;background:#fff}</style></head><body><div id="pptx-wrapper"></div><script src="file:///${umd.replace(/\\/g, '/')}"></script><script>
(async()=>{try{const bin=atob(${JSON.stringify(b64)});const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);window.__previewer=pptxPreview.init(document.getElementById('pptx-wrapper'),{width:1120,height:630});await window.__previewer.preview(u.buffer);await new Promise(r=>setTimeout(r,1500));document.title='READY '+document.querySelectorAll('.pptx-preview-slide-wrapper,.pptx-preview-slide').length;}catch(e){document.title='ERR '+e;}})();
</script></body></html>`;
  fs.writeFileSync(outHtml, html, 'utf8');
}

function readPptxText(pptxFile) {
  const py = spawnSync(PY, ['-c', `from pptx import Presentation; p=Presentation(r'${pptxFile}'); print(len(p.slides), sum(len(s.shapes) for s in p.slides)); print(' | '.join(sh.text_frame.text for s in p.slides for sh in s.shapes if sh.has_text_frame)[:500])`], { encoding: 'utf8', env: meta, timeout: 60000 });
  return { status: py.status, stdout: (py.stdout || '').trim(), stderr: (py.stderr || '').slice(-300) };
}

// ============ dom-to-pptx ============
{
  const slug = 'atharva9167j__dom-to-pptx';
  const dir = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(dir, { recursive: true });
  const pkgDir = path.join(TEMP, 'pkg-dom-to-pptx', 'node_modules', 'dom-to-pptx');
  fs.copyFileSync(path.join(pkgDir, 'dist', 'dom-to-pptx.bundle.js'), path.join(dir, 'dom-to-pptx.bundle.js'));
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>dom-to-pptx 中文样例</title><style>
  *{box-sizing:border-box} body{margin:0;background:#0b0d10;font-family:"Microsoft YaHei",sans-serif}
  #slide{width:1280px;height:720px;background:#14161A;color:#F8F5EF;padding:56px 64px;display:flex;flex-direction:column;justify-content:space-between;position:relative}
  .eyebrow{color:#FF5A3C;font-size:22px;font-weight:700;letter-spacing:.08em}.title{font-size:64px;font-weight:800;margin:14px 0 8px}.sub{color:#FF5A3C;font-size:30px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:28px}.card{background:#1E232B;border:1px solid #333A44;border-radius:18px;padding:20px 24px;display:flex;gap:16px;align-items:flex-start}
  .num{width:50px;height:50px;border-radius:25px;background:#FF5A3C;color:#14161A;font-size:26px;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0}
  .ct{font-size:32px;font-weight:700;margin:0 0 6px}.cd{font-size:22px;color:#CBD5E1;line-height:1.45;margin:0}.foot{color:#94A3B8;font-size:18px}
  </style></head><body><div id="slide">
  <div><div class="eyebrow">PPT 设计评测 · 统一中文样例</div><div class="title">别再用灵感做内容了</div><div class="sub">AI 口播稳定输出的 4 步流程</div>
  <div class="grid">
    <div class="card"><div class="num">1</div><div><p class="ct">拆解目标</p><p class="cd">把选题拆成三个可执行的小问题</p></div></div>
    <div class="card"><div class="num">2</div><div><p class="ct">搭好框架</p><p class="cd">用钩子、要点、行动组成 60 秒脚本</p></div></div>
    <div class="card"><div class="num">3</div><div><p class="ct">配音画面</p><p class="cd">统一音色 + 字幕 + 关键帧插图</p></div></div>
    <div class="card"><div class="num">4</div><div><p class="ct">复盘数据</p><p class="cd">看前 5 秒留存、完播率与评论</p></div></div>
  </div></div><div class="foot">devflow-ai · 2026-12-25</div></div>
  <script src="dom-to-pptx.bundle.js"></script>
  <script>
  (async function(){
    try {
      const fn = (window.domToPptx && window.domToPptx.exportToPptx) || window.exportToPptx || (typeof exportToPptx !== 'undefined' ? exportToPptx : null);
      if (!fn) throw new Error('exportToPptx global not found; keys=' + Object.keys(window.domToPptx || {}).join(','));
      const blob = await fn('#slide', { fileName: 'dom-to-pptx-sample.pptx', skipDownload: true, autoEmbedFonts: false });
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf); let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
      const b64 = btoa(binary);
      const pre = document.createElement('pre'); pre.id = '__pptx_b64__'; pre.style.display = 'none'; pre.textContent = b64; document.body.appendChild(pre);
      const m = document.createElement('pre'); m.id = '__metrics__'; m.style.display = 'none'; m.textContent = JSON.stringify({ bytes: bytes.length }); document.body.appendChild(m);
    } catch (e) {
      const m = document.createElement('pre'); m.id = '__metrics__'; m.style.display = 'none'; m.textContent = JSON.stringify({ error: String(e && e.stack || e) }); document.body.appendChild(m);
    }
  })();
  </script></body></html>`;
  const htmlFile = path.join(dir, 'slide.html');
  fs.writeFileSync(htmlFile, html, 'utf8');
  const url = 'file:///' + htmlFile.replace(/\\/g, '/');
  const t0 = Date.now();
  const dom = spawnSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions', '--allow-file-access-from-files', '--user-data-dir=' + path.join(TEMP, 'chrome-dom2pptx'), '--virtual-time-budget=15000', '--dump-dom', url], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  const ms = Date.now() - t0;
  const mb64 = /<pre id="__pptx_b64__"[^>]*>([A-Za-z0-9+/=]+)<\/pre>/.exec(dom.stdout || '');
  const mm = /<pre id="__metrics__"[^>]*>([\s\S]*?)<\/pre>/.exec(dom.stdout || '');
  let metrics = null; try { metrics = mm ? JSON.parse(mm[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')) : null; } catch {}
  let pptxSaved = null, verify = null, render = null;
  if (mb64) {
    const pptxFile = path.join(dir, 'dom-to-pptx-sample.pptx');
    fs.writeFileSync(pptxFile, Buffer.from(mb64[1], 'base64'));
    const runDir = path.join(DATA_RUNS, slug);
    fs.mkdirSync(runDir, { recursive: true });
    fs.copyFileSync(pptxFile, path.join(runDir, 'sample.pptx'));
    verify = readPptxText(pptxFile);
    const previewHtml = path.join(dir, 'preview.html');
    makePreviewHtml(pptxFile, previewHtml, 'dom-to-pptx preview');
    const previewShot = path.join(dir, 'preview.png');
    const r = renderWithPreview(slug, previewHtml, previewShot);
    const shotDir = path.join(SHOT_ROOT, slug);
    fs.mkdirSync(shotDir, { recursive: true });
    const dest = path.join(shotDir, 'slide-render-1.png');
    if (fs.existsSync(previewShot)) fs.copyFileSync(previewShot, dest);
    render = { status: r.status, png: r.png, copied: fs.existsSync(dest) ? path.relative(ROOT, dest).replace(/\\/g, '/') : null };
    pptxSaved = { file: `docs/research/data/ppt/runs/${slug}/sample.pptx`, bytes: fs.statSync(pptxFile).size };
  }
  const runDir = path.join(DATA_RUNS, slug);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'slide.html'), html, 'utf8');
  fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify({
    repo: 'atharva9167j/dom-to-pptx', url: 'https://github.com/atharva9167j/dom-to-pptx', category: 'PPTX 生成/转换库',
    level: pptxSaved ? 'L2' : 'L1', attempted_at: now(),
    attempts: [{ attempt: 1, method: 'npm install dom-to-pptx@2.1.3 via npmmirror + browser bundle in Chrome headless: HTML slide -> exportToPptx(skipDownload) -> .pptx + python-pptx read-back + pptx-preview screenshot', result: pptxSaved ? 'success' : 'fail', ms, metrics, chromeStderr: (dom.stderr || '').slice(-400) }],
    input: 'unified Chinese HTML slide (title + 4-step cards)', output: pptxSaved ? { pptx: pptxSaved, verify, render } : { metrics, stderr: (dom.stderr || '').slice(-800) },
  }, null, 2), 'utf8');
  console.log('dom-to-pptx', pptxSaved ? 'OK' : 'FAIL', pptxSaved && pptxSaved.bytes, metrics);
}

// ============ pptx-automizer ============
{
  const slug = 'singerla__pptx-automizer';
  const dir = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(dir, { recursive: true });
  const templatePath = path.join(dir, 'template.pptx');
  const pyScript = `# -*- coding: utf-8 -*-
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
prs = Presentation(); prs.slide_width = Inches(13.333); prs.slide_height = Inches(7.5)
DARK = RGBColor(0x14,0x16,0x1A); ACCENT = RGBColor(0xFF,0x5A,0x3C); TEXT = RGBColor(0xF8,0xF5,0xEF); BODY = RGBColor(0xCB,0xD5,0xE1)
FONT = 'Microsoft YaHei'
def add(slide, name, x, y, w, h, s, size, color=TEXT, bold=False):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h)); tb.name = name
    p = tb.text_frame.paragraphs[0]; r = p.add_run(); r.text = s
    r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = color; r.font.name = FONT
    return tb
s = prs.slides.add_slide(prs.slide_layouts[6])
fill = s.background.fill; fill.solid(); fill.fore_color.rgb = DARK
bar = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0.8), Inches(5.6), Inches(2.2), Inches(0.08)); bar.fill.solid(); bar.fill.fore_color.rgb = ACCENT; bar.line.fill.background()
add(s, 'EYEBROW', 0.8, 0.7, 8, 0.5, 'PPT 设计评测 · 统一中文样例', 18, ACCENT, True)
add(s, 'TITLE', 0.8, 2.0, 11.5, 1.3, '{{TITLE}}', 50, TEXT, True)
add(s, 'SUBTITLE', 0.8, 3.4, 10, 0.8, '{{SUBTITLE}}', 26, ACCENT, False)
add(s, 'FOOTER', 0.8, 6.2, 8, 0.5, '{{FOOTER}}', 14, BODY, False)
s2 = prs.slides.add_slide(prs.slide_layouts[6]); fill = s2.background.fill; fill.solid(); fill.fore_color.rgb = DARK
add(s2, 'PAGE_TITLE', 0.8, 0.6, 11, 0.8, '{{PAGE_TITLE}}', 34, TEXT, True)
for i in range(4):
    col = i % 2; row = i // 2
    x = 0.8 + col * 6.0; y = 1.8 + row * 2.5
    card = s2.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(5.65), Inches(2.2))
    card.fill.solid(); card.fill.fore_color.rgb = RGBColor(0x1E,0x23,0x2B); card.line.fill.background()
    add(s2, 'STEP_TITLE_%d' % (i+1), x+0.4, y+0.35, 4.8, 0.6, '{{STEP%d_TITLE}}' % (i+1), 28, TEXT, True)
    add(s2, 'STEP_DETAIL_%d' % (i+1), x+0.4, y+1.15, 4.8, 0.8, '{{STEP%d_DETAIL}}' % (i+1), 19, BODY, False)
prs.save(r'${templatePath}')
print('template_saved')
`;
  const pyFile = path.join(dir, 'make_template.py');
  fs.writeFileSync(pyFile, pyScript, 'utf8');
  const prep = spawnSync(PY, [pyFile], { encoding: 'utf8', env: meta, timeout: 60000 });
  let result = null;
  if (fs.existsSync(templatePath)) {
    const req = createRequire(path.join(TEMP, 'pkg-pptx-automizer', 'package.json'));
    const mod = req('pptx-automizer');
    const Automizer = mod.default || mod;
    const modify = mod.modify;
    const automizer = new Automizer({ templateDir: dir, outputDir: dir, removeExistingSlides: true });
    const pres = automizer.loadRoot('template.pptx').load('template.pptx', 'tpl');
    const replacements = {
      EYEBROW: 'PPT 设计评测 · 统一中文样例',
      TITLE: '别再用灵感做内容了',
      SUBTITLE: 'AI 口播稳定输出的 4 步流程',
      FOOTER: 'devflow-ai · 2026-12-25 · pptx-automizer',
      PAGE_TITLE: '4 步流程：从选题到成片',
      STEP_TITLE_1: '拆解目标', STEP_DETAIL_1: '把选题拆成三个可执行的小问题',
      STEP_TITLE_2: '搭好框架', STEP_DETAIL_2: '用钩子、要点、行动组成 60 秒脚本',
      STEP_TITLE_3: '配音画面', STEP_DETAIL_3: '统一音色 + 字幕 + 关键帧插图',
      STEP_TITLE_4: '复盘数据', STEP_DETAIL_4: '看前 5 秒留存、完播率与评论',
    };
    pres.addSlide('tpl', 1, (slide) => { for (const [k, v] of Object.entries(replacements)) { if (k === 'PAGE_TITLE' || k.startsWith('STEP_')) continue; slide.modifyElement(k, [modify.setText(v)]); } });
    pres.addSlide('tpl', 2, (slide) => { for (const [k, v] of Object.entries(replacements)) { if (!(k === 'PAGE_TITLE' || k.startsWith('STEP_'))) continue; slide.modifyElement(k, [modify.setText(v)]); } });
    const outPptx = path.join(dir, 'automizer-sample.pptx');
    const t0 = Date.now();
    try {
      const summary = await pres.write('automizer-sample.pptx');
      result = { ms: Date.now() - t0, summary, exists: fs.existsSync(outPptx) };
    } catch (e) {
      result = { error: String(e && e.stack || e) };
    }
    if (fs.existsSync(outPptx)) {
      const runDir = path.join(DATA_RUNS, slug);
      fs.mkdirSync(runDir, { recursive: true });
      fs.copyFileSync(outPptx, path.join(runDir, 'sample.pptx'));
      fs.copyFileSync(templatePath, path.join(runDir, 'template.pptx'));
      result.verify = readPptxText(outPptx);
      const previewHtml = path.join(dir, 'preview.html');
      makePreviewHtml(outPptx, previewHtml, 'automizer preview');
      const previewShot = path.join(dir, 'preview.png');
      const r = renderWithPreview(slug, previewHtml, previewShot);
      const shotDir = path.join(SHOT_ROOT, slug);
      fs.mkdirSync(shotDir, { recursive: true });
      const dest = path.join(shotDir, 'slide-render-1.png');
      if (fs.existsSync(previewShot)) fs.copyFileSync(previewShot, dest);
      result.render = { status: r.status, png: r.png, copied: fs.existsSync(dest) ? path.relative(ROOT, dest).replace(/\\/g, '/') : null };
      result.pptxBytes = fs.statSync(outPptx).size;
    }
  }
  const runDir = path.join(DATA_RUNS, slug);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify({
    repo: 'singerla/pptx-automizer', url: 'https://github.com/singerla/pptx-automizer', category: 'PPTX 生成/转换库',
    level: result && result.exists ? 'L2' : 'L1', attempted_at: now(),
    attempts: [{ attempt: 1, method: 'npm install pptx-automizer@0.9.4 via npmmirror + python-pptx named-shape template + automizer loadRoot/addSlide/modifyElement/setText -> .pptx + read-back + pptx-preview render', result: result && result.exists ? 'success' : 'fail', prepStdout: (prep.stdout || '').trim(), prepStderr: (prep.stderr || '').slice(-400) }],
    input: 'unified Chinese 2-slide template (title + 4-step cards via named shapes)', output: result,
  }, null, 2), 'utf8');
  console.log('pptx-automizer', result && result.exists ? 'OK' : 'FAIL', result && result.pptxBytes, result && result.verify && result.verify.stdout.slice(0, 80));
}

// ============ pptxtojson ============
{
  const slug = 'pipipi-pikachu__pptxtojson';
  const dir = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(dir, { recursive: true });
  const inputPptx = path.join(TEMP, 'runs-pptx', 'scanny__python-pptx', 'devflow-python-pptx-sample.pptx');
  const umd = path.join(TEMP, 'pkg-pptxtojson', 'node_modules', 'pptxtojson', 'dist', 'index.umd.js');
  fs.copyFileSync(umd, path.join(dir, 'pptxtojson.umd.js'));
  const b64 = fs.readFileSync(inputPptx).toString('base64');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>pptxtojson</title></head><body>
<script src="pptxtojson.umd.js"></script><script>
(async function(){
  try {
    const bin = atob(${JSON.stringify(b64)}); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const data = await pptxtojson.parse(u.buffer);
    const summary = { keys: Object.keys(data), slides: (data.slides || []).length, elements: (data.slides || []).reduce((n, s) => n + ((s.elements || []).length), 0), firstText: ((data.slides || [])[0] && (data.slides[0].elements || []).map(e => e.content).filter(Boolean).slice(0, 4).join(' | ')) || '' };
    const m = document.createElement('pre'); m.id = '__metrics__'; m.style.display = 'none'; m.textContent = JSON.stringify(summary); document.body.appendChild(m);
    const d = document.createElement('pre'); d.id = '__json__'; d.style.display = 'none'; d.textContent = JSON.stringify(data); document.body.appendChild(d);
  } catch (e) { const m = document.createElement('pre'); m.id = '__metrics__'; m.style.display = 'none'; m.textContent = JSON.stringify({ error: String(e && e.stack || e) }); document.body.appendChild(m); }
})();
</script></body></html>`;
  const htmlFile = path.join(dir, 'convert.html');
  fs.writeFileSync(htmlFile, html, 'utf8');
  const t0 = Date.now();
  const dom = spawnSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions', '--allow-file-access-from-files', '--user-data-dir=' + path.join(TEMP, 'chrome-pptxtojson'), '--virtual-time-budget=12000', '--dump-dom', 'file:///' + htmlFile.replace(/\\/g, '/')], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  const ms = Date.now() - t0;
  const mm = /<pre id="__metrics__"[^>]*>([\s\S]*?)<\/pre>/.exec(dom.stdout || '');
  const mj = /<pre id="__json__"[^>]*>([\s\S]*?)<\/pre>/.exec(dom.stdout || '');
  let metrics = null; try { metrics = mm ? JSON.parse(mm[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) : null; } catch {}
  const runDir = path.join(DATA_RUNS, slug);
  fs.mkdirSync(runDir, { recursive: true });
  let jsonSaved = null;
  if (mj) {
    const raw = mj[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    try { const parsed = JSON.parse(raw); fs.writeFileSync(path.join(runDir, 'converted.json'), JSON.stringify(parsed, null, 1), 'utf8'); jsonSaved = { bytes: fs.statSync(path.join(runDir, 'converted.json')).size }; } catch (e) { jsonSaved = { parseError: String(e) }; }
  }
  fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify({
    repo: 'pipipi-pikachu/pptxtojson', url: 'https://github.com/pipipi-pikachu/pptxtojson', category: 'PPTX 生成/转换库',
    level: metrics && metrics.slides ? 'L2' : 'L1', attempted_at: now(),
    attempts: [{ attempt: 1, method: 'npm install pptxtojson@3.0.3 via npmmirror + bundle in Chrome headless: parse generated 5-slide Chinese PPTX -> JSON', result: metrics && metrics.slides ? 'success' : 'fail', ms }],
    input: 'docs/research/data/ppt/runs/scanny__python-pptx/sample.pptx',
    output: { metrics, json: jsonSaved ? `docs/research/data/ppt/runs/${slug}/converted.json` : null, stderr: (dom.stderr || '').slice(-400) },
  }, null, 2), 'utf8');
  console.log('pptxtojson', metrics && metrics.slides ? 'OK' : 'FAIL', JSON.stringify(metrics));
}

console.log('CONVERT_DONE');
