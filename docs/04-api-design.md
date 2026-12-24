# 04 · API 设计

## 1. 约定

- 前缀 `/api`，JSON 请求与响应（上传除外），UTF-8。
- 成功：`200` / `201`（创建）/ `202`（已入队）；下载类返回文件流。
- 失败：`{ "message": "给用户看的中文说明", "error": { "message": "给用户看的中文说明" } }`（兼容旧前端读取 `message`，新客户端读 `error.message`），状态码 `400` 参数错、`401` 未登录、`403` 权限不足/CSRF 校验失败、`404` 不存在、`409` 状态冲突、`413` 请求体/上传过大、`429` 登录限流、`500` 内部错误（不返回内部细节，详细错误只记录服务端日志）。
- 安全：所有响应带 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`X-Frame-Options: SAMEORIGIN`；JSON 请求体上限 2 MB，upload 上限 10 MB；上传图片按文件头校验 PNG/JPG/WebP；路径参数与媒体路径禁止穿越。
- 列表项统一放在 `items` 字段；单对象放在语义化字段（`project` / `job` / `avatar`）。
- 时间一律 ISO 8601 字符串（`2026-12-08T08:30:00.000Z`）。
- 媒体地址是 `/media/...` 的相对路径，由服务端托管。渲染产物（成片/音轨/字幕/封面/插画/自定义图/图文版）统一带 `?v=<版本>`：渲染任务用 job id 后缀，插画/上传/图文版用生成时间戳，重渲染或重绘后 URL 自动变化，避免 CDN/浏览器缓存旧内容；媒体静态响应仍是 `public, max-age=3600`。
- 服务端读写本地文件时统一剥离 `?v=`（`utils.ts` 的 `mediaFilePath()`），不要直接把 `media.xxxUrl` 当文件路径使用。
- 渲染产物新增 `subtitles.ass` 留档（`project.media.assUrl`，带版本），用于字幕审计/复现；发布包导出同时包含 `.srt` 与 `.ass`。

## 2. 健康与启动

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务、FFmpeg、TTS、LLM、队列状态 |
| GET | `/api/bootstrap` | 首屏所需的一切：形象、音色、项目（`items`）、排期（`scheduledPlans`）、设置、场景目录 |

`/api/health` 响应：

```jsonc
{
  "ok": true, "uptime": 4.3,
  "ffmpeg": { "ok": true, "path": "…/ffmpeg.exe", "version": "ffmpeg version 9.1…" },
  "db": { "ok": true, "path": "…/voicestage.db", "migrations": 2 },
  "fonts": { "ok": true, "family": "KaiTi", "files": 1, "path": "…/simkai.ttf", "message": "已解析 1 个中文字体文件" },
  "illustration": { "ok": true, "ready": true, "python": "…/python.exe", "script": "…/stick_illustration.py", "message": "…" },
  "disk": { "ok": true, "path": "…/data", "freeBytes": 338000000000, "totalBytes": 345000000000, "freePercent": 97.9, "minFreeBytes": 524288000, "message": "" },
  "tts": {
    "edge": true, "sapi": false, "retries": 1,
    "local": { "available": true, "provider": "espeak", "sapi": false, "espeak": true, "espeakBinary": "/usr/bin/espeak-ng", "voice": "cmn" },
    "runtime": { "provider": "edge", "fallback": false, "degraded": false, "attempts": 1, "retries": 0, "reason": "", "at": "2026-12-18T…" }
  },
  "llm": { "enabled": false, "configured": false, "model": "deepseek-chat" },
  "animation": { "ready": true, "python": "/usr/bin/python3", "message": "内置 2D 口型动画可用" },
  "lipSync": {
    "provider": "wav2lip-onnx", "ready": false, "degraded": true,
    "timeoutMs": 1200000, "modelDir": "/app/data/models/wav2lip-onnx-hq",
    "python": { "ok": true, "path": "/usr/bin/python3" },
    "models": [
      { "file": "wav2lip.onnx", "ok": false, "bytes": 0, "message": "缺失" },
      { "file": "recognition.onnx", "ok": false, "bytes": 0, "message": "缺失" },
      { "file": "scrfd_2.5g_bnkps.onnx", "ok": false, "bytes": 0, "message": "缺失" }
    ],
    "message": "口型同步权重未安装（/app/data/models/wav2lip-onnx-hq）"
  },
  "queue": { "pending": 0, "running": false, "activeJobId": null }
}
```

