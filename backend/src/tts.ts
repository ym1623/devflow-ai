import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PYTHON_CANDIDATES } from './config.ts';
import { createProbeCache } from './probe-cache.ts';

export type TtsEngine = 'edge' | 'sapi' | 'espeak';

export interface TtsResult {
  file: string;
  engine: TtsEngine;
  duration: number;
}

export interface TtsOptions {
  text: string;
  voiceKey: string;
  engine: 'edge' | 'sapi' | 'auto';
  /** 0.8 - 1.2 */
  speed: number;
  volume: number;
  outFile: string;
  tmpDir: string;
  /** when the cloud engine fails at runtime, fall back to local TTS instead of failing the job */
  allowFallback?: boolean;
}

export interface TtsOutcome {
  engine: TtsEngine;
  /** current provider (same as engine: edge / sapi / espeak) */
  provider: TtsEngine;
  /** number of primary attempts (edge attempts, or 1 for a direct local request) */
  attempts: number;
  retries: number;
  degraded: boolean;
  fallbackReason?: string;
}

export interface TtsDeps {
  edgeAvailable?: () => Promise<boolean>;
  sapiAvailable?: () => boolean;
  espeakAvailable?: () => boolean;
  edge?: (options: TtsOptions) => Promise<void>;
  sapi?: (options: TtsOptions) => Promise<void>;
  espeak?: (options: TtsOptions) => Promise<void>;
  edgeAttempts?: number;
}

function exec(cmd: string, args: string[], timeoutMs = 120000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + String(error) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

export function findEdgePython(): string | null {
  for (const candidate of PYTHON_CANDIDATES) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function probeEdgeAvailable(): Promise<boolean> {
  const python = findEdgePython();
  if (!python) return false;
  const result = await exec(python, ['-c', 'import edge_tts'], 30000);
  return result.code === 0;
}

// The python import probe takes >1s in the container; cache it with a TTL.
const edgeAvailableCache = createProbeCache(probeEdgeAvailable);

export function edgeAvailable(options: { force?: boolean } = {}): Promise<boolean> {
  return edgeAvailableCache.get(Boolean(options.force));
}

export function sapiAvailable(): boolean {
  return process.platform === 'win32';
}

let espeakCache: { at: number; binary: string | null } | null = null;

/** Locate espeak-ng (or env ESPEAK_NG_PATH) for the offline fallback provider. */
export function findEspeakBinary(force = false): string | null {
  if (!force && espeakCache && Date.now() - espeakCache.at < 30000) return espeakCache.binary;
  const candidates = [
    process.env.ESPEAK_NG_PATH,
    '/usr/bin/espeak-ng',
    '/usr/local/bin/espeak-ng',
    '/opt/homebrew/bin/espeak-ng',
    'C:/Program Files/eSpeak NG/espeak-ng.exe',
  ].filter(Boolean) as string[];
  let found: string | null = null;
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        found = candidate;
        break;
      }
    } catch {
      /* keep looking */
    }
  }
  if (!found) {
    const probe = spawnSync('espeak-ng', ['--version'], { windowsHide: true, timeout: 3000 });
    if (probe.status === 0) found = 'espeak-ng';
  }
  espeakCache = { at: Date.now(), binary: found };
  return found;
}

export function espeakAvailable(): boolean {
  return Boolean(findEspeakBinary());
}

export function localTtsProvider(deps: TtsDeps = {}): TtsEngine | 'none' {
  const hasSapi = (deps.sapiAvailable || sapiAvailable)();
  if (hasSapi) return 'sapi';
  const hasEspeak = (deps.espeakAvailable || espeakAvailable)();
  if (hasEspeak) return 'espeak';
  return 'none';
}

export function ttsLocalStatus(): {
  available: boolean;
  provider: TtsEngine | 'none';
  sapi: boolean;
  espeak: boolean;
  espeakBinary: string;
  voice: string;
} {
  const sapi = sapiAvailable();
  const espeak = espeakAvailable();
  return {
    available: sapi || espeak,
    provider: sapi ? 'sapi' : espeak ? 'espeak' : 'none',
    sapi,
    espeak,
    espeakBinary: findEspeakBinary() || '',
    voice: espeakVoiceName(),
  };
}

