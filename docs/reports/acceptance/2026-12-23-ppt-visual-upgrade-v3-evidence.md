# T-57 独立美工走查 V-01 修复线上证据包（v3，交产品经理复验用）

> **V-01g 后续更新（2026-12-23）**：本 v3 包中的 60s/30s 线上样例及其派生 SRT/ASS/抽帧/390/bbox/cue 对照证据已被 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/`（V-01g 通用字幕修复，代码 `0524172`，部署 `20261223-194646-4ac846`）**取代**，见 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/SUPERSEDED.md`；本文件与 PM 复验报告继续作为 V-01 修复历史记录保留。V-01g 已由 PM 最终复验签署关闭（`docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174`：V-01g 关闭/P1 清零、独立美工走查通过、T-56/T-57 产品验收 Go）；当前最终有效证据为 v4，v3 仅保留 V-01 复验历史。

> **后续复验结果（2026-12-23）**：产品经理独立美工复验 + 产品验收结论见 `docs/reports/acceptance/2026-12-23-t57-visual-design-review-rereview.md`（@`cd249f0`）：**美工走查通过（P0=0、P1=0；V-01 关闭）；T-56/T-57 产品验收 Go（带已知差距）**。本文件仍是实现方整理的自检/输入材料，**实现方未自签**。补充交付已加入：`extra/` 真实成片 t=12.00s/t=35.44s 同语义抽帧及 30s steps 字幕帧（1080p+390）、`old/` 旧 60s/30s 真实 SRT、`subtitle-cue-comparison.md|json` 全量新旧 cue 对照、`60s|30s/subtitle-cue-parity.json` 全量 SRT/ASS 逐条 parity；确定性回归测试 `7a71278`（CI run `51319004655` success）；全量 **313（312 pass / 1 POSIX skip / 0 fail）**。

- **日期**：2026-12-23
- **性质**：**实现方整理的自检/复验输入材料，不是美工走查报告，实现方未自签、不宣称复验/验收通过**；独立复验结论由产品经理按 `visual-design-review` 8 类 + AC1–AC8 对以下 v3 真实线上证据重新签署，随后产品验收。
- **触发**：产品经理独立美工走查 `docs/reports/acceptance/2026-12-23-t57-visual-design-review.md`（commit `014f363`）判定 **不通过（P0=0，P1=1 V-01，P2=4）**：模板 redesign AC1–AC6/AC8 通过，但线上 60s/30s 真实字幕存在跨 cue 断词/行内断词（V-01，P1），另有 V-02 文案、active 高亮节奏、ASS/SRT outro 一致与证据引用等 P2 建议。
- **v3 状态**：V-01 已按 PM 要求修复（语义 clause/整句分 cue、按词/语义边界+像素宽平衡换行、保护高频词/数字单位/英文词、非末尾 cue 标点结束、无行首标点/孤字/≥0.8s、SRT/ASS outro 同源裁剪），并同步完成 V-02 文案缩短、5 步 active 交接、outro parity、证据引用修复；**新代码已重新部署并重出线上 60s/30s 真实样例、SRT/ASS 文本+时序、抽帧/390/before-after、像素 bbox 量测**。实现方自检未发现未关闭 P0/P1；**V-01 后续已由 PM 独立复验通过**（`docs/reports/acceptance/2026-12-23-t57-visual-design-review-rereview.md` @`cd249f0`）；其后 V-01g 通用化由 v4 修复并最终签署（`2026-12-23-t57-v01g-final-signoff.md` @`90de174`），v3 样例派生证据已 SUPERSEDED。
- **旧证据状态**：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/` 已加 `SUPERSEDED.md` 作废（被 PM V-01 退回）；`docs/reports/acceptance/2026-12-22-ppt-visual-upgrade-walkthrough-evidence.md` 旧证据包亦标注被本版取代。更早 `4834fcb` 证据仍为历史作废。**当前有效证据 = 本文件 + `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/`**。

## 1. 最终代码、CI、部署与门禁

- **代码提交（最终代码 = `1d898ff`）**
  - `4f2e37e` `fix(subtitles): split Chinese cues on clauses and protect words (V-01)`（+ P2 active handoff、SRT/ASS outro parity）— CI run **`51303556390` success**
  - `1d898ff` `fix(subtitles): don't let ICU segments swallow protected compound starts`（修复 ICU 词段吞掉保护词开头，如「要写/两次」）— **最终代码提交**，CI run **`51304007319` success**：<https://github.com/ym1623/devflow-ai/actions/runs/51304007319>
  - 其后 `e8491cc`/`8e11389`/`f267cf2`/`ec5c266`/`4b30291`/`0fd9ce0`/`b45a28d`/`9e2dd01` 及本次证据/文档提交均 `docs/**` 纯脚本/证据/文档，不触发新 CI run、不改部署镜像。
