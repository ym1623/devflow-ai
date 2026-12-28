/**
 * T-51: structured PPT storyboards — classification, extraction, layouts with
 * safe-area/text guards, deterministic timelines, selection and hand-drawn
 * fallback.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateScript } from '../../backend/src/content.ts';
import { planPerShot, timingsFromShots } from '../../backend/src/illustration.ts';
import { safeArea, validateTimeline, intersects } from '../../backend/src/motion-spec.ts';
import {
  PPT_TEMPLATES,
  extractCompare,
  extractSteps,
  planPptStoryboard,
  scorePptTemplate,
  selectPptShots,
  withPptStoryboards,
} from '../../backend/src/ppt-storyboard.ts';

const stepsShot = {
  id: 'shot_1',
  purpose: '方法',
  text: '第一步，先把目标写清楚。第二步，再做一个小样。第三步，复盘再放大。',
  visual: '',
  seconds: 8,
};
const compareShot = {
  id: 'shot_2',
  purpose: '案例',
  text: '有人靠日更涨粉，但多数人输在没复盘；一边是持续产出，一边是每次重来。',
  visual: '',
  seconds: 8,
};

const projectFor = (script, ratio = '9:16') => ({
  id: 'prj_ppt',
  title: 'PPT 分镜测试',
  ratio,
  subtitleStyle: 'impact',
  script,
  media: {},
  renderOverrides: {},
});

test('step-like shot maps to ppt-steps; contrast shot maps to ppt-compare-cards', () => {
  assert.equal(scorePptTemplate(stepsShot).template, 'ppt-steps');
  assert.ok(scorePptTemplate(stepsShot).score > 0);
  assert.ok(scorePptTemplate(stepsShot).signals.length > 0);
  assert.equal(scorePptTemplate(compareShot).template, 'ppt-compare-cards');
  assert.ok(scorePptTemplate(compareShot).score > 0);
  assert.ok(scorePptTemplate(compareShot).signals.length > 0);
  assert.deepEqual(PPT_TEMPLATES.map((item) => item.id), ['ppt-steps', 'ppt-compare-cards', 'ppt-metrics', 'ppt-quote', 'ppt-matrix']);
  assert.equal(scorePptTemplate({ id: 'empty', purpose: '', text: '', visual: '', seconds: 4 }).score, 0);
  assert.equal(scorePptTemplate({ id: 'short', purpose: '', text: '嗯。', visual: '', seconds: 4 }).score, 0);

  const steps = extractSteps(stepsShot.text);
  assert.ok(steps.length >= 2 && steps.length <= 5);
  for (const step of steps) {
    assert.ok(step.title.length > 0);
    assert.ok(step.detail.length > 0);
  }
  const compare = extractCompare(compareShot.text);
  assert.equal(compare.length, 2);
  for (const card of compare) {
    assert.ok(card.title.length > 0);
    assert.ok(card.points.length >= 2 && card.points.length <= 4);
    assert.ok(!card.points.some((point) => ['持续投入', '及时复盘'].includes(point)), 'no fixed boilerplate fallback points');
  }

  const cleanSteps = extractSteps('第一步，先把目标写清楚。第二步，再做一个小样。第三步，复盘。');
  assert.ok(cleanSteps.some((step) => step.title === '先把目标写清楚'));
  assert.ok(cleanSteps.some((step) => step.title === '复盘'));
  for (const step of cleanSteps) {
    assert.ok(!/^第[一二三四五六七八九十\d]+步$/.test(step.title), `step marker should be stripped: ${step.title}`);
    assert.ok(!/[。！？!?；;，,]$/.test(step.title), `title should not end with punctuation: ${step.title}`);
  }
  const plainCompare = extractCompare('每天坚持输出内容并复盘数据');
  assert.equal(plainCompare.length, 2);
  for (const card of plainCompare) {
    assert.ok(card.points.length >= 2);
    assert.ok(!card.points.some((point) => ['持续投入', '及时复盘'].includes(point)));
  }
});

test('both templates emit layered elements with safe area and wrap guards across ratios/resolutions', () => {
  for (const template of ['ppt-steps', 'ppt-compare-cards']) {
    for (const ratio of ['9:16', '16:9', '1:1']) {
      for (const resolution of ['720p', '1080p']) {
        const text = template === 'ppt-steps'
          ? '第一步，先把目标写清楚并且确认三个关键指标是否合理。第二步，再做一个小样验证核心假设与边界条件。第三步，复盘再放大十倍，持续迭代。'
          : '有人靠高频更新快速涨粉，但多数人输在没有复盘；一边是持续产出建立信任，一边是每次从零重新开始；数据说明差距明显。';
        const shot = { id: 'shot_long', purpose: '方法', text, visual: '', seconds: 8 };
        const plan = planPptStoryboard(
          projectFor({ title: 't', tone: '干货', persona: '主理人', hook: '', shots: [shot] }, ratio),
          shot,
          { shotId: shot.id, start: 0, end: 8 },
          { style: 'auto', motionLevel: 'rich', seed: 123, resolution },
        );
        assert.ok(plan, `${template} ${ratio}/${resolution} plans a storyboard`);
        assert.equal(plan.kind, template);
        assert.equal(plan.template, template);
        assert.equal(plan.timeline.kind, template);
        assert.equal(plan.timeline.width, ratio === '16:9' ? (resolution === '720p' ? 1280 : 1920) : (resolution === '720p' ? 720 : 1080));
        assert.equal(plan.timeline.motionLevel, 'rich');
        const dims = plan.timeline.width > plan.timeline.height * 1.2
          ? { ratio: '16:9' }
          : Math.abs(plan.timeline.width - plan.timeline.height) < 8
            ? { ratio: '1:1' }
            : { ratio: '9:16' };
        assert.equal(dims.ratio, ratio);
        if (template === 'ppt-steps') {
          // T-56 v2: adaptive 1:1 grid keeps every extracted step (no 2-card drop).
          // v3.1: single-clause steps whose detail duplicates the title hide the
          // duplicate detail element while keeping the step title and badge.
          const extracted = extractSteps(text);
          const expectedDetails = extracted.filter((step) => !step.detailHidden).length;
          const titles = plan.timeline.elements.filter((element) => /^step-title-/.test(element.id));
          const details = plan.timeline.elements.filter((element) => /^step-detail-/.test(element.id));
          assert.equal(titles.length, 3, `${ratio}/${resolution} steps keeps all 3 extracted step titles`);
          assert.equal(details.length, expectedDetails, `${ratio}/${resolution} steps keeps details for non-duplicate steps`);
          assert.ok(details.every((element) => (element.textLines || []).length >= 1));
          for (const detail of details) {
            assert.ok(!titles.some((title) => title.text === detail.text), `${ratio}/${resolution} ${detail.id} must not repeat a step title`);
          }
        }
        assert.equal(plan.timeline.style, 'business');
        const validation = validateTimeline(plan.timeline);
        assert.equal(validation.ok, true, `${template} ${ratio}/${resolution}: ${JSON.stringify(validation.issues)}`);

        const kinds = new Set(plan.timeline.elements.map((item) => item.kind));
        assert.ok(kinds.has('text'), 'has title/label text');
        assert.ok(kinds.has('shape'), 'has card shapes');
        assert.ok(kinds.has('badge') || plan.timeline.elements.some((item) => item.id.startsWith('badge')), 'has number/badge');
        if (template === 'ppt-steps' && ratio === '9:16') {
          assert.ok(kinds.has('line') || kinds.has('arrow'), '9:16 steps has connector/arrow');
        }
        if (template === 'ppt-compare-cards') {
          assert.ok(plan.timeline.elements.some((item) => item.id === 'vs' && item.kind === 'badge'), 'compare has VS badge connector');
        }
        assert.ok(plan.timeline.elements.some((item) => item.id === 'footer'), 'has footer');
        assert.ok(plan.timeline.elements.some((item) => item.kind === 'metric'), 'has metric/highlight metric element');

        const area = safeArea(ratio, resolution);
        const zones = [area.title, area.pip, area.subtitle];
        for (const element of plan.timeline.elements) {
          if (element.safe === false) continue;
          for (const zone of zones) {
            assert.equal(intersects(element, zone), false, `${template} ${ratio}/${resolution} ${element.id} intrudes safe zone`);
          }
          assert.ok(element.x >= area.margin - 1, `${element.id} respects 4% left margin`);
          assert.ok(element.y >= area.margin - 1, `${element.id} respects 4% top margin`);
          assert.ok(element.x + element.w <= area.canvas.width - area.margin + 1, `${element.id} respects 4% right margin`);
          assert.ok(element.y + element.h <= area.canvas.height - area.margin + 1, `${element.id} respects 4% bottom margin`);
          assert.ok(element.y + element.h <= area.subtitle.y, `${element.id} stays above 3-line subtitle band`);
          if (element.kind === 'text') {
            assert.ok(Array.isArray(element.textLines) && element.textLines.length > 0, `${element.id} has wrapped lines`);
            for (const line of element.textLines) {
              assert.ok(typeof line === 'string' && line.length > 0);
            }
          }
        }
      }
    }
  }
});

test('planPptStoryboard is deterministic and rich has stagger/count-up/underline effects', () => {
  for (const shot of [stepsShot, compareShot]) {
    const project = projectFor({ title: 't', tone: '干货', persona: '主理人', hook: '', shots: [shot] });
    const timing = { shotId: shot.id, start: 0, end: 8 };
    const options = { style: 'auto', motionLevel: 'rich', seed: 77 };
    const first = planPptStoryboard(project, shot, timing, options);
    const second = planPptStoryboard(project, shot, timing, options);
    assert.ok(first);
    assert.deepEqual(first.timeline, second.timeline, 'same seed is deterministic');

    const animations = new Set();
    for (const element of first.timeline.elements) {
      animations.add(element.animation);
      if (element.emphasis) animations.add(element.emphasis);
    }
    const richEffects = ['count-up', 'path-draw', 'highlight', 'underline', 'arrow-draw']
      .filter((effect) => animations.has(effect));
    assert.ok(richEffects.length >= 3, `${shot.id} rich effects: ${richEffects.join(',')}`);

    const basic = planPptStoryboard(project, shot, timing, { ...options, motionLevel: 'basic' });
    assert.ok(basic);
    const basicAnimations = new Set();
    for (const element of basic.timeline.elements) {
      basicAnimations.add(element.animation);
      if (element.emphasis) basicAnimations.add(element.emphasis);
    }
    const allowedBasic = new Set(['none', 'fade', 'slide-up', 'slide-left', 'slide-right']);
    for (const animation of basicAnimations) {
      assert.ok(allowedBasic.has(animation), `basic animation ${animation} must be simple`);
    }
    const richCount = animations.size;
    assert.ok(richCount > basicAnimations.size, 'rich uses more animation varieties than basic');
  }
});

test('two styles produce visible palette and animation-set differences (business vs sketch)', () => {
  for (const shot of [stepsShot, compareShot]) {
    const project = projectFor({ title: 't', tone: '干货', persona: '主理人', hook: '', shots: [shot] });
    const timing = { shotId: shot.id, start: 0, end: 8 };
    const business = planPptStoryboard(project, shot, timing, { style: 'business', motionLevel: 'rich', seed: 88 });
    const sketch = planPptStoryboard(project, shot, timing, { style: 'sketch', motionLevel: 'rich', seed: 88 });
    assert.ok(business && sketch);
    assert.equal(business.timeline.style, 'business');
    assert.equal(sketch.timeline.style, 'sketch');
    assert.notEqual(business.timeline.background.color, sketch.timeline.background.color, 'style changes palette');
    const animationSet = (timeline) => [...new Set(timeline.elements.flatMap((item) => [item.animation, item.emphasis].filter(Boolean)))].sort();
    assert.notDeepEqual(animationSet(business.timeline), animationSet(sketch.timeline), 'style changes animation set');
    assert.notDeepEqual(business.timeline.transition, sketch.timeline.transition, 'style changes transition set');
    assert.ok(business.timeline.elements.some((item) => item.exitAnimation === 'fade'), 'rich elements define an exit animation');
    assert.ok(sketch.timeline.elements.some((item) => item.exitAnimation === 'fade'));
    if (shot.id === 'shot_2') {
      const vs = business.timeline.elements.find((item) => item.id === 'vs');
      assert.ok(vs && vs.kind === 'badge' && Math.abs(vs.w - vs.h) <= 1, 'compare has circular VS badge');
      assert.notEqual(
        business.timeline.elements.find((item) => item.id === 'card-1')?.style?.fill,
        business.timeline.elements.find((item) => item.id === 'card-2')?.style?.fill,
        'compare A/B cards have different surface styles',
      );
    }
  }
});

test('selection ensures at least one PPT storyboard for 30s/60s scripts; off falls back hand-drawn; custom and saved hand-drawn excluded', () => {
  for (const duration of [30, 60]) {
    const script = generateScript({
      theme: 'AI 口播怎么做出稳定输出',
      platform: '抖音',
      duration,
      tone: '干货',
      persona: '主理人',
    });
    const project = projectFor(script);
    const timings = timingsFromShots(project, 0.32);
    const selected = selectPptShots(project, timings, { enabled: true, max: 2 });
    assert.ok(selected.length >= 1, `${duration}s script selects at least one PPT shot`);
    assert.ok(selected.length <= 2, 'max 2 PPT shots per video');
    for (const item of selected) {
      assert.ok(PPT_TEMPLATES.some((template) => template.id === item.template));
      assert.ok(project.script.shots.some((shot) => shot.id === item.shotId));
    }
    assert.deepEqual(selectPptShots(project, timings, { enabled: false, max: 2 }), []);

    const customShotId = selected[0].shotId;
    const withCustom = {
      ...project,
      media: { illustrations: [{ shotId: customShotId, custom: true, url: '/media/custom.png', scene: 'custom', sceneName: '自定义', labels: [], start: 1, end: 3 }] },
    };
    const filtered = selectPptShots(withCustom, timings, {
      enabled: true,
      max: 2,
      excludeCustomShotIds: [customShotId],
    });
    assert.ok(!filtered.some((item) => item.shotId === customShotId), 'custom shots are excluded from PPT replacement');

    const savedHandDrawn = {
      ...project,
      media: {
        illustrations: [
          { shotId: selected[0].shotId, kind: 'hand-drawn', savedOverride: true, scene: 'bulb', sceneName: '灯泡', labels: ['保留', '手绘'], expression: 'smile', start: 1, end: 4 },
        ],
      },
    };
    const filteredHand = selectPptShots(savedHandDrawn, timings, { enabled: true, max: 2 });
    assert.ok(!filteredHand.some((item) => item.shotId === selected[0].shotId), 'explicit savedOverride hand-drawn shot is excluded from PPT auto replacement');
    const autoHandDrawn = {
      ...project,
      media: {
        illustrations: [
          { shotId: selected[0].shotId, kind: 'hand-drawn', scene: 'bulb', sceneName: '灯泡', labels: ['自动', '手绘'], expression: 'smile', start: 1, end: 4 },
        ],
      },
    };
    const autoFiltered = selectPptShots(autoHandDrawn, timings, { enabled: true, max: 2 });
    assert.ok(autoFiltered.some((item) => item.shotId === selected[0].shotId), 'auto-generated kind=hand-drawn without savedOverride can be upgraded back to PPT');
    const handPlans = planPerShot(savedHandDrawn, timings, { mode: 'per-shot', count: 2, expressions: true, leadIn: 0.9 });
    const handReplaced = withPptStoryboards(handPlans, savedHandDrawn, timings, { enabled: true, style: 'auto', motionLevel: 'rich' });
    const kept = handReplaced.find((plan) => plan.shotId === selected[0].shotId);
    assert.ok(!kept?.kind || !String(kept.kind).startsWith('ppt-'), 'saved hand-drawn plan stays hand-drawn');

    const basePlans = planPerShot(project, timings, { mode: 'per-shot', count: 2, expressions: true, leadIn: 0.9 });
    const replaced = withPptStoryboards(basePlans, project, timings, { enabled: true, style: 'auto', motionLevel: 'rich' });
    assert.equal(replaced.length, basePlans.length);
    assert.ok(replaced.some((plan) => plan.kind && String(plan.kind).startsWith('ppt-')), 'selected plans become PPT plans');
    assert.ok(replaced.some((plan) => !plan.kind || plan.kind === 'hand-drawn'), 'other plans stay hand-drawn');
    for (const plan of replaced) {
      if (plan.kind && String(plan.kind).startsWith('ppt-')) {
        assert.ok(plan.timeline, 'PPT plan carries a timeline');
        assert.ok(plan.template && plan.sceneName);
        assert.equal(validateTimeline(plan.timeline).ok, true);
        assert.ok(plan.fallbackScene, 'PPT plan keeps original hand-drawn fallback scene');
        const groups = new Map();
        for (const element of plan.timeline.elements) {
          if (typeof element.group !== 'number') continue;
          const list = groups.get(element.group) || [];
          list.push(Number(element.at) || 0);
          groups.set(element.group, list);
        }
        for (const [group, times] of groups) {
          const sorted = [...times].sort((a, b) => a - b);
          for (let index = 1; index < sorted.length; index++) {
            const delta = sorted[index] - sorted[index - 1];
            assert.ok(delta >= 0.149 && delta <= 0.401, `${duration}s ${plan.shotId} group ${group} stagger ${delta.toFixed(2)} in 0.15-0.4`);
          }
        }
      }
    }

    const disabled = withPptStoryboards(basePlans, project, timings, { enabled: false, style: 'auto', motionLevel: 'rich' });
    assert.deepEqual(disabled, basePlans, 'disabled PPT returns hand-drawn plans unchanged');
  }
});

test('30s/60s generated scripts keep >3 same-group PPT elements distinct and hold >=1.2s', () => {
  for (const duration of [30, 60]) {
    const script = generateScript({
      theme: 'AI 口播怎么做出稳定输出',
      platform: '抖音',
      duration,
      tone: '干货',
      persona: '主理人',
    });
    const project = projectFor(script);
    const timings = timingsFromShots(project, 0.32);
    const plans = planPerShot(project, timings, { mode: 'per-shot', count: 2, expressions: true, leadIn: 0.9 });
    const replaced = withPptStoryboards(plans, project, timings, { enabled: true, style: 'business', motionLevel: 'rich' });
    const pptTimelines = replaced.filter((plan) => plan.kind && String(plan.kind).startsWith('ppt-') && plan.timeline).map((plan) => plan.timeline);
    assert.ok(pptTimelines.length >= 1, `${duration}s has PPT timelines`);
    let sawLargeGroup = false;
    for (const timeline of pptTimelines) {
      assert.equal(validateTimeline(timeline).ok, true, `${duration}s ${timeline.shotId} valid`);
      const groups = new Map();
      for (const element of timeline.elements) {
        if (typeof element.group !== 'number') continue;
        const list = groups.get(element.group) || [];
        list.push(element);
        groups.set(element.group, list);
      }
      for (const list of groups.values()) {
        if (list.length > 3) sawLargeGroup = true;
        const sorted = [...list].sort((a, b) => a.at - b.at);
        for (let index = 1; index < sorted.length; index++) {
          const delta = sorted[index].at - sorted[index - 1].at;
          assert.ok(delta >= 0.149 && delta <= 0.401, `${duration}s group stagger ${delta}`);
        }
        for (const item of list) assert.ok(item.hold >= 1.2, `${duration}s ${item.id} hold>=1.2`);
      }
    }
    assert.ok(sawLargeGroup, `${duration}s scripts include a >3 element group`);
  }
});
