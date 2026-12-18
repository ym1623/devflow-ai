import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PYTHON_CANDIDATES, ENGINE_DIR, TOOLS_DIR } from './config.ts';
import { createProbeCache } from './probe-cache.ts';

const ENGINE = path.join(ENGINE_DIR, 'avatar-engine.py');

function candidates(): string[] {
  const list = [
    process.env.VOICESTAGE_PYTHON,
    path.join(TOOLS_DIR, 'pyenv', 'Scripts', 'python.exe'),
    path.join(TOOLS_DIR, 'pyenv', 'bin', 'python'),
    ...PYTHON_CANDIDATES,
  ].filter(Boolean) as string[];
  return [...new Set(list)];
}

function checkPython(python: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(python, ['-c', 'import PIL, numpy, pypinyin'], { windowsHide: true });
    const timer = setTimeout(() => child.kill(), 20000);
    child.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

async function probeAvatarEngineStatus(): Promise<{ ready: boolean; python: string; message: string }> {
  if (!fs.existsSync(ENGINE)) {
    return { ready: false, python: '', message: '缺少 tools/avatar-engine.py' };
  }
  for (const python of candidates()) {
    if (!fs.existsSync(python)) continue;
    if (await checkPython(python)) {
      return { ready: true, python, message: '内置 2D 口型动画可用' };
    }
  }
  return { ready: false, python: '', message: '需要 Pillow 与 numpy（tools/pyenv）' };
}

// Previously cached forever; a TTL lets a missing dependency recover and
// still avoids spawning python on every bootstrap request.
const avatarStatusCache = createProbeCache(probeAvatarEngineStatus);

export function avatarEngineStatus(options: { force?: boolean } = {}): Promise<{ ready: boolean; python: string; message: string }> {
  return avatarStatusCache.get(Boolean(options.force));
}

export interface AvatarFrameInput {
  avatarPath: string;
  voiceWav: string;
  duration: number;
  fps: number;
  outDir: string;
  scriptPath?: string;
  noBlink?: boolean;
  inkMouth?: boolean;
}

export async function renderAvatarFrames(input: AvatarFrameInput): Promise<{ framesDir: string; frames: number }> {
  const status = await avatarEngineStatus();
  if (!status.ready) throw new Error(status.message);
  fs.mkdirSync(input.outDir, { recursive: true });

  await new Promise<void>((resolve, reject) => {
    const child = spawn(status.python, [
      ENGINE,
      '--avatar', input.avatarPath,
      '--voice', input.voiceWav,
      '--duration', input.duration.toFixed(3),
      '--fps', String(input.fps),
      '--out-dir', input.outDir,
      ...(input.scriptPath ? ['--script', input.scriptPath] : []),
      ...(input.noBlink ? ['--no-blink'] : []),
      ...(input.inkMouth ? ['--ink-mouth'] : []),
    ], { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
    child.stdout.on('data', () => undefined);
    const timer = setTimeout(() => child.kill(), Math.max(180_000, input.duration * 12_000));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-500) || `口型动画退出码 ${code}`));
    });
  });

  const frames = fs.readdirSync(input.outDir).filter((file) => file.endsWith('.png')).length;
  if (!frames) throw new Error('口型动画没有产出帧');
  return { framesDir: input.outDir, frames };
}
