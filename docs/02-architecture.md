# 02 · 架构

## 1. 运行时拓扑

```
┌──────────────────────────────────────────────────────────────┐
│ 浏览器 (frontend/public, 原生 ES Module)                      │
│   作品库 / 新建口播 / 分镜编辑 / 手绘图 / 图文版 / 发布台        │
└───────────────┬──────────────────────────────────────────────┘
                │  HTTP + SSE (/api, /api/events)
┌───────────────▼──────────────────────────────────────────────┐
│ backend/src/server.ts   路由表 + 静态托管                      │
│   ├── store.ts        SQLite 读写（项目/任务/形象/排期/账号）    │
│   ├── queue.ts        单并发任务队列                           │
│   ├── pipeline.ts     渲染流水线（11 个阶段）                   │
│   ├── content.ts      选题、脚本、改写、发布包、质检、成本        │
│   └── media.ts        FFmpeg 命令组装与合成                     │
└───────┬───────────────┬────────────────┬─────────────────────┘
        │               │                │
        ▼               ▼                ▼
  Edge TTS / SAPI   backend/engines/*.py   FFmpeg (.tools/)
   (配音)            (手绘/动作条/图文版)    (合成/转码/抽帧)
        │               │                │
        └───────────────┴────────────────┘
                        ▼
                 data/ (SQLite + 媒体)
```

单进程：HTTP 服务与任务队列在同一个 Node 进程里，队列并发度为 1（渲染是 CPU 密集的，并发没有收益）。

## 2. 模块地图（backend/src）

| 文件 | 职责 |
| --- | --- |
| `server.ts` | 路由表（40+ 端点）、SSE 事件、静态文件托管、启动引导 |
| `config.ts` | 路径与环境变量解析（`data/`、`.tools/`、`backend/engines/`、端口） |
| `db.ts` | SQLite 连接与迁移执行器（`database/migrations/*.sql`） |
| `store.ts` | 领域对象的 CRUD 与行↔对象映射 |
| `types.ts` | 共享类型（Project / Script / Job / Plan / Avatar / Voice …） |
| `content.ts` | 选题角度、脚本生成（短视频结构 + 长视频章节结构，按内容配方调整语气/句式/金句密度）、六种改写、发布包、QC、成本 |
| `recipe.ts` | 内容配方：语气、句式（均衡/短句/叙事）、金句密度（少/适中/高），预设与账号/全局优先级解析 |
| `llm.ts` | 兼容 DeepSeek 的 LLM 客户端（未配置时全部走本地规则） |
| `tts.ts` | Edge TTS 优先（可配置重试）、本地离线兜底（Windows SAPI / Linux espeak-ng）、逐镜合成、语速与运行态降级状态 |
| `auth.ts` | 多用户账号、scrypt 密码、会话（哈希 token/CSRF）、登录限流、认证模式（off/basic/hybrid/users）与请求认证上下文 |
| `auth-api.ts` | `/api/auth/*` 登录/会话/注销/改密接口与管理员的 `/api/users` 用户 CRUD |
| `avatar.ts` / `preview.ts` | 2D 形象渲染与预览图缓存（调用 `avatar-engine.py`） |
| `wav2lip.ts` / `driver.ts` | 照片口型（Wav2Lip）与外部数字人驱动服务接入 |
| `realtime.ts` | 实时演播室（本地 Wav2Lip 服务，SSE 推流） |
| `illustration.ts` | 场景目录、表情选择、配图规划（逐镜 / 关键镜 / 关闭）、调用 `stick_illustration.py` |
| `motion.ts` | 动作条生成与缓存（36 张 3 秒循环，按 scene/seed/尺寸/表情/标注/帧数/引擎哈希缓存，原子写入） |
| `carousel.ts` | 图文版（1080×1440 轮播 + 配文 + 打包） |
| `media.ts` | FFmpeg 参数组装、ASS 字幕（片头标题为 PiP 预留安全区）、成片渲染（单链 / 分段） |
| `bgm.ts` | BGM 曲目目录与文件解析 |
| `pipeline.ts` | 任务执行：配音 → 数字人 → 插图 → 字幕 → 合成 → 产物落盘 |
| `queue.ts` | 队列进出与运行态快照 |
| `events.ts` | 进程内事件总线，供 SSE 推送 |
| `recovery.ts` | 启动恢复：把上次进程遗留的 `running/queued` 任务标为 `interrupted`，释放卡住的项目 |
| `observability.ts` | 结构化 JSON 日志开关（`VOICESTAGE_LOG=1`）与流水线耗时分解格式 |
| `maintenance.ts` | 启动清理：移除过期的 `data/tmp` 渲染目录与 `data/cache/motion/.tmp-*` 暂存目录 |
| `lifecycle.ts` | 优雅停机：停止接收连接、取消活动任务、WAL checkpoint、关闭 SQLite 后退出 |
| `health.ts` / `disk.ts` | 健康检查：数据库、字幕字体、插图引擎、数据盘剩余空间 |
| `probe-cache.ts` | 探测结果 TTL 缓存：并发合并、过期重探、拒绝不缓存、`DEVFLOW_PROBE_TTL_MS` 可调；供 FFmpeg/Edge/2D 动画/实时引擎/字体探测复用 |
| `analytics.ts` | 发布数据的 30 天聚合 |
| `seed.ts` | 种子数据写入、首次启动的素材生成（形象/背景/BGM） |
| `http-utils.ts` | JSON 响应、multipart 解析、静态文件、SSE 辅助 |
| `fonts.ts` | 跨平台中文字体发现（字幕 ASS 字体族 + 渲染工作目录字体文件） |
| `zip.ts` | 无压缩 ZIP 写入（导出图文版素材包） |
| `utils.ts` | 字数、时长估算、断行、哈希、ID 等纯函数 |

