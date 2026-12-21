/**
 * T-45 lip-sync provider: Wav2Lip ONNX (CPU, headless, self-owned runner).
 *
 * Responsibilities:
 * - probe Python/ONNX/OpenCV/librosa readiness and validate weight checksums;
 * - build a content-addressed cache key from photo/audio/model/runner/params;
 * - render a talking-head clip through the local runner with hard timeout,
 *   cancellation, atomic cache writes and concurrent-key coalescing;
 * - expose a degraded status that never turns /api/health into a 503.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  CACHE_DIR,
  DATA_DIR,
  ENGINE_DIR,
  PROJECT_ROOT,
  PYTHON_CANDIDATES,
  TOOLS_DIR,
  findBinary,
} from './config.ts';
import { createProbeCache } from './probe-cache.ts';

export type LipSyncProviderId = 'wav2lip-onnx' | 'none';
export type LipSyncErrorCode =
  | 'disabled'
  | 'not_ready'
  | 'model_missing'
  | 'checksum_mismatch'
  | 'python_missing'
  | 'no_face'
  | 'multiple_faces'
  | 'low_face_score'
  | 'tilted_or_side_face'
  | 'face_too_small'
  | 'timeout'
  | 'runner_failed'
  | 'invalid_output'
  | 'canceled';

export interface LipSyncModelFileStatus {
  file: string;
  ok: boolean;
  bytes: number;
  sha256?: string;
  message: string;
}

export interface LipSyncStatus {
  provider: LipSyncProviderId;
  ready: boolean;
  degraded: boolean;
  timeoutMs: number;
  modelDir: string;
  python: { ok: boolean; path: string };
  models: LipSyncModelFileStatus[];
  message: string;
}

export interface LipSyncParams {
  fps: number;
  pads: number;
  faceMode: number;
  maxSide: number;
  model: string;
}

export const DEFAULT_LIP_SYNC_PARAMS: LipSyncParams = {
  fps: 25,
  pads: 4,
  faceMode: 0,
  maxSide: 1280,
  model: 'wav2lip.onnx',
};

export interface LipSyncFaceProbe {
  ok: boolean;
  faces: number;
  score?: number;
  eyeAngleDeg?: number;
  mouthSpanPx?: number;
  bbox?: [number, number, number, number];
  reason?: string;
}

export interface LipSyncInput {
  imagePath: string;
  audioPath: string;
  outPath: string;
  workDir: string;
  duration: number;
  projectId: string;
  jobId: string;
  params?: Partial<LipSyncParams>;
  onProgress?: (message: string) => void;
  signal?: AbortSignal;
}

export interface LipSyncResult {
  path: string;
  provider: 'wav2lip-onnx';
  cached: boolean;
  cacheKey: string;
  durationMs: number;
  info: { frames: number; fps: number; width: number; height: number; durationSec: number };
}

export class LipSyncError extends Error {
  code: LipSyncErrorCode;
  detail?: string;

  constructor(code: LipSyncErrorCode, message?: string, detail?: string) {
    super(message || code);
    this.name = 'LipSyncError';
    this.code = code;
    this.detail = detail;
  }
}

export interface LipSyncDeps {
  modelDir?: string;
  probePython?: () => Promise<{ ok: boolean; path: string }>;
}

export interface LipSyncRenderDeps {
  probePython?: () => Promise<{ ok: boolean; path: string }>;
}

export interface ProbeLipSyncFaceDeps {
  modelDir?: string;
  probePython?: () => Promise<{ ok: boolean; path: string }>;
  runProbe?: (
    pythonPath: string,
    imagePath: string,
    modelDir: string,
  ) => Promise<{ code: number | null; stdout: string; stderr: string }>;
}

export interface RunnerProcessOptions {
  command: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** SIGTERM -> SIGKILL grace period (default 2000ms). */
  killGraceMs?: number;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
}

export interface RunnerProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  canceled: boolean;
  spawnError?: string;
  elapsedMs: number;
}

export function parseRunnerProgress(line: string): string | null {
  const trimmed = String(line || '').trim();
  if (!trimmed.startsWith('progress ')) return null;
  const payload = trimmed.slice('progress '.length).trim();
  return payload || null;
}

/**
 * Spawn a runner child process with a hard timeout, cancellation and
 * SIGTERM -> grace -> SIGKILL cleanup. Progress lines (`progress <stage>`)
 * on stderr are forwarded to `onProgress`.
 */
