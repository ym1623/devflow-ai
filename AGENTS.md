# AGENTS.md

给在本仓库里工作的 AI Agent（以及新加入的工程师）的操作手册。人类可读部分见 `README.md`，设计决策见 `docs/`。

## 1. 这个项目是什么

一个**本地运行**的 AI 数字人口播平台：输入一个选题，产出可发布的竖屏口播视频。

流水线：脚本生成 → 配音（Edge TTS）→ 数字人口型动画 → 逐段手绘解释图 → 字幕/片尾/BGM → FFmpeg 合成 → 质检与成本估算 → 发布排期。

所有渲染在本机完成，不调用云端渲染服务；没有 GPU 也能跑（CPU 合成）。

## 2. 目录地图

| 路径 | 内容 | 改动频率 |
| --- | --- | --- |
| `backend/src/` | TypeScript 服务端：HTTP 路由、任务队列、媒体流水线、内容生成 | 高 |
| `backend/engines/` | Python 媒体引擎（Pillow 手绘、动作条、图文版、素材生成） | 中 |
| `backend/skills/` | 手绘风格的可复用文本资产（角色卡、隐喻库、提示词模板） | 低 |
| `frontend/public/` | 无构建步骤的 ES Module 前端，由后端直接托管 | 高 |
| `database/migrations/` | 唯一的 schema 来源，按文件名顺序执行 | 低（只增不改） |
| `database/seeds/` | 内置形象与音色的种子数据（JSON） | 低 |
| `tests/` | unit / integration / e2e 三层测试 | 高 |
| `deploy/` | Docker 与发布脚本 | 低 |
| `scripts/` | 开发、测试、工具链脚本 | 中 |
| `docs/` | 需求、架构、API、任务、测试、验收、ADR | 跟着改动走 |
| `data/` | **运行时数据**：SQLite、媒体、临时文件（git 忽略） | 从不提交 |
| `.tools/` | **本地二进制**：ffmpeg、Python venv、Wav2Lip 权重（git 忽略） | 从不提交 |

## 3. 常用命令

```bash
# 一次性准备本地工具链（链接 ffmpeg / python venv 到 .tools/）
./scripts/setup-tools.ps1          # Windows
./scripts/setup-tools.sh           # bash

# 生成静态素材（形象占位图、背景、BGM），首次运行或换机器时执行
.tools/pyenv/Scripts/python.exe backend/engines/make-assets.py
.tools/pyenv/Scripts/python.exe backend/engines/make-bgm.py

# 应用数据库迁移（启动时也会自动执行）
node scripts/migrate.mjs

# 开发（watch 模式）
./scripts/dev.ps1                  # 或 scripts/dev.sh，默认 http://127.0.0.1:8787/

# 全量校验：静态检查 + 单元 + 集成
./scripts/test.ps1                 # 或 scripts/test.sh

# 端到端（真实渲染一条 30 秒视频，耗时数分钟）
E2E=1 ./scripts/test.sh            # PowerShell: $env:E2E=1; ./scripts/test.ps1

# 备份数据库 + 媒体（可恢复，默认保留 7 份）
node scripts/backup.mjs --out ./backups --keep 7

# 健康检查（ffmpeg / db / fonts / 插图引擎 / 磁盘）
curl http://127.0.0.1:8787/api/health
```

## 4. 代码约定

- **运行时**：Node ≥ 23.6，直接运行 `.ts`（类型剥离），**没有构建步骤**。相对导入必须带 `.ts` 扩展名。
- **零运行时依赖**：不引入 npm 包。需要的能力优先用 Node 内置（`node:sqlite`、`node:http`、`node:test`、`fetch`）。引入依赖前先写 ADR。
- **前端**：原生 ES Module + 模板字符串，无框架、无打包器。新增页面在 `frontend/public/js/views/`，通过 `app.js` 的路由表挂载。
- **Python 引擎**：只依赖 Pillow / numpy；输入输出都通过 JSON spec 文件传递，不解析命令行长参数（Windows 有 32k 命令行上限）。
- **数据库**：schema 只能通过 `database/migrations/NNNN_name.sql` 变更，禁止在应用代码里建表或加列（`db.ts` 只在启动时执行迁移）。
- **错误处理**：API 层用 `fail(r, status, message)`，返回 `{ error: { message } }`；流水线里失败要写进 job 日志，不要静默吞掉。
- **中文文案**：面向用户的字符串用中文；标识符、日志键、代码注释里的技术名词用英文。

