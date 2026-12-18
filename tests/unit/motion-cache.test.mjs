import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  engineFingerprint,
  ensureMotionCache,
  MOTION_FRAMES,
  motionCacheKey,
} from '../../backend/src/motion.ts';

const tempRoots = [];
const makeCacheRoot = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-motion-cache-'));
  tempRoots.push(dir);
  return dir;
};

after(() => {
  for (const dir of tempRoots) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

const baseKey = {
  scene: 'pit',
  seed: 7,
  width: 1080,
  height: 1920,
  expression: 'smile',
  labels: ['坑', '绕开'],
  frames: 36,
  sceneHash: 'abc123',
};

const fakeIo = () => {
  const counters = { render: 0, animate: 0 };
  const renderClean = async (spec) => {
    counters.render += 1;
    fs.mkdirSync(path.dirname(spec.out), { recursive: true });
    fs.writeFileSync(spec.out, Buffer.from('fake-clean-plate'));
    fs.writeFileSync(`${spec.out}.rig.json`, JSON.stringify({ cx: 10, foot: 20, height: 30 }));
  };
  const animate = async (cleanPng, outDir, frames) => {
    counters.animate += 1;
    fs.mkdirSync(outDir, { recursive: true });
    for (let index = 1; index <= frames; index++) {
      fs.writeFileSync(path.join(outDir, `frame-${String(index).padStart(5, '0')}.png`), Buffer.from(`frame-${index}`));
    }
    const tile = { x: 12, y: 34, frames, motion: 'push', pose: 'push' };
    fs.writeFileSync(path.join(outDir, 'tile.json'), JSON.stringify(tile));
    return { dir: outDir, ...tile };
  };
  return { counters, renderClean, animate };
};

test('motion cache key is deterministic and covers every parameter', () => {
  assert.equal(motionCacheKey(baseKey), motionCacheKey({ ...baseKey }));
  assert.match(motionCacheKey(baseKey), /^[0-9a-f]{24}$/);
  const variants = [
    { ...baseKey, scene: 'door' },
    { ...baseKey, seed: 8 },
    { ...baseKey, width: 720 },
    { ...baseKey, height: 1280 },
    { ...baseKey, expression: 'laugh' },
    { ...baseKey, labels: ['坑', '跨过去'] },
    { ...baseKey, frames: 24 },
    { ...baseKey, sceneHash: 'def456' },
  ];
  const keys = new Set([motionCacheKey(baseKey), ...variants.map((item) => motionCacheKey(item))]);
  assert.equal(keys.size, variants.length + 1, 'every varying parameter produces a distinct key');
});

test('engineFingerprint is a stable short hash of the Python scene engines', () => {
  const first = engineFingerprint();
  const second = engineFingerprint();
  assert.match(first, /^[0-9a-f]{16}$/);
  assert.equal(first, second);
});

test('second render with the same parameters hits the cache and skips the engines', async () => {
  const cacheRoot = makeCacheRoot();
  const io = fakeIo();
  const spec = {
    scene: 'pit',
    seed: 7,
    width: 270,
    height: 480,
    labels: ['坑', '绕开'],
    expression: 'smile',
  };
  const first = await ensureMotionCache(spec, {
    cacheRoot,
    engineHash: 'hash-v1',
    renderClean: io.renderClean,
    animate: io.animate,
  });
  assert.equal(first.cached, false);
  assert.equal(first.frames, MOTION_FRAMES, 'default strip length is 36 frames');
  assert.equal(first.frames, 36);
  assert.equal(io.counters.render, 1);
  assert.equal(io.counters.animate, 1);
  assert.ok(first.clean.startsWith(path.join(cacheRoot, first.key)));
  assert.equal(first.motion.frames, 36);
  assert.equal(first.motion.x, 12);

  const second = await ensureMotionCache(spec, {
    cacheRoot,
    engineHash: 'hash-v1',
    renderClean: io.renderClean,
    animate: io.animate,
  });
  assert.equal(second.cached, true);
  assert.equal(second.key, first.key);
  assert.equal(io.counters.render, 1, 'clean plate is not re-rendered on a hit');
  assert.equal(io.counters.animate, 1, 'motion strip is not re-animated on a hit');
  assert.deepEqual(
    fs.readdirSync(cacheRoot).filter((name) => name.startsWith('.tmp-')),
    [],
    'atomic staging directories are cleaned up',
  );
});

test('changing a parameter misses the cache and produces a different key', async () => {
  const cacheRoot = makeCacheRoot();
  const io = fakeIo();
  const spec = { scene: 'pit', seed: 7, width: 270, height: 480, labels: ['坑'], expression: 'smile' };
  const first = await ensureMotionCache(spec, {
    cacheRoot,
    engineHash: 'hash-v1',
    renderClean: io.renderClean,
    animate: io.animate,
  });
  const other = await ensureMotionCache(
    { ...spec, expression: 'laugh', labels: ['坑', '绕开'] },
    { cacheRoot, engineHash: 'hash-v1', renderClean: io.renderClean, animate: io.animate },
  );
  assert.equal(other.cached, false);
  assert.notEqual(other.key, first.key);
  assert.equal(io.counters.render, 2);

  // A new engine hash (scene code changed) also invalidates.
  const newEngine = await ensureMotionCache(spec, {
    cacheRoot,
    engineHash: 'hash-v2',
    renderClean: io.renderClean,
    animate: io.animate,
  });
  assert.equal(newEngine.cached, false);
  assert.notEqual(newEngine.key, first.key);
});

test('writes are staged atomically and incomplete entries are rebuilt', async () => {
  const cacheRoot = makeCacheRoot();
  const io = fakeIo();
  const spec = { scene: 'door', seed: 11, width: 270, height: 480, labels: ['开始'], expression: 'happy' };
  const key = motionCacheKey({ ...spec, expression: 'happy', labels: ['开始'], frames: 36, sceneHash: 'atomic' });
  let sawFinalDuringRender = false;
  const renderClean = async (item) => {
    if (fs.existsSync(path.join(cacheRoot, key))) sawFinalDuringRender = true;
    const temps = fs.readdirSync(cacheRoot).filter((name) => name.startsWith('.tmp-'));
    assert.equal(temps.length, 1, 'render happens inside a temp staging directory');
    await io.renderClean(item);
  };
  const first = await ensureMotionCache(spec, {
    cacheRoot,
    engineHash: 'atomic',
    renderClean,
    animate: io.animate,
  });
  assert.equal(first.key, key);
  assert.equal(sawFinalDuringRender, false, 'final cache directory appears only after the render completes');

  // Remove one frame: the entry is incomplete and must be rebuilt, not trusted.
  fs.rmSync(path.join(first.motion.dir, 'frame-00001.png'));
  const rebuilt = await ensureMotionCache(spec, {
    cacheRoot,
    engineHash: 'atomic',
    renderClean: io.renderClean,
    animate: io.animate,
  });
  assert.equal(rebuilt.cached, false);
  assert.equal(io.counters.render, 2);
  assert.equal(fs.existsSync(path.join(rebuilt.motion.dir, 'frame-00001.png')), true);
});

test('a failed render leaves no partial cache entry behind', async () => {
  const cacheRoot = makeCacheRoot();
  const io = fakeIo();
  const spec = { scene: 'gear', seed: 3, width: 270, height: 480, labels: ['转动'], expression: 'focused' };
  await assert.rejects(
    ensureMotionCache(spec, {
      cacheRoot,
      engineHash: 'fail',
      renderClean: io.renderClean,
      animate: async () => {
        throw new Error('boom');
      },
    }),
    /boom/,
  );
  assert.deepEqual(fs.readdirSync(cacheRoot), [], 'no final or temp directory is left behind');
});
