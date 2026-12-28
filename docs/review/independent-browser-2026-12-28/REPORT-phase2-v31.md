# 独立复核报告 — Phase 2：PPT v3.1（bdaddd8）与口型 v2（91f2388 + fb008e9）

- **日期**：2026-12-28（系统时间）
- **角色**：独立复核/QA worker（非实现者；只改本分支 `docs/review/independent-browser-2026-12-28/**`，未改 `backend/**`、`frontend/**`、既有产品测试、`docs/06-task-list.md` 与 main）
- **复核对象**：本地 `main` **`7413563`**（`Merge branch 'ym1623/larvacean'`），包含：
  - PPT v3.1：`bdaddd8`（`feat(ppt): v3.1 polish details dedupe quote and multi-canvas evidence`）
  - 口型 v2：`91f2388`（`feat(lipsync): v2 cheek spill convergence, face_mode/pads mask contract and 60s E2E`）+ `fb008e9`（docs evidence pointer 同步）
  - 本分支 Phase A：`12d2d66`；合并提交 `6bb3654` / `562183d` / `7413563`
- **复核方式**：快速前进本分支到 `7413563`（未改 main）；PPT 在 `%TEMP%\devflow-v31-repro-7413563` 临时 detached worktree 复跑；口型在临时目录 `%TEMP%\devflow-v2-*` 独立复跑 runner；E2E 在隔离 temp data + 端口 8894 独立复跑；所有截图/证据先由 Node 复制到 `%TEMP%` 再 `read_image` 目检。
- **证据目录**：`docs/review/independent-browser-2026-12-28/phase-b/`（`ppt-after/`、`ppt-v31-rerun-verify.json`、`lipsync-after/`、`e2e-60s-rerun/`）
- **历史基线**：Phase A `REPORT-browser.md`（`12d2d66`）与 before 基线 `phase-b/ppt-before/`、`phase-b/lipsync-self-test/`

---

## 0. 结论与 Go/No-Go

| 项目 | 结论 | P0 | P1 | P2 |
| --- | --- | ---: | ---: | ---: |
| PPT v3.1 (`bdaddd8`) | **通过（Go）**，带 1 项已披露/新增边界 P2-1 | 0 | 0 | 1 + 既有 UI P2 |
| 口型 v2 (`91f2388` + `fb008e9`) | **通过（Go）** | 0 | 0 | 0 |
| 综合 | **Go（可推送/合入；P0/P1 = 0）** | 0 | 0 | 见 §5 |

- **PPT v3.1**：独立复跑 `render-v31-fixtures.mjs` 在临时 worktree 得到 **48/48 渲染成功、0 失败、wall 32.03s**，**48 PNG + 48 timeline + 10 联系表与提交证据逐字节（SHA256）一致**；5 模板 × 4 画幅 × 2 风格齐全，`validateTimeline` 全过、无重复文本；长详情 fixture（4/5 步 9:16、4 步 16:9/1:1）2 行完整，5 步 16:9/1:1 按已披露边界省略；quote 顺序 = 金句 → 辅助句 → 署名且页脚去重；5 步第 5 步 title=detail 重复详情已隐藏。**独立边界发现（P2-1）**：自建更长的 4 步长详情 fixture（4 条 ~33 字详情）在 9:16 1080p 下仍回退为单行省略（`phase-b/ppt-after/long-detail-edge/`），未在 docs/16 §7 披露；不溢出/不遮挡，建议披露或后续优化（不阻断 Go）。
- **口型 v2**：用主仓库环境外挂模型目录（实际位于 `C:\Users\admin\orca\workspaces\devflow-ai\hermit\.tools\research-lipsync\models\wav2lip-onnx-hq`，模型 `wav2lip.onnx` SHA256 `5a19fe74…` 与清单一致）与 `.tools/wav2lip/env` 独立复跑真实 Wav2Lip runner（5 组全成功）：v2 输出 `a186595d…` 与提交 `after-enhance1.mp4` 逐字节一致；`--enhance 0` 输出 `e47aa44d…` 与旧基线逐字节一致、97 帧逐帧差 0；3 个非默认 `face_mode/pads` variants 输出 SHA256 与 `variants.json` 完全一致。独立指标复跑逐项复现：嘴部 Laplacian **68.664→166.442（2.42×）**、Tenengrad **570.575→1785.106（3.13×）**、脸颊 Laplacian **91.938→93.388（+1.58%，v1 为 +21.9%）**、全脸 **+1.37%**、嘴部色度 **1.052→0.877（−16.6%）**、活跃帧比例 **0.4948 不变**；新增独立 cheek 指标显示 motionMean 0.459→0.166、sourceLumaMAE 3.912→3.205 收敛。60s E2E 证据已审计（73.08s / 1080×1920 / 5.79MB / render 233.18s / 1/1 pass），并**独立复跑** `E2E=1 node --test tests/e2e/render-60s.test.mjs` **1/1 pass**（render 225.02s、73.08s、1080×1920、5,726,543B，全片解码校验通过）。
- **说明**：本结论仅为本地技术复核/可推送建议，不等于可商用发布：Wav2Lip 非商用/研究许可红线不变；未部署、未 push；未做线上抽检。

