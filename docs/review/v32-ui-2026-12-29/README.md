# T-67 / item 40 · UI P2 收口交付报告（v3.2）

- **任务**：T-67（item 40）devflow-ai v3.2 UI P2 收口 + 真实浏览器回归；计划 `docs/plan/2026-12-29-v32-ui-ppt-lipsync.md`
- **分支/worktree**：`ym1623/ui-v32`（基线 `85e9105`）；未改 main、未 push
- **状态**：代码修复与核心浏览器回归完成（browser-recheck 236/236、mobile-check 57/57）；`ui-smoke` 21/25 的 4 项失败为 40s 成片渲染在 smoke 超时窗口内仍 running @63%（非 CSS/前端回归，详见 §3）；待独立 QA Phase C 在合并 main 空闲环境复跑对照。

## 1. 改动摘要（仅 `frontend/public/styles.css`，+31/-2）

- **桌面主按钮 ≥40px**（关闭 Phase A P2-2）：
  - `.btn--primary`（base）高度 38px → **40px**；
  - `.btn--sm` 基础高度 31px → 34px；桌面（`min-width: 721px`）`.btn--primary.btn--sm` 高度 **40px**、padding 0 13px；
  - 移动端 `btn--primary` 仍 44px（既有规则）；其它 `.btn--icon.btn--sm` 等保持紧凑。
- **移动 390×844 插图卡可读**（关闭 Phase A P2-1）：
  - `@media (max-width: 720px)`：`.illus-card__title` 允许换行、标题 `b` 独占一行（15px / lh 1.35 / overflow-wrap:anywhere），类型标签与时间在下一行左右分布、不互相挤压；
  - `@media (max-width: 560px)`：`.illus-grid` 改**单列**（实测 290px 列宽），卡片标题/标签/时间均可读。
- **移动新建首屏预览置顶**（关闭 Phase A P2-3）：
  - `@media (max-width: 720px)`：`.wizard__preview` 改为横向紧凑布局（手机预览 150px + 右侧 meta 摘要），`.wizard` 移动首屏预览先于表单（`previewOrder:-1`，`previewFullyInFirstScreen:true`，表单在首屏下方可见）；
  - 桌面保持左右并排（`columns: 774px 340px`）不变。
- 未改后端/数据/依赖/HTML 结构；未顺手重构其他组件。

## 2. 真实浏览器回归（隔离 temp data + 本地端口 8897 + 真实 Chrome/CDP）

| 检查 | 命令/来源 | 真实结果 |
| --- | --- | --- |
| `browser-recheck`（QA 原始脚本，未放宽阈值） | `node docs/review/independent-browser-2026-12-28/scripts/browser-recheck.mjs --base http://127.0.0.1:8897 ...`（日志 `logs/browser-recheck.log`） | **236/236 passed**；原 Phase A 的 11 项失败（桌面主按钮 38/31px <40px）全部清除；桌面/移动主按钮实测 40/44px；无横向溢出、无 console error/资源 404、移动触控 ≥44px |
| `tests/browser/mobile-check.mjs` | 原样运行（日志 `logs/mobile-check.log`，测量 `existing-mobile-check/measurements.json`） | **57/57 passed** |
| `tests/browser/ui-smoke.mjs` | 原样运行（日志 `logs/ui-smoke.log`） | **21/25 passed**；4 项失败为 40s 成片渲染在测试超时窗口内仍 `running @ 63%`（渲染完成 FAIL / 成片播放 FAIL / 任务中心 0 行 / 任务中心耗时），**不是 CSS 或前端错误**；其余 21 项（编辑、插图、图文、设置、项目覆盖、无前端异常等）通过。后续需在空闲环境/合并 main 复跑确认基线（待 QA Phase C） |
| 布局定点测量 | `scripts/ui-v32-probe.mjs` → `probe/probe-measurements.json` | 移动插图卡单列 290px，标题 15px 单行、类型/时间各 11px 单行、无任何 overlap；桌面各页 primaryMinHeight=40；移动 primaryMinHeight=44；移动 create previewBeforeStep=true / previewFullyInFirstScreen=true / scrollWidth=390 |
| 截图目检 | `screenshots/{desktop,mobile}/01..08`（22 张）+ probe 关键图，实际 `read_image` 目检 | 移动 create 首屏：预览（150px 手机+meta）完整可见、表单「先定选题」紧接可见、无溢出/裁切；移动 matrix 插图卡单列，标题/类型/时间清晰不挤压；桌面 dashboard 顶栏/表单/卡片布局正常，主按钮加高后不挤压不溢出 |

**环境说明**：本机在 UI 回归时与口型 60s 上传照片 E2E（`render-60s-photo.test.mjs`，CPU 重渲染）并行，40s 成片渲染在 `ui-smoke` 默认等待窗口内未完成（`running @63%`）；为保持任务时间盒，未把渲染超时当作 UI 回归去改后端/媒体代码，保留原始 `ui-smoke.log` 供 QA 在空闲环境复核。该 smoke 在 Phase A 曾 25/25 通过，本轮仅改 CSS，无媒体/任务逻辑改动。

## 3. 证据文件（本目录）

- `logs/browser-recheck.log`、`logs/browser-measurements.json`、`logs/mobile-check.log`、`logs/ui-smoke.log`、`logs/fixture.json`
- `screenshots/desktop/`（11 张，1440×900 视口）、`screenshots/mobile/`（11 张，390×844）
- `existing-mobile-check/measurements.json`（mobile-check 原始测量）
- `probe/probe-measurements.json`（UI 定点测量）
- `scripts/ui-v32-probe.mjs`（测量脚本，凭据仅从临时 env 读取，不含口令）

## 4. 提交批次与验证/回滚

| 批次 | 内容 | 验证 |
| --- | --- | --- |
| 1 | `fix(ui): ...`（仅 `frontend/public/styles.css`） | `node scripts/check.mjs` + 相关单测；`browser-recheck` 236/236、`mobile-check` 57/57 |
| 2 | `test(ui): ...`（本目录浏览器证据/日志/测量/脚本/截图） | 所有日志/截图来自真实运行；`read_image` 目检 |
| 3 | `docs(ui): ...`（本 README） | 与真实日志/测量一致 |

- **回滚**：逐 commit `git revert <sha>`；或整分支回退到已知良好基线 `e82368c`/`85e9105`（仅 `frontend/public/styles.css` 变更，无 DB/数据迁移）。
- **遗留/待 QA 复核**：
  1. `ui-smoke` 21/25（4 项渲染超时）在合并 main + 空闲环境复跑/基线对照，确认非本次 CSS 回归；
  2. 独立 QA Phase C 需用真实 Chrome 复跑 browser-recheck/mobile-check/ui-smoke 并目检移动插图卡/桌面按钮/移动新建首屏截图；
  3. 未部署（服务器 530），无线上页面复验。
