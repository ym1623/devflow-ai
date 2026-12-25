import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  generateAngles,
  generatePublish,
  generateScript,
  shortSubject,
} from '../../backend/src/content.ts';
import { wrapSubtitleCues } from '../../backend/src/utils.ts';
import { pickPosterTime, subtitleWrapMetrics, writeAssFile } from '../../backend/src/media.ts';
import {
  deriveStepsPageTitle,
  extractSteps,
} from '../../backend/src/ppt-storyboard.ts';

const SAMPLE_TOPIC = '个人做 AI 口播：从选题到成片的 4 步流程';
const tempDirs = [];
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const assertNoGlue = (text, label) => {
  assert.ok(
    !/[A-Za-z0-9][\u4e00-\u9fa5]|[\u4e00-\u9fa5][A-Za-z0-9]/.test(text),
    `${label}: ASCII/CJK must be separated by a space: ${text}`,
  );
};

test('P1-1 shortSubject keeps quantifiers intact for long topics and never leaves bare numbers', () => {
  const cases = [
    { topic: SAMPLE_TOPIC, expects: ['4 步流程'] },
    { topic: '用 AI 做短视频矩阵：7 天搭建自动化内容生产线的完整指南', expects: ['7 天'] },
    { topic: '零基础学 Python 数据分析：30 天从入门到接单的实战路线图', expects: ['30 天'] },
    { topic: '为什么你的小红书笔记没人看：3 个标题公式与 5 个封面模板', expects: ['3 个', '5 个'] },
  ];
  for (const { topic, expects } of cases) {
    const subject = shortSubject(topic);
    assert.ok(subject.length >= 2, `subject too short for ${topic}: ${subject}`);
    assert.ok(subject.length <= 28, `subject should stay compact (${subject.length}): ${subject}`);
    assert.ok(!/\d\s*$/.test(subject), `bare trailing number: ${subject}`);
    assert.ok(!/[，。！？、；：]$/.test(subject), `dangling punctuation: ${subject}`);
    assertNoGlue(subject, topic);
    for (const token of expects) {
      assert.ok(subject.includes(token), `expected "${token}" in "${subject}" for "${topic}"`);
    }
  }
  // Short topics keep their previous behaviour.
  assert.equal(shortSubject('怎么做 AI 数字人'), 'AI 数字人');
  assert.equal(shortSubject('为什么我做的口播没人看完'), '我做的口播没人看完');
  assert.equal(shortSubject('AI 数字人'), 'AI 数字人');
});

test('P1-1 generated script title keeps the full topic while spoken text uses the short subject', () => {
  const script = generateScript({ platform: '抖音', tone: '干货', theme: SAMPLE_TOPIC, duration: 60 });
  assert.ok(script.title.includes('个人做 AI 口播'), `title lost topic prefix: ${script.title}`);
  assert.ok(script.title.includes('4 步流程'), `title lost quantifier: ${script.title}`);
  assert.ok(!script.title.endsWith('…'), `title must not be hard-cut: ${script.title}`);
  const allText = [script.hook, ...script.shots.map((shot) => shot.text)].join('\n');
  assert.ok(allText.includes('4 步流程'), 'script must keep 4 步流程 intact');
  assert.ok(!allText.includes('4拆成'), 'script must not glue 4 and 拆成');
  for (const shot of script.shots) assertNoGlue(shot.text, 'shot text');
  for (const angle of generateAngles({ theme: SAMPLE_TOPIC, platform: '抖音', duration: 60 })) {
    assert.ok(angle.title.includes('4 步流程'), `angle title lost quantifier: ${angle.title}`);
    assertNoGlue(angle.title, 'angle title');
    assertNoGlue(angle.hook, 'angle hook');
  }
});

test('P1-1 publish pack keeps the full topic and no truncated glue', () => {
  const script = generateScript({ platform: '抖音', tone: '干货', theme: SAMPLE_TOPIC, duration: 60 });
  const publish = generatePublish({
    platform: '抖音',
    topic: SAMPLE_TOPIC,
    angle: '清单 · 三步可执行',
    script,
  });
  assert.ok(publish.titles.some((title) => title.includes('4 步流程')), `titles lost quantifier: ${publish.titles.join(' | ')}`);
  for (const title of publish.titles) {
    assertNoGlue(title, 'publish title');
    assert.ok(!/\d\s*…$/.test(title), `publish title leaves a bare number before ellipsis: ${title}`);
  }
  assertNoGlue(publish.coverText, 'coverText');
});

