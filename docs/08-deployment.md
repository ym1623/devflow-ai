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
| `VOICESTAGE_LOG` | 空 | `1` 打印结构化 JSON 日志：HTTP 请求（`kind:"http"`）、任务（`kind:"job"`）、启动恢复/清理（`kind:"recovery"` / `"cleanup"`）、优雅停机（`kind:"shutdown"`） |
| `VOICESTAGE_TMP_TTL_HOURS` | `24` | 启动清理 `data/tmp` 中超过该小时数的临时目录 |
| `DEVFLOW_MIN_FREE_MB` | `500` | `/api/health` 要求数据盘至少剩余的 MB，低于则返回 503 |
| `DEVFLOW_PROBE_TTL_MS` | `30000` | `/api/health`、`/api/bootstrap` 中 FFmpeg/Edge/2D 动画/实时引擎/字体探测的缓存 TTL（毫秒）；`0` 关闭缓存、每次实时探测 |
| `DEVFLOW_PERF_ROUNDS` / `DEVFLOW_PERF_PUBLIC_BASE` | `5` / `https://devflow.codit.top` | `deploy.sh` 末尾用 `scripts/ops/perf-probe.mjs` 记录本地 `127.0.0.1:$APP_PORT` 与公网端点延迟（只输出统计，不打印凭据/Cookie）；`DEVFLOW_PERF_PUBLIC_BASE=none` 跳过公网 |
| `DEVFLOW_SEGMENT_CONCURRENCY` | `2–3`（按 CPU 数） | 长视频分段渲染并行 ffmpeg 数（1–4）；`1` 关闭并行 |
| `DEVFLOW_TTS_EDGE_ATTEMPTS` | `2` | Edge TTS 最大尝试次数（含 1 次重试，1–5）；全部失败后降级本地离线 TTS |
| `ESPEAK_NG_PATH` / `DEVFLOW_ESPEAK_VOICE` | 自动探测 / `cmn` | Linux 离线兜底 espeak-ng 二进制路径与中文语音（最好保留默认；失败会自动回退 `zh`） |
| `DEVFLOW_TTS_SIMULATE_EDGE_FAILURE` | 空 | 设为 `1` 模拟 Edge 故障，仅用于降级演练/测试 |
| `VOICESTAGE_BACKUP_DIR` | `$VOICESTAGE_DATA/backups` | `scripts/backup.mjs` 默认输出目录（在数据卷内，可用 `--out` 覆盖） |
| `VOICESTAGE_BACKUP_KEEP` | `7` | 备份默认保留份数（可用 `--keep` 覆盖） |
| `DEVFLOW_AUTH_MODE` | 未设置时：无认证=off，有 Basic 凭据=basic；线上 deploy.sh 默认目标 users | 认证模式：`off` / `basic` / `hybrid` / `users`（多用户会话 + RBAC） |
| `DEVFLOW_AUTH_USER` | 空 | 旧版 HTTP Basic Auth 用户名；也作为初始管理员用户名回退（与 `DEVFLOW_AUTH_PASS` 同时设置才启用 Basic） |
| `DEVFLOW_AUTH_PASS` | 空 | 旧版 HTTP Basic Auth 密码；也作为初始管理员密码回退（仅哈希入库） |
| `DEVFLOW_BOOTSTRAP_ADMIN_USER` / `DEVFLOW_BOOTSTRAP_ADMIN_PASS` | 回退 `DEVFLOW_AUTH_*` | 数据库无用户时自动创建的管理员凭据（不改已有用户密码；重置用 `scripts/create-admin.mjs --reset`） |
| `DEVFLOW_SESSION_HOURS` / `DEVFLOW_SESSION_IDLE_HOURS` | `168` / `24` | 会话绝对有效期与空闲超时（小时）；测试可用 `DEVFLOW_SESSION_TTL_SECONDS` / `DEVFLOW_SESSION_IDLE_SECONDS` |
| `DEVFLOW_LOGIN_MAX_ATTEMPTS` / `DEVFLOW_LOGIN_WINDOW_MINUTES` / `DEVFLOW_LOGIN_LOCK_MINUTES` | `5` / `15` / `15` | 登录失败限流窗口与锁定时长 |
| `DEVFLOW_COOKIE_SECURE` | 自动（`X-Forwarded-Proto: https` 时 Secure） | 强制 Cookie Secure：`1` 开 / `0` 关 |
| `DEVFLOW_ALERT_NTFY_TOPIC` | deploy.sh 首次自动生成并写入服务器 `.env` | ntfy.sh 告警 topic（不入库；运维在 ntfy App/网页订阅该 topic）；也可设 `DEVFLOW_ALERT_WEBHOOK` 接通用 JSON webhook |
| `DEVFLOW_NTFY_SERVER` | `https://ntfy.sh` | 自建 ntfy 时覆盖 |
| `DEVFLOW_FEISHU_CONFIG` | deploy.sh 自动挂载 `/app/config/feishu.json`（只读） | 存在 `/root/.config/feishu.json` 时复用现有飞书应用发送告警 |
| `DEVFLOW_BACKUP_PASSPHRASE` | deploy.sh 首次自动生成并写入服务器 `.env` | 异地备份加密口令（AES-256-CBC/PBKDF2 200k）；丢失将无法解密旧备份，需另行妥善保管 |
| `DEVFLOW_BACKUP_REPO` / `DEVFLOW_OFFSITE_KEEP` | `ym1623/devflow-backups` / `7` | 私有 GitHub 异地备份仓库与保留份数（首次由服务器现有 gh token 自动创建） |
| `DEVFLOW_ALERT_DISK_FREE_GB` / `DEVFLOW_ALERT_DISK_FREE_PERCENT` | `5` / `3` | 监控磁盘告警阈值 |
| `DEVFLOW_ALERT_JOB_LOOKBACK_MINUTES` / `DEVFLOW_ALERT_TTS_LOOKBACK_MINUTES` | `30` / `30` | 失败任务与 TTS 降级告警回看窗口 |
| `DEVFLOW_AUTH_PASS` | 空 | HTTP Basic Auth 密码；两者都为空时保持本地无认证模式 |