export function runRunnerProcess(options: RunnerProcessOptions): Promise<RunnerProcessResult> {
  const started = Date.now();
  const timeoutMs = Math.max(1, Math.floor(options.timeoutMs));
  const killGraceMs = options.killGraceMs === undefined ? 2000 : Math.max(0, options.killGraceMs);
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(options.command, options.args, {
        cwd: options.cwd,
        env: options.env || process.env,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      const message = String((error as Error).message || error);
      resolve({
        code: null,
        stdout: '',
        stderr: message,
        timedOut: false,
        canceled: false,
        spawnError: message,
        elapsedMs: Date.now() - started,
      });
      return;
    }
    let stdout = '';
    let stderr = '';
    let pendingLine = '';
    let timedOut = false;
    let canceled = false;
    let settled = false;
    let killTimer: NodeJS.Timeout | null = null;

    const consumeLine = (line: string) => {
      const progress = parseRunnerProgress(line);
      if (progress) options.onProgress?.(progress);
    };
    const stop = () => {
      killChild(child, 'SIGTERM');
      if (killGraceMs === 0) {
        killChild(child, 'SIGKILL');
        return;
      }
      killTimer = setTimeout(() => killChild(child, 'SIGKILL'), killGraceMs);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    const onAbort = () => {
      canceled = true;
      stop();
    };
    if (options.signal) {
      if (options.signal.aborted) onAbort();
      else options.signal.addEventListener('abort', onAbort, { once: true });
    }
    const finish = (result: {
      code: number | null;
      stdout: string;
      stderr: string;
      timedOut: boolean;
      canceled: boolean;
      spawnError?: string;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      options.signal?.removeEventListener('abort', onAbort);
      resolve({ ...result, elapsedMs: Date.now() - started });
    };
    child.stdout?.on('data', (chunk) => {
      stdout = (stdout + chunk.toString()).slice(-20_000);
    });
    child.stderr?.on('data', (chunk) => {
      const text = chunk.toString();
      stderr = (stderr + text).slice(-8_000);
      pendingLine += text;
      const lines = pendingLine.split(/\r?\n/);
      pendingLine = lines.pop() || '';
      for (const line of lines) consumeLine(line);
    });
    child.on('error', (error) => {
      const message = String(error.message || error);
      finish({ code: null, stdout, stderr: message, timedOut, canceled, spawnError: message });
    });
    child.on('close', (code) => {
      if (pendingLine) {
        consumeLine(pendingLine);
        pendingLine = '';
      }
      finish({ code, stdout, stderr, timedOut, canceled });
    });
  });
}

export function statusWithinBudget<T>(promise: Promise<T>, fallback: T, budgetMs: number): Promise<T> {
  const ms = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : 3000;
  return new Promise<T>((resolve) => {
    let settled = false;
    const finish = (value: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(fallback), ms);
    promise.then((value) => finish(value), () => finish(fallback));
  });
}

const REQUIRED_MODELS = ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx'] as const;
const RUNNER_FILES = ['wav2lip_onnx_runner.py', 'wav2lip_core.py'] as const;
const CACHE_VERSION = 1;
const DEFAULT_TIMEOUT_MS = 1_200_000;
const DEFAULT_PYTHON_PROBE_TIMEOUT_MS = 10_000;
const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 3_600_000;
const FACE_REASONS = new Set<LipSyncErrorCode>([
  'no_face',
  'multiple_faces',
  'low_face_score',
  'tilted_or_side_face',
  'face_too_small',
]);

export function lipSyncModelDir(): string {
  const override = process.env.DEVFLOW_LIP_SYNC_MODEL_DIR;
  if (override && override.trim()) return path.resolve(override.trim());
  return path.join(DATA_DIR, 'models', 'wav2lip-onnx-hq');
}

export function lipSyncTimeoutMs(): number {
  const raw = process.env.DEVFLOW_LIP_SYNC_TIMEOUT_MS;
  if (raw === undefined || raw === '') return DEFAULT_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(value)));
}

function pythonProbeTimeoutMs(): number {
  const raw = Number(process.env.DEVFLOW_LIP_SYNC_PYTHON_PROBE_TIMEOUT_MS || DEFAULT_PYTHON_PROBE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? Math.max(100, Math.floor(raw)) : DEFAULT_PYTHON_PROBE_TIMEOUT_MS;
}

function providerId(): LipSyncProviderId {
  return process.env.DEVFLOW_LIP_SYNC_PROVIDER === 'none' ? 'none' : 'wav2lip-onnx';
}

/** Placeholder returned by /api/health when the async probe exceeds its budget. */
export function lipSyncPendingStatus(): LipSyncStatus {
  return {
    provider: providerId(),
    ready: false,
    degraded: true,
    timeoutMs: lipSyncTimeoutMs(),
    modelDir: lipSyncModelDir(),
    python: { ok: false, path: '' },
    models: REQUIRED_MODELS.map((file) => ({ file, ok: false, bytes: 0, message: '探测中' })),
    message: '口型同步状态探测中（后台继续校验权重与依赖）',
  };
}

function pythonExecutable(): string | null {
  const list = [
    process.env.DEVFLOW_LIP_SYNC_PYTHON,
    process.env.VOICESTAGE_PYTHON,
    path.join(TOOLS_DIR, 'pyenv', 'Scripts', 'python.exe'),
    path.join(TOOLS_DIR, 'pyenv', 'bin', 'python'),
    ...PYTHON_CANDIDATES,
    '/usr/bin/python3',
    'python3',
    'python',
  ].filter(Boolean) as string[];
  return [...new Set(list)][0] || null;
}

function pythonCandidates(): string[] {
  const list = [
    process.env.DEVFLOW_LIP_SYNC_PYTHON,
    process.env.VOICESTAGE_PYTHON,
    path.join(TOOLS_DIR, 'pyenv', 'Scripts', 'python.exe'),
    path.join(TOOLS_DIR, 'pyenv', 'bin', 'python'),
    ...PYTHON_CANDIDATES,
    '/usr/bin/python3',
    'python3',
    'python',
  ].filter(Boolean) as string[];
  return [...new Set(list)];
}

function isPathLike(value: string): boolean {
  return value.includes('/') || value.includes('\\');
}

function spawnCheck(command: string, args: string[], timeoutMs: number): Promise<{ ok: boolean; ran: boolean; stderr: string }> {
  return new Promise((resolve) => {
    if (isPathLike(command) && !fs.existsSync(command)) {
      resolve({ ok: false, ran: false, stderr: `missing executable: ${command}` });
      return;
    }
    let settled = false;
    let stderr = '';
    let child: ChildProcess;
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (error) {
      resolve({ ok: false, ran: false, stderr: String((error as Error).message || error) });
      return;
    }
    const finish = (ok: boolean, ran: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok, ran, stderr });
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      finish(false, false);
    }, timeoutMs);
    child.stderr?.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    child.on('error', (error) => {
      stderr = (stderr + String(error.message || error)).slice(-2000);
      finish(false, false);
    });
    child.on('close', (code) => finish(code === 0, true));
  });
}

