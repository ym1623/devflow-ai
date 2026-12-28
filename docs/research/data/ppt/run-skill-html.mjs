import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../../..');
const TEMP = path.join(os.tmpdir(), 'ppt-eval');
const DATA_RUNS = path.join(ROOT, 'docs/research/data/ppt/runs');
const SHOT_ROOT = path.join(ROOT, 'docs/review/ppt-upgrade-2026-12-25/runs');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const REPO = path.join(TEMP, 'repos', 'lewislulu__html-ppt-skill');
const slug = 'lewislulu__html-ppt-skill';
const work = path.join(TEMP, 'html-ppt-run');
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(path.join(work, 'templates', 'full-decks', 'fixture'), { recursive: true });
fs.cpSync(path.join(REPO, 'assets'), path.join(work, 'assets'), { recursive: true });
fs.copyFileSync(path.join(REPO, 'templates', 'full-decks', 'tech-sharing', 'style.css'), path.join(work, 'templates', 'full-decks', 'fixture', 'style.css'));

const head = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>别再用灵感做内容了 · devflow-ai 评测样例</title>
<link rel="stylesheet" href="../../../assets/base.css">
<link rel="stylesheet" href="../../../assets/animations/animations.css">
<link rel="stylesheet" href="style.css">
</head>
<body class="tpl-tech-sharing">
<div class="deck">
`;
const cover = `<section class="slide" data-title="Cover">
  <p class="kicker">devflow-ai / 2026-12-25 / PPT 评测样例</p>
  <h1 class="h1 anim-fade-up" data-anim="fade-up">别再用灵感<br>做<span style="background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent">内容</span>了</h1>
  <p class="lede mt-m">用固定流程替代灵感：从选题、脚本、配音到复盘，稳定产出可复制的短视频。</p>
  <div class="speaker"><div class="av"></div><div><b>devflow-ai</b><span>AI 口播 · 4 步流程 · 60 秒成片</span></div></div>
  <div class="deck-footer"><span class="mono">#内容流程 #短视频 #AI口播</span><span class="slide-number" data-current="1" data-total="4"></span></div>
</section>`;
const steps = `<section class="slide" data-title="4 步流程">
  <p class="kicker">flow / 4 steps</p>
  <h2 class="h2">4 步流程：从选题到成片</h2>
  <div class="grid g2 mt-l">
    <div class="card card-accent"><p class="mono">01</p><h4>拆解目标</h4><p class="dim">把选题拆成三个可执行的小问题，写清读者痛点。</p></div>
    <div class="card card-accent"><p class="mono">02</p><h4>搭好框架</h4><p class="dim">用钩子、三个要点和结尾行动组成 60 秒脚本。</p></div>
    <div class="card card-accent"><p class="mono">03</p><h4>配音画面</h4><p class="dim">统一音色录制口播，再配字幕和关键帧插图。</p></div>
    <div class="card card-accent"><p class="mono">04</p><h4>复盘数据</h4><p class="dim">看前 5 秒留存、完播率和评论，把有效结构沉淀为模板。</p></div>
  </div>
  <div class="deck-footer"><span class="mono">flow / steps</span><span class="slide-number" data-current="2" data-total="4"></span></div>
</section>`;
const tail = `
</div>
<script src="../../../assets/runtime.js"></script>
</body></html>`;

const shotDir = path.join(SHOT_ROOT, slug);
fs.mkdirSync(shotDir, { recursive: true });
const shots = [];
for (const [label, section, preview] of [['slide-1-title', cover, 1], ['slide-2-steps', steps, 2]]) {
  const html = head + cover + steps + tail;
  const dir = path.join(work, 'templates', 'full-decks', 'fixture');
  const file = path.join(dir, `deck-${label}.html`);
  fs.writeFileSync(file, html, 'utf8');
  const out = path.join(work, `${label}.png`);
  const t0 = Date.now();
  const r = spawnSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--no-first-run', '--disable-extensions', '--allow-file-access-from-files', '--user-data-dir=' + path.join(TEMP, 'chrome-htmlppt'), '--window-size=1280,720', `--screenshot=${out}`, '--virtual-time-budget=4500', 'file:///' + file.replace(/\\/g, '/') + `?preview=${preview}`], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  const ms = Date.now() - t0;
  if (fs.existsSync(out)) {
    const dest = path.join(shotDir, `${label}.png`);
    fs.copyFileSync(out, dest);
    shots.push({ label, copied: path.relative(ROOT, dest).replace(/\\/g, '/'), bytes: fs.statSync(dest).size, ms, status: r.status });
  }
}
const runDir = path.join(DATA_RUNS, slug);
fs.mkdirSync(runDir, { recursive: true });
fs.copyFileSync(path.join(work, 'templates', 'full-decks', 'fixture', 'deck-slide-1-title.html'), path.join(runDir, 'deck-html-fixture.html'));
fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify({
  repo: 'lewislulu/html-ppt-skill', url: 'https://github.com/lewislulu/html-ppt-skill', category: 'AI PPT 生成/Agent Skill',
  level: shots.length === 2 ? 'L2' : 'L1', attempted_at: new Date().toISOString(),
  attempts: [{ attempt: 1, method: 'git clone + reuse its assets/base.css + tech-sharing/style.css + runtime.js with unified Chinese fixture authored in its Deck class structure + Chrome headless screenshots', result: shots.length === 2 ? 'success' : 'fail' }],
  input: 'unified Chinese fixture (cover + 4-step cards) authored with html-ppt-skill design classes; LLM skill itself not invoked',
  output: { shots },
  notes: 'Skill 本体是 Agent 指令+模板库；本轮实际运行其静态模板运行时/设计系统渲染中文样例（未走 LLM 规划管线）。',
}, null, 2), 'utf8');
console.log('html-ppt-skill', shots.length === 2 ? 'OK' : 'FAIL', shots.map((s) => s.bytes).join(','));
