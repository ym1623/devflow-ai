# T-56 PPT 风分镜模板视觉升级 · 实现与自检报告

- **日期**：2026-12-22（含技术复评 P1/P2、字幕 P1、AC8 静态帧复用与 T-57 最终部署/线上证据更新 2026-12-23）
- **任务**：T-56（P0，覆盖原 T-53）：`ppt-steps` / `ppt-compare-cards` 视觉升级（设计/计划 + TDD 实现 + 本地证据/自检 + 复评修复）
- **状态**：**✅ 完成（独立美工走查通过 + 产品验收 Go，带已知差距；V-01 样例 + V-01g 通用化均关闭）**：PM 最终复验签署报告 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174`：V-01g 关闭（P1 清零）、独立美工走查通过（P0=0/P1=0）、T-56/T-57 产品验收 Go（带已知差距）；最终 V-01g 代码 `0524172`（CI `51324210309` success）、部署 `20261223-194646-4ac846` success、v4 最终有效证据 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/`（v3 样例派生证据 SUPERSEDED、v2/旧 61.6s 作废）；实现方未自签历史说明保留。
- **PRD**：`docs/16-ppt-storyboard-visual-upgrade.md` @ `6990c4b`（并发更新：5 步紧凑/16:9·1:1 字号与垂直均衡/要点不裁切；本实现未改 PRD）
- **设计规格**：`docs/superpowers/specs/2026-12-22-ppt-storyboard-visual-upgrade-design.md`
- **实施计划**：`docs/superpowers/plans/2026-12-22-ppt-storyboard-visual-upgrade-plan.md`
- **证据目录**：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`
- **提交**：
  - `307f6c7` docs(ppt): add T-56 visual upgrade design and implementation plan
  - `322cca7` test(ppt): add failing visual upgrade acceptance tests（初版 RED 20 tests / 5 pass / 15 fail，见 `red-tests.txt`）
  - `55c9687` feat(motion): extend timeline style contract and renderer for PPT v2
  - `ecd7d59` feat(ppt): implement v2 tokens, adaptive layouts, titles, metrics and motion schedule
  - `0853c65` feat(motion): support exact-time preview frames for evidence
  - `03a13fb` fix(ppt): keep entrance end safely within AC5 caps
  - `7773672` docs(ppt): add T-56 local evidence and self-check report（初版）
  - `02b9ec2` ci: skip docs-only runs and make lip-sync cache tests ffmpeg-aware
  - `edf4fa6` fix(ppt): resolve T-56 review findings and split offsite backups（R-01..R-12 + AC8 并发/缓存 + offsite 分片）
  - `530015c` fix(subtitles): wrap long narration into strict-width ASS cues（T-57 P1 字幕：严格宽度/≤3 行/顺序 cue；线上 Edge 与本地 SAPI 长句溢出修复）
  - `cf1c3e5` fix(subtitles): honor PM margins, protected tokens, cue min duration and SRT parity（字幕 PM 细则：左右≥56px、中英数字/单位不拆、孤字回衡、cue≥0.8s、SRT/ASS 同 cue 时序）
  - `b4f7f27` perf(motion): reuse static storyboard frames and add AC8 benchmark evidence（AC8 静态帧复用 + 单测；上一版部署代码；CI run `51277151242` success）
  - `4f2e37e` fix(subtitles): split Chinese cues on clauses and protect words (V-01)（语义字幕/受保护词/平衡换行/SRT-ASS outro parity + active 交接；CI run `51303556390` success）
  - `1d898ff` fix(subtitles): don't let ICU segments swallow protected compound starts（最终代码；CI run `51304007319` success）
  - `8545da8`/`297de3e` 及最终证据提交：纯 docs 证据脚本/说明（不触发 CI，不改线上镜像；最终部署镜像代码为 `b4f7f27`）
  - 本报告/自检/证据更新在随后的纯 docs 提交（见 `git log`）

## 1. 改动文件摘要

| 文件 | 改动 |
| --- | --- |
| `backend/src/ppt-storyboard.ts` | `PPT_CANVAS_SCALES`：9:16 不变（720p 2/3、1080p 1）；16:9/1:1 改 **1080p 0.8 / 720p 0.5333**；`PPT_TOKENS` 收敛 compare min/max 240/360、stepsMinBlockH 512、stepsMinCardH 176、contentRatio 0.75/0.70、wrapGuard 10、bulletGuard 4、5 步紧凑 token、时序 token（header 0.4/card 0.45/connector 0.35/detail 0.25/footer 0.3、stagger 0.2/0.15、activeFade 0.2、调度间隔等）；`extractSteps/extractCompare` 长标题(>12)/详情/要点(>28)改为带 `…` 截断；`wrapPptText` 统一扣 `wrapGuard`，compare 要点按 `pointTextW - bulletInset` 换行（**R-01**）；16:9/1:1 字号重算并做安全区垂直均衡（**R-02**）；9:16 5 步紧凑改 cards 145px/padding 16px/gap 8px/header+gap 154px/block 911px、字号 42/33 不缩（**R-05**；5 步省略 footer 以不压字幕）；active 描边淡出由引擎处理（**R-03**）；point/detail 入场 0.25s（**R-04**）；长文本省略号（**R-06**）；magic 数字收入 token、`activeFrom/To` 逻辑保持（**R-10/R-11**） |
| `backend/src/motion-spec.ts` | 文本溢出校验对带 `style.bulletInset` 的元素扣除 `bulletInset + 4`（限宽 `w - 6 - bulletInset - 4`，**R-01**）；`validateTimeline` 增加 `activeTo ≤ window.duration` 校验（**R-11**） |
| `backend/engines/motion-engine.py` | active 边框改为独立缓存 overlay，在 `[activeTo-0.2, activeTo]` 线性 alpha 淡出（**R-03**）；basic 档 metric 若 `text` 含单位则拆分数字/单位字号绘制（**R-11**）；style base overlay 按 timeline 缓存、背景/图像 resize 结果缓存（**AC8**）；**AC8 静态帧复用**：`frame_state_key()` 仅在连续帧全部时间相关状态（transition、raw_p/progress、active border fade、emphasis、exit、character 帧、metric count-up、KenBurns）完全一致且非 sketch wobble 时复用已合成 RGBA 帧；metric 图层按进度缓存并移除 count-up 重复渲染；旧字段默认行为/旧 timeline 像素兼容 |
| `backend/src/storyboard-motion.ts` / `backend/src/pipeline.ts` | 新增 `motionRenderConcurrency()`：显式 `DEVFLOW_MOTION_CONCURRENCY` 优先（1–6）；否则 8 核→6、4 核→4、2 核→2（**AC8**）；流水线日志记录实际并发，替换原固定 3 并发 |
| `backend/src/utils.ts` / `backend/src/media.ts` / `backend/src/pipeline.ts` | T-57 P1 字幕修复：新增 `wrapSubtitleCues` / `allocateSubtitleCueTimings`（像素 em 宽上限 `floor(86%宽/(fontSize*1.05))`、标点随前字、不拆英文词/数字单位如 AI/3–5/三到五分钟、末行孤字回衡、超 3 行拆顺序 cue、单 cue 最短 0.8s）；`subtitleWrapMetrics` 统一 ASS/SRT 宽度（9:16 1080p 15 字/行、左右安全边距≥56px）；ASS 与 SRT 使用同一 cue 计划/时序；不改字体/字号/颜色/位置/边距模板设计 |
| `backend/src/lip-sync.ts`（未改）/`tests/unit/lip-sync-cache.test.mjs` | CI 无 ffmpeg 时测试按 fallback marker 断言，有 ffmpeg 时保留真实 MP4/ffprobe 断言；已验证无 ffmpeg 模拟路径通过（`ci-lipsync-no-ffmpeg.txt` 14 pass/1 skip） |
| `scripts/ops/offsite-backup.mjs` | 加密归档超过 **90 MiB** 自动分片 `devflow-backup-*.tar.gz.enc.partNNN`（单文件 ≤90MiB，避 GitHub 100MB 限制）；`rotateBackupNames` 按逻辑归档名轮转（兼容旧单文件 + 新分片）；manifest 记录 `parts`/sha；restore drill 从已推送分片重组并校验总 sha/逐片 sha 后解密 tar/SQLite 校验；导出 `splitFileIntoParts/assembleParts/backupArchiveBase/backupPartFileName/OFFSITE_PART_MAX_BYTES` |
| `tests/unit/ppt-review-fixes.test.mjs`（新建，14 项） | R-01（含真实渲染像素/圆点/省略号）、R-02（16:9/1:1 新字号下限+垂直均衡）、R-03（activeTo−0.1/activeTo/activeTo+0.1 像素）、R-04（duration 区间）、R-05（5 步紧凑 142–150/16–20/8–12/140–155/651–930 + 720p）、R-06（长文本省略号）、R-09（token 占比/空白、长文本 5 组合真实渲染、business/sketch 阴影/描边/渐变像素、转场 alpha 不双曝）、R-10/R-11（tokens/activeTo 越界/basic metric 单位拆分真实渲染）、AC8 并发自适应 |
| `tests/unit/ppt-visual-upgrade.test.mjs` | 更新 AC2 5 步预期（footer 允许省略、5 步 block 651–930）；14 项 AC1–AC8 断言继续全绿 |
| `tests/unit/ops.test.mjs` | 新增分片/重组字节一致/按 base 轮转/manifest 分片 helper 测试 |
| `tests/unit/subtitle-wrap-fix.test.mjs`（新建，3 项） | 长中文/混合文本严格宽度、标点不落行首、AI/3–5/三到五分钟/1080p 不拆、末行孤字回衡、左右≥56px 实际像素宽、cue 顺序/不重叠/最短≥0.8s、SRT/ASS cue 数/时序/行一致；本地真实 E2E 抽帧验证 SAPI 长句字幕 bbox x≈234–846、3 行顶 1397（footer 1341 间距 56px） |
| `scripts/ops/t56-ppt-visual-evidence.mjs` | 扩展为 31 张预览（含 5 步 1080p 双风格、9:16/16:9/1:1 长文本）、7 张 1080p 阶段帧、390 预览、before/after、AC6 矩阵 54/54；`timeline-assertions.json` 新增 `matrixCases` 真实 2–5 步/2–4 要点数值供报告引用 |
| `scripts/ops/t56-local-perf.mjs` | 隔离临时数据目录真实 30s/1080p E2E；新增 SAPI 长句真实 `subtitles.srt` cue 解析 + 成片抽帧像素量测（`subtitleSapi`：≤3 行/左右≥56px/footer 间距≥40px/cue≥0.8s/对齐），输出 `subtitle-sapi.srt`、`frames/e2e30-subtitle-3line.jpg`；本次复跑更新 `perf-30s.json` |
| `docs/...` | 设计/计划、本报告、`visual-selfcheck.md`、证据目录、T-56 任务状态说明 |

未改动：`safeArea()` 数值、字幕模板、片头片尾、工作室头像、前端 DOM/CSS、依赖清单/字体、数据库 schema、既有用户项目数据、`docs/16` PRD。

## 2. 测试真实输出（证据文件）

| 检查 | 命令 | 真实结果 | 证据 |
| --- | --- | --- | --- |
| 初版 RED（先写失败测试） | `node --test tests/unit/ppt-visual-upgrade.test.mjs tests/unit/ppt-storyboard.test.mjs`（初版实现前） | **20 tests / 5 pass / 15 fail**，EXIT=1 | `.../red-tests.txt` |
| 复评 RED（先写失败测试） | `node --test tests/unit/ppt-review-fixes.test.mjs`（修复前） | **10 tests / 0 pass / 10 fail**，EXIT=1 | `.../review-red-tests.txt` |
| 静态检查 | `node scripts/check.mjs` | **✓ 94 modules parse** | `.../check.txt` |
| 定向测试（最终代码） | `node --test tests/unit/ppt-review-fixes.test.mjs tests/unit/ppt-visual-upgrade.test.mjs tests/unit/ppt-storyboard.test.mjs tests/unit/motion-spec.test.mjs tests/unit/motion-engine.test.mjs tests/unit/ops.test.mjs` + `subtitle-wrap-fix / media-en-subtitle / utils` | **69/69 pass**（PPT/ops 53 + 字幕/工具 15 + 静态帧复用 1）；字幕 RED 见 `subtitle-red-tests.txt` | `.../targeted-tests.txt`、`.../subtitle-red-tests.txt` |
| 全量 unit+integration | `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | **305 tests / 304 pass / 1 skipped（POSIX-only）/ 0 fail**（129.5s，含字幕 P1 与静态帧复用后） | `.../full-suite.txt` |
| 相关 E2E（最终代码） | `E2E=1 node --test tests/e2e/render.test.mjs tests/e2e/storyboard-motion.test.mjs tests/e2e/driver-storyboard.test.mjs` | **3/3 pass**（静态帧复用后；总 119.8s） | `.../e2e-final.txt` |
| AC8 静态帧复用基准 | 旧/新 `motion-engine.py` 渲染同一 1080p `motion-shot_compare_30s.json`（463 帧）并逐帧 SHA-256 | **oldMs=35909 / newMs=17188（约 2.09×）；463/463 帧逐字节一致（differentFrames=0）** | `.../ac8-static-frame-benchmark.txt` |
| 本地 30s 请求 / 1080p 真实 E2E（静态帧复用后） | `node scripts/ops/t56-local-perf.mjs` | 项目 `prj_5779c97363` / job `job_18e98da3b8` **done**；耗时：`配音 6.3s · 插图 2.1s · 人物动画 0.0s · 分镜动画 26.8s · 合成 24.7s · 总耗时 60.0s`；3 镜 = `ppt-steps`(28 元素) + `ppt-compare-cards`(21 元素) + hand-drawn；成片 45.97s / 2,255,778B；SAPI 长句字幕实测：2 个顺序 cue（各 3 行，最短 8.667s），抽帧 3 行 x=234–846（左右安全边距 234px ≥56）、首行顶 1397、footer 底 1341 间距 56px ≥40，`subtitleSapi.pass=true` | `.../perf-30s.json`（`subtitleSapi`）、`.../subtitle-sapi.srt`、`.../frames/e2e30-*`、`.../frames/e2e30-subtitle-3line.jpg`、`.../mobile-390/mobile-390-e2e30-*` |
| 证据生成器 | `node scripts/ops/t56-ppt-visual-evidence.mjs` | **previews=31、frames=7、AC6 matrix=54/54**，全部 `validateTimeline.ok=true`；预览含 16:9/1:1×720/1080、5 步 1080p 双风格、9:16/16:9/1:1 长文本 | `.../timeline-assertions.json|txt`、`previews/`、`frames/`、`before-after/` |
| 浏览器冒烟 | 本轮未重跑 | 无前端/DOM/CSS 改动；线上 60s 样例/独立冒烟在 T-57 部署后执行（如时间允许 25/25 隔离重跑） | — |

