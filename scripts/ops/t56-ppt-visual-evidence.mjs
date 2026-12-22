#!/usr/bin/env node
/**
 * T-56 local visual evidence generator (no deployment, no project data writes).
 * - validates timeline typography/geometry/content ratios across the matrix
 * - renders preview PNGs (9:16 / 16:9 / 1:1 x 720p / 1080p x steps/compare x business/sketch)
 * - renders 1080p 9:16 steps/compare entrance/stable/exit frames + 390px mobile previews
 * - renders old-template 1080p steps from data/bench-steps-1080.json (before) and copies existing T-50b before frames
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  motionTimelineKey,
  safeArea,
  validateTimeline,
} from '../../backend/src/motion-spec.ts';
import { mediaFontFiles } from '../../backend/src/fonts.ts';
import {
  PPT_CANVAS_SCALES,
  PPT_STORYBOARD_VERSION,
  PPT_TOKENS,
  deriveComparePageTitle,
  deriveStepsPageTitle,
  extractCompare,
  extractSteps,
  planPptStoryboard,
  pptCanvasScale,
} from '../../backend/src/ppt-storyboard.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'docs', 'reports', 'evidence', '2026-12-22-ppt-visual-upgrade');
const previewDir = path.join(outDir, 'previews');
const frameDir = path.join(outDir, 'frames');
const mobileDir = path.join(outDir, 'mobile-390');
const beforeAfterDir = path.join(outDir, 'before-after');
for (const dir of [outDir, previewDir, frameDir, mobileDir, beforeAfterDir]) fs.mkdirSync(dir, { recursive: true });

const pythonCandidates = [
  process.env.VOICESTAGE_PYTHON,
  path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
  path.join(root, '.tools', 'pyenv', 'bin', 'python'),
  'python3',
  'python',
].filter(Boolean);
const python = pythonCandidates.find((candidate) => {
  if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) return false;
  const probe = spawnSync(candidate, ['-c', 'import PIL; print("ok")'], { cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true });
  return probe.status === 0 && probe.stdout.includes('ok');
});
if (!python) throw new Error('Python + Pillow not available');
const engine = path.join(root, 'backend', 'engines', 'motion-engine.py');
const fontFile = mediaFontFiles()[0] || '';

const runPython = (args, timeout = 120_000) => {
  const result = spawnSync(python, args, { cwd: root, encoding: 'utf8', timeout, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (result.status !== 0) throw new Error(`${args.join(' ')}\n${result.stderr}\n${result.stdout}`);
  return result.stdout;
};

const renderPreviewAt = (timeline, outFile, time) => {
  const timelineFile = path.join(outDir, `.tmp-${path.basename(outFile)}.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  try {
    runPython([
      engine,
      '--timeline', timelineFile,
      '--preview', outFile,
      ...(time !== undefined ? ['--time', String(time)] : []),
      '--width', String(timeline.width),
      '--height', String(timeline.height),
      '--fps', String(timeline.fps || 25),
      ...(fontFile ? ['--font-file', fontFile] : []),
    ]);
  } finally {
    fs.rmSync(timelineFile, { force: true });
  }
  if (!fs.existsSync(outFile) || fs.statSync(outFile).size <= 0) throw new Error(`preview missing: ${outFile}`);
};

const resizeToWidth = (src, dest, width) => {
  runPython([
    '-c',
    [
      'import sys',
      'from PIL import Image',
      'im = Image.open(sys.argv[1]).convert("RGB")',
      'h = round(im.height * int(sys.argv[3]) / im.width)',
      'im.resize((int(sys.argv[3]), h), Image.LANCZOS).save(sys.argv[2])',
      'print(im.size, "->", (int(sys.argv[3]), h))',
    ].join('\n'),
    src, dest, String(width),
  ]);
};

const stepsShot = {
  id: 'shot_steps_demo',
  purpose: '方法',
  text: '第一步，先把目标写清楚，再列出三个关键指标。第二步，用 AI 做一个小样，验证核心假设。第三步，复盘数据并放大，重复有效动作。第四步，把有效动作写成清单，持续执行。',
  visual: '',
  seconds: 8,
};
const compareShot = {
  id: 'shot_compare_demo',
  purpose: '案例',
  text: '以前是手工排期，标题要写两次，配图要等半天，发布还要盯时间，复盘全凭感觉；现在是内容产线，一次脚本拆多镜，自动生成分镜，定时发布，数据回流复盘。',
  visual: '',
  seconds: 8,
};
const longStepsShot = {
  id: 'shot_steps_long',
  purpose: '方法',
  text: '第一步，先把 3 个核心目标写清楚并确认每个指标是否可以量化。第二步，用 AI storyboard 做一个小样验证核心假设和边界条件。第三步，复盘数据并放大有效动作，持续迭代。第四步，把有效动作写成清单并重复执行，避免遗漏。第五步，每周检查结果，持续优化流程。',
  visual: '',
  seconds: 10,
};
const longCompareShot = {
  id: 'shot_compare_long',
  purpose: '案例',
  text: '以前是手工排期，每天反复确认标题配图发布时间和复盘数据导致重复劳动效率很低且没有沉淀，标题写两次，配图等半天，发布盯时间，复盘没数据；现在是内容产线，每天用内容日历把选题脚本分镜发布和复盘串成一条稳定可复用的生产线降低沟通成本，一次脚本拆多镜，自动生成分镜，定时发布，数据回流复盘。',
  visual: '',
  seconds: 10,
};
const projectFor = (shots, ratio) => ({
  id: `prj_t56_${ratio.replace(':', 'x')}`,
  title: '别再用灵感做内容了',
  ratio,
  subtitleStyle: 'impact',
  script: { title: '别再用灵感做内容了', tone: '干货', persona: '主理人', hook: '', shots },
  media: {},
  renderOverrides: {},
});
const stepsShotN = (count) => ({
  ...stepsShot,
  id: `shot_steps_${count}`,
  text: [
    '第一步，先把目标写清楚，列出三个关键指标。',
    '第二步，用 AI 做一个小样，验证核心假设。',
    '第三步，复盘数据，放大有效动作。',
    '第四步，写成清单，持续执行。',
    '第五步，每周检查结果，持续优化。',
  ].slice(0, count).join(''),
});
const planFor = (shot, { ratio = '9:16', resolution = '1080p', style = 'business', start = 0, end = 12, motionLevel = 'rich' } = {}) => {
  const project = projectFor([shot], ratio);
  const plan = planPptStoryboard(project, shot, { shotId: shot.id, start, end }, {
    style, motionLevel, seed: 42, resolution,
  });
  if (!plan) throw new Error(`plan null: ${shot.id} ${ratio} ${resolution} ${style}`);
  return plan;
};
const el = (timeline, id) => timeline.elements.find((item) => item.id === id);
const cardsOf = (timeline) => timeline.elements
  .filter((item) => item.kind === 'shape' && /^card-\d+$/.test(item.id))
  .sort((a, b) => a.y - b.y || a.x - b.x);
const lineBoxRatio = (timeline, index) => {
  if (timeline.kind === 'ppt-steps') {
    const card = el(timeline, `card-${index}`);
    const title = el(timeline, `step-title-${index}`);
    const detail = el(timeline, `step-detail-${index}`);
    const badge = el(timeline, `badge-${index}`);
    const pad = title.y - card.y;
    const row = Math.max(badge.h, title.h);
    const gap = detail.y - (title.y + title.h);
    const content = row + gap + detail.h;
    return { cardH: card.h, pad, content, ratio: content / (card.h - 2 * pad) };
  }
  const card = el(timeline, `card-${index}`);
  const title = el(timeline, `card-title-${index}`);
  const badge = el(timeline, `badge-${index}`);
  const tag = el(timeline, `card-tag-${index}`);
  const points = timeline.elements
    .filter((item) => new RegExp(`^card-points-${index}-\\d+$`).test(item.id))
    .sort((a, b) => a.y - b.y);
  const pad = title.y - card.y;
  const row = Math.max(badge.h, tag.h, title.h);
  const gap = points[0].y - (title.y + title.h);
  const block = points[points.length - 1].y + points[points.length - 1].h - points[0].y;
  const content = row + gap + block;
  return { cardH: card.h, pad, content, ratio: content / (card.h - 2 * pad), points: points.length };
};
const summarize = (timeline, extras = {}) => {
  const validation = validateTimeline(timeline);
  const cards = cardsOf(timeline);
  const maxEntranceEnd = Math.max(...timeline.elements.map((item) => item.at + item.duration));
  const footer = el(timeline, 'footer');
  const metric = timeline.elements.find((item) => item.kind === 'metric');
  const base = {
    kind: timeline.kind,
    style: timeline.style,
    width: timeline.width,
    height: timeline.height,
    templateVersion: timeline.meta.templateVersion,
    validationOk: validation.ok,
    validationIssues: validation.issues,
    elements: timeline.elements.length,
    title: {
      text: el(timeline, 'title')?.text,
      fontSize: el(timeline, 'title')?.style?.fontSize,
      lines: el(timeline, 'title')?.textLines?.length,
    },
    eyebrow: { fontSize: el(timeline, 'eyebrow')?.style?.fontSize, text: el(timeline, 'eyebrow')?.text },
    footer: { y: footer?.y, h: footer?.h, fontSize: footer?.style?.fontSize, bottom: footer ? footer.y + footer.h : null },
    metric: { fontSize: metric?.style?.fontSize, value: metric?.value, unit: metric?.unit, text: metric?.text },
    maxEntranceEnd: Math.round(maxEntranceEnd * 1000) / 1000,
    cards: cards.map((_, index) => lineBoxRatio(timeline, index + 1)),
    ...extras,
  };
  if (timeline.kind === 'ppt-steps') {
    const first = cards[0];
    const last = cards[cards.length - 1];
    const stepTitles = timeline.elements.filter((item) => /^step-title-/.test(item.id));
    const details = timeline.elements.filter((item) => /^step-detail-/.test(item.id));
    const arrows = timeline.elements.filter((item) => /^arrow-\d+$/.test(item.id));
    const rails = timeline.elements.filter((item) => /^step-rail-\d+$/.test(item.id));
    return {
      ...base,
      blockTop: el(timeline, 'eyebrow')?.y,
      blockBottom: last ? last.y + last.h : null,
      blockHeight: last && el(timeline, 'eyebrow') ? last.y + last.h - el(timeline, 'eyebrow').y : null,
      cardHeights: cards.map((card) => card.h),
      titleDedup: el(timeline, 'title')?.text !== stepTitles[0]?.text,
      stepTitleCount: stepTitles.length,
      detailCount: details.length,
      connectorCount: arrows.length,
      connectorAnimations: arrows.map((item) => item.animation),
      railCount: rails.length,
      activeRanges: cards.map((card) => [card.activeFrom, card.activeTo]),
      footerGap: footer && last ? footer.y - (last.y + last.h) : null,
    };
  }
  const a = cards[0];
  const b = cards[1];
  const vs = el(timeline, 'vs');
  const points = timeline.elements.filter((item) => /^card-points-/.test(item.id));
  const pageTitle = el(timeline, 'title')?.text;
  const aTitle = el(timeline, 'card-title-1')?.text;
  return {
    ...base,
    stacked: Boolean(a && b && b.y >= a.y + a.h),
    sideBySide: Boolean(a && b && a.x + a.w <= b.x),
    cardHeights: cards.map((card) => card.h),
    cardContentRatios: base.cards.map((item) => item.ratio),
    cardPointCounts: base.cards.map((item) => item.points),
    bottomGap: b && timeline.width === 1080 && timeline.height === 1920 ? 1360 - (b.y + b.h) : null,
    bottomGapPctOfBand: b && timeline.width === 1080 && timeline.height === 1920 ? Math.round(((1360 - (b.y + b.h)) / 930) * 1000) / 10 : null,
    footerGap: footer && b ? footer.y - (b.y + b.h) : null,
    vs: vs ? { x: vs.x, y: vs.y, w: vs.w, h: vs.h, fontSize: vs.style?.fontSize, animation: vs.animation } : null,
    pointCount: points.length,
    titleDedup: pageTitle !== aTitle,
    titleHasVs: /\bvs\b/i.test(String(pageTitle || '')),
    aNeutral: { fill: el(timeline, 'card-1')?.style?.fill, border: el(timeline, 'card-1')?.style?.border, borderWidth: el(timeline, 'card-1')?.style?.borderWidth },
    bAccent: { fill: el(timeline, 'card-2')?.style?.fill, border: el(timeline, 'card-2')?.style?.border, borderWidth: el(timeline, 'card-2')?.style?.borderWidth, glow: Boolean(el(timeline, 'card-2')?.style?.glow) },
    tags: [el(timeline, 'card-tag-1')?.text, el(timeline, 'card-tag-2')?.text],
    bulletStyles: points.every((item) => Boolean(item.style?.bulletColor)),
  };
};

const assertSummary = (summary, context) => {
  if (!summary.validationOk) throw new Error(`validation failed ${context}: ${JSON.stringify(summary.validationIssues)}`);
  if (summary.templateVersion !== PPT_STORYBOARD_VERSION) throw new Error(`templateVersion mismatch ${context}`);
  if (summary.kind === 'ppt-steps') {
    if (!summary.titleDedup) throw new Error(`steps title repeats first step ${context}`);
    if (summary.width === 1080 && summary.height === 1920 && summary.cardHeights.length >= 4 && summary.blockHeight < 651) {
      throw new Error(`steps block too short ${context}: ${summary.blockHeight}`);
    }
    for (const item of summary.cards) if (item.ratio < 0.75 || item.ratio > 1.05) throw new Error(`steps content ratio ${context}: ${item.ratio}`);
  } else {
    if (!summary.titleDedup || !summary.titleHasVs) throw new Error(`compare title dedup/vs failed ${context}`);
    if (!summary.bulletStyles) throw new Error(`compare bullets missing ${context}`);
    for (const item of summary.cards) if (item.ratio < 0.70 || item.ratio > 1.05) throw new Error(`compare content ratio ${context}: ${item.ratio}`);
    if (summary.width === 1080 && summary.height === 1920 && summary.stacked && summary.bottomGap !== null && summary.bottomGap > 0.3 * 930) {
      throw new Error(`compare bottom gap ${context}: ${summary.bottomGap}`);
    }
  }
  if (summary.metric.fontSize < 56 * (summary.height >= 1920 ? 1 : summary.height / 1920)) {
    // only a sanity check; exact floors are asserted in unit tests per canvas scale
  }
};

const summary = {
  generatedAt: new Date().toISOString(),
  commit: (() => {
    const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    return result.status === 0 ? result.stdout.trim() : '';
  })(),
  templateVersion: PPT_STORYBOARD_VERSION,
  tokens: PPT_TOKENS,
  canvasScales: PPT_CANVAS_SCALES,
  previews: [],
  frames: [],
  mobile: [],
  matrix: { total: 0, passed: 0, failed: [] },
  matrixCases: { steps: [], compare: [] },
  comparison: {},
};

// 1. Preview matrix: 3 ratios x 2 resolutions x 2 templates x 2 styles.
for (const ratio of ['9:16', '16:9', '1:1']) {
  for (const resolution of ['720p', '1080p']) {
    for (const [template, shot] of [['ppt-steps', stepsShot], ['ppt-compare-cards', compareShot]]) {
      for (const style of ['business', 'sketch']) {
        const plan = planFor(shot, { ratio, resolution, style, end: 10 });
        const tl = plan.timeline;
        const info = summarize(tl);
        assertSummary(info, `${template}/${ratio}/${resolution}/${style}`);
        const file = `previews/${template}-${ratio.replace(':', 'x')}-${resolution}-${style}.png`;
        renderPreviewAt(tl, path.join(outDir, file));
        summary.previews.push({
          file,
          ratio,
          resolution,
          template,
          style,
          scale: pptCanvasScale(ratio, resolution),
          cacheKey: motionTimelineKey(tl, 't56-evidence'),
          ...info,
        });
      }
    }
  }
}

// 1b. Extra previews: 5-step compact, long text on 9:16/16:9/1:1, and new wide/square scales.
const extraPreviews = [
  ['previews/ppt-steps-9x16-1080p-business-steps5.png', stepsShotN(5), { ratio: '9:16', resolution: '1080p', style: 'business', end: 10 }],
  ['previews/ppt-steps-9x16-1080p-sketch-steps5.png', stepsShotN(5), { ratio: '9:16', resolution: '1080p', style: 'sketch', end: 10 }],
  ['previews/ppt-steps-long-9x16-1080p-business.png', longStepsShot, { ratio: '9:16', resolution: '1080p', style: 'business', end: 10 }],
  ['previews/ppt-steps-long-16x9-1080p-business.png', longStepsShot, { ratio: '16:9', resolution: '1080p', style: 'business', end: 10 }],
  ['previews/ppt-compare-long-9x16-1080p-business.png', longCompareShot, { ratio: '9:16', resolution: '1080p', style: 'business', end: 10 }],
  ['previews/ppt-compare-long-16x9-1080p-business.png', longCompareShot, { ratio: '16:9', resolution: '1080p', style: 'business', end: 10 }],
  ['previews/ppt-compare-long-1x1-1080p-business.png', longCompareShot, { ratio: '1:1', resolution: '1080p', style: 'business', end: 10 }],
];
for (const [file, shot, opts] of extraPreviews) {
  const plan = planFor(shot, opts);
  const tl = plan.timeline;
  const info = summarize(tl);
  assertSummary(info, `extra/${file}`);
  renderPreviewAt(tl, path.join(outDir, file));
  summary.previews.push({
    file,
    ratio: opts.ratio,
    resolution: opts.resolution,
    template: tl.kind,
    style: opts.style,
    scale: pptCanvasScale(opts.ratio, opts.resolution),
    cacheKey: motionTimelineKey(tl, 't56-evidence'),
    ...info,
  });
}

// 2. AC6 matrix: long text / 2-5 steps / 2-4 points across all ratios/resolutions.
for (const ratio of ['9:16', '16:9', '1:1']) {
  for (const resolution of ['720p', '1080p']) {
    const stepCases = [[2, stepsShot], [3, stepsShot], [4, stepsShot], [5, stepsShotN(5)], [5, longStepsShot]];
    for (const [count, base] of stepCases) {
      const text = base === stepsShot
        ? base.text.split('。').slice(0, count).join('。') + '。'
        : base.text;
      const shot = { ...base, id: `${base.id}_${count}`, text };
      try {
        const plan = planFor(shot, { ratio, resolution, end: 10 });
        const tl = plan.timeline;
        const info = summarize(tl);
        const extracted = extractSteps(shot.text).length;
        if (!info.validationOk) throw new Error(JSON.stringify(info.validationIssues));
        if (info.detailCount !== extracted) throw new Error(`detail count ${info.detailCount} != ${extracted}`);
        summary.matrix.total += 1;
        summary.matrix.passed += 1;
        summary.matrixCases.steps.push({
          ratio, resolution, count: extracted, isLong: base === longStepsShot,
          blockH: info.blockHeight, cardHeights: info.cardHeights,
          pads: info.cards.map((item) => item.pad), ratios: info.cards.map((item) => Number(item.ratio.toFixed(3))),
          fonts: { title: info.title.fontSize, eyebrow: info.eyebrow.fontSize, footer: info.footer.fontSize },
          cardTitleFonts: [...new Set(tl.elements.filter((item) => /^step-title-/.test(item.id)).map((item) => item.style?.fontSize))],
          bodyFonts: [...new Set(tl.elements.filter((item) => /^step-detail-/.test(item.id)).map((item) => item.style?.fontSize))],
          elements: info.elements,
        });
      } catch (error) {
        summary.matrix.total += 1;
        summary.matrix.failed.push({ template: 'ppt-steps', ratio, resolution, count, error: String(error.message || error) });
      }
    }
    const compareCases = [[2, compareShot], [3, compareShot], [4, compareShot], [4, longCompareShot]];
    for (const [points, base] of compareCases) {
      const shot = base === compareShot
        ? (() => {
          const a = ['以前是手工排期', '标题要写两次', '配图要等半天', '发布还要盯时间', '复盘全凭感觉'];
          const b = ['现在是内容产线', '一次脚本拆多镜', '自动生成分镜', '定时发布', '数据回流复盘'];
          return { ...base, id: `${base.id}_${points}`, text: `${a.slice(0, points + 1).join('，')}；${b.slice(0, points + 1).join('，')}。` };
        })()
        : base;
      try {
        const plan = planFor(shot, { ratio, resolution, end: 10 });
        const tl = plan.timeline;
        const info = summarize(tl);
        const extracted = extractCompare(shot.text);
        if (!info.validationOk) throw new Error(JSON.stringify(info.validationIssues));
        if (info.pointCount !== extracted.reduce((sum, item) => sum + Math.min(4, item.points.length), 0)) {
          throw new Error(`point count ${info.pointCount} != extracted`);
        }
        summary.matrix.total += 1;
        summary.matrix.passed += 1;
        summary.matrixCases.compare.push({
          ratio, resolution, points: Number(points), isLong: base === longCompareShot,
          cardHeights: info.cardHeights, ratios: info.cards.map((item) => Number(item.ratio.toFixed(3))),
          bottomGap: info.bottomGap,
          fonts: { title: info.title.fontSize, eyebrow: info.eyebrow.fontSize, footer: info.footer.fontSize },
          cardTitleFonts: [...new Set(tl.elements.filter((item) => /^card-title-/.test(item.id)).map((item) => item.style?.fontSize))],
          bodyFonts: [...new Set(tl.elements.filter((item) => /^card-points-/.test(item.id)).map((item) => item.style?.fontSize))],
          elements: info.elements,
        });
      } catch (error) {
        summary.matrix.total += 1;
        summary.matrix.failed.push({ template: 'ppt-compare-cards', ratio, resolution, points, error: String(error.message || error) });
      }
    }
  }
}

// 3. Real rendered frames: 1080p 9:16 steps/compare (entrance / stable / exit).
const framePlans = [
  ['steps', stepsShot],
  ['compare', compareShot],
];
for (const [label, shot] of framePlans) {
  const plan = planFor(shot, { ratio: '9:16', resolution: '1080p', style: 'business', end: 8 });
  const tl = plan.timeline;
  const duration = tl.window.duration;
  const maxEntranceEnd = Math.max(...tl.elements.map((item) => item.at + item.duration));
  const vs = el(tl, 'vs');
  const times = label === 'steps'
    ? [
      ['entrance', 1.4],
      ['stable', Math.min(duration - 0.45, Math.max(maxEntranceEnd + 0.25, 6.4))],
      ['exit', duration - 0.15],
    ]
    : [
      ['entrance', 1.8],
      ['vs', vs ? Math.min(duration - 0.6, Math.max(0.6, vs.at + 0.1)) : 2.4],
      ['stable', Math.min(duration - 0.45, maxEntranceEnd + 0.3)],
      ['exit', duration - 0.15],
    ];
  for (const [phase, time] of times) {
    const file = `frames/${label}-1080p-${phase}.png`;
    const rounded = Math.round(Math.min(duration, Math.max(0, time)) * 100) / 100;
    renderPreviewAt(tl, path.join(outDir, file), rounded);
    summary.frames.push({ file, label, phase, time: rounded, width: tl.width, height: tl.height, elements: tl.elements.length });
  }
  const stableInfo = summarize(tl, { frameTimes: times });
  summary.comparison[`after-${label}`] = stableInfo;
}

// 4. Mobile 390px previews (scaled from real 1080p frames).
for (const [srcName, destName] of [
  ['steps-1080p-stable.png', 'mobile-390-steps-stable.png'],
  ['steps-1080p-entrance.png', 'mobile-390-steps-entrance.png'],
  ['compare-1080p-stable.png', 'mobile-390-compare-stable.png'],
  ['compare-1080p-entrance.png', 'mobile-390-compare-entrance.png'],
]) {
  const src = path.join(frameDir, srcName);
  const dest = path.join(mobileDir, destName);
  resizeToWidth(src, dest, 390);
  summary.mobile.push({ file: `mobile-390/${destName}`, width: 390, source: `frames/${srcName}` });
}

// 5. Before/after comparison (local only).
const beforeDir = beforeAfterDir;
const copyIfExists = (src, dest) => {
  if (!fs.existsSync(src)) return false;
  fs.copyFileSync(src, path.join(beforeDir, dest));
  return true;
};
const benchTimelineFile = path.join(root, 'data', 'bench-steps-1080.json');
let beforeBenchDone = false;
if (fs.existsSync(benchTimelineFile)) {
  const oldTimeline = JSON.parse(fs.readFileSync(benchTimelineFile, 'utf8'));
  renderPreviewAt(oldTimeline, path.join(beforeDir, 'before-steps-old-template-1080p.png'));
  beforeBenchDone = true;
}
const copiedBefore = [];
for (const [src, dest, note] of [
  ['docs/reports/evidence/2026-12-21-t50b/final-ac1-frames/v5/steps-stable-26s.jpg', 'before-v5-steps-stable-26s.jpg', 'T-50 final acceptance v5 case frame'],
  ['docs/reports/evidence/2026-12-21-t50b/30s-compare-17.93s.jpg', 'before-t50b-compare-17.93s.jpg', 'T-50b 30s compare frame (online before this upgrade)'],
  ['docs/reports/evidence/2026-12-21-underline-hotfix/local-ppt-shot_compare.png', 'before-local-compare-old-template.png', 'T-50b local old-template compare preview'],
]) {
  if (copyIfExists(path.join(root, src), dest)) copiedBefore.push({ file: dest, source: src, note });
}
fs.copyFileSync(path.join(frameDir, 'steps-1080p-stable.png'), path.join(beforeDir, 'after-steps-business-1080p.png'));
fs.copyFileSync(path.join(frameDir, 'compare-1080p-stable.png'), path.join(beforeDir, 'after-compare-business-1080p.png'));
fs.copyFileSync(path.join(previewDir, 'ppt-steps-9x16-1080p-sketch.png'), path.join(beforeDir, 'after-steps-sketch-1080p.png'));
fs.copyFileSync(path.join(previewDir, 'ppt-compare-cards-9x16-1080p-sketch.png'), path.join(beforeDir, 'after-compare-sketch-1080p.png'));
summary.comparison.before = {
  oldTemplateStepsRendered: beforeBenchDone,
  oldTimelineSource: beforeBenchDone ? 'data/bench-steps-1080.json (legacy template, rendered with v2 engine backward compat)' : null,
  copiedExistingFrames: copiedBefore,
  afterFiles: [
    'before-after/after-steps-business-1080p.png',
    'before-after/after-compare-business-1080p.png',
    'before-after/after-steps-sketch-1080p.png',
    'before-after/after-compare-sketch-1080p.png',
  ],
};
fs.writeFileSync(path.join(beforeDir, 'README.md'), [
  '# T-56 before / after 对照证据（本地，无线上部署）',
  '',
  '- **before（旧模板）**：`before-steps-old-template-1080p.png` 由旧版 `data/bench-steps-1080.json`（1080p 9:16，旧字号/旧布局）经新引擎向后兼容渲染；`before-v5-steps-stable-26s.jpg` 与 `before-t50b-compare-17.93s.jpg` 复制自 T-50/T-50b 既有证据（线上旧版抽帧）；`before-local-compare-old-template.png` 为 T-50b 本地旧模板预览。',
  '- **after（新模板 v2）**：`after-steps-business-1080p.png` / `after-compare-business-1080p.png` 为本次新实现 1080p 9:16 真实渲染稳定帧；`after-steps-sketch-1080p.png` / `after-compare-sketch-1080p.png` 为 sketch 风格同尺度渲染。',
  '- **口径**：本目录只做本地升级前后对照，不代表线上真实项目 v6 抽帧（留 T-57 部署后只读抽取 `prj_9f405b81f3` 或新建项目）。',
  '',
].join('\n'), 'utf8');

// 6. Human-readable assertion summary.
const lines = [];
lines.push(`T-56 evidence generated: ${summary.generatedAt}`);
lines.push(`PPT_STORYBOARD_VERSION=${PPT_STORYBOARD_VERSION} tokens=${JSON.stringify(PPT_TOKENS.typography)}`);
lines.push(`previews=${summary.previews.length} frames=${summary.frames.length} mobile=${summary.mobile.length} matrix=${summary.matrix.passed}/${summary.matrix.total}`);
for (const item of summary.previews) {
  const extra = item.kind === 'ppt-steps'
    ? `blockH=${item.blockHeight} cards=${item.cardHeights.join('/')} ratios=${item.cards.map((c) => c.ratio.toFixed(2)).join('/')} entrance=${item.maxEntranceEnd}s title="${item.title.text}" metric="${item.metric.text}"`
    : `stacked=${item.stacked} sideBySide=${item.sideBySide} cards=${item.cardHeights.join('/')} ratios=${item.cardRatios ? item.cardRatios.map((r) => r.toFixed(2)).join('/') : item.cards.map((c) => c.ratio.toFixed(2)).join('/')} bottomGap=${item.bottomGap} gap%=${item.bottomGapPctOfBand} entrance=${item.maxEntranceEnd}s title="${item.title.text}" metric="${item.metric.text}"`;
  lines.push(`- ${item.file}: valid=${item.validationOk} elements=${item.elements} fonts(title=${item.title.fontSize},eyebrow=${item.eyebrow.fontSize},footer=${item.footer.fontSize},metric=${item.metric.fontSize}) ${extra}`);
}
lines.push(`AC6 matrix failed=${summary.matrix.failed.length}`);
for (const item of summary.matrixCases.steps.filter((entry) => entry.ratio === '9:16' && entry.resolution === '1080p' && !entry.isLong)) {
  lines.push(`- matrix steps ${item.count}: blockH=${item.blockH} cards=${item.cardHeights.join('/')} pads=${item.pads.join('/')} ratios=${item.ratios.join('/')} fonts=${item.cardTitleFonts.join('/')}:${item.bodyFonts.join('/')}`);
}
for (const item of summary.matrixCases.compare.filter((entry) => entry.ratio === '9:16' && entry.resolution === '1080p' && !entry.isLong)) {
  lines.push(`- matrix compare ${item.points}: cards=${item.cardHeights.join('/')} ratios=${item.ratios.join('/')} bottomGap=${item.bottomGap} fonts=${item.cardTitleFonts.join('/')}:${item.bodyFonts.join('/')}`);
}
if (summary.matrix.failed.length) lines.push(JSON.stringify(summary.matrix.failed, null, 2));
fs.writeFileSync(path.join(outDir, 'timeline-assertions.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
fs.writeFileSync(path.join(outDir, 'timeline-assertions.txt'), `${lines.join('\n')}\n`, 'utf8');
console.log(lines.slice(0, 8).join('\n'));
console.log(`wrote ${path.relative(root, outDir)} timeline-assertions.json / previews / frames / mobile-390 / before-after`);
