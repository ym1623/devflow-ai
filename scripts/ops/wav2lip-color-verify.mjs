#!/usr/bin/env node
/** Online Wav2Lip color hotfix verification (runs inside deployed container). */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

const port = Number(process.env.PORT || 8787);
let base = `http://127.0.0.1:${port}`;
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const dataDir = process.env.VOICESTAGE_DATA || '/app/data';
const work = process.env.WAV2LIP_VERIFY_WORK || '/tmp/wav2lip-color-verify';
const modelsDir = '/app/data/models/wav2lip-onnx-hq';
const EXISTING = ['prj_119a022d28', 'prj_0212f0d7b9'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[wav2lip-color-verify] ${m}`);
const failures = [];
const check = (ok, m) => { if (!ok) failures.push(m); return Boolean(ok); };
const sha = (b) => createHash('sha256').update(b).digest('hex');
let cookie = '';
let csrf = '';

async function request(method, urlPath, { body, raw, contentType } = {}) {
  const headers = {};
  if (raw !== undefined) headers['Content-Type'] = contentType;
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = `devflow_session=${cookie}`;
  if (method !== 'GET' && method !== 'HEAD') {
    headers.Origin = base;
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  let res = null;
  let lastError = null;
  for (let attempt = 0; attempt < 4 && !res; attempt++) {
    try {
      res = await fetch(base + urlPath, { method, headers, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(600 * (attempt + 1));
    }
  }
  if (!res) {
    const cause = lastError?.cause?.code || lastError?.cause?.message || lastError?.message || String(lastError);
    throw new Error(`${method} ${urlPath} fetch failed (${cause})`);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') || '' };
}

async function uploadImage(filePath, name, role = '口播') {
  const boundary = `----w2l-${Date.now()}`;
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n${name}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\n${role}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${path.basename(filePath)}"\r\nContent-Type: image/jpeg\r\n\r\n`),
    fs.readFileSync(filePath),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return request('POST', '/api/avatars', { raw: payload, contentType: `multipart/form-data; boundary=${boundary}` });
}

const probe = (video) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_name,width,height,r_frame_rate', '-of', 'json', video], { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0) throw new Error(r.stderr.slice(-300));
  return JSON.parse(r.stdout);
};

const frame = (video, at, label, width = 480) => {
  const out = path.join(work, `${label}.jpg`);
  const args = ['-y', '-v', 'error'];
  if (!/\.(jpe?g|png|webp)$/i.test(video)) args.push('-ss', String(Number(at.toFixed(2))));
  args.push('-i', video, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '2', out);
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0 || !fs.existsSync(out)) return { label, at: Number(at.toFixed(2)), error: r.stderr.slice(-200) };
  const bytes = fs.readFileSync(out);
  return { label, at: Number(at.toFixed(2)), bytes: bytes.length, sha256: sha(bytes), base64: bytes.toString('base64') };
};

