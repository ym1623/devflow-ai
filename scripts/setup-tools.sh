#!/usr/bin/env bash
# Link the local toolchain (ffmpeg, Python venv, Wav2Lip checkpoints) into .tools/.
# Everything here is gitignored; the repository only stores source code.
#
#   ./scripts/setup-tools.sh [source-dir]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

FROM="${1:-${VOICESTAGE_LEGACY_TOOLS:-}}"
if [[ -z "$FROM" ]]; then
  sibling="$(cd "$ROOT/.." && pwd)/dsharness/tools"
  [[ -d "$sibling" ]] && FROM="$sibling"
fi

mkdir -p .tools

if [[ -z "$FROM" || ! -d "$FROM" ]]; then
  cat >&2 <<'MSG'
No source toolchain found.
Provide one: ./scripts/setup-tools.sh /path/to/tools
or install manually:
  .tools/ffmpeg/bin/ffmpeg.exe
  .tools/pyenv/Scripts/python.exe   (with Pillow installed)
MSG
  exit 1
fi

echo "source toolchain: $FROM"

for name in ffmpeg pyenv wav2lip; do
  if [[ ! -d "$FROM/$name" ]]; then
    echo "  - $name: not in source, skipped"
    continue
  fi
  if [[ -e ".tools/$name" ]]; then
    echo "  - $name: already linked"
    continue
  fi
  ln -s "$FROM/$name" ".tools/$name" 2>/dev/null || cp -r "$FROM/$name" ".tools/$name"
  echo "  - $name: linked"
done

[[ -x .tools/ffmpeg/bin/ffmpeg.exe || -x .tools/ffmpeg/bin/ffmpeg ]] && \
  .tools/ffmpeg/bin/ffmpeg$( [[ -f .tools/ffmpeg/bin/ffmpeg.exe ]] && echo .exe ) -version | head -1

echo "toolchain ready"
