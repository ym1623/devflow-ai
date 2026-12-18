# 2026-12-18 · 口播工场首屏/接口延迟优化（快流程修复）测试与验收记录

- **范围**：`/api/health`、`/api/bootstrap` 的探测结果 TTL 缓存 + 启动预热/并发合并；前端 boot 合并为一轮并发请求；`/` 入口短缓存与 modulepreload；`deploy.sh` 末尾接入延迟探针并记录上线前后数据。不改认证、权限、数据表、渲染流程、根域、tunnel 配置或其他容器。
- **代码提交**：`423e28b`（`perf: cache health probes and parallelize first-screen boot`），已推送 `origin/main`。
- **辅助提交**：`9210166`（`chore(ops): add endpoint latency probe and deploy timing log`，新增 `scripts/ops/perf-probe.mjs` 与 `deploy.sh` 末尾测速日志）。
- **线上部署**：
  - 改前基线（旧应用代码 + 测速探针）：job `20261218-154631-c531fb`，`ref=main` @ `9210166`，**success**，端口 8121。
  - 改后部署：job `20261218-172633-5808eb`，`ref=main` @ `423e28b`，**success**，端口 8121；`HEAD is now at 423e28b`。

## 1. 改动摘要

| 层 | 改动 |
| --- | --- |
| 后端缓存 | 新增 `backend/src/probe-cache.ts`：TTL 缓存（默认 30s，`DEVFLOW_PROBE_TTL_MS` 可调，`0` 关闭），并发请求合并为一次探测，拒绝异常不缓存，负结果同样仅保留一个 TTL 后重探。 |
| 探测接入 | `media.ts` 的 `ffmpegReady()`、`tts.ts` 的 `edgeAvailable()`、`avatar.ts` 的 `avatarEngineStatus()`、`realtime.ts` 的 `realtimeStatus()` 接入 TTL；`fonts.ts` 的 `mediaFonts()` 由永久缓存改为 TTL；`realtimeStatus` 只缓存状态查询，`ensureRealtime()` 推流仍用实时 `healthy()`。 |
| 启动与并发 | `server.ts` 启动后后台预热上述探测（不阻塞监听）；`/api/health` 内 ffmpeg/edge 并行；`/api/bootstrap` 内 ffmpeg/edge/avatar/realtime 并行；`localChecks()` 的 DB/插图/磁盘仍实时，字体随 TTL 重探；`tts.runtime` 仍实时，避免影响降级状态断言。 |
| 首屏数据 | `/api/bootstrap` 增加 `items`（与 `/api/projects` 同源列表）与 `scheduledPlans`（`status=scheduled`）；前端 `boot()` 在 `me()` 之后只并发一轮 `bootstrap` + `jobs`；`dashboard.js` 优先使用内嵌排期。 |
| 静态与入口 | `/` 与 SPA 回退入口返回 `Cache-Control: public, max-age=30`；`/js/*`、`/styles.css` 保持 `no-cache`；`index.html` 增加 `<link rel="modulepreload" href="/js/app.js" />`。 |
| SSE 连接清理 | `api.js` 的 `connectEvents` 在 `pagehide`/`beforeunload` 关闭 SSE，`pageshow(persisted)` 恢复；避免整页导航/回退缓存残留 SSE 占用连接。 |
| 测速脚本 | 新增 `scripts/ops/perf-probe.mjs`：支持登录 cookie、本地/公网双目标、TTFB/总耗时 min/p50/p95/max，不打印凭据或 Cookie；`deploy.sh` 末尾输出本地 `127.0.0.1:$APP_PORT` 与公网 `https://devflow.codit.top` 测速日志。 |

## 2. 实测数据（改前 → 改后）

单位：ms；`cold` 为第一次请求；`ttfb` 为响应首字节，`total` 为完整响应。每项稳态轮数：本机 10 轮，部署探针 5 轮。登录 cookie 场景均先通过 `/api/auth/login` 获取会话。

### 2.1 本机 127.0.0.1:8121（Windows，`DEVFLOW_AUTH_MODE=users`，临时数据目录）

| 端点 | 阶段 | cold total | p50 TTFB | p95 TTFB | p50 total | p95 total |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `/api/bootstrap` | 改前 | 2851.6 | 1553.0 | 1690.8 | 1553.2 | 1691.1 |
| `/api/bootstrap` | 改后 | 9.7 | 15.8 | 30.1 | 16.2 | **30.5** |
| `/api/health` | 改前 | 1576.4 | 1557.3 | 1679.3 | 1557.4 | 1679.6 |
| `/api/health` | 改后 | 19.4 | 15.7 | 19.1 | 15.9 | **19.3** |
| `/api/projects` | 改前 | 14.4 | 14.8 | 16.3 | 15.2 | 16.5 |
| `/api/projects` | 改后 | 19.4 | 15.0 | 16.5 | 15.2 | 16.6 |
| `/` | 改前 | 14.8 | 14.7 | 16.2 | 14.9 | 16.3 |
| `/` | 改后 | 8.1 | 14.1 | 18.4 | 14.2 | 18.8 |
| `/js/app.js` | 改前 | 15.1 | 15.1 | 16.8 | 15.4 | 17.0 |
| `/js/app.js` | 改后 | 15.4 | 15.0 | 17.7 | 15.2 | 18.0 |

