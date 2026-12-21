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
