/**
 * T-48 storyboard motion planning and frame-sequence cache/render orchestration.
 * The motion engine is a local Python/PIL process; timelines are data-only and
 * never evaluated as code. Cache writes are staged in `.tmp-*` dirs and
 * atomically renamed; identical keys render once.
 */
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CACHE_DIR, ENGINE_DIR, MEDIA_DIR, PROJECT_ROOT, PYTHON_CANDIDATES, TOOLS_DIR } from './config.ts';
import { mediaFontFiles } from './fonts.ts';
import { createProbeCache } from './probe-cache.ts';
import {
  SCENE_ELEMENT_ANIMATIONS,
  buildElementTimings,
  canonicalJson,
  motionSeed,
  motionTimelineKey,
  resolveMotionStyle,
  safeArea,
  safeContentBox,
  sentenceSegments,
  validateTimeline,
} from './motion-spec.ts';
import type {
  ElementAnimation,
  ElementTimingItem,
  LayerAssetManifest,
  MotionElementBase,
  MotionTimeline,
  ShotTransition,
  StoryboardKind,
} from './motion-spec.ts';
import type { RenderEnhancements } from './enhancements.ts';
import type { Project, ProjectIllustration } from './types.ts';
import { mediaFilePath } from './utils.ts';

export interface MotionPlanInput {
  project: Project;
  illustration: ProjectIllustration;
  timing: { shotId: string; start: number; end: number };
  effective: RenderEnhancements;
  layers?: LayerAssetManifest;
  layersDir?: string;
  sourceFile?: string;
  resolution?: '720p' | '1080p';
  width?: number;
  height?: number;
  seed?: number;
}

export interface MotionEngineRunInput {
  timeline: MotionTimeline;
  timelineFile: string;
  layersDir?: string;
  outDir: string;
  width: number;
  height: number;
  fps: number;
  fontFile?: string;
  timeoutMs: number;
}

export type RunMotionEngine = (input: MotionEngineRunInput) => Promise<void>;

export interface RenderStoryboardInput {
  projectId: string;
  shotId: string;
  timeline: MotionTimeline | null;
  layersDir?: string;
  width: number;
  height: number;
  fps: number;
  timeoutMs?: number;
  cacheRoot?: string;
  fontFile?: string;
  engineHash?: string;
  runEngine?: RunMotionEngine;
}

export interface RenderStoryboardResult {
  key: string;
  dir: string;
  frames: number;
  fps: number;
  cached: boolean;
  durationMs: number;
}

/**
 * Adaptive motion render concurrency (T-56 AC8): explicit env override wins
 * (clamped 1-6); otherwise use 4 workers on 4+ CPUs and 6 on 8+ CPUs (bounded
 * to keep peak memory/disk healthy on 16GB hosts).
 */
export function motionRenderConcurrency(env = process.env, cpuCount) {
  const raw = Number(env.DEVFLOW_MOTION_CONCURRENCY);
  if (Number.isFinite(raw) && raw > 0) return Math.max(1, Math.min(6, Math.floor(raw)));
  const cpus = Number.isFinite(Number(cpuCount)) && Number(cpuCount) > 0
    ? Math.floor(Number(cpuCount))
    : (typeof os.availableParallelism === 'function' ? os.availableParallelism() : (os.cpus()?.length || 4));
  if (cpus >= 8) return 6;
  if (cpus >= 4) return 4;
  return Math.max(2, Math.min(4, cpus));
}

