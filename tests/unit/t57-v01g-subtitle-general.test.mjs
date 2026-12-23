import assert from 'node:assert/strict';
import test from 'node:test';

import {
  allocateSubtitleCueTimings,
  subtitleUnits,
  wrapSubtitleCues,
} from '../../backend/src/utils.ts';

const MAX_UNITS = 15;

function linesOf(text, maxLines = 3) {
  const cues = wrapSubtitleCues(text, MAX_UNITS, maxLines, 'zh');
  assert.ok(cues.length >= 1, `expected at least one cue for ${text}`);
  for (const cue of cues) assert.ok(cue.length <= maxLines, `cue exceeds ${maxLines} lines: ${JSON.stringify(cue)}`);
  return cues;
}

function flatLines(text, maxLines = 3) {
  return linesOf(text, maxLines).flat();
}

function assertIntact(text, tokens, maxLines = 3) {
  const lines = flatLines(text, maxLines);
  const joined = lines.join('');
  assert.equal(joined.replace(/\s+/g, ''), text.replace(/\s+/g, ''), 'no characters may be dropped');
  for (const token of tokens) {
    const holders = lines.filter((line) => line.includes(token));
    assert.equal(holders.length, 1, `token ${token} must be intact on exactly one line: ${JSON.stringify(lines)}`);
  }
  for (const line of lines) {
    assert.ok(/^[^，。！？、；：,.!?;:…）】》」』”’]/.test(line), `line must not start with closing punctuation: ${line}`);
    assert.ok(subtitleUnits(line) <= MAX_UNITS + 5.3, `line too wide: ${line} (${subtitleUnits(line)})`);
  }
  return lines;
}

test('V-01g numeric/unit/range/step/currency/time literals stay atomic across lines and cues', () => {
  assertIntact('2024年我们开始做内容，每周更新三条视频，10分钟讲清楚一个方法。', ['2024年', '三条', '10分钟']);
  assertIntact('第九步，复盘。第十步，放量。第3步，测试。', ['第九步', '第十步', '第3步']);
  assertIntact('从10-15秒开始，用3到5分钟讲清楚，三到五分钟也行。', ['10-15秒', '3到5分钟', '三到五分钟']);
  assertIntact('总共12345秒，覆盖86%宽度。', ['12345秒', '86%宽度']);
  assertIntact('10:30发布，预算¥1,234.56，价格$99，成本100元。', ['10:30', '¥1,234.56', '$99', '100元']);
  assertIntact('温度36.5℃，增长3～5天，第12期，第3点，10至15秒，50%用户，1.5倍。', [
    '36.5℃', '3～5天', '第12期', '第3点', '10至15秒', '50%', '1.5倍',
  ]);
  // Literal reproduction from the V-01g review: the old output ended a line with
  // "10" and started the next with "分钟".
  const lines = assertIntact('2024年我们开始做内容，每周更新三条视频，10分钟讲清楚一个方法。', ['10分钟']);
  assert.ok(lines.some((line) => line.includes('10分钟讲清楚')), `10分钟 must carry its continuation: ${JSON.stringify(lines)}`);
  assert.ok(!lines.some((line, index) => line.endsWith('10') && lines[index + 1]?.startsWith('分钟')));
});

test('V-01g keeps leading punctuation instead of silently dropping it', () => {
  for (const text of ['，你好世界。', '……对，就这样。', '，“引言”测试。']) {
    const cues = linesOf(text);
    const flat = cues.flat();
    assert.equal(flat.join(''), text, `leading punctuation must be preserved for ${text}`);
    assert.ok(flat[0].startsWith(text[0]), `leading punctuation must stay at the start: ${JSON.stringify(flat)}`);
  }
});

