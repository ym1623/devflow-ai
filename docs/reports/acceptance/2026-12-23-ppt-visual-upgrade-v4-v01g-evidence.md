# T-57 V-01g 通用字幕断词修复 · v4 线上证据包（最终有效，已由 PM 90de174 签署通过）

- **日期**：2026-12-23
- **性质/最终状态**：实现方整理的自检/复验输入材料，**实现方未自签（历史说明保留）**；PM 最终复验签署报告 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174`：**V-01g 关闭（P1 清零）；独立美工走查通过（P0=0/P1=0）；T-56/T-57 产品验收 Go（带已知差距）**。**V-01 样例 + V-01g 通用化均关闭；v4 为最终有效证据（v3 派生样例证据 SUPERSEDED，V-01 复验历史保留；v2/旧 61.6s 作废）**。
> **最终签署（2026-12-23）**：`docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174` 已签署：**V-01g 关闭（P1 清零）；独立美工走查通过（P0=0/P1=0）；T-56/T-57 产品验收 Go（带已知差距）**；v4 为最终有效证据（v3 样例派生证据 SUPERSEDED；v2/旧 61.6s 作废）。

- **背景**：V-01 修复通过 v3 复验后，技术复评发现通用字幕 tokenizer 仍有非样例残留：ASCII 数字被 `SUBTITLE_ASCII_TOKEN` 先吞导致 `10分钟`→`10`/`分钟`、`12345秒` 拆字；`第九步/第十步/第3步` 不通用；`10-15秒`、`3到5分钟`、`86%宽度`、`10:30`、货币不整体；`splitOversizedTokens` 按字硬拆语义 token；前导标点被静默丢弃；行内换行未优先 clause 边界（`明天/没方向`、`记录/用户反馈` 跨行）；极短镜头 <0.8s 规则隐式。

## 1. 代码、测试与 CI（代码/测试单独提交）
- **代码提交**：`052417221df2454bcb9fbab2ecb8b62d9450dfdc`（`fix(subtitles): V-01g general numeric tokens, clause-first wrapping and punctuation preservation`）
  - `backend/src/utils.ts`：
    - **通用数字/单位/范围/时间/货币/第X步 token**（不依赖第一步..第八步样例词表）：`NUM`（ASCII 小数/千分位/多位数 + 中文数字）+ 单位（`秒/秒钟/分钟/小时/天/周/个月/月/年/次/条/个/步/章/节/期/点/倍/元/块/万/千/百/%/％/℃/度/岁/位/件/套`）+ 范围连接（`- – — ~ ～ 到 至`，两端可带单位）整体；`第[零〇一二两三四五六七八九十百千万亿0-9]+(步|个|章|节|条|期|周|天|次|点)` 通用；`10:30(:45)` 时间戳、`¥/￥/$/€/£` 货币、`86%宽度` 百分比+保护名词合并；英文/`1080p` 等 ASCII 词整体。
    - **禁止按字硬拆语义 token**：`splitOversizedTokens` 不再 char-split；单 token 超行宽时保持整 token 单独一行（溢出保护）并 `console.warn('[subtitle] oversized token kept intact ...')` 告警；token 序列重建不丢字符（仅空白规范化）。
    - **前导标点保留**：无前字时不再丢弃 `，` / `……` 等，挂到下一 token 并仅允许输入首 token 以标点开头；内部行首标点仍禁用。
    - **行内换行优先 clause 边界**：`planSubtitleLines` 非标点断行惩罚 `0.12 → 25`；在 ≤3 行/像素宽/无孤行/宽均衡约束下优先标点/clause 边界，长 clause 无标点时才按词边界；`明天/没方向`、`记录/用户反馈` 不再跨行。
    - **极短镜头规则显式化**：`allocateSubtitleCueTimings` 注释+代码明确：`total ≥ minDuration×cueCount` 时严格每 cue ≥0.8s；`total < minDuration×cueCount` 时下限放宽为实际镜头时长均分（单 cue 保留真实时长），顺序/不重叠/总和严格等于镜头时长；不再隐式回退。
  - 测试：`tests/unit/t57-v01g-subtitle-general.test.mjs` 新增 5 组**非样例通用**字面断言（不共用实现词表）：数字/单位/范围/第X步/货币/时间戳、前导标点保留、clause 边界避免 `记录/用户反馈` 与 `明天/没方向`、超宽 token 整体保留+告警、极短镜头时序规则；并调整旧孤儿测试为多 token 文本、`assertRealNarration` 宽均衡容忍度 `6.5 units`（clause 优先的可解释容差，保留 60s/30s/原 V-01 全量断言与保护词断言）。
- **CI**：main run **`51324210309` success** — <https://github.com/ym1623/devflow-ai/actions/runs/51324210309>（`headSha=0524172`）。其后仅 `docs/**` 证据/文档提交不触发 CI。
- **本地验证真实结果**（`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/local-tests/`）：
  - `node scripts/check.mjs` → **94 modules parse**
  - 定向 V-01/V-01g/active：`subtitle-wrap-fix` + `t57-v01-subtitle-regressions` + `t57-active-handoff` + `t57-v01g-subtitle-general` → **16/16 pass**
  - 全量 unit+integration：**318 tests / 317 pass / 1 POSIX skip / 0 fail / 114.8s**（`full-suite.txt`）
  - E2E：**3/3 pass / 118.1s**（`e2e.txt`）
  - 确定性：新增 `wrapSubtitleCues` 重复调用 + `LC_ALL/LANG` 变化（`zh_CN.UTF-8/en_US.UTF-8/C`）结果一致断言；固定 `Intl.Segmenter('zh')`/`EN`，无 locale 抖动。

### 1.1 V-01g 通用用例结果（字面断言）
| 类别 | 字面用例/断言 | 结果 |
| --- | --- | --- |
| 数字+单位/年份/条数 | `2024年`、`三条`、`10分钟` 各完整在单行；`10分钟讲清楚` 同 line；无 `10`/`分钟` 跨行 | ✅ |
| 第X步通用（移除样例词表依赖） | `第九步`、`第十步`、`第3步` 各完整在单行；无 `第`/`十步`/`3步` 分离 | ✅ |
| 范围两端带单位 | `10-15秒`、`3到5分钟`、`三到五分钟`、`10至15秒`、`3～5天` 完整 | ✅ |
| 多位数/百分比 | `12345秒` 完整；`86%宽度` 完整单行（`86`/`%`/`宽度` 不拆） | ✅ |
| 时间戳/货币 | `10:30`、`¥1,234.56`、`$99`、`100元`、`36.5℃`、`50%`、`1.5倍`、`第12期`、`第3点` 完整 | ✅ |
| 前导标点 | `，你好世界。`、`……对，就这样。`、`，“引言”测试。` join 完全等于输入，标点保留在首行（不静默丢弃） | ✅ |
| clause 优先/避跨行 | `今天没选题，明天没方向，/ 后天还是重复。`（`明天没方向` 同行）；`第二步，做小样，/ 验证核心假设，/ 记录用户反馈并复盘结论。`（`记录用户反馈` 同行、`验证核心假设` 同行） | ✅ |
| 超宽语义 token | `supercalifragilisticexpialidocious`、`123456789012345678901234567890秒` 完整单 token 保留不拆字，并触发 oversized warning | ✅ |
| 极短镜头规则 | total=1.0s/2 cues → 0.5s+0.5s；单 cue 0.3s → 0.3s；total=1.65s/2 cues=0.85s+0.80s（严格≥0.8s），顺序不重叠、总和=实际镜头 | ✅ |
| SAPI/真实旁白保留 | 原 60s/30s/旧 narration 回归仍全过；SAPI 长 compare 3 行、保护词 `标题要写两次`/`等半天`/`盯时间` 不拆、cue≥1.896s | ✅ |

## 2. 重新部署（deploy-d1.sh）
- **部署 job**：**`20261223-194646-4ac846` success**（created `2026-12-23T19:46:46+08:00` → finished `2026-12-23T20:00:31+08:00`；`scripts/ops/deploy-d1.sh`）
- **部署代码/commit**：`052417221df2454bcb9fbab2ecb8b62d9450dfdc`；容器 `sha256:66f6f59df19808a2b78163a44d17b474ea7596ac4802226af69be51166927662`，created `2026-12-23T11:47:25Z`，`docker health=healthy`
- **认证/健康**：hybrid 8/8 → users 10/10；users 模式；license 26 files OK；monitor `ok=true, failedJobs=0, tts.edge=true, degraded=false, free 41.5GB/26.8%`；依赖 `9.4.0 1.26.4 0.55.0 1.19.2 4.10.0 0.10.2.post1`；6 个权重 sha OK；本地 health 200（2221B）；公共 <https://devflow-ai.codit.top/> 200/6927B；`post/health-post.json` ok、migrations=5（ffmpeg/fonts/illustration/animation/lipSync/motionEngine/storyboard 均 ready）
- **offsite 分片 + 真实 restore drill**：备份 `devflow-backup-20261223-114739`；归档 **190,078,496B** 分 3 片（`94,371,840 + 94,371,840 + 1,334,816B`）；远端 `ym1623/devflow-backups` commit `1ae1e10ddc5b74375bf9f11adc7b66178a1e181e`、kept 7；**restore `ok=true, integrity=ok`**，migrations 5，counts projects=41/jobs=42/publishPlans=4/users=1/mediaFiles=1125/uploadsFiles=0；`deploy-job-summary.json` / `deploy-logs-excerpt.txt`
- **D1 线上 30s 冒烟**：`prj_72f13dfa11` / `job_61546cf91d` done，**elapsed 355.4s**（配音11.3·插图6.3·数字人187.4·分镜90.6·字幕0.2·合成58.6），成片 23.68s/1,643,594B，`defaultsMatchDesign=true`，`failures=[]`
- **既有项目未动**：pre 42 项目（含本次 D1 smoke `prj_72f13dfa11`）→ post 44，**pre 42 全部 byte-identical、changedCount=0、removed=[]**；仅新增 v4 60s `prj_56059c37e5`、30s `prj_1368aa1e96`（`post/snapshot-comparison.json`）

## 3. v4 线上真实 60s / 30s 样例（V-01g 修复后重新渲染）
### 3.1 60s
- 项目 **`prj_56059c37e5`**（`别再用灵感做内容（V-01g修复版）`，9 镜：2 手绘 + 5 步 `ppt-steps` + `ppt-compare-cards` + 5 手绘，上传正脸照片 `av_up_fa800694` + `vo_xiaoxiao` + Edge TTS + Wav2Lip + PPT 分镜/动效 + FFmpeg）
- job **`job_a2c41522bb` done**：`配音 29.4s · 插图 20.2s · 人物动画 0.0s · 口型同步 447.1s · 分镜动画 147.6s · 合成 139.0s · 总耗时 783.5s`，wall 784.1s
- 成片 **60.92s（58–62s） / 7,702,636B / 1080×1920 H264 25fps + AAC**，sha256 `bdb652f3…`；HTTP 本地 200 且字节一致；**AC8 分镜 147.6s ≤180s**
- 几何/模板：steps 5 卡 145×5、pad16、gap8、header154、block911、ratio 1.00×5、maxEntrance 6.95≤7、minHold 11.1≥1.2；compare 卡 240/240、pad33、ratio 0.99/0.99、bottomGap 241、2+2 要点无省略号；`stepsDetailsComplete=true`、`compareComplete=true`（V-02 保持）
- 字幕：**11 cue**，`maxLines=3, minChars=6, minCueDuration=2.9s, noLineStartPunct=true, nonFinalEndsPunct=true, widthOk=true, balancedOk=true, sequentialOk=true, protectedSplitFailures=[], v01gClauseChecks={明天没方向:true, 记录用户反馈:true}`；compare 真实帧 3 行/边距 **281/282px**/footer 间距 **58px**（top1399, footerBottom1341）；ASS/SRT **11/11 逐条一致**，最后字幕 57.200s ≤ outroStart 57.72s
### 3.2 30s
- 项目 **`prj_1368aa1e96`**（`T57 线上 30 秒证据样例 v4 20261223120248`，4 镜：手绘 hook + 3 步 `ppt-steps` + `ppt-compare-cards` 2+2 + 手绘 end；`av_linlan` + `vo_xiaoxiao` + Edge TTS + 2D 口型动画 + PPT 分镜/动效 + FFmpeg）
- job **`job_a22d01a903` done**：`配音 14.4s · 插图 7.7s · 人物动画 0.0s · 数字人 231.7s · 分镜动画 66.4s · 合成 78.4s · 总耗时 398.7s`
- 成片 **30.08s（28–32s） / 2,516,929B / 1080×1920 H264 25fps + AAC**；**AC8 分镜 66.4s ≤90s**
- 几何/active：3 步 176×3/pad31/gap16/header168/block728/ratio 0.99×3；compare 240/240、pad33/33、ratio 0.99/0.99、bottomGap 241、2+2 要点；active 交接 `[0.4,2.685][2.685,5.115][5.115,7.8]` 覆盖自身入场 `[1.45,3.735,6.165]`，maxEntrance 6.165≤7、minHold 1.785≥1.2；V-02 详情/要点全完整
- 字幕：**4 cue**，`maxLines=3, minChars=10, minCueDuration=3.2s`，语义断言全过、`protectedSplitFailures=[]`；真实帧 3 行（top1399/bottom1550），steps 帧边距 **302/327px**、compare 帧 **282/305px**，footer 间距 **58px**（Pillow/numpy 量测见 `30s/subtitle-measurement/pixel-measure-*.json`）；ASS/SRT **4/4 逐条一致**，最后字幕 26.900s（outroStart 26.88s，track 30.10 vs ffprobe 30.08 的 0.02s 差在容差内）

