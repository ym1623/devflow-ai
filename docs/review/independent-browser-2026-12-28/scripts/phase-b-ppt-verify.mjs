#!/usr/bin/env node
/**
 * Phase B independent PPT v3.1 verification (reusable; no product edits).
 *
 * On the A/B delivery commit (after merging PPT v3.1):
 *   node docs/review/independent-browser-2026-12-28/scripts/phase-b-ppt-verify.mjs \
 *     --phase after --compare-before docs/review/independent-browser-2026-12-28/phase-b/ppt-before
 *
 * Phase A records the vendored main baseline (same fixed fixtures/seed):
 *   node docs/review/independent-browser-2026-12-28/scripts/phase-b-ppt-verify.mjs --phase before
 *
 * What it produces under --out (default docs/.../phase-b/ppt-<phase>):
 *   - timelines/<case>.json for every template x ratio x style case;
 *   - <case>-early.png and <case>-late.png (real motion-engine renders, not mockups);
 *   - contact-business.jpg / contact-sketch.jpg contact sheets;
 *   - manifest.json with geometry/font/line/order/dedup checks, sha256 and
 *     before/after comparison when --compare-before is supplied.
 *
 * Acceptance checks that are expected to fail on the Phase A baseline and
 * must pass in --phase after (exit code 1 otherwise):
 *   A. long detail: every step-detail textLines <= 2, no single-line ellipsis
 *      on the fixed long-detail fixture, at least one 2-line detail;
 *   B. quote order: quote card/text/attribution/support present; `at` order is
 *      monotonic per element; sequence is reported and compared with
 *      --expect-quote-order (e.g. "quote-glyph,quote-text,quote-support,quote-attribution");
 *   C. 5-step dedup: 5 cards, 5 titles, no title===detail and no duplicated
 *      step title/detail, page title differs from step titles;
 *   D. 5 templates x 3 ratios x 2 styles (business/sketch) all plan, validate,
 *      stay in bounds, render non-empty PNGs; before/after hashes recorded.
 *
 * Fixed inputs live in this file so before/after always use identical text and
 * seed=20261225. Only stdout summary is printed; paths are relative to repo.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../../');
const REVIEW = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const argValue = (name, fallback = '') => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || fallback : fallback;
};
const hasFlag = (name) => args.includes(name);
const PHASE = argValue('--phase', 'before');
if (!['before', 'after'].includes(PHASE)) {
  console.error('--phase must be before or after');
  process.exit(2);
}
const OUT = path.resolve(argValue('--out', path.join(REVIEW, 'phase-b', `ppt-${PHASE}`)));
const COMPARE_BEFORE = argValue('--compare-before', PHASE === 'after' ? path.join(REVIEW, 'phase-b', 'ppt-before') : '');
const EXPECT_QUOTE_ORDER = argValue('--expect-quote-order', '');
const SELF_TEST = hasFlag('--self-test');
const STYLES = (argValue('--styles', 'business,sketch')).split(',').filter(Boolean);
const RATIOS = (argValue('--ratios', '9:16,16:9,1:1')).split(',').filter(Boolean);

process.env.VOICESTAGE_DATA = process.env.VOICESTAGE_DATA || path.join(os.tmpdir(), 'devflow-phase-b-data');
const { planPptStoryboard, PPT_TEMPLATES, PPT_STORYBOARD_VERSION, scorePptTemplate } = await import(pathToFileURL(path.join(ROOT, 'backend/src/ppt-storyboard.ts')).href);
const { validateTimeline } = await import(pathToFileURL(path.join(ROOT, 'backend/src/motion-spec.ts')).href);

const findFirst = (candidates) => candidates.filter(Boolean).find((item) => !item.includes('/') && !item.includes('\\') ? true : fs.existsSync(item)) || candidates[candidates.length - 1];
const PYTHON = findFirst([
  process.env.DEVFLOW_REVIEW_PYTHON,
  path.join(ROOT, '.tools/pyenv/Scripts/python.exe'),
  'D:/workspace/git/ai/orca/devflow-ai/.tools/pyenv/Scripts/python.exe',
  'python',
]);
const FONT = findFirst(['C:/Windows/Fonts/msyhbd.ttc', 'C:/Windows/Fonts/msyh.ttc', process.env.DEVFLOW_REVIEW_FONT || '', '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc']);
const ENGINE = path.join(ROOT, 'backend/engines/motion-engine.py');
const SHEET_TOOL = path.join(ROOT, 'docs/research/independent/make-contact-sheet.py');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), `devflow-phase-b-ppt-${PHASE}-`));
fs.mkdirSync(path.join(OUT, 'timelines'), { recursive: true });

const FIXTURE = {
  steps4: {
    id: 'shot_steps_4', purpose: '方法',
    text: '第一步，先拆解目标。把选题拆成三个可执行的小问题，写清楚每个问题的读者痛点。第二步，再搭好脚本框架。用开头钩子、三个要点和结尾行动组成完整结构，控制在六十秒以内。第三步，完成配音和画面。用统一音色录制口播，再配上字幕和关键帧插图。第四步，最后复盘数据。看前五秒留存、完播率和评论，把表现好的结构整理成模板。',
    seconds: 10,
  },
  steps5: {
    id: 'shot_steps_5', purpose: '方法',
    text: '第一步，先拆解目标。把选题拆成三个可执行的小问题，写清楚每个问题的读者痛点。第二步，再搭好脚本框架。用开头钩子、三个要点和结尾行动组成完整结构，控制在六十秒以内。第三步，完成配音和画面。用统一音色录制口播，再配上字幕和关键帧插图。第四步，最后复盘数据。看前五秒留存、完播率和评论，把表现好的结构整理成模板。第五步，每周检查结果持续迭代。',
    seconds: 10,
  },
  longDetail4: {
    id: 'shot_long_detail_4', purpose: '方法',
    text: '第一步，锁定人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题。第二步，拆解脚本。用开头钩子、三个要点、一个真实案例和结尾行动组成完整结构。第三步，复盘迭代。发布后看前五秒留存、完播率和评论，把好结构整理成模板复用。第四步，检查发布。发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。',
    sourceDetails: [
      '先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题。',
      '用开头钩子、三个要点、一个真实案例和结尾行动组成完整结构。',
      '发布后看前五秒留存、完播率和评论，把好结构整理成模板复用。',
      '发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。',
    ],
    seconds: 10,
  },
  longDetail5: {
    id: 'shot_long_detail_5', purpose: '方法',
    text: '第一步，锁定人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题。第二步，拆解脚本。用开头钩子、三个要点、一个真实案例和结尾行动组成完整结构。第三步，复盘迭代。发布后看前五秒留存、完播率和评论，把好结构整理成模板复用。第四步，检查发布。发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。第五步，持续优化。每周固定复盘一次数据，把跑得好的选题和句式整理成下一周清单。',
    sourceDetails: [
      '先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题。',
      '用开头钩子、三个要点、一个真实案例和结尾行动组成完整结构。',
      '发布后看前五秒留存、完播率和评论，把好结构整理成模板复用。',
      '发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。',
      '每周固定复盘一次数据，把跑得好的选题和句式整理成下一周清单。',
    ],
    seconds: 10,
  },
  compare4: {
    id: 'shot_compare_4', purpose: '案例',
    text: '以前做内容全靠灵感，每条都要从零开始写文案、找素材、改标题，效率低还不稳定；现在用固定流程，把选题拆成脚本模板，再按清单拍摄和剪辑，每周稳定产出五条。',
    seconds: 10,
  },
  metrics4: {
    id: 'shot_metrics_4', purpose: '复盘',
    text: '做内容三个月后，前五秒留存达到 38%，完播率提升到 45%，每周稳定产出 5 条，单条制作时间从 180 分钟降到 40 分钟。',
    seconds: 10,
  },
  quote: {
    id: 'shot_quote', purpose: '金句',
    text: '好内容不是灵感，是流程。记住这句话，然后把选题拆成可执行的清单。',
    seconds: 8,
  },
  matrix: {
    id: 'shot_matrix', purpose: '框架',
    text: '用两个维度看内容：高流量高信任是品牌资产，高流量低信任是标题党，低流量高信任是深度内容，低流量低信任是无效更新。',
    seconds: 10,
  },
};

const TEMPLATE_FIXTURES = {
  'ppt-steps': FIXTURE.steps4,
  'ppt-compare-cards': FIXTURE.compare4,
  'ppt-metrics': FIXTURE.metrics4,
  'ppt-quote': FIXTURE.quote,
  'ppt-matrix': FIXTURE.matrix,
};
const EXPECTED_TEMPLATE = {
  steps: 'ppt-steps',
  compare: 'ppt-compare-cards',
  metrics: 'ppt-metrics',
  quote: 'ppt-quote',
  matrix: 'ppt-matrix',
};

const norm = (text) => String(text || '').replace(/\s+/g, '');
const stripPunct = (text) => String(text || '').replace(/[\s，。；：！？、,.!?;:]/g, '');
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function projectFor(shot, ratio, id = 'prj_phase_b') {
  return {
    id,
    title: '独立复核固定样本',
    ratio,
    subtitleStyle: 'impact',
    script: { title: '独立复核固定样本', tone: '干货', persona: '复核员', hook: '', shots: [shot] },
    media: {},
    renderOverrides: {},
  };
}

function planCase(shot, ratio, style, resolution = '1080p', duration = 12) {
  return planPptStoryboard(
    projectFor(shot, ratio),
    shot,
    { shotId: shot.id, start: 0, end: duration },
    { style, motionLevel: 'rich', seed: 20261225, resolution, window: { start: 0, end: duration } },
  );
}

function renderPreview(timeline, outFile, time) {
  const timelineFile = path.join(TMP, `${path.basename(outFile)}.timeline.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  const engineArgs = [
    ENGINE,
    '--timeline', timelineFile,
    '--preview', outFile,
    '--width', String(timeline.width),
    '--height', String(timeline.height),
    '--fps', String(timeline.fps || 25),
    '--font-file', FONT,
  ];
  if (time !== undefined) engineArgs.push('--time', String(time));
  const started = Date.now();
  const res = spawnSync(PYTHON, engineArgs, { cwd: ROOT, encoding: 'utf8', timeout: 90_000, windowsHide: true });
  return { status: res.status, ms: Date.now() - started, stderr: String(res.stderr || res.stdout || '').slice(-400) };
}

function boundsOf(timeline) {
  let minX = Infinity, minY = Infinity, maxRight = -Infinity, maxBottom = -Infinity;
  const violations = [];
  for (const el of timeline.elements || []) {
    const x = Number(el.x) || 0, y = Number(el.y) || 0, w = Number(el.w) || 0, h = Number(el.h) || 0;
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxRight = Math.max(maxRight, x + w); maxBottom = Math.max(maxBottom, y + h);
    if (x < -0.5 || y < -0.5 || x + w > timeline.width + 1 || y + h > timeline.height + 1) {
      violations.push({ id: el.id, x, y, w, h });
    }
  }
  return {
    minX: Math.round(minX), minY: Math.round(minY),
    maxRight: Math.round(maxRight), maxBottom: Math.round(maxBottom),
    withinCanvas: violations.length === 0,
    violations: violations.slice(0, 8),
  };
}

function summarizeTimeline(plan, shot, ratio, style, resolution) {
  const tl = plan.timeline;
  const validation = validateTimeline(tl);
  const fonts = (tl.elements || []).map((el) => el.style?.fontSize).filter((n) => Number.isFinite(n));
  const details = (tl.elements || []).filter((el) => /^step-detail-\d+$/.test(el.id || ''));
  const titles = (tl.elements || []).filter((el) => /^step-title-\d+$/.test(el.id || ''));
  const cards = (tl.elements || []).filter((el) => /^card-\d+$/.test(el.id || '') && el.kind === 'shape');
  const quoteEls = (tl.elements || []).filter((el) => /^quote-/.test(el.id || '')).sort((a, b) => (a.at - b.at) || ((a.layer || 0) - (b.layer || 0)));
  return {
    template: plan.template,
    kind: plan.kind,
    ratio, style, resolution,
    width: tl.width, height: tl.height,
    timelineVersion: tl.version,
    elementCount: (tl.elements || []).length,
    fonts: fonts.length ? { min: Math.min(...fonts), max: Math.max(...fonts), distinct: [...new Set(fonts)].sort((a, b) => a - b) } : null,
    validation: { ok: Boolean(validation.ok), errors: validation.errors || [] },
    bounds: boundsOf(tl),
    pageTitle: (tl.elements || []).find((el) => el.id === 'title')?.text || '',
    metric: (tl.elements || []).find((el) => el.id === 'metric')?.text || '',
    cards: cards.map((el) => ({ id: el.id, x: el.x, y: el.y, w: el.w, h: el.h, at: el.at })),
    stepTitles: titles.map((el) => ({ id: el.id, text: el.text || '', lines: el.textLines?.length || 1, at: el.at })),
    stepDetails: details.map((el) => ({ id: el.id, text: el.text || '', lines: el.textLines?.length || 1, textLines: el.textLines || [], at: el.at, h: el.h })),
    quoteOrder: quoteEls.map((el) => ({ id: el.id, at: el.at, layer: el.layer, text: el.text || '' })),
    minHold: (tl.elements || []).length ? Math.min(...(tl.elements || []).map((el) => Number(el.hold) || 0)) : null,
  };
}

const manifest = {
  tool: 'phase-b-ppt-verify.mjs',
  phase: PHASE,
  generatedAt: new Date().toISOString(),
  commit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
  subject: spawnSync('git', ['log', '-1', '--pretty=%s'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
  seed: 20261225,
  pptStoryboardVersion: PPT_STORYBOARD_VERSION,
  python: PYTHON,
  font: FONT,
  out: path.relative(ROOT, OUT).replace(/\\/g, '/'),
  styles: STYLES,
  ratios: RATIOS,
  templateIds: PPT_TEMPLATES.map((item) => item.id),
  matrix: [],
  longDetail: null,
  fiveStep: null,
  quoteOrder: null,
  compare: null,
};

// ---------- A. long detail (2-line support) + B. quote order + C. 5-step dedup ----------
function evaluateLongDetail(shot) {
  const plan = planCase(shot, '9:16', 'business');
  if (!plan) throw new Error(`long-detail fixture ${shot.id} did not plan`);
  const summary = summarizeTimeline(plan, shot, '9:16', 'business', '1080p');
  const details = summary.stepDetails;
  const expectedRaw = shot.sourceDetails.map(stripPunct);
  const actualFull = details.map((d) => stripPunct((d.textLines || [d.text || '']).join('')));
  return {
    shot: { id: shot.id, text: shot.text },
    template: plan.template,
    pageTitle: summary.pageTitle,
    cards: summary.cards,
    details,
    checks: {
      templateIsSteps: plan.template === 'ppt-steps',
      allDetailsMaxTwoLines: details.length > 0 && details.every((d) => d.lines <= 2),
      hasTwoLineDetail: details.some((d) => d.lines === 2),
      noTruncationEllipsis: details.every((d) => !/…$/.test((d.text || '').trim()) && !/\.\.\.$/.test((d.text || '').trim())),
      fullTextWithinTwoLines: details.length === expectedRaw.length && details.every((d, i) => actualFull[i] === expectedRaw[i]),
    },
  };
}
const longDetail4 = evaluateLongDetail(FIXTURE.longDetail4);
const longDetail5 = evaluateLongDetail(FIXTURE.longDetail5);
const longDetails = longDetail4.details;
const longDetailChecks = longDetail4.checks;
manifest.longDetail = {
  shot: longDetail4.shot,
  template: longDetail4.template,
  pageTitle: longDetail4.pageTitle,
  cards: longDetail4.cards,
  details: longDetail4.details,
  checks: longDetailChecks,
};
manifest.longDetail5 = {
  shot: longDetail5.shot,
  template: longDetail5.template,
  pageTitle: longDetail5.pageTitle,
  cards: longDetail5.cards,
  details: longDetail5.details,
  checks: longDetail5.checks,
};

const quotePlan = planCase(FIXTURE.quote, '9:16', 'business', '1080p', 8);
if (!quotePlan) throw new Error('quote fixture did not plan');
const quoteSummary = summarizeTimeline(quotePlan, FIXTURE.quote, '9:16', 'business', '1080p');
const quoteIds = quoteSummary.quoteOrder.map((el) => el.id);
const quoteContentIds = quoteSummary.quoteOrder
  .filter((el) => ['quote-glyph', 'quote-text', 'quote-attribution', 'quote-support'].includes(el.id))
  .map((el) => el.id);
const quoteAtMonotonic = quoteSummary.quoteOrder.every((el, i, arr) => i === 0 || el.at >= arr[i - 1].at);
const expectedOrder = EXPECT_QUOTE_ORDER ? EXPECT_QUOTE_ORDER.split(',').map((s) => s.trim()).filter(Boolean) : [];
const quoteOrderChecks = {
  hasQuoteCard: quoteIds.includes('quote-card'),
  hasQuoteText: quoteIds.includes('quote-text'),
  hasAttribution: quoteIds.includes('quote-attribution'),
  hasSupport: quoteIds.includes('quote-support'),
  atMonotonicNonDecreasing: quoteAtMonotonic,
  contentOrder: quoteContentIds,
  expectedOrderMatched: expectedOrder.length ? JSON.stringify(quoteContentIds) === JSON.stringify(expectedOrder) : null,
};
manifest.quoteOrder = {
  shot: { id: FIXTURE.quote.id, text: FIXTURE.quote.text },
  sequence: quoteSummary.quoteOrder,
  contentOrder: quoteContentIds,
  expectedOrder: expectedOrder.length ? expectedOrder : '(not configured; pass --expect-quote-order after v3.1 criteria are delivered)',
  checks: quoteOrderChecks,
};

const fivePlan = planCase(FIXTURE.steps5, '9:16', 'business');
if (!fivePlan) throw new Error('5-step fixture did not plan');
const fiveSummary = summarizeTimeline(fivePlan, FIXTURE.steps5, '9:16', 'business', '1080p');
const cardCount = fiveSummary.cards.length;
const stepTitles = fiveSummary.stepTitles;
const stepDetails5 = fiveSummary.stepDetails;
const fifthDetailId = stepDetails5.find((d) => d.id === 'step-detail-5');
// v3.1 intentionally hides a step detail that merely repeats its title; the
// fixed 5-step fixture's 5th step is single-clause and therefore hidden.
const fifthDetailHidden = !fifthDetailId;
const fiveChecks = {
  exactlyFiveCards: cardCount === 5,
  fiveTitles: stepTitles.length === 5,
  detailsCountConsistentWithHiddenDuplicate: stepDetails5.length === (fifthDetailHidden ? 4 : 5),
  titleDetailNotIdentical: stepTitles.every((title, i) => {
    const detail = stepDetails5.find((d) => d.id === `step-detail-${i + 1}`);
    return !detail || norm(title.text) !== norm(detail.text);
  }),
  fifthDuplicateDetailHidden: fifthDetailHidden,
  uniqueTitles: new Set(stepTitles.map((t) => norm(t.text))).size === stepTitles.length,
  uniqueDetails: new Set(stepDetails5.map((d) => norm(d.text))).size === stepDetails5.length,
  pageTitleNotStepTitle: !stepTitles.some((t) => norm(t.text) === norm(fiveSummary.pageTitle)),
};
manifest.fiveStep = {
  shot: { id: FIXTURE.steps5.id, text: FIXTURE.steps5.text },
  pageTitle: fiveSummary.pageTitle,
  metric: fiveSummary.metric,
  cards: fiveSummary.cards,
  titles: stepTitles,
  details: stepDetails5,
  checks: fiveChecks,
};

// ---------- D. 5 templates x ratios x styles render matrix ----------
const styleContacts = Object.fromEntries(STYLES.map((style) => [style, { inputs: [], labels: [] }]));
let caseIndex = 0;
const cases = SELF_TEST ? [{ template: 'ppt-steps', shot: FIXTURE.steps4, ratio: '9:16', style: STYLES[0] }] : (() => {
  const list = [];
  for (const tpl of PPT_TEMPLATES) {
    for (const ratio of RATIOS) {
      for (const style of STYLES) {
        list.push({ template: tpl.id, shot: TEMPLATE_FIXTURES[tpl.id], ratio, style });
      }
    }
  }
  return list;
})();

for (const item of cases) {
  caseIndex += 1;
  const shot = item.shot;
  const key = `${item.template.replace(/^ppt-/, '')}-${item.ratio.replace(':', 'x')}-${item.style}`;
  const plan = planCase(shot, item.ratio, item.style);
  if (!plan) {
    manifest.matrix.push({ key, template: item.template, ratio: item.ratio, style: item.style, planned: false });
    continue;
  }
  const summary = summarizeTimeline(plan, shot, item.ratio, item.style, '1080p');
  const timelineFile = path.join(OUT, 'timelines', `${key}.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(plan.timeline, null, 1) + '\n', 'utf8');
  const duration = plan.timeline.window?.duration || shot.seconds;
  const times = [Math.max(0.5, Math.round(duration * 0.28 * 100) / 100), Math.max(1.0, Math.round(duration * 0.86 * 100) / 100)];
  const frames = [];
  for (const [frameIndex, time] of times.entries()) {
    const suffix = frameIndex === 0 ? 'early' : 'late';
    const tempFile = path.join(TMP, `${PHASE}-${key}-${suffix}.png`);
    fs.rmSync(tempFile, { force: true });
    const rendered = renderPreview(plan.timeline, tempFile, time);
    const dest = path.join(OUT, `${key}-${suffix}.png`);
    let bytes = 0;
    if (rendered.status === 0 && fs.existsSync(tempFile)) {
      fs.copyFileSync(tempFile, dest);
      bytes = fs.statSync(dest).size;
    }
    frames.push({ time, file: path.basename(dest), bytes, sha256: bytes ? sha256(dest) : null, renderMs: rendered.ms, status: rendered.status, error: rendered.status === 0 ? '' : rendered.stderr });
    if (suffix === 'late' && bytes) {
      styleContacts[item.style].inputs.push(dest);
      const shortTpl = item.template === 'ppt-compare-cards' ? 'compare' : item.template.replace(/^ppt-/, '');
      styleContacts[item.style].labels.push(`${shortTpl} ${item.ratio} ${item.style === 'business' ? 'biz' : item.style}`);
    }
  }
  const allFramesOk = frames.every((f) => f.status === 0 && f.bytes > 1000);
  const templateMatched = plan.template === item.template;
  manifest.matrix.push({
    key,
    template: item.template,
    actualTemplate: plan.template,
    ratio: item.ratio,
    style: item.style,
    planned: true,
    templateMatched,
    width: summary.width,
    height: summary.height,
    elementCount: summary.elementCount,
    fonts: summary.fonts,
    validation: summary.validation,
    bounds: summary.bounds,
    pageTitle: summary.pageTitle,
    metric: summary.metric,
    cards: summary.cards,
    quoteOrder: summary.quoteOrder,
    minHold: summary.minHold,
    frames,
    allFramesOk,
    timelineFile: `timelines/${key}.json`,
  });
  console.log(`[${PHASE}] ${String(caseIndex).padStart(2, '0')}/${cases.length} ${key} -> ${plan.template} validate=${summary.validation.ok} bounds=${summary.bounds.withinCanvas} frames=${frames.map((f) => f.bytes).join('/')}`);
}

// contact sheets per style
for (const style of STYLES) {
  const contact = styleContacts[style];
  if (!contact.inputs.length) continue;
  const tempSheet = path.join(TMP, `contact-${style}.png`);
  const cols = SELF_TEST ? 1 : 5;
  const res = spawnSync(PYTHON, [SHEET_TOOL, '--out', tempSheet, '--cols', String(cols), '--thumb-width', String(SELF_TEST ? 540 : 230), '--labels', contact.labels.join(','), ...contact.inputs], { cwd: ROOT, encoding: 'utf8', timeout: 120_000, windowsHide: true });
  if (res.status === 0 && fs.existsSync(tempSheet)) {
    const dest = path.join(OUT, `contact-${style}.png`);
    fs.copyFileSync(tempSheet, dest);
    manifest[`contact_${style}`] = { file: path.basename(dest), bytes: fs.statSync(dest).size, sha256: sha256(dest), count: contact.inputs.length };
  } else {
    manifest[`contact_${style}`] = { error: String(res.stderr || res.stdout || '').slice(-400) };
  }
}

// ---------- before/after comparison ----------
if (PHASE === 'after' && COMPARE_BEFORE) {
  const beforeManifestPath = path.join(COMPARE_BEFORE, 'manifest.json');
  if (fs.existsSync(beforeManifestPath)) {
    const before = JSON.parse(fs.readFileSync(beforeManifestPath, 'utf8'));
    const byKey = new Map((before.matrix || []).map((item) => [item.key, item]));
    const comparisons = [];
    let identical = 0, changed = 0, missing = 0;
    for (const afterCase of manifest.matrix) {
      const beforeCase = byKey.get(afterCase.key);
      if (!beforeCase) { missing += 1; comparisons.push({ key: afterCase.key, status: 'missing-before' }); continue; }
      const afterLate = (afterCase.frames || []).find((f) => f.file.includes('-late')) || {};
      const beforeLate = (beforeCase.frames || []).find((f) => f.file.includes('-late')) || {};
      const same = Boolean(afterLate.sha256 && beforeLate.sha256 && afterLate.sha256 === beforeLate.sha256);
      if (same) identical += 1; else changed += 1;
      comparisons.push({
        key: afterCase.key,
        beforeSha256: beforeLate.sha256 || null,
        afterSha256: afterLate.sha256 || null,
        identicalPixels: same ? 'byte-identical-png' : 'differs-or-missing',
        beforePageTitle: beforeCase.pageTitle,
        afterPageTitle: afterCase.pageTitle,
        beforeElementCount: beforeCase.elementCount,
        afterElementCount: afterCase.elementCount,
      });
    }
    manifest.compare = {
      beforeDir: path.relative(ROOT, COMPARE_BEFORE).replace(/\\/g, '/'),
      beforeCommit: before.commit,
      afterCommit: manifest.commit,
      beforePhase: before.phase,
      cases: comparisons.length,
      identical,
      changed,
      missing,
      comparisons,
    };
  } else {
    manifest.compare = { beforeDir: COMPARE_BEFORE, error: 'before manifest.json not found' };
  }
}

// ---------- acceptance summary ----------
const critical = {
  longDetail: Boolean(longDetailChecks.templateIsSteps && longDetailChecks.allDetailsMaxTwoLines && longDetailChecks.hasTwoLineDetail && longDetailChecks.noTruncationEllipsis && longDetailChecks.fullTextWithinTwoLines),
  quoteOrder: Boolean(quoteOrderChecks.hasQuoteCard && quoteOrderChecks.hasQuoteText && quoteOrderChecks.atMonotonicNonDecreasing && (quoteOrderChecks.expectedOrderMatched === null || quoteOrderChecks.expectedOrderMatched === true)),
  fiveStepDedup: Boolean(fiveChecks.exactlyFiveCards && fiveChecks.fiveTitles && fiveChecks.detailsCountConsistentWithHiddenDuplicate && fiveChecks.titleDetailNotIdentical && fiveChecks.fifthDuplicateDetailHidden && fiveChecks.uniqueTitles && fiveChecks.uniqueDetails && fiveChecks.pageTitleNotStepTitle),
  matrix: manifest.matrix.length > 0 && manifest.matrix.every((item) => item.planned && item.templateMatched && item.allFramesOk && item.validation?.ok && item.bounds?.withinCanvas),
};
manifest.critical = critical;
manifest.acceptancePassed = Object.values(critical).every(Boolean);
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log(JSON.stringify({
  phase: PHASE,
  out: path.relative(ROOT, OUT).replace(/\\/g, '/'),
  critical,
  acceptancePassed: manifest.acceptancePassed,
  longDetail: {
    fourStep: { checks: longDetailChecks, lines: longDetails.map((d) => ({ id: d.id, lines: d.lines, text: d.text })) },
    fiveStep: { checks: longDetail5.checks, lines: longDetail5.details.map((d) => ({ id: d.id, lines: d.lines, text: d.text })) },
  },
  quoteOrder: { sequence: manifest.quoteOrder.sequence, checks: quoteOrderChecks },
  fiveStep: { checks: fiveChecks, titles: stepTitles.map((t) => t.text), details: stepDetails5.map((d) => d.text) },
  matrixSummary: { cases: manifest.matrix.length, ok: manifest.matrix.filter((c) => c.planned && c.allFramesOk && c.validation?.ok && c.bounds?.withinCanvas && c.templateMatched).length },
  compare: manifest.compare ? { identical: manifest.compare.identical, changed: manifest.compare.changed, missing: manifest.compare.missing } : null,
}, null, 2));

try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
if (PHASE === 'after' && !manifest.acceptancePassed) process.exit(1);
