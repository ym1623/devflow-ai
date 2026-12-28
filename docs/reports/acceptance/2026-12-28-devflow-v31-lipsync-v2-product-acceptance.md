# 产品验收报告（续）— PPT v3.1 + 口型 v2 + 本地浏览器 UI 复验 + 60s E2E（2026-12-28）

- **验收人**：产品经理（PM）；独立复核/浏览器复验由非实现者 QA worker（larvacean）执行
- **日期**：2026-12-28
- **需求来源**：负责人 2026-12-28「继续开发」——落地上轮验收遗留的 P2 与验证缺口，并完成独立复核/美工复验/产品验收与推送；若 `devflow.codit.top` 恢复则部署线上。
- **验收范围**：PPT v3.1（长详情 2 行/dense、quote 顺序与页脚去重、5 步 title=detail 去重、5 模板×4 画幅×2 风格渲染、docs/16 同步）；口型 v2（`face_mode`/`pads` 契约、脸颊锐化外溢收敛、60s E2E）；本地真实浏览器 UI 复验；独立 Phase B 复核。
- **代码状态**：本地 main **`d81ea9f`**（合并 `6bb3654` snakehead / `562183d` barnacle / `7413563`+`d81ea9f` larvacean；feature commits：`bdaddd8` PPT v3.1、`91f2388`+`fb008e9` 口型 v2、`12d2d66` QA Phase A、`3ff0e35` QA Phase B；`2cf38ed` 为上一轮交付基线）；随本验收文档提交后推送 `origin/main`（**未部署**，`devflow.codit.top` 仍 530）。
- **上游基线**：上轮验收 `2026-12-28-devflow-ppt-lipsync-product-acceptance.md`（本地 Go / 对外 No-Go 暂缓）、独立复核 `REPORT.md`/`REPORT-lipsync-phase2.md`/`REPORT-ppt-phase2.md`。

## 1. 交付摘要与 P2 关闭情况

### 1.1 PPT v3.1（T-64）
- `backend/src/ppt-storyboard.ts`（`bdaddd8`，+442 行）：`wrapPptDetailLines` 最多 2 行均衡换行（标点/短语边界、断行不以标点开头、禁 1 字尾行；仅 >2 行才省略）；9:16 4/5 步 dense 模式（`title lh 1.2 / detail lh 1.35 / gap 8 / padding ≥12px`，卡片高度按内容自适应，内容带 y=430–1360 内铺满）；16:9/1:1 详情全宽与窄列字号策略；quote 阅读顺序改为 **金句 → 强调线 → 辅助句 → 署名/出处**，页脚与署名相同不再渲染；5 步 title=detail 时隐藏重复详情；matrix 1:1 标题均衡换行（修 1 字孤字）；`pushFooterIfDistinct` 通用去重。
- 真实渲染：新增 `render-v31-fixtures.mjs`，**48/48 成功**（6 模板布局 steps-4/steps-5/compare/metrics/quote/matrix × 9:16 1080p / 9:16 720p / 16:9 1080p / 1:1 1080p × business/sketch；wall 32.7s；48 PNG + 48 timelines + 10 联系表，约 4.0MB+1.44MB）；目检修复 matrix 1:1 标题孤字与 5 步 16:9 标题孤字。
- `docs/16-ppt-storyboard-visual-upgrade.md` 已同步 v3/v3.1 真实规则（5 模板、token/画幅缩放、2 行/dense、quote 顺序、5 步去重、安全区、已知边界）；本轮补充披露独立复核发现的「极长详情压力边界」（见 §4）。
- 关闭上轮 P2：V-P2-1 长详情 ✅；V-P2-2 quote 顺序/重复 ✅；V-P2-3 多画幅/sketch 证据 ✅；V-P2-4 5 步标题=详情 ✅。

