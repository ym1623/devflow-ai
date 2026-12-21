#!/usr/bin/env python3
"""Build-time warmup for the librosa/numba code paths used by the lip-sync runner.

Runs inside the Docker image build so Numba cache files (.nbc/.nbi) land in
NUMBA_CACHE_DIR instead of being compiled on the first real task (~70s).
"""
from __future__ import annotations

import json
import os
import sys


def main() -> int:
    cache_dir = os.environ.get("NUMBA_CACHE_DIR", "")
    try:
        if cache_dir:
            os.makedirs(cache_dir, exist_ok=True)
        import numpy as np
        import librosa

        sr = 16000
        wav = np.zeros(int(sr * 0.5), dtype=np.float32)
        stft = librosa.stft(wav, n_fft=800, hop_length=200, win_length=800)
        basis = librosa.filters.mel(sr=sr, n_fft=800, n_mels=80, fmin=0, fmax=7600)
        mel = np.dot(basis, np.abs(stft))
        spec = librosa.feature.melspectrogram(
            y=wav,
            sr=sr,
            n_fft=800,
            hop_length=200,
            win_length=800,
            n_mels=80,
            fmin=0,
            fmax=7600,
        )
        assert mel.shape[0] == 80 and spec.shape[0] == 80
        assert np.isfinite(mel).all()
        print(json.dumps({"ok": True, "librosa": getattr(librosa, "__version__", ""), "cache": cache_dir}))
        return 0
    except Exception as exc:  # noqa: BLE001 - build-time diagnostic JSON
        print(json.dumps({"ok": False, "error": f"{type(exc).__name__}: {exc}", "cache": cache_dir}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
