# PPT 分镜升级校验（2026-12-25 / 收尾 2026-12-28 / v3.2 2026-12-29）

本目录保存 devflow-ai PPT 分镜视觉升级（`PPT_STORYBOARD_VERSION = 3`）的 before/after 真实渲染对比、试跑截图与自检记录。2026-12-28 v3.1 打磨新增 `v31/` 子目录（5 模板 × 4 画幅 × 2 风格真实渲染与联系表，见 §6）；2026-12-29 v3.2 边界修复新增 `v32/` 子目录（48 core + 20 boundary = 68 真实渲染与 v31 逐字节对照，见 §7）；`before/`、`after/`、`v31/` 历史证据原样保留，未覆盖。

- 检查点提交：`1f58abb wip(ppt): design upgrade + research/trials checkpoint`（前一个 PPT worker 的未提交成果先落盘）。
- 收尾提交：在本文件生成后追加的 `feat(ppt): finalize v3 visual upgrade, after renders, tests and research report`（以 `git log` 为准）。
- 分支/worktree：`ym1623/arrowworm`（`arrowworm` worktree）；未 push、未部署（`devflow.codit.top` 仍 530）。
- 调研报告：`docs/research/2026-12-25-ppt-github-projects.md`（86 个入表仓库 / L2 16 个试跑目录）。

## 1. before / after 渲染结果与对应关系

统一口径：`planPptStoryboard(...)` → `motion-engine.py --preview --font-file C:/Windows/Fonts/msyhbd.ttc --width 1080 --height 1920 --fps 25 --time 10.32`（统一采样稳定态 `time = min(duration - 0.15, max(0.5, duration * 0.86))`，本组 fixture 均为 10.32s；720p 为 720×1280，16:9 为 1920×1080，1:1 为 1080×1080）。

| 场景 key | before（v2，2026-12-25T09:18:29Z） | after（v3，2026-12-28T06:34:36Z） | 主要变化 |
| --- | --- | --- | --- |
| `steps-4-9x16` | `before/steps-4-9x16.png`（ppt-steps，33 元素，旧提取成 5 卡，字体 26–66） | `after/steps-4-9x16.png`（ppt-steps，29 元素，4 卡，字体 24–66，卡片 968×164） | 4 步正确成 4 卡；卡高/内边距/间距按 v3；标题无孤字；当前卡高亮跟随标题；下划线 5px |
| `compare-4-9x16` | `before/compare-4-9x16.png`（v2 只有 2 模板，compare 文本被 **ppt-steps** 2 卡承接） | `after/compare-4-9x16.png`（**ppt-compare-cards**，21 元素，A/B 上下堆叠 + VS，字体 24–66） | 新 compare 模板：页标题「做内容全靠灵感 vs 用固定流程」，A 卡「做内容全靠灵感/以前」、B 卡「用固定流程/现在」，P1 修复 |
| `metrics-4-9x16` | before `planned=false`（v2 无此模板，无 PNG） | `after/metrics-4-9x16.png`（**ppt-metrics**，25 元素，2×2 指标卡，字体 24–88） | 新增关键数据模板：38%/45%/5 条/40 分钟，数值+单位分字号，01–04 pill、accent bar |
| `quote-9x16` | `before/quote-9x16.png`（被 ppt-steps 2 卡承接） | `after/quote-9x16.png`（**ppt-quote**，14 元素，字体 24–120） | 新增金句模板：大引号、超大金句、辅助句/署名、强调线 |
| `matrix-4-9x16` | before `planned=false`（v2 无此模板，无 PNG） | `after/matrix-4-9x16.png`（**ppt-matrix**，25 元素，2×2 象限卡，字体 24–66） | 新增四象限矩阵模板：高流量高信任/高流量低信任/低流量高信任/低流量低信任 |
| `steps-4-16x9` | `before/steps-4-16x9.png`（ppt-steps，30 元素，5 卡，字体 19–53） | `after/steps-4-16x9.png`（ppt-steps，26 元素，4 卡，字体 19–53） | 16:9 横向 4 卡，等宽 342px 级卡片；间距/留白按 0.8 缩放 |
| `compare-4-16x9` | `before/compare-4-16x9.png`（ppt-steps 2 大卡） | `after/compare-4-16x9.png`（ppt-compare-cards，21 元素，A/B 左右并排 + VS） | 16:9 对比改左右并排、自适应高度、VS 圆环 |
| `steps-4-1x1` | `before/steps-4-1x1.png`（ppt-steps，30 元素，5 卡，字体 19–53） | `after/steps-4-1x1.png`（ppt-steps，26 元素，4 卡 2×2，字体 19–53） | 1:1 方图 2×2 卡片布局 |
| `compare-4-1x1` | `before/compare-4-1x1.png`（ppt-steps 2 大卡） | `after/compare-4-1x1.png`（ppt-compare-cards，21 元素，A/B 左右并排） | 1:1 对比并排 + VS |
| `steps-4-9x16-720p` | `before/steps-4-9x16-720p.png`（ppt-steps，33 元素，字体 17–44） | `after/steps-4-9x16-720p.png`（ppt-steps，29 元素，字体 16–44） | 720p 同层级等比缩放，字号下限与安全区保持 |
| `steps-5-9x16` | `before/steps-5-9x16.png`（ppt-steps，33 元素，5 卡，字体 26–66） | `after/steps-5-9x16.png`（ppt-steps，34 元素，5 卡紧凑，字体 26–66） | 5 步紧凑：卡高 142–150、间距 8–12、内边距 16–20，字号不缩 |
| `contact-sheet.jpg` | `before/contact-sheet.jpg`（9 张 PNG 联系表） | `after/contact-sheet.jpg`（11 张 PNG 联系表） | before 保留未覆盖；after 新增 metrics/quote/matrix 与真实 compare |