async function probePythonDefault(): Promise<{ ok: boolean; path: string }> {
  if (process.env.DEVFLOW_LIP_SYNC_FAKE) return { ok: true, path: 'fake-python' };
  const candidates = pythonCandidates();
  let firstExisting = '';
  for (const candidate of candidates) {
    if (isPathLike(candidate)) {
      if (!fs.existsSync(candidate)) continue;
      if (!firstExisting) firstExisting = candidate;
    } else if (!firstExisting) {
      firstExisting = candidate;
    }
    const result = await spawnCheck(candidate, ['-c', 'import onnxruntime, numpy, cv2, librosa, PIL'], pythonProbeTimeoutMs());
    if (result.ok) return { ok: true, path: candidate };
    // A runnable interpreter that failed the import proves the prioritized
    // candidate lacks the dependency set; avoid spawning further fallbacks on
    // every health probe (set DEVFLOW_LIP_SYNC_PYTHON to override).
    if (result.ran) return { ok: false, path: candidate };
  }
  return { ok: false, path: firstExisting || pythonExecutable() || '' };
}

interface ManifestState {
  path: string;
  exists: boolean;
  entries: Map<string, string>;
  error?: string;
}

const manifestCache = new Map<string, { mtimeMs: number; size: number; state: ManifestState }>();

function parseManifest(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/);
    if (!match) continue;
    let name = match[2].trim();
    if (name.startsWith('./')) name = name.slice(2);
    entries.set(name, match[1].toLowerCase());
  }
  return entries;
}

async function readManifest(modelDir: string): Promise<ManifestState> {
  const file = path.join(modelDir, 'SHA256SUMS');
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(file);
  } catch {
    return { path: file, exists: false, entries: new Map(), error: 'SHA256SUMS 缺失' };
  }
  const cached = manifestCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.state;
  try {
    const text = await fsp.readFile(file, 'utf8');
    const entries = parseManifest(text);
    const state: ManifestState = { path: file, exists: true, entries };
    if (!entries.size) state.error = 'SHA256SUMS 格式无效';
    manifestCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, state });
    return state;
  } catch (error) {
    return { path: file, exists: false, entries: new Map(), error: `SHA256SUMS 读取失败：${(error as Error).message}` };
  }
}

const fileHashCache = new Map<string, { mtimeMs: number; ctimeMs: number; size: number; sha256: string }>();

function streamSha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function sha256File(file: string): Promise<{ sha256: string; bytes: number; mtimeMs: number; ctimeMs: number }> {
  const stat = await fsp.stat(file);
  if (!stat.isFile()) throw new Error(`不是文件：${file}`);
  const cached = fileHashCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.ctimeMs === stat.ctimeMs && cached.size === stat.size) {
    return { sha256: cached.sha256, bytes: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs };
  }
  const sha256 = await streamSha256(file);
  fileHashCache.set(file, {
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
    size: stat.size,
    sha256,
  });
  return { sha256, bytes: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs };
}

interface ModelValidation {
  ok: boolean;
  models: LipSyncModelFileStatus[];
  manifest: ManifestState;
  missing: string[];
  mismatched: string[];
  hashes: Record<string, string>;
  message: string;
}

async function validateModels(modelDir: string): Promise<ModelValidation> {
  const manifest = await readManifest(modelDir);
  const models: LipSyncModelFileStatus[] = [];
  const missing: string[] = [];
  const mismatched: string[] = [];
  const hashes: Record<string, string> = {};
  for (const file of REQUIRED_MODELS) {
    const full = path.join(modelDir, file);
    let stat: fs.Stats | null = null;
    try {
      stat = await fsp.stat(full);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile() || stat.size <= 0) {
      missing.push(file);
      models.push({ file, ok: false, bytes: 0, message: stat?.isFile() ? '文件为空' : '缺失' });
      continue;
    }
    if (!manifest.exists || manifest.error) {
      mismatched.push(file);
      models.push({
        file,
        ok: false,
        bytes: stat.size,
        message: manifest.error || 'SHA256SUMS 缺失',
      });
      continue;
    }
    const expected = manifest.entries.get(file);
    if (!expected) {
      mismatched.push(file);
      models.push({ file, ok: false, bytes: stat.size, message: 'SHA256SUMS 缺少校验值' });
      continue;
    }
    let actual: string;
    try {
      actual = (await sha256File(full)).sha256;
    } catch (error) {
      mismatched.push(file);
      models.push({ file, ok: false, bytes: stat.size, message: `读取失败：${(error as Error).message}` });
      continue;
    }
    if (actual !== expected) {
      mismatched.push(file);
      models.push({ file, ok: false, bytes: stat.size, sha256: actual, message: 'SHA256 校验不匹配' });
      continue;
    }
    hashes[file] = actual;
    models.push({ file, ok: true, bytes: stat.size, sha256: actual, message: '已校验' });
  }
  let message = '';
  if (!manifest.exists) {
    if (missing.length === REQUIRED_MODELS.length) message = `口型同步权重未安装（${modelDir}）`;
    else message = `口型同步权重校验失败：缺少 ${manifest.path}`;
  } else if (missing.length) {
    message = `口型同步权重缺失：${missing.join('、')}`;
  } else if (mismatched.length) {
    message = `口型同步权重校验不匹配：${mismatched.join('、')}`;
  } else if (!manifest.exists) {
    message = `口型同步权重校验失败：缺少 ${manifest.path}`;
  } else if (manifest.error) {
    message = `口型同步权重校验失败：${manifest.error}`;
  }
  return {
    ok: missing.length === 0 && mismatched.length === 0 && manifest.exists && !manifest.error,
    models,
    manifest,
    missing,
    mismatched,
    hashes,
    message,
  };
}

