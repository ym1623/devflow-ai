# PPT 风分镜模板视觉升级（T-56）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans（本任务由实现方在当前会话按 TDD 执行；不派生子 worker，不做线上部署/T-57）。

**Goal:** 按 `docs/16-ppt-storyboard-visual-upgrade.md` 把 `ppt-steps` / `ppt-compare-cards` 升级为手机竖屏可读的现代 PPT 视觉（统一 token、大字号、自适应卡片/上下对比/A 中性-B 强调/VS、双风格、动效节奏、模板版本缓存失效），并产出本地实现方自检证据。

**Architecture:** 保持现有 Node（无构建、类型剥离）+ SQLite + `spawn` Python/Pillow 引擎架构。`ppt-storyboard.ts` 成为唯一布局/token 规划器，输出 `MotionTimeline` v1（meta.templateVersion=2）；`motion-spec.ts` 扩展可选样式/active 字段与校验；`motion-engine.py` 按新可选字段渲染（渐变/描边/阴影/柔光/圆角胶囊/圆点/单位/当前卡强调窗口）并缓存图层；`storyboard-motion.ts` 沿用 canonical timeline + engine hash 缓存键（templateVersion 自然失效旧缓存）。不新增依赖/服务/字体。

**Tech Stack:** Node 24 / TypeScript（直接运行 `.ts`）、`node:test`、Python 3.11 + Pillow + numpy（仅现有引擎）、FFmpeg（E2E）、现有 `scripts/check.mjs`。

**Spec:** `docs/superpowers/specs/2026-12-22-ppt-storyboard-visual-upgrade-design.md`（辅以 PRD `docs/16-ppt-storyboard-visual-upgrade.md` @ `dcce556`）

## Global Constraints

- 安全区不改：`safeArea()` 标题/PiP/3 行字幕带几何与数值保持；所有元素通过 `validateTimeline`。
- 不新增模板类型/字体文件/常驻服务/npm/Python 重型依赖；沿用 Noto Sans CJK SC 与现有回退链。
- 9:16 1080p AC1 字号下限：display ≥64、cardTitle ≥40、body ≥32、eyebrow 26–28、footer ≥24、badge 26–30、metric ≥56 且带单位；核心正文无 <32。
- AC2：9:16 1080p 内容带口径 y=430–1360（930px）；steps 4–5 步块高 651–930px、2–3 步 ≥512px；steps 内容占比 ≥75%、compare ≥70%；compare 9:16 上下堆叠、卡高 clamp(240,360)；16:9/1:1 并排自适应。
- AC3：页标题去重（steps ≠ 第 1 步标题，compare ≠ A 卡标题且含 vs）、metric 带单位、字号阶梯 66/42/33/26 相邻 ≥1.25×、正文对比度 ≥4.5:1。
- AC4：business 深色渐变卡 + 暖橙强调（圆角 16–20/border/shadow/当前卡强调态）；compare A 中性/B 强调 + VS；sketch 同几何同字号但颜色/动效可区分。
- AC5：同组错峰 0.15–0.4s、全部 hold ≥1.2s、steps 入场 ≤7s、compare ≤5s、当前卡强调态衔接、连接线 path-draw、VS path-draw/scale、`validateTimeline.ok`、rich 元素 exit fade。
- AC6：9:16/16:9/1:1 × 720p/1080p 长文本/中英数字/2–5 步/2–4 要点全部 `validateTimeline.ok`、不溢出/安全区不遮挡；旧项目重规划/开关关闭/回退不回归。
- AC8：绝对阈值 30s 分镜 ≤90s、60s ≤180s；元素数 steps ≤34、compare ≤22；模板版本 bump 使旧缓存 key 失效；不静默放宽阈值。
- 实现方不自签美工走查；T-57 才做部署 + 真实项目 before/after 抽帧 + 独立美工走查/产品验收。
- 不修改用户已有项目数据；不部署线上；不动根域/tunnel/其他容器。

## Review Focus