时间线 JSON：`before/timelines/<key>.json`（9 份）与 `after/timelines/<key>.json`（11 份）；逐场景元素数/字号/卡片/入场结束/hold/渲染耗时见 `before/render-summary.json` 与 `after/render-summary.json`。

### 渲染命令与实测耗时

```powershell
# after（最终代码，2026-12-28 实测）
node docs/review/ppt-upgrade-2026-12-25/render-upgrade-fixtures.mjs --phase=after
# 输出：11/11 planned，5 模板；wall ≈ 7.69s；11 次 motion-engine preview 合计 6.61s（单张 525–681ms）
# 脚本内部调用：.tools/pyenv/Scripts/python.exe backend/engines/motion-engine.py --timeline <tmp> --preview <png> --width ... --height ... --fps 25 --font-file C:/Windows/Fonts/msyhbd.ttc --time 10.32
# 联系表：Pillow 生成 1760×1380 contact-sheet.jpg

# before 为既有产物（templateVersion=2，2026-12-25T09:18:29Z，原样保留，未用 v3 重跑覆盖）
```

- 说明：本 worktree 初始没有 `.tools/`（被 `.gitignore` 忽略），运行时从兄弟 worktree 建立本地 junction（不进入 git）；`render-upgrade-fixtures.mjs` 的 `PY` 自动发现 `.tools/pyenv/Scripts/python.exe`。
- 说明：`before` 中 `metrics-4-9x16`/`matrix-4-9x16` 为 `planned=false`（v2 无此模板），`quote-9x16`/`compare-4-*` 在 before 均落到旧 `ppt-steps`；after 均已由 v3 正确模板承接。

## 2. 改了什么

### 2.1 代码（检查点已包含主体，收尾补充最小修复）

- `backend/src/ppt-storyboard.ts`（相对基线 `2418b82` +1149 行）：`PPT_STORYBOARD_VERSION` 2→3；`PPT_TEMPLATES` 由 2 个扩为 5 个（`ppt-steps`、`ppt-compare-cards`、`ppt-metrics`、`ppt-quote`、`ppt-matrix`）；新增指标/金句/矩阵提取器与评分、标题去重与无孤字换行、统一 `PPT_TOKENS`、metrics/quote/matrix 版式构建与入场调度、compare A/B 去重与 VS 圆环、steps 5 步紧凑/激活窗口逻辑。
- `backend/engines/motion-engine.py`：下划线强调按 glyph bbox 下移 **5px**（线高 3px）；盒子过紧时仅回退到 ≥2px 且不越出元素框，避免旧版 2px 贴字与越界。
- 共享小改（`startsWith('ppt-')` 泛化 + 标签）：
  - `backend/src/illustration.ts`、`motion-spec.ts`、`pipeline.ts`、`storyboard-motion.ts`、`types.ts`：支持 `ppt-metrics`/`ppt-quote`/`ppt-matrix`；`PlanItem.kind`/`StoryboardKind` 类型扩展；PPT 预览回传、手绘回退与标签判断按前缀泛化。
  - `frontend/public/js/views/project/illustrations.js`：新增 3 个中文标签（关键数据/金句观点/四象限矩阵）。
- 测试：
  - `tests/unit/ppt-storyboard.test.mjs`、`tests/unit/ppt-visual-upgrade.test.mjs`、`tests/integration/ppt-storyboard.test.mjs`：模板列表/版本号更新为 v3/5 模板（前 worker 已改）。
  - 收尾修复：`vs-ring` 装饰环补 `fontSize: frame.fonts.compareBadge`，满足 T-56 AC1 对 `kind: 'badge'` 字号 26–30 的断言（不改变视觉，环无文字）；`tests/integration/ppt-storyboard.test.mjs` 的 `prepareData` 在环境无第二张背景图时自动用 ffmpeg 生成 `bg-paper.png`（干净 worktree 下自定义上传用例不再依赖预置运行时 data）；`tests/unit/underline.test.mjs` 合成用例盒高 41→46、断言 gap 2px→5px，匹配 P2-2 新契约；`tests/unit/t57-active-handoff.test.mjs` 将旧「next.activeFrom == card.activeTo」改为 P2-1 新契约（next.activeFrom 在 next badge 之后、title 之前，交接空窗 ≤0.65s，避免给下一张空卡提前高亮）。

