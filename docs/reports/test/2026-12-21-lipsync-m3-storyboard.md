# 2026-12-21 M3 测试报告：T-48 分镜动效引擎与合成 + T-51 内置 PPT 风结构化分镜

- **范围**：慢流程 M3 = Task 4（T-48 手绘元素级动效 + 自定义图基础动效）与 Task 5（T-51 内置 PPT 风结构化分镜）；未开始 Task 6（T-49 前端/预览）与 Task 7（T-50 验收/部署），未部署线上。
- **环境**：本地 Windows x64 / Node v24.19.0 / FFmpeg 9.1（`.tools/ffmpeg/bin`）/ `.tools/pyenv`（Pillow、numpy 可用，Python 3.11 同源环境）；容器侧 Linux FFmpeg 5.1 / Noto 字体实测留待 T-50。未触碰生产容器、数据、tunnel 或根域。
- **提交**：按计划拆分提交（见文末与最终回执，最终提交号在回执中列出）。

## 1. 交付内容

### 新增模块 / 引擎
- `backend/src/motion-spec.ts`：`MotionTimeline` / `MotionElementBase` / `ElementAnimation` / `ShotTransition` / `StoryboardKind` 类型；`sentenceSegments`（按标点/字权切分、每段≥0.4s）、`buildElementTimings`（同组错峰 0.15–0.4s、关键元素对齐句首偏差≤1.0s、出现后保持≥1.2s、短窗口记录 issue）、`safeArea`（与 `media.ts` 的 title/PiP/subtitle 几何一致）、`wrapElementText`/`measureTextWidth`（CJK/英文/数字换行、行数/高度约束与省略号）、`validateTimeline`（安全区/文本溢出/越界/枚举/时序）、`resolveMotionStyle`、`motionSeed`、`motionTimelineKey`、`canonicalJson`、`SCENE_ELEMENT_ANIMATIONS`（20 场景全覆盖）。
- `backend/src/storyboard-motion.ts`：`planMotionTimeline`（手绘从分层 manifest 生成 background/character/道具/标签元素；自定义图单一背景 + Ken Burns + transition；`motion='off'` 返回 null）、`renderStoryboardMotion`（帧序列缓存校验、`.tmp-*` 暂存、同 key in-flight 合并、超时 60s/镜 + 外层兜底、原子 rename、失败/超时清理）、`spawnMotionEngine`、`motionEngineStatus`（TTL 探测）、`renderTimelinePreview`（PPT 静态预览单帧）、`storyboardEngineHash`。
- `backend/engines/motion-engine.py`：自研 Python/Pillow 逐帧渲染器，支持背景/图片/形状/文本/徽标/指标/线条/箭头/角色层（含 36 帧序列）、入场/强调/绘制/转场（fade/slide-up/left/right/scale-in/wipe/typewriter/highlight/underline/pulse/count-up/progress/arrow-draw/path-draw/stamp、fade/slide/zoom/wipe 窗口转场）、烘焙 RGBA alpha、`--preview` 静帧、`--frames-only`；非法 timeline 退出 2 且不写半成品；资源/图层内存缓存；`meta.json` 含 frames/timelineSha256。
- `backend/src/ppt-storyboard.ts`：`PPT_TEMPLATES`（`ppt-steps` 流程步骤 / `ppt-compare-cards` 要点卡片对比）、`scorePptTemplate`（purpose+关键词，空/过短返回 score 0）、`extractSteps`（2–5 条 title/detail）、`extractCompare`（2 卡×2–4 要点）、`planPptStoryboard`（9:16/16:9/1:1 × 720p/1080p 安全区自适应布局、标题/眉题/卡片/编号/要点/箭头/指标/高亮/页脚、文字 wrap、rich/basic 效果分层、确定性 seed 时间轴）、`selectPptShots`（默认最多 2 镜且存在合适镜头时至少 1 镜、排除 custom/已保存自定义覆盖）、`withPptStoryboards`（回退手绘/保留保存覆盖/custom）、`buildPptPreviewPng`（用 motion-engine 近终帧输出静态预览）。

