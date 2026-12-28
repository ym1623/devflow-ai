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
fs.mkdirSync(FIX, { recursive: true });
const md = `---
marp: true
theme: default
paginate: true
style: |
  section { font-family: "Microsoft YaHei", "Noto Sans SC", sans-serif; background: #14161A; color: #F8F5EF; padding: 48px 56px; }
  h1, h2 { color: #F8F5EF; letter-spacing: 0.01em; }
  h1 { font-size: 56px; }
  h2 { font-size: 38px; }
  strong { color: #FF5A3C; }
  blockquote { border-left: 6px solid #FF5A3C; padding-left: 20px; font-size: 34px; color: #F8F5EF; }
  table { width: 100%; font-size: 22px; }
  th { background: #FF5A3C; color: #14161A; }
  td { border-color: #333A44; }
  footer { color: #94A3B8; }
---

# 别再用灵感做内容了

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

| 以前是灵感驱动 | 现在是流程驱动 |
| --- | --- |
| 每条从零写文案 | 模板拆成多镜 |
| 素材临时找 | 字幕插图自动生成 |
| 发布靠感觉 | 数据回流复盘 |

---

> 好内容不是灵感，是流程。

— devflow-ai
`;
fs.writeFileSync(path.join(FIX, 'deck.md'), md, 'utf8');
const tmp = path.join(TEMP, 'marp-run');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
fs.writeFileSync(path.join(tmp, 'deck.md'), md, 'utf8');
const marp = path.join(TEMP, 'marp', 'node_modules', '@marp-team', 'marp-cli', 'marp-cli.js');
const env = { ...process.env, CHROME_PATH: CHROME, MARP_USER: path.join(TEMP, 'marp-profile'), PYTHONIOENCODING: 'utf-8' };
const now = () => new Date().toISOString();
const attempts = [];
let imagesOk = false;
const t0 = Date.now();
const r = spawnSync(process.execPath, [marp, 'deck.md', '--images', 'png', '--image-scale', '1.5', '--allow-local-files', '--output', 'slide'], { cwd: tmp, encoding: 'utf8', timeout: 180000, env });
const genMs = Date.now() - t0;
const files = fs.readdirSync(tmp).filter((f) => /^slide\.\d+$/.test(f) || /^slide\.\d+\.png$/.test(f)).sort();
attempts.push({ attempt: 1, method: 'marp-cli 4.5.1 (npm install via npmmirror, CHROME_PATH=Chrome) --images png --image-scale 1.5 --allow-local-files', result: files.length >= 4 ? 'success' : 'fail', ms: genMs, files, stderr: (r.stderr || '').slice(-600) });
const shots = [];
if (files.length) {
  imagesOk = true;
  const shotDir = path.join(SHOT_ROOT, 'marp-team__marp-cli');
  fs.mkdirSync(shotDir, { recursive: true });
  files.slice(0, 4).forEach((f, i) => {
    const dest = path.join(shotDir, `slide-${i + 1}.png`);
    fs.copyFileSync(path.join(tmp, f), dest);
    shots.push({ label: `slide-${i + 1}`, copied: path.relative(ROOT, dest).replace(/\\/g, '/'), bytes: fs.statSync(dest).size });
  });
}
// Attempt 2: PPTX export (uses libreoffice if available? try anyway)
const pptxAttempt = spawnSync(process.execPath, [marp, 'deck.md', '--pptx', '--allow-local-files', '--output', 'deck.pptx'], { cwd: tmp, encoding: 'utf8', timeout: 180000, env });
const pptxFile = path.join(tmp, 'deck.pptx');
attempts.push({ attempt: 2, method: 'marp-cli --pptx export (editable PowerPoint)', result: fs.existsSync(pptxFile) ? 'success' : 'fail', status: pptxAttempt.status, stderr: (pptxAttempt.stderr || '').slice(-600) });
const runDir = path.join(DATA_RUNS, 'marp-team__marp-cli');
fs.mkdirSync(runDir, { recursive: true });
fs.copyFileSync(path.join(tmp, 'deck.md'), path.join(runDir, 'deck.md'));
if (fs.existsSync(pptxFile)) fs.copyFileSync(pptxFile, path.join(runDir, 'deck.pptx'));
const record = {
  repo: 'marp-team/marp-cli', url: 'https://github.com/marp-team/marp-cli', category: 'Markdown 幻灯片',
  level: imagesOk ? 'L2' : 'L1', attempted_at: now(), attempts: attempts,
  input: 'unified Chinese Marp Markdown deck (5 slides: title/steps/compare/quote)',
  output: { images: shots, pptx: fs.existsSync(pptxFile) ? { file: 'docs/research/data/ppt/runs/marp-team__marp-cli/deck.pptx', bytes: fs.statSync(pptxFile).size } : null, genMs },
};
fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify(record, null, 2), 'utf8');
console.log('MARP_DONE', imagesOk ? 'L2' : 'L1', 'shots', shots.length, 'pptx', fs.existsSync(pptxFile), 'ms', genMs);
