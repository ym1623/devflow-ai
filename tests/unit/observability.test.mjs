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

test('formatTimingBreakdown adds lip sync and storyboard motion stages at 100ms threshold', () => {
  const below = formatTimingBreakdown({
    ttsMs: 1200,
    illustrationMs: 2100,
    motionMs: 0,
    lipSyncMs: 99,
    storyboardMotionMs: 99,
    renderMs: 20000,
    totalMs: 29400,
  });
  assert.ok(!below.includes('口型同步'), 'lipSyncMs below 100ms is omitted');
  assert.ok(!below.includes('分镜动画'), 'storyboardMotionMs below 100ms is omitted');

  const exact = formatTimingBreakdown({
    ttsMs: 1200,
    illustrationMs: 2100,
    motionMs: 0,
    lipSyncMs: 100,
    storyboardMotionMs: 100,
    renderMs: 20000,
    totalMs: 29400,
  });
  assert.match(exact, /口型同步 0\.1s/);
  assert.match(exact, /分镜动画 0\.1s/);

  const full = formatTimingBreakdown({
    ttsMs: 1200,
    illustrationMs: 2100,
    motionMs: 0,
    lipSyncMs: 4800,
    storyboardMotionMs: 1300,
    renderMs: 20000,
    totalMs: 29400,
  });
  assert.match(
    full,
    /^耗时分解：配音 1\.2s · 插图 2\.1s · 人物动画 0\.0s · 口型同步 4\.8s · 分镜动画 1\.3s · 合成 20\.0s · 总耗时 29\.4s$/,
  );
  const order = ['配音', '插图', '人物动画', '口型同步', '分镜动画', '合成', '总耗时']
    .map((label) => full.indexOf(label));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'new stages stay before composition in stable order');
});

test('roundMs clamps and rounds for JSON logs', () => {
  assert.equal(roundMs(12.6), 13);
  assert.equal(roundMs(-5), 0);
});