- **最终部署 job**：**`20261223-180301-61b5c5` success**（created `2026-12-23T18:03:01+08:00`，finished `2026-12-23T18:15:26+08:00`）
  - 部署 checkout：`e8491cc`（`docs(evidence): add T-57 v3 collection scripts for V-01 rework`，包含最终代码 `1d898ff`）；部署日志 `D1 deployment and online smoke finished for commit e8491cc`
  - 容器：`sha256:4ba347a4d081cb5d8ed1124868a9d28854ef8469f79349e7efe2af42e151ce26`，created `2026-12-23T10:03:37Z`，`docker health=healthy`（`post/container-post.json`）
  - auth：hybrid 8/8 通过 → users 10/10 通过；users 模式（sessions+RBAC）；license 26 文件 OK；monitor dry-run `ok=true, failedJobs=0, tts.edge=true, degraded=false, disk free 41.97GB/27.1%`
  - 依赖/权重：`deps ok 9.4.0 1.26.4 0.55.0 1.19.2 4.10.0 0.10.2.post1`；6 个 ONNX 权重 sha 校验 OK
  - 公共 `https://devflow-ai.codit.top/` verify 200 / 6927B；`post/health-post.json` `ok=true`、`db.migrations=5`、ffmpeg/NotoSansCJK 3 文件/illustration/animation/lipSync(Wav2Lip 3 模型 sha 校验)/motionEngine/storyboard(ppt-steps,ppt-compare-cards) 均 ready；TTS edge=true degraded=false fallback=false；disk free 44,880,084,992B (27%)
- **Offsite 备份 + 真实 restore drill（本次部署 job 内）**
  - 备份 `devflow-backup-20261223-100350`：DB 1,101,824B、integrity ok、counts projects=38/jobs=39/publishPlans=4；media 998 文件/182,609,716B；uploads 0
  - 归档 `devflow-backup-20261223-100350.tar.gz.enc` 总 **174,204,256B**，自动分片 2 片：`part001` **94,371,840B**（sha256 `3528dd2d…`）、`part002` **79,832,416B**（sha256 `87c885be…`）
  - 远端 `ym1623/devflow-backups` commit `94abc9e38fa8f4f84e45939e4a3498dfd5b8e274`，保留 7 个归档
  - **restore drill：`ok=true, integrity=ok`，重装分片迁移 5，counts projects=38/jobs=39/publishPlans=4，users=1，mediaFiles=998，uploadsFiles=0**
  - 证据：`deploy-job-summary.json`、`deploy-logs-excerpt.txt`（本次新增，不再引用旧 `ops-backup-tail` 作为本次部署依据）；`post/backups-post.txt`
- **部署 D1 线上 30s 冒烟**：项目 `prj_88889cfb21` / job `job_8f907ed074` **done**
  - `耗时分解：配音 11.0s · 插图 6.0s · 人物动画 0.0s · 数字人 194.8s · 分镜动画 94.3s · 字幕 0.2s · 合成 61.0s · 总耗时 367.4s`
  - 23.68s / 1,667,077B；`illustrationKinds=[ppt-steps,ppt-compare-cards,hand-drawn]`；`defaultsEffective={lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}`；`defaultsMatchDesign=true`；`failures=[]`；`[d1-verify] all online checks passed`
- **既有项目未动**：部署前 pre 38 个项目 → 证据完成后 post 41 个项目，**pre 38 个全部 unchanged（changedCount=0）**；原始 27 基线 `base27Changed=[]`；新增 3 个均本次新建：D1 冒烟 `prj_88889cfb21`、60s `prj_b4959ed8b8`、30s `prj_fcf066a27c`（`post/snapshot-comparison.json`）。未触碰根域/其他项目/现有配置。

## 2. 最终线上 60s / 30s 真实样例（v3）

