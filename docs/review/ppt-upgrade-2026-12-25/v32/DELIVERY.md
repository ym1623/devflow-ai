# T-68 / item 41 · PPT v3.2 边界修复交付报告

- **任务**：T-68（item 41）devflow-ai v3.2 PPT 边界修复 + 真实渲染证据
- **分支/worktree**：`ym1623/ppt-v32`（`C:/Users/admin/orca/workspaces/devflow-ai/ppt-v32`），基线 `85e9105`；未改 main、未 push
- **状态**：完成，待 PM 合入/推送与独立 QA 复核

## 1. 提交批次（小量原子提交）

| 顺序 | commit | 类型 | 内容 |
| ---: | --- | --- | --- |
| 1 | `6927a80` | fix(ppt) | 9:16 4/5 步极长详情 extreme 自适应布局（3 行上限、自适应字号/行高/gap/pad、详情短语保护、旧 dense 2 行路径不变） |
| 2 | `3062c8d` | fix(ppt) | 5 步 16:9/1:1 详情优化（16:9 5 列 3 行预算 + 自适应字号；1:1 3×2 紧凑 token + 标题 2 行预算；第 5 步去重/quote 不变） |
| 3 | `26b9836` | test(ppt) | 新增 `tests/unit/ppt-v32-boundaries.test.mjs`（5 项） |
| 4 | `96f3856` | docs(ppt) | `docs/16` v3.2 规则/token/AC/新边界；`docs/review/.../README.md` §7 v3.2 章节；`docs/06` 未改 |
| 5 | `bb84187` | docs(evidence) | `render-v32-fixtures.mjs` + `v32/` 68 项真实渲染证据（PNG/timeline/14 联系表/summary/v31-compare） |
| 6 | 本提交 | docs(ppt) | 本交付报告 `v32/DELIVERY.md` |

## 2. 改动摘要

- `backend/src/ppt-storyboard.ts`
  - `wrapPptDetailLines`：上限扩至 `maxLinesExtreme=3`（旧 `maxLines=2` 调用仍限 2 行）；详情换行新增短语保护词（完播率/可执行/表现好的/每个/具体人群/真实案例/结尾行动等）。
  - 9:16 steps 4/5 步：v3.1 dense 2 行仍放不下时进入 `buildExtremeVerticalSteps`：profile A（lh 1.3、gap 6、pad min 8、字号 33→22），profile B（lh 1.2、gap 4、pad min 5、字号→16），最多 3 行、仅 >3 行末尾省略；每卡按内容高度铺满内容带。
  - 16:9 5 步：仍 5 列，详情预算 3 行 + `pickStepDetailFont` 自适应（1080p 24→21px，720p 16px）。
  - 1:1 5 步：仍 3×2 网格，紧凑 token（标题 32/21px 两行预算、详情 24/16px 起自适应、padX 12/8、gap 3/2、padY 下限 5/3）。
  - 仅影响 steps 4/5 画幅；`before/after/v31` 历史证据不动；未改其他后端模块/前端/依赖。
- `render-v32-fixtures.mjs`：48 core（与 v31 同 fixture/画幅/风格）+ 20 boundary（4 套 9:16 极长 fixture × 1080p/720p × 双风格 = 16；extreme5 5 步 16:9/1:1 1080p × 双风格 = 4）。
- 测试/文档见上表。

## 3. 真实命令与输出摘要

| 命令 | 结果 |
| --- | --- |
| `node scripts/check.mjs` | `✓ 94 modules parse` |
| `node --test tests/unit/ppt-v32-boundaries.test.mjs` | 5 tests / 5 pass / 0 fail（659ms） |
| PPT 专项 unit：`ppt-storyboard`, `ppt-v31-polish`, `ppt-v32-boundaries`, `ppt-visual-upgrade`, `ppt-review-fixes`, `t60-ppt-title-wrap`, `underline`, `t57-active-handoff` | 53 tests / 52 pass / 0 fail / 1 skipped（既有 stick illustration engine skip；15.4s） |
| `node --test tests/integration/ppt-storyboard.test.mjs`（需共享工具链 env） | **5/5 pass / 0 fail**（60,997ms；env：`VOICESTAGE_PYTHON=D:\workspace\git\ai\orca\devflow-ai\.tools\pyenv\Scripts\python.exe`、`VOICESTAGE_TOOLS=D:\workspace\git\ai\orca\devflow-ai\.tools`、PATH 含共享 `pyenv/Scripts` 与 `ffmpeg/bin`）。首次未设 env 时测试失败（400 `未找到 Python 运行环境`），属环境前提而非产品缺陷 |
| 全量 unit：`node --test "tests/unit/*.test.mjs"` | 283 tests / 270 pass / 0 fail / 13 skipped（37,171ms；skip 为既有 cv2/numpy/Python 环境类测试） |
| `node docs/review/ppt-upgrade-2026-12-25/render-v32-fixtures.mjs` | **68/68 渲染成功、0 失败、0 audit issue**；wall 53,834ms；preview 68 次合计 41,641ms（单张 497–1056ms，平均 612ms）；assertions 9/9 true；14 联系表生成成功 |

