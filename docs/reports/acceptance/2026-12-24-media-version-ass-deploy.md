# 2026-12-24 · T-58 / T-59 部署与线上验证

- **代码**：`14a2374`（T-58 `0385e79` 媒体 URL 版本化；T-59 `14a2374` ASS 落盘）
- **部署任务**：`deploy_repo` job `20261224-102600-2ab90b`（subdomain `devflow-ai`，仓库 `https://github.com/ym1623/devflow-ai`，`ref=main`，`deploy_script=deploy.sh`）
- **部署结果**：**success**（2026-12-24 10:30:41 +0800），镜像重建完成；hybrid→users 认证验证、许可文件校验（26 files）、告警通道测试、监控 dry-run、异地备份恢复演练均通过；`/api/health` 200，`deploy.sh` 性能探针正常。
- **线上验证**（`https://devflow.codit.top`）：
  - `GET /api/health` → 200，`ok:true`，`ffmpeg.ok=true`，`db.migrations=5`，`fonts.family=Noto Sans CJK SC`，checks 含 `ffmpeg/db/fonts/illustration/disk/animation/lipSync/motionEngine/storyboard/tts/llm/queue`；
  - `GET /js/views/project/player.js` → 200，已包含 `assUrl` 与「字幕 ASS」下载入口（说明 T-59 前端已上线）；
  - `GET /api/projects` 未登录 → 401 JSON（users 模式鉴权正常）；
  - 页面 `/` → 200，标题「VoiceStage 口播工场 · 一个人的数字人口播团队」。

## 回归结果

- `node scripts/check.mjs`：94 模块通过；
- 全量单元 + 集成：322 例（321 pass / 1 POSIX skip / 0 fail，约 114s）；
- 端到端真实 30 秒成片：E2E 1/1 通过（110s），校验 `media.videoUrl/posterUrl/assUrl` 带版本、`subtitles.ass` 落盘且包含 `[Script Info]`、插图产物齐全。

## 备注

- 线上已运行多用户认证（users）+ RBAC；Basic Auth 已退出公网入口；
- 本次仅修改文档的后续提交不触发重新部署；线上运行代码为 `14a2374`；
- 既有验收历史报告（`docs/reports/acceptance/2026-12-23-*` 等）保持当时事实不改写，本报告为 2026-12-24 增量交付记录。