`tts.local` 报告本地离线兜底（Windows SAPI / Linux espeak-ng）可用性；`tts.runtime` 是最近一次配音的 provider、重试次数、是否降级与原因（进程内状态，重启后清空）。`lipSync` 报告 Wav2Lip ONNX provider 的 Python/权重校验状态（`ready=false`/`degraded=true` 仅降级，不改变 `ok`，缺失权重时 `/api/health` 仍 200）；`animation` 报告内置 2D 形象动画依赖（`PIL/numpy/pypinyin`）；`motionEngine` 报告分镜动效引擎（`motion-engine.py` + Python/Pillow/numpy）状态；`storyboard` 返回 `{ready, templates}`（模板含 `ppt-steps` / `ppt-compare-cards`）；以上均仅降级展示，不改变 `ok`。`/api/bootstrap` 的 `health` 包含同一套字段，并保留旧 `health.wav2lip` 兼容别名（与 `lipSync` 同源）。

`ok` 仅在 `ffmpeg.ok`、`db.ok`、`fonts.ok`、`illustration.ok`、`disk.ok` 全部为真时为 `true`，此时返回 HTTP 200；任一关键检查失败返回 HTTP 503 且 `ok:false`（各检查项带 `message`）；`lipSync`/`animation` 仅作降级状态展示，不计入 `ok`。`/api/bootstrap` 的 `health` 字段包含同一套检查。`GET /api/health` 在所有模式下都无需认证，供容器/编排器探活。

健康/首屏探测按 TTL 缓存（默认 30s，`DEVFLOW_PROBE_TTL_MS` 可调，`0` 关闭）：FFmpeg 版本、Edge TTS `import edge_tts`、2D 动画引擎、口型同步 Python/权重状态、分镜动效引擎、实时演播室就绪状态与字体探测共用 TTL 缓存；并发请求合并为一次探测，过期后重探，负结果也保留一个 TTL，因此真实缺失会在 TTL 内反映为 `/api/health` 503（`lipSync`/`animation` 自身只降级不触发 503，权重文件哈希按 mtime/size/manifest 缓存避免重复哈希）。服务监听后在后台预热探测（不阻塞端口，含 `lipSyncStatus()`），`/api/health` 与 `/api/bootstrap` 内的异步探测并行执行；`tts.runtime`、队列、DB 与磁盘检查保持实时。`/api/health` 与 `/api/bootstrap` 对 `lipSync` / `animation` / `motionEngine` / `edge` 探测使用短预算（默认 3000ms，`DEVFLOW_HEALTH_PROBE_BUDGET_MS` 可调），超时先返回降级占位（如 `口型同步状态探测中（后台继续校验权重与依赖）`，HTTP 仍 200），后台探测完成后下一次请求返回真实状态；Python 依赖探测默认 10s 超时（`DEVFLOW_LIP_SYNC_PYTHON_PROBE_TIMEOUT_MS` 可调）。

### 2.1 认证与权限（T-37）

### 2.1 认证与权限（T-37）

认证模式：`DEVFLOW_AUTH_MODE=off|basic|hybrid|users`。本地默认 `off`（无登录）；设置了旧 Basic 环境变量且未指定模式时为 `basic`；线上使用 `users`（应用会话 + RBAC）。`users` 模式下静态前端资源与 `/api/health` 公开，其余 `/api/*` 与 `/media/*` 需要登录。

