# 02 · 安装与部署说明（上架版）

- **状态**：技术侧定稿（2026-12-18）
- **适用形态**：云端/服务器 Docker（推荐）、本机 Node 运行、Windows 便携 exe

## 1. 环境要求

| 形态 | 要求 |
| --- | --- |
| 云端/服务器（Docker） | Linux x64，Docker + Docker Compose 可选；开放一个 HTTP 端口；推荐 4 vCPU / 4GB 内存 / 20GB 磁盘（视频与缓存会增长） |
| 本机 | Node ≥ 23.6、FFmpeg（ffmpeg/ffprobe）、Python 3 + Pillow（手绘/动作条；BGM 另需 numpy）、中文字体（Noto CJK / 楷体等）、现代浏览器 |
| 便携 exe | Windows x64；无需安装 Node；首次启动自动下载 ffmpeg（约 80MB）；Python 3 + Pillow 建议安装（未安装时自动 pip 补装，仍无 Python 时会跳过手绘/动作条） |

## 2. 云端 / 服务器部署（推荐，Docker）

仓库根目录自带 `deploy/docker/Dockerfile` 与 `docker-compose.yml`：

```bash
git clone https://github.com/ym1623/devflow-ai.git
cd devflow-ai
cp .env.example .env
# 编辑 .env：至少配置认证相关（见 §3）与 PORT/HOST
docker compose -f deploy/docker/docker-compose.yml up -d --build
# 或直接运行仓库根目录的部署脚本（容器名 devflow-ai-app）
./deploy.sh
```

- 容器监听 `8787`；`deploy.sh` 会启动容器、等待 `/api/health` 通过，并先执行 hybrid 验证再切换到 `users` 多用户模式（详见 `docs/08-deployment.md`）。
- 持久化：`./data` 挂载到容器 `/app/data`（SQLite、media、uploads、backups、缓存）；升级/重启不丢数据。
- 镜像内置：Node 24、FFmpeg、Python 3 + Pillow、Edge TTS（pip）、espeak-ng 中文离线兜底、Noto CJK / AR PL UKai 字体、fontconfig。首次启动自动迁移数据库、写入种子并生成素材（需等待 10–60 秒，`/api/health` 200 即就绪）。

### 2.1 反向代理与 HTTPS

- 生产必须通过 HTTPS 暴露（Cloudflare 代理/隧道或 Nginx/Caddy 反代）；应用会识别 `X-Forwarded-Proto: https` 为 Cookie 加 `Secure`。
- 只需要把 `GET /api/health` 暴露给探活；在 `users` 模式下静态登录页公开，其余 API 与媒体都需要登录会话。
- 对外访问入口示例：`https://devflow.codit.top`。

## 3. 认证与管理员初始化 / 重置

认证模式由 `DEVFLOW_AUTH_MODE` 控制：`off`（本地单用户免登录）、`basic`（旧 Basic 兼容）、`hybrid`（Basic + 应用会话，过渡用）、`users`（应用会话 + RBAC，线上默认）。

```bash
# 方式 A：部署环境变量（推荐，deploy.sh / 容器启动时自动创建首个管理员）
# 在 .env 中设置：
# DEVFLOW_AUTH_MODE=users
# DEVFLOW_BOOTSTRAP_ADMIN_USER=admin
# DEVFLOW_BOOTSTRAP_ADMIN_PASS=<至少8位含字母数字的强密码，勿提交仓库>
# 若设置了旧 DEVFLOW_AUTH_USER/PASS，也会作为初始管理员回退

# 方式 B：命令行初始化（本地或 docker exec）
node scripts/create-admin.mjs --username admin --password 'StrongPass123' --role admin

# 忘记密码 / 重置（推荐用环境变量，避免出现在命令历史）
docker exec -e NEW_ADMIN_PASSWORD='StrongPass123' devflow-ai-app \
  node scripts/create-admin.mjs --username admin --reset --password-env NEW_ADMIN_PASSWORD
```

- 角色：`admin`（全部权限 + 用户管理 + 全局设置）、`editor`（内容/渲染/发布台等写权限，不能管用户/改全局设置）、`viewer`（只读）。在「用户管理」页面可创建、停用、删除、重置密码。
- 安全：scrypt 强哈希（N=16384/r=8/p=1，随机盐）；登录 Cookie `HttpOnly; SameSite=Lax; Secure(HTTPS)`；会话默认 168 小时过期、24 小时空闲超时；登录失败默认 5 次/15 分钟锁定 15 分钟；所有会话写请求校验 `X-CSRF-Token` 与 `Origin`；每次登录签发新会话防固定；错误不泄露内部信息；500 只记录服务端日志。
- 首次登录后请在「用户管理」中修改管理员密码并创建所需编辑/查看账号；旧 Basic 凭据只作为初始化来源，不再作为公网保护。