---

## 1. 复核范围与变更审阅

### 1.1 被查提交与文件

- `git diff --name-only 2cf38ed..7413563 -- frontend` → **空**：v3.1/v2 无任何前端变更；Phase A 真实浏览器结论继续有效（见 §4）。
- 产品代码仅两处：
  - `backend/src/ppt-storyboard.ts`（`bdaddd8`）+442/-?：`wrapPptDetailLines`（最多 2 行均衡换行）、`extractSteps` 的 `detailHidden`、dense 2 行 9:16 布局、16:9/1:1 详情全宽/字号、quote 阅读顺序与署名/页脚去重、5 步/各模板 `pushFooterIfDistinct`、matrix 1:1 标题均衡换行等。
  - `backend/engines/wav2lip_core.py`（`91f2388`）+108/-?：`_paste_window(face_mode,pads)` 统一裁切/粘贴/掩膜几何；`build_mouth_mask(face_mode,pads)` 响应 `face_mode`/`pads`（x 半轴随裁切宽度缩放、按窗口软裁剪）；椭圆收紧为 `center=(128,192), axes=(44,28), blur=5.0`；增强路径 `full_mask_gamma=0.6`；移除 `source_sub` 死参数；`enhance=False` 旧路径保持逐字节一致。
- 测试/文档：新增/更新 `tests/unit/ppt-v31-polish.test.mjs`、`ppt-storyboard.test.mjs`、`ppt-visual-upgrade.test.mjs`、`tests/unit/wav2lip-enhance.test.mjs`、`tests/e2e/render-60s.test.mjs`；新增 `docs/adr/0010-lipsync-v2-cheek-convergence.md`；`docs/16-ppt-storyboard-visual-upgrade.md`、`docs/review/ppt-upgrade-2026-12-25/README.md`、`docs/review/lipsync-upgrade-2026-12-25/README.md`、`docs/10`/`docs/15`/`docs/adr/0009` 同步。
- **docs 同步核对**：`docs/16` 已从 v2 spec 更新为 v3/v3.1 现状（5 模板、token/画幅缩放表、2 行详情/dense、quote 顺序、5 步去重、安全区与已知边界）；PPT README 新增 §6 v3.1（修复项/48 证据/目检/测试/已知边界）；口型 README 新增 §7 v2（修复、4s A/B、variants、60s E2E、测试）；`fb008e9` 已同步调研报告证据指针。**通过**。

---

## 2. PPT v3.1 独立复核（`bdaddd8`）

### 2.1 实际命令与输出摘要

```powershell
# 1) 独立复跑 worker 的 48 渲染 fixture（临时 detached worktree，避免覆盖提交证据）
git worktree add --detach "$env:TEMP\devflow-v31-repro-7413563" 7413563
# PATH 前置共享 .tools\pyenv\Scripts（脚本未找到 .tools 时用 python）
cd "$env:TEMP\devflow-v31-repro-7413563"
node docs/review/ppt-upgrade-2026-12-25/render-v31-fixtures.mjs
```

- 输出：**rendered 48 / failed 0 / wall 32,030ms**；48 次 preview 合计 25,675ms（单张 444–691ms，均值 535ms）；联系表 10 张（8 分组 × 6 模板 + all-business/all-sketch 各 24）；`invalid: []`；`truncatedSteps`: `steps-5-16x9-1080p-{business,sketch}`、`steps-5-1x1-1080p-{business,sketch}`（与披露一致）；`duplicateTexts: []`。
- 与提交证据逐字节比对（`phase-b/ppt-v31-rerun-verify.json`，`logs/ppt-v31-compare.log`）：
  - **48/48 PNG SHA256 完全一致**、**48/48 timeline SHA256 完全一致**、**10/10 联系表 SHA256 完全一致**；
  - 除 `render.ms` 与宿主 `fs.statSync` 块取整外，48 条 scenario 结构字段（模板/画幅/字体/卡片/详情/quoteOrder/footer/duplicate/valid）**0 差异**；`render-summary.json` 的 `pngBytes` 与实际 PNG 字节长度一致。
