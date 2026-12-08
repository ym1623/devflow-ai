# ADR-0003 · 仓库布局：源码、引擎、二进制、数据

- **状态**：已采纳
- **日期**：2026-12-08

## 背景

工程化重构时，代码从「一个 `server/` + 一个 `web/` + 一个 `tools/` 混在一起」变成按职责分层的目录。需要决定三件事的归属：

1. Python 媒体引擎（源码，需要版本管理）；
2. ffmpeg、Python venv、Wav2Lip 权重（二进制，几十到几百 MB，不能进库）；
3. 运行时数据（SQLite、成片、临时文件）。

## 决策

| 内容 | 位置 | 版本管理 |
| --- | --- | --- |
| Python 引擎（`*.py`） | `backend/engines/` | ✅ 提交 |
| 手绘风格文本资产 | `backend/skills/` | ✅ 提交 |
| 二进制工具链 | `.tools/`（`ffmpeg/`、`pyenv/`、`wav2lip/`） | ⛔ 忽略 |
| 运行时数据 | `data/`（库、媒体、临时） | ⛔ 忽略 |
| schema | `database/migrations/*.sql` | ✅ 提交 |
| 种子数据 | `database/seeds/*.json` | ✅ 提交 |

约定：

- 引擎通过 `config.ts` 暴露的 `ENGINE_DIR` 定位，不写死相对路径；引擎内 `ROOT` 取「脚本所在目录向上三级」= 仓库根。
- 引擎必须感知 `VOICESTAGE_DATA` 与 `VOICESTAGE_TOOLS`，与服务的路径语义保持一致。
- 首次启动时 `ensureArtwork()` 调用引擎把缺失的静态素材生成到数据目录，仓库里不存 PNG。
- `scripts/setup-tools.ps1` / `.sh` 负责把外部工具链**链接**（junction/软链）到 `.tools/`，可重复执行。

## 理由

1. **引擎是源码，不是依赖**：它和 `content.ts` 的规划逻辑强耦合（场景 id、表情名、rig sidecar 格式），必须一起评审、一起回滚。
2. **二进制不进库**：400MB 的 ffmpeg + venv 会让克隆、diff、备份都变慢；且不同平台需要不同构建。
3. **数据与代码分离**：`data/` 可随意删除重建（代价是重渲染），代码目录保持干净，便于「删库重来」这种常见操作。
4. **迁移可追溯**：schema 只有 SQL 文件一个来源，评审时看 diff 就知道改了什么。

## 后果

**正面**：克隆体积小；CI 不需要预装大依赖；引擎与服务同仓演进，不会版本错配。

**负面与缓解**

| 问题 | 缓解 |
| --- | --- |
| 新机器首次运行缺工具链 | `setup-tools` 一键链接；缺 ffmpeg 时 `/api/health` 明确报错，服务仍可启动 |
| 引擎内部还有 `ROOT` 计算 | 本次已统一为三级并加注释；后续新增引擎照抄模板 |
| 容器与本地路径语义不同 | Dockerfile 显式设 `VOICESTAGE_PYTHON=/usr/bin/python3`，数据走卷 |

## 替代方案

| 方案 | 不采纳原因 |
| --- | --- |
| 保留 `tools/` 目录混放源码与二进制 | 无法用 `.gitignore` 干净区分（同一目录既有 `.py` 又有 400MB 二进制） |
| 引擎做成独立 Python 包并发布 | 过度工程：只有一个消费者，且与 TS 侧强耦合 |
| 引擎用 TS 重写 | 重写 Pillow 的绘制与原图对齐成本高，且收益仅是不装 Python |
