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
import { subtitleWrapMetrics, writeAssFile, writeSrtFile } from '../../backend/src/media.ts';
import { allocateSubtitleCueTimings, wrapSubtitleCues } from '../../backend/src/utils.ts';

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

test('PM subtitle rules: >=56px side margins, protected mixed tokens, orphan balancing, cue min duration and SRT/ASS timing parity', () => {
  const metrics = subtitleWrapMetrics('9:16', '1080p');
  assert.ok(metrics.sideMargin >= 56, `side margin ${metrics.sideMargin}px >= 56px`);
  const maxUnits = metrics.maxChars;
  const mixed = 'AI 3–5 分钟完成三到五分钟流程，AI storyboard 输出 1080p 视频，3 到 5 个步骤。';
  const cues = wrapSubtitleCues(mixed, maxUnits, 3, 'zh');
  const lines = cues.flat();
  for (const token of ['AI', '3–5', '三到五分钟', 'storyboard', '1080p']) {
    assert.ok(lines.some((line) => line.includes(token)), `protected token "${token}" must not be split across lines: ${JSON.stringify(lines)}`);
  }
  for (const cuesItem of cues) {
    for (const line of cuesItem) {
      assert.ok(!startsWithPunct(line), `line starts with punctuation: ${line}`);
      const lineUnits = units(line);
      assert.ok(lineUnits <= maxUnits + 1e-6, `line units ${lineUnits} <= ${maxUnits}: ${line}`);
      assert.ok(lineUnits * metrics.fontSize <= 1080 - 2 * 56 + 1, `line pixel width ${(lineUnits * metrics.fontSize).toFixed(1)} leaves >=56px side margins`);
    }
  }
  assert.equal(lines.join('').replace(/\s+/g, ''), mixed.replace(/\s+/g, ''), 'mixed text preserved');

  // V-01g: a pure numeral run is one semantic token and is kept intact; use a
  // multi-token no-punctuation phrase here to exercise the orphan-balancing rule.
  const orphanCues = wrapSubtitleCues('你好世界再见朋友', 8, 3, 'zh');
  for (const cue of orphanCues) {
    if (cue.length > 1) {
      const lastChars = [...cue[cue.length - 1]].length;
      assert.ok(lastChars >= 3, `orphan last line rebalanced to >=3 chars: ${JSON.stringify(cue)}`);
    }
    for (const line of cue) assert.ok(units(line) <= 8 + 1e-6, `line units ${units(line)} <= 8: ${line}`);
  }

  const timings = allocateSubtitleCueTimings([['十个字十个字十个字'], ['一']], 0, 4, 0.8);
  assert.ok(timings.length === 2);
  assert.ok(timings[0].start === 0 && timings[1].end === 4);
  assert.ok(Math.abs(timings[0].end - timings[1].start) <= 1e-9, 'cues do not overlap');
  for (const timing of timings) assert.ok(timing.end - timing.start >= 0.8 - 1e-9, `cue duration ${timing.end - timing.start} >= 0.8s`);

  const assFile = makeFile('parity.ass');
  const srtFile = makeFile('parity.srt');
  writeAssFile(
    [{ id: 's1', purpose: '案例', text: longCompare, visual: '', seconds: 10 }],
    [{ shotId: 's1', start: 0, end: 10 }],
    { ratio: '9:16', resolution: '1080p', title: '字幕测试', watermark: '', outFile: assFile, subtitleStyle: 'impact', language: 'zh' },
  );
  writeSrtFile(
    [{ id: 's1', purpose: '案例', text: longCompare, visual: '', seconds: 10 }],
    [{ shotId: 's1', start: 0, end: 10 }],
    srtFile,
    metrics.maxChars,
    'zh',
  );
  const parseAssTime = (value) => {
    const [h, m, rest] = value.split(':');
    return Number(h) * 3600 + Number(m) * 60 + Number(rest.replace(',', '.'));
  };
  const assCues = fs.readFileSync(assFile, 'utf8').split('\n').filter((row) => row.startsWith('Dialogue: 0,')).map((row) => {
    const fields = row.slice('Dialogue: 0,'.length).split(',');
    return {
      start: parseAssTime(fields[0]),
      end: parseAssTime(fields[1]),
      lines: row.slice(row.indexOf('}') + 1).split('\\N'),
    };
  });
  const srtBlocks = fs.readFileSync(srtFile, 'utf8').trim().split(/\n\n+/);
  const srtCues = srtBlocks.map((block) => {
    const [indexLine, timeLine, ...lines] = block.split('\n');
    const [startText, endText] = timeLine.split(' --> ');
    const parseSrt = (value) => {
      const [hms, ms] = value.split(',');
      const [h, m, ss] = hms.split(':');
      return Number(h) * 3600 + Number(m) * 60 + Number(ss) + Number(ms) / 1000;
    };
    return { index: Number(indexLine), start: parseSrt(startText), end: parseSrt(endText), lines };
  });
  assert.equal(srtCues.length, assCues.length, 'SRT and ASS use the same cue count');
  for (let index = 0; index < assCues.length; index++) {
    assert.equal(srtCues[index].index, index + 1);
    assert.ok(Math.abs(srtCues[index].start - assCues[index].start) <= 0.011, 'SRT/ASS cue start aligned');
    assert.ok(Math.abs(srtCues[index].end - assCues[index].end) <= 0.011, 'SRT/ASS cue end aligned');
    assert.deepEqual(srtCues[index].lines, assCues[index].lines, 'SRT/ASS cue lines match');
    assert.ok(assCues[index].end - assCues[index].start >= 0.8 - 0.011, 'ASS cue >=0.8s');
  }
});
