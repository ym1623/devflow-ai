# 16 · PPT 风分镜模板 UI/视觉升级需求文档（v3 / v3.1 / v3.2 现状同步）

- **日期**：2026-12-22 初版；2026-12-28 同步 v3 合入（main `2cf38ed`）与 v3.1 打磨（`ym1623/snakehead`）；2026-12-29 同步 v3.2 PPT 边界修复（T-68，分支 `ym1623/ppt-v32`，基线 `85e9105`）
- **状态**：v3/v3.1 已合入 main 并验收；v3.2 关闭独立复核 Phase B P2-1（9:16 4/5 步极长详情单行回退）与 5 步 16:9/1:1 详情省略边界（见 §5.2 与 §7）。
- **上游来源**：负责人 2026-12-22：「ppt这些设计需要UI走查下，文字大小间距风格都要设计下，要把体验做到最佳」
- **实现入口**：`backend/src/ppt-storyboard.ts`（规划/布局）、`backend/engines/motion-engine.py`（渲染）、`tests/unit/ppt-*.test.mjs`、`tests/integration/ppt-storyboard.test.mjs`。
- **证据目录**：`docs/review/ppt-upgrade-2026-12-25/`（`before/`、`after/` 为 v2→v3 历史证据，`v31/` 为 v3.1 证据，均**保留不覆盖**；`v32/` 为 v3.2 真实渲染证据）。

## 1. 背景与范围

内置 PPT 风分镜（`ppt-steps`、`ppt-compare-cards`）v2 存在字号偏小、留白失衡、卡片下半天空白、页标题与首卡标题重复、数字指标无单位等问题。v3 将其升级为 **5 个模板**（`ppt-steps`、`ppt-compare-cards`、`ppt-metrics`、`ppt-quote`、`ppt-matrix`）、统一 `PPT_TOKENS` 与多画幅/双风格规则；v3.1 只做 P2 打磨与证据补齐，不推翻 v3 结构。

**目标**：手机竖屏可读、层级清晰、留白均衡、5 模板风格统一；长详情可读不语义截断；金句页阅读顺序正确；5 步重复标题/详情去重；补齐 5 模板 × 4 画幅 × 2 风格真实渲染证据。

**非目标**：不做原生 `.pptx` 导出；不做用户拖拽编辑；不改字幕/片头片尾/口型数字人；不新增字体文件（沿用系统可用 CJK 字体，渲染统一 `msyhbd.ttc`）；不新增常驻服务。

## 2. 设计 token（`PPT_TOKENS`，v3/v3.1 实际值）

### 2.1 色彩（business / sketch 两套）
- `business`：背景 `#14161A`（叠暖橙径向光晕 `#FF5A3C` alpha 0.06）；卡片 `#1E232B`→`#181C22` 微渐变；描边 `#FFFFFF1A`；强调 `#FF5A3C`（柔光 `#FF7A5C`）；主文字 `#F8F5EF`；正文 `#CBD5E1`；辅助 `#94A3B8`；对比卡片 A 中性 `#1A1E25` / 标题 `#E5E7EB` / 正文 `#C9D0DA`；B 卡 `#241E1D`→`#181C22`、描边 `#FF5A3C`、标题 `#FFFFFF`、正文 `#F1F5F9`。
- `sketch`：纸感背景 `#F6EFE0`；卡片 `#FFFDF4` 平涂、墨色描边 `#5C4A3A`（2px，无阴影/无渐变）；强调 `#C2410C`；主文字 `#1C1917`；正文 `#292524`；辅助 `#57534E`；中性卡 `#F1EADB`；glyph 装饰 `#E7D8BE`。
- 对比度约束：business 正文对卡片 ≥7:1；全部 token 组合 ≥4.5:1（单测 `ppt-visual-upgrade.test.mjs` 锁定）。

