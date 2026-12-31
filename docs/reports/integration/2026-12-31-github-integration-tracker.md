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
| 2 | B1 | `hakimel/reveal.js` | PPT | reveal.js 幻灯片渲染模式输出 PPT 分镜 PNG 入成片（默认仍内置 Pillow；项目 `renderOverrides.pptRenderer=reveal-js` 或全局 `render.pptRenderer`；5 模板均支持；Chrome/超时/溢出显式回退内置并记录） | RUNNING（实现完成 READY_FOR_QA，待独立 QA/PM 验收） | **prj_889bc4c76c / job_e94be041af**：**59.500s** / 1080×1920 / 6,441,433B / 25fps / H.264+AAC，全片解码 0 错；2 个 reveal.js 镜头：shot-02 `ppt-steps`（9.5–18.4s）、shot-04 `ppt-quote`（32.5–36.4s）；`renderedWith=Edge TTS + Wav2Lip 照片口型 + reveal.js 分镜（2 镜） + PPT 风分镜 + 分镜动效 + FFmpeg`；临时 data 保留于 `C:\Users\admin\AppData\Local\Temp\devflow-e2e-60s-reveal-Xp0uyE`（视频不提交）；报告/证据 `docs/review/integration-2026-12-31/reveal-js/` | check ✓ 96 modules；unit 289（281 pass/8 skip/0 fail，新增 ppt-reveal 6/6）；integration ppt-reveal 3/3、settings-priority 4/4、ppt-storyboard 5/5；E2E `render-60s-reveal` 1/1（render 288.88s，口型 134.5s/1486 帧，reveal 2 镜，无 fallback warning） | 实现者证据已交：`contact-sheet.jpg`（12 帧，含 steps×3 / quote×3）、`poster.jpg`、`reveal-steps.png`/`reveal-quote.png`、桌面 1440×900 + 移动 390×844 + Chrome 不可用态 6 张截图；`ui-evidence.json` 检查全过（触控高 44px、无横向溢出、consoleErrors=0）；**待独立 QA/PM 验收** | 分支 `ym1623/marron`：`f334530`（vendor reveal.js 6.0.2 MIT + 许可登记）、`3270956`（feat reveal 渲染模式+UI+显式回退）、`fb03564`（test unit/integration/E2E）+ docs/evidence 提交；**未合并 main** | P2：reveal 镜头以稳定最终帧 PNG 静态入片（FFmpeg 淡入淡出）；quote 文本「这句话：」前缀沿用 v3.2 抽取；Wav2Lip 进度日志乱码既有；Chrome 不可用会显式回退内置 Pillow 并在 UI/日志/元数据标记；未部署生产 |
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
