# T-56 PPT 视觉升级 · 实现方自检清单（按 `visual-design-review` 8 类）

- **对象/版本**：T-56 `ppt-steps` / `ppt-compare-cards` 视觉升级（代码 `03a13fb`，证据生成时 HEAD `03a13fb`；最终证据/文档提交见 `git log`）
- **日期**：2026-12-22
- **性质**：**实现方自检（非独立美工走查，不签「通过」）**。按 `visual-design-review` 8 类清单逐项检查、记录问题与修复；最终通过结论/P0-P1 清零由 T-57 产品经理或独立评审 worker 走查后签署。
- **范围**：生成式分镜模板（9:16 1080p/720p 主场景；16:9/1:1 1080p/720p 响应式）；business / sketch 双风格；无前端 DOM/按钮改动。
- **证据目录**：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`
  - `previews/`：3 比例 × 2 分辨率 × steps/compare × business/sketch = 24 张预览 PNG
  - `frames/`：引擎 1080p 9:16 steps/compare 入场/稳定/退场（及 compare VS）PNG + 真实 30s E2E 成片 1080p 抽帧 JPG（`e2e30-*`）
  - `mobile-390/`：390 宽手机预览（引擎帧缩略 + 真实成片抽帧缩略）
  - `before-after/`：旧模板/既有 T-50b 抽帧 before 与新实现 after 对照 + README
  - `timeline-assertions.json|txt`：字号/几何/内容占比/标题/metric/时序/缓存 key/模板版本断言输出；AC6 矩阵 54/54
  - `perf-30s.json`：本地 30s 请求 1080p 真实成片耗时分解与抽帧清单
  - `red-tests.txt` / `check.txt` / `full-suite.txt` / `e2e-final.txt`：真实命令输出
  - `e2e30-timelines/`：真实 30s E2E 导出的 `motion-*.json`

## 逐项自检（8 类）

### 1. 整体风格与主题一致性
- 依据 token：business 深色 `#14161A` 背景 + `#FF5A3C` 暖橙强调、卡面 `#1E232B→#181C22` 微渐变、`#FFFFFF1A` 1px 描边、圆角 18px、轻阴影（`0 12px 32px rgba(0,0,0,0.35)`）；sketch 暖纸 `#F6EFE0` + 纸面卡 + 墨线 `#5C4A3A` 2px 描边，无阴影/光晕；同一 token 表 `PPT_TOKENS` 驱动全部布局与样式。
- 证据：`previews/*`、`before-after/after-*`、`timeline-assertions.json`（`tokens` 字段）、真实成片 `frames/e2e30-*-stable.jpg`、`mobile-390/mobile-390-e2e30-*-stable.jpg`。
- 自检观察：A 卡中性（`#1A1E25` + 灰描边/灰徽标）与 B 卡强调（暖橙 2px 描边 + 柔光 + 实心橙徽标/「现在」标签）区分明确；VS 圆徽标桥接中缝；步骤卡当前卡有左 rail + 2px 描边强调，下一卡出现时前卡淡出回常态。旧模板「上下大片空、双卡同质、无单位」已消除。
- 问题/修复：见问题表 S-01/S-05/S-06。

### 2. 字体与层级
- 9:16 1080p token：页标题 66 / 卡片标题 42 / 正文 33 / 眉题 26 / 页脚 24 / 徽标 28 / metric 60（单位 32）/ VS 28；相邻阶差 66/42=1.57、42/33=1.27、33/26=1.27 均 ≥1.25；行高 1.18/1.25/1.5/1.3/1.15。
- 字号断言：`timeline-assertions.json`（每个 preview 的 `title.fontSize`、`eyebrow.fontSize`、`footer.fontSize`、`metric.fontSize`；单测 `T-56 AC1` 覆盖核心正文≥32/卡片标题≥40/页标题≥64/辅助范围）；720p 按 `2/3` 等比（title 44 / cardTitle 28 / body 22 / eyebrow 17 / footer 16 / metric 40，见断言）。
- 换行/截断：`wrapElementText` 按宽度换行，超行加 `…`；长中英数字混排（`shot_steps_long` / `shot_compare_long`）全矩阵 54/54 通过 `validateTimeline`，无溢出/贴边。
- 对比度：单测计算 WCAG：business 正文对卡底 ≥7:1（`#CBD5E1` on `#1E232B`），辅助 `#94A3B8` on `#14161A` ≥4.5:1；sketch 正文 on 纸面 ≥7:1。
- 目检：1080p 稳定帧与 390 宽手机缩略下页标题/卡片标题/要点清晰可读（`mobile-390/mobile-390-e2e30-steps-stable.jpg`、`...compare-stable.jpg`）。
- 问题/修复：S-01 去重、S-06 去前缀、S-04 下划线只画在字形宽度下（原先横跨整行）。