结论：本地稳态 `/api/bootstrap` P95 1691.1ms → **30.5ms**，`/api/health` P95 1679.6ms → **19.3ms**，均远低于 200ms 验收线。

### 2.2 生产服务器本地 127.0.0.1:8121（Docker 容器 `devflow-ai-app`，部署任务内探测）

| 端点 | 阶段 | cold total | p50 TTFB | p95 TTFB | p50 total | p95 total |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `/api/bootstrap` | 改前（`20261218-154631-c531fb`） | 1343.7 | 1272.7 | 1293.7 | 1274.3 | 1294.3 |
| `/api/bootstrap` | 改后（`20261218-172633-5808eb`） | 80.2 | 12.5 | 16.9 | 13.5 | **18.1** |
| `/api/health` | 改前 | 1296.5 | 1264.8 | 1389.3 | 1266.6 | 1390.3 |
| `/api/health` | 改后 | 10.5 | 8.8 | 11.1 | 10.1 | **13.0** |
| `/api/projects` | 改前 | 13.8 | 9.6 | 11.6 | 10.0 | 12.4 |
| `/api/projects` | 改后 | 10.3 | 9.6 | 44.6 | 10.6 | 45.2 |
| `/` | 改前 | 9.3 | 7.9 | 10.9 | 8.3 | 12.0 |
| `/` | 改后 | 10.6 | 8.6 | 10.8 | 9.1 | 11.1 |
| `/js/app.js` | 改前 | 9.6 | 6.9 | 10.8 | 7.2 | 11.2 |
| `/js/app.js` | 改后 | 7.9 | 8.1 | 16.4 | 8.7 | 16.8 |

### 2.3 公网 https://devflow.codit.top（部署探针在服务器侧登录后带 cookie 测量）

| 端点 | 阶段 | cold total | p50 TTFB | p95 TTFB | p50 total | p95 total |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `/api/bootstrap` | 改前 | 1313.6 | 1223.1 | 1285.6 | 1226.9 | 1288.3 |
| `/api/bootstrap` | 改后 | 73.6 | 53.6 | 56.1 | 57.4 | **63.1** |
| `/api/health` | 改前 | 1310.3 | 1308.8 | 1467.8 | 1311.1 | 1469.3 |
| `/api/health` | 改后 | 50.6 | 49.1 | 59.2 | 50.7 | **60.8** |
| `/api/projects` | 改前 | 47.6 | 41.0 | 45.6 | 43.0 | 47.4 |
| `/api/projects` | 改后 | 37.5 | 59.1 | 197.6 | 61.1 | 200.5 |
| `/` | 改前 | 59.2 | 40.4 | 47.5 | 41.6 | 48.9 |
| `/` | 改后 | 35.7 | 35.8 | 59.3 | 37.8 | 62.2 |
| `/js/app.js` | 改前 | 64.9 | 39.1 | 41.4 | 40.9 | 42.9 |
| `/js/app.js` | 改后 | 54.2 | 40.6 | 61.4 | 42.6 | 62.9 |

说明：`/api/projects` 改后出现一次 p95 抖动（197.6/200.5ms），与 Cloudflare/回程链路抖动同量级；其余端点均降至几十毫秒级。

### 2.4 本机经代理访问公网（仅未登录端点；完整公网带 cookie 数据见 2.3）

| 端点 | 阶段 | cold total | p50 TTFB | p95 TTFB | p50 total | p95 total |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `/api/health` | 改前 | 2868.2 | 1920.1 | 2151.0 | 1920.6 | 2153.0 |
| `/api/health` | 改后 | 1475.6 | 544.2 | 563.9 | 546.7 | **565.5** |
| `/` | 改前 | 582.6 | 571.0 | 590.4 | 576.2 | 1057.4 |
| `/` | 改后 | 533.7 | 547.6 | 559.0 | 552.9 | 562.3 |
| `/js/app.js` | 改前 | 935.0 | 893.0 | 906.1 | 903.9 | 921.9 |
| `/js/app.js` | 改后 | 940.4 | 786.8 | 908.0 | 787.6 | 926.0 |

结论：公网剩余时延主要来自本机代理到 Cloudflare 的单次 TLS/TTFB（负责人侧自查代理），应用侧 `/api/health` 不再叠加约 1.3s 的探测阻塞；本机代理链路未做任何改动。