### 2.1 60s 真实样例
- 项目 **`prj_b4959ed8b8`**（`别再用灵感做内容（修复版）`，9:16，9 镜：2 手绘 + 5 步 `ppt-steps` + `ppt-compare-cards` + 5 手绘）；上传清晰正脸照片形象 `av_up_291a1c26` + `vo_xiaoxiao` + **Edge TTS** + Wav2Lip + PPT 风分镜 + 分镜动效 + FFmpeg。
- job **`job_5f21ebd74d` done**：`耗时分解：配音 34.7s · 插图 21.0s · 人物动画 0.0s · 口型同步 474.5s · 分镜动画 144.6s · 合成 135.6s · 总耗时 810.9s`
  - 成片 **60.92s（58–62s）** / **7,772,059B** / 1080×1920 / H264 25fps + AAC / sha256 `d8d2ee18…`；HTTP 本地 200 且字节一致
  - **AC8：分镜动画 144.6s ≤180s**；抽帧 11 张 + 390 预览 11 张 + 时间线 9 条
- timeline 断言（`online-timeline-assertions.json|txt`）：
  - `ppt-steps`（5 步紧凑，33 elements，v2）：title 66 / card-title 42 / detail 33 / eyebrow 26 / metric 60 / badge 28；footer 省略（PRD 允许）；卡高 145×5、pad 16、gap 8、header 154、block 911、ratio 1.00×5；`maxEntrance=6.95s`、hold≥1.2
  - `ppt-compare-cards`（17 elements，v2）：title `手工排期 vs 内容产线`、metric `2 组`；title 66 / card-title 42 / points 33 / eyebrow 26 / footer 24 / metric 60 / badges [28,26,28,26,28]；A/B 卡 **240/240**（clamp 240–360）、pad 33/33、内容比 0.99/0.99、底部空 241px（≤279）；**2+2 要点**，长要点已缩短并**完整显示无省略号**
  - **P2 active 交接**（`activeHandoff`）：卡 1–5 active 区间 `[0.4,1.301] [1.301,3.789] [3.789,5.045] [5.045,6.1] [6.1,17.9]`，各自覆盖自身 card/title/detail 入场结束 `[1.25,2.151,4.639,5.895,6.95]`，下一卡入场精确交接；`maxEntrance=6.95≤7`、`minHold=11.1≥1.2`；`activeCoverageOk=true`
  - `validateTimeline` 全过；V-02 `stepsDetailsComplete=true, compareComplete=true`

### 2.2 30s 真实样例
- 项目 **`prj_fcf066a27c`**（`T57 线上 30 秒证据样例 20261223103847`，9:16，4 镜：手绘 hook + 3 步 `ppt-steps` + `ppt-compare-cards` 2+2 要点 + 手绘 end）；`av_linlan` + `vo_xiaoxiao` + Edge TTS + 2D 口型动画 + PPT 分镜 + 动效 + FFmpeg。
- job **`job_ae9826399e` done**：`耗时分解：配音 14.7s · 插图 9.1s · 人物动画 0.0s · 数字人 262.9s · 分镜动画 74.9s · 合成 70.4s · 总耗时 432.1s`
  - 成片 **30.08s（28–32s）** / **2,577,172B** / 1080×1920 / H264 25fps + AAC
  - **AC8：分镜动画 74.9s ≤90s**；抽帧 2 张（steps/compare 稳定 1080p）+ 时间线 4 条
- timeline 断言：3 步 `ppt-steps`（22 elements，title 66/card-title 42/body 33/eyebrow 26/footer 24/metric 60，cards 176×3、pad 31、gap 16、block 728、ratio 0.99×3）、compare 17 elements（cards 240/240、pad 33/33、ratio 0.99/0.99、2+2 要点、footer 24、bottomGap 241）断言全过；**active 交接**：3 卡区间 `[0.4,2.685] [2.685,5.115] [5.115,7.8]` 覆盖自身 `[1.45,3.735,6.165]`，maxEntrance 6.165≤7、minHold 1.785≥1.2；`validateTimeline` 全过；V-02 详情/要点均完整无省略号。

## 3. V-01 字幕断词/断句修复对照与证据

