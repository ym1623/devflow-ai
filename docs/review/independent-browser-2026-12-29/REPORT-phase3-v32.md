# 独立复核报告 — Phase C（T-70 / item 43）：UI v3.2、PPT v3.2 与口型 v3

- **日期**：2026-12-29（系统时间）
- **角色**：独立复核/QA worker（非实现者；本轮只新增 `docs/review/independent-browser-2026-12-29/**`，未改 `backend/**`、`frontend/**`、产品测试、docs/06、main；未 push）
- **复核基线**：`origin/main` **`af858b8`**（此前基线 `85e9105`）；本分支 `ym1623/larvacean` 已 `git merge --no-edit af858b8`（fast-forward，干净），包含：
  - UI v3.2：`b7744cb`（仅 `frontend/public/styles.css`）、`bfe75d0` 证据、`455a6ce` 报告，merge `af858b8`
  - PPT v3.2：`6927a80`、`3062c8d`、`26b9836`、`96f3856`、`bb84187`、`72629b1`，merge `4dc22fc`
  - 口型 v3：`2c1badd`、`1a81a75`、`8f372fe`、`26c9646`、`68c0bed`，merge `9090841`
- **复核方式**：真实独立复跑（真实 Chrome/CDP、隔离 temp data/端口、真实 Wav2Lip ONNX CPU runner + 模型、真实 60s 上传照片 E2E、临时 detached worktree 重渲染 PPT、共享 `.tools`）；不采信自述；截图/联系表均复制到 `%TEMP%` 后 `read_image` 目检。
- **证据目录**：`docs/review/independent-browser-2026-12-29/`（`logs/`、`screenshots/`、`existing-mobile-check/`、`ui-smoke/`、`phase-c/`、`scripts/`）

---

## 0. 结论与 Go/No-Go

| 模块 | 结论 | P0 | P1 | P2 |
| --- | --- | ---: | ---: | ---: |
| UI v3.2 | **通过（Go）** | 0 | 0 | 0 新增（Phase A 3 项 P2 已关闭） |
| PPT v3.2 | **通过（Go）** | 0 | 0 | 1 项观察（P2-1 安全余量，非缺陷） |
| 口型 v3 | **通过（Go）** | 0 | 0 | 2 项观察（P2-2 脸颊 Tenengrad/ADR 范围、P2-3 日志进度行编码） |
| 综合 | **Go（P0/P1 = 0；可合入/推送）** | 0 | 0 | 见 §6（均不阻断） |

- **UI v3.2**：`frontend/public/styles.css` 仅 **+31/-2**，是唯一前端改动；既有产品测试与浏览器 QA 脚本/阈值 **零修改**（`git diff --name-status 85e9105..af858b8 -- tests` 仅新增 `tests/e2e/render-60s-photo.test.mjs` 与 `tests/unit/ppt-v32-boundaries.test.mjs`；`tests/browser/**` 与 `browser-recheck.mjs` diff 为空）。独立隔离环境（8895/8896/9333，temp data，临时口令不入库）复跑：`browser-recheck` **236/236**（原 11 项按钮高度失败清零）、`mobile-check` **57/57**、`ui-smoke` **25/25**（含真实 40s 渲染 `done @100%` 与 `1080x1920` readyState=4 播放，CPU 空闲下 worker 的 21/25 未复现，无需 baseline 对照）。独立 probe 确认：桌面主按钮全部 40px、移动全部 44px；移动插图卡单列 **290px**、标题 15px 单行、类型/时间 11px 无 overlap；移动新建首屏 preview `order:-1`、完整在首屏内（bottom 619/844）、`#wizard-step` 顶 645 与选题输入顶 782 均在首屏；无横向溢出。目检 5 张关键截图无异常。
- **PPT v3.2**：临时 detached worktree af858b8 独立重跑 `render-v32-fixtures.mjs` → **68/68 渲染、0 失败、wall 50.49s**；与提交 v32 证据比对 **68/68 PNG、68/68 timeline、14/14 联系表 SHA256 逐字节一致**，v31-compare 仅 `generatedAt` 不同、结构 0 差异。旧 v31 48 项 **44 项逐字节一致 + 4 项预期变化**（`steps-5-{16x9,1x1}-1080p-{business,sketch}`）。`long4/long40` 9:16 4/5 步每条详情均 **2 行完整、无单行回退、无 `…`**（1080p/720p × 双风格）；`extreme5` 5 步 16:9/1:1 详情 **3 行完整**（3×2/5 列布局保持）；时间线全部有效、无 audit issue、卡片不相交、不压字幕/页脚。docs/16 与 PPT README 已同步 v3.2 规则与边界。
- **口型 v3**：`backend/engines/wav2lip_core.py`、`wav2lip_onnx_runner.py`、`backend/src/lip-sync.ts` 对 `85e9105` diff **为空**（无算法/依赖/契约改动）；`THIRD_PARTY_NOTICES.md` 未改，Wav2Lip 非商用/研究许可红线未变。独立重跑真实 Wav2Lip runner 5 组（enhance1/enhance0/3 variants）全 exit 0，SHA 与 v3/v2 期望完全一致（`a186595d…`、`e47aa44d…`、`867716f2…`、`9717e6ef…`、`26ae6506…`）；指标逐项复现：嘴部 Laplacian **68.664→166.442（2.42×）**、Tenengrad **570.575→1785.106（3.13×）**、脸颊 **91.938→93.388（+1.58%）**、全脸 **+1.37%**、色度 **1.052→0.877**、活跃帧 **0.4948 不变**、enhance0 与旧基线逐字节且 97/97 帧差 0。**独立复跑 60s 上传照片真实 E2E**（`E2E=1 node --test tests/e2e/render-60s-photo.test.mjs`，模型 `hermit/.tools/research-lipsync/models/wav2lip-onnx-hq`）**1/1 pass**：renderWall **196.67s**、成片 **76.4s / 1080×1920 / 7,946,484B**、H.264+AAC、全片解码 0 错；日志/报告确认真实 `Wav2Lip 照片口型（CPU）` 路径（`cached:false`、`fallback:false`、warnings []、`renderedWith` 含 Wav2Lip 照片口型）；ffprobe/解码独立复核通过。ADR-0011 保留 v2 参数的诊断证据对当前 4s 样本充分（单样本局限见 P2-2）。
- **全量门禁**：`node scripts/check.mjs` **94 modules parse**；全量 unit 独立 **283 tests / 282 pass / 0 fail / 1 skipped**（22.3s）；PPT 单元+集成 **58/58 pass**（31.2s）；口型相关单元+集成 **52 tests / 51 pass / 0 fail / 1 skipped**（143.4s）。均通过。
- **范围限制**：本轮未部署（线上仍 530）、未 push；无 GPU/Docker；未重跑全量 integration 其他文件（PM 已跑 346 tests/345 pass/1 skip，486.6s）；Wav2Lip 非商用许可红线仍决定商用发布需独立评估。

