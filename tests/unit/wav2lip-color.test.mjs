/**
 * Wav2Lip contract + chroma regression.
 *
 * Upstream input contract: 6-channel BGR in [0,1] with channels 0..2 = masked
 * face (lower half zeroed), channels 3..5 = full face; mel fmin=55Hz. Real A/B
 * (incl. upstream baseline frames) shows the deployed ONNX weights produce a
 * purple/yellow-green chroma bias in generated mouth/chin when the mouth opens;
 * run_wav2lip keeps predicted Y (motion) and transfers Cr/Cb from the source
 * aligned face, returning BGR frames. This test pins input layout, mel fmin and
 * chroma transfer with synthetic known-color pixels.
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

test('run_wav2lip uses masked-first BGR input, fmin=55 and transfers source chroma to generated face', { skip, timeout: 60_000 }, () => {
  const script = [
    'import sys',
    'sys.path.insert(0, sys.argv[1])',
    'import numpy as np',
    'import cv2',
    'import wav2lip_core as core',
    'assert core.MEL_CONFIG["fmin"] == 55.0, core.MEL_CONFIG["fmin"]',
    'class Inp:',
    '    def __init__(self, name, shape): self.name = name; self.shape = shape',
    'class Stub:',
    '    def get_inputs(self): return [Inp("mel_spectrogram", [1,1,80,16]), Inp("video_frames", [1,6,96,96])]',
    '    def run(self, _names, feeds):',
    '        video = feeds["video_frames"]',
    '        masked = video[0, 0:3]',
    '        full = video[0, 3:6]',
    '        assert np.allclose(masked[:, :48, :][0], 50 / 255, atol=1e-4), ("masked top half B=10", float(masked[:, :48, :][0].mean()))',
    '        assert np.allclose(masked[:, :48, :][2], 150 / 255, atol=1e-4), float(masked[:, :48, :][2].mean())',
    '        assert float(np.abs(masked[:, 48:, :]).max()) < 1e-6, "masked lower half zero"',
    '        assert np.allclose(full[:, :, :][0], 50 / 255, atol=1e-4), ("full face BGR B=10", float(full[:, :, :][0].mean()))',
    '        out = np.zeros((1, 3, 96, 96), dtype=np.float32)',
    '        out[0, 0] = 200 / 255  # BGR purple prediction: B=200,G=30,R=200',
    '        out[0, 1] = 30 / 255',
    '        out[0, 2] = 200 / 255',
    '        return [out]',
    'sub_face = np.zeros((96, 96, 3), dtype=np.uint8)',
    'sub_face[:, :, 0] = 50   # BGR B=50',
    'sub_face[:, :, 1] = 100',
    'sub_face[:, :, 2] = 150  # BGR R=150 (warm skin)',
    'mels = np.zeros((1, 80, 16), dtype=np.float32)',
    'frames = core.run_wav2lip(Stub(), sub_face, mels)',
    'assert len(frames) == 1',
    'frame = frames[0]',
    'assert frame.shape == (96, 96, 3), frame.shape',
    'pred = np.zeros((96, 96, 3), dtype=np.uint8); pred[:, :, 0] = 200; pred[:, :, 1] = 30; pred[:, :, 2] = 200',
    'expected = core.match_source_chroma(pred, sub_face)',
    'assert tuple(int(v) for v in frame[48, 48]) == tuple(int(v) for v in expected[48, 48]), (frame[48, 48].tolist(), expected[48, 48].tolist())',
    'b, g, r = [int(v) for v in frame[48, 48]]',
    'assert r > b and r > g, ("chroma should follow warm source (R>B,G)", b, g, r)',
    'print("OK")',
  ].join('\n');
  const result = spawnSync(python, ['-c', script, enginesDir], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /OK/);
});
