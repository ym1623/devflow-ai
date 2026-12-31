/**
 * T-46 render enhancement settings: pure normalization, legacy mapping,
 * strict validation helpers and three-level precedence resolution
 * (project explicit > global > default).
 */

export type LipSyncMode = 'on' | 'off' | 'auto';
export type MotionLevel = 'off' | 'basic' | 'rich';
export type MotionStyle = 'auto' | 'business' | 'sketch';
/** T-72: PPT storyboard rendering backend. Default stays the built-in PIL engine. */
export type PptRenderer = 'builtin' | 'reveal-js';

export interface RenderEnhancements {
  lipSync: LipSyncMode;
  motion: MotionLevel;
  motionStyle: MotionStyle;
  pptStoryboard: boolean;
}

export interface RenderOverrides {
  lipSync?: LipSyncMode | null;
  motion?: MotionLevel | null;
  motionStyle?: MotionStyle | null;
  pptStoryboard?: boolean | null;
  pptRenderer?: PptRenderer | null;
}

export interface EffectiveEnhancements {
  effective: RenderEnhancements;
  sources: Record<keyof RenderEnhancements, 'project' | 'global' | 'default'>;
}

export const DEFAULT_RENDER_ENHANCEMENTS: RenderEnhancements = {
  lipSync: 'auto',
  motion: 'rich',
  motionStyle: 'auto',
  pptStoryboard: true,
};

export const DEFAULT_PPT_RENDERER: PptRenderer = 'builtin';

export const PPT_RENDERER_OPTIONS: { id: PptRenderer; label: string }[] = [
  { id: 'builtin', label: '内置 Pillow（默认）' },
  { id: 'reveal-js', label: 'reveal.js（Chrome 截图）' },
];

export const ENHANCEMENT_OPTIONS = {
  lipSync: [
    { id: 'auto', label: '自动' },
    { id: 'on', label: '开启' },
    { id: 'off', label: '关闭' },
  ],
  motion: [
    { id: 'rich', label: '丰富' },
    { id: 'basic', label: '基础' },
    { id: 'off', label: '关闭' },
  ],
  motionStyle: [
    { id: 'auto', label: '自动' },
    { id: 'business', label: '商务 PPT' },
    { id: 'sketch', label: '手绘' },
  ],
  pptStoryboard: true,
  pptRenderer: PPT_RENDERER_OPTIONS,
};

export class EnhancementsError extends Error {
  field?: string;

  constructor(message: string, field?: string) {
    super(message);
    this.name = 'EnhancementsError';
    this.field = field;
  }
}

