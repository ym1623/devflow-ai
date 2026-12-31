# 计划：GitHub 调研项目实际对接计划（2026-12-31，T-71+）

- **负责人**：产品经理（PM）
- **日期**：2026-12-31
- **状态**：已定稿并开工（按负责人 2026-12-29「先写计划再开工」与 2026-12-31 新要求）
- **新要求（负责人 2026-12-31）**：实际把调研过的 GitHub 项目对接进 devflow-ai；**每个 GitHub 项目对接都要生成 1 个 1 分钟视频**，然后测试、UI/美工验收；没问题就提交 git，有问题就回滚并报告具体问题。
- **基线**：`origin/main` `ef4aa9a`（v3.2 + T-60 签署）；本地 fallback `devflow.codit.top` 运行于 `127.0.0.1:8130`；生产服务器 `38.55.252.56` 仍不可达（不影响本地对接/出片/验收）。
- **原则**：不把「调研/读了 README」当「对接」；每个项目必须有实际调用证据、1 分钟成片、测试与 UI 验收记录；通过才合并提交；失败/不可用必须回滚并写明原因（GPU/权重/许可/性能/UI 等），不伪造。

## 1. 目标与用户价值

把 GitHub 调研结论从「报告/参考」升级为「devflow-ai 里可实际使用的能力」：
- PPT 方向：接入 GitHub 的幻灯片/PPTX 渲染与导出项目，使 PPT 分镜可直接由这些项目生成/导出，并在成片中真实可见；
- 口型/数字人方向：接入不同口型同步实现/供应商，用户可在 CPU 可用范围内选择不同引擎出片；
- 每个对接都通过同一条质量门禁（1 分钟视频 → 自动测试 → UI/美工验收 → 通过提交 / 失败回滚），确保产品主线不被试验性集成破坏。

## 2. 范围与候选清单

### 2.1 客观现实（先说明）
- 调研台账 **169 个仓库**（PPT 86 + 口型 83；L0/L1 未真跑）。全部 169 个逐个接入为产品功能不现实，且其中大量是研究/清单/GPU/无许可/纯转换工具，无法单独产出视频。
- 本轮**实际对接清单 = 上轮已 L2 实测/可运行的 21 个 + 已接入基线**；其余关键 L1/GPU 项目（MuseTalk、LatentSync、SadTalker、LivePortrait、Hallo/EchoMimic/Sonic、Linly-Talker、HunyuanVideo-Avatar、HyperLips 等）按同样门禁先做可用性探测，不能生成 1 分钟视频的**回滚并记录阻塞原因**，不伪装成功。
- 对接方式按项目性质定义（必须实际使用该项目，不允许只改文案冒充）：
  - PPT 渲染器类（reveal.js / marp-cli / reveal-md / bespoke / markdeep-slides / impress.js / WebSlides / html-ppt-skill）：用其生成本片 PPT 分镜图（Chrome headless 截图或 CLI 输出 PNG），嵌入真实成片；
  - PPTX 生成/转换类（PptxGenJS / python-pptx / dom-to-pptx / pptx-automizer / pptxtojson / pptx2md / ppt-master）：用于成片 PPT 分镜的生成/导出/校验链路（可编辑 PPTX 下载或生成后渲染回填分镜），必须在成片/导出物中产生真实产物；
  - 设计规则类（guizang-ppt-skill，AGPL）：只借鉴设计规则（不复制代码/模板文件），由独立实现落地；**不把 AGPL 代码放进产品**；
  - 口型/数字人类（instant-high/wav2lip-onnx-HQ / Rudrabha/Wav2Lip / mowshon/lipsync / rhubarb-lip-sync / HeyGem12）：作为口型 provider 接入，成片 `renderedWith`/日志必须标明该引擎；保留 Wav2Lip 非商用红线与降级/回退契约；
  - GPU-only 项目：本机无 GPU，探测/构建后无法产出 1 分钟成片的，回滚并报告（不安装不可商用权重/不伪造结果）。

### 2.2 候选项目与批次

