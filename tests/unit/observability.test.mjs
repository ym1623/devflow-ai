import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatTimingBreakdown, roundMs } from '../../backend/src/observability.ts';

test('formatTimingBreakdown keeps the four headline stages and total', () => {
  const line = formatTimingBreakdown({
    ttsMs: 12_340,
    illustrationMs: 2_140,
    motionMs: 3_060,
    renderMs: 20_000,
    totalMs: 38_400,
  });
  assert.match(line, /^耗时分解：/);
  assert.match(line, /配音 12\.3s/);
  assert.match(line, /插图 2\.1s/);
  assert.match(line, /人物动画 3\.1s/);
  assert.match(line, /合成 20\.0s/);
  assert.match(line, /总耗时 38\.4s/);
  const order = ['配音', '插图', '人物动画', '合成', '总耗时'].map((label) => line.indexOf(label));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'headline stages stay in a stable order');
});

test('formatTimingBreakdown adds detail stages only when they took time', () => {
  const plain = formatTimingBreakdown({ ttsMs: 1000, illustrationMs: 0, motionMs: 0, renderMs: 2000, totalMs: 3000 });
  assert.ok(!plain.includes('数字人'));
  assert.ok(!plain.includes('字幕'));
  assert.ok(!plain.includes('整理'));
  const detailed = formatTimingBreakdown({
    ttsMs: 1000,
    illustrationMs: 500,
    motionMs: 700,
    renderMs: 2000,
    avatarMs: 900,
    subtitleMs: 200,
    publishMs: 300,
    totalMs: 5600,
  });
  assert.match(detailed, /数字人 0\.9s/);
  assert.match(detailed, /字幕 0\.2s/);
  assert.match(detailed, /整理 0\.3s/);
});

test('roundMs clamps and rounds for JSON logs', () => {
  assert.equal(roundMs(12.6), 13);
  assert.equal(roundMs(-5), 0);
});
