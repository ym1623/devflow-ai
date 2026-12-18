import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countChars, countWords, detectLanguage, estimateSeconds, hashString, round1, truncate, wrapEnglish, wrapSubtitle, wrapText } from '../../backend/src/utils.ts';

test('countChars counts CJK characters and latin words, punctuation only partly', () => {
  assert.equal(countChars('你好世界'), 4);
  assert.equal(countChars('AI 数字人'), 1 + 3, 'a latin word counts once');
  assert.equal(countChars('你好，世界。'), 4, 'punctuation contributes less than one character');
});

test('detectLanguage and countWords understand English vs Chinese', () => {
  assert.equal(detectLanguage('今天我们来聊一聊口播视频的节奏'), 'zh');
  assert.equal(detectLanguage('Today we talk about pacing a spoken video'), 'en');
  assert.equal(detectLanguage('12345'), 'en');
  assert.equal(detectLanguage(''), 'zh');
  assert.equal(countWords("Don't stop, it's a 30-second test."), 6);
});

test('English speaking duration uses word rate instead of CJK character rate', () => {
  const english = 'Most people get this wrong on the first step because they copy someone else';
  const seconds = estimateSeconds(english, 1, 'en');
  assert.ok(seconds >= 4 && seconds <= 7, `expected ~5s for 14 words, got ${seconds}`);
  assert.ok(estimateSeconds(english, 1, 'en') > estimateSeconds(english, 1, 'zh'));
  assert.ok(estimateSeconds(english, 1.2, 'en') < estimateSeconds(english, 1, 'en'));
  assert.equal(estimateSeconds(english, 1, 'auto'), estimateSeconds(english, 1, 'en'));
  assert.equal(estimateSeconds('你好，今天聊一聊口播', 1, 'auto'), estimateSeconds('你好，今天聊一聊口播', 1));
});

test('wrapEnglish breaks on word boundaries and preserves all words', () => {
  const text = 'Most people get this wrong on the very first step because they keep using someone else answers';
  const lines = wrapEnglish(text, 12, 10);
  assert.ok(lines.length >= 2 && lines.length <= 10);
  for (const line of lines) {
    assert.ok(!line.startsWith(' '), 'no leading whitespace');
    assert.ok(line.length <= 24, `word boundary keeps lines compact: ${line}`);
  }
  assert.equal(lines.join(' '), text);
  const hard = wrapSubtitle(text, 18, 2, 'en');
  assert.ok(hard.length <= 2, 'respects maxLines');
  assert.equal(hard.join(' '), text, 'merging overflow never loses words');
  const tiny = wrapEnglish('supercalifragilisticexpialidocious', 6, 10);
  assert.ok(tiny.length > 1, 'an over-long word is split instead of overflowing');
  assert.equal(tiny.join(''), 'supercalifragilisticexpialidocious');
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
