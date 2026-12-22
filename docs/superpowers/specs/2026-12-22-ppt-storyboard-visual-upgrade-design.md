# 2026-12-22 PPT 风分镜模板视觉升级（T-56）设计规格

- **状态**：设计基线（负责人长期授权，按 PRD `docs/16-ppt-storyboard-visual-upgrade.md` @ `dcce556` 落地；作为 TDD 实施、本地自检与 T-57 独立美工走查依据）
- **日期**：2026-12-22
- **关联**：PRD `docs/16-ppt-storyboard-visual-upgrade.md`；实施计划 `docs/superpowers/plans/2026-12-22-ppt-storyboard-visual-upgrade-plan.md`；前置 `docs/15-dynamic-avatar-animated-storyboard.md`
- **范围**：只覆盖 `ppt-steps`、`ppt-compare-cards` 的视觉系统、布局、动效与渲染支持；不动字幕模板/片头片尾/工作室头像；不新增模板类型、字体文件、常驻服务或 npm/Python 重型依赖；不做线上部署与真实项目抽帧（T-57）。

## 1. 目标、约束与关键决策

### 1.1 目标
把 `ppt-steps` / `ppt-compare-cards` 重做为手机竖屏可读、层级清晰、留白均衡、有现代商业 PPT 质感的自动分镜；所有颜色/字号/间距/圆角/动效写进唯一 token 表 `PPT_TOKENS`，禁止布局函数内散落魔法数；继续沿用现有 `MotionTimeline` v1 契约、安全区、Python/Pillow 引擎与缓存机制。

### 1.2 硬约束
- 安全区不变：`motion-spec.ts` 的 `safeArea()` / `title` / `pip` / `subtitle` 几何不改；任何非背景元素必须通过 `validateTimeline`（4% 画布边距 + 标题/PiP/3 行字幕带）。
- 不新增字体/依赖/服务；沿用 `Noto Sans CJK SC`（容器）与现有字体回退链。
- T-50 已验收行为保持：`pptStoryboard` / `motion` 开关、项目级覆盖优先级、`custom`/`savedOverride` 保护、静态手绘回退、`motion=off` 不 spawn、缓存原子写入、`validateTimeline` 校验、时间轴导出。
- 不新增模板类型；`pptx` 导出/拖拽编辑不在范围。
- 性能：30s 成片分镜动画 ≤90s、60s ≤180s（绝对阈值）；若超阈值必须优化或书面豁免，不得静默放宽。

### 1.3 口径与已澄清决策
1. **AC1 字号基线**：PRD §3.2 的字号表以 **9:16 1080×1920** 为基准。9:16 720p 按 `2/3` 等比缩放；16:9 与 1:1 因安全区可用高度显著变小，使用独立画布比例表（见 §2.5），保持同一视觉层级与可读性，不套用 9:16 的绝对像素值（否则 16:9 的 415px 有效高度无法同时容纳 64px 标题 + 240px 对比卡 + 页脚，且会侵入安全区）。测试对 9:16 1080p 断言 AC1 绝对阈值；对 9:16 720p 断言按 token 等比缩放后的值；对 16:9/1:1 断言同比例阶梯、不溢出与 `validateTimeline`。
2. **AC2 内容带 vs 字幕安全区**：PRD §3.3 内容带定义为 `y=430–1360`（930px，1080p 9:16）。但现网安全区 `area.subtitle.y = 1341`（`1920 - 360 - ceil(58*1.25)*3`）不可改。因此 token 保留 `contentBand = { y: 430, bottom: 1360, height: 930 }` 作为几何口径与高度分母；实际元素底部被 `min(contentBand.bottom, area.subtitle.y)` 钳制。页脚 `y=1313, h=28`（底边 1341）不侵入字幕区；页脚与元素块底部留白按内容带高度 930 计算（≤30%）。
3. **5 步紧凑内边距**：按 AC1 最小字号（卡标题 42 / 详情 33）与纵向内边距 24×2、卡间距 ≥16，5 张堆叠卡片最小几何高度 = 5×(53+10+50+48)+4×16 = 869px，叠加页头（140px+28px）会超过 930px。PRD §4.1 自己给出「4–5 步典型 ~820–880px」；因此 **5 步保持全宽纵向堆叠，仅对 5 步将纵向内边距收缩为 `clamp((可用卡高-内容高)/2, 4, 24)`、卡间距降为 12px**（写入 token 的 `compact5` 规则），4 步仍用纵向 24px / 间距 16px。5 步块高计算结果约 871px（1080p 9:16），仍满足 AC1 字号、AC2 651–930px 与内容占比 ≥75%。
4. **标题/字号阶梯**：PRD AC3 要求「标题:卡片标题:正文:eyebrow ≥1.25× 阶差」。在 PRD 允许区间内取：display **66**、cardTitle **42**、body **33**、eyebrow **26**；相邻比值 66/42=1.57、42/33=1.27、33/26=1.27，全部 ≥1.25，且均在 PRD §3.2 区间内（display 64–68、cardTitle 40–42、body 32–34、eyebrow 26–28）。compare 要点同为 33px。
5. **模板版本**：`PPT_STORYBOARD_VERSION = 2`，写入 `timeline.meta.templateVersion`；`motionTimelineKey` 对 canonical timeline 做哈希，因此旧缓存 key 自动失效；`storyboardEngineHash` 也因 `motion-engine.py` 内容变化而变化。旧项目重渲/重新生成时 `planIllustrations → withPptStoryboards` 重新规划新模板，不读取旧 `media.illustrations[].timeline` 作为 PPT 计划。

