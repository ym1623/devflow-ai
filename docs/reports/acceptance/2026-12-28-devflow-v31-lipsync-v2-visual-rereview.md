# 美工复验报告 — PPT v3.1 / 口型 v2 / 本地 UI 浏览器复验（2026-12-28）

- **复验人**：产品经理（PM，独立于实现者 snakehead / barnacle；本地浏览器复验由非实现者 QA worker larvacean 执行）
- **日期**：2026-12-28
- **范围**：
  1. PPT v3.1（`ym1623/snakehead` `bdaddd8`，并入 main `6bb3654` / `7413563`）：长详情 2 行/dense、quote 阅读顺序与页脚去重、5 步 title=detail 去重、5 模板 × 4 画幅 × 2 风格渲染与 docs/16 同步；
  2. 口型 v2（`ym1623/barnacle` `91f2388`/`fb008e9`，并入 main `562183d`/`7413563`）：`face_mode`/`pads` 契约、脸颊锐化外溢收敛、60s E2E；
  3. 本地 UI 浏览器复验（`ym1623/larvacean` `12d2d66`）：真实 Chrome 桌面 1440×900 / 移动 390×844，含 3 个新模板标签与关键页面（`docs/review/independent-browser-2026-12-28/REPORT-browser.md`）。
- **证据沿用**：上一轮 `2026-12-28-ppt-lipsync-visual-design-review.md` 的 before/after 与 P2 列表；本轮新增 `docs/review/ppt-upgrade-2026-12-25/v31/**`（48 PNG + 48 timelines + 10 联系表）、`docs/review/lipsync-upgrade-2026-12-25/v2/**`（指标/对比图/60s E2E/联系表）、`docs/review/independent-browser-2026-12-28/screenshots/**`（22 张桌面/移动真实截图）。
- **实看证据（PM）**：v31 `steps-4-9x16-1080p-business.png`、`quote-9x16-1080p-business.png`、`v31/contact-sheets/all-business.jpg`（24 格）与 `all-sketch.jpg`（24 格）；v2 `compare-mouth-before-after.jpg`、`compare-cheek-before-after.jpg`、`compare-full-before-after.jpg`、`e2e-60s-contact-sheet.jpg`；独立 QA 截图 `desktop/06-project-{matrix,metrics,quote}-illustrations.png`、`mobile/06-project-{matrix,metrics}-illustrations.png`（另 QA 已逐张目检全部 22 张并记录在 REPORT-browser §5）。

## 1. 结论

**复验通过（P0 = 0，P1 = 0）；上轮 6 项 P2 中 5 项已修复/验证，1 项（脸颊锐化外溢）已明显收敛达标；新增 2 项产品既有 UI P2 观察不阻塞本轮。**

| 上轮 P2 | 本轮状态 | 证据/说明 |
| --- | --- | --- |
| V-P2-1 steps 长详情单行截断 | ✅ 已修复（9:16/16:9/1:1/720p） | v31 `steps-4-9x16` 卡 1–4 详情完整显示为 2 行（“把选题拆成三个可执行的小问题，写清楚每个问题的读者痛点”等，无 `…`）；5 步 9:16 完整；48 格矩阵无溢出/无孤字。**保留已知边界**：5 步在 16:9/1:1 的额外画幅因窄列详情按 2 行保护省略（README §v3.1 已披露，非 9:16 主场景）。 |
| V-P2-2 quote 辅助句顺序/页脚重复 | ✅ 已修复 | v31 `quote-9x16` 阅读顺序：金句 → 强调线 → 辅助句（“然后把选题拆成可执行的清单”）→ 署名（“—— 别再用灵感做内容了 · 金句”）；页脚重复已去除；大引号/强调线/3 行内金句保持；16:9/1:1/720p 单行完整。 |
| V-P2-3 新模板少画幅/sketch 证据 | ✅ 已补齐 | `render-v31-fixtures.mjs` 渲染 **48/48**（6 个模板布局 incl steps-4/5、compare、metrics、quote、matrix × 9:16 1080p/9:16 720p/16:9 1080p/1:1 1080p × business/sketch），10 张联系表 + 时间线；business 深色暖橙与 sketch 纸感橙红一致，未见对比度/遮挡/孤字/溢出；5 步 16:9/1:1 边缘见上。 |
| V-P2-4 5 步标题=详情 | ✅ 已修复 | v31 `steps-5-9x16` 第 5 步详情隐藏、不重复标题；steps-4/compare 等不受影响；单测覆盖 `detailHidden`。 |
| V-P2-5 脸颊锐化外溢 | ✅ 已收敛 | v2 `compare-cheek-before-after.jpg` 目检前后观感接近；指标 cheek Laplacian **91.938→93.388（+1.6%）**（v1 为 +21.9%）；同时 mouth Laplacian **68.664→166.442（2.42×）**、Tenengrad 570.575→1785.106（3.13×）、chroma 1.052→0.877、active 0.4948 不变、face +1.4%；60s E2E 成片联系表显示 2D 主播/PiP、PPT 矩阵/金句与手绘分镜合成正常。 |
| V-P2-6 前端 3 标签无 UI 截图 | ✅ 已补齐 | 独立 QA 真实 Chrome：桌面+移动均看到 `关键数据`/`金句观点`/`四象限矩阵` 标签与对应预览（`screenshots/{desktop,mobile}/06-project-*-illustrations.png`）；PM 抽看 desktop matrix/metrics/quote 与 mobile matrix/metrics 截图确认标签/卡片/预览正常；详情见 `REPORT-browser.md`。 |