---

## 1. 变更与测试防作弊核对

```powershell
git diff --numstat 85e9105..af858b8 -- frontend
# 31  2  frontend/public/styles.css
git diff --name-status 85e9105..af858b8 -- tests
# A tests/e2e/render-60s-photo.test.mjs
# A tests/unit/ppt-v32-boundaries.test.mjs
git diff --stat 85e9105..af858b8 -- tests/browser docs/review/independent-browser-2026-12-28/scripts/browser-recheck.mjs
# (empty: 无改动)
```

- **未放宽 QA 阈值/未改既有测试**：`tests/browser/mobile-check.mjs`、`tests/browser/ui-smoke.mjs`、`docs/review/independent-browser-2026-12-28/scripts/browser-recheck.mjs` 与基线逐字节相同；未修改任何既有 unit/integration 测试或断言；仅新增 2 个测试文件（v3.2 边界测试与 60s 照片 E2E）。`browser-recheck`/`mobile-check`/`ui-smoke` 均按原脚本原样运行。
- UI CSS 改动（+31/-2）内容核对：`.btn--primary` 38→40px；`.btn--sm` 31→34px；`@media(min-width:721px) .btn--primary.btn--sm` 40px；`@media(max-width:720px)` 插图卡标题允许换行且 `b` 独占一行、预览区横向紧凑布局、`.illus-grid` 在 ≤560px 改单列。无后端/数据/HTML/依赖改动。
- PPT 源码改动仅 `backend/src/ppt-storyboard.ts` 及测试/文档/证据；无前端/服务端其他产品代码。
- 口型仅新增 `tests/e2e/render-60s-photo.test.mjs` 与文档/证据；算法产品代码零改动；无新依赖。

---

## 2. UI v3.2 独立复核

### 2.1 环境与命令（隔离 temp data / 本地端口 / 临时口令）

```powershell
# 8895：auth=users，VOICESTAGE_DATA=%TEMP%\devflow-phase3-ui-data-20261229，临时 bootstrap 口令（仅环境传递，不写报告/git）
node docs/review/independent-browser-2026-12-28/scripts/create-fixture.mjs --base http://127.0.0.1:8895 --out .../logs/fixture.json
# -> ok:true；4 个 fixture 项目（combined + metrics/quote/matrix 专项）

node docs/review/independent-browser-2026-12-28/scripts/browser-recheck.mjs --base http://127.0.0.1:8895 `
  --fixture .../logs/fixture.json --out .../screenshots --measure-out .../logs/browser-measurements.json
# -> 236/236 checks passed；0 console/network problems；screenshots + measurements 落盘

node tests/browser/mobile-check.mjs http://127.0.0.1:8895 --out .../existing-mobile-check `
  --project prj_540c791aea --user <temp> --pass <temp>
# -> 57/57 checks passed；13 张截图 + measurements.json

# 8896：auth=off 独立 temp data；headless Chrome CDP 9333（temp profile）
node tests/browser/ui-smoke.mjs http://127.0.0.1:8896 9333
# -> 25/25 passed；渲染完成 done @ 100%；成片 1080x1920 40s readyState=4；图文版 7 页；无前端异常

