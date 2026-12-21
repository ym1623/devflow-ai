#!/usr/bin/env node
/**
 * T-50a evidence collector (inside container): reads the already-rendered
 * online smoke projects and prints gzipped/base64 evidence. Does not create
 * or modify any project/data.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

const port = Number(process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const dataDir = process.env.VOICESTAGE_DATA || '/app/data';
const IDS = {
  photo: { projectId: process.env.T50A_PHOTO_PROJECT || 'prj_472919691a', jobId: process.env.T50A_PHOTO_JOB || 'job_a80d5132a3' },
  noface: { projectId: process.env.T50A_NOFACE_PROJECT || 'prj_2baf8b3b64', jobId: process.env.T50A_NOFACE_JOB || 'job_0b06b92609' },
  rehearsal: { projectId: process.env.T50A_REHEARSAL_PROJECT || 'prj_fa92775e1f', jobId: process.env.T50A_REHEARSAL_JOB || 'job_b1d5d2d51b' },
};
const EXISTING_PROJECT_ID = 'prj_0212f0d7b9';
const EXISTING_EXPECTED_UPDATED = '2026-12-18T10:45:11.281Z';
const failures = [];
const notes = [];
const failuresOut = failures;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => console.log(`[t50a-collect] ${message}`);
const check = (condition, message) => {
  if (!condition) failuresOut.push(message);
  return Boolean(condition);
};
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
let cookie = '';
let csrf = '';

async function request(method, urlPath, body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = `devflow_session=${cookie}`;
  if (method !== 'GET') {
    headers.Origin = base;
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  const response = await fetch(base + urlPath, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual',
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, setCookie: response.headers.get('set-cookie') || '' };
}

const probeVideo = (videoPath) => {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_name,width,height,r_frame_rate', '-of', 'json', videoPath], { encoding: 'utf8', timeout: 30000 });
  if (probe.status !== 0) throw new Error(`ffprobe failed: ${probe.stderr.slice(-300)}`);
  return JSON.parse(probe.stdout);
};

const extractFrames = (videoPath, times, prefix) => {
  const frames = [];
  for (let index = 0; index < times.length; index++) {
    const at = Number(Math.max(0, times[index]).toFixed(2));
    const out = path.join(os.tmpdir(), `${prefix}-${index + 1}-${process.pid}.jpg`);
    const result = spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(at), '-i', videoPath, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '6', out], { encoding: 'utf8', timeout: 30000 });
    if (result.status !== 0 || !fs.existsSync(out)) {
      notes.push(`${prefix} frame extract failed at ${at}s`);
      continue;
    }
    const bytes = fs.readFileSync(out);
    fs.rmSync(out, { force: true });
    frames.push({ index: index + 1, atSec: at, bytes: bytes.length, sha256: sha256(bytes), base64: bytes.toString('base64') });
  }
  return frames;
};

async function collect(label, { projectId, jobId }, options) {
  const timeoutMs = options.timeoutMs ?? 600_000;
  const started = Date.now();
  let job = null;
  let lastStage = '';
  while (Date.now() - started < timeoutMs) {
    const fetched = await request('GET', `/api/jobs/${jobId}`);
    job = fetched.data?.job || null;
    if (!job) break;
    if (job.stage !== lastStage) {
      lastStage = job.stage;
      log(`${label} job=${jobId} status=${job.status} stage=${job.stage} progress=${job.progress} elapsed=${Math.round((Date.now() - started) / 1000)}s`);
    }
    if (['done', 'failed', 'canceled'].includes(job.status)) break;
    await sleep(3000);
  }
  const detail = await request('GET', `/api/projects/${projectId}`);
  const project = detail.data?.project;
  const messages = (job?.logs || []).map((line) => line.message || '');
  const timingLine = messages.find((message) => message.startsWith('耗时分解：')) || '';
  const totalMatch = timingLine.match(/总耗时\s*([\d.]+)s/);
  let elapsedMs = null;
  if (job?.startedAt && (job.finishedAt || job.updatedAt)) {
    const delta = Date.parse(job.finishedAt || job.updatedAt) - Date.parse(job.startedAt);
    if (Number.isFinite(delta) && delta > 0) elapsedMs = delta;
  }
  if (elapsedMs === null && totalMatch) elapsedMs = Math.round(Number(totalMatch[1]) * 1000);
  const warnings = messages.filter((message) => /失败|回退|warn|未检测|降级/.test(message));
  const motionLogs = messages.filter((message) => /分镜动效/.test(message));
  const videoPath = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
  let video = null;
  let frames = [];
  const timelines = [];
  if (fs.existsSync(videoPath)) {
    const stat = fs.statSync(videoPath);
    const probe = probeVideo(videoPath);
    const durationSec = Number(probe.format?.duration || 0);
    video = { path: videoPath, bytes: stat.size, durationSec, streams: probe.streams || [] };
    try {
      const videoUrl = project?.media?.videoUrl || `/media/projects/${projectId}/video.mp4`;
      const res = await fetch(base + videoUrl, { headers: { Cookie: `devflow_session=${cookie}` } });
      const buf = Buffer.from(await res.arrayBuffer());
      video.httpStatus = res.status;
      video.httpBytes = buf.length;
      check(res.status === 200 && buf.length === stat.size, `${label} video HTTP check failed: ${res.status} ${buf.length}/${stat.size}`);
    } catch (error) {
      notes.push(`${label} video HTTP check error: ${error.message}`);
    }
    const illustrations = project?.media?.illustrations || [];
    const times = options.frameTimes
      || [1.1, ...illustrations.slice(0, 5).map((item) => item.start + (item.end - item.start) * 0.65), Math.max(1, durationSec - 1.8)];
    frames = extractFrames(videoPath, times, label);
    for (const item of illustrations) {
      const motionFile = path.join(dataDir, 'media', 'projects', projectId, `motion-${item.shotId}.json`);
      let timeline = item.timeline || null;
      if (!timeline && fs.existsSync(motionFile)) {
        try { timeline = JSON.parse(fs.readFileSync(motionFile, 'utf8')); } catch { timeline = null; }
      }
      timelines.push({
        shotId: item.shotId, kind: item.kind || 'hand-drawn', template: item.template || null,
        start: item.start, end: item.end, elements: timeline?.elements?.length || 0,
        window: timeline?.window || null, motionFileBytes: fs.existsSync(motionFile) ? fs.statSync(motionFile).size : 0,
        timeline,
      });
    }
  } else {
    check(false, `${label} video missing at ${videoPath}`);
  }
  return {
    projectId, jobId, status: job?.status, elapsedMs,
    effectiveEnhancements: detail.data?.effectiveEnhancements || null,
    renderedWith: project?.media?.renderedWith || '',
    illustrationKinds: (project?.media?.illustrations || []).map((item) => item.kind || 'hand-drawn'),
    illustrationCount: project?.media?.illustrations?.length || 0,
    timingLine, warnings, motionLogs, video, frames, timelines,
    logsTail: (job?.logs || []).slice(-30),
  };
}

async function main() {
  const evidence = { generatedAt: new Date().toISOString(), ids: IDS, health: null, photoSmoke: null, noFaceSmoke: null, rehearsal: null, existingProject: null, failures: failuresOut, notes };
  if (!username || !password) throw new Error('missing admin credentials');
  const health = await request('GET', '/api/health');
  evidence.health = {
    status: health.status, ok: health.data?.ok, migrations: health.data?.db?.migrations,
    lipSync: health.data?.lipSync, animation: health.data?.animation,
    motionEngine: health.data?.motionEngine, storyboard: health.data?.storyboard,
  };
  const login = await request('POST', '/api/auth/login', { username, password });
  check(login.status === 200, `login status=${login.status}`);
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  const match = String(login.setCookie || '').match(/devflow_session=([^;]*)/);
  cookie = match && match[1] ? match[1] : '';
  csrf = login.data.csrfToken || '';

  const existing = await request('GET', `/api/projects/${EXISTING_PROJECT_ID}`);
  const existingOk = existing.status === 200 && existing.data?.project?.status === 'done' && existing.data.project.updatedAt === EXISTING_EXPECTED_UPDATED;
  check(existingOk, `existing project changed or missing: status=${existing.status} updatedAt=${existing.data?.project?.updatedAt}`);
  evidence.existingProject = {
    id: EXISTING_PROJECT_ID, status: existing.status,
    projectStatus: existing.data?.project?.status || null,
    updatedAt: existing.data?.project?.updatedAt || null,
    expectedUpdatedAt: EXISTING_EXPECTED_UPDATED, untouched: existingOk,
  };

  evidence.photoSmoke = await collect('photo', IDS.photo, { timeoutMs: 300_000, frameTimes: [0.8, 4.5] });
  check(evidence.photoSmoke.status === 'done', `photo smoke status=${evidence.photoSmoke.status}`);
  check(/口型同步 \d/.test(evidence.photoSmoke.timingLine), `photo timing lacks 口型同步: ${evidence.photoSmoke.timingLine}`);
  check(/Wav2Lip 照片口型/.test(evidence.photoSmoke.renderedWith), `photo renderedWith lacks Wav2Lip: ${evidence.photoSmoke.renderedWith}`);
  check(evidence.photoSmoke.video?.durationSec > 5, `photo video duration=${evidence.photoSmoke.video?.durationSec}`);
  check(!evidence.photoSmoke.warnings.some((w) => /口型同步失败|口型同步.*回退|未检测到正脸|run_failed|runner_failed/.test(w)), `photo smoke had lip-sync fallback warning: ${evidence.photoSmoke.warnings.filter((w) => /口型|正脸|runner/.test(w)).join(' | ')}`);
  const photoMessages = evidence.photoSmoke.logsTail.map((line) => line.message);
  evidence.photoSmoke.lipLines = [...new Set([
    ...evidence.photoSmoke.logsTail.map((line) => line.message).filter((m) => /口型|Wav2Lip|lip|唇/.test(m)),
    ...evidence.photoSmoke.warnings.filter((m) => /口型|正脸|lip/i.test(m)),
  ])];

  evidence.noFaceSmoke = await collect('noface', IDS.noface, { timeoutMs: 240_000, frameTimes: [1.0] });
  check(evidence.noFaceSmoke.status === 'done', `no-face smoke status=${evidence.noFaceSmoke.status}`);
  const noFaceText = [...evidence.noFaceSmoke.warnings, ...evidence.noFaceSmoke.logsTail.map((l) => l.message)].join('\n');
  check(/口型|人脸|face|no_face|未检测/i.test(noFaceText), 'no-face smoke lacks lip-sync/face fallback warning');
  check(!/Wav2Lip 照片口型/.test(evidence.noFaceSmoke.renderedWith), 'no-face smoke should not report Wav2Lip driver');

  evidence.rehearsal = await collect('rehearsal', IDS.rehearsal, { timeoutMs: 360_000 });
  check(evidence.rehearsal.status === 'done', `rehearsal status=${evidence.rehearsal.status}`);
  if (evidence.rehearsal.elapsedMs !== null) {
    check(evidence.rehearsal.elapsedMs <= 1_500_000, `rehearsal exceeded 25min AC15: ${evidence.rehearsal.elapsedMs}ms`);
  }
  check(/口型同步 \d/.test(evidence.rehearsal.timingLine), `rehearsal timing lacks 口型同步: ${evidence.rehearsal.timingLine}`);
  check(/Wav2Lip 照片口型/.test(evidence.rehearsal.renderedWith), `rehearsal renderedWith lacks Wav2Lip: ${evidence.rehearsal.renderedWith}`);
  check(evidence.rehearsal.illustrationKinds.includes('ppt-steps'), `rehearsal lacks ppt-steps: ${JSON.stringify(evidence.rehearsal.illustrationKinds)}`);
  check(evidence.rehearsal.illustrationKinds.includes('ppt-compare-cards'), `rehearsal lacks ppt-compare-cards: ${JSON.stringify(evidence.rehearsal.illustrationKinds)}`);
  check(evidence.rehearsal.illustrationCount >= 4, `rehearsal illustration count=${evidence.rehearsal.illustrationCount}`);
  check(evidence.rehearsal.video?.durationSec >= 40, `rehearsal video duration=${evidence.rehearsal.video?.durationSec}`);
  const motionFails = evidence.rehearsal.warnings.filter((message) => /分镜动效生成失败/.test(message));
  check(motionFails.length === 0, `rehearsal motion fallback warnings: ${motionFails.join(' | ')}`);
  const motionSummary = evidence.rehearsal.motionLogs.find((message) => /分镜动效已生成（\d+ 镜/.test(message)) || '';
  const motionMatch = motionSummary.match(/分镜动效已生成（(\d+) 镜/);
  check(Boolean(motionMatch) && Number(motionMatch[1]) === evidence.rehearsal.illustrationCount,
    `rehearsal motion count mismatch: log="${motionSummary}" illustrations=${evidence.rehearsal.illustrationCount}`);
  evidence.rehearsal.motionSummary = motionSummary;
  check(evidence.rehearsal.timelines.every((item) => item.elements > 0), 'every rehearsal illustration timeline has elements');
  const photoFrames = evidence.photoSmoke.frames.map((f) => ({ atSec: f.atSec, bytes: f.bytes, sha256: f.sha256 }));
  evidence.photoSmoke.framesMeta = photoFrames;

  const stripFrames = (block) => block && ({ ...block, frames: (block.frames || []).map(({ base64, ...rest }) => rest), timelines: undefined });
  const summary = {
    ids: IDS,
    health: evidence.health,
    photoSmoke: evidence.photoSmoke && {
      projectId: evidence.photoSmoke.projectId, jobId: evidence.photoSmoke.jobId, status: evidence.photoSmoke.status,
      elapsedMs: evidence.photoSmoke.elapsedMs, timingLine: evidence.photoSmoke.timingLine,
      renderedWith: evidence.photoSmoke.renderedWith, illustrationKinds: evidence.photoSmoke.illustrationKinds,
      video: evidence.photoSmoke.video, warnings: evidence.photoSmoke.warnings, lipLines: evidence.photoSmoke.lipLines,
      frames: photoFrames,
    },
    noFaceSmoke: evidence.noFaceSmoke && {
      projectId: evidence.noFaceSmoke.projectId, jobId: evidence.noFaceSmoke.jobId, status: evidence.noFaceSmoke.status,
      renderedWith: evidence.noFaceSmoke.renderedWith, warnings: evidence.noFaceSmoke.warnings,
      video: evidence.noFaceSmoke.video, frames: evidence.noFaceSmoke.frames.map(({ base64, ...rest }) => rest),
    },
    rehearsal: evidence.rehearsal && {
      projectId: evidence.rehearsal.projectId, jobId: evidence.rehearsal.jobId, status: evidence.rehearsal.status,
      elapsedMs: evidence.rehearsal.elapsedMs, timingLine: evidence.rehearsal.timingLine,
      renderedWith: evidence.rehearsal.renderedWith, illustrationKinds: evidence.rehearsal.illustrationKinds,
      illustrationCount: evidence.rehearsal.illustrationCount, motionSummary: evidence.rehearsal.motionSummary,
      video: evidence.rehearsal.video, warnings: evidence.rehearsal.warnings,
      frames: evidence.rehearsal.frames.map(({ base64, ...rest }) => rest),
      timelines: evidence.rehearsal.timelines.map(({ timeline, ...rest }) => rest),
    },
    existingProject: evidence.existingProject,
    failures: failuresOut,
    notes,
  };
  const encoded = zlib.gzipSync(Buffer.from(JSON.stringify(evidence), 'utf8'), { level: 9 }).toString('base64');
  console.log('T50A_EVIDENCE_B64_BEGIN');
  for (let offset = 0; offset < encoded.length; offset += 1800) {
    console.log(`T50A_B64:${encoded.slice(offset, offset + 1800)}`);
  }
  console.log('T50A_EVIDENCE_B64_END');
  console.log(`T50A_SUMMARY=${JSON.stringify(summary)}`);
  if (failuresOut.length) {
    console.error(`[t50a-collect] FAILED: ${failuresOut.join(' | ')}`);
    process.exitCode = 1;
  } else {
    log('all collected T-50a checks passed');
  }
}

main().catch((error) => {
  console.error(`[t50a-collect] ERROR: ${error?.message || error}`);
  process.exit(1);
});