### 1.2 口型 v2 + 60s E2E（T-65）
- `backend/engines/wav2lip_core.py`（`91f2388`）：`_paste_window(face_mode, pads)` 统一裁切/粘贴/掩膜几何；`build_mouth_mask(face_mode, pads)` 真实响应 `face_mode`/`pads`（x 半轴随裁切宽度缩放、窗口软裁剪）；椭圆收紧为 `center=(128,192), axes=(44,28), blur=5.0`；增强路径 `full_mask_gamma=0.6`；移除 `source_sub` 死参数；`enhance=False` 旧路径逐字节不变。
- 真实 4s 同人同音频（97 帧）独立复跑指标：**mouth Laplacian 68.664→166.442（2.42×）**、mouth Tenengrad 570.575→1785.106（3.13×）、**cheek Laplacian 91.938→93.388（+1.58%，v1 为 +21.9% 外溢 → 收敛）**、face Laplacian +1.37%、chroma MAE 1.052→0.877（−16.6%）、active fraction 0.4948 不变；`--enhance 0` 输出 `e47aa44d…`（147,347B）与旧基线逐字节一致、97 帧差 0；v2 after `a186595d…`（144,821B）独立复跑逐字节一致。
- 非默认参数真实 runner 冒烟：`face_mode=1,pads=8`（158,266B）、`face_mode=0,pads=15`（138,924B）、`face_mode=1,pads=4`（157,719B）均与实现者 `variants.json` SHA/大小一致；`tests/unit/wav2lip-enhance.test.mjs` 覆盖 `face_mode`/`pads` 契约与几何。
- **60s 端到端真实渲染**：新增 `tests/e2e/render-60s.test.mjs`（opt-in `E2E=1`，隔离 temp data，端口 8893/可覆盖，断言 mp4 可播放、时长≥55s、含视频/音轨/字幕/插图/PPT 分镜、`ffmpeg -f null -` 全片解码）：实现者跑 **1/1 pass**（请求 60s → 成片 73.08s / 1080×1920 / 25fps / H.264+AAC / 5,793,585B；render 233.18s；test 267.35s；耗时分解：配音 12.5s·插图 3.9s·数字人 129.6s·分镜动效 30.3s·合成 56.7s）；独立 QA 复跑 **1/1 pass**（成片 73.08s / 1080×1920 / 5,726,543B；render 225.02s；test 230.73s；耗时：配音 10.9s·插图 3.6s·数字人 131.6s·分镜动效 30.4s·合成 47.0s；解码校验通过）。
- 相关测试/冒烟：独立 QA 复跑 PPT 53/53、PPT 专项 + unit 278/277 pass/1 skip（20.2s）、口型相关 tests 日志（`lipsync-tests.log`）；实现者：check 94 modules、相关单测 44/43/1、全量 unit 272/271/1、集成 8/8、真实 TS 口型管线冒烟（首跑 10.27s、缓存 7ms、输出 SHA 与 runner 一致）。
- 文档：`docs/15`、`docs/10`、`THIRD_PARTY_NOTICES`、ADR-0009 更新，新增 `docs/adr/0010-lipsync-v2-cheek-convergence.md`；`docs/review/lipsync-upgrade-2026-12-25/v2/**` 证据齐全（无 BOM metrics/timings/variants/e2e）。
- 关闭上轮 P2：V-P2-5 脸颊锐化外溢 ✅ 已收敛（Laplacian +1.6%；Tenengrad 仍有 +25% 残留，记为 P2）。

### 1.3 本地 UI 浏览器复验与独立复核（T-66）
- **QA Phase A 真实 Chrome 浏览器复验**（`12d2d66`，`docs/review/independent-browser-2026-12-28/REPORT-browser.md`）：隔离 data + 端口 8895 users 模式 + 8896 auth-off 服务 + headless Chrome CDP；22 张真实截图（桌面 1440×900 / 移动 390×844，含 3 个新模板标签及其 PPT 预览）；**236 项检查 225 通过 / 11 失败**（全部为桌面 `.btn--primary` 38px / `.btn--primary.btn--sm` 31px < 40px 规范，记为 P2，非溢出/不可用）；既有 `mobile-check` 57/57、`ui-smoke` 25/25（含真实 40.5s 成片播放 readyState=4、图文 7 页、设置口型/动效/PPT 控件）；无横向溢出、无 console error/资源 404、移动触控全部 ≥44px；3 个新标签 `关键数据`/`金句观点`/`四象限矩阵` 在 API 与项目详情插图面板桌面+移动均实际渲染可见（V-P2-6 关闭）。
- **QA Phase B 独立复核**（`3ff0e35`，`REPORT-phase2-v31.md`）：**PPT v3.1 通过（P0=0/P1=0）**、**口型 v2 通过（P0=0/P1=0）**、综合 **Go（可推送/合入；P0/P1=0）**：
  - 在临时 detached worktree 独立复跑 `render-v31-fixtures.mjs`：48/48 成功（wall 32.03s），**48 PNG + 48 timelines + 10 联系表 SHA256 与提交证据完全一致**；独立脚本核对 5 模板×3 画幅×2 风格=30/30 通过；quote 顺序/5 步去重/长详情 fixture 验证通过；发现 **P2-1**：独立压力 fixture（每条详情 ~33 字）在 9:16 触发单行省略（未溢出/遮挡；docs/16 原未披露，本轮已补披露）；另有 P2-2 为 Phase A 既有 UI 观察（移动插图卡窄列题/时间折行、桌面主按钮高度、移动新建首屏预览置顶），本轮前端无变更。
  - 独立重跑口型 5 组 runner 输出 SHA 与 variants 一致；独立指标复现 mouth 2.42× / cheek +1.58% / full +1.37% / chroma 0.877 / active 不变；60s E2E 独立复跑 1/1 pass（见 §1.2）。
  - **说明**：本地技术复核通过 ≠ 可商用发布；Wav2Lip 非商用/研究红线不变；未部署/未线上抽检（服务器 530）。