- 独立脚本交叉验证（本目录 `scripts/phase-b-ppt-verify.mjs --phase after --compare-before .../ppt-before --expect-quote-order "quote-glyph,quote-text,quote-support,quote-attribution"`，`logs/phase-b-ppt-after.log`、`phase-b/ppt-after/manifest.json`）：
  - **5 模板 × 3 画幅（9:16/16:9/1:1）× 2 风格 = 30/30** 计划/`validateTimeline`/画布内/渲染通过（60 张 PNG + 30 timeline + 2 联系表），与 Phase A before 对比 16 例字节相同、14 例改变（steps ×6、quote ×6、matrix-1x1 ×2，与 v3.1 目标一致）；
  - quote 内容顺序 `quote-glyph → quote-text → quote-support → quote-attribution` **通过**；5 步去重（5 卡/5 标题/第 5 步重复详情隐藏/无重复）**通过**；
  - 独立长详情压力 fixture `longDetail` 4 步/5 步 9:16 触发单行回退（见 §5 P2-1），故该脚本 `critical.longDetail=false`、`acceptancePassed=false`；这是独立压力样本的边界证据，**不是** worker fixture 失败。
- 测试：
  - `node scripts/check.mjs` → `✓ 94 modules parse`（`logs/check.log`）。
  - PPT 专项：`node --test tests/unit/ppt-storyboard.test.mjs tests/unit/ppt-v31-polish.test.mjs tests/unit/ppt-visual-upgrade.test.mjs tests/unit/ppt-review-fixes.test.mjs tests/unit/t60-ppt-title-wrap.test.mjs tests/unit/underline.test.mjs tests/unit/t57-active-handoff.test.mjs tests/integration/ppt-storyboard.test.mjs` → **53 tests / 53 pass / 0 fail**（`logs/ppt-tests.log`，27.8s）。
  - 说明：clean worktree 无 `.tools` 时该 integration 测试的 `ensureBg` 会调用 PATH 上的 `ffmpeg`（不看 `FFMPEG_PATH`），首次因 PATH 无 ffmpeg 失败；把共享 `.tools\ffmpeg\bin` 与 `.tools\pyenv\Scripts` 加到 PATH 后 53/53 通过（环境前提，docs/16 §7 已说明需 `.tools`/工具链；非产品缺陷；首次日志留档 `logs/ppt-tests-first-attempt-env.log`）。
  - 全量 unit：`node --test "tests/unit/*.test.mjs"`（共享工具链在 PATH）→ **278 tests / 277 pass / 0 fail / 1 skipped**（`logs/unit-full.log`，20.2s；skip 为既有 POSIX SIGKILL 语义测试/环境 skip）。

### 2.2 验收点逐项核对

| 核对项 | 结果 | 证据 |
| --- | --- | --- |
| 长详情 2 行不截断（4/5 步 9:16 1080p/720p、4 步 16:9/1:1） | **通过（worker fixture）**：`steps-4-9x16-1080p` 详情 2/2/1/2 行、卡高 176/176/131/176；`steps-5-9x16-1080p` 4 条详情 2/2/1/2 行、第 5 步仅标题；16:9/1:1 4 步 2 行完整 | `v31/render-summary.json`、`phase-b/ppt-v31-rerun-verify.json`、`v31/*.png` 目检 |
| 5 步 16:9/1:1 已披露例外 | **符合已披露边界**：`steps-5-16x9-1080p-*`（3 条详情 `…`；标题 2 行）、`steps-5-1x1-1080p-*`（4 条详情 `…`；标题单行预算 `…`）；无溢出/卡片重叠 | `v31/steps-5-16x9-1080p-business.png`、`v31/steps-5-1x1-1080p-*`、`docs/16` §7.3、README §6.3 |
| quote 顺序（金句→辅助句→署名）与页脚去重 | **通过**：8 个 quote case 的 `quoteOrder` 均为 `quote-text`（y≈515–783）→ `quote-support`（y≈639–1053）→ `quote-attribution`（y≈690–1118）；`footer=null`；`duplicateTexts=[]`；目检 `quote-9x16/16x9/1x1-business/sketch` 视觉顺序一致 | `v31/timelines/quote-*.json`、`v31/quote-*.png` |
| 5 步 title=detail 去重/隐藏 | **通过**：`steps-5-9x16-1080p-{business,sketch}` 均有 `step-title-5`、无 `step-detail-5`（其余 4 步详情完整）；无重复文本 | `v31/steps-5-9x16-1080p-*.png`、`phase-b/ppt-after/manifest.json`、`v31/render-summary.json` |
| 5 模板 × 4 画幅 × 2 风格 | **通过**：48/48 计划、渲染、`validateTimeline` 通过；模板命中 48/48；无 `duplicateTexts`；`matrix 1:1` 标题已均衡换行（如 `高流量 / 高信任`，无 1 字孤行） | `phase-b/ppt-v31-rerun-verify.json`、`v31/render-summary.json` |
| 无孤字/溢出/遮挡 | **目检未见**：见 §2.3；时间线边界校验 48/48 通过；README 披露的 5 步 16:9/1:1 省略为已披露例外 | `v31/contact-sheets/*`、关键原图 |
| docs/16 与 README 同步 | **通过**：docs/16 已更新 v3/v3.1 规则/边界；README §6 记录修复、48 证据、目检、测试、边界 | `docs/16-ppt-storyboard-visual-upgrade.md`、`docs/review/ppt-upgrade-2026-12-25/README.md` |

