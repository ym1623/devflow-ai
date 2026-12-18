import { all, get, jsonParse, run } from './db.ts';
import { DEFAULT_RECIPE } from './recipe.ts';
import type { ContentRecipe } from './recipe.ts';

export interface AppSettings {
  content: ContentRecipe;
  brand: {
    name: string;
    watermark: string;
    watermarkEnabled: boolean;
    tagline: string;
    ctaText: string;
  };
  llm: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    model: string;
    temperature: number;
  };
  tts: {
    engine: 'auto' | 'edge' | 'sapi';
    rate: number;
    volume: number;
    /** 云端配音失败时是否用本地 SAPI 兜底（默认开） */
    fallback: boolean;
  };
  render: {
    fps: number;
    resolution: '720p' | '1080p';
    subtitleStyle: string;
    gapSec: number;
    bgmVolume: number;
    outroSeconds: number;
    illustrations: boolean;
    illustrationMode: 'per-shot' | 'key';
    illustrationCount: number;
    illustrationMotion: boolean;
    illustrationExpression: boolean;
  };
  costs: {
    cloudAvatarPerSecond: number;
    ttsPerThousandChars: number;
    llmPerCall: number;
    editingPerVideo: number;
  };
  quota: {
    used: number;
    total: number;
  };
  digitalHuman: {
    provider: 'local' | 'http' | 'command';
    animation: '2d' | 'static';
    photoMode: 'wav2lip' | 'static';
    endpoint: string;
    apiKey: string;
    model: string;
    mode: 'fullframe';
    command: string;
    timeoutSec: number;
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  content: { ...DEFAULT_RECIPE },
  brand: {
    name: 'VoiceStage 口播工场',
    tagline: '一个人，就是一支口播团队',
    watermark: '@口播工场',
    watermarkEnabled: true,
    ctaText: '关注我，每周拆一个能上手的实战方法',
  },
  llm: {
    enabled: false,
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    temperature: 0.7,
  },
  tts: {
    engine: 'auto',
    rate: 1,
    volume: 1,
    fallback: true,
  },
  render: {
    fps: 25,
    resolution: '1080p',
    subtitleStyle: 'impact',
    gapSec: 0.32,
    bgmVolume: 0.22,
    outroSeconds: 3.2,
    illustrations: true,
    illustrationMode: 'per-shot',
    illustrationCount: 2,
    illustrationMotion: true,
    illustrationExpression: true,
  },
  costs: {
    cloudAvatarPerSecond: 0.35,
    ttsPerThousandChars: 0.12,
    llmPerCall: 0.02,
    editingPerVideo: 0.5,
  },
  quota: { used: 0, total: 240 },
  digitalHuman: {
    provider: 'local',
    animation: '2d',
    photoMode: 'wav2lip',
    endpoint: '',
    apiKey: '',
    model: 'default',
    mode: 'fullframe',
    command: '',
    timeoutSec: 600,
  },
};

function merge<T>(base: T, patch: Partial<T>): T {
  return { ...base, ...patch } as T;
}

export function getSettings(): AppSettings {
  const rows = all<{ key: string; value: string }>('SELECT key, value FROM settings');
  const stored: Record<string, any> = {};
  for (const row of rows) stored[row.key] = jsonParse(row.value, {});
  return {
    content: merge(DEFAULT_SETTINGS.content, stored.content || {}),
    brand: merge(DEFAULT_SETTINGS.brand, stored.brand || {}),
    llm: merge(DEFAULT_SETTINGS.llm, stored.llm || {}),
    tts: merge(DEFAULT_SETTINGS.tts, stored.tts || {}),
    render: merge(DEFAULT_SETTINGS.render, stored.render || {}),
    costs: merge(DEFAULT_SETTINGS.costs, stored.costs || {}),
    quota: merge(DEFAULT_SETTINGS.quota, stored.quota || {}),
    digitalHuman: merge(DEFAULT_SETTINGS.digitalHuman, stored.digitalHuman || {}),
  };
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const current = getSettings();
  const next: AppSettings = { ...current, ...patch };
  for (const key of Object.keys(next) as (keyof AppSettings)[]) {
    const value = JSON.stringify({ ...DEFAULT_SETTINGS[key], ...(next[key] as object) });
    run(
      'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      value,
    );
  }
  return next;
}

export function hasSetting(key: string): boolean {
  return Boolean(get('SELECT 1 as ok FROM settings WHERE key = ?', key));
}