| 批次 | 方向 | GitHub 项目 | 目标对接形态 | 当前状态 |
| --- | --- | --- | --- | --- |
| B0 基线 | 口型 | `instant-high/wav2lip-onnx-HQ`（+ `Rudrabha/Wav2Lip` 基础模型） | 已接入 Wav2Lip ONNX 照片口型（v3 增强） | 已有 1 分钟 E2E 证据（v3.2），本轮复验登记 |
| B1-PPT | PPT | `hakimel/reveal.js` | 新增 reveal.js 幻灯片渲染模式，输出 PPT 分镜 PNG 入成片 | 本轮 pilot |
| B1-LIP | 口型 | `mowshon/lipsync` | 新增 mowshon lipsync provider（CPU Wav2Lip 封装） | 本轮 pilot |
| B2-PPT | PPT | `marp-team/marp-cli`、`gitbrent/PptxGenJS`、`scanny/python-pptx` | Markdown→PNG/PPTX 分镜渲染 / 可编辑 PPTX 导出与读回校验 | 待启动 |
| B3-PPT | PPT | `op7418/guizang-ppt-skill`（设计参考）、`lewislulu/html-ppt-skill` | 设计规则/静态模板渲染适配（AGPL 只借鉴） | 待启动 |
| B4-PPT | PPT | `atharva9167j/dom-to-pptx`、`singerla/pptx-automizer`、`pipipi-pikachu/pptxtojson`、`ssine/pptx2md` | 生成/转换/导出链路接入（真实产物进入成片/导出） | 待启动 |
| B5-PPT | PPT | `webpro/reveal-md`、`bespokejs/bespoke`、`doersino/markdeep-slides`、`impress/impress.js`、`webslides/WebSlides` | 各自渲染模式或按实测结论回滚（溢出/无样式/不可用） | 待启动 |
| B6-LIP | 口型 | `Rudrabha/Wav2Lip`、`DanielSWolf/rhubarb-lip-sync`、`oaifaye/HeyGem12` | 作为 provider 接入/实测 1 分钟成片（CPU 慢/2D 嘴型另评估） | 待启动 |
| B7-GPU | 口型 | `TMElyralab/MuseTalk`、`bytedance/LatentSync`、`SadTalker`、`LivePortrait`、`Hallo/EchoMimic/Sonic`、`Linly-Talker`、`HunyuanVideo-Avatar`、`semchan/HyperLips` 等 | 本机探测/最小构建；无法生成 1 分钟视频 → 回滚 + 问题报告（无 GPU/权重/许可） | 待探测/回滚 |

> 每个项目的最终状态（通过/回滚/阻塞）记录在 `docs/reports/integration/2026-12-31-github-integration-tracker.md`，附 commit、1 分钟视频项目/链接、测试与 UI 验收证据、失败原因。

## 3. 每个项目的统一门禁（必须全部满足才提交 git）

1. **独立分支/worktree 实现**：单一项目一个 worktree/分支；不破坏默认路径（所有新能力通过新 provider/模式/配置选择，默认行为保持 v3.2 已验证基线）。
2. **真实调用证据**：代码走真实 GitHub 项目（不是 mock/别名）；日志/`renderedWith`/导出产物可证明；第三方代码/许可/Notice 合规（MIT/Apache 可引入并登记；AGPL 仅参考不复制；不提交权重/密钥/大文件；不新增付费资源）。
3. **生成 1 个 1 分钟视频**：在本机用该项目模式创建 60s（目标 55–65s）9:16 1080×1920 成片；项目/脚本由 worker 选择能体现该项目的口播内容；产物含视频、poster、字幕、报告；保存项目 ID、文件大小、时长、耗时、真实调用日志与抽帧联系表。默认使用上传照片「主理人」+ Wav2Lip（口型项目则使用其 provider；PPT 项目则其分镜图必须出现在成片中）。
4. **测试**：`node scripts/check.mjs` + 新增/相关 unit/integration + 该模式 1 分钟 E2E（或可复现脚本）真跑通过；回归默认路径关键测试不退化。
5. **UI/美工验收**：独立于实现者（QA worker 或 PM + `visual-design-review` 轻量清单）：真实查看成片抽帧/联系表、关键界面（如新增选择项/导出按钮/加载/错误态），检查无 P0/P1（无遮挡/溢出/字幕截断/破图/卡片布局错乱/新控件可用）；有界面改动必须真实浏览器截图（桌面 1440×900 + 移动 390×844 关键态）。
6. **提交/回滚**：
   - 全部通过 → 小批次原子 commit（第三方适配代码/测试/文档/证据分开）→ PM 合并/推送 `origin/main`；1 分钟视频与证据归档；记录 commit 与链接。
   - 任一失败/阻塞/UI 不通过 → **不合并**，回滚分支/提交（或 revert），写失败报告：项目、尝试内容、真实错误/指标、是否权重/GPU/许可/超时/UI 问题、已清理的临时文件与可重试条件；主线保持已知良好状态。

## 4. 里程碑与负责人

