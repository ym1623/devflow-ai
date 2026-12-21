import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { cleanupStaleTemp, entrySizeBytes } from '../../backend/src/maintenance.ts';

const roots = [];
const makeRoot = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-maintenance-'));
  roots.push(dir);
  return dir;
};
const age = (target, hours) => {
  const when = new Date(Date.now() - hours * 3600_000);
  fs.utimesSync(target, when, when);
};

after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

test('startup cleanup removes expired render temp dirs but keeps fresh ones', () => {
  const root = makeRoot();
  const tmpDir = path.join(root, 'tmp');
  const cacheDir = path.join(root, 'cache');
  const motionCache = path.join(cacheDir, 'motion');
  fs.mkdirSync(path.join(tmpDir, 'prj-old-job_1'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, 'prj-old-job_1', 'video.mp4'), Buffer.alloc(4096, 1));
  const freshDir = path.join(tmpDir, 'prj-fresh-job_2');
  fs.mkdirSync(freshDir, { recursive: true });
  fs.writeFileSync(path.join(freshDir, 'work.wav'), Buffer.from('fresh'));
  age(path.join(tmpDir, 'prj-old-job_1'), 48);

  // a crashed cache writer left a staging dir; a completed cache entry must survive
  const staleStage = path.join(motionCache, '.tmp-abc123-1234-deadbeef');
  fs.mkdirSync(staleStage, { recursive: true });
  fs.writeFileSync(path.join(staleStage, 'clean.png'), Buffer.alloc(1024, 2));
  const validEntry = path.join(motionCache, 'abc123');
  fs.mkdirSync(validEntry, { recursive: true });
  fs.writeFileSync(path.join(validEntry, 'tile.json'), '{"frames":36}');

  const result = cleanupStaleTemp({ tmpDir, cacheDir, maxAgeMs: 24 * 3600_000 });
  assert.equal(fs.existsSync(path.join(tmpDir, 'prj-old-job_1')), false, 'expired work dir is removed');
  assert.equal(fs.existsSync(freshDir), true, 'fresh work dir is kept');
  assert.equal(fs.existsSync(staleStage), false, 'cache .tmp-* staging dir is removed');
  assert.equal(fs.existsSync(validEntry), true, 'completed cache entry is kept');
  assert.equal(result.removed.length, 1);
  assert.equal(result.cacheTempRemoved, 1);
  assert.ok(result.freedBytes >= 5120, `freedBytes counted recursively (${result.freedBytes})`);
  assert.ok(entrySizeBytes(validEntry) > 0);
});

test('cleanup respects VOICESTAGE_TMP_TTL_HOURS when no explicit age is given', () => {
  const root = makeRoot();
  const tmpDir = path.join(root, 'tmp');
  const cacheDir = path.join(root, 'cache');
  const oldDir = path.join(tmpDir, 'prj-ttl-job_1');
  fs.mkdirSync(oldDir, { recursive: true });
  age(oldDir, 2);
  const previous = process.env.VOICESTAGE_TMP_TTL_HOURS;
  process.env.VOICESTAGE_TMP_TTL_HOURS = '1';
  try {
    const result = cleanupStaleTemp({ tmpDir, cacheDir });
    assert.equal(fs.existsSync(oldDir), false);
    assert.equal(result.removed.length, 1);
  } finally {
    if (previous === undefined) delete process.env.VOICESTAGE_TMP_TTL_HOURS;
    else process.env.VOICESTAGE_TMP_TTL_HOURS = previous;
  }
});

test('startup cleanup removes lip-sync cache staging dirs but keeps valid entries', () => {
  const root = makeRoot();
  const tmpDir = path.join(root, 'tmp');
  const cacheDir = path.join(root, 'cache');
  const lipSyncCache = path.join(cacheDir, 'lipsync');
  const staleStage = path.join(lipSyncCache, '.tmp-deadbeef-4321-cafebabe');
  fs.mkdirSync(staleStage, { recursive: true });
  fs.writeFileSync(path.join(staleStage, 'result.mp4'), Buffer.alloc(2048, 3));
  const validEntry = path.join(lipSyncCache, 'deadbeef');
  fs.mkdirSync(validEntry, { recursive: true });
  fs.writeFileSync(path.join(validEntry, 'result.mp4'), Buffer.alloc(512, 4));
  fs.writeFileSync(path.join(validEntry, 'meta.json'), '{"cacheVersion":1}');

  const result = cleanupStaleTemp({ tmpDir, cacheDir, maxAgeMs: 24 * 3600_000 });
  assert.equal(fs.existsSync(staleStage), false, 'lipsync .tmp-* staging dir is removed');
  assert.equal(fs.existsSync(validEntry), true, 'valid lipsync cache entry is kept');
  assert.equal(result.cacheTempRemoved, 1);
  assert.ok(result.freedBytes >= 2048);
});

test('startup cleanup removes storyboard-frames staging dirs but keeps valid entries', () => {
  const root = makeRoot();
  const tmpDir = path.join(root, 'tmp');
  const cacheDir = path.join(root, 'cache');
  const storyboardCache = path.join(cacheDir, 'storyboard-frames');
  const stale = path.join(storyboardCache, '.tmp-key-1234-deadbeef');
  fs.mkdirSync(stale, { recursive: true });
  fs.writeFileSync(path.join(stale, 'frame-00001.png'), Buffer.alloc(512, 5));
  const valid = path.join(storyboardCache, 'key123');
  fs.mkdirSync(valid, { recursive: true });
  fs.writeFileSync(path.join(valid, 'frame-00001.png'), Buffer.alloc(128, 6));
  const result = cleanupStaleTemp({ tmpDir, cacheDir, maxAgeMs: 24 * 3600_000 });
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.existsSync(valid), true);
  assert.equal(result.cacheTempRemoved, 1);
});

test('a second cleanup on an empty tree is a no-op', () => {
  const root = makeRoot();
  const tmpDir = path.join(root, 'tmp');
  const cacheDir = path.join(root, 'cache');
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  const result = cleanupStaleTemp({ tmpDir, cacheDir, maxAgeMs: 1000 });
  assert.deepEqual(result, { removed: [], freedBytes: 0, cacheTempRemoved: 0 });
});