补充：CI（GitHub Actions，`ubuntu-latest`）验证：`02b9ec2` run `50987837479` success；`edf4fa6` run `50994819076` success；`cf1c3e5` run `51245553708` success；`3c3431f`（SAPI 证据脚本+本地门禁）run `51271275204` success；其后的纯 docs 提交 `8fd9ddd` 按 `ci.yml paths-ignore`（`docs/**`、`**/*.md`）未触发新 run。AC8 静态帧复用提交 `b4f7f27` run `51277151242` success（最终部署代码）；其后的纯 docs 提交 `8545da8`/`297de3e` 及最终证据提交不触发新 run。CI 无 ffmpeg 时 `lip-sync-cache` fallback 走模拟路径验证（`ci-lipsync-no-ffmpeg.txt`）。

## 3. AC1–AC8 自检结果（实现方自检，不等同独立验收）

| AC | 自检结论 | 关键数据/断言 | 证据 |
| --- | --- | --- | --- |
| AC1 字体 | ✅ 自检满足（9:16 与 16:9/1:1 新阈值） | 9:16 1080p：title 66 / cardTitle 42 / body 33 / eyebrow 26 / footer 24 / metric 60（带单位）；720p 44/28/22/17/16/40。**16:9/1:1**：1080p 缩放 0.8 → title 53(≥48) / cardTitle 34(≥32) / body 26(≥24) / eyebrow 21(≥20) / footer 19(≥18)；720p 缩放 0.5333 → 35(≥32)/22(≥20)/18(≥16)/14(≥13)/13(≥13)，核心正文/页脚无 10–17px；390 手机预览可读 | 单测 AC1×2 + R-02；`timeline-assertions.json` `matrixCases`；`previews/*`、`mobile-390/` |
| AC2 布局/留白 | ✅ 自检满足（含新 5 步紧凑/宽高比垂直均衡） | 9:16 1080p：steps blockTop=430、blockH 2/3/4/5 步 = **536 / 728 / 872 / 911**（4–5 ∈[651,930]，2–3 ≥512）；4 步卡 164px/pad 25/ratio 0.991；**5 步卡 145px(142–150)/pad 16(16–20)/gap 8(8–12)/页头含间距 154(140–155)/字号 42:33 不缩**；compare 2/3/4 要点卡 240/281/341（clamp 240–360）、ratio 0.994–1.000、底部空 260/178/58px（2 要点 28.0% ≤30%）；16:9/1:1 compare 并排 4+4 卡 1080p 269 / 720p 182、ratio 1.0；16:9/1:1 内容块在标题底与页脚之间垂直均衡（单测断言 top/bottom gap 差 ≤4% 画高） | 单测 AC2×3 + R-02 + R-05 + R-09；`timeline-assertions.json` `matrixCases`；`previews/*`；`frames/*`；`before-after/*` |
| AC3 层级/去重 | ✅ 自检满足 | steps 页标题与首步去重（`4 步流程`）；compare 页标题 `手工排期 vs 内容产线` 去前缀且含 vs；metric `4 步`/`2 组` 单位字号 32 拆分；字号阶梯 66/42/33/26；business 正文对比度 ≥7:1、辅助 ≥4.5:1 | 单测 AC1 token/AC3；`timeline-assertions` titleDedup/metric |
| AC4 风格/张力 | ✅ 自检满足 | business：`#14161A`+柔光、卡片渐变 `#1E232B→#181C22`、1px `#FFFFFF1A` 描边、shadow；A 中性 `#1A1E25`/B `#241E1D→#181C22`+2px `#FF5A3C` 描边+柔光+VS；sketch 纸面/墨线/无阴影、动画集不同；真实像素断言：business 卡下有阴影/卡面渐变/亮描边、sketch 无阴影/平纸/墨线，business vs sketch 差异像素 >50k | 单测 AC4 + R-09 像素；`previews/`；`frames/` |
| AC5 动效/时序 | ✅ 自检满足 | 错峰 0.15–0.2s（合法 0.15–0.4）；hold ≥1.2s；steps 入场 end ≤6.95s≤7s、compare ≤4.95s≤5s；**duration**：header 0.4/card 0.45/connector 0.35/detail·point 0.25/footer 0.3s；active 描边在 `[activeTo−0.2, activeTo]` 线性淡出（`activeTo−0.1` 半透明/`activeTo` 与 `+0.1` 归常态像素断言）；activeFrom/To 与下一卡 at 衔接、rail 同步；连接线 path-draw/arrow-draw、VS draw/stamp；转场入口/出口 alpha 实测不双曝 | 单测 AC5 + R-03 + R-04 + R-09；`timeline-assertions` 时序；`frames/*-entrance/stable/exit` |
| AC6 兼容/响应式 | ✅ 自检满足 | 9:16/16:9/1:1 × 720p/1080p × 长文本/中英数字/2–5 步/2–4 要点 **54/54** `validateTimeline.ok`，无溢出/安全区侵入；**R-01** 28 字要点真实渲染 rightmost≤w−4、圆点与 `…` 可见；**R-06** 长标题/详情/要点有 `…`；长文本在 5 个比例/分辨率组合真实引擎渲染成功；旧项目重规划 v2、开关/off 回退、custom/savedOverride 保护、旧 timeline 兼容 | 单测 AC6×2 + R-01 + R-06 + R-09；`timeline-assertions.txt` matrix=54/54；预览/集成/E2E |
| AC7 测试/证据/走查 | 🟡 测试/证据完成；**独立美工走查/产品验收待进行** | check 94 modules；定向 69/69；全量 305/304 pass/1 skip/0 fail；E2E 3/3；本地 30s 分镜 26.8s≤90s + SAPI 字幕 3 行/间距 56px/pass；线上最终 60s/30s 证据（60s 61.6s/155.0s、30s 30.08s/67.3s、Edge 字幕 3 行/边距 261–262/footer 间距 58px、timeline 断言全过）见 `walkthrough-evidence.md` 与 `online-final/`；实现方未自签，独立走查/产品验收待签署 | 本报告、`visual-selfcheck.md`、`walkthrough-evidence.md`、`online-final/` |
| AC8 性能 | ✅ 实现方自检达标（绝对阈值） | 最终线上 **60s**：分镜动画 **155.0s ≤180s**、成片 **61.6s（58–62s）**（`prj_c79c38e192`/`job_7003419fff`）；最终线上 **30s**：分镜动画 **67.3s ≤90s**、成片 **30.08s（28–32s）**（`prj_cd23838b86`/`job_98cd8fc753`）；最终部署 D1 冒烟 30s 分镜 88.9s；本地 30s 真实 E2E：分镜动画 **26.8s ≤90s**（总 60.0s；成片 45.97s 保守口径）；静态帧复用基准 463 帧 35.909s→17.188s（≈2.09×）且逐字节一致（`differentFrames=0`）+ metric 图层缓存 | `online-final/online-timeline-assertions.json|txt`、`online-final/60s/summary.json`、`online-final/30s/summary.json`、`perf-30s.json`、`ac8-static-frame-benchmark.txt`；单测状态键/并发 |

