# syntax=docker/dockerfile:1
# Single-stage: the app runs TypeScript directly on Node 24, there is no build output.
FROM node:24-bookworm-slim

# ffmpeg for compositing, python3 + Pillow for the illustration engines,
# edge-tts (PyPI) for narration, and a CJK font so burned-in subtitles
# render correctly.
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

WORKDIR /app

# no dependencies to install: copy the source only
COPY package.json ./
COPY backend ./backend
COPY frontend ./frontend
COPY database ./database
COPY scripts ./scripts
COPY docs ./docs
COPY README.md AGENTS.md ./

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
