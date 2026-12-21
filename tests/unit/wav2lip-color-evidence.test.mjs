/**
 * Evidence regression for the Wav2Lip color hotfix.
 *
 * The 2s A/B frames were produced with the same face/audio and 1.2s sample.
 * The old path (masked-first BGR without chroma correction) had purple/green
 * chroma cast in the generated mouth/chin; the fixed path keeps model motion
 * (Y) and transfers Cr/Cb from the aligned source face. Because mouth shape
 * genuinely moves, raw RGB MAE is not the color metric; chroma error (Cr/Cb)
 * and saturation must drop while skin stays warm RGB. Evidence:
 * docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/color-metrics.json
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const metricsPath = path.join(root, 'docs', 'reports', 'evidence', '2026-12-21-wav2lip-color-hotfix', 'color-metrics.json');

test('2s A/B evidence: chroma transfer removes mouth/chin color cast while keeping warm source hue', () => {
  const { before, after } = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
  assert.ok(before && after, 'before/after metrics present');
  assert.ok(after.mouth.chroma_mae < before.mouth.chroma_mae * 0.5, `mouth chroma MAE ${after.mouth.chroma_mae} should be <50% of before ${before.mouth.chroma_mae}`);
  assert.ok(after.chin.chroma_mae < before.chin.chroma_mae * 0.6, `chin chroma MAE ${after.chin.chroma_mae} should be <60% of before ${before.chin.chroma_mae}`);
  assert.ok(after.mouth_chin.chroma_mae < before.mouth_chin.chroma_mae * 0.5, `mouth+chin chroma MAE ${after.mouth_chin.chroma_mae} should be <50% of before ${before.mouth_chin.chroma_mae}`);
  for (const region of ['mouth', 'chin', 'mouth_chin', 'cheek']) {
    const [r, g, b] = after[region].mean_rgb;
    assert.ok(r > g && g > b, `${region} should keep warm RGB order, got ${r},${g},${b}`);
    assert.ok(after[region].frac_sat_gt80 < 0.01, `${region} should not have neon saturation, got ${after[region].frac_sat_gt80}`);
  }
});