### 2.3 目检记录（Node 复制到 `%TEMP%\devflow-preview\v31\` 后 `read_image`）

- **联系表 2 张**：`all-business.jpg`（24 图：5 模板/6 场景 × 4 画幅，business）、`all-sketch.jpg`（24 图，sketch）。两张均完整可读；business 深色+暖橙、sketch 纸感+墨描边风格统一；各画幅版式/留白/字号层级正常。
- **原图抽检 19 张**（均 1080/1920/1080 原始尺寸，非缩略）：`steps-4-9x16`、`steps-5-9x16`、`steps-4-16x9`、`steps-5-16x9`、`steps-4-1x1`、`compare-4-{9x16,16x9,1x1}`、`metrics-4-{9x16,16x9,1x1}`、`quote-{9x16,16x9,1x1}`、`matrix-4-{9x16,16x9,1x1}`（均 business）+ `quote-9x16-sketch`、`matrix-4-1x1-sketch`。
  - steps：4 步/5 步 9:16 卡片内 2 行详情完整；当前卡高亮/rail 正常；无叠字/越界；5 步 9:16 卡 5 仅标题且高亮正常；5 步 16:9 详情省略为已披露例外（如「用开头钩子、三个要点和 / 结尾行动组成完整结构，…」），卡片/页脚未重叠。
  - compare：A 中性 vs B 强调、VS 圆环明显；页标题与 A/B 卡标题不重复；无溢出/孤字。
  - metrics：2×2（9:16）/ 横排（16:9）/ 横排（1:1），数值+单位分层清楚；无重叠/截断。
  - quote：金句→辅助句→署名顺序正确，大引号/强调线/卡边距正常；16:9/1:1 单行金句完整；footer 不再与署名重复。
  - matrix：2×2/横排/1:1 四卡均清晰；1:1 标题「高流量 / 高信任」等 2 行均衡，无 1 字孤行；sketch 纸纹/描边/对比正常。
- **独立边界重渲染 1 张**：`phase-b/ppt-after/long-detail-edge/long-detail-edge-9x16-1080p-business.png`（4 步、每条详情 ~33 字，seed=20261225）——4 条详情均被截为单行并带 `…`（`step-detail-*` `textLines.length=1`、`h=50`、卡高 164）。见 §5 P2-1。

---

## 3. 口型 v2 独立复核（`91f2388` + `fb008e9`）

### 3.1 实际命令与输出摘要

```powershell
# 模型目录（主仓库 .tools 无 research-lipsync；实际只读使用 hermit worktree 下模型）
# C:\Users\admin\orca\workspaces\devflow-ai\hermit\.tools\research-lipsync\models\wav2lip-onnx-hq
# wav2lip.onnx SHA256 5a19fe74e61afc1f95ad639c21f208b27e0075094e2bdbf8fc9726806ee95488（与 SHA256SUMS 一致）
# 输入先 Node fs.copyFileSync 到 %TEMP%\devflow-v2-input（规避 DSH 文件保护导致 Python 读密文）
$py = 'D:\workspace\git\ai\orca\devflow-ai\.tools\wav2lip\env\Scripts\python.exe'
$env:FFMPEG_PATH = 'D:\workspace\git\ai\orca\devflow-ai\.tools\ffmpeg\bin\ffmpeg.exe'
# 5 次真实 runner（--image/--audio 为 %TEMP% 副本；--work 为独立临时目录；均 exit 0）
python backend/engines/wav2lip_onnx_runner.py --image <tmp>\face-480x640.jpg --audio <tmp>\audio-4s.wav `
  --out <tmp>\enhance1.mp4 --work <tmp>\w --models-dir <modelDir> --enhance 1 --face-mode 0 --pads 4
