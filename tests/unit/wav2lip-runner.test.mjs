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

test('runner dimension helpers keep H.264 sizes even and progress lines follow the contract', { skip }, () => {
  const dir = makeTmp('wav2lip-runner-helpers-');
  const script = path.join(dir, 'check_helpers.py');
  fs.writeFileSync(script, [
    'import sys',
    `sys.path.insert(0, ${JSON.stringify(enginesDir)})`,
    'import wav2lip_onnx_runner as runner',
    'assert runner.target_dimensions(1025, 1280, 1280) == (1024, 1280), runner.target_dimensions(1025, 1280, 1280)',
    'assert runner.target_dimensions(1280, 1025, 1280) == (1280, 1024)',
    'assert runner.target_dimensions(1921, 1081, 1280) == (1280, 720), runner.target_dimensions(1921, 1081, 1280)',
    'assert runner.target_dimensions(100, 101, 1280) == (100, 100)',
    'assert runner.target_dimensions(1920, 1080, 1280) == (1280, 720)',
    'assert runner.format_progress("口型推理", 2, 5) == "progress 口型推理 2/5"',
    'assert runner.format_progress("人脸预检") == "progress 人脸预检"',
    'assert runner.format_progress("口型推理", 0, 0) == "progress 口型推理 0/0"',
    'print("runner-helpers-ok")',
  ].join('\n'));
  const result = spawnSync(python, [script], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /runner-helpers-ok/);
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
    '# precheck rejection matrix (no-face / multi-face / low-score / tilted / too-small)',
    'face_img = np.full((480, 640, 3), 200, dtype=np.uint8)',
    'det = np.array([[200, 120, 440, 400, 0.9]], dtype=np.float32)',
    'kps1 = np.array([[[250, 220], [390, 220], [320, 280], [270, 330], [370, 330]]], dtype=np.float32)',
    'assert core.precheck_face(face_img, np.zeros((0, 5), dtype=np.float32), np.zeros((0, 5, 2), dtype=np.float32))["reason"] == "no_face"',
    'multi_det = np.concatenate([det, det], axis=0)',
    'multi_kps = np.concatenate([kps1, kps1], axis=0)',
    'assert core.precheck_face(face_img, multi_det, multi_kps)["reason"] == "multiple_faces"',
    'low_det = det.copy(); low_det[0, 4] = 0.3',
    'assert core.precheck_face(face_img, low_det, kps1)["reason"] == "low_face_score"',
    'rot_kps = kps1.copy(); rot_kps[0, 1] = [340, 130]',
    'assert core.precheck_face(face_img, det, rot_kps)["reason"] == "tilted_or_side_face"',
    'small_det = np.array([[300, 220, 340, 260, 0.9]], dtype=np.float32)',
    'small_kps = np.array([[[300, 230], [320, 230], [310, 245], [302, 250], [318, 250]]], dtype=np.float32)',
    'assert core.precheck_face(face_img, small_det, small_kps)["reason"] == "face_too_small"',
    '# run_wav2lip progress callback reports current/total frames',
    'class _FakeInput:',
    '    def __init__(self, name, shape):',
    '        self.name = name',
    '        self.shape = shape',
    'class _FakeSession:',
    '    def get_inputs(self):',
    '        return [_FakeInput("video_frames", [1, 6, 96, 96]), _FakeInput("mel_spectrogram", [1, 1, 80, 16])]',
    '    def run(self, output_names, feed):',
    '        batch = feed["video_frames"].shape[0]',
    '        return [np.zeros((batch, 3, 96, 96), dtype=np.float32)]',
    'progress = []',
    'sub = np.zeros((96, 96, 3), dtype=np.float32)',
    'mels = np.zeros((3, 80, 16, 1), dtype=np.float32)',
    'frames = core.run_wav2lip(_FakeSession(), sub, mels, on_progress=lambda i, n: progress.append((i, n)))',
    'assert len(frames) == 3 and all(f.shape == (96, 96, 3) for f in frames)',
    'assert progress == [(1, 3), (2, 3), (3, 3)], progress',
    'print("core-ok")',
  ].join('\n'));
  const result = spawnSync(corePython, [script], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /core-ok/);
});