## 2. 设计 token（`PPT_TOKENS`，`backend/src/ppt-storyboard.ts` 导出）

所有数值写死在 `PPT_TOKENS`；布局/渲染只读取 token。命名与代码一致。

### 2.1 色彩（business / sketch）
| token | business | sketch | 说明/对比度 |
| --- | --- | --- | --- |
| `background` | `#14161A` | `#F6EFE0` | 9:16 1080p 背景；business 可叠 `glow`（暖橙径向，α≤0.06） |
| `glow` | `#FF5A3C` + `alpha 0.06` | 无 | 仅 business，`background.glow` |
| `cardTop` → `cardBottom` | `#1E232B` → `#181C22` | `#FFFDF4` → `#FFFDF4` | 微渐变卡面（sketch 纸面纯色） |
| `cardBorder` | `#FFFFFF1A` ≈ rgba(255,255,255,0.10) | `#5C4A3A` | 卡描边，宽 1px（sketch 2px 墨线） |
| `accent` | `#FF5A3C` | `#C2410C` | 强调色/当前卡/高亮条/连接线/VS |
| `accentSoft` | `#FF7A5C` | `#9A3412` | 渐变/柔光辅助 |
| `text` | `#F8F5EF` | `#1C1917` | 页标题/卡标题（主文字） |
| `body` | `#CBD5E1` | `#292524` | 详情/要点正文；对 `#1E232B`/`#FFFDF4` 对比度均 ≥7:1 |
| `muted` | `#94A3B8` | `#57534E` | eyebrow/页脚等辅助；对底 ≥4.5:1 |
| `neutralCard` | `#1A1E25` | `#F1EADB` | compare A 卡表面 |
| `neutralBorder` | `#FFFFFF1A` | `#8A7A66` | A 卡中性描边 |
| `neutralTitle` | `#E5E7EB` | `#1C1917` | A 卡标题 |
| `neutralBody` | `#C9D0DA` | `#292524` | A 卡要点 |
| `neutralBadgeFill` / `Border` | `#242B35` / `#94A3B8` | `#F1EADB` / `#57534E` | A 徽标描边圆 |
| `nowCardTop` → `nowCardBottom` | `#241E1D` → `#181C22` | `#FFF7ED` → `#FFFDF4` | compare B 卡表面 |
| `nowCardBorder` | `#FF5A3C` | `#C2410C` | B 卡 2px 暖橙描边 |
| `nowBody` | `#F1F5F9` | `#1C1917` | B 卡要点 |
| `nowBadgeFill` | `#FF5A3C` | `#C2410C` | B 徽标/「现在」标签实心 |
| `badgeTextOnAccent` | `#14161A` | `#FFFDF4` | 实心徽标上的文字 |
| `vsFill` / `vsBorder` / `vsText` | `#14161A` / `#FF5A3C` / `#FF5A3C` | `#FFFDF4` / `#C2410C` / `#C2410C` | 中间 VS 圆徽标 |
| `shadow` | `#00000059`（0.35α，blur 32，dy 12） | 无阴影 | 轻层级，禁止重发光 |
| `connector` | `#FF5A3C` | `#C2410C` | steps 卡间细连接线 |

对比度由测试计算（WCAG 相对亮度）：`body/cardTop`、`text/cardTop`、`muted/background`、`neutralBody/neutralCard`、`nowBody/nowCard` 均需正文 ≥4.5:1（business 正文目标 ≥7:1，sketch ≥7:1）。

### 2.2 字体与字号阶梯（9:16 1080p 基准）
| token | fontSize | lineHeight | maxLines | 用途 |
| --- | ---: | ---: | ---: | --- |
| `display` | 66 | 1.18 | 2 | 页标题（width ≤ 800） |
| `eyebrow` | 26 | 1.30 | 1 | 眉题（强调色，字距 0.04em 记录在 token） |
| `cardTitle` | 42 | 1.25 | 1（2–3 步可 2 行） | 步骤卡/对比卡标题 |
| `body` | 33 | 1.50 | 2 | 步骤详情/对比要点 |
| `badge` | 28 | 1.0 | 1 | 步骤圆形编号；直径 50 |
| `compareBadge` | 28 | 1.0 | 1 | A/B 圆徽标；直径 52 |
| `tag` | 26 | 1.20 | 1 | 「以前/现在」胶囊标签（`kind:'badge'`，高 32） |
| `metric` | 60 | 1.0 | 1 | 右侧指标（数字 + 单位；`unitFontSize=32`） |
| `vs` | 28 | 1.0 | 1 | VS 徽标文字（直径 64） |
| `footer` | 24 | 1.15 | 1 | 页脚（≥24，避开字幕区） |

行高盒高公式：`lineBox(fontSize, lineHeight, lines) = ceil(fontSize * lineHeight * lines)`；文本元素 `h = lineBox(...)`，`wrapElementText` 使用 `fontSize` 与 `lineHeight = fontSize * lineHeight`；`validateTimeline` 改读 `style.lineHeight`（缺省 1.35 兼容旧 timeline）。

