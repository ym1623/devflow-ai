/**
 * Evidence regression for the Wav2Lip color hotfix: the committed 2s A/B
 * frames (same face/audio, 1.2s sample) must show the fixed frame closer to the
 * source face in the mouth/chin region and keeping natural warm skin channels.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const metricsPath = path.join(root, 'docs', 'reports', 'evidence', '2026-12-21-wav2lip-color-hotfix', 'color-metrics.json');

test('2s A/B evidence: face-first fix reduces mouth/chin color error and keeps warm skin order', () => {
  const metrics = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
  const { before, after } = metrics;
  assert.ok(before && after, 'before/after metrics present');
  assert.ok(after.mouth.mae < before.mouth.mae * 0.6, `mouth MAE ${after.mouth.mae} should be <60% of before ${before.mouth.mae}`);
  assert.ok(after.mouth_chin.mae < before.mouth_chin.mae * 0.7, `mouth_chin MAE ${after.mouth_chin.mae} should be <70% of before ${before.mouth_chin.mae}`);
  assert.ok(after.chin.mae < before.chin.mae, `chin MAE ${after.chin.mae} should improve over ${before.chin.mae}`);
  const [ar, ag, ab] = after.mouth.mean_rgb;
  assert.ok(ar > ag && ag > ab, `after mouth skin channels should be warm RGB order, got ${ar},${ag},${ab}`);
  const [sr, sg, sb] = after.mouth.source_mean_rgb;
  const afterDist = Math.hypot(ar - sr, ag - sg, ab - sb);
  const [br, bg, bb] = before.mouth.mean_rgb;
  const beforeDist = Math.hypot(br - sr, bg - sg, bb - sb);
  assert.ok(afterDist < beforeDist, `after mouth mean RGB should be closer to source: ${afterDist.toFixed(2)} < ${beforeDist.toFixed(2)}`);
});
