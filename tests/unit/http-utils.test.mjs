import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { safeJoin, sniffImageType } from '../../backend/src/http-utils.ts';

test('safeJoin keeps paths inside the root and rejects escapes', () => {
  const root = path.resolve('/tmp/devflow-root');
  assert.equal(safeJoin(root, 'projects/p1/video.mp4'), path.join(root, 'projects', 'p1', 'video.mp4'));
  assert.equal(safeJoin(root, '../outside.txt'), null);
  assert.equal(safeJoin(root, '..'), null);
  assert.equal(safeJoin(root, 'projects/../../outside.txt'), null);
  assert.equal(safeJoin(root, ''), null);
  assert.equal(safeJoin(root, 'a\0b'), null);
  assert.equal(safeJoin(root, '/etc/passwd'), null);
});

test('sniffImageType recognises PNG, JPEG and WebP payloads', () => {
  assert.equal(sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
  assert.equal(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(sniffImageType(Buffer.from('RIFFxxxxWEBPxxxx', 'ascii')), 'webp');
  assert.equal(sniffImageType(Buffer.from('GIF89a')), null);
  assert.equal(sniffImageType(Buffer.from('')), null);
});
