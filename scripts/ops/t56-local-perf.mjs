#!/usr/bin/env node
/**
 * T-56 local 30s / 1080p E2E performance + real frame evidence.
 * Runs the real server/render pipeline in an isolated temp data dir (copies
 * data/voicestage.db + media backgrounds like the E2E fixtures) and never
 * touches existing user projects. Saves job timings, motion timelines and
 * real rendered frame grabs (steps/compare entrance/stable/exit + 390px mobile).
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'docs', 'reports', 'evidence', '2026-12-22-ppt-visual-upgrade');
const frameDir = path.join(outDir, 'frames');
const mobileDir = path.join(outDir, 'mobile-390');
const timelineDir = path.join(outDir, 'e2e30-timelines');
for (const dir of [outDir, frameDir, mobileDir, timelineDir]) fs.mkdirSync(dir, { recursive: true });
const PORT = Number(process.env.T56_PERF_PORT || 8937);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-t56-perf-'));
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const findBinary = (name) => {
  const envKey = name === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH';
  const candidates = [
    process.env[envKey],
    path.join(root, '.tools', 'ffmpeg', 'bin', `${name}.exe`),
    path.join(root, '.tools', 'ffmpeg', `${name}.exe`),
    name,
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate.includes(path.sep) || candidate.includes('/')) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      const probe = spawnSync(candidate, ['-version'], { windowsHide: true, encoding: 'utf8', timeout: 5000 });
      if (probe.status === 0) return candidate;
    }
  }
  return null;
};
const FFMPEG = findBinary('ffmpeg');
const FFPROBE = findBinary('ffprobe');
const findPython = () => {
  const candidates = [
    process.env.VOICESTAGE_PYTHON,
    path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'pyenv', 'bin', 'python'),
    'python3',
    'python',
  ].filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL, numpy; print("ok")'], { cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};
const PYTHON = findPython();

const prepareData = (dir) => {
  const repoDb = path.join(root, 'data', 'voicestage.db');
  if (fs.existsSync(repoDb)) {
    for (const suffix of ['', '-wal', '-shm']) {
      const source = repoDb + suffix;
      if (fs.existsSync(source)) fs.writeFileSync(path.join(dir, `voicestage.db${suffix}`), fs.readFileSync(source));
    }
  }
  fs.mkdirSync(path.join(dir, 'media', 'avatars'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media', 'bgm'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media', 'projects'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'avatars', 'placeholder.png'), '');
  fs.writeFileSync(path.join(dir, 'media', 'bgm', 'placeholder.wav'), '');
  const repoAvatars = path.join(root, 'data', 'media', 'avatars');
  if (fs.existsSync(repoAvatars)) {
    for (const name of fs.readdirSync(repoAvatars)) {
      const source = path.join(repoAvatars, name);
      if (fs.statSync(source).isFile()) fs.copyFileSync(source, path.join(dir, 'media', 'avatars', name));
    }
  }
  const repoBackgrounds = path.join(root, 'data', 'media', 'backgrounds');
  if (fs.existsSync(repoBackgrounds)) fs.cpSync(repoBackgrounds, path.join(dir, 'media', 'backgrounds'), { recursive: true });
  const fallbackBg = path.join(dir, 'media', 'backgrounds', 'bg-impact.png');
  if (!fs.existsSync(fallbackBg)) {
    fs.mkdirSync(path.dirname(fallbackBg), { recursive: true });
    const result = spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x14161a:s=720x1280', '-frames:v', '1', fallbackBg], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    if (result.status !== 0) throw new Error(result.stderr);
  }
};

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
};

let child;
const startedAt = Date.now();
try {
  prepareData(DATA);
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
      DEVFLOW_TTS_SIMULATE_EDGE_FAILURE: '1',
    },
    stdio: 'ignore',
  });
  for (let attempt = 0; attempt < 240; attempt++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* wait */ }
    await sleep(250);
  }
  const saved = await call('PUT', '/api/settings', {
    render: {
      resolution: '1080p',
      illustrations: true,
      illustrationMode: 'per-shot',
      illustrationCount: 2,
      motion: 'rich',
      motionStyle: 'auto',
      pptStoryboard: true,
      lipSync: 'off',
    },
    digitalHuman: { animation: 'static' },
    tts: { fallback: true },
  });
  if (saved.status !== 200) throw new Error(`settings failed: ${JSON.stringify(saved.data)}`);
  const shots = [
    {
      id: 'shot_steps_30s',
      purpose: '方法',
      text: '第一步，先把目标写清楚，再列出三个关键指标。第二步，用 AI 做一个小样，验证核心假设。第三步，复盘数据并放大，重复有效动作。第四步，把有效动作写成清单，持续执行。',
      visual: '',
      seconds: 11,
    },
    {
      id: 'shot_compare_30s',
      purpose: '案例',
      text: '以前是手工排期，标题要写两次，配图要等半天，发布还要盯时间，复盘全凭感觉；现在是内容产线，一次脚本拆多镜，自动生成分镜，定时发布，数据回流复盘。',
      visual: '',
      seconds: 11,
    },
    {
      id: 'shot_hand_30s',
      purpose: '钩子',
      text: '为什么你的口播总是留不住人？',
      visual: '',
      seconds: 8,
    },
  ];
  const created = await call('POST', '/api/projects', {
    topic: 'T56 本地 30s 性能与抽帧',
    title: '别再用灵感做内容了',
    platform: '抖音',
    duration: 30,
    ratio: '9:16',
    avatarId: 'av_linlan',
    voiceId: 'vo_xiaoxiao',
    outroEnabled: false,
    bgm: 'none',
    script: { title: '别再用灵感做内容了', tone: '干货', persona: '主理人', hook: shots[0].text, shots },
  });
  if (created.status !== 201) throw new Error(`create failed: ${JSON.stringify(created.data)}`);
  const projectId = created.data.project.id;
  const queued = await call('POST', `/api/projects/${projectId}/render`);
  if (queued.status !== 202) throw new Error(`render failed: ${JSON.stringify(queued.data)}`);
  const jobId = queued.data.job.id;
  let job;
  const deadline = Date.now() + 12 * 60 * 1000;
  while (Date.now() < deadline) {
    const fetched = await call('GET', `/api/jobs/${jobId}`);
    job = fetched.data.job;
    if (job && ['done', 'failed', 'canceled'].includes(job.status)) break;
    await sleep(1000);
  }
  if (!job) throw new Error('job missing');
  const detail = await call('GET', `/api/projects/${projectId}`);
  const project = detail.data.project;
  const messages = (job.logs || []).map((line) => line.message);
  const timingLine = messages.find((message) => message.startsWith('耗时分解：')) || '';
  const motionLine = messages.find((message) => /分镜动效已生成/.test(message)) || '';
  const timingMatch = timingLine.match(/分镜动画\s+([\d.]+)s/);
  const storyboardSec = timingMatch ? Number(timingMatch[1]) : null;
  const totalMatch = timingLine.match(/总耗时\s+([\d.]+)s/);
  const totalSec = totalMatch ? Number(totalMatch[1]) : null;
  const video = path.join(DATA, 'media', 'projects', projectId, 'video.mp4');
  let videoDuration = null;
  if (fs.existsSync(video) && FFPROBE) {
    const probe = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', video], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    if (probe.status === 0) videoDuration = Number(probe.stdout.trim());
  }
  const illustrations = project.media.illustrations || [];
  const timelineSummary = [];
  for (const item of illustrations) {
    if (item.timeline) {
      fs.writeFileSync(path.join(timelineDir, `motion-${item.shotId}.json`), `${JSON.stringify(item.timeline, null, 2)}\n`, 'utf8');
    }
    timelineSummary.push({
      shotId: item.shotId,
      kind: item.kind,
      template: item.template,
      start: item.start,
      end: item.end,
      elements: item.timeline?.elements?.length || 0,
      templateVersion: item.timeline?.meta?.templateVersion || null,
      fonts: item.timeline ? [...new Set(item.timeline.elements.filter((e) => e.kind === 'text').map((e) => e.style?.fontSize))].sort((a, b) => b - a) : [],
    });
  }
  // SAPI fallback long-narration subtitle verification: real SRT cue parity +
  // real rendered frame pixel bbox/lines/footer gap (T-57 P1).
  let subtitleSapi = null;
  if (job.status === 'done' && fs.existsSync(video) && FFMPEG && PYTHON) {
    const srtPath = path.join(DATA, 'media', 'projects', projectId, 'subtitles.srt');
    if (fs.existsSync(srtPath)) {
      fs.copyFileSync(srtPath, path.join(outDir, 'subtitle-sapi.srt'));
      const parseSrtTime = (value) => {
        const [hms, ms] = String(value).split(',');
        const [h, m, ss] = hms.split(':');
        return Number(h) * 3600 + Number(m) * 60 + Number(ss) + Number(ms) / 1000;
      };
      const srtCues = fs.readFileSync(srtPath, 'utf8').trim().split(/\r?\n\r?\n+/).map((block) => {
        const [indexLine, timeLine, ...textLines] = block.split(/\r?\n/);
        const [a, b] = timeLine.split(' --> ');
        return {
          index: Number(indexLine),
          start: parseSrtTime(a),
          end: parseSrtTime(b),
          lines: textLines.filter(Boolean),
        };
      }).filter((cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end));
      const compareItem = illustrations.find((item) => item.kind === 'ppt-compare-cards');
      const compareStart = Number(compareItem?.start ?? 0);
      const compareEnd = Number(compareItem?.end ?? 0);
      const compareFooter = compareItem?.timeline?.elements?.find((e) => e.id === 'footer');
      const footerBottom = compareFooter ? Number(compareFooter.y) + Number(compareFooter.h) : null;
      // Illustration windows start 0.9s after the TTS shot start (lead-in) and end 0.1s
      // before the audio segment end; select SRT cues overlapping the shot segment.
      const compareCues = srtCues.filter((cue) => cue.end > compareStart - 1.2 && cue.start < compareEnd + 0.4);
      const targetCue = [...compareCues].sort((a, b) => b.lines.length - a.lines.length || (b.end - b.start) - (a.end - a.start))[0];
      const at = targetCue
        ? Number((((Math.max(targetCue.start, compareStart) + Math.min(targetCue.end, compareEnd)) / 2)).toFixed(2))
        : Number((compareStart + 1).toFixed(2));
      const frameFile = path.join(frameDir, 'e2e30-subtitle-3line.jpg');
      const extract = spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', String(at), '-i', video, '-frames:v', '1', '-q:v', '2', frameFile], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
      let measured = null;
      let pyError = '';
      if (extract.status === 0 && fs.existsSync(frameFile)) {
        const py = [
          'import json, sys',
          'from PIL import Image',
          'import numpy as np',
          'img = np.asarray(Image.open(sys.argv[1]).convert("RGB"))',
          'h, w = img.shape[:2]',
          'mask = (img[:, :, 0] > 235) & (img[:, :, 1] > 235) & (img[:, :, 2] > 235)',
          'y0 = 1341; y1 = min(h, 1660)',
          'sub = mask[y0:y1, :]',
          'rows = np.where(sub.sum(axis=1) >= 25)[0] + y0',
          'lines = []',
          'if len(rows):',
          '    start = prev = int(rows[0])',
          '    for yy in rows[1:]:',
          '        yy = int(yy)',
          '        if yy > prev + 7:',
          '            lines.append((start, prev)); start = yy',
          '        prev = yy',
          '    lines.append((start, prev))',
          '    lines = [(a, b) for a, b in lines if 15 <= b - a <= 85]',
          'xmin = w; xmax = 0',
          'for a, b in lines:',
          '    xs = np.where(mask[a:b + 1, :].any(axis=0))[0]',
          '    if len(xs): xmin = min(xmin, int(xs.min())); xmax = max(xmax, int(xs.max()))',
          'out = {"width": int(w), "height": int(h), "lines": len(lines), "top": int(lines[0][0]) if lines else None, "bottom": int(lines[-1][1]) if lines else None, "left": int(xmin) if lines else None, "right": int(xmax) if lines else None, "marginLeft": int(xmin) if lines else None, "marginRight": int(w - xmax) if lines else None}',
          'print(json.dumps(out))',
        ].join('\n');
        const pyRun = spawnSync(PYTHON, ['-c', py, frameFile], { encoding: 'utf8', timeout: 30000 });
        try { measured = JSON.parse(String(pyRun.stdout || '').trim().split(/\r?\n/).filter(Boolean).at(-1) || 'null'); } catch { measured = null; }
        if (!measured) pyError = String(pyRun.stderr || '').slice(-300);
        const mobileFile = path.join(mobileDir, 'mobile-390-e2e30-subtitle-3line.jpg');
        spawnSync(FFMPEG, ['-y', '-v', 'error', '-i', frameFile, '-vf', 'scale=390:-2', '-q:v', '3', mobileFile], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
      } else {
        pyError = String(extract.stderr || '').slice(-300);
      }
      const cueChecks = {
        compareHasMultipleCues: compareCues.length >= 2,
        cueMaxLines3: compareCues.length > 0 && compareCues.every((cue) => cue.lines.length >= 1 && cue.lines.length <= 3),
        cueMinDuration08: compareCues.length > 0 && compareCues.every((cue) => cue.end - cue.start >= 0.8 - 0.011),
        cueNonOverlapping: srtCues.every((cue, index) => index === 0 || cue.start >= srtCues[index - 1].end - 0.02),
        cueAlignsToShot: compareCues.length > 0
          && compareCues[0].start >= compareStart - 1.2
          && compareCues[0].start <= compareStart + 0.3
          && compareCues[compareCues.length - 1].end >= compareEnd - 0.3
          && compareCues[compareCues.length - 1].end <= compareEnd + 0.5,
      };
      const gap = measured && footerBottom !== null ? measured.top - footerBottom : null;
      const pixelChecks = {
        frameMeasured: Boolean(measured && measured.lines >= 1),
        maxLines3: Boolean(measured && measured.lines <= 3),
        threeLineCovered: Boolean(measured && measured.lines >= 2),
        leftMargin56: Boolean(measured && measured.marginLeft >= 56),
        rightMargin56: Boolean(measured && measured.marginRight >= 56),
        footerGap40: gap !== null && gap >= 40,
        noOverlapFooter: gap !== null && gap > 0,
      };
      const pass = Object.values(cueChecks).every(Boolean) && Object.values(pixelChecks).every(Boolean);
      subtitleSapi = {
        source: 'SAPI fallback long compare narration; real subtitles.srt + rendered frame y=1341..1660',
        srtFile: 'subtitle-sapi.srt',
        srtTotalCues: srtCues.length,
        compareWindow: [compareStart, compareEnd],
        compareCues: compareCues.map((cue) => ({ index: cue.index, start: cue.start, end: cue.end, duration: Number((cue.end - cue.start).toFixed(3)), lines: cue.lines })),
        cueCount: compareCues.length,
        targetCueAtSec: at,
        targetCueLines: targetCue?.lines?.length ?? null,
        footerBottom,
        gapToFooterBottom: gap,
        measured,
        frame: 'frames/e2e30-subtitle-3line.jpg',
        mobileFrame: 'mobile-390/mobile-390-e2e30-subtitle-3line.jpg',
        cueChecks,
        pixelChecks,
        pass,
        error: pyError,
      };
      if (!pass) console.error('[t56-local-perf] subtitle verification failed: ' + JSON.stringify(subtitleSapi));
    } else {
      subtitleSapi = { pass: false, error: 'subtitles.srt missing: ' + srtPath };
    }
  }

  fs.writeFileSync(path.join(outDir, 'perf-30s.json'), `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    projectId,
    jobId,
    jobStatus: job.status,
    wallMs: Date.now() - startedAt,
    timingLine,
    storyboardSec,
    totalSec,
    thresholds: { storyboard30sMax: 90, pass: storyboardSec !== null ? storyboardSec <= 90 : null },
    motionLine,
    videoDuration,
    videoBytes: fs.existsSync(video) ? fs.statSync(video).size : null,
    renderedWith: project.media.renderedWith,
    illustrations: timelineSummary,
    relevantLogs: messages.filter((line) => /分镜|PPT|耗时|warn|失败/.test(line)),
    subtitleSapi,
  }, null, 2)}\n`, 'utf8');

  // Real 30s output frame grabs for PPT shots (entrance / stable / exit) + mobile 390.
  if (job.status === 'done' && fs.existsSync(video) && FFMPEG) {
    for (const item of illustrations) {
      if (!['ppt-steps', 'ppt-compare-cards'].includes(item.kind)) continue;
      const label = item.kind === 'ppt-steps' ? 'steps' : 'compare';
      const span = Math.max(1, item.end - item.start);
      const phases = [
        ['entrance', Math.min(item.end - 0.2, item.start + 1.1)],
        ['stable', item.start + span * 0.72],
        ['exit', Math.max(item.start + 0.2, item.end - 0.12)],
      ];
      for (const [phase, time] of phases) {
        const out = path.join(frameDir, `e2e30-${label}-1080p-${phase}.jpg`);
        const extract = spawnSync(FFMPEG, [
          '-y', '-v', 'error', '-ss', time.toFixed(2), '-i', video,
          '-frames:v', '1', '-q:v', '2', out,
        ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
        if (extract.status !== 0) throw new Error(`ffmpeg frame failed ${label}/${phase}: ${extract.stderr}`);
        const mobile = path.join(mobileDir, `mobile-390-e2e30-${label}-${phase}.jpg`);
        const resize = spawnSync(FFMPEG, [
          '-y', '-v', 'error', '-i', out, '-vf', 'scale=390:-2', '-q:v', '3', mobile,
        ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
        if (resize.status !== 0) throw new Error(`ffmpeg mobile resize failed: ${resize.stderr}`);
      }
    }
  }
  if (subtitleSapi && !subtitleSapi.pass) throw new Error('SAPI subtitle verification failed');
  console.log(JSON.stringify({
    jobStatus: job.status,
    storyboardSec,
    totalSec,
    timingLine,
    jobId,
    illustrations: timelineSummary,
    subtitleSapi,
  }, null, 2));
  if (job.status !== 'done') throw new Error(`job status ${job.status}: ${job.error || ''}`);
} finally {
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
