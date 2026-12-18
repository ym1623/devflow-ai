import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_RECIPE,
  normalizeRecipe,
  recipeFromPreset,
  recipeOptions,
  recipeSummary,
  RECIPE_PRESETS,
  resolveRecipe,
} from '../../backend/src/recipe.ts';

test('normalizeRecipe fills invalid or missing fields from the fallback', () => {
  assert.deepEqual(normalizeRecipe(undefined), DEFAULT_RECIPE);
  assert.deepEqual(
    normalizeRecipe({ tone: '不存在', sentenceStyle: 'wat', goldenLineDensity: 'huge' }),
    DEFAULT_RECIPE,
  );
  assert.deepEqual(
    normalizeRecipe({ tone: '犀利' }, { ...DEFAULT_RECIPE, sentenceStyle: 'story' }),
    { tone: '犀利', sentenceStyle: 'story', goldenLineDensity: 'medium', language: 'zh' },
  );
  assert.deepEqual(
    normalizeRecipe({ sentenceStyle: 'short', goldenLineDensity: 'high', language: 'en' }),
    { tone: '干货', sentenceStyle: 'short', goldenLineDensity: 'high', language: 'en' },
  );
  assert.equal(normalizeRecipe({ language: 'fr' }).language, 'zh');
});

test('resolveRecipe applies workspace → account → override → tone precedence', () => {
  const base = { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium', language: 'zh' };
  const account = { tone: '温柔', sentenceStyle: 'story', goldenLineDensity: 'low', language: 'zh' };
  assert.deepEqual(resolveRecipe({ base }), base);
  assert.deepEqual(resolveRecipe({ base, accountStyle: account }), account);
  assert.deepEqual(
    resolveRecipe({ base, accountStyle: account, override: { sentenceStyle: 'short' } }),
    { tone: '温柔', sentenceStyle: 'short', goldenLineDensity: 'low', language: 'zh' },
  );
  assert.deepEqual(
    resolveRecipe({ base, accountStyle: account, override: { sentenceStyle: 'short' }, tone: '犀利', language: 'en' }),
    { tone: '犀利', sentenceStyle: 'short', goldenLineDensity: 'low', language: 'en' },
  );
  // invalid explicit tone is ignored rather than corrupting the recipe
  assert.equal(resolveRecipe({ base, accountStyle: account, tone: 'nope' }).tone, '温柔');
});

test('recipe presets are complete and expose UI options', () => {
  assert.ok(RECIPE_PRESETS.length >= 4);
  for (const preset of RECIPE_PRESETS) {
    assert.equal(normalizeRecipe(preset.recipe).tone, preset.recipe.tone);
    assert.deepEqual(recipeFromPreset(preset.id), preset.recipe);
  }
  assert.deepEqual(recipeFromPreset('missing'), DEFAULT_RECIPE);
  const options = recipeOptions();
  assert.deepEqual(options.defaults, DEFAULT_RECIPE);
  assert.equal(options.tones.length, 4);
  assert.equal(options.sentenceStyles.length, 3);
  assert.equal(options.goldenDensities.length, 3);
  assert.equal(options.languages.length, 2);
  assert.match(recipeSummary({ tone: '犀利', sentenceStyle: 'short', goldenLineDensity: 'high', language: 'zh' }), /中文 · 犀利 · 短句句式 · 金句高/);
  assert.match(recipeSummary({ tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium', language: 'en' }), /English/);
});
