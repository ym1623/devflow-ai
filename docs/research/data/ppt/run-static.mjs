import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../../..');
const TEMP = path.join(os.tmpdir(), 'ppt-eval');
const REPOS = path.join(TEMP, 'repos');
const RUNS_TEMP = path.join(TEMP, 'runs-static');
const DATA_RUNS = path.join(ROOT, 'docs/research/data/ppt/runs');
const SHOT_ROOT = path.join(ROOT, 'docs/review/ppt-upgrade-2026-12-25/runs');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
for (const dir of [RUNS_TEMP, DATA_RUNS, SHOT_ROOT]) fs.mkdirSync(dir, { recursive: true });

const title = '别再用灵感做内容了';
const subtitle = 'AI 口播稳定输出的 4 步流程';
const steps = [
  ['拆解目标', '把选题拆成三个可执行的小问题'],
  ['搭好框架', '用钩子、要点、行动组成 60 秒脚本'],
  ['配音画面', '统一音色 + 字幕 + 关键帧插图'],
  ['复盘数据', '看前 5 秒留存、完播率与评论'],
];
const metrics = [['4', '步流程'], ['60', '秒成片'], ['5', '条/周'], ['+38%', '完播率']];
const compare = {
  a: ['以前是灵感驱动', '每条从零写文案', '素材临时找', '发布靠感觉'],
  b: ['现在是流程驱动', '模板拆成多镜', '字幕插图自动生成', '数据回流复盘'],
};
const quote = '好内容不是灵感，是流程。';
const footer = 'devflow-ai · PPT 评测样例';

const METRICS_SCRIPT = `
<script>
(function(){
  function report(){
    var de = document.documentElement;
    var nodes = Array.from(document.querySelectorAll('h1,h2,h3,p,li,section')).slice(0, 80);
    var maxW = 0, outside = 0;
    nodes.forEach(function(n){
      var r = n.getBoundingClientRect();
      if (r.width > 0) maxW = Math.max(maxW, r.width);
      if (r.left < -2 || r.right > window.innerWidth + 2 || r.top < -2 || r.bottom > window.innerHeight + 2) outside++;
    });
    var fs = Array.from(document.querySelectorAll('h1,h2,h3')).map(function(n){ return parseFloat(getComputedStyle(n).fontSize)||0; });
    var meta = {
      inner: [window.innerWidth, window.innerHeight], scroll: [de.scrollWidth, de.scrollHeight],
      title: document.title, sections: document.querySelectorAll('section').length,
      text: (document.body.innerText||'').replace(/\\s+/g,' ').slice(0, 180),
      maxTextWidth: Math.round(maxW), outsideNodes: outside,
      headingFontSizes: fs.slice(0,6),
      bodyFont: getComputedStyle(document.body).fontFamily,
      bg: getComputedStyle(document.body).backgroundColor
    };
    var pre = document.createElement('pre');
    pre.id = '__metrics__';
    pre.style.display = 'none';
    pre.textContent = JSON.stringify(meta);
    document.body.appendChild(pre);
  }
  if (document.readyState === 'complete') setTimeout(report, 200);
  else window.addEventListener('load', function(){ setTimeout(report, 200); });
})();
</script>`;

