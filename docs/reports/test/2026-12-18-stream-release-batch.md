# 2026-12-18 · stream 上架冲刺批次测试与验证记录（T-37…T-41）

- 范围：T-37 多用户认证+RBAC、T-38 本地离线 TTS 兜底、T-39 异地备份/监控告警、T-40 stream 手动上架提交包、T-41 便携版 Python/Pillow 依赖降低与平台限制记录
- 环境：Windows x64、Node v24.19、本地 `.tools`（FFmpeg + Python venv/Pillow）、Edge headless；线上服务器 Ubuntu（Docker、root、Node、Python3、openssl、git、GitHub SSH key、`/root/.config/gh/hosts.yml` token、`/root/.config/feishu.json`）
- 说明：所有测试数据使用临时目录，测试结束后清理；线上验证均来自 `cf.codit.top` deploy_repo 任务日志与公开端点探活，未虚构结果。

## 1. 静态检查与全量测试

```text
$ node scripts/check.mjs
✓ 75 modules parse

$ node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
ℹ tests 151
ℹ pass 151
ℹ fail 0
ℹ duration_ms 46342.1532
```

分层：单元 108 例 + 集成 43 例（集成含真实服务、真实 SQLite、真实渲染、真实单文件 exe 启动、认证/RBAC、TTS 降级出片）。

新增/相关测试：

| 文件 | 例数 | 内容 |
| --- | --- | --- |
| `tests/unit/auth.test.mjs` | 6 | scrypt 随机盐/非明文/校验失败；密码策略；用户 CRUD/重复/最后管理员保护；会话只存 token 哈希、过期、改密撤销；登录限流锁定/窗口/清除；CSRF/Origin/Cookie 属性；bootstrap admin 仅一次 |
| `tests/integration/auth-rbac.test.mjs` | 7 | users 模式公开/受保护边界（health/SPA 200，API/SSE/media 401 JSON 无 Basic 挑战）；管理员 bootstrap 登录、HttpOnly/SameSite/Secure（https 转发）、会话轮换；CSRF 缺失/错误/坏 Origin 403；RBAC（viewer 只读、editor 可写内容不可管用户/设置、admin 全权、最后管理员/自删保护、删除即撤销会话）；注销需 CSRF 且旧会话服务端失效；改密/管理员重置撤销会话；3 次失败后 429 + Retry-After |
| `tests/unit/tts-fallback.test.mjs` | 6 | Edge 重试后自动降级本地、状态记录；重试后成功不算降级；Linux SAPI 不可用走 espeak；无 provider 报错且状态 none；allowFallback=false 严格失败；auto 模式 Edge 不可用走本地；尝试次数配置钳制 |
| `tests/integration/tts-fallback.test.mjs` | 2 | health 暴露 local/runtime 结构；`DEVFLOW_TTS_SIMULATE_EDGE_FAILURE=1` 下真实出片 `done`，日志含降级告警/`provider=… · 尝试 2 次`/`配音引擎状态：provider=… · 重试 1 次 · 降级=是`，`/api/health.tts.runtime.degraded=true` |
| `tests/unit/ops.test.mjs` | 5 | 通用 webhook JSON 与 ntfy 投递、失败/无通道报错、topic 不回显；监控 health/磁盘/失败任务/TTS degraded、冷却/去重、新任务与健康失败再告警、dry-run 不投递、真实投递；offsite `.env` 解析/7 份轮转/gh token 提取 |
| `tests/unit/portable.test.mjs` | 5 | 原有 bundle/ZIP/ffmpeg 测试 + T-41 Python 无解释器指引、已有 Pillow 不安装、缺 Pillow 自动 pip install pillow numpy、自动安装关闭、pip 失败手动指引 |
| `tests/unit/recipe.test.mjs` 等既有 | 124 | 上一批全部用例保持通过（含 Basic 兼容 `tests/integration/auth.test.mjs`、off 本地模式 api/browser 等） |

## 2. 端到端与浏览器冒烟

```text
$ $env:E2E=1; node --test tests/e2e/render.test.mjs
✔ a project renders to a playable mp4 (103909.9466ms)
ℹ tests 1 / pass 1 / fail 0

$ node smoke_run.mjs   # tests/browser/ui-smoke.mjs + headless Edge CDP
PASS  工作台加载 — /
PASS  作品库列出项目 — 3 个入口
PASS  新建口播向导可打开
PASS  分镜逐镜可编辑 — 5 文本框 / 5 配图 / 5 选择框
PASS  分镜标签齐全 — 分镜脚本 手绘图 图文版 质检报告 发布包 任务记录
PASS  改文案→保存→落库 — 浏览器冒烟 90416
PASS  换场景重绘配图 — steps → clock
PASS  手绘图标签页有内容 — 5 张
PASS  质检标签页可渲染
PASS  设置页可打开 — 5 个开关
PASS  渲染任务入队 — job_ee8784f8b5
PASS  渲染完成 — done @ 100%
PASS  成片在浏览器里播放 — 1080x1920 40.2s readyState=4
PASS  图文版生成 — 7 页
PASS  发布包标签页可渲染
PASS  任务中心显示任务 — 2 行
PASS  无前端异常
17/17 passed
```

（冒烟前发现本机 8787 端口残留旧 Node 进程导致前端请求 `/api/auth/me` 404；清理进程后 17/17 通过，非应用缺陷。）

## 3. 截图与演示素材（T-40）