export function ttsEdgeAttempts(deps: { edgeAttempts?: number } = {}): number {
  if (deps.edgeAttempts && Number.isFinite(deps.edgeAttempts)) {
    return Math.max(1, Math.min(5, Math.floor(deps.edgeAttempts)));
  }
  const raw = Number(process.env.DEVFLOW_TTS_EDGE_ATTEMPTS || 2);
  return Number.isFinite(raw) && raw >= 1 ? Math.min(5, Math.floor(raw)) : 2;
}

export function ttsEdgeRetries(deps: { edgeAttempts?: number } = {}): number {
  return Math.max(0, ttsEdgeAttempts(deps) - 1);
}

interface RuntimeTtsStatus {
  provider: TtsEngine | 'none';
  fallback: boolean;
  degraded: boolean;
  attempts: number;
  retries: number;
  reason: string;
  at: string | null;
}

let runtimeStatus: RuntimeTtsStatus = {
  provider: 'none',
  fallback: false,
  degraded: false,
  attempts: 0,
  retries: 0,
  reason: '',
  at: null,
};

export function ttsRuntimeStatus(): RuntimeTtsStatus {
  return { ...runtimeStatus };
}

function setRuntimeStatus(outcome: TtsOutcome): void {
  runtimeStatus = {
    provider: outcome.provider,
    fallback: outcome.degraded,
    degraded: outcome.degraded,
    attempts: outcome.attempts,
    retries: outcome.retries,
    reason: outcome.fallbackReason || '',
    at: new Date().toISOString(),
  };
}

export function resetTtsRuntimeStatus(): void {
  runtimeStatus = { provider: 'none', fallback: false, degraded: false, attempts: 0, retries: 0, reason: '', at: null };
}

/**
 * Pick a voice that matches the script language. English projects never send
 * English text to a Chinese voice: an English seed voice is preferred, then an
 * explicit en-* voice key, then the standard Edge English voice.
 */
export function selectVoiceForLanguage<T extends { voiceKey: string; engine: string; lang?: string; name?: string }>(
  voice: T,
  language: 'zh' | 'en',
  voices: T[] = [],
): T {
  if (language !== 'en') return voice;
  if (/^en[-_]/i.test(voice.voiceKey) || /^en/i.test(voice.lang || '')) return voice;
  const match = voices.find((item) => /^en/i.test(item.lang || '') || /^en[-_]/i.test(item.voiceKey));
  if (match) return match;
  return { ...voice, voiceKey: 'en-US-AriaNeural', engine: 'edge' };
}

export async function listSapiVoices(): Promise<string[]> {
  if (!sapiAvailable()) return [];
  const script =
    'Add-Type -AssemblyName System.Speech; ' +
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
    '$s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }';
  const result = await exec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], 30000);
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function espeakVoiceName(voiceKey = ''): string {
  if (process.env.DEVFLOW_ESPEAK_VOICE) return process.env.DEVFLOW_ESPEAK_VOICE;
  return /^en/i.test(voiceKey) ? 'en-us' : 'cmn';
}

async function synthesizeEdge(options: TtsOptions): Promise<void> {
  if (process.env.DEVFLOW_TTS_SIMULATE_EDGE_FAILURE === '1') {
    throw new Error('Edge TTS 不可用（DEVFLOW_TTS_SIMULATE_EDGE_FAILURE 模拟故障）');
  }
  const python = findEdgePython();
  if (!python) throw new Error('未安装 edge-tts 运行环境');
  const rate = Math.round((options.speed - 1) * 100);
  const volume = Math.round((options.volume - 1) * 100);
  const args = [
    '-m',
    'edge_tts',
    '--voice',
    options.voiceKey || 'zh-CN-XiaoxiaoNeural',
    '--text',
    options.text,
    '--write-media',
    options.outFile,
    `--rate=${rate >= 0 ? '+' : ''}${rate}%`,
    `--volume=${volume >= 0 ? '+' : ''}${volume}%`,
  ];
  const result = await exec(python, args, 120000);
  if (result.code !== 0 || !fs.existsSync(options.outFile)) {
    throw new Error(`edge-tts 合成失败：${result.stderr.slice(0, 300)}`);
  }
}