### 3. 间距与栅格
- token（1080p 基准）：左右边距 56；页头 eyebrow→title 10、title→高亮条 12、高亮条 300×6；页头→内容 28；卡片间距 16（5 步紧凑 12）；卡片内边距横 30/纵 24；标题→详情 10；要点间距 10；footer 间距 8；圆角 18；均收敛在 `PPT_TOKENS.spacing/radius`，布局函数无散落魔法数。
- 安全区：`safeArea()` 未改；header 从内容带 y=430 起排，但 9:16 页头宽度钳制到 PiP 左缘之前（1080p 764px/720p 509px），metric 置于 PiP 下方，bodyTop 钳制到 `pip.bottom+1`；所有元素通过 `validateTimeline`（标题/PiP/3 行字幕/4% 边距）。
- 证据：`timeline-assertions.txt`（steps 4 卡 blockH=872，2–3 步≥512；compare 9:16 1080p 4+4 卡 h=341/341、占比 100%、底部空 58px=6.2%；2 条卡 clamp 240、占比 90%；最终 AC6 矩阵 54/54）。
- 已知取舍：5 步全宽堆叠在 930px 内容带与最小字号下纵向内边距收紧（1080p 约 9px），4 步/2–3 步仍为 24px；compare 9:16 的 VS 圆徽标（64px）在中缝 40px 上下轻压卡边 12px（位于卡内边距空白，不压文字）。见问题表 S-08。

### 4. 按钮与可点区域
- **不适用（本任务无前端/按钮/DOM 改动）**。设置页/项目页增强控件沿用 T-50 已验收实现，未改 CSS/JS；相关后端开关/优先级/回退集成测试在全量套件中通过。浏览器冒烟未在本轮重跑（无前端改动；T-57 验收阶段可随全流程重跑）。

### 5. 交互与状态完整
- 保留 T-50/T-51 开关与状态：`pptStoryboard` / `motion` 关闭回退手绘/静态、项目级覆盖优先级、`custom` 上传与 `savedOverride` 手动覆盖保护、`motion=off` 不生成 timeline、缓存原子写入、`validateTimeline` 校验、旧项目重新规划 v2。
- 证据：`tests/integration/ppt-storyboard.test.mjs` 等全量 unit+integration 通过（见 `full-suite.txt`）；单测 `T-56 AC6` 旧项目重规划/关闭回退断言；`timeline-assertions` 模板版本 v2 + cache key 断言。
- 无新增交互状态/弹窗/表单；未改字幕模板/片头片尾/头像。

### 6. 布局与响应式
- 9:16：steps 2–5 步全宽纵向自适应（2/3 步放大、4 步 164px、5 步紧凑 131px/块高约 871px）；compare 上下堆叠 A/VS/B，卡高 `clamp(content+2×padding, 240, 360)`；VS 居中叠缝；无固定 642 空卡。
- 16:9：steps 横向排布、compare 并排；1:1：steps 2 步单列/3–5 步 2 列网格、compare 并排；卡高随内容自适应、不压安全区。
- 全部 3 比例 × 2 分辨率 × 2 模板 × 2 风格预览验证通过；AC6 长文本/2–5 步/2–4 要点 54/54 通过；390 宽手机预览目检可读；真实 30s E2E 1080p 成片抽帧（`frames/e2e30-*`）无文字重叠/穿线/安全区遮挡。
- 问题/修复：S-05 PiP 与内容带冲突；S-07 compare 4+4 高度；S-08 5 步高度。
- 已知待优化（P2 建议）：16:9/1:1 steps 内容块偏上、下方留白较多（受标题/PiP 安全区与非主画幅影响）；可留待独立走查给意见。

### 7. 视觉内容与动效（成片/分镜/PPT 风内容）
- 动效：页头 wipe/typewriter；卡片 slide-up/scale-in；同组错峰 0.15–0.2s（合法 0.15–0.4）；当前卡 active rail + 描边（`activeFrom/activeTo` 衔接下一卡）；连接线 path-draw/arrow-draw（business path-draw）；compare VS path-draw/stamp；要点逐条 fade/slide-up；rich exit fade + 干净 transition（既有不双曝 transition 测试通过）；全部元素 hold ≥1.2s；steps 入场 end=6.95s≤7s、compare=4.95s≤5s。
- 证据：`timeline-assertions.json` 时序字段；真实引擎渲染帧 `frames/steps-1080p-{entrance,stable,exit}.png`、`frames/compare-1080p-{entrance,vs,stable,exit}.png`；真实 30s E2E 成片 `frames/e2e30-*`；`mobile-390/`；单测 AC5 断言 + 引擎像素测试（当前卡描边/rail、hidden active 消失、VS、圆点、阴影、渐变、单位、lineHeight）。
- 安全区：真实成片帧显示标题/右上 PiP/底部字幕带均未与 PPT 内容重叠（footer 底边 1341 = 字幕安全区起点）。
- 问题/修复：S-04 下划线穿宽（已改字形 bbox 宽度）；S-09 本地真实成片长句字幕横向截断为既有字幕模板/本地 TTS 现象（非 T-56 改动范围，T-56 内容未与字幕重叠；T-57 线上抽帧需确认）。