function modelFailure(validation: ModelValidation): LipSyncError {
  if (validation.missing.length) {
    return new LipSyncError(
      'model_missing',
      `口型同步模型缺失：${validation.missing.join('、')}（目录 ${validation.manifest.path.replace(/\/SHA256SUMS$/, '')}）`,
      validation.missing.join(','),
    );
  }
  return new LipSyncError('checksum_mismatch', validation.message || '口型同步权重校验失败', validation.mismatched.join(','));
}

async function probeLipSyncStatus(deps: LipSyncDeps = {}): Promise<LipSyncStatus> {
  const modelDir = deps.modelDir ? path.resolve(deps.modelDir) : lipSyncModelDir();
  const timeoutMs = lipSyncTimeoutMs();
  const provider = providerId();
  let python: { ok: boolean; path: string };
  try {
    python = deps.probePython ? await deps.probePython() : await probePythonDefault();
  } catch (error) {
    python = { ok: false, path: `${(error as Error).message || 'python'}` };
  }
  const validation = await validateModels(modelDir);
  let message = validation.message;
  if (provider === 'none') {
    message = '口型同步已禁用（provider=none）';
  } else if (!validation.ok) {
    // keep validation message
  } else if (!python.ok) {
    message = '口型同步 Python 依赖不可用（需要 onnxruntime、numpy、opencv、librosa、Pillow）';
  } else {
    message = '口型同步模型可用（Wav2Lip ONNX，CPU）';
  }
  const ready = provider === 'wav2lip-onnx' && validation.ok && python.ok;
  return {
    provider,
    ready,
    degraded: !ready,
    timeoutMs,
    modelDir,
    python,
    models: validation.models,
    message,
  };
}

const statusCache = createProbeCache(() => probeLipSyncStatus());

export async function lipSyncStatus(options: { force?: boolean; deps?: LipSyncDeps } = {}): Promise<LipSyncStatus> {
  if (options.deps) return probeLipSyncStatus(options.deps);
  return statusCache.get(Boolean(options.force));
}

function normalizeParams(params?: Partial<LipSyncParams>): LipSyncParams {
  const merged = { ...DEFAULT_LIP_SYNC_PARAMS, ...(params || {}) };
  return {
    fps: Number.isFinite(merged.fps) && merged.fps > 0 ? merged.fps : DEFAULT_LIP_SYNC_PARAMS.fps,
    pads: Number.isFinite(merged.pads) ? Math.trunc(merged.pads) : DEFAULT_LIP_SYNC_PARAMS.pads,
    faceMode: merged.faceMode === 1 ? 1 : 0,
    maxSide: Number.isFinite(merged.maxSide) && merged.maxSide > 0 ? Math.trunc(merged.maxSide) : DEFAULT_LIP_SYNC_PARAMS.maxSide,
    // The shipped runner only loads wav2lip.onnx and the cache key must match
    // the model actually executed; reject/ignore any other model name.
    model: merged.model === DEFAULT_LIP_SYNC_PARAMS.model ? merged.model : DEFAULT_LIP_SYNC_PARAMS.model,
  };
}

function paramsVersion(params: LipSyncParams): string {
  return `fps=${params.fps},pads=${params.pads},face_mode=${params.faceMode},max_side=${params.maxSide},model=${params.model}`;
}

async function runnerVersion(): Promise<string> {
  const hash = createHash('sha256');
  for (const file of RUNNER_FILES) {
    const full = path.join(ENGINE_DIR, file);
    hash.update(file);
    hash.update('\0');
    try {
      hash.update(await fsp.readFile(full));
    } catch (error) {
      throw new LipSyncError('not_ready', `口型同步 runner 缺失：${file}`, (error as Error).message);
    }
    hash.update('\0');
  }
  return hash.digest('hex');
}

