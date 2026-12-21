/**
 * Wav2Lip input/output contract regression.
 *
 * Real 2s A/B evidence (docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/ab2)
 * shows the deployed wav2lip.onnx weights expect BGR (not RGB) input/output:
 *   - 6-channel BGR input in [0,1]: channels 0..2 = full face, 3..5 = masked face
 *     (lower half zeroed); and
 *   - BGR output in [0,1] (no RGB swap).
 * The previous implementation concatenated [masked, face], so the model saw the
 * masked half as identity/full and vice-versa; the generated lower face/chin
 * then had purple/yellow-green color artifacts. Real A/B also rejected RGB
 * channel swapping (neon artifacts), so the fix is only the two-half order.
 * This test pins the BGR order with synthetic known-color pixels so a future
 * channel/order regression fails.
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

test('run_wav2lip feeds [full face, masked] in BGR order and returns BGR model output', { skip, timeout: 60_000 }, () => {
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
    '        full = video[0, 0:3]',
    '        masked = video[0, 3:6]',
    '        assert np.allclose(full[:, 48:, :][0], 10 / 255, atol=1e-4), ("channels 0..2 must be BGR full face (B=10 in lower half)", float(full[:, 48:, :][0].mean()))',
    '        assert np.allclose(full[:, 48:, :][1], 20 / 255, atol=1e-4), float(full[:, 48:, :][1].mean())',
    '        assert np.allclose(full[:, 48:, :][2], 30 / 255, atol=1e-4), ("BGR R=30 must stay in channel 2", float(full[:, 48:, :][2].mean()))',
    '        assert float(np.abs(masked[:, 48:, :]).max()) < 1e-6, "channels 3..5 masked lower half must be zero"',
    '        out = np.zeros((1, 3, 96, 96), dtype=np.float32)',
    '        out[0, 0] = 50 / 255   # model output BGR: B=50',
    '        out[0, 1] = 100 / 255  # G=100',
    '        out[0, 2] = 200 / 255  # R=200',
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
    'assert pixel == (50, 100, 200), ("output frame must stay BGR (B=50,G=100,R=200)", pixel)',
    'print("OK")',
  ].join('\n');
  const result = spawnSync(python, ['-c', script, enginesDir], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /OK/);
});