## 3. Docker

```bash
cd deploy/docker
docker compose up -d --build
# → http://127.0.0.1:8787/
```

- 镜像基于 `node:24-bookworm-slim`，安装系统 ffmpeg、python3-pil、Noto CJK 字体、`espeak-ng`（Linux 本地离线 TTS 兜底，约增加 15–25 MB）以及 `edge-tts`（pip3 装进系统 Python，供配音使用）；构建期会执行 `espeak-ng -v cmn/zh` 中文合成自检。
- 数据存于命名卷 `devflow-data`（挂到 `/app/data`）。
- 渲染是 CPU 密集型，`compose` 里限制 4 核，避免占满宿主。
- 容器内使用系统 Python：`VOICESTAGE_PYTHON=/usr/bin/python3`。

发布：`./deploy/scripts/release.sh`（构建并跑测试），`REGISTRY=… ./deploy/scripts/release.sh --push` 推送。

### 3.1 便携单文件版（免装 Node）

面向非开发用户：`npm install && node scripts/build-portable.mjs` 生成 `dist/devflow-ai-<platform>-<arch>[.exe]`，双击即可启动，数据保存在 `~/.devflow-ai/data`，首启自动解压应用并下载 ffmpeg。构建期仅使用 devDependency `postject`；运行时仍零 npm 依赖。详见 `docs/12-packaging.md` 与 `docs/adr/0004-portable-build.md`。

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

### 5.1 备份与恢复

```bash
node scripts/backup.mjs --out ./backups --keep 7
```

备份生成 `backups/devflow-backup-YYYYMMDD-HHMMSS/`，包含经 `PRAGMA integrity_check` 校验的 `voicestage.db`（`VACUUM INTO` 一致性快照，服务运行中也可执行）、`media/`、`uploads/`（若存在）与 `manifest.json`（大小、sha256、迁移列表、表行数、恢复提示）。写入先落在 `.tmp-*` 暂存目录，全部成功后原子改名；失败无残留。恢复步骤见 `docs/03-database-design.md` §6 与 `docs/10-commercial-readiness.md` §3.2。

### 5.2 优雅停机与启动清理

- 收到 SIGINT / SIGTERM 时：停止接收新连接、取消当前渲染任务（在下一个检查点退出）、等待队列在超时内收敛（默认 5 秒上限）、实时演播室子进程退出、执行 `PRAGMA wal_checkpoint(TRUNCATE)` 并关闭 SQLite，最后以退出码 0 结束。数据写入均为同步 SQLite，停服不丢已完成的写入。
- 启动时把上次进程遗留的 `running` / `queued` 任务标为 `interrupted` 并释放项目（见 T-32），同时清理 `data/tmp` 中超过 `VOICESTAGE_TMP_TTL_HOURS` 的目录，以及 `data/cache/motion/.tmp-*` 崩溃残留。
- Docker 的 `HEALTHCHECK` 与 `deploy.sh` 的 `curl -fsS http://127.0.0.1:$APP_PORT/api/health` 都以 HTTP 200 判定健康；任一关键检查（ffmpeg / db / fonts / illustration / disk）失败时该端点返回 503。

