/**
 * Lip-sync quality upgrade (2026-12-25): mouth-focused composite with source
 * detail transfer, sharpening and quiet-frame temporal stabilization.
 *
 * These tests pin the behaviour with synthetic arrays (no ONNX weights needed)
 * and run the real Python core when cv2/numpy are available:
 *  - source luminance detail is restored on blurred static regions while an
 *    open mouth (large Y delta) keeps the model's dark mouth;
 *  - enhanced paste-back only replaces the mouth ellipse (legacy replaced the
 *    whole lower face, blurring cheeks/beard/glasses);
 *  - quiet-frame shimmer is reduced while strong mouth motion is preserved;
 *  - `enhance=False` reproduces the legacy blend bit-for-bit;
 *  - the runner exposes the `--enhance` switch.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const enginesDir = path.join(root, 'backend', 'engines');
const runner = path.join(enginesDir, 'wav2lip_onnx_runner.py');
const tmpRoots = [];

const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
};

after(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const findPython = () => {
  const candidates = [
    process.env.VOICESTAGE_PYTHON,
    path.join(root, '.tools', 'wav2lip', 'env', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'wav2lip', 'env', 'bin', 'python'),
    path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'pyenv', 'bin', 'python'),
    'python3',
    'python',
  ].filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import cv2, numpy; print("ok")'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};

const python = findPython();
const skip = python ? false : 'requires Python with cv2 and numpy';

const runCoreCheck = (script, timeout = 120_000) => {
  const dir = makeTmp('wav2lip-enhance-');
  const file = path.join(dir, 'check.py');
  fs.writeFileSync(file, script);
  const result = spawnSync(python, [file], { cwd: root, encoding: 'utf8', timeout, windowsHide: true });
  return { result, dir };
};

test('enhance_prediction restores detail + sharpness, keeps chroma and open-mouth motion', { skip, timeout: 90_000 }, () => {
  const script = [
    'import sys, numpy as np, cv2',
    `sys.path.insert(0, ${JSON.stringify(enginesDir)})`,
    'import wav2lip_core as core',
    'rng = np.random.default_rng(11)',
    'src = np.zeros((96, 96, 3), dtype=np.float32)',
    'src[:, :, 0] = 60; src[:, :, 1] = 110; src[:, :, 2] = 160',
    'src = np.clip(src + rng.normal(0, 10, (96, 96, 1)).repeat(3, axis=2), 0, 255).astype(np.uint8)',
    'pred = cv2.GaussianBlur(src, (0, 0), 1.8)',
    'pred[55:80, 30:65] = (24, 24, 34)  # dark open mouth, far from source skin',
    'out = core.enhance_prediction(pred, src)',
    'assert out.shape == (96, 96, 3) and out.dtype == np.uint8',
    'def lap_var(img, box):',
    '    x1, y1, x2, y2 = box',
    '    g = cv2.cvtColor(img[y1:y2, x1:x2], cv2.COLOR_BGR2GRAY).astype(np.float32)',
    '    return float(cv2.Laplacian(g, cv2.CV_32F, ksize=3).var())',
    'skin_box = (5, 5, 90, 45)',
    'assert lap_var(out, skin_box) > lap_var(pred, skin_box) * 2.0, (lap_var(out, skin_box), lap_var(pred, skin_box))',
    'out_y = cv2.cvtColor(out, cv2.COLOR_BGR2GRAY)[60:75, 35:60].mean()',
    'src_y = cv2.cvtColor(src, cv2.COLOR_BGR2GRAY)[60:75, 35:60].mean()',
    'assert out_y < src_y - 35, (out_y, src_y)  # model mouth motion kept, not source closed lips',
    'out_ycc = cv2.cvtColor(out, cv2.COLOR_BGR2YCrCb).astype(np.float32)',
    'src_ycc = cv2.cvtColor(src, cv2.COLOR_BGR2YCrCb).astype(np.float32)',
    'assert float(np.abs(out_ycc[:, :, 1:] - src_ycc[:, :, 1:]).mean()) < 2.0',
    'rgb = out[5:45, 5:90][:, :, ::-1].astype(np.float32).mean(axis=(0, 1))',
    'assert rgb[0] > rgb[1] > rgb[2], rgb',
    'print("enhance-ok")',
  ].join('\n');
  const { result } = runCoreCheck(script);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /enhance-ok/);
});

test('enhanced blend replaces only the mouth ellipse while legacy still replaces the lower face', { skip, timeout: 120_000 }, () => {
  const script = [
    'import sys, numpy as np, cv2',
    `sys.path.insert(0, ${JSON.stringify(enginesDir)})`,
    'import wav2lip_core as core',
    'rng = np.random.default_rng(5)',
    'base = rng.integers(70, 190, size=(256, 256, 3), dtype=np.uint8)',
    'aligned = base.copy()',
    'matrix = np.array([[1, 0, 0], [0, 1, 0]], dtype=np.float32)',
    'pred = aligned[61:237, 62:194].copy()',
    'pred = cv2.resize(pred, (96, 96))',
    'pred[:, :] = (10, 220, 10)  # strong synthetic change over the whole pasted face',
    'mask = core.build_mouth_mask(0, 4)',
    'assert mask.shape == (256, 256) and float(mask.max()) >= 0.99 and float(mask.min()) == 0.0',
    'assert float(mask[188, 128]) > 0.99 and float(mask[40, 40]) == 0.0',
    'legacy = list(core.blend_frames(base, aligned, [pred], matrix, 0, 4, enhance=False))[0]',
    'enh = list(core.blend_frames(base, aligned, [pred], matrix, 0, 4, enhance=True))[0]',
    'legacy_direct = core.blend_frame(base, aligned, pred, matrix, *core.build_blend_masks(4), face_mode=0, pads=4)',
    'assert np.array_equal(legacy, legacy_direct), "enhance=False must match legacy blend exactly"',
    '# cheek area inside the old lower-face paste but away from the mouth ellipse',
    'cheek = (80, 160)  # x, y: inside legacy full-face mask, outside mouth ellipse',
    'def pixel_diff(img):',
    '    return float(np.abs(img[cheek[1], cheek[0]].astype(np.float32) - base[cheek[1], cheek[0]].astype(np.float32)).mean())',
    'assert pixel_diff(enh) < pixel_diff(legacy) * 0.2, (pixel_diff(enh), pixel_diff(legacy))',
    'assert pixel_diff(legacy) > 10, pixel_diff(legacy)',
    'mouth = (128, 188)',
    'assert not np.array_equal(enh[mouth[1], mouth[0]], base[mouth[1], mouth[0]]), "mouth must still be animated"',
    'print("mask-ok")',
  ].join('\n');
  const { result } = runCoreCheck(script);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /mask-ok/);
});

test('near-static mouth shimmer is reduced while strong speech motion is preserved', { skip, timeout: 120_000 }, () => {
  const script = [
    'import sys, numpy as np, cv2',
    `sys.path.insert(0, ${JSON.stringify(enginesDir)})`,
    'import wav2lip_core as core',
    'base = np.full((256, 256, 3), 150, dtype=np.uint8)',
    'aligned = base.copy()',
    'matrix = np.array([[1, 0, 0], [0, 1, 0]], dtype=np.float32)',
    'rng = np.random.default_rng(9)',
    'source = aligned[61:237, 62:194].copy()',
    'source = cv2.resize(source, (96, 96))',
    'preds = []',
    'for i in range(5):',
    '    noisy = source.astype(np.float32) + rng.normal(0, 1.2, (96, 96, 1)).repeat(3, axis=2)',
    '    noisy[55:80, 30:65] = (90, 90, 100)  # closed/slightly-open mouth; low temporal delta',
    '    preds.append(np.clip(noisy, 0, 255).astype(np.uint8))',
    'open_mouth = preds[-1].copy(); open_mouth[55:80, 30:65] = (15, 15, 25)',
    'preds.append(open_mouth)',
    'legacy = list(core.blend_frames(base, aligned, preds, matrix, 0, 4, enhance=False))',
    'enh = list(core.blend_frames(base, aligned, preds, matrix, 0, 4, enhance=True))',
    'def roi_diff(a, b):',
    '    x1, y1, x2, y2 = 70, 140, 186, 235',
    '    return float(np.abs(a[y1:y2, x1:x2].astype(np.float32) - b[y1:y2, x1:x2].astype(np.float32)).mean())',
    'legacy_static = np.mean([roi_diff(legacy[i], legacy[i-1]) for i in range(1, 5)])',
    'enh_static = np.mean([roi_diff(enh[i], enh[i-1]) for i in range(1, 5)])',
    '# isolate temporal smoothing: same enhanced path with temporal strength 0',
    'core.ENHANCE_CONFIG["temporal_strength"] = 0.0',
    'enh_nt = list(core.blend_frames(base, aligned, preds, matrix, 0, 4, enhance=True))',
    'nt_static = np.mean([roi_diff(enh_nt[i], enh_nt[i-1]) for i in range(1, 5)])',
    'assert enh_static < nt_static * 0.9, (round(enh_static, 3), round(nt_static, 3))',
    'motion_legacy = roi_diff(legacy[5], legacy[4])',
    'motion_enh = roi_diff(enh[5], enh[4])',
    'motion_nt = roi_diff(enh_nt[5], enh_nt[4])',
    'assert motion_enh > motion_legacy * 0.6, (round(motion_enh, 3), round(motion_legacy, 3))',
    'assert motion_enh > motion_nt * 0.95, (round(motion_enh, 3), round(motion_nt, 3))',
    'print("temporal-ok", round(enh_static, 3), round(nt_static, 3), round(motion_enh, 3), round(motion_nt, 3))',
  ].join('\n');
  const { result } = runCoreCheck(script);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /temporal-ok/);
});

test('runner CLI documents the --enhance A/B switch', { skip }, () => {
  const result = spawnSync(python, [runner, '--help'], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--enhance/);
  assert.match(result.stdout, /--face-mode/);
});
