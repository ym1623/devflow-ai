# 06 · 任务清单

状态：✅ 完成 · 🟡 进行中 · ⬜ 待开始 · ⛔ 阻塞

本清单是**唯一的任务账本**。新任务先加到这里再动手；完成后更新状态并写清验证方式。

## 本次交付（P5 工程化）

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-01 | 建立 `devflow-ai` 目录骨架（docs/frontend/backend/database/tests/deploy/scripts） | ✅ | `docs/02-architecture.md` 目录地图与实际一致 |
| T-02 | 后端源码迁入 `backend/src`，引擎迁入 `backend/engines` | ✅ | `scripts/check.mjs` 46 个模块全绿；服务可启动 |
| T-03 | 前端迁入 `frontend/public`，后端托管路径改为 `frontend/public` | ✅ | 打开 `/` 正常渲染页面 |
| T-04 | 抽出 `database/migrations`（0001 基础表、0002 片尾列）+ 迁移执行器 | ✅ | `node scripts/migrate.mjs` 报告两个版本；`schema_migrations` 有记录 |
| T-05 | 种子数据外置到 `database/seeds/*.json`，`seed.ts` 优先读取 | ✅ | 全新数据库启动后 bootstrap 返回 7 形象 / 5 音色 |
| T-06 | 二进制改由 `.tools/` 承载（ffmpeg、pyenv、wav2lip），脚本一键链接 | ✅ | `scripts/setup-tools.ps1` 成功；`/api/health` 报 ffmpeg ok |
| T-07 | 首次启动自动生成静态素材（`ensureArtwork`） | ✅ | 空 `data/` 启动后 `data/media/avatars` 有 PNG |
| T-08 | Python 引擎感知 `VOICESTAGE_DATA`，仓库根改三级 | ✅ | 临时数据目录下生成素材成功 |
| T-09 | 三层测试：unit（16）、integration（8）、e2e（1） | ✅ | `scripts/test.ps1` 全绿；`E2E=1` 通过 |
| T-10 | 配音云端失败自动兜底 + 一次重试 + 警告日志 | ✅ | 断网/网络抖动时任务继续，日志有 warn |
| T-11 | 文档 10 篇 + ADR 3 篇 + 评审/测试报告 | ✅ | `docs/` 结构完整，链接可点 |
| T-12 | `.gitignore`、`.env.example`、README、AGENTS.md | ✅ | 克隆后按 README 三步可跑 |

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-13 | 种子示例项目补齐手绘配图（复用 `attachIllustrations`） | ✅ | 空库启动后 4 个示例项目均有 5–6 张配图；`scripts/backfill-illustrations.mjs` 可补齐老库 |
| T-14 | 重新渲染不再清空图文版（`media` 改为保留派生字段） | ✅ | 生成图文版（8 页）→ 重新渲染 → 页数仍为 8 |
| T-15 | 浏览器冒烟测试 `tests/browser/ui-smoke.mjs`（17 项） | ✅ | 驱动真实 UI：改文案、换配图、渲染、播放、图文版、任务中心，全绿 |
| T-16 | 成片片头标题与右上角画中画轻微重叠 | ✅ | 已由 T-35 修复：标题限制在 PiP 左侧安全区并裁剪，长标题最多 3 行 |

## 商用量产冲刺（stream 上架前）

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-30 | 跨平台字体解析：字幕字体族、工作目录字体复制、火柴人引擎中文标注字体回退（Windows / macOS / Linux / Docker） | ✅ | 新增 `tests/unit/fonts.test.mjs`（6 例）；无 `C:/Windows/Fonts` 时字体解析仍返回可用中文字体；Docker 镜像内置 Noto CJK + AR PL UKai + fontconfig |
| T-31 | HTTP 层商用加固：畸形 URL 不崩溃、静态/媒体/删除路径穿越防护、413/400 映射、安全响应头、上传与 JSON 大小限制 | ✅ | `tests/integration/hardening.test.mjs`（7 例）+ `tests/unit/http-utils.test.mjs`（2 例）全绿：畸形编码 400、`/media/..%2f` 与 `/..%2f` 403、`DELETE /api/projects/%2e%2e` 保留媒体、超大请求体 413、假图片 400 |
| T-32 | 任务中断恢复与耗时可观测：启动恢复 `running/queued` 为 `interrupted` 并修正项目状态；日志输出配音/插图/人物动画/合成耗时分解；结构化 JSON 日志 | ✅ | `tests/integration/recovery.test.mjs`（5 例）+ `tests/unit/observability.test.mjs`（3 例）：带 running/queued 任务的库重启后任务为 interrupted、项目释放为 failed 且可 retry；真实渲染任务日志含 `耗时分解：…`；`VOICESTAGE_LOG=1` 输出 `kind:"recovery"` / `kind:"job"` JSON 行 |
| T-33 | 人物动作条 + 无角色底板缓存：按 scene/seed/尺寸/表情/标注/帧数/场景哈希缓存并支持原子写入；统一 36 帧 3 秒循环 | ✅ | `tests/unit/motion-cache.test.mjs`（6 例）：同参数第二次渲染缓存命中、零重复渲染；8 个参数各自变化生成不同 key；`.tmp-*` 原子写入与缺帧重建；默认 36 帧；清空 `data/cache/` 安全 |
| T-34 | 火柴人插画 skill / 引擎 / TS 规则一致性：修复 references 路径与帧数说明、对齐场景默认标注、补充 20 场景与确定性/角色隐藏/动画冒烟测试、增加 `--check` 自检 | ✅ | `tests/unit/stick-engine.test.mjs`（7 例，真实 Python 引擎）全绿；`stick_illustration.py --check` 返回 `ok:true`（20 场景/8 表情/16 姿势/确定性隐藏角色检查）；TS `SCENE_DEFAULTS`、引擎 `SCENE_META`、`metaphor-library.md` 三处默认标注一致；skill 文档路径/36 帧说明已对齐 |
| T-35 | 成片片头标题与右上角画中画重叠修复（原 T-16） | ✅ | `tests/unit/media-title.test.mjs`（7 例，9:16/16:9/1:1 × 1080p/720p）：标题 `\clip` 右边界始终 ≤ 最宽 PiP 左边界 - 间隙，标题换行不超宽、不以标点开头；30 秒真实成片抽帧目检标题与 PiP 无重叠 |
| T-36 | 商用运维交付：备份脚本（DB+媒体）、启动清理过期临时目录、优雅停机、健康检查补齐字体/插图引擎/磁盘/数据库、商用准备清单文档与验收记录 | ✅ | `scripts/backup.mjs` 生成可恢复备份（`tests/integration/backup.test.mjs` 4 例：快照/恢复/keep/缺库报错）；`/api/health` 新增 `db` / `fonts` / `illustration` / `disk` checks（api.test 断言）；`lifecycle.test` / `maintenance.test` / `disk-health.test` 覆盖优雅停机、启动清理与磁盘阈值；`docs/10-commercial-readiness.md` 完成 |