1. **超长文本/极端镜头时长**：长中文/英文/数字、5 步、4+4 要点、很短的镜头窗口——不得溢出/破版/丢安全区，无法在 hold/stagger/7s/5s 约束内满足时应 `planPptStoryboard` 返回 null 回退手绘（而非输出非法 timeline）；1:1/16:9 不得因缩放把文字压到不可读或溢出。
2. **5 步与 4+4 要点几何边界**：5 步全宽堆叠、compare 4+4 条要点在 9:16 1080p 已贴近 930px 内容带与 clamp 上限，取整误差可能导致块高超限或卡片重叠/文字被压；所有 2–5 步/2–4 要点组合都要用几何断言覆盖。
3. **旧 timeline/旧项目/旧缓存兼容**：旧 timeline 无 `style.lineHeight`/新样式字段/`templateVersion` 仍能校验/渲染；缓存 key 随模板/引擎版本变化；`pptStoryboard=false`/`motion=off`/`custom`/`savedOverride` 行为不变。
4. **安全区与字幕/页脚冲突**：内容带 bottom 1360 与字幕安全区 y=1341 不一致——元素底部必须停留在 subtitle.y 以上，页脚不能侵入字幕带；PiP 在 9:16 右上遮挡标题区。
5. **性能/渲染回归**：新增阴影/柔光/渐变/更多要点元素可能拉长单镜帧渲染；必须保持图层缓存、控制元素数、避免每帧大图重建；30s 分镜 ≤90s 需真实 E2E 日志证明，60s 需同口径估算/说明。

## 文件结构与职责

- `backend/src/ppt-storyboard.ts`：`PPT_TOKENS`、`PPT_STORYBOARD_VERSION`、`PPT_CANVAS_SCALES`、`pptCanvasScale`、标题/指标推导、steps/compare 布局与时间轴调度、`addCardElements` 重构；导出必要辅助供测试。
- `backend/src/motion-spec.ts`：`MotionElementStyle`/`MotionElementBase`/`MotionTimeline` 可选字段（lineHeight、border、fillEnd、shadow、glow、activeBorder、bulletColor、unit、activeFrom/To、background.glow、meta.templateVersion）；`validateTimeline` 读取 `style.lineHeight`、校验 active 区间（不放松旧检查）。
- `backend/engines/motion-engine.py`：`parse_color_alpha`、text lineHeight/bullet、metric unit、shape 渐变/border/shadow/glow/active overlay、badge pill/border、active window 渲染与淡出、background glow；静态层缓存。
- `backend/src/storyboard-motion.ts`：如需加 `PPT_STORYBOARD_VERSION`/缓存 key 断言辅助（现有 canonical timeline + engine hash 机制保持；仅补测试/必要导出）。
- `tests/unit/ppt-visual-upgrade.test.mjs`（新建）：AC1–AC6、AC8 元素数/缓存/模板版本、引擎像素断言、几何公式断言。
- `tests/unit/ppt-storyboard.test.mjs`（更新）：旧断言（1:1 720p 丢弃到 2 卡、compare divider 垂直）改为新设计断言；保留去重/回退/选择/确定性/双风格测试。
- `tests/unit/motion-engine.test.mjs`（补充/保持）：旧引擎行为不回归；可在此补新样式渲染测试或放在 `ppt-visual-upgrade.test.mjs`。
- `tests/unit/motion-spec.test.mjs`（补充）：lineHeight 校验/旧 timeline 兼容。
- `tests/unit/underline.test.mjs`（保持/必要时调整）：新字号下行高/下划线不穿字仍通过。
- `tests/integration/ppt-storyboard.test.mjs`（保持/补充）：创建项目/时间轴导出/切换/回退；必要时补新模板版本预览存在断言。
- `tests/e2e/storyboard-motion.test.mjs` / `tests/e2e/render.test.mjs`（保持/必要时补断言）：真实引擎 + FFmpeg 成片。
- `docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`：测试真实输出、断言 JSON、预览 PNG（9:16/16:9/1:1 × 720p/1080p steps/compare × business/sketch）、1080p 9:16 steps/compare 入场/稳定/退场抽帧、手机 390 宽预览、before/after 对照、`visual-design-review` 8 类自检清单、性能数据。
- `docs/reports/test/2026-12-22-ppt-visual-upgrade.md`：实现方自检报告（含 AC1–AC8、偏差、性能、T-57 须知；明确非独立美工走查）。
- `docs/06-task-list.md`：T-56 状态改为「实现/自检完成，待 T-57 独立美工走查与验收」（不标 ✅ 完成）。