# 另：enhance0（0/0/4）、fm1-pads8（1/1/8）、fm0-pads15（1/0/15）、fm1-pads4（1/1/4）
```

- 5 次 runner 全部 **exit 0**，耗时/大小/SHA256（独立复跑，单次）：

| 运行 | args（enhance/face-mode/pads） | 输出字节 | SHA256 | 与提交/预期对比 | wall |
| --- | --- | ---: | --- | --- | ---: |
| v2 默认 `enhance1` | 1 / 0 / 4 | 144,821 | `a186595d91c6790c8bd6071e9c1a51d49aaa4e72ee1e822d3dc1d1fdaba88124` | = `v2/after-enhance1.mp4` 完全一致 | 9.986s |
| `enhance0` | 0 / 0 / 4 | 147,347 | `e47aa44db08d59a971573ac0fce9460ffcd9f206f76895cd69a1e7ae3ea98319` | = 旧基线 / `v2/baseline-enhance0.mp4` 完全一致 | 8.450s |
| variant `fm1-pads8` | 1 / 1 / 8 | 158,266 | `867716f236d01f363a31003a9fe7881fcf28c7616df15adc4e16a90f89864e60` | = `v2/variants.json` 完全一致 | 9.164s |
| variant `fm0-pads15` | 1 / 0 / 15 | 138,924 | `9717e6ef2d44a67cb8b190caa6fc10f9d579b083318b1b3453afaae73de93912` | = `v2/variants.json` 完全一致 | 9.088s |
| variant `fm1-pads4` | 1 / 1 / 4 | 157,719 | `26ae650698906ed3f1cc7760975fbbeffb75e4787f5a8988e005feb618124f6f` | = `v2/variants.json` 完全一致 | 8.819s |

- 独立指标脚本（`scripts/phase-b-lipsync-verify.mjs`，同时运行既有 `docs/research/independent/lipsync-ab-metrics.py` 与本目录新增 `phase-b-lipsync-metrics.py`）：

```powershell
node docs/review/independent-browser-2026-12-28/scripts/phase-b-lipsync-verify.mjs `
  --baseline docs/review/lipsync-upgrade-2026-12-25/baseline/onnx-baseline.mp4 `
  --v1 docs/review/lipsync-upgrade-2026-12-25/after/onnx-enhanced.mp4 `
  --after docs/review/independent-browser-2026-12-28/phase-b/lipsync-after/rerun-enhance1.mp4 `
  --enhance0 docs/review/independent-browser-2026-12-28/phase-b/lipsync-after/rerun-enhance0.mp4 `
  --e2e-report docs/review/independent-browser-2026-12-28/phase-b/e2e-60s-rerun/report.json `
  --out docs/review/independent-browser-2026-12-28/phase-b/lipsync-after/metrics-rerun.json