## stream 上架冲刺（第二批，2026-12-18）

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-37 | 多用户认证 + RBAC：账号/角色（管理员 / 编辑 / 查看）、登录、会话过期/注销/轮换、登录限流、CSRF、会话固定防护、密码 scrypt 哈希；默认本地单用户兼容；公网可平滑切换并保留回退；管理员初始化/重置脚本与部署文档 | ✅ | `tests/unit/auth.test.mjs`（6 例）+ `tests/integration/auth-rbac.test.mjs`（7 例）：scrypt 哈希与校验、错误凭据通用报错、限流 429、会话过期 401、注销后 cookie 失效、CSRF 缺失 403、viewer 写接口 403、editor 不能管用户/设置、admin 可管；本地 off 模式既有测试 + Basic 兼容测试全绿；`deploy.sh` 先 hybrid 验证再切 users 并支持回滚，`scripts/verify-auth-deploy.mjs` 校验线上登录/401/CSRF/注销；`docs/04` / `docs/08` / ADR-0005 更新 |
| T-38 | TTS 单点与本地离线兜底：Edge TTS 主 + 可配置重试 + 失败自动降级本地离线 TTS（Windows SAPI / Linux espeak-ng）；TTS provider/重试次数/降级原因写入 `/api/health` 与任务日志；Docker 内置运行时与中文语音数据；许可证登记 | ✅ | `tests/unit/tts-fallback.test.mjs`（6 例）：Edge 失败自动降级、重试计数、espeak 分支、无 provider 报错、状态更新；`tests/integration/tts-fallback.test.mjs`（2 例）：模拟 Edge 失败后降级仍完成真实出片且健康/日志显示 degraded；Docker 构建内置 `espeak-ng` 并执行 `espeak-ng -v cmn/zh` 中文合成自检；`/api/health.tts` 新增 `local`/`runtime`/`retries`；ADR-0006 |
| T-39 | 异地备份与监控告警：每日异地备份（DB+media/uploads，保留 ≥7 份）并完成真实恢复演练；监控 `/api/health`、磁盘、任务失败、TTS 失败并接入可用告警通道且实际触发验证；方案/配置/费用写入 `docs/10` | ✅ | `scripts/ops/offsite-backup.mjs`（容器内备份→AES-256-CBC 加密→私有 GitHub 仓库 7 份轮转→解密恢复演练）、`scripts/ops/monitor.mjs`（health/磁盘/失败任务/TTS 降级，去重冷却）、`scripts/ops/alert.mjs`（ntfy + 通用 webhook + 飞书）；`tests/unit/ops.test.mjs`（5 例）全绿；线上 deploy `20261218-132333-325e2a` 实测：首次备份创建私有仓库 `ym1623/devflow-backups`（commit `1898dc5`，6.11MB 加密归档），恢复演练 integrity ok / 4 migrations / 项目3·任务0·计划0 / 用户1 / media 25 文件全匹配；告警实测 ntfy HTTP 200 + 飞书 sent 且 ntfy 收到消息；监控 dry-run 显示 health=true、disk 5.47GB/3.5%、tts.local=espeak；cron 已安装 |
| T-40 | stream 手动上架提交包：产品简介/卖点、定价与授权、隐私与支持（整合产品稿并标注定稿状态）；技术侧补齐截图与演示脚本、安装/部署说明、许可与第三方组件清单；独立目录存放 | ✅ | `docs/13-stream-submission/`：README + 01 产品简介/05 定价授权/06 隐私支持（产品稿同步技术事实）+ 02 安装部署 + 04 第三方许可清单 + 07 外部依赖（平台实名/后台必填为唯一外部依赖）+ 03 截图演示；真实 headless Edge 截图 8 张（含登录/RBAC 用户管理）+ 真实渲染演示成片 `demo/voicestage-demo.mp4`（720×1280 H.264/AAC 15.8s 1.10MB）+ SRT/封面；`docs/11-stream-listing.md` 同步更新；T-26/T-27 标为不做/后置并写原因 |
| T-41 | 上批遗留：便携 exe 的 Python/Pillow 依赖降低（检测/降级/说明/可选自动安装引导）与 Linux 下载路径/macOS 签名限制评估；能验证的验证并记录真实结果 | ✅ | 启动器新增 `findPython3` / `hasPillow` / `ensurePythonPillow`：无 Python 给出 python.org 指引；有 Python 缺 Pillow 自动 `pip install --user pillow numpy`（可 `DEVFLOW_AUTO_INSTALL_PYTHON=0` 关闭），失败给手动命令；`tests/unit/portable.test.mjs` 新增 5 组场景覆盖；`docs/12-packaging.md` 写明降级边界、未内置 Python 原因、替代方案与 Linux/macOS 未实机验证限制；`docs/10` 如实记录 |
| T-44 | 快流程修复：口播工场首屏/接口延迟优化（`/api/health`、`/api/bootstrap` 探测 TTL 缓存 + 启动预热/并发合并；前端 boot 并行与 bootstrap 内嵌 items/scheduledPlans；`/` 短缓存与 modulepreload；部署脚本接入延迟探针） | ✅ | `backend/src/probe-cache.ts` + `media.ts`/`tts.ts`/`realtime.ts`/`avatar.ts`/`fonts.ts` TTL 缓存（默认 30s，`DEVFLOW_PROBE_TTL_MS`）；`tests/unit/probe-cache.test.mjs`（5 例）+ `tests/integration/health-cache.test.mjs`（4 例）全绿；本地 8121 `/api/bootstrap` p95 1691→30.5ms、`/api/health` p95 1680→19.3ms；线上数据与部署证据见 `docs/reports/test/2026-12-18-perf-probe-cache.md`；全量 163 测试 + E2E + 浏览器冒烟 17/17 | T-40 |

