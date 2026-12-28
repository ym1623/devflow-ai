# Phase B 独立复核计划与可重复命令清单（PPT v3.1 / 口型 v2）

- 角色：独立复核/QA worker（非实现者；不修改 `backend/**`、`frontend/**`、既有产品测试、`docs/06-task-list.md`）
- 适用：A/B 交付 PPT v3.1 与口型 v2 之后；本阶段只准备工具与 baseline，**尚未评判 v3.1 / v2 改动**。
- 工具与 baseline 均位于 `docs/review/independent-browser-2026-12-28/`：
  - `scripts/browser-recheck.mjs`、`scripts/layout-probe.mjs`：真实 Chrome/CDP 浏览器复验（沿用 `tests/browser/mobile-check.mjs` 同款 CDP 启动方式，不修改既有测试）
  - `scripts/phase-b-ppt-verify.mjs`：PPT 固定输入渲染矩阵 + 长详情/顺序/五步去重断言 + before/after 对比
  - `scripts/phase-b-lipsync-verify.mjs` + `scripts/phase-b-lipsync-metrics.py`：4s 口型 A/B 指标 + cheek 外溢指标 + `--enhance 0` 哈希/逐帧一致性 + 60s E2E 校验
  - `phase-b/ppt-before/`：Phase A 已在当前 main（`2cf38ed`）生成 before 证据（30 例 × 2 帧 + 时间线 + 联系表 + manifest）
  - `phase-b/lipsync-self-test/`：Phase A 在 v1 现有产物上跑通 harness 的自检结果（不冒充 v2 结果）

## 1. 交付环境与隔离原则

- Windows，Node 24.19，无 GPU/Docker；共享工具目录：
  - Python（Pillow/numpy）：`D:\workspace\git\ai\orca\devflow-ai\.tools\pyenv\Scripts\python.exe`
  - ffmpeg/ffprobe：`D:\workspace\git\ai\orca\devflow-ai\.tools\ffmpeg\bin\{ffmpeg,ffprobe}.exe`
  - Wav2Lip 评测 Python（OpenCV/numpy）：`D:\workspace\git\ai\orca\devflow-ai\.tools\wav2lip\env\Scripts\python.exe`
- A/B 交付后建议在**临时 detached worktree**（`%TEMP%`）或独立 worktree 复核，避免踩到实现者工作树；本分支只新增复核证据/报告，不 push/deploy。
- 数据隔离：任何本地服务都用 `VOICESTAGE_DATA=%TEMP%\devflow-<phase>-data`，端口用 8895/8896 等非 8787 端口；不读写 main `data/`。
- 浏览器复验需要 users 模式账号时，只通过临时环境变量提供一次性本地口令，不写入报告/日志/git。
- Windows 注意：PowerShell `Start-Process` 传入环境含 `NO_PROXY`/`no_proxy` 时可能报“字典中的关键字冲突”；用 `node` 的 detached `spawn(..., { env, detached: true, stdio: ['ignore', out, err] })` 启动本地服务可绕过（Phase A 已实测）。

## 2. Phase B 步骤 0：代码与测试基线确认

```powershell
# 复核 A/B 交付 commit（把 <AB_COMMIT> 换成实际 hash；不要修改实现者 worktree）
git -C D:\workspace\git\ai\orca\devflow-ai worktree add --detach "$env:TEMP\devflow-ab-review" <AB_COMMIT>
cd "$env:TEMP\devflow-ab-review"

node scripts/check.mjs
node --test "tests/unit/ppt-storyboard.test.mjs" "tests/unit/ppt-review-fixes.test.mjs" "tests/unit/wav2lip-enhance.test.mjs" "tests/unit/lipsync-fallback.test.mjs"
# 需要时跑全量：node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
```

记录：commit、subject、测试命令与真实退出码/通过数；任何失败都如实写入 Phase B 报告，不用未跑/口头结论代替。