### 2.2 字体阶梯（基准 9:16 1080p，`scaled=round(base×scale)`）
| 用途 | token | 基准值 | 说明 |
| --- | --- | --- | --- |
| 页标题 display | `typography.display` | 66px / lh 1.18 / max 2 行 | 按短语边界均衡换行、不留 1 字孤行、数字+量词不拆 |
| 眉题 eyebrow | `typography.eyebrow` | 26px / lh 1.3 / 字距 0.04em | 强调色、Bold、单行 |
| 卡片标题 cardTitle | `typography.cardTitle` | 42px / lh 1.25（dense 1.2）/ max 2 行 | 步骤/对比/矩阵标题；带强调下划线（距字形底 5px、线高 3px） |
| 正文/详情 body | `typography.body` | 33px / lh 1.5（dense 1.35 / extreme 1.3 / compact 1.2）/ max 2 行（extreme 最多 3 行） | v3.1：2 行均衡换行；v3.2：9:16 4/5 步极长详情最多 3 行自适应字号/行高/gap/内边距，仅 >3 行才省略号 |
| 徽标 badge / compareBadge | 28px，直径 50 / 52px | — | 数字/字母徽标 |
| 标签 tag | 26px / 高 32px / lh 1.2 | — | 以前/现在、编号 pill |
| 指标 metric | 60px（模板大数值 88px + 单位 38px） | — | 模板内标签使用 body 33px |
| VS | 28px，直径 64px | — | compare 圆形徽章（含装饰环 `vs-ring`） |
| 页脚 footer | 24px / lh 1.15 | — | 单行；与页标题/署名同文案时去重 |

### 2.3 间距 / 尺寸
- 画布左右边距：`marginX = 56`，实际 `contentLeft = max(scaled(56), safeArea.margin)`（4% 安全边距）；9:16 1080p 为 56px，16:9 1080p 为 77px。
- 内容带：token `y=430–1360`（高 930）；9:16 1080p 实际 `subtitle.y=1341`，卡片/页脚不得越过字幕安全区（`validateTimeline` 强制）；footer 位于 `subtitleTop - footerH`（9:16 1080p y=1313…1341），`bodyBottom = footerY - 8`。
- 卡片内边距 `cardPaddingX=30`、`cardPaddingY=24`；卡间距 `cardGap=16`；`titleDetailGap=10`（dense 8 / extreme 6 / compact 4）；`titlePointsGap=10`、`pointGap=10`；`wrapGuard=10`、`bulletGuard=4`、`bulletInset=24`。
- 5 步紧凑：`cardGapCompact5=8`、`compact5PaddingY=16`、`compact5PaddingMin=12`、`compact5HeaderGap=14`、卡高 142–150（短详情）、页头块 140–155。
- 尺寸：卡片圆角 18；highlight 300×6；compare 卡高 clamp 240–360；`stepsMinBlockH=512`、`stepsMinCardH=176`、`stepsCardMinH=144`、`stepsCardMaxH=168`（推荐/短详情）；v3.1 `denseCardPaddingMin=12`、detail 最多 2 行、`titleMaxLines=2`、`maxPointLines=2`；v3.2 新增 `extremeCardPaddingMin=8`、`extremeDetailMinFont=22`、`extremeHardCardPaddingMin=5`、`extremeHardDetailMinFont=16`、`maxLinesExtreme=3`，以及 5 步 16:9/1:1 紧凑 token `fiveStepCompactTitleFont=40`、`fiveStepCompactDetailFont=30`、`fiveStepCompactMinDetailFont=26`、`fiveStepCompactPaddingX=15`、`fiveStepCompactBadgeGap=10`、`fiveStepCompactPaddingMin=6`（均为基准值，按画幅 `scale` 缩放）。
- 模板参数：metrics（数值 88 / 单位 38 / 标签 33 / padX 26 / padY 24 / gap 18 / bar 56×6）；quote（基准金句 84 自适应 [84,74,64,56,50,44,38,34] / 9:16 最多 3 行、其余 2 行 / 大引号 120 / radius 24 / pad 40×30 / bar 120×6 / 金句 ≤42 字）；matrix（padX 26 / padY 22 / gap 18 / bar 48×5）。