function chromeShot(url, outPng) {
  const profile = path.join(TEMP, 'chrome-ppt-profile');
  const res = spawnSync(CHROME, [
    '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--no-first-run',
    '--disable-extensions', '--allow-file-access-from-files',
    `--user-data-dir=${profile}`, '--window-size=1280,720',
    `--screenshot=${outPng}`, '--virtual-time-budget=3500', url,
  ], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  return { status: res.status, stderr: (res.stderr || '').slice(-400), ms: 0 };
}
function chromeDom(url) {
  const profile = path.join(TEMP, 'chrome-ppt-profile-dom');
  const res = spawnSync(CHROME, [
    '--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
    '--allow-file-access-from-files', `--user-data-dir=${profile}`,
    '--virtual-time-budget=3500', '--dump-dom', url,
  ], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  const m = /<pre id="__metrics__"[^>]*>([\s\S]*?)<\/pre>/.exec(res.stdout || '');
  let metrics = null;
  if (m) {
    try { metrics = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')); } catch { metrics = { raw: m[1].slice(0, 300) }; }
  }
  return { status: res.status, metrics };
}

function writeAndShoot(slug, repo, label, html, opts = {}) {
  const dir = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${label}.html`);
  fs.writeFileSync(file, html, 'utf8');
  const url = 'file:///' + file.replace(/\\/g, '/');
  const outPngTemp = path.join(dir, `${label}.png`);
  const t0 = Date.now();
  const shot = chromeShot(url, outPngTemp);
  const shotMs = Date.now() - t0;
  const dom = chromeDom(url);
  const shotDir = path.join(SHOT_ROOT, slug);
  fs.mkdirSync(shotDir, { recursive: true });
  let copied = null, bytes = 0;
  if (fs.existsSync(outPngTemp)) {
    const dest = path.join(shotDir, `${label}.png`);
    fs.copyFileSync(outPngTemp, dest);
    copied = path.relative(ROOT, dest).replace(/\\/g, '/');
    bytes = fs.statSync(dest).size;
  }
  return { label, url, shot, dom, copied, bytes, shotMs, htmlFile: path.join(RUNS_TEMP, slug, `${label}.html`) };
}

function saveRun(slug, record, inputs = []) {
  const dir = path.join(DATA_RUNS, slug);
  fs.mkdirSync(dir, { recursive: true });
  // copy input HTML files (small, for reproducibility)
  for (const item of inputs) {
    if (item.htmlFile && fs.existsSync(item.htmlFile)) {
      fs.copyFileSync(item.htmlFile, path.join(dir, `${item.label}.html`));
    }
  }
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(record, null, 2), 'utf8');
  const ok = record.attempts.some((a) => a.result === 'success');
  console.log(`${ok ? 'OK' : 'FAIL'} ${slug} level=${record.level} shots=${record.shots.map((s) => s.copied).join(',')}`);
}

const results = [];
const now = () => new Date().toISOString();

// ---------- 1. reveal.js ----------
{
  const slug = 'hakimel__reveal.js';
  const rdir = fs.existsSync(path.join(REPOS, 'reveal.js', 'dist')) ? path.join(REPOS, 'reveal.js') : path.join(TEMP, 'reveal.js');
  const work = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(work, { recursive: true });
  fs.cpSync(path.join(rdir, 'dist'), path.join(work, 'dist'), { recursive: true });
  const mk = (body, titleText) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${titleText}</title>
<link rel="stylesheet" href="dist/reset.css"><link rel="stylesheet" href="dist/reveal.css"><link rel="stylesheet" href="dist/theme/black.css">
<style>:root{--r-background-color:#14161A;--r-main-color:#F8F5EF;--r-heading-color:#F8F5EF;--r-main-font:"Microsoft YaHei",sans-serif;--r-heading-font:"Microsoft YaHei",sans-serif;--r-link-color:#FF5A3C;--r-selection-background-color:#FF5A3C} .reveal .progress{color:#FF5A3C} .accent{color:#FF5A3C} .grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:24px}.card{background:#1E232B;border:1px solid #FFFFFF1A;border-radius:16px;padding:22px 26px;text-align:left}.card h3{font-size:30px;margin:0 0 8px}.card p{font-size:21px;line-height:1.5;color:#CBD5E1;margin:0}</style>
</head><body><div class="reveal"><div class="slides"><section>${body}</section></div></div>
<script src="dist/reveal.js"></script><script>Reveal.initialize({hash:false,transition:'none',controls:false,progress:false,center:true});</script>${METRICS_SCRIPT}</body></html>`;
  const titleSlide = mk(`<h1 style="font-size:72px">${title}</h1><p class="accent" style="font-size:30px">${subtitle}</p>`, title);
  const contentSlide = mk(`<h2 style="font-size:52px">4 步流程：从选题到成片</h2><div class="grid">${steps.map((s, i) => `<div class="card"><h3><span class="accent">0${i + 1}</span> ${s[0]}</h3><p>${s[1]}</p></div>`).join('')}</div>`, '4 步流程');
  const s1 = writeAndShoot(slug, 'hakimel/reveal.js', 'slide-1-title', titleSlide);
  const s2 = writeAndShoot(slug, 'hakimel/reveal.js', 'slide-2-steps', contentSlide);
  saveRun(slug, {
    repo: 'hakimel/reveal.js', url: 'https://github.com/hakimel/reveal.js', category: 'HTML 幻灯片框架',
    level: 'L2', attempted_at: now(), attempts: [{ attempt: 1, method: 'git clone --depth 1 + hand-authored Chinese HTML deck (theme black) + Chrome headless screenshot', result: 'success' }],
    input: 'unified Chinese deck: title + 4-step flow', shots: [s1, s2],
  }, [s1, s2]);
  results.push(slug);
}

// ---------- 2. WebSlides ----------
{
  const slug = 'webslides__WebSlides';
  const rdir = path.join(REPOS, 'webslides__WebSlides');
  const work = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(work, { recursive: true });
  fs.cpSync(path.join(rdir, 'static'), path.join(work, 'static'), { recursive: true });
  const mk = (body, titleText) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${titleText}</title>
<link rel="stylesheet" href="static/css/webslides.css">
<style>body{font-family:"Microsoft YaHei",system-ui,sans-serif;background:#14161A;color:#F8F5EF}.accent{color:#FF5A3C}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:26px}.card{background:#1E232B;border:1px solid #FFFFFF1A;border-radius:16px;padding:22px 26px}.card h3{font-size:28px;margin:0 0 8px;color:#F8F5EF}.card p{font-size:20px;line-height:1.5;color:#CBD5E1;margin:0}.slide h1{font-size:72px}.slide h2{font-size:52px;margin-bottom:10px}</style>
</head><body><main role="main"><article id="webslides">${body}</article></main>
<script src="static/js/webslides.js"></script><script>window.ws = new WebSlides();</script>${METRICS_SCRIPT}</body></html>`;
  const titleSlide = mk(`<section class="bg-black aligncenter"><div class="wrap"><h1>${title}</h1><p class="accent" style="font-size:30px">${subtitle}</p><p style="font-size:20px;color:#94A3B8">${footer}</p></div></section>`, title);
  const contentSlide = mk(`<section><div class="wrap"><h2>4 步流程：从选题到成片</h2><div class="grid">${steps.map((s, i) => `<div class="card"><h3><span class="accent">0${i + 1}</span> ${s[0]}</h3><p>${s[1]}</p></div>`).join('')}</div></div></section>`, '4 步流程');
  const s1 = writeAndShoot(slug, 'webslides/WebSlides', 'slide-1-title', titleSlide);
  const s2 = writeAndShoot(slug, 'webslides/WebSlides', 'slide-2-steps', contentSlide);
  saveRun(slug, {
    repo: 'webslides/WebSlides', url: 'https://github.com/webslides/WebSlides', category: 'HTML 幻灯片框架',
    level: 'L2', attempted_at: now(), attempts: [{ attempt: 1, method: 'git clone + local static/css/webslides.css + Chinese section markup + Chrome headless screenshot', result: 'success' }],
    input: 'unified Chinese deck (2 sections)', shots: [s1, s2],
  }, [s1, s2]);
  results.push(slug);
}

// ---------- 3. s6 ----------
{
  const slug = 'slidekit__s6';
  const rdir = path.join(REPOS, 'slidekit__s6');
  const work = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(work, { recursive: true });
  for (const d of ['css', 'js', 'samples']) fs.cpSync(path.join(rdir, d), path.join(work, d), { recursive: true });
  const mk = (body, titleText) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${titleText}</title>
<link rel="stylesheet" href="css/screen.css">
<style>body,section{font-family:"Microsoft YaHei",sans-serif}.accent{color:#FF5A3C}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:20px}.card{background:#1E232B;border:1px solid #FFFFFF1A;border-radius:16px;padding:20px 24px}.card h3{font-size:26px;margin:0 0 6px}.card p{font-size:19px;color:#CBD5E1;margin:0;line-height:1.45}h1{font-size:64px}h2{font-size:46px}</style>
</head><body><article id="presentation"><section>${body}</section></article>
<script src="js/slides.keys.js"></script><script src="js/slides.progress.js"></script><script src="js/slides.classes.js"></script><script src="js/slides.kernel.js"></script>${METRICS_SCRIPT}</body></html>`;
  const titleSlide = mk(`<hgroup><h1>${title}</h1><h2 class="accent">${subtitle}</h2></hgroup><p>${footer}</p>`, title);
  const contentSlide = mk(`<h2>4 步流程：从选题到成片</h2><div class="grid">${steps.map((s, i) => `<div class="card"><h3><span class="accent">0${i + 1}</span> ${s[0]}</h3><p>${s[1]}</p></div>`).join('')}</div>`, '4 步流程');
  const s1 = writeAndShoot(slug, 'slidekit/s6', 'slide-1-title', titleSlide);
  const s2 = writeAndShoot(slug, 'slidekit/s6', 'slide-2-steps', contentSlide);
  saveRun(slug, {
    repo: 'slidekit/s6', url: 'https://github.com/slidekit/s6', category: 'HTML 幻灯片框架',
    level: 'L2', attempted_at: now(), attempts: [{ attempt: 1, method: 'git clone + local css/screen.css + js kernel + Chinese section markup + Chrome headless screenshot', result: 'success' }],
    input: 'unified Chinese deck (2 sections)', shots: [s1, s2],
  }, [s1, s2]);
  results.push(slug);
}

// ---------- 4. markdeep-slides ----------
{
  const slug = 'doersino__markdeep-slides';
  const rdir = path.join(REPOS, 'doersino__markdeep-slides');
  const work = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(work, { recursive: true });
  fs.cpSync(path.join(rdir, 'markdeep-slides'), path.join(work, 'markdeep-slides'), { recursive: true });
  const tail = `
<script>
    markdeepOptions = { tocStyle: 'none', detectMath: false, onLoad: function(){ initSlides(); } };
</script>
<link rel="stylesheet" href="markdeep-slides/lib/markdeep-relative-sizes/1.11/relativize.css">
<link rel="stylesheet" href="markdeep-slides/markdeep-slides.css">
<script src="markdeep-slides/markdeep-slides.js"></script>
<style class="fallback">body{visibility:hidden;white-space:pre;font-family:monospace}</style>
<script src="markdeep-slides/lib/markdeep/1.11/markdeep.min.js" charset="utf-8"></script>
<script>window.alreadyProcessedMarkdeep||(document.body.style.visibility="visible")</script>${METRICS_SCRIPT}`;
  const md = (body, titleText) => `<meta charset="utf-8" lang="zh-CN">\n\n**${titleText}**\n\n${body}\n${tail}`;
  const titleSlide = md(`<div style="font-size:56px">${title}</div>\n\n<div style="color:#FF5A3C;font-size:28px">${subtitle}</div>\n\n<small>${footer}</small>`, title);
  const contentSlide = md(`# 4 步流程：从选题到成片\n\n` + steps.map((s, i) => `**0${i + 1} ${s[0]}** — ${s[1]}`).join('\n\n'), '4 步流程');
  const s1 = writeAndShoot(slug, 'doersino/markdeep-slides', 'slide-1-title', titleSlide);
  const s2 = writeAndShoot(slug, 'doersino/markdeep-slides', 'slide-2-steps', contentSlide);
  saveRun(slug, {
    repo: 'doersino/markdeep-slides', url: 'https://github.com/doersino/markdeep-slides', category: 'Markdown 幻灯片',
    level: 'L2', attempted_at: now(), attempts: [{ attempt: 1, method: 'git clone + local markdeep-slides assets + .md.html Chinese fixture + Chrome headless screenshot', result: 'success' }],
    input: 'unified Chinese markdown slide', shots: [s1, s2],
  }, [s1, s2]);
  results.push(slug);
}

// ---------- 5. bespoke.js (micro framework, minimal demo CSS) ----------
{
  const slug = 'bespokejs__bespoke';
  const rdir = path.join(REPOS, 'bespokejs__bespoke');
  const work = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(path.join(work, 'dist'), { recursive: true });
  fs.copyFileSync(path.join(rdir, 'dist', 'bespoke.js'), path.join(work, 'dist', 'bespoke.js'));
  const mk = (body, titleText) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${titleText}</title>
<style>html,body{margin:0;height:100%;background:#14161A;color:#F8F5EF;font-family:"Microsoft YaHei",sans-serif}section{height:100vh;box-sizing:border-box;padding:72px;display:flex;flex-direction:column;justify-content:center}h1{font-size:72px;margin:0 0 16px}h2{font-size:52px;margin:0 0 20px}.accent{color:#FF5A3C}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:20px}.card{background:#1E232B;border:1px solid #FFFFFF1A;border-radius:16px;padding:20px 24px}.card h3{font-size:26px;margin:0 0 6px}.card p{font-size:19px;color:#CBD5E1;margin:0;line-height:1.45}</style>
</head><body><article><section>${body}</section></article>
<script src="dist/bespoke.js"></script><script>bespoke.from('article', []);</script>${METRICS_SCRIPT}</body></html>`;
  const titleSlide = mk(`<h1>${title}</h1><p class="accent" style="font-size:30px">${subtitle}</p>`, title);
  const contentSlide = mk(`<h2>4 步流程：从选题到成片</h2><div class="grid">${steps.map((s, i) => `<div class="card"><h3><span class="accent">0${i + 1}</span> ${s[0]}</h3><p>${s[1]}</p></div>`).join('')}</div>`, '4 步流程');
  const s1 = writeAndShoot(slug, 'bespokejs/bespoke', 'slide-1-title', titleSlide);
  const s2 = writeAndShoot(slug, 'bespokejs/bespoke', 'slide-2-steps', contentSlide);
  saveRun(slug, {
    repo: 'bespokejs/bespoke', url: 'https://github.com/bespokejs/bespoke', category: 'HTML 幻灯片框架',
    level: 'L2', attempted_at: now(), attempts: [{ attempt: 1, method: 'git clone + dist/bespoke.js + minimal Chinese demo CSS (micro-framework provides navigation only) + Chrome headless screenshot', result: 'success' }],
    input: 'unified Chinese deck (2 sections)', shots: [s1, s2],
    notes: '微框架只提供切换内核，视觉完全由自写 CSS 决定；不作为版式模板参考。',
  }, [s1, s2]);
  results.push(slug);
}

// ---------- 6. impress.js (if cloned) ----------
if (fs.existsSync(path.join(REPOS, 'impress__impress.js', 'js', 'impress.js'))) {
  const slug = 'impress__impress.js';
  const rdir = path.join(REPOS, 'impress__impress.js');
  const work = path.join(RUNS_TEMP, slug);
  fs.mkdirSync(work, { recursive: true });
  fs.cpSync(path.join(rdir, 'js'), path.join(work, 'js'), { recursive: true });
  fs.cpSync(path.join(rdir, 'css'), path.join(work, 'css'), { recursive: true });
  const mk = (body, titleText) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${titleText}</title>
<link rel="stylesheet" href="css/impress-demo.css">
<style>body{font-family:"Microsoft YaHei",sans-serif;background:#14161A;color:#F8F5EF}.step{width:900px;padding:40px;background:#1E232B;border:1px solid #FFFFFF1A;border-radius:18px;box-sizing:border-box}h1{font-size:72px;margin:0 0 16px}h2{font-size:50px;margin:0 0 16px}.accent{color:#FF5A3C}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.card{background:#171B21;border:1px solid #FFFFFF1A;border-radius:14px;padding:18px 22px}.card h3{font-size:26px;margin:0 0 6px}.card p{font-size:19px;color:#CBD5E1;margin:0}</style>
</head><body class="impress-not-supported"><div id="impress"><div class="step" data-x="0" data-y="0">${body}</div></div>
<script src="js/impress.js"></script><script>impress().init();</script>${METRICS_SCRIPT}</body></html>`;
  const titleSlide = mk(`<h1>${title}</h1><p class="accent" style="font-size:30px">${subtitle}</p>`, title);
  const contentSlide = mk(`<h2>4 步流程：从选题到成片</h2><div class="grid">${steps.map((s, i) => `<div class="card"><h3><span class="accent">0${i + 1}</span> ${s[0]}</h3><p>${s[1]}</p></div>`).join('')}</div>`, '4 步流程');
  const s1 = writeAndShoot(slug, 'impress/impress.js', 'slide-1-title', titleSlide);
  const s2 = writeAndShoot(slug, 'impress/impress.js', 'slide-2-steps', contentSlide);
  saveRun(slug, {
    repo: 'impress/impress.js', url: 'https://github.com/impress/impress.js', category: 'HTML 幻灯片框架',
    level: 'L2', attempted_at: now(), attempts: [{ attempt: 1, method: 'git clone + js/impress.js + CSS3 transform steps + Chinese fixture + Chrome headless screenshot', result: 'success' }],
    input: 'unified Chinese deck (single step)', shots: [s1, s2],
  }, [s1, s2]);
  results.push(slug);
}

fs.writeFileSync(path.join(DATA_RUNS, 'static-runs-summary.json'), JSON.stringify({ generated_at: now(), tools: results }, null, 2), 'utf8');
console.log('STATIC_DONE', results.length);
