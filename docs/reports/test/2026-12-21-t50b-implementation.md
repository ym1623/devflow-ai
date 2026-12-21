# T-50b 实施测试报告：T-49 非预览前端 + 复评 P2/P3 修复 + T-50 验收/文档准备（2026-12-21）

> **阶段记录**：本文记录当时阶段状态；最终部署/验收口径以 `docs/reports/acceptance/2026-12-21-t50-acceptance.md` 与 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md` 为准。

- **状态**：实施与本地验证完成；**可部署，等待协调人确认产品经理 1 分钟案例渲染完成后执行 `deploy.sh`**。本报告不宣称最终 Go，最终交叉验证由非实现者技术评审 + 产品经理按 AC 实跑。
- **代码/证据提交**：
  - `fba2369` `fix(storyboard): address T-50b residual P2/P3 and add T-49 enhancement UI`（后端修复 + 前端增强 UI + 新测试 + T-50b 采集脚本）
  - `277a5a4` `chore(ops): lock resolved lip-sync Python deps and make T-50 frame collector offline`（47 包解析版本锁 + 只读 SQLite 采集器）
  - 本报告、文档同步、证据与后续脚本随“docs(release): record T-50b implementation, license recalibration and pending acceptance”提交推送（提交号见最终回执）。
- **线上当前状态**：仍为 `6c354e9`（job `20261221-225135-6cae53` success）；**本轮未重启/部署**，产品经理 30s/60s 案例项目未触碰（`prj_0212f0d7b9`、`prj_fa92775e1f`、`prj_fc708bde0f`、`prj_472919691a` 等均保留，采集校验 `prj_0212f0d7b9` updatedAt 仍为 `2026-12-18T10:45:11.281Z` untouched=true）。

## 1. 复评残留 P2/P3 修复（全部落地并有红灯→绿灯）

| 项 | 实现 | 回归测试/证据 |
| --- | --- | --- |
| **P2 PPT 开关 off→on 不恢复** | `selectPptShots` 不再按 `kind==='hand-drawn'` 排除；仅排除 `custom` 或显式 `savedOverride===true`。单镜手动重绘接口写 `savedOverride:true`；`applySavedIllustrations` 保留该标记；批量重绘调用 `applySavedIllustrations` 并保留手绘配置与标记。`ProjectIllustration/PlanItem/SavedIllustrationOverride` 类型同步。 | 新增集成测试 `tests/integration/ppt-storyboard.test.mjs`：仅切换 `pptStoryboard:false→null`（不关 motion）恢复双 PPT；自动 hand-drawn 可升级；单镜重绘 `savedOverride=true`，批量重绘与再次切换后仍保留手绘、另一镜仍为 PPT。单测 `ppt-storyboard.test.mjs` 覆盖 auto vs saved 区分。红灯日志 `red-tests.txt`。 |
| **P2 1:1 方画幅步骤详情被省略** | 非宽屏步骤在单卡估算高度 `<76px` 时走紧凑两卡（PRD 允许 2–5 步），卡片改自适应 padding/字号/detail 行数计算（`compact = h<84`、detail 行按可用高度精确取整避免文本溢出校验失败）；1:1 720p 与 1080p 均保留 2 张步骤卡与详情行。 | 单测 `ppt-storyboard.test.mjs` 断言全 ratio × resolution 步骤模板保留 `step-detail-*`，1:1/720p 为 2 卡详情；实帧 `local-1x1-ppt-steps-business.png`（720×720，2 卡+详情清晰）；16:9 保持 3 卡。 |
| **P3 手绘 base.png 未随前景适配安全框** | `planMotionTimeline` 先计算前景 union→`fitScale/fitX/fitY`，背景元素使用同一仿射变换 `x/y/w/h`（`round(width/height*fitScale)`）；`motion-engine.py` 的 `render_background` 按元素 x/y/w/h 缩放并裁剪合成（不再全画布拉伸）；`validateTimeline` 对 `kind==='background'` 放行越界（允许 base 纸面被画布裁剪，前景仍受安全框约束）。 | 单测 `storyboard-motion.test.mjs`：16:9/1:1 base 宽高小于画布、不放大；`motion-spec` 校验通过；真实 16:9/1:1 抽帧 `local-16x9-hand-drawn-{sketch,business}.png`、`local-1x1-hand-drawn-{sketch,business}.png` 可见 base 白板与桥/人物/标注对齐且不侵入字幕带。背景 transform 数值见 `local-aspect-summary.json`（16:9 x253 y113 w775 h436；1:1 x113 y29 w494 h494）。 |
| **P3 sketch 纸纹/双边框被不透明 base 覆盖** | `motion-engine.py` 调整绘制顺序：先背景元素 → 再 `draw_style_base`（sketch 纸纹/双边框、business accent/hairline）→ 再前景元素；无背景时兜底绘制。 | 单测 `motion-engine.test.mjs`：以不透明白 PNG 为背景资产，sketch preview 边框像素与内部随机采样区非白断言；真实帧对比 `local-16x9-hand-drawn-sketch.png`（米色纸纹+双边框清晰可见）vs `local-16x9-hand-drawn-business.png`（纯白+底部细红线）风格差异明显。 |
| **P3 插图路由异常处理偏宽 / attach 丢 warnings** | 生成/预览/时间轴规划异常留在 `buildIllustrations` 内转 `warnings` + 静态/手绘回退，路由返回 200 保留既有插图；`attachTimeline` 外层也捕获并写 warning；路由最外层未预期异常记录 `console.error('[illustrations] route failed:', ...)` 并返回 500（不再全异常 200）。`attachIllustrations` 输出生成 warnings 日志，失败 catch `console.warn` 并保留项目。 | `illustration-fallback.test.mjs` 既有 7 例保持通过；`ppt-storyboard` 集成测试 5 例通过；异常处理边界实现见 `backend/src/server.ts` / `illustration.ts`。 |
| **P3 报告/证据口径同步** | M3 报告数字更新为最新复跑（264 tests/263 pass/1 skip/0 fail 110.4s；E2E storyboard 33.5s / driver 20.0s / render 110.0s；混合 3 镜成片 28.3s / **1,053,384 bytes** / 耗时 33.8s）；D1 报告补最终 6c354e9 状态、`disk.freeBytes=36,514,562,048`（`freePercent=22`）与 30s 冒烟实际成片 23.68s 说明（TTS 实际音频长度驱动成片时长，目标 30s 脚本 99 字约 23.68s；耗时门禁按实际项目/AC15 判定）。 | 30s/60s 线上 compare/hand-drawn 抽帧 `30s-compare-17.93s.jpg`、`30s-hand-drawn-21.55s.jpg`、`60s-compare-22.26s.jpg`、`60s-hand-drawn-31.16s.jpg`；T-47 内置 2D 形象 6 时间点真实成片抽帧 `30s-builtin-avatar-{0.30,0.55,1.20,5.00,11.84,22.28}s.jpg`（全屏 2D 林岚与 PPT PiP 口型/表情/姿态变化；非仅合成人像 PNG）。 |
| **依赖/许可文档** | `THIRD_PARTY_NOTICES.md` 修正 `numba/llvmlite` 许可为 numba BSD-2 / llvmlite Apache-2.0 WITH LLVM-exception；新增 §5 说明 soxr 不是唯一 copyleft（含 FFmpeg/espeak/edge-tts/libsndfile 等）、wheel 随附库（soundfile libsndfile、opencv wheel bundled libs）、系统包版本（libsndfile1 1.2.0-1+deb12u1、libgomp1、libllvm15、libespeak-ng1）；新增 `deploy/docker/requirements-lipsync.lock.txt` 47 个实际解析版本（来自线上容器 `pip freeze`，job `20261221-234747-9c2500`）；Wav2Lip 非商用红线与商用替换路径保留。 | `docs/13-stream-submission/04-third-party-licenses.md`、`docs/10-commercial-readiness.md`、`licenses/README.md`、`docs/02/03/04/06/07` 同步。 |

## 2. T-49 非预览前端（F5/F6、AC10；F6 预览按 P1 延后）

- 新增 `frontend/public/js/views/enhancements-ui.js`：共享选项/标签/健康卡片/字段渲染/读取 payload/override patch/有效值与来源摘要/耗时分解提取。
- **全局设置页**（`settings.js`）：新增“口型同步与分镜动效”卡片，含 `#set-lip-sync`（auto/on/off）、`#set-motion`（rich/basic/off）、`#set-motion-style`（auto/business/sketch）、`#set-ppt-storyboard`（开/关）、`[data-enhancement-health]`（lipSync ready/degraded/provider、2D animation、motionEngine、storyboard 模板）；保存走 `PUT /api/settings`；与旧“人物动起来”（`illustrationMotion`）及数字人旧字段双向同步，旧字段仍显示且兼容。
- **项目设置弹窗**（`project/settings-modal.js`）：四项增强控件支持“继承全局（当前：… · 来源）”、显式覆盖、清除 override（空值→null）；展示当前生效值/来源与健康降级；保存走 `PATCH /api/projects/:id` `renderOverrides`（沿用 CSRF）；保留原 BGM/片尾/画幅/语速设置。移除 `project.js` 内重复旧弹窗实现，统一使用该模块。
- **项目页/任务中心**：项目页侧栏新增 `[data-effective-row="lipSync|motion|pptStoryboard|timing"]` 显示有效值、项目/全局/默认来源、就绪/降级与最近完成 job 耗时分解；项目任务面板与全局任务中心解析并展示 `耗时分解`（含口型同步/分镜动画阶段与秒数），阶段名本身继续显示在 job 卡片。
- **后端兼容**：`getSettings()` 从新字段派生 `render.illustrationMotion`、`digitalHuman.photoMode/animation`（即使 DB 仅存新字段）；`saveSettings` 继续双向同步。
- **浏览器冒烟**：`tests/browser/ui-smoke.mjs` 原有 17 项 + 新增 8 项，共 **25/25 passed**（隔离数据 + headless Edge，1080×1920 56.1s 成片播放、8 页图文版、任务中心耗时、全局设置保存/旧字段派生/刷新持久化、项目有效状态/来源、项目弹窗控件/继承/生效摘要、项目覆盖写入优先于全局、清除 override 回落全局、零 console 异常）。完整输出 `docs/reports/evidence/2026-12-21-t50b/browser-smoke.txt`；截图保留于本地 `data/tmp/browser-t50b/shots/`（运行态）。
- **F6 预览（AC13 播放器）**：按任务说明为 P1 可延后，本轮未实现，未宣称完成；接口/时间轴字段已预留。

