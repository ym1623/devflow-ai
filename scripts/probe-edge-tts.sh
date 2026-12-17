#!/usr/bin/env bash
# Diagnostic (temporary): probe edge-tts inside the running app container and
# print the FULL error, to see why /api/tts returns 500. Always exits 0 so the
# deploy job records the output instead of failing.
set -u
APP_SLUG="${APP_SLUG:-devflow-ai}"
echo "=== host $(date -Is) ==="
docker ps --format '{{.Names}}\t{{.Status}}' | grep -F "${APP_SLUG}" || true

echo "=== exact CLI invocation used by backend/src/tts.ts ==="
docker exec -i "${APP_SLUG}-app" /usr/bin/python3 -m edge_tts \
  --voice zh-CN-XiaoxiaoNeural \
  --text "你好，这是配音测试。" \
  --write-media /tmp/probe-cli.mp3 \
  --rate=+0% --volume=+0% 2>&1
echo "cli exit=$?"
docker exec -i "${APP_SLUG}-app" sh -c 'ls -la /tmp/probe-cli.mp3 2>&1 || true'

echo "=== python API (known good) ==="
docker exec -i "${APP_SLUG}-app" python3 - <<'PY' 2>&1 || true
import asyncio, traceback
import edge_tts
print("edge_tts", getattr(edge_tts, "__version__", "unknown"))
async def main():
    try:
        c = edge_tts.Communicate("你好，这是配音测试。", "zh-CN-XiaoxiaoNeural")
        total = 0
        async for ch in c.stream():
            if ch.get("type") == "audio":
                total += len(ch.get("data", b""))
        print("synth OK audio bytes:", total)
    except Exception:
        traceback.print_exc()
asyncio.run(main())
PY
echo "=== done ==="
exit 0