### 3.1 根因与修复
- **根因**：旧实现只保护少量 ASCII/数字/中文数字单位，中文字逐字 token；`wrapSubtitleCues` 按行容量每 3 行机械切 cue，不按标点/句切 cue；`writeSrtFile` 不处理 outroStart 而 `writeAssFile` 处理。
- **修复（`4f2e37e`/`1d898ff`）**：
  1. `backend/src/utils.ts`：先按标点/句切 clause（`，。；：、！？` 等），整句/整 clause 打包 ≤3 行 cue；仅单个 clause 超 3 行时在词边界拆分；严禁按字容量硬切 cue。
  2. 行内换行：`Intl.Segmenter('zh',{granularity:'word'})` + 保护词表/正则 + 覆盖合并（不吞保护词开头），保护「第X步」/数字+单位（3–5、三到五分钟、1080p）/英文词（AI、storyboard）/高频双字多字词（反馈/检查/感觉/确认/复盘/标题/配图/自动/数据/稳定/重要/核心假设/真实用户…）；标点随前字，行首禁止标点；DP 按实际宽度平衡断行并惩罚 1–2 字孤行/末行孤字；每行单位宽 ≤15（86% 列）。
  3. cue 时序：按文本权重比例分配、顺序不重叠、单 cue ≥0.8s、与配音时长对齐；SRT/ASS 共享 `subtitleOutroStart()`，均在 outroStart 裁剪/丢弃；pipeline 将同一 `subtitleOutro` 传给两 writer。
  4. `backend/src/ppt-storyboard.ts`：steps 组内主动让前一卡 active 覆盖自身 card/title/detail 入场并在下一卡入场时交接，自动回退 compact stagger（0.15）以满足 entrance≤7/hold≥1.2。

### 3.2 60s 旧→新逐项对照（真实线上 SRT）
| PM V-01 问题 | 旧 online-final（作废） | v3 新真实 SRT（`60s/subtitles.srt`） |
| --- | --- | --- |
| cue 跨 cue 断「反馈」 | cue3 末「…真实用户**反**」→ cue4「**馈**与完整复盘结论」 | cue4 **`第二步，做小样，验证核心假设，记录用户反馈并复盘结论。`**（12.045–18.673s，3 行完整；无断词） |
| cue 跨 cue 断「检查」 | cue4 末「…每周**检**」→ cue5「**查**，优化。」 | cue5 `第三步，复盘数据，放大动作。/第四步，写成清单，执行。/第五步，每周检查，优化。`（18.673–28.000s，完整结束） |
| cue 跨 cue 断「感觉」 | cue6 末「…复盘靠**感**」→ cue7「**觉**；现在内容产线…」 | cue6 `以前手工排期，每天反复确认 / 标题配图发布时间和复盘数据 / 导致效率很低，复盘靠感觉；`（28.300–37.025s，以；结束）；cue7 `现在内容产线，一次 / 拆多镜，自动生成分镜。`（37.025–41.500s，完整） |
| 行内断「第二步」 | 「…第 / 二步…」 | cue3 `第一步，定目标，列指标。`（09.100–12.045s）；cue4 首行 `第二步，做小样，` 完整 |
| 行内断「标题/配图」 | 「…标 / 题」「…配 / 图」 | cue6 行 2 `标题配图发布时间和复盘数据` 完整 |
| 行内断「拆多镜」 | 「…拆多 / 镜…」 | cue7 行 2 `拆多镜，自动生成分镜。` 完整 |
| 行首标点/孤字/多行不均衡 | 出现断词/不均衡短行 | 全 11 cue：`noLineStartPunct=true, nonFinalEndsPunct=true, widthOk=true, balancedOk=true, sequentialOk=true, protectedSplitFailures=[], maxLines=3, minCueDuration=2.9s, minChars=7` |
| SRT 与 ASS outro 不一致 | SRT cue12 58.2–61.6s 在 outro 帧无字幕；ASS 裁剪 | SRT 11 cue（最后字幕结束 **57.200s** ≤ outro 边界 57.72s）；ASS 11 字幕 cue 文本/时间逐条一致 `parityOk=true`、`outroTrimOk=true`；outro 帧无字幕 |

### 3.3 30s 旧→新对照（真实线上 SRT）

