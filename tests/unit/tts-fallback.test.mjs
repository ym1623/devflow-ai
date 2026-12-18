import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  resetTtsRuntimeStatus,
  synthesize,
  ttsEdgeAttempts,
  ttsEdgeRetries,
  ttsLocalStatus,
  ttsRuntimeStatus,
} from '../../backend/src/tts.ts';

const tempDirs = [];
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
const makeOptions = (overrides = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-tts-fallback-'));
  tempDirs.push(dir);
  return {
    text: '你好，这是一段离线配音测试。',
    voiceKey: 'zh-CN-XiaoxiaoNeural',
    engine: 'edge',
    speed: 1,
    volume: 1,
    outFile: path.join(dir, 'out.mp3'),
    tmpDir: dir,
    ...overrides,
  };
};

test('edge retries then falls back to local offline TTS and records degraded status', async () => {
  resetTtsRuntimeStatus();
  const options = makeOptions();
  let edgeCalls = 0;
  let localCalls = 0;
  const outcome = await synthesize(options, {
    edgeAttempts: 2,
    edge: async () => {
      edgeCalls += 1;
      throw new Error('network unreachable');
    },
    sapiAvailable: () => true,
    espeakAvailable: () => false,
    sapi: async (opts) => {
      localCalls += 1;
      fs.writeFileSync(opts.outFile, 'local-audio');
    },
  });
  assert.equal(edgeCalls, 2, 'edge is attempted twice (one retry)');
  assert.equal(localCalls, 1, 'local provider is used once');
  assert.equal(outcome.engine, 'sapi');
  assert.equal(outcome.provider, 'sapi');
  assert.equal(outcome.attempts, 2);
  assert.equal(outcome.retries, 1);
  assert.equal(outcome.degraded, true);
  assert.match(outcome.fallbackReason, /network unreachable/);
  const status = ttsRuntimeStatus();
  assert.equal(status.provider, 'sapi');
  assert.equal(status.degraded, true);
  assert.equal(status.attempts, 2);
  assert.match(status.reason, /network unreachable/);
  assert.ok(status.at);
});

test('edge succeeding after one retry is not degraded but records the retry', async () => {
  resetTtsRuntimeStatus();
  const options = makeOptions();
  let calls = 0;
  const outcome = await synthesize(options, {
    edgeAttempts: 3,
    edge: async () => {
      calls += 1;
      if (calls < 2) throw new Error('transient');
    },
    sapiAvailable: () => true,
    sapi: async () => {
      throw new Error('should not fall back');
    },
  });
  assert.equal(calls, 2);
  assert.equal(outcome.engine, 'edge');
  assert.equal(outcome.attempts, 2);
  assert.equal(outcome.retries, 1);
  assert.equal(outcome.degraded, false);
  assert.equal(outcome.fallbackReason, undefined);
  assert.equal(ttsRuntimeStatus().degraded, false);
  assert.equal(ttsRuntimeStatus().retries, 1);
});

test('Linux-style fallback uses espeak-ng when SAPI is unavailable', async () => {
  resetTtsRuntimeStatus();
  const options = makeOptions();
  let espeakCalls = 0;
  const outcome = await synthesize(options, {
    edgeAttempts: 1,
    edge: async () => {
      throw new Error('edge down');
    },
    sapiAvailable: () => false,
    espeakAvailable: () => true,
    espeak: async (opts) => {
      espeakCalls += 1;
      fs.writeFileSync(opts.outFile, 'espeak-audio');
    },
  });
  assert.equal(espeakCalls, 1);
  assert.equal(outcome.engine, 'espeak');
  assert.equal(outcome.degraded, true);
  assert.equal(ttsRuntimeStatus().provider, 'espeak');
});

test('fallback errors surface without pretending success, and allowFallback=false throws primary error', async () => {
  resetTtsRuntimeStatus();
  await assert.rejects(
    synthesize(makeOptions(), {
      edgeAttempts: 2,
      edge: async () => {
        throw new Error('edge down');
      },
      sapiAvailable: () => false,
      espeakAvailable: () => false,
    }),
    /edge down/,
  );
  assert.equal(ttsRuntimeStatus().degraded, true);
  assert.equal(ttsRuntimeStatus().provider, 'none');

  resetTtsRuntimeStatus();
  let localCalls = 0;
  await assert.rejects(
    synthesize(makeOptions({ allowFallback: false }), {
      edgeAttempts: 2,
      edge: async () => {
        throw new Error('strict edge failure');
      },
      sapiAvailable: () => true,
      sapi: async () => {
        localCalls += 1;
      },
    }),
    /strict edge failure/,
  );
  assert.equal(localCalls, 0);
  assert.equal(ttsRuntimeStatus().degraded, false);
});

test('auto engine uses local directly when Edge is unavailable', async () => {
  resetTtsRuntimeStatus();
  const options = makeOptions({ engine: 'auto' });
  let sapiCalls = 0;
  const outcome = await synthesize(options, {
    edgeAvailable: async () => false,
    sapiAvailable: () => true,
    sapi: async () => {
      sapiCalls += 1;
    },
  });
  assert.equal(sapiCalls, 1);
  assert.equal(outcome.provider, 'sapi');
  assert.equal(outcome.degraded, true);
  assert.match(outcome.fallbackReason, /Edge TTS 不可用/);
});

test('edge retry configuration defaults to 1 retry and is clamped', () => {
  const previous = process.env.DEVFLOW_TTS_EDGE_ATTEMPTS;
  try {
    delete process.env.DEVFLOW_TTS_EDGE_ATTEMPTS;
    assert.equal(ttsEdgeAttempts(), 2);
    assert.equal(ttsEdgeRetries(), 1);
    assert.equal(ttsEdgeAttempts({ edgeAttempts: 3 }), 3);
    assert.equal(ttsEdgeAttempts({ edgeAttempts: 99 }), 5);
    process.env.DEVFLOW_TTS_EDGE_ATTEMPTS = '3';
    assert.equal(ttsEdgeAttempts(), 3);
    process.env.DEVFLOW_TTS_EDGE_ATTEMPTS = 'bad';
    assert.equal(ttsEdgeAttempts(), 2);
  } finally {
    if (previous === undefined) delete process.env.DEVFLOW_TTS_EDGE_ATTEMPTS;
    else process.env.DEVFLOW_TTS_EDGE_ATTEMPTS = previous;
  }
  const local = ttsLocalStatus();
  assert.equal(typeof local.available, 'boolean');
  assert.ok(['sapi', 'espeak', 'none'].includes(local.provider));
  assert.ok(local.voice.length > 0);
});
