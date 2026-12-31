# GitHub 项目实际对接台账（2026-12-31，T-71）

> 规则：每个 GitHub 项目都必须真实调用；生成 1 个 1 分钟视频（55–65s，9:16 1080×1920）→ 自动测试 → 独立 UI/美工验收；全过才提交 git；任一失败/阻塞即回滚并在本台账写明具体问题。详细计划见 `docs/plan/2026-12-31-github-integration-program.md`。
>
> 状态：`PENDING` 未开始 · `RUNNING` 进行中 · `PASS` 通过并提交 · `ROLLED_BACK` 失败已回滚 · `BLOCKED` 环境/许可/权重阻塞（回滚并记录）

## 1. 批次总览

| 批次 | 方向 | 项目数 | 状态 |
| --- | --- | --- | --- |
| B0 基线 | 口型 | 1（instant-high/wav2lip-onnx-HQ） | 已有 v3.2 1 分钟 E2E 证据，待本轮登记复验 |
| B1 Pilot | PPT / 口型 | 2（reveal.js / mowshon-lipsync） | RUNNING |
| B2 | PPT | 3（marp-cli / PptxGenJS / python-pptx） | PENDING |
| B3 | PPT | 2（guizang-ppt-skill / html-ppt-skill） | PENDING |
| B4 | PPT | 4（dom-to-pptx / pptx-automizer / pptxtojson / pptx2md） | PENDING |
| B5 | PPT | 5（reveal-md / bespoke / markdeep-slides / impress.js / WebSlides） | PENDING |
| B6 | 口型 | 3（Rudrabha/Wav2Lip / rhubarb-lip-sync / HeyGem12） | PENDING |
| B7 | GPU/受限探测 | 22 个（MuseTalk / LatentSync / SadTalker / LivePortrait / Hallo / EchoMimic / Sonic / Linly-Talker / HunyuanVideo-Avatar / HyperLips 等） | DONE — 22/22 BLOCKED/ROLLED_BACK（报告 docs/reports/integration/2026-12-31-gpu-blocked-report.md） |

## 2. 逐项目台账

| # | 批次 | GitHub 项目 | 方向 | 对接方式 | 状态 | 1 分钟视频（项目/链接/时长/大小） | 自动测试 | UI/美工验收 | Commit / 回滚 | 问题/备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | B0 | `instant-high/wav2lip-onnx-HQ` + `Rudrabha/Wav2Lip`（权重/模型来源） | 口型 | 已接入 Wav2Lip ONNX 照片口型（v3 融合增强），本轮复验登记 | PENDING | 复验基线：`prj_145ce13c5e`《好内容不是灵感，是流程》59.5s / 1080×1920 / 6,738,240B（待本轮再复核） | 待复验 | 待复验 | 基线 `ef4aa9a` | B0 基线，暂无新代码 |
| 2 | B1 | `hakimel/reveal.js` | PPT | reveal.js 幻灯片渲染模式输出 PPT 分镜 PNG 入成片 | RUNNING | 待补 | 待补 | 待补 | 待补 | worker 已分派（T-72） |
| 3 | B1 | `mowshon/lipsync` | 口型 | mowshon lipsync provider（CPU Wav2Lip 封装） | RUNNING | 待补 | 待补 | 待补 | 待补 | worker 已分派（T-73） |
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
| 21+ | B7 | GPU/受限项目（MuseTalk、LatentSync、SadTalker、LivePortrait、Hallo/EchoMimic/Sonic、Linly-Talker、HunyuanVideo-Avatar、HyperLips 等） | 口型 | 探测后不能生成 1 分钟成片则回滚并记录阻塞 | PENDING | — | — | — | — | 本机无 GPU/部分无权重/许可限制 |

## 3. 失败/回滚记录

| 项目 | 失败阶段 | 具体问题（实测） | 已回滚内容 | 报告/证据 |
| --- | --- | --- | --- | --- |
| — | — | — | — | — |