async function synthesizeSapi(options: TtsOptions): Promise<void> {
  const textFile = path.join(options.tmpDir, `sapi-text-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.txt`);
  fs.writeFileSync(textFile, options.text, 'utf8');
  const wav = options.outFile.replace(/\.(mp3|m4a)$/i, '.wav');
  const rate = Math.max(-10, Math.min(10, Math.round((options.speed - 1) * 10)));
  const scriptPath = path.join(options.tmpDir, `sapi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.ps1`);
  const script = `param([string]$TextFile, [string]$OutFile, [string]$VoiceName, [int]$Rate)
Add-Type -AssemblyName System.Speech
$text = Get-Content -Raw -Encoding UTF8 -LiteralPath $TextFile
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  if ($VoiceName) { $synth.SelectVoice($VoiceName) }
} catch { }
$synth.Rate = $Rate
$synth.Volume = 100
$synth.SetOutputToWaveFile($OutFile)
$synth.Speak($text)
$synth.Dispose()
`;
  fs.writeFileSync(scriptPath, script, 'utf8');
  const result = await exec(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      scriptPath,
      '-TextFile',
      textFile,
      '-OutFile',
      wav,
      '-VoiceName',
      options.voiceKey || 'Microsoft Huihui Desktop',
      '-Rate',
      String(rate),
    ],
    120000,
  );
  fs.rmSync(textFile, { force: true });
  fs.rmSync(scriptPath, { force: true });
  if (result.code !== 0 || !fs.existsSync(wav)) {
    throw new Error(`SAPI 本地语音合成失败：${result.stderr.slice(0, 300)}`);
  }
  fs.renameSync(wav, options.outFile);
}

async function synthesizeEspeak(options: TtsOptions, binary = findEspeakBinary()): Promise<void> {
  if (!binary) throw new Error('未找到 espeak-ng 离线语音引擎');
  const textFile = path.join(options.tmpDir, `espeak-text-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.txt`);
  fs.writeFileSync(textFile, options.text, 'utf8');
  const wav = options.outFile.replace(/\.(mp3|m4a)$/i, '.wav');
  const wpm = Math.max(80, Math.min(300, Math.round(165 * (options.speed || 1))));
  const preferred = espeakVoiceName(options.voiceKey);
  const voices = [...new Set([preferred, /^en/i.test(preferred) ? 'en-us' : 'cmn', 'zh'])];
  let lastError = '';
  try {
    for (const voice of voices) {
      fs.rmSync(wav, { force: true });
      const result = await exec(binary, ['-v', voice, '-s', String(wpm), '-w', wav, '-f', textFile], 60000);
      if (result.code === 0 && fs.existsSync(wav) && fs.statSync(wav).size > 64) {
        fs.renameSync(wav, options.outFile);
        return;
      }
      lastError = `${voice}: ${result.stderr.slice(0, 200) || `退出码 ${result.code}`}`;
    }
    throw new Error(`espeak-ng 中文语音合成失败（${lastError.slice(0, 300)}）`);
  } finally {
    fs.rmSync(textFile, { force: true });
  }
}

async function tryLocalFallback(
  options: TtsOptions,
  error: Error,
  deps: TtsDeps,
  edgeAttempts: number,
): Promise<TtsOutcome> {
  const sapiAvailableImpl = deps.sapiAvailable || sapiAvailable;
  const espeakAvailableImpl = deps.espeakAvailable || espeakAvailable;
  const sapiRunner = deps.sapi || synthesizeSapi;
  const espeakRunner = deps.espeak || synthesizeEspeak;
  const localErrors: string[] = [];
  if (sapiAvailableImpl()) {
    try {
      fs.rmSync(options.outFile, { force: true });
      await sapiRunner(options);
      const outcome: TtsOutcome = {
        engine: 'sapi',
        provider: 'sapi',
        attempts: edgeAttempts,
        retries: Math.max(0, edgeAttempts - 1),
        degraded: true,
        fallbackReason: error.message.slice(0, 160),
      };
      setRuntimeStatus(outcome);
      return outcome;
    } catch (localError) {
      localErrors.push(`sapi: ${(localError as Error).message}`);
    }
  }
  if (espeakAvailableImpl()) {
    try {
      fs.rmSync(options.outFile, { force: true });
      await espeakRunner(options);
      const outcome: TtsOutcome = {
        engine: 'espeak',
        provider: 'espeak',
        attempts: edgeAttempts,
        retries: Math.max(0, edgeAttempts - 1),
        degraded: true,
        fallbackReason: error.message.slice(0, 160),
      };
      setRuntimeStatus(outcome);
      return outcome;
    } catch (localError) {
      localErrors.push(`espeak: ${(localError as Error).message}`);
    }
  }
  if (localErrors.length) {
    const combined = new Error(`${error.message}；本地兜底也失败：${localErrors.join(' / ')}`);
    setRuntimeStatus({
      engine: 'sapi',
      provider: 'none',
      attempts: edgeAttempts,
      retries: Math.max(0, edgeAttempts - 1),
      degraded: true,
      fallbackReason: combined.message.slice(0, 200),
    });
    throw combined;
  }
  setRuntimeStatus({
    engine: 'sapi',
    provider: 'none',
    attempts: edgeAttempts,
    retries: Math.max(0, edgeAttempts - 1),
    degraded: true,
    fallbackReason: error.message.slice(0, 200),
  });
  throw error;
}

