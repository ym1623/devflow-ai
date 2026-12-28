#!/usr/bin/env node
/**
 * Renders the independent long-detail stress fixture used by
 * phase-b-ppt-verify.mjs (4 steps, ~32-34 char details on 9:16 1080p business)
 * so the Phase B report has a real PNG for the observed 1-line fallback edge.
 * Read-only against product code; writes only under the review directory.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const REVIEW = path.resolve(HERE, '..');
const OUT = path.join(REVIEW, 'phase-b', 'ppt-after', 'long-detail-edge');
fs.mkdirSync(OUT, { recursive: true });
process.env.VOICESTAGE_DATA = process.env.VOICESTAGE_DATA || path.join(os.tmpdir(), 'devflow-phase-b-data');
const { planPptStoryboard } = await import(pathToFileURL(path.join(ROOT, 'backend/src/ppt-storyboard.ts')).href);

const SHOT = {
  id: 'shot_long_detail_4', purpose: '方法',
  text: '第一步，锁定人群。先写清楚你要服务的一个具体人群，再列出他当下最头疼的三个真实问题。第二步，拆解脚本。用开头钩子、三个要点、一个真实案例和结尾行动组成完整结构。第三步，复盘迭代。发布后看前五秒留存、完播率和评论，把好结构整理成模板复用。第四步，检查发布。发布前逐句核对字幕断行、错别字和标点，确认竖屏成片没有遮挡。',
  seconds: 10,
};
const PROJECT = {
  id: 'prj_independent_long_detail', title: '独立复核固定样本', ratio: '9:16', subtitleStyle: 'impact',
  script: { title: '独立复核固定样本', tone: '干货', persona: '复核员', hook: '', shots: [SHOT] },
  media: {}, renderOverrides: {},
};
const plan = planPptStoryboard(PROJECT, SHOT, { shotId: SHOT.id, start: 0, end: 12 }, {
  style: 'business', motionLevel: 'rich', seed: 20261225, resolution: '1080p', window: { start: 0, end: 12 },
});
if (!plan) throw new Error('long-detail fixture did not plan');
const tl = plan.timeline;
const timelineFile = path.join(OUT, 'timeline.json');
fs.writeFileSync(timelineFile, JSON.stringify(tl, null, 1) + '\n', 'utf8');
const python = process.env.DEVFLOW_REVIEW_PYTHON || 'D:/workspace/git/ai/orca/devflow-ai/.tools/pyenv/Scripts/python.exe';
const engine = path.join(ROOT, 'backend/engines/motion-engine.py');
const font = 'C:/Windows/Fonts/msyhbd.ttc';
const tempPng = path.join(os.tmpdir(), `devflow-longdetail-edge-${process.pid}.png`);
const time = Math.min(tl.window.duration - 0.15, Math.max(0.5, tl.window.duration * 0.86));
const res = spawnSync(python, [engine, '--timeline', timelineFile, '--preview', tempPng, '--width', String(tl.width), '--height', String(tl.height), '--fps', String(tl.fps || 25), '--font-file', font, '--time', String(time)], { cwd: ROOT, encoding: 'utf8', timeout: 60_000, windowsHide: true });
if (res.status !== 0 || !fs.existsSync(tempPng)) throw new Error(`render failed: ${String(res.stderr || res.stdout || '').slice(-400)}`);
const png = path.join(OUT, 'long-detail-edge-9x16-1080p-business.png');
fs.copyFileSync(tempPng, png);
fs.rmSync(tempPng, { force: true });
const details = tl.elements.filter((el) => /^step-detail-\d+$/.test(el.id || '')).map((el) => ({ id: el.id, lines: el.textLines, text: el.text, h: el.h }));
const cards = tl.elements.filter((el) => /^card-\d+$/.test(el.id || '') && el.kind === 'shape').map((el) => ({ id: el.id, y: el.y, h: el.h }));
const summary = { generatedAt: new Date().toISOString(), template: plan.template, time, png: path.relative(REVIEW, png).replace(/\\/g, '/'), cards, details, allSingleLineWithEllipsis: details.every((d) => d.lines.length === 1 && /…$/.test(d.text)) };
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(summary, null, 2));
