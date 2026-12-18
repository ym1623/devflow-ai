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
ℹ tests 87
ℹ pass 87
ℹ fail 0
ℹ duration_ms 38039.5703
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
| `tests/integration/backup.test.mjs` | 5 | 快照/manifest/恢复演练/`--keep`/默认输出在数据卷内/缺库报错 |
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

## 6. 浏览器冒烟（真实 UI，headless Edge CDP）

```text
$ node .tmp/smoke_run.mjs     # 独立临时数据目录 + 8787 + CDP 9333 → tests/browser/ui-smoke.mjs
PASS  工作台加载 — /
PASS  作品库列出项目 — 4 个入口
PASS  新建口播向导可打开
PASS  分镜逐镜可编辑 — 6 文本框 / 6 配图 / 6 选择框
PASS  分镜标签齐全 — 分镜脚本 手绘图 图文版 质检报告 发布包 任务记录
PASS  改文案→保存→落库 — 浏览器冒烟 93481
PASS  换场景重绘配图 — door → clock
PASS  手绘图标签页有内容 — 6 张
PASS  质检标签页可渲染
PASS  设置页可打开 — 5 个开关
PASS  渲染任务入队 — job_f398bb661b
PASS  渲染完成 — done @ 100%
PASS  成片在浏览器里播放 — 1080x1920 56.1s readyState=4
PASS  图文版生成 — 8 页
PASS  发布包标签页可渲染
PASS  任务中心显示任务 — 11 行
PASS  无前端异常
17/17 passed
```

截图保存在 `.tmp/browser-checks/`（本地忽略目录）。

## 7. 线上部署（cf.codit.top deploy_repo）

- 首次部署：`20261218-112804-9ea0b7`，仓库 `https://github.com/ym1623/devflow-ai.git`，`ref=main`（`fcd8e2d`），`deploy_script=deploy.sh`，端口 8121；`tunnel state: active=True ready=True pid=1878529`。
- 后续部署：`20261218-113719-62b8e3`（`bee9822`，备份默认输出到数据卷）、最终 `20261218-113853-3f0f2a`（`bce6880`，部署验证文档），Docker 层缓存命中后约 14 秒完成，`ingress for devflow-ai.codit.top already points to 8121`。
- 结果：镜像构建成功（Node 24 + ffmpeg + python3-pil + Noto CJK + edge-tts），容器启动并通过 `/api/health` 检查。
- 校验：`verify: https://devflow-ai.codit.top/ → 401 Basic realm="devflow"`（受保护，符合预期）；`https://devflow.codit.top/` 未认证返回 401；`https://devflow.codit.top/api/health` 与 `https://devflow-ai.codit.top/api/health` 均返回 200：
  `{"ok":true,"ffmpeg":{"ok":true,...},"db":{"ok":true,"path":"/app/data/voicestage.db","migrations":2},"fonts":{"ok":true,"family":"Noto Sans CJK SC","files":3,...},"illustration":{...},"disk":{...}}`
- 说明：`devflow.codit.top` 与 `devflow-ai.codit.top` 两条 ingress 都指向 `127.0.0.1:8121` 的同一容器，线上保持 `devflow.codit.top` 为主入口。
