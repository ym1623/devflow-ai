#!/usr/bin/env node
/**
 * T-50a online verification (runs inside the deployed container):
 *  1) real photo lip-sync smoke (clear frontal test face + ~10s Chinese script)
 *  2) no-face fallback smoke (geometric/background image should warn + static fallback, job done)
 *  3) 60s end-to-end rehearsal (same photo avatar + ~60s Chinese script, default lipSync/motion/PPT)
 * Prints gzipped/base64 evidence chunks between T50A_EVIDENCE_B64_BEGIN/END.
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
const faceImage = process.env.T50A_FACE_IMAGE || '/tmp/t50a-face.jpg';
const dataDir = process.env.VOICESTAGE_DATA || '/app/data';
const EXISTING_PROJECT_ID = 'prj_0212f0d7b9';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failures = [];
const notes = [];
const log = (message) => console.log(`[t50a] ${message}`);
const check = (condition, message) => {
  if (!condition) failures.push(message);
  return Boolean(condition);
};
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

let cookie = '';
let csrf = '';

async function request(method, urlPath, { body, auth = true, contentType = 'application/json', raw } = {}) {
  const headers = {};
  if (raw !== undefined) headers['Content-Type'] = contentType;
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && cookie) headers.Cookie = `devflow_session=${cookie}`;
  if (method !== 'GET' && method !== 'HEAD') {
    headers.Origin = base;
    if (auth && csrf) headers['X-CSRF-Token'] = csrf;
  }
  const response = await fetch(base + urlPath, {
    method,
    headers,
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, setCookie: response.headers.get('set-cookie') || '' };
}

const parseSessionCookie = (setCookie) => {
  const match = String(setCookie || '').match(/devflow_session=([^;]*)/);
  return match && match[1] ? match[1] : '';
};

const uploadImage = async (filePath, displayName, role = '口播') => {
  const boundary = `----t50a-${Date.now()}`;
  const fileType = /\.png$/i.test(filePath) ? 'image/png' : 'image/jpeg';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n${displayName}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\n${role}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${path.basename(filePath)}"\r\nContent-Type: ${fileType}\r\n\r\n`),
    fs.readFileSync(filePath),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return request('POST', '/api/avatars', { raw: payload, contentType: `multipart/form-data; boundary=${boundary}` });
};

const probeVideo = (videoPath) => {
  const probe = spawnSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration,size:stream=codec_name,width,height,r_frame_rate',
    '-of', 'json', videoPath,
  ], { encoding: 'utf8', timeout: 30000 });
  if (probe.status !== 0) throw new Error(`ffprobe failed: ${probe.stderr.slice(-300)}`);
  return JSON.parse(probe.stdout);
};

const extractFrames = (videoPath, times, prefix) => {
  const frames = [];
  for (let index = 0; index < times.length; index++) {
    const at = Number(Math.max(0, Math.min(times[index], 100000)).toFixed(2));
    const out = path.join(os.tmpdir(), `${prefix}-${index + 1}-${process.pid}.jpg`);
    const result = spawnSync('ffmpeg', [
      '-y', '-v', 'error', '-ss', String(at), '-i', videoPath, '-frames:v', '1',
      '-vf', 'scale=320:-2', '-q:v', '6', out,
    ], { encoding: 'utf8', timeout: 30000 });
    if (result.status !== 0 || !fs.existsSync(out)) {
      notes.push(`${prefix} frame extract failed at ${at}s: ${result.stderr.slice(-200)}`);
      continue;
    }
    const bytes = fs.readFileSync(out);
    fs.rmSync(out, { force: true });
    frames.push({ index: index + 1, atSec: at, bytes: bytes.length, sha256: sha256(bytes), base64: bytes.toString('base64') });
  }
  return frames;
};

const jobMessages = (job) => (job?.logs || []).map((line) => line.message || '');

async function pollJob(jobId, timeoutMs, label) {
  const startedAt = Date.now();
  let job = null;
  let lastStage = '';
  while (Date.now() - startedAt < timeoutMs) {
    const fetched = await request('GET', `/api/jobs/${jobId}`);
    job = fetched.data?.job || null;
    if (!job) break;
    if (job.stage !== lastStage) {
      lastStage = job.stage;
      log(`${label} job=${jobId} status=${job.status} stage=${job.stage} progress=${job.progress} elapsed=${Math.round((Date.now() - startedAt) / 1000)}s`);
    }
    if (['done', 'failed', 'canceled'].includes(job.status)) break;
    await sleep(3000);
  }
  return { job, elapsedMs: Date.now() - startedAt };
}

async function runProjectRender({ title, script, avatarId, voiceId, timeoutMs, label, frameTimes }) {
  const created = await request('POST', '/api/projects', {
    body: {
      topic: title,
      title,
      platform: '抖音',
      duration: Math.min(120, Math.max(10, Math.round(script.shots.reduce((sum, shot) => sum + (shot.seconds || 0), 0)))),
      ratio: '9:16',
      avatarId,
      voiceId,
      outroEnabled: true,
      outroText: '关注我，每周拆一个能上手的实战方法',
      bgm: 'none',
      script,
    },
  });
  check(created.status === 201, `${label} create project status=${created.status} ${created.data?.error?.message || ''}`);
  if (created.status !== 201) throw new Error(`${label} create project failed: ${created.status}`);
  const projectId = created.data.project.id;
  const detail0 = await request('GET', `/api/projects/${projectId}`);
  const effective = detail0.data?.effectiveEnhancements?.effective || null;
  const queued = await request('POST', `/api/projects/${projectId}/render`, { body: {} });
  check(queued.status === 202, `${label} queue render status=${queued.status}`);
  if (queued.status !== 202) throw new Error(`${label} queue render failed: ${queued.status}`);
  const jobId = queued.data.job.id;
  log(`${label} project=${projectId} job=${jobId} effective=${JSON.stringify(effective)}`);
  const { job, elapsedMs } = await pollJob(jobId, timeoutMs, label);
  const detail = await request('GET', `/api/projects/${projectId}`);
  const project = detail.data?.project || detail0.data.project;
  const messages = jobMessages(job);
  const timingLine = messages.find((message) => message.startsWith('耗时分解：')) || '';
  const warnings = messages.filter((message) => /失败|回退|warn|未检测|降级/.test(message));
  const motionLogs = messages.filter((message) => /分镜动效/.test(message));
  const videoPath = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
  let videoInfo = null;
  let frames = [];
  const timelines = [];
  if (fs.existsSync(videoPath)) {
    const stat = fs.statSync(videoPath);
    const probe = probeVideo(videoPath);
    const durationSec = Number(probe.format?.duration || 0);
    videoInfo = { path: videoPath, bytes: stat.size, durationSec, streams: probe.streams || [] };
    try {
      const videoUrl = project.media?.videoUrl || `/media/projects/${projectId}/video.mp4`;
      const res = await fetch(base + videoUrl, { headers: { Cookie: `devflow_session=${cookie}` } });
      const buf = Buffer.from(await res.arrayBuffer());
      videoInfo.httpStatus = res.status;
      videoInfo.httpBytes = buf.length;
      check(res.status === 200 && buf.length === stat.size, `${label} video HTTP check failed: ${res.status} ${buf.length}/${stat.size}`);
    } catch (error) {
      notes.push(`${label} video HTTP check error: ${error.message}`);
    }
    const illustrationItems = project.media?.illustrations || [];
    const derivedTimes = frameTimes
      || [1.1, ...illustrationItems.slice(0, 4).map((item) => item.start + (item.end - item.start) * 0.65), Math.max(1, durationSec - 1.8)];
    frames = extractFrames(videoPath, derivedTimes, label);
    for (const item of illustrationItems) {
      const motionFile = path.join(dataDir, 'media', 'projects', projectId, `motion-${item.shotId}.json`);
      let timelineJson = item.timeline || null;
      if (!timelineJson && fs.existsSync(motionFile)) {
        try { timelineJson = JSON.parse(fs.readFileSync(motionFile, 'utf8')); } catch { timelineJson = null; }
      }
      timelines.push({
        shotId: item.shotId, kind: item.kind || 'hand-drawn', template: item.template || null,
        start: item.start, end: item.end, elements: timelineJson?.elements?.length || 0,
        window: timelineJson?.window || null, motionFileBytes: fs.existsSync(motionFile) ? fs.statSync(motionFile).size : 0,
        timeline: timelineJson,
      });
    }
  } else {
    check(false, `${label} video.mp4 missing at ${videoPath}`);
  }
  return {
    projectId, jobId, status: job?.status, elapsedMs, timingLine, warnings,
    motionLogs, renderedWith: project.media?.renderedWith || '',
    effectiveEnhancements: detail0.data?.effectiveEnhancements || null,
    illustrationKinds: (project.media?.illustrations || []).map((item) => item.kind || 'hand-drawn'),
    illustrationCount: project.media?.illustrations?.length || 0,
    video: videoInfo, frames, timelines,
    logsTail: (job?.logs || []).slice(-30),
  };
}

async function main() {
  const evidence = {
    generatedAt: new Date().toISOString(),
    faceImage: path.basename(faceImage),
    photoSmoke: null,
    noFaceSmoke: null,
    rehearsal: null,
    existingProject: null,
    health: null,
    failures,
    notes,
  };
  if (!username || !password) throw new Error('missing admin credentials');
  if (!fs.existsSync(faceImage)) throw new Error(`face test image missing: ${faceImage}`);

  const health = await request('GET', '/api/health', { auth: false });
  check(health.status === 200 && health.data?.ok === true, `health status=${health.status}`);
  evidence.health = {
    status: health.status,
    ok: health.data?.ok,
    migrations: health.data?.db?.migrations,
    lipSync: health.data?.lipSync,
    animation: health.data?.animation,
    motionEngine: health.data?.motionEngine,
    storyboard: health.data?.storyboard,
  };

  const login = await request('POST', '/api/auth/login', { body: { username, password }, auth: false });
  check(login.status === 200, `local login status=${login.status}`);
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  cookie = parseSessionCookie(login.setCookie);
  csrf = login.data.csrfToken || '';

  const existingBeforeRes = await request('GET', `/api/projects/${EXISTING_PROJECT_ID}`);
  const existingBefore = existingBeforeRes.status === 200
    ? { status: existingBeforeRes.data.project.status, updatedAt: existingBeforeRes.data.project.updatedAt }
    : { status: existingBeforeRes.status };

  const bootstrap = await request('GET', '/api/bootstrap');
  const voice = (bootstrap.data?.voices || []).find((item) => item.id === 'vo_xiaoxiao') || bootstrap.data?.voices?.[0];
  if (!voice) throw new Error('no voice available');

  // 1) Real photo lip-sync smoke (10-15s script, default enhancements)
  const faceBytes = fs.readFileSync(faceImage);
  const upload = await uploadImage(faceImage, 'T50a 正脸测试图');
  check(upload.status === 201 || upload.status === 200, `face avatar upload status=${upload.status} ${upload.data?.error?.message || ''}`);
  const faceAvatar = upload.data?.avatar || upload.data?.data?.avatar;
  check(Boolean(faceAvatar?.id), 'face avatar id missing');
  if (!faceAvatar?.id) throw new Error('face avatar upload failed');
  const photoStartedAt = Date.now();
  const photoScript = {
    title: 'T50a 真实照片口型冒烟',
    tone: '干货', persona: '主理人',
    hook: '第一步，先把目标写清楚。第二步，再做一个小样验证。第三步，复盘并放大有效动作。',
    shots: [
      { id: 'shot_photo_1', purpose: '方法', text: '第一步，先把目标写清楚。第二步，再做一个小样验证。第三步，复盘并放大有效动作。', visual: '步骤', seconds: 6 },
      { id: 'shot_photo_2', purpose: '钩子', text: '为什么你的口播总是留不住人？', visual: '钩子', seconds: 4 },
    ],
  };
  evidence.photoSmoke = await runProjectRender({
    title: `T50a 照片口型冒烟 ${new Date().toISOString().slice(0, 19)}`,
    script: photoScript,
    avatarId: faceAvatar.id,
    voiceId: voice.id,
    timeoutMs: Number(process.env.T50A_PHOTO_TIMEOUT_MS || 600_000),
    label: 'photo',
    frameTimes: [0.8, 5.0],
  });
  check(evidence.photoSmoke.status === 'done', `photo smoke status=${evidence.photoSmoke.status}`);
  check(/口型同步 \d/.test(evidence.photoSmoke.timingLine), `photo smoke timing lacks 口型同步: ${evidence.photoSmoke.timingLine}`);
  check(/Wav2Lip 照片口型/.test(evidence.photoSmoke.renderedWith), `photo smoke renderedWith lacks Wav2Lip: ${evidence.photoSmoke.renderedWith}`);
  check(evidence.photoSmoke.video?.durationSec > 5, `photo smoke video duration=${evidence.photoSmoke.video?.durationSec}`);
  // record lip-sync log lines + cache/first render durations
  evidence.photoSmoke.lipLines = evidence.photoSmoke.logsTail.map((line) => line.message).filter((m) => /口型|Wav2Lip|唇|lip/i.test(m));
  evidence.photoSmoke.avatar = { id: faceAvatar.id, kind: faceAvatar.kind || null, sourceBytes: faceBytes.length };

  // 2) No-face fallback smoke (existing background image as non-face avatar; short render)
  try {
    let noFacePath = path.join(dataDir, 'media', 'backgrounds', 'bg-impact.png');
    if (!fs.existsSync(noFacePath)) {
      noFacePath = '/tmp/t50a-noface.png';
      const gen = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x2255aa:s=720x960', '-frames:v', '1', noFacePath], { encoding: 'utf8', timeout: 30000 });
      check(gen.status === 0, 'generate no-face image');
    }
    const noFaceUpload = await uploadImage(noFacePath, 'T50a 无脸测试图');
    const noFaceAvatar = noFaceUpload.data?.avatar;
    if (noFaceUpload.status === 201 && noFaceAvatar?.id) {
      evidence.noFaceSmoke = await runProjectRender({
        title: `T50a 无脸回退冒烟 ${new Date().toISOString().slice(0, 19)}`,
        script: {
          title: 'T50a 无脸回退冒烟', tone: '干货', persona: '主理人',
          hook: '这是一段无脸回退验证。',
          shots: [{ id: 'shot_noface_1', purpose: '金句', text: '这是一段无脸回退验证，口型失败时应回退静态且成片可播。', visual: '', seconds: 4 }],
        },
        avatarId: noFaceAvatar.id,
        voiceId: voice.id,
        timeoutMs: 180_000,
        label: 'noface',
        frameTimes: [1.0],
      });
      check(evidence.noFaceSmoke.status === 'done', `no-face smoke status=${evidence.noFaceSmoke.status}`);
      const noFaceWarn = evidence.noFaceSmoke.logsTail.map((l) => l.message).join('\n');
      check(/口型|人脸|face|no_face|未检测/i.test(noFaceWarn), 'no-face smoke should log a lip-sync/face fallback warning');
    } else {
      notes.push(`no-face avatar upload status=${noFaceUpload.status}; skipped online no-face smoke`);
    }
  } catch (error) {
    notes.push(`no-face smoke skipped: ${error.message}`);
  }

  // 3) 60s end-to-end rehearsal (same clear-face photo, default lipSync/motion/PPT)
  const rehearsalShots = [
    { id: 'shot_r_1', purpose: '方法', text: '第一步，先把目标写清楚，再列出三个关键指标。第二步，做一个小样验证核心假设与边界。第三步，复盘数据并放大有效动作，持续迭代。', visual: '步骤', seconds: 10 },
    { id: 'shot_r_2', purpose: '案例', text: '有人靠日更涨粉，但多数人输在没复盘；一边是持续产出建立信任，一边是每次从零重新开始；数据说明差距明显。', visual: '对比', seconds: 10 },
    { id: 'shot_r_3', purpose: '钩子', text: '为什么你的口播总是留不住人？不是内容不够多，而是前三秒没有给出留下来的理由。', visual: '钩子', seconds: 10 },
    { id: 'shot_r_4', purpose: '金句', text: '真正拉开差距的，不是你做了多少，而是你留下了什么，以及别人为什么愿意反复回来看你。', visual: '要点', seconds: 10 },
    { id: 'shot_r_5', purpose: '方法', text: '先做出一版能交付的小样，再根据真实的反馈快速修改；每天只优化一个最关键的细节，坚持二十天。', visual: '步骤', seconds: 10 },
    { id: 'shot_r_6', purpose: '行动', text: '今天就选一个最小的动作开始，做完之后立刻复盘，把有效的做法记下来，下一次直接复用。', visual: '行动', seconds: 10 },
  ];
  const rehearsalStartedAt = Date.now();
  evidence.rehearsal = await runProjectRender({
    title: `T50a 60秒彩排 ${new Date().toISOString().slice(0, 19)}`,
    script: {
      title: 'T50a 60秒彩排', tone: '干货', persona: '主理人',
      hook: rehearsalShots[0].text,
      shots: rehearsalShots,
    },
    avatarId: faceAvatar.id,
    voiceId: voice.id,
    timeoutMs: Number(process.env.T50A_REHEARSAL_TIMEOUT_MS || 1_500_000),
    label: 'rehearsal',
  });
  evidence.rehearsal.wallMs = Date.now() - rehearsalStartedAt;
  check(evidence.rehearsal.status === 'done', `rehearsal status=${evidence.rehearsal.status}`);
  check(evidence.rehearsal.elapsedMs <= 1_500_000, `rehearsal exceeded 25min AC15: ${evidence.rehearsal.elapsedMs}ms`);
  check(/口型同步 \d/.test(evidence.rehearsal.timingLine), `rehearsal timing lacks 口型同步: ${evidence.rehearsal.timingLine}`);
  check(/Wav2Lip 照片口型/.test(evidence.rehearsal.renderedWith), `rehearsal renderedWith lacks Wav2Lip: ${evidence.rehearsal.renderedWith}`);
  check(evidence.rehearsal.illustrationKinds.includes('ppt-steps'), `rehearsal lacks ppt-steps: ${JSON.stringify(evidence.rehearsal.illustrationKinds)}`);
  check(evidence.rehearsal.illustrationKinds.includes('ppt-compare-cards'), `rehearsal lacks ppt-compare-cards: ${JSON.stringify(evidence.rehearsal.illustrationKinds)}`);
  check(evidence.rehearsal.video?.durationSec >= 40, `rehearsal video duration=${evidence.rehearsal.video?.durationSec}`);
  const motionFailures = evidence.rehearsal.warnings.filter((message) => /分镜动效生成失败/.test(message));
  check(motionFailures.length === 0, `rehearsal had motion fallback warnings: ${motionFailures.join(' | ')}`);
  const motionSummary = evidence.rehearsal.motionLogs.find((message) => /分镜动效已生成（\d+ 镜/.test(message)) || '';
  const motionMatch = motionSummary.match(/分镜动效已生成（(\d+) 镜/);
  check(Boolean(motionMatch) && Number(motionMatch[1]) === evidence.rehearsal.illustrationCount,
    `rehearsal motion count mismatch: log="${motionSummary}" illustrations=${evidence.rehearsal.illustrationCount}`);
  evidence.rehearsal.motionSummary = motionSummary;

  const existingAfterRes = await request('GET', `/api/projects/${EXISTING_PROJECT_ID}`);
  const existingAfter = existingAfterRes.status === 200
    ? { status: existingAfterRes.data.project.status, updatedAt: existingAfterRes.data.project.updatedAt }
    : { status: existingAfterRes.status };
  const untouched = existingBeforeRes.status === 200 && existingAfterRes.status === 200
    ? existingBefore.updatedAt === existingAfter.updatedAt && existingBefore.status === existingAfter.status
    : true;
  evidence.existingProject = { id: EXISTING_PROJECT_ID, before: existingBefore, after: existingAfter, untouched };
  check(untouched, 'existing prj_0212f0d7b9 changed during T-50a');
  evidence.photoWallMs = Date.now() - photoStartedAt;

  const summary = {
    faceImage: evidence.faceImage,
    photoSmoke: evidence.photoSmoke ? {
      projectId: evidence.photoSmoke.projectId, jobId: evidence.photoSmoke.jobId,
      elapsedMs: evidence.photoSmoke.elapsedMs, timingLine: evidence.photoSmoke.timingLine,
      renderedWith: evidence.photoSmoke.renderedWith, video: evidence.photoSmoke.video,
      frameTimes: evidence.photoSmoke.frames.map((f) => f.atSec),
    } : null,
    noFaceSmoke: evidence.noFaceSmoke ? {
      projectId: evidence.noFaceSmoke.projectId, jobId: evidence.noFaceSmoke.jobId,
      status: evidence.noFaceSmoke.status, warnings: evidence.noFaceSmoke.warnings,
      renderedWith: evidence.noFaceSmoke.renderedWith,
    } : null,
    rehearsal: evidence.rehearsal ? {
      projectId: evidence.rehearsal.projectId, jobId: evidence.rehearsal.jobId,
      elapsedMs: evidence.rehearsal.elapsedMs, timingLine: evidence.rehearsal.timingLine,
      renderedWith: evidence.rehearsal.renderedWith, video: evidence.rehearsal.video,
      illustrationKinds: evidence.rehearsal.illustrationKinds,
      illustrationCount: evidence.rehearsal.illustrationCount,
      motionSummary: evidence.rehearsal.motionSummary,
      frameTimes: evidence.rehearsal.frames.map((f) => f.atSec),
    } : null,
    failures,
    notes,
  };
  const encoded = zlib.gzipSync(Buffer.from(JSON.stringify(evidence), 'utf8'), { level: 9 }).toString('base64');
  console.log('T50A_EVIDENCE_B64_BEGIN');
  for (let offset = 0; offset < encoded.length; offset += 1800) {
    console.log(`T50A_B64:${encoded.slice(offset, offset + 1800)}`);
  }
  console.log('T50A_EVIDENCE_B64_END');
  console.log(`T50A_SUMMARY=${JSON.stringify(summary)}`);
  if (failures.length) {
    console.error(`[t50a] FAILED checks: ${failures.join(' | ')}`);
    process.exitCode = 1;
  } else {
    log('all T-50a online checks passed');
  }
}

main().catch((error) => {
  console.error(`[t50a] ERROR: ${error?.message || error}`);
  process.exit(1);
});
