# GitHub 项目实际对接台账（2026-12-31，T-71）

> 规则：每个 GitHub 项目都必须真实调用；生成 1 个 1 分钟视频（55–65s，9:16 1080×1920）→ 自动测试 → 独立 UI/美工验收；全过才提交 git；任一失败/阻塞即回滚并在本台账写明具体问题。详细计划见 `docs/plan/2026-12-31-github-integration-program.md`。
>
> 状态：`PENDING` 未开始 · `RUNNING` 进行中 · `PASS` 通过并提交 · `ROLLED_BACK` 失败已回滚 · `BLOCKED` 环境/许可/权重阻塞（回滚并记录）

## 1. 批次总览

| 批次 | 方向 | 项目数 | 状态 |
| --- | --- | --- | --- |
| B0 基线 | 口型 | 1（instant-high/wav2lip-onnx-HQ） | 已有 v3.2 1 分钟 E2E 证据，待本轮登记复验 |
| B1 Pilot | PPT / 口型 | 2（reveal.js / mowshon-lipsync） | DONE — T-72 PASS 已合并；T-73 ROLLED_BACK（QA P1 未合并） |
| B2 | PPT | 3（marp-cli / PptxGenJS / python-pptx） | PENDING |
| B3 | PPT | 2（guizang-ppt-skill / html-ppt-skill） | PENDING |
| B4 | PPT | 4（dom-to-pptx / pptx-automizer / pptxtojson / pptx2md） | PENDING |
| B5 | PPT | 5（reveal-md / bespoke / markdeep-slides / impress.js / WebSlides） | PENDING |
| B6 | 口型 | 3（Rudrabha/Wav2Lip / rhubarb-lip-sync / HeyGem12） | PENDING |
| B7 | GPU/受限探测 | 22 个（MuseTalk / LatentSync / SadTalker / LivePortrait / Hallo / EchoMimic / Sonic / Linly-Talker / HunyuanVideo-Avatar / HyperLips 等） | DONE — 22/22 BLOCKED/ROLLED_BACK（报告 docs/reports/integration/2026-12-31-gpu-blocked-report.md） |

## 2. 逐项目台账

