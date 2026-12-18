import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ffmpegBin, filterScript } from '../../backend/src/media.ts';

const tempDirs = [];
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const makeWorkDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-filter-script-'));
  tempDirs.push(dir);
  return dir;
};

const FILTER = '[0:v]scale=320:240,setsar=1[v]';

test('linux/macOS pass the filter graph inline, never via -/filter_complex', () => {
  for (const platform of ['linux', 'darwin']) {
    const dir = makeWorkDir();
    const args = filterScript(dir, 'filter-video.txt', FILTER, platform);
    assert.deepEqual(args, ['-filter_complex', FILTER]);
    assert.ok(!args.includes('-/filter_complex'), `${platform} must not use the FFmpeg 7+ option-file flag`);
    assert.ok(!args.some((arg) => String(arg).startsWith('-/')), `${platform} must not emit any option-file flag`);
    assert.equal(fs.existsSync(path.join(dir, 'filter-video.txt')), false, `${platform} does not need a filter file`);
  }
});

test('win32 keeps the filter file with -/filter_complex for long graphs', () => {
  const dir = makeWorkDir();
  const args = filterScript(dir, 'filter-video.txt', FILTER, 'win32');
  const file = path.join(dir, 'filter-video.txt');
  assert.deepEqual(args, ['-/filter_complex', file]);
  assert.equal(fs.readFileSync(file, 'utf8'), FILTER);
});

test('generated arguments render a minimal filter graph with the local ffmpeg', { timeout: 60_000 }, (t) => {
  const bin = ffmpegBin();
  const version = spawnSync(bin, ['-version'], { encoding: 'utf8' });
  if (version.status !== 0) {
    t.skip(`ffmpeg not available at ${bin}`);
    return;
  }
  const dir = makeWorkDir();
  const output = path.join(dir, 'out.mp4');
  const filter = '[0:v]scale=160:120,format=yuv420p[v]';
  const args = [
    '-y',
    '-f', 'lavfi',
    '-i', 'testsrc=size=320x240:rate=10:duration=1',
    ...filterScript(dir, 'filter-min.txt', filter),
    '-map', '[v]',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-an',
    output,
  ];
  const result = spawnSync(bin, args, { encoding: 'utf8', timeout: 45_000 });
  assert.equal(result.status, 0, result.stderr?.slice(-1200) || 'ffmpeg failed');
  assert.ok(fs.statSync(output).size > 0, 'rendered mp4 is non-empty');
});