### 2.4 画幅缩放（`PPT_CANVAS_SCALES` / `pptCanvasScale`）
| 画幅 | 1080p | 720p | 1080p 字号（display/eyebrow/cardTitle/body/footer/metric） | 720p 字号 |
| --- | --- | --- | --- | --- |
| 9:16 | 1.0 | 0.667 | 66/26/42/33/24/60 | 44/17/28/22/16/40 |
| 16:9 | 0.8 | 0.533 | 53/21/34/26/19/48 | 35/14/22/18/13/32 |
| 1:1 | 0.8 | 0.533 | 53/21/34/26/19/48 | 35/14/22/18/13/32 |

- 画布尺寸：9:16 1080×1920 / 720×1280；16:9 1920×1080 / 1280×720；1:1 1080×1080 / 720×720。
- **步骤详情窄列策略（v3.1/v3.2）**：16:9 与 1:1 的详情使用卡片内全宽（`x=cardX+padX, w=cardW-2*padX`）而非跟随标题缩进。4 步沿用 v3.1 规则（16:9 24/16px、1:1 26/18px，最多 2 行）。5 步改用 v3.2 规则：详情预算最多 3 行均衡换行；16:9 保持 5 列，详情字号从 24/16px 起按需降到 1080p 21px / 720p 16px；1:1 保持 3×2 网格并启用紧凑 token（标题 32/21px 两行预算、详情 24/16px 起自适应、padX 12/8px、gap 3/2px、padY 下限 5/3px），worker 27–30 字与极长 29–35 字详情均可完整显示。
- 子字幕安全区（`safeArea`）：`subtitle.y` 9:16 1080p=1341 / 720p=893；16:9 1080p=810 / 720p=539；1:1 1080p=719 / 720p=478。所有元素 `y+h <= subtitle.y` 且不得侵入 title/PiP 安全区。

### 2.5 动效 / 安全区
- 时长 token：header 0.4s、card 0.45s、element 0.35s、connector 0.35s、detail 0.25s、footer 0.3s；组内 stagger 0.2s（紧凑 0.15s）；`detailIn=0.25s`。
- 入场上限：steps ≤7s、compare ≤5s、metrics/matrix ≤6s、quote ≤5s；最后元素 `hold >= 1.2s`。
- steps 当前卡高亮：`activeFrom` 与自身标题入场同步（`starts[i] + 3*stagger`，不早于 badge），`activeTo` 覆盖本卡 title/detail 入场并交接下一卡 `next.at`；rail 同步；卡片沿用 `activeFrom/activeTo` 线性淡出 0.2s。
- compare 入场 A→VS→B；新模板按 group 顺序错峰；basic 模式只用 `none/fade/slide-up/slide-left/slide-right`。
- 安全区：标题/PiP/3 行字幕均不得重叠；元素 `safe: true`；`validateTimeline` 校验包括 active 区间与文本溢出。

## 3. 五个模板规则

