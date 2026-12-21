/**
 * T-48/T-51 regression: preview/layer failures must degrade per illustration
 * (PPT preview -> static hand-drawn fallback, failed layer -> static or skip)
 * without dropping the rest of the batch.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  buildIllustrations,
  illustrationEngine,
} from '../../backend/src/illustration.ts';

const roots = [];
const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  return dir;
};
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const project = () => ({
  id: 'prj_fallback',
  title: '回退测试',
  ratio: '9:16',
  subtitleStyle: 'impact',
  script: {
    title: '回退测试',
    shots: [
      { id: 'shot_1', purpose: '方法', text: '第一步，先写目标。第二步，做小样。', visual: '', seconds: 5 },
      { id: 'shot_2', purpose: '方法', text: '第三步，复盘再放大。', visual: '', seconds: 5 },
    ],
  },
  media: {},
  renderOverrides: {},
});

const plan = (shotId, scene, extra = {}) => ({
  shotId,
  scene,
  labels: ['先做', '再做'],
  expression: 'smile',
  reason: 'test',
  start: 0.9,
  end: 4.5,
  source: 'rule',
  ...extra,
});

test('one broken layer plan is skipped/falls back without dropping the rest of the batch', {
  skip: illustrationEngine().ready ? false : 'requires stick illustration engine',
  timeout: 120_000,
}, async () => {
  const outDir = makeTmp('devflow-fallback-layers-');
  const warnings = [];
  const { renderIllustrationLayers, renderIllustrations } = await import('../../backend/src/illustration.ts');
  const entries = await buildIllustrations(
    project(),
    [
      plan('shot_1', 'broken-scene'),
      plan('shot_2', 'bulb'),
    ],
    outDir,
    '/media/projects/prj_fallback',
    '720p',
    [1, 2],
    {
      layers: true,
      warnings,
      renderLayers: async (items, timeoutMs) => {
        if (items.some((item) => item.scene === 'broken-scene')) throw new Error('simulated layer failure');
        return renderIllustrationLayers(items, timeoutMs);
      },
      renderStatic: async (items, timeoutMs) => {
        if (items.some((item) => item.scene === 'broken-scene')) throw new Error('simulated static failure');
        return renderIllustrations(items, timeoutMs);
      },
    },
  );
  assert.ok(warnings.length >= 1, 'failed plan produces a warning');
  assert.equal(entries.length, 1, 'valid illustration is preserved');
  assert.equal(entries[0].shotId, 'shot_2');
  assert.ok(fs.existsSync(entries[0].file) && fs.statSync(entries[0].file).size > 0);
  assert.ok(entries[0].layers && entries[0].layersDir, 'valid layered illustration still has manifest');
});

test('PPT preview failure falls back to static hand-drawn without losing other illustrations', {
  skip: illustrationEngine().ready ? false : 'requires stick illustration engine',
  timeout: 120_000,
}, async () => {
  const outDir = makeTmp('devflow-fallback-preview-');
  const warnings = [];
  const entries = await buildIllustrations(
    project(),
    [
      plan('shot_1', 'ppt-steps', {
        kind: 'ppt-steps',
        template: 'ppt-steps',
        sceneName: '流程步骤',
        timeline: { broken: true },
        fallbackScene: 'steps',
      }),
      plan('shot_2', 'bulb'),
    ],
    outDir,
    '/media/projects/prj_fallback',
    '720p',
    [1, 2],
    {
      layers: false,
      warnings,
      renderPptPreview: async () => { throw new Error('motion engine unavailable'); },
    },
  );
  assert.equal(entries.length, 2, 'both shots produce fallback/static illustrations');
  const first = entries.find((item) => item.shotId === 'shot_1');
  const second = entries.find((item) => item.shotId === 'shot_2');
  assert.ok(first, 'PPT shot kept via static fallback');
  assert.equal(first.kind, 'hand-drawn', 'PPT preview failure falls back to hand-drawn static');
  assert.equal(first.scene, 'steps');
  assert.equal(first.timeline, undefined, 'broken PPT timeline is dropped on fallback');
  assert.ok(fs.existsSync(first.file) && fs.statSync(first.file).size > 0);
  assert.ok(second && fs.existsSync(second.file) && fs.statSync(second.file).size > 0, 'other illustration preserved');
  assert.ok(warnings.some((warning) => /PPT 预览|回退/.test(warning)));
});
