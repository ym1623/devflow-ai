import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_DIR } from './config.ts';

export interface BgmTrack {
  id: string;
  name: string;
  note: string;
  file: string;
  accent: string;
  url: string;
}

const TRACKS: Omit<BgmTrack, 'url'>[] = [
  { id: 'morning', name: '晨间轻钢琴', note: '温暖 lo-fi，适合口播与生活方式', file: 'morning.mp3', accent: '#E8B44C' },
  { id: 'night', name: '深夜氛围', note: '低速氛围垫，适合观点与情绪内容', file: 'night.mp3', accent: '#5AA9FF' },
  { id: 'pulse', name: '轻快律动', note: '轻节奏，适合干货与产品测评', file: 'pulse.mp3', accent: '#FF5A3C' },
  { id: 'story', name: '叙事弦乐', note: '叙事推进感，适合故事与复盘', file: 'story.mp3', accent: '#B18CFF' },
];

export function listBgmTracks(): BgmTrack[] {
  return TRACKS.map((track) => ({ ...track, url: `/media/bgm/${track.file}` }));
}

export function bgmFilePath(id: string): string | null {
  const track = TRACKS.find((item) => item.id === id);
  if (!track) return null;
  const file = path.join(MEDIA_DIR, 'bgm', track.file);
  return fs.existsSync(file) ? file : null;
}

export function bgmName(id: string): string {
  return TRACKS.find((item) => item.id === id)?.name || '';
}
