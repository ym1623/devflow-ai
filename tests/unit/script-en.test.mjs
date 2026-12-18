import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateAngles, generateScript, rewriteScript } from '../../backend/src/content.ts';

const en = { platform: '抖音', theme: 'AI digital humans', tone: '干货', language: 'en' };
const recipe = (overrides = {}) => ({
  tone: '干货',
  sentenceStyle: 'balanced',
  goldenLineDensity: 'medium',
  language: 'en',
  ...overrides,
});
const goldenCount = (script) => script.shots.filter((shot) => shot.purpose === '金句').length;
const hasCjk = (text) => /[\u4e00-\u9fa5]/.test(text);

test('English short scripts are written in English and hit the target duration', () => {
  const script = generateScript({ ...en, duration: 60, recipe: recipe() });
  assert.equal(script.tone, '干货');
  assert.ok(script.shots.length >= 3 && script.shots.length <= 12);
  assert.equal(script.shots[0].purpose, '钩子');
  assert.equal(script.shots.at(-1).purpose, '行动');
  for (const shot of script.shots) {
    assert.ok(shot.text.length > 0);
    assert.ok(!hasCjk(shot.text), `English line must not contain CJK: ${shot.text}`);
  }
  const total = script.shots.reduce((sum, shot) => sum + shot.seconds, 0);
  assert.ok(Math.abs(total - 60) < 12, `total ${total}s drifted from 60s`);
  assert.equal(goldenCount(script), 1);
});

test('English golden-line density controls short and long output', () => {
  const low = generateScript({ ...en, duration: 60, recipe: recipe({ goldenLineDensity: 'low' }) });
  const high = generateScript({ ...en, duration: 60, recipe: recipe({ goldenLineDensity: 'high' }) });
  assert.equal(goldenCount(low), 0);
  assert.ok(goldenCount(high) >= 2);
  assert.ok(goldenCount(high) > goldenCount(low));

  const longLow = generateScript({ ...en, duration: 600, recipe: recipe({ goldenLineDensity: 'low' }) });
  const longMedium = generateScript({ ...en, duration: 600, recipe: recipe({ goldenLineDensity: 'medium' }) });
  const longHigh = generateScript({ ...en, duration: 600, recipe: recipe({ goldenLineDensity: 'high' }) });
  assert.ok(longMedium.shots.length >= 40);
  assert.ok(goldenCount(longLow) >= 3);
  assert.ok(goldenCount(longMedium) > goldenCount(longLow));
  assert.ok(goldenCount(longHigh) > goldenCount(longMedium));
  for (const script of [longLow, longMedium, longHigh]) {
    const total = script.shots.reduce((sum, shot) => sum + shot.seconds, 0);
    assert.ok(Math.abs(total - 600) < 12, `total ${total}s drifted from 600s`);
    assert.ok(Math.max(...script.shots.map((shot) => shot.seconds)) <= 14.1);
    for (const shot of script.shots) assert.ok(!hasCjk(shot.text), `English line leaked CJK: ${shot.text}`);
  }
});

test('English sentence styles short and story change the writing', () => {
  const balanced = generateScript({ ...en, duration: 60, recipe: recipe() });
  const short = generateScript({ ...en, duration: 60, recipe: recipe({ sentenceStyle: 'short' }) });
  const story = generateScript({ ...en, duration: 60, recipe: recipe({ sentenceStyle: 'story' }) });
  const periods = (script) => script.shots.reduce((sum, shot) => sum + (shot.text.match(/[.!?]/g) || []).length, 0);
  assert.ok(periods(short) > periods(balanced), 'short style splits clauses into more sentences');
  assert.ok(!/\breally\b|\bvery\b|\bbasically\b/i.test(short.shots.map((shot) => shot.text).join(' ')));
  assert.match(
    story.shots.map((shot) => shot.text).join(' '),
    /Honestly, |Here is what I learned: |Later I realized that |Looking back, /,
  );
});

test('English scripts rewrite without leaking Chinese', () => {
  const script = generateScript({ ...en, duration: 60, recipe: recipe() });
  script.shots[0].text = `Therefore, ${script.shots[0].text}`;
  const spoken = rewriteScript(script, 'spoken');
  assert.ok(!/\btherefore\b/i.test(spoken.shots[0].text));
  assert.match(spoken.shots[0].text, /^so,/i);

  const cta = rewriteScript(script, 'cta');
  assert.match(cta.shots.at(-1).text, /comment|follow|like|save/i);
  assert.ok(!hasCjk(cta.shots.map((shot) => shot.text).join(' ')));

  const punch = rewriteScript(script, 'punch');
  const golden = punch.shots.filter((shot) => shot.purpose === '金句').at(-1);
  assert.ok(golden && !hasCjk(golden.text));
  assert.match(golden.text, /AI digital humans|digital humans/);
});

test('English topic angles use the English formula library', () => {
  const angles = generateAngles({ theme: 'how to build an AI avatar', platform: '抖音', duration: 60, language: 'en' });
  assert.equal(angles.length, 3);
  for (const angle of angles) {
    assert.ok(!hasCjk(angle.title), `angle title should be English: ${angle.title}`);
    assert.ok(!hasCjk(angle.hook), `angle hook should be English: ${angle.hook}`);
    assert.ok(angle.format.length > 0 && angle.promise.length > 0);
  }
});
