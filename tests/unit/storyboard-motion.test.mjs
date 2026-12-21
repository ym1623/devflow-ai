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
  validateTimeline,
} from '../../backend/src/motion-spec.ts';
import {
  planMotionTimeline,
  renderStoryboardMotion,
} from '../../backend/src/storyboard-motion.ts';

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
  assert.ok(element.kenBurns, 'custom timeline carries Ken Burns parameters');
  assert.ok(element.kenBurns.toScale >= element.kenBurns.fromScale);
  assert.ok(rich.transition && rich.transition.in && rich.transition.out);
  assert.equal(validateTimeline(rich).ok, true);

  const basic = await planMotionTimeline({ ...input, effective: effective({ motion: 'basic' }) });
  assert.ok(basic);
  const basicElement = basic.elements[0];
  const richEffects = new Set([element.animation, element.emphasis, rich.transition.in, rich.transition.out].filter(Boolean));
  const basicEffects = new Set([basicElement.animation, basicElement.emphasis, basic.transition?.in, basic.transition?.out].filter(Boolean));
  assert.ok(richEffects.size >= basicEffects.size);
  assert.ok(['fade', 'slide-up', 'slide-left', 'slide-right', 'scale-in'].includes(basicElement.animation));
  assert.ok(!['path-draw', 'arrow-draw', 'count-up', 'highlight', 'underline'].includes(basicElement.animation));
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
