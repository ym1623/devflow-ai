import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectVoiceForLanguage } from '../../backend/src/tts.ts';

const zhVoice = { id: 'zh', name: '晓晓', voiceKey: 'zh-CN-XiaoxiaoNeural', engine: 'edge', lang: 'zh-CN' };
const sapiVoice = { id: 'sapi', name: '慧慧', voiceKey: 'Microsoft Huihui Desktop', engine: 'sapi', lang: 'zh-CN' };
const enVoice = { id: 'en', name: 'Aria', voiceKey: 'en-US-AriaNeural', engine: 'edge', lang: 'en-US' };

test('Chinese projects keep the selected voice', () => {
  assert.equal(selectVoiceForLanguage(zhVoice, 'zh', [zhVoice, enVoice]).id, 'zh');
  assert.equal(selectVoiceForLanguage(enVoice, 'zh', [zhVoice, enVoice]).id, 'en');
});

test('English projects using a Chinese voice switch to the English seed voice', () => {
  const picked = selectVoiceForLanguage(zhVoice, 'en', [zhVoice, enVoice]);
  assert.equal(picked.id, 'en');
  assert.equal(picked.voiceKey, 'en-US-AriaNeural');
  const fromSapi = selectVoiceForLanguage(sapiVoice, 'en', [sapiVoice, zhVoice, enVoice]);
  assert.equal(fromSapi.id, 'en');
});

test('English projects already on an English voice stay unchanged', () => {
  assert.equal(selectVoiceForLanguage(enVoice, 'en', [zhVoice, enVoice]).id, 'en');
});

test('without any English seed voice, English projects fall back to the standard Edge English voice', () => {
  const picked = selectVoiceForLanguage(zhVoice, 'en', [zhVoice, sapiVoice]);
  assert.equal(picked.voiceKey, 'en-US-AriaNeural');
  assert.equal(picked.engine, 'edge');
});
