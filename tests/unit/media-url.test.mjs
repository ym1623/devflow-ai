import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mediaFilePath, withMediaVersion } from '../../backend/src/utils.ts';

test('withMediaVersion appends a version query to a clean media URL', () => {
  assert.equal(withMediaVersion('/media/projects/p1/video.mp4', 'a2c41522bb'), '/media/projects/p1/video.mp4?v=a2c41522bb');
});

test('withMediaVersion replaces an existing version without duplicating query params', () => {
  assert.equal(withMediaVersion('/media/projects/p1/video.mp4?v=old', 'new'), '/media/projects/p1/video.mp4?v=new');
  assert.equal(withMediaVersion('/media/projects/p1/video.mp4?v=old&x=1', 'new'), '/media/projects/p1/video.mp4?v=new&x=1');
});

test('withMediaVersion tolerates empty input and URL-encodes the version', () => {
  assert.equal(withMediaVersion('', 'v1'), '');
  assert.equal(withMediaVersion(undefined, 'v1'), '');
  assert.equal(withMediaVersion('/media/a.png', 'a b'), '/media/a.png?v=a+b');
});

test('mediaFilePath strips the media prefix and cache-busting query', () => {
  assert.equal(mediaFilePath('/media/projects/p1/video.mp4?v=a2c41522bb'), 'projects/p1/video.mp4');
  assert.equal(mediaFilePath('/media/projects/p1/carousel/page-1.png?v=x&y=2#hash'), 'projects/p1/carousel/page-1.png');
  assert.equal(mediaFilePath('/media/avatars/a.png'), 'avatars/a.png');
  assert.equal(mediaFilePath(''), '');
  assert.equal(mediaFilePath(undefined), '');
});
