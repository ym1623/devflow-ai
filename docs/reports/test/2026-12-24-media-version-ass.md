# 2026-12-24 · T-58 媒体 URL 版本化 + T-59 ASS 落盘测试记录

- **范围**：T-54 成片 URL 缓存失效优化（落地为 T-58）；原始渲染 ASS 未持久化（落地为 T-59）
- **环境**：Windows 本地、Node 24.19 / Python 3.13 / FFmpeg（.tools）、CPU 渲染

## 1. 改动摘要

- 新增 `withMediaVersion` / `mediaFilePath`（`backend/src/utils.ts`）。
- 渲染产物 `videoUrl` / `audioUrl` / `srtUrl` / `assUrl` / `posterUrl` 与插画、自定义图、图文版 URL 统一携带 `?v=<renderVersion>`（渲染任务用 job id 后缀；插画/上传/图文版用生成时间戳）。
- 服务端读取媒体文件（发布包导出、自定义图时间轴、图文版复用、storyboard-motion）统一通过 `mediaFilePath()` 剥离 query。
- 渲染结束复制 `subs.ass` 为 `subtitles.ass` 并写入 `media.assUrl`；成片播放器提供 ASS 下载，发布包 zip 包含 `.srt` 与 `.ass`。

## 2. 校验结果

| 校验 | 命令 | 结果 |
| --- | --- | --- |
| 静态检查 | `node scripts/check.mjs` | ✅ 94 个模块可解析 |
| 单元 + 集成 | `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | ✅ 322 例：321 pass / 1 POSIX skip / 0 fail（125s） |
| 端到端 30 秒真实成片 | `$env:E2E='1'; node --test tests/e2e/render.test.mjs` | ✅ 1/1 通过（110s）：URL 带版本、`subtitles.ass` 落盘且含 `[Script Info]`、产物齐全 |
| 定向回归 | `tests/unit/project-panes.test.mjs`、`tests/integration/api.test.mjs`、`tests/integration/ppt-storyboard.test.mjs` | ✅ 通过（含带版本 URL HTTP 200、重绘后 URL 版本更新） |

## 3. 已知说明

- 历史验收报告（`docs/reports/**`）保持当时事实不改写；本轮变更记录在 `docs/06-task-list.md`（T-58/T-59）与 `docs/10-commercial-readiness.md`。
- 既有 URL 的版本参数仅在重新渲染/重绘后变化；旧版本 URL 仍可能命中 CDN 缓存，但前端/API 会拿到新版本 URL。