### 3.1 `ppt-steps`（流程步骤）
- 页头：eyebrow `流程步骤 · {purpose}`、页标题（去重：不等于首步标题/首步详情；优先主题/`N 步流程`）、metric `N 步`、高亮条。
- 卡片 2–5 张；9:16 全宽纵向堆叠 + 细箭头连接（对齐徽标中轴）；16:9 单行等宽横排；1:1 2 步单列、3–4 步 2×2、5 步 3 列。
- 徽标 1..N、标题（v3.1 使用均衡换行，避免 1 字孤行）、详情均衡换行（v3.1 `wrapPptDetailLines`：优先标点/短语边界均衡、断行不以标点开头、禁止 1 字尾行；常规/dense 最多 2 行，v3.2 extreme/5 步额外画幅最多 3 行，仅超出预算才回退贪心省略；详情换行额外保护「开头钩子/结尾行动/真实案例/具体人群/可执行/完播率/表现好的/每个」等短语不被拆开）。
- **长详情策略（P2-1 / V-P2-1，v3.1 dense）**：9:16 当 2 行详情无法按常规 token 排下时进入 dense 模式：标题 lh 1.2、详情 lh 1.35、gap 8、内边距下限 12px（`denseCardPaddingMin`），每张卡按自身内容高度自适应，在内容带内从上到下铺满；4 步 fixture 卡高约 176/176/131/176（9:16 1080p），5 步约 173/173/128/173/75（末卡仅标题），均不压页脚/字幕。短详情仍走原常规路径（4 步 164、5 步 145 等，旧测试契约保持）。
- **极长详情自适应（Phase B P2-1，v3.2 extreme）**：当 9:16 4/5 步 dense 2 行仍超内容带时进入 extreme 模式：先收紧详情 lh 1.3、标题 lh 1.2、gap 6、内边距下限 8px；仍放不下则 profile B 收紧到 lh 1.2、gap 4、pad 5px；每档内以 1px 步进从 33px 降到 22px（hard 档到 16px，720p 按画幅缩放），详情预算最多 3 行，每张卡按内容高度自适应并铺满内容带。独立 Phase B long4/long5（详情 28–32 字）与 33–42 字 long40/long405 fixture 在 9:16 1080p/720p 均为 2 行完整（详情 33/22px、lh 1.3、卡高约 163/109、末卡仅标题），无单行回退/省略/孤字/标点开头/溢出；旧 worker fixture 仍走 dense 路径不变（44/48 旧证据逐字节一致）。
- **5 步 16:9/1:1 额外画幅（v3.2）**：16:9 保持 5 列，5 步详情预算 3 行并自适应字号（worker fixture 24px 3 行完整，29–35 字 extreme5 21→23px 3 行完整）；1:1 保持 3×2 网格紧凑排版（标题 32px 两行预算完整承载「每周检查结果持续迭代」，详情 24px 3 行完整 / extreme5 23px 3 行完整），卡片不重叠、不压页脚/字幕；第 5 步 title=detail 仍去重隐藏详情。
- **标题=详情去重（P2-4）**：`extractSteps` 当 detail 与 title 相同且无剩余独立子句时设置 `detailHidden=true`，布局不渲染 `step-detail-N`，卡片仅保留标题（垂直居中）；有独立子句则保留为详情。其他步骤不受影响。
- 近景 fixture 验证（v3.1/v3.2）：9:16 4/5 步、16:9、1:1、720p 的 4 步 fixture 详情全部 2 行内完整显示，无省略号/孤字/重叠；5 步 9:16 紧凑同样完整；5 步 16:9/1:1 额外画幅详情完整 2–3 行（不再因 27–31 字省略），标题 2 行预算下完整（见 §7 新边界）。

### 3.2 `ppt-compare-cards`（要点卡片/对比）
- 页标题去重/去前缀（`X vs Y`，A/B 卡标题分别去 `以前/现在` 前缀），metric `2 组`；A 卡中性 + 标签「以前」，B 卡强调（暖橙描边/柔光）+ 标签「现在」，中间 VS 圆环（path-draw）。
- 9:16 上下堆叠；16:9 / 1:1 左右并排、顶部对齐、高度按内容自适应（`clamp(内容+上下内边距, 240, 360)`，两卡可不等高）；要点最多 2 行/条（超长省略）、圆点仅首行；卡片内容占比 ≥70%；底部留白 ≤30%。
- 16:9 / 1:1 卡片标题与要点宽度自适应；要点在 16:9 / 1:1 仍保持各自 A/B 字号 floor。

### 3.3 `ppt-metrics`（关键数据）
- 2–4 个指标（提取数值/单位/标签）；9:16 2×2，其余画幅单行自适应；大数值 88px + 单位 38px 分字号，标签 body、01–04 pill、accent bar；首个 `%` 指标为 hot 强调；count-up 入场 + 错峰；卡片高度自适应（9:16 最高 330，其余 340）。
- v3.1：标签改为均衡 2 行换行（避免窄列孤字）。

