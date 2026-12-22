/**
 * T-57 P1 subtitle fix: online Edge TTS long shot narration must wrap inside
 * the 86% canvas width with margins and split into sequential <=3-line cues
 * instead of overflowing or concatenating overflow into the last line.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { writeAssFile } from '../../backend/src/media.ts';
import { wrapSubtitleCues } from '../../backend/src/utils.ts';

const tempDirs = [];
const makeFile = (name) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-sub-fix-'));
  tempDirs.push(dir);
  return path.join(dir, name);
};
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const charUnits = (char) => {
  if (/\s/.test(char)) return 0.35;
  if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1.02;
  return 0.6;
};
const units = (text) => [...text].reduce((sum, char) => sum + charUnits(char), 0);
const startsWithPunct = (line) => /^[，。！？、；：,.!?;:…]/.test(line);

const longCompare = '以前是手工排期，每天反复确认标题配图发布时间和复盘数据导致重复劳动效率很低，标题写两次；现在是内容产线，一次脚本拆多镜，自动生成分镜，定时发布，数据回流复盘。';

test('wrapSubtitleCues splits long Chinese narration into <=3-line cues with strict width and punctuation safety', () => {
  const maxUnits = 15;
  const cues = wrapSubtitleCues(longCompare, maxUnits, 3, 'zh');
  assert.ok(cues.length >= 2, `expected multiple cues for ${[...longCompare].length} chars, got ${cues.length}`);
  for (const cue of cues) {
    assert.ok(cue.length >= 1 && cue.length <= 3, `cue lines ${cue.length} <= 3`);
    for (const line of cue) {
      assert.ok(!startsWithPunct(line), `line starts with punctuation: ${line}`);
      assert.ok(units(line) <= maxUnits + 1e-6, `line units ${units(line).toFixed(2)} <= ${maxUnits}: ${line}`);
    }
  }
  assert.equal(cues.flat().join(''), longCompare.replace(/\s+/g, ' ').trim(), 'all narration text is preserved exactly');
  const first = cues[0];
  assert.ok(first.length === 3, `first cue fills 3 lines (${first.length})`);
});

test('ASS subtitles emit sequential <=3-line cues that fit 86% width with margins for long Chinese text', () => {
  const file = makeFile('subs.ass');
  writeAssFile(
    [{ id: 's1', purpose: '案例', text: longCompare, visual: '', seconds: 10 }],
    [{ shotId: 's1', start: 0, end: 10 }],
    { ratio: '9:16', resolution: '1080p', title: '字幕测试', watermark: '', outFile: file, subtitleStyle: 'impact', language: 'zh' },
  );
  const ass = fs.readFileSync(file, 'utf8');
  const dialogues = ass.split('\n').filter((row) => row.startsWith('Dialogue: 0,'));
  assert.ok(dialogues.length >= 2, `expected >=2 subtitle cues, got ${dialogues.length}`);
  const fontSize = 58;
  const maxUnits = Math.floor(Math.round(1080 * 0.86) / (fontSize * 1.05));
  const parseTime = (value) => {
    const [h, m, s] = value.split(':');
    const seconds = Number(s.replace(',', '.'));
    return Number(h) * 3600 + Number(m) * 60 + Number(seconds);
  };
  let previousEnd = 0;
  const allText = [];
  for (const row of dialogues) {
    const fields = row.slice('Dialogue: 0,'.length).split(',');
    const start = parseTime(fields[0]);
    const end = parseTime(fields[1]);
    assert.ok(start >= previousEnd - 0.011, `cue start ${start} >= previousEnd ${previousEnd}`);
    assert.ok(end > start, `cue duration positive: ${start}-${end}`);
    previousEnd = end;
    const text = row.slice(row.indexOf('}') + 1).split('\\N');
    assert.ok(text.length >= 1 && text.length <= 3, `cue lines ${text.length} <= 3`);
    for (const line of text) {
      assert.ok(!startsWithPunct(line), `line starts with punctuation: ${line}`);
      const lineUnits = units(line);
      assert.ok(lineUnits <= maxUnits + 1e-6, `ASS line units ${lineUnits.toFixed(2)} <= ${maxUnits}: ${line}`);
      assert.ok(lineUnits * fontSize <= 1080 * 0.86 + 1, `ASS line pixel width ${(lineUnits * fontSize).toFixed(1)} fits 86% width: ${line}`);
    }
    allText.push(...text);
  }
  assert.ok(Math.abs(previousEnd - 10) <= 0.02, `cues cover the shot duration, end=${previousEnd}`);
  assert.equal(allText.join(''), longCompare.replace(/\s+/g, ' ').trim(), 'ASS cues preserve every narration character');
});
