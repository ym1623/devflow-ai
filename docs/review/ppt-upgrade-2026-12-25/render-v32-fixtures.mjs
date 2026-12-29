/**
 * PPT v3.2 evidence renderer (2026-12-29, T-68).
 *
 * Renders:
 *  - 48 core regression items: 5 templates (steps-4 / steps-5 / compare /
 *    metrics / quote / matrix) x 4 canvases (9:16 1080p, 9:16 720p, 16:9 1080p,
 *    1:1 1080p) x 2 styles (business/sketch), same fixtures as render-v31;
 *  - 12 v3.2 boundary items: 9:16 4/5-step extreme long details (independent
 *    Phase B P2-1 fixture) at 1080p/720p + 5-step 16:9/1:1 extreme ~33-40 char
 *    details, both styles.
 *
 * Outputs PNG + timeline + contact sheets + render-summary.json + v31 compare
 * under docs/review/ppt-upgrade-2026-12-25/v32/. The v3/v3.1 evidence dirs are
 * left untouched. Exits non-zero when any geometry/content assertion fails.
 *
 * Usage: node docs/review/ppt-upgrade-2026-12-25/render-v32-fixtures.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  PPT_STORYBOARD_VERSION,
  PPT_TEMPLATES,
  PPT_TOKENS,
  extractSteps,
  planPptStoryboard,
} from '../../../backend/src/ppt-storyboard.ts';
import { measureTextWidth, safeArea, validateTimeline } from '../../../backend/src/motion-spec.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const V31_DIR = path.join(HERE, 'v31');
const OUT = path.join(HERE, 'v32');
const TEMP = path.join(os.tmpdir(), 'ppt-eval', 'v32-render');
const TIMELINE_DIR = path.join(OUT, 'timelines');
const SHEET_DIR = path.join(OUT, 'contact-sheets');
fs.mkdirSync(TIMELINE_DIR, { recursive: true });
fs.mkdirSync(SHEET_DIR, { recursive: true });
fs.mkdirSync(TEMP, { recursive: true });

const PY_CANDIDATES = [
  process.env.DEVFLOW_REVIEW_PYTHON,
  path.join(ROOT, '.tools', 'pyenv', 'Scripts', 'python.exe'),
  'D:/workspace/git/ai/orca/devflow-ai/.tools/pyenv/Scripts/python.exe',
  'python',
].filter(Boolean);
const PY = PY_CANDIDATES.find((candidate) => {
  if (candidate !== 'python' && !fs.existsSync(candidate)) return false;
  const probe = spawnSync(candidate, ['-c', 'import PIL; print(PIL.__version__)'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  return probe.status === 0;
});
if (!PY) {
  console.error(JSON.stringify({ error: 'python_with_pillow_not_found', candidates: PY_CANDIDATES }));
  process.exit(2);
}
const ENGINE = path.join(ROOT, 'backend', 'engines', 'motion-engine.py');
const FONT = 'C:/Windows/Fonts/msyhbd.ttc';
if (!fs.existsSync(FONT)) {
  console.error(JSON.stringify({ error: 'font_not_found', font: FONT }));
  process.exit(2);
}
const now = () => new Date().toISOString();
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const compact = (value) => String(value || '').replace(/\s+/g, '');
const visibleChars = (value) => [...compact(value)].length;
const BAD_START = /^[，。！？、；：,.!?;:…）」』】》”’]/;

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
// Independent Phase B P2-1 stress fixture (4 steps, details ~28-32 chars).
const long4 = {
  id: 'shot_long_detail_4', purpose: '方法',
  text: '第一步，锁定人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题。第二步，拆解脚本。用开头钩子、三个要点、一个真实案例和结尾行动组成完整结构。第三步，复盘迭代。发布后看前五秒留存、完播率和评论，把好结构整理成模板复用。第四步，检查发布。发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。',
  visual: '', seconds: 10,
};
const long5 = { ...long4, id: 'shot_long_detail_5', text: `${long4.text}第五步，每周检查结果持续迭代。` };
// 33-42 char per-detail stress fixture (4/5 steps) for 9:16 1080p/720p.
const long40Base = '第一步，锁定核心人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题并排出优先顺序。第二步，拆解口播脚本。用开头钩子、三个要点、一个真实案例和结尾行动组织完整结构，并严格控制总时长在六十秒内。第三步，复盘关键数据。发布后重点看前五秒留存、完播率和评论互动，把表现好的结构整理成模板并持续迭代。第四步，检查字幕发布。发布前逐句核对字幕断行、错别字和标点符号，确认竖屏成片没有遮挡和错位后再发布。';
const long40 = { id: 'shot_long40_4', purpose: '方法', text: long40Base, visual: '', seconds: 10 };
const long405 = { ...long40, id: 'shot_long40_5', text: `${long40Base}第五步，每周检查结果持续迭代。` };
// Extreme 5-step fixture: every detail is 29-35 chars (extractSteps caps at 48).
const extreme5 = {
  id: 'shot_extreme_5', purpose: '方法',
  text: '第一步，锁定核心人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题并排序。第二步，拆解口播脚本。用开头钩子、三个要点、一个真实案例和结尾行动组织完整结构并控制时长。第三步，复盘关键数据。发布后看前五秒留存、完播率和评论，把表现好的结构整理成模板复用。第四步，检查字幕发布。发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。第五步，每周检查结果持续迭代。',
  visual: '', seconds: 10,
};

const coreTemplates = [
  { templateKey: 'steps-4', shot: steps4, expectedTemplate: 'ppt-steps' },
  { templateKey: 'steps-5', shot: steps5, expectedTemplate: 'ppt-steps' },
  { templateKey: 'compare-4', shot: compare4, expectedTemplate: 'ppt-compare-cards' },
  { templateKey: 'metrics-4', shot: metrics4, expectedTemplate: 'ppt-metrics' },
  { templateKey: 'quote', shot: quoteShot, expectedTemplate: 'ppt-quote' },
  { templateKey: 'matrix-4', shot: matrixShot, expectedTemplate: 'ppt-matrix' },
];
const canvases = [
  { ratio: '9:16', resolution: '1080p', ratioKey: '9x16' },
  { ratio: '9:16', resolution: '720p', ratioKey: '9x16' },
  { ratio: '16:9', resolution: '1080p', ratioKey: '16x9' },
  { ratio: '1:1', resolution: '1080p', ratioKey: '1x1' },
];
const styles = ['business', 'sketch'];

const coreScenarios = [];
for (const style of styles) {
  for (const canvas of canvases) {
    for (const tpl of coreTemplates) {
      coreScenarios.push({
        key: `${tpl.templateKey}-${canvas.ratioKey}-${canvas.resolution}-${style}`,
        group: `${style}-${canvas.ratioKey}-${canvas.resolution}`,
        source: 'v31-core',
        shot: tpl.shot,
        expectedTemplate: tpl.expectedTemplate,
        style,
        ratio: canvas.ratio,
        resolution: canvas.resolution,
        ratioKey: canvas.ratioKey,
        boundary: null,
      });
    }
  }
}
const boundaryScenarios = [];
for (const style of styles) {
  for (const [label, shot] of [['long4', long4], ['long5', long5], ['long40', long40], ['long405', long405]]) {
    for (const resolution of ['1080p', '720p']) {
      boundaryScenarios.push({
        key: `${label}-9x16-${resolution}-${style}`,
        group: `boundary-long-${resolution}`,
        source: 'v32-boundary',
        shot,
        expectedTemplate: 'ppt-steps',
        style,
        ratio: '9:16',
        resolution,
        ratioKey: '9x16',
        boundary: { kind: 'long-9x16', label, expectComplete: true, minLines: 2, maxLines: 3 },
      });
    }
  }
  for (const [ratio, ratioKey] of [['16:9', '16x9'], ['1:1', '1x1']]) {
    boundaryScenarios.push({
      key: `extreme5-${ratioKey}-1080p-${style}`,
      group: `boundary-extreme-${ratioKey}`,
      source: 'v32-boundary',
      shot: extreme5,
      expectedTemplate: 'ppt-steps',
      style,
      ratio,
      resolution: '1080p',
      ratioKey,
      boundary: { kind: 'extreme5-wide', label: 'extreme5', expectComplete: true, minLines: 2, maxLines: 3 },
    });
  }
}

function projectFor(shot, ratio, projectId) {
  return {
    id: projectId, title: '别再用灵感做内容了', ratio, subtitleStyle: 'impact',
    script: { title: '别再用灵感做内容了', tone: '干货', persona: '主理人', hook: '', shots: [shot] },
    media: {}, renderOverrides: {},
  };
}

function renderPreview(timeline, outPng, time) {
  const timelineFile = path.join(TEMP, `${path.basename(outPng)}.timeline.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  const args = [ENGINE, '--timeline', timelineFile, '--preview', outPng, '--width', String(timeline.width), '--height', String(timeline.height), '--fps', String(timeline.fps || 25), '--font-file', FONT];
  if (time !== undefined) args.push('--time', String(time));
  const t0 = Date.now();
  const res = spawnSync(PY, args, { cwd: ROOT, encoding: 'utf8', timeout: 60000, windowsHide: true });
  return { status: res.status, ms: Date.now() - t0, stderr: (res.stderr || '').slice(-300) };
}

function auditScenario(tl, scenario, extractedSteps) {
  const { ratio, resolution } = scenario;
  const area = safeArea(ratio, resolution);
  const issues = [];
  const fail = (code, message) => issues.push({ code, message });
  const validation = validateTimeline(tl);
  if (!validation.ok) fail('timeline-invalid', (validation.issues || []).join('; '));
  const elements = tl.elements;
  const cards = elements.filter((e) => e.kind === 'shape' && /^card-\d+$/.test(e.id))
    .map((e) => ({ id: e.id, x: e.x, y: e.y, w: e.w, h: e.h }));
  for (const el of elements) {
    if (el.safe === false) continue;
    if (el.x < area.margin - 1 || el.y < area.margin - 1 || el.x + el.w > tl.width - area.margin + 1 || el.y + el.h > area.subtitle.y + 1) {
      fail('element-bounds', `${el.id} outside safe canvas/subtitle: x=${el.x} y=${el.y} w=${el.w} h=${el.h}`);
    }
  }
  for (let i = 0; i < cards.length; i += 1) {
    for (let j = i + 1; j < cards.length; j += 1) {
      const a = cards[i];
      const b = cards[j];
      const separated = a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;
      if (!separated) fail('card-overlap', `${a.id} overlaps ${b.id}`);
    }
  }
  const footerEl = elements.find((e) => e.id === 'footer');
  const footer = footerEl ? { y: footerEl.y, h: footerEl.h, text: footerEl.text } : null;
  if (footerEl && cards.length) {
    const lastBottom = Math.max(...cards.map((c) => c.y + c.h));
    if (footerEl.y < lastBottom) fail('footer-overlap', `footer y=${footerEl.y} above last card bottom ${lastBottom}`);
    if (footerEl.y + footerEl.h > area.subtitle.y) fail('footer-subtitle', `footer bottom ${footerEl.y + footerEl.h} > subtitle ${area.subtitle.y}`);
  }
  const expectedByIndex = new Map();
  if (extractedSteps) {
    extractedSteps.forEach((step, index) => {
      if (!step.detailHidden) expectedByIndex.set(index + 1, step.detail);
    });
  }
  const stepDetails = elements.filter((e) => /^step-detail-\d+$/.test(e.id)).map((e) => {
    const index = Number(e.id.replace('step-detail-', ''));
    const card = cards.find((c) => e.x >= c.x - 1 && e.x + e.w <= c.x + c.w + 1 && e.y >= c.y - 1 && e.y + e.h <= c.y + c.h + 1) || null;
    const lines = Array.isArray(e.textLines) ? e.textLines : [];
    const lineWidths = lines.map((line) => Math.round(measureTextWidth(line, e.style?.fontSize || 0)));
    const expectedText = expectedByIndex.get(index);
    const joined = compact(lines.join(''));
    const complete = expectedText !== undefined ? joined === compact(expectedText) : true;
    const truncated = lines.some((line) => line.endsWith('…'));
    const overflow = !card
      || lines.some((line, i) => lineWidths[i] > e.w - PPT_TOKENS.spacing.wrapGuard + 1)
      || e.x < card.x - 1 || e.x + e.w > card.x + card.w + 1
      || e.y < card.y - 1 || e.y + e.h > card.y + card.h + 1;
    const orphan = lines.length > 1 && visibleChars(lines[lines.length - 1]) <= 1;
    const badLineStart = lines.some((line) => BAD_START.test(line));
    const lineCount = lines.length;
    if (overflow) fail('detail-overflow', `${e.id} overflow: w=${e.w} widths=${lineWidths.join(',')} card=${card ? card.id : 'none'}`);
    if (orphan) fail('detail-orphan', `${e.id} orphan last line: ${JSON.stringify(lines)}`);
    if (badLineStart) fail('detail-bad-start', `${e.id} line starts with punctuation: ${JSON.stringify(lines)}`);
    if (scenario.boundary) {
      if (lineCount < (scenario.boundary.minLines || 2)) fail('detail-single-line', `${e.id} fell back to ${lineCount} line(s): ${JSON.stringify(lines)}`);
      if (lineCount > (scenario.boundary.maxLines || 3)) fail('detail-too-many-lines', `${e.id} has ${lineCount} lines`);
      if (scenario.boundary.expectComplete && !complete) fail('detail-not-complete', `${e.id} truncated: ${JSON.stringify(lines)}`);
    } else if (scenario.boundary === null && /^steps-/.test(e.id) === false) {
      // placeholder; non-steps scenarios have no step details
    }
    return {
      id: e.id,
      index,
      cardId: card ? card.id : null,
      card: card ? { x: card.x, y: card.y, w: card.w, h: card.h } : null,
      x: e.x,
      y: e.y,
      w: e.w,
      h: e.h,
      lines,
      text: e.text || '',
      expectedText: expectedText ?? null,
      fontSize: e.style?.fontSize ?? null,
      lineHeight: e.style?.lineHeight ?? null,
      lineWidths,
      lineCount,
      truncated,
      complete,
      overflow,
      orphan,
      badLineStart,
    };
  });
  // Core step fixtures must stay complete (v3.2 closes the old truncation edges).
  if (!scenario.boundary && scenario.expectedTemplate === 'ppt-steps') {
    for (const detail of stepDetails) {
      if (detail.truncated || !detail.complete || detail.orphan || detail.badLineStart || detail.overflow) {
        fail('core-step-regression', `${detail.id} regressed: ${JSON.stringify({ lines: detail.lines, complete: detail.complete, truncated: detail.truncated })}`);
      }
      if (scenario.ratio === '16:9' || scenario.ratio === '1:1') {
        if (detail.lineCount < 2 || detail.lineCount > 3) fail('five-step-lines', `${detail.id} 5-step wide expected 2-3 lines, got ${detail.lineCount}`);
      } else if (detail.lineCount > 2) {
        fail('nine-s16-lines', `${detail.id} 9:16 old fixture expected <=2 lines, got ${detail.lineCount}`);
      }
    }
    if (scenario.shot.id === 'shot_steps_5') {
      if (stepDetails.some((d) => d.index === 5)) fail('five-step-dedupe', 'step-detail-5 should be hidden when title=detail');
      const title5 = elements.find((e) => e.id === 'step-title-5');
      if (!title5) fail('five-step-title', 'step-title-5 missing');
      if (scenario.ratio === '16:9' || scenario.ratio === '1:1') {
        if (!title5 || title5.textLines?.some((line) => line.endsWith('…')) || compact(title5.textLines?.join('') || '') !== compact('每周检查结果持续迭代')) {
          fail('five-step-title-complete', `step-title-5 incomplete: ${JSON.stringify(title5?.textLines)}`);
        }
      }
    }
  }
  const duplicateTexts = [];
  for (const el of elements) {
    if (el.kind !== 'text' || !el.text) continue;
    if (/^(title|eyebrow|step-title|card-title|matrix-title|metric-label)/.test(el.id)) continue;
    const twin = elements.find((other) => other.id !== el.id && other.kind === 'text' && other.text === el.text && /^(title|step-title)$/.test(other.id));
    if (twin) duplicateTexts.push({ id: el.id, twin: twin.id, text: el.text });
  }
  if (duplicateTexts.length) fail('duplicate-text', JSON.stringify(duplicateTexts));
  const textOrder = (ids) => ids.map((id) => { const e = elements.find((item) => item.id === id); return e ? { id, y: e.y, text: e.text || '' } : null; }).filter(Boolean);
  const quoteOrder = scenario.expectedTemplate === 'ppt-quote' ? textOrder(['quote-text', 'quote-support', 'quote-attribution']) : null;
  if (quoteOrder) {
    if (quoteOrder.length !== 3) fail('quote-elements', 'quote order elements missing');
    if (!(quoteOrder[0].y < quoteOrder[1].y && quoteOrder[1].y < quoteOrder[2].y)) fail('quote-order', JSON.stringify(quoteOrder));
    if (footerEl) fail('quote-footer-dedupe', 'quote footer should be deduped');
  }
  return { issues, cards, footer, stepDetails, duplicateTexts, quoteOrder, validation };
}

const startedAt = Date.now();
const summary = [];
const rendered = [];
const allRenderMs = [];
let failed = 0;
const allIssues = [];
const scenarios = [...coreScenarios, ...boundaryScenarios];

for (const scenario of scenarios) {
  const { key, style, ratio, resolution, shot } = scenario;
  // Core scenarios reuse the v31 fixture project id so unchanged timelines
  // stay byte-identical for the v31 compare; boundary scenarios use a v32 id.
  const projectId = scenario.source === 'v31-core' ? 'prj_ppt_v31' : 'prj_ppt_v32';
  const plan = planPptStoryboard(projectFor(shot, ratio, projectId), shot, { shotId: shot.id, start: 0, end: 12 }, {
    style, motionLevel: 'rich', seed: 42, resolution,
  });
  if (!plan) {
    failed += 1;
    const item = { ...scenario, planned: false, templateVersion: PPT_STORYBOARD_VERSION };
    delete item.shot;
    summary.push(item);
    allIssues.push({ key, code: 'plan-null', message: 'planPptStoryboard returned null' });
    continue;
  }
  const tl = plan.timeline;
  const time = Math.min(tl.window.duration - 0.15, Math.max(0.5, tl.window.duration * 0.86));
  const tempPng = path.join(TEMP, `${key}.png`);
  fs.rmSync(tempPng, { force: true });
  const r = renderPreview(tl, tempPng, time);
  allRenderMs.push(r.ms);
  if (r.status !== 0 || !fs.existsSync(tempPng)) {
    failed += 1;
    const item = { ...scenario, planned: true, template: plan.template, render: r, pngBytes: 0, failed: true };
    delete item.shot;
    summary.push(item);
    allIssues.push({ key, code: 'render-failed', message: r.stderr || `exit ${r.status}` });
    continue;
  }
  const dest = path.join(OUT, `${key}.png`);
  fs.copyFileSync(tempPng, dest);
  const timelinePath = path.join(TIMELINE_DIR, `${key}.json`);
  fs.writeFileSync(timelinePath, JSON.stringify(tl, null, 1), 'utf8');
  const extracted = ['shot_steps_4', 'shot_steps_5', 'shot_long_detail_4', 'shot_long_detail_5', 'shot_long40_4', 'shot_long40_5', 'shot_extreme_5'].includes(shot.id)
    ? extractSteps(shot.text)
    : null;
  const audit = auditScenario(tl, scenario, extracted);
  if (audit.issues.length) {
    failed += 1;
    allIssues.push(...audit.issues.map((issue) => ({ key, ...issue })));
  }
  const elements = tl.elements;
  const fonts = elements.filter((e) => e.style?.fontSize).map((e) => e.style.fontSize);
  const stepTitles = elements.filter((e) => /^step-title-\d+$/.test(e.id))
    .map((e) => ({ id: e.id, text: e.text || '', lines: e.textLines || [], fontSize: e.style?.fontSize ?? null, truncated: (e.textLines || []).some((line) => line.endsWith('…')) }));
  const item = {
    key,
    group: scenario.group,
    source: scenario.source,
    boundary: scenario.boundary,
    planned: true,
    template: plan.template,
    expectedTemplate: scenario.expectedTemplate,
    templateMatches: plan.template === scenario.expectedTemplate,
    style,
    ratio,
    resolution,
    width: tl.width,
    height: tl.height,
    elementCount: elements.length,
    time: Math.round(time * 1000) / 1000,
    fonts: { min: Math.min(...fonts), max: Math.max(...fonts), distinct: [...new Set(fonts)].sort((a, b) => a - b) },
    cards: audit.cards,
    stepTitles,
    stepDetails: audit.stepDetails,
    duplicateTexts: audit.duplicateTexts,
    quoteOrder: audit.quoteOrder,
    footer: audit.footer,
    valid: audit.validation.ok,
    issues: audit.validation.issues || [],
    auditIssues: audit.issues,
    entranceEnd: elements.length ? Math.round(Math.max(...elements.map((e) => e.at + e.duration)) * 1000) / 1000 : 0,
    minHold: elements.length ? Math.min(...elements.map((e) => e.hold)) : null,
    render: r,
    png: `v32/${key}.png`,
    pngBytes: fs.statSync(dest).size,
    pngSha256: sha256(dest),
    timeline: `v32/timelines/${key}.json`,
    timelineSha256: sha256(timelinePath),
  };
  if (!item.templateMatches) {
    failed += 1;
    allIssues.push({ key, code: 'template-mismatch', message: `${plan.template} != ${scenario.expectedTemplate}` });
  }
  summary.push(item);
  rendered.push({ key, group: scenario.group, style, ratio, resolution, label: key, tempPng, dest, source: scenario.source });
}

// v3.2 vs v3.1 byte-level comparison for the 48 core scenarios.
const coreKeys = coreScenarios.map((s) => s.key);
const v31PngChanged = [];
const v31TimelineChanged = [];
const v31TimelineMissing = [];
const v31CompareItems = [];
for (const key of coreKeys) {
  const current = summary.find((item) => item.key === key);
  const oldPng = path.join(V31_DIR, `${key}.png`);
  const oldTl = path.join(V31_DIR, 'timelines', `${key}.json`);
  if (!fs.existsSync(oldPng) || !fs.existsSync(oldTl)) {
    v31TimelineMissing.push(key);
    v31CompareItems.push({ key, oldPngExists: fs.existsSync(oldPng), oldTimelineExists: fs.existsSync(oldTl) });
    continue;
  }
  const pngSame = current?.pngSha256 === sha256(oldPng);
  const tlSame = current?.timelineSha256 === sha256(oldTl);
  if (!pngSame) v31PngChanged.push(key);
  if (!tlSame) v31TimelineChanged.push(key);
  v31CompareItems.push({
    key,
    pngIdentical: pngSame,
    timelineIdentical: tlSame,
    reason: tlSame ? null : (key.includes('steps-5-16x9') || key.includes('steps-5-1x1')
      ? 'v3.2 5-step wide detail layout: up to 3 balanced detail lines + adaptive detail font; 1:1 5-step title 2-line budget + compact 3x2 grid'
      : 'unexpected difference'),
  });
}
const expectedChanged = [
  'steps-5-16x9-1080p-business',
  'steps-5-16x9-1080p-sketch',
  'steps-5-1x1-1080p-business',
  'steps-5-1x1-1080p-sketch',
].sort();
const v31Compare = {
  coreCount: coreKeys.length,
  pngIdentical: coreKeys.length - v31PngChanged.length,
  pngChanged: v31PngChanged,
  timelineIdentical: coreKeys.length - v31TimelineChanged.length,
  timelineChanged: v31TimelineChanged,
  missing: v31TimelineMissing,
  expectedChanged,
  matchesExpectation: v31TimelineMissing.length === 0
    && JSON.stringify([...v31PngChanged].sort()) === JSON.stringify(expectedChanged)
    && JSON.stringify([...v31TimelineChanged].sort()) === JSON.stringify(expectedChanged),
  items: v31CompareItems,
};
if (!v31Compare.matchesExpectation) {
  failed += 1;
  allIssues.push({ key: 'v31-compare', code: 'unexpected-core-diff', message: JSON.stringify({ png: v31PngChanged, timeline: v31TimelineChanged, missing: v31TimelineMissing }) });
}

// Contact sheets (same Pillow helper as render-v31-fixtures.mjs).
const sheetPy = `import sys, json
from PIL import Image, ImageDraw
spec = json.load(open(sys.argv[1], 'r', encoding='utf-8'))
out = sys.argv[2]
cols = int(spec.get('cols', 3))
cell_w, cell_h = int(spec.get('cellW', 440)), int(spec.get('cellH', 470))
items = spec['items']
rows = max(1, (len(items) + cols - 1) // cols)
sheet = Image.new('RGB', (cols * cell_w, rows * cell_h), (10, 12, 16))
draw = ImageDraw.Draw(sheet)
for i, item in enumerate(items):
    im = Image.open(item['path']).convert('RGB')
    im.thumbnail((cell_w - 20, cell_h - 46))
    x = (i % cols) * cell_w + (cell_w - im.width) // 2
    y = (i // cols) * cell_h + 10
    sheet.paste(im, (x, y))
    draw.text(((i % cols) * cell_w + 10, (i // cols) * cell_h + cell_h - 28), item['label'][:56], fill=(210, 215, 225))
sheet.save(out, 'JPEG', quality=86)
print(json.dumps({'size': list(sheet.size), 'items': len(items)}))
`;
const sheetScript = path.join(TEMP, 'make-v32-sheet.py');
fs.writeFileSync(sheetScript, sheetPy, 'utf8');
const contactSheets = [];
const makeSheet = (name, items, cols = 3, cellW = 440, cellH = 470) => {
  if (!items.length) return;
  const specFile = path.join(TEMP, `${name}.sheet.json`);
  const outTemp = path.join(TEMP, `${name}.jpg`);
  fs.writeFileSync(specFile, JSON.stringify({ cols, cellW, cellH, items }), 'utf8');
  const res = spawnSync(PY, [sheetScript, specFile, outTemp], { cwd: ROOT, encoding: 'utf8', timeout: 90000, windowsHide: true });
  if (!fs.existsSync(outTemp)) {
    contactSheets.push({ name, error: (res.stderr || res.stdout || '').slice(-300) });
    failed += 1;
    allIssues.push({ key: `contact-sheet-${name}`, code: 'sheet-failed', message: (res.stderr || res.stdout || '').slice(-300) });
    return;
  }
  const dest = path.join(SHEET_DIR, `${name}.jpg`);
  fs.copyFileSync(outTemp, dest);
  contactSheets.push({
    name,
    path: `v32/contact-sheets/${name}.jpg`,
    items: items.length,
    bytes: fs.statSync(dest).size,
    pillow: (res.stdout || '').trim(),
  });
};
const groups = [...new Set(rendered.map((item) => item.group))];
for (const group of groups) {
  const items = rendered.filter((item) => item.group === group).map((item) => ({ path: item.tempPng, label: item.label }));
  makeSheet(group, items, items.length <= 2 ? 2 : items.length > 6 ? 4 : 3, 440, 470);
}
for (const style of styles) {
  const items = rendered.filter((item) => item.style === style && item.source === 'v31-core').map((item) => ({ path: item.tempPng, label: item.label }));
  makeSheet(`all-${style}`, items, 6, 320, 360);
}

const wallMs = Date.now() - startedAt;
const checks = {
  coreTimelineIdentical44: v31Compare.timelineIdentical === 44 && v31Compare.matchesExpectation,
  corePngIdentical44: v31Compare.pngIdentical === 44 && v31Compare.matchesExpectation,
  allRendered: failed === 0 && rendered.length === scenarios.length,
  allTimelineValid: summary.every((item) => item.planned && item.valid),
  noAuditIssues: allIssues.length === 0,
  longDetailsMultiLineComplete: summary.filter((s) => s.boundary?.kind === 'long-9x16').every((s) => s.stepDetails.length >= 4 && s.stepDetails.every((d) => d.lineCount >= 2 && d.lineCount <= 3 && d.complete && !d.truncated && !d.overflow && !d.orphan && !d.badLineStart)),
  fiveStepWideComplete: summary.filter((s) => ['steps-5-16x9', 'steps-5-1x1', 'extreme5-16x9', 'extreme5-1x1'].some((prefix) => s.key.startsWith(prefix))).every((s) => s.stepDetails.length === 4 && s.stepDetails.every((d) => d.lineCount >= 2 && d.lineCount <= 3 && d.complete && !d.truncated && !d.overflow && !d.orphan && !d.badLineStart) && s.stepTitles.some((t) => t.id === 'step-title-5' && t.lines.length >= 1 && !t.truncated)),
  quoteOrderAndFooterDedupe: summary.filter((s) => s.template === 'ppt-quote').every((s) => s.quoteOrder?.length === 3 && s.quoteOrder[0].y < s.quoteOrder[1].y && s.quoteOrder[1].y < s.quoteOrder[2].y && s.footer === null),
  fiveStepDedupe: summary.filter((s) => s.key.startsWith('steps-5-') || s.key.startsWith('long5-') || s.key.startsWith('long405-') || s.key.startsWith('extreme5-')).every((s) => !s.stepDetails.some((d) => d.index === 5) && s.stepTitles.some((t) => t.id === 'step-title-5')),
};
if (!Object.values(checks).every(Boolean)) {
  if (failed === 0) {
    failed += 1;
    allIssues.push({ key: 'checks', code: 'check-failed', message: JSON.stringify(checks) });
  }
}

const meta = {
  phase: 'v32',
  generatedAt: now(),
  repoRoot: ROOT,
  templateVersion: PPT_STORYBOARD_VERSION,
  templates: PPT_TEMPLATES,
  command: 'node docs/review/ppt-upgrade-2026-12-25/render-v32-fixtures.mjs',
  python: PY,
  font: FONT,
  canvases,
  styles,
  totals: {
    coreScenarios: coreScenarios.length,
    boundaryScenarios: boundaryScenarios.length,
    scenarios: scenarios.length,
    rendered: rendered.length,
    failed,
    wallMs,
    previewCalls: allRenderMs.length,
    previewMsTotal: allRenderMs.reduce((sum, ms) => sum + ms, 0),
    previewMsMin: allRenderMs.length ? Math.min(...allRenderMs) : null,
    previewMsMax: allRenderMs.length ? Math.max(...allRenderMs) : null,
    previewMsAvg: allRenderMs.length ? Math.round(allRenderMs.reduce((sum, ms) => sum + ms, 0) / allRenderMs.length) : null,
  },
  assertions: { passed: allIssues.length === 0 && Object.values(checks).every(Boolean), checks, issues: allIssues },
  v31Compare,
  contactSheets,
  scenarios: summary,
};
fs.writeFileSync(path.join(OUT, 'render-summary.json'), JSON.stringify(meta, null, 2), 'utf8');
fs.writeFileSync(path.join(OUT, 'v31-compare.json'), JSON.stringify({ generatedAt: meta.generatedAt, v31Compare }, null, 2), 'utf8');
console.log(JSON.stringify({
  phase: 'v32',
  rendered: rendered.length,
  failed,
  wallMs,
  previewMsTotal: meta.totals.previewMsTotal,
  previewMsAvg: meta.totals.previewMsAvg,
  contactSheets: contactSheets.map((sheet) => `${sheet.name}:${sheet.items}`),
  v31Compare: {
    pngIdentical: v31Compare.pngIdentical,
    timelineIdentical: v31Compare.timelineIdentical,
    pngChanged: v31Compare.pngChanged,
    timelineChanged: v31Compare.timelineChanged,
    matchesExpectation: v31Compare.matchesExpectation,
  },
  checks,
  issues: allIssues,
}, null, 2));
if (failed > 0 || allIssues.length > 0) process.exit(1);
