import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_DIR, TMP_DIR, ENGINE_DIR } from './config.ts';
import { renderAvatarFrames } from './avatar.ts';
import { normalizeAudio, probeDuration, runFfmpeg } from './media.ts';
import { synthesize } from './tts.ts';
import type { Avatar } from './types.ts';

const PREVIEW_DIR = path.join(MEDIA_DIR, 'avatar-previews');
const SAMPLE_TEXT = '你好，我是你的数字人搭档。接下来的一段口播，会由我完整讲给你听。';
const SAMPLE_VOICE = 'zh-CN-XiaoxiaoNeural';

function avatarPath(avatar: Avatar): string {
  return path.join(MEDIA_DIR, avatar.image.replace(/^\/media\//, ''));
}

/** Render a short demo performance for an avatar, cached on disk. */
export async function ensureAvatarPreview(avatar: Avatar): Promise<string> {
  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  const target = path.join(PREVIEW_DIR, `${avatar.id}.mp4`);
  const source = avatarPath(avatar);
  if (!fs.existsSync(source)) throw new Error('形象素材缺失');
  const engine = path.join(ENGINE_DIR, 'avatar-engine.py');
  const rigBrow = path.join(MEDIA_DIR, 'avatars', 'rig', `${avatar.id}-brow.png`);
  const newest = Math.max(
    fs.statSync(source).mtimeMs,
    fs.existsSync(engine) ? fs.statSync(engine).mtimeMs : 0,
    fs.existsSync(rigBrow) ? fs.statSync(rigBrow).mtimeMs : 0,
  );
  if (fs.existsSync(target) && fs.statSync(target).mtimeMs > newest) {
    return `/media/avatar-previews/${avatar.id}.mp4`;
  }

  const work = path.join(TMP_DIR, `preview-${avatar.id}`);
  fs.mkdirSync(work, { recursive: true });
  try {
    const rawAudio = path.join(work, 'raw.mp3');
    await synthesize({
      text: SAMPLE_TEXT,
      voiceKey: SAMPLE_VOICE,
      engine: 'auto',
      speed: 1,
      volume: 1,
      outFile: rawAudio,
      tmpDir: work,
    });
    const voice = path.join(work, 'voice.wav');
    await normalizeAudio(rawAudio, voice);
    const duration = Math.max(2.5, await probeDuration(voice));

    const framesDir = path.join(work, 'frames');
    const speechFile = path.join(work, 'speech.json');
    fs.writeFileSync(
      speechFile,
      JSON.stringify({ shots: [{ start: 0, end: duration, text: SAMPLE_TEXT }] }),
      'utf8',
    );
    await renderAvatarFrames({
      avatarPath: source,
      voiceWav: voice,
      duration,
      fps: 25,
      outDir: framesDir,
      scriptPath: speechFile,
      noBlink: avatar.id === 'av_stick',
      inkMouth: avatar.id === 'av_stick',
    });

    const background = path.join(MEDIA_DIR, 'backgrounds', 'bg-impact.png');
    const output = path.join(work, 'preview.mp4');
    await runFfmpeg([
      '-y',
      '-loop', '1', '-t', duration.toFixed(3), '-i', background,
      '-framerate', '25', '-start_number', '1', '-i', path.join(framesDir, '%05d.png'),
      '-i', voice,
      '-filter_complex',
      "[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280[bg];" +
        "[1:v]scale=403:-1[av];[bg][av]overlay=x=(W-w)/2:y=H*0.26:shortest=1,format=yuv420p[v]",
      '-map', '[v]', '-map', '2:a',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
      '-c:a', 'aac', '-b:a', '128k',
      '-t', duration.toFixed(3),
      output,
    ]);
    fs.copyFileSync(output, target);
    return `/media/avatar-previews/${avatar.id}.mp4`;
  } finally {
    fs.rm(work, { recursive: true, force: true }, () => undefined);
  }
}
