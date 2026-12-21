/**
 * T-47: 2D avatar animation dependency recovery. Verifies the real Python
 * engine renders changing mouth/eye/head frames when PIL/numpy/pypinyin are
 * available, that missing dependencies are reported with a concrete reason,
 * and that the Docker dependency lock/assertion includes pypinyin.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = path.join(root, 'backend', 'engines', 'avatar-engine.py');
const tmpRoots = [];

const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
};

after(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const pythonCandidates = () => {
  const list = [
    process.env.VOICESTAGE_PYTHON,
    path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'pyenv', 'bin', 'python'),
    path.join(root, '.tools', 'wav2lip', 'env', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'wav2lip', 'env', 'bin', 'python'),
    'python3',
    'python',
  ].filter(Boolean);
  return [...new Set(list)];
};

const findPython = (imports) => {
  for (const candidate of pythonCandidates()) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', `import ${imports}; print('ok')`], {
      cwd: root,
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};

const avatarPython = findPython('PIL, numpy, pypinyin');
const skipNoDeps = avatarPython ? false : 'requires Python with PIL, numpy and pypinyin (T-47 image dependency)';

const sha256File = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const writeWav = (file, seconds = 0.8, rate = 24000, freq = 220) => {
  const samples = Math.round(seconds * rate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  for (let index = 0; index < samples; index += 1) {
    const envelope = 0.35 + 0.65 * Math.abs(Math.sin((index / samples) * Math.PI * 3));
    const value = Math.round(Math.sin((2 * Math.PI * freq * index) / rate) * 12000 * envelope);
    buffer.writeInt16LE(value, 44 + index * 2);
  }
  fs.writeFileSync(file, buffer);
};

const pngSize = (file) => {
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG', 'valid PNG signature');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};

test('avatar-engine renders changing mouth/eye/head frames for short speech', { skip: skipNoDeps }, () => {
  const dir = makeTmp('avatar-engine-');
  const avatar = path.join(dir, 'avatar.png');
  const voice = path.join(dir, 'voice.wav');
  const script = path.join(dir, 'speech.json');
  const outDir = path.join(dir, 'frames');
  const createAvatar = spawnSync(avatarPython, [
    '-c',
    [
      'from PIL import Image, ImageDraw',
      'import sys',
      'img = Image.new("RGBA", (720, 960), (238, 214, 194, 255))',
      'd = ImageDraw.Draw(img)',
      'd.ellipse([210, 150, 510, 560], fill=(246, 222, 202, 255), outline=(120, 86, 70, 255), width=6)',
      'd.ellipse([285, 330, 325, 365], fill=(255, 255, 255, 255), outline=(50, 40, 36, 255), width=4)',
      'd.ellipse([395, 330, 435, 365], fill=(255, 255, 255, 255), outline=(50, 40, 36, 255), width=4)',
      'd.ellipse([338, 440, 382, 462], fill=(150, 80, 80, 255))',
      'img.save(sys.argv[1])',
    ].join('\n'),
    avatar,
  ], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(createAvatar.status, 0, createAvatar.stderr);
  writeWav(voice, 0.8, 24000, 220);
  fs.writeFileSync(script, JSON.stringify({ shots: [{ start: 0, end: 0.8, text: '你好世界' }] }), 'utf8');

  const result = spawnSync(avatarPython, [
    engine,
    '--avatar', avatar,
    '--voice', voice,
    '--duration', '0.8',
    '--fps', '25',
    '--out-dir', outDir,
    '--script', script,
  ], { cwd: root, encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const pngs = fs.readdirSync(outDir).filter((name) => name.endsWith('.png')).sort();
  assert.equal(pngs.length, 20, `expected 20 frames, got ${pngs.length}`);
  const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'meta.json'), 'utf8'));
  assert.equal(meta.frames, 20);
  for (const name of [pngs[0], pngs[9], pngs[19]]) {
    const size = pngSize(path.join(outDir, name));
    assert.deepEqual(size, { width: 720, height: 960 });
  }
  const hashes = [pngs[0], pngs[9], pngs[19]].map((name) => sha256File(path.join(outDir, name)));
  assert.equal(new Set(hashes).size, 3, 'first/middle/last frames must differ (mouth/eye/head animation)');
});

test('avatarEngineStatus reports a concrete missing-dependency reason', () => {
  const emptyTools = makeTmp('avatar-status-nodeps-');
  const entry = pathToFileURL(path.join(root, 'backend', 'src', 'avatar.ts')).href;
  const child = spawnSync(process.execPath, [
    '--input-type=module',
    '-e',
    `import { avatarEngineStatus } from ${JSON.stringify(entry)}; const status = await avatarEngineStatus({ force: true }); console.log(JSON.stringify(status));`,
  ], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
    env: {
      ...process.env,
      VOICESTAGE_TOOLS: emptyTools,
      VOICESTAGE_PYTHON: process.execPath,
      DEVFLOW_PROBE_TTL_MS: '0',
    },
  });
  assert.equal(child.status, 0, child.stderr);
  const lines = child.stdout.trim().split(/\r?\n/).filter(Boolean);
  const status = JSON.parse(lines[lines.length - 1]);
  assert.equal(status.ready, false);
  assert.match(status.message, /依赖|pypinyin|Cannot find module/);
  assert.match(status.message, /2D|Pillow|numpy|pypinyin|依赖/);
});

test('locked lip-sync requirements and Dockerfile assertion include pypinyin', () => {
  const requirements = fs.readFileSync(path.join(root, 'deploy', 'docker', 'requirements-lipsync.txt'), 'utf8');
  assert.match(requirements, /^pypinyin==0\.55\.0$/m, 'pypinyin is locked to the verified version');
  const dockerfile = fs.readFileSync(path.join(root, 'deploy', 'docker', 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /import\s+PIL,\s*numpy,\s*pypinyin,\s*onnxruntime,\s*cv2,\s*librosa/);
  assert.ok(fs.existsSync(path.join(root, 'licenses', 'pypinyin-MIT.txt')), 'pypinyin license text is bundled');
});
