/**
 * T-57 technical-review P2: 5-step cards keep their active highlight through
 * their own card/title/detail entrance, hand off when the next card starts,
 * and only re-light once the next card badge/title are on screen (P2-1),
 * without breaking entrance <=7s or hold >=1.2s.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateTimeline } from '../../backend/src/motion-spec.ts';
import * as ppt from '../../backend/src/ppt-storyboard.ts';

// Real 60s online narration clauses (short cards 1/3/4/5 vs long card 2).
const lines = [
  '第一步，定目标，列指标。',
  '第二步，做小样，验证核心假设和关键指标数据并记录真实用户反馈与完整复盘结论。',
  '第三步，复盘数据，放大动作。',
  '第四步，写成清单，执行。',
  '第五步，每周检查，优化。',
];
const shot = (count) => ({
  id: `steps_${count}`, purpose: '方法', text: lines.slice(0, count).join(''), visual: '', seconds: 20,
});
const planOf = (count, end) => {
  const item = shot(count);
  const project = {
    id: 'prj_active', title: '别再用灵感做内容了', ratio: '9:16', subtitleStyle: 'impact',
    script: { title: '别再用灵感做内容了', tone: '干货', persona: '主理人', hook: '', shots: [item] },
    media: {}, renderOverrides: {},
  };
  return ppt.planPptStoryboard(project, item, { shotId: item.id, start: 0, end }, {
    style: 'business', motionLevel: 'rich', seed: 42, resolution: '1080p',
  });
};

test('steps active highlight covers own card/title/detail entrance and hands off at next card start', () => {
  for (const count of [4, 5]) {
    const plan = planOf(count, 20.3);
    assert.ok(plan, `${count}-step plan exists`);
    const tl = plan.timeline;
    assert.equal(validateTimeline(tl).ok, true, JSON.stringify(validateTimeline(tl).issues));
    const maxEntrance = Math.max(...tl.elements.map((item) => item.at + item.duration));
    assert.ok(maxEntrance <= 7.001, `${count}-step max entrance ${maxEntrance} <= 7s`);
    for (const item of tl.elements) assert.ok(item.hold >= 1.2, `${item.id} hold ${item.hold} >=1.2`);
    const cards = tl.elements
      .filter((item) => item.kind === 'shape' && /^card-\d+$/.test(item.id))
      .sort((a, b) => a.y - b.y);
    assert.equal(cards.length, count);
    for (let index = 0; index < cards.length; index++) {
      const card = cards[index];
      const rail = tl.elements.find((item) => item.id === `step-rail-${index + 1}`);
      const title = tl.elements.find((item) => item.id === `step-title-${index + 1}`);
      const detail = tl.elements.find((item) => item.id === `step-detail-${index + 1}`);
      assert.ok(card.activeFrom !== undefined && card.activeTo !== undefined, `${card.id} has active window`);
      assert.ok(rail && title && detail, `${card.id} content exists`);
      assert.ok(card.activeFrom <= title.at + 1e-6, `${card.id} activeFrom ${card.activeFrom} <= title.at ${title.at}`);
      const ownEntranceEnd = Math.max(card.at + card.duration, title.at + title.duration, detail.at + detail.duration);
      assert.ok(card.activeTo >= ownEntranceEnd - 1e-6, `${card.id} activeTo ${card.activeTo} covers own card/title/detail entrance end ${ownEntranceEnd}`);
      assert.equal(rail.activeFrom, card.activeFrom, `${rail.id} activeFrom sync`);
      assert.equal(rail.activeTo, card.activeTo, `${rail.id} activeTo sync`);
      if (index < cards.length - 1) {
        const next = cards[index + 1];
        assert.ok(Math.abs(card.activeTo - next.at) <= 0.05, `${card.id} activeTo ${card.activeTo} hands off at next card.at ${next.at}`);
        const nextBadge = tl.elements.find((item) => item.id === `badge-${index + 2}`);
        const nextTitle = tl.elements.find((item) => item.id === `step-title-${index + 2}`);
        assert.ok(nextBadge && nextTitle, `${next.id} content exists`);
        // P2-1: the highlight follows the next card's own content instead of
        // lighting an empty card frame before its badge/title appear.
        assert.ok(next.activeFrom >= nextBadge.at - 1e-6, `next card activeFrom ${next.activeFrom} >= next badge.at ${nextBadge.at} (no empty highlight)`);
        assert.ok(next.activeFrom <= nextTitle.at + 1e-6, `next card activeFrom ${next.activeFrom} <= next title.at ${nextTitle.at}`);
        assert.ok(next.activeFrom - card.activeTo <= 0.65, `handoff gap ${(next.activeFrom - card.activeTo).toFixed(3)}s stays within one stagger group`);
      } else {
        assert.ok(card.activeTo >= tl.window.duration - 0.05, 'last card active to window end');
      }
    }
    const groups = new Map();
    for (const item of tl.elements) {
      if (typeof item.group !== 'number') continue;
      const list = groups.get(item.group) || [];
      list.push(item);
      groups.set(item.group, list);
    }
    for (const [group, list] of groups) {
      const sorted = [...list].sort((a, b) => a.at - b.at);
      for (let index = 1; index < sorted.length; index++) {
        const delta = sorted[index].at - sorted[index - 1].at;
        assert.ok(delta >= 0.149 && delta <= 0.401, `${count}-step group ${group} stagger ${delta.toFixed(3)}`);
      }
    }
  }
});
