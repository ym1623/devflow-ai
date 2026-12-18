import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { diskHealth } from '../../backend/src/disk.ts';

const roots = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-disk-'));
  roots.push(dir);
  return dir;
};

after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

test('diskHealth reports free space for the data directory', () => {
  const dir = tempDir();
  const health = diskHealth(dir);
  assert.equal(health.ok, true);
  assert.equal(health.path, dir);
  assert.ok(health.totalBytes > 0);
  assert.ok(health.freeBytes > 0);
  assert.ok(health.freePercent >= 0 && health.freePercent <= 100);
});

test('diskHealth fails when free space is below the configured threshold', () => {
  const dir = tempDir();
  const previous = process.env.DEVFLOW_MIN_FREE_MB;
  process.env.DEVFLOW_MIN_FREE_MB = '999999999';
  try {
    const health = diskHealth(dir);
    assert.equal(health.ok, false);
    assert.match(health.message, /磁盘剩余空间不足/);
    assert.equal(health.minFreeBytes, 999999999 * 1024 * 1024);
  } finally {
    if (previous === undefined) delete process.env.DEVFLOW_MIN_FREE_MB;
    else process.env.DEVFLOW_MIN_FREE_MB = previous;
  }
});

test('diskHealth reports a missing directory as unhealthy instead of throwing', () => {
  const dir = path.join(tempDir(), 'does-not-exist');
  const health = diskHealth(dir);
  assert.equal(health.ok, false);
  assert.ok(health.message.length > 0);
  assert.equal(health.freeBytes, 0);
});
