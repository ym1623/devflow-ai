import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateAngles, generateScript, shortSubject } from '../../backend/src/content.ts';

const base = { platform: '抖音', tone: '干货' };

test('shortSubject drops a leading question word so sentences read naturally', () => {
  assert.equal(shortSubject('怎么做 AI 数字人'), 'AI 数字人');
  assert.equal(shortSubject('为什么我做的口播没人看完'), '我做的口播没人看完');
  assert.equal(shortSubject('AI 数字人'), 'AI 数字人');
  assert.ok(shortSubject('为什么我做的口播没人看完').length <= 20);
});

test('generateAngles returns three usable angles', () => {
  const angles = generateAngles({ theme: 'AI 数字人', platform: '抖音', duration: 60 });
  assert.equal(angles.length, 3);
  for (const angle of angles) {
    assert.ok(angle.title.length > 0);
    assert.ok(angle.hook.length > 0);
  }
});

test('a 60s script stays short-form and hits the target duration', () => {
  const script = generateScript({ ...base, theme: 'AI 数字人', duration: 60 });
  const shots = script.shots;
  assert.ok(shots.length >= 3 && shots.length <= 30, `unexpected shot count: ${shots.length}`);
  const total = shots.reduce((sum, shot) => sum + shot.seconds, 0);
  assert.ok(Math.abs(total - 60) < 12, `total ${total}s drifted from 60s`);
  assert.equal(shots[0].purpose, '钩子');
  assert.equal(shots.at(-1).purpose, '行动');
});

test('a 10 minute script switches to the long-form chapter structure', () => {
  const script = generateScript({ ...base, theme: 'AI 数字人做口播', duration: 600 });
  const shots = script.shots;
  assert.ok(shots.length >= 40, `expected 40+ shots, got ${shots.length}`);
  const total = shots.reduce((sum, shot) => sum + shot.seconds, 0);
  assert.ok(Math.abs(total - 600) < 12, `total ${total}s drifted from 600s`);
  const longest = Math.max(...shots.map((shot) => shot.seconds));
  assert.ok(longest <= 14.1, `a shot runs ${longest}s, above the 14s cap`);
  assert.equal(shots.filter((shot) => shot.purpose === '金句').length >= 3, true);
  assert.match(script.title, /分钟/);
});

test('long-form shots never exceed the sentence budget', () => {
  const script = generateScript({ ...base, theme: '选题方法', duration: 480 });
  for (const shot of script.shots) {
    assert.ok(shot.text.length > 0);
    assert.ok(shot.seconds >= 3.9, `shot too short: ${shot.seconds}s`);
  }
});