const LIP_SYNC_MODES: LipSyncMode[] = ['on', 'off', 'auto'];
const MOTION_LEVELS: MotionLevel[] = ['off', 'basic', 'rich'];
const MOTION_STYLES: MotionStyle[] = ['auto', 'business', 'sketch'];
const PPT_RENDERERS: PptRenderer[] = ['builtin', 'reveal-js'];
const ENHANCEMENT_FIELDS: (keyof RenderEnhancements)[] = ['lipSync', 'motion', 'motionStyle', 'pptStoryboard'];
const OVERRIDE_FIELDS: (keyof RenderOverrides)[] = ['lipSync', 'motion', 'motionStyle', 'pptStoryboard', 'pptRenderer'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isLipSyncMode(value: unknown): value is LipSyncMode {
  return typeof value === 'string' && (LIP_SYNC_MODES as string[]).includes(value);
}

function isMotionLevel(value: unknown): value is MotionLevel {
  return typeof value === 'string' && (MOTION_LEVELS as string[]).includes(value);
}

function isMotionStyle(value: unknown): value is MotionStyle {
  return typeof value === 'string' && (MOTION_STYLES as string[]).includes(value);
}

function isPptRenderer(value: unknown): value is PptRenderer {
  return typeof value === 'string' && (PPT_RENDERERS as string[]).includes(value);
}

function isValidField(field: keyof RenderEnhancements, value: unknown): boolean {
  if (field === 'lipSync') return isLipSyncMode(value);
  if (field === 'motion') return isMotionLevel(value);
  if (field === 'motionStyle') return isMotionStyle(value);
  return typeof value === 'boolean';
}

function isValidOverrideField(field: keyof RenderOverrides, value: unknown): boolean {
  if (field === 'pptRenderer') return isPptRenderer(value);
  return isValidField(field as keyof RenderEnhancements, value);
}

function fieldError(field: keyof RenderEnhancements, value: unknown): string {
  if (field === 'lipSync') return `无效的 lipSync 设置：${String(value)}（允许 on/off/auto）`;
  if (field === 'motion') return `无效的 motion 设置：${String(value)}（允许 off/basic/rich）`;
  if (field === 'motionStyle') return `无效的 motionStyle 设置：${String(value)}（允许 auto/business/sketch）`;
  return `无效的 pptStoryboard 设置：${String(value)}（允许 true/false）`;
}

function overrideFieldError(field: keyof RenderOverrides, value: unknown): string {
  if (field === 'pptRenderer') return `无效的 pptRenderer 设置：${String(value)}（允许 builtin/reveal-js）`;
  return fieldError(field as keyof RenderEnhancements, value);
}

/** Lenient normalizer for stored/global pptRenderer values. */
export function normalizePptRenderer(value: unknown, fallback: PptRenderer = DEFAULT_PPT_RENDERER): PptRenderer {
  return isPptRenderer(value) ? value : fallback;
}

/**
 * Lenient normalizer for stored settings and legacy payloads. Invalid enum
 * values fall back to the provided fallback (or built-in defaults); legacy
 * render/digitalHuman fields are mapped when the new field is absent.
 */
export function normalizeRenderEnhancements(
  input: unknown,
  fallback: Partial<RenderEnhancements> = DEFAULT_RENDER_ENHANCEMENTS,
): RenderEnhancements {
  const source = isPlainObject(input) ? input : {};
  const fb = isPlainObject(fallback) ? fallback : {};

  let lipSync: LipSyncMode;
  if (isLipSyncMode(source.lipSync)) {
    lipSync = source.lipSync;
  } else if (source.photoMode !== undefined || source.animation !== undefined) {
    lipSync = source.photoMode === 'static' && source.animation === 'static' ? 'off' : 'auto';
  } else if (isLipSyncMode(fb.lipSync)) {
    lipSync = fb.lipSync;
  } else {
    lipSync = DEFAULT_RENDER_ENHANCEMENTS.lipSync;
  }

  let motion: MotionLevel;
  if (isMotionLevel(source.motion)) {
    motion = source.motion;
  } else if (typeof source.illustrationMotion === 'boolean') {
    motion = source.illustrationMotion ? 'rich' : 'off';
  } else if (isMotionLevel(fb.motion)) {
    motion = fb.motion;
  } else {
    motion = DEFAULT_RENDER_ENHANCEMENTS.motion;
  }

  const motionStyle: MotionStyle = isMotionStyle(source.motionStyle)
    ? source.motionStyle
    : isMotionStyle(fb.motionStyle)
      ? fb.motionStyle
      : DEFAULT_RENDER_ENHANCEMENTS.motionStyle;

  const pptStoryboard = typeof source.pptStoryboard === 'boolean'
    ? source.pptStoryboard
    : typeof fb.pptStoryboard === 'boolean'
      ? fb.pptStoryboard
      : DEFAULT_RENDER_ENHANCEMENTS.pptStoryboard;

  return { lipSync, motion, motionStyle, pptStoryboard };
}

/** Strict validation for PUT /api/settings render patches; throws EnhancementsError. */
export function validateRenderEnhancementsPatch(input: unknown): Partial<RenderEnhancements> & { pptRenderer?: PptRenderer } {
  if (!isPlainObject(input)) throw new EnhancementsError('render 设置必须为对象', 'render');
  const patch: Partial<RenderEnhancements> & { pptRenderer?: PptRenderer } = {};
  for (const field of OVERRIDE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) continue;
    const value = input[field];
    if (!isValidOverrideField(field, value)) throw new EnhancementsError(overrideFieldError(field, value), field);
    (patch as Record<string, unknown>)[field] = value;
  }
  return patch;
}

