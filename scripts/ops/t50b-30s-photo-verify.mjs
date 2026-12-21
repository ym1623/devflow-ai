#!/usr/bin/env node
/** T-50 AC15 30s photo lip-sync online smoke (3 shots: steps/compare/hook). */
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
const faceImage = process.env.T50B_FACE_IMAGE || '/tmp/t50b-face.jpg';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (m) => console.log(`[t50b-30s] ${m}`);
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

async function uploadFace() {
  const boundary = `----t50b-${Date.now()}`;
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nT50b 30秒正脸测试\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\n口播\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="t50b-face.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
    fs.readFileSync(faceImage),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return request('POST', '/api/avatars', { raw: payload, contentType: `multipart/form-data; boundary=${boundary}` });
}

function probe(video) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_name,width,height,r_frame_rate', '-of', 'json', video], { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0) throw new Error(r.stderr.slice(-300));
  return JSON.parse(r.stdout);
}

function frame(video, at, label) {
  const out = path.join(os.tmpdir(), `${label}-${process.pid}.jpg`);
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(Number(at.toFixed(2))), '-i', video, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '6', out], { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0 || !fs.existsSync(out)) return { label, at: Number(at.toFixed(2)), error: r.stderr.slice(-200) };
  const bytes = fs.readFileSync(out);
  fs.rmSync(out, { force: true });
  return { label, at: Number(at.toFixed(2)), bytes: bytes.length, sha256: sha(bytes), base64: bytes.toString('base64') };
}