## 4. 本地 30s E2E 性能与 60s 说明

- 运行方式：`scripts/ops/t56-local-perf.mjs` 隔离临时数据目录（不触碰用户项目），1080p / motion=rich / pptStoryboard=true / lipSync=off / 静态人物，创建 30s 请求 3 镜（steps 11s + compare 11s + hand-drawn 8s）并真实渲染。
- 结果：项目 `prj_5779c97363` / job `job_18e98da3b8` **done**；`耗时分解：配音 6.3s · 插图 2.1s · 人物动画 0.0s · 分镜动画 26.8s · 合成 24.7s · 总耗时 60.0s`；`分镜动画 26.8s` ≤ 90s；实际成片 45.97s / 2,255,778B（本地 SAPI 长句比 30s 长，动画帧更多，口径保守）；另验证字幕 P1 修复：本地 SAPI 长句字幕 2 个顺序 cue（各 3 行，最短 8.667s），抽帧 3 行、x=234–846（左右安全边距 234px）、首行顶 1397、footer 1341 间距 56px≥40px，`perf-30s.json.subtitleSapi.pass=true`。
- 静态帧复用基准：同一 `motion-shot_compare_30s.json` 1080p/25fps 463 帧，旧引擎 35.909s → 新引擎 17.188s（约 2.09×），463 帧 PNG 逐字节一致（differentFrames=0）；新引擎仅对 `frame_state_key` 完全一致的连续帧复用已合成帧，sketch wobble/KenBurns/transition/active fade/emphasis/exit/count-up/character 均进入状态键或禁用复用。
- 60s：**不在本地报告里估算为通过**；T-57 已安排基于新部署版本的线上真实 60s 样例（含 steps+compare+手绘），以真实 `分镜动画` 秒数对 ≤180s 做绝对判定；部署后若仍 >180s，按设计 §8 优化（glow/shadow/元素/并发探测）或报产品经理书面豁免。
- 控制措施：steps 元素 28（4 步）/33（5 步），compare 17–21；shape/badge/text/shadow/glow/active border 层按 id 缓存；style base overlay 按 timeline 缓存；背景/图像 resize 缓存；**静态帧复用 + metric 图层缓存**；并发 8 核→6 / 4 核→4（1–6 可用 env 覆盖，默认不改容器资源）。

