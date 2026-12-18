import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateScript } from '../../backend/src/content.ts';

const theme = 'AI 数字人做口播';
const base = { platform: '抖音', theme, duration: 60 };

const goldenCount = (script) => script.shots.filter((shot) => shot.purpose === '金句').length;
const sentenceCount = (script) => script.shots.reduce((sum, shot) => sum + (shot.text.match(/[。！？!?]/g) || []).length, 0);
const longestSentence = (script) => Math.max(...script.shots.flatMap((shot) => shot.text.split(/(?<=[。！？!?])/).map((part) => part.trim().length)));

test('recipe tone drives the generated script tone and connectors', () => {
  const sharp = generateScript({ ...base, recipe: { tone: '犀利', sentenceStyle: 'balanced', goldenLineDensity: 'medium' } });
  const warm = generateScript({ ...base, recipe: { tone: '温柔', sentenceStyle: 'balanced', goldenLineDensity: 'medium' } });
  assert.equal(sharp.tone, '犀利');
  assert.equal(warm.tone, '温柔');
  assert.match(sharp.shots[1].text, /^说白了，/);
  assert.match(warm.shots[1].text, /^其实，/);
});

test('sentence style short produces shorter sentences than balanced', () => {
  const balanced = generateScript({ ...base, recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium' } });
  const short = generateScript({ ...base, recipe: { tone: '干货', sentenceStyle: 'short', goldenLineDensity: 'medium' } });
  assert.ok(sentenceCount(short) > sentenceCount(balanced), 'short style splits clauses into more sentences');
  assert.ok(longestSentence(short) <= longestSentence(balanced), 'short style never makes a sentence longer');
  assert.ok(longestSentence(short) <= 26, `short style sentences stay short (longest ${longestSentence(short)})`);
  assert.ok(!/其实|非常|基本上|可以说是/.test(short.shots.map((shot) => shot.text).join('')));
});

test('sentence style story adds first-person narrative cues', () => {
  const story = generateScript({ ...base, recipe: { tone: '温柔', sentenceStyle: 'story', goldenLineDensity: 'medium' } });
  const balanced = generateScript({ ...base, recipe: { tone: '温柔', sentenceStyle: 'balanced', goldenLineDensity: 'medium' } });
  assert.notEqual(story.shots[0].text, balanced.shots[0].text);
  assert.match(
    story.shots.map((shot) => shot.text).join(''),
    /说个真实的感受。|我自己的体会是，|后来我才明白，|回头看，/,
  );
});

test('golden-line density controls the number of golden-line shots in short scripts', () => {
  const low = generateScript({ ...base, recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'low' } });
  const medium = generateScript({ ...base, recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium' } });
  const high = generateScript({ ...base, recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'high' } });
  assert.equal(goldenCount(low), 0);
  assert.equal(goldenCount(medium), 1);
  assert.ok(goldenCount(high) >= 2, `high density should add golden lines, got ${goldenCount(high)}`);
  assert.ok(goldenCount(high) > goldenCount(medium));
  for (const script of [low, medium, high]) {
    assert.equal(script.shots[0].purpose, '钩子');
    assert.equal(script.shots.at(-1).purpose, '行动');
    const total = script.shots.reduce((sum, shot) => sum + shot.seconds, 0);
    assert.ok(Math.abs(total - 60) < 12, `total ${total}s should stay near 60s`);
  }
});

test('golden-line density scales the long-form chapter structure', () => {
  const longBase = { platform: '抖音', theme, duration: 600 };
  const low = generateScript({ ...longBase, recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'low' } });
  const medium = generateScript({ ...longBase, recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium' } });
  const high = generateScript({ ...longBase, recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'high' } });
  assert.ok(goldenCount(low) >= 3);
  assert.ok(goldenCount(medium) > goldenCount(low));
  assert.ok(goldenCount(high) > goldenCount(medium));
  for (const script of [low, medium, high]) {
    const total = script.shots.reduce((sum, shot) => sum + shot.seconds, 0);
    assert.ok(Math.abs(total - 600) < 12, `total ${total}s should stay near 600s`);
    const longest = Math.max(...script.shots.map((shot) => shot.seconds));
    assert.ok(longest <= 14.1, `shot runs ${longest}s, above the 14s cap`);
  }
});