### 2.2 证据与脚本

- `docs/review/ppt-upgrade-2026-12-25/render-upgrade-fixtures.mjs`：可重复渲染 11 场景（before/after 同口径），输出 PNG/时间线/联系表/`render-summary.json`；本次未改动脚本逻辑。
- `docs/review/ppt-upgrade-2026-12-25/runs/**`：14 个 L2 试跑目录的截图/产物（25 个 PNG），用于调研报告证据。
- `docs/research/data/ppt/**`：搜索 29 个结果文件（去重 1,642 候选）、91 条 meta/readme（86 成功 + 5 失败日志）、16 个 L2 run 目录、6 个 `run-*.mjs` 试跑脚本、`curated.json`/`meta-summary.*`。原为 `.gitignore` 的 `data/` 规则忽略，检查点用 `git add -f docs/research/data/ppt` 纳入；未提交 node_modules/克隆仓库/临时目录。
- `docs/research/2026-12-25-ppt-github-projects.md`：86 仓库总表、L0/L1/L2 统计、16 个 L2 实测结果与重试说明、Top 5、许可注意、v3 落地映射。
- 本 README（含 v3 新模板/设计规则说明）。

### 2.3 v3 新模板与设计规则摘要（补充 `docs/16` 未覆盖部分）

- **设计 token（`PPT_TOKENS`）**：business（深色 `#14161A` + 暖橙 `#FF5A3C`）与 sketch（纸感 `#F6EFE0` + `#C2410C`）两套色板；正文对比度 business ≥7:1、全部 token 组合 ≥4.5:1；字号阶梯 display 66 / cardTitle 42 / body 33 / eyebrow 26 / badge 28 / footer 24 / metric 60（模板内数值 88、单位 38、标签 33）；内容带 y=430–1360（高 930）、左右边距 56；圆角 16–24、阴影/辉光/动效时长集中管理。
- **画幅缩放**：9:16 = 1（1080p）/ 0.667（720p）；16:9 与 1:1 = 0.8（1080p）/ 0.533（720p）。
- **`ppt-metrics`**：2×2 指标卡（9:16；其余画幅自适应），大数值 88px + 单位 38px 拆分字号，语义标签 33px，01–04 编号 pill、accent bar，count-up/错峰入场，入场 ≤6s、最后元素 hold ≥1.2s。
- **`ppt-quote`**：金句卡（大引号 glyph 132px 基准、金句基准 84px 自适应 3 行内、辅助句/署名、强调线），文本 ≤42 字。
- **`ppt-matrix`**：2×2 象限卡（标题+说明、编号 pill、accent bar），四类条目抽取。
- **步骤/对比共通**：标题按短语边界换行且不留 1 字孤行；卡片标题带强调下划线（下方 5px、线高 3px）；steps 当前卡高亮在自身标题入场时点亮（`activeFrom = starts[i] + 3*stagger`，rails 同步），持续覆盖本卡标题/详情入场并在下一张卡开始入场时交接（`activeTo = next.at`），不再出现空高亮框。

## 3. 视觉与测试自检结论

### 3.1 独立基线 P1/P2 修复确认（目检 after 原图 + 时间线核对）

| 基线问题 | after 证据 | 结论 |
| --- | --- | --- |
| **P1-1** `ppt-compare-cards` 页标题/A-B 卡标题均重复（`对比：做内容 vs 做内容`，A/B 卡都叫「做内容」） | `after/compare-4-9x16.png`：页标题「做内容全靠灵感 vs 用固定流程」；A 卡「做内容全靠灵感」（tag「以前」、A 徽标）；B 卡「用固定流程」（tag「现在」、B 徽标）；中间 VS 圆环。`after/timelines/compare-4-9x16.json` 中卡片标题分别不同，无 `X vs X`。16:9/1:1 同样去重。 | **已修复** |
| **P2-1** steps 当前卡高亮早于内容出现（空高亮框约 0.4–0.6s） | `after/timelines/steps-4-9x16.json`：card-1 at 0.4 / badge 0.8 / title 1.0 / `activeFrom=1.0`；card-2 at 1.45 / badge 1.85 / title 2.05 / `activeFrom=2.05`（与 step-title 同步，晚于 badge）；`activeTo` 覆盖自身 title/detail 入场（如 card-2 detail 2.25+0.25=2.5 ≤ activeTo 2.98）。`after/steps-4-9x16.png` 10.32s 采样只高亮当前第 4 卡，无空框。 | **已修复**（下一张高亮与上一张交接间有约 0.6s 无高亮入场窗口，属预期） |
| **P2-2** 卡片标题下划线距字底约 2px 过近 | `motion-engine.py` 改为 glyph bbox 下 5px、线高 3px；单测 `underline.test.mjs` 合成用例实测 `underlineTop = textBottom + 5`；`after/steps-4-9x16.png` 与 720p 图目标题/步骤标题下划线均有清晰留白、不压字。 | **已修复** |

### 3.2 新模板/版式目检（逐张查看 after 原图；16:9/1:1/720p 对照 before）