## 提交拆分（本任务）

1. `docs(ppt): add T-56 visual upgrade design and implementation plan` — 仅设计/计划文档。
2. `test(ppt): add failing visual upgrade acceptance tests` — 新测试 + 更新旧断言（先跑出 RED 并归档 `red-tests.txt`）。
3. `feat(motion): extend timeline style contract and renderer for PPT v2` — motion-spec/engine 新字段/渲染 + 单测 GREEN。
4. `feat(ppt): implement v2 tokens, adaptive layouts, titles, metrics and motion schedule` — ppt-storyboard 实现 + 单测 GREEN。
5. `docs(ppt): add T-56 local evidence and self-check report` — 证据/报告/任务状态（T-56 待走查）。
（当前仓库自动推送 hook 生效：中间提交可用 `GIT_AUTO_PUSH_DISABLE=1`，最终验证后按仓库约定处理；不部署。）

## 任务映射 docs/16 AC1–AC8

| 任务 | 覆盖 AC | 主要测试/证据 |
| --- | --- | --- |
| Task 1 设计/计划 | AC1–AC8 映射 | 本文件 + 设计规格 |
| Task 2 失败测试 | AC1–AC6/AC8 RED | `ppt-visual-upgrade.test.mjs`、更新 `ppt-storyboard.test.mjs`、RED 日志 |
| Task 3 契约/引擎扩展 | AC4/AC5 渲染基础 | motion-spec/engine 单测、像素断言 |
| Task 4 模板 v2 实现 | AC1–AC6/AC8 | 几何/字号/标题/metric/时序/兼容/缓存断言 |
| Task 5 证据+回归+性能 | AC6/AC7/AC8 自检 | check/unit+integration/E2E、预览 PNG/帧/手机预览/before-after、8 类自检清单、性能数据 |
| Task 6 T-57 后续（不在本任务执行） | AC7 独立门禁 | deploy.sh 部署、线上真实项目 before/after 抽帧、独立美工走查 P0/P1 清零、产品验收、1 分钟样例 |

---

### Task 1: 设计规格与实施计划（已完成于本文件与设计文档）

**Files:**
- Create: `docs/superpowers/specs/2026-12-22-ppt-storyboard-visual-upgrade-design.md`
- Create: `docs/superpowers/plans/2026-12-22-ppt-storyboard-visual-upgrade-plan.md`

- [x] 落地 token 表、标题/metric 算法、布局/内容占比公式、compare 上下/并排、双风格、动效时间轴、缓存/性能/兼容与 AC 映射。

---

### Task 2: 先写失败测试（RED）

**Files:**
- Create: `tests/unit/ppt-visual-upgrade.test.mjs`
- Modify: `tests/unit/ppt-storyboard.test.mjs`
- Test: 同上