### 2.3 间距/栅格/圆角/阴影
| token | 值（1080p 9:16 基准） | 说明 |
| --- | ---: | --- |
| `marginX` | 56 | 页面左右边距；16:9/1:1 与 4% 安全边距取最大值（`max(round(56*scale), area.margin)`） |
| `contentBand` | `y=430, bottom=1360, height=930` | 口径带；实际底部钳制到 `area.subtitle.y` |
| `eyebrowTitleGap` | 10 | eyebrow 底 → 标题顶 |
| `titleHighlightGap` | 12 | 标题底 → 高亮条顶（steps） |
| `highlight` | 300×6，radius 3 | 橙色高亮条（steps） |
| `headerToBodyGap` | 28 | 页头 → 卡片/对比块 |
| `cardGap` | 16 | 卡片间距（4 步及对比并排间距下限）；卡间连接线位于此间距内 |
| `cardGapCompact5` | 12 | 5 步紧凑堆叠间距 |
| `cardPaddingX` | 30 | 卡左右内边距 |
| `cardPaddingY` | 24 | 卡上下内边距（5 步按 §4.1 收缩） |
| `badgeGap` | 14 | 徽标 → 标题/要点 |
| `tagGap` | 10 | 标签 → 标题 |
| `titleDetailGap` | 10 | 卡标题 → 详情/要点首行 |
| `pointGap` | 10 | 要点条目间距 |
| `footerGap` | 8 | 内容块底 → 页脚顶 |
| `compareMinH` / `compareMaxH` | 240 / 360 | clamp 下限/上限（× scale） |
| `vsDiameter` | 64 | VS 圆徽标直径（× scale） |
| `vsGap` | 40（9:16 堆叠上下 / 并排中缝） | VS 徽标居中叠在卡缝上，可轻微压边 12px |
| `cardRadius` | 18 | 卡片圆角（16–20） |
| `badgeRadius` | 25 / 26 / 32 | 步骤/对比/VS 圆形半径 |
| `pillRadius` | 16 | 「以前/现在」标签胶囊 |
| `railWidth` | 6 | 当前卡左侧强调条宽（压在卡左内缘） |
| `bulletInset` | 24 | 要点圆点占位宽（圆点直径 10，强调色） |
| `shadow` | `0 12px 32px rgba(0,0,0,0.35)` | 仅 business；sketch 无阴影 |
| `glow` | `#FF5A3C` α0.20 / blur 20 | B 卡与当前卡柔光（token 值写入 `style.glow`） |

### 2.4 动效 token
| token | 值 | 说明 |
| --- | --- | --- |
| `headerWipe` | 0.40s | 页头 eyebrow/title wipe（sketch typewriter） |
| `cardIn` | 0.45s | 卡片 slide-up+fade（sketch scale-in/stamp） |
| `elementIn` | 0.35s | 徽标/标签/要点/连接线入场 |
| `groupStagger` | 0.20s（大组 0.15s） | 同组元素错峰，满足 0.15–0.4s |
| `pointStagger` | 0.20s（compare 每组 0.15s） | 要点逐条 fade/上浮 0.2–0.3s |
| `emphasisHold` | ≥1.2s | 所有元素 `hold >= 1.2`（窗口 ≥2s） |
| `stepsMaxEntrance` | 7.0s | 4–5 卡全部入场完成（`at+duration`）≤7s |
| `compareMaxEntrance` | 5.0s | 对比 2 卡全部入场完成 ≤5s |
| `activeFade` | 0.20s | 当前卡强调态退场淡出；下一卡出现时前卡回常态 |
| `richExit` | fade | rich 元素带 `exitAnimation:'fade'`；转场沿用干净 transition |

### 2.5 画布缩放表 `PPT_CANVAS_SCALES`
```ts
{
  '9:16': { '720p': 2 / 3, '1080p': 1 },
  '16:9': { '720p': 0.4,   '1080p': 0.6 },
  '1:1':  { '720p': 0.4,   '1080p': 0.6 },
}
```
`scaled(v, scale) = Math.max(1, Math.round(v * scale))`；行高盒高用 `ceil` 防校验器误差。字体、间距、圆角、阴影/发光半径、徽标直径全部乘 `scale`。9:16 1080p `scale=1` 即 §2.2/§2.3 精确值。

## 3. 标题与指标推导算法

### 3.1 `ppt-steps` 页标题 `deriveStepsPageTitle(shot, steps)`
1. 若 `shot.text` 在首个步骤标记（`第一步|首先|然后|接着|最后|先…`）前存在 2–14 字主题短语（去除标点），且该短语不等于 `steps[0].title`，则用该短语（截断至 18 字、wrap 最多 2 行）。
2. 否则使用 `${steps.length} 步流程`。
3. 若候选仍等于 `steps[0].title`，依次回退 `${steps.length} 步方法` → `${steps.length} 步拆解` → `${steps.length} 步执行清单`。
4. 结果必须 `trim()` 非空、`!== steps[0].title`、`!== steps[0].detail`。