/** Strict override normalization for PATCH /api/projects/:id; null clears a key. */
export function normalizeRenderOverrides(input: unknown): RenderOverrides {
  if (!isPlainObject(input)) throw new EnhancementsError('renderOverrides 必须为对象', 'renderOverrides');
  const overrides: RenderOverrides = {};
  for (const [key, value] of Object.entries(input)) {
    if (!(OVERRIDE_FIELDS as string[]).includes(key)) {
      throw new EnhancementsError(`未知的增强设置字段：${key}`, key);
    }
    const field = key as keyof RenderOverrides;
    if (value === null) {
      (overrides as Record<string, unknown>)[field] = null;
      continue;
    }
    if (!isValidOverrideField(field, value)) throw new EnhancementsError(overrideFieldError(field, value), field);
    (overrides as Record<string, unknown>)[field] = value;
  }
  return overrides;
}

/** Merge a validated override patch into the current overrides; null deletes. */
export function mergeRenderOverrides(current: RenderOverrides | null | undefined, patch: unknown): RenderOverrides {
  const merged: RenderOverrides = {};
  if (isPlainObject(current)) {
    for (const field of OVERRIDE_FIELDS) {
      const value = current[field];
      if (value !== undefined && value !== null && isValidOverrideField(field, value)) {
        (merged as Record<string, unknown>)[field] = value;
      }
    }
  }
  const normalized = normalizeRenderOverrides(patch);
  for (const [key, value] of Object.entries(normalized)) {
    const field = key as keyof RenderOverrides;
    if (value === null) delete merged[field];
    else (merged as Record<string, unknown>)[field] = value;
  }
  return merged;
}

/** Resolve effective enhancements and per-field sources: project > global > default. */
export function resolveRenderEnhancements(
  globalRender?: Partial<RenderEnhancements> | null,
  projectOverrides?: RenderOverrides | null,
): EffectiveEnhancements {
  const globalObj = isPlainObject(globalRender) ? globalRender : {};
  const projectObj = isPlainObject(projectOverrides) ? projectOverrides : {};
  const effective = { ...DEFAULT_RENDER_ENHANCEMENTS };
  const sources = {} as Record<keyof RenderEnhancements, 'project' | 'global' | 'default'>;
  for (const field of ENHANCEMENT_FIELDS) {
    const projectValue = projectObj[field];
    const globalValue = globalObj[field];
    if (projectValue !== undefined && projectValue !== null && isValidField(field, projectValue)) {
      (effective as Record<string, unknown>)[field] = projectValue;
      sources[field] = 'project';
    } else if (globalValue !== undefined && globalValue !== null && isValidField(field, globalValue)) {
      (effective as Record<string, unknown>)[field] = globalValue;
      sources[field] = 'global';
    } else {
      sources[field] = 'default';
    }
  }
  return { effective, sources };
}

/** Resolve the PPT storyboard renderer: project explicit > global > default (builtin). */
export function resolvePptRenderer(
  globalRender?: Record<string, unknown> | null,
  projectOverrides?: RenderOverrides | null,
): { renderer: PptRenderer; source: 'project' | 'global' | 'default' } {
  const globalObj = isPlainObject(globalRender) ? globalRender : {};
  const projectObj = isPlainObject(projectOverrides) ? projectOverrides : {};
  const projectValue = projectObj.pptRenderer;
  if (projectValue !== undefined && projectValue !== null && isPptRenderer(projectValue)) {
    return { renderer: projectValue, source: 'project' };
  }
  const globalValue = globalObj.pptRenderer;
  if (globalValue !== undefined && globalValue !== null && isPptRenderer(globalValue)) {
    return { renderer: globalValue, source: 'global' };
  }
  return { renderer: DEFAULT_PPT_RENDERER, source: 'default' };
}