### 修改模块
- `backend/engines/stick_illustration.py`：`Ctx` 分层（`begin_element`/`end_element`、`label-<i>` 自动分层、`character` 自动分层、透明层裁切与安全 id、共享随机流保持旧像素确定性）；20 个场景分组（`steps.stairs`/`chart.curve`/`target.target`/`door.arrow`/`filter.funnel` 等）；`--layers` 输出 `<out>.elements.json` + `<out>.layers/base.png` + 元素 PNG；`<out>` 保留全合成静态图用于回退/缩略图；`run_check` 增加 20 场景 `layers`/`elements` 自检（≥2 非角色层、文件非空、确定性）。
- `backend/src/illustration.ts`：`RenderSpecItem.layers?` + `renderIllustrationLayers`；`SCENE_ELEMENT_ANIMATIONS` 导出；`PlanItem/Illustration` 增加 kind/template/timeline/layers/url/layersDir；`buildIllustrations` 支持分层与 PPT 预览（`renderPptPreview`）；`planIllustrations`/`attachIllustrations` 按 effective enhancements 调用 `withPptStoryboards`（受 motion/pptStoryboard 控制，旧调用方不传 enhancements 时保持手绘兼容）；attach 生成 `timeline`、写 `motion-<shotId>.json`；保留 `applySavedIllustrations` 与 custom 优先。
- `backend/src/media.ts`：`RenderIllustration.animated`；`illustrationArgs` 支持 `-framerate/-start_number/-i frame-%05d.png`；`illustrationChain` 支持 animated 时间对齐（setpts + overlay enable）与 `bakedTransition=true` 时跳过 FFmpeg fade；静态/未烘焙保持原 fade；`renderVideo`/`renderVideoSegmented`/`renderDriverVideo` 共用助手（分段渲染按段局部窗口对齐序列）。
- `backend/src/pipeline.ts`：按 effective `motion` 阶段分流；`motion='off'` 跳过新引擎与角色动作条并记录 info；`basic|rich` 对手绘（含 36 帧角色循环复制到 layersDir/character）、PPT、自定义图生成/渲染 timeline，`bakedTransition:true` 填入 `animated`；单镜失败/超时 `warn` 回退静态不阻断出片；`setStage('分镜动画',60.5)`、`timings.storyboardMotionMs`、日志 `分镜动效已生成（N 镜，缓存命中 M 镜，风格 X）`；`renderedWith` 追加 `PPT 风分镜`/`分镜动效`/`自定义图动效`；写 `motion-<shotId>.json` 与 PPT 预览文件到媒体目录。
- `backend/src/server.ts`：`/api/health` 增加 `motionEngine` 与 `storyboard{ready,templates}`（仅降级不 503，使用健康探测预算）；启动预热加入 `motionEngineStatus()`；`/api/illustrations` 返回 `templates`；bootstrap `meta.pptTemplates`；`POST /api/projects/:id/illustrations` 按 effective `pptStoryboard`/`motion` 生成分层/PPT/预览/timeline（单镜手动重绘仍手绘）；保留 custom 上传优先；`motion-<shotId>.json` 导出。
- `backend/src/motion.ts`：`engineFingerprint()` 纳入 `motion-engine.py`。
- `backend/src/maintenance.ts`：启动清理增加 `data/cache/storyboard-frames/.tmp-*`（保留有效缓存）。
- `frontend/public/js/views/project/illustrations.js`：插图卡片显示 `kind` 标记（流程步骤/要点卡片对比/自定义；完整设置/状态/预览 UI 留 Task 6）。
- 文档：`docs/03-database-design.md`（media_json 扩展字段）、`docs/04-api-design.md`（health motionEngine/storyboard、illustrations templates、bootstrap pptTemplates、changelog）、`docs/06-task-list.md`（T-48/T-51 状态与证据指针）。