test('P1-1 PPT steps derive clean cards and a theme page title for the sample', () => {
  const script = generateScript({ platform: '抖音', tone: '干货', theme: SAMPLE_TOPIC, duration: 60 });
  const methodShot = script.shots.find((shot) => shot.purpose === '方法') || script.shots[0];
  const steps = extractSteps(methodShot.text);
  assert.ok(steps.length >= 2, `expected at least two steps: ${JSON.stringify(steps)}`);
  for (const step of steps) {
    assert.ok(!step.title.endsWith('…'), `step title must not be ellipsis-cut: ${step.title}`);
    assert.ok(!step.detail.endsWith('…'), `step detail must not be ellipsis-cut: ${step.detail}`);
    assert.ok(!/\d\s*$/.test(step.title), `step title leaves bare number: ${step.title}`);
    assertNoGlue(step.title, 'step title');
  }
  const allStepsText = steps.map((step) => `${step.title} ${step.detail}`).join(' ');
  assert.ok(allStepsText.includes('4 步流程'), `steps lost quantifier: ${allStepsText}`);
  const title = deriveStepsPageTitle(methodShot, steps, { topic: SAMPLE_TOPIC, title: script.title });
  assert.notEqual(title, `${steps.length} 步流程`, 'page title should not fall back to the generic N 步流程');
  assert.notEqual(title, steps[0].title);
  assert.ok(title.includes('4 步流程'), `page title should keep the theme quantifier: ${title}`);
});

const SAMPLE_SHOT_TEXT = '第一步，把个人做 AI 口播 从选题到成片的 4 步流程拆成一个今天就能做完的小动作。小到你不需要准备，做完就能拿到真实反馈。';

test('P1-2 subtitle wrapping keeps 口播/主播/短视频 intact and never glues 4 拆成', () => {
  const { maxChars } = subtitleWrapMetrics('9:16', '1080p');
  assert.equal(maxChars, 15);
  const cues = wrapSubtitleCues(SAMPLE_SHOT_TEXT, maxChars, 3, 'zh');
  assert.ok(cues.length >= 1);
  for (const cue of cues) assert.ok(cue.length >= 1 && cue.length <= 3);
  const lines = cues.flat();
  assert.equal(lines.join('').replace(/\s+/g, ''), SAMPLE_SHOT_TEXT.replace(/\s+/g, ''));
  assert.ok(lines.some((line) => line.includes('口播')), `口播 must stay on one line: ${JSON.stringify(lines)}`);
  for (const line of lines) {
    assert.ok(!line.startsWith('播'), `line must not start with 播: ${line}`);
    assert.ok(!line.endsWith('口'), `line must not end with a bare 口: ${line}`);
    assert.ok(!/4\s*拆/.test(line), `number/verb must not glue: ${line}`);
  }
  // T-60 optional P2: the short clause form should not leave 的 at line start.
  const noKoubo = wrapSubtitleCues('第一步，把从选题到成片的 4 步流程拆成一个今天就能做完的小动作。', maxChars, 3, 'zh').flat();
  assert.ok(!noKoubo.some((line) => line.startsWith('的')), `no line should start with 的: ${JSON.stringify(noKoubo)}`);
  assert.ok(noKoubo.some((line) => line.includes('4 步流程')), `4 步流程 must stay on one line: ${JSON.stringify(noKoubo)}`);
  const extra = wrapSubtitleCues('主播做短视频，第一步先把选题拆成小动作，再发布。', 10, 3, 'zh').flat();
  for (const word of ['主播', '短视频', '选题', '发布']) {
    assert.ok(extra.some((line) => line.includes(word)), `${word} must stay intact: ${JSON.stringify(extra)}`);
  }
  for (const line of extra) {
    assert.ok(!/^[播频主选发]/.test(line) || line.startsWith('主播') || line.startsWith('视频') || line.startsWith('发布') || line.startsWith('选题'), `orphan start: ${line}`);
  }
  assert.ok(!extra.some((line) => /(主|短|视|选|发)$/.test(line)), `bare trailing char: ${JSON.stringify(extra)}`);
});