**测试步骤（先写断言，不写实现）：**
- [ ] **Step 2.1 写 AC1 字号测试**：对 9:16 1080p × steps/compare（含长文本）断言 `PPT_TOKENS` 导出、`title.style.fontSize>=64`、`eyebrow` 26–28、卡标题/步骤标题 `>=40`、详情/要点 `>=32`、footer `>=24`、badge 26–30、metric `>=56` 且 `unit`/`text` 含单位、核心 text 无 <32；720p 按 `PPT_CANVAS_SCALES['9:16']['720p']` 缩放断言。
- [ ] **Step 2.2 写 AC2 几何测试**：形态辅助函数从 timeline 元素几何计算 `headerBlockH`、`cardsBlockH`、`blockH`、卡内容占比（steps/compare 统一口径）；断言 9:16 1080p steps 4 步 `651<=blockH<=930`、5 步同、2/3 步 `>=512` 且 `<=930`、4 步单卡 144–168、内容占比 ≥75%；compare 9:16 上下堆叠（A.y+A.h < B.y）、VS 在两卡间、2/3/4 要点 `cardH=clamp(...)` ∈[240,360]、内容占比 ≥70%、底部空白 ≤30%；16:9/1:1 并排（A.x < B.x / 同 y）、自适应不走固定 642。
- [ ] **Step 2.3 写 AC3 测试**：steps 页标题 ≠ 第 1 步标题（含主题短语/回退用例）；compare 页标题 ≠ A 卡标题、含 `vs`、去「以前是/现在是」前缀（调用 `deriveComparePageTitle`）；metric 单位；字号阶梯 66/42/33/26 比值 ≥1.25；WCAG 对比度计算 `body/card`、`muted/bg` 等 ≥4.5。
- [ ] **Step 2.4 写 AC4 测试**：business token 值（背景/卡渐变/边框/强调/圆角 16–20/阴影）；A 中性/B 强调字段（fill/border/title/body/badge/tag/glow）与 VS；sketch 同几何/同字号（比较 business/sketch timeline 元素 x/y/w/h/fontSize 相同）但颜色/动画集/transition 不同；`style='auto'` → business。
- [ ] **Step 2.5 写 AC5 测试**：组内 stagger 0.15–0.4s；全部 hold ≥1.2s；steps `max(at+duration)<=7`；compare `<=5`；当前卡 shape activeFrom/activeTo 与下一卡衔接、rail 元素存在且 active 区间一致、最后一张 activeTo 到尾；连接线 kind arrow/line 且 `animation` path-draw/arrow-draw；VS 动画；`validateTimeline.ok`；rich exit fade；basic 仅简单动画；`validateTimeline` 仍通过。
- [ ] **Step 2.6 写 AC6 测试**：模板 × 3 比例 × 2 分辨率 × {长中文/中英数字混排/2–5 步/2–4 要点}；`validateTimeline.ok`、无 safe overlap、文本行宽高不溢出、步骤数/要点条数保留（含省略号保护）；更新旧 `ppt-storyboard.test.mjs` 的 1:1 720p 2 卡断言为保留全部 3 步（2 列网格/紧凑）并更新 compare divider 断言为 VS 徽标/风格差异；旧项目 `withPptStoryboards` 重新规划 v2、关闭/回退不变。
- [ ] **Step 2.7 写 AC8 测试**：`meta.templateVersion===2`；`motionTimelineKey` 对 templateVersion 1 vs 2 不同；元素数 steps ≤34、compare ≤22；引擎渲染扩展像素断言（下述 Step 2.8）。
- [ ] **Step 2.8 写引擎新样式测试**（可基于真实 Python 引擎 `--preview`，360×640 小图速度快）：构造合成 timeline 验证 `style.lineHeight`（行距变化/不溢出）、`fillEnd` 渐变（上下像素不同）、`border` 8 位 alpha/`borderWidth=0`、`shadow`/`glow` 改变周边像素、`activeBorder` 在 activeFrom..activeTo 出现、`bulletColor` 圆点像素、badge pill/border、metric `unit` 文本渲染；旧 fixture 仍确定性通过。
- [ ] **Step 2.9 运行 RED 并归档**：
  `node scripts/check.mjs`（pending: 可能新测试引用未导出符号会先模块报错）+
  `node --test tests/unit/ppt-visual-upgrade.test.mjs tests/unit/ppt-storyboard.test.mjs`
  记录失败输出到 `docs/reports/evidence/2026-12-22-ppt-visual-upgrade/red-tests.txt`（预期失败原因：`PPT_TOKENS` 未导出、新布局字号/几何/标题/时序不满足、引擎新字段无效果）。

---

### Task 3: `motion-spec.ts` + `motion-engine.py` 契约/渲染扩展（先让引擎与校验测试 GREEN）

**Files:**
- Modify: `backend/src/motion-spec.ts`
- Modify: `backend/engines/motion-engine.py`
- Modify: `tests/unit/motion-spec.test.mjs`（补 lineHeight 校验/旧 timeline 兼容断言）
- Modify: `tests/unit/ppt-visual-upgrade.test.mjs`（引擎样式部分）

