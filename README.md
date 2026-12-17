# devflow-ai · AI 数字人口播平台

输入一个选题，输出一条可直接发布的口播视频：脚本 → 配音 → 数字人 → 手绘解释图 → 字幕 → 合成 → 质检 → 发布排期。
全部在本机完成，没有 GPU 也能跑。

> 工程约定、改动流程与禁区见 [`AGENTS.md`](AGENTS.md)；设计决策见 [`docs/`](docs/)。

## 快速开始

前置：Node ≥ 23.6（必需）、FFmpeg 与 Python 3 + Pillow（渲染与手绘需要）。

```bash
# 1) 把本地工具链链接到 .tools/（已装过 ffmpeg/pyenv 时指定来源目录）
./scripts/setup-tools.ps1            # Windows
./scripts/setup-tools.sh /path/tools # bash

# 2) 启动：自动建库、跑迁移、写种子、生成素材
./scripts/dev.ps1                    # 或 scripts/dev.sh
# → http://127.0.0.1:8787/
```

首次启动会做四件事，全部落在 `data/`（不污染仓库）：建目录与 SQLite → 执行 `database/migrations` → 写种子形象/音色/示例 → 生成形象图与 BGM。

Docker 方式见 [`docs/08-deployment.md`](docs/08-deployment.md)。

## 目录结构

```
devflow-ai/
├── AGENTS.md              # Agent 与新人必读：约定、流程、禁区
├── README.md
├── .env.example           # 环境变量（全部有默认值）
├── docs/                  # 知识库：需求、架构、库表、API、计划、任务、测试、部署、验收 + ADR
├── frontend/              # 原生 ES Module 前端，无构建，由后端托管
├── backend/
│   ├── src/               # TypeScript 服务端（27 个模块）
│   ├── engines/           # Python 媒体引擎（手绘、动作条、图文版、素材）
│   └── skills/            # 手绘风格的可复用文本资产
├── database/
│   ├── migrations/        # schema 的唯一来源
│   └── seeds/             # 内置形象与音色
├── tests/                 # unit / integration / e2e
├── deploy/                # Dockerfile、compose、发布脚本
└── scripts/               # dev / test / setup-tools / migrate / export-seeds / check
```

运行时目录（git 忽略）：`data/`（库与媒体）、`.tools/`（ffmpeg、Python venv、Wav2Lip 权重）。

## 能做什么

| 能力 | 说明 |
| --- | --- |
| 选题与脚本 | 三个角度可选；3–15 分钟长视频按章节拆句成镜，一句一镜 |
| 配音 | Edge TTS 优先，云端失败自动用本地语音兜底 |
| 数字人 | 内置 2D 形象口型动画；支持真人照片 Wav2Lip 与外部驱动服务 |
| 手绘解释图 | 20 个场景的火柴人线稿，按台词语义选场景、配表情，逐段插入成片 |
| 人物动画 | 每段插图 36 张 3 秒动作循环，按画二拍播放 |
| 分镜编辑 | 文字逐行可改，配图可下拉换场景，也可上传自己的图替换 |
| 成片 | 1080×1920 / 1920×1080 / 1080×1080，字幕、片尾 CTA、BGM 自动闪避 |
| 质检 | 8 项检查给 0–100 分，并指出改哪里 |
| 图文版 | 同一条口播生成 1080×1440 轮播 + 配文，可打包下载 |
| 发布台 | 账号、排期、发布登记、数据回流、30 天分析 |
| 批量 | 多个选题排队出片，任务中心可见进度与失败原因 |

## 常用命令

```bash
./scripts/test.ps1                  # 静态检查 + 单元 + 集成（必须全绿）
E2E=1 ./scripts/test.sh             # 追加端到端（真实渲染一条 30 秒视频）
node scripts/migrate.mjs            # 应用数据库迁移（启动时也会自动跑）
node scripts/migrate.mjs --check    # 有未应用迁移时退出码 1，可用于 CI
node scripts/check.mjs              # 全仓语法检查
node scripts/export-seeds.mjs       # 从代码导出种子 JSON
```

## 实现要点

- **零运行时依赖、无构建**：Node 直接运行 `.ts`；前端是原生 ES Module，改完刷新即可。
- **媒体链路**：FFmpeg 合成；手绘与动作条由 Python + Pillow 程序化绘制（2 倍超采样 + 抖动线条，得到手绘感而不需要 AI 绘图模型）。
- **长视频**：插图超过 12 段时自动切换分段渲染（先出底板 → 按插图窗口切段 → 每段一层 overlay → 拼接 → 统一烧字幕），避免滤镜链过长把 FFmpeg 拖死。
- **数据**：SQLite（WAL），schema 只由迁移文件定义；种子数据是 JSON，可从代码导出。

## 文档导航

| 想知道 | 看 |
| --- | --- |
| 项目是什么、给谁用 | [`docs/00-project-overview.md`](docs/00-project-overview.md) |
| 需求与验收标准 | [`docs/01-requirements.md`](docs/01-requirements.md) |
| 架构、模块、渲染时序 | [`docs/02-architecture.md`](docs/02-architecture.md) |
| 库表与迁移策略 | [`docs/03-database-design.md`](docs/03-database-design.md) |
| 接口清单 | [`docs/04-api-design.md`](docs/04-api-design.md) |
| 开发计划与任务账本 | [`docs/05-development-plan.md`](docs/05-development-plan.md) · [`docs/06-task-list.md`](docs/06-task-list.md) |
| 测试怎么跑、覆盖了什么 | [`docs/07-test-plan.md`](docs/07-test-plan.md) |
| 部署、备份、排障 | [`docs/08-deployment.md`](docs/08-deployment.md) |
| 本次交付的验收结论 | [`docs/09-acceptance-report.md`](docs/09-acceptance-report.md) |
| 为什么这么选 | [`docs/adr/`](docs/adr) |

## 版本与协作

- 本地目录：`D:\workspace\git\ai\orca\devflow-ai`，主分支 `main`
- 远端：**暂未配置**（自动推送暂停；`ym1623/aipm` 已归属 `aipm-github-intelligence` 项目，勿推）
- 自动推送 hook 保留在 `.git/hooks/`：配置 `origin` 并 `git push -u origin main` 后自动恢复，日志 `.git/auto-push.log`
- CI：`.github/workflows/ci.yml`，新远端上 push 时跑语法检查与单元测试
- 细节与禁用方式见 [`AGENTS.md`](AGENTS.md) §5.5

## 许可

见 `LICENSE`。