## 5. 改动流程（Definition of Done）

1. **先读**：`docs/02-architecture.md` 找到要改的模块，`docs/06-task-list.md` 确认任务与优先级。
2. **改代码**：最小改动，不顺手重构无关文件。
3. **加测试**：逻辑改动补 `tests/unit`；接口改动补 `tests/integration`；渲染改动跑一次 `E2E=1`。
4. **跑校验**：`./scripts/test.ps1` 必须全绿。
5. **更新文档**：
   - 表结构变了 → `docs/03-database-design.md` + 新迁移文件
   - 接口变了 → `docs/04-api-design.md`
   - 任务状态 → `docs/06-task-list.md`
   - 做了架构取舍 → 新增 `docs/adr/NNNN-*.md`
6. **留痕**：测试结果写进 `docs/reports/test/`，代码评审结论写进 `docs/reports/code-review/`。

一次改动没有同时更新代码、测试、文档，就视为未完成。

## 5.5 提交与发布

- **当前状态（2026-12-18）**：本地路径 `D:\workspace\git\ai\orca\devflow-ai`；远端 `origin` = <https://github.com/ym1623/devflow-ai>（`main` 分支），自动推送 hook 已恢复生效（日志 `.git/auto-push.log`）。线上运行在 <https://devflow.codit.top>（HTTP Basic Auth 保护），重新部署走 `cf.codit.top` 的 `deploy_repo`（仓库内 `deploy.sh`）。
- **自动推送脚本**：`.git/hooks/post-commit`（推送本分支）与 `.git/hooks/post-rewrite`（amend/rebase 后 `--force-with-lease`）；仅在「存在 `origin` 且当前分支有上游」时动作。
- **临时禁用自动推送**：`GIT_AUTO_PUSH_DISABLE=1 git commit ...`。
- **禁止再推**：`ym1623/aipm` 已归属 `aipm-github-intelligence` 项目，不要再往那里推。
- **CI**：`.github/workflows/ci.yml` 在新远端上 push / PR 时跑 `scripts/check.mjs` 与单元测试；集成与端到端依赖本地工具链，不在 CI 里跑（见 `docs/07-test-plan.md`）。
- **不要提交**：`data/`、`.tools/`、`*.db`、密钥；提交前确认 `git status` 里没有它们。

## 6. 禁区

- 不要提交 `data/`、`.tools/`、`*.db`、`*.log`——这些都在 `.gitignore` 里，改 .gitignore 要谨慎。
- 不要修改已应用的迁移文件；需要变更就追加新的迁移。
- 不要在渲染链路里同步等待长任务（>2 秒）；走 `queue.ts` 的任务队列，进度用 `setStage()` 上报。
- 不要在 ffmpeg 命令里手拼滤镜参数：统一走 `media.ts` 的 `filterScript()`——Windows 用 `-/filter_complex <文件>` 绕过 32k 命令行上限（需 FFmpeg 7+），Linux/macOS 内联 `-filter_complex` 以兼容 ffmpeg 5.1（该版本不识别 `-/filter_complex`）。
- 不要把密钥写进仓库：配置走 `PUT /api/settings` 存 SQLite，环境变量见 `.env.example`。

## 7. 已知陷阱

- **Windows 命令行上限**：10 分钟视频有 74 段插画，单条滤镜链会卡死；`pipeline.ts` 在插图 > 12 段时自动走分段渲染（`renderVideoSegmented`）。
- **node:sqlite 是同步 API**：不要在请求处理里做大批量写入，会阻塞事件循环。
- **Python 引擎路径**：`backend/engines/*.py` 里 `ROOT` 要向上三级才是仓库根；二进制在 `.tools/`。
- **前端缓存**：静态文件由后端直接返回，改完 CSS/JS 需要硬刷新（Ctrl+F5）。
- **任务进度**：`progress` 是 0–100 的整数，`stage` 是给用户看的中文阶段名，两者都要更新。