## 5. 已知偏差/限制（R-05/R-12 透明披露，供 PM 独立走查）

1. **5 步紧凑布局（新 PRD 6990c4b）**：9:16 1080p 采用卡 145px/padding 16px/gap 8px/页头 140px（含 header→cards 间距 154px）/整块 911px，字号保持 42/33；为在字幕安全区上（y≤1341）放下 5 卡，**5 步省略 footer**（PRD 允许 footer 可保留/省略）。720p 5 步卡高 96px/pad 10px/gap 5px（硬下限按比例 ≥8，缩放自 16/8）。2–4 步仍保留 footer 原布局。
2. **9:16 内容带与页脚**：内容带 y=430–1360 作为口径/分母；实际元素底部钳制到 `area.subtitle.y=1341`，4 步及以下 footer y=1313–1341；390 手机等效 footer 字号约 8.7px（24×390/1080），9:16 顶部安全区保留 y=430（与既有标题/PiP 安全区一致），列为独立美工走查判断项/已知取舍。
3. **长文本限制**：`extractSteps/extractCompare` 标题>12 字/详情或要点>28 字带 `…` 截断；4–5 步详情在布局中最多 1 行（`…` 保护）；compare 要点按 2 行上限回退 1 行；真实渲染见 `previews/ppt-compare-long-*.png`、`previews/ppt-steps-long-*.png`。
4. **16:9/1:1**：缩放 0.8/0.5333 后字号满足新阈值；header/metric 放左侧并避让 PiP（metric 在 header 右侧但不超过 PiP 左缘前 1px）；内容块在标题底与页脚之间垂直居中；无固定空卡。
5. **字幕 P1 修复（T-57 触发，非 T-56 模板设计）**：旧线上 Edge 60s 帧（`4834fcb`）确认字幕行 25/23/19 与 22/22/35 字、第三行 x=1..1054 顶边；根因 `wrapText` 允许 maxChars+4 并把溢出并入末行。已按批准范围仅修 `utils.ts/media.ts` 严格宽度换行+顺序 cue（≤3 行、标点随前字、不拆 AI/3–5/三到五分钟/1080p、孤字回衡、cue≥0.8s、SRT/ASS 同 cue 时序、9:16 1080p 左右安全边距≥56px）；不改字幕字体/字号/颜色/位置/边距模板设计；本地 SAPI 长句已验证 bbox x=234–846/3 行/间距 56px。线上 Edge TTS 最终样例抽帧与 footer 间距≥40px 在 T-57 final 证据包验收。
6. **T-57 最终结果（实现方自检，未自签）**：最终部署 job `20261223-153514-850777` **success**（b4f7f27；offsite 2 分片+真实 restore、D1 冒烟 88.9s）；线上 60s `prj_c79c38e192`/`job_7003419fff` 成片 61.6s / 分镜 155.0s≤180s、30s `prj_cd23838b86`/`job_98cd8fc753` 成片 30.08s / 分镜 67.3s≤90s；Edge 字幕 3 行/边距 261–262px/footer 间距 58px、SAPI 本地 3 行/间距 56px；抽帧/390/before-after/timeline 断言证据见 `online-final/` 与 `walkthrough-evidence.md`。仍未做：独立美工走查与产品验收（待产品经理/独立评审按 `visual-design-review` 8 类 + AC1–AC8 签署）；无前端改动故未重跑隔离浏览器冒烟（历史 T-50b 25/25）；不改 `docs/16`、不默认放宽 AC8。

