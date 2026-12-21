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
  assert.deepEqual(PPT_TEMPLATES.map((item) => item.id), ['ppt-steps', 'ppt-compare-cards']);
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
        assert.equal(plan.timeline.style, 'business');
        const validation = validateTimeline(plan.timeline);
        assert.equal(validation.ok, true, `${template} ${ratio}/${resolution}: ${JSON.stringify(validation.issues)}`);

        const kinds = new Set(plan.timeline.elements.map((item) => item.kind));
        assert.ok(kinds.has('text'), 'has title/label text');
        assert.ok(kinds.has('shape'), 'has card shapes');
        assert.ok(kinds.has('badge') || plan.timeline.elements.some((item) => item.id.startsWith('badge')), 'has number/badge');
        assert.ok(kinds.has('line') || kinds.has('arrow'), 'has connector/arrow/divider');
        assert.ok(plan.timeline.elements.some((item) => item.id === 'footer'), 'has footer');
        assert.ok(plan.timeline.elements.some((item) => item.kind === 'metric'), 'has metric/highlight metric element');

        const area = safeArea(ratio, resolution);
        const zones = [area.title, area.pip, area.subtitle];
        for (const element of plan.timeline.elements) {
          if (element.safe === false) continue;
          for (const zone of zones) {
            assert.equal(intersects(element, zone), false, `${template} ${ratio}/${resolution} ${element.id} intrudes safe zone`);
          }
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

test('selection ensures at least one PPT storyboard for 30s/60s scripts; off falls back hand-drawn; custom excluded', () => {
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
      assert.ok(['ppt-steps', 'ppt-compare-cards'].includes(item.template));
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
      }
    }

    const disabled = withPptStoryboards(basePlans, project, timings, { enabled: false, style: 'auto', motionLevel: 'rich' });
    assert.deepEqual(disabled, basePlans, 'disabled PPT returns hand-drawn plans unchanged');
  }
});
