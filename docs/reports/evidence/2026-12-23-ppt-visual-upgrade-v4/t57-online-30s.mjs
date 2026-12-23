#!/usr/bin/env node
/**
 * T-57 V-01/V-02 v3 online 30s real sample (semantic subtitle clauses + complete primary copy) (runs inside deployed container).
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
const outDir = process.env.T57_OUT_DIR || path.join(dataDir, 't57-evidence-v4', '30s');
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const existingProjectId = process.env.T57_EXISTING_PROJECT || '';
const existingJobId = process.env.T57_EXISTING_JOB || '';
const reuseExisting = Boolean(existingProjectId && existingJobId);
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
  const outroSeconds = boot?.settings?.render?.outroSeconds ?? 3.2;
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
  const title = `T57 线上 30 秒证据样例 v4 ${stamp}`;
  let projectId = '';
  let jobId = '';
  const persistIds = () => {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'ids.json'), `${JSON.stringify({ projectId, jobId }, null, 2)}\n`, 'utf8');
  };
  let job = null;
  let started = Date.now();
  let lastStage = '';
  if (reuseExisting) {
    projectId = existingProjectId;
    jobId = existingJobId;
    persistIds();
    const waitUntil = Date.now() + 18 * 60 * 1000;
    while (Date.now() < waitUntil) {
      const fetched = await request('GET', `/api/jobs/${jobId}`);
      job = fetched.data?.job || null;
      if (!job) throw new Error(`existing job not found: ${jobId}`);
      if (job.stage !== lastStage) {
        lastStage = job.stage;
        log(`job=${jobId} status=${job.status} stage=${job.stage} progress=${job.progress} elapsed=${Math.round((Date.now() - started) / 1000)}s`);
      }
      if (['done', 'failed', 'canceled'].includes(job.status)) break;
      await sleep(3000);
    }
    started = Date.now() - (Number(job?.elapsedMs) || 0);
    log(`reusing existing project=${projectId} job=${jobId} status=${job?.status}`);
  } else {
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
    projectId = created.data.project.id;
    const queued = await request('POST', `/api/projects/${projectId}/render`, { body: {} });
    check(queued.status === 202, `queue status=${queued.status}`);
    if (queued.status !== 202) throw new Error('queue render failed');
    jobId = queued.data.job.id;
    log(`created project=${projectId} job=${jobId} avatar=${avatar.id} voice=${voice.id}`);
    persistIds();
    if (process.env.T57_QUEUE_ONLY === '1') {
      log(`queue-only exiting project=${projectId} job=${jobId}`);
      process.exit(0);
    }
    started = Date.now();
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

  // P2 active highlight handoff + V-02 primary copy completeness checks.
  const stepsItem30 = illustrations.find((i) => i.kind === 'ppt-steps');
  const compareItem30 = illustrations.find((i) => i.kind === 'ppt-compare-cards');
  const stepsEls30 = stepsItem30?.timeline?.elements || [];
  const stepsCards30 = stepsEls30
    .filter((item) => item.kind === 'shape' && /^card-\d+$/.test(item.id))
    .sort((a, b) => a.y - b.y);
  const activeHandoff30 = stepsCards30.map((card, index) => {
    const n = index + 1;
    const titleEl = stepsEls30.find((e) => e.id === `step-title-${n}`);
    const detailEl = stepsEls30.find((e) => e.id === `step-detail-${n}`);
    const next = stepsCards30[index + 1] || null;
    const ownEntranceEnd = Math.max(Number(card.at) + Number(card.duration), Number(titleEl?.at) + Number(titleEl?.duration), Number(detailEl?.at) + Number(detailEl?.duration));
    return {
      cardId: card.id,
      activeFrom: card.activeFrom,
      activeTo: card.activeTo,
      ownEntranceEnd: Number(ownEntranceEnd.toFixed(3)),
      nextAt: next ? next.at : null,
      coversOwn: Number(card.activeTo) >= ownEntranceEnd - 0.001,
      handoffOk: next ? Math.abs(Number(card.activeTo) - Number(next.at)) <= 0.05 && Math.abs(Number(next.activeFrom) - Number(card.activeTo)) <= 0.001 : Number(card.activeTo) >= Number(stepsItem30.timeline.window.duration) - 0.05,
    };
  });
  summary.activeHandoff = {
    maxEntranceEnd: Number(Math.max(...stepsEls30.map((e) => Number(e.at || 0) + Number(e.duration || 0))).toFixed(3)),
    minHold: Number(Math.min(...stepsEls30.map((e) => Number(e.hold || 0))).toFixed(3)),
    cards: activeHandoff30,
  };
  check(stepsCards30.length === 3, `30s steps cards=3: ${stepsCards30.length}`);
  check(activeHandoff30.every((item) => item.coversOwn), 'P2 30s active highlight covers own card/title/detail entrance');
  check(activeHandoff30.every((item) => item.handoffOk), 'P2 30s active highlight hands off at next card start');
  check(summary.activeHandoff.maxEntranceEnd <= 7.001, `30s steps max entrance ${summary.activeHandoff.maxEntranceEnd}s <= 7s`);
  check(summary.activeHandoff.minHold >= 1.2, `30s steps min hold ${summary.activeHandoff.minHold}s >= 1.2s`);
  const stepsDetailEls30 = stepsEls30.filter((e) => /^step-detail-/.test(e.id));
  const comparePoints30 = (compareItem30?.timeline?.elements || []).filter((e) => /^card-points-/.test(e.id));
  summary.copyCompleteness = {
    stepDetails: stepsDetailEls30.map((e) => ({ id: e.id, text: e.text, lines: e.textLines || [] })),
    comparePoints: comparePoints30.map((e) => ({ id: e.id, text: e.text, lines: e.textLines || [] })),
  };
  check(stepsDetailEls30.every((e) => (e.textLines || []).every((line) => !String(line).endsWith('…'))), 'V-02: 30s step details display complete');
  check(comparePoints30.length === 4 && comparePoints30.every((e) => (e.textLines || []).every((line) => !String(line).endsWith('…'))), 'V-02: 30s compare points complete (2+2)');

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

  // V-01 subtitle evidence: real SRT + real ASS (work dir persists under data/tmp),
  // semantic checks over every cue, and SRT/ASS outro cutoff parity.
  const srtPath30 = path.join(dataDir, 'media', 'projects', projectId, 'subtitles.srt');
  const duration30 = Number(summary.video?.durationSec || 0);
  const expectedOutroBoundary30 = duration30 - (Number(outroSeconds) || 3.2);
  if (fs.existsSync(srtPath30)) {
    fs.copyFileSync(srtPath30, path.join(outDir, 'subtitles.srt'));
    const parseSrt = (value) => {
      const [hms, ms] = value.split(',');
      const [h, m, ss] = hms.split(':');
      return Number(h) * 3600 + Number(m) * 60 + Number(ss) + Number(ms) / 1000;
    };
    const srtCues30 = fs.readFileSync(srtPath30, 'utf8').trim().split(/\n\n+/).map((block) => {
      const [indexLine, timeLine, ...textLines] = block.split(/\r?\n/);
      const [a, b] = timeLine.split(' --> ');
      return { index: Number(indexLine), start: parseSrt(a), end: parseSrt(b), lines: textLines.map((line) => line.trim()).filter(Boolean) };
    }).filter((cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end));
    const STARTS_PUNCT = /^[，。！？、；：,.!?;:…）】》」』”’]/;
    const ENDS_PUNCT = /[，。！？；：、,.!?;:…]$/;
    const charUnits = (char) => (/\s/.test(char) ? 0.35 : /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char) ? 1.02 : 0.6);
    const unitsOf = (text) => [...text].reduce((sum, char) => sum + charUnits(char), 0);
    const maxUnits = Math.floor(Math.round(1080 * 0.86) / (58 * 1.05));
    const protectedWords = ['第一步','第二步','第三步','第四步','第五步','反馈','检查','感觉','确认','复盘','标题','配图','自动','数据','稳定','重要','内容','产线','用户','核心','假设','指标','记录','真实','完整','结论','验证','关键','排期','手工','反复','发布','时间','导致','整体','效率','非常','低效','动作','清单','执行','优化','每周','选题','脚本','拍摄','正脸','光线','收音','清楚','结尾','指令','工具','未必','灵感','枯竭','系统','复利','今天','明天','方向','拆多镜','多镜','分镜','生成','核心假设','真实用户','关键指标','整体效率','内容产线','复盘数据','发布时间'];
    const linesAll = srtCues30.flatMap((cue) => cue.lines);
    const joined = linesAll.join('');
    const boundaries = new Set();
    let cursor = 0;
    for (const cue of srtCues30) for (const line of cue.lines) { cursor += [...line].length; boundaries.add(cursor); }
    boundaries.delete(cursor);
    const protectedSplitFailures = [];
    for (const word of protectedWords) {
      let from = 0;
      while (true) {
        const at = joined.indexOf(word, from);
        if (at < 0) break;
        for (let cut = at + 1; cut < at + word.length; cut += 1) if (boundaries.has(cut)) protectedSplitFailures.push(`${word}@${cut}`);
        from = at + word.length;
      }
    }
    const durations = srtCues30.map((cue) => cue.end - cue.start);
    const semantic = {
      cueCount: srtCues30.length,
      maxLines: Math.max(0, ...srtCues30.map((cue) => cue.lines.length)),
      minChars: Math.min(...linesAll.map((line) => [...line].length)),
      minCueDuration: durations.length ? Number(Math.min(...durations).toFixed(3)) : null,
      noLineStartPunct: srtCues30.every((cue) => cue.lines.every((line) => !STARTS_PUNCT.test(line))),
      nonFinalEndsPunct: srtCues30.slice(0, -1).every((cue) => ENDS_PUNCT.test(cue.lines[cue.lines.length - 1] || '')),
      widthOk: srtCues30.every((cue) => cue.lines.every((line) => unitsOf(line) <= maxUnits + 1e-6)),
      balancedOk: srtCues30.every((cue) => cue.lines.length < 2 || Math.max(...cue.lines.map(unitsOf)) - Math.min(...cue.lines.map(unitsOf)) <= 6.5),
      sequentialOk: srtCues30.every((cue, index) => index === 0 || cue.start >= srtCues30[index - 1].end - 0.011),
      protectedSplitFailures,
    };
    summary.subtitleCues = {
      file: 'subtitles.srt',
      total: srtCues30.length,
      allCues: srtCues30.map((cue) => ({ ...cue, duration: Number((cue.end - cue.start).toFixed(3)) })),
      semantics: semantic,
    };
    check(semantic.maxLines <= 3, `all 30s SRT cues <=3 lines: max=${semantic.maxLines}`);
    check(semantic.noLineStartPunct, 'all 30s SRT lines never start with closing punctuation');
    check(semantic.nonFinalEndsPunct, 'all non-final 30s SRT cues end with punctuation');
    check(semantic.protectedSplitFailures.length === 0, `no protected word split across 30s cues/lines: ${JSON.stringify(semantic.protectedSplitFailures)}`);
    check(semantic.widthOk, `all 30s SRT lines fit 86% width (${maxUnits} units)`);
    check(semantic.balancedOk, 'all 30s multi-line cues have balanced line widths');
    check(semantic.minChars >= 3, `no 1-2 char orphan lines in 30s SRT: min=${semantic.minChars}`);
    check(semantic.sequentialOk, 'all 30s SRT cues are sequential/non-overlapping');
    check(semantic.minCueDuration !== null && semantic.minCueDuration >= 0.8 - 0.011, `all 30s SRT cues >=0.8s: min=${semantic.minCueDuration}`);
    const v01gHookClauseIntact = linesAll.some((line) => line.includes('别再靠灵感做内容了，'));
    const v01gEndClauseIntact = linesAll.some((line) => line.includes('交给系统，按同一套动作发布。') || linesAll.some((l) => l.includes('复盘') && l.includes('交给系统')));
    check(v01gHookClauseIntact, 'V-01g: 30s hook keeps clause boundary');
    check(v01gEndClauseIntact, 'V-01g: 30s end copy kept');
    summary.subtitleCues.semantics.v01gClauseChecks = { v01gHookClauseIntact, v01gEndClauseIntact };

    const workDir = path.join(dataDir, 'tmp', `${projectId}-${jobId}`);
    const rawAssPath = path.join(workDir, 'subs.ass');
    let assPath = rawAssPath;
    let assProvenance = 'raw_pipeline_workdir_subs.ass';
    const rawAssPresent = fs.existsSync(rawAssPath);
    if (!rawAssPresent) {
      // Rebuild ASS from the REAL server SRT + project's stored shots using
      // the repository writeAssFile (work dir is cleaned by pipeline on done).
      const projectShots = project?.script?.shots || shots;
      const grouped = [];
      let cueIndex = 0;
      for (const shot of projectShots) {
        const target = String(shot.text || '').replace(/\s+/g, ' ').trim();
        const cueGroup = [];
        let acc = '';
        while (cueIndex < srtCues30.length) {
          const next = acc + srtCues30[cueIndex].lines.join('');
          if (!target.startsWith(next)) break;
          cueGroup.push(srtCues30[cueIndex]);
          acc = next;
          cueIndex += 1;
          if (acc === target) break;
        }
        if (cueGroup.length && acc === target) grouped.push({ shot, cues: cueGroup });
      }
      const lastShot = projectShots[projectShots.length - 1];
      const lastGrouped = grouped[grouped.length - 1];
      const lastCueEnd = lastGrouped ? Number(lastGrouped.cues[lastGrouped.cues.length - 1].end) : 0;
      const outroSec = Number(outroSeconds) || 3.2;
      const totalEndForAss = lastGrouped && lastGrouped.shot.id === lastShot?.id
        && Math.abs(lastCueEnd - (duration30 - outroSec)) <= 0.15
        ? lastCueEnd + outroSec
        : duration30;
      const timings = grouped.map((entry) => ({
        shotId: entry.shot.id,
        start: Number(entry.cues[0].start),
        end: entry.shot.id === lastShot?.id ? totalEndForAss : Number(entry.cues[entry.cues.length - 1].end),
      }));
      if (lastShot && !timings.some((t) => t.shotId === lastShot.id)) {
        timings.push({ shotId: lastShot.id, start: Math.max(0, totalEndForAss - 0.22), end: totalEndForAss });
      }
      const mediaMod = await import('file:///app/backend/src/media.ts');
      const bootSettings = boot.settings || {};
      const reconstructed = path.join(outDir, 'subtitles.ass');
      mediaMod.writeAssFile(projectShots, timings, {
        ratio: project?.ratio || '9:16',
        title: project?.title || '',
        watermark: bootSettings.brand?.watermarkEnabled ? (bootSettings.brand?.watermark || '') : '',
        outFile: reconstructed,
        subtitleStyle: project?.subtitleStyle || 'impact',
        resolution: bootSettings.render?.resolution || '1080p',
        language: 'zh',
        outro: {
          enabled: project?.outroEnabled === true,
          text: project?.outroText || bootSettings.brand?.ctaText || '',
          brand: bootSettings.brand?.name || '',
          seconds: bootSettings.render?.outroSeconds || 3.2,
        },
      });
      assPath = reconstructed;
      assProvenance = 'reconstructed_from_real_server_srt_and_project_script_via_repo_writeAssFile (render work dir cleaned by pipeline)';
      summary.assReconstruction = { rawWorkFilePresent: false, groupedShots: grouped.length, projectShots: projectShots.length, cueIndex, timings: timings.length };
    }
    if (fs.existsSync(assPath)) {
      if (path.resolve(assPath) !== path.resolve(path.join(outDir, 'subtitles.ass'))) fs.copyFileSync(assPath, path.join(outDir, 'subtitles.ass'));
      const parseAss = (value) => {
        const [h, m, rest] = value.split(':');
        return Number(h) * 3600 + Number(m) * 60 + Number(rest.replace(',', '.'));
      };
      const assCues = fs.readFileSync(assPath, 'utf8').split('\n')
        .filter((row) => row.startsWith('Dialogue: 0,'))
        .map((row) => {
          const fields = row.slice('Dialogue: 0,'.length).split(',');
          const text = row.slice(row.indexOf('}') + 1).replace(/\{[^}]*\}/g, '');
          return { start: parseAss(fields[0]), end: parseAss(fields[1]), lines: text.split('\\N').map((line) => line.trim()).filter(Boolean) };
        });
      const parityIssues = [];
      if (assCues.length !== srtCues30.length) parityIssues.push(`count ${assCues.length} vs ${srtCues30.length}`);
      for (let index = 0; index < Math.min(assCues.length, srtCues30.length); index += 1) {
        const a = assCues[index];
        const b = srtCues30[index];
        if (Math.abs(a.start - b.start) > 0.011 || Math.abs(a.end - b.end) > 0.011) parityIssues.push(`cue ${index + 1} time`);
        if (JSON.stringify(a.lines) !== JSON.stringify(b.lines)) parityIssues.push(`cue ${index + 1} lines`);
      }
      const lastAssEnd = assCues.length ? Math.max(...assCues.map((cue) => cue.end)) : 0;
      const outroTrimOk = lastAssEnd <= expectedOutroBoundary30 + 0.07 && srtCues30.every((cue) => cue.end <= expectedOutroBoundary30 + 0.07);
      summary.subtitleAss = {
        file: 'subtitles.ass', source: assProvenance, rawWorkFilePresent: rawAssPresent,
        bytes: fs.statSync(path.join(outDir, 'subtitles.ass')).size,
        subtitles: assCues.length, srtSubtitles: srtCues30.length,
        parityOk: parityIssues.length === 0, parityIssues,
        lastSubtitleEnd: Number(lastAssEnd.toFixed(3)),
        expectedOutroBoundary: Number(expectedOutroBoundary30.toFixed(3)),
        outroTrimOk,
      };
      check(parityIssues.length === 0, `30s SRT/ASS text+timing parity (source=${assProvenance}): ${JSON.stringify(parityIssues)}`);
      check(outroTrimOk, `30s SRT/ASS outro trim cutoff: lastSubtitleEnd=${lastAssEnd} expectedOutroBoundary=${expectedOutroBoundary30}`);
    } else {
      summary.subtitleAss = { file: null, error: `missing ${assPath}` };
      check(false, `30s ASS evidence missing: ${assPath}`);
    }
  } else {
    check(false, `30s subtitles.srt missing: ${srtPath30}`);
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
