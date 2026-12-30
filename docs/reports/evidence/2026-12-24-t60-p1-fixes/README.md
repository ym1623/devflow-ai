# T-60 P1×4 整改线上复验样本证据

- **日期**：2026-12-24
- **对应整改**：`docs/reports/acceptance/2026-12-24-t60-1min-commercial-readiness-review.md` §4–§8（P1-1 内容截断/乱码、P1-2 字幕断词/粘连、P1-3 移动端响应式、P1-4 poster/首帧双曝）
- **代码提交**：`cf6ce9b`（P1×4 整改）、`2418b82`（PPT 页标题按短语均衡折行、消除末行孤字；已推送 `origin main` 并合并入当前 main）
- **部署**：`20261224-154924-e0dab9` **success**（`cf6ce9b`，15:54:50）；`20261224-165152-263bae` **success**（`2418b82`，16:58:16，`auth mode: users`，部署验证 `/` 200；较早的 `20261224-151333-6abfd1` 已完成容器上线与认证/健康验证，但后置异地备份 `git push` 超时使作业退出 1）
- **线上样本（P1×4 初版）**：新建项目 `prj_ef04b34571` / 渲染任务 `job_676adf2e03`（抖音 / 9:16 / 目标 60s / 干货 / 选题「个人做 AI 口播：从选题到成片的 4 步流程」）；本目录 `video/`、`poster/`、`subtitles/`、`frames/`、`ui/`、`meta/` 现有文件即来自该样本（PPT 页标题孤字问题在此样本复验中被产品经理发现）。
- **恢复环境线上复验（2026-12-30）**：`devflow.codit.top` 由临时本机 Windows 实例（`127.0.0.1:8130` + cloudflared，main `170bf52`）+ 本地旧演示库临时承载；原 Linux 服务器 `38.55.252.56` 与 `codit.top` 根域仍 530。新样本 `prj_ddbc7772a3` / `job_7f1abc1e71` 在恢复环境重渲并完成 P1×4 + PPT 标题折行返工复验，证据在 `20261230-restore/`（详见该目录 `README.md`）；本次不是部署、未改设置/删项目/改代码。
- **渲染结果**：`done`；2026-12-24 15:20:59 → 15:34:49（829.6s：配音 23.8 · 插图 11.8 · 数字人 489.5 · 分镜动画 146.1 · 字幕 0.2 · 合成 158.1）
- **成片**：`video/video.mp4`，1080×1920 / 25fps / H.264 + AAC 24kHz 单声道，**61.4s**，5,189,857 B
- **字幕**：`subtitles/subtitles.srt`、`subtitles/subtitles.ass`（ASS/SRT 各 24 行；58px / 描边 3 / MarginV 360 未回退）
- **PPT 标题返工（`2418b82`）**：
  - 已部署 `20261224-165152-263bae` success（16:58:16）；同选题新 60s 样本 `prj_df571b0218` / `job_6f3db94805` 于 16:53 启动重渲；
  - **2026-12-24 17:03 起 `devflow.codit.top`、`cf.codit.top`、`codit.top` 全站 Cloudflare 530/1033（Tunnel unreachable，服务器整机不可达）**，新样本渲染结果、线上成片/抽帧/390×844 截图尚无法采集，待服务器恢复后补采并替换本目录线上样本证据；
  - 恢复前已补充**本地离线** PPT 标题折行证据 `ppt-title-wrap/`（当前 main 的 v3.1 时间轴 + motion-engine 预览图，`steps-9x16-1080p.png` 已目检两行为 `从选题到成片的` / `4 步流程`，16:9 单行、1:1 两行无孤字；明确标注为本地证据，不是线上样本）。
- **说明**：本目录只提供实现方复验证据；**不构成独立美工走查通过或产品验收签署**，由产品经理独立复验后签署。

## 目录