### 3.2 `ppt-compare-cards` 页标题 `deriveComparePageTitle(cards)`
1. 对 A/B 卡标题分别去前缀（正则 `^(以前是|以前|过去是|过去|现在是|现在|有人靠?|多数人|一边是|一边|前者|后者|不是|而是|但|然而|而|不过)[，,、\s]*`，循环至不再匹配）并去尾部标点；空则回退原标题。
2. 每侧最多 8 字符：超过 8 则取前 7 字符 + `…`（平衡截断）。
3. 候选 = `${a} vs ${b}`；若 A/B 去前缀后相同（如 `a === b`），候选 = `对比：${a} vs ${b}`。
4. 若候选仍等于 A 卡原/去前缀标题，回退 `对比：${a} → ${b}`；标题必须 `!== cards[0].title`（AC3）。
5. 最终 `wrapElementText(..., maxLines:2)`，宽度 ≤ `headerTextW`。

### 3.3 指标 `derivePptMetric(template, shot, counts)`
- `ppt-steps`：`{ value: steps.length, unit: '步', text: `${steps.length} 步` }`；
- `ppt-compare-cards`：`{ value: 2, unit: '组', text: '2 组' }`；
- 禁止使用 `extractFirstNumber` 裸数字；metric 元素 `style.fontSize=round(60*scale)`（9:16 1080p 60 ≥56），携带 `unit` 与 `text`；Python 渲染器 count-up 时显示「数字 + 单位」，非 count-up 直接显示 `text`。
- eyebrow：steps = `流程步骤 · ${shot.purpose || '方法'}`；compare = `要点对比 · ${shot.purpose || '要点'}`（26px/round，单行截断）。
- footer = `${project.title || '分镜脚本'} · ${shot.purpose || '要点'}`（24px/round，单行，位于字幕安全区上方）。

## 4. 布局几何与公式

### 4.1 通用框架（`layoutPptFrame`）
```
scale = PPT_CANVAS_SCALES[ratio][resolution]
area = safeArea(ratio, resolution)
margin = max(round(56*scale), area.margin)
contentLeft = margin; contentRight = width - margin; contentW = contentRight - contentLeft
safeTop = max(area.title.bottom, area.pip.bottom) + area.gap
bandTop = max(round(430*scale), area.title.bottom)  // 页头 y 起点；9:16 1080p = 430
subtitleTop = area.subtitle.y
bandBottom = min(round(1360*scale), subtitleTop)
footerFont = round(24*scale); footerH = ceil(footerFont*1.15)
footerY = subtitleTop - footerH            // 9:16 1080p: 1341-28=1313
bodyBottom = footerY - round(8*scale)      // 9:16 1080p: 1305
// 9:16 的 PiP 保守框在 y=83..493、x=821..1080：
// - 页头 eyebrow/title 宽度上限再钳制到 min(headerTextW, pip.x - contentLeft - 1)（1080p=764，720p=509），
//   因此页头可从 y=430 起排且不侵入 PiP；steps 高亮条 300px 也在左侧安全区。
// - 右上 metric x=contentRight-metricW，y=max(垂直居中位置, pip.bottom+1)（1080p=494），位于 PiP 下方、页头高度内。
// - 卡片/对比块 bodyTop = max(headerBottom + round(28*scale), pip.bottom+1)，全宽卡片不会压到 PiP。
// - 16:9/1:1 将 metric 放在页头文字右侧（x=contentLeft+headerTextW+metricGap，仍在 PiP.x 左侧），
//   bodyTop 同样钳制到 pip.bottom+1，所有组合均通过 safeArea 校验。
```
注意 9:16 1080p：`bandTop=430`、`bandBottom=1341`、`bodyBottom=1305`；内容带口径高度 `930` 用于 AC2 占比/间距分母。页头：
```
eyebrowY = bandTop
titleY = eyebrowY + eyebrowH + round(10*scale)
titleH = ceil(titleFont*1.18*titleLines)
highlightY = titleY + titleH + round(12*scale)   // steps only
headerBottom = steps ? highlightY + highlightH : titleY + titleH
headerBlockH = headerBottom - bandTop
bodyTop = max(headerBottom + round(28*scale), area.pip.bottom + 1)
```
标题宽度：`metricW = round(180*scale)`，`metricGap=round(24*scale)`，`headerTextW = min(round(800*scale), contentW - (template==='ppt-steps'?0:0) - metricW - metricGap)`（两种模板都保留右上 metric）；eyebrow/title/footer 均按 `headerTextW`/`contentW` 换行（wrap 宽度 = 元素宽 - 10，截断加 `…`）。metric 元素放在 `contentLeft+contentW-metricW`，垂直居中于 eyebrow+title 区域，`h=ceil(metricFont*1.2)`。