## 3. PPT v3.1 after 复核（长详情 2 行 / quote 顺序 / 5 步去重 / 5 模板×多画幅×sketch）

### 3.1 一键矩阵 + 断言

```powershell
$env:DEVFLOW_REVIEW_PYTHON = 'D:\workspace\git\ai\orca\devflow-ai\.tools\pyenv\Scripts\python.exe'
$env:VOICESTAGE_DATA = "$env:TEMP\devflow-ab-ppt-data"   # 避免 import config 在工作树创建 data/

node docs/review/independent-browser-2026-12-28/scripts/phase-b-ppt-verify.mjs `
  --phase after `
  --compare-before docs/review/independent-browser-2026-12-28/phase-b/ppt-before `
  --expect-quote-order "quote-glyph,quote-text,quote-support,quote-attribution"
```

说明：
- `--expect-quote-order` 的期望顺序以 A/B 交付说明/验收标准为准；Phase A 记录到当前 main before 的内容顺序为 `quote-glyph → quote-text → quote-attribution → quote-support`（manifest 的 `quoteOrder.contentOrder` 可查），如 v3.1 的修复目标是其他顺序，把 `--expect-quote-order` 改成交付标准顺序即可；不传该参数时仅记录顺序与 `at` 单调性，不强制判定。
- 脚本固定输入、seed=20261225，覆盖：
  - 5 模板（`ppt-steps` / `ppt-compare-cards` / `ppt-metrics` / `ppt-quote` / `ppt-matrix`）× 3 画幅（9:16 / 16:9 / 1:1）× 2 风格（business / sketch）= 30 例；
  - 每例渲染 `early`（窗口 28%）与 `late`（窗口 86%）两帧，共 60 张 PNG；输出时间线与 `contact-business.png` / `contact-sketch.png`；
  - `longDetail`（4 步长详情）与 `longDetail5`（5 步长详情）：断言每张卡片 `step-detail-*` 的 `textLines.length <= 2`，固定长详情至少 1 条达到 2 行且全文无省略号、未被截断；
  - `fiveStep`（5 步固定输入）：断言恰好 5 张卡/5 个 step-title/5 个 step-detail，`title !== detail`，标题/详情互不重复，页标题不等于卡片标题；
  - `matrix`：每例 `planPptStoryboard` 模板命中、`validateTimeline().ok`、元素全部留在画布内、两帧 PNG 非空且 `sha256` 记录；自动与 `phase-b/ppt-before/manifest.json` 对比（同用例 before/after 哈希是否变化）。
- 验收判定（脚本 `--phase after` 退出码 1 表示未过）：`critical.longDetail && critical.quoteOrder && critical.fiveStepDedup && critical.matrix` 全为 true；`compare` 仅作证据对比，不要求所有图都不同（未变更用例允许相同）。
- Phase A 已生成的 before baseline 结果（`phase-b/ppt-before/manifest.json`）：
  - `critical.matrix = true`（30/30 计划/校验/边界/渲染通过，60 PNG）
  - `critical.longDetail = false`：4/5 步长详情当前全部单行省略（`textLines.length=1` 且带 `…`）
  - `critical.fiveStepDedup = false`：第 5 步 `step-title-5 === step-detail-5 === "每周检查结果持续迭代"`
  - `critical.quoteOrder = true`（顺序已记录，待 v3.1 标准核对）
- 目检要求：逐张检查 `phase-b/ppt-after/contact-business.png`、`contact-sketch.png` 与关键单图（至少每个模板 9:16 稳定帧 + 一个 16:9 + 一个 1:1 + sketch 对照），并核对长详情/quote/5 步的对应截图；不能只看 JSON。

### 3.2 复用既有独立基线渲染器（同输入 before/after 对照）

```powershell
$env:DEVFLOW_REVIEW_PYTHON = 'D:\workspace\git\ai\orca\devflow-ai\.tools\pyenv\Scripts\python.exe'
node docs/research/independent/render-ppt-baseline.mjs --out "$env:TEMP\ppt-after-baseline"
# 比较 4 张 PNG / timeline 与你 phase-b/ppt-before 的同名固定输入；记录命令、耗时、字体
```

若 A/B 交付自带 `docs/review/ppt-upgrade-2026-12-25/render-upgrade-fixtures.mjs` 更新版，可额外跑 `--phase=after` 复核其 11 张版本；独立证据仍以本目录脚本为准。

### 3.3 浏览器/UI 复验（若 v3.1 涉及前端标签或设置页）

```powershell
# 启动隔离服务（users 模式，独立 data，端口 8895）后：
$env:QA_USER = 'qa_review'; $env:QA_PASS = '<local-temp-password>'
node docs/review/independent-browser-2026-12-28/scripts/create-fixture.mjs --base http://127.0.0.1:8895 --out docs/review/independent-browser-2026-12-28/logs/fixture-ab.json
node docs/review/independent-browser-2026-12-28/scripts/browser-recheck.mjs --base http://127.0.0.1:8895 --fixture docs/review/independent-browser-2026-12-28/logs/fixture-ab.json --user $env:QA_USER --pass $env:QA_PASS
node tests/browser/mobile-check.mjs http://127.0.0.1:8895 --out docs/review/independent-browser-2026-12-28/ab-mobile-check --project <combinedId> --user $env:QA_USER --pass $env:QA_PASS
```

复验基线见 `REPORT-browser.md`：`browser-recheck.mjs` 236 项中 225 通过（11 项失败均为桌面端 primary 按钮高度 38px/31px < 40px 规范阈值 P2），移动端触控/溢出/顶栏/标签全部通过；`mobile-check.mjs` 57/57、`ui-smoke.mjs` 25/25。

## 4. 口型 v2 复核（4s A/B 指标 + cheek 外溢收敛 + enhance0 逐字节一致 + 60s E2E）

### 4.1 4s A/B 指标与逐字节校验

固定输入（沿用既有独立复核样本，不替换）：
- 人脸：`docs/research/data/lipsync/samples/face-480x640.jpg`
- 音频：`docs/research/data/lipsync/samples/audio-4s.wav`（4.00s，25fps 97 帧）
- 旧基线：`docs/review/lipsync-upgrade-2026-12-25/baseline/onnx-baseline.mp4`
- v1 增强：`docs/review/lipsync-upgrade-2026-12-25/after/onnx-enhanced.mp4`

```powershell
$env:DEVFLOW_REVIEW_WAV2LIP_PYTHON = 'D:\workspace\git\ai\orca\devflow-ai\.tools\wav2lip\env\Scripts\python.exe'
node docs/review/independent-browser-2026-12-28/scripts/phase-b-lipsync-verify.mjs `
  --baseline docs/review/lipsync-upgrade-2026-12-25/baseline/onnx-baseline.mp4 `
  --v1 docs/review/lipsync-upgrade-2026-12-25/after/onnx-enhanced.mp4 `
  --after <v2 after mp4> `
  --enhance0 <v2 --enhance 0 mp4> `
  --audio docs/research/data/lipsync/samples/audio-4s.wav `
  --source docs/research/data/lipsync/samples/face-480x640.jpg `
  --cheek-metric motionMean --cheek-converge-from baseline `
  --e2e-video <60s 成片 mp4> --e2e-report <60s job/检查 json> `
  --out docs/review/independent-browser-2026-12-28/phase-b/lipsync-after/metrics.json
```

