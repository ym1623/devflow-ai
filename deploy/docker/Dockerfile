# syntax=docker/dockerfile:1
# Single-stage: the app runs TypeScript directly on Node 24, there is no build output.
FROM node:24-bookworm-slim

# ffmpeg for compositing, python3 + Pillow for the illustration engines,
# edge-tts (PyPI) for narration, espeak-ng for the offline TTS fallback, and
# CJK fonts so burned-in subtitles/illustrations render correctly.
# License/compliance files are bundled under /app and checked at build time.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
     ffmpeg \
     python3 \
     python3-pil \
     python3-pip \
     fontconfig \
     fonts-noto-cjk \
     fonts-arphic-ukai \
     espeak-ng \
  && pip3 install --no-cache-dir --break-system-packages edge-tts \
  && (espeak-ng -v cmn -w /tmp/espeak-check.wav "你好" 2>/dev/null || espeak-ng -v zh -w /tmp/espeak-check.wav "你好") \
  && test -s /tmp/espeak-check.wav \
  && rm -f /tmp/espeak-check.wav \
  && fc-cache -f \
  && rm -rf /var/lib/apt/lists/*

# Locked offline CPU lip-sync dependencies (T-45) + build-time import check and
# Numba cache warmup so the first task does not pay the JIT/compile cost.
# Weights are NOT baked into the image: they live under data/models (mounted volume).
COPY deploy/docker/requirements-lipsync.txt /tmp/requirements-lipsync.txt
RUN python3 -m pip install --no-cache-dir --break-system-packages -r /tmp/requirements-lipsync.txt \
  && python3 -c "import PIL, numpy, pypinyin, onnxruntime, cv2, librosa; print('lipsync-deps-ok', onnxruntime.__version__, onnxruntime.get_available_providers())" \
  && rm -f /tmp/requirements-lipsync.txt
COPY scripts/warmup-lipsync.py /app/scripts/warmup-lipsync.py
ENV NUMBA_CACHE_DIR=/root/.cache/numba
RUN python3 /app/scripts/warmup-lipsync.py

WORKDIR /app

# no dependencies to install: copy the source only
COPY package.json ./
COPY backend ./backend
COPY frontend ./frontend
COPY database ./database
COPY scripts ./scripts
COPY docs ./docs
COPY LICENSE THIRD_PARTY_NOTICES.md README.md AGENTS.md ./
COPY licenses ./licenses

# Bundle license/compliance texts with the image and fail the build if any
# required notice is missing (P2-4). Debian package copyrights are copied from
# the distro packages installed above; common GPL/LGPL texts come from Debian.
RUN set -eux; \
    mkdir -p /app/licenses/debian; \
    for pkg in ffmpeg python3 python3-pil espeak-ng fonts-noto-cjk fonts-arphic-ukai fontconfig; do \
      cp "/usr/share/doc/${pkg}/copyright" "/app/licenses/debian/${pkg}-copyright.txt"; \
    done; \
    cp /usr/share/common-licenses/GPL-2 /app/licenses/debian/GPL-2.0.txt; \
    cp /usr/share/common-licenses/GPL-3 /app/licenses/debian/GPL-3.0.txt; \
    cp /usr/share/common-licenses/LGPL-3 /app/licenses/debian/LGPL-3.0.txt; \
    test -s /app/LICENSE; \
    test -s /app/THIRD_PARTY_NOTICES.md; \
    test -s /app/licenses/Node-MIT.txt; \
    test -s /app/licenses/Python-PSF-2.0.txt; \
    test -s /app/licenses/Pillow-MIT-CMU.txt; \
    test -s /app/licenses/edge-tts-LICENSE.txt; \
    test -s /app/licenses/numpy-BSD-3-Clause.txt; \
    test -s /app/licenses/onnxruntime-MIT.txt; \
    test -s /app/licenses/opencv-Apache-2.0.txt; \
    test -s /app/licenses/librosa-ISC.txt; \
    test -s /app/licenses/scipy-BSD-3-Clause.txt; \
    test -s /app/licenses/soxr-LGPL-2.1-or-later.txt; \
    test -s /app/licenses/pypinyin-MIT.txt; \
    test -s /app/licenses/GPL-2.0.txt; \
    test -s /app/licenses/GPL-3.0.txt; \
    test -s /app/licenses/LGPL-3.0.txt; \
    test -s /app/licenses/Noto-OFL-1.1.txt; \
    test -s /app/licenses/debian/ffmpeg-copyright.txt; \
    test -s /app/licenses/debian/python3-copyright.txt; \
    test -s /app/licenses/debian/python3-pil-copyright.txt; \
    test -s /app/licenses/debian/espeak-ng-copyright.txt; \
    test -s /app/licenses/debian/fonts-noto-cjk-copyright.txt; \
    test -s /app/licenses/debian/fonts-arphic-ukai-copyright.txt; \
    test -s /app/licenses/debian/fontconfig-copyright.txt; \
    test -s /app/licenses/debian/GPL-2.0.txt; \
    test -s /app/licenses/debian/GPL-3.0.txt; \
    test -s /app/licenses/debian/LGPL-3.0.txt

# the container uses the distro toolchain instead of a bundled .tools/ directory
ENV NODE_ENV=production \
    VOICESTAGE_DATA=/app/data \
    VOICESTAGE_PYTHON=/usr/bin/python3 \
    PORT=8787 \
    HOST=0.0.0.0

VOLUME ["/app/data"]
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "backend/src/server.ts"]