### 4.2 `ppt-steps`
**9:16（纵向全宽堆叠）**
- 卡宽 = `contentW`（1080p=968）。
- 每卡内容高：`titleLines = wrap(title, w=textW, maxLines=4步?1:2)`，`detailLines = wrap(detail, maxLines=2)`；`contentH = max(badgeSize, titleH) + titleDetailGap + detailH`。
- 卡数 N：
  - `N=4`：`cardGap=16`，`cardH=(bodyTop..bodyBottom - 3*gap)/4`；要求 `cardH >= contentH + 2*24`；1080p `cardH≈164`，`padY` 固定 24，内容占比 = `contentH/(cardH-2*padY)` ≈97%。
  - `N=5`：`gap=12`，`cardH=(avail - 4*gap)/5`，`padY = clamp(floor((cardH - contentH)/2), 4, 24)`；若超过则逐级降 detail/title 行数（maxLines 2→1，保留省略号）；1080p `cardH≈131, padY≈9`，内容占比 ≈100%，整块 ≈871px。
  - `N=2..3`：`cardH = min(max(contentH + 2*24, round(176*scale), ceil((512*scale? 仅9:16 1080p 口径 512 - headerBlockH - gap*(N-1))/N)), contentH/0.75 + 2*24, 可用行高)`，且保证 9:16 1080p 整块 ≥512px；1080p 1 行标题/详情时 `cardH=176`，2 步整块 ≈536px、3 步 ≈728px；2 行详情自然加高。若内容超出可用行高则降行数（标题 maxLines 2→1，详情 2→1）。
- 卡内：`padX=30`，徽标 `badgeSize=round(50*scale)`，文字 `textX = card.x + padX + badgeSize + badgeGap`，`textW = card.w - padX - (textX - card.x)`；徽标垂直对齐标题首行中心；详情/标题/徽标/卡面在同一 group。
- 整块高度公式（AC2）= `headerBottom - bandTop + (bodyTop - headerBottom) + (最后卡 bottom - 第一卡 top)`，即页头 + 页头到卡间距 + 卡片块（含连接线所在卡间距）；1080p 4 步 ≈872、5 步 ≈871、3 步 ≈728、2 步 ≈536，均在 651–930（4–5 步）或 ≥512（2–3 步）内。
- 当前卡强调：每张卡 shape 写 `activeFrom = 本卡 shape.at`、`activeTo = 下一卡 shape.at`（最后一张 `activeTo = duration`）；另有 `step-rail-{i}` 左侧强调条（宽 6，高 `cardH - 2*radius`，fill accent，`activeFrom/activeTo` 同上，`animation:'wipe'`），下一卡出现后前卡 rail 与 active 描边淡出回常态。
- 连接线：`arrow-{i}` 位于卡间 gap，`x = card.x + padX + badgeSize/2 - 4`，`w=max(4,round(8*scale))`，`h=max(8,gap-2)`，`animation = business?'path-draw':'arrow-draw'`，颜色 connector。

**16:9 / 1:1**
- `16:9`：卡片水平一行（2–5 列），`cardW=(contentW - gap*(N-1))/N`，卡高 `clamp(contentH+2*padY, min?, 内容占比≥75% 上限)`，自适应高度不撑满。
- `1:1`：`N=2` 单列贴底平衡；`N>=3` 2 列网格（`rows=ceil(N/2)`），行高约束下自适应；`cardW=(contentW-gap)/2`；长文本逐级降行数（保留省略号），保证不溢出。
- 字体/间距/内边距按 `scale` 缩放。

### 4.3 `ppt-compare-cards`
**9:16 上下堆叠**
- `headerBlockH = eyebrowH + eyebrowTitleGap + titleH`（无高亮条，页头更紧凑以容纳 4+4 要点）。
- 卡片：`cardW = contentW`（968）；内容区块公式：
```
titleRowH = max(compareBadge(52), titleH(1 行=ceil(42*1.25=53)), tagH(32))
pointsBlockH = Σ(pointLines_i * ceil(33*1.5)) + (N-1)*round(10*scale)
contentH = titleRowH + round(10*scale) + pointsBlockH
cardH = clamp(contentH + 2*round(24*scale), round(240*scale), round(360*scale))
内容占比 = contentH / (cardH - 2*padY)   // 硬性 ≥70%
```
  1080p 数值：2 条 `contentH=53+10+2*50+10=173`，`cardH=240`，占比 `173/192=90.1%`；3 条 `contentH=233`，`cardH=281`，占比 100%；4 条 `contentH=293`，`cardH=341`，占比 100%（vsGap 40 时两卡总高 2×341+40=722 ≤ 可用 730，充分留出 8px 余量）。