- 全 11 张 after 均已查看（`steps-4-9x16`、`compare-4-9x16`、`metrics-4-9x16`、`quote-9x16`、`matrix-4-9x16`、`steps-4-16x9`、`compare-4-16x9`、`steps-4-1x1`、`compare-4-1x1`、`steps-4-9x16-720p`、`steps-5-9x16`）并核对 `after/contact-sheet.jpg` 与 `before/contact-sheet.jpg`。
- 无文本溢出卡片/画布、无元素遮挡、无 1 字孤行；标题/eyebrow/页脚/徽标/正文层级清晰；business 深色+暖橙风格统一，A 中性/B 强调对比明确；metrics/quote/matrix 新版式信息主次清楚。
- 如实记录的非阻塞观察：
  1. 9:16 4 步 fixture 每步详情最长约 48 字，超出单行预算时按 T-60/R-06 规则以省略号截断（`after/steps-4-9x16.png` 卡 1/2/4 详情末尾 `…`；16:9/1:1 与 720p 同样走单行预算）；这是有意守卫，不属溢出，但若产品要求全文展示需允许详情 2 行并重新校验卡高/内容占比。
  2. 5 步 fixture 的第 5 步原文仅「每周检查结果持续迭代」，抽取后标题与详情相同（`after/steps-5-9x16.png`）；before 亦如此，非本轮回归。
  3. 16:9/1:1 compare 的 A 卡 4 条要点、B 卡 3 条要点，卡片按内容自适应故 A 卡略高于 B 卡（顶部对齐、VS 居中）；符合自适应高度约束，视觉可接受。
  4. quote 页脚与金句署名行文字相同（「别再用灵感做内容了 · 金句」），仅为样例 fixture 的 title/purpose 组合导致，非布局问题。

### 3.3 实际测试输出摘要

- `node scripts/check.mjs` → `✓ 94 modules parse`（exit 0）。
- PPT 相关测试（`ppt-review-fixes`、`ppt-storyboard` unit、`ppt-visual-upgrade`、`t60-ppt-title-wrap`、`t60-p1-fixes`、`underline`、`t57-active-handoff`、`ppt-storyboard` integration）→ **55 tests / 55 pass / 0 fail / 0 skipped**。
- `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` 默认并发 → 334 tests / 317 pass / 15 fail / 2 skipped；13 个失败为并行起多个 server 时启动超时（`server did not respond`，含 avatar/lip-sync/health-cache 等），单独串行复跑均通过；2 个失败为旧 P2 契约测试（已更新后通过）。
- 串行全量：`node --test --test-concurrency=1 "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` → **334 tests / 331 pass / 1 fail / 2 skipped / 0 cancelled**（总耗时 573.8s）。唯一剩余失败：`tests/integration/lip-sync-health.test.mjs:192` 断言 `boot.health.storyboard.templates.length === 2`，现为 5（PPT v3 新增 3 模板导致的陈旧断言）。该文件属口型测试边界（任务要求不改口型/数字人测试），本次未改；需由口型/负责人把该行期望改为 5（或引用 `PPT_TEMPLATES.length`）。
- 2 个 skipped 与本次改动无关：`postject is not installed`（便携打包单测）、`POSIX signal semantics`（Windows 不适用）。
- 全量默认并发失败的另一部分原因：本机并行运行多个 integration server 时 Python/PowerShell 启动争用，串行即可通过；非 PPT 逻辑回归。

## 4. 已知差距与风险

1. **未部署、未 push**：`devflow.codit.top` 仍 530；按任务要求只留本地分支提交，无线上 after 验证。
2. **未跑 E2E / 成片渲染**：`tests/e2e/*` 与真实 30s/60s 成片未在本轮运行；无 GPU/Docker 与模型权重（Wav2Lip 等）限制，AC7 的「部署后真实样例」与 AC8 成片耗时未复测。
3. **无 LibreOffice / Office / Pandoc**：未验证原生 PPTX 导出/Office 排版；调研中的可编辑 PPTX 方案仅以 `pptx-preview` + `python-pptx` 读回验证，且 PptxGenJS 原始 zip 在 `pptx-preview` 为 0 页需归一化。
4. **new templates 画幅覆盖**：after 脚本只对 metrics/quote/matrix 渲染了 9:16 1080p；16:9/1:1 的新模板版式由单测矩阵覆盖，未单独出 after 图/联系表。（**v3.1 已补齐** `v31/` 5 模板 × 4 画幅 × 2 风格真实渲染，见 §6）
5. **before/after 变量不完全单一**：before 为 v2 实际产物（原样保留），after 为 v3；对比同时反映模板选择/内容提取升级（如 compare 在 before 落到 ppt-steps、steps 4 步在 before 被拆成 5 卡），这是本次升级目标的一部分，但不构成仅视觉单变量 A/B。
6. **lip-sync-health 陈旧断言**：见 §3.3，需 1 行更新；未在本次修改。
7. **DSH 文件保护**：本 worktree 内图片/部分文本用外部工具读取可能被 `%TSD-Header-###%` 加密（PowerShell 复制到 `%TEMP%` 的副本可能被延迟加密，Python 读工作区文本也可能拿到密文）；本次图片用 `read_image` 直接读取工作区原图核实、文本编辑用 Node/PowerShell/.NET。复现时若遇读取失败需按环境说明用 Node/PowerShell 复制/直接读取。
8. **`docs/16-ppt-storyboard-visual-upgrade.md`** 未改动（仍为 v2 主 spec 文字），v3 新模板/规则记于本 README §2.3 与调研报告 §6；PM 合并 `docs/06-task-list.md` 时可按需同步。（**v3.1 已同步更新 docs/16 为 v3/v3.1 真实规则，见 §6**）