| 路径 | 内容 |
| --- | --- |
| `video/video.mp4` | 新样本成片（61.4s） |
| `poster/poster.jpg` | 新样本 poster（稳定帧；匹配视频 5.6s） |
| `subtitles/subtitles.srt` / `.ass` | 成片字幕 |
| `frames/contact.png` | 关键时间点抽帧拼图 |
| `frames/t*.png` | 0.5/1.2/2.5/5/8/12/18/24/28/31/39/43/55/59.9s 抽帧 |
| `frames/poster-matched-frame.png` | 与 poster 匹配的 5.6s 抽帧（对照 poster 无叠影） |
| `ui/*-390.png` / `ui/*-1440.png` | 真实 Chrome 390×844（全部 9 页）与 1440×900（`/`、`/create`、`/projects`、`/projects/<新样本>`）截图 |
| `meta/measurements.json` | 真实浏览器实测：`scrollWidth/clientWidth`、顶栏/面包屑/按钮尺寸、h1 分行、项目页按钮行、逐项 PASS/FAIL（57/57） |
| `meta/ffprobe.json` | `ffprobe` 媒体元数据 |
| `meta/project.json` | 新样本项目/脚本/发布包/媒体元数据（题名、6 镜脚本、发布标题等） |
| `meta/render-job.json` | 渲染任务状态与日志（含耗时分解） |
| `meta/poster-timing.json` | poster 取帧匹配时刻与稳定窗口断言（入场完成 + 持稳 ≥1.2s） |
| `meta/motion-shot_*.json` | 线上落盘的各镜动效时间轴（只读副本） |
| `meta/subtitle-checks.json` | 线上 ASS/SRT 行级检查（无行首「播」、无行尾裸「口」、无 `4拆`、`4 步流程` 完整） |
| `meta/subtitle-wrap-sample.json` / `subtitle-koubo-sample.ass` | P1-2 原始样例文本（含「口播」）的包围/ASS 样例与断言 |
| `meta/online-verification.json` | `/api/health`（200、migrations=5、ffmpeg ok）与 9 个页面的 200 实测 |
| `ppt-title-wrap/steps-{9x16,16x9,1x1}-1080p.png` | **本地离线** PPT 标题折行预览（当前 main / v3.1 时间轴，`2418b82` 修复后） |
| `ppt-title-wrap/contact.png` / `title-lines.json` | 本地预览联系表与 12–18 字标题/多画幅折行断言记录（非线上样本） |
| `20261230-restore/` | **恢复环境线上复验**（临时本机实例+本地演示库）新样本 `prj_ddbc7772a3` / `job_7f1abc1e71` 的成片、poster、ASS/SRT、帧、PPT 稳定帧、真实浏览器截图/measurements 与断言；详见 `20261230-restore/README.md` |

## 关键复验结论（事实数据）

### P1-1 内容截断/乱码

- 标题：`个人做 AI 口播：从选题到成片的 4 步流程｜一条讲透`（不再被 20 字硬截）。
- 口播主题（智能缩略）：`从选题到成片的 4 步流程`；脚本 6 镜中 `4 步流程` 完整出现，无 `4拆成`、无裸数字。
- PPT 页标题：`从选题到成片的 4 步流程`（不再是通用 `2 步流程`）；卡片标题/详情如 `把从选题到成片的 4 步流程` / `拆成一个今天就能做完的小动作`，均无省略号截断（见 `frames/t24.png`、`t28.png`、`t39.png`）。
- 发布文案：标题 1 保留完整选题；其余标题截断落在词/标点边界，无 `4拆成`/裸数字粘连。
- 备注：初版样本（`prj_ef04b34571`）中 PPT 页标题在 1080p 画布上折成两行、末行单个「程」字（产品经理复验判为 P1 阻断）。该问题已在 `2418b82` 修复：`wrapPptTitleLines` 按词/短语边界均衡折行并保护数字+量词短语，现输出 `从选题到成片的` / `4 步流程`（见 `ppt-title-wrap/` 本地离线预览与 `tests/unit/t60-ppt-title-wrap.test.mjs`）；线上新样本 `prj_df571b0218` / `job_6f3db94805` 重渲已完成启动但因 17:03 起服务器不可达待恢复后补采。

### P1-2 字幕断词/粘连

- 线上成片 ASS/SRT：24/24 行；行首无「播」、行尾无裸「口」、无 `4拆`；`4 步流程` 完整（`meta/subtitle-checks.json`）。
- 原始样例文本（含「口播」）单测与本地 ASS 复算：`口播` 同一行不断词；行首不出现「播」、行尾不出现裸「口」；`4 拆成` 不粘连（`tests/unit/t60-p1-fixes.test.mjs`、`meta/subtitle-wrap-sample.json`）。
- 样式：`58px / Outline 3 / MarginV 360`（`meta/subtitle-checks.json`、`meta/subtitle-wrap-sample.json`）。

### P1-3 移动端 390×844 与桌面 1440×900

