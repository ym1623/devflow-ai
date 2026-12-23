# T-56 PPT 视觉升级 · 实现方自检清单（按 `visual-design-review` 8 类）

> **2026-12-23 V-01g 更新**：技术复评在 V-01 修复后仍发现 P1 V-01g（通用数字+单位/范围/第X步/货币/时间戳、前导标点、clause 优先断行、极短镜头规则等）；已按 TDD 修复代码 `0524172`（CI `51324210309` success）、部署 `20261223-194646-4ac846` success 并重渲 v4 60s/30s 样例（旧 v3 样例证据 SUPERSEDED）。**最终 PM 复验签署报告 @`90de174`：V-01g 关闭（P1 清零）；独立美工走查通过（P0=0/P1=0）；T-56/T-57 产品验收 Go（带已知差距）；V-01 样例 + V-01g 均关闭；v4 为最终有效证据（v3 派生样例证据 SUPERSEDED）；实现方未自签历史保留**。详见 `docs/reports/test/2026-12-23-t57-v01g-subtitle-fix.md` 与 `docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v4-v01g-evidence.md`。

> **2026-12-23 PM 走查 V-01 退回与修复更新**：PM 独立美工走查（`docs/reports/acceptance/2026-12-23-t57-visual-design-review.md` @`014f363`）判定不通过（P0=0，P1=1 V-01 字幕断词/断句，P2=4；模板 AC1–AC6/AC8 通过）。实现方已按 TDD 修复：代码 `4f2e37e`（语义 clause/词边界换行、保护词+DP 平衡行宽、cue 顺序/最小 0.8s、SRT/ASS outro 同源、steps active 覆盖自身入场并交接）+ `1d898ff`（ICU 段不吞保护词开头）；最终代码 CI run `51304007319` success；最终部署 job `20261223-180301-61b5c5` success（offsite 2 片+restore ok；pre 38 项目 unchanged）；v3 线上真实证据：60s `prj_b4959ed8b8`/`job_5f21ebd74d` 成片 60.92s/分镜 144.6s≤180s、30s `prj_fcf066a27c`/`job_ae9826399e` 成片 30.08s/分镜 74.9s≤90s；字幕语义（60s 11 cue/30s 4 cue，无保护词断词、≤3 行、非末尾标点、边距≥56、footer 间距 58px、最短 cue 2.9s/3.2s）/ASS-SRT parity/outro/active/V-02 全过；本地 check 94、V-01 定向 10/10、全量 312（311 pass/1 POSIX skip/0 fail）、E2E 3/3、SAPI pass。**实现方未自签，V-01 关闭与最终通过待产品经理独立复验签署**；当前有效证据 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/` 与 `docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v3-evidence.md`，旧 `online-final` 已作废。后续产品经理独立复验报告 `docs/reports/acceptance/2026-12-23-t57-visual-design-review-rereview.md` @`cd249f0`：美工走查通过（P0=0/P1=0，V-01 关闭）、产品验收 Go（带已知差距）；补充确定性回归 `7a71278`（CI `51319004655` success）与全量 313（312 pass/1 skip/0 fail）；实现方未自签。以下为 T-56 本地自检历史记录，最终状态以 v3 证据包与 PM 终验报告为准。


- **日期**：2026-12-22（含 T-56 技术复评 R-01..R-12 修复更新）
- **任务**：T-56（P0，覆盖原 T-53）；PRD `docs/16-ppt-storyboard-visual-upgrade.md` @ `6990c4b`
- **性质**：**实现方自检（非独立美工走查，不签「通过」）**。最终通过结论/P0-P1 清零由 T-57 产品经理或独立评审 worker 走查后签署。
- **范围**：生成式分镜模板（9:16 1080p/720p 主场景；16:9/1:1 1080p/720p 响应式）；business / sketch 双风格；无前端 DOM/按钮改动。
- **证据**：本地 `docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`（`previews/` 31 张、`frames/` 7 张 1080p 阶段帧 + E2E 抽帧、`mobile-390/`、`before-after/`、`timeline-assertions.json|txt`、`perf-30s.json`、`subtitle-sapi.srt`、`ac8-static-frame-benchmark.txt`、`review-red-tests.txt`、`full-suite.txt`、`e2e-final.txt`）；线上最终证据 `docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/`；`docs/reports/acceptance/2026-12-22-ppt-visual-upgrade-walkthrough-evidence.md`；本报告 `docs/reports/test/2026-12-22-ppt-visual-upgrade.md`。

## 复评修复摘要（先红后绿）
- **R-01（P1）要点裁切**：`wrapPptText` 统一 `wrapGuard`；compare 要点换行宽度 `pointTextW - bulletInset`；`validateTimeline` 对带 `bulletInset` 文本扣除 `bulletInset + 4`。28 字混合要点真实渲染断言：rightmost ≤ x+w−4、圆点像素存在、`…` 完整。
- **R-02（P1）16:9/1:1 字号与留白**：缩放改为 1080p **0.8** / 720p **0.5333**（9:16 不变）；1080p 实测 title 53 / cardTitle 34 / body 26 / eyebrow 21 / footer 19（≥48/32/24/20/18）；720p 35/22/18/14/13（≥32/20/16/13/13）；内容块在标题底与页脚间垂直均衡，单测断言 top/bottom gap 差 ≤4% 画高。
- **R-03（P2）active 描边淡出**：引擎独立 active border overlay，`[activeTo−0.2, activeTo]` 线性 alpha 淡出；像素断言 `activeTo−0.1` 半透明、`activeTo` 与 `+0.1` 归常态。
- **R-04（P2）入场时长**：detail/point 0.25s（0.2–0.3），header 0.4、card 0.45、connector 0.35、footer 0.3；错峰 0.15–0.2、hold≥1.2、steps≤6.95/compare≤4.95 保持。
- **R-05（P1/新 PRD）5 步紧凑**：9:16 1080p 卡 **145px**（142–150）、纵向 padding **16px**（16–20、硬下限≥12）、卡间距 **8px**（8–12）、页头块 140px/含页头→卡间距 **154px**（140–155）、整块 **911px**（651–930），字号 42/33 不缩；为在字幕安全区上放下 5 卡**省略 footer**（PRD 允许）。720p 等比缩放（卡 96/pad 10/gap 5）。2–4 步保留 footer 与既有布局。
- **R-06（P2）长文本**：extractSteps/extractCompare 标题>12 字、详情/要点>28 字带 `…`；4–5 步详情布局最多 1 行；长标题/长要点在报告中列为已知限制并附真实渲染预览。
- **R-10/R-11（P2/P3）**：compare min/max 240/360、stepsMinBlockH 512、stepsMinCardH 176、contentRatio 0.75/0.70、wrapGuard/bulletGuard、5 步紧凑及调度间隔（header/card/detail/connector/footer/stagger/比较组间距/base/max 等）收敛到 `PPT_TOKENS`；`validateTimeline` 增加 `activeTo ≤ duration`；basic 档 metric 若 text 含单位则拆数字/单位字号绘制（真实渲染像素断言）。
- **R-09（测试强化）**：内容占比改按 token padding 断言；长文本 9:16/16:9/1:1×720/1080 真实引擎渲染；AC4 阴影/描边/渐变像素差异；AC5 duration/active fade/转场 alpha 不双曝；CI `lip-sync-cache` ffmpeg 可用性探测 + 无 ffmpeg fallback 模拟。
- **R-08（报告/证据修正）**：报告数字均来自实际证据文件（`timeline-assertions.json` 含 `matrixCases` 2/3/4/5 步与 2/3/4 要点实测值、`perf-30s.json` 实测）；删除「无散落魔法数」不实措辞（改为关键 token 收敛、少量局部常量保留）；RED 计数按实际（初版 20 tests/5 pass/15 fail；复评 10/0/10）；E2E 只引最终 `e2e-final.txt`（旧 `e2e.txt` 删除）；AC8 写「本地 30s 实测 50.8s 通过 / 60s 待 T-57 线上实测」，不把估算当通过。
- **R-05/R-12 透明披露**：5 步取舍（卡 145/pad16/省略 footer）、9:16 顶部 y=430 安全区保留、390 手机等效 footer 约 8.7px 作为待独立美工走查判断项写清，不静默隐藏。

## 逐项自检（8 类）

### 1. 整体风格与主题一致性
- ✅ 9:16 1080p 本地 31 张预览/帧显示 business 深色暖橙 + 柔光、sketch 纸面墨线一致；最终线上 60s/30s 真实帧（`online-final/60s/frames/`、`before-after/`）显示同 token；A/B 中性/强调、VS 圆徽标、当前卡 rail/描边统一；独立美工走查待进行。
- ✅ 16:9/1:1 新缩放后字号/层级与 9:16 同源 token；垂直均衡消除底部大片空白。
- ✅ 字幕 P1（T-57 触发，非模板设计改动）：严格宽度换行+顺序 cue（≤3 行、标点随前字、不拆 AI/3–5/三到五分钟/1080p、孤字回衡、cue≥0.8s、SRT/ASS 同 cue 时序、左右≥56px）；本地 SAPI 长句真实 SRT+抽帧（`perf-30s.json.subtitleSapi`、`subtitle-sapi.srt`、`frames/e2e30-subtitle-3line.jpg`）：2 个顺序 cue（各 3 行，最短 8.667s）、bbox x=234–846、3 行顶 1397、footer 底 1341 间距 56px、pass=true；线上 Edge 最终样例见 T-57 final 证据包。

### 2. 字体与层级
- ✅ 9:16 1080p：title 66 / cardTitle 42 / body 33 / eyebrow 26 / footer 24 / metric 60（单位 32）、badge/tag 28/26；720p 等比 44/28/22/17/16/40；单测 AC1 断言。
- ✅ 16:9/1:1：1080p 53/34/26/21/19；720p 35/22/18/14/13（新阈值下限全覆盖）；`timeline-assertions.json` `matrixCases` 实测。
- ✅ 标题去重、`手工排期 vs 内容产线`、metric `4 步`/`2 组`；正文对比度 ≥7:1、辅助 ≥4.5:1。

### 3. 间距与栅格
- ✅ 9:16：左右边距 56；eyebrow→title 10、title→高亮条 12、header→cards 28（5 步紧凑 14）；卡片内边距横 30/纵 24（5 步纵 16）；卡间距 16（5 步 8）；title→detail 10、要点间距 10；footer gap 8；均按 token/scaled。
- ✅ 安全区校验全绿（54/54 矩阵）；9:16 header y=430 起排，header 宽度避让 PiP、metric 在 PiP 下、bodyTop ≥pip.bottom+1；16:9/1:1 header+metric 横向避让 PiP，body 在 PiP 下方。
- ⚠️ 已知取舍 R-05/R-12：5 步省略 footer 以保 142–150/pad16；9:16 顶部安全区保留 y=430；390 手机等效 footer 约 8.7px；留待独立美工走查判断。

### 4. 按钮与可点区域
- 不适用：本轮无前端 DOM/按钮/点击区/CSS 改动。

### 5. 交互与状态完整
- ✅ 生成式 timeline 状态/开关/缓存/回退由既有测试 + T-56 测试覆盖；无新增前端交互；错误回退路径保持（计划失败回退手绘）。
- ✅ 工程状态：CI run `50987837479`（CI 修复）、`50994819076`（复评修复 `edf4fa6`）、`51245553708`（字幕 P1 `cf1c3e5`）、`51271275204`（SAPI 证据脚本/本地门禁 `3c3431f`）均 success；纯 docs 提交 `8fd9ddd` 不触发新 run；无前端改动，独立浏览器冒烟留 T-57 线上复验。

### 6. 布局与响应式
- ✅ 9:16 steps 2–5 步：blockH 536/728/872/911；4 步 164px/ratio 0.991；5 步 145px/pad16/gap8/ratio 1.000；compare 2/3/4 要点卡 240/281/341、ratio 0.994–1.000、底部空 260/178/58px（28.0% ≤30%）。
- ✅ 16:9/1:1：steps 横向/网格（1:1 5 步用 3 列 2 行）、compare 并排；4+4 卡 1080p 269 / 720p 182；新字号阈值 + 垂直均衡；长文本 5 组合真实渲染成功无溢出。
- ✅ R-01 长要点真实渲染不裁切：文本 rightmost ≤ 元素右边界−4、圆点与 `…` 可见；validate 扣除 bulletInset+4。
- ⚠️ 长标题/4–5 步详情/28 字要点以 `…` 截断（已知限制，见预览 `previews/ppt-compare-long-*`、`ppt-steps-long-*`）。

### 7. 视觉内容与动效（成片/分镜/PPT 风内容）
- ✅ 页头 wipe/typewriter、卡片 slide/scale、detail/point 0.25s、错峰 0.15–0.2、hold ≥1.2、steps≤6.95/compare≤4.95；active 描边 0.2s 线性淡出（像素断言）；连接线 path-draw/arrow-draw、VS draw/stamp；转场 alpha 入口/出口单调不双曝。
- ✅ 本地 1080p 阶段帧 + 390 预览 + before/after 已更新；最终线上 60s `prj_c79c38e192`/`job_7003419fff`（11 帧+11 张 390+contact sheet+before/after）与 30s `prj_cd23838b86`/`job_98cd8fc753`（2 帧）已完成，见 `online-final/`；实现方未自签，待独立美工走查。
- ✅ AC8（实现方自检达标）：本地 30s 分镜 26.8s≤90s（`perf-30s.json`，project `prj_5779c97363`/job `job_18e98da3b8`，总 60.0s）；静态帧复用基准 463 帧 35.9s→17.2s 且逐字节一致（`ac8-static-frame-benchmark.txt`）；**最终线上 60s 分镜 155.0s≤180s 且成片 61.6s（58–62s）**（`prj_c79c38e192`/`job_7003419fff`）、**30s 分镜 67.3s≤90s 且成片 30.08s（28–32s）**（`prj_cd23838b86`/`job_98cd8fc753`）；最终部署 D1 冒烟 88.9s。优化：并发自适应 4–6 + 层/背景/resize/style base 缓存 + 静态帧复用 + metric 缓存。

### 8. 一致性与细节
- ✅ 单位拆分（含 basic metric）、圆点、下划线、pill 徽标、圆角/描边/阴影/渐变统一；business/sketch 像素断言通过（阴影/描边/平纸/渐变）；安全区无重叠；旧字段兼容。
- ✅ 证据一致性：`timeline-assertions.json` 的 previews=31、frames=7、matrixCases 实测；报告数字均可在 JSON 找到；`e2e-final.txt` 唯一 E2E 证据。

## 实现方自检发现的问题与修复记录
| 编号 | 范围 | 问题 | 修复 | 验证 |
| --- | --- | --- | --- | --- |
| S-01..S-04 | 初版 T-56 | 见初版记录：标题/metric/下划线/对比度/安全区等 | 已在 `ecd7d59`/`03a13fb` 修复 | `red-tests.txt` → 初版 targeted/full/E2E 绿 |
| S-08 | 5 步紧凑 | 初版 131px/pad≈9px 不满足并发更新 PRD 142–150/16–20 | 改 145px/pad16/gap8/header+gap154/block911；省略 footer；更新测试/证据 | `ppt-review-fixes` R-05；`timeline-assertions.json` matrixCases steps5 |
| S-09 | 本地/线上长字幕 | 旧在线（4834fcb）Edge 60s 长句与本地 SAPI 长句字幕溢出/裁切 | 已修：`530015c`/`cf1c3e5` 严格宽度换行+顺序 cue（≤3 行、≥56px 边距、不拆词/单位、孤字回衡、cue≥0.8s、SRT/ASS 同序；不改字幕模板） | 本地 `perf-30s.json subtitleSapi`（x=234–846/3 行/间距56px/pass）；线上 Edge 60s（边距 261–262/3 行/footer 间距 58px/cue≥4.994s）见 `online-final/60s/summary.json`；单测 `subtitle-wrap-fix.test.mjs` |
| S-10 | 复评 R-01/R-02 | 要点圆点右侧裁切；16:9/1:1 字号过小、底部空 | 已修 + 真实渲染像素/字号/垂直均衡断言 | `review-red-tests.txt`（10/0/10）→ 定向 53/53；previews 31 张 |
| S-11 | 复评 R-03/R-04/R-06/R-10/R-11 | active 硬切、detail 0.45s、长文本硬切、magic 数字、activeTo 未校验、basic metric 单位 60px | 已修 + 像素/时长/校验/渲染断言 | `ppt-review-fixes.test.mjs` 14/14 |
| S-12 | 复评 R-08/R-09 | 报告数字缺证据引用、内容占比自证、RED 计数、E2E 重份 | 证据 JSON 增 `matrixCases`；测试按 token/真实渲染/像素；报告修正；删旧 `e2e.txt` | 本报告/自检；`timeline-assertions.json`；`full-suite.txt`；`e2e-final.txt` |

## 结论（实现方自检，不替代独立走查）
- 实现方自检 + T-56 复评修复 + 字幕 P1 + AC8 静态帧复用完成：check 94 modules、定向 69/69、全量 305（304 pass/1 POSIX skip/0 fail）、E2E 3/3、本地 30s 分镜 26.8s≤90s、SAPI 字幕 3 行/间距 56px 真实抽帧通过、463 帧静态复用前后逐字节一致；**最终部署 job `20261223-153514-850777` success（b4f7f27；offsite 2 分片+restore ok；既有 34 项目 unchanged）与线上 60s/30s 真实证据完成（AC8 155.0s/67.3s，成片 61.6s/30.08s；Edge 字幕 3 行/边距 261–262/footer 间距 58px；timeline 断言全过）**；实现方未自签，独立美工走查/产品验收待完成。
- **仍需 T-57 部署后由产品经理/独立评审 worker 按 `visual-design-review` 对线上真实样例抽帧走查**；重点：5 步 145px/pad16/省略 footer 取舍、R-12 9:16 顶部/390 footer 8.7px 判断、线上 Edge TTS 字幕换行与 footer/字幕间距 ≥40px 量测、AC8 线上 60s 分镜绝对值 ≤180s、30s 线上 ≤90s、以及 P0/P1 清零。实现方不签署通过。