## 3. 一次渲染的完整时序

```
POST /api/projects/:id/render
  └─ 建 job(status=queued) → queue.enqueueJob → 202 { job }

pipeline.executeJob(job):
  2%    准备中      建 work 目录、读设置、准备字体
  5%    配音合成    tts.synthesize() 逐镜 → tts-N.mp3
  54%   音频拼接    按镜头时长拼接，生成 voice.wav + 段落时间轴
  57%   背景音乐    BGM 淡入 + sidechaincompress 自动闪避人声
  58%   数字人动画  内置形象：逐帧口型（avatar-frames/%05d.png）
        照片口型    真人照片：Wav2Lip 生成口型视频
        数字人驱动  配置了外部服务：调用服务生成
  59%   手绘插图    illustration.planIllustrations() → Python 渲染每镜一张
  60.5% 人物动画    每段 clean plate + 36 张动作循环（失败回退静态）
  60%   字幕排版    ASS 逐镜字幕 + 水印，写 subs.ass
  63%   画面渲染    插图 ≤12 段：单条滤镜链；>12 段：分段渲染后拼接
  95%   整理产物    video.mp4 / voice.m4a / subtitles.srt / poster.jpg / illustration-*.png
  100%  done

 SSE /api/events 实时推送 job 进度与日志到前端
```

## 4. 关键设计

### 4.1 脚本：两套结构，一条判据

`content.ts` 的 `generateScript()` 按目标时长分流：

- **≤180 秒**：钩子 + 痛点/方法/案例/金句 + 行动，3–9 个镜头。
- **>180 秒**：章节制 —— 每章「引入 + 3 个要点 + 1 句金句」，按目标时长选 3–14 章，**逐句成镜**，再迭代收敛到目标时长（实测偏差 < 1%），单镜封顶 14 秒。

一句一镜是刻意设计：配图、替换、重录都以镜头为粒度，长视频才不会变成「几段 30 秒的长镜头」。

### 4.2 配音

逐镜合成后按镜头时长拼接，好处是单镜失败可重试、可单独改语速。Edge TTS 不可用时回退 SAPI，语气会差一些但流水线不断。

