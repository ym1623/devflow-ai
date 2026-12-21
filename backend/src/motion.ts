import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR, ENGINE_DIR } from './config.ts';
import { illustrationEngine, renderIllustrations } from './illustration.ts';
import type { RenderSpecItem } from './illustration.ts';

/** Every strip is a 3 second loop at 12fps (36 drawings, held on twos). */
export const MOTION_FRAMES = 36;

/** Bump when the motion strip layout / metadata changes. */
const MOTION_CACHE_VERSION = 1;

export interface MotionTile {
  dir: string;
  x: number;
  y: number;
  frames: number;
  motion: string;
  pose: string;
}

const SCRIPT = path.join(ENGINE_DIR, 'stick_animate.py');

/** Render a loopable strip of the stick figure for one illustration. */
export async function buildMotionStrip(
  cleanPng: string,
  outDir: string,
  frames = MOTION_FRAMES,
): Promise<MotionTile | null> {
  const engine = illustrationEngine();
  if (!engine.ready) return null;
  const rigPath = `${cleanPng}.rig.json`;
  if (!fs.existsSync(rigPath)) return null;
  fs.mkdirSync(outDir, { recursive: true });
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      engine.python,
      [SCRIPT, '--rig', rigPath, '--out-dir', outDir, '--frames', String(frames)],
      { windowsHide: true },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
    child.stdout.on('data', () => undefined);
    const timer = setTimeout(() => child.kill(), 60000);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-400) || `动画帧退出码 ${code}`));
    });
  });
  const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'tile.json'), 'utf8')) as {
    x: number;
    y: number;
    frames: number;
    motion: string;
    pose: string;
  };
  return { dir: outDir, ...meta, frames: meta.frames || frames };
}

/** Hash of the Python drawing engines: cache entries invalidate when the art changes. */
let fingerprint: string | null = null;
export function engineFingerprint(): string {
  if (fingerprint) return fingerprint;
  const hash = createHash('sha256');
  for (const name of ['stick_illustration.py', 'stick_animate.py', 'motion-engine.py']) {
    const file = path.join(ENGINE_DIR, name);
    hash.update(name);
    hash.update(fs.existsSync(file) ? fs.readFileSync(file) : 'missing');
  }
  fingerprint = hash.digest('hex').slice(0, 16);
  return fingerprint;
}

export interface MotionKeyInput {
  scene: string;
  seed: number;
  width: number;
  height: number;
  expression: string;
  labels: string[];
  frames: number;
  /** fingerprint/hash of the scene drawing code */
  sceneHash: string;
}

/** Stable cache key covering scene, seed, size, expression, labels, frames and scene hash. */
export function motionCacheKey(input: MotionKeyInput): string {
  const canonical = JSON.stringify({
    v: MOTION_CACHE_VERSION,
    scene: input.scene,
    seed: input.seed,
    width: input.width,
    height: input.height,
    expression: input.expression || 'blank',
    labels: Array.isArray(input.labels) ? input.labels.map(String) : [],
    frames: input.frames,
    sceneHash: input.sceneHash,
  });
  return createHash('sha256').update(canonical).digest('hex').slice(0, 24);
}

export interface MotionCacheSpec {
  scene: string;
  seed: number;
  width: number;
  height: number;
  labels: string[];
  expression?: string;
  frames?: number;
}

export interface MotionCacheEntry {
  key: string;
  cached: boolean;
  clean: string;
  rig: string;
  motion: MotionTile;
  frames: number;
}

export interface MotionCacheOptions {
  cacheRoot?: string;
  /** defaults to engineFingerprint(); injectable for tests */
  engineHash?: string;
  renderClean?: (spec: RenderSpecItem) => Promise<void>;
  animate?: (cleanPng: string, outDir: string, frames: number) => Promise<MotionTile | null>;
}

interface CachedFiles {
  clean: string;
  rig: string;
  motion: MotionTile;
  frames: number;
}

function readMotionCache(dir: string, frames: number): CachedFiles | null {
  const clean = path.join(dir, 'clean.png');
  const rig = `${clean}.rig.json`;
  const motionDir = path.join(dir, 'motion');
  const tileFile = path.join(motionDir, 'tile.json');
  if (![clean, rig, tileFile].every((file) => fs.existsSync(file))) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(tileFile, 'utf8')) as Record<string, any>;
    const frameCount = fs.readdirSync(motionDir).filter((name) => /^frame-\d{5}\.png$/.test(name)).length;
    const storedFrames = Number(meta.frames) || 0;
    if (storedFrames !== frames || frameCount < frames) return null;
    return {
      clean,
      rig,
      frames,
      motion: {
        dir: motionDir,
        x: Number(meta.x) || 0,
        y: Number(meta.y) || 0,
        frames,
        motion: String(meta.motion || 'idle'),
        pose: String(meta.pose || 'stand'),
      },
    };
  } catch {
    return null;
  }
}

function isDirectory(pathname: string): boolean {
  try {
    return fs.statSync(pathname).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Return the cached clean plate (character hidden) + motion strip for the
 * given illustration parameters, rendering them on first use. Cache entries
 * are staged in a temp directory and atomically renamed into place, so a
 * crash mid-render never leaves a half-written entry that looks like a hit.
 */
export async function ensureMotionCache(
  spec: MotionCacheSpec,
  options: MotionCacheOptions = {},
): Promise<MotionCacheEntry> {
  const frames = Math.max(1, Math.round(spec.frames ?? MOTION_FRAMES));
  const expression = spec.expression || 'blank';
  const labels = (spec.labels || []).map(String);
  const key = motionCacheKey({
    scene: spec.scene,
    seed: spec.seed,
    width: spec.width,
    height: spec.height,
    expression,
    labels,
    frames,
    sceneHash: options.engineHash || engineFingerprint(),
  });
  const cacheRoot = options.cacheRoot || path.join(CACHE_DIR, 'motion');
  const finalDir = path.join(cacheRoot, key);
  const hit = readMotionCache(finalDir, frames);
  if (hit) return { key, cached: true, ...hit };

  fs.mkdirSync(cacheRoot, { recursive: true });
  const tempDir = path.join(cacheRoot, `.tmp-${key}-${process.pid}-${randomUUID().slice(0, 8)}`);
  fs.mkdirSync(tempDir, { recursive: true });
  try {
    const clean = path.join(tempDir, 'clean.png');
    const renderClean = options.renderClean || ((item: RenderSpecItem) => renderIllustrations([item]));
    await renderClean({
      scene: spec.scene,
      out: clean,
      width: spec.width,
      height: spec.height,
      labels,
      expression,
      seed: spec.seed,
      hide_character: true,
    });
    if (!fs.existsSync(clean) || !fs.existsSync(`${clean}.rig.json`)) {
      throw new Error('无角色底板渲染失败：缺少 clean.png 或其 rig 元数据');
    }
    const animate = options.animate || buildMotionStrip;
    const tile = await animate(clean, path.join(tempDir, 'motion'), frames);
    if (!tile) throw new Error('人物动作条生成失败');
    // A previous attempt may have left an invalid entry; replace it.
    if (isDirectory(finalDir)) fs.rmSync(finalDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    fs.renameSync(tempDir, finalDir);
    const stored = readMotionCache(finalDir, frames);
    if (!stored) throw new Error('人物动作条缓存校验失败');
    return { key, cached: false, ...stored };
  } catch (error) {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    // Another process may have completed the same key while we were rendering.
    const raced = readMotionCache(finalDir, frames);
    if (raced) return { key, cached: true, ...raced };
    throw error;
  }
}
