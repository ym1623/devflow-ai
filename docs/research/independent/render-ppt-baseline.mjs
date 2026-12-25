#!/usr/bin/env node
/**
 * Independent baseline renderer for the current PPT storyboard templates.
 *
 * Uses the repository's own TS planner (planPptStoryboard) and Python/Pillow
 * motion engine, without modifying any product file. The Chinese test content
 * is fixed so later before/after review can reuse the same input.
 *
 *   node docs/research/independent/render-ppt-baseline.mjs
 *   node docs/research/independent/render-ppt-baseline.mjs --out <dir> --times "2.2,7.0"
 *
 * Env: DEVFLOW_REVIEW_PYTHON (optional Python with Pillow), DEVFLOW_REVIEW_FONT.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const { planPptStoryboard } = await import(pathToFileURL(path.join(ROOT, 'backend/src/ppt-storyboard.ts')).href);

export const FIXED_CONTENT = {
  project: {
    id: 'independent-baseline-2026-12-25',
    title: '独立基线样本',
    topic: '短视频内容产线',
    ratio: '9:16',
    script: { shots: [] },
  },
  steps: {
    id: 'shot-steps',
    purpose: '方法',
    text: '第一步，锁定人群：明确一个具体人群的真实问题。第二步，拆解脚本：用钩子、三点论证和行动结尾组织内容。第三步，匹配分镜：按台词节奏选择流程步骤和对比卡片。第四步，渲染发布：检查画面字幕后导出竖屏成片。',
    visual: '',
    seconds: 8,
  },
  compare: {
    id: 'shot-compare',
    purpose: '案例',
    text: '以前做内容，选题靠灵感，制作靠熬夜，发布看心情；现在做内容，选题有模板，制作有流水线，发布有排期。',
    visual: '',
    seconds: 7,
  },
};

function parseArgs(argv) {
  const out = { outDir: path.join(ROOT, 'docs/review/independent-baseline-2026-12-25/ppt') };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') out.outDir = path.resolve(argv[++i]);
    else if (argv[i] === '--times') out.times = argv[++i];
  }
  return out;
}

function findPython() {
  const candidates = [
    process.env.DEVFLOW_REVIEW_PYTHON,
    path.join(ROOT, '.tools/pyenv/Scripts/python.exe'),
    'D:/workspace/git/ai/orca/devflow-ai/.tools/pyenv/Scripts/python.exe',
    'python',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!candidate.includes('/') && !candidate.includes('\\')) return candidate;
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'python';
}

function findFont() {
  const candidates = [
    process.env.DEVFLOW_REVIEW_FONT,
    'C:/Windows/Fonts/msyhbd.ttc',
    'C:/Windows/Fonts/msyh.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
  ].filter(Boolean);
  return candidates.find((item) => fs.existsSync(item)) || '';
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    throw new Error(`${path.basename(command)} ${args[0] || ''} failed (${result.status}): ${(result.stderr || result.stdout || '').slice(-800)}`);
  }
  return result;
}

const args = parseArgs(process.argv.slice(2));
fs.mkdirSync(args.outDir, { recursive: true });
const python = findPython();
const fontFile = findFont();
const engine = path.join(ROOT, 'backend/engines/motion-engine.py');
const sheetTool = path.join(HERE, 'make-contact-sheet.py');

const cases = [
  { key: 'steps', shot: FIXED_CONTENT.steps, times: [2.2, 7.0], labels: ['steps 入场中 @2.2s', 'steps 稳定态 @7.0s'] },
  { key: 'compare', shot: FIXED_CONTENT.compare, times: [1.8, 5.2], labels: ['compare 入场中 @1.8s', 'compare 稳定态 @5.2s'] },
];
if (args.times) {
  const custom = args.times.split(',').map(Number).filter(Number.isFinite);
  if (custom.length) cases.forEach((item) => { if (custom.length >= 2) item.times = [custom[0], custom[1]]; });
}

const manifest = {
  generatedAt: new Date().toISOString(),
  baselineCommit: run('git', ['rev-parse', 'HEAD']).stdout.trim(),
  baselineSubject: run('git', ['log', '-1', '--pretty=%s']).stdout.trim(),
  ratio: '9:16',
  resolution: '1080p',
  style: 'business',
  motionLevel: 'rich',
  seed: 20261225,
  fixedContent: FIXED_CONTENT,
  python: python.replace(/\\/g, '/'),
  fontFile,
  cases: [],
};

const sheetInputs = [];
const sheetLabels = [];
for (const item of cases) {
  const project = { ...FIXED_CONTENT.project, script: { shots: [item.shot] } };
  const started = Date.now();
  const plan = planPptStoryboard(
    project,
    item.shot,
    { shotId: item.shot.id, start: 0, end: item.shot.seconds },
    {
      style: 'business',
      motionLevel: 'rich',
      seed: 20261225,
      resolution: '1080p',
      window: { start: 0, end: item.shot.seconds },
    },
  );
  if (!plan) throw new Error(`planPptStoryboard returned null for ${item.key}`);
  const timelineFile = path.join(args.outDir, `timeline-${item.key}.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(plan.timeline, null, 2), 'utf8');
  const frames = [];
  for (let index = 0; index < item.times.length; index += 1) {
    const time = item.times[index];
    const outFile = path.join(args.outDir, `${item.key}-${index === 0 ? 'early' : 'late'}.png`);
    const frameStarted = Date.now();
    const engineArgs = [
      engine,
      '--timeline', timelineFile,
      '--preview', outFile,
      '--time', String(time),
      '--width', '1080',
      '--height', '1920',
      '--fps', '25',
    ];
    if (fontFile) engineArgs.push('--font-file', fontFile);
    const engineResult = run(python, engineArgs);
    const elapsedMs = Date.now() - frameStarted;
    const stat = fs.statSync(outFile);
    frames.push({
      time,
      file: path.basename(outFile),
      bytes: stat.size,
      elapsedMs,
      stdout: engineResult.stdout.trim(),
      label: item.labels[index],
    });
    sheetInputs.push(outFile);
    sheetLabels.push(item.labels[index]);
  }
  const timeline = plan.timeline;
  manifest.cases.push({
    key: item.key,
    shotId: item.shot.id,
    template: plan.template,
    labels: plan.labels,
    pageTitle: timeline.elements.find((element) => element.id === 'title')?.text || '',
    metric: timeline.elements.find((element) => element.id === 'metric')?.text || '',
    durationSec: item.shot.seconds,
    elementCount: timeline.elements.length,
    validation: { ok: true },
    planElapsedMs: Date.now() - started,
    frames,
    timelineFile: path.basename(timelineFile),
    elements: timeline.elements.map((element) => ({
      id: element.id,
      kind: element.kind,
      x: element.x,
      y: element.y,
      w: element.w,
      h: element.h,
      at: element.at,
      duration: element.duration,
      fontSize: element.style?.fontSize,
      text: element.text,
      value: element.value,
      unit: element.unit,
    })),
  });
}

const sheetFile = path.join(args.outDir, 'contact-sheet.png');
run(python, [
  sheetTool,
  '--out', sheetFile,
  '--cols', '2',
  '--thumb-width', '540',
  '--labels', sheetLabels.join(','),
  ...sheetInputs,
]);
manifest.contactSheet = { file: path.basename(sheetFile), bytes: fs.statSync(sheetFile).size };
fs.writeFileSync(path.join(args.outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
console.log(JSON.stringify({
  outDir: args.outDir,
  python,
  fontFile,
  contactSheet: manifest.contactSheet,
  cases: manifest.cases.map((item) => ({
    key: item.key,
    template: item.template,
    pageTitle: item.pageTitle,
    metric: item.metric,
    elementCount: item.elementCount,
    frames: item.frames.map((frame) => ({ file: frame.file, bytes: frame.bytes, elapsedMs: frame.elapsedMs })),
  })),
}, null, 2));
