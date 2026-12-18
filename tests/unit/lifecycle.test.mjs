import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createShutdownController, runShutdown } from '../../backend/src/lifecycle.ts';

const makeDeps = (overrides = {}) => {
  const events = [];
  const logs = [];
  const deps = {
    server: {
      close(callback) {
        events.push('http:close');
        setTimeout(() => {
          events.push('http:closed');
          callback?.();
        }, 5);
      },
      closeIdleConnections() {
        events.push('http:idle-connections');
      },
      closeAllConnections() {
        events.push('http:all-connections');
      },
    },
    cancelActiveJob() {
      events.push('cancel-active');
      return 'job_active';
    },
    async waitForIdle(timeoutMs) {
      events.push('wait-idle');
      return true;
    },
    shutdownRealtime() {
      events.push('realtime');
    },
    checkpointDb() {
      events.push('checkpoint');
    },
    closeDb() {
      events.push('close-db');
    },
    log(event, fields) {
      logs.push({ event, ...fields });
    },
    exit(code) {
      events.push(`exit:${code}`);
    },
    ...overrides,
  };
  return { deps, events, logs };
};

test('graceful shutdown drains the job, flushes SQLite and exits once', async () => {
  const { deps, events, logs } = makeDeps();
  const controller = createShutdownController(deps);
  const first = controller('SIGTERM');
  const second = controller('SIGINT');
  assert.equal(first, second, 'a second signal reuses the in-flight shutdown');
  await first;
  assert.deepEqual(
    events.filter((event) => !event.startsWith('exit:') || event === 'exit:0'),
    [
      'cancel-active',
      'http:close',
      'http:idle-connections',
      'http:closed',
      'wait-idle',
      'realtime',
      'checkpoint',
      'close-db',
      'exit:0',
    ],
  );
  assert.equal(events.filter((event) => event === 'exit:0').length, 1, 'exit is called exactly once');
  assert.ok(logs.some((item) => item.event === 'shutdown' && item.phase === 'start' && item.signal === 'SIGTERM'));
  assert.ok(logs.some((item) => item.event === 'shutdown' && item.phase === 'job-drained' && item.idle === true));
  assert.ok(logs.some((item) => item.event === 'shutdown' && item.phase === 'done'));
});

test('an idle queue skips draining and still closes cleanly', async () => {
  let waited = false;
  const { deps, events } = makeDeps({
    cancelActiveJob: () => {
      events.push('cancel-active');
      return null;
    },
    waitForIdle: async () => {
      waited = true;
      return true;
    },
  });
  await runShutdown('SIGINT', deps);
  assert.equal(waited, false);
  assert.ok(events.includes('checkpoint'));
  assert.ok(events.includes('close-db'));
  assert.ok(events.includes('exit:0'));
});

test('a stuck HTTP server or job times out without blocking shutdown', async () => {
  const { deps, events } = makeDeps({
    server: {
      close() {
        events.push('http:close-hung');
      },
      closeIdleConnections() {
        events.push('http:idle-connections');
      },
      closeAllConnections() {
        events.push('http:all-connections');
      },
    },
    waitForIdle: async () => {
      events.push('wait-idle');
      return false;
    },
    timeoutMs: 500,
  });
  const started = Date.now();
  await runShutdown('SIGTERM', deps);
  assert.ok(Date.now() - started < 3000, 'shutdown is bounded by its timeout');
  assert.ok(events.includes('http:all-connections'));
  assert.ok(events.includes('checkpoint'));
  assert.ok(events.includes('close-db'));
  assert.ok(events.includes('exit:0'));
});

test('errors in checkpoint or DB close do not prevent the exit', async () => {
  const { deps, events, logs } = makeDeps({
    checkpointDb() {
      events.push('checkpoint');
      throw new Error('checkpoint failed');
    },
    closeDb() {
      events.push('close-db');
      throw new Error('close failed');
    },
    shutdownRealtime() {
      events.push('realtime');
      throw new Error('realtime failed');
    },
  });
  await runShutdown('SIGTERM', deps);
  assert.ok(events.includes('exit:0'));
  assert.ok(logs.some((item) => item.phase === 'checkpoint-failed'));
  assert.ok(logs.some((item) => item.phase === 'db-close-failed'));
});