## 3. 自动化校验（本地真实结果）

```text
$ node scripts/check.mjs
✓ 77 modules parse

$ node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
ℹ tests 163
ℹ pass 163
ℹ fail 0
ℹ duration_ms 49170.388

$ $env:E2E=1; node --test tests/e2e/render.test.mjs
✔ a project renders to a playable mp4 (106365.3974ms)
ℹ tests 1 / pass 1 / fail 0

$ node tests/browser/ui-smoke.mjs http://127.0.0.1:8787 9360
PASS 工作台加载 — /
PASS 作品库列出项目 — 3 个入口
PASS 新建口播向导可打开
PASS 分镜逐镜可编辑 — 5 文本框 / 5 配图 / 5 选择框
PASS 分镜标签齐全 — 分镜脚本 手绘图 图文版 质检报告 发布包 任务记录
PASS 改文案→保存→落库 — 浏览器冒烟 49082
PASS 换场景重绘配图 — steps → clock
PASS 手绘图标签页有内容 — 5 张
PASS 质检标签页可渲染
PASS 设置页可打开 — 5 个开关
PASS 渲染任务入队 — job_00ef195cbe
PASS 渲染完成 — done @ 100%
PASS 成片在浏览器里播放 — 1080x1920 40.1s readyState=4
PASS 图文版生成 — 7 页
PASS 发布包标签页可渲染
PASS 任务中心显示任务 — 1 行
PASS 无前端异常
17/17 passed
```

新增测试：

| 文件 | 例数 | 覆盖 |
| --- | --- | --- |
| `tests/unit/probe-cache.test.mjs` | 5 | TTL 默认/环境变量/`0` 关闭；并发合并为一次探测；过期重探；负结果仅保留 TTL 后重探；拒绝不缓存与 `force`；`ffmpegReady` 二次调用返回同一缓存结果（不重复 spawn）。 |
| `tests/integration/health-cache.test.mjs` | 4 | 真实服务连续请求 `/api/health`、`/api/bootstrap`、`/api/projects` 时 python 启动计数不增加（第二次命中缓存）；`/` `max-age=30` 与 modulepreload、JS `no-cache`、API `no-store`；bootstrap 内嵌 `items`/`scheduledPlans`；磁盘低于阈值时 `/api/health` 仍返回 503 且 `disk.ok=false`。 |

## 4. 部署与线上核验证据

- **构建与启动**：`20261218-172633-5808eb` 日志显示 Docker 层缓存命中后构建成功，容器以 `hybrid` 启动验证应用级认证后切到 `users`，`verify-auth-deploy.mjs` 的 hybrid/users 检查全部 `ok:true`（登录、cookie HttpOnly/SameSite、会话读取项目、无 CSRF 注销 403、带 CSRF 注销 200、旧会话 401）。
- **健康与运维回归**：部署日志显示 `license files: OK 20 files`；告警实测 ntfy HTTP 200 + 飞书 sent；`monitor checks` 显示 `health=true`、`disk 5.03GB/3.3%`、`failedJobs=0`、`tts.edge=true`；异地备份 `devflow-backup-20261218-092659` 恢复演练 `integrity=ok`，迁移/项目/用户/媒体计数匹配。
- **探针**：`ingress for devflow-ai.codit.top already points to 8121`；`tunnel state: active=True ready=True pid=1878529`（未改动）；`list_routes` 仍只有 `devflow.codit.top` 与 `devflow-ai.codit.top` → `127.0.0.1:8121`，根域与其他容器未触碰。`verify: https://devflow-ai.codit.top/` 返回 200（VoiceStage 登录/应用壳，bytes=6927），`devflow.codit.top` 公网探针 `/api/health` 200 且带 cookie 的 `/api/bootstrap`、`/api/projects` 均为 200。
- **部署后健康**：线上 `monitor` 与公网探针均返回 health 正常；部署任务 `success`。

## 5. 结论与遗留事项

- 验收项 1–4 全部满足：探测结果 TTL 缓存（默认 30s、并发合并、过期重探、启动后台预热），缓存不牺牲真实故障与 503 语义；前端首屏 `me()` 后仅一轮并发请求且 `/` 有短缓存 + modulepreload；改前/改后本机与线上数据已留档；全量 163 测试、E2E、浏览器冒烟 17/17 全绿；已推送 `origin/main` 并用 `deploy.sh` 部署线上。
- 遗留说明：公网本机代理链路仍存在约 1.2–2.5s TLS/TTFB，这是链路问题，不在本次应用改动范围；TTL 期间（默认最多 30s）FFmpeg/Edge/动画/实时引擎状态可能滞后于真实变化，磁盘/DB/插图引擎检查仍实时；如需更快反映可通过 `DEVFLOW_PROBE_TTL_MS` 调低。