脚本检查项（`--phase` 为 verify 模式时退出码 1 表示未过）：
- `enhance0ByteIdentical`：`--enhance 0` 输出与 old baseline **SHA256 完全相等**（v1 已验证为 `e47aa44db08d59a971573ac0fce9460ffcd9f206f76895cd69a1e7ae3ea98319`）；
- `enhance0FramesIdentical`：97 帧逐帧 `framesDifferent === 0`、`maxFrameMeanAbsDiff === 0`；
- `mouthLaplacianImproved` / `mouthTenengradImproved`：v2 after 嘴部 ROI 的 Laplacian 方差/Tenengrad 高于 old baseline（同时输出相对 v1 的比值与 chroma MAE 变化）；
- `cheekSpilloverConverged`：按 `--cheek-metric`（默认 `motionMean`，可选 `chromaMaeMean`/`sourceLumaMaeMean`/`laplacianVarMean`/`tenengradMean`）对比 `--cheek-converge-from`（baseline 或 v1）；输出 `phase-b-metrics.json` 的 `rois.cheek` 全部指标与 deltas 供交叉判断；
- `existingToolCrossCheck`：新工具 `phase-b-lipsync-metrics.py` 与既有 `docs/research/independent/lipsync-ab-metrics.py` 的嘴部 Laplacian 结果一致；
- 可选 `e2ePassed`：60s 成片 `ffprobe` 时长 55–65s、分辨率 1080×1920、含音频流；`--e2e-report` 若含 `status/durationSec` 则要求 `done` 与 55–65s。

