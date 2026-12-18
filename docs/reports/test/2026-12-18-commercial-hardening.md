# 2026-12-18 · 商用硬化测试记录（T-32…T-36）

- 环境：Windows，Node v24.19，本地 `.tools`（ffmpeg + Python venv/Pillow + CJK 字体）
- 运行方式：`danger-full-access`（DSH 沙箱阻止 Node 子进程 spawn，需提权）；真实数据目录均在系统临时目录，结束后清理

## 1. 静态检查

```text
$ node scripts/check.mjs
✓ 55 modules parse
```

## 2. 单元 + 集成

```text
$ node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
ℹ tests 86
ℹ pass 86
ℹ fail 0
ℹ duration_ms 34297.1063
```

覆盖 T-32…T-36 新增测试：

| 文件 | 例数 | 内容 |
| --- | --- | --- |
| `tests/unit/observability.test.mjs` | 3 | 耗时分解格式、可选阶段、取整 |
| `tests/integration/recovery.test.mjs` | 5 | 启动恢复 `running/queued → interrupted`、项目释放、JSON 恢复日志、retry 执行流水线、真实渲染日志含耗时分解 |
| `tests/unit/motion-cache.test.mjs` | 6 | key 覆盖 8 参数、同参数缓存命中、缺帧重建、`.tmp-*` 原子写入、失败无残留、默认 36 帧 |
| `tests/unit/stick-engine.test.mjs` | 7 | TS/引擎/文档一致性、`--check`、20 场景渲染、确定性、`hide_character`、36 帧动画冒烟 |
| `tests/unit/media-title.test.mjs` | 7 | 3 画幅 × 2 分辨率标题 `\clip` 不进入 PiP 区、换行不超宽、不以标点开头 |
| `tests/unit/maintenance.test.mjs` | 3 | 过期 tmp/缓存暂存清理、TTL 环境变量、幂等 |
| `tests/unit/lifecycle.test.mjs` | 4 | 优雅停机顺序、幂等、超时收敛、错误不阻塞退出 |
| `tests/unit/disk-health.test.mjs` | 3 | 磁盘检查正常/阈值失败/目录缺失 |
| `tests/integration/backup.test.mjs` | 4 | 快照/manifest/恢复演练/`--keep`/缺库报错 |
| `tests/integration/api.test.mjs` | 8 | 新增 `/api/health` 与 `/api/bootstrap` 的 db/fonts/illustration/disk 断言 |

## 3. 真实 Python 引擎自检

```text
$ .tools/pyenv/Scripts/python.exe backend/engines/stick_illustration.py --check
{"ok": true, "engine": "stick_illustration", "scenes": 20, "motionFrames": 36,
 "font": {"ok": true, "path": "C:/Windows/Fonts/simkai.ttf"},
 "checks": {"scenes_complete": true, "scene_meta": true, "expressions": true,
            "poses": true, "font": true, "deterministic": true,
            "hide_character": true, "rig": true},
 "issues": [], "warnings": []}
```

## 4. 端到端（真实渲染）

```text
$ $env:E2E=1; node --test tests/e2e/render.test.mjs
✔ a project renders to a playable mp4 (86708.2784ms)
ℹ tests 1 / pass 1 / fail 0
```

断言：项目创建 → 入队 → `done` / 100% → 任务日志含 `耗时分解：配音 … · 插图 … · 人物动画 … · 合成 … · 总耗时 …` → `video.mp4` > 100 KB → 字幕与插图产物齐全。

## 5. T-35 30 秒成片抽帧验证

```text
$ node .tmp/render_check.mjs
job done
logs 耗时分解：配音 12.1s · 插图 0.7s · 人物动画 2.2s · 数字人 38.3s · 合成 24.4s · 总耗时 77.7s
成片已生成：十分钟讲透 AI 数字人做口播：标题安全区与右上角画中画不再重叠（28.9s）
frame 1 0.9 0 true
frame 2 1.6 0 true
frame 3 2.4 0 true
```

抽帧 0.9s / 1.6s / 2.4s 目检：标题在左上安全区（长标题 3 行、不以下一行标点开头），右上角 PiP 独立显示，二者无重叠；插图底板 + 36 帧火柴人动作条正常叠加。

## 6. 浏览器冒烟与线上部署

见 `docs/10-commercial-readiness.md` §4 与后续更新（本文件在浏览器冒烟与 `deploy_repo` 重新部署后补充实测结果）。
