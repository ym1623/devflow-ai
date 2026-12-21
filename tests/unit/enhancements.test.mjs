/**
 * T-46: render enhancement settings model, legacy mapping, strict validation
 * and precedence resolution (project explicit > global > default).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_RENDER_ENHANCEMENTS,
  ENHANCEMENT_OPTIONS,
  mergeRenderOverrides,
  normalizeRenderEnhancements,
  normalizeRenderOverrides,
  resolveRenderEnhancements,
  validateRenderEnhancementsPatch,
} from '../../backend/src/enhancements.ts';

test('defaults and option catalogue match the design contract', () => {
  assert.deepEqual(DEFAULT_RENDER_ENHANCEMENTS, {
    lipSync: 'auto',
    motion: 'rich',
    motionStyle: 'auto',
    pptStoryboard: true,
  });
  assert.deepEqual(ENHANCEMENT_OPTIONS.lipSync.map((item) => item.id), ['auto', 'on', 'off']);
  assert.deepEqual(ENHANCEMENT_OPTIONS.motion.map((item) => item.id), ['rich', 'basic', 'off']);
  assert.deepEqual(ENHANCEMENT_OPTIONS.motionStyle.map((item) => item.id), ['auto', 'business', 'sketch']);
  assert.equal(ENHANCEMENT_OPTIONS.pptStoryboard, true);
});

test('project explicit overrides beat global while unset inherits global', () => {
  const globalAll = { lipSync: 'off', motion: 'off', motionStyle: 'sketch', pptStoryboard: false };
  const inherited = resolveRenderEnhancements(globalAll, { lipSync: 'on' });
  assert.equal(inherited.effective.lipSync, 'on', 'global off + project on -> on');
  assert.equal(inherited.sources.lipSync, 'project');
  assert.equal(inherited.effective.motion, 'off', 'unset project field inherits global off');
  assert.equal(inherited.sources.motion, 'global');

  const globalOn = { lipSync: 'on', motion: 'rich', motionStyle: 'auto', pptStoryboard: true };
  const explicitOff = resolveRenderEnhancements(globalOn, {
    lipSync: 'off',
    motion: 'off',
    motionStyle: null,
    pptStoryboard: null,
  });
  assert.deepEqual(explicitOff.effective, {
    lipSync: 'off',
    motion: 'off',
    motionStyle: 'auto',
    pptStoryboard: true,
  });
  assert.equal(explicitOff.sources.lipSync, 'project');
  assert.equal(explicitOff.sources.motion, 'project');
  assert.equal(explicitOff.sources.motionStyle, 'global', 'null override clears and inherits global');
  assert.equal(explicitOff.sources.pptStoryboard, 'global');

  const omitted = resolveRenderEnhancements(globalAll, {});
  assert.equal(omitted.effective.lipSync, 'off', 'unset project field inherits global');
  assert.equal(omitted.sources.lipSync, 'global');

  const fallbackDefaults = resolveRenderEnhancements({}, {});
  assert.deepEqual(fallbackDefaults.effective, DEFAULT_RENDER_ENHANCEMENTS);
  assert.deepEqual(fallbackDefaults.sources, {
    lipSync: 'default',
    motion: 'default',
    motionStyle: 'default',
    pptStoryboard: 'default',
  });
});

test('legacy settings map to new fields and invalid enum is rejected', () => {
  const fallback = { ...DEFAULT_RENDER_ENHANCEMENTS, motion: 'basic' };
  assert.equal(normalizeRenderEnhancements({ illustrationMotion: false }, fallback).motion, 'off');
  assert.equal(normalizeRenderEnhancements({ illustrationMotion: true }, fallback).motion, 'rich');
  assert.equal(
    normalizeRenderEnhancements({ photoMode: 'static', animation: 'static' }, fallback).lipSync,
    'off',
  );
  assert.equal(
    normalizeRenderEnhancements({ photoMode: 'static', animation: '2d' }, fallback).lipSync,
    'auto',
    'only both static legacy fields map to off',
  );
  assert.equal(normalizeRenderEnhancements({}, fallback).motion, 'basic', 'fallback is respected');

  const coerced = normalizeRenderEnhancements({
    lipSync: 'bogus',
    motion: 'ultra',
    motionStyle: 'weird',
    pptStoryboard: 'yes',
  });
  assert.deepEqual(coerced, DEFAULT_RENDER_ENHANCEMENTS, 'invalid values fall back to defaults');
  assert.equal(
    normalizeRenderEnhancements({ pptStoryboard: false }).pptStoryboard,
    false,
    'explicit false is preserved (no truthy check)',
  );

  assert.throws(() => validateRenderEnhancementsPatch({ lipSync: 'always' }), /lipSync/);
  assert.throws(() => validateRenderEnhancementsPatch({ motion: 'ultra' }), /motion/);
  assert.throws(() => validateRenderEnhancementsPatch({ motionStyle: 'x' }), /motionStyle/);
  assert.throws(() => validateRenderEnhancementsPatch({ pptStoryboard: 'yes' }), /pptStoryboard/);
  assert.throws(() => validateRenderEnhancementsPatch('not-an-object'), /render/);
  assert.deepEqual(
    validateRenderEnhancementsPatch({ lipSync: 'on', motion: 'basic', illustrationMotion: false }),
    { lipSync: 'on', motion: 'basic' },
    'legacy keys are accepted but only new keys are returned',
  );
  assert.throws(() => normalizeRenderOverrides({ lipSync: 'bogus' }), /lipSync/);
  assert.throws(() => normalizeRenderOverrides({ excited: true }), /excited|未知/);
  assert.throws(() => normalizeRenderOverrides(null), /renderOverrides/);
});

test('mergeRenderOverrides merges and clears with null', () => {
  const current = { lipSync: 'on' };
  const merged = mergeRenderOverrides(current, { lipSync: null, motion: 'basic' });
  assert.deepEqual(merged, { motion: 'basic' });
  assert.deepEqual(current, { lipSync: 'on' }, 'current overrides are not mutated');

  assert.deepEqual(
    mergeRenderOverrides({}, { motionStyle: 'business', pptStoryboard: false }),
    { motionStyle: 'business', pptStoryboard: false },
    'explicit false override is kept',
  );
  assert.throws(() => mergeRenderOverrides({}, { motion: 'ultra' }), /motion/);
  assert.throws(() => mergeRenderOverrides({}, 'nope'), /renderOverrides/);
});
