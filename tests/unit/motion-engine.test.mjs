/**
 * T-48: motion-engine.py CLI contract — frames = round(duration*fps), real
 * pixel changes, baked window alpha transition, deterministic output,
 * count-up/arrow/highlight/wipe effects, and invalid input leaves no artifacts.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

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

const pythonCandidates = () => {
  const list = [
    process.env.VOICESTAGE_PYTHON,
    path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'pyenv', 'bin', 'python'),
    'python3',
    'python',
  ].filter(Boolean);
  return [...new Set(list)];
};

const findPython = () => {
  for (const candidate of pythonCandidates()) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL, numpy; print("ok")'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};

const python = findPython();
const skip = python ? false : 'requires Python with Pillow and numpy';

const makeFontFile = (dir) => {
  const candidates = [
    'C:/Windows/Fonts/msyh.ttc',
    'C:/Windows/Fonts/simhei.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  const fallback = path.join(dir, 'font.ttf');
  fs.writeFileSync(fallback, Buffer.from('not-a-real-font'));
  return fallback;
};

const timelineFixture = () => ({
  version: 1,
  projectId: 'prj_engine',
  shotId: 'shot_engine',
  kind: 'ppt-steps',
  style: 'business',
  motionLevel: 'rich',
  width: 360,
  height: 640,
  fps: 25,
  seed: 5,
  window: { start: 0, end: 2, duration: 2 },
  background: { color: '#101216' },
  transition: { in: 'fade', out: 'fade' },
  meta: { template: 'ppt-steps', labels: ['目标', '小样'] },
  elements: [
    {
      id: 'bg', kind: 'background', layer: 0, x: 0, y: 0, w: 360, h: 640,
      at: 0, duration: 0.1, hold: 2, animation: 'none', safe: false,
      style: { fill: '#101216' },
    },
    {
      id: 'title', kind: 'text', layer: 5, x: 20, y: 20, w: 320, h: 50,
      at: 0, duration: 0.4, hold: 2, animation: 'wipe',
      text: '三步法', textLines: ['三步法'],
      style: { fontSize: 28, color: '#ffffff', bold: true },
    },
    {
      id: 'card-1', kind: 'shape', layer: 2, x: 20, y: 100, w: 140, h: 160,
      at: 0.3, duration: 0.4, hold: 2, animation: 'slide-up',
      style: { fill: '#1e293b', accent: '#ff5a3c' },
    },
    {
      id: 'card-2', kind: 'shape', layer: 2, x: 180, y: 100, w: 140, h: 160,
      at: 0.55, duration: 0.4, hold: 2, animation: 'fade',
      style: { fill: '#1e293b', accent: '#ff5a3c' },
    },
    {
      id: 'highlight', kind: 'shape', layer: 6, x: 25, y: 230, w: 130, h: 20,
      at: 0.8, duration: 0.4, hold: 2, animation: 'highlight',
      style: { fill: '#ff5a3c' },
    },
    {
      id: 'metric', kind: 'metric', layer: 5, x: 200, y: 300, w: 120, h: 70,
      at: 0.5, duration: 0.5, hold: 2, animation: 'count-up', value: 128,
      style: { fontSize: 36, color: '#ffffff' },
    },
    {
      id: 'arrow', kind: 'arrow', layer: 3, x: 20, y: 420, w: 300, h: 40,
      at: 0.4, duration: 0.6, hold: 2, animation: 'arrow-draw',
      style: { color: '#ff5a3c', accent: '#ff5a3c' },
    },
    {
      id: 'underline', kind: 'line', layer: 5, x: 20, y: 80, w: 200, h: 6,
      at: 0.5, duration: 0.3, hold: 2, animation: 'underline',
      style: { color: '#ff5a3c' },
    },
  ],
});

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const runEngine = (timeline, outDir, fontFile) => {
  const dir = path.dirname(outDir);
  const timelineFile = path.join(dir, `${path.basename(outDir)}-timeline.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  return spawnSync(python, [
    engine,
    '--timeline', timelineFile,
    '--out-dir', outDir,
    '--width', String(timeline.width ?? 360),
    '--height', String(timeline.height ?? 640),
    '--fps', String(timeline.fps ?? 25),
    '--font-file', fontFile,
  ], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
};

test('motion engine renders deterministic frames with baked alpha transition and real element effects', { skip, timeout: 180_000 }, () => {
  const dir = makeTmp('devflow-motion-engine-');
  const fontFile = makeFontFile(dir);
  const timeline = timelineFixture();
  const outA = path.join(dir, 'out-a');
  const outB = path.join(dir, 'out-b');
  const resultA = runEngine(timeline, outA, fontFile);
  assert.equal(resultA.status, 0, `${resultA.stdout}\n${resultA.stderr}`);
  const resultB = runEngine(timeline, outB, fontFile);
  assert.equal(resultB.status, 0, `${resultB.stdout}\n${resultB.stderr}`);

  const framesA = fs.readdirSync(outA).filter((name) => /^frame-\d{5}\.png$/.test(name)).sort();
  const expected = Math.round(timeline.window.duration * timeline.fps);
  assert.equal(framesA.length, expected, `expected ${expected} frames, got ${framesA.length}`);
  const framesB = fs.readdirSync(outB).filter((name) => /^frame-\d{5}\.png$/.test(name)).sort();
  assert.equal(framesB.length, expected);
  assert.equal(sha256(path.join(outA, framesA[0])), sha256(path.join(outB, framesB[0])), 'frame 1 is deterministic');
  assert.equal(sha256(path.join(outA, framesA[25])), sha256(path.join(outB, framesB[25])), 'middle frame is deterministic');
  assert.equal(sha256(path.join(outA, framesA.at(-1))), sha256(path.join(outB, framesB.at(-1))), 'last frame is deterministic');

  const first = sha256(path.join(outA, framesA[0]));
  const middle = sha256(path.join(outA, framesA[25]));
  const last = sha256(path.join(outA, framesA.at(-1)));
  assert.notEqual(first, middle, 'first and middle frames differ');
  assert.notEqual(middle, last, 'middle and last frames differ (animation/fade-out)');

  // Check RGBA alpha: entrance frame has transparent pixels (baked fade-in),
  // stable middle frame is fully opaque.
  const inspect = spawnSync(python, ['-c', [
    'import sys',
    'from PIL import Image',
    'first = Image.open(sys.argv[1]).convert("RGBA")',
    'mid = Image.open(sys.argv[2]).convert("RGBA")',
    'assert first.size == (360, 640), first.size',
    'a_first = first.getchannel("A")',
    'a_mid = mid.getchannel("A")',
    'print(min(a_first.getdata()), max(a_first.getdata()), min(a_mid.getdata()), max(a_mid.getdata()))',
  ].join('\n'), path.join(outA, framesA[0]), path.join(outA, framesA[25])], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  assert.equal(inspect.status, 0, inspect.stderr);
  const [firstMin, firstMax, midMin, midMax] = inspect.stdout.trim().split(/\s+/).map(Number);
  assert.ok(firstMin < 255, `entrance frame should contain alpha < 255 (min=${firstMin}, max=${firstMax})`);
  assert.equal(midMin, 255, 'stable frame is fully opaque');
  assert.equal(midMax, 255);

  // meta.json is written and matches frame count.
  const meta = JSON.parse(fs.readFileSync(path.join(outA, 'meta.json'), 'utf8'));
  assert.equal(meta.frames, expected);
  assert.equal(meta.fps, 25);
});

test('motion engine static-frame reuse key is state-exact and disabled for sketch wobble', { skip, timeout: 30_000 }, () => {
  const script = [
    'import importlib.util, json, sys',
    'spec = importlib.util.spec_from_file_location("motion_engine", sys.argv[1])',
    'mod = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(mod)',
    'timeline = json.loads(sys.argv[2])',
    'a = mod.frame_state_key(timeline, 1.3, 360, 640, 25)',
    'b = mod.frame_state_key(timeline, 1.34, 360, 640, 25)',
    'c = mod.frame_state_key(timeline, 0.6, 360, 640, 25)',
    'sketch = dict(timeline)',
    'sketch["style"] = "sketch"',
    'print(json.dumps({"same": a == b, "diff": a != c, "sketch": mod.frame_state_key(sketch, 1.0, 360, 640, 25)}))',
  ].join('\n');
  const res = spawnSync(python, ['-c', script, engine, JSON.stringify(timelineFixture())], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout.trim());
  assert.equal(out.same, true, 'consecutive stable frames share the same state key (static frame reuse)');
  assert.equal(out.diff, true, 'animation frames keep distinct state keys');
  assert.equal(out.sketch, null, 'sketch wobble disables static frame reuse');
});

test('motion engine rejects invalid timelines with non-zero exit and no partial frames', { skip, timeout: 60_000 }, () => {
  const dir = makeTmp('devflow-motion-engine-bad-');
  const fontFile = makeFontFile(dir);
  const invalid = { version: 999, elements: 'not-an-array' };
  const outDir = path.join(dir, 'out-bad');
  const result = runEngine(invalid, outDir, fontFile);
  assert.notEqual(result.status, 0, 'invalid timeline must exit non-zero');
  const leftovers = fs.existsSync(outDir)
    ? fs.readdirSync(outDir).filter((name) => /^frame-|^meta\.json$/.test(name))
    : [];
  assert.deepEqual(leftovers, [], 'invalid timeline writes no frames/meta');
});

const runPreview = (timeline, outFile, fontFile) => {
  const dir = path.dirname(outFile);
  const timelineFile = path.join(dir, `${path.basename(outFile)}-timeline.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  return spawnSync(python, [
    engine, '--timeline', timelineFile, '--preview', outFile,
    '--width', String(timeline.width || 360),
    '--height', String(timeline.height || 640),
    '--fps', String(timeline.fps || 25),
    '--font-file', fontFile,
  ], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
};

test('motion engine renders visible business vs sketch style differences and vertical divider arrows', { skip, timeout: 120_000 }, () => {
  const dir = makeTmp('devflow-motion-style-');
  const fontFile = makeFontFile(dir);
  const base = timelineFixture();
  const businessFile = path.join(dir, 'business.png');
  const sketchFile = path.join(dir, 'sketch.png');
  const resBusiness = runPreview({ ...base, style: 'business' }, businessFile, fontFile);
  assert.equal(resBusiness.status, 0, `${resBusiness.stdout}\n${resBusiness.stderr}`);
  const resSketch = runPreview({ ...base, style: 'sketch' }, sketchFile, fontFile);
  assert.equal(resSketch.status, 0, `${resSketch.stdout}\n${resSketch.stderr}`);
  assert.notEqual(sha256(businessFile), sha256(sketchFile), 'business and sketch styles must render different pixels');

  const vertical = {
    version: 1,
    projectId: 'prj_engine', shotId: 'shot_arrow', kind: 'ppt-compare-cards', style: 'business',
    motionLevel: 'rich', width: 120, height: 160, fps: 25, seed: 1,
    window: { start: 0, end: 1, duration: 1 }, background: { color: '#101216' },
    meta: { template: 'ppt-compare-cards' },
    elements: [{
      id: 'divider', kind: 'arrow', layer: 2, x: 55, y: 30, w: 10, h: 90,
      at: 0, duration: 0.1, hold: 1, animation: 'none',
      style: { color: '#ff5a3c', accent: '#ff5a3c' },
    }],
  };
  const verticalPng = path.join(dir, 'vertical.png');
  const resVertical = runPreview(vertical, verticalPng, fontFile);
  assert.equal(resVertical.status, 0, `${resVertical.stdout}\n${resVertical.stderr}`);
  const inspect = spawnSync(python, ['-c', [
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'top = im.getpixel((60, 35))',
    'bottom = im.getpixel((60, 110))',
    'left_mid = im.getpixel((45, 75))',
    'print(json.dumps([top, bottom, left_mid]))',
  ].join('\n'), verticalPng], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(inspect.status, 0, inspect.stderr);
  const [top, bottom, leftMid] = JSON.parse(inspect.stdout.trim());
  assert.notDeepEqual(bottom, [16, 18, 22], `vertical arrow should draw down toward the bottom, got ${JSON.stringify(bottom)}`);
  assert.deepEqual(leftMid, [16, 18, 22], 'no horizontal bar should be drawn left of a vertical divider');
  assert.ok(top.some((channel, index) => channel !== [16, 18, 22][index]), `vertical arrow starts at the top, got ${JSON.stringify(top)}`);
});

test('sketch style grain/border is drawn above an opaque background asset', { skip, timeout: 60_000 }, () => {
  const dir = makeTmp('devflow-motion-style-overlay-');
  const fontFile = makeFontFile(dir);
  const bgFile = path.join(dir, 'opaque-white.png');
  const make = spawnSync(python, ['-c', [
    'import sys',
    'from PIL import Image',
    'Image.new("RGBA",(360,640),(255,255,255,255)).save(sys.argv[1])',
  ].join('\n'), bgFile], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(make.status, 0, make.stderr);
  const timeline = {
    version: 1, projectId: 'prj_style', shotId: 'shot_style', kind: 'hand-drawn', style: 'sketch',
    motionLevel: 'rich', width: 360, height: 640, fps: 25, seed: 5,
    window: { start: 0, end: 1, duration: 1 }, background: { color: '#fbf7ee' },
    meta: { scene: 'bulb' },
    elements: [
      { id: 'background', kind: 'background', layer: 0, x: 20, y: 40, w: 320, h: 560, at: 0, duration: 0.1, hold: 1, animation: 'none', asset: bgFile, safe: false },
      { id: 'title', kind: 'text', layer: 1, x: 40, y: 60, w: 200, h: 40, at: 0, duration: 0.1, hold: 1, animation: 'none', text: '手绘', textLines: ['手绘'], style: { fontSize: 20, color: '#111111', bold: true } },
    ],
  };
  const outFile = path.join(dir, 'sketch-over-base.png');
  const res = runPreview(timeline, outFile, fontFile);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  const inspect = spawnSync(python, ['-c', [
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'border = im.getpixel((7, 320))',
    'strip = [im.getpixel((x, y)) for x in range(8, 80, 2) for y in range(80, 560, 8)]',
    'nonwhite = sum(1 for p in strip if p != (255, 255, 255))',
    'print(json.dumps([border, nonwhite]))',
  ].join('\n'), outFile], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(inspect.status, 0, inspect.stderr);
  const [border, nonwhite] = JSON.parse(inspect.stdout.trim());
  assert.notDeepEqual(border, [255, 255, 255], `sketch border should be visible over opaque base, got ${JSON.stringify(border)}`);
  assert.ok(nonwhite > 0, `sketch grain/border should affect opaque base pixels, got ${nonwhite}`);
});

test('motion engine supports exit fade on elements', { skip, timeout: 60_000 }, () => {
  const dir = makeTmp('devflow-motion-exit-');
  const fontFile = makeFontFile(dir);
  const timeline = {
    version: 1, projectId: 'prj_engine', shotId: 'shot_exit', kind: 'ppt-steps', style: 'business',
    motionLevel: 'rich', width: 120, height: 160, fps: 25, seed: 2,
    window: { start: 0, end: 1, duration: 1 }, background: { color: '#101216' },
    meta: { template: 'ppt-steps' },
    elements: [{
      id: 'card', kind: 'shape', layer: 2, x: 20, y: 30, w: 70, h: 70,
      at: 0, duration: 0.1, hold: 1, animation: 'none', exitAnimation: 'fade',
      style: { fill: '#ff5a3c', accent: '#ff5a3c' },
    }],
  };
  const outDir = path.join(dir, 'out');
  const result = runEngine(timeline, outDir, fontFile);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const frames = fs.readdirSync(outDir).filter((name) => /^frame-\d{5}\.png$/.test(name)).sort();
  const inspect = spawnSync(python, ['-c', [
    'import sys, json',
    'from PIL import Image',
    'mid = Image.open(sys.argv[1]).convert("RGB").getpixel((55, 65))',
    'last = Image.open(sys.argv[2]).convert("RGB").getpixel((55, 65))',
    'print(json.dumps([mid, last]))',
  ].join('\n'), path.join(outDir, frames[10]), path.join(outDir, frames.at(-1))], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(inspect.status, 0, inspect.stderr);
  const [mid, last] = JSON.parse(inspect.stdout.trim());
  assert.deepEqual(mid, [255, 90, 60], `mid frame shows the card, got ${JSON.stringify(mid)}`);
  assert.notDeepEqual(last, [255, 90, 60], `last frame fades the card out, got ${JSON.stringify(last)}`);
});