## 3. 本地验证结果（真实命令输出）

| 命令 | 结果 |
| --- | --- |
| `node scripts/check.mjs` | `✓ 91 modules parse`（exit 0） |
| 定向回归（ppt/storyboard/motion-engine/illustration-fallback/ppt 集成） | 28 tests / 28 pass / 0 fail（含红灯后新增断言） |
| 全量 `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | **269 tests / 268 pass / 1 skipped（POSIX-only SIGTERM→SIGKILL）/ 0 fail**，110,430ms，exit 0；原始日志 `data/t50b-full.log` |
| `E2E=1 node --test tests/e2e/storyboard-motion.test.mjs` | **1 pass / 0 fail**，33.5s；成片 28.3s / **1,053,384 bytes**；耗时 `配音 5.6s · 插图 1.4s · 人物动画 0.0s · 分镜动画 17.4s · 合成 9.4s · 总耗时 33.8s`；`分镜动效已生成（3 镜，缓存命中 0 镜，风格 auto）`；抽帧 file-1..4（steps/compare/手绘安全区） |
| `E2E=1 node --test tests/e2e/driver-storyboard.test.mjs` | **1 pass / 0 fail**，20.0s；全屏 driver/PiP/片尾抽帧与时间轴证据通过 |
| `E2E=1 node --test tests/e2e/render.test.mjs` | **1 pass / 0 fail**，110.0s；既有 30s 端到端回归通过 |
| 浏览器冒烟 `node tests/browser/ui-smoke.mjs http://127.0.0.1:8792 9333` | **25/25 passed**，无 console 异常；日志已归档 |
| 16:9/1:1 真实抽帧（本地引擎/PPT 实际渲染） | 8 张 PNG + `local-aspect-summary.json`：16:9/1:1 × ppt-steps(business)/ppt-compare(sketch)/hand-drawn(sketch/business) 全部 `validateTimeline.ok=true`；1:1/720p steps 14 元素（2 卡+2 详情），1:1/1080p 同理；已目检 safe area 无重叠、base 对齐、sketch/business 视觉差异 |