- 390×844 全部 9 页（`/`、`/create`、`/projects`、`/projects/<新样本>`、`/settings`、`/jobs`、`/publish`、`/library`、`/users`）：`scrollWidth = clientWidth = 390`（无横向滚动）。
- 顶栏：面包屑单行 294×19（不再逐字竖排）；动作行折行完整显示（新建口播 104×44、退出 78×44）。
- 触控热区：所有主要按钮/分段 chips/开关/标签/导航项高度与宽度 ≥44px（`meta/measurements.json` 中 `smallTargets=[]`）。
- 项目页：`安排发布 / 复制 / 删除 / 重新生成` 完整可见可用；创建页 h1 `把一个选题，做成一条口播` 单行 22px，无孤字。
- 1440×900 桌面 9 页：`scrollWidth = clientWidth = 1440`，无横向溢出；截图见 `ui/*-1440.png`。
- 自动化：`tests/browser/mobile-check.mjs` 实测 **57/57 pass**（线上，输出 `meta/measurements.json`）。

### P1-4 poster / 首帧 / 作品库缩略图

- poster 不再取旧的约 1.2s 交叉淡化帧：实际匹配到视频 **5.6s** 的稳定帧（与 poster 平均像素差 2.245/255）。
- 首镜插图窗口 `0.9s–7.3s`，估算入场完成 `1.889s`；取帧时刻距入场完成 **2.811s ≥ 1.2s**，且早于淡出，断言全部通过（`meta/poster-timing.json`）。
- 现场目检：`poster/poster.jpg` 与 `frames/poster-matched-frame.png` 为完整台阶插图 + 完整字幕，无半透明数字人与插图叠影；新样本项目页移动端 0:00 首屏同样干净（`ui/04-project-390.png`）。

## 恢复环境线上复验（2026-12-30，临时本机实例）

- **样本**：`prj_ddbc7772a3` / `job_7f1abc1e71`（同选题「个人做 AI 口播：从选题到成片的 4 步流程」/ 抖音 / 9:16 / 目标 60s / 干货），2026-12-30 15:15:48 → 15:19:16（+08），渲染 **208.0s**（配音 23.1 · 插图 3.8 · 人物动画 0.0 · 数字人 109.4 · 分镜动画 30.2 · 合成 41.4）；成片 **61.36s** / 1080×1920 / 25fps / H.264+AAC 24kHz 单声道 / **5,213,564 B**。
- **PPT 页标题孤字返工验证**：`ppt-steps` 页标题为 `从选题到成片的` / `4 步流程`（2 行均衡、66px、末行无单字、无省略号，`20261230-restore/frames/ppt-steps-stable.png`）；`ppt-quote` 页标题 `核心观点` 单行（`ppt-quote-stable.png`）。步骤卡标题/详情无省略号；`ppt-quote` 金句全文 3 行完整，仅来源署名装饰页脚 `quote-attribution` 单行省略（v3.1 既有页脚，记录待 PM 判定）。
- **字幕**：ASS/SRT 24/24 行，58px / Outline 3 / MarginV 360；无行首「播」、无行尾裸「口」、无行首「的」、无 `4 拆`；`4 步流程` 3 处完整。新脚本文本不含「口播」，样例断词仍由既有单测/样例证据覆盖。
- **poster**：匹配 5.6s 稳定帧（diff 2.232），距入场完成 2.811s ≥ 1.2s；目检干净无叠影（`20261230-restore/poster/poster.jpg`）。
- **真实浏览器**：`mobile-check.mjs` 使用临时 editor 账号真实登录，**56/56 pass**；390×844 全部 9 页 `scrollWidth=clientWidth=390`、小触控目标 `[]`；1440×900 全部 9 页 `scrollWidth=clientWidth=1440`；新项目页操作行完整；截图/measurements 在 `20261230-restore/ui/`（editor 的 `/users` 页无 h1，因此比管理员侧 57 项少 1 项）。
- **环境说明**：临时本机 Windows 实例 + 本地旧演示库（复验前 4 项目→新建后 5）；未改设置/未删数据/未改代码；`/api/health` 200、migrations=5、字体 Microsoft YaHei、本地 TTS sapi；`meta/online-verification.json` 记录 9 页 200、未登录 `/api/projects` 401。原服务器 `38.55.252.56` 和 `codit.top` 根域仍 530。
- **完整证据与断言**：`docs/reports/evidence/2026-12-24-t60-p1-fixes/20261230-restore/`（`README.md`、`meta/restore-checks.json` `allPass=true`）。