## 2. 最终验证证据（真实结果）

| 验证项 | 命令/来源 | 实际结果 |
| --- | --- | --- |
| 合并后 check | `node scripts/check.mjs` | ✓ 94 modules parse |
| 合并后全量串行（PM） | `node --test --test-concurrency=1 tests/unit/*.test.mjs tests/integration/*.test.mjs`（main 合并 3 支后） | **346 tests / 345 pass / 0 fail / 1 skipped**（486.6s，exit 0；skip 为既有 POSIX 信号语义） |
| PPT v3.1 独立复现（QA） | 临时 worktree `render-v31-fixtures.mjs` + `phase-b-ppt-verify.mjs` | 48/48 PNG + 48 timelines + 10 联系表逐字节一致；30/30 validate 通过；PPT 测试 53/53；unit 278/277/1 skip |
| 口型 v2 独立复跑（QA） | 真实 Wav2Lip runner（主仓库 env + 外挂模型目录，模型 SHA 符合清单） | 5/5 变体输出 SHA 与提交一致；指标复现一致；60s E2E 1/1 pass（73.08s / 5,726,543B / render 225.02s / decode OK） |
| 60s E2E（实现者） | `E2E=1 node --test tests/e2e/render-60s.test.mjs` | 1/1 pass（73.08s / 5,793,585B / render 233.18s / test 267.35s） |
| 30s E2E（上轮） | `E2E=1 node --test tests/e2e/render.test.mjs` | 1/1 pass（115.37s） |
| 本地浏览器 UI（QA Phase A） | `browser-recheck.mjs`、`mobile-check.mjs`、`ui-smoke.mjs`（真实 Chrome CDP） | 236 项：225 pass / 11 fail（全部桌面主按钮高度规范 P2）；mobile 57/57；ui-smoke 25/25；22 张截图；3 标签实际可见；无溢出/console error |
| 独立复核（QA Phase B） | `REPORT-phase2-v31.md`（`3ff0e35`） | PPT v3.1 Go（P0/P1=0，P2×1+既有 UI P2）；口型 v2 Go（P0/P1=0）；综合本地 Go |
| 美工复验（PM） | `2026-12-28-devflow-v31-lipsync-v2-visual-rereview.md` | 通过 P0/P1=0；上轮 6 项 P2 关闭 5 项+脸颊收敛 1 项；新 P2 见 §4 |

## 3. 验收判断

- **本地技术/产品验收：Go（可推送/合入；带已知差距）** — P0/P1=0；独立复核/美工复验均通过，所有 P2 记录在案。
- **对外商用发布 / 生产上线：No-Go 暂缓**：
  1. `devflow.codit.top` 仍 530（服务器 `38.55.252.56` 超时），本轮只推送 GitHub main；**未部署、无线上真实抽检**（事项 28 仍待托管侧重启/报修）；
  2. Wav2Lip 非商用许可红线不变：仅内测/演示；正式商用需 Sync Labs 授权/商业 API 或 GPU 替换 MuseTalk/LatentSync 等（本轮未实测 GPU 模型）；
  3. 60s E2E 使用内置 2D 形象 + 本地 SAPI 离线 TTS，覆盖真实 TTS/插图/分镜动效/2D 人物/字幕/合成/解码全链路；**上传照片 Wav2Lip 的 60s 完整成片未重跑**（4s runner A/B + TS 真实管线冒烟 + 缓存 + 回退已验）；GPU 路线未测；
  4. 真机全量 E2E 30/60s 已通过，但 60s 成片为 73.08s（项目 60s 按 6 镜 SAPI 整轨），与目标时长有差异属既有 TTS 分镜取整逻辑；线上需再按真实内容抽检。
  5. 仍有 P2 打磨项（见 §4），上线前建议处理高优先项并按部署后流程复验。

