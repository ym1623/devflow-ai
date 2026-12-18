# 2026-12-18 · FFmpeg 5.1 `-/filter_complex` 线上阻断修复代码评审

- **评审对象**：提交 `bac4f22`（`fix(media): pass -filter_complex inline on Linux for FFmpeg 5.1`）。
- **评审结论**：**通过**。改动最小且兼容两代 FFmpeg；Windows 长滤镜链路不变，Linux/macOS 内联滤镜规避 5.1 不识别 `-/filter_complex` 的问题；有回归测试、本地 E2E 与线上容器真实 28 秒渲染验证。

## 1. 设计与实现检查

| 检查项 | 结论 | 说明 |
| --- | --- | --- |
| 根因定位准确 | ✅ | 线上日志 `Unrecognized option '/filter_complex'` 与 Debian 12 FFmpeg 5.1.9 行为一致；`filterScript()` 是 `renderVideo` / `renderVideoSegmented` / `renderDriverVideo` 的共用出口，单点修复覆盖所有渲染路径。 |
| 兼容策略 | ✅ | 按 `process.platform`（可注入便于测试）分流：win32 保留 `-/filter_complex <file>`（FFmpeg 7+ 语法、规避 32k 命令行上限）；非 win32 内联 `-filter_complex <graph>`（Linux ARG_MAX ~2MB）。未使用已被 7+ 弃用/移除的 `-filter_complex_script`，同时兼容 5.1.9 与本机 9.1。 |
| 改动范围 | ✅ | 仅改 `media.ts` 的 `filterScript()`、更新过时的 `AGENTS.md` 指引、新增回归测试与可选部署烟测脚本；未改数据库/API/前端/认证/渲染算法，不触碰 `prj_0212f0d7b9`。 |
| 其他 FFmpeg 5.1 兼容性 | ✅ | 逐项核对 `media.ts` / `preview.ts` / `server.ts` 的滤镜与参数（`amix normalize=0`、`apad whole_dur`、`alimiter`、`overlay format=auto`、`zoompan fps`、`fade alpha=1`、`drawbox t=fill`、`subtitles fontsdir`、`tpad stop_mode=clone`、`-progress pipe:1` 等）均为 5.1 支持；无其他 7+ 专属用法。 |
| 回归测试 | ✅ | 单测覆盖 linux/darwin 不产出 `-/` 参数、win32 仍写文件、当前平台真实 ffmpeg 最小滤镜图；本地 E2E 30 秒渲染通过；容器内真实 28 秒渲染 `job_d3804a8779` 为 `done`。 |
| 运维安全 | ✅ | 烟测脚本只用容器环境已有管理员凭据登录本地 API，不打印密码/Cookie/CSRF；只新建验证项目，不修改/删除既有项目。部署包装脚本 `deploy-with-render-smoke.sh` 仅在 `deploy.sh` 成功后才执行烟测；普通部署仍可继续直接使用 `deploy.sh`。 |
| 兼容/回退风险 | ✅ | Windows 行为与修复前完全一致；Linux 内联滤镜长度远低于 ARG_MAX；若烟测失败部署 job 标为失败，但 `deploy.sh` 阶段已有回滚与健康检查保护。 |

## 2. 遗留说明

- 容器烟测新建了一个验证项目 `prj_d4d2017b15` 与任务 `job_d3804a8779`（28s，`done`）供产品经理查验；未修改负责人项目 `prj_0212f0d7b9`。
- 后续常规部署仍使用 `deploy.sh`；需要容器真实渲染回归时可指定 `deploy_script='scripts/ops/deploy-with-render-smoke.sh'`（增加约 2–3 分钟渲染耗时）。
