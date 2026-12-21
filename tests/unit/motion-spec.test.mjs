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

test('safeArea matches media.ts title/PiP/subtitle zones', () => {
  const a = safeArea('9:16', '1080p');
  assert.equal(a.canvas.width, 1080);
  assert.equal(a.canvas.height, 1920);
  assert.equal(a.subtitle.y, 1560);
  assert.ok(a.pip.x <= 1080 - 216 - 30);
  assert.equal(a.title.right, titleLayout('9:16', '1080p').right);
  assert.ok(a.title.bottom > a.title.y);
  assert.ok(a.subtitle.bottom >= 1920);

  const wide = safeArea('16:9', '720p');
  assert.deepEqual({ w: wide.canvas.width, h: wide.canvas.height }, { w: 1280, h: 720 });
  assert.equal(wide.title.right, titleLayout('16:9', '720p').right);
  assert.ok(wide.pip.x <= 1280 - Math.round(1280 * 0.20) - Math.round(1280 * 0.028));
  assert.ok(wide.pip.y < wide.subtitle.y);

  const square = safeArea('1:1', '1080p');
  assert.equal(square.canvas.width, 1080);
  assert.equal(square.canvas.height, 1080);
  assert.equal(square.subtitle.y, 920);
});

test('validateTimeline rejects elements intruding title, PiP and subtitle bands', () => {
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

  const subtitle = withElement({ ...baseElement, id: 'bad-subtitle', x: 200, y: 1620, w: 240, h: 60 });
  assert.ok(subtitle.issues.some((issue) => issue.code === 'safe_area_overlap' && issue.elementId === 'bad-subtitle'));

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
