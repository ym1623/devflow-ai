import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measureTextWidth, validateTimeline } from '../../backend/src/motion-spec.ts';
import {
  PPT_TOKENS,
  planPptStoryboard,
  wrapPptTitleLines,
} from '../../backend/src/ppt-storyboard.ts';

const SAMPLE_TOPIC = '个人做 AI 口播：从选题到成片的 4 步流程';
const SAMPLE_STEP_SHOT = {
  id: 'shot_steps',
  purpose: '方法',
  text: '第一步，把从选题到成片的 4 步流程拆成一个今天就能做完的小动作。小到你不需要准备，做完就能拿到真实反馈。',
  visual: '',
  seconds: 10,
};
const COMPARE_SHOT = {
  id: 'shot_compare',
  purpose: '案例',
  text: '以前是手工排期，标题要写两次才敢发布，配图要等设计师半天，发布还要盯时间，复盘全凭感觉；现在是内容产线，一次脚本拆成多个镜头，AI 自动生成 3 种分镜，定时发布到抖音和视频号，数据回流自动复盘。',
  visual: '',
  seconds: 10,
};

const projectFor = (ratio, shots) => ({
  id: 'prj_title_wrap',
  title: '个人做 AI 口播：从选题到成片的 4 步流程',
  topic: SAMPLE_TOPIC,
  ratio,
  subtitleStyle: 'impact',
  script: { title: '个人做 AI 口播：从选题到成片的 4 步流程｜一条讲透', tone: '干货', persona: '主理人', hook: '', shots },
  media: {},
  renderOverrides: {},
});

const visibleChars = (line) => [...String(line || '').replace(/\s+/g, '')].length;

test('T-60 PPT title wrap: 12-18 char Chinese titles never leave a 1-char orphan last line', () => {
  const titles = [
    '从选题到成片的 4 步流程',
    '短视频标题公式与封面设计',
    '个人做 AI 口播的完整流程拆解指南',
    '零基础学 Python 数据分析 30 天',
    '以前是手工排期 vs 现在是内容产线',
    '三步拆解口播脚本与镜头节奏',
  ];
  const { titleMaxWidth, wrapGuard } = PPT_TOKENS.spacing;
  const fontSize = PPT_TOKENS.typography.display.fontSize;
  for (const title of titles) {
    const lines = wrapPptTitleLines(title, titleMaxWidth, fontSize);
    assert.ok(lines.length >= 1 && lines.length <= PPT_TOKENS.typography.display.maxLines, `${title}: line count ${lines.length}`);
    assert.equal(lines.join('').replace(/\s+/g, ''), title.replace(/\s+/g, ''), `${title}: no chars dropped (${JSON.stringify(lines)})`);
    if (lines.length > 1) {
      assert.ok(visibleChars(lines[lines.length - 1]) >= 2, `${title}: orphan last line ${JSON.stringify(lines)}`);
      assert.ok(!lines.some((line, index) => index > 0 && /^的/.test(line)), `${title}: continuation line must not start with 的 (${JSON.stringify(lines)})`);
    }
    for (const line of lines) {
      assert.ok(measureTextWidth(line, fontSize) <= titleMaxWidth - wrapGuard + 0.01, `${title}: line too wide ${line}`);
    }
    const quantifier = title.match(/(?:\d+(?:\.\d+)?)\s*(?:步流程|步方法|个月|分钟|天|个|步|条|次)/);
    if (quantifier) {
      const holders = lines.filter((line) => line.includes(quantifier[0]));
      assert.equal(holders.length, 1, `${title}: quantifier ${quantifier[0]} must stay on one line (${JSON.stringify(lines)})`);
    }
  }
});

test('T-60 PPT title wrap: sample topic splits at phrase boundary with intact 4 步流程', () => {
  const lines = wrapPptTitleLines('从选题到成片的 4 步流程', 764, 66);
  assert.deepEqual(lines, ['从选题到成片的', '4 步流程']);
  // A short title that fits stays a single line.
  assert.deepEqual(wrapPptTitleLines('2 步流程', 764, 66), ['2 步流程']);
});

test('T-60 PPT title wrap: ppt-steps sample has no orphan across 9:16 / 16:9 / 1:1 and 1080p / 720p', () => {
  for (const ratio of ['9:16', '16:9', '1:1']) {
    for (const resolution of ['1080p', '720p']) {
      const project = projectFor(ratio, [SAMPLE_STEP_SHOT]);
      const plan = planPptStoryboard(
        project,
        SAMPLE_STEP_SHOT,
        { shotId: SAMPLE_STEP_SHOT.id, start: 0, end: 12 },
        { style: 'business', motionLevel: 'rich', seed: 42, resolution },
      );
      assert.ok(plan, `${ratio}/${resolution}: ppt-steps plan exists`);
      assert.equal(validateTimeline(plan.timeline).ok, true, `${ratio}/${resolution}: ${JSON.stringify(validateTimeline(plan.timeline).issues)}`);
      const title = plan.timeline.elements.find((item) => item.id === 'title');
      assert.ok(title && title.textLines.length >= 1 && title.textLines.length <= 2, `${ratio}/${resolution}: title lines ${JSON.stringify(title?.textLines)}`);
      assert.equal(
        title.textLines.join('').replace(/\s+/g, ''),
        title.text.replace(/\s+/g, ''),
        `${ratio}/${resolution}: title text matches lines`,
      );
      if (title.textLines.length > 1) {
        assert.ok(visibleChars(title.textLines[title.textLines.length - 1]) >= 2, `${ratio}/${resolution}: orphan last line ${JSON.stringify(title.textLines)}`);
      }
      const holder = title.textLines.filter((line) => line.includes('4 步流程'));
      assert.equal(holder.length, 1, `${ratio}/${resolution}: 4 步流程 must stay intact (${JSON.stringify(title.textLines)})`);
    }
  }
});

test('T-60 PPT title wrap: ppt-compare-cards shares the same no-orphan wrapping path', () => {
  for (const ratio of ['9:16', '16:9', '1:1']) {
    const project = projectFor(ratio, [COMPARE_SHOT]);
    const plan = planPptStoryboard(
      project,
      COMPARE_SHOT,
      { shotId: COMPARE_SHOT.id, start: 0, end: 12 },
      { style: 'business', motionLevel: 'rich', seed: 42, resolution: '1080p' },
    );
    assert.ok(plan, `${ratio}: compare plan exists`);
    assert.equal(validateTimeline(plan.timeline).ok, true, `${ratio}: ${JSON.stringify(validateTimeline(plan.timeline).issues)}`);
    const title = plan.timeline.elements.find((item) => item.id === 'title');
    assert.ok(title && title.textLines.length >= 1 && title.textLines.length <= 2, `${ratio}: ${JSON.stringify(title?.textLines)}`);
    if (title.textLines.length > 1) {
      assert.ok(visibleChars(title.textLines[title.textLines.length - 1]) >= 2, `${ratio}: orphan last line ${JSON.stringify(title.textLines)}`);
    }
  }
});
