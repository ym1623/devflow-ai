/**
 * Content recipe: account-level style configuration for script generation.
 * Every script is produced with a recipe (tone + sentence style + golden-line
 * density); the defaults reproduce the historical behavior of content.ts.
 */

export type Tone = '干货' | '犀利' | '温柔' | '幽默';
export type SentenceStyle = 'balanced' | 'short' | 'story';
export type GoldenLineDensity = 'low' | 'medium' | 'high';

export const TONES: Tone[] = ['干货', '犀利', '温柔', '幽默'];

export const SENTENCE_STYLES: { id: SentenceStyle; label: string; note: string }[] = [
  { id: 'balanced', label: '均衡', note: '原句长短结合，信息与节奏平衡' },
  { id: 'short', label: '短句', note: '拆短句子、去掉口头赘词，一句一个意思' },
  { id: 'story', label: '叙事', note: '加入第一人称叙事铺垫，更像在讲经历' },
];

export const GOLDEN_DENSITIES: { id: GoldenLineDensity; label: string; note: string }[] = [
  { id: 'low', label: '少', note: '几乎不放金句，把篇幅留给方法与案例' },
  { id: 'medium', label: '适中', note: '每个结构段留一句可截图的金句' },
  { id: 'high', label: '高', note: '每段多给一句金句，适合观点输出型账号' },
];

export interface ContentRecipe {
  tone: Tone;
  sentenceStyle: SentenceStyle;
  goldenLineDensity: GoldenLineDensity;
}

export const DEFAULT_RECIPE: ContentRecipe = {
  tone: '干货',
  sentenceStyle: 'balanced',
  goldenLineDensity: 'medium',
};

export interface RecipePreset {
  id: string;
  name: string;
  note: string;
  recipe: ContentRecipe;
}

export const RECIPE_PRESETS: RecipePreset[] = [
  {
    id: 'balanced',
    name: '均衡口播',
    note: '干货语气、长短句结合、金句适中，适合大多数账号',
    recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium' },
  },
  {
    id: 'sharp',
    name: '犀利短句',
    note: '结论先行、短句连击、金句高密度，适合观点与评论类账号',
    recipe: { tone: '犀利', sentenceStyle: 'short', goldenLineDensity: 'high' },
  },
  {
    id: 'warm',
    name: '温柔叙事',
    note: '第一人称叙事、金句少而精，适合个人 IP 与成长类账号',
    recipe: { tone: '温柔', sentenceStyle: 'story', goldenLineDensity: 'low' },
  },
  {
    id: 'humor',
    name: '幽默吐槽',
    note: '口语转折多、短句节奏快，适合轻松科普与测评',
    recipe: { tone: '幽默', sentenceStyle: 'short', goldenLineDensity: 'medium' },
  },
];

export function isTone(value: unknown): value is Tone {
  return typeof value === 'string' && (TONES as string[]).includes(value);
}

/** Coerce arbitrary input into a complete, valid recipe. */
export function normalizeRecipe(input: unknown, fallback: Partial<ContentRecipe> = DEFAULT_RECIPE): ContentRecipe {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const base: ContentRecipe = {
    tone: isTone(source.tone) ? source.tone : isTone(fallback.tone) ? fallback.tone : DEFAULT_RECIPE.tone,
    sentenceStyle: SENTENCE_STYLES.some((item) => item.id === source.sentenceStyle)
      ? (source.sentenceStyle as SentenceStyle)
      : SENTENCE_STYLES.some((item) => item.id === fallback.sentenceStyle)
        ? (fallback.sentenceStyle as SentenceStyle)
        : DEFAULT_RECIPE.sentenceStyle,
    goldenLineDensity: GOLDEN_DENSITIES.some((item) => item.id === source.goldenLineDensity)
      ? (source.goldenLineDensity as GoldenLineDensity)
      : GOLDEN_DENSITIES.some((item) => item.id === fallback.goldenLineDensity)
        ? (fallback.goldenLineDensity as GoldenLineDensity)
        : DEFAULT_RECIPE.goldenLineDensity,
  };
  return base;
}

export function recipeFromPreset(id: string): ContentRecipe {
  const preset = RECIPE_PRESETS.find((item) => item.id === id);
  return normalizeRecipe(preset?.recipe || DEFAULT_RECIPE);
}

/**
 * Resolve the effective recipe for a new script/project.
 * Precedence: workspace default → account style → explicit recipe → explicit tone.
 */
export function resolveRecipe(input: {
  base?: unknown;
  accountStyle?: unknown;
  override?: unknown;
  tone?: unknown;
} = {}): ContentRecipe {
  const base = normalizeRecipe(input.base, DEFAULT_RECIPE);
  const account = input.accountStyle ? normalizeRecipe(input.accountStyle, base) : base;
  const override = input.override ? normalizeRecipe(input.override, account) : account;
  return isTone(input.tone) ? { ...override, tone: input.tone } : override;
}

export function recipeSummary(recipe: ContentRecipe): string {
  const sentence = SENTENCE_STYLES.find((item) => item.id === recipe.sentenceStyle)?.label || recipe.sentenceStyle;
  const golden = GOLDEN_DENSITIES.find((item) => item.id === recipe.goldenLineDensity)?.label || recipe.goldenLineDensity;
  return `${recipe.tone} · ${sentence}句式 · 金句${golden}`;
}

export function recipeOptions() {
  return {
    tones: TONES,
    sentenceStyles: SENTENCE_STYLES,
    goldenDensities: GOLDEN_DENSITIES,
    recipes: RECIPE_PRESETS,
    defaults: DEFAULT_RECIPE,
  };
}