## 6. T-57 部署前须知

- 最终部署已完成：`20261223-153514-850777` **success**（部署 commit `b4f7f27`，含 `edf4fa6` CI/Offsite 分片/T-56 复评修复 + `530015c`/`cf1c3e5` 字幕 P1 + AC8 静态帧复用优化）；offsite 2 分片 + 真实 restore drill 成功；D1 冒烟 30s 分镜 88.9s；健康/权重/依赖通过；既有 34 项目 unchanged。
- 缓存：`meta.templateVersion=2` + 引擎 hash 变化使旧帧缓存自然失效；部署后首渲冷缓存；旧项目仅重新生成/重渲时才走 v2，本次新建线上样例不改既有用户项目。
- 线上验收重点：60s 真实样例（含 5 步或长文本要点 + compare 长要点 + 手绘）分镜动画绝对 ≤180s、30s 线上 ≤90s、线上 Edge 字幕换行/不压 footer 且 footer 与三行字幕顶间距 ≥40px 量测、1080p 抽帧每类 ≥3 阶段 + 390、before/after、timeline 断言（9:16 66/42/33/26/24；16:9/1:1 新阈值预览）；独立美工走查 P0/P1 清零后签署，实现方不自签。


## 8. T-57 PM 走查 V-01（P1）修复与 v3 线上证据（2026-12-23）

