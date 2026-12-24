/**
 * T-56 technical review rework (R-01..R-12): executable red tests written
 * before the fixes per docs/16 @ 6990c4b.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { measureTextWidth, safeArea, validateTimeline } from '../../backend/src/motion-spec.ts';
import * as ppt from '../../backend/src/ppt-storyboard.ts';
import { motionRenderConcurrency } from '../../backend/src/storyboard-motion.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = path.join(root, 'backend', 'engines', 'motion-engine.py');
const tmpRoots = [];
const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
};
after(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
const pythonCandidates = () => [
  process.env.VOICESTAGE_PYTHON,
  path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
  path.join(root, '.tools', 'pyenv', 'bin', 'python'),
  'python3',
  'python',
].filter(Boolean);
const findPython = () => {
  for (const candidate of [...new Set(pythonCandidates())]) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL; print("ok")'], { cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};
const python = findPython();
const skipEngine = python ? false : 'requires Python with Pillow';
const fontFile = () => [
  'C:/Windows/Fonts/msyhbd.ttc',
  'C:/Windows/Fonts/msyh.ttc',
  'C:/Windows/Fonts/simhei.ttf',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
].find((item) => fs.existsSync(item)) || '';

const stepsShot = (count = 4, overrides = {}) => {
  const lines = [
    '第一步，先把目标写清楚，列出三个关键指标。',
    '第二步，用 AI 做小样，验证核心假设。',
    '第三步，复盘数据，放大有效动作。',
    '第四步，写成清单，持续执行。',
    '第五步，每周检查结果，持续优化。',
  ];
  return { id: `steps_${count}`, purpose: '方法', text: lines.slice(0, count).join(''), visual: '', seconds: 8, ...overrides };
};
const compareShot = (points = 4, overrides = {}) => {
  const a = ['以前是手工排期', '标题写两次', '配图等半天', '发布盯时间', '复盘没数据'];
  const b = ['现在是内容产线', '一次脚本拆多镜', '自动生成分镜', '定时发布', '数据回流复盘'];
  return {
    id: `compare_${points}`,
    purpose: '案例',
    text: `${a.slice(0, points + 1).join('，')}；${b.slice(0, points + 1).join('，')}。`,
    visual: '',
    seconds: 8,
    ...overrides,
  };
};
const longCompareShot = () => ({
  id: 'compare_long_points',
  purpose: '案例',
  text: '以前是手工排期，每天反复确认标题配图发布时间和复盘数据导致重复劳动效率很低且没有沉淀，标题写两次，配图等半天，发布盯时间，复盘没数据；现在是内容产线，每天用内容日历把选题脚本分镜发布和复盘串成一条稳定可复用的生产线降低沟通成本，一次脚本拆多镜，自动生成分镜，定时发布，数据回流复盘。',
  visual: '',
  seconds: 10,
});
const projectFor = (shots, ratio = '9:16') => ({
  id: 'prj_review', title: '别再用灵感做内容了', ratio, subtitleStyle: 'impact',
  script: { title: '别再用灵感做内容了', tone: '干货', persona: '主理人', hook: '', shots },
  media: {}, renderOverrides: {},
});
const planOf = (shot, { ratio = '9:16', resolution = '1080p', style = 'business', motionLevel = 'rich', end = 12 } = {}) => {
  const project = projectFor([shot], ratio);
  return ppt.planPptStoryboard(project, shot, { shotId: shot.id, start: 0, end }, { style, motionLevel, seed: 42, resolution });
};
const el = (tl, id) => tl.elements.find((item) => item.id === id);
const cardsOf = (tl) => tl.elements
  .filter((item) => item.kind === 'shape' && /^card-\d+$/.test(item.id))
  .sort((a, b) => a.y - b.y || a.x - b.x);

const runPreview = (timeline, outFile, font = fontFile(), time) => {
  const timelineFile = `${outFile}.timeline.json`;
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  const res = spawnSync(python, [
    engine, '--timeline', timelineFile, '--preview', outFile,
    ...(time !== undefined ? ['--time', String(time)] : []),
    '--width', String(timeline.width), '--height', String(timeline.height),
    '--fps', String(timeline.fps || 25),
    ...(font ? ['--font-file', font] : []),
  ], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.ok(fs.existsSync(outFile));
};
const inspect = (code, args) => {
  const res = spawnSync(python, ['-c', code, ...args], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  return JSON.parse(res.stdout.trim());
};

test('R-01 validateTimeline rejects bullet text wider than w - bulletInset - guard, layout wraps with bulletInset', () => {
  const line = '一二三四五六七八九十一二三四';
  const fontSize = 20;
  assert.ok(measureTextWidth(line, fontSize) <= 300 - 6, 'old width limit alone would pass');
  const base = {
    id: 'bullet-line', kind: 'text', layer: 3, x: 220, y: 600, w: 300, h: 32,
    at: 0.4, duration: 0.3, hold: 2, animation: 'fade', safe: true,
    text: line, textLines: [line], style: { fontSize, lineHeight: 1.5 },
  };
  const timeline = () => ({
    version: 1, projectId: 'prj_r', shotId: 'shot_r', kind: 'ppt-steps', style: 'business',
    motionLevel: 'rich', width: 1080, height: 1920, fps: 25, seed: 1,
    window: { start: 0, end: 4, duration: 4 }, background: { color: '#14161A' },
    meta: { template: 'ppt-steps', templateVersion: 2 }, elements: [base],
  });
  const noBullet = validateTimeline(timeline());
  assert.equal(noBullet.ok, true, 'without bulletInset the line still fits');
  const withBullet = timeline();
  withBullet.elements[0].style = { fontSize, lineHeight: 1.5, bulletColor: '#FF5A3C', bulletInset: 24 };
  const result = validateTimeline(withBullet);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => issue.code === 'text_overflow' && issue.elementId === 'bullet-line'));

  const longPlan = planOf(longCompareShot(), { end: 10 });
  assert.ok(longPlan, 'long compare plans');
  const points = longPlan.timeline.elements.filter((item) => /^card-points-/.test(item.id));
  assert.ok(points.length >= 4);
  for (const point of points) {
    const inset = Number(point.style?.bulletInset || 0);
    assert.ok(inset > 0);
    for (const textLine of point.textLines) {
      assert.ok(measureTextWidth(textLine, point.style.fontSize) <= point.w - 10 - inset + 0.5,
        `${point.id} line "${textLine}" exceeds w-10-bulletInset (${point.w - 10 - inset})`);
    }
  }
  assert.ok(points.some((point) => (point.textLines || []).some((line) => line.endsWith('…'))), 'long point truncates with ellipsis');
});

test('R-01 real engine render keeps long bullet text inside element bounds and shows dot + ellipsis', { skip: skipEngine, timeout: 120_000 }, () => {
  const plan = planOf(longCompareShot(), { end: 10 });
  assert.ok(plan);
  const point = plan.timeline.elements.find((item) => /^card-points-1-1$/.test(item.id));
  assert.ok(point);
  assert.ok(point.textLines.some((line) => line.endsWith('…')), 'long point has ellipsis');
  const dir = makeTmp('devflow-r01-');
  const out = path.join(dir, 'long-point.png');
  runPreview(plan.timeline, out, fontFile(), 4.8);
  const info = inspect([
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'x, y, w, h = map(int, sys.argv[2:6])',
    'card = tuple(map(int, sys.argv[6:9]))',
    'def bright(p): return sum(p) > sum(card) + 45',
    'cols = []',
    'for xx in range(max(0,x), min(im.width, x+w)):',
    '    for yy in range(max(0,y), min(im.height, y+h)):',
    '        p = im.getpixel((xx, yy))',
    '        r,g,b = p',
    '        if r > 150 and g < 160 and b < 140: pass',
    '        if bright(p): cols.append(xx); break',
    'accent = 0',
    'for yy in range(y, min(im.height, y+h)):',
    '    for xx in range(x, min(im.width, x + 40)):',
    '        r,g,b = im.getpixel((xx, yy))',
    '        if r > 170 and g < 150 and b < 120: accent += 1',
    'print(json.dumps({"rightmost": max(cols) if cols else None, "leftmost": min(cols) if cols else None, "accent": accent, "limit": x + w - 4}))',
  ].join('\n'), [out, String(point.x), String(point.y), String(point.w), String(point.h), '30', '35', '43']);
  assert.ok(info.rightmost !== null, 'rendered point text pixels exist');
  assert.ok(info.accent > 0, 'bullet dot pixels exist');
  assert.ok(info.rightmost <= info.limit, `text rightmost ${info.rightmost} must stay inside ${info.limit} (no clipping)`);
});

test('R-02 16:9 and 1:1 use 0.75-0.8 (1080p) / ~0.53 (720p) scale, meet new font floors and vertical balance', () => {
  const scales = ppt.PPT_CANVAS_SCALES;
  for (const ratio of ['16:9', '1:1']) {
    assert.ok(scales[ratio]['1080p'] >= 0.75 && scales[ratio]['1080p'] <= 0.8, `${ratio} 1080p scale ${scales[ratio]['1080p']}`);
    assert.ok(scales[ratio]['720p'] >= 0.5 && scales[ratio]['720p'] <= 0.56, `${ratio} 720p scale ${scales[ratio]['720p']}`);
    for (const resolution of ['720p', '1080p']) {
      const minimum = resolution === '1080p'
        ? { title: 48, cardTitle: 32, body: 24, eyebrow: 20, footer: 18 }
        : { title: 32, cardTitle: 20, body: 16, eyebrow: 13, footer: 13 };
      for (const [template, shot] of [['ppt-steps', stepsShot(4)], ['ppt-compare-cards', compareShot(4)]]) {
        const plan = planOf(shot, { ratio, resolution, end: 10 });
        assert.ok(plan, `${ratio}/${resolution} ${template} plans`);
        const tl = plan.timeline;
        const title = el(tl, 'title');
        const eyebrow = el(tl, 'eyebrow');
        const footer = el(tl, 'footer');
        assert.ok(title.style.fontSize >= minimum.title, `${ratio}/${resolution} ${template} title ${title.style.fontSize} < ${minimum.title}`);
        assert.ok(eyebrow.style.fontSize >= minimum.eyebrow, `${ratio}/${resolution} eyebrow ${eyebrow.style.fontSize} < ${minimum.eyebrow}`);
        assert.ok(footer.style.fontSize >= minimum.footer, `${ratio}/${resolution} footer ${footer.style.fontSize} < ${minimum.footer}`);
        const cardTitlePattern = template === 'ppt-steps' ? /^step-title-/ : /^card-title-/;
        const bodyPattern = template === 'ppt-steps' ? /^step-detail-/ : /^card-points-/;
        for (const item of tl.elements) {
          if (cardTitlePattern.test(item.id)) assert.ok(item.style.fontSize >= minimum.cardTitle, `${ratio}/${resolution} ${item.id} ${item.style.fontSize}`);
          if (bodyPattern.test(item.id)) assert.ok(item.style.fontSize >= minimum.body, `${ratio}/${resolution} ${item.id} ${item.style.fontSize}`);
          if (item.kind === 'text' && item.id !== 'eyebrow' && item.id !== 'footer') {
            assert.ok(item.style.fontSize >= minimum.body, `${ratio}/${resolution} core ${item.id} ${item.style.fontSize}`);
          }
        }
        assert.equal(validateTimeline(tl).ok, true, `${ratio}/${resolution} ${template} valid: ${JSON.stringify(validateTimeline(tl).issues)}`);
        // Vertical balance: content block (header+cards, excluding footer) centered between title bottom and footer.
        const area = safeArea(ratio, resolution);
        const nonFooter = tl.elements.filter((item) => item.id !== 'footer');
        const blockTop = Math.min(...nonFooter.map((item) => item.y));
        const blockBottom = Math.max(...nonFooter.map((item) => item.y + item.h));
        const topGap = blockTop - area.title.bottom;
        const bottomGap = footer.y - blockBottom;
        assert.ok(topGap >= -1, `${ratio}/${resolution} ${template} topGap ${topGap} overlaps title`);
        assert.ok(bottomGap >= -1, `${ratio}/${resolution} ${template} bottomGap ${bottomGap} overlaps footer`);
        assert.ok(Math.abs(topGap - bottomGap) <= Math.max(28, Math.round(tl.height * 0.04)),
          `${ratio}/${resolution} ${template} not vertically balanced: topGap=${topGap} bottomGap=${bottomGap}`);
        assert.ok(topGap <= (footer.y - area.title.bottom) * 0.45, `${ratio}/${resolution} ${template} not top-heavy: topGap=${topGap}`);
      }
    }
  }
});

test('R-05 five-step compact layout meets 142-150px cards / 16-20px padding / 8-12 gap / 140-155 header / 651-930 block', () => {
  const plan = planOf(stepsShot(5), { end: 12 });
  assert.ok(plan, '5-step plan exists');
  const tl = plan.timeline;
  const cards = cardsOf(tl);
  const eyebrow = el(tl, 'eyebrow');
  assert.equal(cards.length, 5);
  const first = cards[0];
  const last = cards[cards.length - 1];
  assert.ok(first.h >= 142 && first.h <= 150, `5-step card height ${first.h} in 142-150`);
  const pads = [];
  const gaps = [];
  for (let index = 0; index < cards.length; index++) {
    const card = cards[index];
    const title = el(tl, `step-title-${index + 1}`);
    const detail = el(tl, `step-detail-${index + 1}`);
    assert.equal(title.style.fontSize, 42, '5-step title font must not shrink');
    assert.equal(detail.style.fontSize, 33, '5-step detail font must not shrink');
    const pad = title.y - card.y;
    pads.push(pad);
    assert.ok(pad >= 16 && pad <= 20, `5-step ${card.id} vertical padding ${pad} in 16-20`);
    if (index < cards.length - 1) {
      const next = cards[index + 1];
      gaps.push(next.y - (card.y + card.h));
    }
  }
  for (const gap of gaps) assert.ok(gap >= 8 && gap <= 12, `5-step card gap ${gap} in 8-12`);
  const headerBlockH = (() => {
    const highlight = el(tl, 'highlight');
    return highlight ? highlight.y + highlight.h - eyebrow.y : el(tl, 'title').y + el(tl, 'title').h - eyebrow.y;
  })();
  const headerToCards = first.y - eyebrow.y;
  assert.ok(headerBlockH >= 140 && headerBlockH <= 155, `5-step header block ${headerBlockH} in 140-155`);
  assert.ok(headerToCards >= 140 && headerToCards <= 155, `5-step header+gap ${headerToCards} in 140-155`);
  const blockH = last.y + last.h - eyebrow.y;
  assert.ok(blockH >= 651 && blockH <= 930, `5-step block height ${blockH} in 651-930`);
  const area = safeArea('9:16', '1080p');
  assert.ok(last.y + last.h <= area.subtitle.y + 0.01, '5-step block stays above subtitle safe area');
  assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
  const footer = el(tl, 'footer');
  if (footer) assert.ok(footer.y >= last.y + last.h - 0.01, 'footer must not overlap 5-step cards');
  // 720p 5-step must still validate / keep all 5 cards without overflow
  const plan720 = planOf(stepsShot(5), { resolution: '720p', end: 12 });
  assert.ok(plan720);
  assert.equal(cardsOf(plan720.timeline).length, 5);
  assert.equal(validateTimeline(plan720.timeline).ok, true, JSON.stringify(validateTimeline(plan720.timeline).issues));
});

test('R-03 active card border fades out linearly over [activeTo-0.2, activeTo]', { skip: skipEngine, timeout: 120_000 }, () => {
  const dir = makeTmp('devflow-r03-');
  const base = {
    layer: 2, at: 0, duration: 0.1, hold: 2, animation: 'none', safe: true,
  };
  const timeline = {
    version: 1, projectId: 'prj_r03', shotId: 'shot_r03', kind: 'ppt-steps', style: 'business',
    motionLevel: 'rich', width: 240, height: 360, fps: 25, seed: 3,
    window: { start: 0, end: 2, duration: 2 }, background: { color: '#101216' },
    meta: { template: 'ppt-steps', templateVersion: 2 },
    elements: [{
      ...base, id: 'active-card', kind: 'shape', layer: 2, x: 30, y: 40, w: 180, h: 120,
      style: { fill: '#1E232B', border: '#FFFFFF1A', borderWidth: 1, radius: 18, activeBorder: '#FF5A3C', activeBorderWidth: 2 },
      activeFrom: 0, activeTo: 1,
    }],
  };
  const times = { before: 0.7, fade: 0.9, at: 1.0, after: 1.1 };
  for (const [name, time] of Object.entries(times)) {
    runPreview(timeline, path.join(dir, `${name}.png`), fontFile(), time);
  }
  const data = inspect([
    'import sys, json',
    'from PIL import Image',
    'out = {}',
    'for name, file in zip(["before","fade","at","after"], sys.argv[1:5]):',
    '    im = Image.open(file).convert("RGB")',
    '    # sample the top edge border center of the card (x=120, y=40..41)',
    '    vals = [im.getpixel((120, y)) for y in range(39, 44)]',
    '    out[name] = max(v[0] - v[2] for v in vals)',
    'print(json.dumps(out))',
  ].join('\n'), [path.join(dir, 'before.png'), path.join(dir, 'fade.png'), path.join(dir, 'at.png'), path.join(dir, 'after.png')]);
  assert.ok(data.before > data.fade + 10, `active border should be stronger before fade: ${JSON.stringify(data)}`);
  assert.ok(data.fade > data.at + 5, `active border should be partially faded at activeTo-0.1: ${JSON.stringify(data)}`);
  assert.ok(Math.abs(data.at - data.after) <= 4, `active border should be gone at/after activeTo: ${JSON.stringify(data)}`);
});

test('R-04 point/detail durations are 0.2-0.3s while header/card/connector keep PRD ranges', () => {
  for (const [template, shot] of [['ppt-steps', stepsShot(4)], ['ppt-compare-cards', compareShot(4)]]) {
    const plan = planOf(shot, { end: 12 });
    assert.ok(plan);
    const tl = plan.timeline;
    assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
    for (const item of tl.elements) {
      if (/^(step-detail|card-points)-/.test(item.id) || item.id === 'footer') {
        assert.ok(item.duration >= 0.2 && item.duration <= 0.3, `${template} ${item.id} duration ${item.duration} in 0.2-0.3`);
      } else if (/^(eyebrow|title|highlight|metric)$/.test(item.id)) {
        assert.ok(item.duration >= 0.35 && item.duration <= 0.45, `${template} ${item.id} duration ${item.duration} in 0.35-0.45`);
      } else if (/^(card-\d+|step-rail-\d+)$/.test(item.id)) {
        assert.ok(item.duration >= 0.35 && item.duration <= 0.5, `${template} ${item.id} duration ${item.duration} in 0.35-0.5`);
      } else if (/^(arrow-\d+|vs)$/.test(item.id)) {
        assert.ok(item.duration >= 0.3 && item.duration <= 0.4, `${template} ${item.id} duration ${item.duration} in 0.3-0.4`);
      }
    }
    const maxEntrance = Math.max(...tl.elements.map((item) => item.at + item.duration));
    assert.ok(maxEntrance <= (template === 'ppt-steps' ? 7.001 : 5.001), `${template} entrance ${maxEntrance}`);
    for (const item of tl.elements) assert.ok(item.hold >= 1.2, `${template} ${item.id} hold >=1.2`);
  }
});

test('R-06/T-60 long extracted steps split semantically; only extreme overflow uses ellipsis', () => {
  const longStepText = '第一步，第一步就把核心目标用 AI storyboard 拆成可执行的小样并验证边界条件。第二步，复盘。';
  const steps = ppt.extractSteps(longStepText);
  assert.ok(steps.length >= 2);
  for (const step of steps) {
    assert.ok([...step.title].length <= 26, `title length ${step.title}`);
    assert.ok([...step.detail].length <= 48, `detail length ${step.detail}`);
    assert.ok(!/\d\s*…$/.test(step.title), `title must not leave a bare number: ${step.title}`);
  }
  assert.equal(steps[0].title, '就把核心目标用 AI storyboard');
  assert.equal(steps[0].detail, '拆成可执行的小样并验证边界条件');
  assert.ok(!steps[0].title.endsWith('…') && !steps[0].detail.endsWith('…'), 'semantic split keeps the sample cards complete');
  const hugeStepText = `第一步，${'把核心目标用 AI storyboard 拆成可执行的小样并验证边界条件'.repeat(3)}。第二步，复盘。`;
  const hugeSteps = ppt.extractSteps(hugeStepText);
  assert.ok(hugeSteps[0].detail.endsWith('…'), `extreme overflow should use ellipsis instead of hard slicing: ${hugeSteps[0].detail}`);
  assert.ok([...hugeSteps[0].detail].length <= 48);
  assert.ok(hugeSteps[0].title.endsWith('…') || [...hugeSteps[0].title].length <= 26);
  const cards = ppt.extractCompare(
    '以前是手工排期并且每天都要反复确认标题配图发布时间和数据复盘，标题写两次，配图等半天；现在是内容产线并且用自动化脚本拆解选题到分镜再到发布和数据回流，一次脚本拆多镜，自动生成分镜。',
  );
  assert.equal(cards.length, 2);
  for (const card of cards) {
    assert.ok([...card.title].length <= 12);
    if (card.title.length >= 11) assert.ok(card.title.endsWith('…'), `compare long title ellipsis: ${card.title}`);
    for (const point of card.points) {
      assert.ok([...point].length <= 28);
      if (point.length >= 27) assert.ok(point.endsWith('…'), `compare long point ellipsis: ${point}`);
    }
  }
  const plan = planOf(stepsShot(4, { text: longStepText }), { end: 12 });
  assert.ok(plan);
  assert.equal(validateTimeline(plan.timeline).ok, true);
  const lines = plan.timeline.elements.filter((item) => item.kind === 'text').flatMap((item) => item.textLines || []);
  assert.ok(lines.some((line) => line.includes('AI storyboard')), 'rendered long steps keep the mixed-language phrase');
  assert.ok(lines.some((line) => line.includes('拆成可执行的小样')), 'rendered long steps keep the detail phrase');
  assert.ok(!lines.some((line) => line.endsWith('…')), 'semantic split avoids ellipsis truncation on long steps');
});

test('R-10/R-11 design tokens centralize compare bounds/ratios/guards; activeTo is validated against duration', () => {
  const tokens = ppt.PPT_TOKENS;
  assert.equal(tokens.sizing.compareMinH, 240);
  assert.equal(tokens.sizing.compareMaxH, 360);
  assert.equal(tokens.sizing.stepsMinBlockH, 512);
  assert.equal(tokens.sizing.stepsMinCardH, 176);
  assert.equal(tokens.contentRatio.steps, 0.75);
  assert.equal(tokens.contentRatio.compare, 0.7);
  assert.ok(tokens.spacing.wrapGuard >= 8);
  assert.ok(tokens.motion.activeFadeSec >= 0.2);
  assert.ok(tokens.motion.detailIn >= 0.2 && tokens.motion.detailIn <= 0.3);
  const timeline = {
    version: 1, projectId: 'prj', shotId: 's', kind: 'ppt-steps', style: 'business', motionLevel: 'rich',
    width: 1080, height: 1920, fps: 25, seed: 1, window: { start: 0, end: 4, duration: 4 },
    background: { color: '#14161A' }, meta: { template: 'ppt-steps', templateVersion: 2 },
    elements: [{
      id: 'overflow', kind: 'shape', layer: 2, x: 200, y: 600, w: 300, h: 100,
      at: 0, duration: 0.3, hold: 3, animation: 'fade', safe: true,
      activeFrom: 0, activeTo: 5,
    }],
  };
  const validation = validateTimeline(timeline);
  assert.equal(validation.ok, false);
  assert.ok(validation.issues.some((issue) => issue.code === 'invalid_active_range' && issue.elementId === 'overflow'));
});

test('R-09 content ratio uses token padding and compare bottom whitespace is <=30%', () => {
  const tokens = ppt.PPT_TOKENS;
  const scale = ppt.pptCanvasScale('9:16', '1080p');
  const tokenPad = Math.round(tokens.spacing.cardPaddingY * scale);
  for (const [shot, expected] of [[stepsShot(4), 0.75], [compareShot(4), 0.7], [compareShot(2), 0.7]]) {
    const plan = planOf(shot);
    const tl = plan.timeline;
    const cards = cardsOf(tl);
    for (let index = 0; index < cards.length; index++) {
      const card = cards[index];
      const titleId = tl.kind === 'ppt-steps' ? `step-title-${index + 1}` : `card-title-${index + 1}`;
      const title = el(tl, titleId);
      const badge = el(tl, `badge-${index + 1}`);
      const bodyElements = tl.kind === 'ppt-steps'
        ? [el(tl, `step-detail-${index + 1}`)]
        : tl.elements.filter((item) => new RegExp(`^card-points-${index + 1}-\\d+$`).test(item.id)).sort((a, b) => a.y - b.y);
      const gap = bodyElements[0].y - (title.y + title.h);
      const bodyBlock = tl.kind === 'ppt-steps'
        ? bodyElements[0].h
        : bodyElements[bodyElements.length - 1].y + bodyElements[bodyElements.length - 1].h - bodyElements[0].y;
      const content = Math.max(badge.h, title.h) + gap + bodyBlock;
      const ratioByToken = content / (card.h - 2 * tokenPad);
      assert.ok(ratioByToken >= expected, `${tl.kind} ${card.id} token ratio ${ratioByToken.toFixed(3)} >= ${expected}`);
      assert.ok(card.h <= (tl.kind === 'ppt-steps' ? 200 : tokens.sizing.compareMaxH), `${card.id} height ${card.h}`);
    }
    const area = safeArea('9:16', '1080p');
    const footer = el(tl, 'footer');
    if (tl.kind === 'ppt-compare-cards') {
      const lastCard = cards[cards.length - 1];
      const bottomGap = 1360 - (lastCard.y + lastCard.h);
      assert.ok(bottomGap <= 0.3 * 930, `${tl.kind} bottom gap ${bottomGap} <= 279`);
      assert.ok(lastCard.y + lastCard.h <= area.subtitle.y, 'cards above subtitles');
    } else if (footer) {
      assert.ok(footer.y + footer.h <= area.subtitle.y + 0.01);
    }
  }
});

test('R-11 basic metric splits unit font size in real rendering', { skip: skipEngine, timeout: 60_000 }, () => {
  const dir = makeTmp('devflow-r11-');
  const timeline = (unitFontSize) => ({
    version: 1, projectId: 'prj_metric', shotId: 's', kind: 'ppt-steps', style: 'business',
    motionLevel: 'basic', width: 240, height: 360, fps: 25, seed: 1,
    window: { start: 0, end: 1, duration: 1 }, background: { color: '#101216' },
    meta: { template: 'ppt-steps', templateVersion: 2 },
    elements: [{
      id: 'metric', kind: 'metric', layer: 2, x: 20, y: 40, w: 200, h: 100,
      at: 0, duration: 0.2, hold: 1, animation: 'fade', safe: true,
      value: 4, unit: '步', text: '4 步',
      style: { fontSize: 60, unitFontSize, color: '#FFFFFF' },
    }],
  });
  const small = path.join(dir, 'metric-small.png');
  const large = path.join(dir, 'metric-large.png');
  runPreview(timeline(32), small);
  runPreview(timeline(60), large);
  const size = (file) => inspect([
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'pts = [(x, y) for y in range(im.height) for x in range(im.width) if sum(im.getpixel((x, y))) > 600]',
    'right = max(x for x, _ in pts); left = min(x for x, _ in pts)',
    'unit_pts = [(x, y) for x, y in pts if x > right - 34]',
    'print(json.dumps({"width": right - left + 1, "unitH": (max(y for _, y in unit_pts) - min(y for _, y in unit_pts) + 1) if unit_pts else 0}))',
  ].join('\n'), [file]);
  const smallInfo = size(small);
  const largeInfo = size(large);
  assert.ok(smallInfo.unitH < largeInfo.unitH, `smaller unit font should shrink unit height: ${JSON.stringify([smallInfo, largeInfo])}`);
  assert.ok(smallInfo.unitH <= 36, `basic metric unit height ${smallInfo.unitH} should be ~32px not 60px`);
});

test('R-09 AC6 long text renders through the real engine on 9:16/16:9/1:1 x 1080p/720p without overflow', { skip: skipEngine, timeout: 180_000 }, () => {
  const dir = makeTmp('devflow-r09-long-');
  for (const [ratio, resolution] of [['9:16', '1080p'], ['16:9', '1080p'], ['16:9', '720p'], ['1:1', '1080p'], ['1:1', '720p']]) {
    const plan = planOf(longCompareShot(), { ratio, resolution, end: 10 });
    assert.ok(plan, `${ratio}/${resolution} long compare plans`);
    assert.equal(validateTimeline(plan.timeline).ok, true, JSON.stringify(validateTimeline(plan.timeline).issues));
    const out = path.join(dir, `long-${ratio.replace(':', 'x')}-${resolution}.png`);
    runPreview(plan.timeline, out);
    const dims = inspect([
      'import sys, json',
      'from PIL import Image',
      'im = Image.open(sys.argv[1]).convert("RGB")',
      'bg = im.getpixel((3, 3))',
      'bright = 0',
      'for y in range(0, im.height, 4):',
      '    for x in range(0, im.width, 4):',
      '        p = im.getpixel((x, y))',
      '        if abs(p[0]-bg[0]) + abs(p[1]-bg[1]) + abs(p[2]-bg[2]) > 90: bright += 1',
      'print(json.dumps({"w": im.width, "h": im.height, "bright": bright}))',
    ].join('\n'), [out]);
    assert.equal(dims.w, plan.timeline.width);
    assert.equal(dims.h, plan.timeline.height);
    assert.ok(dims.bright > 200, `${ratio}/${resolution} rendered long content pixels=${dims.bright}`);
  }
});

test('R-09 AC4 business shadow/border/gradient pixels differ concretely from sketch', { skip: skipEngine, timeout: 120_000 }, () => {
  const dir = makeTmp('devflow-r09-style-');
  const business = planOf(stepsShot(4), { end: 12, style: 'business' });
  const sketch = planOf(stepsShot(4), { end: 12, style: 'sketch' });
  assert.ok(business && sketch);
  const card = el(business.timeline, 'card-1');
  const outB = path.join(dir, 'biz.png');
  const outS = path.join(dir, 'sketch.png');
  runPreview(business.timeline, outB);
  runPreview(sketch.timeline, outS);
  const sample = (file) => inspect([
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'x, y, w, h = map(int, sys.argv[2:6])',
    'def px(a, b): return list(im.getpixel((a, b)))',
    'far = px(4, im.height // 2)',
    'below = px(x + w - 12, min(im.height - 1, y + h + 8))',
    'fill_top = px(x + w - 12, y + 10)',
    'fill_bottom = px(x + w - 12, y + h - 10)',
    'edgeBand = [px(x + i, y + h // 2) for i in range(4)]',
    'interior = px(x + 14, y + h // 2)',
    'print(json.dumps({"far": far, "below": below, "fillTop": fill_top, "fillBottom": fill_bottom, "edgeBand": edgeBand, "interior": interior}))',
  ].join('\n'), [file, String(card.x), String(card.y), String(card.w), String(card.h)]);
  const b = sample(outB);
  const sk = sample(outS);
  const sum = (p) => p[0] + p[1] + p[2];
  assert.ok(sum(b.far) - sum(b.below) > 4, `business card has visible shadow below: ${JSON.stringify(b)}`);
  assert.ok(Math.abs(sum(sk.far) - sum(sk.below)) <= 4, `sketch has no shadow below card: ${JSON.stringify(sk)}`);
  assert.notDeepEqual(b.fillTop, b.fillBottom, 'business card uses subtle gradient');
  assert.deepEqual(sk.fillTop, sk.fillBottom, 'sketch card uses flat paper fill');
  assert.ok(Math.max(...b.edgeBand.map(sum)) > sum(b.interior) + 8, `business card has light border: ${JSON.stringify(b)}`);
  assert.ok(Math.min(...sk.edgeBand.map(sum)) < sum(sk.interior) - 20, `sketch card has ink border: ${JSON.stringify(sk)}`);
});

test('R-09 AC5 timeline transition entry/exit fades without double exposure', { skip: skipEngine, timeout: 60_000 }, () => {
  const dir = makeTmp('devflow-r09-transition-');
  const timeline = {
    version: 1, projectId: 'prj_tr', shotId: 's', kind: 'ppt-steps', style: 'business',
    motionLevel: 'rich', width: 240, height: 360, fps: 25, seed: 1,
    window: { start: 0, end: 2, duration: 2 }, background: { color: '#101216' },
    transition: { in: 'fade', out: 'fade' },
    meta: { template: 'ppt-steps', templateVersion: 2 },
    elements: [{
      id: 'card', kind: 'shape', layer: 2, x: 30, y: 60, w: 180, h: 120,
      at: 0, duration: 0.2, hold: 2, animation: 'none', safe: true,
      style: { fill: '#1E232B' }, exitAnimation: 'fade',
    }],
  };
  const alphaAt = (name, time) => {
    const file = path.join(dir, `${name}.png`);
    runPreview(timeline, file, fontFile(), time);
    return inspect([
      'import sys, json',
      'from PIL import Image',
      'im = Image.open(sys.argv[1])',
      'print(json.dumps({"mode": im.mode, "alpha": im.getchannel("A").getpixel((120, 120)) if "A" in im.getbands() else 255}))',
    ].join('\n'), [file]);
  };
  const early = alphaAt('early', 0.02);
  const mid = alphaAt('mid', 0.6);
  const exit = alphaAt('exit', 1.95);
  assert.ok(early.alpha < mid.alpha, `entry transition alpha rises: ${JSON.stringify([early, mid])}`);
  assert.ok(mid.alpha >= 250, `stable frame opaque: ${JSON.stringify(mid)}`);
  assert.ok(exit.alpha < mid.alpha, `exit transition alpha falls: ${JSON.stringify([mid, exit])}`);
});

test('AC8 motion concurrency is adaptive (4-6) and env override is clamped 1-6', () => {
  assert.equal(motionRenderConcurrency({}, 8), 6);
  assert.equal(motionRenderConcurrency({}, 6), 4);
  assert.equal(motionRenderConcurrency({}, 4), 4);
  assert.equal(motionRenderConcurrency({}, 2), 2);
  assert.equal(motionRenderConcurrency({ DEVFLOW_MOTION_CONCURRENCY: '5' }, 8), 5);
  assert.equal(motionRenderConcurrency({ DEVFLOW_MOTION_CONCURRENCY: '9' }, 8), 6);
  assert.equal(motionRenderConcurrency({ DEVFLOW_MOTION_CONCURRENCY: '0' }, 8), 6);
  assert.equal(motionRenderConcurrency({ DEVFLOW_MOTION_CONCURRENCY: '1' }, 8), 1);
});