**接口（精确）：**
- `MotionElementStyle` 追加可选：`lineHeight?: number; border?: string; borderWidth?: number; fillEnd?: string; shadow?: boolean; shadowColor?: string; shadowBlur?: number; shadowOffsetY?: number; glow?: string; glowBlur?: number; activeBorder?: string; activeBorderWidth?: number; bulletColor?: string; bulletInset?: number; unitFontSize?: number; shape?: 'circle' | 'pill';`
- `MotionElementBase` 追加可选：`unit?: string; activeFrom?: number; activeTo?: number;`
- `MotionTimeline.background` 追加可选 `glow?: { color: string; alpha: number; cx?: number; cy?: number; rx?: number; ry?: number }`；`meta.templateVersion?: number`。
- `validateTimeline` 文本行高：`lineHeight = fontSize * (Number(element.style?.lineHeight) || 1.35)`；校验 `style.lineHeight` 若提供需 `0.8 <= lh <= 2.0`；`activeFrom/activeTo` 若提供须有限且 `0 <= activeFrom <= activeTo`；不新增对旧 timeline 的拒绝。

**步骤：**
- [ ] Step 3.1 实现 motion-spec 类型与校验扩展，运行 `node --test tests/unit/motion-spec.test.mjs` 验证旧+新 GREEN。
- [ ] Step 3.2 实现 Python 引擎扩展（lineHeight/bullet/unit + shape 渐变/border/shadow/glow/active overlay + badge pill/border + active window/fade + background glow），缓存 key 覆盖新层；保持旧字段默认行为/像素不变。
- [ ] Step 3.3 运行 `node --test tests/unit/motion-engine.test.mjs tests/unit/underline.test.mjs tests/unit/ppt-visual-upgrade.test.mjs`（引擎样式断言 GREEN；PPT 布局断言仍 RED 直到 Task 4）。
- [ ] Step 3.4 提交（见提交拆分 3）。

---

### Task 4: `ppt-storyboard.ts` 模板 v2 实现（让 AC1–AC6/AC8 布局测试 GREEN）

**Files:**
- Modify: `backend/src/ppt-storyboard.ts`
- Test: `tests/unit/ppt-visual-upgrade.test.mjs`、`tests/unit/ppt-storyboard.test.mjs`

**导出/函数（精确）：**
```ts
export const PPT_STORYBOARD_VERSION = 2;
export const PPT_TOKENS = { ... } as const;
export const PPT_CANVAS_SCALES = { '9:16': {'720p':2/3,'1080p':1}, '16:9': {'720p':0.4,'1080p':0.6}, '1:1': {'720p':0.4,'1080p':0.6} } as const;
export function pptCanvasScale(ratio: Ratio, resolution: '720p'|'1080p'): number;
export function deriveStepsPageTitle(shot: Shot, steps: ExtractedStep[]): string;
export function deriveComparePageTitle(cards: ExtractedCompareCard[]): string;
export function derivePptMetric(template: PptTemplateId, counts: { steps: number; compare: number }): { value: number; unit: string; text: string };
```
- [ ] Step 4.1 落地 token/scale/标题/metric 辅助 + 新 `layoutPptFrame` 公共框架（margin/band/header/footer/title/metric/eyebrow）；保持 `scorePptTemplate`/`extractSteps`/`extractCompare`/`selectPptShots`/`withPptStoryboards` 行为不变（除新 timeline）。
- [ ] Step 4.2 实现 steps 布局（9:16 纵向 2–5 步自适应 + 5 步紧凑 + 当前卡 active/rail + 连接线 + 双风格 token；16:9 横排；1:1 单列/2 列网格），用统一 `wrapLines`/`addText` 保证换行/截断/行高盒高。
- [ ] Step 4.3 实现 compare 布局（9:16 上下堆叠 + VS 居中 + A/B 中性/强调 + 要点逐条 + bullet + tag/badge pill；16:9/1:1 并排 + 自适应高度；clamp 与内容占比/缩行保护）。
- [ ] Step 4.4 实现 `schedulePptTimings`（分组错峰 0.15–0.4s、steps≤7s、compare≤5s、hold≥1.2s、activeFrom/To、句首对齐与压缩、失败回退 null）与 timeline 组装（`meta.templateVersion=2`、background glow business、exit fade/transition、basic 简化）。
- [ ] Step 4.5 运行定向测试至 GREEN：`node --test tests/unit/ppt-visual-upgrade.test.mjs tests/unit/ppt-storyboard.test.mjs tests/unit/motion-spec.test.mjs tests/unit/motion-engine.test.mjs tests/unit/underline.test.mjs tests/unit/storyboard-motion.test.mjs`。
- [ ] Step 4.6 提交（见提交拆分 4）。

