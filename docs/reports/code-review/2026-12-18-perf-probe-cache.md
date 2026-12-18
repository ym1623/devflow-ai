# 2026-12-18 · 口播工场首屏/接口延迟优化代码评审

- **评审对象**：提交 `423e28b`（`perf: cache health probes and parallelize first-screen boot`）+ 测速基础设施提交 `9210166`。
- **评审结论**：**通过**。范围最小，不改认证/权限/数据表/渲染流程；缓存语义与故障语义有单测和集成测试覆盖；本地与线上部署后实测达标；未触碰根域、tunnel 配置或其他容器。

## 1. 设计与实现检查

| 检查项 | 结论 | 说明 |
| --- | --- | --- |
| 缓存实现正确性 | ✅ | `probe-cache.ts` 用内存 TTL + in-flight Promise：并发共享一次探测；结果（含负结果）只在 TTL 内复用；Promise 拒绝不缓存；`force` 用于测试/显式重探。`DEVFLOW_PROBE_TTL_MS` 动态读取，默认 30s，`0` 关闭缓存。 |
| 覆盖全部慢探测 | ✅ | `ffmpegReady`（spawn ffmpeg）、`edgeAvailable`（spawn python import edge_tts）、`avatarEngineStatus`（由永久缓存改为 TTL，避免首次依赖缺失后永不恢复）、`realtimeStatus`（1.5s fetch 超时）；`mediaFonts` 由永久缓存改为 TTL，使字体缺失在 TTL 后反映。 |
| 实时性不被误伤 | ✅ | `/api/health` 的 `tts.runtime`、队列、DB、磁盘、插图引擎检查保持实时；`realtimeStatus` 仅缓存状态查询，`ensureRealtime()` 推流和 `proxyRealtimeStream` 仍用实时 `healthy()`；`renderAvatarFrames` 仍走正常 spawn。 |
| 缓存不牺牲故障语义 | ✅ | `/api/health` 200/503 逻辑未改；新增集成测试用 `DEVFLOW_MIN_FREE_MB=999999999` 验证缓存存在时仍返回 503 且 `disk.ok=false`；单测覆盖 TTL 到期后失败结果被重新探测、拒绝不被缓存。 |
| 启动预热与并发 | ✅ | 监听后后台 `Promise.allSettled` 预热四个探测，不阻塞监听；`/api/health` 与 `/api/bootstrap` 内探测用 `Promise.all` 并行；共享 in-flight Promise，首屏与健康检查并发时只探测一次。 |
| 前端 boot 去串行 | ✅ | `api.bootstrap()` 内嵌 `items` 与 `scheduledPlans`（字段只增不删，向后兼容），`boot()` 在 `me()` 后只并发一轮 `bootstrap` + `jobs`；`dashboard.js` 使用内嵌排期并在缺失时回退 `api.plans`；`reloadBoot`/`refreshBoot` 复用 `applyBoot` 保持数据刷新。 |
| 静态缓存与 preload | ✅ | `/` 与 SPA 回退入口 `public, max-age=30`；带内容哈希的构建产物不存在，因此 JS/CSS 仍 `no-cache`、API 仍 `no-store`；`index.html` 增加 `modulepreload` 便于首屏提前拉取入口模块。 |
| SSE 清理 | ✅ | `connectEvents` 在 `pagehide`/`beforeunload` 关闭 EventSource，`pageshow(persisted)` 重建；避免整页导航/回退缓存残留 SSE 占用浏览器同源连接池。 |
| 测速与部署 | ✅ | `scripts/ops/perf-probe.mjs` 通过环境变量接收凭据且不打印凭据/Cookie；`deploy.sh` 末尾仅追加只读测速（失败 `|| true` 不影响部署），日志同时记录本地 `127.0.0.1:$APP_PORT` 与公网带 cookie 结果；未改 tunnel/ingress/其他容器。 |

## 2. 风险与缓解

- **TTL 内状态滞后**：FFmpeg/Edge/动画/实时引擎状态最多滞后一个 TTL（默认 30s）；磁盘/DB/插图引擎仍实时，真实故障在 TTL 到期后反映到 `/api/health` 503。测试覆盖了 TTL 到期重探。若需更快可调低 `DEVFLOW_PROBE_TTL_MS`。
- **bootstrap 响应体积增加**：新增 `items` 与 `scheduledPlans`，服务端本地处理约 10ms、响应约 22KB；省掉前端 `projects` 与 `plans` 两次请求，公网链路收益更大。
- **字体缓存改为 TTL**：每 30s 重新解析一次字体路径（仅 fs stat，开销很小），换取字体缺失/恢复可被健康检查感知。
- **HTML 短缓存**：仅 30s 且仅入口 HTML；静态 JS/CSS 无内容哈希所以继续 `no-cache`，认证/权限/数据不受影响。
- **测试可靠性**：新增集成测试复用仓库已有种子库与占位素材，避免测试并发启动时反复触发 15+ 次 Python 插图/素材生成导致 30s 健康等待超时；完整套件 163 项稳定通过。

## 3. 验证与发布

- `check` 77 模块解析通过；unit+integration 163/163 通过；E2E 1/1 通过；浏览器冒烟 17/17 通过（详情见 `docs/reports/test/2026-12-18-perf-probe-cache.md`）。
- 本地 8121 与公网改前/改后数据均已实测留档：本地 `/api/bootstrap` P95 1691→30.5ms、`/api/health` P95 1680→19.3ms；线上本地 8121 `/api/bootstrap` P95 1294→18.1ms、`/api/health` P95 1390→13.0ms；公网带 cookie `/api/bootstrap` P95 1288→63.1ms、`/api/health` P95 1469→60.8ms。
- 线上部署成功：job `20261218-172633-5808eb`（`ref=main` @ `423e28b`），auth hybrid→users 校验、许可文件、告警、监控、备份恢复演练全部通过；tunnel 进程 PID 与两条 ingress 路由未变化，根域与其他容器未触碰。
