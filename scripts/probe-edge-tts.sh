#!/usr/bin/env bash
# Diagnostic (temporary): probe edge-tts inside the running app container and
# print the FULL error, to see why /api/tts returns 500. Always exits 0 so the
# deploy job records the output instead of failing.
set -u
APP_SLUG="${APP_SLUG:-devflow-ai}"
echo "=== host $(date -Is) ==="
docker ps --format '{{.Names}}\t{{.Status}}' | grep -F "${APP_SLUG}" || true
echo "=== python + edge_tts ==="
docker exec -i "${APP_SLUG}-app" python3 - <<'PY' 2>&1 || true
import sys, platform
print("python", sys.version.split()[0], platform.platform())
try:
    import edge_tts
    print("edge_tts", getattr(edge_tts, "__version__", "unknown"), getattr(edge_tts, "__file__", "?"))
except Exception as e:
    print("import failed:", repr(e))

import socket
try:
    infos = socket.getaddrinfo("speech.platform.bing.com", 443, type=socket.SOCK_STREAM)
    print("dns speech.platform.bing.com ->", sorted({i[4][0] for i in infos})[:4])
except Exception as e:
    print("dns failed:", repr(e))

import asyncio, traceback
async def main():
    try:
        c = edge_tts.Communicate("你好，这是配音测试。", "zh-CN-XiaoxiaoNeural")
        total = 0
        async for ch in c.stream():
            if ch.get("type") == "audio":
                total += len(ch.get("data", b""))
        print("synth OK audio bytes:", total)
    except Exception:
        print("synth FAILED:")
        traceback.print_exc()
try:
    asyncio.run(main())
except Exception:
    traceback.print_exc()
PY
echo "=== done ==="
exit 0
