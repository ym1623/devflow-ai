import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runWithConcurrency } from '../../backend/src/utils.ts';
import { segmentConcurrency } from '../../backend/src/media.ts';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('runWithConcurrency keeps at most `limit` workers busy and results indexed', async () => {
  const items = Array.from({ length: 9 }, (_, index) => index);
  const slots = new Array(5).fill(null);
  let active = 0;
  let maxActive = 0;
  await runWithConcurrency(items, 3, async (item, index) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await sleep((9 - item) * 2);
    slots[index] = item * 2;
    active -= 1;
  });
  assert.equal(maxActive, 3, 'never more than 3 segments in flight');
  assert.deepEqual(slots, [0, 2, 4, 6, 8, 10, 12, 14, 16]);
});

test('a limit above the item count is capped and empty input resolves', async () => {
  let seen = 0;
  await runWithConcurrency([1, 2], 8, async () => {
    seen += 1;
    await sleep(1);
  });
  assert.equal(seen, 2);
  await runWithConcurrency([], 3, async () => {
    throw new Error('should not run');
  });
});

test('a failing segment stops new work and waits for in-flight work before rejecting', async () => {
  const started = [];
  const finished = [];
  await assert.rejects(
    runWithConcurrency([0, 1, 2, 3, 4], 2, async (item) => {
      started.push(item);
      if (item === 0) {
        await sleep(5);
        throw new Error(`segment ${item} failed`);
      }
      await sleep(30);
      finished.push(item);
    }),
    /segment 0 failed/,
  );
  assert.deepEqual(started, [0, 1], 'no new segment is picked after the first failure');
  assert.deepEqual(finished, [1], 'in-flight segment settles before rejection');
});

test('segmentConcurrency defaults to 2-3 and honours the env override', () => {
  const previous = process.env.DEVFLOW_SEGMENT_CONCURRENCY;
  try {
    delete process.env.DEVFLOW_SEGMENT_CONCURRENCY;
    const fallback = segmentConcurrency();
    assert.ok(fallback >= 2 && fallback <= 3, `expected 2-3 default workers, got ${fallback}`);
    process.env.DEVFLOW_SEGMENT_CONCURRENCY = '1';
    assert.equal(segmentConcurrency(), 1);
    process.env.DEVFLOW_SEGMENT_CONCURRENCY = '3';
    assert.equal(segmentConcurrency(), 3);
    process.env.DEVFLOW_SEGMENT_CONCURRENCY = '99';
    assert.equal(segmentConcurrency(), 4, 'capped to avoid starving the host');
    process.env.DEVFLOW_SEGMENT_CONCURRENCY = 'abc';
    assert.ok(segmentConcurrency() >= 2);
  } finally {
    if (previous === undefined) delete process.env.DEVFLOW_SEGMENT_CONCURRENCY;
    else process.env.DEVFLOW_SEGMENT_CONCURRENCY = previous;
  }
});