认证接口：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/login` | `{username,password}` → `{user,csrfToken,expiresAt,mode}` + `Set-Cookie: devflow_session=…; HttpOnly; SameSite=Lax; Path=/`（HTTPS 加 `Secure`）；限流返回 `429` + `Retry-After` |
| GET | `/api/auth/me` | 当前用户、角色、csrfToken；未登录 `401`；`off` 返回本地管理员 |
| POST | `/api/auth/logout` | 需会话 + `X-CSRF-Token`；删除服务端会话并清 Cookie |
| POST | `/api/auth/password` | `{currentPassword,newPassword}`；需会话 + CSRF；成功后撤销全部会话并重新登录 |
| GET | `/api/users` | 仅 admin：用户列表 |
| POST | `/api/users` | 仅 admin：`{username,password,role,displayName}` 创建用户 |
| PATCH | `/api/users/:id` | 仅 admin：修改角色/状态/显示名/重置密码；至少保留一个启用管理员 |
| DELETE | `/api/users/:id` | 仅 admin：删除用户（不能删除当前账号/最后管理员），立即撤销其会话 |

所有会话认证来源的写请求（非 GET/HEAD/OPTIONS）必须带 `X-CSRF-Token`（登录返回，`/api/auth/me` 可重新获取），并校验 `Origin` 与 Host 同源；缺失/错误返回 `403`。Basic 认证来源不受 CSRF 限制。权限矩阵：`viewer` 只读业务 GET；`editor` 可写内容/渲染/发布台/AI 等；`admin` 额外可管理用户与 `PUT /api/settings`。

## 3. 项目

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/projects?status=&q=` | 列表，支持状态与关键词过滤 |
| GET | `/api/projects/:id` | 详情（含脚本、媒体、质检、成本、`renderOverrides` 与顶层 `effectiveEnhancements`） |
| POST | `/api/projects` | 创建：生成角度→脚本→配图→质检→成本 |
| PATCH | `/api/projects/:id` | 改标题、平台、形象、音色、片尾等字段；`renderOverrides` 按字段合并（`null` 清除键、空对象继承全局），响应含 `effectiveEnhancements` |
| DELETE | `/api/projects/:id` | 删除项目与产物 |
| POST | `/api/projects/:id/duplicate` | 复制成新项目 |
| POST | `/api/projects/:id/render` | 入队渲染，返回 `202 { job }` |
| POST | `/api/projects/:id/qc` | 重新质检 |
| POST | `/api/projects/:id/confirm` | 确认脚本（草稿 → 可渲染） |

创建请求：

```jsonc
{
  "topic": "AI 数字人做口播",
  "platform": "抖音",          // 抖音 | 小红书 | 视频号 | B站
  "duration": 60,              // 15–900 秒；>180 走长视频章节结构
  "tone": "干货",              // 干货 | 犀利 | 温柔 | 幽默（显式语气，覆盖配方语气）
  "accountId": "acc_xxx",      // 可选：使用该账号的内容配方
  "recipe": {                  // 可选：显式内容配方（覆盖账号/全局）
    "tone": "犀利",
    "sentenceStyle": "short",  // balanced | short | story
    "goldenLineDensity": "high", // low | medium | high
    "language": "en"           // zh | en（英文项目自动匹配英文音色与英文断行）
  },
  "language": "en",            // 可选：语言覆盖（等价于 recipe.language）
  "title": "10 分钟讲透：AI 数字人做口播",
  "avatarId": "av_linlan",     // 可选
  "voiceId": "vo_xiaoxiao",    // 可选
  "ratio": "9:16",             // 可选
  "subtitleStyle": "impact",   // 可选
  "bgm": "morning",            // 可选
  "script": { "shots": [ … ] } // 可选：直接给脚本，跳过生成
}
```

配方优先级：全局设置 `settings.content` → 账号 `style` → 请求 `recipe` → 请求 `tone` / `language`。生成结果会把最终配方写入 `project.recipe`（并持久化到 `recipe_json`）。英文项目（`language:"en"`）默认选择英文音色（内置 `en-US-AriaNeural` / `en-US-GuyNeural`），字幕与 SRT 按英文单词断行；已有中文音色也会在渲染时自动切换为英文音色。

响应 `201 { project }`，其中 `project.media.illustrations` 在创建时即为每个镜头配好一张图。 项目级覆盖保存在 `project.renderOverrides`（默认 `{}`）；`GET /api/projects/:id` 与 `PATCH /api/projects/:id` 返回 `effectiveEnhancements: { effective, sources }`，`sources` 逐字段标记 `project|global|default`；`GET /api/projects` 与 `/api/bootstrap` 的 `items` 每个项目也附带 `effectiveEnhancements`。

## 4. 手绘插图

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/illustrations` | 场景目录（20 个）、表情列表与 PPT 分镜模板 `templates`（`ppt-steps`/`ppt-compare-cards`） |
| POST | `/api/projects/:id/illustrations` | 单镜重绘（`{shotId, scene}`）或整批重生成 |
| POST | `/api/projects/:id/shots/:shotId/illustration` | 上传图片替换该镜配图（multipart，字段 `file`） |

上传会按项目画幅补白成整帧（9:16 → 1080×1920），响应里的该条插图带 `custom: true`，重渲染时优先使用。

## 5. 图文版

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/projects/:id/carousel` | 生成轮播页与配文（复用分镜与配图） |
| GET | `/api/projects/:id/carousel.zip` | 打包下载 |