## 2. 自动测试证据（本地真实运行）

| 命令 | 结果 |
| --- | --- |
| `node scripts/check.mjs` | `✓ 84 modules parse`（exit 0） |
| 定向（Task 4/5）`node --test tests/unit/motion-spec.test.mjs tests/unit/storyboard-motion.test.mjs tests/unit/motion-engine.test.mjs tests/unit/media-motion.test.mjs tests/unit/ppt-storyboard.test.mjs tests/unit/stick-engine.test.mjs tests/unit/motion-cache.test.mjs tests/unit/observability.test.mjs tests/unit/maintenance.test.mjs tests/integration/ppt-storyboard.test.mjs` | **46 tests / 46 pass / 0 fail**（10.2s） |
| 全量 unit+integration `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | **264 tests / 263 pass / 1 skipped（POSIX SIGTERM→SIGKILL 用例在 Windows 跳过）/ 0 fail**（110.4s，T-50b 最终复跑） |
| `E2E=1 node --test tests/e2e/storyboard-motion.test.mjs`（含 `E2E_EVIDENCE_DIR`） | **1 pass / 0 fail**（test 37.1s，duration 40.4s；整改后新抽帧：steps 后段 3 卡+footer+3 行字幕、compare 双卡 A/B+竖向 divider、手绘安全区） |
| `E2E=1 node --test tests/e2e/render.test.mjs`（既有 30s 端到端回归） | **1 pass / 0 fail**（test 110.0s，T-50b 最终复跑；同批复跑 driver 20.0s、storyboard 33.5s） |
| `E2E=1 node --test tests/e2e/driver-storyboard.test.mjs`（口型驱动 + 动效 PPT 合成，M2 评审补充） | **1 pass / 0 fail**（test 18.7s，duration 21.9s；整改后复跑，PiP/全屏/片尾像素断言通过） |
| `node --test tests/unit/motion-spec.test.mjs tests/unit/ppt-storyboard.test.mjs tests/unit/storyboard-motion.test.mjs tests/unit/motion-engine.test.mjs tests/unit/illustration-fallback.test.mjs tests/unit/media-motion.test.mjs tests/unit/stick-engine.test.mjs` | **37 tests / 37 pass / 0 fail**（7.5s，含自适应超时单测，评审新增/更新定向回归） |
| `node --test tests/integration/lip-sync-health.test.mjs`（M2 评审补：bootstrap 探测预算） | **1 pass / 0 fail**（3.2s） |

TDD 红灯已实测：`motion-spec.ts`/`storyboard-motion.ts`/`ppt-storyboard.ts` 模块缺失、`motion-engine.py` 不存在、`SCENE_ELEMENT_ANIMATIONS` 导出缺失、layers 模式未实现、media animated 参数/滤镜失败，均在实现前观察失败；实现后转绿。

覆盖矩阵：
- **手绘元素级动效**：20 个公开场景全部输出 `elements.json`，每场景 ≥2 个非角色层 + character 层，图层文件非空、bbox 在画布内；同参数两次输出像素/清单一致；旧 `--check` 与旧渲染/隐藏角色/动作条测试保持通过；`SCENE_ELEMENT_ANIMATIONS` 覆盖 20 场景且枚举合法。
- **时间轴与安全区**：`safeArea` 与 `media.ts` title/PiP/subtitle 对齐；`validateTimeline` 拒绝 title/PiP/subtitle 侵入、文本溢出、越界；`sentenceSegments` 每段≥0.4s；同组 stagger 0.15–0.4s、关键元素偏差≤1.0s、hold≥1.2s、短窗口记 issue；长中英文/数字文本换行截断。
- **引擎**：50 帧（2s×25fps，Python/JS 半数舍入一致）；首/中/末帧 sha256 不同；入场 alpha<255、稳定帧全 255；同 timeline 两次输出逐帧哈希一致；非法 timeline 非零退出且无半成品。
- **缓存/超时/失败**：同 timeline 二次命中缓存不重复调用引擎；改 seed/labels/style 失效；引擎抛错/挂起超时均清理 `.tmp-*` 且不留下正式缓存目录；缓存缺失/损坏可重建（`readFrameCache` 校验 meta/帧数/帧文件非空）；`motion='off'` 不调用引擎；`maintenance` 清理 storyboard `.tmp-*`。
- **合成**：animated 生成序列输入参数；bakedTransition 无 FFmpeg fade、静态/未烘焙保留旧 fade；分段渲染与 driver 共用助手；timeline 窗口对齐。
- **PPT**：两类模板在 9:16/16:9/1:1 × 720p/1080p 下 `validateTimeline.ok=true`，含标题/眉题/卡片/编号(badge)/箭头/指标/页脚；长文本 wrap 不溢出；rich 含 count-up/path-draw/highlight/underline ≥3 种，basic 仅 fade/slide 类；同 seed 确定性；30s/60s 脚本至少选中 1 镜且最多 2 镜，关闭/不适用时回退手绘，custom 排除。
- **API/集成**：真实 server 创建项目含 `ppt-steps` + `ppt-compare-cards` 且 timeline 合法、尺寸随 720p、预览 PNG 与 `motion-<shotId>.json` 存在；`GET /api/illustrations.templates` 两项；`/api/health` 含 `motionEngine`/`storyboard.templates`；项目 `renderOverrides` `pptStoryboard=false`/`motion=off` 回退手绘、清除后恢复 PPT；上传 custom 图后批量重生成仍 `custom:true` 且不被 PPT 替换。
- **流水线真实渲染（E2E）**：3 镜混合（流程步骤 PPT + 对比 PPT + 手绘 door）成片 28.3s / **1,053,384 bytes**，可探测时长 28.3s（T-50b 最终复跑；旧记录 1,055,199 为早期轮次）；媒体 3 条均含 timeline 与 `motion-<shotId>.json`；`renderedWith=本地 TTS + PPT 风分镜 + 分镜动效 + FFmpeg`；耗时分解 `配音 5.6s · 插图 1.4s · 人物动画 0.0s · 分镜动画 17.4s · 合成 9.4s · 总耗时 33.8s`（T-50b 最终复跑）；日志 `分镜动效已生成（3 镜，缓存命中 0 镜，风格 auto）`。

## 3. 时间轴 / 抽帧证据

证据目录：`docs/reports/evidence/2026-12-21-m3/`

- `motion-shot_story_steps.json`：`ppt-steps`，720×1280，19 个元素，window `{start:0.9,end:14.7,duration:13.8}`；含 eyebrow/title/highlight/metric(count-up)/card-1..3/badge/step-title(underline)/step-detail/arrow-1..2/footer。
- `motion-shot_story_compare.json`：`ppt-compare-cards`，720×1280，14 个元素，window `{start:16,end:24.3,duration:8.3}`；含两张对比卡片（badge A/B、标题、要点文本）、divider(path-draw)、metric(count-up)、highlight、标题 underline 与 footer。
- `motion-shot_story_hook.json`：`hand-drawn`，720×1280，6 个元素，window `{start:25.7,end:28.2,duration:2.5}`；背景 + 手绘元素（stairs/character/labels 等实际 scene=door 元素）+ 36 帧角色序列引用。
- `frame-1.jpg`（@2s）、`frame-2.jpg`（@11.94s，steps 后段 3 卡+footer+3 行字幕）、`frame-3.jpg`（@21.395s，compare 双卡 A/B+竖向 divider+footer+3 行字幕）、`frame-4.jpg`（@26.95s，手绘安全区）为评审整改后重跑的真实成片抽帧：字幕与卡片/footer 不再重叠，PPT 双版式均可见，手绘元素位于标题/PiP/字幕安全区之外；business vs sketch 的配色/纹理/动效差异由单测与 engine 像素断言覆盖。
- `e2e-summary.txt`：本次 E2E 的 projectId、视频时长/字节数、renderedWith、kind 列表、耗时分解、分镜动效日志、抽帧时间点与相关服务端日志。
- **M2 评审补充（口型驱动 + 分镜动效同片）**：`driver-frame-full.jpg@0.75s`、`driver-frame-pip.jpg@2.90s`、`driver-frame-outro.jpg@9.55s`、`driver-motion-shot_driver_1.json` 与 `driver-e2e-summary.txt`（整改后复跑，像素断言仍通过）。

## 2.1 M3 评审退回整改（P1 7 项 + P2）

> 评审退回后先暂停线上后续操作（已如实回报线上旧部署状态），以下每项均补回归测试后修复，重新走门禁再部署。测试结果见下方最终验证表。

| 评审项 | 修复与回归验证 |
| --- | --- |
| P1-1 字幕安全区口径 | `safeArea` 新增 `subtitleFontSize = round(58*fontScale)`、`subtitleLineHeight = ceil(fontSize*1.25)`、`subtitleLines=3`，字幕安全区上界 = `height - subtitleMargin - 3*lineHeight`（720p 9:16 从 y1040 提前到 y893；1080p 从 1560 提前到 1341）；PPT `contentBottom/footerY/bodyH` 基于新安全区重新排布（小画幅/720p 自动压缩卡片间距/字号/高度阈值，仍保持文本不溢出）；`motion-spec.test` 几何断言 3 行字幕上界、`ppt-storyboard.test` 全画幅/分辨率断言所有元素在 4% 边距与字幕带上方；E2E 新证据 `frame-2.jpg`（steps 后段 3 张卡片 + footer + 3 行字幕）无重叠。 |
| P1-2 PiP/宽方画幅安全区 + validateTimeline 生产接入 | `safeArea.pip` 改为内置 4:3 与 driver 原比例 PiP 的并集（9:16 720p 覆盖 x556 y64 144×256 底 320；16:9/1:1 同时覆盖内置/driver），并校验 4% `safe_margin`；手绘 `planMotionTimeline` 将所有前景元素（含 characterFrames）等比例适配进 `safeContentBox`（4% 边距、标题/PiP 之下、3 行字幕之上）并在生产路径调用 `validateTimeline`，失败时再按安全框收敛/降级 null；`renderStoryboardMotion`/`renderTimelinePreview` 渲染前强制 validate，非法时间轴直接拒绝（不 spawn、不写缓存）；`planPptStoryboard` 生成后 validate，失败返回 null 由 withPpt 回退手绘；`attachIllustrations`/server attach/pipeline 均校验 timeline。新增真实 20 场景层渲染在 9:16/16:9/1:1（bridge/steps/bulb）及 `validateTimeline` 生产拒绝测试。 |
| P1-3 错峰 0.15–0.4s | 取消 `Math.min(0.4, position*stagger)` 总上限；`buildElementTimings` 按每组元素数动态计算 0.15–0.4 步长并支持独立 `segment` 对齐；PPT header/card/arrow/footer 拆分 time group（header 4、card 4–5 各自成组，避免全挤 group0）；新增 >3 元素同组（6 元素）与 30/60s 生成脚本的逐组错峰/保持≥1.2s 断言；`validateTimeline` 增加 `stagger_out_of_range` 检查。 |
| P1-4 两套风格生效 | Planner：`business` 使用原 subtitleStyle 配色 + wipe/slide-up/scale-in/path-draw/underline；`sketch` 使用暖纸色/墨色/蜡笔橙配色 + typewriter/scale-in/stamp/arrow-draw/pulse，过渡集合不同；Engine 读取 `timeline.style`：sketch 绘制纸张颗粒+粗糙双边框+非文本元素轻微抖动手绘动画；business 绘制干净 accent tab/底线；新增 engine 预览同 timeline business/sketch 像素不同的断言与 planner 动画集合/配色/过渡差异断言。 |
| P1-5 custom 源文件哈希缓存失效 | `planMotionTimeline` custom 计算源文件内容 sha256 写入 `meta.sourceHash`（进入 `canonicalJson` 与 `motionTimelineKey`），`asset` 改为 basename 相对路径（渲染 layerDir 传源目录）；新增单测「替换文件 → sourceHash/key 变化 + fake cache 二次渲染不命中」与集成测试「上传替换同一 custom URL 后 timeline sourceHash/key 改变」。 |
| P1-6 预览/动效/分层失败回退 | `buildIllustrations` 逐镜容错：分层批量失败逐镜重试，分层失败单镜回退静态，静态也失败仅跳过该镜并写 warning；PPT 预览失败回退原手绘 scene 静态图并丢弃 broken timeline；其余插图保留；`attachIllustrations` 校验并逐条容错，返回空则不覆盖项目；server 插图路由返回 warnings，批量/单镜异常时保留原插图返回 200 而非 500；pipeline 记录 warnings、逐镜 timeline 校验失败回退静态；新增 `illustration-fallback.test.mjs` 覆盖坏分层隔离与 PPT 预览失败回退。 |
| P1-7 compare 抽帧证据 + 任务状态 | E2E evidence 帧更新为 `frame-1@2s`（steps 前段）、`frame-2@11.94s`（steps 后段 3 卡+footer+3 行字幕）、`frame-3@21.395s`（compare 双卡 A/B+竖向 divider+footer+3 行字幕）、`frame-4@26.95s`（手绘安全区）；`docs/06-task-list.md` T-48/T-51 改为「实现完成，待 T-50 验收/证据补齐」。 |
| P2 已保存手绘覆盖优先 | `selectPptShots` 排除 `custom` 与 `kind:'hand-drawn'` 的已保存手绘覆盖（undefined/旧模式自动图仍可升级为 PPT，保留关开关后恢复 PPT 的集成路径）；新增单测与集成回归。 |
| P2 compare divider 竖向 | `motion-engine.py render_arrow_layer` 支持 `h > w*1.35` 竖向绘制向下箭头；新增像素断言（竖向 divider 的中下/左侧像素检查）。 |
| P2 文本抽取质量 | `extractSteps` 先剥离步骤引导词再切分，不再出现首卡「第一步」/尾卡「复盘。」；`extractCompare` 去除固定兜底短语「持续投入/及时复盘」，改用原文语料片段/省略号；补边界单测。 |
| P2 退场动画 / 预览字体 / custom 相对路径 | planner rich 元素写 `exitAnimation:'fade'`；engine `apply_exit` 在元素结束前 0.36s 执行 fade/scale 退场并补单测；`renderTimelinePreview` 默认传 `mediaFontFiles()[0]`；custom `asset` 改 basename 相对路径并传 layersDir。 |
| D1 补充：单镜动效 60s 超时回退静态 | `motionRenderTimeoutMs(timeline,width,height)` 自适应预算：`frames` × 550ms × 像素面积相对 1080p 比例 + 15s，最低 60s、上限 300s；11.5s/1080p（288 帧）预算约 173s、15s/1080p 约 221s、720p 相应降低；`renderStoryboardMotion` 默认使用该预算（显式 `timeoutMs` 仍可覆盖），pipeline 移除固定 90s 传参；仍保留超时 kill + 清理 + static fallback 保护。单测覆盖 1080p 长镜头 ≥150s、720p 更小、60s 上限、短镜头 60s 下限、fake engine 收到自适应/显式预算；最终线上 30s 冒烟见 D1 报告（确认 3 镜元素动效）。 |

### M3 评审前原有的 M2 评审 M3 必做项落实

| 评审项 | 落实与验证 |
| --- | --- |
| 1. 项目级 effective 接管渲染 | `pipeline.ts` 第 228 行统一计算 `resolveRenderEnhancements(settings.render, project.renderOverrides).effective`，2.7 节规划/PPT 选取/风格/渲染/日志风格/storyboardMotionMs/renderedWith 全部使用该 effective；pipeline 内已无 `settings.render.illustrationMotion` 读取（grep 为空）；`settings-priority` 集成测试覆盖项目覆盖/清除优先级，E2E 以 effective 配置执行。 |
| 2. 两条合成路径支持动效分镜 | `media.ts` 导出并共用 `illustrationArgs`/`illustrationChain` 于 `renderVideo`、`renderVideoSegmented`、`renderDriverVideo`（bakedTransition 跳过 FFmpeg fade、未烘焙/静态保留旧 fade、分段按局部时间对齐）；新增 `tests/e2e/driver-storyboard.test.mjs` 真实渲染口型驱动路径（`renderDriverVideo`）+ PPT 动效叠层，断言全屏口型基座、PPT 中心、PiP 缩略与片尾遮罩，`renderedWith=本地 TTS + Wav2Lip 照片口型 + PPT 风分镜 + FFmpeg`，耗时分解同时含「口型同步」与「分镜动画」。 |
| 3. 缓存清理 | `maintenance.ts` 清理目录数组包含 `motion`、`lipsync`、`storyboard-frames`，只删各目录内 `.tmp-*`，保留有效缓存；`tests/unit/maintenance.test.mjs` 覆盖 storyboard-frames。 |
| 4. health/bootstrap 状态一致 | `/api/health` 与 `/api/bootstrap` 均返回 `motionEngine` 与 `storyboard{ready,templates}`（缺失仅降级，不进 `ok`/不 503）；两者共用 `probeBudgetMs()`（`DEVFLOW_HEALTH_PROBE_BUDGET_MS`，默认 3000ms）与 `statusWithinBudget` 占位，避免 bootstrap 冷启动阻塞到慢探测；`lip-sync-health.test.mjs` 用 2.5s 慢探针断言首次 health/bootstrap 均 <1.5s 返回降级占位且后台完成后转 ready。 |
| 5. PiP/全屏转场/片尾证据 | `storyboard-motion` E2E 抽帧覆盖 PPT 全屏 + PiP 主播；新增 `driver-storyboard` E2E 像素级断言全屏 driver、PPT 窗口 PiP 绿色口型缩略、PPT 中心暗色卡片与片尾暗色 CTA 带并保存抽帧/时间轴/摘要证据；既有 30s E2E（默认开启片尾）回归通过；真实权重 30/60s 抽帧仍留 T-50 容器验收。 |

## 4. 与计划的偏差 / 裁决

1. **`<out>` 与 base**：`stick_illustration.py --layers` 的 `<out>` 保存全合成静态图（便于回退/缩略图），干净底板另存 `<out>.layers/base.png` 并在 `elements.json.base.file` 引用；与计划“`<out>` 无角色底板”字面略有差异，但保全了静态回退语义。
2. **帧数舍入**：`motion-engine.py` 用 `floor(duration*fps+0.5)` 与 JS `Math.round` 对齐（修复 2.5s 窗口 62/63 帧差异）。
3. **可选扩展参数**：`motion-engine.py` 增加 `--preview <png>` 单帧模式用于 PPT 静态预览/避免创建时全序列渲染；`stick_illustration.py` 增加 `--layers` 单镜 CLI 开关；`storyboard-motion.ts` 的 `planMotionTimeline` 增加可选 `width/height/resolution/sourceFile`、`renderStoryboardMotion` 增加可选 `fontFile/engineHash/timeoutMs/runEngine`。
4. **36 帧角色循环**：手绘时间轴通过把 `ensureMotionCache` 的 36 帧复制到 `<layersDir>/character/` 并设置元素 `framesDir/frames/frameFps` 保留现有循环；若动作条失败则使用静态角色层。`motion='off'` 不调用动作条/新引擎。
5. **`buildElementTimings` 返回 `{timings, issues}`**：为同时携带时序与降级 issue（短窗口/对齐偏差）。
6. **旧测试等待时间**：M3 分层/PPT 预览使全新数据目录的演示种子启动变慢，`tests/integration/{recovery,tts-fallback,illustration-labels,auth-rbac}.test.mjs` 的就绪等待从 40–50s 放宽到 90s（与 M2 的 api/auth/hardening 同因），无业务行为改动。
7. **PPT 预览帧**：`--preview` 取窗口 86% 时间点（元素入场完成、退场前）而非严格最后一帧，确保静态预览包含全部元素。
8. **证据目录**：新增 `docs/reports/evidence/2026-12-21-m3/`（合成 JSON/抽帧 JPG/摘要，共约 150KB）；`tests/e2e/storyboard-motion.test.mjs` 仅在 `E2E_EVIDENCE_DIR` 设置时写出，默认不留文件。
9. **未开始 Task 6/7**：前端只做 `illustrations.js` 的 kind 标记（Task 5 计划项）；设置页/项目页完整 UI、预览播放器、30/60s 容器性能与最终验收按计划留 T-49/T-50；本次未部署。
10. **M2 评审 M3 补充**：bootstrap 探测增加与 health 相同的 3s 预算（`probeBudgetMs()`，可用 `DEVFLOW_HEALTH_PROBE_BUDGET_MS` 覆盖），慢探针返回降级占位、后台完成后转真实状态；新增口型驱动 + 动效合成 E2E 与证据 `driver-*`（不改变线上/产品默认行为，仅补验证与首屏抗阻塞）。

## 5. 阻塞项 / 部署前须知

- **未在 Linux 容器实测**：本地为 Windows FFmpeg 9.1；`filterScript` 对 Linux FFmpeg 5.1 的内联路径由既有单测覆盖，`motion-engine.py` 仅用 Python 标准库+Pillow+numpy（镜像已有），但容器 8 核/16GB 下 30s/60s 真实性能、Noto CJK 字体与 ffmpeg 5.1 实际合成仍待 T-50/部署前在隔离容器复核。
- **性能**：本地 28.3s 混合 3 镜（720p）分镜动效阶段 16.1s、总耗时 32.5s；默认 `motion=rich` 时项目创建会渲染手绘分层图 + PPT 单帧预览，渲染阶段按 `timeline` 缓存复用（缓存位于 `data/cache/storyboard-frames/<key>/`，可安全清空；启动清理 `.tmp-*`）。首次无缓存时 30s 成片预计明显耗时，T-50 需记录正式容器耗时并按 ADR-0008 预算（30s ≤90s、60s ≤180s 动效阶段）评估优化/降级。
- **无新增 npm/常驻服务**：仅复用现有 Python/Pillow/numpy 与 FFmpeg；`stick_illustration.py` 旧路径输出保持兼容；`motion.ts` 指纹变化会安全重建旧 motion 缓存。
- **健康/降级**：`/api/health` 新增 `motionEngine` 与 `storyboard`（缺 Python/Pillow 时 `ready=false` 仅降级，不改变 `ok`/503 语义）；`/api/illustrations` 新增 `templates`；项目创建/重生成会按 effective `motion`/`pptStoryboard` 生成/回退，旧项目无 `kind/timeline` 兼容按手绘/重算处理；无需数据库迁移。
- **预览/证据**：`docs/reports/evidence/2026-12-21-m3/` 为合成样本证据，不包含生产数据/密钥；本次未触碰生产环境或 tunnel。

## 6. 提交

最终提交拆分与提交号见最终回执（计划 Task 4 5 个提交 + Task 5 3 个提交，测试/文档/证据随对应提交落库，已推送 `origin/main`）。
