# 08 · 部署

## 1. 本地运行（推荐给个人作者）

前置：Node ≥ 23.6、FFmpeg、Python 3 + Pillow。三者都可以用本仓库的脚本从零准备。

```bash
git clone <repo> devflow-ai && cd devflow-ai

# 1) 链接本地工具链到 .tools/（已有 ffmpeg/pyenv 时可指定来源目录）
./scripts/setup-tools.ps1          # Windows
./scripts/setup-tools.sh /path/to/tools

# 2) 启动（会自动建库、跑迁移、写种子、生成静态素材）
./scripts/dev.ps1                  # 或 scripts/dev.sh
# → http://127.0.0.1:8787/
```

首次启动会做的事（都在 `data/` 内，不污染仓库）：

1. 建目录与 SQLite 库，执行 `database/migrations/*.sql`
2. 写入种子形象、音色与示例项目（`database/seeds/*.json`）
3. 生成形象 PNG、背景、BGM（调用 `backend/engines/make-assets.py`、`make-bgm.py`）

任一步失败都会在控制台打印原因，服务仍会启动（失败的部分功能不可用，例如缺 ffmpeg 则不能渲染）。

## 2. 环境变量

见 `.env.example`。全部有默认值，通常不需要改。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `PORT` | `8787` | 监听端口 |
| `HOST` | `127.0.0.1` | 监听地址（容器内用 `0.0.0.0`） |
| `VOICESTAGE_DATA` | `./data` | 数据根目录（库 + 媒体） |
| `VOICESTAGE_DB` | `$DATA/voicestage.db` | 指定库文件 |
| `VOICESTAGE_TOOLS` | `./.tools` | 二进制根目录 |
| `VOICESTAGE_PYTHON` | `.tools/pyenv/...` | Python 解释器 |
| `FFMPEG_PATH` / `FFPROBE_PATH` | `.tools/ffmpeg/...` | 显式指定可执行文件 |
| `VOICESTAGE_LOG` | 空 | `1` 打印结构化 JSON 日志：HTTP 请求（`kind:"http"`）、任务开始/完成/失败（`kind:"job"`）与启动恢复（`kind:"recovery"`） |
| `DEVFLOW_AUTH_USER` | 空 | HTTP Basic Auth 用户名；与 `DEVFLOW_AUTH_PASS` 同时设置才启用 |
| `DEVFLOW_AUTH_PASS` | 空 | HTTP Basic Auth 密码；两者都为空时保持本地无认证模式 |

## 3. Docker

```bash
cd deploy/docker
docker compose up -d --build
# → http://127.0.0.1:8787/
```

- 镜像基于 `node:24-bookworm-slim`，安装系统 ffmpeg、python3-pil、Noto CJK 字体，以及 `edge-tts`（pip3 装进系统 Python，供配音使用）。
- 数据存于命名卷 `devflow-data`（挂到 `/app/data`）。
- 渲染是 CPU 密集型，`compose` 里限制 4 核，避免占满宿主。
- 容器内使用系统 Python：`VOICESTAGE_PYTHON=/usr/bin/python3`。

发布：`./deploy/scripts/release.sh`（构建并跑测试），`REGISTRY=… ./deploy/scripts/release.sh --push` 推送。

## 4. 端口

| 端口 | 用途 |
| --- | --- |
| 8787 | 主服务（API + 前端 + 媒体） |
| 8802 | 实时演播室（本地 Wav2Lip 服务，按需启动，仅本机） |
| 8891 / 8892 | 测试用（集成 / 端到端），可用环境变量改 |

## 5. 目录与数据生命周期

```
data/
├── voicestage.db            # 库（WAL，伴生 -wal/-shm）
├── media/
│   ├── avatars/             # 形象图（自动生成 + 上传）
│   ├── backgrounds/         # 背景模板
│   ├── bgm/                 # 背景音乐
│   └── projects/<id>/       # 成片、字幕、封面、插图、图文版
├── uploads/                 # 用户上传
├── cache/motion/<key>/      # 无角色底板 + 36 帧动作条缓存（可安全清空）
└── tmp/<project>-<job>/     # 渲染中间产物，可定期清理
```

- `data/tmp` 可安全清空（渲染中不要删）。
- 删除项目会删 `media/projects/<id>`；库里的行随之删除。
- 备份见 `03-database-design.md` §6。

## 6. 升级

```bash
git pull
node scripts/migrate.mjs --check   # 确认迁移清单
./scripts/test.ps1
restart service                    # 启动时会自动应用新迁移
```

迁移只增不改，回滚代码不需要回滚数据库；如需回滚数据，用备份文件替换（见备份章节）。

## 7. 故障排查

| 现象 | 排查 |
| --- | --- |
| 页面空白 | 看 `/api/health`；确认 `frontend/public/index.html` 存在；硬刷新 |
| 渲染立刻失败 | 任务中心看 `error`；常见原因：缺形象素材（跑一次启动）、缺 ffmpeg |
| `spawn ENAMETOOLONG` | 插图段数过多未走分段渲染；确认 `pipeline.ts` 的分段阈值 |
| FFmpeg 卡住、内存暴涨 | 单条滤镜链过长；改用分段渲染 |
| 配音报 edge-tts 错误 | 网络问题；已自动重试一次并回退 SAPI，日志有 warn |
| 字幕不显示中文 | 字体缺失；`backend/src/fonts.ts` 按环境自动解析 Windows（微软雅黑）/ macOS（苹方）/ Linux（Noto CJK、文泉驿、AR PL UKai），容器内已装 `fontconfig` + `fonts-noto-cjk` + `fonts-arphic-ukai` 并执行 `fc-cache -f`；也可用 `DEVFLOW_FONT` / `DEVFLOW_FONT_FAMILY` 显式指定 |
| 任务一直 `queued` | 队列被前一个任务占用（并发为 1），在任务中心看当前 active job |
| 端口占用 | 改 `PORT`，或关掉旧的 node 进程 |

## 8. 安全说明

- 默认只监听 `127.0.0.1`，不对外暴露。
- 本地单用户模式没有登录与权限体系（见 `adr/0002-auth-design.md`）：**不要把未加认证的服务直接暴露到公网**。需要远程访问时用反向代理 + 认证，或 SSH 隧道。
- 公网部署（如 `https://devflow.codit.top`）必须设置 `DEVFLOW_AUTH_USER` + `DEVFLOW_AUTH_PASS`（写在服务器上的 `.env`，不入库、不提交）：容器启动后除 `GET /api/health` 外的所有页面、API、媒体与 SSE 都要求 HTTP Basic Auth，凭据校验使用 `timingSafeEqual`。`deploy.sh` 会在 `.env` 存在时自动 `--env-file` 传入容器。
- 密钥（LLM API Key）保存在 SQLite 的 `settings` 表，不写入仓库；`.env` 已在 `.gitignore`。