## 6. 任务

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/jobs` | 最近 50 条任务 |
| GET | `/api/jobs/:id` | 单任务（含日志） |
| POST | `/api/jobs/:id/cancel` | 取消（队列中或运行中） |
| POST | `/api/jobs/:id/retry` | 重新入队（`failed` / `interrupted` 任务可用） |
| GET | `/api/events` | **SSE**：`job` 进度、`project` 变更 |

任务状态：`queued`（排队中）、`running`（运行中）、`done`（已完成）、`failed`（失败）、`canceled`（已取消）、`interrupted`（服务重启导致中断，可重试）。`interrupted` 在启动恢复时写入，带 `error` 与 `finishedAt`，日志末尾有一条提示重试的 warn 记录。

SSE 事件格式：

```
event: job
data: {"id":"job_x","status":"running","stage":"手绘插图","progress":59,...}
```

## 7. AI 与配音

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/ai/angles` | 三个选题角度 |
| POST | `/api/ai/script` | 生成脚本（不落库）；支持 `recipe` / `accountId` / `tone` / `language`，响应附带生效的 `recipe`；`language:"en"` 时使用英文模板与英文 LLM 提示词 |
| POST | `/api/ai/rewrite` | 六种改写：`hook` / `spoken` / `trim` / `punch` / `cta` / `tighten` |
| POST | `/api/ai/publish` | 生成发布包 |
| GET | `/api/ai/status` | LLM 是否配置可用 |
| POST | `/api/ai/test` | 测试连通性 |
| POST | `/api/tts` | 试听合成（返回音频） |
| POST | `/api/driver/test` | 外部数字人驱动可达性 |

未配置 LLM 时，以上接口全部走本地规则实现，行为一致但表达多样性较弱。

## 8. 形象与设置

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/avatars` | 上传形象图（multipart） |
| POST | `/api/avatars/:id/preview` | 生成预览帧 |
| DELETE | `/api/avatars/:id` | 删除（内置形象不可删） |
| PUT | `/api/settings` | 整体保存设置（品牌、LLM、TTS、渲染、成本、发布） |

设置对象见 `backend/src/settings.ts` 的 `AppSettings`：`content`（默认内容配方：`tone` / `sentenceStyle` / `goldenLineDensity` / `language`）/ `brand` / `llm` / `tts`（含 `fallback`）/ `render`（分辨率、字幕、插图模式、动作、表情、片尾，以及 T-46 新增 `lipSync: on|off|auto`、`motion: off|basic|rich`、`motionStyle: auto|business|sketch`、`pptStoryboard: boolean`，无效枚举 `PUT /api/settings` 返回 400；旧 `illustrationMotion` 与 `digitalHuman.photoMode/animation` 仍接受并映射）/ `costs` / `quota` / `digitalHuman`。

`/api/bootstrap` 另外返回 `accounts`（含 `style`）、`meta.contentOptions`（可选语气、句式、金句密度、预设配方与默认值）、`meta.enhancementOptions`（`lipSync` / `motion` / `motionStyle` 选项与 `pptStoryboard` 开关）与 `meta.pptTemplates`（PPT 分镜模板目录），并内嵌 `items`（与 `GET /api/projects` 同源列表，附带各项目 `effectiveEnhancements`）与 `scheduledPlans`（`status=scheduled` 的排期），前端首屏在 `me()` 之后只需并发请求 `bootstrap` 与 `jobs` 一轮。

## 9. 发布台

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET/POST | `/api/accounts` | 账号列表 / 新增（`style` 为账号级内容配方：语气 / 句式 / 金句密度） |
| PATCH/DELETE | `/api/accounts/:id` | 修改（可只传 `style` 的部分字段，合并保存）/ 删除 |
| GET/POST | `/api/plans?from=&to=` | 排期列表 / 新建 |
| PATCH/DELETE | `/api/plans/:id` | 修改 / 删除 |
| POST | `/api/plans/:id/publish` | 登记发布（时间、链接） |
| POST | `/api/plans/:id/metrics` | 回填数据 |
| GET | `/api/plans/:id/export` | 导出该条的发布素材包 |
| GET | `/api/analytics?days=30` | 聚合分析 |

## 10. 批量与实时

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/batch` | 批量创建 + 排队渲染 |
| GET | `/api/realtime/status` | 实时演播室状态（Wav2Lip 服务是否就绪） |
| POST | `/api/realtime/session` | 创建实时会话 |
| GET | `/api/realtime/stream?session=` | 实时推流（SSE） |

## 11. 静态与媒体