- 真实环境：临时数据目录 + `DEVFLOW_AUTH_MODE=users` + bootstrap 管理员登录；headless Edge 1440×980 实拍 8 张截图（`docs/13-stream-submission/screenshots/01-login…08-settings.png`）。
- 首轮截图发现登录页在隐藏侧栏后表单被 grid 首列压窄（约 120px），已修复 `app.js` 登录态容器布局并重拍，最终截图布局正常。
- 真实渲染演示项目（4 镜 12s 目标，720p，插画+动作条+字幕）：成片 `docs/13-stream-submission/demo/voicestage-demo.mp4`。
- ffprobe 实测：H.264 720×1280 25fps + AAC，时长 15.8s，大小 1,103,176 字节；SRT 4 条、封面 `poster.png`。

## 4. 线上部署、认证切换与运维验证

### 4.1 首次切换（T-37 / T-38）

- job `20261218-131351-937aed`（`ref=main` @ `e2d432a`，`deploy.sh`）：
  - Docker 镜像构建成功：新增 `espeak-ng` 并执行 `espeak-ng -v cmn/zh` 中文合成自检通过；
  - step 1 hybrid：Basic 保护仍在（未认证 `/api/projects` 与 `/` 均 401 Basic），用 env 管理员凭据登录成功、Cookie HttpOnly、会话无需 Basic 访问 `/api/auth/me` 与项目成功、会话注销成功；
  - step 2/3 切 users：未登录 `/api/projects` 401 JSON 且无 Basic 挑战、SPA `/` 200；管理员登录 200、HttpOnly+SameSite Cookie、`/api/auth/me` 200、项目读取 200、无 CSRF 注销 403、带 CSRF 注销 200、旧会话 401；
  - 公网核验：`/api/health` 200 `ok:true`、`db.migrations=4`；`/api/projects` 401 JSON；`/api/auth/me` 401 JSON；`/` 200 HTML。

### 4.2 运维上线验证（T-39）

- job `20261218-132333-325e2a`（`ref=main` @ `c63c5fd`）：
  - 告警实测：`docker exec ... node scripts/ops/alert.mjs --test` → `{"ok":true,"results":[{"channel":"ntfy","ok":true,"detail":"HTTP 200"},{"channel":"feishu","ok":true,"detail":"sent"}]}`；宿主机轮询 ntfy topic 确认收到 `VoiceStage 告警通道测试`；
  - 监控 dry-run：`{"checks":{"health":true,"disk":{"ok":true,"freeGb":5.47,"freePercent":3.5},"failedJobs":0,"tts":{"edge":true,"localAvailable":true,"localProvider":"espeak","degraded":false,"reason":""}}}`；
  - 首次异地备份：`devflow-backup-20261218-052404`（DB 159,744 字节 / 4 migrations / projects 3 jobs 0 publishPlans 0；media 25 文件 6,144,271 字节；uploads 0）→ 加密归档 6,111,408 字节 SHA-256 `3d6112179a97347cd7dd4fdee018ce692ff766dd1ed19113810968e0c6842f6a` → 自动创建私有仓库 `ym1623/devflow-backups`（`repoState=created`）并推送单提交 `1898dc51997ca3ef076c1002ce3e220b349f2b3b`（kept 1/7）；
  - 恢复演练（真实解密最新归档）：`integrity=ok`；migrations `0001_init,0002_project_outro,0003_content_recipe,0004_auth`；counts projects=3/jobs=0/publishPlans=0；users=1；mediaFiles=25/uploadsFiles=0，与 manifest 完全一致；
  - cron 已安装：`17 3 * * *` 每日备份、`*/10 * * * *` 监控；
  - 公网：`/` 200、`/api/health` 200。
- 费用：新增 GitHub 私有仓库、ntfy.sh、复用现有飞书应用与服务器磁盘，增量 **¥0/月**；未开通任何付费云资源（服务器根盘当前已用约 96%、剩余约 5.4GB，已纳入磁盘告警阈值 5GB/3%）。
- 最终部署 job `20261218-135007-9c6c63`（`ref=main` @ `3cec380`）：hybrid→users 验证通过、登录页布局修复上线、告警再次实测 ntfy HTTP 200 + 飞书 sent 且 ntfy 轮询确认；首次备份后再跑一次：`repoState=exists`、commit `6a2004d6f4a01704c70e0032938089171e9626df`、保留 2/7、恢复演练 integrity=ok 且计数/媒体文件全匹配；公网 `/api/health` 200 `ok:true`、`/api/projects` 401 JSON、`/` 200 HTML。

### 4.3 同时确认的 T-38 线上状态

- 线上 Docker 镜像含 `espeak-ng`，监控 dry-run 显示 `tts.local.available=true`、`provider=espeak`；`/api/health` 含 `tts.local`/`tts.runtime`/`retries` 字段；
- 本地 Windows 集成测试通过 `DEVFLOW_TTS_SIMULATE_EDGE_FAILURE=1` 验证 Edge 失败重试后降级本地并完成真实出片。

## 5. 结论

- T-37…T-41 全部完成并验证；check/unit/integration/E2E/浏览器冒烟全绿；线上已切换到多用户认证+RBAC，备份/恢复/告警/监控/cron 已实际生效。
- 未验证/未完成项已如实记录：macOS 签名公证、Linux 桌面便携 ffmpeg 下载路径（服务器 Linux 容器侧 espeak-ng 已验证）；便携版未内置 Python；Docker 默认未装 numpy（BGM 跳过）；stream 平台后台实名/客服邮箱/类目/结算为唯一外部依赖。
