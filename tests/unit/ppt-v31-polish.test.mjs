/**
 * PPT v3.1 polish acceptance tests: two-line step details, quote reading order
 * and footer dedupe, 5-step title=detail dedupe, and multi-canvas/style coverage
 * across all five templates.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeArea, validateTimeline } from '../../backend/src/motion-spec.ts';
import {
  PPT_TOKENS,
  extractSteps,
  planPptStoryboard,
  scorePptTemplate,
} from '../../backend/src/ppt-storyboard.ts';

const steps4 = {
  id: 'shot_steps_4', purpose: '方法',
  text: '第一步，先拆解目标。把选题拆成三个可执行的小问题，写清楚每个问题的读者痛点。第二步，再搭好脚本框架。用开头钩子、三个要点和结尾行动组成完整结构，控制在六十秒以内。第三步，完成配音和画面。用统一音色录制口播，再配上字幕和关键帧插图。第四步，最后复盘数据。看前五秒留存、完播率和评论，把表现好的结构整理成模板。',
  visual: '', seconds: 10,
};
const steps5 = { ...steps4, id: 'shot_steps_5', text: `${steps4.text}第五步，每周检查结果持续迭代。` };
const compare4 = {
  id: 'shot_compare_4', purpose: '案例',
  text: '以前做内容全靠灵感，每条都要从零开始写文案、找素材、改标题，效率低还不稳定；现在用固定流程，把选题拆成脚本模板，再按清单拍摄和剪辑，每周稳定产出五条。',
  visual: '', seconds: 10,
};
const metrics4 = {
  id: 'shot_metrics_4', purpose: '复盘',
  text: '做内容三个月后，前五秒留存达到 38%，完播率提升到 45%，每周稳定产出 5 条，单条制作时间从 180 分钟降到 40 分钟。',
  visual: '', seconds: 10,
};
const quoteShot = {
  id: 'shot_quote', purpose: '金句',
  text: '好内容不是灵感，是流程。记住这句话，然后把选题拆成可执行的清单。',
  visual: '', seconds: 8,
};
const matrixShot = {
  id: 'shot_matrix', purpose: '框架',
  text: '用两个维度看内容：高流量高信任是品牌资产，高流量低信任是标题党，低流量高信任是深度内容，低流量低信任是无效更新。',
  visual: '', seconds: 10,
};

const canvases = [
  { ratio: '9:16', resolution: '1080p' },
  { ratio: '9:16', resolution: '720p' },
  { ratio: '16:9', resolution: '1080p' },
  { ratio: '16:9', resolution: '720p' },
  { ratio: '1:1', resolution: '1080p' },
  { ratio: '1:1', resolution: '720p' },
];
const styles = ['business', 'sketch'];

const projectFor = (shot, ratio) => ({
  id: 'prj_ppt_v31', title: '别再用灵感做内容了', ratio, subtitleStyle: 'impact',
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
const truncation = /…$/;

const assertTwoLineDetail = (tl, index, expectedDetail, { ratio, resolution }) => {
  const card = el(tl, `card-${index}`);
  const detail = el(tl, `step-detail-${index}`);
  assert.ok(card && detail, `${ratio}/${resolution} step ${index} detail exists`);
  assert.ok(detail.textLines.length >= 1 && detail.textLines.length <= 2, `${ratio}/${resolution} step ${index} detail lines ${detail.textLines.length} <= 2`);
  assert.equal(compact(detail.textLines.join('')), compact(expectedDetail), `${ratio}/${resolution} step ${index} detail fully wrapped`);
  assert.ok(!detail.textLines.some((line) => truncation.test(line)), `${ratio}/${resolution} step ${index} detail must not be ellipsis truncated: ${JSON.stringify(detail.textLines)}`);
  if (detail.textLines.length > 1) {
    assert.ok(visibleChars(detail.textLines[detail.textLines.length - 1]) >= 2, `${ratio}/${resolution} step ${index} detail has an orphan last line: ${JSON.stringify(detail.textLines)}`);
  }
  assert.ok(detail.x >= card.x - 1 && detail.x + detail.w <= card.x + card.w + 1, `${ratio}/${resolution} step ${index} detail horizontally inside card`);
  assert.ok(detail.y >= card.y - 1 && detail.y + detail.h <= card.y + card.h + 1, `${ratio}/${resolution} step ${index} detail vertically inside card`);
};

test('v3.1 steps: long fixture details wrap to <=2 lines, stay complete and never overflow on 9:16 4/5 steps', () => {
  for (const resolution of ['1080p', '720p']) {
    for (const [label, shot, hidden] of [['4-step', steps4, false], ['5-step', steps5, true]]) {
      const plan = planOf(shot, { ratio: '9:16', resolution });
      assert.ok(plan, `${label} 9:16/${resolution} plans`);
      assert.equal(plan.template, 'ppt-steps');
      const tl = plan.timeline;
      assert.equal(validateTimeline(tl).ok, true, `${label} 9:16/${resolution}: ${JSON.stringify(validateTimeline(tl).issues)}`);
      const steps = extractSteps(shot.text);
      const cards = cardsOf(tl);
      assert.equal(cards.length, hidden ? 5 : 4, `${label} keeps every step card`);
      for (let index = 0; index < steps.length; index++) {
        const step = steps[index];
        if (step.detailHidden) continue;
        assertTwoLineDetail(tl, index + 1, step.detail, { ratio: '9:16', resolution });
      }
      if (hidden) {
        assert.equal(el(tl, 'step-detail-5'), undefined, 'duplicate 5th-step detail is hidden');
        assert.ok(el(tl, 'step-title-5'), '5th-step title remains');
      }
      for (let index = 1; index < cards.length; index++) {
        assert.ok(cards[index].y >= cards[index - 1].y + cards[index - 1].h, `${label} card ${index + 1} does not overlap card ${index}`);
        const arrow = el(tl, `arrow-${index}`);
        assert.ok(arrow, `${label} keeps connector ${index}`);
      }
      const footer = el(tl, 'footer');
      const last = cards[cards.length - 1];
      assert.ok(last.y + last.h <= safeArea('9:16', resolution).subtitle.y, `${label} 9:16/${resolution} cards stay above subtitles`);
      if (footer) assert.ok(footer.y >= last.y + last.h, `${label} footer does not overlap cards`);
      else assert.equal(hidden, true, 'only compact 5-step may omit the footer');
      const eyebrow = el(tl, 'eyebrow');
      const blockH = last.y + last.h - eyebrow.y;
      assert.ok(blockH >= 512 && blockH <= 930, `${label} 9:16/${resolution} block height ${blockH} inside 512-930`);
      for (const card of cards) {
        assert.ok(card.h >= scaledMinCard(resolution), `${label} 9:16/${resolution} ${card.id} height ${card.h} readable`);
        assert.ok(card.h <= 210, `${label} 9:16/${resolution} ${card.id} height ${card.h} not oversized`);
      }
      // Existing motion contract stays intact.
      for (const card of cards) {
        assert.ok(card.activeFrom !== undefined && card.activeTo !== undefined, `${label} ${card.id} keeps active window`);
      }
      const title1 = el(tl, 'step-title-1');
      assert.equal(title1.emphasis, 'underline', 'step titles keep underline emphasis in business rich');
    }
  }
});

const scaledMinCard = (resolution) => (resolution === '720p' ? 40 : 60);

test('v3.1 steps: long fixture details wrap to <=2 lines and stay complete on 16:9 and 1:1 (1080p/720p)', () => {
  const steps = extractSteps(steps4.text);
  for (const ratio of ['16:9', '1:1']) {
    for (const resolution of ['1080p', '720p']) {
      const plan = planOf(steps4, { ratio, resolution });
      assert.ok(plan, `${ratio}/${resolution} plans`);
      const tl = plan.timeline;
      assert.equal(validateTimeline(tl).ok, true, `${ratio}/${resolution}: ${JSON.stringify(validateTimeline(tl).issues)}`);
      for (let index = 0; index < steps.length; index++) {
        assertTwoLineDetail(tl, index + 1, steps[index].detail, { ratio, resolution });
        const detail = el(tl, `step-detail-${index + 1}`);
        const floor = resolution === '1080p' ? 24 : 16;
        assert.ok(detail.style.fontSize >= floor, `${ratio}/${resolution} detail font ${detail.style.fontSize} >= ${floor}`);
      }
      const cards = cardsOf(tl);
      const footer = el(tl, 'footer');
      const last = cards[cards.length - 1];
      assert.ok(last.y + last.h <= safeArea(ratio, resolution).subtitle.y, `${ratio}/${resolution} cards above subtitles`);
      if (footer) assert.ok(footer.y >= last.y + last.h, `${ratio}/${resolution} footer below cards`);
      assert.ok(cards.every((card) => card.h >= scaledMinCard(resolution)), `${ratio}/${resolution} card heights readable`);
    }
  }
});

test('v3.1 steps: 5-step title=detail is deduped, other steps and layout keep their details', () => {
  const extracted = extractSteps(steps5.text);
  assert.equal(extracted.length, 5);
  for (let index = 0; index < 4; index++) assert.ok(!extracted[index].detailHidden, `step ${index + 1} keeps detail`);
  assert.equal(extracted[4].title, '每周检查结果持续迭代');
  assert.equal(extracted[4].detail, '每周检查结果持续迭代');
  assert.equal(extracted[4].detailHidden, true);

  const plan = planOf(steps5, { ratio: '9:16', resolution: '1080p' });
  assert.ok(plan);
  const tl = plan.timeline;
  assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
  assert.equal(el(tl, 'step-detail-5'), undefined, 'duplicate detail element is not rendered');
  const title5 = el(tl, 'step-title-5');
  assert.ok(title5 && title5.text === '每周检查结果持续迭代');
  assert.ok(tl.elements.every((item) => item.id === 'step-title-5' || item.text !== title5.text || item.kind !== 'text'), 'duplicate title text is not rendered elsewhere');
  for (let index = 0; index < 4; index++) {
    assertTwoLineDetail(tl, index + 1, extracted[index].detail, { ratio: '9:16', resolution: '1080p' });
  }
  const card5 = el(tl, 'card-5');
  assert.ok(card5 && card5.y + card5.h <= safeArea('9:16', '1080p').subtitle.y, '5th card stays above subtitles');

  // A distinct clause after a comma is still shown as detail.
  const distinct = extractSteps('第一步，先写目标。第二步，每周检查结果，持续优化流程。');
  const distinctStep = distinct.find((step) => step.title === '每周检查结果');
  assert.ok(distinctStep, 'distinct step extracted');
  assert.ok(!distinctStep.detailHidden, 'distinct clause is not hidden');
  assert.equal(distinctStep.detail, '持续优化流程');
});

test('v3.1 quote: reading order is quote -> support -> attribution, footer is deduped and no text repeats', () => {
  for (const style of styles) {
    for (const canvas of canvases) {
      const plan = planOf(quoteShot, { ...canvas, style });
      assert.ok(plan, `quote ${canvas.ratio}/${canvas.resolution}/${style} plans`);
      assert.equal(plan.template, 'ppt-quote');
      const tl = plan.timeline;
      assert.equal(validateTimeline(tl).ok, true, `${canvas.ratio}/${canvas.resolution}/${style}: ${JSON.stringify(validateTimeline(tl).issues)}`);
      const text = el(tl, 'quote-text');
      const support = el(tl, 'quote-support');
      const attr = el(tl, 'quote-attribution');
      const bar = el(tl, 'quote-bar');
      const glyph = el(tl, 'quote-glyph');
      const card = el(tl, 'quote-card');
      assert.ok(text && support && attr && bar && glyph && card, 'quote elements exist');
      assert.ok(text.textLines.length >= 1 && text.textLines.length <= 3, `quote lines ${text.textLines.length} <= 3`);
      assert.equal(compact(text.textLines.join('')), '好内容不是灵感，是流程');
      assert.match(support.text, /然后把选题拆成可执行的清单/);
      assert.match(attr.text, /—— 别再用灵感做内容了 · 金句/);
      // Visual reading order top-to-bottom: quote -> accent bar -> support -> attribution.
      assert.ok(text.y + text.h <= bar.y, 'quote text above accent bar');
      assert.ok(bar.y + bar.h <= support.y, 'support sits below accent bar');
      assert.ok(support.y + support.h <= attr.y, `support (${support.y}+${support.h}) before attribution (${attr.y})`);
      for (const item of [text, support, attr]) {
        assert.ok(item.y >= card.y && item.y + item.h <= card.y + card.h + 1, `${item.id} inside quote card`);
      }
      assert.equal(el(tl, 'footer'), undefined, 'footer is omitted when it duplicates the attribution source');
      const texts = tl.elements.filter((item) => item.kind === 'text' && item.text).map((item) => compact(item.text));
      assert.equal(new Set(texts).size, texts.length, `quote ${canvas.ratio}/${canvas.resolution}/${style} has no duplicate text: ${JSON.stringify(texts)}`);
    }
  }
});

test('v3.1 all templates: 5 templates x 6 canvases x 2 styles validate, avoid orphans/card overlap and keep fixture details complete', () => {
  const templates = [
    ['steps-4', steps4, 'ppt-steps'],
    ['compare-4', compare4, 'ppt-compare-cards'],
    ['metrics-4', metrics4, 'ppt-metrics'],
    ['quote', quoteShot, 'ppt-quote'],
    ['matrix-4', matrixShot, 'ppt-matrix'],
  ];
  for (const style of styles) {
    for (const canvas of canvases) {
      for (const [label, shot, expected] of templates) {
        const plan = planOf(shot, { ...canvas, style });
        assert.ok(plan, `${label} ${canvas.ratio}/${canvas.resolution}/${style} plans`);
        assert.equal(scorePptTemplate(shot).template, expected);
        assert.equal(plan.template, expected);
        const tl = plan.timeline;
        assert.equal(validateTimeline(tl).ok, true, `${label} ${canvas.ratio}/${canvas.resolution}/${style}: ${JSON.stringify(validateTimeline(tl).issues)}`);
        const area = safeArea(canvas.ratio, canvas.resolution);
        const allTexts = [];
        for (const item of tl.elements) {
          if (item.kind !== 'text') continue;
          if (!item.textLines) {
            assert.ok(item.text, `${label} ${item.id} has text`);
            allTexts.push(compact(item.text));
            continue;
          }
          assert.ok(Array.isArray(item.textLines) && item.textLines.length > 0, `${label} ${item.id} has lines`);
          for (const line of item.textLines) assert.ok(typeof line === 'string' && line.length > 0, `${label} ${item.id} non-empty line`);
          if (item.text) allTexts.push(compact(item.text));
          if (item.textLines.length > 1 && /^(title|step-title|step-detail|card-title|card-points|matrix-title|matrix-detail|metric-label|quote-attribution)/.test(item.id)) {
            assert.ok(visibleChars(item.textLines[item.textLines.length - 1]) >= 2, `${label} ${canvas.ratio}/${canvas.resolution} ${item.id} orphan last line: ${JSON.stringify(item.textLines)}`);
          }
          assert.ok(item.y >= area.margin - 1 && item.y + item.h <= area.subtitle.y + 1, `${label} ${canvas.ratio}/${canvas.resolution} ${item.id} inside canvas/subtitle bounds`);
        }
        assert.equal(new Set(allTexts).size, allTexts.length, `${label} ${canvas.ratio}/${canvas.resolution}/${style} duplicate text: ${JSON.stringify(allTexts)}`);
        const cards = tl.elements.filter((item) => item.kind === 'shape' && /^(card-\d+|metric-card-\d+|matrix-card-\d+|quote-card)$/.test(item.id));
        for (let i = 0; i < cards.length; i++) {
          for (let j = i + 1; j < cards.length; j++) {
            const a = cards[i];
            const b = cards[j];
            const separated = a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;
            assert.ok(separated, `${label} ${canvas.ratio}/${canvas.resolution} cards overlap: ${a.id} vs ${b.id}`);
          }
        }
        if (label === 'steps-4') {
          const steps = extractSteps(shot.text);
          for (let index = 0; index < steps.length; index++) {
            assertTwoLineDetail(tl, index + 1, steps[index].detail, canvas);
          }
        }
        if (label === 'matrix-4') {
          for (let index = 1; index <= 4; index++) {
            const title = el(tl, `matrix-title-${index}`);
            assert.ok(title, 'matrix title exists');
            for (const line of title.textLines) assert.ok(visibleChars(line) >= 2, `${canvas.ratio}/${canvas.resolution} matrix title orphan: ${JSON.stringify(title.textLines)}`);
          }
        }
      }
    }
  }
});

test('v3.1 tokens expose dense two-line line heights', () => {
  assert.ok(PPT_TOKENS.typography.body.denseLineHeight < PPT_TOKENS.typography.body.lineHeight);
  assert.ok(PPT_TOKENS.typography.body.denseLineHeight >= 1.3);
  assert.equal(PPT_TOKENS.typography.body.maxLines, 2);
  assert.ok(PPT_TOKENS.sizing.denseCardPaddingMin >= 12);
});
