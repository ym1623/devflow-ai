# 06 · 任务清单

状态：✅ 完成 · 🟡 进行中 · ⬜ 待开始 · ⛔ 阻塞

本清单是**唯一的任务账本**。新任务先加到这里再动手；完成后更新状态并写清验证方式。

## 本次交付（P5 工程化）

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-01 | 建立 `devflow-ai` 目录骨架（docs/frontend/backend/database/tests/deploy/scripts） | ✅ | `docs/02-architecture.md` 目录地图与实际一致 |
| T-02 | 后端源码迁入 `backend/src`，引擎迁入 `backend/engines` | ✅ | `scripts/check.mjs` 46 个模块全绿；服务可启动 |
| T-03 | 前端迁入 `frontend/public`，后端托管路径改为 `frontend/public` | ✅ | 打开 `/` 正常渲染页面 |
| T-04 | 抽出 `database/migrations`（0001 基础表、0002 片尾列）+ 迁移执行器 | ✅ | `node scripts/migrate.mjs` 报告两个版本；`schema_migrations` 有记录 |
| T-05 | 种子数据外置到 `database/seeds/*.json`，`seed.ts` 优先读取 | ✅ | 全新数据库启动后 bootstrap 返回 7 形象 / 5 音色 |
| T-06 | 二进制改由 `.tools/` 承载（ffmpeg、pyenv、wav2lip），脚本一键链接 | ✅ | `scripts/setup-tools.ps1` 成功；`/api/health` 报 ffmpeg ok |
| T-07 | 首次启动自动生成静态素材（`ensureArtwork`） | ✅ | 空 `data/` 启动后 `data/media/avatars` 有 PNG |
| T-08 | Python 引擎感知 `VOICESTAGE_DATA`，仓库根改三级 | ✅ | 临时数据目录下生成素材成功 |
| T-09 | 三层测试：unit（16）、integration（8）、e2e（1） | ✅ | `scripts/test.ps1` 全绿；`E2E=1` 通过 |
| T-10 | 配音云端失败自动兜底 + 一次重试 + 警告日志 | ✅ | 断网/网络抖动时任务继续，日志有 warn |
| T-11 | 文档 10 篇 + ADR 3 篇 + 评审/测试报告 | ✅ | `docs/` 结构完整，链接可点 |
| T-12 | `.gitignore`、`.env.example`、README、AGENTS.md | ✅ | 克隆后按 README 三步可跑 |

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-13 | 种子示例项目补齐手绘配图（复用 `attachIllustrations`） | ✅ | 空库启动后 4 个示例项目均有 5–6 张配图；`scripts/backfill-illustrations.mjs` 可补齐老库 |
| T-14 | 重新渲染不再清空图文版（`media` 改为保留派生字段） | ✅ | 生成图文版（8 页）→ 重新渲染 → 页数仍为 8 |
| T-15 | 浏览器冒烟测试 `tests/browser/ui-smoke.mjs`（17 项） | ✅ | 驱动真实 UI：改文案、换配图、渲染、播放、图文版、任务中心，全绿 |
| T-16 | 成片片头标题与右上角画中画轻微重叠 | ⬜ | 浏览器实测发现：标题尾部被 PiP 挡住 2–3 字；可选方案：标题限宽到 PiP 左侧、或 PiP 下移 |

## 下一步（按优先级）

| ID | 任务 | 状态 | 说明 | 依赖 |
| --- | --- | --- | --- | --- |
| T-20 | 任务中断恢复：启动时把 `running` 标为 `interrupted` 并允许重试 | ⬜ | 现在必须手工去任务中心点重试 | — |
| T-21 | 结构化日志 + 任务耗时分解（配音/插图/渲染各占比） | ⬜ | 排查慢镜头靠日志时间戳 | — |
| T-22 | 动作条缓存：同场景跨项目复用，减少重复渲染 | ⬜ | 10 分钟片子约 40% 时间花在动作条 | T-21 |
| T-23 | 分段渲染并行（2–3 段并发），进一步压缩长视频出片时间 | ⬜ | 当前串行 | T-22 |
| T-24 | 打包分发：单文件可执行 + 首启引导下载 ffmpeg | ⬜ | 非开发用户免装 Node | — |
| T-25 | 内容配方化：账号级风格配置（语气、句式、金句密度） | ⬜ | 现在风格写死在 `content.ts` | — |
| T-26 | 3D / 高斯泼溅数字人接入 | ⬜ | 需要 GPU，暂不做 | — |
| T-27 | 平台自动发布（抖音/小红书开放平台） | ⬜ | 需要平台资质 | — |
| T-28 | 多语言：英文稿与英文 TTS 对齐断行 | ⬜ | 当前按中文排版 | — |
| T-29 | 前端组件拆分：`project.js` 已 41KB，按面板拆模块 | ⬜ | 影响可维护性 | T-09 |

## 已完成但值得记录的问题

| 问题 | 结论 | 记录位置 |
| --- | --- | --- |
| 74 段插图的滤镜链导致 FFmpeg 内存耗尽 | 改为分段渲染 | `docs/02-architecture.md` §4.6、`docs/reports/code-review/` |
| Windows 命令行 32k 上限 | 滤镜图写入文件，用 `-/filter_complex` | `media.ts` `filterScript()` |
| 每段编码无限循环（1.9 秒段编出 10MB） | 输出加 `-t` | `media.ts` `renderVideoSegmented()` |
| 新机器首次渲染缺形象素材 | `ensureArtwork()` 自动生成 | `seed.ts` |
| Edge TTS 抖动导致整条片子失败 | 重试一次 + SAPI 兜底 | `tts.ts`、`settings.tts.fallback` |

## 任务书写规范

- ID 递增，不复用；取消的任务保留并标注 ⛔ 与原因。
- 「验证」一栏必须是可执行的动作或可观察的结果，不能写「已测试」。
- 一个任务一次提交；跨模块改动拆成多个任务。