test('P1-2 ASS style keeps 58px outline 3 and MarginV 360 with intact subtitle lines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-t60-ass-'));
  tempDirs.push(dir);
  const outFile = path.join(dir, 'subs.ass');
  writeAssFile(
    [{ id: 's1', purpose: '方法', text: SAMPLE_SHOT_TEXT, visual: '', seconds: 6 }],
    [{ shotId: 's1', start: 0, end: 6 }],
    {
      ratio: '9:16',
      title: '个人做 AI 口播：从选题到成片的 4 步流程',
      watermark: '',
      outFile,
      subtitleStyle: 'impact',
      resolution: '1080p',
    },
  );
  const ass = fs.readFileSync(outFile, 'utf8');
  const style = ass.split('\n').find((line) => line.startsWith('Style: Sub,'))?.split(',');
  assert.ok(style, 'Sub style exists');
  assert.equal(Number(style[2]), 58, 'subtitle font size');
  assert.equal(Number(style[16]), 3, 'subtitle outline');
  assert.equal(Number(style[21]), 360, 'subtitle MarginV');
  const dialogueLines = ass
    .split('\n')
    .filter((line) => line.startsWith('Dialogue:') && line.includes(',Sub,'))
    .flatMap((line) => line.slice(line.indexOf('}') + 1).split('\\N'));
  assert.ok(dialogueLines.length >= 1);
  for (const line of dialogueLines) {
    assert.ok(!line.startsWith('播'), `ASS line starts with 播: ${line}`);
    assert.ok(!line.endsWith('口'), `ASS line ends with bare 口: ${line}`);
    assert.ok(!line.includes('4拆成'), `ASS line glues 4拆成: ${line}`);
  }
});

test('P1-4 poster timestamp waits for entrance completion and a stable hold', () => {
  const stable = pickPosterTime({
    duration: 9,
    illustrations: [{
      start: 0.9,
      end: 8.38,
      animated: true,
      timeline: {
        window: { start: 0, end: 7.48, duration: 7.48 },
        elements: [
          { at: 0, duration: 0.1 },
          { at: 0.4, duration: 0.45 },
          { at: 4.0, duration: 0.45 },
        ],
      },
    }],
  });
  assert.ok(stable > 1.2, `poster must not use the old t=1.2 transition frame (${stable})`);
  assert.ok(stable >= 0.9 + 4.45 + 1.2 - 1e-6, `poster must hold >=1.2s after the last entrance (${stable})`);
  assert.ok(stable <= 8.38 - 0.45, `poster must stay before fade-out (${stable})`);

  const staticPoster = pickPosterTime({
    duration: 8,
    illustrations: [{ start: 0.9, end: 6.0, animated: false }],
  });
  assert.ok(staticPoster >= 0.9 + 0.34 + 1.2 - 1e-6, `static poster waits fade-in + hold (${staticPoster})`);
  assert.ok(staticPoster <= 6.0 - 0.3);

  // A too-short first illustration falls through to the next stable window.
  const fallback = pickPosterTime({
    duration: 12,
    illustrations: [
      { start: 0.9, end: 2.0, animated: false },
      { start: 3.0, end: 9.0, animated: false },
    ],
  });
  assert.ok(fallback >= 3.0 + 0.34 + 1.2 - 1e-6, `fallback should come from the next illustration (${fallback})`);
  assert.ok(fallback <= 9.0 - 0.3);

  // Without illustrations, pick a clean mid-early frame away from fades/outro.
  const plain = pickPosterTime({ duration: 30 });
  assert.ok(plain > 0.45 && plain < 30 - 0.7, `plain poster time out of range: ${plain}`);
  const withOutro = pickPosterTime({ duration: 30, outroStart: 26.8 });
  assert.ok(withOutro < 26.8 - 0.5, `poster must avoid the outro card: ${withOutro}`);
});

test('P1-4 poster timestamp respects the outro boundary', () => {
  const time = pickPosterTime({
    duration: 12,
    outroStart: 8.8,
    illustrations: [{ start: 0.9, end: 11.8, animated: false }],
  });
  assert.ok(time < 8.8 - 0.5, `poster must stay before the outro card: ${time}`);
  assert.ok(time >= 0.9 + 0.34, `poster must be after the illustration fade-in: ${time}`);
});