## 数字人口型同步 + 分镜 PPT 式动效（2026-12-21，PRD `docs/15-dynamic-avatar-animated-storyboard.md`）

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-45 | 口型同步环境与模型：清理 Docker 构建缓存释放 ≥10GB；接入 `instant-high/wav2lip-onnx-HQ`（备选 `Rudrabha/Wav2Lip` 原版 CPU）；ONNX Runtime CPU 依赖与权重下载/校验到 `data/models/`（不入 git，sha256）；Linux 适配 `wav2lip_runner`；`/api/health` 增加口型/2D 动画状态；`THIRD_PARTY_NOTICES.md`/`docs/10` 登记 Wav2Lip 非商用许可风险 | ✅ | 清理前后 `df -h` 可用 ≥10GB；容器内 `python3 -c "import onnxruntime"` 成功；权重 sha256 校验通过、缺失可降级；`/api/health` 返回口型就绪/降级状态；许可文档更新（PRD AC7/AC10/AC12）（M1 证据：docs/reports/test/2026-12-21-lipsync-m1-t45-t47.md） |
| T-46 | 照片角色口型同步管线：pipeline 接入口型视频生成（上传照片+整轨音频），PiP/全屏转场/片尾使用动态角色；结果缓存；无脸/模型缺失/超时自动回退静态（job 仍 done，日志有 warn）；耗时分解新增「口型同步」；设置开关 | ✅ | 上传照片 30 秒/60 秒成片渲染 `done`，抽 ≥6 帧核对嘴型随语音开合、PiP 与全屏均为动态；4 种异常回退测试通过；口型阶段耗时记录（30 秒 ≤10 分钟，>20 分钟自动回退）；关闭开关等价旧静态流程（PRD AC1/AC2/AC5/AC9/AC13）；M2 证据：docs/reports/test/2026-12-21-lipsync-m2-t46.md（T-46 实现与 fake/本地模式全量回归通过；真实权重 30/60 秒成片抽帧与耗时列入 T-50） |
| T-47 | 内置 2D 形象动画恢复：Dockerfile 补齐 Pillow/numpy/pypinyin 等依赖；`avatar-engine.py` 容器可用；health/e2e 断言；内置形象口型/眨眼/头部动作验证 | ✅ | 镜像重建后容器 `python3 -c "import PIL,numpy,pypinyin"` 成功；`/api/health.animation.ready=true`；内置形象成片抽帧 ≥3 个时间点嘴型/表情/头部有变化（PRD AC3）（M1 证据：docs/reports/test/2026-12-21-lipsync-m1-t45-t47.md） ；T-50 在线抽帧补齐：30s 真实成片 `prj_fc708bde0f` 抽 0.30/0.55/1.20/5.00/11.84/22.28s 共 6 帧（2D 林岚全屏表情/口型与 PPT PiP 变化，`docs/reports/evidence/2026-12-21-t50b/30s-builtin-avatar-*.jpg`），不再仅依赖合成人像 PNG|
| T-48 | 分镜动效引擎与合成（内置手绘分镜元素级 + 自定义图基础动效）：分镜元素分层与时间轴；动效库（入场/强调/绘制/转场）≥6 种具体效果 + ≥2 套风格（商务 PPT/手绘火柴人）；按台词分句时序错峰对齐；内置火柴人手绘分镜（20 场景：角色 + 场景/标注/箭头/图表元素）元素级动效；自定义上传图基础运镜 + 转场（F4，P0）；缓存可复现；渲染集成与超时回退 | ✅ | 30 秒 E2E 或 60 秒样例（≥3 镜含 ≥1 镜内置手绘分镜）每镜手绘分镜 ≥2 个元素级动效、覆盖 ≥3 类效果（抽帧截图，AC5）；元素顺序与台词一致、偏差 ≤1.0s、保持 ≥1.2s（AC6）；安全区不遮挡（T-35/字幕回归，AC7）；同项目两次渲染时间轴/关键帧一致、缓存命中（AC8）；上传自定义图替换一镜后有推拉+过渡基础动效、关闭动效变静态（AC9）；M3 证据：docs/reports/test/2026-12-21-lipsync-m3-storyboard.md（分层/时间轴/缓存/回退与混合 E2E 通过；容器 30/60 秒性能与最终抽帧留 T-50） ；T-50b 复评修复：手绘 base.png 与前景同仿射变换并裁剪在安全内容框、sketch 纸纹/双边框画在不透明 base 之上、16:9/1:1 实帧核验（`local-*` 证据 + `motion-engine`/`storyboard-motion` 测试）；线上 30s 3/3 镜、60s 6/6 镜动效实测通过；T-50b 最终验收：线上 30s 照片口型 3/3 镜动效、60s 彩排 6/6 镜、16:9/1:1 实帧与 E2E 3/3 通过，详见 `docs/reports/acceptance/2026-12-21-t50-acceptance.md` |
| T-49 | 设置/状态/预览/前端：口型·动效开关与风格设置（**全局 + 项目级，项目级覆盖全局、未设继承全局**，SQLite 持久化）；设置页与项目页显示启用状态、模型就绪/降级；任务中心/项目页状态展示；分镜动效预览播放器为 **P1 可延后**（未做由产品经理列已知差距，不阻塞本轮 Go）；浏览器冒烟补断言 | ✅（F6 预览 P1 延后，已知差距） | 全局页与项目页开关刷新保持；优先级 3 种情况验证（全局关+项目开→开；全局开+项目关→关；未设→继承全局）；设置页与项目页状态展示可断言/截图；浏览器冒烟 17 项全绿、无 console 异常（AC10）；预览若做需满足 AC13，不做则验收报告列为已知差距 ；T-50b 前端：设置页/项目设置弹窗四项增强控件（口型 on/off/auto、动效 off/basic/rich、风格 auto/business/sketch、PPT 开关）、项目继承/覆盖/清除、有效值与来源/健康降级展示、任务耗时分解；`getSettings` 派生旧字段兼容旧 UI；单测 `enhancement-ui` / `project-panes` 通过，浏览器冒烟 17+8 项全绿（`docs/reports/evidence/2026-12-21-t50b/browser-smoke.txt`）；F6 预览按 P1 延后（未宣称完成）；T-50 最终验收：非预览部分通过（209 项单测/浏览器 25/25/线上状态与设置复验）；F6 分镜动效预览按 P1 延后并列为已知差距（AC13，不阻塞本轮 Go） |
| T-51 | 内置 PPT 风结构化分镜生成（F8，P0）：按镜头文本/用途自动生成分层 PPT 版式，至少 2 种版式（流程步骤 / 要点卡片对比）；元素走 F3 动效库与时间轴（错峰入场、高亮/数字滚动/连线生长等）；文本溢出保护与安全区；设置/项目级开关与回退手绘；可复现/缓存 | ✅ | 新建 30/60 秒项目且镜头含步骤/对比类内容时自动生成 ≥1 镜 PPT 风分镜；两类版式各有真实渲染/抽帧证据（≥2 个元素级 PPT 动效，文本不溢出、安全区不遮挡）；关闭开关回退内置手绘/静态（PRD AC6/AC7/AC12）；M3 证据：docs/reports/test/2026-12-21-lipsync-m3-storyboard.md 与 docs/reports/evidence/2026-12-21-m3/ ；T-50b：PPT 开关 off→on 恢复修复（auto hand-drawn 不再被排除，仅 `custom`/`savedOverride` 手绘覆盖排除；单镜手动重绘显式 `savedOverride:true` 并为批量重绘保留）；1:1 紧凑两卡保留步骤详情（720p/1080p 实测）；报告与证据同步；T-50b 最终验收：线上 30s/60s 两版式实帧、PPT 开关回退与 1:1 紧凑卡片测试通过，详见最终验收报告 |
| T-50 | 文档/测试/性能/验收：更新架构/API/测试/许可/商用差距文档；全量 check+unit+integration、E2E 30 秒片、浏览器冒烟；30/60 秒真实渲染耗时与分解记录；`deploy.sh` 部署线上；产品验收报告 | ✅ 完成（产品验收 Go + 非实现者技术评审 Go，带已知差距；AC13 F6 预览 P1 延后） | `node scripts/check.mjs` 全绿；unit+integration 全绿；`E2E=1` 30 秒片通过；浏览器冒烟 17 项通过；文档与许可更新（含 Wav2Lip 非商用已知差距与商用替换路径）；30 秒片端到端 ≤12 分钟、60 秒 ≤25 分钟或有优化/降级说明；线上部署健康且真实成片可播；生产验收报告 Go/No-Go（PRD AC14/AC15） ；T-50b：check 91 模块、全量 264 tests/263 pass/1 skip/0 fail、E2E 全绿、浏览器冒烟 17+8、TDD 红灯日志归档、许可复核（lockfile `deploy/docker/requirements-lipsync.lock.txt` + libsndfile/opencv/llvmlite 校正 + Wav2Lip 红线保留）、16:9/1:1 实帧证据；待确认后部署并补 30s 照片口型线上实测/ROI 等价抽检/最终交叉验证（未宣称最终 Go）；最终：main `80d0e44` 部署 job `20261222-032518-5212ef` success（offsite 修复首次在线通过；D1 302.5s/3 镜），check 92 / 全量 271/270/1/0 / E2E 3/3，线上 30s 照片口型 `job_a55cebd2e9` done 344.6s（口型 195.2s）、ROI 活跃度与基线等价（0.7551/0.8406）、outroSeconds=3.2、既有项目未动；最终验收报告 `docs/reports/acceptance/2026-12-21-t50-acceptance.md`；最终结论见验收报告 §8 技术评审（Go with known gaps）与产品验收报告（Go，带已知差距）；v5 最终案例 `prj_119a022d28`/`job_3062e54452` done 688.7s（59.8s/1080×1920/4,757,657B；PM QA 通过 mouth 帧差 2.65–9.90，30s 分镜 84.6s/60s 级分镜 180.2s 贴边界记后续）；最终收尾：main `1dd3e75` / 应用代码 `80d0e44`（部署 job `20261222-032518-5212ef` success、offsite 首次在线 ok），30s 最终核心 `job_a55cebd2e9` **344.8s**（内部分解 344.6s），v5 最终案例 `prj_119a022d28`/`job_3062e54452` **688.7s**（59.8s/1080×1920/4,757,657B；PM QA mouth 帧差 2.65–9.90 vs v4 0.08–0.54），非实现者技术评审 Go with known gaps 见 `docs/reports/acceptance/2026-12-21-t50-acceptance.md` §8，产品验收 Go 见 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md` |
| T-52 | 照片口型全屏呈现优化（后续改进，非本轮阻塞）：默认改工作室卡片/PiP 或品牌背景+可控尺寸主持人，避免 driverVideo 1080 全屏人脸（Wav2Lip 96×96 放大糊块/眼镜重影、与插图淡入双曝）；可含自动工作室合成构图 | 后续改进（非本轮阻塞） | PM v1 QA（`prj_119a022d28`）记录：本轮不改当前实现、不阻塞 T-50 与下划线热修；后续排期实施，验收时保持现有真实口型能力并做呈现级构图优化。 |
| T-53 | PPT 对比卡片空白优化（已并入 T-56 视觉升级，2026-12-22）：`ppt-compare-cards` 9:16 改上下堆叠+高度自适应+更大字号，彻底消除固定 642px 大空卡 | 并入 T-56 | PM v2 交付后提出；由协调人建跟踪事项，登记为候选 T-53，与 T-52 同节；颜色/underline 热修与 T-50b 验收不阻塞。 |
| T-54 | 成片 URL 缓存失效优化：`videoUrl` 增加版本参数 `?v=<jobId/updatedAt>` 或改文件名，避免 Cloudflare/CDN 缓存旧成片（PM v4 发现直接 `video.mp4` 为旧版 4,535,629B，加 `?v=418d78bd91` 才是最终版 4,314,099B）；可含静态媒体缓存策略检查 | ✅ | 已由 T-58 落地：`videoUrl` / `audioUrl` / `srtUrl` / `posterUrl` / 插画 / 自定义图 / 图文版统一带 `?v=`；全量测试与线上验证见 T-58。 |
| T-55 | Wav2Lip 输入/mel/chroma 深度质量改进（探索，非本轮）：继续评估上游基线色偏、输入/归一化/后处理或替代模型方案，提升嘴部色度与 96×96 清晰度 | 后续改进（非本轮阻塞） | 本轮 `03cfb85` 已修复口型静止+偏色（masked-first BGR + fmin=55 + 源脸色度迁移）并随 T-50b 验收；其余探索不在本轮范围，保留诊断脚本 `scripts/ops/wav2lip-color-*` 供后续参考，不改已验收 T-50b 行为。 |

## PPT 风分镜视觉升级（2026-12-22，PRD `docs/16-ppt-storyboard-visual-upgrade.md`，负责人要求 UI 走查/字体字号间距风格最佳）

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-56 | PPT 风分镜模板视觉升级（覆盖原 T-53）：重设计 `ppt-steps` / `ppt-compare-cards` 的字体阶梯（页标题 ≥64px、卡片标题 ≥40px、要点 ≥32px、eyebrow ≥26px、metric 带单位）、间距栅格（边距 56/卡片内边距 28–32/圆角 16–20/卡片间距 16–20）、布局去重（页标题不重复首卡/去裸 metric）、`ppt-compare-cards` 9:16 上下堆叠+高度自适应+VS 徽标+A 中性/B 强调风格、`ppt-steps` 卡片自适应/当前卡强调/连接线、`sketch` 同尺度、时间轴/安全区/预览/测试更新 | ✅ 完成（独立美工走查通过 + 产品验收 Go，带已知差距；V-01 样例 + V-01g 通用化均关闭）：PM 最终复验签署 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174`：**V-01g 关闭（P1 清零）、独立美工走查通过（P0=0/P1=0）、T-56/T-57 产品验收 Go（带已知差距）**；实现方未自签历史说明保留。最终 V-01g 代码 `0524172`（CI run `51324210309` success）；v4 为最终有效证据（v3 样例派生证据 SUPERSEDED，V-01 复验历史保留；v2/旧 61.6s 作废）；已知差距不阻塞：Wav2Lip 非商用/96×96 清晰度（T-52/T-55）、T-54 `?v`、V-03/V-04/V-05、原始 ASS 未持久化 | 最终签署报告：`docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md`（@`90de174`）；v4 证据：`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/`；v4 验收说明：`docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v4-v01g-evidence.md`；测试报告：`docs/reports/test/2026-12-23-t57-v01g-subtitle-fix.md`；最终样例：60s `prj_56059c37e5`/`job_a2c41522bb` 60.92s/7,702,636B/分镜 147.6s≤180s；30s `prj_1368aa1e96`/`job_a22d01a903` 30.08s/2,516,929B/分镜 66.4s≤90s；部署 job `20261223-194646-4ac846` success（offsite 3 片 190,078,496B+restore ok）；CI `51324210309`；v4 manifest `manifest-v3-v4-full.json` 158 文件；历史 V-01 修复 `4f2e37e`/`1d898ff` 与 v3 复验保留 |
| T-57 | PPT 视觉升级部署与独立美工走查/验收：deploy.sh 部署→新建或重生成真实项目（含 ppt-steps+ppt-compare-cards）出 before/after 抽帧→按 `visual-design-review` 8 类清单独立美工走查（P0/P1 清零，实现者不自签）→产品验收；P0/P1 退回修复复验循环至通过；交付更新后的 1 分钟样例/抽帧报告 | ✅ 完成（独立美工走查通过 + 产品验收 Go，带已知差距；V-01 样例 + V-01g 通用化均关闭）：PM 最终复验签署 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174`：**V-01g 关闭（P1 清零）、独立美工走查通过（P0=0/P1=0）、T-56/T-57 产品验收 Go（带已知差距）**；最终 V-01g 代码 `0524172`（CI run `51324210309` success）；部署 job `20261223-194646-4ac846` success（code `0524172`；offsite `devflow-backup-20261223-114739` 190,078,496B 分 3 片 94,371,840+94,371,840+1,334,816B + restore drill ok/integrity ok/migrations 5；pre 42 项目 unchanged/post 44；D1 smoke 355.4s；health 200）；最终交付样例（v4）：60s `prj_56059c37e5`/`job_a2c41522bb` **60.92s / 7,702,636B / 分镜 147.6s≤180s**；30s `prj_1368aa1e96`/`job_a22d01a903` **30.08s / 2,516,929B / 分镜 66.4s≤90s**；v4 SRT/ASS 逐条 parity 11/11、4/4，bbox/footer/active/V-02 全过；v3 为 V-01 历史（派生样例证据 SUPERSEDED）、v2/旧 61.6s 作废；实现方未自签历史说明保留；已知差距（不阻塞）：Wav2Lip 非商用/96×96、T-54 `?v`、V-03/V-04/V-05、原始 ASS 未持久化 | 最终签署报告：`docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md`（@`90de174`）；最终有效证据：`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/`；v4 验收说明：`docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v4-v01g-evidence.md`；V-01g 测试报告：`docs/reports/test/2026-12-23-t57-v01g-subtitle-fix.md`；v3 样例作废：`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/SUPERSEDED.md`；v3 历史终验：`docs/reports/acceptance/2026-12-23-t57-visual-design-review-rereview.md`；v4 manifest `manifest-v3-v4-full.json` 158 文件/逐项 bytes+sha256；v4 60s 成片 `https://devflow.codit.top/media/projects/prj_56059c37e5/video.mp4?v=a2c41522bb`；deploy job `20261223-194646-4ac846`；CI `51324210309`；最终文档收尾提交以本次 docs-only 提交后的 main HEAD 为准 |