Phase A 自检（`--self-test`，当前 v1 产物）已通过：嘴部 Laplacian 68.664→164.281（2.39×）、Tenengrad 570.575→1807.943（3.17×）、cheek `motionMean` 0.459→0.400、`chromaMaeMean` 0.704→0.654，enhance0 SHA256 与逐帧一致；证据 `phase-b/lipsync-self-test/metrics.json`、`phase-b/lipsync-self-test/phase-b-metrics.json`。

### 4.2 60s E2E 复跑与校验

在独立 data/端口（auth off 或 users 均可）与共享 `.tools` 下运行真实 60s E2E；需按 A/B 交付说明把 `DEVFLOW_LIP_SYNC_PYTHON` / `DEVFLOW_LIP_SYNC_MODEL_DIR` 指向本地验证环境（权重不入 git）：

```powershell
$env:VOICESTAGE_DATA = "$env:TEMP\devflow-ab-e2e-data"
$env:VOICESTAGE_TOOLS = 'D:\workspace\git\ai\orca\devflow-ai\.tools'
$env:DEVFLOW_AUTH_MODE = 'off'
$env:E2E = '1'
node --test tests/e2e/render.test.mjs
# 或通过本地 API 创建 60s 项目→等待 job done→记录 job JSON / 视频路径 / ffprobe / 耗时分解
```

检查：`job.status=done`、视频时长 55–65s、1080×1920、有音轨、耗时分解（口型/分镜/合成/总耗时）写入报告；将 job JSON 或证据文件路径传给 `phase-b-lipsync-verify.mjs --e2e-video ... --e2e-report ...`。若无 GPU/模型环境导致 Wav2Lip 实际走降级路径，必须把 `health.lipSync.ready/degraded` 与 job 日志写入报告，不得把降级结果冒充 v2 实测。

## 5. Phase B 报告模板与交付

- 输出：`docs/review/independent-browser-2026-12-28/phase-b/REPORT-ppt-v31.md`、`REPORT-lipsync-v2.md`（本阶段尚未生成，A/B 交付后填写）
- 每份至少包含：被查 commit、命令与退出码、manifest/指标 JSON 路径、截图/联系表清单与逐项目检结论、before/after 对照、P0/P1/P2 问题表（含证据路径与非本轮既有问题标注）、未验证项/限制、Go/No-Go 建议。
- 判定：P0/P1 未清零不得给“通过”；`enhance0` 非逐字节一致、口型指标未提升、或长详情/5 步去重/quote 顺序未达标，均按不通过/退回处理。
- 分支只 commit `docs/review/independent-browser-2026-12-28/**`，不 push/deploy，不修改产品代码/既有测试/`docs/06-task-list.md`。