- **TDD 红灯归档**：`docs/reports/evidence/2026-12-21-t50b/red-unit.txt`（15,658B）、`red-integration.txt`（23,606B）、`red-tests.txt`（12,572B：本轮 4 项红灯——集成 off→on 恢复失败、1:1/720p details 0/3、selectPptShots auto hand-drawn 被排除、16:9 base 全画布；另有 sketch 风格层像素测试在修正测试夹具后红灯确认）。
- **集成测试夹具说明**：多个 integration/E2E 测试复制本地 `data/voicestage.db` 作为种子项目/设置夹具（仓库不提交 data）；CI 只跑 check+unit，本地跑集成/E2E 前须已有种子 DB；该前置条件已写入 `docs/07-test-plan.md §10.1`。本轮在本地已有数据上全绿，未添加新的隐式依赖。

## 4. 线上证据补充（只读采集，无重启/无新增渲染排队）

- 采集 job `20261221-234747-9c2500`（首次因容器内 HTTP fetch 在渲染期间失败，但已取得 `pip freeze` 47 包与 dpkg 清单）→ 改为只读 SQLite 的 job `20261221-235058-b7eede` **success**（16s），证据 `docs/reports/evidence/2026-12-21-t50b/extra-{evidence,summary}.json` 与 10 张 jpg：
  - 30s 成片 `prj_fc708bde0f`（23.68s）：新增 compare 17.93s、hand-drawn 21.55s 抽帧；内置 2D 林岚 0.30/0.55/1.20/5.00/11.84/22.28s 6 帧（全屏、steps PiP、compare PiP、片尾）；0.30→0.55 帧差 229,942 像素（含 fade-in/动作），5.00/11.84s 可见口型开合/姿态变化；同抽帧与既有 D1 frame 一致（frame1.2/11.84/22.28 sha 复用）。
  - 60s 成片 `prj_fa92775e1f`（61.4s）：compare 22.26s、hand-drawn 31.16s 抽帧；与 T-50a 的 7 张分镜抽帧互补。
  - 说明：30s hand-drawn 镜头窗口仅 21–22s，片尾 CTA 约 21.55s 起叠加（抽帧可见手绘场景在 CTA 暗卡后方，仍位于安全区但被片尾过渡遮住部分）；60s hand-drawn 抽帧无遮挡，作为手绘安全区主证据。
