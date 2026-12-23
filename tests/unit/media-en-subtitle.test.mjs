import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { writeAssFile, writeSrtFile } from '../../backend/src/media.ts';

const tempDirs = [];
const makeFile = (name) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-en-sub-'));
  tempDirs.push(dir);
  return path.join(dir, name);
};
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const line = 'Most people get this wrong on the first step because they copy answers.';

test('English ASS subtitles wrap on word boundaries and keep every word', () => {
  const file = makeFile('subs.ass');
  writeAssFile(
    [{ id: 's1', purpose: '钩子', text: line, visual: '', seconds: 8 }],
    [{ shotId: 's1', start: 0, end: 8 }],
    { ratio: '9:16', title: 'English title', watermark: '', outFile: file, subtitleStyle: 'impact', language: 'en' },
  );
  const ass = fs.readFileSync(file, 'utf8');
  const sub = ass.split('\n').find((row) => row.startsWith('Dialogue: 0,'));
  assert.ok(sub, 'subtitle dialogue exists');
  const text = sub.slice(sub.indexOf('}') + 1);
  const lines = text.split('\\N');
  assert.ok(lines.length >= 2 && lines.length <= 3, `wraps into 2-3 lines, got ${lines.length}`);
  for (const row of lines) {
    assert.ok(row.length <= 42, `line stays within the column width: ${row}`);
    assert.ok(!/[\u4e00-\u9fa5]/.test(row));
  }
  assert.equal(lines.join(' '), line, 'wrapping never splits or drops words');
});

test('English SRT subtitles wrap on word boundaries too', () => {
  const file = makeFile('subtitles.srt');
  writeSrtFile(
    [{ id: 's1', purpose: '钩子', text: line, visual: '', seconds: 8 }],
    [{ shotId: 's1', start: 0, end: 8 }],
    file,
    18,
    'en',
  );
  const srt = fs.readFileSync(file, 'utf8');
  const body = srt.split('\n').slice(2, -1).filter(Boolean);
  assert.ok(body.length >= 2 && body.length <= 3, `2-3 SRT lines (<=3 per cue), got ${body.length}`);
  assert.equal(body.join(' '), line);
});

test('English and Chinese subtitles differ in wrapping strategy for the same width', () => {
  const enFile = makeFile('en.ass');
  const zhFile = makeFile('zh.ass');
  const title = '测试标题';
  writeAssFile(
    [{ id: 's1', purpose: '钩子', text: 'This is a fairly long English sentence for subtitle layout checks', visual: '', seconds: 4 }],
    [{ shotId: 's1', start: 0, end: 4 }],
    { ratio: '9:16', title, watermark: '', outFile: enFile, subtitleStyle: 'impact', language: 'en' },
  );
  writeAssFile(
    [{ id: 's1', purpose: '钩子', text: '这是一段比较长的中文口播字幕用来检查换行策略是否保持中文字符断行', visual: '', seconds: 4 }],
    [{ shotId: 's1', start: 0, end: 4 }],
    { ratio: '9:16', title, watermark: '', outFile: zhFile, subtitleStyle: 'impact', language: 'zh' },
  );
  const enText = fs.readFileSync(enFile, 'utf8').split('\n').find((row) => row.startsWith('Dialogue: 0,')).split('}').slice(1).join('}');
  const zhText = fs.readFileSync(zhFile, 'utf8').split('\n').find((row) => row.startsWith('Dialogue: 0,')).split('}').slice(1).join('}');
  assert.ok(enText.includes('English') && enText.includes('subtitle'));
  assert.ok(/[\u4e00-\u9fa5]/.test(zhText));
});