## 5. 关键文件清单

- after：`after/*.png`（11）、`after/timelines/*.json`（11）、`after/contact-sheet.jpg`、`after/render-summary.json`
- before：`before/*.png`（9）、`before/timelines/*.json`（9）、`before/contact-sheet.jpg`、`before/render-summary.json`
- 渲染脚本：`render-upgrade-fixtures.mjs`
- 试跑证据：`runs/<repo>/*.png`（14 目录）
- 调研报告：`../../research/2026-12-25-ppt-github-projects.md`
- 原始数据：`../../research/data/ppt/**`

## 6. v3.1 打磨（2026-12-28，基于 main `2cf38ed`，分支 `ym1623/snakehead`）

本轮只解决上轮美工走查/独立复核列出的 PPT P2 与证据缺口，不推翻 v3 结构；`before/`、`after/` 历史证据未覆盖。

### 6.1 修复项对照
| 来源问题 | 修复 | 证据 |
| --- | --- | --- |
| **P2-1 / V-P2-1** steps 长详情单行截断（卡 1/2/4 末尾 `…`） | 新增 `wrapPptDetailLines`：详情最多 2 行、按标点/短语均衡、不断行标点开头、禁止 1 字尾行，仅 >2 行才回退省略；9:16 4/5 步在 2 行放不下时进入 dense 模式（标题 lh 1.2、详情 lh 1.35、gap 8、内边距下限 12px、卡片按内容自适应并在内容带内铺满）；16:9/1:1 详情改用卡片内全宽（16:9 详情 24/16px，1:1 26/18px） | `v31/steps-4-9x16-1080p-*.png`（卡高 176/176/131/176）、`v31/steps-5-9x16-1080p-*.png`（173/173/128/173/75）、`steps-4-{16x9,1x1}-*.png`、720p 同；单测 `ppt-v31-polish.test.mjs` 断言 4 步/5 步/16:9/1:1/720p 详情 2 行内完整、无 `…`、无孤字、不越卡片/页脚/字幕 |
| **P2-2 / V-P2-2** quote 辅助句在署名之后、页脚与署名重复 | 卡内阅读顺序改为 金句 → 强调线 → 辅助句（muted）→ 署名/出处；footer 与署名来源同文案时不再渲染（fixture 仅保留卡内署名）；通用 `pushFooterIfDistinct` 对页标题/署名去重 | `v31/quote-*-{business,sketch}.png`；单测断言 quote-text < quote-support < quote-attribution、footer 不存在、全页无重复文本 |
| **P2-4 / V-P2-4** 5 步第 5 步标题=详情「每周检查结果持续迭代」 | `extractSteps` 在 detail 与 title 相同且无剩余独立子句时标记 `detailHidden`；布局不渲染重复 `step-detail-5`，保留标题与徽标；有独立子句仍显示详情 | `v31/steps-5-9x16-1080p-business.png` 卡 5 仅标题；`v31/steps-5-9x16-1080p-sketch.png` 同；单测断言 `step-detail-5` 不存在、其余 4 步详情完整 |
| **P2-2/P2-3 / V-P2-3** 新模板仅 9:16 business 有图、缺 sketch/多画幅证据 | 新增 `render-v31-fixtures.mjs`：5 模板（steps-4 / steps-5 / compare / metrics / quote / matrix）× 4 画幅（9:16 1080p、9:16 720p、16:9 1080p、1:1 1080p）× 2 风格（business、sketch）= **48 张**真实渲染，输出 PNG + timelines + 10 张联系表 + `render-summary.json` | `v31/` 全量证据（见 §6.2） |
| 目检新发现 | ① matrix 1:1 标题换行产生 1 字孤行「高流量高信 / 任」→ 标题改用 `wrapPptTitleLines` 均衡为「高流量 / 高信任」；② 5 步 16:9 标题单行截断且放宽后出现「再搭好脚本框 / 架」孤字 → 标题预算 2 行 + 步骤标题统一均衡换行；③ metrics 标签 / matrix 说明改用 `wrapPptDetailLines` 均衡 | 重渲染后 `v31/matrix-4-1x1-*`、`v31/steps-5-16x9-*` 已复查 |

