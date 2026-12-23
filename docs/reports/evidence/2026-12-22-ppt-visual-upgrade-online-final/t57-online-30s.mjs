#!/usr/bin/env node
/**
 * T-57 final online 30s evidence sample (runs inside deployed container).
 * Built-in avatar, 4 short shots (hand-drawn + ppt-steps + ppt-compare-cards
 * + hand-drawn) so the motion storyboard wall time stays <=90s on the 4-CPU
 * container; creates a NEW project only, never mutates existing projects.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const port = Number(process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const dataDir = process.env.VOICESTAGE_DATA || '/app/data';
const outDir = process.env.T57_OUT_DIR || path.join(dataDir, 't57-evidence', '30s');
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (m) => console.log(`[t57-30s] ${m}`);
const failures = [];
const checks = [];
const check = (ok, m) => { checks.push({ ok: Boolean(ok), message: m }); if (!ok) failures.push(m); return Boolean(ok); };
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
      res = await fetch(base + urlPath, {
        method,
        headers,
        body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
      });
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(800 * (attempt + 1));
    }
  }
  if (!res) throw new Error(`${method} ${urlPath} fetch failed (${lastError?.cause?.code || lastError?.message || lastError})`);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') || '' };
}

const parseSeconds = (timingLine, label) => {
  const m = timingLine.match(new RegExp(`${label}\\s+([\\d.]+)s`));
  return m ? Number(m[1]) : null;
};

async function main() {
  fs.mkdirSync(path.join(outDir, 'frames'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'timelines'), { recursive: true });
  const summary = {
    generatedAt: new Date().toISOString(),
    kind: 'online-30s-evidence',
    failures,
    checks,
    healthBefore: null,
    healthAfter: null,
    existingProjects: [],
    project: null,
    job: null,
    timingLine: '',
    storyboardSec: null,
    totalSec: null,
    motionSummary: '',
    concurrencyLine: '',
    video: null,
    illustrations: [],
    frames: [],
    timelines: [],
  };
  if (!username || !password) throw new Error('missing admin credentials in container environment');
  const login = await request('POST', '/api/auth/login', { body: { username, password } });
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  cookie = (String(login.setCookie || '').match(/devflow_session=([^;]*)/) || [])[1] || '';
  csrf = login.data.csrfToken || '';
  if (!cookie) throw new Error('login did not return a session cookie');

  const healthBefore = await request('GET', '/api/health');
  summary.healthBefore = { ok: healthBefore.data?.ok, migrations: healthBefore.data?.db?.migrations };
  check(healthBefore.status === 200 && healthBefore.data?.ok === true, `health before ${healthBefore.status}/${healthBefore.data?.ok}`);
  const bootRes = await request('GET', '/api/bootstrap');
  const boot = bootRes.data || {};
  const avatars = Array.isArray(boot.avatars) ? boot.avatars : [];
  const voices = Array.isArray(boot.voices) ? boot.voices : [];
  const avatar = avatars.find((item) => item.kind === 'builtin' && item.id === 'av_linlan') || avatars.find((item) => item.kind === 'builtin') || avatars[0];
  const voice = voices.find((item) => item.id === 'vo_xiaoxiao') || voices[0];
  if (!avatar || !voice) throw new Error('no built-in avatar/voice available');

  const existingIds = ['prj_119a022d28', 'prj_0212f0d7b9', 'prj_9f405b81f3', 'prj_fa92775e1f'];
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

  const shots = [
    { id: 'shot_t57_30_hook', purpose: '钩子', text: '别再靠灵感做内容了，今天分享稳定产出的内容系统。', visual: '', seconds: 6 },
    { id: 'shot_t57_30_steps', purpose: '方法', text: '第一步，定目标，列指标。第二步，做小样，验证。第三步，复盘，放大动作。', visual: '步骤', seconds: 8 },
    { id: 'shot_t57_30_compare', purpose: '案例', text: '以前手工排期，标题写两次，配图等半天；现在内容产线，自动生成分镜，定时发布。', visual: '对比', seconds: 8 },
    { id: 'shot_t57_30_end', purpose: '结尾', text: '把选题、脚本、拍摄、复盘交给系统，按同一套动作发布。', visual: '', seconds: 6 },
  ];
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const title = `T57 线上 30 秒证据样例 ${stamp}`;
  const created = await request('POST', '/api/projects', {
    body: {
      topic: title, title, platform: '抖音', duration: 30, ratio: '9:16',
      avatarId: avatar.id, voiceId: voice.id,
      outroEnabled: true, outroText: '关注我，每周拆一个能上手的实战方法',
      bgm: 'none',
      script: { title, tone: '干货', persona: '主理人', hook: shots[0].text, shots },
    },
  });
  check(created.status === 201, `create status=${created.status} ${created.data?.error?.message || ''}`);
  if (created.status !== 201) throw new Error('create project failed');
  const projectId = created.data.project.id;
  const queued = await request('POST', `/api/projects/${projectId}/render`, { body: {} });
  check(queued.status === 202, `queue status=${queued.status}`);
  if (queued.status !== 202) throw new Error('queue render failed');
  const jobId = queued.data.job.id;
  log(`created project=${projectId} job=${jobId} avatar=${avatar.id} voice=${voice.id}`);

  const started = Date.now();
  let job = null;
  let lastStage = '';
  while (Date.now() - started < 12 * 60 * 1000) {
    const fetched = await request('GET', `/api/jobs/${jobId}`);
    job = fetched.data?.job || null;
    if (job && job.stage !== lastStage) {
      lastStage = job.stage;
      log(`job=${jobId} status=${job.status} stage=${job.stage} progress=${job.progress} elapsed=${Math.round((Date.now() - started) / 1000)}s`);
    }
    if (job && ['done', 'failed', 'canceled'].includes(job.status)) break;
    await sleep(3000);
  }
  const detail = await request('GET', `/api/projects/${projectId}`);
  const project = detail.data?.project || null;
  const logs = (job?.logs || []).map((line) => line.message || '');
  const timingLine = logs.find((m) => m.startsWith('耗时分解：')) || '';
  const motionSummary = logs.find((m) => /分镜动效已生成（\d+ 镜/.test(m)) || '';
  const concurrencyLine = logs.find((m) => /分镜动效并发 \d+/.test(m)) || '';
  const storyboardSec = parseSeconds(timingLine, '分镜动画');
  const totalSec = parseSeconds(timingLine, '总耗时');
  const illustrations = project?.media?.illustrations || [];
  const kinds = illustrations.map((item) => item.kind || 'hand-drawn');
  summary.project = {
    id: projectId, title: project?.title, status: project?.status,
    durationSec: project?.media?.durationSec ?? null,
    videoUrl: project?.media?.videoUrl || `/media/projects/${projectId}/video.mp4`,
    publicVideoUrl: `https://devflow-ai.codit.top${project?.media?.videoUrl || `/media/projects/${projectId}/video.mp4`}?v=${jobId}`,
    renderedWith: project?.media?.renderedWith || '',
    illustrationKinds: kinds,
    illustrationCount: illustrations.length,
  };
  summary.job = {
    id: jobId, status: job?.status, stage: job?.stage, progress: job?.progress,
    wallMs: Date.now() - started, error: job?.error || null,
    timingLine, storyboardSec, totalSec, motionSummary, concurrencyLine,
  };
  summary.timingLine = timingLine;
  summary.storyboardSec = storyboardSec;
  summary.totalSec = totalSec;
  summary.motionSummary = motionSummary;
  summary.concurrencyLine = concurrencyLine;

  check(job?.status === 'done', `30s job status=${job?.status} error=${job?.error || ''}`);
  check(kinds.includes('ppt-steps'), `kinds includes ppt-steps: ${JSON.stringify(kinds)}`);
  check(kinds.includes('ppt-compare-cards'), `kinds includes ppt-compare-cards: ${JSON.stringify(kinds)}`);
  check(kinds.includes('hand-drawn'), `kinds includes hand-drawn: ${JSON.stringify(kinds)}`);
  check(Boolean(motionSummary), `motion summary present: ${motionSummary}`);
  check(storyboardSec !== null && storyboardSec <= 90, `AC8 30s storyboard ${storyboardSec}s <= 90s`);
  check(!logs.some((w) => /分镜动效生成失败|口型同步失败|回退/.test(w)), 'no unexpected storyboard/lipsync fallback');

  for (const item of illustrations) {
    summary.illustrations.push({
      shotId: item.shotId,
      kind: item.kind || 'hand-drawn',
      start: item.start,
      end: item.end,
      elements: item.timeline?.elements?.length || 0,
      templateVersion: item.timeline?.meta?.templateVersion || null,
    });
    if (item.timeline) {
      const rel = `timelines/motion-${item.shotId}.json`;
      fs.writeFileSync(path.join(outDir, rel), `${JSON.stringify(item.timeline, null, 2)}\n`, 'utf8');
      summary.timelines.push({ shotId: item.shotId, kind: item.kind, file: rel });
    }
  }

  const videoPath = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
  if (fs.existsSync(videoPath)) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate', '-of', 'json', videoPath], { encoding: 'utf8', timeout: 30000 });
    const p = r.status === 0 ? JSON.parse(r.stdout) : null;
    const stat = fs.statSync(videoPath);
    const duration = Number(p?.format?.duration || 0);
    summary.video = { bytes: stat.size, durationSec: duration, streams: p?.streams || [] };
    check(duration >= 28 && duration <= 32, `30s sample video duration=${duration}s in 28-32s`);
    // Extract one stable frame from steps/compare for sanity evidence.
    const stableAt = (item) => {
      const tl = item.timeline;
      if (!tl) return Number(item.start) + 1;
      const maxEntrance = Math.max(...tl.elements.map((e) => Number(e.at || 0) + Number(e.duration || 0)));
      return Number(item.start) + Math.min(Number(item.end) - Number(item.start) - 0.45, Math.max(maxEntrance + 0.3, 2));
    };
    for (const [label, kind] of [['steps', 'ppt-steps'], ['compare', 'ppt-compare-cards']]) {
      const item = illustrations.find((i) => i.kind === kind);
      if (!item) continue;
      const at = stableAt(item);
      const rel = `frames/30s-${label}-1080p-stable.jpg`;
      const dest = path.join(outDir, rel);
      const fr = spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(at.toFixed(2)), '-i', videoPath, '-frames:v', '1', '-q:v', '2', dest], { encoding: 'utf8', timeout: 60000 });
      if (fr.status === 0 && fs.existsSync(dest)) {
        const buf = fs.readFileSync(dest);
        summary.frames.push({ label, kind, atSec: Number(at.toFixed(2)), file: rel, bytes: buf.length, sha256: sha(buf) });
      } else {
        check(false, `frame extract failed ${label}: ${fr.stderr.slice(-120)}`);
      }
    }
  } else {
    check(false, `video missing: ${videoPath}`);
  }

  const healthAfter = await request('GET', '/api/health');
  summary.healthAfter = { ok: healthAfter.data?.ok, migrations: healthAfter.data?.db?.migrations };
  check(healthAfter.status === 200 && healthAfter.data?.ok === true, `health after ${healthAfter.status}/${healthAfter.data?.ok}`);
  const existingAfter = await snapshotExisting();
  summary.existingProjects = existingIds.map((id) => ({ id, before: existingBefore[id], after: existingAfter[id] }));
  for (const item of summary.existingProjects) {
    if (item.before?.updatedAt) {
      check(item.before.updatedAt === item.after.updatedAt && item.before.status === item.after.status,
        `existing project ${item.id} unchanged`);
    }
  }

  fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'failures.txt'), failures.length ? `${failures.join('\n')}\n` : 'none\n', 'utf8');
  log(`summary written: ${outDir}/summary.json project=${projectId} job=${jobId} storyboardSec=${storyboardSec} totalSec=${totalSec}`);
  if (failures.length) {
    console.error(`[t57-30s] FAILED: ${failures.join(' | ')}`);
    process.exitCode = 1;
  } else {
    log('all 30s online sample checks passed');
  }
}

main().catch((error) => {
  console.error(`[t57-30s] ERROR: ${error?.stack || error}`);
  process.exit(1);
});