- **触发**：PM 独立美工走查 `docs/reports/acceptance/2026-12-23-t57-visual-design-review.md` @ `014f363`：不通过（P0=0，P1=1 V-01 字幕跨 cue/行内断词，P2=4；模板 AC1–AC6/AC8 通过）。
- **修复提交**：`4f2e37e`（语义 clause/词边界换行、保护词、DP 平衡行宽、cue 时序、SRT/ASS outro 同源、steps active 交接）+ `1d898ff`（ICU 段不吞保护词开头，最终代码）；CI run `51303556390`/`51304007319` success。
- **本地验证**：`node scripts/check.mjs` 94 modules；V-01/P2 定向 10/10（`v01-subtitle-tests.txt`）；全量 **312 tests / 311 pass / 1 POSIX skip / 0 fail / 117.6s**（`full-suite.txt`）；E2E **3/3 / 118.5s**（`e2e-final.txt`）；本地 SAPI 30s 复跑 pass（`perf-30s.json`：分镜 26.7s、总 58.1s、3 行、边距 278/279px、footer 间距 56px、最短 cue 1.896s）；长文本截断 R-01/R-06/R-09 仍由单测保留。
- **最终部署**：job `20261223-180301-61b5c5` **success**（created 18:03:01 / finished 18:15:26；checkout `e8491cc` 含最终代码 `1d898ff`；镜像 `sha256:4ba347a4…` healthy；users auth；license 26；offsite `devflow-backup-20261223-100350` 归档 174,204,256B 分片 94,371,840+79,832,416B、远端 commit `94abc9e…` 保留 7、真实 restore drill ok/integrity ok/migrations 5/counts 38/39/4/media 998；D1 冒烟 `prj_88889cfb21`/`job_8f907ed074` 分镜 94.3s、23.68s、failures=[]；既有 pre 38 项目 unchanged、base27Changed=[]）。
- **v3 线上真实样例**：60s `prj_b4959ed8b8`/`job_5f21ebd74d` 成片 **60.92s**（7,772,059B）/分镜 **144.6s≤180s**，配音 34.7s/插图 21.0s/口型 474.5s/合成 135.6s/总 810.9s；30s `prj_fcf066a27c`/`job_ae9826399e` 成片 **30.08s**（2,577,172B）/分镜 **74.9s≤90s**，总 432.1s。
- **字幕 V-01 结果**：60s 11 cue：`maxLines=3, minChars=7, minCueDuration=2.9s, noLineStartPunct=true, nonFinalEndsPunct=true, widthOk=true, balancedOk=true, sequentialOk=true, protectedSplitFailures=[]`；compare 真实帧 3 行、边距 281/282px、footer 间距 58px；30s 4 cue：`maxLines=3, minChars=11, minCueDuration=3.2s` 同语义全过，真实帧 3 行/边距 302/327（steps）与 282/305（compare）/footer 间距 58px；SAPI 本地同验。SRT/ASS 逐条 parity 60s 11/11、30s 4/4 通过；outro 裁剪一致（60s 最后字幕 57.2s ≤57.72s；30s 26.9s vs 26.88s 容差内）。**透明说明**：pipeline 渲染后清理工作目录，原始 ASS 不保留；v3 的 `subtitles.ass` 由真实线上 SRT + 项目 shots + 仓库 `writeAssFile` 重建并逐条校验 parity（`subtitleAss.source` 已标记）。
- **V-02/P2**：主样片缩短 compare 长要点与 step2 详情，完整显示无省略号（`compareLong.pointsComplete=true`/`stepsCompact.detailsComplete=true`）；30s 同检无省略号；5 步 active 覆盖自身 card/title/detail 入场并精确交接，60s maxEntrance 6.95s/hold≥11.1s、30s 6.165s/hold≥1.785s；证据引用改为部署日志抽取 `deploy-logs-excerpt.txt`/`deploy-job-summary.json`。
- **证据**：`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/` 与 `docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v3-evidence.md`；旧 `online-final` 已加 `SUPERSEDED.md`；`online-timeline-assertions.json|txt` `analyze-online.mjs` EXIT 0。
- **后续终验（2026-12-23）**：PM 独立复验报告 `docs/reports/acceptance/2026-12-23-t57-visual-design-review-rereview.md` @`cd249f0`：美工走查通过（P0=0/P1=0，V-01 关闭）、产品验收 Go（带已知差距）；实现方未自签。补充交付：确定性回归 `7a71278`（CI run `51319004655` success，固定 zh locale + LC_ALL/LANG 变化重复调用一致），全量 **313 tests / 312 pass / 1 POSIX skip / 0 fail / 123.8s**；v3 证据补充真实 t=12.00s/t=35.44s 抽帧、30s steps 字幕帧、390 预览、旧 60s/30s 真实 SRT、全量 `subtitle-cue-comparison.md|json` 与 `60s|30s/subtitle-cue-parity.json`（11/11、4/4 逐条 SRT/ASS 一致）。