### 6.2 v31 渲染证据清单与耗时
- 输出：`v31/<key>.png`（48）、`v31/timelines/<key>.json`（48）、`v31/contact-sheets/*.jpg`（10：8 张按 `style-ratio-resolution` 分组各 6 模板 + `all-business` / `all-sketch` 各 24 模板）、`v31/render-summary.json`。
- key 规则：`<steps-4|steps-5|compare-4|metrics-4|quote|matrix-4>-<9x16|16x9|1x1>-<1080p|720p>-<business|sketch>`。
- 命令：`node docs/review/ppt-upgrade-2026-12-25/render-v31-fixtures.mjs`
- 实测（`v31/render-summary.json`，generatedAt `2026-12-28T08:24:36Z`）：48/48 渲染成功、0 失败、0 invalid；wall **32733ms**；48 次 `motion-engine.py --preview` 合计 **26562ms**（单张 472–695ms，平均 553ms）；48 PNG 合计 ≈4.0MB，10 张联系表 ≈1.44MB。
- 汇总不变量：`templateMatches` 48/48、`duplicateTexts` 0、`truncatedSteps` 仅 `steps-5-{16x9,1x1}` 4 张（见 §6.4 已知边界）。

### 6.3 目检结论（真实渲染，Node 复制到 `%TEMP%\ppt31-review\` 后 `read_image`）
- 已看联系表：`business/sketch × {9x16-1080p, 9x16-720p, 16x9-1080p, 1x1-1080p}` 共 8 张分组表；另抽看原图：`steps-4-9x16-1080p-business`、`steps-5-9x16-1080p-business`、`steps-4-16x9-1080p-business`、`steps-5-16x9-1080p-business`、`steps-4-1x1-1080p-business`、`steps-5-1x1-1080p-business`、`compare-4-16x9-1080p-business`、`compare-4-1x1-1080p-business`、`quote-9x16-1080p-business`、`quote-16x9-1080p-business`、`metrics-4-1x1-1080p-business`、`matrix-4-1x1-1080p-business`、`matrix-4-9x16-1080p-sketch` 等。
- 通过项：
  - 9:16 4 步与 5 步：fixture 详情全部 2 行内完整（卡 1/2/4 两行、卡 3 一行），无 `…`、无 1 字孤行、无重叠；5 步卡 5 仅标题且高亮态正常；末卡底 1338 < 字幕安全线 1341，无页脚遮挡。
  - 16:9 / 1:1 / 720p 4 步：详情 2 行完整、字号达 floor、卡片不溢出、页脚不重叠；1:1 2×2、16:9 横排布局保持。
  - quote：金句→辅助句→署名顺序正确，页脚已去重；9:16 三行内金句、大引号、强调线视觉保持；16:9/1:1/720p 金句单行完整。
  - metrics/matrix：16:9 与 1:1 单行 4 卡可读、数值/单位/标签不重叠；matrix 1:1 标题均衡为 3+3 无孤字；9:16 2×2 结构不变。
  - sketch：纸感底 + 墨描边、无阴影，文字对比清晰；与 business 在色板/动效上可区分。
- 目检发现（已修并重渲染）：matrix 1:1 标题 1 字孤行；5 步 16:9 标题单行截断/孤字；metrics 标签与 matrix 说明窄列换行风险（统一均衡换行）。
- 已知非阻塞边界：5 步 fixture 在 16:9/1:1 额外画幅为 5 窄列（卡宽 342 / 321px），详情 27–31 字超过 2 行按策略省略；1:1 5 步标题单行预算下超长会省略（`v31/steps-5-16x9-*`、`v31/steps-5-1x1-*` 的 `stepDetails[].truncated` 为 true，无溢出/重叠）。9:16 紧凑主场景不受影响。

### 6.4 测试与文档同步
- 新增 `tests/unit/ppt-v31-polish.test.mjs`（6 项：9:16 4/5 步 2 行详情；16:9/1:1 1080p+720p 2 行详情；5 步 title=detail 去重；quote 顺序/去重；5 模板 × 6 画幅 × 2 风格 validate/无孤字/无卡片重叠/无重复文本；dense token）。
- 更新既有 PPT 测试仅针对 v3.1 新契约：`ppt-storyboard.test.mjs` 步骤详情数按 `detailHidden` 计算；`ppt-visual-upgrade.test.mjs` `stepGeometry` 允许重复详情隐藏、AC6 详情数按非重复步骤计算。
- `docs/16-ppt-storyboard-visual-upgrade.md` 已同步为当前 v3/v3.1 真实规则（5 模板、token、画幅缩放、sketch、2 行详情/dense、quote/5 步策略、动效/安全区、已知边界）。
- 验证输出见本次交付回报（实际命令输出）；`docs/06-task-list.md` 按任务边界未改，留 PM 合并。

### 6.5 未解决/风险
- 未 push、未部署；未跑 E2E/30s/60s 成片与线上抽帧（环境与任务边界）。
- 无 LibreOffice/Office/Pandoc，未验证原生 pptx 导出。
- 5 步 16:9/1:1 额外画幅省略见 §6.3；如需该场景全文展示需产品确认改 5 列布局/字号上限。
- 沿用上轮已知：`tests/integration/lip-sync-health.test.mjs` 旧模板数断言属口型测试边界，未改。