> 全量新旧 cue 逐条对照（旧 60s 12 cue → 新 11 cue；旧 30s 4 cue → 新 4 cue，含旧 30s 真实 SRT 的「第|二步」「标|题」「配|图」断词证据）见 `subtitle-cue-comparison.md|json`；新 60s/30s 全量 SRT 与 ASS 逐条文本+时序 parity 见 `60s/subtitle-cue-parity.json`、`30s/subtitle-cue-parity.json`。
- 旧：steps 行内「第 / 二步」、compare「标 / 题」「配 / 图」「拆多 / 镜」等；v3 4 个 cue 均完整：
  1. `别再靠灵感做内容了，今天 / 分享稳定产出的内容系统。`
  2. `第一步，定目标，列指标。/ 第二步，做小样，验证。/ 第三步，复盘，放大动作。`
  3. `以前手工排期，标题写两次，/ 配图等半天；现在内容产线，/ 自动生成分镜，定时发布。`
  4. `把选题、脚本、拍摄、复盘 / 交给系统，按同一套动作发布。`
- `30s/subtitles.srt`：4 cue、`maxLines=3, minChars=11, minCueDuration=3.2s, noLineStartPunct=true, nonFinalEndsPunct=true, widthOk=true, balancedOk=true, sequentialOk=true, protectedSplitFailures=[]`；ASS/SRT 4/4 逐条一致；最后字幕结束 26.900s，outro 边界 26.88s（差 0.02s 为 track 总时长 30.10 与 ffprobe 成片 30.08 取整差；在 0.07s 容差内，outro 帧无字幕）。

### 3.4 像素/真实帧证据
- **60s compare 真实帧**（`60s/summary.json.subtitleAnalysis`，每 0.25s 采样 52 帧、52 帧含字幕）：3 行字幕帧选中 35.28s（`frames/60s-subtitle-3line.jpg`）；白字幕 bbox **left=281px、right margin=282px**（≥56px；x≤1024）；top=1399、bottom=1551；compare footer 底=1341 → **footer 与字幕顶间距 58px ≥40px**；`maxLinesObserved=3`，无越界/覆盖 footer。
- **30s 真实帧**（本地 Pillow/numpy 对真实成片帧 `30s/frames/30s-steps-1080p-stable.jpg`、`30s-compare-1080p-stable.jpg` 量测，脚本结果在 `30s/subtitle-measurement/pixel-measure-*.json`）：两帧均 3 行，top=1399、bottom=1550，footer 底=1341 → **间距 58px**；steps 帧 left=302/right margin=327，compare 帧 left=282/right margin=305（均 ≥56px）。
- **本地 SAPI 长字幕同修复**（`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/perf-30s.json` 最终复跑）：project `prj_b2fbd43f2b` / job `job_aae378e64a`，分镜 26.7s≤90s、总 58.1s；`subtitleSapi.pass=true`；真实帧 3 行、top 1397/bottom1553、bbox 左右边距 **278/279px**、footer 底 1341 → **间距 56px**；compare 3 个顺序 cue（含复盘句独立 cue）最短 1.896s≥0.8s、无保护词断言失败；本地 tests 已覆盖。
- **SRT/ASS 证据说明（透明披露）**：当前 pipeline 在 job `finally` 中清理 `data/tmp/<project>-<job>` 工作目录，渲染结束后原始 `subs.ass` 不保留。v3 采集器因此首先尝试读取原始 ASS；若缺失，则用**真实线上服务器 SRT 的 cue 文本/时序 + 项目存储的 shots + 仓库 `writeAssFile`（同一分支）** 重建 `subtitles.ass`（`subtitleAss.source` 明示 `reconstructed_from_real_server_srt_and_project_script_via_repo_writeAssFile (render work dir cleaned by pipeline)`，并记录 `rawWorkFilePresent=false`）；重建 ASS 与真实 SRT 逐条校验 count/text/start/end 完全一致（60s 11/11、30s 4/4），outro 裁剪一致。`writeAssFile`/`writeSrtFile` 同源 parity 已由单测（含 outro）与 E2E 覆盖。**若 PM 要求保留原始渲染 ASS 文件，需要后续小改 pipeline 持久化 ASS 并重新渲染（本轮未扩大改动）**。

## 4. V-02 文案与 P2 修复
- **60s 主样片缩短展示文案（完整显示、无省略号）**：
  - steps 第 2 步详情：`验证核心假设，记录用户反馈并复盘结论`（单行完整；`stepsCompact.detailsComplete=true, longDetailEllipsis=false`）
  - compare A 长要点：`每天反复确认标题配图发布时间和复盘数据导致效率很低`（单行完整；`compareLong.pointsComplete=true, hasEllipsisLine=false`），第二要点 `复盘靠感觉`；B 卡 `一次拆多镜` / `自动生成分镜`
  - hook/bg 文案略扩以保持 60s 时长：成片 60.92s（58–62s）；片头标题缩短为 `别再用灵感做内容（修复版）`，避免「复评修/复样片」断行
  - 长文本省略号截断能力保留在模板单测/压力测试：`tests/unit/ppt-review-fixes.test.mjs` R-06（长标题/长详情/长要点 `…`）、R-01 长 bullet 真实渲染越界保护、R-09 长文本三比例真实渲染，本地全量通过（证据 `docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`）。