- 只读校验 `prj_0212f0d7b9` 状态 done / updatedAt 未变 untouched=true。

## 5. 可部署状态与部署前注意（等待确认）

- **可部署提交**：本批次最终提交号见回执（代码 `fba2369` + `277a5a4` + 文档/证据提交）；`git status` 干净，已推 `origin/main`。
- **部署前置**：等待协调人确认产品经理 1 分钟案例渲染完成；部署会重启容器并中断队列，不要在产品经理案例运行中执行。
- **部署命令**：`deploy_repo(repo_url='https://github.com/ym1623/devflow-ai.git', subdomain='devflow-ai', deploy_script='scripts/ops/deploy-d1.sh', ref='main')`（沿用部署前备份/权重/health/users 认证/30s 冒烟，不修改 root 域/隧道/其他容器/项目）。部署前 `deploy-d1.sh` 自动备份与离地备份；回滚仍为 `devflow-ai-app:previous`（当前为 `6c354e9`）或重新部署旧提交。
- **部署后待执行 T-50 最终门禁**：
  1. `scripts/ops/t50b-30s-photo.sh`（`skip_route=true`，独立作业）：真实照片 30s 三镜（steps/compare/hook）口型+动效+PPT，AC15 ≤12min，产出 `T50B30_B64` 证据与 timing/video/frames；预计 6–9 分钟，建议独立 job 避免 deploy_repo 900s 包装超时（参考 T50a 经验）。
  2. `scripts/ops/t50b-roi.sh`（`skip_route=true`）：自研 runner 8s/2.88s 输出 vs 实验基线 `base_8s_wav2lip.mp4`/`short_288s_4core.mp4` 的 ROI 活跃帧比例与音频相关性（脚本预计 8s≈85–160s、2.88s≈45–70s，总计 <5min），结果写入 T-50 报告并做等价判定。
  3. 线上复验 health/bootstrap/migrations=5/默认设置/既有项目未动；确认公开 `/api/health` 200 与增强字段/默认值。