### 8. 一致性与细节
- 圆角/描边/阴影/柔光统一走 token；徽标 50/52、VS 64、标签 pill 高 32；数字指标统一带单位（`4 步`/`2 组`）；bullet 统一 10px 强调色圆点且仅在要点首行；下划线统一 3px 位于字形 bbox 下 2px，不穿字且只覆盖字形宽度。
- 无 console 报错/404：本轮未改前端；服务端/引擎测试无异常输出；全量 unit+integration 与 E2E 真实输出见归档。
- 旧 timeline 兼容：无新字段/无 templateVersion 的旧时间轴仍可通过 `validateTimeline`/渲染；新缓存 key 因 `meta.templateVersion=2` + 引擎 hash 自动失效。
- 问题/修复：S-04/S-06；S-09 属既有字幕/本地 TTS 观察项。

## 实现方自检发现的问题与修复记录

| ID | 位置/镜头 | 现状（自检发现） | 处理/修复 | 证据 |
| --- | --- | --- | --- | --- |
| S-01 | 页标题/首卡 | steps 页标题曾与第 1 步标题重复；compare 页标题曾与 A 卡标题重复 | `deriveStepsPageTitle` 用主题短语或 `N 步流程` 且回退避重；`deriveComparePageTitle` 去「以前是/现在是」并拼 `A vs B` | `timeline-assertions`（titleDedup=true）、单测 AC3 |
| S-02 | metric | 旧版 metric 取文本首个数字且无单位 | 改为 `derivePptMetric`：steps `N 步`、compare `2 组`，引擎 count-up 显示数字+单位 | 单测 AC1/AC3、引擎像素测试、`previews/*` |
| S-03 | compare 9:16 | 旧版固定 642px 双卡、要点只占上部 45%、A/B 同质 | 上下堆叠 + 卡高 clamp + A 中性/B 强调 + VS + bullet；4+4 要点实占 100% | `frames/compare-1080p-stable.png`、`before-after/`、单测 AC2/AC4 |
| S-04 | 卡片标题下划线 | 初版自检截图发现下划线按元素宽度横跨整行、超出文字 | 引擎 underline 改按实际字形 alpha bbox 宽度绘制（仍保持 2px 间距/3px 厚/不穿字） | `previews/*` 前后对比、`underline.test.mjs` 通过 |
| S-05 | 9:16 页头/PiP | 430 内容带顶部与保守 PiP 底边 493 冲突，初版直接沿用 safeTop 导致顶部空白约 506px、内容下移 | 页头按 430 起排并将文字宽钳制到 PiP 左缘前；metric 放 PiP 下方；bodyTop 钳制到 `pip.bottom+1`；`validateTimeline` 全绿 | `timeline-assertions.json` blockTop=430、`previews/*`、单测 AC6 |
| S-06 | compare 卡片标题 | 初版卡片标题仍显示「以前是手工排期/现在是内容产线」，与「以前/现在」标签重复 | 卡片显示标题去掉 before/now 前缀，由 pill 标签承载；页标题仍 `A vs B` | `frames/compare-1080p-stable.png`、单测 AC3/AC4 |
| S-07 | compare 4+4 要点 | 正文 33px 在 9:16 下两卡 + VS 接近 930 上限，初版可能 >可用高度 | 卡标题 1 行、要点行高 1.5、卡缝 40 让 VS 叠缝、逐级缩行保护；4+4 两卡 341+341+40=722、页头+块=868≤930 | `timeline-assertions.txt`（compare 4 点 cards 341/341, bottomGap 58） |
| S-08 | steps 5 步 | 最小字号 + 24px 纵向内边距使 5 卡超过 930px（与 PRD 典型 820–880 不符） | 5 步全宽纵向堆叠改用紧凑 token（间距 12、内边距按可用高度收紧至约 9px）；4 步仍 164px/24px 内边距 | 单测 AC2（4 步 164、块高 820–880 区间断言）、AC6 |
| S-09 | 真实 30s E2E 成片字幕 | 本地 TTS fallback 生成的长句字幕在成片中出现左右横向截断（既有字幕模板/长句问题，非 T-56 改动范围）；PPT 内容与字幕安全区未重叠 | 不改字幕模板（遵守非目标）；记录为 T-57 线上抽帧观察项 | `frames/e2e30-*-stable.jpg`、`mobile-390/` |

## 结论（实现方自检，不替代独立走查）
- 本清单为**实现方自检**：T-56 本地功能/几何/字号/动效/性能/证据均已自检并修复上述 S-01…S-08；未自签「美工走查通过」。
- 仍需 T-57 由产品经理/独立评审 worker 按 `visual-design-review` 对线上真实项目（新建或重生成 `prj_9f405b81f3`）抽帧走查；重点关注：S-08 5 步紧凑内边距取舍、16:9/1:1 steps 下方留白（P2 建议）、真实线上字幕/安全区、以及是否存在未覆盖的 P0/P1 问题。
