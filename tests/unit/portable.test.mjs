import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const portable = require('../../scripts/portable-launcher.cjs');

const roots = [];
const tempDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  return dir;
};
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index++) {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();
const crc32 = (buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const method = entry.deflate ? 8 : 0;
    const data = entry.deflate ? zlib.deflateRawSync(raw) : raw;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

test('extractBundle writes embedded files and rejects unsafe paths', () => {
  const bundle = {
    files: {
      'backend/src/server.ts': Buffer.from('server').toString('base64'),
      'frontend/public/index.html': Buffer.from('<html></html>').toString('base64'),
    },
  };
  const target = tempDir('devflow-bundle-');
  assert.equal(portable.extractBundle(Buffer.from(JSON.stringify(bundle)), target), 2);
  assert.equal(fs.readFileSync(path.join(target, 'backend', 'src', 'server.ts'), 'utf8'), 'server');
  assert.equal(fs.readFileSync(path.join(target, 'frontend', 'public', 'index.html'), 'utf8'), '<html></html>');
  assert.throws(
    () => portable.extractBundle(Buffer.from(JSON.stringify({ files: { '../evil.txt': 'eA==' } })), target),
    /unsafe bundle path/,
  );
  assert.throws(() => portable.safeRelative('C:/Windows/win.ini'), /unsafe bundle path/);
});

test('extractFfmpegFromZip installs ffmpeg and ffprobe from a release archive', () => {
  const zip = buildZip([
    { name: 'ffmpeg-build/bin/ffmpeg.exe', data: Buffer.from('FAKE-FFMPEG') },
    { name: 'ffmpeg-build/bin/ffprobe.exe', data: Buffer.from('FAKE-FFPROBE'), deflate: true },
    { name: 'ffmpeg-build/README.txt', data: 'ignore me' },
  ]);
  const tools = tempDir('devflow-tools-');
  const installed = portable.extractFfmpegFromZip(zip, tools);
  assert.equal(installed.length, 2);
  assert.equal(fs.readFileSync(path.join(tools, 'ffmpeg', 'bin', 'ffmpeg.exe'), 'utf8'), 'FAKE-FFMPEG');
  assert.equal(fs.readFileSync(path.join(tools, 'ffmpeg', 'bin', 'ffprobe.exe'), 'utf8'), 'FAKE-FFPROBE');
  assert.throws(
    () => portable.extractFfmpegFromZip(buildZip([{ name: 'docs/readme.txt', data: 'x' }]), tools),
    /did not contain ffmpeg/,
  );
});

test('first-run ffmpeg download extracts from the first working source', async () => {
  const zip = buildZip([
    { name: 'build/bin/ffmpeg.exe', data: Buffer.from('FFMPEG-BIN') },
    { name: 'build/bin/ffprobe.exe', data: Buffer.from('FFPROBE-BIN'), deflate: true },
  ]);
  const tools = tempDir('devflow-download-');
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    if (url.endsWith('/broken.zip')) return { ok: false, status: 503 };
    return { ok: true, arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) };
  };
  const result = await portable.downloadFfmpeg(tools, {
    platform: 'win32',
    urls: ['https://example.test/broken.zip', 'https://example.test/ffmpeg.zip'],
    fetchImpl,
  });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://example.test/ffmpeg.zip');
  assert.deepEqual(requested, ['https://example.test/broken.zip', 'https://example.test/ffmpeg.zip']);
  assert.equal(fs.readFileSync(path.join(tools, 'ffmpeg', 'bin', 'ffmpeg.exe'), 'utf8'), 'FFMPEG-BIN');
});

test('bootstrapFfmpeg skips downloading when ffmpeg already exists and reports empty URLs', async () => {
  const tools = tempDir('devflow-existing-');
  const bin = path.join(tools, 'ffmpeg', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const exe = path.join(bin, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  fs.writeFileSync(exe, 'existing');
  const skipped = await portable.bootstrapFfmpeg(tools, { ffmpegPath: exe });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.skipped, true);

  const noSource = await portable.downloadFfmpeg(tools, { platform: 'darwin', urls: [] });
  assert.equal(noSource.ok, false);
  assert.match(noSource.message, /下载源|手动安装/);

  assert.ok(portable.ffmpegUrls('win32').some((url) => url.endsWith('.zip')));
  assert.ok(portable.ffmpegUrls('linux')[0].endsWith('.tar.xz'));
});