- 文本保护：`points` 每条先按 2 行换行；若 `contentH + 2*padY > maxCardH` 或超出可用块高，逐条把 2 行点降为 1 行（`wrapElementText(..., maxLines:1)`，带 `…`），直至满足；每条最多 2 行。标题 1 行（`extractCompare` 标题 ≤12 字，文本宽 ≥ 300 可容纳）。
- 上下位置：`aY=bodyTop`，`aH=cardH(A)`；`bY=aY+aH+vsGap`，`bH=cardH(B)`；整块高度 = 页头 + 28 + (bY+bH - bodyTop) ≤ 可用区（1080p 4+4 = 118+28+722=868 ≤ 930）。`vs` 圆徽标居中于 A 底与 B 顶之间：`x=center-vsSize/2, y=aY+aH+(vsGap-vsSize)/2`（VS 直径 64 > gap 40，上下各压卡边 12px，位于卡内边距空白，不压要点文字）。
- 卡片内容元素：
  - 卡面 shape：A `fill=neutralCard, border=neutralBorder, borderWidth=1, radius=18, shadow=true`；B `fill=nowCardTop→nowCardBottom, border=nowCardBorder, borderWidth=2, glow, radius=18, shadow=true`。徽标：A 描边圆 `fill=neutralBadgeFill,border=neutralBadgeBorder,borderWidth=2,text='A'`，B 实心强调圆 `fill=nowBadgeFill,text='B',color=badgeTextOnAccent`；标签 pill（`kind:'badge'`, `shape:'pill'`, `fontSize=26`）：A「以前」中性 `fill=neutralBadgeFill,color=neutralTitle,border=neutralBorder`，B「现在」`fill=nowBadgeFill,color=badgeTextOnAccent`；标题 `cardTitle` 字号 42，A `#E5E7EB`，B `#FFFFFF`/text；要点每条一个 text 元素 `fontSize=33, lineHeight=1.5, color=A neutralBody / B nowBody`，`style.bulletColor=accent`（引擎在首行左侧绘制 10px 强调色圆点，`bulletInset=24`）。
  - VS：`id='vs'`, `kind='badge'`, 直径 64，`fill=vsFill, border=vsBorder, borderWidth=2, color=vsText, fontSize=28`，rich 下 `animation='path-draw'`（business）/`stamp` 或 `scale-in`（sketch），同组仅一个元素。
- 底部空白：`bodyBottom - (lastCard.bottom)` / 930 必须 ≤30%；2 条要点时 last card bottom = 页头+28+480 = 1080p 约 1104，footer 1313，底部空 209px（22.5%）≤30%。
- 16:9 / 1:1 并排：`cardW=(contentW-vsGapSide)/2`，`vsGapSide=max(round(40*scale), vsSize+round(8*scale))`；A/B 顶端对齐 `bodyTop`，卡高各自按同一 clamp 公式（按各自要点数/换行自适应）；VS 居中于两卡中缝并垂直居中 `max(aH,bH)`；不得使用固定 642px 空卡。

### 4.4 双风格同尺度
`business` 与 `sketch` 使用 **完全相同** 的元素的 x/y/w/h、字号、行高、亮/暗块结构与动效错峰；仅颜色、边框/阴影/发光、圆角视觉质感、动效类型不同（sketch：暖纸底、墨线双边框、无阴影、无背景 glow、卡片 scale-in/stamp、眉题/标题 typewriter、连接线 arrow-draw；business：深色渐变卡、1px 白描边、柔和阴影、当前卡强调、wipe/slide-up/path-draw）。`style:'auto'` 对两个 PPT 模板解析为 `business`（现有 `resolveMotionStyle`）。

## 5. 动效时间轴与调度

### 5.1 元素与分组
- 页头 group 0：`eyebrow`、`title`、`highlight`（steps）、`metric`。组内 at 依次 +0.2（0.15–0.4 合法）；`title` 可设 `key:true`。`eyebrow/title` business `wipe`，sketch `typewriter`；`highlight` `highlight`；`metric` `count-up`（basic 为 `fade`）。
- steps 卡 i（group i）：`card-i`(shape, slide-up/scale-in) → `step-rail-i`(shape, wipe/fade, active) → `badge-i`(badge, scale-in/stamp) → `step-title-i`(text, slide-up/typewriter, emphasis underline/pulse) → `step-detail-i`(text, fade)。同组 at 依次 +0.2；`activeFrom/activeTo` 见 §4.2；连接线 `arrow-i` 属于前一组或独立同组？连接线放在第 i 组末尾（at=detail+0.2），保持组内错峰 0.2；其 `layer` 位于卡片之间。5 元素/组（4 步）：组 span 0.8s。
- compare：group 0 页头同 steps（无 highlight）；group 1 = A 卡：`card-1`(shape) → `badge-1`/`tag-1` → `card-title-1` → `card-points-1-1..N`（每组最多 8 元素，stagger 0.15s，span ≤1.05s）；group 2 = `vs`（单元素，path-draw/stamp，at 介于 A 最后元素与 B 首元素之间）；group 3 = B 卡：`card-2` → `badge-2`/`tag-2` → `card-title-2` → `card-points-2-1..N`（stagger 0.15s）； footer group 50 单元素（fade，at 接近最后卡入场，hold≥1.2）。
- footer group 50：独立单元素，无 group stagger 检查；`hold = duration - at - 0.1`（与现有语义一致）。rich 元素加 `exitAnimation:'fade'`；basic 只用 `none/fade/slide-up/slide-left/slide-right`。

