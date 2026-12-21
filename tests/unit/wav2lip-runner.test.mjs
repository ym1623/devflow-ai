/**
 * T-45 runner CLI contract: --help works without optional Python packages,
 * missing model files exit 3 with a readable JSON reason before any heavy
 * imports, --check-deps reports dependency readiness honestly, and the core
 * mel/alignment helpers match the documented shapes when available.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runner = path.join(root, 'backend', 'engines', 'wav2lip_onnx_runner.py');
const enginesDir = path.join(root, 'backend', 'engines');
const tmpRoots = [];

const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
};

after(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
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

const probePython = (candidate, imports = '') => {
  if (candidate.includes(path.sep) || candidate.includes('/')) {
    if (!fs.existsSync(candidate)) return false;
  }
  const code = imports ? `import ${imports}; print('ok')` : "print('ok')";
  const result = spawnSync(candidate, ['-c', code], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  return result.status === 0 && result.stdout.includes('ok');
};

const findPython = (imports = '') => {
  for (const candidate of pythonCandidates()) {
    if (probePython(candidate, imports)) return candidate;
  }
  return null;
};

const python = findPython();
const skip = python ? false : 'needs a Python 3 interpreter';

const runRunner = (args) => spawnSync(python, [runner, ...args], {
  cwd: root,
  encoding: 'utf8',
  timeout: 60000,
  windowsHide: true,
});

const lastJsonLine = (text) => {
  const lines = String(text || '').trim().split(/\r?\n/).filter(Boolean);
  assert.ok(lines.length > 0, 'expected output lines');
  return JSON.parse(lines[lines.length - 1]);
};

test('--help exits 0 and documents check/probe/full modes', { skip }, () => {
  const result = runRunner(['--help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--check-deps/);
  assert.match(result.stdout, /--probe/);
  assert.match(result.stdout, /--models-dir/);
  assert.match(result.stdout, /--max-side/);
});

test('--probe with empty models dir exits 3 with readable JSON reason', { skip }, () => {
  const dir = makeTmp('wav2lip-runner-empty-');
  const models = path.join(dir, 'models');
  fs.mkdirSync(models, { recursive: true });
  const image = path.join(dir, 'face.png');
  fs.writeFileSync(image, Buffer.from('not-a-real-image-but-models-checked-first'));
  const result = runRunner(['--probe', '--image', image, '--models-dir', models]);
  assert.equal(result.status, 3, `${result.stdout}\n${result.stderr}`);
  const payload = lastJsonLine(result.stdout);
  assert.equal(payload.ok, false);
  assert.match(String(payload.error || payload.errorCode || ''), /model/i);
  assert.match(`${result.stdout}\n${result.stderr}`, /REASON=model_missing|model_missing/);
});

test('full mode with missing models dir exits 3 without touching output', { skip }, () => {
  const dir = makeTmp('wav2lip-runner-full-missing-');
  const models = path.join(dir, 'models');
  fs.mkdirSync(models, { recursive: true });
  const image = path.join(dir, 'face.png');
  const audio = path.join(dir, 'voice.wav');
  const out = path.join(dir, 'out.mp4');
  const work = path.join(dir, 'work');
  fs.writeFileSync(image, Buffer.from('image'));
  fs.writeFileSync(audio, Buffer.from('audio'));
  const result = runRunner([
    '--image', image,
    '--audio', audio,
    '--out', out,
    '--work', work,
    '--models-dir', models,
    '--fps', '25',
    '--pads', '4',
    '--face-mode', '0',
    '--max-side', '1280',
  ]);
  assert.equal(result.status, 3, `${result.stdout}\n${result.stderr}`);
  const payload = lastJsonLine(result.stdout);
  assert.equal(payload.ok, false);
  assert.match(String(payload.error || payload.errorCode || ''), /model/i);
  assert.equal(fs.existsSync(out), false);
});

test('--check-deps reports availability or a clean missing-dependency error', { skip }, () => {
  const hasDeps = probePython(python, 'onnxruntime, numpy, cv2, librosa, PIL');
  const result = runRunner(['--check-deps']);
  const payload = lastJsonLine(result.stdout);
  if (hasDeps) {
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.equal(payload.ok, true);
    assert.ok(payload.versions?.onnxruntime, 'reports onnxruntime version');
    assert.ok(payload.versions?.librosa, 'reports librosa version');
  } else {
    assert.equal(result.status, 2, `${result.stdout}\n${result.stderr}`);
    assert.equal(payload.ok, false);
    assert.match(String(payload.error || ''), /ModuleNotFoundError|import/i);
  }
});

test('core mel chunks and face alignment have documented shapes', { skip: skip || (findPython('numpy, cv2, librosa') ? false : 'needs numpy/cv2/librosa') }, () => {
  const corePython = findPython('numpy, cv2, librosa');
  const dir = makeTmp('wav2lip-core-');
  const script = path.join(dir, 'check_core.py');
  fs.writeFileSync(script, [
    'import sys, numpy as np, cv2',
    `sys.path.insert(0, ${JSON.stringify(enginesDir)})`,
    'import wav2lip_core as core',
    'wav = np.zeros(16000, dtype=np.float32)',
    'chunks = core.compute_mel_chunks(wav, fps=25)',
    'assert chunks.shape == (22, 80, 16, 1), chunks.shape',
    'assert chunks.dtype == np.float32',
    'assert np.isfinite(chunks).all()',
    'assert float(chunks.min()) >= -4.0 and float(chunks.max()) <= 4.0',
    'img = np.zeros((480, 640, 3), dtype=np.uint8)',
    'kps = np.array([[250, 200], [390, 200], [320, 280], [270, 340], [370, 340]], dtype=np.float32)',
    'aligned, matrix = core.align_face(img, kps, size=256)',
    'assert aligned.shape == (256, 256, 3), aligned.shape',
    'assert matrix.shape == (2, 3), matrix.shape',
    'rng = np.random.default_rng(7)',
    'gray = np.full((400, 400), 128, dtype=np.uint8)',
    'strong = rng.integers(0, 256, size=(72, 72), dtype=np.uint8)',
    'gray[84:156, 64:136] = strong',
    'gray[84:156, 264:336] = strong',
    'gray[218:242, 138:162] = strong[:24, :24]',
    'gray[218:242, 238:262] = strong[:24, :24]',
    'weak = rng.integers(80, 120, size=(24, 24), dtype=np.uint8)',
    'gray_weak = gray.copy()',
    'gray_weak[218:242, 238:262] = weak',
    'occ_kps = np.array([[100, 120], [300, 120], [200, 175], [150, 230], [250, 230]], dtype=np.float32)',
    'tile = rng.integers(0, 255, size=(256, 128, 3), dtype=np.uint8)',
    'balanced_aligned = np.concatenate([tile, tile], axis=1)',
    'assert core._face_occlusion_suspected(gray, occ_kps, balanced_aligned) is False',
    'occluded_aligned = balanced_aligned.copy()',
    'occluded_aligned[:, 128:] = 128',
    'assert core._face_occlusion_suspected(gray, occ_kps, occluded_aligned) is True',
    'assert core._face_occlusion_suspected(gray_weak, occ_kps, balanced_aligned) is True',
    'print("core-ok")',
  ].join('\n'));
  const result = spawnSync(corePython, [script], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /core-ok/);
});