node docs/review/independent-browser-2026-12-29/scripts/phase3-ui-probe.mjs --base http://127.0.0.1:8895 `
  --fixture .../logs/fixture.json --out .../logs/ui-probe.json
# -> 8/8 probe checks true（见 2.2）
```

- 说明：`ui-smoke` 首次独立运行即在 **CPU 空闲**（60s 照片 E2E、PPT 重渲染、测试进程均已完成）条件下得到 **25/25**；worker 记录的 `21/25` 未复现（其日志为并发 60s E2E 时渲染仍 running @63%）。因本环境直接通过，不再做 baseline 85e9105 对照。

### 2.2 关键测量（真实 Chrome 独立 probe）

| 核对项 | 独立结果 | 判定 |
| --- | --- | --- |
| 桌面主按钮高度（1440×900） | dashboard 2 个最小 **40px**（新建口播 98×40、生成选题 108×40）；project 5 个最小 **40px**（98/108/98/98/359 ×40）；全站 `.btn--primary` 实测均 40px | ≥40 ✓ |
| 移动主按钮高度（390×844） | login 260×44；dashboard 104×44/108×44；create 104×44/256×44/256×44；project 104×44/108×44/104×44/104×44/252×44 | ≥44 ✓ |
| 移动新建首屏 preview | `.wizard__preview` x88 y352 290×267（bottom **619** ≤844）；computed `order:-1`；`#wizard-step` y645；标题「先定选题」y662；`#topic-input` top **782** <844；`scrollWidth=390=clientWidth` | previewBeforeStep ✓ / previewFullyInFirstScreen ✓ / 首屏可见表单 ✓ |
| 移动插图卡（matrix 专项） | `.illus-grid` 单列 `290px`；首卡 290×464；标题 `b` 264×20、font 15px 单行；类型 span 55px、时间 span 42px 各一行 18px；`overlapPairs=[]`、`allInsideCard=true`；无页面横向溢出 | 单列 290 ✓ / 无 overlap ✓ / 可读 ✓ |
| 横向溢出/控制台 | browser-recheck 全页 `scrollWidth<=clientWidth`；0 console error/failed request（仅预期 auth 401）；mobile-check 0 console problems | ✓ |
| 目检截图 | `screenshots/mobile/{07-create,06-project-matrix-illustrations,05-project-combined-illustrations}.png`、`screenshots/desktop/{02-dashboard,04-project-combined-shots}.png`：预览完整置顶且表单紧凑可见；移动 matrix 卡单列标题/类型/时间清晰无挤压；桌面按钮 40px 不拥挤、无溢出；mobile combined 插图卡与正文无裁切/叠字 | ✓ |

- **Phase A 三项 P2 关闭确认**：移动插图卡标题窄列换行 → 单列 290px + 标题独立行；桌面主按钮 38/31px → 40px；移动新建首屏预览置顶 → preview 完整首屏且先于 `#wizard-step`。worker 证据（`docs/review/v32-ui-2026-12-29/`）与独立复跑结果一致（除其受并发影响的 ui-smoke 21/25 已由本环境 25/25 澄清）。
- **非阻断观察**：移动 390×844 首屏中 `#topic-input` 顶 782 可见，但输入框底部到 866，首屏底边仅露出输入框上部（正常滚动页面）；任务要求的 preview 完整/先于 step 与表单开始可见均满足。

---

## 3. PPT v3.2 独立复核

### 3.1 独立重渲染（临时 worktree af858b8）

```powershell
git worktree add --detach "$env:TEMP\devflow-v32-repro-af858b8" af858b8
cd "$env:TEMP\devflow-v32-repro-af858b8"
node docs/review/ppt-upgrade-2026-12-25/render-v32-fixtures.mjs
# rendered 68 / failed 0 / wallMs 50492 / previewMsTotal 40918 / avg 602ms
# contactSheets 14；v31Compare: pngIdentical 44, changed 4 expected；checks all true；issues []
```

- **与提交证据逐字节比对**（`phase-c/ppt-v32-rerun-verify.json`、`logs/ppt-v32-compare.log`）：
  - **68/68 PNG SHA256 一致**、**68/68 timeline SHA256 一致**、**14/14 联系表 SHA256 一致**、`v31-compare.json` 仅 `generatedAt` 不同（其余 318 行内容全一致）；
  - 68 条 scenario 结构字段（模板/画幅/元素/字体/字号/详情/quote/footer/valid/issues/geometry）**0 差异**；提交 summary 的 `pngBytes` 与实际 PNG 字节长度一致；`ok:true`。
- **旧 v31 48 项回归**：44 项 PNG+timeline 逐字节一致；4 项按预期改变且仅这 4 项：`steps-5-16x9-1080p-business`、`steps-5-16x9-1080p-sketch`、`steps-5-1x1-1080p-business`、`steps-5-1x1-1080p-sketch`（`matchesExpectation:true`）。

### 3.2 关键边界时间线与图片核对

