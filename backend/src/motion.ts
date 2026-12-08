import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_DIR } from './config.ts';
import { illustrationEngine } from './illustration.ts';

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
  frames = 24,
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