## 成片交付与缓存一致性（2026-12-24）

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-58 | 成片与媒体 URL 版本化（T-54 落地）：渲染产物与插画/自定义图/图文版 URL 统一 `?v=<renderVersion>`，服务端读取媒体文件统一剥离 query，避免 CDN/浏览器缓存旧成片 | ✅ 已部署（job `20261224-102600-2ab90b` success） | `tests/unit/media-url.test.mjs`（4 例）+ `tests/integration/api.test.mjs` / `ppt-storyboard.test.mjs` / `e2e` 断言：创建与重绘插画 URL 带版本且 HTTP 200；重渲染后 video/poster/illustration URL 版本变化；导出与时间轴读取仍命中文件 |
| T-59 | 渲染 ASS 字幕落盘留档：渲染后将 `subs.ass` 复制到项目产物目录 `subtitles.ass` 并写入 `media.assUrl`（带版本），便于审计与复现 | ✅ 已部署（job `20261224-102600-2ab90b` success） | `tests/unit/project-panes.test.mjs` 断言成片播放器提供 ASS 下载；`E2E=1 tests/e2e/render.test.mjs` 通过（110s）：`subtitles.ass` 存在且含 `[Script Info]`、`media.assUrl` 带 `?v=`；发布包 zip 同时包含 `.srt` / `.ass` |

