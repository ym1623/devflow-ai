import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PYTHON_CANDIDATES } from './config.ts';

export interface TtsResult {
  file: string;
  engine: 'edge' | 'sapi';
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
  /** when the cloud engine fails at runtime, fall back to SAPI instead of failing the job */
  allowFallback?: boolean;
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

export async function edgeAvailable(): Promise<boolean> {
  const python = findEdgePython();
  if (!python) return false;
  const result = await exec(python, ['-c', 'import edge_tts'], 30000);
  return result.code === 0;
}

export function sapiAvailable(): boolean {
  return process.platform === 'win32';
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

async function synthesizeEdge(options: TtsOptions): Promise<void> {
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
    throw new Error(`本地语音合成失败：${result.stderr.slice(0, 300)}`);
  }
  fs.renameSync(wav, options.outFile);
}

export async function synthesize(options: TtsOptions): Promise<{ engine: 'edge' | 'sapi'; fallbackReason?: string }> {
  const engine = options.engine === 'auto' ? ((await edgeAvailable()) ? 'edge' : 'sapi') : options.engine;
  if (engine === 'edge') {
    // a dropped websocket mid-render is worth one retry before downgrading
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await synthesizeEdge(options);
        return { engine: 'edge' };
      } catch (error) {
        if (attempt === 2) {
          fs.rmSync(options.outFile, { force: true });
          if (options.engine !== 'auto' && options.allowFallback === false) throw error;
          if (sapiAvailable()) {
            await synthesizeSapi(options);
            return { engine: 'sapi', fallbackReason: (error as Error).message.slice(0, 160) };
          }
          throw error;
        }
      }
    }
  }
  await synthesizeSapi(options);
  return { engine: 'sapi' };
}