/** Adaptive per-shot motion budget: 1080p 10-15s shots get ~170-220s (cap 300s). */
export function motionRenderTimeoutMs(timeline: MotionTimeline, width?: number, height?: number): number {
  const w = Math.max(1, Math.round(width || timeline.width || 1080));
  const h = Math.max(1, Math.round(height || timeline.height || 1920));
  const fps = Math.max(1, Number(timeline.fps) || 25);
  const duration = Math.max(0.2, Number(timeline.window?.duration) || 1);
  const frames = Math.max(1, Math.round(duration * fps));
  const pixelScale = Math.max(0.3, (w * h) / (1080 * 1920));
  const budget = Math.ceil(frames * 550 * pixelScale) + 15_000;
  return Math.min(300_000, Math.max(60_000, budget));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function resolveMediaFile(url: string | undefined): string {
  if (!url) return '';
  if (path.isAbsolute(url)) return url;
  return path.join(MEDIA_DIR, mediaFilePath(url));
}

export async function planMotionTimeline(input: MotionPlanInput): Promise<MotionTimeline | null> {
  const { project, illustration, timing, effective } = input;
  if (!effective || effective.motion === 'off') return null;
  const kind: StoryboardKind = illustration.custom
    ? 'custom'
    : (illustration.kind || 'hand-drawn');
  if (kind === 'ppt-steps' || kind === 'ppt-compare-cards') return null;
  const motionLevel = effective.motion === 'basic' ? 'basic' : 'rich';
  const style = resolveMotionStyle(effective.motionStyle, kind);
  const resolution = input.resolution || '1080p';
  const area = safeArea(project.ratio || '9:16', resolution);
  const width = input.width || input.layers?.base?.width || area.canvas.width;
  const height = input.height || input.layers?.base?.height || area.canvas.height;
  const start = Number.isFinite(illustration.start) ? illustration.start : timing.start;
  const endRaw = Number.isFinite(illustration.end) ? illustration.end : timing.end;
  const end = Math.max(start + 0.6, endRaw);
  const duration = round3(end - start);
  const labels = (illustration.labels || []).map(String);
  const expression = illustration.expression || 'blank';
  const seed = input.seed ?? motionSeed(project.id, illustration.shotId, kind, labels, expression, effective.motionStyle || 'auto');
  const shot = project.script?.shots?.find((item) => item.id === illustration.shotId);
  const shotText = shot?.text || labels.join(' ');
  const transitions: ShotTransition[] = style === 'business'
    ? ['slide', 'zoom', 'fade', 'wipe']
    : ['wipe', 'fade', 'slide', 'zoom'];
  const transition = motionLevel === 'basic'
    ? { in: 'fade' as ShotTransition, out: 'fade' as ShotTransition }
    : {
      in: transitions[Math.abs(seed) % transitions.length],
      out: transitions[(Math.abs(seed) + 1) % transitions.length],
    };

  if (kind === 'custom') {
    const source = input.sourceFile || resolveMediaFile(illustration.url);
    const sourceHash = source && fs.existsSync(source)
      ? createHash('sha256').update(fs.readFileSync(source)).digest('hex')
      : '';
    // Keep the timeline free of absolute host paths; the renderer receives
    // the containing media directory via layersDir (and basename is unique
    // per project/shot).
    const asset = source ? path.basename(source) : (illustration.url || '');
    const element: MotionElementBase = {
      id: 'custom-image',
      kind: 'image',
      layer: 1,
      x: 0,
      y: 0,
      w: width,
      h: height,
      at: 0,
      duration: Math.min(0.6, Math.max(0.2, duration * 0.2)),
      hold: duration,
      animation: motionLevel === 'rich' ? 'scale-in' : 'fade',
      asset,
      group: 0,
      safe: false,
      kenBurns: {
        fromScale: 1,
        toScale: motionLevel === 'rich' ? 1.10 : 1.04,
        panX: motionLevel === 'rich' ? Math.round(width * 0.03) * (Math.abs(seed) % 2 === 0 ? 1 : -1) : 0,
        panY: motionLevel === 'rich' ? Math.round(height * 0.015) : 0,
      },
      ...(motionLevel === 'rich'
        ? {
          emphasis: 'pulse' as ElementAnimation,
          emphasisAt: Math.min(duration - 0.2, Math.max(0.6, duration * 0.35)),
          emphasisDuration: Math.min(0.8, Math.max(0.3, duration * 0.2)),
        }
        : {}),
    };
    const timeline: MotionTimeline = {
      version: 1,
      projectId: project.id,
      shotId: illustration.shotId,
      kind: 'custom',
      style,
      motionLevel,
      width,
      height,
      fps: 25,
      seed,
      window: { start, end, duration },
      background: { color: '#0b0d10' },
      elements: [element],
      transition,
      meta: { scene: 'custom', custom: true, labels, expression, sourceHash },
    };
    return validateTimeline(timeline).ok ? timeline : null;
  }

  const scene = illustration.scene || input.layers?.scene || 'bulb';
  const segments = sentenceSegments(shotText, duration);
  const rawElements = input.layers?.elements || [];
  const timingItems: ElementTimingItem[] = [];
  let propIndex = 0;
  let labelSeq = 0;
  for (const element of rawElements) {
    if (element.kind === 'character') {
      timingItems.push({ id: element.id, group: 0, key: false });
    } else if (element.kind === 'text' || element.kind === 'label') {
      const labelIndex = element.labelIndex ?? labelSeq;
      labelSeq += 1;
      timingItems.push({
        id: element.id,
        group: Math.min(Math.max(0, labelIndex), Math.max(0, segments.length - 1)),
        key: labelIndex === 0,
      });
    } else {
      timingItems.push({
        id: element.id,
        group: Math.min(propIndex, Math.max(0, segments.length - 1)),
        key: propIndex === 0,
      });
      propIndex += 1;
    }
  }
  const built = buildElementTimings(timingItems, segments, { start, end, level: motionLevel });
  const timingById = new Map(built.timings.map((item) => [item.id, item]));
  const elements: MotionElementBase[] = [];
  const backgroundAsset = input.layers?.base?.file || resolveMediaFile(illustration.url);
  const characterFrames = input.layers?.characterFrames;
  const sourceRect = (raw: (typeof rawElements)[number]) => {
    if (raw.kind === 'character' && characterFrames) {
      return { x: characterFrames.x, y: characterFrames.y, w: characterFrames.w, h: characterFrames.h };
    }
    return { x: raw.x, y: raw.y, w: raw.w, h: raw.h };
  };
  // Fit the whole foreground group into the safe content box (4% margin,
  // below title/PiP, above the 3-line subtitle band) so wide/square canvases
  // and 9:16 PiP never clip props/labels into forbidden zones.
  const boxes = rawElements.map(sourceRect).filter((box) => box.w > 0 && box.h > 0);
  const union = boxes.length
    ? {
      x: Math.min(...boxes.map((box) => box.x)),
      y: Math.min(...boxes.map((box) => box.y)),
      w: Math.max(...boxes.map((box) => box.x + box.w)) - Math.min(...boxes.map((box) => box.x)),
      h: Math.max(...boxes.map((box) => box.y + box.h)) - Math.min(...boxes.map((box) => box.y)),
    }
    : { x: 0, y: 0, w: width, h: height };
  const contentBox = safeContentBox(area, area.gap);
  const fitScale = Math.min(1, contentBox.w / Math.max(1, union.w), contentBox.h / Math.max(1, union.h));
  const fitX = contentBox.x + (contentBox.w - union.w * fitScale) / 2 - union.x * fitScale;
  const fitY = contentBox.y + (contentBox.h - union.h * fitScale) / 2 - union.y * fitScale;
  // The base plate (ground lines/paper) receives the same affine transform as
  // the foreground group so it stays aligned and inside the safe content box.
  const baseW = Math.max(1, Math.round(width * fitScale));
  const baseH = Math.max(1, Math.round(height * fitScale));
  const baseX = Math.round(fitX);
  const baseY = Math.round(fitY);
  elements.push({
    id: 'background',
    kind: 'background',
    layer: 0,
    x: baseX,
    y: baseY,
    w: baseW,
    h: baseH,
    at: 0,
    duration: 0.1,
    hold: duration,
    animation: 'none',
    asset: backgroundAsset,
    safe: false,
  });
  for (const raw of rawElements) {
    const timingItem = timingById.get(raw.id) || {
      id: raw.id,
      at: 0,
      duration: 0.4,
      hold: Math.max(0.4, duration),
      group: 0,
    };
    const isCharacter = raw.kind === 'character';
    const isText = raw.kind === 'text' || raw.kind === 'label';
    let animation: ElementAnimation;
    if (isCharacter) {
      animation = motionLevel === 'basic' ? 'fade' : 'slide-up';
    } else if (isText) {
      animation = motionLevel === 'basic' ? 'fade' : (style === 'business' ? 'fade' : (raw.labelIndex === 0 ? 'slide-up' : 'wipe'));
    } else {
      const mapped = SCENE_ELEMENT_ANIMATIONS[scene]?.[raw.id];
      animation = motionLevel === 'basic' ? 'fade' : (style === 'business' ? 'slide-up' : (mapped || 'wipe'));
    }
    if (motionLevel === 'basic' && !['none', 'fade', 'slide-up', 'slide-left', 'slide-right'].includes(animation)) {
      animation = 'fade';
    }
    const rawBox = sourceRect(raw);
    const x = Math.round(rawBox.x * fitScale + fitX);
    const y = Math.round(rawBox.y * fitScale + fitY);
    const w = Math.max(2, Math.round(rawBox.w * fitScale));
    const h = Math.max(2, Math.round(rawBox.h * fitScale));
    const extra: Partial<MotionElementBase> = {};
    if (isCharacter && characterFrames) {
      extra.framesDir = characterFrames.dir;
      extra.frames = characterFrames.frames;
      extra.frameFps = characterFrames.fps || 12;
    }
    const element: MotionElementBase = {
      id: raw.id,
      kind: isCharacter ? 'character' : isText ? 'text' : 'image',
      layer: 1 + elements.length,
      x,
      y,
      w,
      h,
      at: timingItem.at,
      duration: timingItem.duration,
      hold: Math.max(0.4, timingItem.hold),
      animation,
      asset: raw.file,
      group: timingItem.group,
      safe: true,
      ...(raw.text ? { text: raw.text } : {}),
      ...(motionLevel === 'rich' ? { exitAnimation: 'fade' as const } : {}),
      ...extra,
    };
    if (motionLevel === 'rich' && isText && raw.labelIndex === 0) {
      element.emphasis = 'underline';
      element.emphasisAt = round3(Math.min(duration - 0.2, timingItem.at + timingItem.duration + 0.25));
      element.emphasisDuration = 0.5;
    }
    elements.push(element);
  }
  const timeline: MotionTimeline = {
    version: 1,
    projectId: project.id,
    shotId: illustration.shotId,
    kind: 'hand-drawn',
    style,
    motionLevel,
    width,
    height,
    fps: 25,
    seed,
    window: { start, end, duration },
    background: { color: style === 'sketch' ? '#fbf7ee' : '#ffffff' },
    elements,
    transition,
    meta: { scene, labels, expression },
  };
  const repaired = repairTimelineToSafeBox(timeline);
  if (!repaired && process.env.DEVFLOW_DEBUG_MOTION) {
    console.error('hand-drawn timeline rejected', scene, width, height, validateTimeline(timeline).issues);
  }
  return repaired ? timeline : null;
}

function repairTimelineToSafeBox(timeline: MotionTimeline): boolean {
  const initial = validateTimeline(timeline);
  if (initial.ok) return true;
  const width = timeline.width;
  const height = timeline.height;
  const ratio = width > height * 1.2 ? '16:9' : Math.abs(width - height) < 8 ? '1:1' : '9:16';
  const resolution = (height === 720 || height === 1280 || (ratio === '1:1' && width === 720)) ? '720p' : '1080p';
  const area = safeArea(ratio, resolution);
  const box = safeContentBox(area, area.gap);
  for (const element of timeline.elements) {
    if (element.safe === false || element.kind === 'background') continue;
    const w = Math.min(element.w, box.w);
    const h = Math.min(element.h, box.h);
    element.w = Math.max(1, Math.round(w));
    element.h = Math.max(1, Math.round(h));
    element.x = Math.round(Math.min(Math.max(element.x, box.x), box.x + box.w - element.w));
    element.y = Math.round(Math.min(Math.max(element.y, box.y), box.y + box.h - element.h));
  }
  return validateTimeline(timeline).ok;
}

function pythonCandidates(): string[] {
  return [...new Set([
    process.env.VOICESTAGE_PYTHON,
    process.env.DEVFLOW_MOTION_PYTHON,
    path.join(TOOLS_DIR, 'pyenv', 'Scripts', 'python.exe'),
    path.join(TOOLS_DIR, 'pyenv', 'bin', 'python'),
    ...PYTHON_CANDIDATES,
    'python3',
    'python',
  ].filter(Boolean) as string[])];
}

function findPython(): string {
  for (const candidate of pythonCandidates()) {
    if (candidate.includes('/') || candidate.includes('\\')) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      return candidate;
    }
  }
  return 'python3';
}