| # | 批次 | GitHub 项目 | 方向 | 对接方式 | 状态 | 1 分钟视频（项目/链接/时长/大小） | 自动测试 | UI/美工验收 | Commit / 回滚 | 问题/备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | B0 | `instant-high/wav2lip-onnx-HQ` + `Rudrabha/Wav2Lip`（权重/模型来源） | 口型 | 已接入 Wav2Lip ONNX 照片口型（v3 融合增强），本轮复验登记 | PASS（基线复验） | `prj_145ce13c5e`《好内容不是灵感，是流程》59.5s / 1080×1920 / 6,738,240B / H.264+AAC（PM 本轮目检联系表+poster，无 P0/P1） | v3.2 独立 QA 已通过（T-70）；本轮基线复用 | v3.2 v32 美工复验/验收 Go 已在 docs/reports/acceptance/；本轮目检成片无 P0/P1 | 基线 `ef4aa9a`（已并入 main） | Wav2Lip ONNX 照片口型基线；权重非商用声明保留 |
| 2 | B1 | `hakimel/reveal.js` | PPT | reveal.js 幻灯片渲染模式输出 PPT 分镜 PNG 入成片（默认仍内置 Pillow；项目 `renderOverrides.pptRenderer=reveal-js` 或全局 `render.pptRenderer`；5 模板均支持；Chrome/超时/溢出显式回退内置并记录） | PASS（QA Go；已合并 main 8eb2335） | **prj_889bc4c76c**：59.500s / 1080×1920 / 6,441,433B / H.264+AAC，全解码 0 错；QA 独立复跑 `prj_3e9b59eb5a` 59.5s / 6,253,490B / 解码 0 错；reveal.js 真实渲染 2 镜 `ppt-steps`/`ppt-quote` 入片，PNG 哈希与实现者一致；`renderedWith=Edge TTS + Wav2Lip 照片口型 + reveal.js 分镜（2 镜） + PPT 风分镜 + 分镜动效 + FFmpeg` | check 96 modules；T-72 新增 unit 6/6 + integration 3/3；全量 unit 287 pass/2 skip/0 fail；60s E2E 独立复跑 PASS（278.7s） | 独立 QA Go（P0/P1=0）；桌面 1440×900 + 移动 390×844 + 不可用态独立重截通过；P2×4 记录（静态 PNG 入片、既有「这句话：」前缀、日志编码、依赖本机浏览器） | 已合并 main：f334530（vendor reveal.js 6.0.2 MIT + notice）、3270956（feat+UI+fallback）、fb03564（tests+E2E）、236c731（REPORT+台账）、d28e04f（evidence）、8eb2335（QA report） | 真实对接通过；视频证据 docs/review/integration-2026-12-31/reveal-js/；QA 报告 docs/review/integration-2026-12-31/QA-pilot-report.md；P2 保留 |
| 3 | B1 | `mowshon/lipsync` | 口型 | mowshon lipsync provider（CPU Wav2Lip 封装） | ROLLED_BACK（QA No-Go P1；未合并 main） | 已生成但 QA 判定不通过：`prj_57b45e10b1` 59.500s / 1080×1920 / 5,995,560B / H.264+AAC / 解码 0 错 / 渲染 221.26s（`renderedWith` 含 mowshon/lipsync）；QA 复跑 4s 真实 smoke PASS | check 94 modules；新增 unit 6/6 + 集成回归 14/14 + 全量 unit 287 pass/2 skip/0 fail + 60s E2E PASS（实现者）；QA 独立复跑 4s/24s runner 复现 P1 | **独立 QA No-Go**：P1 成片视觉不合格（全屏口播与 PiP 人脸随播放时间累积方形重影/模糊；48s/56s/58s 严重） | **回滚**：未合并 main（分支 `ym1623/ling` 提交 313d312/1fee1d3/bea6a62 仅保留参考，状态 ROLLED_BACK，不进入主线）；QA 报告 8eb2335 已入 main 存档 | P1 根因：上游 `lipsync` static 多批（batch=128≈5.1s）原地覆写输入帧，60s=12 批逐批累积退化；4s 单批看不出。修复方向：重写/包装预测写入使每批从原始帧取脸、仅写输出副本；增加 ≥6–10s 多批回归与 60s 全屏/PiP 末段抽帧验收后重提 QA |
| 4 | B2 | `marp-team/marp-cli` | PPT | 待接入（Markdown→PNG/PPTX 分镜） | PENDING | B7（22 项目） | 可用性探测（T-74） | 本机无 NVIDIA GPU/CUDA（nvidia-smi 不存在，torch cuda_available=False，仅 Intel UHD 730，16GB RAM）；22/22 无法在 CPU/时间盒内生成 1 分钟成片（18 BLOCKED_GPU、1 NOT_FEASIBLE_CPU SadTalker、2 BLOCKED_LICENSE Sonic/V-Express、1 BLOCKED_WEIGHTS HyperLips；多项叠加）；HF 权重 0.41MB/s、6.34–160GB 需 4.6–115.7h；无代码改动、无合并、无需 revert | 无（仅新增阻塞报告与 79KB 探测证据） | docs/reports/integration/2026-12-31-gpu-blocked-report.md + docs/review/integration-2026-12-31/gpu-probe/ |
| 5 | B2 | `gitbrent/PptxGenJS` | PPT | 待接入（可编辑 PPTX 导出/生成） | PENDING | — | — | — | — | — |
| 6 | B2 | `scanny/python-pptx` | PPT | 待接入（PPTX 读回/校验/生成） | PENDING | — | — | — | — | — |
| 7 | B3 | `op7418/guizang-ppt-skill` | PPT | 待接入（仅 AGPL 设计规则参考，不复制代码） | PENDING | — | — | — | — | — |
| 8 | B3 | `lewislulu/html-ppt-skill` | PPT | 待接入（静态模板渲染/设计） | PENDING | — | — | — | — | — |
| 9 | B4 | `atharva9167j/dom-to-pptx` | PPT | 待接入（HTML→PPTX 导出） | PENDING | — | — | — | — | — |
| 10 | B4 | `singerla/pptx-automizer` | PPT | 待接入（PPTX 模板替换/生成） | PENDING | — | — | — | — | — |
| 11 | B4 | `pipipi-pikachu/pptxtojson` | PPT | 待接入（PPTX→JSON 校验/导出） | PENDING | — | — | — | — | — |
| 12 | B4 | `ssine/pptx2md` | PPT | 待接入（PPTX→Markdown 读回/校验） | PENDING | — | — | — | — | — |
| 13 | B5 | `webpro/reveal-md` | PPT | 待接入（Markdown reveal 渲染） | PENDING | — | — | — | — | — |
| 14 | B5 | `bespokejs/bespoke` | PPT | 待接入（bespoke 静态渲染） | PENDING | — | — | — | — | — |
| 15 | B5 | `doersino/markdeep-slides` | PPT | 待接入（实测有溢出，若 UI 不过则回滚） | PENDING | — | — | — | — | — |
| 16 | B5 | `impress/impress.js` | PPT | 待接入（实测有溢出，若 UI 不过则回滚） | PENDING | — | — | — | — | — |
| 17 | B5 | `webslides/WebSlides` | PPT | 待接入（实测有越界，若 UI 不过则回滚） | PENDING | — | — | — | — | — |
| 18 | B6 | `Rudrabha/Wav2Lip`（PyTorch 原版） | 口型 | 待接入（CPU PyTorch provider） | PENDING | — | — | — | — | — |
| 19 | B6 | `DanielSWolf/rhubarb-lip-sync` | 口型 | 待接入（2D 嘴型序列 provider） | PENDING | — | — | — | — | — |
| 20 | B6 | `oaifaye/HeyGem12` | 口型 | 待接入（DINet+WeNet；CPU 极慢，时间盒内失败则回滚报告） | PENDING | — | — | — | — | — |
| 21+ | B7 | GPU/受限项目 22 个（MuseTalk、LatentSync、SadTalker、LivePortrait、Hallo/EchoMimic/Sonic、Linly-Talker、HunyuanVideo-Avatar、HyperLips 等） | 口型 | 探测后不能生成 1 分钟成片则回滚并记录阻塞 | ROLLED_BACK / BLOCKED（22/22） | 0 条（本机无 GPU/CUDA，无法生成 1 分钟成片；按计划失败回滚） | 无代码/无合并；见报告逐项目证据 | 未合并（仅 docs 报告 1654694 + tracker 4390203 入 main） | 逐项目状态/实测日志/可重试条件见 `docs/reports/integration/2026-12-31-gpu-blocked-report.md`；证据 `docs/review/integration-2026-12-31/gpu-probe/` | 本机无 NVIDIA GPU/CUDA，torch cuda_available=False，16GB RAM；权重 0.41MB/s 下载 4.6–115.7h；Sonic/V-Express 非商用，HyperLips 权重不可得 |

## 3. 失败/回滚记录

| 项目 | 失败阶段 | 具体问题（实测） | 已回滚内容 | 报告/证据 |
| --- | --- | --- | --- | --- |
| — | — | — | — | — |
| T-73 `mowshon/lipsync` | 独立 QA/美工验收（T-75） | **P1 成片视觉**：60s 成片 48s/56s/58s 全屏口播与 PiP 人脸出现明显方形替换块/重影/模糊；根因为上游 `lipsync` static 多批（batch=128≈5.1s）原地覆写源帧，12 批逐批累积退化（4s 单批 smoke 看不出）；QA 独立复跑 24s runner 复现（t1 干净→t11 方块→t23.5 严重） | 未合并 main；分支 `ym1623/ling`（313d312/1fee1d3/bea6a62）标记 ROLLED_BACK 不进入主线；QA 报告 8eb2335 存档 | `docs/review/integration-2026-12-31/QA-pilot-report.md` §2.2 + `qa-evidence/`（mowshon-60s-t48/t56、driver24s 抽帧） |