## 9. T-57 V-01g 通用字幕断词修复（2026-12-23，PM 最终签署通过 90de174）

- **触发**：PM 裁定选 A 立即修 V-01g（P1 通用内容字幕断词残留；不降级）；该 P1 已由 PM 最终签署报告 @`90de174` 关闭。
- **修复**：代码 `0524172`（AI 数字/单位/范围/第X步/货币/时间戳整体 token、禁止语义 token 按字拆+超宽告警、前导标点保留、clause 优先断行、极短镜头显式均分规则；移除对第一步..第八步样例词依赖），CI run `51324210309` success。
- **验证**：check 94；定向 16/16；全量 **318 tests / 317 pass / 1 POSIX skip / 0 fail / 114.8s**；E2E **3/3 / 118.1s**；确定性、通用字面断言、SAPI 回归通过。
- **部署**：job `20261223-194646-4ac846` success（code `0524172`；offsite `devflow-backup-20261223-114739` 190,078,496B 3 片 + restore ok；pre 42 项目 unchanged；D1 smoke 355.4s；health 200/migrations=5/权重依赖 OK）。
- **v4 重渲（因 SRT 行断点按 clause 变化）**：60s `prj_56059c37e5`/`job_a2c41522bb` 60.92s / 分镜 147.6s≤180s；30s `prj_1368aa1e96`/`job_a22d01a903` 30.08s / 分镜 66.4s≤90s；v4 与 v3 全部 cue 文本/时间相同，仅 60s cue2/4/7/9 与 30s cue1 行断点改为 clause 边界；SRT/ASS parity 11/11、4/4；真实帧 bbox 60s 281/282px gap58，30s 302/327 与 282/305 gap58；旧 v3 样例已 SUPERSEDED。
- **状态**：实现方未自签历史保留；V-01g 已由 PM 最终签署关闭（@`90de174`）；独立美工走查通过（P0=0/P1=0）；T-56/T-57 产品验收 Go（带已知差距）；docs/06-task-list.md 已更新为 ✅ 完成；v4 为最终有效证据（v3 样例派生证据 SUPERSEDED）。