### 4.3 数字人

三条路径共用一个出口：`pipeline` 只关心「有没有 avatar-frames 目录」。

| 路径 | 触发 | 产物 |
| --- | --- | --- |
| 内置 2D | 默认 | `avatar-frames/%05d.png` 逐帧 |
| 照片 Wav2Lip | 形象 kind=upload | 一段口型视频 |
| 外部驱动 | 设置里配了 driver URL | 一段视频或帧序列 |

### 4.4 手绘解释图

三层：**场景目录**（20 个）→ **规划**（按 purpose 与关键词打分，同片去重）→ **渲染**（Python 逐张出图）。表情是第四维：按台词情绪选 8 种之一，并带眨眼与微表情。

引擎是纯 Pillow 程序化绘制，2 倍超采样后缩小得到抗锯齿手绘线，线条带抖动，因此不需要任何 AI 绘图模型，也不需要 GPU。

20 个场景的默认标注只在引擎的 `SCENE_META` 维护一份：场景绘制函数用 `ctx.lab(SCENE_META[id][1])` 补齐标注，`--check` 输出 `sceneMeta` 供自检，TS 侧 `SCENE_DEFAULTS` 与 `references/metaphor-library.md` 的默认标注列由单测强制与之一致。

### 4.5 人物动画

每段插图先渲染一张「没有角色」的底板，再渲染 36 张透明画（角色在动作），按 12fps 播放形成画二拍（36 张 = 3 秒循环）。这样既有手绘的顿挫感，又不会因为 25fps 逐帧抖动而闪烁。

底板与动作条缓存在 `data/cache/motion/<key>/`（`clean.png` + `rig.json` + `motion/frame-*.png` + `tile.json`）：key 是对 scene、seed、尺寸、表情、标注、帧数与 Python 场景引擎内容哈希的 SHA-256 截断，同参数跨项目、跨任务直接命中；写入先在 `.tmp-*` 暂存目录完成，再原子 rename 成正式目录，崩溃留下的半成品不会被当成命中。单个缓存条目不完整（缺帧/缺元数据）时会自动重建。清空 `data/cache/` 是安全的，只会让下一次渲染重新生成。

### 4.6 合成

两条路径：

- **单链**（插图 ≤ 12 段）：一次 FFmpeg 调用，每段插图一层 overlay。
- **分段**（插图 > 12 段）：先出干净底板 → 按插图窗口切段 → 2–3 段并发 ffmpeg（`segmentConcurrency()`，`DEVFLOW_SEGMENT_CONCURRENCY` 可调）→ 按时间轴顺序 concat → 最后统一烧字幕、片尾、音轨。单段失败会停止派发新段并等待在飞段收尾后再抛错，避免残留半成品。

分段的起因是 10 分钟 / 74 段插画的滤镜链在初始化阶段就耗尽内存（8.7GB、输出 0 字节）。分段后同样的片子约 25 分钟出片。

### 4.7 质检

规则式检查，不调用 LLM，因此离线可用、结果稳定。分值用于「能不能直接发」，逐项说明用于「改哪里」。

### 4.8 图文版

复用同一份分镜与配图，产出 1080×1440 的轮播页；上传的自定义配图也会被复用。

## 5. 数据流：状态与产物

- **项目**：`projects` 表一行 = 一条内容；脚本、媒体、质检、成本都以 JSON 列存放，便于整体更新。
- **任务**：每次渲染一行 `jobs`，保留日志与阶段，用于任务中心与故障排查。
- **产物**：`data/media/projects/<id>/`（video.mp4 / voice.m4a / subtitles.srt / poster.jpg / illustration-N.png）。
- **临时**：`data/tmp/<project>-<job>/`，渲染结束可清理。

### 5.1 启动恢复与任务状态

队列只在内存里，所以进程重启时 SQLite 里仍是 `running`/`queued` 的任务都属于上一个进程。`recoverInterruptedJobs()` 在服务监听前执行：

