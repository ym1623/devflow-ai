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

interface PythonProbe {
  ok: boolean;
  detail?: string;
}

function checkPython(python: string): Promise<PythonProbe> {
  return new Promise((resolve) => {
    let settled = false;
    let stderr = '';
    let child;
    const finish = (result: PythonProbe) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    try {
      child = spawn(python, ['-c', 'import PIL, numpy, pypinyin'], {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
    } catch (error) {
      resolve({ ok: false, detail: (error as Error).message });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, detail: '依赖探测超时' });
    }, 20000);
    child.stderr?.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    child.on('error', (error) => {
      finish({ ok: false, detail: error.message });
    });
    child.on('close', (code) => {
      if (code === 0) {
        finish({ ok: true });
        return;
      }
      const lines = stderr.trim().split(/\r?\n/).filter(Boolean);
      const detail = (lines[lines.length - 1] || `退出码 ${code}`).slice(-300);
      finish({ ok: false, detail });
    });
  });
}

async function probeAvatarEngineStatus(): Promise<{ ready: boolean; python: string; message: string }> {
  if (!fs.existsSync(ENGINE)) {
    return { ready: false, python: '', message: '缺少内置 2D 口型动画引擎（backend/engines/avatar-engine.py）' };
  }
  let failure = '';
  for (const python of candidates()) {
    if ((python.includes('/') || python.includes('\\')) && !fs.existsSync(python)) continue;
    const probe = await checkPython(python);
    if (probe.ok) {
      return { ready: true, python, message: '内置 2D 口型动画可用' };
    }
    if (!failure && probe.detail) failure = probe.detail;
  }
  const reason = failure ? `缺失依赖：${failure}` : '未找到可用的 Python 环境';
  return {
    ready: false,
    python: '',
    message: `内置 2D 口型动画不可用（${reason}；需要 Pillow、numpy、pypinyin）`,
  };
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