- **30s 样例**：4 镜文案/要点完整无省略号（`copyCompleteness` 各 step detail / compare points 均单行完整）。
- **P2 5 步 active 交接**：见 §2.1/2.2 `activeHandoff` 与 `online-timeline-assertions` 的 `activeCoverageOk=true`；不硬耦合 TTS（仍基于分段起点/组 stagger 自适应）。
- **P2 证据引用**：新增 `collect-post.sh` 从部署 job 日志抽取 `deploy-logs-excerpt.txt` 并纳入 manifest；`deploy-job-summary.json` 引用本次部署日志的 offsite/restore/driver；不再用旧 `ops-backup-tail` 证明本次部署 offsite。`docs/06-task-list.md` 当前已随最终签署更新为完成（V-01/V-01g 均关闭）；上述“待 PM 复验”为 v3 当时历史。
- **不改项**：字幕模板字号/颜色/位置/边距未改；PPT/API/schema 未改；9:16 footer 24px（V-03）、5 步省略 footer、顶部安全区 y=430（V-05）、16:9/1:1 仅本地矩阵（V-04）按 PM 此前裁定保留为已知 P2 接受项，不重新放宽安全区/阈值。

## 5. 验证命令与结果（实现方自检）
- static：`node scripts/check.mjs` → **94 modules parse**
- V-01/P2 定向新测：`node --test tests/unit/subtitle-wrap-fix.test.mjs tests/unit/t57-v01-subtitle-regressions.test.mjs tests/unit/t57-active-handoff.test.mjs` → **11/11 pass**（含新增确定性回归；证据 `docs/reports/evidence/2026-12-22-ppt-visual-upgrade/v01-subtitle-tests.txt`）；确定性测试提交 `7a71278`，CI run **`51319004655` success**（固定 `zh` locale、多种 `LC_ALL/LANG` 下重复调用结果一致）
- 全量 unit+integration：`node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` → **313 tests / 312 pass / 1 skip(POSIX) / 0 fail，123.8s**（`.../full-suite.txt`）
- E2E：`E2E=1 node --test tests/e2e/render.test.mjs tests/e2e/storyboard-motion.test.mjs tests/e2e/driver-storyboard.test.mjs` → **3/3 pass，118.5s**（`.../e2e-final.txt`）
- 本地 SAPI 30s 真实渲染复跑：`node scripts/ops/t56-local-perf.mjs` → **pass**（`perf-30s.json`、`subtitle-sapi.srt`、`frames/e2e30-subtitle-3line.jpg`；分镜 26.7s、总 58.1s、字幕 3 行/边距 278/279/间距 56px、compare 顺序 cue ≥1.896s）
- 线上 timeline/字幕/ASS/active 自动断言：`node docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/analyze-online.mjs` → **EXIT 0**；`online-timeline-assertions.json|txt` 全部 `ok=true`；包含 V-01 语义/ASS parity/outro、V-02 完整文案、active coverage、AC8 绝对阈值 60s 144.6s≤180s/60.92s（58–62s）、30s 74.9s≤90s/30.08s（28–32s）
- 本地渲染/采集说明：60s 渲染 job `job_5f21ebd74d` 实际 810.9s 完成（首轮 create 包装 job `20261223-181605-2a5aeb` 仅因原始 ASS 工作目录被 pipeline 清理而 exit 1，渲染结果与 summary 已落盘；随后通过 `collect-60s-existing.sh` job `20261223-183726-412284` **success** 重采集并重建 ASS）；30s 渲染 job `job_ae9826399e` 432.1s 完成（`create-30s.sh` job `20261223-183839-dc74e8` 仅因 ASS 重建边界 0.02s 差 exit 1；修正后 `collect-30s-existing.sh` job `20261223-185113-34fddd` **success**）。两样例成片均在最终部署（容器镜像 `4ba347…`，代码 `1d898ff`）上生成。