```

- 输出 **exit 0；全部 checks = true**：`enhance0ByteIdentical`、`enhance0FramesIdentical`、`mouthLaplacianImproved`、`mouthTenengradImproved`、`cheekSpilloverConverged`、`cheekLaplacianWithin10pct`、`faceLaplacianWithin10pct`、`mouthChromaNotWorse`、`existingToolCrossCheck`、`e2ePassed`。证据：
  - `phase-b/lipsync-after/metrics-rerun.json`（总验证 JSON）
  - `phase-b/lipsync-after/phase-b-metrics.json`（新独立指标明细）
  - `phase-b/lipsync-after/existing-lipsync-ab-metrics.json`（既有独立工具明细，交叉核对嘴部 Laplacian 完全一致 delta=0）
  - `phase-b/lipsync-after/worker-vs-independent-metrics.json`（worker v2 指标 vs 独立工具逐项对比）
  - `phase-b/lipsync-after/rerun-*.mp4` / `rerun-*.log`（独立复跑产物与 runner 日志）
  - `logs/phase-b-lipsync-after.log`

### 3.2 4s A/B 指标（同人同音频 4.00s / 97 帧 / 25fps / 480×640）

| 指标（97 帧均值，固定 ROI） | 旧基线 | v1 | **v2 独立复跑** | v2 vs 基线 | 判定 |
| --- | ---: | ---: | ---: | --- | --- |
| 嘴部 ROI Laplacian 方差 | 68.664 | 164.281 | **166.442** | **2.42×** | 通过（≥2×） |
| 嘴部 ROI Tenengrad | 570.575 | 1,807.943 | **1,785.106** | **3.13×** | 通过（提升） |
| 嘴部 ROI 高频标准差 | 1.354 | 2.661 | **2.652** | 1.96× | 通过 |
| 脸颊 ROI Laplacian 方差 | 91.938 | 112.075 (+21.9%) | **93.388** | **+1.58%** | 通过（收敛，≤+10%） |
| 脸颊 ROI Tenengrad | 172.225 | 248.018 | **215.285** | +25.0% | 残留（worker 已披露为已知边界；不阻断） |
| 全脸 ROI Laplacian 方差 | 1,515.117 | 1,548.270 | **1,535.905** | **+1.37%** | 通过（≈+1.4%） |
| 嘴部色度 MAE（对源脸，首帧口径） | 1.052 | 0.864 | **0.877** | **−16.6%** | 通过（≤基线） |
| 活跃帧比例 | 0.4948 | 0.4948 | **0.4948** | 不变 | 通过 |
| 嘴部运动/音频弱相关（zero / best） | 0.1147 / 0.3354@−2 | 0.0716 / 0.3246@−6 | **0.0705 / 0.3217@−6** | 基本持平 | 仅弱代理，不作准确率判据 |
| `--enhance 0` vs 旧基线 | — | 0.0 / 0.0 | **SHA256 逐字节一致 + 97/97 帧差 0** | 通过 | 通过 |
| 新增独立 cheek 外溢：motionMean（帧差） | 0.459 | 0.400 | **0.166** | **−63.8%**（vs v1 −58.5%） | 通过（收敛） |
| 新增独立 cheek：chromaMaeMean（对源脸） | 0.704 | 0.654 | **0.646** | −8.2% | 通过 |
| 新增独立 cheek：sourceLumaMaeMean（对源） | 3.912 | 3.908 | **3.205** | −18.1% | 通过 |

- 口径说明：worker 的色度 1.052→0.877 与既有独立 `lipsync-ab-metrics.py` 一致（首帧 ROI 口径）；本目录 `phase-b-lipsync-metrics.py` 另算 97 帧均值（1.235→1.209），不混用口径；所有核心数值三方（worker / existing independent / new independent）逐项一致（见 `worker-vs-independent-metrics.json`）。
- `enhance0`：SHA256 `e47aa44d…` 与旧基线一致，97 帧 `framesDifferent=0`、`maxFrameMeanAbsDiff=0`。
- 非默认参数：`face_mode=1,pads=8`、`face_mode=0,pads=15`、`face_mode=1,pads=4` 真实 runner 均成功且输出 SHA256 与 `variants.json` 一致；对应单测（mask 响应 pads/face_mode、非默认增强/旧路径 parity）通过。
- 耗时：worker 2 次/模式中位 wall 9.402s vs 8.915s（+5.5%）、runner +5.3%，另一批 −5.9%/−5.0%（波动内）；本次独立复跑为单次 wall（上表），受并发/机器负载影响未做 2 次中位，未发现性能异常。

### 3.3 60s E2E 证据审计 + 独立复跑

- **审计 worker 证据**（`docs/review/lipsync-upgrade-2026-12-25/v2/e2e-60s-report.json` / `e2e-60s.log` / `e2e-60s-contact-sheet.jpg` / `e2e-60s-poster.jpg`，目检联系表与封面）：
  - `73.08s` / `1080×1920` / H.264 yuv420p 25fps / AAC 单声道 24kHz / `5,793,585B` / render wall **233.18s** / 测试进程 267.35s / **1/1 pass** / 全片 `ffmpeg -f null -` 解码 0 错；耗时分解 `配音 12.5s · 插图 3.9s · 人物动画 0.0s · 数字人 129.6s · 分镜动画 30.3s · 合成 56.7s · 总耗时 233.1s`；联系表可见手绘/PPT 分镜、PiP 2D 主播、字幕与片尾，无异常画面。与 README §7.3/docs/15 记载一致。
- **独立复跑**（`E2E=1 node --test tests/e2e/render-60s.test.mjs`，隔离 temp data、端口 8894，`VOICESTAGE_TOOLS`/`FFMPEG_PATH`/`FFPROBE_PATH` 指向共享工具链，使用本地 SAPI `vo_huihui`）：
  - **exit 0；1/1 pass**；测试进程 `duration_ms 259,234.9`；独立 report `phase-b/e2e-60s-rerun/report.json`：project `prj_a3c192d909`，成片 **73.08s / 1080×1920 / 5,726,543B**，render wall **225.02s**，耗时分解 `配音 10.9s · 插图 3.6s · 人物动画 0.0s · 数字人 131.6s · 分镜动画 30.4s · 合成 47.0s · 总耗时 223.7s`；测试内部完成 `ffprobe`、H.264/AAC 流断言、字幕/插图资产断言与全片解码检查。独立生成 `phase-b/e2e-60s-rerun/evidence/60s-contact-sheet.jpg`、`60s-poster.jpg` 已目检（内容与布局正常）。
  - 与 worker 运行差异：成片 5,726,543B vs 5,793,585B、render 225.02s vs 233.18s（TTS/编码耗时与输入微小差异，均通过相同断言；非缺陷）。
- **口径限制**：该 60s E2E 走默认内置 2D 形象 + 本地 SAPI + 真实 TTS/插图/分镜动效/字幕/合成全链路；**未跑 60s 上传照片 Wav2Lip 完整成片**（worker README §7.3 已披露；上传照片口型路径由 4s 真实 runner A/B、variants、TS `renderLipSync` 冒烟与 `lipsync-fallback` 集成 8/8 覆盖）。

### 3.4 测试

- `node scripts/check.mjs` → `✓ 94 modules parse`。
- 口型相关 unit + integration：`node --test tests/unit/{lip-sync,lip-sync-cache,wav2lip-enhance,wav2lip-runner,wav2lip-color,wav2lip-color-evidence,avatar-engine}.test.mjs tests/integration/{lip-sync-health,lip-sync-status,lipsync-fallback}.test.mjs` → **52 tests / 51 pass / 0 fail / 1 skipped**（`logs/lipsync-tests.log`，136.7s；skip 为既有 POSIX SIGKILL 语义测试；含 `build_mouth_mask honors pads and face_mode...`、`non-default face_mode/pads ... legacy parity` 等真实 Python 用例）。worker 证据 `v2/tests/unit-related.log` 44/43/1 skip、`integration-lipsync.log` **8/8**、`unit-full.log` **272/271/0/1 skip** 与声明一致。
- 全量 unit（独立）：**278 tests / 277 pass / 0 fail / 1 skipped**（`logs/unit-full.log`，20.2s）。

---

## 4. UI / Phase A 结论延续（不重跑浏览器全量）

```powershell
git diff --name-only 2cf38ed..7413563 -- frontend
# 输出为空
```

- v3.1/v2 **无任何前端文件变更**（产品改动仅 `backend/src/ppt-storyboard.ts` 与 `backend/engines/wav2lip_core.py`）。
- 因此 Phase A 的 `docs/review/independent-browser-2026-12-28/REPORT-browser.md`（真实 Chrome/CDP 桌面 1440×900 + 移动 390×844，commit `12d2d66`）结论继续有效：`browser-recheck` 225/236（11 项仅桌面主按钮高度 P2）、`mobile-check` 57/57、`ui-smoke` 25/25（真实渲染 40.5s 成片可播/图文 7 页）、3 个新模板标签（关键数据/金句观点/四象限矩阵）API+页面桌面/移动均可见；P0/P1=0；既有 P2 为移动插图卡标题窄列换行、桌面主按钮 38/31px、移动新建首屏预览置顶。按任务要求**未重跑**浏览器全量。

---

## 5. 问题清单（P0 / P1 / P2）

**P0：无。P1：无。**

| ID | 优先级 | 位置 | 现状与证据 | 影响/归属 | 建议 |
| --- | --- | --- | --- | --- | --- |
| P2-1 | P2 | PPT v3.1 · `ppt-steps` 9:16 4/5 步长详情边界 | 独立压力 fixture（4 步、每条详情 ~33 字、仍在 2 行可容纳范围）在 9:16 1080p 返回 `step-detail-*` 单行 + `…`（`textLines.length=1`、卡高 164）；5 步长详情同理 1 行。原因：2 行 dense 总高略超内容带，代码回退 `detailBudget=1`。worker fixture（详情 ~27–30 字）2 行通过；docs/16 §7 仅披露 5 步 16:9/1:1。证据：`phase-b/ppt-after/long-detail-edge/long-detail-edge-9x16-1080p-business.png`、`timeline.json`、`summary.json`、`phase-b/ppt-after/manifest.json`（`longDetail`/`longDetail5` checks） | 特定长度组合下核心详情被 1 行省略（旧 P2-1 的边界残留）；视觉无溢出/遮挡；不影响已交付 fixture/常规长度 | 建议：① 在 docs/16 §7 与 README §6.3 明确披露“4/5 步全部详情较长导致 2 行总高超内容带时回退 1 行”；② 后续可考虑 dense 模式下再降 padding/gap 或自适应 30px 详情字号以保住 2 行；不阻断本轮 Go |
| P2-2 | P2 | Phase A 既有 UI 项（延续，非本轮引入） | `REPORT-browser.md` §6：移动 390 插图卡标题窄列换行（P2-1）、桌面主按钮 38/31px <40 规范（P2-2）、移动新建首屏预览置顶（P2-3）；本轮前端无变更 | 既有体验问题；不影响本轮功能 | 延续 Phase A 建议，后续 UI 迭代处理 |

**已披露/接受的已知边界（非新问题）**：
- PPT：5 步 16:9/1:1 额外画幅 5 窄列详情省略；1:1 标题单行预算超长省略；无 LibreOffice/native pptx；sketch 对比度由单测+目检保证；未部署/线上抽帧。
- 口型：Wav2Lip 非商用/研究许可红线（商用仍需授权/替换）；脸颊 Tenengrad 仍 +25.0%（Laplacian 已 +1.58%）；60s E2E 为内置 2D 形象而非上传照片 Wav2Lip；本机无 GPU/Docker；未部署/线上。

---

## 6. 证据索引（本目录相对路径）

```text
docs/review/independent-browser-2026-12-28/
├─ REPORT-phase2-v31.md                     # 本报告
├─ phase-b/
│  ├─ ppt-before/                           # Phase A 当前 main before 基线（30 case×2 帧）
│  ├─ ppt-v31-rerun-verify.json             # 临时 worktree 复跑 48 PNG/48 timeline/10 联系表逐字节比对
│  ├─ ppt-after/
│  │  ├─ manifest.json                      # 独立 30 case before/after + quote/5步/长详情检查
│  │  ├─ contact-business.png / contact-sketch.png
│  │  ├─ <case>-early.png / <case>-late.png（60 张）、timelines/（30）
│  │  └─ long-detail-edge/                  # P2-1：长详情压力 fixture 真图 + timeline + summary
│  ├─ lipsync-after/
│  │  ├─ rerun-enhance1.mp4 / rerun-enhance0.mp4 / rerun-{fm1-pads8,fm0-pads15,fm1-pads4}.mp4
│  │  ├─ rerun-*.log（runner 输出）
│  │  ├─ metrics-rerun.json、phase-b-metrics.json、existing-lipsync-ab-metrics.json
│  │  └─ worker-vs-independent-metrics.json
│  └─ e2e-60s-rerun/
│     ├─ report.json                        # 独立复跑 E2E 结果（73.08s/1080×1920/225.02s）
│     └─ evidence/{60s-contact-sheet.jpg,60s-poster.jpg}
├─ logs/
│  ├─ check.log、ppt-tests.log、ppt-tests-first-attempt-env.log、unit-full.log
│  ├─ ppt-v31-worker-rerun.log、ppt-v31-compare.log、phase-b-ppt-after.log
│  ├─ lipsync-tests.log、phase-b-lipsync-after.log、lipsync-compare.log、long-detail-edge.log
│  └─ e2e-60s-rerun.log
└─ scripts/
   ├─ phase-b-ppt-verify.mjs（更新：5 步隐藏重复详情检查语义）
   ├─ render-ppt-longdetail-edge.mjs（P2-1 真图渲染）
   └─ phase-b-lipsync-verify.mjs（更新：cheek/face 10% 阈值、首帧色度、E2E 55–90s/分辨率检查）
