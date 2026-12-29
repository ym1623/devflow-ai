/**
 * PPT v3.2 boundary acceptance tests (T-68):
 * - 9:16 4/5-step extreme long details (independent Phase B P2-1 fixture)
 *   keep >=2 lines and never fall back to a single-line ellipsis;
 * - 5-step 16:9 / 1:1 narrow columns show worker + extreme details in full
 *   (up to 3 balanced lines) without overflow, overlap or footer collisions;
 * - old quote order/footer dedupe, 5-step title=detail dedupe and dense
 *   2-line 9:16 fixtures do not regress.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measureTextWidth, safeArea, validateTimeline } from '../../backend/src/motion-spec.ts';
import {
  PPT_CANVAS_SCALES,
  PPT_TOKENS,
  extractSteps,
  planPptStoryboard,
  wrapPptDetailLines,
} from '../../backend/src/ppt-storyboard.ts';

const steps4 = {
  id: 'shot_steps_4', purpose: '方法',
  text: '第一步，先拆解目标。把选题拆成三个可执行的小问题，写清楚每个问题的读者痛点。第二步，再搭好脚本框架。用开头钩子、三个要点和结尾行动组成完整结构，控制在六十秒以内。第三步，完成配音和画面。用统一音色录制口播，再配上字幕和关键帧插图。第四步，最后复盘数据。看前五秒留存、完播率和评论，把表现好的结构整理成模板。',
  visual: '', seconds: 10,
};
const steps5 = { ...steps4, id: 'shot_steps_5', text: `${steps4.text}第五步，每周检查结果持续迭代。` };
// Independent Phase B P2-1 stress fixture: 4 steps with ~28-32 char details.
const long4 = {
  id: 'shot_long_detail_4', purpose: '方法',
  text: '第一步，锁定人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题。第二步，拆解脚本。用开头钩子、三个要点、一个真实案例和结尾行动组成完整结构。第三步，复盘迭代。发布后看前五秒留存、完播率和评论，把好结构整理成模板复用。第四步，检查发布。发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。',
  visual: '', seconds: 10,
};
const long5 = { ...long4, id: 'shot_long_detail_5', text: `${long4.text}第五步，每周检查结果持续迭代。` };
// 33-42 char per-detail stress fixture (4/5 steps) closing the "33-40 char" range.
const long40Base = '第一步，锁定核心人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题并排出优先顺序。第二步，拆解口播脚本。用开头钩子、三个要点、一个真实案例和结尾行动组织完整结构，并严格控制总时长在六十秒内。第三步，复盘关键数据。发布后重点看前五秒留存、完播率和评论互动，把表现好的结构整理成模板并持续迭代。第四步，检查字幕发布。发布前逐句核对字幕断行、错别字和标点符号，确认竖屏成片没有遮挡和错位后再发布。';
const long40 = { id: 'shot_long40_4', purpose: '方法', text: long40Base, visual: '', seconds: 10 };
const long405 = { ...long40, id: 'shot_long40_5', text: `${long40Base}第五步，每周检查结果持续迭代。` };
// Extreme 5-step fixture: 29-35 char details (within extractSteps 48-char cap).
const extreme5 = {
  id: 'shot_extreme_5', purpose: '方法',
  text: '第一步，锁定核心人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题并排序。第二步，拆解口播脚本。用开头钩子、三个要点、一个真实案例和结尾行动组织完整结构并控制时长。第三步，复盘关键数据。发布后看前五秒留存、完播率和评论，把表现好的结构整理成模板复用。第四步，检查字幕发布。发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。第五步，每周检查结果持续迭代。',
  visual: '', seconds: 10,
};
const quoteShot = {
  id: 'shot_quote', purpose: '金句',
  text: '好内容不是灵感，是流程。记住这句话，然后把选题拆成可执行的清单。',
  visual: '', seconds: 8,
};

const projectFor = (shot, ratio) => ({
  id: 'prj_ppt_v32', title: '别再用灵感做内容了', ratio, subtitleStyle: 'impact',
  script: { title: '别再用灵感做内容了', tone: '干货', persona: '主理人', hook: '', shots: [shot] },
  media: {}, renderOverrides: {},
});
const planOf = (shot, { ratio = '9:16', resolution = '1080p', style = 'business' } = {}) => planPptStoryboard(
  projectFor(shot, ratio), shot, { shotId: shot.id, start: 0, end: 12 },
  { style, motionLevel: 'rich', seed: 42, resolution },
);
const el = (tl, id) => tl.elements.find((item) => item.id === id);
const cardsOf = (tl) => tl.elements
  .filter((item) => item.kind === 'shape' && /^card-\d+$/.test(item.id))
  .sort((a, b) => a.y - b.y || a.x - b.x);
const compact = (value) => String(value || '').replace(/\s+/g, '');
const visibleChars = (value) => [...compact(value)].length;
const BAD_START = /^[，。！？、；：,.!?;:…）」』】》”’]/;
const hasEllipsis = (detail) => detail.textLines.some((line) => line.endsWith('…'));

const assertDetailLayout = (tl, index, expectedDetail, { ratio, resolution }, { requireComplete = true } = {}) => {
  const card = el(tl, `card-${index}`);
  const detail = el(tl, `step-detail-${index}`);
  assert.ok(card && detail, `${ratio}/${resolution} step ${index} detail exists`);
  assert.ok(Array.isArray(detail.textLines) && detail.textLines.length >= 2, `${ratio}/${resolution} step ${index} keeps >=2 lines: ${JSON.stringify(detail.textLines)}`);
  assert.ok(detail.textLines.length <= 3, `${ratio}/${resolution} step ${index} uses <=3 lines: ${JSON.stringify(detail.textLines)}`);
  if (requireComplete) {
    assert.equal(hasEllipsis(detail), false, `${ratio}/${resolution} step ${index} must not truncate: ${JSON.stringify(detail.textLines)}`);
    assert.equal(compact(detail.textLines.join('')), compact(expectedDetail), `${ratio}/${resolution} step ${index} keeps full detail text`);
  } else if (hasEllipsis(detail)) {
    assert.ok(detail.textLines.length === 3, `${ratio}/${resolution} step ${index} only ellipsizes on the 3rd line`);
    assert.ok(detail.textLines.slice(0, -1).every((line) => !line.endsWith('…')), `${ratio}/${resolution} step ${index} ellipsis only on last line`);
  }
  for (const line of detail.textLines) {
    assert.ok(!BAD_START.test(line), `${ratio}/${resolution} step ${index} line starts with punctuation: ${line}`);
    const width = measureTextWidth(line, detail.style.fontSize);
    assert.ok(width <= detail.w - PPT_TOKENS.spacing.wrapGuard + 1, `${ratio}/${resolution} step ${index} line overflow ${Math.round(width)} > ${detail.w - PPT_TOKENS.spacing.wrapGuard}: ${line}`);
  }
  const lastLine = detail.textLines[detail.textLines.length - 1];
  assert.ok(visibleChars(lastLine) >= 2, `${ratio}/${resolution} step ${index} orphan last line: ${JSON.stringify(detail.textLines)}`);
  assert.ok(detail.x >= card.x - 1 && detail.x + detail.w <= card.x + card.w + 1, `${ratio}/${resolution} step ${index} detail horizontally inside card`);
  assert.ok(detail.y >= card.y - 1 && detail.y + detail.h <= card.y + card.h + 1, `${ratio}/${resolution} step ${index} detail vertically inside card`);
  return { card, detail };
};

const assertSafeSteps = (tl, { ratio, resolution, expectFooter = true }) => {
  const area = safeArea(ratio, resolution);
  const cards = cardsOf(tl);
  for (let index = 0; index < cards.length; index += 1) {
    const card = cards[index];
    assert.ok(card.y >= area.margin - 1 && card.y + card.h <= area.subtitle.y + 1, `${ratio}/${resolution} ${card.id} inside safe canvas`);
    if (ratio === '9:16') {
      const bandScale = PPT_CANVAS_SCALES['9:16'][resolution];
      assert.ok(card.y >= Math.round(430 * bandScale), `${ratio}/${resolution} ${card.id} starts inside content band`);
      assert.ok(card.y + card.h <= Math.round(1360 * bandScale), `${ratio}/${resolution} ${card.id} ends inside content band`);
    }
    for (let other = index + 1; other < cards.length; other += 1) {
      const a = card;
      const b = cards[other];
      const separated = a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;
      assert.ok(separated, `${ratio}/${resolution} cards overlap: ${a.id} vs ${b.id}`);
    }
  }
  const last = cards[cards.length - 1];
  const footer = el(tl, 'footer');
  if (expectFooter) {
    assert.ok(footer, `${ratio}/${resolution} footer exists`);
    assert.ok(footer.y >= last.y + last.h, `${ratio}/${resolution} footer below last card`);
    assert.ok(footer.y + footer.h <= area.subtitle.y, `${ratio}/${resolution} footer above subtitles`);
  } else {
    assert.equal(footer, undefined, `${ratio}/${resolution} footer omitted`);
  }
};

test('v3.2 9:16 long details: 4/5 steps keep >=2 lines and never fall back to single-line ellipsis (P2-1)', () => {
  for (const style of ['business', 'sketch']) {
    for (const resolution of ['1080p', '720p']) {
      for (const [label, shot, hidden] of [['long4', long4, false], ['long5', long5, true], ['long40', long40, false], ['long405', long405, true]]) {
        const plan = planOf(shot, { ratio: '9:16', resolution, style });
        assert.ok(plan, `${label} 9:16/${resolution}/${style} plans`);
        assert.equal(plan.template, 'ppt-steps');
        const tl = plan.timeline;
        assert.equal(validateTimeline(tl).ok, true, `${label} 9:16/${resolution}/${style}: ${JSON.stringify(validateTimeline(tl).issues)}`);
        const extracted = extractSteps(shot.text);
        assert.equal(cardsOf(tl).length, hidden ? 5 : 4, `${label} keeps every step card`);
        for (let index = 0; index < extracted.length; index += 1) {
          const step = extracted[index];
          if (step.detailHidden) continue;
          const { detail } = assertDetailLayout(tl, index + 1, step.detail, { ratio: '9:16', resolution });
          assert.ok(detail.style.fontSize >= (resolution === '1080p' ? 32 : 21), `${label} ${resolution} detail font ${detail.style.fontSize} readable`);
        }
        if (hidden) {
          assert.equal(el(tl, 'step-detail-5'), undefined, 'duplicate 5th-step detail stays hidden');
          assert.ok(el(tl, 'step-title-5'), '5th-step title remains');
        }
        assertSafeSteps(tl, { ratio: '9:16', resolution, expectFooter: !hidden });
      }
    }
  }
});

test('v3.2 5-step 16:9/1:1: worker fixture details are complete in <=3 lines without overflow/footer collision', () => {
  for (const style of ['business', 'sketch']) {
    for (const ratio of ['16:9', '1:1']) {
      for (const resolution of ['1080p', '720p']) {
        const plan = planOf(steps5, { ratio, resolution, style });
        assert.ok(plan, `steps5 ${ratio}/${resolution}/${style} plans`);
        const tl = plan.timeline;
        assert.equal(validateTimeline(tl).ok, true, `steps5 ${ratio}/${resolution}/${style}: ${JSON.stringify(validateTimeline(tl).issues)}`);
        const extracted = extractSteps(steps5.text);
        assert.equal(extracted[4].detailHidden, true, '5th step title=detail stays deduped');
        for (let index = 0; index < 4; index += 1) {
          const { detail } = assertDetailLayout(tl, index + 1, extracted[index].detail, { ratio, resolution });
          const floor = resolution === '1080p' ? 23 : 16;
          assert.ok(detail.style.fontSize >= floor, `${ratio}/${resolution} detail font ${detail.style.fontSize} >= ${floor}`);
        }
        assert.equal(el(tl, 'step-detail-5'), undefined, 'step-detail-5 is not rendered');
        const title5 = el(tl, 'step-title-5');
        assert.ok(title5, 'step-title-5 exists');
        assert.equal(compact(title5.textLines.join('')), compact('每周检查结果持续迭代'), '5th title complete');
        assert.equal(title5.textLines.some((line) => line.endsWith('…')), false, '5th title not truncated');
        const cards = cardsOf(tl);
        assert.equal(cards.length, 5, 'keeps all 5 step cards');
        assertSafeSteps(tl, { ratio, resolution, expectFooter: true });
        if (ratio === '16:9') {
          assert.equal(new Set(cards.map((card) => card.y)).size, 1, '16:9 5 steps stay a single 5-column row');
          assert.equal(new Set(cards.map((card) => card.x)).size, 5, '16:9 keeps 5 columns');
        } else {
          assert.equal(new Set(cards.map((card) => card.y)).size, 2, '1:1 5 steps stay a 3x2 grid');
          assert.equal(new Set(cards.map((card) => card.x)).size, 3, '1:1 keeps 3 columns');
        }
        if (resolution === '1080p') {
          const titleFloor = resolution === '1080p' && ratio === '1:1' ? 32 : 34;
          assert.ok(cards.every((card) => card.h >= 100), `${ratio} 1080p cards readable height`);
          assert.ok(el(tl, 'step-title-1').style.fontSize >= titleFloor, `${ratio} title font >= ${titleFloor}`);
        }
      }
    }
  }
});

test('v3.2 5-step 16:9/1:1: extreme ~33-40 char details remain complete at 1080p and never single-line at 720p', () => {
  for (const style of ['business', 'sketch']) {
    for (const ratio of ['16:9', '1:1']) {
      for (const resolution of ['1080p', '720p']) {
        const plan = planOf(extreme5, { ratio, resolution, style });
        assert.ok(plan, `extreme5 ${ratio}/${resolution}/${style} plans`);
        const tl = plan.timeline;
        assert.equal(validateTimeline(tl).ok, true, `extreme5 ${ratio}/${resolution}/${style}: ${JSON.stringify(validateTimeline(tl).issues)}`);
        const extracted = extractSteps(extreme5.text);
        for (let index = 0; index < 4; index += 1) {
          const { detail } = assertDetailLayout(tl, index + 1, extracted[index].detail, { ratio, resolution }, {
            requireComplete: resolution === '1080p',
          });
          assert.ok(detail.textLines.length >= 2, 'never single-line');
          assert.ok(detail.style.fontSize >= (resolution === '1080p' ? 23 : 16), `extreme5 ${ratio}/${resolution} detail floor`);
        }
        assert.equal(el(tl, 'step-detail-5'), undefined, 'step-detail-5 hidden');
        assertSafeSteps(tl, { ratio, resolution, expectFooter: true });
      }
    }
  }
});

test('v3.2 9:16: long details fit within 3 lines; wrapPptDetailLines only ellipsizes beyond 3 lines', () => {
  // Long 48-char extracted details stay complete on 9:16 (<=3 lines).
  const dense48 = {
    id: 'shot_dense48', purpose: '方法',
    text: '第一步，锁定人群。先把服务对象拆成三个可执行的小问题，再逐条写清楚每个问题的读者痛点与真实场景。第二步，拆解脚本。用开头钩子、三个要点、一个真实案例和结尾行动组成完整结构，控制时长。第三步，复盘迭代。发布后看前五秒留存、完播率和评论，把表现好的结构整理成模板持续复用。第四步，检查发布。发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡和错位。',
    visual: '', seconds: 10,
  };
  const plan = planOf(dense48, { ratio: '9:16', resolution: '1080p' });
  assert.ok(plan, 'dense48 9:16 plans');
  const extracted = extractSteps(dense48.text);
  for (let index = 0; index < extracted.length; index += 1) {
    if (extracted[index].detailHidden) continue;
    assertDetailLayout(plan.timeline, index + 1, extracted[index].detail, { ratio: '9:16', resolution: '1080p' });
  }
  // Direct wrap guard: text that genuinely exceeds 3 lines only puts the
  // ellipsis on the final (3rd) line and never returns a single line.
  const veryLong = '先写清楚你要服务的一个具体人群并列出真实问题'.repeat(6);
  const lines = wrapPptDetailLines(veryLong, 844, 33, Math.ceil(33 * PPT_TOKENS.typography.body.extremeLineHeight), 3);
  assert.equal(lines.length, 3, 'long text caps at 3 lines');
  assert.equal(lines[2].endsWith('…'), true, 'ellipsis on the 3rd line only');
  assert.equal(lines.slice(0, 2).some((line) => line.endsWith('…')), false, 'no premature ellipsis');
  assert.ok(lines.every((line) => !BAD_START.test(line)), 'no line starts with punctuation');
  const oldTwo = wrapPptDetailLines(veryLong, 844, 33, 50, 2);
  assert.equal(oldTwo.length, 2, 'legacy maxLines=2 callers still cap at 2 lines');
});

test('v3.2 regressions: 9:16 worker dense 2-line, 5-step dedupe/compact, quote order/footer dedupe stay intact', () => {
  for (const style of ['business', 'sketch']) {
    for (const [label, shot, hidden] of [['steps4', steps4, false], ['steps5', steps5, true]]) {
      const plan = planOf(shot, { ratio: '9:16', resolution: '1080p', style });
      assert.ok(plan);
      const tl = plan.timeline;
      const extracted = extractSteps(shot.text);
      for (let index = 0; index < extracted.length; index += 1) {
        if (extracted[index].detailHidden) continue;
        const detail = el(tl, `step-detail-${index + 1}`);
        assert.ok(detail, `${label} detail ${index + 1} exists`);
        assert.ok(detail.textLines.length <= 2, `${label} old dense fixture stays <=2 lines`);
        assert.equal(compact(detail.textLines.join('')), compact(extracted[index].detail), `${label} detail ${index + 1} complete`);
        assert.equal(detail.style.fontSize, 33, `${label} dense detail font stays 33`);
        assert.equal(detail.style.lineHeight, PPT_TOKENS.typography.body.denseLineHeight, `${label} dense line height stays unchanged`);
      }
      assert.equal(cardsOf(tl).length, hidden ? 5 : 4);
      if (hidden) {
        assert.equal(el(tl, 'step-detail-5'), undefined, '5-step dedupe stays');
        assert.equal(el(tl, 'footer'), undefined, 'compact 5-step omits footer');
      } else {
        assert.ok(el(tl, 'footer'), '4-step keeps footer');
      }
    }
    const quotePlan = planOf(quoteShot, { ratio: '9:16', resolution: '1080p', style });
    assert.ok(quotePlan);
    const tl = quotePlan.timeline;
    const text = el(tl, 'quote-text');
    const support = el(tl, 'quote-support');
    const attr = el(tl, 'quote-attribution');
    assert.ok(text && support && attr, 'quote order elements exist');
    assert.ok(text.y + text.h <= support.y + 1 || text.y < support.y, 'quote text above support');
    assert.ok(support.y + support.h <= attr.y + attr.h, 'support above attribution');
    assert.equal(el(tl, 'footer'), undefined, 'quote footer dedupe stays');
  }
  assert.equal(PPT_TOKENS.typography.body.maxLines, 2, 'legacy body.maxLines token stays 2');
  assert.ok(PPT_TOKENS.typography.body.maxLinesExtreme >= 3, 'extreme detail max lines is 3');
});