## 4. 已知差距 / P2（不阻塞本地验收）

- **QA Phase B P2-1（新披露）**：`ppt-steps` 9:16 在独立压力 fixture（4/5 步每条详情 ~33 字）下 2 行 dense 总高略超内容带，回退为单行 + `…`（不溢出/不遮挡）；worker fixture（~27–30 字）完整 2 行。已在 `docs/16` §7 增补披露；后续可优化字号/内边距或生成端限制字数。
- **Phase A 既有 UI P2（非本轮引入）**：移动 390×844 插图卡窄列导致 `四象限矩阵`/`金句观点` 题/类型/时间折 2–3 行（V2-P2-1）；桌面主按钮 38px / 紧凑 31px < 40px 规范（V2-P2-2，11 项检查失败均此项）；移动新建首屏预览置顶（REPORT-browser P2-3）。
- **口型**：脸颊 Tenengrad +25.0% 残留（Laplacian 已收敛 +1.58%）；牙齿/口腔内部仍受 96×96 原子模型限制；运动-音频相关为弱粗代理；60s 上传照片场景未跑；Wav2Lip 许可红线。
- **PPT**：5 步 16:9/1:1 额外画幅详情省略（已披露）；quote/5 步样例文案边界；无 LibreOffice/Office/Pandoc，未验证原生 pptx 排版/导出；PPT 48 渲染只覆盖 business/sketch 两套 token，不含更多主题。
- **工程/测试**：全量并行跑 integration 时本机多 server 启动竞争（串行 346/345/0 fail）；`tests/integration/ppt-storyboard.test.mjs` clean worktree 需 PATH 含 ffmpeg；docs/data 部分文件带 BOM；`wav2lip_core` 局部参数边界已有测试/文档，但 4s 外更长口播的时序/同步未做真实长样本评估。
- **部署/环境**：服务器 530；线上部署后需补：`/api/health`、真实 30/60s 出片抽帧（含字幕/PiP）、桌面+移动浏览器复验、新模板 16:9/1:1/sketch 线上 after 验证、GPU/许可决策。

## 5. 交付物与证据索引

- 代码：`backend/src/ppt-storyboard.ts`（v3.1）、`backend/engines/wav2lip_core.py`（v2）、`tests/unit/ppt-v31-polish.test.mjs`、`tests/unit/wav2lip-enhance.test.mjs`、`tests/e2e/render-60s.test.mjs`；`docs/adr/0010-lipsync-v2-cheek-convergence.md`；`docs/16-ppt-storyboard-visual-upgrade.md`（v3.1 规则+边界披露）。
- 渲染/指标证据：`docs/review/ppt-upgrade-2026-12-25/v31/**`（48 PNG/48 timeline/10 联系表/render-summary）；`docs/review/lipsync-upgrade-2026-12-25/v2/**`（baseline/after mp4、compare 图、metrics/timings/variants、e2e-60s-report/log/contact-sheet、tests logs）。
- 独立 QA：`docs/review/independent-browser-2026-12-28/REPORT-browser.md`、`REPORT-phase2-v31.md`、`PHASE-B-REVIEW-PLAN.md`、`screenshots/**`（22 张）、`phase-b/**`（ppt-after/ppt-before、lipsync-after、e2e-60s-rerun、ppt-v31-rerun-verify.json、scripts、logs）。
- PM 验收/复验：`docs/reports/acceptance/2026-12-28-devflow-v31-lipsync-v2-visual-rereview.md`、本报告；`docs/06-task-list.md` 新增 T-64/T-65/T-66。
- 下一轮建议：服务器恢复后（事项 28）部署 main 并线上抽检；处理 UI P2（移动插图卡/桌面按钮高度）；决定 Wav2Lip 商用授权或 GPU 替代；长详情 9:16 再次优化（如允许 3 行/自适应字号）并补 5 步多画幅证据；推进 60s 上传照片 Wav2Lip 成片 E2E。