| 路径 | 内容 |
| --- | --- |
| `/` `/*.js` `/*.css` | `frontend/public/` 下的前端文件（SPA 回退到 `index.html`） |
| `/media/**` | `data/media/` 下的产物（视频、封面、字幕、插图） |
| `/avatars/**` | 内置形象资源 |

- `/` 与 SPA 回退入口返回 `Cache-Control: public, max-age=30` 短缓存，并带 `<link rel="modulepreload" href="/js/app.js">`；`/js/*`、`/styles.css` 保持 `Cache-Control: no-cache`（文件名无内容哈希，发布后必须重新校验），API 保持 `no-store`。

## 12. 错误示例

```jsonc
// 400
{ "message": "仅支持 PNG / JPG / WebP", "error": { "message": "仅支持 PNG / JPG / WebP" } }
// 413
{ "message": "请求体过大", "error": { "message": "请求体过大" } }
// 404
{ "error": { "message": "项目不存在" } }
// 500（渲染失败时同时写入 job.error 与日志）
{ "error": { "message": "形象素材缺失：/media/avatars/av_linlan.png" } }
```

## 13. 版本与兼容

当前无版本前缀。破坏性变更策略：新增端点不删旧端点，字段只增不删；确需破坏时引入 `/api/v2` 并在本文件顶部记录变更日志。

| 日期 | 变更 |
| --- | --- |
| 2026-12-08 | 新增单镜配图上传 `POST /api/projects/:id/shots/:shotId/illustration`；`tts.fallback` 设置 |
| 2026-12-18 | 错误响应同时携带 `error.message`；新增 413；请求体/上传大小限制与图片文件头校验；安全响应头与路径穿越防护 |
| 2026-12-24 | 渲染与媒体 URL 统一带 `?v=` 缓存版本参数；服务端读取媒体文件剥离 query |
| 2026-12-21 | T-46：`render` 新增 `lipSync/motion/motionStyle/pptStoryboard`（非法枚举 400）；项目 `renderOverrides` 合并/清除与 `effectiveEnhancements`；bootstrap `meta.enhancementOptions` 与 items 生效值；health 探测预算与后台预热 |
| 2026-12-21 | T-48/T-51：项目插图新增 `kind`/`template`/`timeline`/`preview*` 与 `motion-<shotId>.json` 导出；bootstrap `meta.pptTemplates`；`/api/health` 新增 `motionEngine` 与 `storyboard{ready,templates}`；`/api/illustrations` 新增 `templates` |

## T-49 / T-50b API 与兼容补充（2026-12-21）

- 增强配置：`GET /api/settings` 返回 `render.lipSync/motion/motionStyle/pptStoryboard`，并派生 `render.illustrationMotion`（`motion !== 'off'`）与 `digitalHuman.photoMode/animation`（`lipSync === 'off'` 时为 static，否则 wav2lip/2d）；`PUT /api/settings` 保存新字段并同步旧字段。`/api/bootstrap` 的 `settings.render` 同步包含这些字段与 `meta.enhancementOptions`。
- 项目级覆盖：`PATCH /api/projects/:id` 接收 `renderOverrides: { lipSync?, motion?, motionStyle?, pptStoryboard? }`（值为 `null` 时清除覆盖，回落到全局/默认）；响应与 `GET /api/projects/:id` 返回 `effectiveEnhancements: { effective, sources }`；优先级为 项目显式 > 全局 > 默认。
- `POST /api/projects/:id/illustrations`：单镜手动重绘（带 `shotId`）写入 `savedOverride: true`；批量重绘先读取项目已保存手绘覆盖（`applySavedIllustrations`）并保留 `savedOverride`/`custom`，自动手绘（无标记）在 `pptStoryboard` 重新开启时会被重新升级为 PPT。仅生成/预览/时间轴规划类异常转为 200 + `warnings`，其他未预期异常记录日志并返回 500（不再所有异常皆 200）。
- `attachIllustrations` 在创建项目/种子时输出生成 warnings 日志，失败时记录 warn 并保留原项目（不静默吞掉）。
- 前端增强 UI 控件：设置页 `#set-lip-sync/#set-motion/#set-motion-style/#set-ppt-storyboard` + `[data-enhancement-health]`；项目设置弹窗 `#ps-*` + `inherit`（空值=清除 override）+ `[data-effective-summary]`；项目页 `[data-effective-row="lipSync|motion|pptStoryboard|timing"]` 展示有效值/来源/就绪度/最近耗时；任务页显示耗时分解。