### 5.3 健康检查

`GET /api/health` 返回 `ok`、`ffmpeg`、`db`（迁移数）、`fonts`（解析出的字幕字体族与文件）、`illustration`（Python/Pillow 引擎）、`disk`（数据盘剩余空间，阈值 `DEVFLOW_MIN_FREE_MB`）、`tts`、`llm`、`queue`；`/api/bootstrap` 的 `health` 复用同一套检查。字段说明见 `docs/04-api-design.md` §2。

## 6. 升级

```bash
git pull
node scripts/migrate.mjs --check   # 确认迁移清单
./scripts/test.ps1
restart service                    # 启动时会自动应用新迁移
```

迁移只增不改，回滚代码不需要回滚数据库；如需回滚数据，用备份文件替换（见备份章节）。

### 6.0 部署后容器真实渲染烟测

需要验证容器媒体工具链（FFmpeg/Python/字体）时可使用专用部署脚本：

```bash
# deploy_repo(..., deploy_script='scripts/ops/deploy-with-render-smoke.sh')
```

它先执行 `deploy.sh`，成功后在新容器内运行 `node /app/scripts/ops/render-smoke.mjs --duration 30`：用容器内管理员凭据登录本地 API，新建独立验证项目并渲染一条 ≥15 秒成片，轮询到 `done` 后校验时长/文件大小/可访问性并打印 job id。脚本不修改既有项目、不打印凭据；常规部署仍直接用 `deploy.sh`。

### 6.1 异地备份与监控告警（T-39）

- `deploy.sh` 自动在服务器 `.env` 生成 `DEVFLOW_ALERT_NTFY_TOPIC` 与 `DEVFLOW_BACKUP_PASSPHRASE`（只写服务器 `.env`，不打印、不入库），并把 `/root/.config/feishu.json` 只读挂载为 `/app/config/feishu.json`。
- 定时任务（deploy.sh 幂等安装到 root crontab，保留原有任务）：
  - 每日 03:17：`/usr/bin/node /root/data/devflow-ai/scripts/ops/offsite-backup.mjs --app-dir /root/data/devflow-ai`，日志 `data/ops-backup.log`；
  - 每 10 分钟：`/usr/bin/docker exec devflow-ai-app node /app/scripts/ops/monitor.mjs`，日志 `data/ops-monitor.log`。
- 备份内容：容器内 `VACUUM INTO` 一致性 SQLite 快照 + `media/` + `uploads/`；`openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000` 加密后推到私有 GitHub 仓库 `ym1623/devflow-backups`，单提交保留最近 7 份（孤儿分支强制推送，体积有界）。
- 恢复演练：每次备份后自动解密最新归档到临时目录，校验 SQLite `integrity_check=ok`、任务/项目/发布计划行数与 manifest 一致、migrations 一致、media/uploads 文件数一致；任一步失败发送告警并以非 0 退出。
- 监控：`/api/health`、磁盘剩余（默认 <5GB 或 <3%）、近 30 分钟失败任务、TTS 降级/不可用；带冷却与任务去重，状态存 `data/ops-monitor-state.json`。
- 告警通道：ntfy.sh（免费，topic 保存在服务器 `.env`，运维在 ntfy App 订阅）为主，复用现有飞书应用配置为第二通道；`scripts/ops/alert.mjs --test` 做真实投递验证。
- 费用：新增 GitHub 私有仓库（免费额度内）、ntfy.sh 公共服（免费）、复用现有飞书应用与服务器磁盘，**增量费用 ¥0/月**；当前无付费云资源开通。若后续媒体备份超过 GitHub 仓库免费建议容量，再评估 Cloudflare R2（预估 $0.015/GB/月）或 Backblaze B2；服务器根盘当前已用 96%（约 7.2GB 可用），已纳入磁盘告警阈值观察。

## 7. 故障排查

