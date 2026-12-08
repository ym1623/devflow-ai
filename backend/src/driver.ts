import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getSettings } from './settings.ts';

export interface DriverStatus {
  provider: 'local' | 'http' | 'command';
  ready: boolean;
  message: string;
  mode: string;
}

export interface DriverInput {
  imagePath: string;
  audioPath: string;
  duration: number;
  ratio: string;
  workDir: string;
  onProgress?: (message: string) => void;
}

class DriverError extends Error {}

function endpointBase(endpoint: string): string {
  return endpoint.replace(/\/+$/, '');
}

export function driverStatus(): DriverStatus {
  const { digitalHuman } = getSettings();
  if (digitalHuman.provider === 'http') {
    return {
      provider: 'http',
      ready: Boolean(digitalHuman.endpoint),
      message: digitalHuman.endpoint ? `已配置：${digitalHuman.endpoint}` : '请填写驱动服务地址',
      mode: digitalHuman.mode,
    };
  }
  if (digitalHuman.provider === 'command') {
    return {
      provider: 'command',
      ready: Boolean(digitalHuman.command.trim()),
      message: digitalHuman.command ? '已配置本地驱动命令' : '请填写本地驱动命令',
      mode: digitalHuman.mode,
    };
  }
  return { provider: 'local', ready: true, message: '内置合成（形象图 + 口播音轨）', mode: 'local' };
}

function readAsDataUrl(file: string): string {
  const data = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase().replace('.', '') || 'wav';
  const mime = ext === 'mp3' ? 'audio/mpeg' : ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'audio/wav';
  return `data:${mime};base64,${data.toString('base64')}`;
}

async function download(url: string, target: string, timeoutMs: number): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new DriverError(`下载驱动结果失败：HTTP ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 1024) throw new DriverError('驱动返回的视频文件异常');
    fs.writeFileSync(target, buffer);
  } finally {
    clearTimeout(timer);
  }
}

async function renderWithHttp(input: DriverInput): Promise<string> {
  const { digitalHuman } = getSettings();
  const base = endpointBase(digitalHuman.endpoint);
  if (!base) throw new DriverError('未配置驱动服务地址');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (digitalHuman.apiKey) headers.Authorization = `Bearer ${digitalHuman.apiKey}`;

  input.onProgress?.('提交数字人驱动任务');
  const submit = await fetch(`${base}/render`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: digitalHuman.model || 'default',
      mode: digitalHuman.mode,
      image: readAsDataUrl(input.imagePath),
      audio: readAsDataUrl(input.audioPath),
      duration: input.duration,
      ratio: input.ratio,
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!submit.ok) {
    const text = await submit.text().catch(() => '');
    throw new DriverError(`驱动提交失败 ${submit.status}：${text.slice(0, 200)}`);
  }
  const payload = (await submit.json()) as any;
  const output = path.join(input.workDir, 'driver-output.mp4');

  if (payload.videoBase64) {
    fs.writeFileSync(output, Buffer.from(payload.videoBase64, 'base64'));
    return output;
  }
  if (payload.videoUrl) {
    await download(payload.videoUrl, output, 300_000);
    return output;
  }

  const taskId = payload.taskId || payload.task_id || payload.id;
  if (!taskId) throw new DriverError('驱动返回格式异常：缺少 taskId / videoUrl');
  const deadline = Date.now() + (digitalHuman.timeoutSec || 600) * 1000;
  let polls = 0;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    polls += 1;
    const poll = await fetch(`${base}/render/${encodeURIComponent(taskId)}`, { headers, signal: AbortSignal.timeout(30_000) });
    if (!poll.ok) {
      if (poll.status === 404 && polls < 3) continue;
      throw new DriverError(`驱动查询失败 ${poll.status}`);
    }
    const state = (await poll.json()) as any;
    const status = String(state.status || state.state || '').toLowerCase();
    if (status === 'done' || status === 'succeeded' || status === 'success') {
      if (state.videoBase64) {
        fs.writeFileSync(output, Buffer.from(state.videoBase64, 'base64'));
        return output;
      }
      if (state.videoUrl || state.url) {
        await download(state.videoUrl || state.url, output, 300_000);
        return output;
      }
      throw new DriverError('驱动完成但没有返回视频地址');
    }
    if (status === 'failed' || status === 'error') {
      throw new DriverError(`驱动任务失败：${state.message || state.error || '未知原因'}`);
    }
    input.onProgress?.(`等待数字人驱动渲染（${status || 'processing'}）`);
  }
  throw new DriverError('数字人驱动超时');
}

function quote(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

async function renderWithCommand(input: DriverInput): Promise<string> {
  const { digitalHuman } = getSettings();
  const output = path.join(input.workDir, 'driver-output.mp4');
  const command = digitalHuman.command
    .replaceAll('{image}', quote(input.imagePath))
    .replaceAll('{audio}', quote(input.audioPath))
    .replaceAll('{out}', quote(output))
    .replaceAll('{duration}', String(Math.round(input.duration)))
    .replaceAll('{ratio}', input.ratio);
  if (!command.trim()) throw new DriverError('未配置本地驱动命令');
  input.onProgress?.('执行本地数字人驱动命令');
  const result = await new Promise<{ code: number; stderr: string }>((resolve) => {
    const child = spawn(command, { shell: true, windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
    child.stdout.on('data', () => undefined);
    const timer = setTimeout(() => child.kill(), (digitalHuman.timeoutSec || 600) * 1000);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stderr: String(error) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stderr });
    });
  });
  if (result.code !== 0) throw new DriverError(`本地驱动命令失败：${result.stderr.slice(-400)}`);
  if (!fs.existsSync(output) || fs.statSync(output).size < 1024) throw new DriverError('本地驱动没有产出视频文件');
  return output;
}

/** Render the talking head with the configured provider. Returns a video path, or null for the built-in compositor. */
export async function renderWithDriver(input: DriverInput): Promise<string | null> {
  const { digitalHuman } = getSettings();
  if (digitalHuman.provider === 'local') return null;
  if (digitalHuman.provider === 'http') return renderWithHttp(input);
  if (digitalHuman.provider === 'command') return renderWithCommand(input);
  return null;
}

export async function testDriver(): Promise<DriverStatus & { reachable: boolean }> {
  const status = driverStatus();
  if (status.provider === 'local') return { ...status, reachable: true };
  if (status.provider === 'http') {
    const base = endpointBase(getSettings().digitalHuman.endpoint);
    if (!base) return { ...status, reachable: false, message: '请填写驱动服务地址' };
    try {
      const headers: Record<string, string> = {};
      if (getSettings().digitalHuman.apiKey) headers.Authorization = `Bearer ${getSettings().digitalHuman.apiKey}`;
      const response = await fetch(`${base}/health`, { headers, signal: AbortSignal.timeout(10_000) });
      return { ...status, reachable: response.ok, message: response.ok ? '驱动服务连接成功' : `驱动服务返回 ${response.status}` };
    } catch (error) {
      return { ...status, reachable: false, message: `无法连接：${(error as Error).message}` };
    }
  }
  return { ...status, reachable: status.ready, message: status.ready ? '命令已配置' : '请填写驱动命令' };
}
