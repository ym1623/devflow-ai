# 2026-12-18 · stream 上架冲刺批次代码评审（T-37…T-41）

- 结论：**通过**。运行时仍零 npm 依赖；迁移只增不改（新增 `0004_auth.sql`）；151 例测试全绿；线上平稳从 Basic 切到多用户认证并完成备份/恢复/告警实测。

## T-37 多用户认证 + RBAC

- 数据模型：`users`（唯一小写用户名、scrypt 强哈希、角色/状态）、`sessions`（仅存 token 的 SHA-256 + CSRF token + 过期/最后活跃）、`login_attempts`（按 IP+用户名的失败窗口/锁定）；无明文密码或 token。
- 密码：Node 内置 `crypto.scrypt`，N=16384/r=8/p=1、16 字节随机盐、64 字节派生、`timingSafeEqual`；未知用户也跑等价 scrypt（防时序枚举）；统一错误「用户名或密码错误」；500 只返回通用文案。
- 会话/Cookie：随机 32 字节 token、HttpOnly/SameSite=Lax/Path=/、HTTPS 或 `X-Forwarded-Proto: https` 时 Secure、默认 168h 绝对过期 + 24h 空闲、每次登录新 token（防固定）、注销/改密/重置/停用/删除撤销会话。
- 授权：请求入口统一解析上下文；`/api/users*` 与 `PUT /api/settings` 仅 admin；其他写接口默认 admin/editor；所有业务 GET 对已认证角色开放；SSE 与 `/media` 需认证；静态登录页公开仅 `users` 模式。
- CSRF：会话来源的所有写请求校验 `X-CSRF-Token` 与同源 `Origin`；登录/注销/改密同样做 Origin/CSRF；Basic 来源不受 Cookie CSRF 影响。
- 限流：默认 5 次失败/15 分钟锁定 15 分钟，429 + Retry-After；成功清除；测试可配置并可验证。
- 平滑切换：`deploy.sh` 在目标 users 时先启动 hybrid（保留 Basic），用容器内 `verify-auth-deploy.mjs --mode hybrid` 验证登录/会话/RBAC 后才切 users 并再次验证 401/CSRF/注销；任一步失败回滚上一镜像或恢复 hybrid 容器，不删数据、不锁死。管理员初始化支持 env bootstrap 与 `scripts/create-admin.mjs --reset`。
- 前端：登录页、登录态布局、会话过期事件、退出按钮、管理员用户管理页（创建/编辑角色状态/重置密码/删除）、按角色隐藏导航与写入口；本地 off 模式 `/api/auth/me` 返回本地管理员，保持免登录体验。
- 评审发现与修正：CSRF 缺失最初返回「权限不足」，已修正为「CSRF 校验失败」；登录页隐藏侧栏后 grid 首列压窄表单，已改为 `display:block` 并重拍截图。
- 限制（已文档化）：单工作区共享数据，无按项目隔离/多租户；无自助注册/邮件找回/MFA/SSO；支付/席位计费后置。

## T-38 本地离线 TTS 兜底

- Edge 重试次数可配（默认 2 次尝试/1 次重试，最多 5），失败自动按 SAPI（Windows）→ espeak-ng（Linux/容器）兜底；可关闭 fallback 严格失败。
- `synthesize()` 返回 provider/attempts/retries/degraded/fallbackReason 并维护进程内运行状态；任务日志逐镜记录并在配音阶段后汇总 `配音引擎状态`，JSON done 日志附 `tts` 字段；`/api/health` 保留 `edge/sapi` 兼容字段并新增 `local/runtime/retries`。
- Docker 安装 `espeak-ng` 并在构建期做中文合成自检；镜像增量约 15–25MB；GPL-3.0 已登记（独立进程、未修改发行版包）。
- `DEVFLOW_TTS_SIMULATE_EDGE_FAILURE` 仅用于故障演练/测试，默认关闭。
- 限制：espeak-ng 音质机械；运行态状态为进程内，重启清空；默认 Docker 镜像未装 numpy（BGM 跳过）。

## T-39 异地备份、监控与告警

- 备份：脚本在宿主机通过容器执行现有 `backup.mjs`（VACUUM INTO + media/uploads），tar+openssl AES-256-CBC/PBKDF2 200k 加密，推到私有 GitHub 仓库（token 从服务器现有 gh hosts 读取，不打印/不入库）；单提交保留 7 份，体积有界；每次备份后真实解密并做 SQLite integrity/行数/migrations/文件数恢复演练；失败触发告警并非 0 退出。
- 监控：容器内脚本检查 `/api/health`、磁盘（5GB/3%）、近 30 分钟失败任务、TTS 降级/不可用；带冷却与任务 ID 去重；dry-run 不发送；状态持久化在 data 卷；`deploy.sh` 幂等安装 root cron（保留原有任务）。
- 告警：ntfy.sh 随机 topic + 通用 webhook + 复用现有 Feishu 配置只读挂载；真实测试告警双通道成功且 ntfy 轮询确认；topic/口令仅存服务器 `.env`，结果输出不回显。
- 风险/限制：GitHub 仓库免费容量对大量媒体增长有上限（当前 6MB/日级规模，费用 ¥0；后续可评估 R2/B2）；加密口令只存服务器 `.env`，需运维异地另行备份口令；宿主机根盘已用 96%（监控会按 5GB/3% 阈值告警）。

## T-40 stream 手动上架提交包

- `docs/13-stream-submission/` 包含 README、产品介绍、安装部署、截图演示、第三方许可清单、定价授权、隐私支持、外部依赖 7 个文档 + 8 张真实 UI 截图 + 真实渲染 15.8s 演示成片/字幕/封面；产品稿来自 `docs/11-stream-listing.md`，技术事实已同步（RBAC/离线 TTS/并行/便携限制）。
- 第三方许可清单核对到实际 METADATA/Debian 包/许可证：Pillow MIT-CMU、edge-tts LGPL-3.0-only AND MIT、espeak-ng GPL-3.0+、Noto OFL-1.1、Arphic、Node MIT、FFmpeg GPL、Python PSF；Wav2Lip 明确不随包分发。
- 外部依赖仅平台后台实名主体/客服邮箱/类目/结算（无凭据无法代办），T-26/T-27 明确不做/后置及原因。

## T-41 便携版 Python/Pillow 依赖降低

- 启动器区分无 Python/无 Pillow/有 Pillow；有 Python 时自动 `pip install --user pillow numpy`（可用 `DEVFLOW_AUTO_INSTALL_PYTHON=0` 关闭）；失败给出手动命令与 python.org 指引；单元测试覆盖 5 种场景。
- 未内置 Python 的理由（30–80MB/平台、签名、许可证）与降级边界写入 `docs/12-packaging.md`；Linux 桌面便携 ffmpeg 下载路径未实机验证、macOS 未签名公证、Linux 容器 espeak 已实测——均已如实记录，不虚构。

## 未发现阻塞问题

- 无新增运行时 npm 依赖；无迁移修改；无密钥入库；线上验证全部通过 deploy 日志与公开端点核验。