async function main() {
  if (!username || !password) throw new Error('missing admin credentials');
  if (!fs.existsSync(faceImage)) throw new Error(`face image missing: ${faceImage}`);
  const login = await request('POST', '/api/auth/login', { body: { username, password }, auth: false });
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  cookie = (String(login.setCookie || '').match(/devflow_session=([^;]*)/) || [])[1] || '';
  csrf = login.data.csrfToken || '';
  const health = await request('GET', '/api/health');
  const bootstrap = await request('GET', '/api/bootstrap');
  const outroSeconds = bootstrap.data?.settings?.render?.outroSeconds ?? null;
  const existingIds = ['prj_119a022d28', 'prj_0212f0d7b9', 'prj_fa92775e1f'];
  const snapshotExisting = async () => {
    const out = {};
    for (const id of existingIds) {
      const r = await request('GET', `/api/projects/${id}`);
      out[id] = r.status === 200 && r.data?.project
        ? { status: r.data.project.status, updatedAt: r.data.project.updatedAt }
        : { status: r.status };
    }
    return out;
  };
  const existingBefore = await snapshotExisting();
  const voice = (bootstrap.data?.voices || []).find((v) => v.id === 'vo_xiaoxiao') || bootstrap.data?.voices?.[0];
  if (!voice) throw new Error('no voice');
  const upload = await uploadFace();
  check(upload.status === 201 || upload.status === 200, `face upload status=${upload.status}`);
  const avatar = upload.data?.avatar;
  if (!avatar?.id) throw new Error('face avatar upload failed');
  const shots = [
    { id: 'shot_t50b_steps', purpose: '方法', text: '第一步，先把目标写清楚并确认三个关键指标。第二步，做一个小样验证核心假设与边界。第三步，复盘数据并放大有效动作。', visual: '步骤', seconds: 10 },
    { id: 'shot_t50b_compare', purpose: '案例', text: '有人靠日更涨粉，但多数人输在没复盘；一边是持续产出建立信任，一边是每次从零重新开始；数据说明差距明显。', visual: '对比', seconds: 10 },
    { id: 'shot_t50b_hook', purpose: '钩子', text: '为什么你的口播总是留不住人？不是内容不够多，而是前三秒没有给出留下来的理由。', visual: '钩子', seconds: 10 },
  ];
  const title = `T50b 30秒照片口型冒烟 ${new Date().toISOString().slice(0, 19)}`;
  const created = await request('POST', '/api/projects', { body: { topic: title, title, platform: '抖音', duration: 30, ratio: '9:16', avatarId: avatar.id, voiceId: voice.id, outroEnabled: true, outroText: '关注我，每周拆一个能上手的实战方法', bgm: 'none', script: { title, tone: '干货', persona: '主理人', hook: shots[0].text, shots } } });
  check(created.status === 201, `create status=${created.status} ${created.data?.error?.message || ''}`);
  if (created.status !== 201) throw new Error('create project failed');
  const projectId = created.data.project.id;
  const detail0 = await request('GET', `/api/projects/${projectId}`);
  const effective = detail0.data?.effectiveEnhancements || null;
  const queued = await request('POST', `/api/projects/${projectId}/render`, { body: {} });
  check(queued.status === 202, `queue status=${queued.status}`);
  if (queued.status !== 202) throw new Error('queue failed');
  const jobId = queued.data.job.id;
  log(`project=${projectId} job=${jobId} effective=${JSON.stringify(effective)}`);
  const started = Date.now();
  let job = null;
  let lastStage = '';
  while (Date.now() - started < 720_000) {
    const fetched = await request('GET', `/api/jobs/${jobId}`);
    job = fetched.data?.job || null;
    if (job && job.stage !== lastStage) {
      lastStage = job.stage;
      log(`job=${jobId} status=${job.status} stage=${job.stage} progress=${job.progress} elapsed=${Math.round((Date.now() - started) / 1000)}s`);
    }
    if (job && ['done', 'failed', 'canceled'].includes(job.status)) break;
    await sleep(3000);
  }
  const wallMs = Date.now() - started;
  const detail = await request('GET', `/api/projects/${projectId}`);
  const project = detail.data?.project;
  const messages = (job?.logs || []).map((l) => l.message || '');
  const timingLine = messages.find((m) => m.startsWith('耗时分解：')) || '';
  const warnings = messages.filter((m) => /失败|回退|warn|未检测|降级/.test(m));
  const motionSummary = messages.find((m) => /分镜动效已生成（\d+ 镜/.test(m)) || '';
  const renderedWith = project?.media?.renderedWith || '';
  const illustrations = project?.media?.illustrations || [];
  const kinds = illustrations.map((i) => i.kind || 'hand-drawn');
  const videoPath = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
  const frames = [];
  let videoInfo = null;
  if (fs.existsSync(videoPath)) {
    const stat = fs.statSync(videoPath);
    const p = probe(videoPath);
    const durationSec = Number(p.format?.duration || 0);
    videoInfo = { bytes: stat.size, durationSec, streams: p.streams || [] };
    const videoUrl = project.media?.videoUrl || `/media/projects/${projectId}/video.mp4`;
    let res = null;
    for (let attempt = 0; attempt < 4 && !res; attempt++) {
      try {
        res = await fetch(base + videoUrl, { headers: { Cookie: `devflow_session=${cookie}` } });
      } catch (error) {
        if (attempt < 3) await sleep(600 * (attempt + 1));
      }
    }
    if (!res) throw new Error('video HTTP fetch failed');
    const buf = Buffer.from(await res.arrayBuffer());
    videoInfo.httpStatus = res.status;
    videoInfo.httpBytes = buf.length;
    check(res.status === 200 && buf.length === stat.size, `video HTTP mismatch ${res.status} ${buf.length}/${stat.size}`);
    const compare = illustrations.find((i) => i.kind === 'ppt-compare-cards');
    const hand = illustrations.find((i) => i.kind === 'hand-drawn');
    const times = [[1.1, 'steps'], ...(compare ? [[compare.start + (compare.end - compare.start) * 0.65, 'compare']] : []), ...(hand ? [[hand.start + (hand.end - hand.start) * 0.55, 'hand']] : []), [Math.max(1, durationSec - 1.5), 'outro']];
    for (const [at, label] of times) frames.push({ ...frame(videoPath, at, `t50b-30s-${label}`), group: label });
  } else {
    check(false, `video missing ${videoPath}`);
  }
  const existingAfter = await snapshotExisting();
  const existingProjects = existingIds.map((id) => ({ id, before: existingBefore[id], after: existingAfter[id] }));
  const summary = {
    generatedAt: new Date().toISOString(),
    projectId, jobId, status: job?.status, wallMs, elapsedMs: job?.elapsedMs || null,
    timingLine, renderedWith, effective, outroSeconds, existingProjects, illustrationKinds: kinds, motionSummary, warnings, video: videoInfo,
    frames: frames.map(({ base64, ...rest }) => rest),
    health: { status: health.status, ok: health.data?.ok, migrations: health.data?.db?.migrations, lipSync: health.data?.lipSync, motionEngine: health.data?.motionEngine, storyboard: health.data?.storyboard },
    failures,
  };
  check(job?.status === 'done', `job status=${job?.status}`);
  check(outroSeconds === 3.2, `global outroSeconds expected 3.2, got ${outroSeconds}`);
  for (const item of existingProjects) {
    if (item.before?.status === 200 || item.before?.updatedAt) {
      check(item.before.updatedAt === item.after.updatedAt && item.before.status === item.after.status,
        `existing project ${item.id} changed: ${JSON.stringify(item.before)} -> ${JSON.stringify(item.after)}`);
    }
  }
  check(wallMs <= 720_000, `30s AC15 exceed 12min: ${wallMs}ms`);
  check(/口型同步 \d/.test(timingLine), `timing lacks lipSync: ${timingLine}`);
  check(/Wav2Lip 照片口型/.test(renderedWith), `renderedWith lacks Wav2Lip: ${renderedWith}`);
  check(kinds.includes('ppt-steps') && kinds.includes('ppt-compare-cards'), `kinds missing PPT: ${JSON.stringify(kinds)}`);
  check(!warnings.some((w) => /分镜动效生成失败|口型同步失败|回退/.test(w)), `unexpected fallback warnings: ${warnings.join(' | ')}`);
  const mm = motionSummary.match(/分镜动效已生成（(\d+) 镜/);
  check(Boolean(mm) && Number(mm[1]) === illustrations.length, `motion count mismatch log="${motionSummary}" illustrations=${illustrations.length}`);
  check((videoInfo?.durationSec || 0) >= 20, `video duration=${videoInfo?.durationSec}`);
  const encoded = zlib.gzipSync(Buffer.from(JSON.stringify({ ...summary, frames }), 'utf8'), { level: 9 }).toString('base64');
  console.log('T50B30_EVIDENCE_B64_BEGIN');
  for (let o = 0; o < encoded.length; o += 1800) console.log(`T50B30_B64:${encoded.slice(o, o + 1800)}`);
  console.log('T50B30_EVIDENCE_B64_END');
  console.log(`T50B30_SUMMARY=${JSON.stringify(summary)}`);
  if (failures.length) { console.error(`[t50b-30s] FAILED: ${failures.join(' | ')}`); process.exitCode = 1; }
  else log('all 30s photo smoke checks passed');
}

main().catch((e) => { console.error(`[t50b-30s] ERROR: ${e?.message || e}`); process.exit(1); });