## 7. v3.2 边界修复（2026-12-29，T-68，基于 main `85e9105`，分支 `ym1623/ppt-v32`）

本轮只关闭 v3.1 遗留的两个 PPT 边界（独立复核 `REPORT-phase2-v31.md` §5 P2-1 与 5 步 16:9/1:1 详情省略），保持 v3/v3.1 结构、quote/5 步去重与旧 48 项证据不回退；`before/`、`after/`、`v31/` 历史证据未覆盖。

### 7.1 修复项对照
| 来源问题 | 修复 | 证据 |
| --- | --- | --- |
| **Phase B P2-1** 9:16 4/5 步极长详情（28–42 字/条）回退为单行 + `…` | `wrapPptDetailLines` 行数上限扩至 3 行（`maxLinesExtreme=3`，旧 `maxLines=2` 调用不变）；9:16 在 v3.1 dense 2 行仍放不下时进入 v3.2 extreme 路径：详情 lh 1.3→1.2、标题 lh 1.2、gap 6→4、内边距下限 8→5px、详情字号 33→22→16px 逐级（720p 按画幅缩放），最多 3 行均衡换行，仅 >3 行才末尾省略；每卡按内容高度铺满内容带；详情新增短语保护（不拆「完播率/可执行/表现好的/每个/具体人群」等） | `v32/long4|long5|long40|long405-9x16-{1080p,720p}-{business,sketch}.png`（各 4 条详情均 2 行完整、字号 33/22px、无 `…`/孤字/标点开头/溢出）；`v32/contact-sheets/boundary-long-*.jpg`；单测 `ppt-v32-boundaries.test.mjs` |
| **5 步 16:9/1:1 详情省略** 5 窄列（342/321px）27–31 字详情超 2 行被省略；1:1 标题单行截断 | 16:9 保持 5 列，5 步详情预算升至 3 行并自适应字号（1080p 24→21px、720p 16px），worker fixture 24px 3 行完整、29–35 字 extreme5 23px 3 行完整；1:1 保持 3×2 网格，启用紧凑 token（标题 32/21px 两行预算、详情 24/16px 起自适应、padX 12/8px、gap 3/2px、padY 下限 5/3px），第 5 步标题两行完整不再省略 | `v32/steps-5-16x9-1080p-*`、`v32/steps-5-1x1-1080p-*`（详情 3 行完整、字体 24px、卡高 239/149px）；`v32/extreme5-{16x9,1x1}-1080p-*`（详情 3 行完整、字体 23px、第 5 步标题 2 行完整）；`v32/contact-sheets/boundary-extreme-*.jpg` |
| **真实渲染证据 + 旧证据对照** | 新增 `render-v32-fixtures.mjs`：48 项 v3.1 core 复跑 + 20 项 v3.2 boundary（long4/long5/long40/long405 × 9:16 1080p/720p × 双风格 = 16；extreme5 × 16:9/1:1 1080p × 双风格 = 4）；输出 PNG/timeline/14 联系表/`render-summary.json`/`v31-compare.json`；逐详情 `lines/text/w/overflow/orphan/badLineStart/complete` 与安全区/卡片重叠/页脚/去重/标题断言 | `v32/` 全量；**44/48 core PNG 与 timeline 与 `v31/` 逐字节一致**，仅 4 项 5 步 16:9/1:1 按预期变化（见 §7.2） |
| **文档/测试** | 新增 `tests/unit/ppt-v32-boundaries.test.mjs`（5 项）；`docs/16` 同步 v3.2 规则/token/AC/新边界；`docs/06` 未改（PM 验收后更新） | 见 §7.4 |

### 7.2 v32 渲染证据清单与耗时
- 输出：`v32/<key>.png`（68 = 48 core + 20 boundary）、`v32/timelines/<key>.json`（68）、`v32/contact-sheets/*.jpg`（14 = 8 分组×6 + 4 boundary 分组 + `all-business`/`all-sketch` 各 24 core）、`v32/render-summary.json`、`v32/v31-compare.json`（共 152 文件 ≈9.8MB）。
- core key 与 `v31/` 完全一致；boundary key：`long4|long5|long40|long405-9x16-<1080p|720p>-<business|sketch>`（8×2=16）、`extreme5-<16x9|1x1>-1080p-<business|sketch>`（4）。
- 命令：`node docs/review/ppt-upgrade-2026-12-25/render-v32-fixtures.mjs`（Python 自动探测：`DEVFLOW_REVIEW_PYTHON` → 本 worktree `.tools` → 主仓库 `.tools/pyenv` → PATH，需 Pillow；本机实际使用 `D:/workspace/git/ai/orca/devflow-ai/.tools/pyenv/Scripts/python.exe`）。
- 实测（`v32/render-summary.json`，generatedAt `2026-12-29T06:16:34Z`）：**68/68 渲染成功、0 失败、0 audit issue**；wall **53834ms**；68 次 preview 合计 **41641ms**（单张 497–1056ms，平均 612ms）；assertions 9 项全 true（`coreTimelineIdentical44`、`corePngIdentical44`、`allRendered`、`allTimelineValid`、`noAuditIssues`、`longDetailsMultiLineComplete`、`fiveStepWideComplete`、`quoteOrderAndFooterDedupe`、`fiveStepDedupe`）。
- 与 `v31/` 逐字节对照：**44/48 PNG + 44/48 timeline SHA256 完全一致**；变化 4 项 = `steps-5-16x9-1080p-{business,sketch}`、`steps-5-1x1-1080p-{business,sketch}`（5 步 16:9/1:1 详情 2 行→3 行完整 + 1:1 标题 2 行修复的预期差异；其余 44 项含 9:16 4/5 步旧 fixture、4 步 16:9/1:1、quote/metrics/matrix/compare 全部字节不变）。

