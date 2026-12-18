# ADR-0005 · 多用户认证与 RBAC（替代公网 Basic Auth）

- **状态**：已采纳（2026-12-18）
- **相关**：T-37、`database/migrations/0004_auth.sql`、`backend/src/auth.ts`、`backend/src/auth-api.ts`、`scripts/create-admin.mjs`、`scripts/verify-auth-deploy.mjs`

## 背景

此前公网部署仅靠一层 HTTP Basic Auth（`DEVFLOW_AUTH_USER/PASS`），没有账号、角色、会话过期、注销、CSRF 与登录限流，无法满足 stream 上架的多用户/权限要求；但本地单用户形态（无登录直接打开）必须保留，且线上切换不能把已有部署锁死。

## 决策

1. **四种认证模式**（`DEVFLOW_AUTH_MODE`）：
   - `off`：本地单用户兼容模式，无登录（未配置任何认证环境变量时的默认值）；
   - `basic`：兼容旧部署的 Basic Auth（仅设置 `DEVFLOW_AUTH_USER/PASS` 且未显式指定模式时的默认值）；
   - `hybrid`：外部 Basic 保护 + 应用会话并存，用于平滑迁移验证；
   - `users`：应用层会话 + RBAC 替代 Basic；静态登录页/资源公开，`/api/*`（除 health、login、me、logout、password）与 `/media/*` 需要登录。
2. **账号与角色**：`users` 表保存 scrypt 哈希（`scrypt$N$r$p$salt$hash`，N=16384/r=8/p=1，16 字节随机盐，64 字节派生密钥，`timingSafeEqual` 比较），禁止明文/弱哈希；角色为 `admin` / `editor` / `viewer`：
   - `viewer`：只读全部业务 GET 接口；
   - `editor`：在 viewer 基础上可写内容（项目、插图、渲染、批量、发布台、AI、素材等），不能管理用户或修改全局设置；
   - `admin`：全部权限 + `/api/users` 用户管理 + `PUT /api/settings`。
   所有非 GET 接口默认要求 editor/admin，特殊敏感接口（用户管理、全局设置写）仅 admin；未匹配的未来写接口自动受默认规则保护。
3. **会话**：登录成功生成 32 字节随机 token，仅把 `sha256(token)` 存入 `sessions`，Cookie 为 `devflow_session`（HttpOnly、SameSite=Lax、Path=/；HTTPS/`X-Forwarded-Proto: https` 时加 Secure）；绝对有效期默认 168 小时、空闲超时默认 24 小时（可配），每次请求刷新 `last_seen_at`；注销删除服务端会话并清 Cookie；修改/重置密码、停用或删除用户时撤销该用户全部会话；每次登录都签发全新 token（防会话固定）。
4. **CSRF 与来源校验**：所有写请求校验同源 `Origin`（存在时）与 `X-CSRF-Token`（会话认证来源必须匹配会话的随机 CSRF token；Basic 来源不受 Cookie 驱动，不受 CSRF 限制）；因 SameSite=Lax + 自定义头 + Origin 校验三层防护。登录/注销/改密同样校验 Origin，注销与改密必须带 CSRF 头。
5. **登录限流**：按 `cf-connecting-ip`/`x-forwarded-for`/socket IP + 小写用户名做 `sha256` 键，失败窗口计数（默认 5 次 / 15 分钟），达到上限锁定 15 分钟并返回 `429` + `Retry-After`；成功登录清除计数；未知用户名也执行一次等价 scrypt 计算，错误统一返回「用户名或密码错误」，不泄露账号是否存在或内部错误。
6. **管理员初始化与重置**：
   - 数据库无用户时，启动自动用 `DEVFLOW_BOOTSTRAP_ADMIN_USER/PASS`（缺省回退 `DEVFLOW_AUTH_USER/PASS`）创建一个 admin，密码仅哈希入库；
   - 运维恢复用 `scripts/create-admin.mjs --username ... --role admin --reset --password-env NEW_ADMIN_PASSWORD`（也可 `--password` 或 `DEVFLOW_ADMIN_PASSWORD`），同时适用于本地与 `docker exec devflow-ai-app node scripts/create-admin.mjs ...`。
7. **平滑切换与防锁死**：`deploy.sh` 在目标模式为 `users` 时，先用 `hybrid` 启动新镜像，保持外部 Basic 保护并用 `scripts/verify-auth-deploy.mjs --mode hybrid` 验证应用登录/会话/RBAC；通过后再切到 `users` 并验证登录、401 JSON、CSRF、注销与会话失效。任一步失败自动回滚上一镜像（hybrid/受保护状态）或以 hybrid 容器兜底，保证站点仍可访问；整个过程不删除数据，迁移 0004 只新增表。
8. **错误处理**：业务错误返回 401/403/429/400/404/409；500 统一返回「服务器内部错误」，详细错误只写服务端日志。密码策略：新密码至少 8 位且同时包含字母和数字（初始化旧 Basic 凭据时豁免策略，登录后应重置）。

## 后果

- 账号/会话/限流表新增于迁移 `0004_auth.sql`；`shadow` 无、无需迁移旧数据。
- 所有项目/媒体仍是单工作区共享，RBAC 是功能级权限而非按项目隔离/多租户；多租户与计费后置。
- 无自助注册、邮件找回、MFA、SSO；管理员通过用户管理或 CLI 重置密码。
- 登录限流与运行态状态存在 SQLite 单库中，单机部署足够；水平扩展需共享会话存储（当前非目标）。
- 线上首次切换后，旧 `DEVFLOW_AUTH_USER/PASS` 仅作为初始管理员凭据来源保留在服务器 `.env`，建议登录后通过用户管理/CLI 改为强密码。
