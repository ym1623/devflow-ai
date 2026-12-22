#!/usr/bin/env node
/**
 * T-57 local analysis of the downloaded online 60s sample:
 * - validates the online PPT timelines with the repository's validateTimeline
 * - extracts typography/metadata/geometry/content-ratio/timing assertions
 * - writes online-timeline-assertions.json/.txt and a before/after summary
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeArea, validateTimeline } from '../../../../backend/src/motion-spec.ts';
import { PPT_STORYBOARD_VERSION } from '../../../../backend/src/ppt-storyboard.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const summary = JSON.parse(fs.readFileSync(path.join(root, '60s', 'summary.json'), 'utf8'));
const el = (tl, id) => tl.elements.find((item) => item.id === id);
const cardsOf = (tl) => tl.elements
  .filter((item) => item.kind === 'shape' && /^card-\d+$/.test(item.id))
  .sort((a, b) => a.y - b.y || a.x - b.x);

const analyze = (tl, shotId) => {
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
      return { cardId: card.id, cardH: card.h, titleH: cardTitle.h, detailH: detail.h, pad, content, ratio: content / (card.h - 2 * pad) };
    }
    const cardTitle = el(tl, `card-title-${n}`);
    const badge = el(tl, `badge-${n}`);
    const tag = el(tl, `card-tag-${n}`);
    const points = tl.elements
      .filter((item) => new RegExp(`^card-points-${n}-\\d+$`).test(item.id))
      .sort((a, b) => a.y - b.y);
    const pad = cardTitle.y - card.y;
    const row = Math.max(badge.h, tag.h, cardTitle.h);
    const gap = points[0].y - (cardTitle.y + cardTitle.h);
    const block = points[points.length - 1].y + points[points.length - 1].h - points[0].y;
    const content = row + gap + block;
    return {
      cardId: card.id, cardH: card.h, titleH: cardTitle.h, pad, content, ratio: content / (card.h - 2 * pad),
      points: points.map((item) => ({ id: item.id, text: item.text, lines: item.textLines, fontSize: item.style?.fontSize, bullet: Boolean(item.style?.bulletColor) })),
      tag: tag?.text,
    };
  });
  const stepTitles = tl.kind === 'ppt-steps' ? tl.elements.filter((item) => /^step-title-/.test(item.id)).map((item) => item.text) : [];
  const aTitle = tl.kind === 'ppt-compare-cards' ? el(tl, 'card-title-1')?.text : null;
  const fontSizes = {
    title: title?.style?.fontSize,
    eyebrow: eyebrow?.style?.fontSize,
    cardTitles: tl.elements.filter((item) => /^(step-title|card-title)-/.test(item.id)).map((item) => item.style?.fontSize),
    bodies: tl.elements.filter((item) => /^(step-detail|card-points)-/.test(item.id)).map((item) => item.style?.fontSize),
    footer: footer?.style?.fontSize,
    badges: tl.elements.filter((item) => item.kind === 'badge').map((item) => item.style?.fontSize),
    metric: metric?.style?.fontSize,
  };
  const assertions = {
    validationOk: validation.ok,
    validationIssues: validation.issues,
    templateVersion: tl.meta?.templateVersion,
    templateVersionMatches: tl.meta?.templateVersion === PPT_STORYBOARD_VERSION,
    titleDedup: tl.kind === 'ppt-steps'
      ? title?.text !== stepTitles[0]
      : title?.text !== aTitle && /\bvs\b/i.test(String(title?.text || '')),
    metricWithUnit: Boolean(metric?.unit) && String(metric?.text || '').includes(metric.unit),
    coreFontFloors: title?.style?.fontSize >= 64
      && fontSizes.cardTitles.every((size) => size >= 40)
      && (fontSizes.bodies.length === 0 || fontSizes.bodies.every((size) => size >= 32)),
    auxiliaryFontRanges: eyebrow?.style?.fontSize >= 26 && eyebrow?.style?.fontSize <= 28
      && (footer ? footer.style.fontSize >= 24 : (tl.kind === 'ppt-steps' && fontSizes.cardTitles.length === 5))
      && fontSizes.badges.every((size) => size >= 26 && size <= 30)
      && metric?.style?.fontSize >= 56,
    contentRatioOk: cardDetails.every((item) => item.ratio >= (tl.kind === 'ppt-steps' ? 0.75 : 0.70)),
    staggerOk: groupStaggers.every((delta) => delta >= 0.149 && delta <= 0.401),
    holdOk: tl.elements.every((item) => item.hold >= 1.2),
    entranceOk: maxEntranceEnd <= (tl.kind === 'ppt-steps' ? 7.001 : 5.001),
    activeRangesOk: tl.kind !== 'ppt-steps' || cards.every((card, index) => card.activeFrom !== undefined
      && card.activeTo !== undefined
      && (index === cards.length - 1 ? card.activeTo >= tl.window.duration - 0.05 : Math.abs(card.activeTo - cards[index + 1].at) <= 0.05)),
  };
  assertions.allOk = Object.values(assertions).every((value) => value !== false);
  return {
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
    footer: { y: footer?.y, h: footer?.h, bottom: footer ? footer.y + footer.h : null, font: footer?.style?.fontSize },
    metric: { text: metric?.text, value: metric?.value, unit: metric?.unit, font: metric?.style?.fontSize },
    cards: cardDetails,
    maxEntranceEnd: Number(maxEntranceEnd.toFixed(3)),
    groupStaggers,
    activeRanges: cards.map((card) => [card.activeFrom, card.activeTo]),
    assertions,
  };
};

const timelinesDir = path.join(root, '60s', 'timelines');
const analyses = [];
for (const file of fs.readdirSync(timelinesDir).filter((name) => name.endsWith('.json')).sort()) {
  const tl = JSON.parse(fs.readFileSync(path.join(timelinesDir, file), 'utf8'));
  if (tl.kind !== 'ppt-steps' && tl.kind !== 'ppt-compare-cards') continue;
  analyses.push(analyze(tl, file.replace(/^motion-/, '').replace(/\.json$/, '')));
}
const out = {
  generatedAt: new Date().toISOString(),
  deployedCommitEvidence: fs.existsSync(path.join(root, 'post', 'deployed-commit.txt'))
    ? fs.readFileSync(path.join(root, 'post', 'deployed-commit.txt'), 'utf8').trim()
    : null,
  projectId: summary.project?.id,
  jobId: summary.job?.id,
  jobStatus: summary.job?.status,
  timingLine: summary.timingLine,
  storyboardSec: summary.storyboardSec,
  lipSyncSec: summary.lipSyncSec,
  ac8StoryboardOk: summary.storyboardSec !== null && summary.storyboardSec <= 180,
  video: summary.video,
  frames: summary.frames,
  mobileFrames: summary.mobileFrames,
  timelines: analyses,
};
fs.writeFileSync(path.join(root, 'online-timeline-assertions.json'), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
const lines = [];
lines.push(`project=${out.projectId} job=${out.jobId} status=${out.jobStatus}`);
lines.push(`timing=${out.timingLine}`);
lines.push(`AC8 storyboard=${out.storyboardSec}s <=180: ${out.ac8StoryboardOk}; lipSync=${out.lipSyncSec}s`);
lines.push(`video=${out.video?.durationSec}s ${out.video?.bytes}B streams=${JSON.stringify(out.video?.streams)}`);
for (const item of analyses) {
  lines.push(`- ${item.kind} (${item.shotId}): ok=${item.assertions.allOk} valid=${item.assertions.validationOk} version=${item.assertions.templateVersion} elements=${item.elements} title="${item.title.text}" metric="${item.metric.text}" fonts=${JSON.stringify(item.fontSizes)} maxEntrance=${item.maxEntranceEnd}s ratios=${item.cards.map((c) => c.ratio.toFixed(2)).join('/')} cards=${item.cards.map((c) => c.cardH).join('/')} staggers=${JSON.stringify([...new Set(item.groupStaggers)])}`);
}
lines.push(`frames=${out.frames.length} mobile=${out.mobileFrames.length}`);
fs.writeFileSync(path.join(root, 'online-timeline-assertions.txt'), `${lines.join('\n')}\n`, 'utf8');
console.log(lines.join('\n'));
const failed = analyses.filter((item) => !item.assertions.allOk);
if (!out.ac8StoryboardOk) failed.push({ shotId: 'AC8', issue: 'storyboard > 180s or missing' });
if (failed.length) {
  console.error(`T-57 online assertions failed: ${JSON.stringify(failed.map((item) => ({ shotId: item.shotId, assertions: item.assertions })))}`);
  process.exit(1);
}