1. 把这些任务改成 `interrupted`（阶段「已中断」、写入原因与 `finishedAt`、追加一条可重试的 warn 日志）。
2. 把仍停在 `rendering`/`queued` 的项目改成 `failed` 并写入中断原因，避免项目被永久锁在「生成中」。
3. 任务中心与项目页对 `interrupted` 显示「重试」按钮，`POST /api/jobs/:id/retry` 创建新任务重新入队。

任务成功结束时会在日志里追加一行 `耗时分解：配音 … · 插图 … · 人物动画 … · 合成 … · 总耗时 …`；设置 `VOICESTAGE_LOG=1` 后，任务开始/完成/失败与启动恢复还会各输出一行 JSON（`kind: "job"` / `"recovery"`），供日志采集使用。

### 5.2 运维生命周期

- **启动**：`recoverInterruptedJobs()` → `cleanupStaleTemp()` → 素材/种子/静态资源 → 监听端口 → 后台预热健康探测（不阻塞请求）。`cleanupStaleTemp()` 删除 `data/tmp` 中超过 `VOICESTAGE_TMP_TTL_HOURS`（默认 24h）的渲染目录，以及 `data/cache/motion/.tmp-*` 崩溃残留。
- **停机**：SIGINT / SIGTERM 触发 `lifecycle.ts` 的 `createShutdownController()`：取消活动任务 → 关闭 HTTP（先关空闲连接，1.5s 内强制关闭 SSE 长连接）→ 等待队列在剩余预算内收敛（总预算默认 5s）→ 关闭实时演播室 → `PRAGMA wal_checkpoint(TRUNCATE)` → `db.close()` → exit 0；重复信号共享同一次停机。
- **备份**：`scripts/backup.mjs` 用 `VACUUM INTO` 生成一致性 SQLite 快照，复制 `media/` 与 `uploads/`，校验 `integrity_check` 并写 `manifest.json`（sha256、迁移列表、表行数），最后原子改名发布；详见 `docs/10-commercial-readiness.md`。
- **探活**：`GET /api/health` 汇总 ffmpeg / db / fonts / illustration / disk，任一关键项失败返回 503；`/api/bootstrap` 复用同一套检查。

## 6. 扩展点

| 想加的能力 | 改哪里 |
| --- | --- |
| 新场景/新画法 | `backend/engines/stick_illustration.py` + `illustration.ts` 的 `SCENES` |
| 新配音引擎 | `tts.ts` 增加分支，`types.ts` 增加枚举 |
| 新数字人 | `pipeline.ts` 的分支 + 一个 provider 模块 |
| 新字幕风格 | `media.ts` 的 `writeAssFile()` 样式表 |
| 新质检项 | `content.ts` 的 `runQc()` |
| 新平台发布 | `types.ts` 的 `Platform` + `content.ts` 的 `generatePublish()` |

## 6.1 认证与权限（T-37）

- 认证模式由 `DEVFLOW_AUTH_MODE` 控制：本地默认 `off`；旧部署设置 Basic 环境变量时默认 `basic`；线上由 `deploy.sh` 以 `hybrid` 验证后切到 `users`（见 `adr/0005-auth-rbac.md`）。
- 请求进入时先解析认证上下文（`requestAuth(req)`）：`users` 模式校验会话 Cookie + CSRF/Origin；`hybrid/basic` 保留 Basic，`hybrid` 额外接受应用会话。
- API 路由前统一做 RBAC：`/api/users*` 仅 admin；`PUT /api/settings` 仅 admin；其他非 GET 默认要求 admin/editor；所有业务 GET 对已认证角色开放。
- 密码只保存 scrypt 哈希；会话表只保存 token 的 sha256；会话/限流/用户表见迁移 `0004_auth.sql`。

## 7. 取舍记录