---

### Task 5: 本地证据、回归与性能（实现方自检，不等于通过）

**Files:**
- Create: `docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`（脚本 + JSON + PNG + 抽帧 + 手机 390 预览 + before/after + 自检清单）
- Create: `docs/reports/test/2026-12-22-ppt-visual-upgrade.md`
- Modify: `docs/06-task-list.md`（T-56 状态改为实现/自检完成、待 T-57 独立美工走查与验收）

**步骤：**
- [ ] Step 5.1 编写证据生成脚本（如 `scripts/ops/t56-ppt-visual-evidence.mjs`，可复用 `planPptStoryboard`/`renderTimelinePreview`/`validateTimeline`/Python 引擎）：
  - timeline 断言输出 JSON（字号/几何/内容占比/标题/metric/时序/缓存 key/模板版本）；
  - 预览 PNG：`9:16/16:9/1:1 × 720p/1080p × steps/compare × business/sketch` 关键组合（长文本/2–5 步/2–4 要点）；
  - 1080p 9:16 steps/compare 真实渲染帧 ≥3 帧（入场中/稳定/退场或转场），用 `motion-engine.py` 抽指定时间点 PNG（入 0.8s/稳定 ~mid/退场 duration-0.15s）；
  - 手机 390 宽预览关键帧（用 Pillow/ffmpeg 等比缩放到 390 宽或裁切）；
  - before/after：before 使用 `data/bench-steps-1080.json`（旧模板 timeline）与现有 `docs/reports/evidence/2026-12-21-t50b/` 旧预览/抽帧（只读引用/复制），after 用新实现本地渲染；不改用户项目。
- [ ] Step 5.2 运行 `node scripts/check.mjs`、定向新/更新测试、全量 `npm test`（unit+integration）并把真实输出归档。
- [ ] Step 5.3 运行相关 E2E：`E2E=1 node --test tests/e2e/render.test.mjs tests/e2e/storyboard-motion.test.mjs`（必要时加 `driver-storyboard.test.mjs`），从 30s 任务日志读取 `分镜动画` 耗时；若 30s E2E 未体现 1080p 分镜阶段，另跑本地 30s/1080p 分镜基准脚本（只读/临时数据）。
- [ ] Step 5.4 性能：旧/新 11.5s 1080p 样本真实引擎渲染耗时对照；30s 分镜实测 ≤90s；60s 用同口径元素/帧数外推并说明；若超阈值先按设计 §8 优化并回报，不静默放宽。
- [ ] Step 5.5 按 `visual-design-review` 8 类清单逐项写实现方自检（主题/字体/间距/按钮（本任务无 UI 按钮→说明不适用）/交互状态（开关回归）/响应式/视觉内容与动效/一致性与细节），列问题/修复；**不写「通过」自签，明确通过结论留产品经理/独立评审 worker 在 T-57 走查**。
- [ ] Step 5.6 提交证据/报告/任务状态（见提交拆分 5），确认 `git status` 无 `data/`/`.tools/`/临时文件。

---

### Task 6: T-57 后续（不在本任务执行）

- 部署：`scripts/ops/deploy-d1.sh`/`deploy_repo`（按 T-57 流程）；health/bootstrap/版本复验。
- 线上真实项目：新建或重生成 `prj_9f405b81f3`（含 ppt-steps + ppt-compare-cards），只读抽帧 before/after；手机 390 预览；1 分钟样例更新。
- 独立美工走查：由产品经理或独立评审 worker 按 `visual-design-review` 8 类清单 + AC1–AC8 走查；P0/P1 清零并签字；P2 记已知差距。
- 产品验收与 Go/No-Go；若退回 IT 修复复验循环至通过。
