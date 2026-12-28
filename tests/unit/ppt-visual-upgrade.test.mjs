/**
 * T-56: PPT storyboard visual upgrade acceptance tests (AC1-AC6, AC8).
 * Written before the implementation to drive the v2 token/layout/engine work.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  motionTimelineKey,
  safeArea,
  validateTimeline,
} from '../../backend/src/motion-spec.ts';
import { planPerShot, timingsFromShots } from '../../backend/src/illustration.ts';
import * as ppt from '../../backend/src/ppt-storyboard.ts';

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
    const probe = spawnSync(candidate, ['-c', 'import PIL, numpy; print("ok")'], {
      cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};
const python = findPython();
const skipEngine = python ? false : 'requires Python with Pillow and numpy';
const fontFile = () => {
  const candidates = [
    'C:/Windows/Fonts/msyhbd.ttc',
    'C:/Windows/Fonts/msyh.ttc',
    'C:/Windows/Fonts/simhei.ttf',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
  ];
  return candidates.find((item) => fs.existsSync(item)) || '';
};

const stepText = (count) => {
  const lines = [
    '第一步，先把目标写清楚确认三个关键指标。',
    '第二步，用 AI storyboard 做一个小样验证核心假设。',
    '第三步，复盘数据并放大有效动作。',
    '第四步，把有效动作写成清单重复执行。',
    '第五步，每周检查结果持续迭代。',
  ];
  return lines.slice(0, count).join('');
};
const stepsShot = (count = 4, overrides = {}) => ({
  id: `shot_steps_${count}`,
  purpose: '方法',
  text: stepText(count),
  visual: '',
  seconds: 8,
  ...overrides,
});
const compareText = (points = 3) => {
  const a = ['以前是手工排期', '标题要写两次', '配图要等半天', '发布还要盯时间', '复盘全凭感觉'];
  const b = ['现在是内容产线', '一次脚本拆多镜', '自动生成分镜', '定时发布', '数据回流复盘'];
  return `${a.slice(0, points + 1).join('，')}；${b.slice(0, points + 1).join('，')}。`;
};
const compareShot = (points = 3, overrides = {}) => ({
  id: `shot_compare_${points}`,
  purpose: '案例',
  text: compareText(points),
  visual: '',
  seconds: 8,
  ...overrides,
});
const projectFor = (shots, ratio = '9:16') => ({
  id: 'prj_ppt_visual',
  title: 'PPT 视觉升级测试',
  ratio,
  subtitleStyle: 'impact',
  script: { title: 'PPT 视觉升级测试', tone: '干货', persona: '主理人', hook: '', shots },
  media: {},
  renderOverrides: {},
});
const planOf = (shot, { ratio = '9:16', resolution = '1080p', style = 'business', motionLevel = 'rich', seed = 42, start = 0, end = 12, project } = {}) => {
  const proj = project || projectFor([shot], ratio);
  return ppt.planPptStoryboard(proj, shot, { shotId: shot.id, start, end }, {
    style, motionLevel, seed, resolution,
  });
};
const el = (timeline, id) => timeline.elements.find((item) => item.id === id);
const cardsOf = (timeline) => timeline.elements
  .filter((item) => item.kind === 'shape' && /^card-\d+$/.test(item.id))
  .sort((a, b) => a.y - b.y || a.x - b.x);
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

const stepGeometry = (timeline) => {
  const cards = cardsOf(timeline);
  const eyebrow = el(timeline, 'eyebrow');
  const first = cards[0];
  const last = cards[cards.length - 1];
  const details = [];
  for (let index = 0; index < cards.length; index++) {
    const card = cards[index];
    const title = el(timeline, `step-title-${index + 1}`);
    const detail = el(timeline, `step-detail-${index + 1}`);
    const badge = el(timeline, `badge-${index + 1}`);
    // v3.1: a step whose detail duplicates its title hides the detail element.
    assert.ok(title && badge, `step card ${index + 1} elements exist`);
    const pad = title.y - card.y;
    const row = Math.max(badge.h, title.h);
    const gap = detail ? detail.y - (title.y + title.h) : 0;
    const detailH = detail ? detail.h : 0;
    const content = row + gap + detailH;
    details.push({ card, title, detail, badge, pad, row, gap, content, ratio: content / (card.h - 2 * pad) });
  }
  return {
    cards,
    first,
    last,
    headerTop: eyebrow.y,
    blockH: last.y + last.h - eyebrow.y,
    blockBottom: last.y + last.h,
    details,
  };
};

const compareGeometry = (timeline) => {
  const cards = cardsOf(timeline);
  const items = cards.map((card, index) => {
    const n = index + 1;
    const title = el(timeline, `card-title-${n}`);
    const badge = el(timeline, `badge-${n}`);
    const tag = el(timeline, `card-tag-${n}`);
    const points = timeline.elements
      .filter((item) => new RegExp(`^card-points-${n}-\\d+$`).test(item.id))
      .sort((a, b) => a.y - b.y);
    assert.ok(title && badge && tag && points.length >= 2, `compare card ${n} elements exist`);
    const pad = title.y - card.y;
    const row = Math.max(badge.h, tag.h, title.h);
    const gap = points[0].y - (title.y + title.h);
    const block = points[points.length - 1].y + points[points.length - 1].h - points[0].y;
    const content = row + gap + block;
    return { card, title, badge, tag, points, pad, row, gap, block, content, ratio: content / (card.h - 2 * pad) };
  });
  return { cards, items };
};

const hexToRgb = (hex) => {
  const clean = String(hex).replace('#', '').slice(0, 6);
  return [0, 2, 4].map((index) => Number.parseInt(clean.slice(index, index + 2), 16));
};
const luminance = (hex) => {
  const [r, g, b] = hexToRgb(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('T-56 AC1/AC3/AC4: tokens expose the design contract and contrast ratios', () => {
  const tokens = ppt.PPT_TOKENS;
  assert.ok(tokens, 'PPT_TOKENS is exported');
  assert.equal(ppt.PPT_STORYBOARD_VERSION, 3);
  assert.deepEqual(ppt.PPT_CANVAS_SCALES['9:16'], { '720p': 2 / 3, '1080p': 1 });
  assert.equal(ppt.pptCanvasScale('9:16', '1080p'), 1);
  assert.equal(ppt.pptCanvasScale('9:16', '720p'), 2 / 3);
  assert.ok(ppt.PPT_CANVAS_SCALES['16:9']['1080p'] < 1);
  assert.ok(ppt.PPT_CANVAS_SCALES['1:1']['1080p'] < 1);
  const b = tokens.colors.business;
  assert.equal(b.background, '#14161A');
  assert.equal(b.cardTop, '#1E232B');
  assert.equal(b.cardBottom, '#181C22');
  assert.equal(b.accent, '#FF5A3C');
  assert.equal(b.text, '#F8F5EF');
  assert.equal(b.body, '#CBD5E1');
  assert.equal(b.muted, '#94A3B8');
  assert.match(b.cardBorder, /^#[0-9A-Fa-f]{8}$/);
  assert.equal(b.cardBorder.slice(7).toUpperCase(), '1A');
  assert.equal(b.neutralCard, '#1A1E25');
  assert.equal(b.nowBody, '#F1F5F9');
  assert.ok(tokens.radius.card >= 16 && tokens.radius.card <= 20);
  assert.ok(tokens.spacing.contentBand.y === 430 && tokens.spacing.contentBand.bottom === 1360);
  assert.ok(tokens.spacing.contentBand.height === 930);
  assert.ok(tokens.spacing.marginX === 56);
  assert.ok(tokens.spacing.cardPaddingX >= 28 && tokens.spacing.cardPaddingX <= 32);
  assert.ok(tokens.spacing.cardPaddingY >= 24 && tokens.spacing.cardPaddingY <= 28);
  assert.ok(tokens.spacing.cardGap >= 16 && tokens.spacing.cardGap <= 20);
  assert.equal(tokens.typography.display.fontSize, 66);
  assert.equal(tokens.typography.cardTitle.fontSize, 42);
  assert.equal(tokens.typography.body.fontSize, 33);
  assert.equal(tokens.typography.eyebrow.fontSize, 26);
  assert.ok(tokens.typography.footer.fontSize >= 24);
  assert.ok(tokens.typography.metric.fontSize >= 56);
  for (const [a, c] of [
    [b.body, b.cardTop], [b.body, b.cardBottom], [b.text, b.cardTop],
    [b.muted, b.background], [b.neutralBody, b.neutralCard], [b.nowBody, b.nowCardTop],
    [tokens.colors.sketch.body, tokens.colors.sketch.cardTop],
  ]) {
    assert.ok(contrast(a, c) >= 4.5, `contrast ${a} on ${c} = ${contrast(a, c).toFixed(2)}`);
  }
  assert.ok(contrast(b.body, b.cardTop) >= 7, 'business body text is ≥7:1 on cards');
  const ladder = [
    tokens.typography.display.fontSize / tokens.typography.cardTitle.fontSize,
    tokens.typography.cardTitle.fontSize / tokens.typography.body.fontSize,
    tokens.typography.body.fontSize / tokens.typography.eyebrow.fontSize,
  ];
  for (const ratio of ladder) assert.ok(ratio >= 1.25 - 1e-9, `font ladder ${ratio}`);
});

test('T-56 AC1: 9:16 1080p timelines meet font-size floors and auxiliary ranges', () => {
  for (const [template, shot] of [['ppt-steps', stepsShot(4)], ['ppt-compare-cards', compareShot(4)]]) {
    const plan = planOf(shot);
    assert.ok(plan, `${template} plans`);
    const tl = plan.timeline;
    assert.equal(tl.meta.templateVersion, 3);
    const title = el(tl, 'title');
    const eyebrow = el(tl, 'eyebrow');
    const footer = el(tl, 'footer');
    const metric = tl.elements.find((item) => item.kind === 'metric');
    assert.ok(title && eyebrow && footer && metric);
    assert.ok(title.style.fontSize >= 64, `${template} title ${title.style.fontSize}`);
    assert.ok(eyebrow.style.fontSize >= 26 && eyebrow.style.fontSize <= 28);
    assert.ok(footer.style.fontSize >= 24);
    assert.ok(metric.style.fontSize >= 56, `${template} metric ${metric.style.fontSize}`);
    assert.ok(String(metric.unit || '').trim().length > 0, `${template} metric has unit`);
    assert.ok(String(metric.text || '').includes(metric.unit), `${template} metric text includes unit`);
    const badges = tl.elements.filter((item) => item.kind === 'badge');
    assert.ok(badges.length >= 2);
    for (const badge of badges) {
      assert.ok(badge.style.fontSize >= 26 && badge.style.fontSize <= 30, `${badge.id} badge font ${badge.style.fontSize}`);
    }
    const titlePattern = template === 'ppt-steps' ? /^step-title-/ : /^card-title-/;
    const bodyPattern = template === 'ppt-steps' ? /^step-detail-/ : /^card-points-/;
    for (const item of tl.elements) {
      if (item.kind === 'text' && titlePattern.test(item.id)) assert.ok(item.style.fontSize >= 40, `${item.id}`);
      if (item.kind === 'text' && bodyPattern.test(item.id)) assert.ok(item.style.fontSize >= 32, `${item.id}`);
    }
    const core = tl.elements.filter((item) => item.kind === 'text' && item.id !== 'eyebrow' && item.id !== 'footer');
    assert.ok(core.length >= 4);
    for (const item of core) assert.ok(item.style.fontSize >= 32, `${template} core ${item.id} ${item.style.fontSize}`);
  }
});

test('T-56 AC1: 720p timelines scale fonts proportionally with the same hierarchy', () => {
  const scale = ppt.PPT_CANVAS_SCALES['9:16']['720p'];
  for (const [template, shot] of [['ppt-steps', stepsShot(4)], ['ppt-compare-cards', compareShot(3)]]) {
    const plan = planOf(shot, { resolution: '720p' });
    assert.ok(plan, `${template} 720p plans`);
    const tl = plan.timeline;
    const title = el(tl, 'title');
    const eyebrow = el(tl, 'eyebrow');
    const footer = el(tl, 'footer');
    const metric = tl.elements.find((item) => item.kind === 'metric');
    assert.ok(title.style.fontSize >= Math.round(64 * scale) - 1, `${template} 720 title ${title.style.fontSize}`);
    assert.ok(eyebrow.style.fontSize >= Math.round(26 * scale) - 1 && eyebrow.style.fontSize <= Math.round(28 * scale) + 1);
    assert.ok(footer.style.fontSize >= Math.round(24 * scale) - 1);
    assert.ok(metric.style.fontSize >= Math.round(56 * scale) - 1);
    const titlePattern = template === 'ppt-steps' ? /^step-title-/ : /^card-title-/;
    const bodyPattern = template === 'ppt-steps' ? /^step-detail-/ : /^card-points-/;
    for (const item of tl.elements) {
      if (item.kind === 'text' && titlePattern.test(item.id)) assert.ok(item.style.fontSize >= Math.round(40 * scale) - 1, item.id);
      if (item.kind === 'text' && bodyPattern.test(item.id)) assert.ok(item.style.fontSize >= Math.round(32 * scale) - 1, item.id);
    }
    assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
  }
});

test('T-56 AC2: 9:16 1080p ppt-steps block height, adaptive cards and content ratio', () => {
  const geometryByCount = {};
  for (const count of [2, 3, 4, 5]) {
    const plan = planOf(stepsShot(count));
    assert.ok(plan, `${count} steps plans`);
    const tl = plan.timeline;
    const geometry = stepGeometry(tl);
    geometryByCount[count] = geometry;
    assert.equal(geometry.cards.length, count, `${count} steps keeps all cards`);
    assert.ok(geometry.headerTop >= 430 - 1, `header starts in content band: ${geometry.headerTop}`);
    assert.ok(geometry.blockBottom <= 1360 + 1, `block stays inside content band: ${geometry.blockBottom}`);
    const area = safeArea('9:16', '1080p');
    assert.ok(geometry.blockBottom <= area.subtitle.y, `block stays above subtitle safe area: ${geometry.blockBottom} <= ${area.subtitle.y}`);
    if (count >= 4) {
      assert.ok(geometry.blockH >= 651, `${count} steps block ${geometry.blockH} >= 651`);
      assert.ok(geometry.blockH <= 930, `${count} steps block ${geometry.blockH} <= 930`);
    } else {
      assert.ok(geometry.blockH >= 512, `${count} steps block ${geometry.blockH} >= 512`);
      assert.ok(geometry.blockH <= 930, `${count} steps block ${geometry.blockH} <= 930`);
    }
    for (const item of geometry.details) {
      assert.equal(item.card.w, 968, 'full-width card 968');
      assert.ok(item.ratio >= 0.75, `${count} steps ${item.card.id} ratio ${item.ratio.toFixed(3)}`);
      assert.ok(item.ratio <= 1.05, `${count} steps ${item.card.id} overflow ratio ${item.ratio.toFixed(3)}`);
    }
    const footer = el(tl, 'footer');
    if (count === 5) {
      // docs/16 5-step compact: footer may be omitted to fit 142-150px cards + 16-20px padding above subtitles.
      if (footer) assert.ok(footer.y >= geometry.blockBottom - 0.01, 'optional footer must not overlap cards');
    } else {
      assert.ok(footer, '2-4 steps keep footer');
      assert.ok(footer.y + footer.h <= area.subtitle.y + 0.01, 'footer stays above subtitles');
      assert.ok(footer.y >= 1300, `footer sits near bottom: ${footer.y}`);
    }
    assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
  }
  for (const item of geometryByCount[4].details) {
    assert.ok(item.card.h >= 144 && item.card.h <= 168, `4-step card height ${item.card.h} in 144-168`);
  }
  assert.ok(geometryByCount[4].blockH >= 820 && geometryByCount[4].blockH <= 880, `4-step typical block ${geometryByCount[4].blockH}`);
  assert.ok(geometryByCount[5].blockH >= 651 && geometryByCount[5].blockH <= 930, `5-step block ${geometryByCount[5].blockH} in 651-930`);
});

test('T-56 AC2/AC4: 9:16 1080p compare stacks A/VS/B with clamp heights and ≥70% ratio', () => {
  for (const points of [2, 3, 4]) {
    const shot = compareShot(points);
    const plan = planOf(shot);
    assert.ok(plan, `compare ${points} points plans`);
    const tl = plan.timeline;
    const { cards, items } = compareGeometry(tl);
    assert.equal(cards.length, 2);
    const [a, b] = cards;
    assert.ok(a.x === b.x && Math.abs(a.w - b.w) <= 1, 'A/B stacked with same x/width');
    assert.ok(b.y >= a.y + a.h, 'B starts below A (stacked)');
    const vs = el(tl, 'vs');
    assert.ok(vs, 'VS badge exists');
    assert.ok(vs.y + vs.h > a.y && vs.y < b.y + b.h, 'VS sits between the two cards');
    assert.ok(vs.w >= 64 * 1 - 2 && vs.w <= 72 * 1 + 2, `VS diameter ${vs.w}`);
    assert.ok(vs.style.fontSize >= 26 && vs.style.fontSize <= 30);
    assert.ok(Math.abs((vs.x + vs.w / 2) - (a.x + a.w / 2)) <= 2, 'VS horizontally centered');
    for (const item of items) {
      assert.ok(item.card.h >= 240 && item.card.h <= 360, `compare card h ${item.card.h} in clamp`);
      const expected = clamp(item.content + item.pad * 2, 240, 360);
      assert.ok(Math.abs(item.card.h - expected) <= 2, `card h ${item.card.h} ≈ clamp(${expected})`);
      assert.ok(item.ratio >= 0.70, `compare ${points} ${item.card.id} ratio ${item.ratio.toFixed(3)}`);
      assert.ok(item.ratio <= 1.05, `compare ${points} ${item.card.id} ratio <=105%`);
    }
    if (points === 2) {
      assert.equal(a.h, 240, '2 points clamps to 240');
      assert.equal(b.h, 240);
    }
    const footer = el(tl, 'footer');
    const bottomGap = 1360 - (b.y + b.h);
    assert.ok(bottomGap <= 0.30 * 930, `bottom gap ${bottomGap} <= 30% of 930`);
    assert.ok(footer.y + footer.h <= safeArea('9:16', '1080p').subtitle.y + 0.01);
    assert.ok(b.y + b.h <= 1360);
    assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
  }
});

test('T-56 AC2/AC4: 16:9 and 1:1 compare cards are side-by-side and adaptive', () => {
  for (const ratio of ['16:9', '1:1']) {
    for (const resolution of ['720p', '1080p']) {
      const shot = compareShot(4);
      const plan = planOf(shot, { ratio, resolution });
      assert.ok(plan, `${ratio}/${resolution} compare plans`);
      const tl = plan.timeline;
      const { cards, items } = compareGeometry(tl);
      assert.equal(cards.length, 2);
      const [a, b] = cards;
      assert.ok(a.x + a.w <= b.x, `${ratio}/${resolution} side-by-side horizontal`);
      assert.ok(Math.abs(a.y - b.y) <= 2, `${ratio}/${resolution} top aligned`);
      const vs = el(tl, 'vs');
      assert.ok(vs.x + vs.w <= b.x + 2 && vs.x >= a.x + a.w - 2, 'VS between side-by-side cards');
      assert.ok(a.h < 360 && b.h < 360, `${ratio}/${resolution} adaptive card height ${a.h}/${b.h}`);
      assert.ok(a.h < tl.height * 0.5, 'not a fixed full-height empty card');
      for (const item of items) assert.ok(item.ratio >= 0.70, `${ratio}/${resolution} ratio ${item.ratio.toFixed(3)}`);
      assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
    }
  }
});

test('T-56 AC3: titles are deduplicated, compare strips before/now prefixes, metrics carry units', () => {
  for (const count of [2, 3, 4, 5]) {
    const shot = stepsShot(count);
    const steps = ppt.extractSteps(shot.text);
    const title = ppt.deriveStepsPageTitle(shot, steps);
    assert.ok(title && title.trim().length > 0);
    assert.notEqual(title, steps[0].title, 'steps page title must not repeat step 1 title');
    assert.notEqual(title, steps[0].detail);
  }
  assert.notEqual(
    ppt.deriveStepsPageTitle({ id: 'x', purpose: '方法', text: '', visual: '', seconds: 4 }, [{ title: '3 步流程', detail: 'a' }, { title: 'b', detail: 'c' }, { title: 'd', detail: 'e' }]),
    '3 步流程',
    'fallback avoids duplicating a step titled 3 步流程',
  );
  const derivedCompare = ppt.deriveComparePageTitle([
    { title: '以前是手工排期', points: ['a', 'b'] },
    { title: '现在是内容产线', points: ['c', 'd'] },
  ]);
  assert.match(derivedCompare, /手动排期|手工排期/);
  assert.match(derivedCompare, /内容产线/);
  assert.match(derivedCompare, /\bvs\b/i);
  assert.ok(!/以前是|现在是/.test(derivedCompare), `prefixes stripped: ${derivedCompare}`);
  assert.notEqual(derivedCompare, '以前是手工排期');

  for (const [template, shot] of [['ppt-steps', stepsShot(4)], ['ppt-compare-cards', compareShot(3)]]) {
    const plan = planOf(shot);
    const title = el(plan.timeline, 'title');
    const metric = plan.timeline.elements.find((item) => item.kind === 'metric');
    assert.ok(metric.unit && !/^\d+$/.test(String(metric.text || '').trim()), `${template} metric not bare number`);
    if (template === 'ppt-steps') {
      assert.notEqual(title.text, el(plan.timeline, 'step-title-1')?.text);
    } else {
      assert.notEqual(title.text, el(plan.timeline, 'card-title-1')?.text);
      assert.match(title.text, /vs/i);
    }
  }
});

test('T-56 AC4: business vs sketch share geometry/fonts but differ visually and in motion', () => {
  for (const [template, shot] of [['ppt-steps', stepsShot(4)], ['ppt-compare-cards', compareShot(3)]]) {
    const business = planOf(shot, { style: 'business' });
    const sketch = planOf(shot, { style: 'sketch' });
    assert.ok(business && sketch);
    const geometry = (tl) => new Map(tl.elements.map((item) => [item.id, {
      x: item.x, y: item.y, w: item.w, h: item.h,
      fontSize: item.style?.fontSize, lineHeight: item.style?.lineHeight, kind: item.kind,
    }]));
    assert.deepEqual(geometry(business.timeline), geometry(sketch.timeline), `${template} same scale/geometry`);
    assert.notEqual(business.timeline.background.color, sketch.timeline.background.color);
    const animationSet = (tl) => [...new Set(tl.elements.flatMap((item) => [item.animation, item.emphasis].filter(Boolean)))].sort();
    assert.notDeepEqual(animationSet(business.timeline), animationSet(sketch.timeline));
    assert.notDeepEqual(business.timeline.transition, sketch.timeline.transition);
    assert.ok(business.timeline.elements.some((item) => item.exitAnimation === 'fade'));
    assert.ok(sketch.timeline.elements.some((item) => item.exitAnimation === 'fade'));
    const cardId = 'card-1';
    const bCard = el(business.timeline, cardId);
    const sCard = el(sketch.timeline, cardId);
    const tokens = ppt.PPT_TOKENS;
    if (template === 'ppt-steps') {
      assert.equal(bCard.style.fill, tokens.colors.business.cardTop);
      assert.equal(bCard.style.fillEnd, tokens.colors.business.cardBottom);
      assert.equal(bCard.style.border, tokens.colors.business.cardBorder);
      assert.equal(bCard.style.borderWidth, 1);
      assert.equal(bCard.style.radius, tokens.radius.card);
      assert.equal(bCard.style.shadow, true);
      assert.equal(sCard.style.fill, tokens.colors.sketch.cardTop);
      assert.notEqual(sCard.style.shadow, true);
    } else {
      assert.equal(bCard.style.fill, tokens.colors.business.neutralCard);
      assert.equal(bCard.style.border, tokens.colors.business.neutralBorder);
      assert.equal(bCard.style.radius, tokens.radius.card);
      assert.equal(sCard.style.fill, tokens.colors.sketch.neutralCard);
      assert.notEqual(sCard.style.shadow, true);
    }
  }
  const comparePlan = planOf(compareShot(3));
  const tl = comparePlan.timeline;
  const a = el(tl, 'card-1');
  const b = el(tl, 'card-2');
  const tokens = ppt.PPT_TOKENS.colors.business;
  assert.equal(a.style.fill, tokens.neutralCard);
  assert.equal(a.style.border, tokens.neutralBorder);
  assert.equal(a.style.borderWidth, 1);
  assert.equal(b.style.fill, tokens.nowCardTop);
  assert.equal(b.style.border, tokens.nowCardBorder);
  assert.equal(b.style.borderWidth, 2);
  assert.ok(b.style.glow, 'B card has soft glow');
  assert.notEqual(el(tl, 'card-title-1').style.color, el(tl, 'card-title-2').style.color);
  assert.notEqual(el(tl, 'card-points-1-1').style.color, el(tl, 'card-points-2-1').style.color);
  assert.equal(el(tl, 'badge-1').style.fill, tokens.neutralBadgeFill);
  assert.equal(el(tl, 'badge-2').style.fill, tokens.nowBadgeFill);
  assert.equal(el(tl, 'card-tag-1').text, '以前');
  assert.equal(el(tl, 'card-tag-2').text, '现在');
  assert.equal(el(tl, 'vs').style.border, tokens.vsBorder);
  assert.ok(el(tl, 'card-points-1-1').style.bulletColor);
  assert.equal(ppt.planPptStoryboard(projectFor([stepsShot(3)]), stepsShot(3), { shotId: 'shot_steps_3', start: 0, end: 12 }, {
    style: 'auto', motionLevel: 'rich', seed: 5, resolution: '1080p',
  }).timeline.style, 'business');
});

test('T-56 AC5: entrance timing, stagger, hold, active card range, connectors and VS', () => {
  for (const [template, shot, maxEntrance] of [
    ['ppt-steps', stepsShot(4), 7],
    ['ppt-steps', stepsShot(5), 7],
    ['ppt-compare-cards', compareShot(4), 5],
  ]) {
    const plan = planOf(shot, { end: 14 });
    assert.ok(plan, `${template} plans for timing`);
    const tl = plan.timeline;
    assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
    const groups = new Map();
    for (const item of tl.elements) {
      if (typeof item.group !== 'number') continue;
      const list = groups.get(item.group) || [];
      list.push(item);
      groups.set(item.group, list);
      assert.ok(item.hold >= 1.2, `${item.id} hold ${item.hold} >= 1.2`);
    }
    for (const [group, list] of groups) {
      const sorted = [...list].sort((x, y) => x.at - y.at);
      for (let index = 1; index < sorted.length; index++) {
        const delta = sorted[index].at - sorted[index - 1].at;
        assert.ok(delta >= 0.149 && delta <= 0.401, `${template} group ${group} stagger ${delta.toFixed(3)}`);
      }
    }
    const entranceEnd = Math.max(...tl.elements.map((item) => item.at + item.duration));
    assert.ok(entranceEnd <= maxEntrance + 0.01, `${template} entrance end ${entranceEnd} <= ${maxEntrance}`);
    for (const item of tl.elements.filter((entry) => entry.emphasis)) {
      assert.ok(item.emphasisAt !== undefined && item.emphasisDuration > 0);
    }
  }

  const stepsPlan = planOf(stepsShot(4), { end: 14 });
  const tl = stepsPlan.timeline;
  const cards = cardsOf(tl);
  assert.equal(cards.length, 4);
  const rails = tl.elements.filter((item) => /^step-rail-\d+$/.test(item.id)).sort((a, b) => a.y - b.y);
  assert.equal(rails.length, 4, 'one active rail per step card');
  for (let index = 0; index < cards.length; index++) {
    const card = cards[index];
    assert.ok(card.activeFrom !== undefined && card.activeTo !== undefined, `${card.id} has active range`);
    assert.ok(card.activeTo > card.activeFrom);
    if (index < cards.length - 1) {
      assert.ok(Math.abs(card.activeTo - cards[index + 1].at) <= 0.05, `activeTo meets next card at ${card.activeTo} vs ${cards[index + 1].at}`);
    } else {
      assert.ok(card.activeTo >= tl.window.duration - 0.05);
    }
    assert.equal(rails[index].activeFrom, card.activeFrom);
    assert.equal(rails[index].activeTo, card.activeTo);
    assert.equal(rails[index].style.fill, ppt.PPT_TOKENS.colors.business.accent);
  }
  const arrows = tl.elements.filter((item) => /^arrow-\d+$/.test(item.id)).sort((a, b) => a.y - b.y);
  assert.equal(arrows.length, 3);
  for (let index = 0; index < arrows.length; index++) {
    const arrow = arrows[index];
    assert.ok(['path-draw', 'arrow-draw'].includes(arrow.animation));
    assert.equal(arrow.animation, 'path-draw', 'business connectors use path-draw');
    const badge = el(tl, `badge-${index + 1}`);
    const centerX = arrow.x + arrow.w / 2;
    const badgeCenter = badge.x + badge.w / 2;
    assert.ok(Math.abs(centerX - badgeCenter) <= 8, `connector aligned with badge axis (${centerX} vs ${badgeCenter})`);
    assert.ok(arrow.y >= cards[index].y + cards[index].h - 1 && arrow.y + arrow.h <= cards[index + 1].y + 1);
  }
  const comparePlan = planOf(compareShot(3), { end: 14 });
  const ctl = comparePlan.timeline;
  assert.ok(['path-draw', 'scale-in', 'stamp'].includes(el(ctl, 'vs').animation));
  assert.equal(el(ctl, 'vs').animation, 'path-draw', 'business VS uses path-draw');

  const basic = planOf(stepsShot(4), { motionLevel: 'basic' });
  assert.ok(basic);
  const allowedBasic = new Set(['none', 'fade', 'slide-up', 'slide-left', 'slide-right']);
  for (const item of basic.timeline.elements) {
    assert.ok(allowedBasic.has(item.animation), `basic animation ${item.animation}`);
    if (item.emphasis) assert.ok(allowedBasic.has(item.emphasis), `basic emphasis ${item.emphasis}`);
  }
  assert.equal(validateTimeline(basic.timeline).ok, true);
});

test('T-56 AC6: all ratios/resolutions and 2-5 steps / 2-4 points pass validation without overflow', () => {
  const longSteps = {
    id: 'shot_long_steps',
    purpose: '方法',
    text: '第一步，先把 3 个核心目标写清楚并确认每个指标是否可以量化。第二步，用 AI storyboard 做一个小样验证核心假设和边界条件。第三步，复盘数据并放大有效动作，持续迭代。第四步，把有效动作写成清单并重复执行，避免遗漏。第五步，每周检查结果，持续优化流程。',
    visual: '',
    seconds: 10,
  };
  const longCompare = {
    id: 'shot_long_compare',
    purpose: '案例',
    text: '以前是手工排期，标题要写两次才敢发布，配图要等设计师半天，发布还要盯时间，复盘全凭感觉；现在是内容产线，一次脚本拆成多个镜头，AI 自动生成 3 种分镜，定时发布到抖音和视频号，数据回流自动复盘。',
    visual: '',
    seconds: 10,
  };
  for (const ratio of ['9:16', '16:9', '1:1']) {
    for (const resolution of ['720p', '1080p']) {
      for (const [template, shot, expectedCount] of [
        ['ppt-steps', stepsShot(2), 2],
        ['ppt-steps', stepsShot(3), 3],
        ['ppt-steps', stepsShot(4), 4],
        ['ppt-steps', stepsShot(5), 5],
        ['ppt-steps', longSteps, 5],
        ['ppt-compare-cards', compareShot(2), 2],
        ['ppt-compare-cards', compareShot(3), 3],
        ['ppt-compare-cards', compareShot(4), 4],
        ['ppt-compare-cards', longCompare, 4],
      ]) {
        const plan = planOf(shot, { ratio, resolution });
        assert.ok(plan, `${template} ${ratio}/${resolution} ${shot.id} plans`);
        const tl = plan.timeline;
        const result = validateTimeline(tl);
        assert.equal(result.ok, true, `${template} ${ratio}/${resolution} ${shot.id}: ${JSON.stringify(result.issues)}`);
        assert.equal(tl.width, ratio === '16:9' ? (resolution === '720p' ? 1280 : 1920) : (resolution === '720p' ? 720 : 1080));
        assert.equal(tl.height, ratio === '9:16' ? (resolution === '720p' ? 1280 : 1920) : ratio === '1:1' ? (resolution === '720p' ? 720 : 1080) : (resolution === '720p' ? 720 : 1080));
        const area = safeArea(ratio, resolution);
        for (const item of tl.elements) {
          if (item.safe === false) continue;
          assert.ok(item.x >= area.margin - 1 && item.y >= area.margin - 1, `${item.id} margin`);
          assert.ok(item.x + item.w <= tl.width - area.margin + 1 && item.y + item.h <= tl.height - area.margin + 1, `${item.id} bounds`);
          assert.ok(item.y + item.h <= area.subtitle.y + 1, `${item.id} above subtitles`);
          if (item.kind === 'text') {
            assert.ok(Array.isArray(item.textLines) && item.textLines.length > 0, `${item.id} wrapped lines`);
            for (const line of item.textLines) assert.ok(typeof line === 'string' && line.length > 0);
          }
        }
        if (template === 'ppt-steps') {
          const extracted = ppt.extractSteps(shot.text);
          const expectedDetails = extracted.filter((step) => !step.detailHidden).length;
          const titles = tl.elements.filter((item) => /^step-title-/.test(item.id));
          const details = tl.elements.filter((item) => /^step-detail-/.test(item.id));
          assert.equal(titles.length, expectedCount, `${ratio}/${resolution} ${shot.id} keeps every step title`);
          assert.equal(details.length, expectedDetails, `${ratio}/${resolution} ${shot.id} keeps every non-duplicate step detail`);
          for (const detail of details) {
            assert.ok(
              !titles.some((title) => title.text === detail.text),
              `${ratio}/${resolution} ${shot.id} ${detail.id} must not repeat its title`,
            );
          }
        } else {
          const cards = ppt.extractCompare(shot.text).length;
          assert.equal(cards, 2);
          for (let index = 1; index <= 2; index++) {
            const points = tl.elements.filter((item) => new RegExp(`^card-points-${index}-\\d+$`).test(item.id));
            assert.ok(points.length >= 2 && points.length <= 4, `${ratio}/${resolution} card ${index} points ${points.length}`);
          }
        }
      }
    }
  }
});

test('T-56 AC6: old projects re-plan to template v2; disabled/off paths stay unchanged', () => {
  const steps = stepsShot(3);
  const compare = compareShot(2);
  const project = projectFor([steps, compare]);
  project.media = {
    illustrations: [
      {
        shotId: steps.id, kind: 'ppt-steps', template: 'ppt-steps', scene: 'ppt-steps', sceneName: '流程步骤',
        labels: ['旧'], expression: '', start: 0.9, end: 7.8,
        timeline: { version: 1, meta: { template: 'ppt-steps' }, elements: [] },
      },
    ],
  };
  const timings = timingsFromShots(project, 0.32);
  const base = planPerShot(project, timings, { mode: 'per-shot', count: 2, expressions: true, leadIn: 0.9 });
  const replaced = ppt.withPptStoryboards(base, project, timings, {
    enabled: true, style: 'auto', motionLevel: 'rich', resolution: '1080p',
  });
  const pptPlans = replaced.filter((plan) => plan.kind && String(plan.kind).startsWith('ppt-') && plan.timeline);
  assert.ok(pptPlans.length >= 1);
  for (const plan of pptPlans) {
    assert.equal(plan.timeline.meta.templateVersion, 3);
    assert.ok(el(plan.timeline, 'title').style.fontSize >= 64);
  }
  const disabled = ppt.withPptStoryboards(base, project, timings, {
    enabled: false, style: 'auto', motionLevel: 'rich', resolution: '1080p',
  });
  assert.deepEqual(disabled, base);
  const motionOff = ppt.withPptStoryboards(base, project, timings, {
    enabled: true, style: 'auto', motionLevel: 'off', resolution: '1080p',
  });
  assert.deepEqual(motionOff, base);
});

test('T-56 AC8: template version bumps cache keys and element counts stay bounded', () => {
  const stepsPlan = planOf(stepsShot(5));
  const comparePlan = planOf(compareShot(4));
  assert.ok(stepsPlan && comparePlan);
  assert.equal(stepsPlan.timeline.meta.templateVersion, 3);
  assert.equal(comparePlan.timeline.meta.templateVersion, 3);
  const stepsV1 = { ...stepsPlan.timeline, meta: { ...stepsPlan.timeline.meta, templateVersion: 1 } };
  assert.notEqual(motionTimelineKey(stepsPlan.timeline, 'engine-v1'), motionTimelineKey(stepsV1, 'engine-v1'));
  const compareV0 = { ...comparePlan.timeline, meta: { ...comparePlan.timeline.meta, templateVersion: undefined } };
  assert.notEqual(motionTimelineKey(comparePlan.timeline, 'engine-v1'), motionTimelineKey(compareV0, 'engine-v1'));
  assert.ok(stepsPlan.timeline.elements.length <= 34, `steps elements ${stepsPlan.timeline.elements.length} <= 34`);
  assert.ok(comparePlan.timeline.elements.length <= 22, `compare elements ${comparePlan.timeline.elements.length} <= 22`);
});

const runPreview = (timeline, outFile, font) => {
  const timelineFile = `${outFile}.timeline.json`;
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  return spawnSync(python, [
    engine, '--timeline', timelineFile, '--preview', outFile,
    '--width', String(timeline.width), '--height', String(timeline.height),
    '--fps', String(timeline.fps || 25),
    ...(font ? ['--font-file', font] : []),
  ], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
};
const inspectPython = (code, args) => {
  const result = spawnSync(python, ['-c', code, ...args], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout.trim());
};
const previewTimeline = (elements, extra = {}) => ({
  version: 1, projectId: 'prj_style', shotId: 'shot_style', kind: 'ppt-steps', style: 'business',
  motionLevel: 'rich', width: 240, height: 360, fps: 25, seed: 3,
  window: { start: 0, end: 1, duration: 1 }, background: { color: '#101216' },
  meta: { template: 'ppt-steps', templateVersion: 2 },
  elements,
  ...extra,
});

test('T-56 AC4/AC5: motion engine renders new style fields and keeps old defaults', { skip: skipEngine, timeout: 120_000 }, () => {
  const dir = makeTmp('devflow-ppt-v2-engine-');
  const font = fontFile();
  const base = {
    layer: 2, at: 0, duration: 0.1, hold: 1, animation: 'none', safe: true,
  };
  const timeline = previewTimeline([
    {
      ...base, id: 'grad-card', kind: 'shape', layer: 2, x: 20, y: 20, w: 160, h: 100,
      style: {
        fill: '#1E232B', fillEnd: '#181C22', border: '#FFFFFF1A', borderWidth: 2,
        radius: 18, shadow: true, shadowColor: '#00000059', shadowBlur: 12, shadowOffsetY: 4,
        activeBorder: '#FF5A3C', activeBorderWidth: 2,
      },
      activeFrom: 0, activeTo: 1,
    },
    {
      ...base, id: 'hidden-rail', kind: 'shape', layer: 3, x: 210, y: 20, w: 8, h: 60,
      style: { fill: '#00FF00', radius: 3 }, activeFrom: 0, activeTo: 0.2,
    },
    {
      ...base, id: 'visible-rail', kind: 'shape', layer: 4, x: 20, y: 30, w: 6, h: 80,
      style: { fill: '#FF5A3C', radius: 3 }, activeFrom: 0, activeTo: 1,
    },
    {
      ...base, id: 'bullet-text', kind: 'text', layer: 5, x: 40, y: 140, w: 180, h: 64,
      text: '第一行 第二行', textLines: ['第一行', '第二行'],
      style: { fontSize: 18, lineHeight: 1.5, color: '#FFFFFF', bulletColor: '#FF5A3C', bulletInset: 20 },
    },
    {
      ...base, id: 'metric-unit', kind: 'metric', layer: 6, x: 130, y: 220, w: 100, h: 50,
      value: 4, unit: '步', text: '4 步',
      style: { fontSize: 34, unitFontSize: 18, color: '#FFFFFF' },
    },
    {
      ...base, id: 'pill', kind: 'badge', layer: 7, x: 30, y: 290, w: 84, h: 32,
      text: '现在',
      style: { fill: '#FF5A3C', color: '#14161A', fontSize: 14, shape: 'pill', radius: 16, border: '#FFFFFF1A', borderWidth: 2 },
    },
  ], {
    background: { color: '#101216', glow: { color: '#FF5A3C', alpha: 0.06 } },
  });
  const out = path.join(dir, 'style.png');
  const res = runPreview(timeline, out, font);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  const pixelData = inspectPython([
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'def px(x, y): return list(im.getpixel((x, y)))',
    'def accent_count(box):',
    '    x0,y0,x1,y1 = box',
    '    n = 0',
    '    for y in range(y0, y1):',
    '        for x in range(x0, x1):',
    '            r,g,b = im.getpixel((x, y))',
    '            if r > 180 and g < 150 and b < 120: n += 1',
    '    return n',
    'print(json.dumps({',
    '  "top": px(100, 32), "bottom": px(100, 108),',
    '  "edge": px(100, 20), "hiddenRail": px(214, 50),',
    '  "shadow": px(100, 125), "bgCorner": px(235, 345),',
    '  "bulletFirst": accent_count((42, 145, 58, 175)),',
    '  "bulletSecondLeft": accent_count((42, 195, 58, 225)),',
    '  "pillCorner": px(31, 291), "pillCenter": px(72, 306),',
    '}))',
  ].join('\n'), [out]);
  assert.notDeepEqual(pixelData.top, pixelData.bottom, `gradient top/bottom differ: ${JSON.stringify(pixelData)}`);
  assert.ok(pixelData.top[2] > pixelData.bottom[2] || pixelData.top[1] > pixelData.bottom[1], 'card gradient is lighter at top');
  assert.notDeepEqual(pixelData.edge, pixelData.bgCorner, 'active border visible');
  assert.ok(pixelData.edge[0] > pixelData.edge[2] + 20 || pixelData.edge[0] > 80, `active border warm accent: ${JSON.stringify(pixelData.edge)}`);
  assert.deepEqual(pixelData.hiddenRail, pixelData.bgCorner, `expired active element is hidden: ${JSON.stringify(pixelData.hiddenRail)} vs ${JSON.stringify(pixelData.bgCorner)}`);
  assert.notDeepEqual(pixelData.shadow, pixelData.bgCorner, 'shadow changes pixels below card');
  assert.ok(pixelData.bulletFirst > 0, 'bullet dot pixels exist on first line');
  assert.equal(pixelData.bulletSecondLeft, 0, 'bullet dot only on first line');
  assert.notDeepEqual(pixelData.pillCorner, pixelData.pillCenter, 'pill corners are rounded');
  assert.ok(pixelData.pillCenter[0] > 150 && pixelData.pillCenter[1] < 150, 'pill fill is accent');

  // lineHeight and metric unit both affect real pixels.
  const textOnly = (lineHeight) => previewTimeline([
    { ...base, id: 'text', kind: 'text', layer: 2, x: 20, y: 20, w: 200, h: 180, text: '第一行第二行第三行第四行', textLines: ['第一行', '第二行', '第三行', '第四行'], style: { fontSize: 24, lineHeight, color: '#FFFFFF' } },
  ]);
  const lh10 = path.join(dir, 'lh10.png');
  const lh15 = path.join(dir, 'lh15.png');
  assert.equal(runPreview(textOnly(1.0), lh10, font).status, 0);
  assert.equal(runPreview(textOnly(1.5), lh15, font).status, 0);
  const bboxCode = [
    'import sys, json',
    'from PIL import Image',
    'def bbox(file):',
    '    im = Image.open(file).convert("RGB")',
    '    pts = [(x, y) for y in range(im.height) for x in range(im.width) if sum(im.getpixel((x, y))) > 600]',
    '    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]',
    '    return [min(xs), min(ys), max(xs), max(ys)] if pts else None',
    'print(json.dumps([bbox(sys.argv[1]), bbox(sys.argv[2])]))',
  ].join('\n');
  const [b1, b2] = inspectPython(bboxCode, [lh10, lh15]);
  assert.ok(b2[3] > b1[3] + 8, `lineHeight 1.5 second line sits lower: ${JSON.stringify([b1, b2])}`);
  const metricOnly = (unit) => previewTimeline([
    { ...base, id: 'metric', kind: 'metric', layer: 2, x: 20, y: 20, w: 200, h: 80, value: 4, ...(unit ? { unit: '步', text: '4 步' } : {}), style: { fontSize: 36, ...(unit ? { unitFontSize: 20 } : {}), color: '#FFFFFF' } },
  ]);
  const mNo = path.join(dir, 'metric-no-unit.png');
  const mYes = path.join(dir, 'metric-unit.png');
  assert.equal(runPreview(metricOnly(false), mNo, font).status, 0);
  assert.equal(runPreview(metricOnly(true), mYes, font).status, 0);
  const [m1, m2] = inspectPython(bboxCode, [mNo, mYes]);
  assert.ok((m2[2] - m2[0]) > (m1[2] - m1[0]) + 8, `metric unit adds width: ${JSON.stringify([m1, m2])}`);
});

test('T-56 AC4: planned business vs sketch previews render visibly different pixels', { skip: skipEngine, timeout: 120_000 }, () => {
  const dir = makeTmp('devflow-ppt-v2-preview-');
  const font = fontFile();
  for (const [template, shot] of [['ppt-steps', stepsShot(4)], ['ppt-compare-cards', compareShot(3)]]) {
    const business = planOf(shot, { resolution: '720p', style: 'business' });
    const sketch = planOf(shot, { resolution: '720p', style: 'sketch' });
    assert.ok(business && sketch);
    const outA = path.join(dir, `${template}-business.png`);
    const outB = path.join(dir, `${template}-sketch.png`);
    const resA = runPreview(business.timeline, outA, font);
    const resB = runPreview(sketch.timeline, outB, font);
    assert.equal(resA.status, 0, `${resA.stdout}\n${resA.stderr}`);
    assert.equal(resB.status, 0, `${resB.stdout}\n${resB.stderr}`);
    const shaA = createHash('sha256').update(fs.readFileSync(outA)).digest('hex');
    const shaB = createHash('sha256').update(fs.readFileSync(outB)).digest('hex');
    assert.notEqual(shaA, shaB, `${template} business vs sketch images differ`);
    const diff = inspectPython([
      'import sys, json',
      'from PIL import Image, ImageChops',
      'a = Image.open(sys.argv[1]).convert("RGB")',
      'b = Image.open(sys.argv[2]).convert("RGB")',
      'd = ImageChops.difference(a, b)',
      'bbox = d.getbbox()',
      'px = sum(1 for p in d.getdata() if p != (0, 0, 0))',
      'print(json.dumps({"size": a.size, "bbox": bbox, "diffPixels": px}))',
    ].join('\n'), [outA, outB]);
    assert.equal(diff.size[0], 720);
    assert.equal(diff.size[1], 1280);
    assert.ok(diff.diffPixels > 50_000, `${template} style pixel diff ${diff.diffPixels}`);
  }
});