export async function buildLipSyncCacheKey(input: {
  imagePath: string;
  audioPath: string;
  params?: Partial<LipSyncParams>;
}): Promise<string> {
  const params = normalizeParams(input.params);
  const modelDir = lipSyncModelDir();
  const validation = await validateModels(modelDir);
  if (!validation.ok) throw modelFailure(validation);
  let image: { sha256: string };
  let audio: { sha256: string };
  try {
    image = await sha256File(input.imagePath);
  } catch (error) {
    throw new LipSyncError('not_ready', `照片文件不可读：${(error as Error).message}`, input.imagePath);
  }
  try {
    audio = await sha256File(input.audioPath);
  } catch (error) {
    throw new LipSyncError('not_ready', `音频文件不可读：${(error as Error).message}`, input.audioPath);
  }
  const rv = await runnerVersion();
  const parts = [
    `lipsync-v${CACHE_VERSION}`,
    image.sha256,
    audio.sha256,
    validation.hashes['wav2lip.onnx'],
    validation.hashes['recognition.onnx'],
    validation.hashes['scrfd_2.5g_bnkps.onnx'],
    rv,
    paramsVersion(params),
  ];
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

function lipSyncCacheDir(): string {
  const override = process.env.DEVFLOW_LIP_SYNC_CACHE_DIR;
  if (override && override.trim()) return path.resolve(override.trim());
  return path.join(CACHE_DIR, 'lipsync');
}

interface CacheMeta {
  cacheVersion: number;
  key: string;
  imageSha256: string;
  audioSha256: string;
  modelSha256: Record<string, string>;
  runnerVersion: string;
  paramsVersion: string;
  params: LipSyncParams;
  bytes: number;
  sha256: string;
  frames: number;
  fps: number;
  width: number;
  height: number;
  durationSec: number;
  createdAt: string;
}

interface CacheEntry {
  meta: CacheMeta;
  filePath: string;
}

async function readCacheEntry(cacheDir: string, key: string): Promise<CacheEntry | null> {
  const dir = path.join(cacheDir, key);
  const filePath = path.join(dir, 'result.mp4');
  const metaPath = path.join(dir, 'meta.json');
  try {
    const [fileStat, metaText] = await Promise.all([fsp.stat(filePath), fsp.readFile(metaPath, 'utf8')]);
    if (!fileStat.isFile() || fileStat.size <= 0) return null;
    const meta = JSON.parse(metaText) as CacheMeta;
    if (meta.cacheVersion !== CACHE_VERSION || meta.key !== key) return null;
    if (!Number.isFinite(meta.bytes) || meta.bytes !== fileStat.size) return null;
    if (meta.sha256) {
      const actual = await sha256File(filePath);
      if (actual.sha256 !== meta.sha256) return null;
    }
    if (!meta.frames || !meta.fps || !meta.width || !meta.height || !Number.isFinite(meta.durationSec)) return null;
    return { meta, filePath };
  } catch {
    return null;
  }
}

async function copyResult(entry: CacheEntry, outPath: string): Promise<void> {
  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  await fsp.copyFile(entry.filePath, outPath);
}

function resultInfo(meta: CacheMeta): LipSyncResult['info'] {
  return {
    frames: meta.frames,
    fps: meta.fps,
    width: meta.width,
    height: meta.height,
    durationSec: meta.durationSec,
  };
}

function killChild(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return;
  try {
    if (process.platform !== 'win32') process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    try { child.kill(signal); } catch { /* already exited */ }
  }
}

function runVideoProbe(file: string): Promise<{
  finished: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve) => {
    const ffprobe = findBinary('ffprobe') || 'ffprobe';
    let child: ChildProcess;
    let stdout = '';
    let stderr = '';
    let finished = false;
    try {
      child = spawn(ffprobe, [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-show_entries', 'stream=codec_name,width,height,r_frame_rate,nb_frames,duration:format=duration',
        '-of', 'json',
        file,
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      resolve({ finished: true, code: -1, stdout: '', stderr: (error as Error).message });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, 30_000);
    child.stdout?.on('data', (chunk) => { stdout = (stdout + chunk.toString()).slice(-20_000); });
    child.stderr?.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-4_000); });
    child.on('error', (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ finished: true, code: -1, stdout, stderr: String(error.message || error) });
    });
    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ finished: true, code, stdout, stderr });
    });
  });
}

function parseFps(rational: string | undefined): number {
  if (!rational) return 0;
  if (rational.includes('/')) {
    const [num, den] = rational.split('/').map(Number);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 0;
    return num / den;
  }
  return Number(rational);
}

async function validateVideoOutput(
  file: string,
  duration: number,
  params: LipSyncParams,
): Promise<{ frames: number; fps: number; width: number; height: number; durationSec: number }> {
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(file);
  } catch {
    throw new LipSyncError('invalid_output', '口型同步输出文件不存在');
  }
  if (!stat.isFile() || stat.size < 1024) {
    throw new LipSyncError('invalid_output', `口型同步输出文件过小（${stat.size} 字节）`);
  }
  const probe = await runVideoProbe(file);
  if (!probe.finished || probe.code !== 0) {
    throw new LipSyncError('invalid_output', `ffprobe 无法读取口型输出：${probe.stderr.slice(-300) || 'exit ' + probe.code}`);
  }
  let parsed: any;
  try {
    parsed = JSON.parse(probe.stdout);
  } catch {
    throw new LipSyncError('invalid_output', 'ffprobe 输出不是有效 JSON');
  }
  const stream = Array.isArray(parsed.streams) ? parsed.streams[0] : null;
  if (!stream) throw new LipSyncError('invalid_output', '口型输出缺少视频流');
  const width = Number(stream.width) || 0;
  const height = Number(stream.height) || 0;
  const fps = parseFps(stream.r_frame_rate);
  const formatDuration = Number(parsed.format?.duration);
  const streamDuration = Number(stream.duration);
  const durationSec = Number.isFinite(formatDuration) && formatDuration > 0
    ? formatDuration
    : (Number.isFinite(streamDuration) && streamDuration > 0 ? streamDuration : 0);
  let frames = Number(stream.nb_frames);
  if (!Number.isFinite(frames) || frames <= 0) {
    frames = Math.round(durationSec * fps);
  }
  if (width <= 0 || height <= 0) throw new LipSyncError('invalid_output', '口型输出尺寸无效');
  if (!Number.isFinite(fps) || Math.abs(fps - params.fps) > 0.1) {
    throw new LipSyncError('invalid_output', `口型输出帧率异常：${fps}`);
  }
  if (!Number.isFinite(frames) || frames <= 0) throw new LipSyncError('invalid_output', '口型输出帧数为 0');
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new LipSyncError('invalid_output', '口型输出时长无效');
  if (Number.isFinite(duration) && duration > 0 && Math.abs(durationSec - duration) > 0.25) {
    throw new LipSyncError('invalid_output', `口型输出时长偏差过大（视频 ${durationSec.toFixed(2)}s / 音频 ${duration.toFixed(2)}s）`);
  }
  return { frames, fps, width, height, durationSec };
}

function incrementStubCount(): void {
  const countFile = process.env.DEVFLOW_LIP_SYNC_STUB_COUNT_FILE;
  if (!countFile) return;
  try {
    const current = Number(fs.readFileSync(countFile, 'utf8').trim()) || 0;
    fs.writeFileSync(countFile, String(current + 1), 'utf8');
  } catch {
    fs.mkdirSync(path.dirname(countFile), { recursive: true });
    fs.writeFileSync(countFile, '1', 'utf8');
  }
}