## 1 分钟商用走查 P1×4 整改（2026-12-24）

| ID | 任务 | 状态 | 验证 |
| --- | --- | --- | --- |
| T-60 | devflow-ai 1 分钟商用走查 P1×4 整改 + PPT 页标题孤字返工：P1-1 内容截断/数字汉字粘连；P1-2 字幕断词/粘连；P1-3 移动端 390×844 响应式；P1-4 poster 稳定帧；返工 ① PPT 页标题按短语均衡折行（`wrapPptTitleLines`，`ppt-steps`/`ppt-compare-cards` 共用，无末行孤字、保护数字+量词短语、9:16 66px 不回退、16:9/1:1 缩放正常）；② 可选 P2 字幕续行不以「的」开头 | ✅ P1×4 线上复验通过；PPT 标题返工代码已提交/合并/部署（本地测试与离线预览通过）；新 60s 线上样本重渲因 2026-12-24 17:03 起服务器 530 不可达，线上补验待恢复；**待产品经理独立美工复验签署** | 提交 `cf6ce9b`（P1×4）、`2418b82`（PPT 标题折行返工）；部署 job `20261224-154924-e0dab9` + `20261224-165152-263bae` 均 success（`/api/health` 200、users 模式）；本地：`check.mjs` 94 modules，全量 `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` **334 例 333 pass / 1 skip / 0 fail**（125.5s），`E2E=1 tests/e2e/render.test.mjs` 1/1 pass（118.7s），`t60-p1-fixes` 8/8、`t60-ppt-title-wrap` 4/4（12–18 字标题 3 画幅×2 分辨率无孤字、数字+量词不切、compare/steps 共用）；线上初版样本 `prj_ef04b34571` / `job_676adf2e03`（61.4s、5.6s 稳定 poster、ASS/SRT 24 行、mobile-check 57/57）证据保留；返工离线预览 `docs/reports/evidence/2026-12-24-t60-p1-fixes/ppt-title-wrap/`（9:16 = `从选题到成片的` / `4 步流程`）；新样本 `prj_df571b0218` / `job_6f3db94805` 重渲待服务器恢复补验；报告 `docs/reports/test/2026-12-24-t60-p1-fixes.md` |