async function main() {
  if (!username || !password) throw new Error('missing admin credentials');
  const facePath = path.join(work, 'face.jpg');
  const audioPath = path.join(work, 'audio_2s.wav');
  if (!fs.existsSync(facePath) || !fs.existsSync(audioPath)) throw new Error('missing face/audio input copies');
  const candidates = [...new Set([`http://127.0.0.1:${port}`, `http://127.0.0.1:${port === 8787 ? 8121 : 8787}`, 'http://127.0.0.1:8787', 'http://127.0.0.1:8121'])];
  let chosen = '';
  let lastError = null;
  for (const candidate of candidates) {
    for (let attempt = 0; attempt < 4 && !chosen; attempt++) {
      try {
        const probeRes = await fetch(`${candidate}/api/health`, { signal: AbortSignal.timeout(5000) });
        if (probeRes.ok) { chosen = candidate; break; }
        lastError = new Error(`health status ${probeRes.status}`);
      } catch (error) {
        lastError = error;
        await sleep(800);
      }
    }
    if (chosen) break;
  }
  if (!chosen) throw new Error(`health probe failed on ${candidates.join(',')}: ${lastError?.cause?.code || lastError?.message || lastError}`);
  base = chosen;
  log(`api base=${base} (PORT env=${process.env.PORT || ''})`);
  const health = await request('GET', '/api/health');
  log(`health status=${health.status}`);
  const login = await request('POST', '/api/auth/login', { body: { username, password }, auth: false });
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  log('login ok');
  cookie = (String(login.setCookie || '').match(/devflow_session=([^;]*)/) || [])[1] || '';
  csrf = login.data.csrfToken || '';
  const bootstrap = await request('GET', '/api/bootstrap');
  const voice = (bootstrap.data?.voices || []).find((v) => v.id === 'vo_xiaoxiao') || bootstrap.data?.voices?.[0];
  if (!voice) throw new Error('no voice in bootstrap');
  const beforeProjects = {};
  for (const id of EXISTING) {
    const r = await request('GET', `/api/projects/${id}`);
    beforeProjects[id] = r.status === 200 ? { status: r.data.project.status, updatedAt: r.data.project.updatedAt } : { status: r.status };
  }

  // 1) Exact 2s runner A/B after frame (same input & 1.2s sample as before).
  const runnerOut = path.join(work, 'after_2s.mp4');
  const runWork = path.join(work, 'after-work');
  fs.mkdirSync(runWork, { recursive: true });
  const runner = spawnSync('python3', [
    '/app/backend/engines/wav2lip_onnx_runner.py',
    '--image', facePath, '--audio', audioPath, '--out', runnerOut,
    '--work', runWork, '--models-dir', modelsDir, '--max-side', '1280',
  ], { encoding: 'utf8', timeout: 300000 });
  check(runner.status === 0, `fixed runner failed (${runner.status}): ${runner.stderr.slice(-300)}`);
  let afterFrame = null;
  let runnerInfo = { returnCode: runner.status, stderrTail: (runner.stderr || '').slice(-300) };
  if (runner.status === 0 && fs.existsSync(runnerOut)) {
    const p = probe(runnerOut);
    runnerInfo = {
      ...runnerInfo, bytes: fs.statSync(runnerOut).size,
      durationSec: Number(p.format?.duration || 0),
      streams: p.streams || [],
    };
    afterFrame = frame(runnerOut, 1.2, 'after_frame_2s');
  }
  check(Boolean(afterFrame && afterFrame.base64), 'after 1.2s frame missing');

  // 2) Independent 2s photo lip-sync project through the real API render queue.
  const upload = await uploadImage(facePath, 'Wav2Lip 颜色热修复核');
  check(upload.status === 201 || upload.status === 200, `face upload status=${upload.status}`);
  const avatar = upload.data?.avatar;
  if (!avatar?.id) throw new Error('face avatar upload failed');
  const title = `Wav2Lip 颜色热修复核 ${new Date().toISOString().slice(0, 19)}`;
  const shot = { id: 'shot_color_verify', purpose: '金句', text: '大家好，口型颜色修复验证。', visual: '正面', seconds: 3 };
  const created = await request('POST', '/api/projects', {
    body: {
      topic: title, title, platform: '抖音', duration: 10, ratio: '9:16',
      avatarId: avatar.id, voiceId: voice.id, outroEnabled: false, bgm: 'none',
      script: { title, tone: '干货', persona: '主理人', hook: shot.text, shots: [shot] },
    },
  });
  check(created.status === 201, `create project status=${created.status} ${created.data?.error?.message || ''}`);
  if (created.status !== 201) throw new Error('create project failed');
  const projectId = created.data.project.id;
  const detail0 = await request('GET', `/api/projects/${projectId}`);
  const effective = detail0.data?.effectiveEnhancements || null;
  const queued = await request('POST', `/api/projects/${projectId}/render`, { body: {} });
  check(queued.status === 202, `queue render status=${queued.status}`);
  if (queued.status !== 202) throw new Error('queue render failed');
  const jobId = queued.data.job.id;
  log(`verify project=${projectId} job=${jobId} effective=${JSON.stringify(effective)}`);
  const started = Date.now();
  let job = null;
  let lastStage = '';
  while (Date.now() - started < 240_000) {
    const fetched = await request('GET', `/api/jobs/${jobId}`);
    job = fetched.data?.job || null;
    if (job && job.stage !== lastStage) {
      lastStage = job.stage;
      log(`job=${jobId} status=${job.status} stage=${job.stage} progress=${job.progress} elapsed=${Math.round((Date.now() - started) / 1000)}s`);
    }
    if (job && ['done', 'failed', 'canceled'].includes(job.status)) break;
    await sleep(2000);
  }
  const wallMs = Date.now() - started;
  const detail = await request('GET', `/api/projects/${projectId}`);
  const project = detail.data?.project;
  const messages = (job?.logs || []).map((l) => l.message || '');
  const timingLine = messages.find((m) => m.startsWith('耗时分解：')) || '';
  const warnings = messages.filter((m) => /失败|回退|warn|未检测|降级/.test(m));
  const renderedWith = project?.media?.renderedWith || '';
  const videoPath = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
  let videoInfo = null;
  let projectFrames = [];
  if (fs.existsSync(videoPath)) {
    const stat = fs.statSync(videoPath);
    const p = probe(videoPath);
    const durationSec = Number(p.format?.duration || 0);
    videoInfo = { bytes: stat.size, durationSec, streams: p.streams || [] };
    const videoUrl = project.media?.videoUrl || `/media/projects/${projectId}/video.mp4`;
    const res = await fetch(base + videoUrl, { headers: { Cookie: `devflow_session=${cookie}` } });
    const buf = Buffer.from(await res.arrayBuffer());
    videoInfo.httpStatus = res.status;
    videoInfo.httpBytes = buf.length;
    check(res.status === 200 && buf.length === stat.size, `video HTTP mismatch ${res.status} ${buf.length}/${stat.size}`);
    projectFrames = [frame(videoPath, Math.max(0.4, durationSec * 0.35), 'project_frame_1'), frame(videoPath, Math.max(0.6, durationSec * 0.65), 'project_frame_2')];
  } else {
    check(false, `project video missing at ${videoPath}`);
  }
  check(job?.status === 'done', `job status=${job?.status}`);
  check(/口型同步 \d/.test(timingLine), `timing lacks 口型同步: ${timingLine}`);
  check(/Wav2Lip 照片口型/.test(renderedWith), `renderedWith lacks Wav2Lip: ${renderedWith}`);
  check(!warnings.some((w) => /口型同步失败|回退|异常/.test(w)), `unexpected lip-sync fallback warn: ${warnings.join(' | ')}`);

  const afterProjects = {};
  for (const id of EXISTING) {
    const r = await request('GET', `/api/projects/${id}`);
    afterProjects[id] = r.status === 200 ? { status: r.data.project.status, updatedAt: r.data.project.updatedAt } : { status: r.status };
  }
  for (const id of EXISTING) {
    const b = beforeProjects[id];
    const a = afterProjects[id];
    // If PM starts the final render after our snapshot, status may legitimately be rendering;
    // require that input metadata (updatedAt) is not changed by our verification unless PM changed it.
    if (b.updatedAt && a.updatedAt) check(b.updatedAt === a.updatedAt, `existing project ${id} updatedAt changed: ${b.updatedAt} -> ${a.updatedAt}`);
  }

  const sourceFrame = frame(facePath, 0, 'source_face', 480);
  const images = {
    'source_face.jpg': sourceFrame.base64,
    'after_frame_2s.jpg': afterFrame?.base64,
    'project_frame_1.jpg': projectFrames[0]?.base64,
    'project_frame_2.jpg': projectFrames[1]?.base64,
  };
  const summary = {
    generatedAt: new Date().toISOString(),
    projectId, jobId, jobStatus: job?.status, wallMs,
    timingLine, renderedWith, effective, warnings,
    video: videoInfo, runner: runnerInfo,
    frames: [afterFrame, ...projectFrames].map(({ base64, ...rest }) => rest || null),
    health: {
      status: health.status, ok: health.data?.ok, migrations: health.data?.db?.migrations,
      lipSync: health.data?.lipSync, animation: health.data?.animation,
      motionEngine: health.data?.motionEngine, storyboard: health.data?.storyboard,
    },
    existingProjects: EXISTING.map((id) => ({ id, before: beforeProjects[id], after: afterProjects[id] })),
    failures,
  };
  const encoded = zlib.gzipSync(Buffer.from(JSON.stringify({ summary, images }), 'utf8'), { level: 9 }).toString('base64');
  console.log('WAV2LIP_AFTER_B64_BEGIN');
  for (let o = 0; o < encoded.length; o += 1800) console.log(`WAV2LIP_AFTER_B64:${encoded.slice(o, o + 1800)}`);
  console.log('WAV2LIP_AFTER_B64_END');
  console.log(`WAV2LIP_AFTER_SUMMARY=${JSON.stringify(summary)}`);
  if (failures.length) { console.error(`[wav2lip-color-verify] FAILED: ${failures.join(' | ')}`); process.exitCode = 1; }
  else log('all color hotfix online checks passed');
}

main().catch((e) => { console.error(`[wav2lip-color-verify] ERROR: ${e?.message || e}`); process.exit(1); });