### 3.4 `ppt-quote`（金句观点）
- 页头：eyebrow `金句观点 · {purpose}`、页标题「核心观点」、metric `1 句`、高亮条。
- 卡内元素：大引号 glyph（120px 基准）→ 金句（base 84，自适应降字号至适配，9:16 ≤3 行 / 其余 ≤2 行，不省略）→ 强调线 → **辅助句（support，muted）→ 署名/出处（attribution，`—— {project.title} · {purpose}`）**（v3.1 阅读顺序：金句 → 辅助句 → 署名/出处）。
- **去重（P2-2）**：页脚文本为 `{project.title} · {purpose}`；当页脚与署名来源（或页标题）同文案时不再渲染 footer（报价模板 fixture 仅保留卡内署名）。单测断言 quote-text/support/attribution 的 y 顺序、footer 缺失、全页无重复文本。
- 背景装饰点、卡片居中、content 自适应；3 行内金句/大引号/强调线视觉不变。

### 3.5 `ppt-matrix`（四象限矩阵）
- 4 条「标题=说明」抽取（≤10 字标题 / ≤26 字说明）；9:16 2×2，其余画幅单行 4 列；卡片带编号 pill、标题（v3.1 使用均衡换行，禁止 1 字孤行）、说明（v3.1 均衡 2 行）、accent bar；首卡 hot。

### 3.6 通用页脚去重
- 所有模板统一 `footerTextFor = "{project.title} · {purpose}"`；`pushFooterIfDistinct` 在页脚与页标题或署名重复时跳过；quote 额外与 attribution source 比较。

## 4. 验收标准（AC，v3.2 更新）
| AC | 可执行验收标准（v3.2） |
| --- | --- |
| AC1 字体可读性 | 9:16 1080p：页标题 ≥64、卡片/步骤标题 ≥40、正文/详情 ≥32；eyebrow 26–28、footer ≥24、徽标 26–30、metric ≥56 带单位；16:9/1:1 1080p 正文 ≥24（5 步极长自适应下限 23/21）、卡片标题 ≥32（1:1 5 步紧凑 32）、页标题 ≥48、eyebrow ≥20、footer ≥18；720p 正文 ≥16、卡片标题 ≥20、页标题 ≥32、eyebrow/footer ≥13。4 步：16:9 详情 1080p 24 / 720p 16，1:1 详情 1080p 26 / 720p 18；5 步：16:9 与 1:1 详情 1080p 24→下限 21、720p 16，标题 16:9 34 / 1:1 32（1080p）。 |
| AC2 布局/留白 | 9:16 内容带 y=430–1360，字幕安全线 1341；steps 4–5 步整块 651–930（短详情 4 步典型 820–880；dense 4 步约 875、5 步约 910；extreme long4/long5 与 long40/long405 4/5 步约 598–1305/584–1339 内，卡高约 163/109，均在内容带内）；5 步短详情卡 142–150 / 内边距 16–20 / gap 8–12 / 页头 140–155；dense 模式内边距 ≥12、extreme 内边距下限 8（hard 5），不压页脚/字幕、卡片不重叠；5 步 16:9 卡高 239（1080p）/158（720p），1:1 卡高 149（1080p）/99（720p），不压页脚。长详情 4/5 步与 5 步 16:9/1:1 fixture 详情完整（无省略号）且 3 行内。 |
| AC3 层级/去重 | steps 页标题 ≠ 首步标题/详情；compare 页标题 ≠ A 卡标题且去前缀；metric 带单位；5 步 title=detail 时详情元素隐藏或改用剩余独立信息；quote 页脚不与署名重复；全页无重复文本。 |
| AC4 风格/对比 | business 深色渐变+暖橙阴影 / sketch 纸感平涂+墨描边，几何/字号相同、色板/动效/转场不同；正反例对比度达标；matrix 编号、metrics 数值、quote 引号/强调线视觉统一。 |
| AC5 动效/时序 | 卡片/要点错峰 0.15–0.4s、最后元素 hold ≥1.2s、steps activeFrom 跟随自身标题、交接 ≤0.65s、连接线/VS 绘制、转场不双曝；steps ≤7s、compare ≤5s、metrics/matrix ≤6s、quote ≤5s；`validateTimeline.ok=true`。 |
| AC6 兼容/响应式 | 9:16/16:9/1:1 × 720p/1080p 全部 validateTimeline 通过；长文本/2–5 步/2–4 要点/中英数字不溢出；安全区不遮挡；旧项目重生成/开关关闭回退手绘正常；5 模板 × 4 画幅 × 2 风格均有 v31 与 v32 真实渲染图（v32 另含 9:16 极长详情的 1080p/720p 双风格与 5 步 16:9/1:1 极长详情 1080p 双风格）。 |
| AC7 测试/证据 | `scripts/check.mjs` + 全部 PPT unit/integration 通过；`v31/` 48 PNG + 48 timeline + 10 联系表 + `render-summary.json`；`v32/` 68 PNG + 68 timeline + 14 联系表 + `render-summary.json` + `v31-compare.json`（48 core 中 44 项与 v31 逐字节一致，4 项 5 步 16:9/1:1 按预期变化；20 boundary：long4/long5/long40/long405 9:16 1080p/720p 双风格 + extreme5 16:9/1:1 1080p 双风格）；`ppt-v31-polish.test.mjs` 与 `ppt-v32-boundaries.test.mjs` 覆盖 2/3 行详情、极长详情不单行、5 步宽画幅完整、5 步去重、quote 顺序去重、布局与安全区。 |
| AC8 性能 | 30s 成片 ≤90s、60s ≤180s（本轮未复测成片，沿用已有验收记录）；不新增常驻服务/重型依赖；v3.1 仅增加规划与文本换行计算，渲染元素数不变（steps 5 步去重后更少）。 |

