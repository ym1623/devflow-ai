import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_DIR, TOOLS_DIR } from './config.ts';

const BASE = path.join(TOOLS_DIR, 'wav2lip');
const ENV_PYTHON = path.join(BASE, 'env', 'Scripts', 'python.exe');
const RUNNER = path.join(ENGINE_DIR, 'wav2lip_runner.py');
const CHECKPOINT = path.join(BASE, 'checkpoints', 'wav2lip_gan.pth');
const REPO = path.join(BASE, 'Wav2Lip-orig', 'Wav2Lip-master');
const S3FD = path.join(REPO, 'face_detection', 'detection', 'sfd', 's3fd.pth');

export function wav2lipStatus(): { ready: boolean; message: string } {
  if (!fs.existsSync(ENV_PYTHON)) {
    return { ready: false, message: '照片级口型未安装（缺少 tools/wav2lip/env）' };
  }
  if (!fs.existsSync(RUNNER) || !fs.existsSync(path.join(REPO, 'inference.py'))) {
    return { ready: false, message: '照片级口型代码缺失' };
  }
  if (!fs.existsSync(CHECKPOINT) || fs.statSync(CHECKPOINT).size < 400 * 1024 * 1024) {
    return { ready: false, message: '照片级口型权重未下载完成' };
  }
  if (!fs.existsSync(S3FD) || fs.statSync(S3FD).size < 80 * 1024 * 1024) {
    return { ready: false, message: '人脸检测权重缺失' };
  }
  return { ready: true, message: 'Wav2Lip 照片级口型可用（CPU）' };
}

export interface PhotoLipSyncInput {
  imagePath: string;
  audioPath: string;
  duration: number;
  workDir: string;
  outPath: string;
  onProgress?: (message: string) => void;
}

/** Run Wav2Lip on a portrait photo, producing a photoreal talking-head clip. */
export async function renderPhotoTalkingHead(input: PhotoLipSyncInput): Promise<string> {
  const status = wav2lipStatus();
  if (!status.ready) throw new Error(status.message);
  fs.mkdirSync(input.workDir, { recursive: true });
  fs.mkdirSync(path.dirname(input.outPath), { recursive: true });
  input.onProgress?.('照片口型：检测人脸并逐帧合成');

  await new Promise<void>((resolve, reject) => {
    const child = spawn(ENV_PYTHON, [
      RUNNER,
      '--image', input.imagePath,
      '--audio', input.audioPath,
      '--out', input.outPath,
      '--work', input.workDir,
    ], { windowsHide: true });
    let stderr = '';
    child.stdout.on('data', () => undefined);
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-2000);
    });
    const timer = setTimeout(() => child.kill(), Math.max(600_000, input.duration * 20_000));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-800) || `Wav2Lip 退出码 ${code}`));
    });
  });

  if (!fs.existsSync(input.outPath) || fs.statSync(input.outPath).size < 4096) {
    throw new Error('Wav2Lip 没有产出有效视频');
  }
  return input.outPath;
}