- 为什么不用 Go/Vue、为什么坚持零依赖：`adr/0001-tech-stack.md`
- 为什么没有登录与权限：`adr/0002-auth-design.md`
- 为什么 Python 引擎在 `backend/engines/`、二进制在 `.tools/`：`adr/0003-repo-layout.md`

## 8. 动态头像、口型与分镜动效链路（T-45–T-51，2026-12-21）

- **设置单一事实来源**：`render.lipSync`（on/off/auto）、`render.motion`（off/basic/rich）、`render.motionStyle`（auto/business/sketch）、`render.pptStoryboard` 存储于 settings；`resolveRenderEnhancements(global, project.renderOverrides)` 按 项目显式 > 全局 > 默认 解析并返回 `sources`；旧字段 `illustrationMotion/photoMode/animation` 在读写时派生兼容。
- **口型同步（T-45/T-46）**：上传照片头像在 `lipSync=auto/on` 且权重/引擎就绪时走自研 `wav2lip_onnx_runner.py`（SCRFD 预检/对齐 → mel → ONNX CPU → 融合 H.264 输出）；无脸/侧脸/模型缺失/超时/失败记 warn 并回退静态角色，不阻断出片；`口型同步命中缓存/推理/融合` 阶段与耗时写入 job 日志与耗时分解；真实照片 60s 线上耗时约 383s。
- **分镜动效（T-48）**：`planMotionTimeline` 产出 MotionTimeline v1（元素分层、入场/强调/退出/转场、时间轴）；手绘分层由 `stick_illustration.py` 输出 layers manifest，base.png 与前景使用同一仿射变换裁剪在安全内容框内；PPT 版式由 `planPptStoryboard` 生成（`ppt-steps` / `ppt-compare-cards`），`pptStoryboard` 关闭再开启会恢复自动 PPT，手动 `savedOverride` 手绘保留。`motion-engine.py` 无头渲染，风格层（sketch 纸纹/双边框、business accent/hairline）绘制在不透明 base 之后、前景之前；时间轴经 `validateTimeline` 安全区/PiP/字幕带校验；帧序列缓存 + 有界并行单镜渲染（默认并发 3，`DEVFLOW_MOTION_CONCURRENCY` 可调 1–4）+ 自适应单镜超时 `clamp(frames*550ms*areaScale+15s, 60s, 300s)`，失败/超时回退静态。
- **前端 T-49（非预览）**：`frontend/public/js/views/enhancements-ui.js` 提供共享控件/状态/来源/耗时 helper；设置页全局值、项目弹窗项目级继承/显式覆盖（支持清除 override）、项目页侧栏状态/来源/就绪度/最近耗时与任务页耗时分解；F6 预览（AC13 播放器）按 P1 延后，接口字段已预留。
- **验证与许可（T-50）**：最终本地门禁 `check 92 modules`、全量 `271 tests / 270 pass / 1 skipped / 0 fail`、E2E 3/3、最终 main 浏览器冒烟见 `docs/07-test-plan.md` 与 `docs/reports/acceptance/2026-12-21-t50-acceptance.md`；线上 T-50b 部署 job `20261222-032518-5212ef`（应用代码 `80d0e44`，2026-12-22 03:25–03:34）成功：offsite 修复首次在线通过、D1 30s 2D 冒烟 302.5s/3 镜、30s 照片口型 `job_a55cebd2e9` done 344.6s（口型 195.2s/分镜 84.6s）、ROI 活跃度 0.7551/0.8406 与基线等价；最终核心 60s 级证据为 PM v5 案例 `prj_119a022d28`/`job_3062e54452` done 688.7s（59.8s/4,757,657B；≤25min；分镜 180.2s 贴 180s 边界记后续性能项）；T-50a 60s 彩排 690.0s 为旧核心 `6c354e9` 历史对照（见 T-50a 报告）。Wav2Lip 权重非商用红线与商用替换路径保持不变，第三方依赖实际解析版本审计锁为 `deploy/docker/requirements-lipsync.lock.txt`（Dockerfile 当前按直接依赖安装，改 Dockerfile 需另行验证）。
