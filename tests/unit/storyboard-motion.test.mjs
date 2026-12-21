/**
 * T-48: storyboard timeline planning (hand-drawn layered manifest + custom
 * Ken Burns) and frame-sequence cache/render orchestration with an injected
 * engine runner.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  motionTimelineKey,
  safeArea,
  validateTimeline,
} from '../../backend/src/motion-spec.ts';
import {
  motionRenderTimeoutMs,
  planMotionTimeline,
  renderStoryboardMotion,
} from '../../backend/src/storyboard-motion.ts';
import {
  illustrationEngine,
  illustrationSize,
  renderIllustrationLayers,
} from '../../backend/src/illustration.ts';

const roots = [];
const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  return dir;
};

after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const effective = (overrides = {}) => ({
  lipSync: 'auto',
  motion: 'rich',
  motionStyle: 'auto',
  pptStoryboard: true,
  ...overrides,
});

const project = () => ({
  id: 'prj_motion',
  title: '动效测试',
  ratio: '9:16',
  subtitleStyle: 'impact',
  script: {
    title: '动效测试',
    shots: [
      { id: 'shot_1', purpose: '方法', text: '第一步，先写目标。第二步，再做小样。第三步，复盘再放大。', visual: '', seconds: 5 },
    ],
  },
  media: {},
  renderOverrides: {},
});

const illustration = (overrides = {}) => ({
  shotId: 'shot_1',
  scene: 'steps',
  sceneName: '台阶',
  labels: ['先做', '再做'],
  expression: 'smile',
  start: 0.9,
  end: 5.5,
  url: '/media/projects/prj_motion/illustration-1.png',
  ...overrides,
});

const makeLayers = (rootDir) => {
  const dir = path.join(rootDir, 'shot-1.layers');
  fs.mkdirSync(dir, { recursive: true });
  for (const file of ['base.png', 'character.png', 'stairs.png', 'label-0.png', 'label-1.png']) {
    fs.writeFileSync(path.join(dir, file), Buffer.from(`png-${file}`));
  }
  const manifest = {
    version: 1,
    scene: 'steps',
    base: { file: 'base.png', width: 720, height: 1280 },
    elements: [
      { id: 'character', kind: 'character', file: 'character.png', x: 420, y: 620, w: 180, h: 360 },
      { id: 'stairs', kind: 'prop', file: 'stairs.png', x: 90, y: 760, w: 420, h: 280 },
      { id: 'label-0', kind: 'text', file: 'label-0.png', x: 180, y: 560, w: 120, h: 44, text: '先做', labelIndex: 0 },
      { id: 'label-1', kind: 'text', file: 'label-1.png', x: 480, y: 520, w: 120, h: 44, text: '再做', labelIndex: 1 },
    ],
  };
  return { dir, manifest };
};

test('planMotionTimeline is deterministic and builds hand-drawn background/character/elements', async () => {
  const rootDir = makeTmp('devflow-storyboard-plan-');
  const { dir, manifest } = makeLayers(rootDir);
  const input = {
    project: project(),
    illustration: illustration(),
    timing: { shotId: 'shot_1', start: 0, end: 6 },
    effective: effective(),
    layers: manifest,
    layersDir: dir,
    resolution: '720p',
  };
  const first = await planMotionTimeline(input);
  const second = await planMotionTimeline(input);
  assert.ok(first);
  assert.deepEqual(first, second, 'same input yields an identical timeline');
  assert.equal(first.kind, 'hand-drawn');
  assert.equal(first.style, 'sketch');
  assert.equal(first.motionLevel, 'rich');
  assert.equal(first.width, 720);
  assert.equal(first.height, 1280);
  assert.deepEqual(first.window, { start: 0.9, end: 5.5, duration: 4.6 });
  assert.ok(first.elements.some((item) => item.kind === 'background' && item.asset === 'base.png'));
  const character = first.elements.find((item) => item.kind === 'character');
  assert.ok(character, 'character layer is part of the timeline');
  assert.equal(character.asset, 'character.png');
  const stairs = first.elements.find((item) => item.id === 'stairs');
  assert.ok(stairs);
  assert.equal(stairs.asset, 'stairs.png');
  assert.equal(stairs.animation, 'wipe', 'rich mode uses the scene element animation mapping');
  assert.ok(first.elements.filter((item) => item.id.startsWith('label-')).length >= 2);
  assert.equal(validateTimeline(first).ok, true);

  const basic = await planMotionTimeline({ ...input, effective: effective({ motion: 'basic' }) });
  assert.ok(basic);
  assert.equal(basic.motionLevel, 'basic');
  const basicStairs = basic.elements.find((item) => item.id === 'stairs');
  assert.ok(['none', 'fade', 'slide-up', 'slide-left', 'slide-right'].includes(basicStairs.animation));
  assert.ok(!basic.elements.some((item) => ['path-draw', 'arrow-draw', 'count-up', 'highlight', 'underline'].includes(item.animation)));

  assert.notEqual(
    motionTimelineKey(first, 'engine-v1'),
    motionTimelineKey(await planMotionTimeline({ ...input, illustration: illustration({ labels: ['别的', '标签'] }) }), 'engine-v1'),
    'changing labels invalidates the key',
  );
  assert.notEqual(
    motionTimelineKey(first, 'engine-v1'),
    motionTimelineKey(await planMotionTimeline({ ...input, effective: effective({ motionStyle: 'business' }) }), 'engine-v1'),
    'changing style invalidates the key',
  );

  const off = await planMotionTimeline({ ...input, effective: effective({ motion: 'off' }) });
  assert.equal(off, null, 'motion=off plans no timeline');
});

test('custom uploads get a Ken Burns timeline with transition and motion-level effect differences', async () => {
  const rootDir = makeTmp('devflow-storyboard-custom-');
  const sourceFile = path.join(rootDir, 'custom.png');
  fs.writeFileSync(sourceFile, Buffer.from('custom'));
  const customIllustration = illustration({
    shotId: 'shot_1',
    scene: 'custom',
    sceneName: '自定义',
    labels: [],
    custom: true,
    kind: 'custom',
    url: '/media/projects/prj_motion/custom-shot_1.png',
  });
  const input = {
    project: project(),
    illustration: customIllustration,
    timing: { shotId: 'shot_1', start: 0, end: 6 },
    effective: effective(),
    sourceFile,
    resolution: '720p',
  };
  const rich = await planMotionTimeline(input);
  assert.ok(rich);
  assert.equal(rich.kind, 'custom');
  assert.equal(rich.elements.length, 1);
  const element = rich.elements[0];
  assert.equal(element.kind, 'image');
  assert.equal(element.asset, 'custom.png', 'custom timeline stores a relative basename, not an absolute host path');
  assert.match(rich.meta.sourceHash, /^[0-9a-f]{64}$/, 'custom timeline records the source content sha256');
  assert.ok(element.kenBurns, 'custom timeline carries Ken Burns parameters');
  assert.ok(element.kenBurns.toScale >= element.kenBurns.fromScale);
  assert.ok(rich.transition && rich.transition.in && rich.transition.out);
  assert.equal(validateTimeline(rich).ok, true);

  // Replacing the uploaded image changes meta.sourceHash and the cache key.
  fs.writeFileSync(sourceFile, Buffer.from('custom-replaced-content'));
  const replaced = await planMotionTimeline(input);
  assert.ok(replaced);
  assert.notEqual(replaced.meta.sourceHash, rich.meta.sourceHash);
  assert.notEqual(motionTimelineKey(replaced, 'engine-v1'), motionTimelineKey(rich, 'engine-v1'));

  const basic = await planMotionTimeline({ ...input, effective: effective({ motion: 'basic' }) });
  assert.ok(basic);
  const basicElement = basic.elements[0];
  const richEffects = new Set([element.animation, element.emphasis, rich.transition.in, rich.transition.out].filter(Boolean));
  const basicEffects = new Set([basicElement.animation, basicElement.emphasis, basic.transition?.in, basic.transition?.out].filter(Boolean));
  assert.ok(richEffects.size >= basicEffects.size);
  assert.ok(['fade', 'slide-up', 'slide-left', 'slide-right', 'scale-in'].includes(basicElement.animation));
  assert.ok(!['path-draw', 'arrow-draw', 'count-up', 'highlight', 'underline'].includes(basicElement.animation));

  const business = await planMotionTimeline({ ...input, effective: effective({ motionStyle: 'business' }) });
  const sketch = await planMotionTimeline({ ...input, effective: effective({ motionStyle: 'sketch' }) });
  assert.ok(business && sketch);
  assert.equal(business.style, 'business');
  assert.equal(sketch.style, 'sketch');
  assert.notDeepEqual(business.transition, sketch.transition, 'business/sketch use different transition sets');
});

test('hand-drawn timelines fit the safe content box on 9:16 / 16:9 / 1:1 and are validated in production', { skip: illustrationEngine().ready ? false : 'requires stick illustration engine' }, async () => {
  const rootDir = makeTmp('devflow-storyboard-safe-');
  const specs = [];
  const ratios = ['9:16', '16:9', '1:1'];
  for (const ratio of ratios) {
    for (const scene of ['bridge', 'steps', 'bulb']) {
      const size = illustrationSize(ratio, '720p');
      specs.push({
        scene,
        ratio,
        out: path.join(rootDir, `${scene}-${ratio.replace(':', 'x')}.png`),
        width: size.width,
        height: size.height,
        labels: ['先做', '再做'],
        expression: 'smile',
        seed: 7,
      });
    }
  }
  const rendered = await renderIllustrationLayers(specs);
  const byOut = new Map(rendered.map((item) => [item.out, item]));
  for (const spec of specs) {
    const manifest = byOut.get(spec.out).manifest;
    const proj = { ...project(), ratio: spec.ratio };
    const timeline = await planMotionTimeline({
      project: proj,
      illustration: illustration({ scene: spec.scene, end: 5.5 }),
      timing: { shotId: 'shot_1', start: 0, end: 6 },
      effective: effective(),
      layers: manifest,
      layersDir: `${spec.out}.layers`,
      resolution: '720p',
      width: spec.width,
      height: spec.height,
    });
    assert.ok(timeline, `${spec.scene} ${spec.ratio} plans a safe timeline`);
    const validation = validateTimeline(timeline);
    assert.equal(validation.ok, true, `${spec.scene} ${spec.ratio}: ${JSON.stringify(validation.issues)}`);
    const area = safeArea(spec.ratio, '720p');
    const background = timeline.elements.find((item) => item.kind === 'background');
    assert.ok(background, 'background element exists');
    assert.ok(background.w >= 1 && background.h >= 1, 'base plate has valid size');
    if (spec.ratio !== '9:16') {
      assert.ok(background.w < spec.width, `${spec.ratio} base plate does not stay full canvas`);
      assert.ok(background.h < spec.height, `${spec.ratio} base plate height fits safe box`);
    } else {
      assert.ok(background.w <= spec.width && background.h <= spec.height, '9:16 base plate is not upscaled');
    }
    for (const item of timeline.elements) {
      if (item.safe === false) continue;
      assert.ok(item.x >= area.margin, `${item.id} left margin`);
      assert.ok(item.y >= area.margin, `${item.id} top margin`);
      assert.ok(item.x + item.w <= area.canvas.width - area.margin, `${item.id} right margin`);
      assert.ok(item.y + item.h <= area.subtitle.y, `${item.id} above subtitle`);
      assert.equal(
        [area.title, area.pip, area.subtitle].some((zone) => item.x < zone.x + zone.w && item.x + item.w > zone.x && item.y < zone.y + zone.h && item.y + item.h > zone.y),
        false,
        `${spec.scene} ${spec.ratio} ${item.id} does not intrude a safe zone`,
      );
    }
  }
});

test('custom source replacement produces a new cache key and does not reuse old frames', async () => {
  const rootDir = makeTmp('devflow-storyboard-custom-cache-');
  const cacheRoot = path.join(rootDir, 'frames-cache');
  const sourceFile = path.join(rootDir, 'custom.png');
  const fontFile = path.join(rootDir, 'font.ttf');
  fs.writeFileSync(fontFile, Buffer.from('font-bytes'));
  fs.writeFileSync(sourceFile, Buffer.from('image-v1'));
  const input = {
    project: project(),
    illustration: illustration({
      shotId: 'shot_1', scene: 'custom', sceneName: '自定义', labels: [],
      custom: true, kind: 'custom', url: '/media/projects/prj_motion/custom-shot_1.png',
    }),
    timing: { shotId: 'shot_1', start: 0, end: 6 },
    effective: effective(),
    sourceFile,
    resolution: '720p',
  };
  const fake = fakeEngine();
  const renderArgs = {
    projectId: 'prj_motion', shotId: 'shot_1', layersDir: rootDir,
    width: 720, height: 1280, fps: 25, fontFile, cacheRoot, runEngine: fake.runEngine,
  };
  const firstTimeline = await planMotionTimeline(input);
  const first = await renderStoryboardMotion({ ...renderArgs, timeline: firstTimeline });
  assert.equal(first.cached, false);
  const hit = await renderStoryboardMotion({ ...renderArgs, timeline: firstTimeline });
  assert.equal(hit.cached, true);
  assert.equal(fake.calls, 1);

  fs.writeFileSync(sourceFile, Buffer.from('image-v2-replaced'));
  const replacedTimeline = await planMotionTimeline(input);
  assert.notEqual(replacedTimeline.meta.sourceHash, firstTimeline.meta.sourceHash);
  const replaced = await renderStoryboardMotion({ ...renderArgs, timeline: replacedTimeline });
  assert.equal(replaced.cached, false, 're-uploaded custom image must not reuse the old frame cache');
  assert.notEqual(replaced.key, first.key);
  assert.equal(fake.calls, 2);
});

test('motionRenderTimeoutMs adapts for 1080p long shots, respects min/cap and is passed to the engine', async () => {
  const long1080 = timelineFixture();
  long1080.width = 1080;
  long1080.height = 1920;
  long1080.window = { start: 0, end: 11.5, duration: 11.5 };
  const long720 = { ...long1080, width: 720, height: 1280 };
  const budget1080 = motionRenderTimeoutMs(long1080, 1080, 1920);
  const budget720 = motionRenderTimeoutMs(long720, 720, 1280);
  assert.ok(budget1080 >= 150_000, `1080p 11.5s shot budget ${budget1080} should be >= 150s`);
  assert.ok(budget1080 <= 300_000, 'budget capped at 300s');
  assert.ok(budget720 >= 60_000 && budget720 < budget1080, '720p budget is smaller than 1080p but >= min');
  const huge = { ...long1080, window: { start: 0, end: 60, duration: 60 } };
  assert.equal(motionRenderTimeoutMs(huge, 1080, 1920), 300_000, 'very long shots cap at 300s');
  const short = timelineFixture();
  assert.equal(motionRenderTimeoutMs(short, 360, 640), 60_000, 'short shots keep the 60s minimum');

  const rootDir = makeTmp('devflow-storyboard-timeout-budget-');
  const cacheRoot = path.join(rootDir, 'frames-cache');
  const fontFile = path.join(rootDir, 'font.ttf');
  fs.writeFileSync(fontFile, Buffer.from('font-bytes'));
  let observedBudget = 0;
  const fake = fakeEngine();
  const timeline = timelineFixture();
  timeline.style = 'business';
  const result = await renderStoryboardMotion({
    projectId: 'prj_motion', shotId: 'shot_1', timeline,
    width: 1080, height: 1920, fps: 25, fontFile, cacheRoot,
    runEngine: async (input) => {
      observedBudget = input.timeoutMs;
      return fake.runEngine({ ...input, fps: 25, width: 360, height: 640 });
    },
  });
  assert.ok(result);
  assert.equal(observedBudget, motionRenderTimeoutMs(timeline, 1080, 1920));
  assert.ok(observedBudget >= 60_000);

  let explicitBudget = 0;
  await renderStoryboardMotion({
    projectId: 'prj_motion', shotId: 'shot_1', timeline: { ...timeline, seed: 99 },
    width: 1080, height: 1920, fps: 25, fontFile, cacheRoot, timeoutMs: 1234,
    runEngine: async (input) => {
      explicitBudget = input.timeoutMs;
      return fake.runEngine({ ...input, fps: 25, width: 360, height: 640 });
    },
  });
  assert.equal(explicitBudget, 1234, 'explicit timeoutMs override is still honored');
});

test('concurrent renderStoryboardMotion calls keep deterministic results and coalesce identical keys', async () => {
  const rootDir = makeTmp('devflow-storyboard-parallel-');
  const cacheRoot = path.join(rootDir, 'frames-cache');
  const fontFile = path.join(rootDir, 'font.ttf');
  fs.writeFileSync(fontFile, Buffer.from('font-bytes'));
  let calls = 0;
  const runEngine = async ({ outDir, timeline, fps }) => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    fs.mkdirSync(outDir, { recursive: true });
    const frames = Math.max(1, Math.round(timeline.window.duration * fps));
    for (let index = 1; index <= frames; index++) {
      fs.writeFileSync(path.join(outDir, `frame-${String(index).padStart(5, '0')}.png`), Buffer.from(`seed-${timeline.seed}-frame-${index}`));
    }
  };
  const base = {
    projectId: 'prj_motion', shotId: 'shot_1',
    width: 360, height: 640, fps: 25, fontFile, cacheRoot, runEngine,
  };
  const [a, b, c] = await Promise.all([
    renderStoryboardMotion({ ...base, timeline: timelineFixture(11) }),
    renderStoryboardMotion({ ...base, timeline: timelineFixture(12) }),
    renderStoryboardMotion({ ...base, timeline: timelineFixture(13) }),
  ]);
  assert.equal(calls, 3, 'distinct timelines render concurrently');
  assert.notEqual(a.key, b.key);
  assert.notEqual(b.key, c.key);
  assert.equal(a.cached, false);
  assert.equal(b.cached, false);
  assert.equal(c.cached, false);
  assert.equal(fs.readFileSync(path.join(a.dir, 'frame-00001.png'), 'utf8'), 'seed-11-frame-1');
  assert.equal(fs.readFileSync(path.join(c.dir, 'frame-00002.png'), 'utf8'), 'seed-13-frame-2');

  const [hitA, hitB] = await Promise.all([
    renderStoryboardMotion({ ...base, timeline: timelineFixture(11) }),
    renderStoryboardMotion({ ...base, timeline: timelineFixture(11) }),
  ]);
  assert.equal(calls, 3, 'cached identical timelines invoke no engine');
  assert.equal(hitA.cached, true);
  assert.equal(hitB.cached, true);
  assert.equal(hitA.dir, a.dir);

  const coalesceRoot = path.join(rootDir, 'frames-cache-coalesce');
  let coalescedCalls = 0;
  const slowRun = async ({ outDir, timeline, fps }) => {
    coalescedCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 30));
    fs.mkdirSync(outDir, { recursive: true });
    const frames = Math.max(1, Math.round(timeline.window.duration * fps));
    for (let index = 1; index <= frames; index++) {
      fs.writeFileSync(path.join(outDir, `frame-${String(index).padStart(5, '0')}.png`), Buffer.from(`coalesced-${index}`));
    }
  };
  const [co1, co2] = await Promise.all([
    renderStoryboardMotion({ ...base, timeline: timelineFixture(21), cacheRoot: coalesceRoot, runEngine: slowRun }),
    renderStoryboardMotion({ ...base, timeline: timelineFixture(21), cacheRoot: coalesceRoot, runEngine: slowRun }),
  ]);
  assert.equal(coalescedCalls, 1, 'same key in-flight coalesces to one engine run');
  assert.equal(co1.key, co2.key);
  assert.equal(co1.cached, false);
  assert.equal(co2.cached, true);
});

test('renderStoryboardMotion rejects invalid timelines before spawning or caching', async () => {
  const rootDir = makeTmp('devflow-storyboard-invalid-');
  const cacheRoot = path.join(rootDir, 'frames-cache');
  const invalid = timelineFixture();
  invalid.elements.push({
    id: 'bad-card', kind: 'shape', layer: 2, x: 10, y: 560, w: 200, h: 60,
    at: 0.2, duration: 0.4, hold: 2, animation: 'fade', safe: true,
  });
  let calls = 0;
  await assert.rejects(
    () => renderStoryboardMotion({
      projectId: 'prj_motion',
      shotId: 'shot_1',
      timeline: invalid,
      width: 360,
      height: 640,
      fps: 25,
      cacheRoot,
      runEngine: async () => { calls += 1; },
    }),
    /校验失败/,
  );
  assert.equal(calls, 0);
  assert.equal(fs.existsSync(cacheRoot) && fs.readdirSync(cacheRoot).length > 0, false);
});

const fakeEngine = () => {
  let calls = 0;
  return {
    get calls() { return calls; },
    async runEngine({ outDir, timeline, fps, width, height }) {
      calls += 1;
      fs.mkdirSync(outDir, { recursive: true });
      const frames = Math.max(1, Math.round(timeline.window.duration * fps));
      for (let index = 1; index <= frames; index++) {
        fs.writeFileSync(path.join(outDir, `frame-${String(index).padStart(5, '0')}.png`), Buffer.from(`fake-frame-${index}`));
      }
      fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify({ frames, fps, width, height }));
    },
  };
};

const timelineFixture = (seed = 3) => ({
  version: 1,
  projectId: 'prj_motion',
  shotId: 'shot_1',
  kind: 'hand-drawn',
  style: 'sketch',
  motionLevel: 'rich',
  width: 360,
  height: 640,
  fps: 25,
  seed,
  window: { start: 0, end: 2, duration: 2 },
  background: { color: '#ffffff' },
  transition: { in: 'fade', out: 'fade' },
  elements: [
    {
      id: 'bg',
      kind: 'background',
      layer: 0,
      x: 0,
      y: 0,
      w: 360,
      h: 640,
      at: 0,
      duration: 0.1,
      hold: 2,
      animation: 'none',
      safe: false,
    },
  ],
  meta: { scene: 'steps', labels: ['先做', '再做'], expression: 'smile' },
});

test('renderStoryboardMotion caches frames, invalidates on timeline change, and skips null timelines', async () => {
  const rootDir = makeTmp('devflow-storyboard-render-');
  const cacheRoot = path.join(rootDir, 'frames-cache');
  const fontFile = path.join(rootDir, 'font.ttf');
  fs.writeFileSync(fontFile, Buffer.from('font-bytes'));
  const fake = fakeEngine();
  const baseInput = {
    projectId: 'prj_motion',
    shotId: 'shot_1',
    timeline: timelineFixture(),
    layersDir: rootDir,
    width: 360,
    height: 640,
    fps: 25,
    fontFile,
    cacheRoot,
    runEngine: fake.runEngine,
  };
  const first = await renderStoryboardMotion(baseInput);
  assert.equal(first.cached, false);
  assert.equal(first.frames, 50);
  assert.equal(fake.calls, 1);
  assert.ok(fs.existsSync(path.join(first.dir, 'frame-00001.png')));
  assert.ok(fs.existsSync(path.join(first.dir, 'meta.json')));
  assert.deepEqual(fs.readdirSync(cacheRoot).filter((name) => name.startsWith('.tmp-')), []);

  const second = await renderStoryboardMotion({ ...baseInput, runEngine: fake.runEngine });
  assert.equal(second.cached, true);
  assert.equal(second.dir, first.dir);
  assert.equal(second.key, first.key);
  assert.equal(fake.calls, 1, 'cache hit does not re-run the engine');

  const changed = await renderStoryboardMotion({
    ...baseInput,
    timeline: timelineFixture(9),
    runEngine: fake.runEngine,
  });
  assert.equal(changed.cached, false);
  assert.notEqual(changed.key, first.key);
  assert.equal(fake.calls, 2);

  const nullResult = await renderStoryboardMotion({ ...baseInput, timeline: null, runEngine: fake.runEngine });
  assert.equal(nullResult, null, 'motion=off never invokes the engine');
  assert.equal(fake.calls, 2);
});

test('renderStoryboardMotion times out a hanging engine, cleans staging and leaves no final entry', { timeout: 10_000 }, async () => {
  const rootDir = makeTmp('devflow-storyboard-timeout-');
  const cacheRoot = path.join(rootDir, 'frames-cache');
  const fontFile = path.join(rootDir, 'font.ttf');
  fs.writeFileSync(fontFile, Buffer.from('font-bytes'));
  const started = Date.now();
  await assert.rejects(
    () => renderStoryboardMotion({
      projectId: 'prj_motion',
      shotId: 'shot_1',
      timeline: timelineFixture(),
      layersDir: rootDir,
      width: 360,
      height: 640,
      fps: 25,
      fontFile,
      cacheRoot,
      timeoutMs: 100,
      runEngine: () => new Promise(() => {}),
    }),
    /超时/,
  );
  assert.ok(Date.now() - started < 5000, 'timeout is bounded');
  const entries = fs.existsSync(cacheRoot) ? fs.readdirSync(cacheRoot) : [];
  assert.deepEqual(entries.filter((name) => name.startsWith('.tmp-')), [], 'staging dir is removed after timeout');
  assert.equal(entries.filter((name) => !name.startsWith('.tmp-')).length, 0, 'no broken final cache dir after timeout');
});

test('renderStoryboardMotion cleans staging directories and leaves no final entry when the engine fails', async () => {
  const rootDir = makeTmp('devflow-storyboard-fail-');
  const cacheRoot = path.join(rootDir, 'frames-cache');
  const fontFile = path.join(rootDir, 'font.ttf');
  fs.writeFileSync(fontFile, Buffer.from('font-bytes'));
  const runEngine = async ({ outDir }) => {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'frame-00001.png'), Buffer.from('partial'));
    throw new Error('engine blew up');
  };
  await assert.rejects(
    () => renderStoryboardMotion({
      projectId: 'prj_motion',
      shotId: 'shot_1',
      timeline: timelineFixture(),
      layersDir: rootDir,
      width: 360,
      height: 640,
      fps: 25,
      fontFile,
      cacheRoot,
      runEngine,
    }),
    /engine blew up/,
  );
  const entries = fs.existsSync(cacheRoot) ? fs.readdirSync(cacheRoot) : [];
  assert.deepEqual(entries.filter((name) => name.startsWith('.tmp-')), [], 'staging dir is removed');
  assert.equal(entries.filter((name) => !name.startsWith('.tmp-')).length, 0, 'no broken final cache dir');
});