### 5.2 调度算法（`schedulePptTimings`）
以窗口局部时间 `at ∈ [0, duration]` 计算（与现有 engine/validateTimeline 一致）：
- `segments = sentenceSegments(shot.text, duration)`；每个卡组 i 取 `target_i = segments[min(i-1, segments.length-1)].start`（绝对句首在窗口内映射）。
- 页头：eyebrow at 0，后续元素按组内 stagger（0.2）递增。
- steps 卡组：基础 `desired_i = target_i`；首卡不早于 0.4s（避免与页头完全重叠）；组间至少 0.35s；末卡组起始上限 `cap = min(5.6, duration - (groupSpan + 0.45 + 1.35))`（保证最后元素 `at+duration ≤7s` 且 `hold ≥1.2s`）；若 `desired_last > cap`，将各卡组起始在 `[base, cap]` 内按原相对间隔线性压缩，若只有 1 个句段则按 `0.45s` 组间隔均匀分布并压缩到 cap。所有组内元素 at = groupStart + index*groupStagger（0.2）。若压缩后出现元素 at+duration > 7.001 或 hold<1.2，则尝试 0.15 stagger；仍不满足则返回 null（由上层回退手绘，保持旧安全行为）。
- compare：A 组起始 `aStart = clamp(target_A, 0.4, 2.0)`；B 组起始 `bStart = clamp(target_B, aStart + (aSpan + 0.55), 3.4)` 且 B 组最后元素 `at+duration ≤5.0`；VS at = `round3((aLastAt + 0.15 + bStart) / 2)`（位于 A 最后元素之后、B 首元素之前）；若 B 目标句首过晚则压到 3.4；若过短窗口无法同时满足 hold≥1.2 与 B 组 8 元素 span，可把 A/B 组 stagger 降为 0.15 并按同样规则压缩；仍不满足则返回 null。
- 最终逐元素计算 `hold = round3(max(0.4, duration - at - 0.1))`；确保 `validateTimeline` 无 `short_hold`、`stagger_out_of_range`、`key_alignment`、`text_overflow`。`key` 仅标在页标题/首卡标题等能对齐句首的元素上；PPT 的卡组按上述压缩后不再对每张卡强制 key 对齐（保留第一张/标题 key，避免因 7s 上限产生 key_alignment 误杀）。
- 时间轴 meta：`meta.templateVersion = 2`、`meta.labels`、`meta.scene/template`；`background.glow` 仅 business 写入。

## 6. 引擎渲染扩展（`backend/engines/motion-engine.py`）

保持 `MotionTimeline.version=1` 与既有旧字段行为不变；仅当新可选字段出现时启用：
| 字段 | 位置 | 行为 |
| --- | --- | --- |
| `style.lineHeight` | text | 文字行高 = `fontSize*lineHeight`，缺省 1.35 兼容旧测试/旧时间轴 |
| `style.fillEnd` | shape | 垂直渐变（`fill`→`fillEnd`）圆角矩形；缺省纯色（旧像素断言不变） |
| `style.border` / `borderWidth` | shape/badge | 8 位 hex（`#RRGGBBAA`）或 6 位；缺省保持旧 `accent` 2px 描边/圆形无描边 |
| `style.shadow` / `shadowColor` / `shadowBlur` / `shadowOffsetY` | shape | 仅启用时绘制缓存模糊阴影层；默认不启用 |
| `style.glow` / `glowBlur` | shape | 柔光缓存层；缺省无 |
| `style.activeBorder` / `activeBorderWidth` | shape | 元素处于 `activeFrom..activeTo` 时叠加描边层（缓存）；离开后淡出回常态 |
| `style.bulletColor` / `bulletInset` | text | 首行左侧绘制强调色圆点（直径约 10）；文字左移 `bulletInset` |
| `style.shape='pill'` + `style.border` | badge | 圆角胶囊/描边圆；缺省仍为实心圆 |
| `unit` / `style.unitFontSize` | metric | count-up 显示「数字 + 单位」；缺省旧行为（纯数字） |
| `activeFrom` / `activeTo` | 任意元素 | 时间窗内可见；`activeTo` 前 0.2s 线性淡出；缺省不限 |
| `background.glow` | timeline | 预生成/缓存的低透明度径向光晕（α≤0.08），仅新模板写；旧时间轴无该字段不受影响 |

性能控制：shape/badge/text/shadow/glow/active 层全部按元素 id 缓存（`_LAYER_CACHE` / 文本缓存），逐帧只做一次 alpha composite；不引入 numpy/新依赖；背景光晕使用小尺寸径向图缩放缓存一次。新增元素数量：steps 4 步约 28 个元素、5 步约 34 个、compare 2–4 要点约 22 个，均远低于 60 上限；不新增每帧重建的大图层（metric count-up 仍只重绘单个小层）。

## 7. 缓存、旧项目与回退兼容

- `PPT_STORYBOARD_VERSION = 2` 写入 `timeline.meta.templateVersion`；`motionTimelineKey = sha256('storyboard-v1|' + engineHash + '|' + canonicalJson(timeline))` 因 timeline 内容/meta 变化自动失效旧帧缓存；`storyboardEngineHash()` 因 `motion-engine.py` 变化自动变化。
- `validateTimeline` 对 `style.lineHeight` 的缺省保持 1.35；旧 timeline（无新字段/无 templateVersion）仍校验通过。
- 旧项目重新 `POST /api/projects/:id/illustrations` 或重新渲染时，`planIllustrations → withPptStoryboards` 重新生成 v2 时间轴；显式手动覆盖（`custom`/`savedOverride`）仍被排除；`motion=off`/`pptStoryboard=false` 仍回退手绘/静态路径不变。
- 预览 PNG 通过现有 `buildPptPreviewPng → renderTimelinePreview` 自动使用新时间轴与引擎（稳定态 `t=duration*0.86`）。
- 安全区 `safeArea()` 数值不改；`validateTimeline` 仅扩展 `style.lineHeight` 读取与 active 字段合法性，不放松任何既有检查。

