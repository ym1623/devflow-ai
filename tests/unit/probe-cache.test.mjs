import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProbeCache, probeTtlMs } from '../../backend/src/probe-cache.ts';
import { ffmpegReady } from '../../backend/src/media.ts';

test('probeTtlMs defaults to 30s and honors overrides including 0', () => {
  const previous = process.env.DEVFLOW_PROBE_TTL_MS;
  try {
    delete process.env.DEVFLOW_PROBE_TTL_MS;
    assert.equal(probeTtlMs(), 30_000);
    process.env.DEVFLOW_PROBE_TTL_MS = '60000';
    assert.equal(probeTtlMs(), 60_000);
    process.env.DEVFLOW_PROBE_TTL_MS = '0';
    assert.equal(probeTtlMs(), 0);
    process.env.DEVFLOW_PROBE_TTL_MS = 'not-a-number';
    assert.equal(probeTtlMs(), 30_000);
  } finally {
    if (previous === undefined) delete process.env.DEVFLOW_PROBE_TTL_MS;
    else process.env.DEVFLOW_PROBE_TTL_MS = previous;
  }
});

test('concurrent callers share one in-flight probe and later callers hit the cache', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const cache = createProbeCache(async () => {
    calls += 1;
    await gate;
    return { value: calls };
  }, { ttlMs: 60_000, now: () => 1_000 });

  const pending = [cache.get(), cache.get(), cache.get()];
  release();
  const results = await Promise.all(pending);
  assert.equal(calls, 1, 'only one probe runs for concurrent callers');
  assert.strictEqual(results[0], results[1]);
  assert.strictEqual(results[1], results[2]);

  const warm = await cache.get();
  assert.equal(calls, 1, 'a cached response does not probe again');
  assert.strictEqual(warm, results[0]);
});

test('expired entries re-probe and picked-up failures are reflected', async () => {
  let clock = 1_000;
  let calls = 0;
  let failing = false;
  const cache = createProbeCache(async () => {
    calls += 1;
    if (failing) return { ok: false, message: 'missing binary' };
    return { ok: true, message: '' };
  }, { ttlMs: 30, now: () => clock });

  assert.deepEqual(await cache.get(), { ok: true, message: '' });
  clock += 29;
  assert.deepEqual(await cache.get(), { ok: true, message: '' });
  assert.equal(calls, 1, 'still inside the TTL');

  failing = true;
  clock += 2;
  assert.deepEqual(await cache.get(), { ok: false, message: 'missing binary' });
  assert.equal(calls, 2, 're-probed after the TTL');
  clock += 40;
  await cache.get();
  assert.equal(calls, 3, 'the cached failure is retried after the next TTL');
});

test('rejected probes are not cached and force bypasses a cached value', async () => {
  let calls = 0;
  const cache = createProbeCache(async () => {
    calls += 1;
    if (calls === 1) throw new Error('probe failed');
    return calls;
  }, { ttlMs: 60_000, now: () => 5_000 });

  await assert.rejects(() => cache.get(), /probe failed/);
  assert.equal(await cache.get(), 2);
  assert.equal(await cache.get(), 2);
  assert.equal(await cache.get(true), 3, 'force re-probes immediately');
  assert.equal(await cache.get(), 3);

  cache.invalidate();
  assert.equal(await cache.get(), 4);
});

test('ffmpegReady returns the same cached result so health/bootstrap do not respawn ffmpeg', async () => {
  const previous = process.env.DEVFLOW_PROBE_TTL_MS;
  process.env.DEVFLOW_PROBE_TTL_MS = '60000';
  try {
    const first = await ffmpegReady({ force: true });
    const [second, third] = await Promise.all([ffmpegReady(), ffmpegReady()]);
    assert.strictEqual(second, first, 'second call returns the cached probe result');
    assert.strictEqual(third, first, 'concurrent requests join the cache');
    assert.equal(typeof first.ok, 'boolean');
  } finally {
    if (previous === undefined) delete process.env.DEVFLOW_PROBE_TTL_MS;
    else process.env.DEVFLOW_PROBE_TTL_MS = previous;
  }
});
