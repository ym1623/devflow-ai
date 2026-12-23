#!/usr/bin/env node
/**
 * T-57 v3 local analysis of the downloaded online 60s + 30s samples (V-01/V-02):
 * - validates online PPT timelines with the repository's validateTimeline
 * - extracts PRD 6990c4b typography/geometry/content-ratio/timing assertions
 *   (9:16 1080p exact 66/42/33/26/24, 5-step compact geometry, compare 2-4 points,
 *   long-point ellipsis, no clipping/orphans/safe-area overlap)
 * - verifies AC8 + final video duration (60s sample 58-62s, 30s sample 28-32s)
 * - writes online-timeline-assertions.json/.txt and a summary
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateTimeline } from '../../../../backend/src/motion-spec.ts';
import { PPT_STORYBOARD_VERSION } from '../../../../backend/src/ppt-storyboard.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const el = (tl, id) => tl.elements.find((item) => item.id === id);
const cardsOf = (tl) => tl.elements
  .filter((item) => item.kind === 'shape' && /^card-\d+$/.test(item.id))
  .sort((a, b) => a.y - b.y || a.x - b.x);
const inside = (child, parent, tol = 1) => Boolean(child && parent
  && child.x >= parent.x - tol && child.y >= parent.y - tol
  && child.x + child.w <= parent.x + parent.w + tol
  && child.y + child.h <= parent.y + parent.h + tol);
const START_PUNCT = /^[，。！？、；：,.!?;:…]/;

const analyze = (tl, shotId, label, opts = {}) => {
  const validation = validateTimeline(tl);
  const cards = cardsOf(tl);
  const title = el(tl, 'title');
  const eyebrow = el(tl, 'eyebrow');
  const footer = el(tl, 'footer');
  const metric = tl.elements.find((item) => item.kind === 'metric');
  const maxEntranceEnd = Math.max(...tl.elements.map((item) => Number(item.at || 0) + Number(item.duration || 0)));
  const groups = new Map();
  for (const item of tl.elements) {
    if (typeof item.group !== 'number') continue;
    const list = groups.get(item.group) || [];
    list.push(item);
    groups.set(item.group, list);
  }
  const groupStaggers = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => a.at - b.at);
    for (let index = 1; index < sorted.length; index++) groupStaggers.push(Number((sorted[index].at - sorted[index - 1].at).toFixed(3)));
  }
  const is916 = tl.width === 1080 && tl.height === 1920;
  const cardDetails = cards.map((card, index) => {
    const n = index + 1;
    if (tl.kind === 'ppt-steps') {
      const cardTitle = el(tl, `step-title-${n}`);
      const detail = el(tl, `step-detail-${n}`);
      const badge = el(tl, `badge-${n}`);
      const pad = cardTitle.y - card.y;
      const row = Math.max(badge.h, cardTitle.h);
      const gap = detail.y - (cardTitle.y + cardTitle.h);
      const content = row + gap + detail.h;
      return {
        cardId: card.id, cardH: card.h, titleH: cardTitle.h, detailH: detail.h, pad, content,
        ratio: content / (card.h - 2 * pad),
        title: cardTitle.text, titleLines: cardTitle.textLines || [],
        detail: detail.text, detailLines: detail.textLines || [],
        badge: badge.text,
      };
    }
    const cardTitle = el(tl, `card-title-${n}`);
    const badge = el(tl, `badge-${n}`);
    const tag = el(tl, `card-tag-${n}`);
    const points = tl.elements
      .filter((item) => new RegExp(`^card-points-${n}-\\d+$`).test(item.id))
      .sort((a, b) => a.y - b.y);
    const pad = cardTitle.y - card.y;
    const row = Math.max(badge.h, tag.h, cardTitle.h);
    const gap = points.length ? points[0].y - (cardTitle.y + cardTitle.h) : 0;
    const block = points.length ? points[points.length - 1].y + points[points.length - 1].h - points[0].y : 0;
    const content = row + gap + block;
    return {
      cardId: card.id, cardH: card.h, titleH: cardTitle.h, pad, content,
      ratio: content / (card.h - 2 * pad),
      title: cardTitle.text, titleLines: cardTitle.textLines || [],
      points: points.map((item) => ({
        id: item.id, text: item.text, lines: item.textLines, fontSize: item.style?.fontSize, bullet: Boolean(item.style?.bulletColor),
      })),
      tag: tag?.text, badge: badge?.text,
    };
  });
  const stepTitles = tl.kind === 'ppt-steps' ? tl.elements.filter((item) => /^step-title-/.test(item.id)).map((item) => item.text) : [];
  const aTitle = tl.kind === 'ppt-compare-cards' ? el(tl, 'card-title-1')?.text : null;
  const comparePointEls = tl.kind === 'ppt-compare-cards'
    ? tl.elements.filter((item) => /^card-points-/.test(item.id))
    : [];
  const pointsPerCard = tl.kind === 'ppt-compare-cards'
    ? [1, 2].map((n) => comparePointEls.filter((item) => item.id.startsWith(`card-points-${n}-`)).length)
    : [];
  const compareLongEllipsis = comparePointEls.some((item) => String(item.text || '').includes('…')
    || (item.textLines || []).some((line) => String(line).endsWith('…')));
  const stepPads = cardDetails.map((item) => item.pad);
  const stepGaps = cards.slice(1).map((card, index) => Number((card.y - (cards[index].y + cards[index].h)).toFixed(2)));
  const stepHeaderH = tl.kind === 'ppt-steps' && cards.length && eyebrow ? Number((cards[0].y - eyebrow.y).toFixed(2)) : null;
  const stepBlockH = tl.kind === 'ppt-steps' && cards.length && eyebrow
    ? Number((Math.max(...cards.map((card) => card.y + card.h)) - eyebrow.y).toFixed(2))
    : null;
  const fontSizes = {
    title: title?.style?.fontSize,
    eyebrow: eyebrow?.style?.fontSize,
    cardTitles: tl.elements.filter((item) => /^(step-title|card-title)-/.test(item.id)).map((item) => item.style?.fontSize),
    bodies: tl.elements.filter((item) => /^(step-detail|card-points)-/.test(item.id)).map((item) => item.style?.fontSize),
    footer: footer?.style?.fontSize,
    badges: tl.elements.filter((item) => item.kind === 'badge').map((item) => item.style?.fontSize),
    metric: metric?.style?.fontSize,
  };
  const fiveSteps = tl.kind === 'ppt-steps' && cards.length === 5;
  const exact916TypographyOk = !is916 || (
    title?.style?.fontSize === 66
    && eyebrow?.style?.fontSize === 26
    && metric?.style?.fontSize === 60
    && fontSizes.cardTitles.length > 0 && fontSizes.cardTitles.every((size) => size === 42)
    && fontSizes.bodies.length > 0 && fontSizes.bodies.every((size) => size === 33)
    && fontSizes.badges.every((size) => size >= 26 && size <= 30)
    && (footer ? footer.style.fontSize === 24 : fiveSteps)
  );
  const wide1080 = !is916 && Math.min(tl.width, tl.height) >= 1080;
  const floors = is916
    ? { title: 64, cardTitle: 40, body: 32, eyebrow: 26, footer: 24 }
    : wide1080
      ? { title: 48, cardTitle: 32, body: 24, eyebrow: 20, footer: 18 }
      : { title: 32, cardTitle: 20, body: 16, eyebrow: 13, footer: 13 };
  const fontFloorsOk = title?.style?.fontSize >= floors.title
    && fontSizes.cardTitles.length > 0 && fontSizes.cardTitles.every((size) => size >= floors.cardTitle)
    && fontSizes.bodies.length > 0 && fontSizes.bodies.every((size) => size >= floors.body)
    && eyebrow?.style?.fontSize >= floors.eyebrow
    && (footer ? footer.style.fontSize >= floors.footer : fiveSteps)
    && fontSizes.badges.every((size) => size >= 26 && size <= 30)
    && metric?.style?.fontSize >= 56;
  const stepsGeometryOk = tl.kind !== 'ppt-steps' || !is916 || (
    if5OrOther()
  );
  function if5OrOther() {
    if (fiveSteps) {
      return cardDetails.every((item) => item.cardH >= 142 && item.cardH <= 150)
        && stepPads.every((pad) => pad >= 16 && pad <= 20)
        && stepGaps.every((gap) => gap >= 8 && gap <= 12)
        && stepHeaderH !== null && stepHeaderH >= 140 && stepHeaderH <= 155
        && stepBlockH !== null && stepBlockH >= 651 && stepBlockH <= 930
        && !footer;
    }
    return stepBlockH !== null && stepBlockH >= 512 && stepBlockH <= 930
      && stepPads.every((pad) => pad >= 24 && pad <= 32)
      && Boolean(footer);
  }
  const compareBottomGap = tl.kind === 'ppt-compare-cards' && cards.length
    ? Number((1341 - Math.max(...cards.map((card) => card.y + card.h))).toFixed(2))
    : null;
  const compareGeometryOk = tl.kind !== 'ppt-compare-cards' || (
    cards.length === 2
    && pointsPerCard.every((count) => count >= 2 && count <= 4)
    && (!is916 || cardDetails.every((item) => item.cardH >= 240 && item.cardH <= 360))
    && (!is916 || (compareBottomGap !== null && compareBottomGap >= 0 && compareBottomGap <= 279))
    && (!opts.requireLongEllipsis || compareLongEllipsis)
  );
  const textElements = tl.elements.filter((item) => Array.isArray(item.textLines) && item.textLines.length);
  const noPunctLineStartOk = textElements.every((item) => item.textLines.every((line) => !START_PUNCT.test(String(line || ''))));
  const orphanLines = textElements.flatMap((item) => {
    if (item.textLines.length < 2) return [];
    const last = String(item.textLines[item.textLines.length - 1] || '');
    if (last.endsWith('…')) return [];
    return [...last].length < 3 && !/[A-Za-z0-9]/.test(last) ? [{ id: item.id, last }] : [];
  });
  const noOrphanOk = orphanLines.length === 0;
  const cardsInsideOk = cards.every((card, index) => {
    const n = index + 1;
    if (tl.kind === 'ppt-steps') {
      return [el(tl, `step-title-${n}`), el(tl, `step-detail-${n}`), el(tl, `badge-${n}`)].every((item) => !item || inside(item, card));
    }
    const points = tl.elements.filter((item) => new RegExp(`^card-points-${n}-\\d+$`).test(item.id));
    return [el(tl, `card-title-${n}`), el(tl, `badge-${n}`), el(tl, `card-tag-${n}`), ...points].every((item) => !item || inside(item, card));
  });
  const maxBottom = Math.max(...tl.elements.filter((item) => item.kind !== 'background').map((item) => item.y + item.h));
  const safeAreaOk = validation.issues.every((issue) => !['safe_area_overlap', 'safe_margin', 'out_of_bounds', 'text_overflow'].includes(issue.code))
    && (!is916 || maxBottom <= 1341.5);
  const activeCoverageOk = tl.kind !== 'ppt-steps' || cards.every((card, index) => {
    const n = index + 1;
    const cardTitle = el(tl, `step-title-${n}`);
    const detail = el(tl, `step-detail-${n}`);
    const ownEntranceEnd = Math.max(card.at + card.duration, cardTitle.at + cardTitle.duration, detail.at + detail.duration);
    return card.activeTo >= ownEntranceEnd - 0.001
      && (index === cards.length - 1 || Math.abs(cards[index + 1].activeFrom - card.activeTo) <= 0.001);
  });
  const stepsDetailsComplete = tl.kind !== 'ppt-steps' || cardDetails.every((item) => item.detailLines.every((line) => !String(line).endsWith('…')));
  const assertions = {
    validationOk: validation.ok,
    validationIssues: validation.issues,
    templateVersion: tl.meta?.templateVersion,
    templateVersionMatches: tl.meta?.templateVersion === PPT_STORYBOARD_VERSION,
    exact916TypographyOk,
    fontFloorsOk,
    titleDedup: tl.kind === 'ppt-steps'
      ? title?.text !== stepTitles[0]
      : title?.text !== aTitle && /\bvs\b/i.test(String(title?.text || '')),
    metricWithUnit: Boolean(metric?.unit) && String(metric?.text || '').includes(metric.unit),
    contentRatioOk: cardDetails.every((item) => item.ratio >= (tl.kind === 'ppt-steps' ? 0.75 : 0.70)),
    stepsGeometryOk,
    compareGeometryOk,
    noPunctLineStartOk,
    noOrphanOk,
    cardsInsideOk,
    safeAreaOk,
    staggerOk: groupStaggers.every((delta) => delta >= 0.149 && delta <= 0.401),
    holdOk: tl.elements.every((item) => item.hold >= 1.2),
    entranceOk: maxEntranceEnd <= (tl.kind === 'ppt-steps' ? 7.001 : 5.001),
    activeRangesOk: tl.kind !== 'ppt-steps' || cards.every((card, index) => card.activeFrom !== undefined
      && card.activeTo !== undefined
      && (index === cards.length - 1 ? card.activeTo >= tl.window.duration - 0.05 : Math.abs(card.activeTo - cards[index + 1].at) <= 0.05)),
    activeCoverageOk,
    stepsDetailsComplete,
    compareComplete: tl.kind !== 'ppt-compare-cards' || !compareLongEllipsis,
  };
  assertions.allOk = Object.values(assertions).every((value) => value !== false);
  return {
    label,
    shotId,
    kind: tl.kind,
    style: tl.style,
    width: tl.width,
    height: tl.height,
    elements: tl.elements.length,
    window: tl.window,
    fontSizes,
    title: { text: title?.text, lines: title?.textLines },
    eyebrow: { text: eyebrow?.text, font: eyebrow?.style?.fontSize },
    footer: { y: footer?.y, h: footer?.h, bottom: footer ? footer.y + footer.h : null, font: footer?.style?.fontSize, present: Boolean(footer) },
    metric: { text: metric?.text, value: metric?.value, unit: metric?.unit, font: metric?.style?.fontSize },
    cards: cardDetails,
    geometry: {
      headerH: stepHeaderH, blockH: stepBlockH, gaps: stepGaps, pads: stepPads,
      bottomGap: compareBottomGap, pointsPerCard, compareLongEllipsis,
    },
    maxEntranceEnd: Number(maxEntranceEnd.toFixed(3)),
    groupStaggers,
    activeRanges: cards.map((card) => [card.activeFrom, card.activeTo]),
    activeCoverageOk,
    stepsDetailsComplete,
    maxBottom: Number(maxBottom.toFixed(2)),
    orphanLines,
    assertions,
  };
};

const analyzeSample = (dirName, opts = {}) => {
  const sampleDir = path.join(root, dirName);
  const summaryPath = path.join(sampleDir, 'summary.json');
  const timelinesDir = path.join(sampleDir, 'timelines');
  if (!fs.existsSync(summaryPath) || !fs.existsSync(timelinesDir)) return null;
  const summary = readJson(summaryPath);
  const analyses = [];
  for (const file of fs.readdirSync(timelinesDir).filter((name) => name.endsWith('.json')).sort()) {
    const tl = readJson(path.join(timelinesDir, file));
    if (tl.kind !== 'ppt-steps' && tl.kind !== 'ppt-compare-cards') continue;
    analyses.push(analyze(tl, file.replace(/^motion-/, '').replace(/\.json$/, ''), dirName, opts));
  }
  return { dirName, summary, analyses };
};

const sample60 = analyzeSample('60s', { requireLongEllipsis: false });
const sample30 = analyzeSample('30s', { requireLongEllipsis: false });
if (!sample60) throw new Error('missing 60s summary/timelines');

const duration60 = Number(sample60.summary.video?.durationSec ?? 0);
const storyboard60 = sample60.summary.storyboardSec;
const out = {
  generatedAt: new Date().toISOString(),
  deployedCommitEvidence: fs.existsSync(path.join(root, 'post', 'deployed-commit.txt'))
    ? fs.readFileSync(path.join(root, 'post', 'deployed-commit.txt'), 'utf8').trim()
    : null,
  projectId: sample60.summary.project?.id,
  jobId: sample60.summary.job?.id,
  jobStatus: sample60.summary.job?.status,
  timingLine: sample60.summary.timingLine,
  storyboardSec: storyboard60,
  lipSyncSec: sample60.summary.lipSyncSec,
  videoDurationSec: duration60,
  ac8StoryboardOk: storyboard60 !== null && storyboard60 <= 180,
  ac8DurationOk: duration60 >= 58 && duration60 <= 62,
  video: sample60.summary.video,
  frames: sample60.summary.frames,
  mobileFrames: sample60.summary.mobileFrames,
  subtitleCues: sample60.summary.subtitleCues,
  subtitleAnalysis: sample60.summary.subtitleAnalysis,
  stepsCompact: sample60.summary.stepsCompact,
  compareLong: sample60.summary.compareLong,
  activeHandoff: sample60.summary.activeHandoff || null,
  copyCompleteness: sample60.summary.copyCompleteness || null,
  subtitleSemantics: sample60.summary.subtitleCues?.semantics || null,
  subtitleCuesAll: sample60.summary.subtitleCues?.allCues || null,
  subtitleAss: sample60.summary.subtitleAss || null,
  timelines: sample60.analyses,
};
if (sample30) {
  const duration30 = Number(sample30.summary.video?.durationSec ?? 0);
  const storyboard30 = sample30.summary.storyboardSec;
  out.thirtySec = {
    projectId: sample30.summary.project?.id,
    jobId: sample30.summary.job?.id,
    jobStatus: sample30.summary.job?.status,
    timingLine: sample30.summary.timingLine,
    storyboardSec: storyboard30,
    totalSec: sample30.summary.totalSec,
    videoDurationSec: duration30,
    ac8StoryboardOk: storyboard30 !== null && storyboard30 <= 90,
    ac8DurationOk: duration30 >= 28 && duration30 <= 32,
    video: sample30.summary.video,
    frames: sample30.summary.frames,
    activeHandoff: sample30.summary.activeHandoff || null,
    copyCompleteness: sample30.summary.copyCompleteness || null,
    subtitleSemantics: sample30.summary.subtitleCues?.semantics || null,
    subtitleCuesAll: sample30.summary.subtitleCues?.allCues || null,
    subtitleAss: sample30.summary.subtitleAss || null,
    timelines: sample30.analyses,
  };
}

fs.writeFileSync(path.join(root, 'online-timeline-assertions.json'), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
const lines = [];
const pushTimeline = (item) => {
  lines.push(`- [${item.label}] ${item.kind} (${item.shotId}): ok=${item.assertions.allOk} valid=${item.assertions.validationOk} version=${item.assertions.templateVersion} elements=${item.elements} title="${item.title.text}" metric="${item.metric.text}" fonts=${JSON.stringify(item.fontSizes)} maxEntrance=${item.maxEntranceEnd}s ratios=${item.cards.map((c) => c.ratio.toFixed(2)).join('/')} cards=${item.cards.map((c) => c.cardH).join('/')} geometry=${JSON.stringify(item.geometry)}`);
  if (item.assertions.validationIssues?.length) lines.push(`    issues=${JSON.stringify(item.assertions.validationIssues)}`);
};
lines.push(`deployedCommit=${out.deployedCommitEvidence}`);
lines.push(`60s project=${out.projectId} job=${out.jobId} status=${out.jobStatus}`);
lines.push(`60s timing=${out.timingLine}`);
lines.push(`AC8 60s storyboard=${out.storyboardSec}s <=180: ${out.ac8StoryboardOk}; duration=${out.videoDurationSec}s in 58-62: ${out.ac8DurationOk}; lipSync=${out.lipSyncSec}s`);
lines.push(`60s video=${out.video?.durationSec}s ${out.video?.bytes}B streams=${JSON.stringify(out.video?.streams)}`);
for (const item of out.timelines) pushTimeline(item);
lines.push(`60s frames=${out.frames.length} mobile=${out.mobileFrames.length} subtitleCues=${out.subtitleCues?.compareCues?.length ?? null} subtitleGap=${out.subtitleAnalysis?.gapToFooterBottom ?? null}px margins=${out.subtitleAnalysis?.marginLeft ?? null}/${out.subtitleAnalysis?.marginRight ?? null} maxLines=${out.subtitleAnalysis?.maxLinesObserved ?? null}`);
lines.push(`60s subtitleSemantics=${JSON.stringify(out.subtitleSemantics)} subtitleAss=${JSON.stringify(out.subtitleAss)}`);
lines.push(`60s activeHandoff=${JSON.stringify(out.activeHandoff)} V02=${JSON.stringify({stepsComplete: sample60.analyses.find((a) => a.kind === 'ppt-steps')?.assertions.stepsDetailsComplete, compareComplete: sample60.analyses.find((a) => a.kind === 'ppt-compare-cards')?.assertions.compareComplete})}`);
if (out.thirtySec) {
  const s = out.thirtySec;
  lines.push(`30s project=${s.projectId} job=${s.jobId} status=${s.jobStatus}`);
  lines.push(`30s timing=${s.timingLine}`);
  lines.push(`AC8 30s storyboard=${s.storyboardSec}s <=90: ${s.ac8StoryboardOk}; duration=${s.videoDurationSec}s in 28-32: ${s.ac8DurationOk}`);
  lines.push(`30s video=${s.video?.durationSec}s ${s.video?.bytes}B streams=${JSON.stringify(s.video?.streams)} frames=${s.frames?.length ?? 0}`);
  for (const item of s.timelines) pushTimeline(item);
  lines.push(`30s subtitleSemantics=${JSON.stringify(s.subtitleSemantics)} subtitleAss=${JSON.stringify(s.subtitleAss)}`);
  lines.push(`30s activeHandoff=${JSON.stringify(s.activeHandoff)} V02=${JSON.stringify({stepsComplete: s.timelines.find((a) => a.kind === 'ppt-steps')?.assertions.stepsDetailsComplete, compareComplete: s.timelines.find((a) => a.kind === 'ppt-compare-cards')?.assertions.compareComplete})}`);
}
fs.writeFileSync(path.join(root, 'online-timeline-assertions.txt'), `${lines.join('\n')}\n`, 'utf8');
console.log(lines.join('\n'));

const failures = [];
if (!out.ac8StoryboardOk) failures.push({ sample: '60s', issue: 'storyboard > 180s or missing' });
if (!out.ac8DurationOk) failures.push({ sample: '60s', issue: `video duration ${out.videoDurationSec}s not in 58-62s` });
for (const item of out.timelines) {
  if (!item.assertions.allOk) failures.push({ sample: '60s', shotId: item.shotId, kind: item.kind, assertions: item.assertions });
}
if (out.thirtySec) {
  if (!out.thirtySec.ac8StoryboardOk) failures.push({ sample: '30s', issue: 'storyboard > 90s or missing' });
  if (!out.thirtySec.ac8DurationOk) failures.push({ sample: '30s', issue: `video duration ${out.thirtySec.videoDurationSec}s not in 28-32s` });
  for (const item of out.thirtySec.timelines) {
    if (!item.assertions.allOk) failures.push({ sample: '30s', shotId: item.shotId, kind: item.kind, assertions: item.assertions });
  }
} else {
  failures.push({ sample: '30s', issue: 'missing 30s summary/timelines' });
}
const subtitleGate = (sample, label) => {
  const sem = sample.subtitleSemantics;
  const ass = sample.subtitleAss;
  if (!sem) failures.push({ sample: label, issue: 'missing subtitle semantics evidence' });
  else {
    if (sem.maxLines > 3) failures.push({ sample: label, issue: `subtitle maxLines=${sem.maxLines}` });
    if (!sem.noLineStartPunct) failures.push({ sample: label, issue: 'line starts with punctuation' });
    if (!sem.nonFinalEndsPunct) failures.push({ sample: label, issue: 'non-final cue lacks punctuation' });
    if (sem.protectedSplitFailures?.length) failures.push({ sample: label, issue: `protected split: ${JSON.stringify(sem.protectedSplitFailures)}` });
    if (!sem.widthOk || !sem.balancedOk) failures.push({ sample: label, issue: 'line width/balance failed' });
    if (sem.minChars < 3) failures.push({ sample: label, issue: `orphan line chars=${sem.minChars}` });
    if (!sem.sequentialOk) failures.push({ sample: label, issue: 'cue timing overlap/order' });
    if (!(sem.minCueDuration >= 0.8 - 0.011)) failures.push({ sample: label, issue: `cue duration ${sem.minCueDuration} <0.8s` });
  }
  if (!ass) failures.push({ sample: label, issue: 'missing ASS parity evidence' });
  else {
    if (ass.parityOk !== true) failures.push({ sample: label, issue: `SRT/ASS parity failed: ${JSON.stringify(ass.parityIssues || [])}` });
    if (ass.outroTrimOk !== true) failures.push({ sample: label, issue: `SRT/ASS outro trim failed: last=${ass.lastSubtitleEnd} boundary=${ass.expectedOutroBoundary}` });
  }
  const active = sample.activeHandoff;
  if (!active) failures.push({ sample: label, issue: 'missing active handoff evidence' });
  else {
    if (!active.cards.every((item) => item.coversOwn)) failures.push({ sample: label, issue: 'active card does not cover own card/title/detail entrance' });
    if (!active.cards.every((item) => item.handoffOk)) failures.push({ sample: label, issue: 'active card handoff mismatch' });
    if (active.maxEntranceEnd > 7.001) failures.push({ sample: label, issue: `active maxEntranceEnd=${active.maxEntranceEnd}` });
    if (active.minHold < 1.2) failures.push({ sample: label, issue: `active minHold=${active.minHold}` });
  }
};
subtitleGate(out, '60s');
if (out.thirtySec) subtitleGate(out.thirtySec, '30s');
if (failures.length) {
  console.error(`T-57 online assertions failed: ${JSON.stringify(failures)}`);
  process.exit(1);
}
