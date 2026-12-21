/**
 * Wav2Lip color channel contract regression: the ONNX model used by the
 * deployed weights expects RGB input and returns RGB output (verified by real
 * 2s A/B inference, see docs/reports/evidence/2026-12-21-wav2lip-color-hotfix).
 * OpenCV alignment/alignment/paste-back are BGR, so run_wav2lip must convert
 * BGR -> RGB before inference and RGB -> BGR before returning.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const enginesDir = path.join(root, 'backend', 'engines');

const candidates = [
  process.env.VOICESTAGE_PYTHON,
  path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
  path.join(root, '.tools', 'pyenv', 'bin', 'python'),
  path.join(root, '.tools', 'wav2lip', 'env', 'Scripts', 'python.exe'),
  path.join(root, '.tools', 'wav2lip', 'env', 'bin', 'python'),
  'python3',
  'python',
].filter(Boolean);

const findPython = () => {
  for (const candidate of [...new Set(candidates)]) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import cv2, numpy; print("ok")'], { cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};
const python = findPython();
const skip = python ? false : 'requires Python with cv2 and numpy';

test('run_wav2lip converts BGR input to RGB for the model and RGB output back to BGR', { skip, timeout: 60_000 }, () => {
  const script = [
    'import sys',
    'sys.path.insert(0, sys.argv[1])',
    'import numpy as np',
    'import wav2lip_core as core',
    'class Inp:',
    '    def __init__(self, name, shape): self.name = name; self.shape = shape',
    'class Stub:',
    '    def get_inputs(self): return [Inp("mel_spectrogram", [1,1,80,16]), Inp("video_frames", [1,6,96,96])]',
    '    def run(self, _names, feeds):',
    '        video = feeds["video_frames"]',
    '        face = video[0, 3:6]  # full face half should be RGB after conversion',
    '        lower = face[:, 48:, :]',
    '        assert np.allclose(lower[0], 30 / 255, atol=1e-4), ("model input R channel should be 30 (source RGB R)", float(lower[0].mean()))',
    '        assert np.allclose(lower[1], 20 / 255, atol=1e-4), float(lower[1].mean())',
    '        assert np.allclose(lower[2], 10 / 255, atol=1e-4), ("model input B channel should be 10", float(lower[2].mean()))',
    '        masked = video[0, 0:3, 48:, :]',
    '        assert float(np.abs(masked).max()) < 1e-6, "masked lower half should be zero"',
    '        out = np.zeros((1, 3, 96, 96), dtype=np.float32)',
    '        out[0, 0] = 200 / 255  # model output RGB: R=200',
    '        out[0, 1] = 100 / 255',
    '        out[0, 2] = 50 / 255   # B=50',
    '        return [out]',
    'sub_face = np.zeros((96, 96, 3), dtype=np.uint8)',
    'sub_face[:, :, 0] = 10  # BGR B=10',
    'sub_face[:, :, 1] = 20',
    'sub_face[:, :, 2] = 30  # BGR R=30',
    'mels = np.zeros((1, 80, 16), dtype=np.float32)',
    'frames = core.run_wav2lip(Stub(), sub_face, mels)',
    'assert len(frames) == 1',
    'frame = frames[0]',
    'assert frame.shape == (96, 96, 3), frame.shape',
    'pixel = tuple(int(v) for v in frame[48, 48])',
    'assert pixel == (50, 100, 200), ("output frame must be BGR (B=50,G=100,R=200)", pixel)',
    'print("OK")',
  ].join('\n');
  const result = spawnSync(python, ['-c', script, enginesDir], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /OK/);
});