## 5. 修复对照（v3.1 / v3.2）

### 5.1 v3.1（2026-12-28）
- **P2-1 / V-P2-1 详情单行截断**：`wrapPptDetailLines` + steps 9:16 dense 模式 + 16:9/1:1 全宽详情与窄列字号；fixture 9:16 4/5、16:9、1:1、720p 全部完整 2 行内。
- **P2-2 / V-P2-2 quote 顺序与重复**：卡内顺序改为金句→辅助句→署名；footer 与署名重复时省略；无重复文本。
- **P2-4 / V-P2-4 5 步标题=详情**：`detailHidden` 标记 + 不渲染重复详情，其余步骤保持。
- **P2-2/P2-3 / V-P2-3 证据缺口**：新增 `render-v31-fixtures.mjs` 与 `v31/`（5 模板 × 4 画幅 × 2 风格 + 5 步 9:16，共 48 张）。
- 目检中发现并修复：matrix 1:1 标题 1 字孤行（改用 `wrapPptTitleLines` 均衡）；5 步 16:9 标题单行截断/孤字（标题预算 2 行 + 步骤标题统一均衡换行）；metrics 标签 / matrix 说明改用均衡换行。

### 5.2 v3.2（2026-12-29，T-68）
- **Phase B P2-1 极长详情单行回退**：`wrapPptDetailLines` 上限扩至 3 行（`maxLinesExtreme=3`，旧 `maxLines=2` 不变）+ 9:16 4/5 步 extreme 自适应路径（lh 1.3→1.2、gap 6→4、pad 8→5、字号 33→22→16 逐级、最多 3 行、仅 >3 行省略）+ 详情短语保护词；long4/long5（28–32 字）与 long40/long405（33–42 字）9:16 1080p/720p 全部 2 行完整，无单行 + `…`。
- **5 步 16:9/1:1 详情省略**：16:9 保持 5 列、详情 3 行预算 + 自适应字号；1:1 保持 3×2 网格 + 紧凑 token（标题 32px 两行预算、详情 24px→21px、padX 12、gap 3、padY 5）；worker fixture 与 extreme5 详情完整 3 行、第 5 步标题完整不省略。
- **证据**：`render-v32-fixtures.mjs` + `v32/`（48 core + 20 boundary = 68 真实渲染，PNG/timeline/14 联系表/render-summary/v31-compare）；44/48 core PNG+timeline 与 v31 逐字节一致，4 项 5 步 16:9/1:1 按预期变化；逐详情 `lines/text/w/overflow/orphan/badLineStart/complete` 与安全区/重叠/页脚/去重断言全过。
- **测试**：新增 `tests/unit/ppt-v32-boundaries.test.mjs` 5 项；PPT 相关 unit 53 tests / 52 pass / 1 skipped（既有引擎 skip）。