- **已知风险/遗留**：T-49 F6 预览（AC13）未实现（P1 延后）；Wav2Lip 非商用红线不变；集成/E2E 种子 DB 依赖已记录；T-49/T-50 最终状态仍为“待交叉验证/验收”，不自行宣称 Go。

## 6. 参考文件

- 证据目录：`docs/reports/evidence/2026-12-21-t50b/`（红日志、extra 抽帧、local 16:9/1:1 抽帧、browser-smoke.txt、local-aspect-summary.json）
- 线上 T-50a 报告：`docs/reports/test/2026-12-21-t50a-online-rehearsal.md`；D1 报告：`docs/reports/test/2026-12-21-d1-deploy-smoke.md`；M3 报告：`docs/reports/test/2026-12-21-lipsync-m3-storyboard.md`
- 待验收报告：`docs/reports/acceptance/2026-12-21-t50-pending-acceptance.md`

## 7. 后续热修与部署状态补充（2026-12-21 深夜）

- PM v1 QA 发现 underline 横穿文字后，按协调人要求暂停 T-50b 收尾并先做**独立最小热修**：`eac1811`（基于线上 `6c354e9`，仅 `motion-engine.py` underline 定位修复 + `underline.test.mjs` + 报告/证据/验证脚本），已独立部署到线上（部署 job `20261222-002121-1ae6c4`，容器已切换并 healthy，job exit1 在 offsite backup 步骤；线上复核 job `20261222-003742-aa65b7` success，actual online preview frames 确认下划线在字形下方 2px 空白间隙、距下一行字形 8px；详见 `docs/reports/test/2026-12-21-underline-hotfix.md`）。
- main 分支（`50b390f` 之后）已集成同一 underline 修复 + 测试/报告/证据；**main 仍未部署**，等 PM v2 渲染完成后再部署 T-50b 全量并补线上 30s 照片口型/ROI 抽检。
- PM QA 呈现级后续改进已登记 `docs/06-task-list.md` **T-52**（照片口型全屏呈现优化，后续改进、非本轮阻塞，不修改当前实现）。

- **offsite backup 失败根因与修复（2026-12-22 冻结期）**：只读查远端备份仓库 `ym1623/devflow-backups`（size 约 284MB、7 份 snapshot 合计 290,810,976 bytes；上次 push 14:53:34→14:55:56Z 约 142s）确认：媒体增长到 94,091,919B 后新 snapshot 预计 ~362MB，旧脚本每次 `rm .git + git init` 全量重传超过 180s push 超时，且 deploy.sh `backup_json=$(...)` 吞掉错误；已本地修复（deploy.sh 保留错误输出；offsite 复用 clone 对象库 + 有界 orphan snapshot + clone 240s×2 / push 300s 超时），详见 `docs/reports/test/2026-12-22-offsite-backup-fix.md`。