function probeMotionEngine(): Promise<{ ready: boolean; python: string; script: string; message: string }> {
  return new Promise((resolve) => {
    const script = path.join(ENGINE_DIR, 'motion-engine.py');
    if (!fs.existsSync(script)) {
      resolve({ ready: false, python: '', script, message: '缺少 backend/engines/motion-engine.py' });
      return;
    }
    const python = findPython();
    let settled = false;
    let child;
    const finish = (ready: boolean, message: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ready, python: ready ? python : '', script, message });
    };
    try {
      child = spawn(python, ['-c', 'import PIL, numpy; print("ok")'], {
        cwd: PROJECT_ROOT,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({ ready: false, python: '', script, message: `无法启动 Python：${(error as Error).message}` });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      finish(false, '动效引擎 Python 探测超时');
    }, 15000);
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr?.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-1000); });
    child.on('error', (error) => finish(false, `动效引擎 Python 不可用：${error.message}`));
    child.on('close', (code) => {
      if (code === 0 && stdout.includes('ok')) {
        finish(true, '分镜动效引擎可用（Python + Pillow/numpy，本机 CPU）');
      } else {
        finish(false, `动效引擎依赖不可用：${stderr.trim().split(/\r?\n/).pop() || `退出码 ${code}`}`);
      }
    });
  });
}