## 2. 新增观察（P2，不阻塞）

| ID | 位置 | 现状（证据） | 建议 | 优先级 |
| --- | --- | --- | --- | --- |
| V2-P2-1 | 移动 390×844 插图卡片 | QA layout-probe：`.illus-grid` 两列各 138px，卡片标题/类型/时间被挤到 40/32/24px 宽，`四象限矩阵`/`金句观点` 标题与标签折 2–3 行（`screenshots/mobile/06-project-matrix-illustrations.png`） | 移动端插图卡改为单列或缩小标签/时间区，保证标题可读 | P2（既有布局，非本轮引入） |
| V2-P2-2 | 桌面 1440×900 主按钮高度 | QA browser-recheck 236 项中 11 项失败均为 `.btn--primary` 38px / `.btn--primary.btn--sm` 31px < 走查规范“桌面主按钮 ≥40px”（移动端 44px 全部通过）；不影响可点/可用 | 统一桌面主按钮 ≥40px（紧凑按钮 ≥36px 或明确规范例外） | P2（产品级既有样式，非本轮引入） |
| V2-P2-3 | 5 步 16:9/1:1 额外画幅 | 窄列下详情 2 行保护省略（9:16 主场景完整） | 如需全画幅完整显示，可减少列内边距/字号或限制每步字数 | P2（README 已披露） |

**门禁判断**：v3.1/v2 相关 P0/P1 均为 0；新增 2 项为产品既有 UI P2，记入验收已知差距，不阻塞本地交付。线上部署/真实浏览器线上复验仍待 `devflow.codit.top` 恢复后补做。

## 3. Phase B 独立复核补充（2026-12-28）

- 独立 QA `REPORT-phase2-v31.md`（`3ff0e35`）：PPT v3.1 与口型 v2 均 **P0=0 / P1=0**，综合本地 **Go**；PPT 48/48 PNG + 48 timeline + 10 联系表独立复跑 SHA256 逐字节一致；60s E2E 独立复跑 1/1 pass（73.08s / 5,726,543B / render 225.02s / 解码通过）；口型 5 组 runner 变体复跑字节一致、指标一致（mouth 2.42×、cheek Laplacian +1.58%、chroma 0.877）。
- **新 P2-1**：独立压力 fixture（4/5 步每条详情 ~33 字）在 9:16 触发单行省略（不溢出/不遮挡）；已在 `docs/16` §7 增补披露，列为后续优化项。
- **新 P2-2**：Phase A 既有 UI 3 项（移动插图卡窄列折行、桌面主按钮 38/31px <40px、移动新建首屏预览置顶）；本轮前端无变更，列为后续 UI 迭代。
- 复验结论保持：**通过（P0=0，P1=0）**；线上部署/页面复验待服务器恢复后补。