```

外部被查证据（只读引用）：
- PPT：`docs/review/ppt-upgrade-2026-12-25/v31/{*.png, timelines/*.json, contact-sheets/*, render-summary.json}`、`render-v31-fixtures.mjs`、`README.md`、`docs/16-ppt-storyboard-visual-upgrade.md`
- 口型：`docs/review/lipsync-upgrade-2026-12-25/v2/{baseline-enhance0.mp4, after-enhance1.mp4, metrics.json, variants.json, timings.json, e2e-60s-report.json, e2e-60s.log, e2e-60s-contact-sheet.jpg, e2e-60s-poster.jpg, tests/*}`、`README.md`、`docs/adr/0010-lipsync-v2-cheek-convergence.md`、`docs/10`/`docs/15`
- 基线：`docs/review/lipsync-upgrade-2026-12-25/baseline/onnx-baseline.mp4`、`after/onnx-enhanced.mp4`、`docs/research/data/lipsync/samples/{face-480x640.jpg,audio-4s.wav}`

---

## 7. 未验证项 / 限制

1. **未部署、未 push、未线上抽验**：`devflow.codit.top` 仍 530；本报告为本地复核；origin 尚未 push（待 PM/协调人决定）。
2. **无 GPU/Docker**：口型 4s 与 E2E 均 CPU 本机；未测 GPU provider/容器构建。
3. **60s 上传照片 Wav2Lip 完整成片未重跑**：60s E2E 为内置 2D 形象 + SAPI；照片 Wav2Lip 路径由 4s runner、variants、TS smoke、lipsync-fallback 集成覆盖；已如实标明。
4. **无 LibreOffice/Office/Pandoc**：未验证原生 PPTX/Office 排版（v3.1 非目标）。
5. **独立 PPT 压力边界（P2-1）已记录**：不是 worker fixture 失败；`phase-b/ppt-after/manifest.json` 的 `critical.longDetail=false` / `acceptancePassed=false` 对应此压力 fixture 回退，`quoteOrder`/`fiveStepDedup`/`matrix` 均 true；worker 的 48 图与 5 模板×4 画幅×2 风格证据 48/48 通过。
6. **时间盒**：口型独立复跑为单次 wall（worker 提供 2 次/模式中位）；未做 2 次独立计时中位。
7. **未重跑 Phase A 浏览器全量**：前端零变更，直接引用 Phase A 报告与证据。
