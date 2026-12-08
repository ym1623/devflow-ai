#!/usr/bin/env bash
# Build (and optionally push) a release image.
#
#   ./deploy/scripts/release.sh              # build devflow-ai:<version>
#   REGISTRY=ghcr.io/acme ./deploy/scripts/release.sh --push
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./package.json').version")"
IMAGE="${REGISTRY:+$REGISTRY/}devflow-ai"
TAG="${TAG:-$VERSION}"

echo "==> verifying before build"
node scripts/check.mjs
node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"

echo "==> building $IMAGE:$TAG"
docker build -f deploy/docker/Dockerfile -t "$IMAGE:$TAG" -t "$IMAGE:latest" .

if [[ "${1:-}" == "--push" ]]; then
  if [[ -z "${REGISTRY:-}" ]]; then
    echo "REGISTRY must be set to push" >&2
    exit 1
  fi
  docker push "$IMAGE:$TAG"
  docker push "$IMAGE:latest"
  echo "==> pushed $IMAGE:$TAG"
fi

echo "==> done: $IMAGE:$TAG"