| 里程碑 | 内容 | 负责人 | 验收 |
| --- | --- | --- | --- |
| M0 | 本计划 + 任务 T-71..；台账 `docs/reports/integration/2026-12-31-github-integration-tracker.md` | PM | 独立 plan commit，push |
| M1 | Pilot：`hakimel/reveal.js`（PPT）、`mowshon/lipsync`（口型） | 实现 worker ×2 + 独立 UI/QA | 各自 1-min 视频 + 测试 + UI 验收；通过合并/失败回滚报告 |
| M2 | B2 PPT（marp-cli/PptxGenJS/python-pptx）+ B6 口型（Wav2Lip/rhubarb/HeyGem12） | 实现 workers + 独立 QA | 同上，逐项目台账更新 |
| M3 | B3/B4/B5 PPT 剩余 L2 | 实现 workers + QA | 同上；溢出/不可用项目回滚记录 |
| M4 | B7 GPU/受限项目探测与回滚报告 | 探测 worker | 每个项目探测证据 + 结论（无 GPU/权重/许可），不伪装通过 |
| M5 | 总验收 + 报告 + 最终 push | PM + 独立 QA | 台账全项有状态；通过项有 1-min 成片/测试/UI 证据；失败项有回滚与问题；主线测试全绿 |

## 5. 验收标准（总）

- 台账覆盖所有候选项目，每项状态明确（通过/失败回滚/阻塞），并附证据路径/链接/commit 或失败原因；不允许「声称对接但无成片/无调用证据」。
- 每个通过项：真实 GitHub 项目被调用；1 分钟视频生成并 UI 验收无 P0/P1；新增测试与既有回归通过；小批次原子 commit 已在 `origin/main`；有回滚记录方式。
- 每个失败项：分支/提交已回滚或未合并；失败报告写明具体问题（如无 GPU、权重不可得、许可限制、CPU 超时、渲染溢出、UI P1 等）与实测输出。
- 默认 devflow 已有功能（v3.2：PPT 5 模板、Wav2Lip 照片口型、2D 头像、60s E2E、默认 UI/登录）无回归；`devflow.codit.top` 本机实例仍可用。

## 6. 风险与回滚

| 风险 | 缓解 | 回滚 |
| --- | --- | --- |
| 第三方向目引入破坏默认路径/构建 | 隔离 provider/mode + 开关，新依赖仅必要并登记许可；默认行为不变；每批 check/unit/集成测试 | 单项目分支整体不合并或 `git revert` 对应原子提交；回到 `ef4aa9a` |
| 1 分钟视频渲染耗时/CPU 抢占（Wav2Lip 约 2-3 分钟/条） | 串行/控制并发（2 个 GPU-less 任务内）；先小样再 60s；使用现有 `.tools`/模型，不重复下载；时间盒内失败回滚 | 失败项目不合并；删临时 data；恢复本地服务进程 |
| 权重/许可不清（Wav2Lip 非商用、AGPL、无 LICENSE） | 只内测/演示；AGPL 只参考；无许可不引入代码/权重；不提交权重 | 无法合规的项目回滚并记录，不接入 |
| CPU 跑 GPU 模型（MuseTalk/LatentSync 等）不可行 | 先探测 GPU/依赖；无法生成 1 分钟成片即失败回滚，记录证据 | 不安装/不合并，报告阻塞条件 |
| UI 回归/新控件破坏页面 | 新设置/选择项做真实浏览器桌面+移动截图；独立 QA/PM 美工复验；P0/P1 未清零不合 | 回滚该项目的 UI commit；默认界面不变 |
| 本地服务/数据污染 | 测试用 temp data/端口；不直接用生产/演示库做实验；不提交 `data/`/`.tools`/权重/DB | 分支不合并；本地 DB 已有备份；失败不触碰 main |
| 生产服务器仍 530 | 本轮全部本地验证；台账注明「未部署生产」 | 服务器恢复后按验收报告重新部署 |

**已知良好基线**：`ef4aa9a`（v3.2 + T-60 签署，origin/main）。所有失败尝试必须可回退到该基线且不影响本机 `devflow.codit.top` 本地实例。

## 7. 交付物

- 计划/任务：本文件 + `docs/06-task-list.md`（T-71..）
- 台账：`docs/reports/integration/2026-12-31-github-integration-tracker.md`（每项目：状态、项目链接、对接方式、1-min 视频、测试、UI 验收、commit/回滚、问题）
- 每个通过项：代码/测试/文档 commit + 1-min 视频报告/联系表/链接；UI 验收记录
- 每个失败项：回滚说明 + 具体问题/实测证据
- 总结报告：`docs/reports/acceptance/2026-12-31-github-integration-acceptance.md`（最终 PM + 独立 QA 结论）