| 场景（9:16 1080p/720p × business/sketch） | 每条详情行数 | 截断 | 卡片底/页脚 vs 字幕线 | 结果 |
| --- | --- | --- | --- | --- |
| `long4-9x16-{1080p,720p}-{business,sketch}` | **2,2,2,2** | 0 | 卡底 1302（footer 底 1341=字幕线 1341）/720p 869（footer 底 893=字幕线 893） | 有效、audit 0、无重叠/越界 ✓ |
| `long5-9x16-{1080p,720p}-{business,sketch}` | **2,2,2,2**（第 5 步仅标题） | 0 | 卡底 1339 vs 字幕线 1341（**余 2px**）/720p 卡底 893 vs 893（**余 0px**）；无 footer | 当前不重叠、有效 ✓（余量观察见 P2-1） |
| `long40-9x16-{1080p,720p}-{business,sketch}` | **2,2,2,2** | 0 | 同 long4（1302/869；footer 底 1341/893） | ✓ |
| `long405-9x16-{1080p,720p}-{business,sketch}` | **2,2,2,2**（第 5 步仅标题） | 0 | 同 long5（1339/893 无 footer） | ✓（同上余量观察） |
| `extreme5-16x9-1080p-{business,sketch}` | **3,3,3,3**（5 列，卡 1-5 各高 193） | 0 | 卡底 674；footer 底 810=字幕线 810 | ✓ |
| `extreme5-1x1-1080p-{business,sketch}` | **3,3,3,3**（3×2 compact 网格，卡高 149） | 0 | 卡底 690；footer 底 719=字幕线 719 | ✓ |