| T-61 | 负责人 2026-12-25 要求继续升级 PPT 设计：PPT 风分镜 v3 视觉升级 + GitHub 高星 PPT 项目评测。新增 `ppt-metrics` / `ppt-quote` / `ppt-matrix` 三模板，重构 `ppt-steps`（4/5 步正确拆卡、5 步紧凑、高亮与标题入场同步）与 `ppt-compare-cards`（页标题/A-B 卡标题去重、VS 圆环、16:9/1:1 并排），统一 `PPT_TOKENS`（字号/间距/圆角/阴影/内容带 430–1360/动效）；`motion-engine.py` 下划线距字底由 2px 改 5px；共享 `ppt-*` 前缀泛化 + 3 个前端标签；86 个高星 PPT 项目入表（1,642 搜索去重候选；L2=16 实跑/L1=71/L0=1,551；失败与重试如实记录）。 | ✅ 已实现/合并 main/本地验收；（线上部署待服务器恢复） | 分支提交 `1f58abb`、`61d4312`（合并 `296e801`）；`docs/research/2026-12-25-ppt-github-projects.md`、`docs/review/ppt-upgrade-2026-12-25/README.md`（before 9 图 / after 11 图 + 时间线/联系表）；独立基线 P1 compare 标题/A-B 去重、P2 steps 空高亮与下划线贴字均修复；独立复核 Phase2 通过（P0=0/P1=0，`docs/review/independent-baseline-2026-12-25/REPORT-ppt-phase2.md`，after 11/11 PNG 逐字节复现、86 清单审计 PASS、随机 15 仓 gh api 匹配）；PM 美工走查通过（`docs/reports/acceptance/2026-12-28-ppt-lipsync-visual-design-review.md`，P0/P1=0）；`check.mjs` 94 modules；全量串行 **338 tests / 337 pass / 0 fail / 1 skip**；PPT 相关 55/55；`E2E=1 tests/e2e/render.test.mjs` 1/1 pass（115.4s，隔离 temp data）。已知差距：未部署（服务器 530）、新模板 16:9/1:1/sketch after 证据不足（单测覆盖）、长详情单行省略、无 LibreOffice 原生 pptx 验证。 |
| T-62 | 负责人 2026-12-25 要求继续升级数字人主播口型：Wav2Lip ONNX 融合质量升级 + GitHub 高星口型/数字人项目评测。`wav2lip_core.py` 改为嘴部椭圆掩膜（256×256 对齐坐标）+ 源脸高频细节迁移 + 轻度锐化 + 静默帧时序稳定；runner 增 `--enhance 0|1`（默认 1，0 与旧路径逐字节一致）；`lip-sync.ts` 缓存版本 1→2；零新增生产依赖、降级/回退/权重安装契约不变；83 个高星口型/数字人项目入表（711 去重候选；L2=5 CPU 实跑/L1=46/L0=32；含重试与失败）；HyperLips 专项深挖 L1 blocked、No-Go；许可红线与 GPU 路线写入文档/ADR-0009。 | ✅ 已实现/合并 main/本地验收；（线上部署待服务器恢复；Wav2Lip 非商用红线不变） | 分支提交 `dc50eeb`、`1abd671`（合并 `85dae6b`）；`docs/research/2026-12-25-lipsync-github-projects.md`、`docs/research/2026-12-28-hyperlips-deepdive.md`、`docs/review/lipsync-upgrade-2026-12-25/README.md`、`docs/adr/0009-lipsync-quality-upgrade.md`；真实 4s 同人同音频（97 帧）：嘴部 Laplacian 68.664→164.281（2.39×）、Tenengrad 570.575→1807.943（3.17×）、色度 MAE 1.052→0.864、活跃帧比例 0.4948 不变、耗时 7.66→8.16s（+6.5%）；独立复核 Phase2 通过技术复核 P0=0/P1=0（`REPORT-lipsync-phase2.md`，commit `f4c287e`；独立重跑逐字节一致 + 22 仓 API 抽查）；PM 美工走查通过（P0/P1=0）；`check.mjs` 94 modules；全量串行 338/337 pass/0 fail/1 skip；`E2E=1 tests/e2e/render.test.mjs` 1/1 pass（115.4s）。已知差距：L2 仅 5（低于 8–12 目标，CPU/无 GPU/网络限制已记录）、GPU 替代路线未实测、Wav2Lip 非商用仅内测/演示。 |
| T-63 | 两类升级独立复核与 100+ 高星 GitHub 项目清单审计（非实现者 hawksbill）：Phase 1 基线（PPT/2D 数字人/Wav2Lip 未就绪证据 + 审计/评测工具），Phase 2 口型（83 清单 + dc50eeb 技术复核）与 Phase 2 PPT（86 清单 + 渲染/时间线/基线问题修复复核 + hermit 最终态复审）。 | ✅ 本地交付（两阶段报告均已 commit 并合并 main；线上复核待部署后补） | 分支提交 `35566b5`（Phase1）、`f4c287e`（Phase2 口型）、`e9bfe85`（Phase2 PPT + hermit 最终态复审，合并 `c357194`）；报告 `docs/review/independent-baseline-2026-12-25/REPORT.md`、`REPORT-lipsync-phase2.md`、`REPORT-ppt-phase2.md` 与 `PPT-CHECKLIST.md`；工具 `docs/research/independent/{audit-github-list,eval-lipsync,lipsync-metrics,lipsync-ab-metrics,render-ppt-baseline,make-contact-sheet}`；审计结论：PPT 86 唯一 + 口型 83 唯一 = **169 个不重复仓库（≥100）**、均达 ≥55 阈值；Phase2 口型技术复核通过 P0=0/P1=0；Phase2 PPT 通过 P0=0/P1=0；独立复现 after 11/11 PNG 逐字节一致；最终建议：本地技术验收/合入主线 **Go**，对外商用发布/生产上线 **No-Go 暂缓**（未部署/线上抽检、60s E2E 未跑（30s E2E 1/1 通过 115.4s）、Wav2Lip 非商用红线、补充视觉证据与许可/GPU 决策后再评估）。 |