const engineStatusCache = createProbeCache(probeMotionEngine);

export async function motionEngineStatus(options: { force?: boolean } = {}): Promise<{
  ready: boolean;
  python: string;
  script: string;
  message: string;
}> {
  return engineStatusCache.get(Boolean(options.force));
}

let cachedEngineHash: string | null = null;

export function storyboardEngineHash(): string {
  if (cachedEngineHash) return cachedEngineHash;
  const hash = createHash('sha256');
  for (const name of ['motion-engine.py', 'stick_illustration.py', 'stick_animate.py']) {
    const file = path.join(ENGINE_DIR, name);
    hash.update(name);
    hash.update('\0');
    hash.update(fs.existsSync(file) ? fs.readFileSync(file) : 'missing');
    hash.update('\0');
  }
  cachedEngineHash = hash.digest('hex').slice(0, 24);
  return cachedEngineHash;
}

function defaultFontFile(): string {
  if (process.env.DEVFLOW_FONT || process.env.VOICESTAGE_FONT) {
    return process.env.DEVFLOW_FONT || process.env.VOICESTAGE_FONT || '';
  }
  return mediaFontFiles()[0] || '';
}

function fontKey(fontFile: string): string {
  if (!fontFile) return '';
  try {
    const stat = fs.statSync(fontFile);
    return `${path.basename(fontFile)}:${stat.size}:${Math.round(stat.mtimeMs)}`;
  } catch {
    return path.basename(fontFile);
  }
}