## 4. 本机运行（个人作者）

```bash
# 准备工具链（Windows PowerShell / bash 均有脚本）
./scripts/setup-tools.ps1   # 或 ./scripts/setup-tools.sh
# 启动（默认 http://127.0.0.1:8787/，默认 off 本地单用户模式）
node backend/src/server.ts
# 或开发 watch
./scripts/dev.ps1           # 或 ./scripts/dev.sh
```

- 首次运行自动：数据库迁移（`database/migrations/`）、写入形象/音色/示例项目种子、生成素材、启动任务队列。
- 需要多用户时在 `.env` 或环境变量设置 `DEVFLOW_AUTH_MODE=users` 并初始化管理员。

## 5. Windows 便携 exe

```bash
# 构建机（Node ≥ 23.6，仅构建期需要 devDependency postject）
npm install
node scripts/build-portable.mjs
# 产物：dist/devflow-ai-win32-x64.exe（约 94MB）
```

双击运行：首启解压到 `%USERPROFILE%\.devflow-ai\app-<hash>/`，数据在 `%USERPROFILE%\.devflow-ai\data/`；未检测到 ffmpeg 时自动下载并解压到 `tools/ffmpeg`；检测 Python 3 + Pillow，缺 Pillow 尝试 `pip install --user pillow numpy`。环境变量：`DEVFLOW_HOME`、`DEVFLOW_OPEN_BROWSER=0`、`FFMPEG_PATH`、`VOICESTAGE_PYTHON`、`DEVFLOW_AUTO_INSTALL_PYTHON=0`。详见 `docs/12-packaging.md`。

## 6. 备份、监控与告警

- 每日 03:17（服务器 root cron，由 `deploy.sh` 安装）：`scripts/ops/offsite-backup.mjs` 调容器内 `scripts/backup.mjs`（`VACUUM INTO` 快照 + media/uploads）→ `openssl enc -aes-256-cbc -pbkdf2 -iter 200000` 加密 → 推送到私有 GitHub 仓库 `ym1623/devflow-backups`（保留 7 份；复用已克隆对象库并创建有界 orphan snapshot，避免每次重传全部归档；clone 超时 240s×2 次、push 超时 300s，失败时 deploy.sh 保留并打印 offsite 完整 JSON 错误）→ 解密最新归档做真实恢复演练（SQLite integrity、行数、migrations、文件数比对）。
- 每 10 分钟：`docker exec devflow-ai-app node /app/scripts/ops/monitor.mjs` 检查 `/api/health`、磁盘（<5GB 或 <3%）、近 30 分钟失败任务、TTS 降级/不可用；告警到 ntfy topic（服务器 `.env` 中 `DEVFLOW_ALERT_NTFY_TOPIC`）与现有飞书应用（`/root/.config/feishu.json` 只读挂载），日志在 `data/ops-monitor.log`；备份日志 `data/ops-backup.log`。
- 手工恢复：取最新 `.tar.gz.enc` → `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in <enc> -out restore.tar.gz -pass env:DEVFLOW_BACKUP_PASSPHRASE` → `tar -xzf` → 停服 → 回填 `voicestage.db`/`media`/`uploads` 到 `data/` → 删除旧 `-wal`/`-shm` → 启动服务并核对项目/成片。详见 `docs/10-commercial-readiness.md` §5.1。
- 费用：GitHub 私有仓库 + ntfy.sh + 现有飞书 + 自有服务器，增量 ¥0/月；无付费云服务依赖。

## 7. 升级与卸载

- 升级：拉取新代码/镜像重新部署；数据库迁移只增不改、启动自动执行，不删数据；部署脚本保留上一镜像，认证/健康验证失败自动回滚到受保护模式。
- 卸载：停容器并删除容器/镜像；`data/` 与异地加密备份按需保留或删除；便携版删除 exe 与 `%USERPROFILE%\.devflow-ai`。

## 8. 快速自检

```bash
curl -s https://<你的域名>/api/health        # 200 ok:true；db/fonts/illustration/disk/tts 均 ok
curl -s -o /dev/null -w '%{http_code}\n' https://<你的域名>/api/projects  # users 模式未登录应为 401
# 登录页 https://<你的域名>/ 应返回 200 HTML
# 使用管理员账号登录 → 工作台/作品库/创建/渲染/播放/图文版/发布包/用户管理
```