async function synthesizeLocalDirect(
  options: TtsOptions,
  deps: TtsDeps,
  degraded: boolean,
  reason: string,
): Promise<TtsOutcome> {
  const sapiAvailableImpl = deps.sapiAvailable || sapiAvailable;
  const espeakAvailableImpl = deps.espeakAvailable || espeakAvailable;
  const sapiRunner = deps.sapi || synthesizeSapi;
  const espeakRunner = deps.espeak || synthesizeEspeak;
  const localErrors: string[] = [];
  if (sapiAvailableImpl()) {
    try {
      await sapiRunner(options);
      const outcome: TtsOutcome = {
        engine: 'sapi',
        provider: 'sapi',
        attempts: 1,
        retries: 0,
        degraded,
        fallbackReason: degraded ? reason.slice(0, 160) : undefined,
      };
      setRuntimeStatus(outcome);
      return outcome;
    } catch (error) {
      localErrors.push(`sapi: ${(error as Error).message}`);
    }
  }
  if (espeakAvailableImpl()) {
    try {
      await espeakRunner(options);
      const outcome: TtsOutcome = {
        engine: 'espeak',
        provider: 'espeak',
        attempts: 1,
        retries: 0,
        degraded,
        fallbackReason: degraded ? reason.slice(0, 160) : undefined,
      };
      setRuntimeStatus(outcome);
      return outcome;
    } catch (error) {
      localErrors.push(`espeak: ${(error as Error).message}`);
    }
  }
  const message = localErrors.length
    ? `本地离线 TTS 合成失败：${localErrors.join(' / ')}`
    : '没有可用的本地离线 TTS（Windows SAPI 或 espeak-ng）';
  setRuntimeStatus({
    engine: 'sapi',
    provider: 'none',
    attempts: 1,
    retries: 0,
    degraded: true,
    fallbackReason: message.slice(0, 200),
  });
  throw new Error(message);
}

export async function synthesize(options: TtsOptions, deps: TtsDeps = {}): Promise<TtsOutcome> {
  const edgeAvailableImpl = deps.edgeAvailable || edgeAvailable;
  const edgeRunner = deps.edge || synthesizeEdge;
  const attemptsAllowed = ttsEdgeAttempts({ edgeAttempts: deps.edgeAttempts });
  const wantsEdge = options.engine === 'edge' || options.engine === 'auto';
  const useEdge = wantsEdge && (options.engine === 'edge' || (await edgeAvailableImpl()));

  if (useEdge) {
    let lastError: Error = new Error('Edge TTS 不可用');
    let attempts = 0;
    for (let attempt = 1; attempt <= attemptsAllowed; attempt++) {
      attempts = attempt;
      try {
        await edgeRunner(options);
        const outcome: TtsOutcome = {
          engine: 'edge',
          provider: 'edge',
          attempts,
          retries: attempts - 1,
          degraded: false,
        };
        setRuntimeStatus(outcome);
        return outcome;
      } catch (error) {
        lastError = error as Error;
        fs.rmSync(options.outFile, { force: true });
      }
    }
    if (options.allowFallback === false) {
      setRuntimeStatus({
        engine: 'sapi',
        provider: 'none',
        attempts,
        retries: Math.max(0, attempts - 1),
        degraded: false,
        fallbackReason: lastError.message.slice(0, 200),
      });
      throw lastError;
    }
    return tryLocalFallback(options, lastError, deps, attempts);
  }

  if (options.engine === 'auto') {
    return synthesizeLocalDirect(options, deps, true, 'Edge TTS 不可用，使用本地离线 TTS');
  }
  return synthesizeLocalDirect(options, deps, false, '');
}
