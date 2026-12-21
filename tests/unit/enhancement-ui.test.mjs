import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settingsView } from '../../frontend/public/js/views/settings.js';
import {
  effectiveSummaryHtml,
  enhancementFieldsHtml,
  enhancementHealthHtml,
  readGlobalEnhancementPayload,
  readProjectEnhancementPatch,
  timingBreakdown,
} from '../../frontend/public/js/views/enhancements-ui.js';

const boot = {
  settings: {
    content: { tone: '干货' },
    brand: { name: '测试', tagline: '', watermark: '', watermarkEnabled: true, ctaText: '关注' },
    llm: { enabled: false, baseUrl: '', model: 'deepseek-chat', apiKey: '' },
    tts: { engine: 'auto', rate: 1, volume: 1, fallback: true },
    render: { gapSec: 0.32, bgmVolume: 0.22, outroSeconds: 3.2, resolution: '1080p', illustrations: true, illustrationMode: 'per-shot', illustrationCount: 2, illustrationMotion: true, illustrationExpression: true, lipSync: 'auto', motion: 'rich', motionStyle: 'auto', pptStoryboard: true, subtitleStyle: 'impact' },
    costs: {},
    quota: {},
    digitalHuman: { provider: 'local', animation: '2d', photoMode: 'wav2lip', endpoint: '', apiKey: '', model: 'default', mode: 'fullframe', command: '', timeoutSec: 600 },
  },
  health: {
    ffmpeg: { ok: true, version: 'ffmpeg 5.1' },
    tts: { edge: true, sapi: false },
    illustration: { ready: true },
    lipSync: { provider: 'wav2lip-onnx', ready: true, degraded: false, message: '口型模型可用' },
    animation: { ready: true },
    motionEngine: { ready: true, message: '动效引擎可用' },
    storyboard: { ready: true, templates: ['ppt-steps', 'ppt-compare-cards'] },
  },
  meta: { ratios: [{ id: '9:16', label: '竖屏' }, { id: '16:9', label: '横屏' }, { id: '1:1', label: '方形' }], tones: ['干货', '故事'], bgm: [], enhancementOptions: undefined },
  avatars: [],
  voices: [],
  stats: { projects: 1, done: 1, weekNew: 1, seconds: 30, plans: 0, accounts: 1 },
};

const fakeRoot = (values) => ({
  querySelector(selector) {
    const match = selector.match(/^#([a-z0-9-]+)$/i);
    if (!match) return null;
    const value = values[match[1]];
    return value === undefined ? null : { value: String(value) };
  },
});

test('global and project enhancement fields expose all four controls and inherit options', () => {
  const globalHtml = enhancementFieldsHtml({
    idPrefix: 'set',
    boot,
    effective: { lipSync: 'on', motion: 'basic', motionStyle: 'business', pptStoryboard: false },
  });
  for (const id of ['set-lip-sync', 'set-motion', 'set-motion-style', 'set-ppt-storyboard']) {
    assert.match(globalHtml, new RegExp(`id="${id}"`));
  }
  assert.match(globalHtml, /value="on" selected/);
  assert.match(globalHtml, /value="basic" selected/);
  assert.match(globalHtml, /value="business" selected/);
  assert.match(globalHtml, /value="false" selected/);
  assert.ok(!/继承全局/.test(globalHtml), 'global fields do not show inherit option');

  const projectHtml = enhancementFieldsHtml({
    idPrefix: 'ps',
    boot,
    effective: { lipSync: 'auto', motion: 'rich', motionStyle: 'auto', pptStoryboard: true },
    sources: { lipSync: 'global', motion: 'project', motionStyle: 'default', pptStoryboard: 'global' },
    overrides: { motion: 'basic' },
    allowInherit: true,
  });
  assert.match(projectHtml, /id="ps-lip-sync"/);
  assert.match(projectHtml, /继承全局（当前：自动.* · 全局）/);
  assert.match(projectHtml, /value="basic" selected/);
  assert.match(projectHtml, /id="ps-ppt-storyboard"/);
});

test('reading selects builds global payload and project override patch (inherit => null)', () => {
  const globalRoot = fakeRoot({
    'set-lip-sync': 'off',
    'set-motion': 'basic',
    'set-motion-style': 'sketch',
    'set-ppt-storyboard': 'false',
  });
  assert.deepEqual(readGlobalEnhancementPayload(globalRoot), {
    lipSync: 'off', motion: 'basic', motionStyle: 'sketch', pptStoryboard: false, illustrationMotion: true,
  });
  const projectRoot = fakeRoot({
    'ps-lip-sync': 'on',
    'ps-motion': '',
    'ps-motion-style': 'business',
    'ps-ppt-storyboard': '',
  });
  assert.deepEqual(readProjectEnhancementPatch(projectRoot), {
    lipSync: 'on', motion: null, motionStyle: 'business', pptStoryboard: null,
  });
});

test('health and effective summary expose readiness, degradation and sources', () => {
  const healthHtml = enhancementHealthHtml({
    lipSync: { ready: true, degraded: true, provider: 'wav2lip-onnx', message: '降级中' },
    animation: { ready: true },
    motionEngine: { ready: false, message: '缺少依赖' },
    storyboard: { ready: true, templates: ['ppt-steps', 'ppt-compare-cards'] },
  });
  assert.match(healthHtml, /口型同步/);
  assert.match(healthHtml, /降级/);
  assert.match(healthHtml, /分镜动效引擎/);
  assert.match(healthHtml, /缺少依赖/);
  assert.match(healthHtml, /ppt-steps · ppt-compare-cards/);

  const summary = effectiveSummaryHtml(boot, {
    effective: { lipSync: 'on', motion: 'basic', motionStyle: 'business', pptStoryboard: false },
    sources: { lipSync: 'project', motion: 'global', motionStyle: 'project', pptStoryboard: 'project' },
  }, boot.health);
  assert.match(summary, /开启 · 项目/);
  assert.match(summary, /基础.*\/ 商务 PPT · 全局/);
  assert.match(summary, /关闭 · 项目/);
  assert.match(timingBreakdown([{ message: '耗时分解：配音 1.0s · 分镜动画 2.0s · 总耗时 3.0s' }]), /分镜动画 2\.0s/);
  assert.equal(timingBreakdown([{ message: '普通日志' }]), '');
});

test('settingsView renders global enhancement controls, health cards and keeps legacy toggles', async () => {
  const view = await settingsView({ state: { boot } });
  assert.match(view.html, /口型同步与分镜动效/);
  assert.match(view.html, /id="set-lip-sync"/);
  assert.match(view.html, /id="set-ppt-storyboard"/);
  assert.match(view.html, /data-enhancement-health/);
  assert.match(view.html, /动效引擎可用/);
  assert.match(view.html, /data-toggle="illustrationMotion"/);
  assert.match(view.html, /data-action="save"/);
});
