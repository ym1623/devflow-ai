import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { PROJECT_ROOT, ENGINE_DIR, TOOLS_DIR } from './config.ts';
import { createProbeCache } from './probe-cache.ts';

const PYTHON = path.join(TOOLS_DIR, 'wav2lip', 'env', 'Scripts', 'python.exe');
const SCRIPT = path.join(ENGINE_DIR, 'realtime_wav2lip.py');
const PORT = 8802;
const BASE = `http://127.0.0.1:${PORT}`;

let child: ReturnType<typeof spawn> | null = null;
let starting: Promise<boolean> | null = null;

async function healthy(timeout = 1500): Promise<boolean> {
  try {
    const response = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(timeout) });
    return response.ok;
  } catch {
    return false;
  }
}

export async function ensureRealtime(): Promise<boolean> {
  if (await healthy()) return true;
  if (!fs.existsSync(PYTHON) || !fs.existsSync(SCRIPT)) return false;
  if (!starting) {
    starting = (async () => {
      child = spawn(PYTHON, [SCRIPT, '--port', String(PORT)], {
        cwd: PROJECT_ROOT,
        windowsHide: true,
        stdio: 'ignore',
      });
      child.on('exit', () => {
        child = null;
        starting = null;
      });
      for (let index = 0; index < 90; index++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (await healthy()) return true;
      }
      return false;
    })();
  }
  return starting;
}

async function probeRealtimeStatus(): Promise<{ ready: boolean; running: boolean }> {
  const ok = await healthy();
  return { ready: ok && fs.existsSync(path.join(TOOLS_DIR, 'wav2lip', 'checkpoints', 'wav2lip_gan.pth')), running: ok };
}

// Cached for health/bootstrap; ensureRealtime() keeps using the live check.
const realtimeStatusCache = createProbeCache(probeRealtimeStatus);

export function realtimeStatus(options: { force?: boolean } = {}): Promise<{ ready: boolean; running: boolean }> {
  return realtimeStatusCache.get(Boolean(options.force));
}

export async function createRealtimeSession(payload: unknown): Promise<any> {
  if (!(await ensureRealtime())) throw new Error('实时 Wav2Lip 引擎未就绪');
  const response = await fetch(`${BASE}/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(180_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(text || `实时引擎返回 ${response.status}`);
  return JSON.parse(text);
}

export async function proxyRealtimeStream(request: IncomingMessage, reply: ServerResponse, sessionId: string): Promise<void> {
  if (!(await ensureRealtime())) {
    reply.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    reply.end('实时引擎未就绪');
    return;
  }
  const controller = new AbortController();
  request.on('close', () => controller.abort());
  const upstream = await fetch(`${BASE}/stream?id=${encodeURIComponent(sessionId)}`, { signal: controller.signal });
  if (!upstream.ok || !upstream.body) {
    reply.writeHead(upstream.status, { 'Content-Type': 'text/plain; charset=utf-8' });
    reply.end('实时流不可用');
    return;
  }
  reply.writeHead(200, {
    'Content-Type': upstream.headers.get('content-type') || 'multipart/x-mixed-replace; boundary=frame',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const reader = upstream.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      if (!reply.write(Buffer.from(value))) {
        await new Promise((resolve) => reply.once('drain', resolve));
      }
    }
  } catch {
    /* client closed */
  } finally {
    reply.end();
  }
}

export function shutdownRealtime(): void {
  if (child) {
    try { child.kill(); } catch { /* ignore */ }
    child = null;
  }
}