### 3.3 v4 与 v3 SRT/ASS 差异（必须重渲的依据）
全量逐条对照：`subtitle-cue-comparison-v3-v4.md|json`、`60s|30s/subtitle-cue-parity.json`。**所有 cue 文本与时间与 v3 完全相同**，仅行内断行按 clause 边界变化（这是 V-01g 第 2 条要求的直接结果，因此按任务重渲了 60s/30s）：
- 60s cue2：`今天没选题，明天 / 没方向，后天还是重复。` → `今天没选题，明天没方向， / 后天还是重复。`（消除 `明天/没方向` 跨行）
- 60s cue4：`第二步，做小样， / 验证核心假设，记录 / 用户反馈并复盘结论。` → `第二步，做小样， / 验证核心假设， / 记录用户反馈并复盘结论。`（消除 `记录/用户反馈` 跨行，3 行均落标点）
- 60s cue7：`现在内容产线，一次 / 拆多镜，自动生成分镜。` → `现在内容产线，一次拆多镜， / 自动生成分镜。`
- 60s cue9：`正脸光线，收音 / 清楚，结尾给指令。` → `正脸光线，收音清楚， / 结尾给指令。`
- 30s cue1：`别再靠灵感做内容了，今天 / 分享稳定产出的内容系统。` → `别再靠灵感做内容了， / 今天分享稳定产出的内容系统。`
- 其余 cue 行断点不变；SRT/ASS 文本+时序 parity 60s 11/11、30s 4/4 全过；cue 文本 100% 保留无丢字。
- **旧证据状态**：v3 `60s/30s/extra/old/before-after/contact-sheet/timeline` 等样例派生证据被本 v4 取代，已在 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/SUPERSEDED.md` 标记；v3 的 V-01 修复部署与 PM 独立复验（`2026-12-23-rereview.md`）作为历史保留。
- **v4 抽帧**：60s 11 张 1080p + 11 张 390 + 时间线 9 条；额外原复验语义时刻 `extra/60s-t12.00s-steps-1080p.jpg`、`extra/60s-t35.44s-compare-1080p.jpg` 及 390、`extra/30s-t12.77s-steps-subtitle-1080p.jpg` 及 390；before-after 2 张、contact-sheet 60s 和 390；分析器 `analyze-online.mjs` **EXIT 0**（`online-timeline-assertions.json|txt` 全部 ok）。

## 4. Manifest 补齐（v3 未覆盖 + v4 全部）
- `manifest-v3-v4-full.json`：**158 文件** = **v4 117 文件** + **v3 未在原 `v3/manifest.json` 中覆盖的 41 个附带文件**（原 24 个未覆盖脚本/摘要/额外帧/说明 + 后续追加的 cue 对照/parity/旧 SRT/提取脚本等 17 个；原 v3 manifest 覆盖 70 个），逐项 `bytes + sha256`；`manifest-v4-full.json` = v4 117 文件独立清单；均由 `build-manifest.mjs` 生成；在线抓取清单 `manifest.json`（78 文件）保留。
- 证据采集/清理：pre `20261223-200107-69baf8` success（14 files）、create 60s queue-only `20261223-200153-c4cf64` success、create 30s `20261223-200240-664e75` success、collect 60s `20261223-200333-ee1118` success、collect 30s `20261223-201636-71f821` success、extra extract `20261223-202314-fa5646` success、post publish `20261223-202346-5e693b` success（79 files）、清理 `20261223-203137-c58490` success（线上 `_t57-evidence-v4` 与 host 临时目录已清除）。

## 5. 证据路径与最终状态
- 证据目录：`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/`（`60s/`、`30s/`、`extra/`、`old/`、`pre/`、`post/`、`before-after/`、`local-tests/`、`deploy-job-summary.json`、`deploy-logs-excerpt.txt`、`subtitle-cue-comparison-v3-v4.md|json`、`manifest-v3-v4-full.json`、`manifest-v4-full.json`）；旧 v3 样例标记 `v3/SUPERSEDED.md`。
- **最终状态**：V-01g 已于 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174` 由 PM 最终复验**签署关闭（P1 清零）**；独立美工走查通过（P0=0/P1=0）；T-56/T-57 产品验收 Go（带已知差距）；事项 23 由协调方关闭；实现方未自签历史保留；V-01 样例与 V-01g 均关闭。
- **已接受/不阻塞项维持**：原始 ASS 未持久化（v4 仍由真实 SRT + 项目 shots + 仓库 `writeAssFile` 重建，逐条 parity 校验通过，`rawWorkFilePresent=false` 已披露，后续小改 pipeline 留档）；V-03 9:16 footer 24px 在 390 约 8.7px、V-04 16:9/1:1 仅本地矩阵、V-05 顶部 430/5 步省略 footer、Wav2Lip 非商用/清晰度、T-54 `?v` 维持此前接受；`SUBTITLE_PROTECTED_WORDS` 仍保留高频通用双字词（数字/第X步/范围已改为通用规则，不依赖样例词表）。
