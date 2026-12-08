import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countChars, estimateSeconds, hashString, round1, truncate, wrapText } from '../../backend/src/utils.ts';

test('countChars counts CJK characters and latin words, punctuation only partly', () => {
  assert.equal(countChars('你好世界'), 4);
  assert.equal(countChars('AI 数字人'), 1 + 3, 'a latin word counts once');
  assert.equal(countChars('你好，世界。'), 4, 'punctuation contributes less than one character');
});

test('estimateSeconds grows with text and shrinks with speed', () => {
  const short = estimateSeconds('你好');
  const long = estimateSeconds('你好，今天我们来聊一聊数字人口播这件事。');
  assert.ok(long > short);
  assert.ok(estimateSeconds('你好，今天我们来聊一聊数字人口播这件事。', 1.2) < long);
  assert.ok(short >= 1.2, 'a shot never estimates below the floor');
});

test('round1 keeps one decimal', () => {
  assert.equal(round1(1.234), 1.2);
  assert.equal(round1(1.25), 1.3);
});

test('truncate adds an ellipsis only when it cuts', () => {
  assert.equal(truncate('短标题', 10), '短标题');
  const cut = truncate('这是一个非常非常长的标题需要被截断', 8);
  assert.ok(cut.length <= 9);
  assert.ok(cut.endsWith('…'));
});

test('wrapText breaks at punctuation and never overflows the hard cap', () => {
  const lines = wrapText('第一句话说完了。第二句话也说完。第三句话结束。', 8, 3);
  assert.ok(lines.length <= 3);
  for (const line of lines) assert.ok(countChars(line) <= 14, `line too long: ${line}`);
  assert.ok(lines.length >= 2, 'long text wraps');
  assert.ok(!/^[，。！？]/.test(lines[1] || ''), 'a line never starts with punctuation');
});

test('hashString is deterministic and stable', () => {
  assert.equal(hashString('口播'), hashString('口播'));
  assert.notEqual(hashString('口播'), hashString('数字人'));
  assert.ok(hashString('口播') >= 0);
});
