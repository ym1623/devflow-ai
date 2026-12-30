# T-60 恢复环境线上复验证据（2026-12-30，临时本机实例）

- **环境性质**：`https://devflow.codit.top` 由**临时本机 Windows 实例**承载（`127.0.0.1:8130` + cloudflared 隧道），代码为 `main` `170bf52`；原 Linux 服务器 `38.55.252.56` 及 `codit.top` 根域仍为 530 不可达。本次**不是部署**，未重启服务、未改设置、未删项目/数据。
- **认证与数据**：users 模式，使用一次性临时 editor 账号（凭据不写入仓库/证据/文档）；读取本地旧演示库（复验前 4 个项目，新建本样本后 5 个；复验前已有 `data/db-backup-20261230-local` 备份）。
- **新样本**：`prj_ddbc7772a3` / `job_7f1abc1e71`，选题「个人做 AI 口播：从选题到成片的 4 步流程」，抖音 / 9:16 / 目标 60s / 干货；创建并启动渲染 2026-12-30 15:15:48（+08）。
- **渲染结果**：`done`；2026-12-30 15:15:48 → 15:19:16（+08），耗时 **208.0s**（配音 23.1 · 插图 3.8 · 人物动画 0.0 · 数字人 109.4 · 分镜动画 30.2 · 合成 41.4）。
- **成片**：`video/video.mp4`，**61.36s**，1080×1920 / 25fps / H.264 + AAC 24kHz 单声道，**5,213,564 B**；`renderedWith` = `Edge TTS + 2D 口型动画 + PPT 风分镜 + 分镜动效 + FFmpeg`；6 镜（4 手绘 + `ppt-steps` + `ppt-quote`）。
- **说明**：本目录仅提供实现方在临时恢复环境的复验证据；**不构成独立美工走查或产品验收签署**，由产品经理独立复验后签署。

## 核对结论

| 项 | 实测 |
| --- | --- |
| 标题 / 脚本 | 项目/脚本标题 `个人做 AI 口播：从选题到成片的 4 步流程｜一条讲透`，完整保留选题；6 镜无省略号、无 `4 拆` 粘连、`4 步流程` 共 3 处完整 |
| PPT 页标题（`2418b82`） | `ppt-steps`：`从选题到成片的` / `4 步流程`（2 行均衡、66px、末行 5 字无孤字、无省略号；见 `frames/ppt-steps-stable.png`）；`ppt-quote`：`核心观点` 单行（见 `frames/ppt-quote-stable.png`） |
| PPT 卡片 / 金句 | `ppt-steps` 卡片标题 `把从选题到成片的 4 步流程`、`做完就能拿到真实反馈` 与详情 `拆成一个今天就能做完的小动作。小到你不需要准备` 全文无省略号；`ppt-quote` 金句全文 3 行完整。**已知视觉残余**：`ppt-quote` 来源署名页脚（`quote-attribution`，`—— 个人做 AI 口播：…｜一条讲…`）为 v3.1 单行装饰页脚，长标题显示省略号，不属于页面标题/卡片标题/详情；记录待 PM 判定 |
| ASS/SRT 字幕 | 24/24 行；样式 58px / Outline 3 / MarginV 360；无行首「播」、无行尾裸「口」、无行首「的」、无 `4 拆` 粘连；`4 步流程` 3 处完整（`meta/subtitle-checks.json`）。新脚本口播主题为 `从选题到成片的 4 步流程`，故成片字幕不含「口播」二字（样例见既有单测与 `meta/subtitle-wrap-sample.json`） |
| poster 稳定帧 | 匹配视频 **5.6s**（旧规则 1.2s 已弃用；与 poster 平均像素差 2.232）；首镜手绘 `0.9–7.3s`，入场完成 1.889s，取帧距入场完成 **2.811s ≥ 1.2s** 且早于淡出，四项断言全通过；目检 `poster/poster.jpg` 为完整台阶插图+完整字幕，无叠影 |
| 真实浏览器 390×844 | 9 页全部 `scrollWidth=clientWidth=390`；无横向溢出；触控目标全部 ≥44px（各页 `smallTargets=[]`，移动目标数 14/28/17/46/18/27/18/31/10）；顶栏不裁切、面包屑单行、h1 无孤字；项目页操作行 `安排发布/复制/删除/重新生成` 完整可见 |
| 真实浏览器 1440×900 | 9 页全部 `scrollWidth=clientWidth=1440`；无横向溢出；项目页操作行完整；截图见 `ui/` |
| 自动化脚本 | `tests/browser/mobile-check.mjs`（临时 editor 账号真实登录、新项目 `prj_ddbc7772a3`）**56/56 pass**（editor 账号 `/users` 页无 h1，故比管理员侧 57 项少 1 项） |
| 环境/页面健康 | `/api/health` 200 `ok:true`、ffmpeg ok（本机 `.tools/ffmpeg`）、db migrations=5、fonts Microsoft YaHei、tts.local=sapi、queue idle；9 页均 200；未登录 `/api/projects` 401；登录 editor 200，登录后项目详情 200；详见 `meta/online-verification.json` |

## 目录

| 路径 | 内容 |
| --- | --- |
| `video/video.mp4` | 新样本成片（61.36s，5,213,564 B） |
| `poster/poster.jpg` | 稳定帧 poster（匹配视频 5.6s） |
| `subtitles/subtitles.srt` / `.ass` | 成片字幕（24/24 行） |
| `frames/contact.png` | 关键时间点抽帧拼图 |
| `frames/t*.png` | 通用时间点抽帧（0.5/1.2/2.5/5/12/24/28/31/39/43/55/59.86s） |
| `frames/ppt-steps-stable.png` / `ppt-quote-stable.png` | 两张 PPT 分镜稳定帧（29.49s / 46.95s） |
| `frames/poster-matched-frame.png` | 与 poster 匹配的 5.6s 抽帧 |
| `ui/01..04,05..09-*.png` | 真实 Chrome 390×844（9 页）与 1440×900（`/`、`/create`、`/projects`、项目页）截图 |
| `ui/measurements.json` / `meta/measurements.json` | 真实浏览器实测（56/56 pass 明细、scrollWidth、触控、截图索引） |
| `meta/restore-checks.json` | 本次复验综合断言（标题/脚本/PPT/字幕/poster/媒体；`allPass=true`） |
| `meta/ffprobe.json` | 成片媒体元数据 |
| `meta/project.json` | 新样本项目/脚本/发布包/媒体元数据 |
| `meta/render-job.json` / `meta/online-state.json` | 渲染任务状态、日志与耗时 |
| `meta/poster-timing.json` | poster 取帧稳定窗口断言 |
| `meta/motion-shot_*.json` | 各镜动效时间轴（只读副本，含 PPT 页标题行） |
| `meta/subtitle-checks.json` | ASS/SRT 行级检查 |
| `meta/online-verification.json` | 恢复环境健康检查与页面状态 |