interface GenerationOutcome {
  meta: CacheMeta;
  entry: CacheEntry;
}

async function generateReal(
  input: LipSyncInput,
  params: LipSyncParams,
  key: string,
  tmpDir: string,
  outTmp: string,
  context: {
    imageSha256: string;
    audioSha256: string;
    modelSha256: Record<string, string>;
    runnerVersion: string;
    pythonPath: string;
    modelDir: string;
  },
): Promise<GenerationOutcome> {
  await fsp.mkdir(input.workDir, { recursive: true });
  const runner = path.join(ENGINE_DIR, 'wav2lip_onnx_runner.py');
  const args = [
    runner,
    '--image', path.resolve(input.imagePath),
    '--audio', path.resolve(input.audioPath),
    '--out', outTmp,
    '--work', path.resolve(input.workDir),
    '--models-dir', context.modelDir,
    '--fps', String(params.fps),
    '--pads', String(params.pads),
    '--face-mode', String(params.faceMode),
    '--max-side', String(params.maxSide),
  ];
  const timeoutMs = lipSyncTimeoutMs();
  input.onProgress?.('口型同步：检测人脸并在 CPU 上逐帧合成');
  const outcome = await runRunnerProcess({
    command: context.pythonPath,
    args,
    cwd: PROJECT_ROOT,
    env: { ...process.env, PYTHONUNBUFFERED: '1' },
    timeoutMs,
    signal: input.signal,
    onProgress: (message) => input.onProgress?.(message),
  });
  if (outcome.canceled) throw new LipSyncError('canceled', '口型同步已取消');
  if (outcome.timedOut) throw new LipSyncError('timeout', `口型同步超时（>${timeoutMs}ms）`);
  if (outcome.spawnError) throw new LipSyncError('python_missing', `无法启动口型同步 runner：${outcome.spawnError}`, outcome.spawnError);
  const reasonMatch = outcome.stderr.match(/REASON=([a-z_]+)/);
  const reason = reasonMatch?.[1] || '';
  if (outcome.code !== 0) {
    if (FACE_REASONS.has(reason as LipSyncErrorCode)) {
      throw new LipSyncError(reason as LipSyncErrorCode, `口型同步人脸预检拒绝：${reason}`, outcome.stderr.slice(-1000));
    }
    if (outcome.code === 3 || reason === 'model_missing' || reason === 'model_load_failed') {
      throw new LipSyncError('model_missing', `口型同步模型加载失败（退出码 ${outcome.code}）`, outcome.stderr.slice(-1000));
    }
    if (outcome.code === 2 && reason === 'dependency_missing') {
      throw new LipSyncError('python_missing', '口型同步 Python 依赖缺失', outcome.stderr.slice(-1000));
    }
    throw new LipSyncError('runner_failed', `口型同步 runner 失败（退出码 ${outcome.code}）`, outcome.stderr.slice(-1000));
  }
  let metaJson: any = null;
  const lines = outcome.stdout.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length) {
    try {
      metaJson = JSON.parse(lines[lines.length - 1]);
    } catch {
      metaJson = null;
    }
  }
  if (!metaJson || metaJson.ok !== true) {
    throw new LipSyncError('invalid_output', '口型同步 runner 未返回有效 JSON 元数据', outcome.stdout.slice(-500));
  }
  const probed = await validateVideoOutput(outTmp, input.duration, params);
  const metaFrames = Number(metaJson.frames);
  if (Number.isFinite(metaFrames) && metaFrames > 0 && probed.frames > 0 && Math.abs(metaFrames - probed.frames) > 1) {
    // nb_frames can be absent/N/A; only reject clear disagreements.
    const metaDur = Number(metaJson.durationSec);
    if (Number.isFinite(metaDur) && Math.abs(metaDur - probed.durationSec) > 0.25) {
      throw new LipSyncError('invalid_output', `口型 runner 元数据与 ffprobe 不一致（${metaFrames} vs ${probed.frames} 帧）`);
    }
  }
  const digest = await sha256File(outTmp);
  const finalFrames = Number.isFinite(metaFrames) && metaFrames > 0 ? metaFrames : probed.frames;
  const meta: CacheMeta = {
    cacheVersion: CACHE_VERSION,
    key,
    imageSha256: context.imageSha256,
    audioSha256: context.audioSha256,
    modelSha256: context.modelSha256,
    runnerVersion: context.runnerVersion,
    paramsVersion: paramsVersion(params),
    params,
    bytes: digest.bytes,
    sha256: digest.sha256,
    frames: finalFrames,
    fps: probed.fps,
    width: probed.width,
    height: probed.height,
    durationSec: probed.durationSec,
    createdAt: new Date().toISOString(),
  };
  return { meta, entry: { meta, filePath: outTmp } };
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new LipSyncError('canceled', '口型同步已取消'));
  return new Promise((resolve, reject) => {
    let timer: NodeJS.Timeout;
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new LipSyncError('canceled', '口型同步已取消'));
    };
    timer = setTimeout(() => {
      cleanup();
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function writeFakeMp4(
  outTmp: string,
  durationSec: number,
  fps: number,
  width: number,
  height: number,
): Promise<{ available: boolean; ok: boolean; stderr: string }> {
  const ffmpeg = findBinary('ffmpeg') || process.env.FFMPEG_PATH || 'ffmpeg';
  const args = [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=0x00ff00:s=${width}x${height}:r=${fps}:d=${Math.max(0.2, durationSec).toFixed(3)}`,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    outTmp,
  ];
  return new Promise((resolve) => {
    let child: ChildProcess;
    let stderr = '';
    let settled = false;
    const finish = (result: { available: boolean; ok: boolean; stderr: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    try {
      child = spawn(ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (error) {
      resolve({ available: false, ok: false, stderr: String((error as Error).message || error) });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      finish({ available: true, ok: false, stderr: `ffmpeg timeout: ${stderr.slice(-200)}` });
    }, 30_000);
    child.stderr?.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-1000);
    });
    child.on('error', (error) => {
      // Missing ffmpeg binary: keep unit tests runnable without the media toolchain.
      finish({ available: false, ok: false, stderr: String((error as Error).message || error) });
    });
    child.on('close', (code) => {
      const ok = code === 0 && fs.existsSync(outTmp) && fs.statSync(outTmp).size > 0;
      finish({ available: true, ok, stderr });
    });
  });
}

async function generateFake(
  input: LipSyncInput,
  params: LipSyncParams,
  key: string,
  outTmp: string,
  context: {
    imageSha256: string;
    audioSha256: string;
    modelSha256: Record<string, string>;
    runnerVersion: string;
  },
): Promise<GenerationOutcome> {
  const mode = process.env.DEVFLOW_LIP_SYNC_FAKE || 'ok';
  if (input.signal?.aborted) throw new LipSyncError('canceled', '口型同步已取消');
  incrementStubCount();
  if (mode === 'fail') throw new LipSyncError('runner_failed', '口型同步失败（测试替身 fail）', 'fake=fail');
  if (mode === 'no_face') throw new LipSyncError('no_face', '未检测到正脸（测试替身 no_face）', 'fake=no_face');
  if (mode === 'bad_output') throw new LipSyncError('invalid_output', '口型输出校验失败（测试替身 bad_output）', 'fake=bad_output');
  if (mode === 'timeout') {
    // Keep failure-mode tests fast while honouring short test timeouts and
    // letting cancellation interrupt the wait and clean the staging dir.
    const waitMs = Math.min(lipSyncTimeoutMs(), 400);
    await abortableSleep(waitMs, input.signal);
    throw new LipSyncError('timeout', '口型同步超时（测试替身 timeout）', 'fake=timeout');
  }
  if (mode !== 'ok') throw new LipSyncError('runner_failed', `未知的口型测试替身模式：${mode}`, `fake=${mode}`);
  const frames = Math.max(1, Math.round((Number.isFinite(input.duration) ? input.duration : 1) * params.fps));
  const width = 360;
  const height = 480;
  const durationSec = Math.max(0.2, Number.isFinite(input.duration) ? input.duration : 1);
  const encoded = await writeFakeMp4(outTmp, durationSec, params.fps, width, height);
  let payload: Buffer;
  if (encoded.ok) {
    payload = await fsp.readFile(outTmp);
  } else if (!encoded.available) {
    // Fallback for hosts without ffmpeg (fake unit tests only; pipeline renders need ffmpeg anyway).
    payload = Buffer.from(`FAKE-LIPSYNC-MP4 v1 frames=${frames} key=${key}\n`);
    await fsp.writeFile(outTmp, payload);
  } else {
    throw new LipSyncError('runner_failed', `口型同步测试替身视频生成失败：${encoded.stderr.slice(-200)}`, 'fake=ok');
  }
  const sha = createHash('sha256').update(payload).digest('hex');
  const meta: CacheMeta = {
    cacheVersion: CACHE_VERSION,
    key,
    imageSha256: context.imageSha256,
    audioSha256: context.audioSha256,
    modelSha256: context.modelSha256,
    runnerVersion: context.runnerVersion,
    paramsVersion: paramsVersion(params),
    params,
    bytes: payload.length,
    sha256: sha,
    frames,
    fps: params.fps,
    width,
    height,
    durationSec: Number((frames / params.fps).toFixed(4)),
    createdAt: new Date().toISOString(),
  };
  return { meta, entry: { meta, filePath: outTmp } };
}

const inflightRuns = new Map<string, Promise<CacheEntry>>();

async function ensureCacheEntry(
  input: LipSyncInput,
  params: LipSyncParams,
  key: string,
  context: {
    imageSha256: string;
    audioSha256: string;
    modelSha256: Record<string, string>;
    runnerVersion: string;
    pythonPath?: string;
    modelDir: string;
  },
): Promise<{ entry: CacheEntry; cached: boolean }> {
  const cacheDir = lipSyncCacheDir();
  const existing = await readCacheEntry(cacheDir, key);
  if (existing) return { entry: existing, cached: true };

  const runKey = `${cacheDir}::${key}`;
  const inflight = inflightRuns.get(runKey);
  if (inflight) {
    return { entry: await inflight, cached: true };
  }

  const promise = (async () => {
    await fsp.mkdir(cacheDir, { recursive: true });
    const tmpDir = path.join(cacheDir, `.tmp-${key}-${process.pid}-${randomBytes(4).toString('hex')}`);
    const outTmp = path.join(tmpDir, 'result.mp4');
    await fsp.mkdir(tmpDir, { recursive: true });
    try {
      const fake = Boolean(process.env.DEVFLOW_LIP_SYNC_FAKE);
      const generated = fake
        ? await generateFake(input, params, key, outTmp, context)
        : await generateReal(input, params, key, tmpDir, outTmp, {
          ...context,
          pythonPath: context.pythonPath || '',
        });
      await fsp.writeFile(path.join(tmpDir, 'meta.json'), `${JSON.stringify(generated.meta, null, 2)}\n`, 'utf8');
      const finalDir = path.join(cacheDir, key);
      try {
        await fsp.rm(finalDir, { recursive: true, force: true });
        await fsp.rename(tmpDir, finalDir);
      } catch (error) {
        const raced = await readCacheEntry(cacheDir, key);
        if (raced) {
          await fsp.rm(tmpDir, { recursive: true, force: true });
          return raced;
        }
        throw error;
      }
      return { meta: generated.meta, filePath: path.join(finalDir, 'result.mp4') };
    } catch (error) {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  })();

  inflightRuns.set(runKey, promise);
  try {
    const entry = await promise;
    return { entry, cached: false };
  } finally {
    if (inflightRuns.get(runKey) === promise) inflightRuns.delete(runKey);
  }
}

export async function renderLipSync(
  input: LipSyncInput,
  deps: LipSyncRenderDeps = {},
): Promise<LipSyncResult> {
  const started = Date.now();
  if (providerId() === 'none') throw new LipSyncError('disabled', '口型同步已禁用（provider=none）');
  if (input.signal?.aborted) throw new LipSyncError('canceled', '口型同步已取消');
  const params = normalizeParams(input.params);
  const modelDir = lipSyncModelDir();
  const validation = await validateModels(modelDir);
  if (!validation.ok) throw modelFailure(validation);
  const key = await buildLipSyncCacheKey({
    imagePath: input.imagePath,
    audioPath: input.audioPath,
    params,
  });
  const image = await sha256File(input.imagePath);
  const audio = await sha256File(input.audioPath);
  const rv = await runnerVersion();

  // Check the on-disk cache before spawning Python: a cache hit must not pay
  // for the dependency probe.
  const cacheDir = lipSyncCacheDir();
  const cachedEntry = await readCacheEntry(cacheDir, key);
  if (cachedEntry) {
    await copyResult(cachedEntry, input.outPath);
    return {
      path: input.outPath,
      provider: 'wav2lip-onnx',
      cached: true,
      cacheKey: key,
      durationMs: Date.now() - started,
      info: resultInfo(cachedEntry.meta),
    };
  }

  const fake = Boolean(process.env.DEVFLOW_LIP_SYNC_FAKE);
  let pythonPath = '';
  if (!fake) {
    let py: { ok: boolean; path: string };
    try {
      py = deps.probePython ? await deps.probePython() : await probePythonDefault();
    } catch (error) {
      throw new LipSyncError('python_missing', `口型同步 Python 依赖不可用：${(error as Error).message}`);
    }
    if (!py.ok) {
      throw new LipSyncError('python_missing', '口型同步 Python 依赖不可用（需要 onnxruntime、numpy、opencv、librosa、Pillow）');
    }
    pythonPath = py.path;
  }

  const { entry, cached } = await ensureCacheEntry(input, params, key, {
    imageSha256: image.sha256,
    audioSha256: audio.sha256,
    modelSha256: {
      'wav2lip.onnx': validation.hashes['wav2lip.onnx'],
      'recognition.onnx': validation.hashes['recognition.onnx'],
      'scrfd_2.5g_bnkps.onnx': validation.hashes['scrfd_2.5g_bnkps.onnx'],
    },
    runnerVersion: rv,
    pythonPath,
    modelDir,
  });
  await copyResult(entry, input.outPath);
  return {
    path: input.outPath,
    provider: 'wav2lip-onnx',
    cached,
    cacheKey: key,
    durationMs: Date.now() - started,
    info: resultInfo(entry.meta),
  };
}

export async function probeLipSyncFace(
  imagePath: string,
  deps: ProbeLipSyncFaceDeps = {},
): Promise<LipSyncFaceProbe> {
  const modelDir = deps.modelDir ? path.resolve(deps.modelDir) : lipSyncModelDir();
  const validation = await validateModels(modelDir);
  if (!validation.ok) {
    return { ok: false, faces: 0, reason: validation.missing.length ? 'model_missing' : 'checksum_mismatch' };
  }
  let python: { ok: boolean; path: string };
  try {
    python = deps.probePython ? await deps.probePython() : await probePythonDefault();
  } catch {
    python = { ok: false, path: '' };
  }
  if (!python.ok) {
    return { ok: false, faces: 0, reason: 'python_missing' };
  }
  const runner = path.join(ENGINE_DIR, 'wav2lip_onnx_runner.py');
  let result: { code: number | null; stdout: string; stderr: string };
  if (deps.runProbe) {
    try {
      result = await deps.runProbe(python.path, imagePath, modelDir);
    } catch {
      return { ok: false, faces: 0, reason: 'runner_failed' };
    }
  } else {
    const outcome = await runRunnerProcess({
      command: python.path,
      args: [runner, '--probe', '--image', path.resolve(imagePath), '--models-dir', modelDir],
      cwd: PROJECT_ROOT,
      timeoutMs: 120_000,
    });
    result = { code: outcome.code, stdout: outcome.stdout.slice(-10_000), stderr: outcome.stderr.slice(-4_000) };
  }
  const lines = result.stdout.trim().split(/\r?\n/).filter(Boolean);
  try {
    const payload = JSON.parse(lines[lines.length - 1] || '{}');
    return {
      ok: Boolean(payload.ok),
      faces: Number(payload.faces) || 0,
      score: Number.isFinite(Number(payload.score)) ? Number(payload.score) : undefined,
      eyeAngleDeg: Number.isFinite(Number(payload.eyeAngleDeg)) ? Number(payload.eyeAngleDeg) : undefined,
      mouthSpanPx: Number.isFinite(Number(payload.mouthSpanPx)) ? Number(payload.mouthSpanPx) : undefined,
      bbox: Array.isArray(payload.bbox) && payload.bbox.length === 4 ? payload.bbox : undefined,
      reason: payload.reason || payload.error,
    };
  } catch {
    return { ok: false, faces: 0, reason: 'runner_failed' };
  }
}