export const spawnMotionEngine: RunMotionEngine = async (input) => {
  const python = findPython();
  const args = [
    path.join(ENGINE_DIR, 'motion-engine.py'),
    '--timeline', input.timelineFile,
    ...(input.layersDir ? ['--layers-dir', input.layersDir] : []),
    '--out-dir', input.outDir,
    '--width', String(input.width),
    '--height', String(input.height),
    '--fps', String(input.fps),
    ...(input.fontFile ? ['--font-file', input.fontFile] : []),
  ];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(python, args, {
      cwd: PROJECT_ROOT,
      windowsHide: true,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    let stdout = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, Math.max(1000, input.timeoutMs || 60000));
    child.stdout?.on('data', (chunk) => { stdout = (stdout + chunk.toString()).slice(-4000); });
    child.stderr?.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-600) || stdout.slice(-200) || `动效引擎退出码 ${code}`));
    });
  });
};

function frameFiles(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter((name) => /^frame-\d{5}\.png$/.test(name)).sort();
  } catch {
    return [];
  }
}

function readFrameCache(dir: string, key: string, expectedFrames: number): { frames: number; fps: number; width: number; height: number } | null {
  const metaFile = path.join(dir, 'meta.json');
  if (!fs.existsSync(metaFile)) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, any>;
    if (meta.version !== 1 && meta.cacheVersion !== 1) return null;
    if (meta.key !== undefined && meta.key !== key) return null;
    const frames = Number(meta.frames) || 0;
    if (frames !== expectedFrames) return null;
    const files = frameFiles(dir);
    if (files.length < expectedFrames) return null;
    for (const name of files.slice(0, expectedFrames)) {
      const stat = fs.statSync(path.join(dir, name));
      if (!stat.isFile() || stat.size <= 0) return null;
    }
    return {
      frames,
      fps: Number(meta.fps) || 25,
      width: Number(meta.width) || 0,
      height: Number(meta.height) || 0,
    };
  } catch {
    return null;
  }
}

const inflight = new Map<string, Promise<{ dir: string; frames: number; fps: number }>>();