- 68/68 timeline `valid=true`、`auditIssues=[]`、`issues=[]`；详情文本无 `…` 截断、无重复标题/正文；所有卡片与页脚/字幕安全区关系通过渲染脚本与 `validateTimeline` 校验。`long4/long40` 4 步/5 步（9:16）全部 2 行完整，独立 Phase B P2-1 边界已由同 fixture 重渲染关闭。
- **目检**（复制到 `%TEMP%\devflow-preview\v32\` 后 `read_image`）：联系表 `boundary-long-1080p.jpg`（long4/5/long40/long405 × business/sketch 8 图）、`boundary-extreme-16x9.jpg`、`boundary-extreme-1x1.jpg`；原图 `long40-9x16-1080p-business.png`、`long405-9x16-1080p-business.png`、`long5-9x16-1080p-business.png`、`extreme5-16x9-1080p-business.png`、`extreme5-1x1-1080p-sketch.png`。目视：文字完整可读、2/3 行均衡、无卡片重叠/越界/截断/压页脚；5 步 1:1 3×2 网格与 16:9 5 列布局正常；business/sketch 均正常。
- **文档同步**：`docs/16-ppt-storyboard-visual-upgrade.md` 已更新 v3.2 token/自适应 3 行规则/5 步 16:9/1:1 策略/AC 与 §7 边界（含 5 步 >40 字 1080p 或 >34 字 720p 仍可能省略、标题长度预算、`extractSteps` 48 字上限、`.tools` 需求、9:16 4/5 步极长详情关闭说明）；PPT README 新增 v3.2 交付/证据/边界 §7。与代码/独立结果一致。**通过**。
- **测试**：`node scripts/check.mjs` → 94 modules；PPT 单元+集成（含 `ppt-v32-boundaries.test.mjs`、`tests/integration/ppt-storyboard.test.mjs`）→ **58 tests / 58 pass / 0 fail / 0 skip**（31.2s，`logs/ppt-tests.log`）。worker 的 v32 测试日志/声明与实现一致。

---

## 4. 口型 v3 独立复核

### 4.1 无算法改动 / 许可红线

```powershell
git diff --stat 85e9105..af858b8 -- backend/engines/wav2lip_core.py backend/engines/wav2lip_onnx_runner.py backend/src/lip-sync.ts
# (empty)
git diff --stat 85e9105..af858b8 -- THIRD_PARTY_NOTICES.md
# (empty)
```

- 算法/runner/TS 口型代码 **零改动**；无新增依赖/GPU/付费服务；v3 提交仅新增 `tests/e2e/render-60s-photo.test.mjs`、ADR-0011、docs/10、docs/15、lipsync README §8 与 `v3/` 证据。
- `THIRD_PARTY_NOTICES.md` 未改，ADR-0011 明确 Wav2Lip 非商用/研究许可红线原样保留；权重不入 git/镜像（本机只读模型目录）。**商用红线未变**。

### 4.2 4s A/B 与 variants 独立重跑

```powershell
# 输入先复制到 %TEMP%\devflow-phase3-v2-input；模型 hermit/.tools/research-lipsync/models/wav2lip-onnx-hq
# （wav2lip.onnx sha256 5a19fe74… 与 SHA256SUMS 一致）；env FFMPEG_PATH/FFPROBE_PATH；独立 --work
python backend/engines/wav2lip_onnx_runner.py --image ... --audio ... --out ... --work ... --models-dir ... --enhance {1|0} --face-mode {0|1} --pads {4|8|15}
```

5 组真实 runner 全部 **exit 0**，输出 SHA/字节与 v3/v2 基线期望完全一致（`phase-c/lipsync-rerun/summary.json`、`logs/lipsync-v3-rerun-verify.log`）：

| 运行 | 字节（真实） | SHA256 | 一致性 | wall（单次） |
| --- | ---: | --- | --- | ---: |
| v3 默认 enhance1（0/4） | 144,821 | `a186595d91c6790c8bd6071e9c1a51d49aaa4e72ee1e822d3dc1d1fdaba88124` | = v3/v2 当前产物 | 12.739s |
| enhance0（0/4） | 147,347 | `e47aa44db08d59a971573ac0fce9460ffcd9f206f76895cd69a1e7ae3ea98319` | = 旧基线，逐字节 | 11.159s |
| fm1-pads8 | 158,266 | `867716f236d01f363a31003a9fe7881fcf28c7616df15adc4e16a90f89864e60` | = `v3/variants.json` | 16.102s |
| fm0-pads15 | 138,924 | `9717e6ef2d44a67cb8b190caa6fc10f9d579b083318b1b3453afaae73de93912` | = `v3/variants.json` | 11.459s |
| fm1-pads4 | 157,719 | `26ae650698906ed3f1cc7760975fbbeffb75e4787f5a8988e005feb618124f6f` | = `v3/variants.json` | 9.535s |

- 独立指标（既有 `lipsync-ab-metrics.py` + 新增 97 帧工具交叉，`phase-c/lipsync-rerun/metrics-rerun.json`）：**9/9 checks true，acceptancePassed=true**；
  - 嘴部 Laplacian **68.664→166.442（2.423×）**、Tenengrad **570.575→1785.106（3.129×）**；脸颊 Laplacian **91.938→93.388（+1.58%）**、全脸 **1515.117→1535.905（+1.37%）**；嘴部首帧色度 MAE **1.052→0.877（−16.6%）**；活跃帧比例 **0.4948→0.4948（不变）**；
  - 新独立 cheek 指标：motionMean **0.459→0.166**、chromaMaeMean **0.704→0.646**、sourceLumaMaeMean **3.912→3.205**；
  - `enhance0` SHA 与旧基线一致且 97/97 帧差 0（`framesDifferent=0`、`maxFrameMeanAbsDiff=0`）；
  - `v3/metrics.json` 与 `v2/metrics.json` 逐字节相同，与本次独立重跑数值完全一致；`v3/variants.json` 3 项 SHA 与本次重跑完全一致。
- 注意：本机本次 runner 单次 wall 高于 v2 记录的 2 次中位（例如 enhance1 9.402s），为并发/机器负载波动（同批 5 次均成功且产物字节一致）；不影响质量/一致性结论。

### 4.3 60s 上传照片真实 E2E（独立复跑）

```powershell
# 环境：E2E=1；E2E_LIPSYNC_PYTHON=.tools\wav2lip\env；E2E_LIPSYNC_MODEL_DIR=hermit\...\wav2lip-onnx-hq；
# FFMPEG_PATH/FFPROBE_PATH/VOICESTAGE_TOOLS；隔离 temp data/缓存；端口 8898（见下）
node --test tests/e2e/render-60s-photo.test.mjs
```

- **尝试 1（端口 8892）失败说明**：首跑 16.6s 失败 `fetch failed ECONNREFUSED 127.0.0.1:8892`；原因是端口 8892 同时被 PM 全量集成测试占用（`tests/integration/health-cache.test.mjs` / `tests/e2e/render.test.mjs` 默认 8892）。该失败为并发端口冲突，非产品问题；原始日志保留 `logs/e2e-60s-photo-rerun-attempt1-port8892-collision.log`。
- **尝试 2（端口 8898）结果**：**exit 0；1/1 pass**；测试 `duration_ms 245,506.3`（240,997ms test body）；报告 `phase-c/e2e-60s-photo-rerun/report.json`：
  - `requestedDurationSec 60` → `durationSec 76.4`（≥55s）；`1080×1920`、H.264 yuv420p 25fps、AAC 单声道 24kHz 76.4s；**7,946,484B**；renderWall **196.67s**（196,674ms）；耗时分解 `配音 10.5s · 插图 4.0s · 人物动画 0.0s · 口型同步 102.4s · 分镜动画 32.5s · 合成 45.8s · 总耗时 195.3s`；口型 1907 帧。
  - 真实路径：`avatarKind=upload`、`avatarId=av_up_624a3924`、`renderedWith="本地 TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg"`、`lipSyncProvider=wav2lip-onnx`、`lipSyncReady=true`；`startedLog="口型同步开始：Wav2Lip 照片口型（CPU）"`、`completedLog="照片级口型合成完成（Wav2Lip，CPU）"`；`cached=false`、`fallback=false`、`warnings=[]`；模型 3 件 SHA256 与清单一致；日志含 1907 帧进度、无缓存命中/回退/降级。
  - 解码/抽帧：`decodeCheck exit 0 elapsed 1462ms`；独立 `ffprobe` + `ffmpeg -v error -i mp4 -f null -` 复核 **decode_exit=0 / 1563ms**、76.4s/1080×1920/h264/aac/7,946,484B、SHA256 `784b4208247cd72f1d28eb20bbbd604302b2e8b560b444872a4f7eccae15ac9d`（`logs/e2e-60s-photo-mp4-check.log`）；29 抽样帧、3 帧纯人像底帧（39/54/64s）、2 组口型运动对（max mouth diff 42.099 / center 48.711）。
  - 复跑视频已校验后从复核证据中移除（7.9MB 与仓库 `v3/e2e-60s-photo.mp4` 重复；见 `video-not-committed.json`），引用已入库的 `docs/review/lipsync-upgrade-2026-12-25/v3/e2e-60s-photo.mp4`（worker：7,845,418B）。
  - 与 worker v3 差异：renderWall 196.67s vs 259.89s（本次机器更空闲；均 CPU 真实跑完）、大小 7,946,484B vs 7,845,418B（编码/时长微差，均通过相同断言且 duration 同为 76.4s）、portrait 帧 3 vs 2；worker `v3/e2e-60s-photo-report.json` 已审计（1/1 pass、76.4s、1080×1920、7,845,418B、decode exit 0、真实路径/无缓存/无回退、耗时分解含口型同步 111.6s、1907 帧），`v3/e2e-60s-photo-contact-sheet.jpg` 与 `v3/e2e-60s-photo-poster.jpg` 已目检；本次独立复跑联系表/海报也目检正常（人像底帧、PiP、分镜/PPT、字幕、片尾、无破图/错位）。
- **证据边界**：该 E2E 是本地 Windows CPU + 本地 SAPI 音色 + 仓库固定 4s 样本人像照片的 60s 上传照片 Wav2Lip 全链路；不覆盖其他照片/语音/网络部署，也不改变 Wav2Lip 许可限制。

### 4.4 ADR-0011 脸颊 Tenengrad 诊断评估

- **结论**：ADR-0011 决定“保留 v2 融合参数（`center=(128,192), axes=(44,28), blur=5.0, full_mask_gamma=0.6, detail_strength=0.9, post_sharpen=0.55`），不通过调参凑指标；脸颊 Tenengrad +25.0% 是保留源脸细节的预期取舍而非回归”。本次审阅认为 **证据对当前迭代充分、结论合理**：
  - 诊断在相同 4s 预测上离线 monkeypatch `ENHANCE_CONFIG`（repo 代码未动），固定 97 帧/480×640/25fps；基线/当前 SHA `e47aa44d…` / `a186595d…` 与 v2 逐字节一致（`base_matches_v2_baseline:true`）；对齐后脸颊 ROI 平均掩膜权重 0.2026（max 0.9134）、嘴部 ROI 0.9715，解释了脸颊 Tenengrad 主要来自椭圆羽化上缘少量高锐度像素与 `full_mask_gamma=0.6` 保留底图细节。
  - 共 13 条结果（基线 enhance0、v2 当前 + 11 个参数变体：gamma 0.35/0.45/0.50、mask axes 44×24/44×22、center=(128,194)+axes(44,26)、detail_strength 0.6/0、detail 0.6+axes 44×24、post_sharpen 0.35/0）：降低脸颊 Tenengrad 的改动会带来脸颊过度柔化（如 gamma 0.35 脸颊 Laplacian −12.95%、Tenengrad 仍 +20.05%）或嘴部 Tenengrad 下降（mask axes）、或嘴部 Laplacian 跌破 2×（detail_strength 0.6）；没有变体在不损伤主指标下显著降低该残留，保留 v2 是合理取舍。
  - **局限（P2-2）**：仅为单条 4s、单人脸、固定 ROI/参数范围诊断，不是跨人脸/光照/姿态的统计结论；Tenengrad +25.0% 仍是客观残留指标。ADR/README §8.4 已如实披露并列为已知边界；若后续要收紧脸颊指标，建议扩展多视频样本复核后再调参，本轮不改算法可接受。

### 4.5 口型测试

- 独立运行：`node --test tests/unit/{lip-sync,lip-sync-cache,wav2lip-enhance,wav2lip-runner,wav2lip-color,wav2lip-color-evidence,avatar-engine}.test.mjs tests/integration/{lip-sync-health,lip-sync-status,lipsync-fallback}.test.mjs` → **52 tests / 51 pass / 0 fail / 1 skipped**（143.4s，`logs/lipsync-tests.log`；skip 为既有 POSIX SIGKILL 语义/环境项）。含真实 Python 的 `build_mouth_mask honors pads/face_mode...`、non-default parity、runner CLI/dimensions 等。
- worker v3 日志审计一致：`v3/tests/check.log` 94 modules；`unit-related.log` 44/42 pass/2 skip（avatar-engine 依赖探测 + POSIX skip）；`unit-full.log` 278/276 pass/2 skip；`integration-lipsync.log` 8/8；v3 E2E 1/1。独立本次因共享环境依赖更全，unit 多 1 项 pass/少 1 skip，无失败。
- **E2E 日志编码观察（P2-3）**：worker `v3/e2e-60s-photo.log` 与本次复跑 log 均有 396 个 `U+FFFD` 替换字符（Python runner 进度行子进程 stdout 编码被误读，如 `����Ԥ��`）；关键开始/完成/耗时/报告 JSON/断言均正常，不影响成片/结论；建议后续显式按 UTF-8/GBK 解码 runner 输出（非阻断）。

---

## 5. 全量门禁与测试汇总

| 命令 | 真实结果 | 日志 |
| --- | --- | --- |
| `node scripts/check.mjs` | `✓ 94 modules parse`（exit 0） | `logs/check.log` |
| 全量 unit `node --test "tests/unit/*.test.mjs"` | **283 tests / 282 pass / 0 fail / 1 skipped**（22.3s；含新增 5 项 PPT v3.2 测试；比 v3 worker 278 多 5 项即 v32 新测） | `logs/unit-full.log` |
| PPT 单元+集成（8 文件 + `tests/integration/ppt-storyboard.test.mjs`） | **58 tests / 58 pass / 0 fail / 0 skip**（31.2s） | `logs/ppt-tests.log` |
| 口型相关单元+集成（7 unit + 3 integration） | **52 tests / 51 pass / 0 fail / 1 skipped**（143.4s） | `logs/lipsync-tests.log` |
| 独立 60s 照片 E2E | **1/1 pass**（245.5s；render 196.67s；76.4s/1080×1920/7,946,484B） | `logs/e2e-60s-photo-rerun.log`、`phase-c/e2e-60s-photo-rerun/` |
| UI browser-recheck / mobile-check / ui-smoke | **236/236** / **57/57** / **25/25** | `logs/{browser-recheck,mobile-check,ui-smoke}.log` |
| 独立 PPT 重渲染 | **68/68**（50.5s；68 PNG/68 timeline/14 联系表全一致） | `logs/ppt-v32-worker-rerun.log`、`logs/ppt-v32-compare.log`、`phase-c/ppt-v32-rerun-verify.json` |

- 与 PM/worker 声明核对：PM 全量 merged 测试 346 tests/345 pass/0 fail/1 skip（486.6s，未独立重跑全量 integration）；worker v3 278/276/2 skip、44/42/2 skip、integration 8/8、check 94；本次独立结果均 ≥ 通过且无失败，差异仅来自环境 skip 与新增 v32 测试（+5）。

---

## 6. 问题清单（P0 / P1 / P2）

**P0：无。P1：无。**

| ID | 优先级 | 位置 | 现状与证据 | 影响/建议 |
| --- | --- | --- | --- | --- |
| P2-1 | P2（观察，非缺陷） | PPT v3.2 · 5 步 9:16 极长详情安全余量 | `long5/long405` 9:16 5 步在 1080p 卡底 1339 vs 字幕安全线 1341（余 2px），720p 卡底 893 vs 字幕线 893（余 0px）；无 footer；`validateTimeline` 与渲染断言通过、实际不重叠（`y+h <= subtitle.y` 成立），14 张联系表/原图目检无压字 | 当前无视觉故障；余量极小，后续若放大字号/增加内边距可能越界。建议保留时间线安全区校验，后续调 token 时注意。不阻断 Go |
| P2-2 | P2（遗留指标/证据范围） | 口型 v3 · 脸颊 Tenengrad +25.0% 与 ADR-0011 | 脸颊 Laplacian 已 +1.58% 收敛，但 Tenengrad 仍 172.225→215.285（+25.0%）；ADR-0011 用 11 个参数变体证明调参会在嘴部/脸颊柔化间权衡，保留 v2；诊断仅同一 4s 样本/单人脸/固定 ROI | 已披露为已知边界；当前决策合理。建议后续条件允许时做多视频/多人脸验证再评估是否进一步调整；不阻断 Go |
| P2-3 | P2（证据卫生） | 60s 照片 E2E 日志编码 | worker 与独立复跑 `e2e-60s-photo.log` 各有 396 个 `U+FFFD`（Python runner 进度行 stdout 编码误读）；关键开始/完成/耗时/报告 JSON/断言与成片正常 | 仅影响日志可读性；建议子进程显式 UTF-8/GBK 解码。不阻断 Go |

**已披露/接受的已知边界（非新问题）**：
- PPT：5 步 16:9/1:1 最多 3 行详情；1080p 超约 40 字、720p 超约 34 字在第 3 行省略；1:1/16:9 5 步标题 2 行预算超约 13–14 字省略；`extractSteps` 48 字/条上限；全量 4 画幅 5 模板 48 项回归通过；未验证原生 PPTX/LibreOffice。
- UI：本地真实 Chrome 1440×900/390×844；未真机；无线上部署抽检。
- 口型：Wav2Lip 非商用/研究许可红线不变（权重不入 git/镜像/便携包；商用需授权或替代）；60s 照片 E2E 为单一固定样本、单次运行；无 GPU/Docker；本轮不改算法/2D 动画/降级/缓存契约。

---

## 7. 证据索引（本目录相对路径）

```text
docs/review/independent-browser-2026-12-29/
├─ REPORT-phase3-v32.md                     # 本报告
├─ scripts/phase3-ui-probe.mjs              # 独立 Chrome/CDP probe（create/card/desktop primary）
├─ logs/
│  ├─ check.log、unit-full.log、ppt-tests.log、lipsync-tests.log
│  ├─ fixture-run.log、fixture.json、browser-recheck.log、browser-measurements.json、mobile-check.log
│  ├─ ui-probe.json、ui-probe.log、ui-smoke.log
│  ├─ ppt-v32-worker-rerun.log、ppt-v32-compare.log
│  ├─ lipsync-v3-rerun-verify.log
│  ├─ e2e-60s-photo-rerun.log、e2e-60s-photo-rerun-attempt1-port8892-collision.log
│  ├─ e2e-60s-photo-mp4-check.log
│  └─ server8895*.log、server8896*.log、chrome9333.log（本机隔离环境日志，无口令/会话）
├─ screenshots/                              # browser-recheck 独立截图：桌面 11 + 移动 11（12-29 生成）
├─ existing-mobile-check/                    # mobile-check 57/57 测量 + 截图
├─ ui-smoke/                                 # ui-smoke 25/25 截图
└─ phase-c/
   ├─ ppt-v32-rerun-verify.json              # 68 PNG/68 timeline/14 联系表逐字节比对（ok:true）
   ├─ lipsync-rerun/                         # 5 个独立重跑 mp4（真实字节/SHA）+ summary.json + metrics-rerun.json + verify log
   └─ e2e-60s-photo-rerun/
      ├─ report.json                         # 独立复跑报告（76.4s/196.67s/7,946,484B/1 pass）
      ├─ video-not-committed.json            # 复跑视频 SHA/字节/移除原因（引用仓库 v3 mp4）
      └─ evidence/{e2e-60s-photo-report.json,e2e-60s-photo.log,e2e-60s-photo-contact-sheet.jpg,e2e-60s-photo-poster.jpg}