| T-64 | 负责人 2026-12-28「继续开发」：PPT v3.1 打磨（长详情 2 行/dense、quote 顺序与页脚去重、5 步 title=detail 去重、matrix 1:1 标题均衡、48 项 5模板×4画幅×2风格渲染、docs/16 同步）。 | ✅ 已实现/合并 main/本地验收；（未部署：服务器 530） | 提交 `bdaddd8`（合并 `6bb3654`/`7413563`/`d81ea9f`）；`render-v31-fixtures.mjs` 48/48 成功（32.7s，48 PNG/48 timeline/10 联系表）；独立 QA 在临时 worktree 复跑 48/48 PNG+48 timeline+10 联系表 SHA256 逐字节一致、30/30 validate 通过；PPT 测试 53/53（QA）/PPT+集成 61/61（实现者）；全量 unit 278/277/1 skip（QA）；docs/16 更新 v3/v3.1 规则+已知边界（含独立复核 P2-1 极长详情回退单行披露）；PM 美工复验通过 P0/P1=0（`docs/reports/acceptance/2026-12-28-devflow-v31-lipsync-v2-visual-rereview.md`）；独立 Phase B Go（P2-1 长详情压力边界、P2-2 Phase A 既有 UI）。 |
| T-65 | 负责人 2026-12-28「继续开发」：口型 v2（`face_mode`/`pads` 真实生效、移除死参数、脸颊锐化外溢收敛、嘴部掩膜收紧、60s 端到端真实渲染）。 | ✅ 已实现/合并 main/本地验收；（未部署：服务器 530；Wav2Lip 非商用红线不变） | 提交 `91f2388`+`fb008e9`（合并 `562183d`/`7413563`/`d81ea9f`）；4s 同人同音频独立复跑：mouth Laplacian 68.664→166.442（2.42×）、Tenengrad 570.575→1785.106（3.13×）、cheek Laplacian 91.938→93.388（+1.58%，v1 +21.9% 已收敛）、face +1.37%、chroma 1.052→0.877、active 0.4948 不变；enhance0 与旧基线逐字节一致、97 帧差 0；face_mode=1/pads=8、face_mode=0/pads=15、face_mode=1/pads=4 三变体独立复跑输出与提交一致；`tests/e2e/render-60s.test.mjs` **1/1 pass**（实现者：60s 项目→成片 73.08s/1080×1920/5.79MB/render 233.18s；独立 QA 复跑 1/1 pass：73.08s/5.73MB/render 225.02s/全片解码通过）；文档/ADR-0010/证据 v2 齐全；独立 Phase B 口型 v2 Go（P0/P1=0；P2 脸颊 Tenengrad +25% 残留等）；PM 美工复验通过。 |
| T-66 | 负责人 2026-12-28「继续开发」：本地真实浏览器 UI/响应式复验（桌面 1440×900 / 移动 390×844，含 3 个新模板标签）+ 独立 Phase B 复核（非实现者 larvacean）。 | ✅ 本地交付（报告/证据已 commit 并合并 main；线上复验待部署） | 提交 `12d2d66`（Phase A）、`3ff0e35`（Phase B，合并 `d81ea9f`）；`REPORT-browser.md`：真实 Chrome CDP，22 张截图，recheck 236 项 225 pass/11 fail（全部桌面主按钮 38/31px<40px P2）、mobile-check 57/57、ui-smoke 25/25（真实 40.5s 成片播放/图文 7 页/设置控件）；3 新标签 `关键数据`/`金句观点`/`四象限矩阵` 在 API 与项目详情插图面板桌面/移动实际可见；无横向溢出/console error、触控≥44px；`REPORT-phase2-v31.md`：PPT v3.1 Go P0/P1=0、口型 v2 Go P0/P1=0、综合本地 Go；P2：极长详情压力边界、Phase A 既有 UI 3 项、脸颊 Tenengrad +25% 残留；未验证：线上部署/抽检、GPU 模型、60s 上传照片口型成片。 |
| T-67 | 负责人 2026-12-29「继续开发」v3.2：UI P2 收口（移动 390×844 插图卡标题/标签/时间不挤压、桌面主按钮≥40px、移动新建首屏预览置顶）+ 真实 Chrome 全量回归（browser-recheck 目标236/236、mobile-check 57/57、ui-smoke 25/25）。 | ⚪ 进行中 | 计划 docs/plan/2026-12-29-v32-ui-ppt-lipsync.md；UI worker 实现+真实截图；独立 QA Phase C 复核；原子提交（代码/测试/证据/文档）；完成标准：无溢出/无 console error/触控≥44/截图目检通过。 |
| T-68 | 负责人 2026-12-29「继续开发」v3.2：PPT v3.2 边界修复（9:16 4/5 步极长详情 2–3 行自适应不单行回退；5 步 16:9/1:1 详情排版优化；新增极长/5步边界 fixture 真实渲染与时间线/联系表；docs/16/README/测试同步）。 | ⚪ 进行中 | 计划 docs/plan/2026-12-29-v32-ui-ppt-lipsync.md；PPT worker 实现+48+渲染证据；旧 48 项不回退；独立 QA Phase C 复核；原子提交。 |
| T-69 | 负责人 2026-12-29「继续开发」v3.2：口型 60s 上传照片 Wav2Lip 真实 E2E（真实人像+60s 脚本→1080×1920 成片/耗时/解码/口型帧证据）+ 4s A/B 指标回归与脸颊 Tenengrad 残留评估；许可/降级契约不变。 | ⚪ 进行中 | 计划 docs/plan/2026-12-29-v32-ui-ppt-lipsync.md；Lip worker 实现+本机真实 60s E2E 报告；enhance0 逐字节一致、mouth 不退化；独立 QA 复核；原子提交。 |
| T-70 | 负责人 2026-12-29「继续开发」v3.2：独立复核（Phase C）+ 美工复验 + 产品验收 + 推送 origin/main（小批次原子提交；服务器 530 则记录未部署）。 | ⚪ 进行中 | 计划 docs/plan/2026-12-29-v32-ui-ppt-lipsync.md；独立 QA 报告 P0/P1=0；PM 美工复验/产品验收；事项与验收报告更新。 |

## 待定任务（非本轮需求）