渲染证据对照（`v32/v31-compare.json`）：**44/48 core PNG + 44/48 timeline 与 `v31/` 逐字节一致**；仅 4 项 `steps-5-16x9-1080p-{business,sketch}`、`steps-5-1x1-1080p-{business,sketch}` 按预期变化（详情 2 行→3 行完整、1:1 第 5 步标题 2 行完整）。v32 目录共 152 文件 ≈9.8MB：68 PNG、68 timeline、14 联系表、`render-summary.json`、`v31-compare.json`。

## 4. 新增 fixture 与渲染结果

- `long4` / `long5`：独立复核 Phase B P2-1 同款固定样本（详情 28–32 字，4 步 / 5 步末步 title=detail）。
- `long40` / `long405`：33–42 字详情压力样本（4 步 / 5 步末步 title=detail），覆盖任务“约 33–40 字”。
- `extreme5`：5 步 16:9/1:1 极长样本（详情 29–35 字，末步 title=detail）。
- 结果：
  - 9:16 4/5 步 long4/long5/long40/long405（1080p/720p × 双风格，16 项）：全部详情 2 行完整、无 `…`，字号 33/22px、lh 1.3，卡高约 163/109，末卡与页脚/字幕线不重叠；第 5 步仅标题。
  - 5 步 16:9/1:1 core steps-5（1080p/720p × 双风格，4 项）：详情完整 3 行（字号 24px/16px），第 5 步标题完整 2 行（不再省略）；卡高 239/149（1080p）、158/99（720p）。
  - 5 步 16:9/1:1 extreme5（1080p × 双风格，4 项）：详情完整 3 行（23px），第 5 步标题完整 2 行。
  - 其余 44 项 core PNG/timeline 与 v31 逐字节一致。
- 时间线校验字段：每个 `stepDetails` 含 `id, index, cardId, card, x, y, w, h, lines, text, expectedText, fontSize, lineHeight, lineWidths, lineCount, truncated, complete, overflow, orphan, badLineStart`；脚本断言安全区/卡片不重叠/页脚/标题名/重复文本/quote 顺序/5 步去重/详情完整。

## 5. 目检结论（`read_image`；Node 先复制到 `%TEMP%\ppt32-inspect\`）

- 已看联系表：`boundary-long-1080p.jpg`、`boundary-long-720p.jpg`、`boundary-extreme-16x9.jpg`、`boundary-extreme-1x1.jpg`、`all-business.jpg`、`business-16x9-1080p.jpg`、`business-1x1-1080p.jpg`。
- 已看原图：`long4-9x16-1080p-business.png`、`steps-5-16x9-1080p-business.png`、`steps-5-1x1-1080p-business.png`、`steps-5-9x16-1080p-business.png`（另 `steps-5-1x1-1080p-sketch` 联系表可见）。
- 结论：9:16 极长详情 2 行完整、卡片等宽铺满、无重叠/压页脚/字幕；5 步 16:9/1:1 详情 3 行完整、标题 2 行完整、无孤字/标点开头/溢出；business/sketch 版式一致；回归抽检无变化。

## 6. 回滚方式

- 逐 commit 回滚：`git revert bb84187 96f3856 26b9836 3062c8d 6927a80`（或逐个 `git revert <hash>`；本报告提交也一并 revert）。
- 或整体回退到基线：`git reset --hard 85e9105`（main 基线）或已知良好验收基线 `e82368c`。
- 未 push/未改写历史；回滚不涉及 main。

## 7. 遗留边界 / 未验证项

- 5 步 16:9/1:1 详情最多 3 行：1080p 在字号下限 21px 下约 >40 字、720p（下限 16px）约 >34 字时在第 3 行末尾省略；`extractSteps` 上限 48 字/条，1080p 42–48 字仍可能省略（不阻断 27–30 字/29–35 字 fixture）。
- 5 步 16:9/1:1 标题 2 行预算（1:1 32px / 16:9 34px），约 >13–14 字的长标题仍会省略；当前 10 字标题完整。
- 9:16 4/5 步 extreme 在 `extractSteps` 48 字/条上限内可 2 行内完整；仅绕过抽取上限传入 >3 行文本时第 3 行省略（单测直接覆盖 wrap 守卫）；未改 `extractSteps` 上限/内容生成端。
- 未 push、未部署（`devflow.codit.top` 仍 530）；未跑 30s/60s E2E 成片与线上抽帧；无 LibreOffice/Office/Pandoc，未验证原生 PPTX/Office 排版。
- `docs/06-task-list.md` 与验收报告按任务边界未改，待 PM 验收后更新。
- 运行集成/全量测试需共享 `.tools` 的 python/ffmpeg 环境变量/PATH（见 §3）；`.tools` 未提交。临时目录已清理（`%TEMP%\ppt32-inspect`、`%TEMP%\ppt-eval\v32-render` 与编辑脚本）。
