/**
 * T-48/T-51: MotionTimeline pure helpers — safe areas, text wrapping,
 * timeline validation, sentence segmentation, timing rules, seed and cache key.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildElementTimings,
  measureTextWidth,
  motionSeed,
  motionTimelineKey,
  resolveMotionStyle,
  safeArea,
  sentenceSegments,
  validateTimeline,
  wrapElementText,
} from '../../backend/src/motion-spec.ts';
import { titleLayout } from '../../backend/src/media.ts';

const validTimeline = () => ({
  version: 1,
  projectId: 'prj_test',
  shotId: 'shot_1',
  kind: 'ppt-steps',
  style: 'business',
  motionLevel: 'rich',
  width: 1080,
  height: 1920,
  fps: 25,
  seed: 7,
  window: { start: 0, end: 4, duration: 4 },
  background: { color: '#101216' },
  transition: { in: 'fade', out: 'fade' },
  meta: { template: 'ppt-steps' },
  elements: [
    {
      id: 'bg',
      kind: 'background',
      layer: 0,
      x: 0,
      y: 0,
      w: 1080,
      h: 1920,
      at: 0,
      duration: 0.1,
      hold: 4,
      animation: 'none',
      safe: false,
    },
    {
      id: 'card',
      kind: 'shape',
      layer: 1,
      x: 260,
      y: 540,
      w: 360,
      h: 200,
      at: 0.2,
      duration: 0.4,
      hold: 2.4,
      animation: 'slide-up',
      safe: true,
      text: '标题',
      textLines: ['标题'],
      style: { fontSize: 24 },
    },
  ],
});

test('safeArea reserves title, full PiP (built-in+driver union) and 3-line subtitle bands', () => {
  const a = safeArea('9:16', '1080p');
  assert.equal(a.canvas.width, 1080);
  assert.equal(a.canvas.height, 1920);
  assert.equal(a.subtitleLines, 3);
  assert.equal(a.subtitleLineHeight, Math.ceil(a.subtitleFontSize * 1.25));
  assert.equal(a.subtitle.y, 1920 - a.subtitleMargin - a.subtitleLineHeight * 3);
  assert.ok(a.subtitle.y < 1560, 'subtitle safe area must start above the old single-margin line');
  assert.ok(a.pip.x <= 1080 - 216 - 30);
  assert.equal(a.title.right, titleLayout('9:16', '1080p').right);
  assert.ok(a.title.bottom > a.title.y);
  assert.ok(a.subtitle.bottom >= 1920);

  // Driver photo PiP at 720p 9:16 is 144x256 at x=556,y=64 (bottom 320).
  const portrait = safeArea('9:16', '720p');
  const driverPip = { x: 556, y: 64, w: 144, h: 256 };
  assert.ok(portrait.pip.x <= driverPip.x && portrait.pip.y <= driverPip.y);
  assert.ok(portrait.pip.x + portrait.pip.w >= driverPip.x + driverPip.w);
  assert.ok(portrait.pip.y + portrait.pip.h >= driverPip.y + driverPip.h);

  // Wide/square safe areas cover both built-in (4:3) and driver PiP boxes.
  for (const ratio of ['16:9', '1:1']) {
    for (const resolution of ['720p', '1080p']) {
      const area = safeArea(ratio, resolution);
      const width = area.canvas.width;
      const height = area.canvas.height;
      const margin = Math.round(width * 0.028);
      const builtinW = Math.round(width * (ratio === '16:9' ? 0.115 : 0.17));
      const builtinH = Math.round(builtinW * 4 / 3);
      const builtinX = width - builtinW - margin;
      const builtinY = Math.round(height * 0.055);
      const driverW = Math.round(width * (ratio === '16:9' ? 0.15 : 0.20));
      const driverH = Math.round(driverW * height / width);
      const driverX = width - driverW - margin;
      const driverY = Math.round(height * 0.05);
      for (const box of [
        { x: builtinX, y: builtinY, w: builtinW, h: builtinH },
        { x: driverX, y: driverY, w: driverW, h: driverH },
      ]) {
        assert.ok(area.pip.x <= box.x, `${ratio}/${resolution} pip.x covers ${JSON.stringify(box)}`);
        assert.ok(area.pip.y <= box.y, `${ratio}/${resolution} pip.y covers ${JSON.stringify(box)}`);
        assert.ok(area.pip.x + area.pip.w >= box.x + box.w - 1, `${ratio}/${resolution} pip right covers`);
        assert.ok(area.pip.y + area.pip.h >= box.y + box.h, `${ratio}/${resolution} pip bottom covers`);
      }
    }
  }

  const wide = safeArea('16:9', '720p');
  assert.deepEqual({ w: wide.canvas.width, h: wide.canvas.height }, { w: 1280, h: 720 });
  assert.equal(wide.title.right, titleLayout('16:9', '720p').right);
  assert.ok(wide.pip.x <= 1280 - Math.round(1280 * 0.20) - Math.round(1280 * 0.028));
  assert.ok(wide.pip.y < wide.subtitle.y);

  const square = safeArea('1:1', '1080p');
  assert.equal(square.canvas.width, 1080);
  assert.equal(square.canvas.height, 1080);
  assert.equal(square.subtitle.y, 1080 - square.subtitleMargin - square.subtitleLineHeight * 3);
});

test('validateTimeline rejects elements intruding title, PiP, 3-line subtitle bands and 4% margins', () => {
  assert.equal(validateTimeline(validTimeline()).ok, true);

  const withElement = (element) => {
    const timeline = validTimeline();
    timeline.elements.push(element);
    return validateTimeline(timeline);
  };
  const baseElement = {
    kind: 'shape',
    layer: 2,
    at: 0.4,
    duration: 0.3,
    hold: 2,
    animation: 'fade',
  };

  const title = withElement({ ...baseElement, id: 'bad-title', x: 100, y: 110, w: 140, h: 36 });
  assert.equal(title.ok, false);
  assert.ok(title.issues.some((issue) => issue.code === 'safe_area_overlap' && issue.elementId === 'bad-title'));

  const pip = withElement({ ...baseElement, id: 'bad-pip', x: 900, y: 150, w: 80, h: 60 });
  assert.ok(pip.issues.some((issue) => issue.code === 'safe_area_overlap' && issue.elementId === 'bad-pip'));

  const subtitle = withElement({ ...baseElement, id: 'bad-subtitle', x: 200, y: 1500, w: 240, h: 60 });
  assert.ok(subtitle.issues.some((issue) => issue.code === 'safe_area_overlap' && issue.elementId === 'bad-subtitle'));

  const subtitle3Line = withElement({ ...baseElement, id: 'bad-subtitle-3line', x: 200, y: 1350, w: 240, h: 40 });
  assert.ok(subtitle3Line.issues.some((issue) => issue.code === 'safe_area_overlap' && issue.elementId === 'bad-subtitle-3line'));

  const margin = withElement({ ...baseElement, id: 'bad-margin', x: 8, y: 600, w: 60, h: 60 });
  assert.ok(margin.issues.some((issue) => issue.code === 'safe_margin' && issue.elementId === 'bad-margin'));

  const textOverflow = withElement({
    ...baseElement,
    id: 'bad-text',
    kind: 'text',
    x: 220,
    y: 600,
    w: 120,
    h: 40,
    text: '这是一段非常长的无法容纳的文本',
    textLines: ['这是一段非常长的无法容纳的文本'],
    style: { fontSize: 28 },
  });
  assert.ok(textOverflow.issues.some((issue) => issue.code === 'text_overflow' && issue.elementId === 'bad-text'));

  const outOfBounds = withElement({ ...baseElement, id: 'bad-bounds', x: 1000, y: 600, w: 200, h: 80 });
  assert.ok(outOfBounds.issues.some((issue) => issue.elementId === 'bad-bounds'));
});

test('element timings keep 0.15-0.4s group stagger, <=1.0s key alignment and >=1.2s hold', () => {
  const text = '第一步，先写目标。第二步，再做小样。第三步，复盘。';
  const segs = sentenceSegments(text, 9);
  assert.equal(segs.length, 3);
  assert.equal(segs[0].start, 0);
  assert.ok(Math.abs(segs[segs.length - 1].end - 9) < 0.01);
  for (const seg of segs) assert.ok(seg.end - seg.start >= 0.4, 'each sentence lasts at least 0.4s');

  const built = buildElementTimings(
    [
      { id: 'step-1', key: true, group: 0 },
      { id: 'step-1-detail', group: 0 },
      { id: 'step-2', key: true, group: 1 },
      { id: 'step-3', key: true, group: 2 },
    ],
    segs,
    { start: 0.9, end: 8.8, level: 'rich' },
  );
  assert.deepEqual(built.issues, []);
  const byId = new Map(built.timings.map((item) => [item.id, item]));
  const stagger = byId.get('step-1-detail').at - byId.get('step-1').at;
  assert.ok(stagger >= 0.15 && stagger <= 0.4, `group stagger ${stagger} should be 0.15-0.40`);
  assert.ok(Math.abs(byId.get('step-1').at - segs[0].start) <= 1.0);
  assert.ok(Math.abs(byId.get('step-2').at - segs[1].start) <= 1.0);
  assert.ok(Math.abs(byId.get('step-3').at - segs[2].start) <= 1.0);
  for (const item of built.timings) assert.ok(item.hold >= 1.2, `${item.id} hold ${item.hold} >= 1.2`);

  const short = buildElementTimings(
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    sentenceSegments('只有一句很短的话。', 1.0),
    { start: 0, end: 1.0, level: 'basic' },
  );
  assert.ok(short.issues.length > 0, 'short windows report issues instead of silently violating holds');

  // More than three siblings in one group must all be distinct and spaced 0.15-0.4s.
  const six = buildElementTimings(
    Array.from({ length: 6 }, (_, index) => ({ id: `g${index}`, group: 0 })),
    sentenceSegments('第一步，先写目标。第二步，再做小样。第三步，复盘放大。', 9),
    { start: 0.9, end: 8.8, level: 'rich' },
  );
  assert.deepEqual(six.issues, []);
  const sorted = [...six.timings].sort((x, y) => x.at - y.at);
  assert.equal(new Set(sorted.map((item) => item.at)).size, 6, 'all six siblings have distinct start times');
  for (let index = 1; index < sorted.length; index++) {
    const delta = sorted[index].at - sorted[index - 1].at;
    assert.ok(delta >= 0.15 && delta <= 0.4, `sibling stagger ${delta} in 0.15-0.4s`);
  }
  for (const item of sorted) assert.ok(item.hold >= 1.2, `${item.id} hold ${item.hold} >= 1.2`);

  const collapsed = validTimeline();
  collapsed.elements.push(
    { ...baseShape('g-a'), group: 1, at: 1.0 },
    { ...baseShape('g-b'), group: 1, at: 1.0 },
  );
  const collapsedResult = validateTimeline(collapsed);
  assert.ok(collapsedResult.issues.some((issue) => issue.code === 'stagger_out_of_range'));

  function baseShape(id) {
    return {
      id,
      kind: 'shape',
      layer: 2,
      x: 200,
      y: 700,
      w: 100,
      h: 80,
      at: 1.0,
      duration: 0.3,
      hold: 2,
      animation: 'fade',
      safe: true,
    };
  }
});

test('same seed produces identical timeline; seed/style/kind change cache key', () => {
  const keyOf = (seed = 1, style = 'sketch', kind = 'hand-drawn') => {
    const timeline = validTimeline();
    timeline.seed = seed;
    timeline.style = style;
    timeline.kind = kind;
    return motionTimelineKey(timeline, 'engine-v1');
  };
  assert.equal(keyOf(), keyOf());
  assert.notEqual(keyOf(1), keyOf(2));
  assert.notEqual(keyOf(1, 'sketch'), keyOf(1, 'business'));
  assert.notEqual(keyOf(1, 'sketch', 'hand-drawn'), keyOf(1, 'sketch', 'ppt-steps'));
  assert.match(keyOf(), /^[0-9a-f]{32,64}$/);

  assert.equal(resolveMotionStyle('auto', 'ppt-steps'), 'business');
  assert.equal(resolveMotionStyle('auto', 'ppt-compare-cards'), 'business');
  assert.equal(resolveMotionStyle('auto', 'hand-drawn'), 'sketch');
  assert.equal(resolveMotionStyle('auto', 'custom'), 'sketch');
  assert.equal(resolveMotionStyle('business', 'hand-drawn'), 'business');

  const seedA = motionSeed('prj_1', 'shot_1', 'hand-drawn', ['先做', '再做'], 'smile', 'sketch');
  const seedB = motionSeed('prj_1', 'shot_1', 'hand-drawn', ['先做', '再做'], 'smile', 'sketch');
  assert.equal(seedA, seedB);
  assert.equal(Number.isInteger(seedA), true);
  assert.notEqual(seedA, motionSeed('prj_1', 'shot_2', 'hand-drawn', ['先做', '再做'], 'smile', 'sketch'));
  assert.notEqual(seedA, motionSeed('prj_1', 'shot_1', 'hand-drawn', ['不同'], 'smile', 'sketch'));
});

test('long Chinese/English/number text wraps and truncates within box', () => {
  const longZh = '第一步先把目标写清楚，然后做一个小样，最后复盘再放大，持续迭代才能看见复利。';
  const zh = wrapElementText(longZh, { width: 180, height: 120, fontSize: 24, maxLines: 3 });
  assert.ok(zh.length > 0 && zh.length <= 3);
  for (const line of zh) assert.ok(measureTextWidth(line, 24) <= 180, `line overflows: ${line}`);
  assert.ok(zh[zh.length - 1].endsWith('…'), 'truncated text ends with an ellipsis');

  const longEn = 'AI storyboard motion 1234567890 supercalifragilisticexpialidocious 2026 end';
  const en = wrapElementText(longEn, { width: 160, height: 80, fontSize: 20, maxLines: 2 });
  assert.ok(en.length > 0 && en.length <= 2);
  for (const line of en) assert.ok(measureTextWidth(line, 20) <= 160, `line overflows: ${line}`);
  assert.ok(en[en.length - 1].endsWith('…'));

  const short = wrapElementText('三个步骤', { width: 400, height: 120, fontSize: 24, maxLines: 3 });
  assert.deepEqual(short, ['三个步骤']);
  assert.deepEqual(wrapElementText('   ', { width: 100, height: 40, fontSize: 20, maxLines: 2 }), []);
});

test('validateTimeline honors optional style.lineHeight and active ranges while keeping old timelines compatible', () => {
  const withText = (style, extra = {}) => {
    const timeline = validTimeline();
    const element = {
      id: 'lh-text', kind: 'text', layer: 3, x: 220, y: 600, w: 300, h: 66,
      at: 0.4, duration: 0.3, hold: 2, animation: 'fade', safe: true,
      text: '第一行 第二行', textLines: ['第一行', '第二行'], style,
      ...extra,
    };
    timeline.elements.push(element);
    return timeline;
  };
  const legacy = withText({ fontSize: 24 });
  assert.equal(validateTimeline(legacy).ok, true, 'default lineHeight 1.35 still passes old timeline');
  const tall = withText({ fontSize: 24, lineHeight: 1.5 });
  const tallResult = validateTimeline(tall);
  assert.equal(tallResult.ok, false);
  assert.ok(tallResult.issues.some((issue) => issue.code === 'text_overflow' && issue.elementId === 'lh-text'));
  const tallerBox = withText({ fontSize: 24, lineHeight: 1.5 });
  tallerBox.elements.at(-1).h = 72;
  assert.equal(validateTimeline(tallerBox).ok, true, 'lineHeight 1.5 passes when box is tall enough');
  const badLh = withText({ fontSize: 24, lineHeight: 0.4 });
  assert.ok(validateTimeline(badLh).issues.some((issue) => issue.code === 'invalid_line_height'));
  const badActive = withText({ fontSize: 24 }, { activeFrom: 2, activeTo: 1 });
  assert.ok(validateTimeline(badActive).issues.some((issue) => issue.code === 'invalid_active_range'));
});