test('V-01g prefers punctuation/clause boundaries and avoids 记录/用户反馈 and 明天/没方向 across lines', () => {
  const bg = flatLines('今天没选题，明天没方向，后天还是重复。');
  assert.equal(bg.join(''), '今天没选题，明天没方向，后天还是重复。');
  assert.ok(bg.some((line) => line.includes('明天没方向')), `明天/没方向 must stay on one line: ${JSON.stringify(bg)}`);
  assert.ok(!bg.some((line, index) => line.endsWith('明天') && bg[index + 1]?.startsWith('没方向')), `forbidden break: ${JSON.stringify(bg)}`);
  for (const line of bg) assert.ok(line.endsWith('，') || line.endsWith('。'), `clause line should end at punctuation: ${line}`);

  const step = flatLines('第二步，做小样，验证核心假设，记录用户反馈并复盘结论。');
  assert.equal(step.join(''), '第二步，做小样，验证核心假设，记录用户反馈并复盘结论。');
  assert.ok(!step.some((line, index) => line.endsWith('记录') && step[index + 1]?.startsWith('用户反馈')), `forbidden break: ${JSON.stringify(step)}`);
  assert.ok(step.some((line) => line.includes('记录用户反馈')), `记录用户反馈 must stay on one line: ${JSON.stringify(step)}`);
  assert.ok(step.some((line) => line.includes('验证核心假设')), `验证核心假设 must stay on one line: ${JSON.stringify(step)}`);
});

test('V-01g does not char-split oversized semantic tokens; keeps them intact and warns', () => {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  try {
    const longWord = 'supercalifragilisticexpialidocious';
    const wordCues = linesOf(longWord);
    assert.equal(wordCues.flat().join(''), longWord);
    assert.ok(wordCues.flat().includes(longWord), `long English token must stay whole: ${JSON.stringify(wordCues)}`);

    const longNumber = '123456789012345678901234567890秒';
    const numberCues = linesOf(longNumber);
    assert.equal(numberCues.flat().join(''), longNumber);
    assert.ok(numberCues.flat().includes(longNumber), `long numeric token must stay whole: ${JSON.stringify(numberCues)}`);
    assert.ok(warnings.some((line) => line.includes('oversized') && line.includes('supercalifragilisticexpialidocious')), `expected oversized warning, got ${JSON.stringify(warnings)}`);
    assert.ok(warnings.some((line) => line.includes('oversized') && line.includes(longNumber)), `expected numeric warning, got ${JSON.stringify(warnings)}`);
  } finally {
    console.warn = originalWarn;
  }
});

test('V-01g short-shot subtitle timing rule is explicit: strict >=0.8s when possible, otherwise equal-share actual duration', () => {
  // total < 0.8s * 2: minimum is relaxed to the equal share of the actual shot
  const short = allocateSubtitleCueTimings([['甲'], ['乙']], 10, 11.0, 0.8);
  assert.equal(short.length, 2);
  assert.ok(Math.abs((short[0].end - short[0].start) - 0.5) < 1e-9);
  assert.ok(Math.abs((short[1].end - short[1].start) - 0.5) < 1e-9);
  assert.equal(short[0].start, 10);
  assert.equal(short[0].end, short[1].start);
  assert.equal(short[1].end, 11.0);

  // single cue shorter than 0.8s keeps its real shot duration (never invents time)
  const single = allocateSubtitleCueTimings([['甲']], 10, 10.3, 0.8);
  assert.equal(single.length, 1);
  assert.equal(single[0].start, 10);
  assert.equal(single[0].end, 10.3);

  // total >= min * count: strict 0.8s floor wins for a heavily weighted short cue
  const normal = allocateSubtitleCueTimings([['很长很长的字幕内容'], ['短']], 0, 1.65, 0.8);
  assert.ok(normal.every((cue) => cue.end - cue.start >= 0.8 - 1e-9), JSON.stringify(normal));
  assert.ok(Math.abs(normal[normal.length - 1].end - 1.65) < 1e-9);
  assert.equal(normal[0].end, normal[1].start);
});