```

外部只读证据引用：
- UI：`docs/review/v32-ui-2026-12-29/**`（worker 证据/截图/README）
- PPT：`docs/review/ppt-upgrade-2026-12-25/v32/{68 PNG,timelines,contact-sheets,render-summary.json,v31-compare.json}`、`render-v32-fixtures.mjs`、`README.md`、`docs/16-ppt-storyboard-visual-upgrade.md`
- 口型：`docs/review/lipsync-upgrade-2026-12-25/v3/{e2e-60s-photo.mp4,e2e-60s-photo-report.json,e2e-60s-photo.log,e2e-60s-photo-contact-sheet.jpg,e2e-60s-photo-poster.jpg,metrics.json,variants.json,cheek-diag.json,cheek_diag.py,tests/*}`、ADR-0011、README §8、`docs/10`/`docs/15`
- 模型（只读环境，不入 git）：`C:\Users\admin\orca\workspaces\devflow-ai\hermit\.tools\research-lipsync\models\wav2lip-onnx-hq`（`wav2lip.onnx` SHA `5a19fe74…`）

---

## 8. 未验证项 / 限制

1. **未部署/未 push/未线上验收**：线上 `devflow.codit.top` 仍 530；本报告为本地独立复核；本轮不修改 main/origin，由 PM 合并推送后做部署验收。
2. **无 GPU/Docker**：UI/PPT/Wav2Lip/E2E 均本机 CPU + Windows SAPI；未测 GPU provider、跨平台、容器内 Wav2Lip/浏览器。
3. **E2E 范围**：60s 上传照片 E2E 仅 1 次运行、1 张固定样本照片、1 个本地 SAPI 音色、6 镜/76.4s 成片；不覆盖其他照片/光照/姿态/音色/时长/长视频；未重跑 2D 60s E2E（v3 未改 2D 路径）。
4. **未重跑全量 integration**：仅跑口型 3 个 integration + PPT integration；其余依赖端口/外部环境的 integration 以 PM 346 tests/345 pass 为参考，未独立逐项复跑；全量 unit 已独立 283/282/1 skip。
5. **浏览器范围**：真实 Chrome headless（CDP）1440×900/390×844，非真机/非 Safari/Firefox；未做全站所有路由交互回归（按既有 `browser-recheck`/`mobile-check`/`ui-smoke` 三项脚本全覆盖 236/57/25 项）。
6. **PPT 原生格式**：无 LibreOffice/Office，未验证原生 PPTX/Office 排版；5 步 16:9/1:1 与标题长度极端上限已披露（超 40/34 字、超 13–14 字标题可能省略）。
7. **ADR-0011**：脸颊 Tenengrad 诊断仅单 4s 样本/固定 ROI/11 个参数变体，不代表跨人脸/光照的统计最优；Tenengrad +25.0% 仍是已知边界。
8. **证据日志**：E2E 进度行存在编码替换字符（P2-3）；核心报告 JSON/断言/成片不受影响；复跑视频 7.9MB 未重复入库，引用仓库 `v3/e2e-60s-photo.mp4`。