### 7.3 目检结论（`read_image`，Node 复制到 `%TEMP%\ppt32-inspect\`）
- 已看联系表：`boundary-long-1080p.jpg`（含 long4/long5/long40/long405 × 双风格）、`boundary-long-720p.jpg`、`boundary-extreme-16x9.jpg`、`boundary-extreme-1x1.jpg`、`all-business.jpg`、`business-16x9-1080p.jpg`、`business-1x1-1080p.jpg`；原图：`long4-9x16-1080p-business`、`steps-5-16x9-1080p-business`、`steps-5-1x1-1080p-business`、`steps-5-9x16-1080p-business`。
- 9:16 极长详情（long4/long5/long40/long405）：1080p/720p 每张卡详情均 2 行完整（无 `…`），卡片自适应铺满、末卡与页脚/字幕安全线无重叠；5 步第 5 步仅标题；business/sketch 版式一致、对比清晰。
- 5 步 16:9/1:1：worker fixture 分题为 3 行（部分标题 2 行）完整显示，第 5 步标题 2 行完整不再省略；extreme5 29–35 字详情 3 行完整（23px）；1:1 3×2 网格与 16:9 5 列保持，卡片不相交、页脚/字幕不遮挡，无孤字/标点开头行。
- 回归抽检：9:16 4/5 步旧 fixture、4 步 16:9/1:1、quote/metrics/matrix/compare 联系表目检无变化、无溢出/重复/错位。
- 遗留非阻塞边界见 §7.5 与 `docs/16` §7。

### 7.4 测试与文档同步
- `node scripts/check.mjs` → `✓ 94 modules parse`（含新增脚本）。
- PPT 相关 unit：`node --test tests/unit/{ppt-storyboard,ppt-v31-polish,ppt-v32-boundaries,ppt-visual-upgrade,ppt-review-fixes,t60-ppt-title-wrap,underline,t57-active-handoff}.test.mjs` → **53 tests / 52 pass / 0 fail / 1 skipped**（既有 stick illustration engine skip）；integration 与全量验证结果见交付回报（integration 需共享 `.tools` 的 python/ffmpeg 在 PATH）。
- 新增 `ppt-v32-boundaries.test.mjs` 5 项：①long4/long5/long40/long405 在 9:16 1080p/720p × 双风格详情 ≥2 行、≤3 行、完整、无 `…`/孤字/标点开头/溢出、字号下限与内容带/页脚安全；②5 步 16:9/1:1 worker fixture 详情完整 2–3 行、标题完整、5 列/3×2 布局与安全区；③extreme5 29–35 字 1080p 完整、720p 不单行且最多 3 行；④9:16 48 字详情完整 + `wrapPptDetailLines` >3 行才省略、旧 `maxLines=2` 仍限 2 行；⑤回归（9:16 dense 2 行/字体 33 与 lh1.35、5 步去重/compact 无页脚、quote 顺序/页脚去重）。
- `docs/16-ppt-storyboard-visual-upgrade.md` 已同步 v3.2 规则、新 token、5 步/极长详情策略、AC 与新边界；`docs/06` 按任务边界未改。

### 7.5 未解决/风险（v3.2）
- 5 步 16:9/1:1 详情最多 3 行；1080p 在字号下限 21px 下约 >40 字、720p（下限 16px）约 >34 字时在第 3 行末尾省略；`extractSteps` 上限 48 字/条，故 1080p 42–48 字仍可能省略（极端边界，不阻断 27–30 字 worker fixture 与 29–35 字 extreme5）。
- 1:1 5 步标题两行预算（32px）下超过约 14 字仍会省略；16:9 5 步标题同样 2 行上限（34px，约 13 字以上）；当前 fixture 标题 10 字完整。
- 9:16 4/5 步 extreme 路径在 `extractSteps` 48 字/条上限内可 2 行内完整（long40/long405 实测 38–42 字 1080p/720p 全部 2 行完整）；仅当绕过抽取上限传入 >3 行文本时在第 3 行省略（单测直接验证 `wrapPptDetailLines` 守卫）。未改 `extractSteps` 上限与内容生成端。
- 未 push、未部署；未跑 E2E/成片与线上抽帧；无 LibreOffice/Office/Pandoc，未验证原生 pptx；`docs/06` 待 PM 验收后更新。