## 6. 证据与测试索引
- 真实渲染（v3.2）：`docs/review/ppt-upgrade-2026-12-25/v32/`（68 PNG、68 timelines、14 联系表、`render-summary.json`、`v31-compare.json`）；复跑 `node docs/review/ppt-upgrade-2026-12-25/render-v32-fixtures.mjs`（实测：68/68，wall 53834ms，单张 preview 497–1056ms，平均 612ms；需 Python+Pillow，自动探测 `DEVFLOW_REVIEW_PYTHON`/本 worktree `.tools`/共享 `.tools`/PATH）。
- 真实渲染（v3.1）：`docs/review/ppt-upgrade-2026-12-25/v31/`（48 PNG、48 timelines、10 联系表、`render-summary.json`）；复跑 `render-v31-fixtures.mjs`（48/48，wall ≈30–33s）。
- 旧证据：`before/`（v2，9 PNG）、`after/`（v3，11 PNG）与 `v31/` 保持原样；`README.md` §6 记录 v3.1、§7 记录 v3.2 变更与目检结论。
- 测试：`tests/unit/ppt-v32-boundaries.test.mjs`（v3.2 新增）、`ppt-v31-polish.test.mjs`（v3.1 新增）；`ppt-review-fixes`、`ppt-storyboard`、`ppt-visual-upgrade`、`t60-ppt-title-wrap`、`t60-p1-fixes`、`underline`、`t57-active-handoff`、`integration/ppt-storyboard`。

## 7. 已知边界与风险
1. 未部署（`devflow.codit.top` 仍 530；代码推送 GitHub origin/main）；无线上真实 30s/60s 成片抽帧与 E2E 复测（本地 30s/60s E2E 已通过，见 `docs/reports/acceptance/2026-12-28-devflow-v31-lipsync-v2-product-acceptance.md`）。
2. 无 LibreOffice / Office / Pandoc，未验证原生 PPTX 导出/Office 排版。
3. 5 步 16:9/1:1 额外画幅（v3.2）最多 3 行详情：1080p 在字号下限（16:9 与 1:1 均 21px）下约 >40 字、720p（下限 16px）约 >34 字时在第 3 行末尾省略；`extractSteps` 单步详情上限 48 字，故 1080p 42–48 字仍可能省略。1:1 与 16:9 5 步标题保持 2 行预算（1:1 32px / 16:9 34px），超过约 13–14 字的长标题仍会省略；16:9 保持 5 列、1:1 保持 3×2 网格，未改 5 列布局。
4. 16:9 5 步 fixture 第 2 步原始标题超过抽取上限 26 字（`用 AI storyboard…`），详情仍完整承载原文；属既有抽取上限。
5. sketch 业务对比度由 token 单测保证；真实渲染目检见 README §6（v3.1）与 §7（v3.2）。
6. 渲染/渲染类测试仍需 `.tools`（python/Pillow/ffmpeg）：既可本地 junction，也可只读引用主仓库 `D:\workspace\git\ai\orca\devflow-ai\.tools`；`render-v32-fixtures.mjs` 自动探测本地/共享 `.tools` 与 `DEVFLOW_REVIEW_PYTHON`，`.tools` 不入 git。
7. **9:16 4/5 步极长详情边界（v3.2）**：extreme 路径最多 3 行、字号下限 22px（hard 档 16px，720p 按画幅缩放），仅当文本在字号下限仍超过 3 行时才在第 3 行末尾省略；在 `extractSteps` 现有 48 字/条上限内，4/5 步详情均可 2 行内完整（long4/long5 28–32 字与 long40/long405 33–42 字实测 1080p/720p 全部 2 行完整、无单行回退）；若绕过抽取上限传入 >3 行文本则按 3 行规则省略。未改 `extractSteps` 字数上限与内容生成端；独立 Phase B 旧压力证据 `docs/review/independent-browser-2026-12-28/phase-b/ppt-after/long-detail-edge/` 保留为历史对照，v3.2 已用同 fixture 重渲染关闭。