> 以下条目来自 `docs/14-content-workflows.md`，经负责人澄清：该文档描述的是产品经理处理需求的两条流程，不是 VoiceStage 出片流程；T-42 / T-43 仅保留登记，状态为**待定（非本轮需求）**，不排期、不在当前上架冲刺中实现。

| ID | 任务 | 状态 | 说明 |
| --- | --- | --- | --- |
| T-42 | 快线预设 + 质检门：创建向导/批量排产增加「快线」预设（默认 30–60 秒、9:16、自动采用推荐角度、跳过分镜确认）；质检分数阈值门（≥80 且无合规红线自动放行；否则一次一键修复/换角度或转慢流程入口） | 待定（非本轮需求） | 待定，非本轮需求；暂不排期、不实现。背景见 `docs/14-content-workflows.md` §5。 |
| T-43 | 慢线锁稿 + 关键帧确认 + A/B 版本：脚本定稿/锁定状态（锁稿前禁渲染提示）；合成前关键帧确认清单（逐镜勾选）；同选题保存 2–3 个钩子/封面版本并排对比 | 待定（非本轮需求） | 待定，非本轮需求；暂不排期、不实现。背景见 `docs/14-content-workflows.md` §5。 |

## 下一步（按优先级）

| ID | 任务 | 状态 | 说明 | 依赖 |
| --- | --- | --- | --- | --- |
| T-20 | 任务中断恢复：启动时把 `running` 标为 `interrupted` 并允许重试 | ✅ | 已并入 T-32；启动自动恢复 + 任务中心/项目页重试按钮 | — |
| T-21 | 结构化日志 + 任务耗时分解（配音/插图/渲染各占比） | ✅ | 已并入 T-32；`observability.ts` 输出 `耗时分解` 日志行与 JSON 行 | — |
| T-22 | 动作条缓存：同场景跨项目复用，减少重复渲染 | ✅ | 已并入 T-33：`data/cache/motion/<key>/` 缓存底板与动作条 | T-21 |
| T-23 | 分段渲染并行（2–3 段并发），进一步压缩长视频出片时间 | ✅ | `renderVideoSegmented` 使用 `runWithConcurrency` 并发 2–3 段 ffmpeg（`segmentConcurrency()` 按 CPU 数取 2–3，`DEVFLOW_SEGMENT_CONCURRENCY=1..4` 可调）；按索引写回 concat 列表保证时间轴顺序；首错停止派发并等待在飞段收尾；`tests/unit/concurrency.test.mjs`（4 例）全绿 | T-22 |
| T-24 | 打包分发：单文件可执行 + 首启引导下载 ffmpeg | ✅ | Node SEA 单文件可执行：`scripts/build-portable.mjs` 把运行时源码/引擎/前端/迁移/种子打包为嵌入资源并注入 Node 运行时；`scripts/portable-launcher.cjs` 首启解压到 `~/.devflow-ai/app-<hash>`、准备 data/tools、自动探测 Python 并下载 ffmpeg（zip/tar.xz 无依赖解析）；构建期仅用 `postject` devDependency；真实 94MB exe 在去掉 PATH 中 Node 后启动成功，`/api/bootstrap` 200、种子/迁移/页面正常；`tests/unit/portable.test.mjs`（4 例）+ `tests/integration/portable-build.test.mjs`（2 例，含真实 exe 启动）全绿；`docs/12-packaging.md` + ADR-0004 | — |
| T-25 | 内容配方化：账号级风格配置（语气、句式、金句密度） | ✅ | `recipe.ts` 定义语气 / 句式（均衡/短句/叙事）/ 金句密度（少/适中/高）与 4 套预设；全局设置 `content` → 账号 `style` → 请求 `recipe` → 显式 `tone` 优先级；项目持久化 `recipe`；创建向导/设置页/账号矩阵/批量排产接入；`tests/unit/recipe.test.mjs`（3 例）+ `tests/unit/script-recipe.test.mjs`（5 例）+ `tests/integration/api.test.mjs` 配方用例全绿 | — |
| T-26 | 3D / 高斯泼溅数字人接入 | ⛔ | 本轮不做：需要 GPU 与 3D 模型权重，超出 CPU 本地渲染与零付费资源定位 | — |
| T-27 | 平台自动发布（抖音/小红书开放平台） | ⛔ | 本轮不做/后置：需平台开放平台资质与实名账号（唯一外部依赖，写入 docs/10）；本轮交付手动上架提交包 | — |
| T-28 | 多语言：英文稿与英文 TTS 对齐断行 | ✅ | 内容配方新增 `language: zh|en`；英文短/长脚本模板与英文改写/角度/QC、`estimateSeconds` 按英文词速估算、`wrapEnglish`/`wrapSubtitle` 英文按词断行并用于 ASS/SRT；英文项目默认英文音色（种子新增 Aria/Guy，中文字色渲染时自动切换）；创建/设置/账号/批量 UI 支持语言；`tests/unit/script-en.test.mjs`（5）、`tests/unit/media-en-subtitle.test.mjs`（3）、`tests/unit/tts-voice.test.mjs`（4）、utils 与 api.test 英文用例全绿 | — |
| T-29 | 前端组件拆分：`project.js` 已 41KB，按面板拆模块 | ✅ | 拆为 `views/project/{common,player,shots,illustrations,carousel,qc,publish,jobs,settings-modal}.js`（单文件 ≤3.3KB），`project.js` 从 42KB 降至约 25KB；`tests/unit/project-panes.test.mjs` 校验各面板独立渲染 + 浏览器冒烟 17/17 全绿 | T-09 |

## 已完成但值得记录的问题

| 问题 | 结论 | 记录位置 |
| --- | --- | --- |
| 74 段插图的滤镜链导致 FFmpeg 内存耗尽 | 改为分段渲染 | `docs/02-architecture.md` §4.6、`docs/reports/code-review/` |
| Windows 命令行 32k 上限 | 滤镜图写入文件，用 `-/filter_complex` | `media.ts` `filterScript()` |
| 每段编码无限循环（1.9 秒段编出 10MB） | 输出加 `-t` | `media.ts` `renderVideoSegmented()` |
| 新机器首次渲染缺形象素材 | `ensureArtwork()` 自动生成 | `seed.ts` |
| Edge TTS 抖动导致整条片子失败 | 重试一次 + SAPI 兜底 | `tts.ts`、`settings.tts.fallback` |

## 任务书写规范

- ID 递增，不复用；取消的任务保留并标注 ⛔ 与原因。
- 「验证」一栏必须是可执行的动作或可观察的结果，不能写「已测试」。
- 一个任务一次提交；跨模块改动拆成多个任务。