export async function renderStoryboardMotion(input: RenderStoryboardInput): Promise<RenderStoryboardResult | null> {
  if (!input.timeline) return null;
  const started = Date.now();
  const timeline = input.timeline;
  const safety = validateTimeline(timeline);
  if (!safety.ok) {
    throw new Error(`MotionTimeline 安全区/文本校验失败：${safety.issues.map((issue) => `${issue.code}:${issue.message}`).join('；')}`);
  }
  const width = Math.max(1, Math.round(input.width || timeline.width));
  const height = Math.max(1, Math.round(input.height || timeline.height));
  const fps = Math.max(1, Math.round(input.fps || timeline.fps || 25));
  const expectedFrames = Math.max(1, Math.round((timeline.window?.duration || 1) * fps));
  const fontFile = input.fontFile !== undefined ? input.fontFile : defaultFontFile();
  const cacheRoot = input.cacheRoot || path.join(CACHE_DIR, 'storyboard-frames');
  const engineHash = input.engineHash || storyboardEngineHash();
  const keyInput = motionTimelineKey(timeline, `${engineHash}|${width}x${height}@${fps}|${fontKey(fontFile)}`);
  const key = keyInput;
  const finalDir = path.join(cacheRoot, key);
  const cached = readFrameCache(finalDir, key, expectedFrames);
  if (cached) {
    return { key, dir: finalDir, frames: cached.frames, fps: cached.fps, cached: true, durationMs: Date.now() - started };
  }
  const inflightKey = `${cacheRoot}::${key}`;
  const running = inflight.get(inflightKey);
  if (running) {
    const entry = await running;
    return { key, dir: entry.dir, frames: entry.frames, fps: entry.fps, cached: true, durationMs: Date.now() - started };
  }
  const runEngine = input.runEngine || spawnMotionEngine;
  const promise = (async () => {
    fs.mkdirSync(cacheRoot, { recursive: true });
    const staging = path.join(cacheRoot, `.tmp-${key}-${process.pid}-${randomUUID().slice(0, 8)}`);
    fs.mkdirSync(staging, { recursive: true });
    const timelineFile = path.join(staging, 'timeline.json');
    fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
    const timeoutMs = Math.max(100, input.timeoutMs ?? motionRenderTimeoutMs(timeline, width, height));
    let timeoutHandle: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        runEngine({
          timeline,
          timelineFile,
          layersDir: input.layersDir,
          outDir: staging,
          width,
          height,
          fps,
          fontFile,
          timeoutMs,
        }),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(
            () => reject(new Error(`动效引擎超时（>${timeoutMs}ms）`)),
            timeoutMs + 1000,
          );
        }),
      ]);
      const files = frameFiles(staging);
      if (files.length < expectedFrames) {
        throw new Error(`动效引擎帧数不足（${files.length}/${expectedFrames}）`);
      }
      const meta = {
        version: 1,
        key,
        timelineSha256: createHash('sha256').update(canonicalJson(timeline)).digest('hex'),
        frames: expectedFrames,
        fps,
        width,
        height,
        durationSec: round3(timeline.window?.duration || expectedFrames / fps),
        createdAt: new Date().toISOString(),
      };
      fs.writeFileSync(path.join(staging, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
      if (fs.existsSync(finalDir)) fs.rmSync(finalDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      fs.renameSync(staging, finalDir);
      return { dir: finalDir, frames: expectedFrames, fps };
    } catch (error) {
      fs.rmSync(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      throw error;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  })();
  inflight.set(inflightKey, promise);
  try {
    const entry = await promise;
    return {
      key,
      dir: entry.dir,
      frames: entry.frames,
      fps: entry.fps,
      cached: false,
      durationMs: Date.now() - started,
    };
  } finally {
    if (inflight.get(inflightKey) === promise) inflight.delete(inflightKey);
  }
}

/** Render a single representative still frame (used for PPT/static previews). */
export async function renderTimelinePreview(
  timeline: MotionTimeline,
  outFile: string,
  layersDir?: string,
  fontFile?: string,
  timeoutMs = 60_000,
): Promise<void> {
  const safety = validateTimeline(timeline);
  if (!safety.ok) {
    throw new Error(`MotionTimeline 安全区/文本校验失败：${safety.issues.map((issue) => `${issue.code}:${issue.message}`).join('；')}`);
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const timelineFile = `${outFile}.timeline.json`;
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  const python = findPython();
  const previewFont = fontFile || defaultFontFile();
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(python, [
        path.join(ENGINE_DIR, 'motion-engine.py'),
        '--timeline', timelineFile,
        ...(layersDir ? ['--layers-dir', layersDir] : []),
        '--preview', outFile,
        '--width', String(timeline.width),
        '--height', String(timeline.height),
        '--fps', String(timeline.fps || 25),
        ...(previewFont ? ['--font-file', previewFont] : []),
      ], { cwd: PROJECT_ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }, Math.max(1000, timeoutMs));
      child.stderr?.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-2000); });
      child.on('error', (error) => { clearTimeout(timer); reject(error); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0 && fs.existsSync(outFile)) resolve();
        else reject(new Error(stderr.slice(-500) || `动效预览退出码 ${code}`));
      });
    });
  } finally {
    fs.rmSync(timelineFile, { force: true });
  }
}