## 6. 证据文件清单
- 根目录：`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/`
  - `manifest.json`（70 个在线证据文件字节/sha256 清单）
  - `pre/`、`post/`（health/container/deps/weights/backups/existing-projects/snapshot-comparison）
  - `post/snapshot-comparison.json`（pre 38 / post 41 / changedCount=0 / base27Changed=[]）
  - `60s/summary.json`、`60s/subtitles.srt`、`60s/subtitles.ass`、`60s/timelines/`、`60s/frames/`（11 张 1080p）、`60s/mobile-390/`（11 张 + contact sheet）
  - `30s/summary.json`、`30s/subtitles.srt`、`30s/subtitles.ass`、`30s/timelines/`、`30s/frames/`（2 张）、`30s/subtitle-measurement/pixel-measure-*.json`
  - `before-after/online-before-after-steps.jpg`、`online-before-after-compare.jpg`、`contact-sheet-online-60s.jpg`
  - **PM 复验补充**：`extra/60s-t12.00s-steps-1080p.jpg`、`extra/60s-t35.44s-compare-1080p.jpg`、`extra/30s-t12.77s-steps-subtitle-1080p.jpg`；390 预览 `mobile-390-60s-t12.00s-steps.jpg`、`mobile-390-60s-t35.44s-compare.jpg`、`mobile-390-30s-t12.77s-steps-subtitle.jpg`；旧真实素材 `old/60s/subtitles.srt`、`old/30s/subtitles.srt`、`old/30s/30s-steps-1080p-stable.jpg`；`manifest-extra.json`（9 文件 sha256）；全量对照 `subtitle-cue-comparison.md|json`、`60s/subtitle-cue-parity.json`、`30s/subtitle-cue-parity.json`
  - `online-timeline-assertions.json|txt`
  - `deploy-job-summary.json`、`deploy-logs-excerpt.txt`
  - 采集/验证脚本：`create-60s.sh`、`create-30s.sh`、`collect-60s-existing.sh`、`collect-30s-existing.sh`、`collect-pre.sh`、`collect-post.sh`、`fetch-evidence.mjs`、`analyze-online.mjs`、`make-online-sheets.py`、`snapshot-db.mjs`、`cleanup-evidence.sh`（线上临时 `/_t57-evidence` 与 `data/t57-evidence` 已清理，cleanup job `20261223-185619-844ee7` success）
- 本地证据更新：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`（`full-suite.txt`、`e2e-final.txt`、`v01-subtitle-tests.txt`、`local-perf-run.txt`、`perf-30s.json`、`subtitle-sapi.srt`、`frames/e2e30-*`、`mobile-390/e2e30-*`、`e2e30-timelines/*`、`visual-selfcheck.md`）
- 旧证据作废：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/SUPERSEDED.md`、旧 `walkthrough-evidence.md` 顶部作废说明。

## 7. 未关闭/待确认项（透明）
- **后续复验/验收结果（2026-12-23，外部 PM 报告）**：`docs/reports/acceptance/2026-12-23-t57-visual-design-review-rereview.md`（@`cd249f0`）结论 **美工走查通过（P0=0、P1=0；V-01 关闭）、T-56/T-57 产品验收 Go（带已知差距）**；实现方未自签，本文件为输入材料。
- **原始 pipeline ASS 未保留**（见 §3.4 披露）：v3 的 `subtitles.ass` 由真实线上 SRT + 项目 shots + 仓库 `writeAssFile` 重建并逐条 parity 校验通过；若 PM 要求服务器原始 ASS 文件，需要后续小改 pipeline 持久化 ASS 并重新渲染（本轮未扩大改动）。
- **接受项（PM 走查 P2，不阻塞）**：9:16 footer 24px 在 390 预览约 8.7px（V-03）；5 步紧凑省略 footer、顶部安全区 y=430（V-05）；16:9/1:1 仍仅本地矩阵 54/54 + 预览/单测、无线上新样例（V-04）。
- **无前端改动**：未重跑隔离浏览器冒烟（历史 T-50b 25/25 保留）；部署 public verify 200、users auth 检查通过。
- **实现方自检**：未发现未关闭 P0/P1；V-02 已按建议修复；V-01 核心问题按 PM 要求逐项修复并由线上自动断言覆盖；V-01 复验通过（历史），V-01g 通用化最终由 `90de174` 签署关闭；v3 样例派生证据已被 v4 取代。
