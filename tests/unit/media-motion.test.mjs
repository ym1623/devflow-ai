/**
 * T-48: media.ts FFmpeg helpers support animated storyboard frame sequences
 * and baked transitions across renderVideo / renderVideoSegmented /
 * renderDriverVideo (shared illustrationChain / illustrationArgs helpers).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  illustrationArgs,
  illustrationChain,
  illustrationInputs,
} from '../../backend/src/media.ts';

const rel = (file) => file;

test('animated illustration emits an image-sequence input at the requested framerate', () => {
  const animated = {
    file: '/tmp/static.png',
    start: 1,
    end: 3,
    animated: { dir: '/tmp/frames', frames: 50, fps: 25, bakedTransition: true },
  };
  const args = illustrationArgs([animated], 6, rel);
  const joined = args.join(' ').replace(/\\/g, '/');
  assert.match(joined, /-framerate 25 -start_number 1 -i \/tmp\/frames\/frame-%05d\.png/);
  assert.ok(!joined.includes('-loop 1 -framerate 25 -t 6.000 -i /tmp/static.png'), 'animated item is not looped as a static image');

  const staticArgs = illustrationArgs([{ file: '/tmp/static.png', start: 1, end: 3 }], 6, rel);
  assert.match(staticArgs.join(' '), /-loop 1 -framerate 25 -t 6\.000 -i \/tmp\/static\.png/);
});

test('bakedTransition animated overlays skip FFmpeg fades while static/unbaked keep them', () => {
  const make = (item) => illustrationChain(illustrationInputs([item], 3), 25, 'base').filter;

  const baked = make({
    file: '/tmp/static.png',
    start: 1,
    end: 3,
    animated: { dir: '/tmp/frames', frames: 50, fps: 25, bakedTransition: true },
  });
  assert.ok(baked.includes('frame-%05d.png') || baked.includes('[3:v]'), 'uses input 3');
  assert.ok(!baked.includes('fade=t=in'), 'baked transition does not add FFmpeg fade-in');
  assert.ok(!baked.includes('fade=t=out'), 'baked transition does not add FFmpeg fade-out');
  assert.ok(baked.includes('format=rgba'));
  assert.ok(baked.includes('overlay='));
  assert.ok(baked.includes('between(t,1.00,3.00)'), 'overlay window matches the illustration window');
  assert.ok(baked.includes('setpts='), 'sequence is aligned to the illustration start time');

  const unbaked = make({
    file: '/tmp/static.png',
    start: 1,
    end: 3,
    animated: { dir: '/tmp/frames', frames: 50, fps: 25, bakedTransition: false },
  });
  assert.ok(unbaked.includes('fade=t=in:st=1.00:d=0.34:alpha=1'));
  assert.ok(unbaked.includes('fade=t=out:st=2.66:d=0.34:alpha=1'));

  const legacy = make({ file: '/tmp/static.png', start: 1, end: 3 });
  assert.ok(legacy.includes('fade=t=in:st=1.00:d=0.34:alpha=1'));
  assert.ok(legacy.includes('fade=t=out:st=2.66:d=0.34:alpha=1'));
  assert.ok(legacy.includes('-loop') === false, 'filter chain contains no input args');
});