## 8. 性能预算与降级

- 绝对阈值（AC8）：30s 成片分镜动画 ≤90s、60s ≤180s。
- 设计侧控制：元素数 ≤34、图层缓存、阴影/光晕/渐变一次性生成、不新增每帧大图操作、不新增字体/服务/依赖；默认并发仍为 `DEVFLOW_MOTION_CONCURRENCY=3`（既有）。
- 本地验证：以与升级前同一 11.5s 1080p `ppt-steps` 样本（`data/bench-steps-1080.json`，旧模板）对比新模板引擎渲染耗时；执行 30s 真实 E2E 并读取任务日志 `分镜动画` 耗时；60s 用同口径元素/帧数外推并在报告注明估算依据。若 30s 分镜阶段 >90s，先按 §8 降级顺序优化：关闭背景 glow → 减少阴影 blur 半径/缓存确认 → 降低 compare/要点组 stagger（保持 ≥0.15s）→ 合并静态层；仍超则回报协调人，不静默放宽阈值。

## 9. AC1–AC8 对应可执行测试

| AC | 测试断言（`tests/unit/ppt-visual-upgrade.test.mjs` + 更新既有测试 + 引擎/集成/E2E） |
| --- | --- |
| AC1 | 9:16 1080p steps/compare：display ≥64、cardTitle ≥40、body ≥32、eyebrow 26–28、footer ≥24、badge 26–30、metric ≥56 且有 `unit`/`text`；核心 text 元素无 <32（按 id/kind 排除 eyebrow/footer/metric/badge）；720p 按 scale 等比；style.fontSize 使用 token。 |
| AC2 | 9:16 1080p：steps 4/5 块高 ∈[651,930]，2/3 步 ≥512 且 ≤930；单卡几何/内容占比 ≥75%；compare 上下堆叠、`cardH` 落在 clamp(240,360)、2/3/4 要点内容占比 ≥70%、底部空白 ≤30%、无固定大空卡；16:9/1:1 并排自适应、内容占比 ≥70%。 |
| AC3 | 页标题去重（steps ≠第 1 步标题；compare ≠A 卡标题且含 `vs`/去前缀）；metric 带单位；字号阶梯 66/42/33/26 相邻 ≥1.25×；对比度计算 ≥4.5:1。 |
| AC4 | business 深色渐变卡/暖橙强调/圆角 16–20/border/shadow/强调态；compare A 中性/B 强调字段差异 + VS；sketch 同几何/同字号且颜色/动效不同；真实引擎渲染 business vs sketch 像素不同；连接线/当前卡/VS/圆点/阴影/渐变引擎像素断言。 |
| AC5 | 组内 stagger 0.15–0.4s；全部元素 hold ≥1.2s；steps 最后入场 ≤7s；compare 最后入场 ≤5s；当前卡 activeFrom/To 衔接、下一卡出现前卡回常态；连接线 path-draw；VS path-draw/scale；`validateTimeline.ok`；rich exit fade 与 transition 合法；basic 仅简单动画；不双曝由既有 transition 测试 + 抽帧证据覆盖。 |
| AC6 | 9:16/16:9/1:1 × 720p/1080p × 长文本/中英数字/2–5 步/2–4 要点全部 `validateTimeline.ok`、无溢出/安全区侵入、所有步骤/要点保留（长文本省略号保护）；1:1 720p 不再强制丢弃到 2 卡（更新旧测试）；开关/回退/旧项目重规划测试。 |
| AC7 | `node scripts/check.mjs`、定向+全量 unit/integration、E2E（30s render + storyboard）、预览 PNG/帧抽帧/手机 390 预览/before-after/自检清单证据；独立美工走查留给 T-57，实现方不自签。 |
| AC8 | 30s E2E 任务日志 `分镜动画` 实测 ≤90s；旧/新 1080p 11.5s 样本引擎耗时对照；60s 外推说明；元素数上限断言（steps ≤34、compare ≤22）与缓存 key 模板版本失效断言。 |

## 10. 偏差与需独立评审确认项（不静默改范围）

1. 16:9 / 1:1 采用独立比例表（0.6 / 0.4），不套用 9:16 绝对字号；PRD §3.2 基准为 9:16 1080×1920，已在 §1.3 说明，AC1 绝对阈值测试以 9:16 1080p 为准。
2. 内容带 bottom 1360 与字幕安全区 y=1341 的冲突：实际元素底部停在 1341 以上，页脚 1313–1341；内容带 930 仅用于占位/占比口径。不改 `safeArea()`。
3. 5 步全宽堆叠使用紧凑纵向内边距（约 9px@1080p）与 12px 卡间距，以同时满足 AC1 字号与 AC2 651–930 块高；4 步/2–3 步仍使用 24px 内边距与 16px 间距。
4. compare 9:16 的 VS 圆徽标直径 64、中缝 40，徽标上下各压卡边 12px（位于卡底/顶内边距留白，不盖文字），以保证 4+4 要点卡仍满足 clamp(240,360) 与内容占比 ≥70%。
5. `compare` 页头不设 300×6 高亮条（steps 有），以节省 18px 高度给 4+4 要点卡；页标题用 underline 强调。
