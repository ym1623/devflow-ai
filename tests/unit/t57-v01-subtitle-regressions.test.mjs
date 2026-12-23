/**
 * T-57 PM visual review V-01 (P1) regression: real 60s/30s online narration
 * must split cues on punctuation/clause boundaries and wrap lines on semantic
 * word boundaries (no mid-word cue/line breaks, no line-start punctuation, no
 * orphan line, balanced line widths), with SRT/ASS outro trimming parity.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-v01-sub-'));
  tempDirs.push(dir);
  return path.join(dir, name);
};
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const narration60V3 = [
  '别再靠灵感做内容，稳定产出靠系统。',
  '今天没选题，明天没方向，后天还是重复。',
  '第一步，定目标，列指标。第二步，做小样，验证核心假设，记录用户反馈并复盘结论。第三步，复盘数据，放大动作。第四步，写成清单，执行。第五步，每周检查，优化。',
  '以前手工排期，每天反复确认标题配图发布时间和复盘数据导致效率很低，复盘靠感觉；现在内容产线，一次拆多镜，自动生成分镜。',
  '选题、脚本、拍摄、复盘成线。',
  '正脸光线，收音清楚，结尾给指令。',
  '工具多未必好，稳定产线更重要。',
  '灵感会枯竭，系统复利。',
  '从今天起，下条内容交给系统。',
];

const narration60 = [
  '别再靠灵感，靠系统。',
  '今天没选题，明天没方向。',
  '第一步，定目标，列指标。第二步，做小样，验证核心假设和关键指标数据并记录真实用户反馈与完整复盘结论。第三步，复盘数据，放大动作。第四步，写成清单，执行。第五步，每周检查，优化。',
  '以前手工排期，每天反复确认标题配图发布时间和复盘数据导致整体效率非常低效，复盘靠感觉；现在内容产线，一次拆多镜，自动生成分镜。',
  '选题、脚本、拍摄、复盘成线。',
  '正脸光线，收音清楚，结尾给指令。',
  '工具多未必好，稳定产线更重要。',
  '灵感会枯竭，系统复利。',
  '从今天起，下条内容交给系统。',
];

const narration30 = [
  '别再靠灵感做内容了，今天分享稳定产出的内容系统。',
  '第一步，定目标，列指标。第二步，做小样，验证。第三步，复盘，放大动作。',
  '以前手工排期，标题写两次，配图等半天；现在内容产线，自动生成分镜，定时发布。',
  '把选题、脚本、拍摄、复盘交给系统，按同一套动作发布。',
];

const charUnits = (char) => {
  if (/\s/.test(char)) return 0.35;
  if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1.02;
  return 0.6;
};
const units = (text) => [...text].reduce((sum, char) => sum + charUnits(char), 0);
const STARTS_PUNCT = /^[，。！？、；：,.!?;:…）】》」』”’]/;
const ENDS_PUNCT = /[，。！？；：、,.!?;:…]$/;

// Words that must never be cut by a cue or line boundary in the shipped samples.
const protectedWords = [
  '反馈', '检查', '感觉', '确认', '复盘', '标题', '配图', '自动', '数据', '稳定', '重要',
  '内容', '产线', '用户', '核心', '假设', '指标', '记录', '真实', '完整', '结论', '验证',
  '关键', '排期', '手工', '反复', '发布', '时间', '导致', '整体', '效率', '非常', '低效',
  '核心假设', '真实用户', '关键指标', '整体效率', '内容产线', '复盘数据', '发布时间', '标点符号',
  '动作', '清单', '执行', '优化', '每周', '选题', '脚本', '拍摄', '正脸', '光线', '收音',
  '清楚', '结尾', '指令', '工具', '未必', '灵感', '枯竭', '系统', '复利', '今天', '明天',
  '方向', '第一步', '第二步', '第三步', '第四步', '第五步', '拆多镜', '分镜', '生成',
];

function assertNoProtectedSplit(cues, source, words) {
  const joined = cues.flat().join('');
  assert.equal(joined, source.replace(/\s+/g, ''), 'all source text preserved');
  const boundaries = new Set();
  let cursor = 0;
  for (const cue of cues) {
    for (const line of cue) {
      cursor += [...line].length;
      boundaries.add(cursor);
    }
  }
  boundaries.delete(cursor);
  for (const word of words) {
    let from = 0;
    while (true) {
      const at = joined.indexOf(word, from);
      if (at < 0) break;
      for (let split = at + 1; split < at + word.length; split++) {
        assert.ok(!boundaries.has(split), `word "${word}" split at char ${split} in ${joined}`);
      }
      from = at + word.length;
    }
  }
}

function assertRealNarration(label, shotTexts) {
  const metrics = subtitleWrapMetrics('9:16', '1080p');
  const maxUnits = metrics.maxChars;
  for (const text of shotTexts) {
    const cues = wrapSubtitleCues(text, maxUnits, 3, 'zh');
    assert.ok(cues.length >= 1, `${label} cues generated for ${text.slice(0, 12)}`);
    for (let index = 0; index < cues.length; index++) {
      const cue = cues[index];
      assert.ok(cue.length >= 1 && cue.length <= 3, `${label} cue lines <=3: ${JSON.stringify(cue)}`);
      for (const line of cue) {
        assert.ok(line.trim().length >= 3, `${label} no 1-2 char line/orphan: "${line}" in ${JSON.stringify(cue)}`);
        assert.ok(!STARTS_PUNCT.test(line), `${label} line starts with punctuation: "${line}"`);
        const lineUnits = units(line);
        assert.ok(lineUnits <= maxUnits + 1e-6, `${label} line units ${lineUnits.toFixed(2)} <= ${maxUnits}: "${line}"`);
        assert.ok(lineUnits * metrics.fontSize <= 1080 - 2 * 56 + 1, `${label} line width leaves >=56px margins: "${line}"`);
      }
      if (index < cues.length - 1) {
        assert.ok(ENDS_PUNCT.test(cue[cue.length - 1]), `${label} non-final cue ends with punctuation: ${JSON.stringify(cue)}`);
      }
      if (cue.length > 1) {
        const widths = cue.map((line) => units(line));
        // V-01g prioritizes punctuation/clause boundaries; 6.5 units (<= 6.5 CJK glyphs)
        // still rejects extreme imbalance while allowing clause-aligned lines.
        assert.ok(Math.max(...widths) - Math.min(...widths) <= 6.5, `${label} balanced line widths: ${JSON.stringify(cue)} (${widths.map((w) => w.toFixed(1)).join('/')})`);
      }
    }
    assertNoProtectedSplit(cues, text, protectedWords);
  }
}

test('V-01 real 60s narration splits by clause and never breaks protected words across cues or lines', () => {
  assertRealNarration('60s', narration60);
  const steps = wrapSubtitleCues(narration60[2], subtitleWrapMetrics('9:16', '1080p').maxChars, 3, 'zh');
  assert.ok(steps.length >= 2 && steps.length <= 4, `steps cues ${steps.length}`);
  assert.ok(steps.flat().some((line) => line.includes('第二步，')), '第二步 stays intact on a line');
  assert.ok(steps.flat().every((line) => line !== '第' && !line.startsWith('二步')), 'no 第 orphan line');
  const compare = wrapSubtitleCues(narration60[3], subtitleWrapMetrics('9:16', '1080p').maxChars, 3, 'zh');
  assert.ok(compare.length >= 2, 'compare split into sequential cues');
  assert.ok(compare.flat().every((line) => !/^(题|图|镜)/.test(line)), 'no 标题/配图/多镜 tail orphan line');
});

test('V-02 revised primary 60s narration (shortened semantic copy) wraps without any word split or orphan', () => {
  assertRealNarration('60s-v3', narration60V3);
  const compare = wrapSubtitleCues(narration60V3[3], subtitleWrapMetrics('9:16', '1080p').maxChars, 3, 'zh');
  assert.ok(compare.flat().every((line) => !line.endsWith('…')), 'V-02 primary compare copy has no ellipsis');
});

test('V-01 real 30s narration splits by clause and never breaks protected words across cues or lines', () => {
  assertRealNarration('30s', narration30);
  const steps = wrapSubtitleCues(narration30[1], subtitleWrapMetrics('9:16', '1080p').maxChars, 3, 'zh');
  assert.ok(steps.length >= 1 && steps.flat().length >= 2, '30s steps wrap into balanced lines');
  assert.equal(steps.flat().join(''), narration30[1], '30s steps text preserved');
  const compare = wrapSubtitleCues(narration30[2], subtitleWrapMetrics('9:16', '1080p').maxChars, 3, 'zh');
  assert.ok(compare.flat().some((line) => line.includes('自动')), '自动 stays intact');
  assert.ok(compare.flat().some((line) => line.includes('标题')), '标题 stays intact');
});

test('V-01 SAPI fallback long compare narration keeps compounds intact across semantic cues', () => {
  const text = '以前是手工排期，标题要写两次，配图要等半天，发布还要盯时间，复盘全凭感觉；现在是内容产线，一次脚本拆多镜，自动生成分镜，定时发布，数据回流复盘。';
  assertRealNarration('sapi', [text]);
  const cues = wrapSubtitleCues(text, subtitleWrapMetrics('9:16', '1080p').maxChars, 3, 'zh');
  assert.ok(cues.flat().some((line) => line.includes('标题要写两次')), '标题要写两次 stays intact');
  assert.ok(cues.flat().some((line) => line.includes('要等半天') || line.includes('等半天')), '等半天 stays intact');
  assert.ok(cues.flat().some((line) => line.includes('盯时间')), '盯时间 stays intact');
});

test('V-01 mixed protected tokens and long single clause stay within width with punctuation attached', () => {
  const metrics = subtitleWrapMetrics('9:16', '1080p');
  const mixed = 'AI 3–5 分钟完成三到五分钟流程，AI storyboard 输出 1080p 视频，3 到 5 个步骤。';
  const cues = wrapSubtitleCues(mixed, metrics.maxChars, 3, 'zh');
  const mixedLines = cues.flat();
  for (const token of ['AI', '3–5', '三到五分钟', 'storyboard', '1080p']) {
    assert.ok(mixedLines.some((line) => line.includes(token)), `protected token "${token}" stays on one line: ${JSON.stringify(mixedLines)}`);
  }
  assert.equal(mixedLines.join('').replace(/\s+/g, ''), mixed.replace(/\s+/g, ''), 'mixed text preserved');
  for (const cue of cues) {
    for (const line of cue) {
      assert.ok(!STARTS_PUNCT.test(line), `mixed line starts with punctuation: "${line}"`);
      assert.ok(units(line) <= metrics.maxChars + 1e-6, `mixed width "${line}"`);
    }
  }
  const longClause = '这是一个特别长的没有标点符号的超长中文句子用来检查单句超过三行时的按词平衡拆分是否保留完整词语并且不会把文字从词语中间切开还需要保持每行宽度均衡。';
  const split = wrapSubtitleCues(longClause, metrics.maxChars, 3, 'zh');
  assert.ok(split.length >= 2, 'long clause splits into multiple cues');
  for (const cue of split) {
    assert.ok(cue.length >= 1 && cue.length <= 3, `long clause cue <=3 lines: ${JSON.stringify(cue)}`);
  }
  assert.equal(split.flat().join(''), longClause, 'long clause preserved');
  assertNoProtectedSplit(split, longClause, ['标点符号', '超长', '中文', '句子', '检查', '拆分', '完整', '词语', '宽度', '均衡']);
});

function parseAssCues(text) {
  return text.split('\n').filter((row) => row.startsWith('Dialogue: 0,')).map((row) => {
    const fields = row.slice('Dialogue: 0,'.length).split(',');
    const parse = (value) => {
      const [h, m, s] = value.split(':');
      return Number(h) * 3600 + Number(m) * 60 + Number(s.replace(',', '.'));
    };
    return {
      start: parse(fields[0]),
      end: parse(fields[1]),
      lines: row.slice(row.indexOf('}') + 1).split('\\N'),
    };
  });
}

function parseSrtCues(text) {
  return text.trim().split(/\n\n+/).filter(Boolean).map((block) => {
    const [indexLine, timeLine, ...lines] = block.split('\n');
    const [startText, endText] = timeLine.split(' --> ');
    const parse = (value) => {
      const [hms, ms] = value.split(',');
      const [h, m, ss] = hms.split(':');
      return Number(h) * 3600 + Number(m) * 60 + Number(ss) + Number(ms) / 1000;
    };
    return { index: Number(indexLine), start: parse(startText), end: parse(endText), lines };
  });
}

test('V-01 wrapping is deterministic across repeated calls with fixed zh locale (no locale jitter)', () => {
  const metrics = subtitleWrapMetrics('9:16', '1080p');
  const samples = [...narration60, ...narration30, '以前是手工排期，标题要写两次，配图要等半天，发布还要盯时间，复盘全凭感觉；现在是内容产线，一次脚本拆多镜，自动生成分镜，定时发布，数据回流复盘。'];
  const previous = { LC_ALL: process.env.LC_ALL, LANG: process.env.LANG };
  try {
    for (const locale of ['zh_CN.UTF-8', 'en_US.UTF-8', 'C']) {
      process.env.LC_ALL = locale;
      process.env.LANG = locale;
      for (const text of samples) {
        const baseline = wrapSubtitleCues(text, metrics.maxChars, 3, 'zh');
        for (let index = 0; index < 4; index += 1) {
          assert.deepEqual(wrapSubtitleCues(text, metrics.maxChars, 3, 'zh'), baseline, `deterministic output for ${text.slice(0, 12)} @${locale}`);
        }
        const english = 'Most people get this wrong on the first step because they copy answers.';
        const enBase = wrapSubtitleCues(english, 18, 3, 'en');
        assert.deepEqual(wrapSubtitleCues(english, 18, 3, 'en'), enBase, `deterministic English output @${locale}`);
      }
    }
  } finally {
    if (previous.LC_ALL === undefined) delete process.env.LC_ALL; else process.env.LC_ALL = previous.LC_ALL;
    if (previous.LANG === undefined) delete process.env.LANG; else process.env.LANG = previous.LANG;
  }
});

test('V-01 SRT matches ASS cue text/timing and outro trim/drop semantics', () => {
  const shotLong = {
    id: 's1', purpose: '案例', text: '以前是手工排期，每天反复确认标题配图发布时间和复盘数据导致重复劳动效率很低，标题写两次，配图等半天；现在是内容产线，一次脚本拆多镜，自动生成分镜，定时发布，数据回流复盘。', visual: '', seconds: 10,
  };
  const shotEnd = { id: 's2', purpose: '结尾', text: '从今天起，把下条内容交给系统。', visual: '', seconds: 4 };
  const shots = [shotLong, shotEnd];
  const timings = [{ shotId: 's1', start: 0, end: 10 }, { shotId: 's2', start: 10, end: 14 }];
  const metrics = subtitleWrapMetrics('9:16', '1080p');
  const outro = { enabled: true, text: '关注我，每周拆一个能上手的实战方法', brand: 'VoiceStage', seconds: 2 };
  const assFile = makeFile('outro.ass');
  const srtOutroFile = makeFile('outro.srt');
  const srtNoOutroFile = makeFile('no-outro.srt');
  writeAssFile(shots, timings, {
    ratio: '9:16', title: '字幕测试', watermark: '', outFile: assFile, subtitleStyle: 'impact', resolution: '1080p', language: 'zh', outro,
  });
  writeSrtFile(shots, timings, srtOutroFile, metrics.maxChars, 'zh', outro);
  writeSrtFile(shots, timings, srtNoOutroFile, metrics.maxChars, 'zh');
  const assCues = parseAssCues(fs.readFileSync(assFile, 'utf8'));
  const srtCues = parseSrtCues(fs.readFileSync(srtOutroFile, 'utf8'));
  const noOutroCues = parseSrtCues(fs.readFileSync(srtNoOutroFile, 'utf8'));
  assert.ok(assCues.length >= 2, 'ASS has subtitle cues before outro');
  assert.equal(srtCues.length, assCues.length, 'SRT/ASS subtitle cue count equal with outro');
  const outroStart = 14 - 2;
  for (let index = 0; index < assCues.length; index++) {
    assert.equal(srtCues[index].index, index + 1);
    assert.ok(Math.abs(srtCues[index].start - assCues[index].start) <= 0.011, 'SRT/ASS start parity');
    assert.ok(Math.abs(srtCues[index].end - assCues[index].end) <= 0.011, 'SRT/ASS end parity');
    assert.deepEqual(srtCues[index].lines, assCues[index].lines, 'SRT/ASS text parity');
    assert.ok(srtCues[index].end <= outroStart + 0.011, `subtitle ends before outroStart ${outroStart}: ${JSON.stringify(srtCues[index])}`);
    assert.ok(srtCues[index].end - srtCues[index].start >= 0.8 - 0.011, 'cue >=0.8s');
  }
  assert.ok(noOutroCues.some((cue) => cue.end > outroStart + 0.5), 'without outro option SRT covers the ending (old behavior)');
  assert.equal(noOutroCues[noOutroCues.length - 1].end, 14, 'without outro SRT ends at final timing');

  const cues = wrapSubtitleCues(shotLong.text, metrics.maxChars, 3, 'zh');
  const timed = allocateSubtitleCueTimings(cues, 0, 10, 0.8);
  assert.equal(timed.length, cues.length);
  assert.equal(timed[0].start, 0);
  assert.equal(timed[timed.length - 1].end, 10);
  for (let index = 0; index < timed.length; index++) {
    assert.ok(timed[index].end - timed[index].start >= 0.8 - 1e-9, `real cue ${index} >=0.8s`);
    if (index > 0) assert.ok(timed[index].start >= timed[index - 1].end - 1e-9 && Math.abs(timed[index].start - timed[index - 1].end) <= 1e-9, 'real cues sequential');
  }
});
