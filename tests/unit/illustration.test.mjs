import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseExpression, EXPRESSIONS, extractLabels, illustrationSize, rankScenes, SCENES } from '../../backend/src/illustration.ts';

test('every scene ships the metadata the planner needs', () => {
  assert.equal(SCENES.length, 20);
  for (const scene of SCENES) {
    assert.ok(scene.id, 'scene id');
    assert.ok(scene.name, 'scene name');
    assert.ok(scene.note, `${scene.id} has no note`);
  }
});

test('rankScenes prefers scenes whose keywords appear in the line', () => {
  const ranked = rankScenes('这里有个坑，很多人第一步就掉进去了');
  assert.ok(ranked.length > 0);
  assert.ok(ranked[0].hits.length > 0, 'top scene should carry a keyword hit');
});

test('extractLabels returns 1-6 short labels', () => {
  const labels = extractLabels('第一步，把选题拆成一个今天就能做完的小动作。', 'steps');
  assert.ok(labels.length >= 1 && labels.length <= 6);
  for (const label of labels) assert.ok(label.length >= 2 && label.length <= 8, `bad label: ${label}`);
});

test('chooseExpression maps emotion keywords and falls back to blank', () => {
  assert.equal(chooseExpression({ text: '哈哈哈这个评论区笑死我了', purpose: '金句' }), 'laugh');
  assert.equal(chooseExpression({ text: '居然还有这种操作', purpose: '钩子' }), 'surprised');
  assert.equal(chooseExpression({ text: '这里有个坑，很多人卡住', purpose: '痛点' }), 'confused');
  assert.equal(chooseExpression({ text: '今天把流程讲清楚', purpose: '说明' }), 'blank');
  for (const value of [chooseExpression({ text: '普通一句话', purpose: '说明' })]) {
    assert.ok(EXPRESSIONS.includes(value));
  }
});

test('illustrationSize matches the project ratio', () => {
  assert.deepEqual(illustrationSize('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(illustrationSize('16:9'), { width: 1920, height: 1080 });
  assert.deepEqual(illustrationSize('1:1'), { width: 1080, height: 1080 });
  assert.deepEqual(illustrationSize('9:16', '720p'), { width: 720, height: 1280 });
});
