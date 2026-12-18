import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-illus-override-'));
process.env.VOICESTAGE_DATA = DATA;
const { applySavedIllustrations } = await import('../../backend/src/illustration.ts');
const dbModule = await import('../../backend/src/db.ts');

after(() => {
  try { dbModule.db.close(); } catch { /* ignore */ }
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const plan = (shotId, extra = {}) => ({
  shotId,
  scene: 'door',
  labels: ['自动批注'],
  expression: 'blank',
  reason: '按镜头意图匹配',
  start: 0.9,
  end: 3.2,
  source: 'rule',
  ...extra,
});

test('manual scene / labels / expression saved on the project override auto plans at render time', () => {
  const plans = [plan('s1'), plan('s2', { scene: 'steps', labels: ['第二步'], expression: 'smile' }), plan('s3')];
  const saved = [
    { shotId: 's1', scene: 'target', labels: ['留不住人'], expression: 'focused' },
    { shotId: 's2', labels: ['  开头三秒  ', '收益', '第三个'] },
    { shotId: 'missing', labels: ['不应出现'] },
  ];
  const result = applySavedIllustrations(plans, saved);
  assert.equal(result[0].scene, 'target');
  assert.deepEqual(result[0].labels, ['留不住人']);
  assert.equal(result[0].expression, 'focused');
  assert.equal(result[0].reason, '沿用已保存的手绘配置');
  // invalid scene falls back to planned scene; labels trimmed and capped at 2
  assert.equal(result[1].scene, 'steps');
  assert.deepEqual(result[1].labels, ['开头三秒', '收益']);
  assert.equal(result[1].expression, 'smile');
  // unknown shot is untouched
  assert.deepEqual(result[2], plans[2]);
  assert.equal(result.length, 3);
});

test('empty/invalid saved overrides are ignored and labels are capped at 8 chars', () => {
  const plans = [plan('s1')];
  assert.deepEqual(applySavedIllustrations(plans, []), plans);
  assert.deepEqual(applySavedIllustrations(plans, undefined), plans);
  const result = applySavedIllustrations(plans, [{ shotId: 's1', scene: 'not-a-scene', labels: ['一二三四五六七八九十'], expression: 'bogus' }]);
  assert.equal(result[0].scene, 'door');
  assert.deepEqual(result[0].labels, ['一二三四五六七八']);
  assert.equal(result[0].expression, 'blank');
  const invalidLabels = applySavedIllustrations(plans, [{ shotId: 's1', labels: ['', '   '] }]);
  assert.deepEqual(invalidLabels[0].labels, ['自动批注']);
});
