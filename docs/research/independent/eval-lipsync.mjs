#!/usr/bin/env node
/**
 * Independent lip-sync output evaluator.
 *
 * Copies inputs to a temp work dir first (DSH worktree file protection makes
 * child Python/ffmpeg processes fail on repo-resident media), extracts frames
 * and a 16k mono wav with ffmpeg, computes coarse objective metrics through
 * lipsync-metrics.py, builds a 5-frame contact sheet, and writes JSON + MD.
 *
 *   node docs/research/independent/eval-lipsync.mjs \
 *     --video <out.mp4> --audio <voice.wav> --out <evidence-dir> \
 *     [--face <portrait.png>] [--roi 0.33,0.40,0.67,0.56] [--fps 25]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

function parseArgs(argv) {
  const out = { fps: 25, roi: '0.33,0.40,0.67,0.56', out: path.join(ROOT, 'docs/review/independent-baseline-2026-12-25/lipsync/eval') };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--video') out.video = argv[++i];
    else if (key === '--audio') out.audio = argv[++i];
    else if (key === '--face') out.face = argv[++i];
    else if (key === '--out') out.out = path.resolve(argv[++i]);
    else if (key === '--roi') out.roi = argv[++i];
    else if (key === '--fps') out.fps = Number(argv[++i]);
    else if (key === '--help') out.help = true;
  }
  return out;
}

function findExe(candidates) {
  for (const item of candidates) {
    if (!item) continue;
    if (!item.includes('/') && !item.includes('\\')) return item;
    if (fs.existsSync(item)) return item;
  }
  return candidates[candidates.length - 1];
}

const ffmpeg = findExe([
  process.env.FFMPEG_PATH,
  path.join(ROOT, '.tools/ffmpeg/bin/ffmpeg.exe'),
  'D:/workspace/git/ai/orca/devflow-ai/.tools/ffmpeg/bin/ffmpeg.exe',
  'ffmpeg',
]);
const ffprobe = findExe([
  process.env.FFPROBE_PATH,
  path.join(ROOT, '.tools/ffmpeg/bin/ffprobe.exe'),
  'D:/workspace/git/ai/orca/devflow-ai/.tools/ffmpeg/bin/ffprobe.exe',
  'ffprobe',
]);
const python = findExe([
  process.env.DEVFLOW_REVIEW_PYTHON,
  path.join(ROOT, '.tools/pyenv/Scripts/python.exe'),
  'D:/workspace/git/ai/orca/devflow-ai/.tools/pyenv/Scripts/python.exe',
  'python',
]);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, ...options });
  if (result.status !== 0) {
    throw new Error(`${path.basename(command)} failed (${result.status}): ${(result.stderr || result.stdout || '').slice(-1000)}`);
  }
  return result;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.video || !args.audio) {
  console.log('Usage: node eval-lipsync.mjs --video <mp4> --audio <wav|mp3> --out <dir> [--face <png>] [--roi x0,y0,x1,y1] [--fps 25]');
  process.exit(args.help ? 0 : 2);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ind-lipsync-eval-'));
const result = { ok: false, tool: 'eval-lipsync.mjs', video: path.resolve(args.video), audio: path.resolve(args.audio), roi: args.roi, fps: args.fps };
try {
  const videoLocal = path.join(work, 'output.mp4');
  const audioLocal = path.join(work, 'audio' + path.extname(args.audio || '.wav'));
  fs.copyFileSync(args.video, videoLocal);
  fs.copyFileSync(args.audio, audioLocal);
  let faceLocal = null;
  if (args.face) {
    faceLocal = path.join(work, 'face' + path.extname(args.face));
    fs.copyFileSync(args.face, faceLocal);
  }

  const probe = JSON.parse(run(ffprobe, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,r_frame_rate,avg_frame_rate,nb_frames,codec_name:format=duration',
    '-of', 'json', videoLocal,
  ]).stdout);
  const stream = probe.streams?.[0] || {};
  const [num, den] = String(stream.avg_frame_rate || stream.r_frame_rate || '25/1').split('/').map(Number);
  const meta = {
    width: Number(stream.width) || null,
    height: Number(stream.height) || null,
    fps: Number(args.fps),
    sourceFps: den ? Math.round((num / den) * 1000) / 1000 : null,
    durationSec: Number(probe.format?.duration) || null,
    codec: stream.codec_name || null,
  };
  const framesDir = path.join(work, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });
  run(ffmpeg, ['-y', '-v', 'error', '-i', videoLocal, '-vf', `fps=${args.fps}`, path.join(framesDir, 'frame-%05d.png')]);
  const audioWav = path.join(work, 'audio-16k.wav');
  run(ffmpeg, ['-y', '-v', 'error', '-i', audioLocal, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audioWav]);
  const frames = fs.readdirSync(framesDir).filter((name) => name.endsWith('.png')).sort();
  meta.frameCount = frames.length;
  if (!meta.durationSec) meta.durationSec = frames.length / args.fps;

  const metaFile = path.join(work, 'meta.json');
  const metricsFile = path.join(work, 'metrics.json');
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2), 'utf8');
  run(python, [
    path.join(HERE, 'lipsync-metrics.py'),
    '--frames-dir', framesDir,
    '--audio', audioWav,
    '--meta', metaFile,
    '--out', metricsFile,
    '--roi', args.roi,
  ]);
  const metrics = JSON.parse(fs.readFileSync(metricsFile, 'utf8'));

  const picks = [0, 0.2, 0.45, 0.7, 0.95].map((ratio) => frames[Math.min(frames.length - 1, Math.max(0, Math.round(ratio * (frames.length - 1))))]);
  const sheetFile = path.join(work, 'contact-sheet.png');
  const labels = picks.map((name, index) => {
    const idx = frames.indexOf(name);
    return `${(idx / args.fps).toFixed(1)}s`;
  }).join(',');
  run(python, [
    path.join(HERE, 'make-contact-sheet.py'),
    '--out', sheetFile,
    '--cols', '5',
    '--thumb-width', '288',
    '--labels', labels,
    ...picks.map((name) => path.join(framesDir, name)),
  ]);

  fs.mkdirSync(args.out, { recursive: true });
  fs.copyFileSync(metricsFile, path.join(args.out, 'metrics.json'));
  fs.copyFileSync(sheetFile, path.join(args.out, 'contact-sheet.png'));
  for (const [index, name] of picks.entries()) {
    fs.copyFileSync(path.join(framesDir, name), path.join(args.out, `frame-${String(index + 1).padStart(2, '0')}-${name.replace('frame-', '')}`));
  }
  fs.writeFileSync(path.join(args.out, 'meta.json'), JSON.stringify({ ...meta, workDirCleaned: true }, null, 2), 'utf8');
  if (faceLocal) fs.copyFileSync(faceLocal, path.join(args.out, `input-face${path.extname(faceLocal)}`));
  const md = [
    `# Lip-sync output metrics (${path.basename(args.video)})`,
    '',
    `- Video: ${meta.width}x${meta.height}, ${meta.fps}fps extracted (source ${meta.sourceFps}fps), ${meta.frameCount} frames, ${meta.durationSec}s, codec ${meta.codec}`,
    `- Mouth ROI: ${args.roi} (normalized)`,
    `- Mouth motion energy: mean ${metrics.metrics.mouthEnergyMean}, max ${metrics.metrics.mouthEnergyMax}, p95 ${metrics.metrics.mouthMotionP95}`,
    `- Audio RMS envelope mean: ${metrics.metrics.audioEnvelopeMean}`,
    `- Pearson r (mouth energy vs audio envelope, lag 0): ${metrics.metrics.mouthVsAudioPearsonLag0}`,
    `- Best lag within ±3 frames: ${metrics.metrics.bestLagFrames} frame(s), r=${metrics.metrics.bestLagR}`,
    `- Contact sheet: contact-sheet.png`,
    '',
    '## Limitations',
    '',
    ...metrics.limitations.map((item) => `- ${item}`),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(args.out, 'SUMMARY.md'), md, 'utf8');
  result.ok = true;
  result.out = args.out;
  result.meta = meta;
  result.metrics = metrics.metrics;
  result.files = fs.readdirSync(args.out).sort();
  console.log(JSON.stringify(result, null, 2));
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