| 现象 | 排查 |
| --- | --- |
| 页面空白 | 看 `/api/health`；确认 `frontend/public/index.html` 存在；硬刷新 |
| 渲染立刻失败 | 任务中心看 `error`；常见原因：缺形象素材（跑一次启动）、缺 ffmpeg |
| `spawn ENAMETOOLONG` | 插图段数过多未走分段渲染；确认 `pipeline.ts` 的分段阈值 |
| FFmpeg 卡住、内存暴涨 | 单条滤镜链过长；改用分段渲染 |
| 配音报 edge-tts 错误 | 网络问题；默认重试 1 次后自动降级本地离线 TTS（Windows SAPI / Linux espeak-ng），任务日志有 warn 与 `配音引擎状态`，`/api/health.tts.runtime.degraded` 为 true |
| 字幕不显示中文 | 字体缺失；`backend/src/fonts.ts` 按环境自动解析 Windows（微软雅黑）/ macOS（苹方）/ Linux（Noto CJK、文泉驿、AR PL UKai），容器内已装 `fontconfig` + `fonts-noto-cjk` + `fonts-arphic-ukai` 并执行 `fc-cache -f`；也可用 `DEVFLOW_FONT` / `DEVFLOW_FONT_FAMILY` 显式指定 |
| 任务一直 `queued` | 队列被前一个任务占用（并发为 1），在任务中心看当前 active job |
| 端口占用 | 改 `PORT`，或关掉旧的 node 进程 |

## 8. 安全说明

- 默认只监听 `127.0.0.1`，不对外暴露。
- 本地默认 `off` 单用户模式（无登录）；需要多用户时设置 `DEVFLOW_AUTH_MODE=users` 并通过 `node scripts/create-admin.mjs` 初始化管理员。**不要把未加认证的服务直接暴露到公网**。
- 多用户模式（`users`）：登录、会话 Cookie（HttpOnly + SameSite=Lax + HTTPS 时 Secure）、CSRF 头、登录限流、RBAC（admin/editor/viewer）；静态登录页与 `/api/health` 公开，其余 API/媒体需要会话。详见 `adr/0005-auth-rbac.md` 与 `docs/04-api-design.md`。
- 旧 `basic`/`hybrid` 模式仍保留 Basic Auth；`hybrid` 同时接受应用会话，用于平滑迁移验证。
- 管理员初始化与重置：

```bash
# 首次初始化（数据库无用户时启动也会自动读取 DEVFLOW_BOOTSTRAP_ADMIN_* / DEVFLOW_AUTH_* 创建）
node scripts/create-admin.mjs --username admin --password 'StrongPass123' --role admin

# 忘记密码 / 恢复（推荐用环境变量避免命令行历史；容器内同理加 docker exec devflow-ai-app）
docker exec -e NEW_ADMIN_PASSWORD='StrongPass123' devflow-ai-app \
  node scripts/create-admin.mjs --username admin --reset --password-env NEW_ADMIN_PASSWORD
```

- 旧部署从 Basic 平滑迁移：`deploy.sh` 默认目标模式 `users`，会先用 `hybrid` 启动（外部 Basic 仍在）并通过 `scripts/verify-auth-deploy.mjs --mode hybrid` 验证应用会话，再切到 `users` 用 `--mode users` 验证登录/401/CSRF/注销；任一步失败自动回滚上一镜像或以 hybrid 容器兜底，不删数据、不锁死。初始管理员账号密码取自服务器 `.env` 中现有 `DEVFLOW_AUTH_USER/PASS`（或 `DEVFLOW_BOOTSTRAP_ADMIN_*`），建议登录后重置。
- 公网部署（如 `https://devflow.codit.top`）当前使用 `DEVFLOW_AUTH_MODE=users`：多用户会话（scrypt 强哈希、HttpOnly/SameSite/Secure Cookie、CSRF、登录限流）+ RBAC 替代 Basic Auth，静态登录页与 `/api/health` 公开，其余 API、媒体与 SSE 需登录；`deploy.sh` 会先以 `hybrid`（保留旧 Basic 保护）验证应用登录/会话再切到 `users` 并再次验证，失败自动回滚。旧 `DEVFLOW_AUTH_USER` + `DEVFLOW_AUTH_PASS` 仅作为 `basic`/`hybrid` 兼容与初始管理员凭据来源保留在服务器 `.env`（不入库、不提交），不再作为 `users` 模式的公网保护。
- 密钥（LLM API Key）保存在 SQLite 的 `settings` 表，不写入仓库；`.env` 已在 `.gitignore`。
