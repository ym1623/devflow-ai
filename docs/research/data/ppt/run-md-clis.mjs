import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../../..');
const TEMP = path.join(os.tmpdir(), 'ppt-eval');
const DATA_RUNS = path.join(ROOT, 'docs/research/data/ppt/runs');
const FIX = path.join(ROOT, 'docs/research/data/ppt/fixtures');
const SHOT_ROOT = path.join(ROOT, 'docs/review/ppt-upgrade-2026-12-25/runs');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const now = () => new Date().toISOString();
fs.mkdirSync(FIX, { recursive: true });

const md = `# 别再用灵感做内容了

**AI 口播稳定输出的 4 步流程**

devflow-ai · PPT 评测样例

---

## 4 步流程：从选题到成片

1. **拆解目标** — 把选题拆成三个可执行的小问题
2. **搭好框架** — 用钩子、要点、行动组成 60 秒脚本
3. **配音画面** — 统一音色 + 字幕 + 关键帧插图
4. **复盘数据** — 看前 5 秒留存、完播率与评论

---

## 以前 vs 现在

- **以前**：每条从零写文案，素材临时找，发布靠感觉
- **现在**：模板拆成多镜，字幕插图自动生成，数据回流复盘

---

> 好内容不是灵感，是流程。

— devflow-ai
`;
fs.writeFileSync(path.join(FIX, 'reveal-deck.md'), md, 'utf8');

function chromeShot(url, outPng) {
  const profile = path.join(TEMP, 'chrome-md-profile');
  const t0 = Date.now();
  const r = spawnSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--no-first-run', '--disable-extensions', '--allow-file-access-from-files', `--user-data-dir=${profile}`, '--window-size=1280,720', `--screenshot=${outPng}`, '--virtual-time-budget=4000', url], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  return { status: r.status, ms: Date.now() - t0, wrote: fs.existsSync(outPng) ? fs.statSync(outPng).size : 0, stderr: (r.stderr || '').slice(-200) };
}

// ================= reveal-md =================
{
  const slug = 'webpro__reveal-md';
  const tmp = path.join(TEMP, 'reveal-md-run');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, 'deck.md'), md, 'utf8');
  const cli = path.join(TEMP, 'reveal-md', 'node_modules', 'reveal-md', 'bin', 'reveal-md.js');
  const t0 = Date.now();
  const res = spawnSync(process.execPath, [cli, 'deck.md', '--static', 'static', '--theme', 'black', '--disable-auto-open', '--title', '别再用灵感做内容了'], { cwd: tmp, encoding: 'utf8', timeout: 120000 });
  const ms = Date.now() - t0;
  const staticDir = path.join(tmp, 'static');
  const indexHtml = path.join(staticDir, 'index.html');
  const ok = fs.existsSync(indexHtml);
  const shots = [];
  if (ok) {
    const shotDir = path.join(SHOT_ROOT, slug);
    fs.mkdirSync(shotDir, { recursive: true });
    for (const [label, hash] of [['slide-1-title', ''], ['slide-2-steps', '#/1']]) {
      const out = path.join(tmp, `${label}.png`);
      const shot = chromeShot('file:///' + indexHtml.replace(/\\/g, '/') + hash, out);
      if (fs.existsSync(out)) {
        const dest = path.join(shotDir, `${label}.png`);
        fs.copyFileSync(out, dest);
        shots.push({ label, copied: path.relative(ROOT, dest).replace(/\\/g, '/'), bytes: fs.statSync(dest).size, chrome: shot });
      }
    }
  }
  const runDir = path.join(DATA_RUNS, slug);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'deck.md'), md, 'utf8');
  if (ok) fs.copyFileSync(indexHtml, path.join(runDir, 'index.html'));
  fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify({
    repo: 'webpro/reveal-md', url: 'https://github.com/webpro/reveal-md', category: 'Markdown 幻灯片',
    level: ok && shots.length ? 'L2' : 'L1', attempted_at: now(),
    attempts: [{ attempt: 1, method: 'npm install reveal-md via npmmirror retry + reveal-md --static --theme black + Chrome headless screenshots', result: ok && shots.length ? 'success' : 'fail', ms, stderr: (res.stderr || '').slice(-500) }],
    input: 'unified Chinese markdown deck (4 slides)', output: { staticIndex: `docs/research/data/ppt/runs/${slug}/index.html`, shots, ms },
  }, null, 2), 'utf8');
  console.log('reveal-md', ok ? 'OK' : 'FAIL', 'shots', shots.length, 'ms', ms);
}

// ================= backslide =================
{
  const slug = 'sinedied__backslide';
  const tmp = path.join(TEMP, 'backslide-run');
  const bdir = path.join(TEMP, 'backslide');
  const pkgDir = path.join(bdir, 'node_modules', 'backslide');
  if (!fs.existsSync(pkgDir)) {
    console.log('backslide not installed; skip');
  } else {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    const binRel = typeof pkg.bin === 'string' ? pkg.bin : Object.values(pkg.bin || {})[0];
    const cli = path.join(pkgDir, binRel);
    fs.writeFileSync(path.join(tmp, 'presentation.md'), md, 'utf8');
    let res = spawnSync(process.execPath, [cli, '--help'], { cwd: tmp, encoding: 'utf8', timeout: 30000 });
    let outHtml = path.join(tmp, 'presentation.html');
    if (!fs.existsSync(outHtml)) {
      // backslide CLI: `backslide` builds presentation.md -> presentation.html
      res = spawnSync(process.execPath, [cli], { cwd: tmp, encoding: 'utf8', timeout: 90000 });
    }
    const ok = fs.existsSync(outHtml);
    const shots = [];
    if (ok) {
      const shotDir = path.join(SHOT_ROOT, slug);
      fs.mkdirSync(shotDir, { recursive: true });
      for (const [label, hash] of [['slide-1-title', '#/0'], ['slide-2-steps', '#/1']]) {
        const out = path.join(tmp, `${label}.png`);
        const shot = chromeShot('file:///' + outHtml.replace(/\\/g, '/') + hash, out);
        if (fs.existsSync(out)) {
          const dest = path.join(shotDir, `${label}.png`);
          fs.copyFileSync(out, dest);
          shots.push({ label, copied: path.relative(ROOT, dest).replace(/\\/g, '/'), bytes: fs.statSync(dest).size, chrome: shot });
        }
      }
    }
    const runDir = path.join(DATA_RUNS, slug);
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify({
      repo: 'sinedied/backslide', url: 'https://github.com/sinedied/backslide', category: 'Markdown 幻灯片',
      level: ok && shots.length ? 'L2' : 'L1', attempted_at: now(),
      attempts: [{ attempt: 1, method: 'npm install backslide via npmmirror retry + CLI build markdown to HTML + Chrome headless screenshots', result: ok && shots.length ? 'success' : 'fail', help: (res.stdout || '').slice(0, 400), stderr: (res.stderr || '').slice(-600) }],
      input: 'unified Chinese markdown deck (4 slides)', output: ok ? { html: `docs/research/data/ppt/runs/${slug}/presentation.html`, shots } : { stderr: (res.stderr || '').slice(-800) },
    }, null, 2), 'utf8');
    if (ok) fs.copyFileSync(outHtml, path.join(runDir, 'presentation.html'));
    console.log('backslide', ok ? 'OK' : 'FAIL', 'shots', shots.length);
  }
}

console.log('MD_CLIS_DONE');
