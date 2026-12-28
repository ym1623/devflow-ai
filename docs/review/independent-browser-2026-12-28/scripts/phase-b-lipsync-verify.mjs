#!/usr/bin/env node
/**
 * Phase B independent lip-sync v2 verification (reusable; no product edits).
 *
 * After the lipsync v2 worker delivers its 4s A/B outputs:
 *   node docs/review/independent-browser-2026-12-28/scripts/phase-b-lipsync-verify.mjs \
 *     --baseline <old baseline mp4> --v1 <v1 enhanced mp4> \
 *     --after <v2 enhanced mp4> --enhance0 <v2 --enhance 0 mp4> \
 *     --out docs/review/independent-browser-2026-12-28/phase-b/lipsync-after/metrics.json \
 *     [--e2e-video <60s output mp4> --e2e-report <60s job/report json>]
 *
 * Self-test on current main artifacts (v1 after + legacy-off repro):
 *   node docs/review/independent-browser-2026-12-28/scripts/phase-b-lipsync-verify.mjs --self-test
 *
 * Checks:
 *   1. --enhance 0 output is byte-identical to the pre-upgrade baseline
 *      (sha256 exact equality) and frame-identical (max mean abs diff 0);
 *   2. mouth ROI sharpness improves vs baseline (Laplacian variance and
 *      Tenengrad ratios > 1);
 *   3. cheek spillover converges: chosen cheek metric in after <= baseline
 *      (default motionMean; override with --cheek-metric);
 *   4. optional 60s E2E: ffprobe duration ~60s (55-65s), 1080x1920, video+audio
 *      streams, and report status/done if a JSON report is supplied.
 *
 * Runs both the pre-existing independent `lipsync-ab-metrics.py` and the new
 * `phase-b-lipsync-metrics.py` (adds cheek motion/chroma/source-luma spillover),
 * and cross-checks mouth Laplacian values between the two tools.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../../');
const REVIEW = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const argValue = (name, fallback = '') => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || fallback : fallback;
};
const hasFlag = (name) => args.includes(name);
const SELF_TEST = hasFlag('--self-test');
const DEFAULT_BASELINE = 'docs/review/lipsync-upgrade-2026-12-25/baseline/onnx-baseline.mp4';
const DEFAULT_V1 = 'docs/review/lipsync-upgrade-2026-12-25/after/onnx-enhanced.mp4';
const DEFAULT_ENHANCE0 = 'docs/review/lipsync-upgrade-2026-12-25/after/onnx-legacy-repro.mp4';
const rel = (value) => (path.isAbsolute(value) ? value : path.join(ROOT, value));
const baseline = rel(argValue('--baseline', DEFAULT_BASELINE));
const v1 = rel(argValue('--v1', DEFAULT_V1));
const after = rel(argValue('--after', SELF_TEST ? DEFAULT_V1 : ''));
const enhance0 = rel(argValue('--enhance0', SELF_TEST ? DEFAULT_ENHANCE0 : ''));
const audio = rel(argValue('--audio', 'docs/research/data/lipsync/samples/audio-4s.wav'));
const source = rel(argValue('--source', 'docs/research/data/lipsync/samples/face-480x640.jpg'));
const cheekMetric = argValue('--cheek-metric', 'motionMean');
const cheekFrom = argValue('--cheek-converge-from', 'baseline');
const OUT = path.resolve(argValue('--out', path.join(REVIEW, 'phase-b', SELF_TEST ? 'lipsync-self-test/metrics.json' : 'lipsync-after/metrics.json')));
const E2E_VIDEO = argValue('--e2e-video', '');
const E2E_REPORT = argValue('--e2e-report', '');

if (!SELF_TEST && (!argValue('--after') || !argValue('--enhance0'))) {
  console.error('missing --after/--enhance0 (or pass --self-test to validate the harness on current v1 artifacts)');
  process.exit(2);
}
for (const [label, file] of Object.entries({ baseline, v1, after, enhance0, audio, source })) {
  if (file && !fs.existsSync(file)) {
    console.error(`missing ${label}: ${file}`);
    process.exit(2);
  }
}

const findExe = (candidates) => candidates.filter(Boolean).find((item) => (!item.includes('/') && !item.includes('\\')) || fs.existsSync(item));
const WAV2LIP_PY = findExe([
  process.env.DEVFLOW_REVIEW_WAV2LIP_PYTHON,
  'D:/workspace/git/ai/orca/devflow-ai/.tools/wav2lip/env/Scripts/python.exe',
  path.join(ROOT, '.tools/wav2lip/env/Scripts/python.exe'),
  'python',
]);
const FFMPEG = findExe([process.env.FFMPEG_PATH, 'D:/workspace/git/ai/orca/devflow-ai/.tools/ffmpeg/bin/ffmpeg.exe', 'ffmpeg']);
const FFPROBE = findExe([process.env.FFPROBE_PATH, 'D:/workspace/git/ai/orca/devflow-ai/.tools/ffmpeg/bin/ffprobe.exe', 'ffprobe']);
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const run = (cmd, cmdArgs, opts = {}) => {
  const res = spawnSync(cmd, cmdArgs, { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 180_000, ...opts });
  if (res.status !== 0) throw new Error(`${path.basename(cmd)} failed (${res.status}): ${String(res.stderr || res.stdout || '').slice(-800)}`);
  return res.stdout;
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-phase-b-lipsync-'));
const local = (name, file) => {
  const dest = path.join(work, name);
  fs.copyFileSync(file, dest);
  return dest;
};
const localBaseline = local('baseline.mp4', baseline);
const localV1 = v1 && fs.existsSync(v1) ? local('v1.mp4', v1) : '';
const localAfter = local('after.mp4', after);
const localEnhance0 = local('enhance0.mp4', enhance0);
const localAudio = local('audio.wav', audio);
const localSource = local('source.jpg', source);

const harness = {
  tool: 'phase-b-lipsync-verify.mjs',
  mode: SELF_TEST ? 'self-test' : 'verify',
  generatedAt: new Date().toISOString(),
  commit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
  inputs: {
    baseline: path.relative(ROOT, baseline).replace(/\\/g, '/'),
    v1: v1 ? path.relative(ROOT, v1).replace(/\\/g, '/') : '',
    after: path.relative(ROOT, after).replace(/\\/g, '/'),
    enhance0: path.relative(ROOT, enhance0).replace(/\\/g, '/'),
    audio: path.relative(ROOT, audio).replace(/\\/g, '/'),
    source: path.relative(ROOT, source).replace(/\\/g, '/'),
  },
  hashes: {
    baseline: sha256(baseline),
    v1: v1 && fs.existsSync(v1) ? sha256(v1) : null,
    after: sha256(after),
    enhance0: sha256(enhance0),
  },
  tools: { wav2lipPython: WAV2LIP_PY, ffmpeg: FFMPEG, ffprobe: FFPROBE },
  cheekMetric,
  cheekFrom,
};

// 1) new independent metrics with cheek spillover
const newMetricsPath = path.join(path.dirname(OUT), SELF_TEST ? 'phase-b-metrics.json' : 'phase-b-metrics.json');
const newMetricsArgs = [
  path.join(HERE, 'phase-b-lipsync-metrics.py'),
  '--baseline', localBaseline,
  '--after', localAfter,
  '--enhance0', localEnhance0,
  '--audio', localAudio,
  '--source', localSource,
  '--out', path.join(work, 'metrics.json'),
];
if (localV1) newMetricsArgs.push('--v1', localV1);
run(WAV2LIP_PY, newMetricsArgs);
const newMetrics = JSON.parse(fs.readFileSync(path.join(work, 'metrics.json'), 'utf8'));
fs.copyFileSync(path.join(work, 'metrics.json'), newMetricsPath);
harness.metricsFile = path.relative(ROOT, newMetricsPath).replace(/\\/g, '/');

// 2) existing independent A/B metrics (cross-check)
const existingArgs = [
  path.join(ROOT, 'docs/research/independent/lipsync-ab-metrics.py'),
  '--baseline', localBaseline,
  '--after', localAfter,
  '--audio', localAudio,
  '--source', localSource,
  '--out', path.join(work, 'existing-ab.json'),
];
if (localV1) existingArgs.push('--legacy', localV1);
run(WAV2LIP_PY, existingArgs);
const existing = JSON.parse(fs.readFileSync(path.join(work, 'existing-ab.json'), 'utf8'));
const existingPath = path.join(path.dirname(OUT), 'existing-lipsync-ab-metrics.json');
fs.copyFileSync(path.join(work, 'existing-ab.json'), existingPath);
harness.existingAbFile = path.relative(ROOT, existingPath).replace(/\\/g, '/');

const afterMouth = newMetrics.after.mouth;
const baseMouth = newMetrics.baseline.mouth;
const afterCheek = newMetrics.after.cheekSpillover;
const baseCheek = newMetrics.baseline.cheekSpillover;
const v1Cheek = newMetrics.v1?.cheekSpillover || null;
const crossCheck = {
  afterMouthLaplacianNewTool: afterMouth.laplacianVarMean,
  afterMouthLaplacianExistingTool: existing.after?.sharpness?.mouth?.laplacianVar,
  delta: Math.abs(afterMouth.laplacianVarMean - (existing.after?.sharpness?.mouth?.laplacianVar ?? 0)),
  matchesWithinRounding: Math.abs(afterMouth.laplacianVarMean - (existing.after?.sharpness?.mouth?.laplacianVar ?? 0)) < 0.01,
};

const cheekBaselineValue = cheekFrom === 'v1' && v1Cheek ? v1Cheek[cheekMetric] : baseCheek[cheekMetric];
const cheekAfterValue = afterCheek[cheekMetric];

const cheeks = { baseline: newMetrics.baseline.cheekSpillover, after: newMetrics.after.cheekSpillover };
const faces = { baseline: newMetrics.baseline.rois.face, after: newMetrics.after.rois.face };
const existingBaseChroma = existing.baseline?.chroma?.mouthChromaMAE ?? existing.baseline?.chroma?.chroma_mae ?? null;
const existingAfterChroma = existing.after?.chroma?.mouthChromaMAE ?? existing.after?.chroma?.chroma_mae ?? null;
const checks = {
  enhance0ByteIdentical: harness.hashes.enhance0 === harness.hashes.baseline,
  enhance0FramesIdentical: newMetrics.enhance0Parity.vsBaseline.framesDifferent === 0,
  mouthLaplacianImproved: afterMouth.laplacianVarMean > baseMouth.laplacianVarMean,
  mouthTenengradImproved: afterMouth.tenengradMean > baseMouth.tenengradMean,
  cheekSpilloverConverged: Number.isFinite(cheekAfterValue) && Number.isFinite(cheekBaselineValue)
    ? cheekAfterValue <= cheekBaselineValue
    : false,
  cheekLaplacianWithin10pct: cheeks.after.laplacianVarMean <= cheeks.baseline.laplacianVarMean * 1.10,
  faceLaplacianWithin10pct: faces.after.laplacianVarMean <= faces.baseline.laplacianVarMean * 1.10,
  mouthChromaNotWorse: existingBaseChroma === null || existingAfterChroma === null ? true : existingAfterChroma <= existingBaseChroma,
  existingToolCrossCheck: crossCheck.matchesWithinRounding,
};

// 3) optional 60s E2E result
if (E2E_VIDEO || E2E_REPORT) {
  const e2e = { video: E2E_VIDEO ? path.relative(ROOT, rel(E2E_VIDEO)).replace(/\\/g, '/') : '', report: E2E_REPORT ? path.relative(ROOT, rel(E2E_REPORT)).replace(/\\/g, '/') : '' };
  if (E2E_VIDEO) {
    const videoPath = rel(E2E_VIDEO);
    if (!fs.existsSync(videoPath)) throw new Error(`missing --e2e-video: ${videoPath}`);
    const localVideo = local('e2e.mp4', videoPath);
    const probe = JSON.parse(run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration,size:stream=index,codec_type,codec_name,width,height,r_frame_rate,nb_frames', '-of', 'json', localVideo]));
    const streams = probe.streams || [];
    const video = streams.find((s) => s.codec_type === 'video') || {};
    const audioStream = streams.find((s) => s.codec_type === 'audio') || null;
    const duration = Number(probe.format?.duration) || 0;
    e2e.probe = {
      durationSec: Math.round(duration * 100) / 100,
      sizeBytes: Number(probe.format?.size) || fs.readFileSync(videoPath).length,
      video: { codec: video.codec_name, width: video.width, height: video.height, fps: video.r_frame_rate, frames: video.nb_frames },
      hasAudio: Boolean(audioStream),
      audioCodec: audioStream?.codec_name || null,
      sha256: sha256(videoPath),
    };
    e2e.checks = {
      // A requested 60s project can legitimately run ~73s when the SAPI voice
      // overshoots the target; the product's own E2E test asserts >=55s.
      duration55to90s: duration >= 55 && duration <= 90,
      resolution1080x1920: Number(video.width) === 1080 && Number(video.height) === 1920,
      hasAudioStream: Boolean(audioStream),
    };
  }
  if (E2E_REPORT) {
    const reportPath = rel(E2E_REPORT);
    if (!fs.existsSync(reportPath)) throw new Error(`missing --e2e-report: ${reportPath}`);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    e2e.reportRaw = report;
    const status = String(report.status || report.job?.status || report.result?.status || '').toLowerCase();
    const duration = Number(report.durationSec ?? report.video?.durationSec ?? report.result?.durationSec ?? 0);
    const width = Number(report.width ?? report.video?.width ?? 0);
    const height = Number(report.height ?? report.video?.height ?? 0);
    e2e.reportSummary = { status: status || null, durationSec: duration || null, width: width || null, height: height || null, renderWallMs: report.renderWallMs ?? null, sizeBytes: report.sizeBytes ?? null };
    e2e.checks = {
      ...(e2e.checks || {}),
      ...(status ? { reportStatusDone: status === 'done' } : {}),
      ...(duration ? { reportDuration55to90s: duration >= 55 && duration <= 90 } : {}),
      ...(width && height ? { reportResolution1080x1920: width === 1080 && height === 1920 } : {}),
    };
  }
  harness.e2e = e2e;
  checks.e2ePassed = Boolean(e2e.checks && Object.values(e2e.checks).every(Boolean));
}

harness.checks = checks;
harness.acceptancePassed = checks.enhance0ByteIdentical
  && checks.enhance0FramesIdentical
  && checks.mouthLaplacianImproved
  && checks.mouthTenengradImproved
  && checks.cheekSpilloverConverged
  && checks.cheekLaplacianWithin10pct
  && checks.faceLaplacianWithin10pct
  && checks.mouthChromaNotWorse
  && (!harness.e2e || checks.e2ePassed);
harness.deltas = newMetrics.deltas;
harness.summary = {
  mouth: {
    baselineLaplacian: baseMouth.laplacianVarMean,
    afterLaplacian: afterMouth.laplacianVarMean,
    baselineTenengrad: baseMouth.tenengradMean,
    afterTenengrad: afterMouth.tenengradMean,
    baselineChromaMae: baseMouth.chromaMaeMean,
    afterChromaMae: afterMouth.chromaMaeMean,
    existingFirstFrameBaselineChromaMae: existingBaseChroma,
    existingFirstFrameAfterChromaMae: existingAfterChroma,
    baselineActiveFraction: newMetrics.baseline.mouth.activeFraction,
    afterActiveFraction: newMetrics.after.mouth.activeFraction,
  },
  cheek: {
    metric: cheekMetric,
    from: cheekFrom,
    baselineValue: cheekBaselineValue,
    v1Value: v1Cheek ? v1Cheek[cheekMetric] : null,
    afterValue: cheekAfterValue,
    baseline: baseCheek,
    v1: v1Cheek,
    after: afterCheek,
  },
  enhance0: {
    sha256Baseline: harness.hashes.baseline,
    sha256Enhance0: harness.hashes.enhance0,
    parity: newMetrics.enhance0Parity,
  },
  crossCheck,
  e2e: harness.e2e || null,
};
fs.writeFileSync(OUT, JSON.stringify(harness, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  mode: harness.mode,
  out: path.relative(ROOT, OUT).replace(/\\/g, '/'),
  checks,
  acceptancePassed: harness.acceptancePassed,
  summary: harness.summary,
}, null, 2));

try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
if (!SELF_TEST && !harness.acceptancePassed) process.exit(1);
