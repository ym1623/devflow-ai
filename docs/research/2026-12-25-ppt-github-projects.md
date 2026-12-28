# PPT GitHub 项目调研报告（2026-12-25）

> 范围：面向 devflow-ai「口播短视频 → PPT 风分镜」升级的 GitHub 演示/PPT/幻灯片项目调研与试跑证据。
> 数据快照：`docs/research/data/ppt/**`（采集时间 2026-12-25，GitHub 星标/许可证/语言/最后推送以当时 API/搜索快照为准，之后可能变化）。

## 1. 结论摘要

- 搜索阶段共 19 组查询、29 个结果文件、返回 2,614 条记录，去重后 **1,642 个仓库**（其中 ≥1k 星 724 个、≥500 星 794 个、≥100 星 1,084 个）；91 个进入 curated 精选，**86 个成功抓到完整 meta+README**（5 个因 GitHub API EOF/TLS 超时失败，未编造字段）。
- 正式入表 **86 个不同仓库**（全部来自已有 `meta-summary.json`/`curated.json`，字段未补造）：路线分布 AI PPT 生成/Agent Skill 31、HTML 幻灯片框架 12、Markdown 幻灯片 14、PPTX 生成/转换库 20、模板/设计系统 9；星标中位数 1136（86 个偶数样本标准中位数；下中位数 1103）、最高 86803（hugohe3/ppt-master）、总和 541,479；≥10k 14 个、3k–10k 17 个、1k–3k 16 个、<1k 39 个（共 47 个 ≥1k 星；4 个已 archived）。
- 试跑等级（严格按证据口径）：**L2 = 16 个实际运行目录**（16 个均至少 1 次尝试成功；共 18 次尝试记录，其中 gitbrent/PptxGenJS 因预览 0 页重试 1 次、marp-cli 追加 PPTX 导出 1 次；15 个有完整元数据入主表，另 1 个 `webpro/reveal-md` 元数据抓取失败但试跑成功单独记录）；**L1 = 71 个**（86 个完整 meta+README 仓库中未本地运行的）；**L0 = 搜索候选池中未进入 curated 的 1,551 个**（仅搜索索引记录，未抓 README/meta，不作为入表依据）。
- 对 devflow 升级最有价值的是「设计系统/版式规则 + 无 Office 的可编辑 PPTX 生成/校验路径」：已把 5 模板（steps/compare/metrics/quote/matrix）、v3 token（色彩/字号阶梯/间距/内容占比/圆角/阴影/动效）、去重标题、无孤字换行、P2 高亮/下划线修复落地到 `backend/src/ppt-storyboard.ts` 与 `backend/engines/motion-engine.py`；可编辑 PPTX 导出（PptxGenJS/marp-cli/python-pptx/dom-to-pptx）仅作候选与校验手段，未接入产品主线。
- 许可注意：MIT 56、Apache-2.0 8、AGPL-3.0 6、GPL-3.0 1、CC0-1.0 2、BSD-2-Clause 1、ISC 1、NOASSERTION/未识别 11。AGPL/GPL 项目只做设计/架构参考，不复制代码；本轮未向仓库引入任何第三方源码/依赖。

## 2. 方法与环境限制

- **环境**：Windows 工作区，无 GPU、无 Docker；本机无 LibreOffice / Microsoft Office / Pandoc，因此不能做「原生 Office 排版/转 PDF」验证，也不能跑依赖 Office COM 的项目（如 `ykuwai/ppt-mcp`）。
- **可用工具**：Node 24、Chrome（`C:/Program Files/Google/Chrome/Application/chrome.exe`，headless 截图）、本地 Python venv + Pillow（渲染 motion-engine 预览）、ffmpeg（本地链接自 `.tools`，仅用于测试样例背景生成）。
- **采集**：`collect-search.ps1` 调 GitHub Search API 抓 19 组关键词（29 个结果文件，部分查询重试/分页）；`collect-meta.ps1` 对 curated 仓库抓 repo meta 与 README；`clone-repos.ps1` 克隆 L2 需要的轻量仓库到临时目录。
- **L2 试跑方法**：`run-static.mjs`（git clone/本地资源 + Chrome headless 截 2 张中文样例）、`run-pptx.mjs`（npm 镜像装 PptxGenJS/pptx-automizer/dom-to-pptx/pptxtojson + 生成/读回 + pptx-preview 渲染）、`run-marp.mjs`（Marp CLI PNG/PPTX）、`run-md-clis.mjs`（reveal-md 等）、`run-skill-html.mjs`（skill 模板静态渲染）、`run-convert.mjs`（python-pptx/python-pptx 模板/pptx2md/转换验证）。
- **限制**：所有试跑仅验证「工具可运行、能生成/渲染中文样例、产出可读文件/截图」，**不是**对各项目 LLM 生成质量或完整产品能力的评测；`op7418/guizang-ppt-skill`、`lewislulu/html-ppt-skill`、`bespokejs/bespoke` 只验证了模板/静态渲染；L2 截图在 `docs/review/ppt-upgrade-2026-12-25/runs/`（14 个目录；`pptxtojson`/`pptx2md` 为 JSON/MD 输出无截图）。
- **已知试跑观察（非失败）**：`doersino/markdeep-slides` 步骤页 scrollHeight 567>429 且有 6 个越界节点；`impress/impress.js` scrollHeight 740>429；`webslides/WebSlides` outsideNodes 5/14；`bespokejs/bespoke` 自身无视觉样式。这些都如实记录为「不直接采用其版式」的依据。

## 3. 统计与试跑结果

### 3.1 元数据分布（86 个成功抓取仓库）

| 维度 | 分布 |
| --- | --- |
| 类别路线 | AI PPT 生成/Agent Skill：31；PPTX 生成/转换库：20；Markdown 幻灯片：14；HTML 幻灯片框架：12；模板/设计系统：9 |
| 许可证 | MIT：56；未识别/NOASSERTION（含 null）：11；Apache-2.0：8；AGPL-3.0：6；CC0-1.0：2；GPL-3.0：1；BSD-2-Clause：1；ISC：1 |
| 主要语言 | Python：24；JavaScript：22；TypeScript：18；HTML：6；CSS：3；unknown：3；Vue：2；Svelte：1；Ruby：1；PHP：1；Java：1；Go：1；C#：1；Julia：1；TeX：1 |
| 星标区间 | ≥10k：14；3k–10k：17；1k–3k：16；<1k：39；中位数 1,136（下中位数 1,103；偶数样本取中间两值 1103 与 1169 均值）；合计 541,479 |
| 归档状态 | 4 个 archived（`meta-summary.json` 字段），其余 82 个未归档 |

### 3.2 L0/L1/L2 口径与数量

| 等级 | 定义 | 数量 | 证据 |
| --- | --- | --- | --- |
| L0 | 仅搜索候选池（`search/*.json` 中的 full_name/stars/语言/许可），未抓 README/meta、未深读 | 1,551（去重 1,642 − curated 91） | `search/index.json`、`search/*.json` |
| L1 | 抓到完整 meta + README，完成分类与规则抽取，未本地运行 | 71（86 − 15 L2） | `meta/<slug>.json`、`readmes/<slug>.md` |
| L2 | 本地实际运行/生成/渲染并留存 run.json + 产物/截图 | 16（15 个在 86 主表内 + `webpro/reveal-md` 元数据缺失） | `runs/<slug>/run.json`、`docs/review/ppt-upgrade-2026-12-25/runs/` |

- 抓取失败（未入主表，不编造字段）：`jxnblk/mdx-deck`、`maaslalani/slides`、`mfontanini/presenterm`、`sinedied/backslide`（meta/readme 均为 gh API EOF 或 TLS handshake timeout）；`webpro/reveal-md`（meta/readme EOF，但 L2 试跑成功）。失败日志保留在对应 `meta/*.json`/`readmes/*.md` 文件中。
- 16 个 L2 运行目录的 `attempts` 全部为 `success`（16/16 至少在 1 次尝试内产出文件/截图）；没有任何一次运行以失败结束。重试/第二次尝试共 2 处：`gitbrent/PptxGenJS`（第 1 次生成 pptx 成功，但 pptx-preview 对原始 PptxGenJS zip 返回 0 页；第 2 次用 python-pptx `Presentation().save()` 归一化 zip 后重渲染成功，得到 5 页截图）、`marp-team/marp-cli`（第 1 次 PNG 渲染成功，第 2 次补充 `--pptx` 导出成功）。此外 `webpro/reveal-md` 的 npm 安装经 npmmirror 重试后成功（记录为 1 次 attempt）、`dom-to-pptx`/`pptx-automizer` 等从 npmmirror 安装依赖。

### 3.3 16 个 L2 试跑目录实际结果

| # | 仓库 | 路线 | 尝试/重试 | 实际产物与结果 | 证据路径 |
| --- | --- | --- | --- | --- | --- |
| 1 | [atharva9167j/dom-to-pptx](https://github.com/atharva9167j/dom-to-pptx) | PPTX 生成/转换库 | 1 次成功 | 导出 sample.pptx 15.1KB，python-pptx 读回 1 页 21 形状，pptx-preview 截图 | `docs/research/data/ppt/runs/atharva9167j__dom-to-pptx/run.json` |
| 2 | [bespokejs/bespoke](https://github.com/bespokejs/bespoke) | HTML 幻灯片框架 | 1 次成功（微框架仅导航，视觉自写 CSS） | 2 张静态截图（标题/步骤）；微框架不自带视觉，版式由测试 CSS 提供 | `docs/research/data/ppt/runs/bespokejs__bespoke/run.json` |
| 3 | [doersino/markdeep-slides](https://github.com/doersino/markdeep-slides) | Markdown 幻灯片 | 1 次成功 | 2 张截图；slide-2 出现纵向溢出（scrollH 567>429）与 6 个越界节点 | `docs/research/data/ppt/runs/doersino__markdeep-slides/run.json` |
| 4 | [gitbrent/PptxGenJS](https://github.com/gitbrent/PptxGenJS) | PPTX 生成/转换库 | 2 次：首轮原始 zip 在 pptx-preview 渲染 0 页→python-pptx 归一化后重渲染成功（5 页） | 生成 5 页 16:9 sample.pptx（118,087B，生成 23ms）；原始 zip 预览 0 页，经 python-pptx 归一化后 5 页截图 | `docs/research/data/ppt/runs/gitbrent__PptxGenJS/run.json` |
| 5 | [hakimel/reveal.js](https://github.com/hakimel/reveal.js) | HTML 幻灯片框架 | 1 次成功 | 2 张截图（黑主题标题 72px/步骤标题 52px），无越界节点 | `docs/research/data/ppt/runs/hakimel__reveal.js/run.json` |
| 6 | [impress/impress.js](https://github.com/impress/impress.js) | HTML 幻灯片框架 | 1 次成功 | 2 张截图；纵向内容超出视口（scrollH 740>429） | `docs/research/data/ppt/runs/impress__impress.js/run.json` |
| 7 | [lewislulu/html-ppt-skill](https://github.com/lewislulu/html-ppt-skill) | AI PPT 生成/Agent Skill | 1 次成功（静态模板运行时，未走 LLM 管线） | 复用 assets/base.css + tech-sharing/style.css + runtime.js 渲染 2 页中文样例；未调用 LLM 规划 | `docs/research/data/ppt/runs/lewislulu__html-ppt-skill/run.json` |
| 8 | [marp-team/marp-cli](https://github.com/marp-team/marp-cli) | Markdown 幻灯片 | 2 次均成功：PNG 渲染 + `--pptx` 导出 | Marp CLI 4.5.1 生成 4 页 PNG + 可编辑 deck.pptx（377.9KB） | `docs/research/data/ppt/runs/marp-team__marp-cli/run.json` |
| 9 | [op7418/guizang-ppt-skill](https://github.com/op7418/guizang-ppt-skill) | AI PPT 生成/Agent Skill | 1 次成功（仅随仓模板渲染） | 仅渲染随仓 assets/template-swiss.html（1600×900，1 张截图）；未调用 skill LLM 流程 | `docs/research/data/ppt/runs/op7418__guizang-ppt-skill/run.json` |
| 10 | [pipipi-pikachu/pptxtojson](https://github.com/pipipi-pikachu/pptxtojson) | PPTX 生成/转换库 | 1 次成功 | 5 页中文 PPTX 解析为 converted.json（67.5KB）；无 UI 截图 | `docs/research/data/ppt/runs/pipipi-pikachu__pptxtojson/run.json` |
| 11 | [scanny/python-pptx](https://github.com/scanny/python-pptx) | PPTX 生成/转换库 | 1 次成功 | 生成 5 页 sample.pptx（35.4KB），读回 5 slides/80 shapes，pptx-preview 5 页截图；控制台中文输出有编码乱码（读回计数正常） | `docs/research/data/ppt/runs/scanny__python-pptx/run.json` |
| 12 | [singerla/pptx-automizer](https://github.com/singerla/pptx-automizer) | PPTX 生成/转换库 | 1 次成功 | python-pptx 命名形状模板 + automizer 替换，产出 2 页 18 形状 sample.pptx，pptx-preview 截图 | `docs/research/data/ppt/runs/singerla__pptx-automizer/run.json` |
| 13 | [slidekit/s6](https://github.com/slidekit/s6) | HTML 幻灯片框架 | 1 次成功 | 2 张截图（标题 64px/步骤 46px），无越界节点 | `docs/research/data/ppt/runs/slidekit__s6/run.json` |
| 14 | [ssine/pptx2md](https://github.com/ssine/pptx2md) | PPTX 生成/转换库 | 1 次成功 | 5 页中文 PPTX 转为 converted.md（0.5KB）；无 UI 截图 | `docs/research/data/ppt/runs/ssine__pptx2md/run.json` |
| 15 | [webpro/reveal-md](https://github.com/webpro/reveal-md) | Markdown 幻灯片 | 1 次成功（npm 装包经 npmmirror 重试） | 2 张截图（标题/步骤）；meta/readme 抓取因网络 EOF 失败，未入主表 | `docs/research/data/ppt/runs/webpro__reveal-md/run.json` |
| 16 | [webslides/WebSlides](https://github.com/webslides/WebSlides) | HTML 幻灯片框架 | 1 次成功 | 2 张截图；outsideNodes 5（标题）/14（步骤），存在越界元素 | `docs/research/data/ppt/runs/webslides__WebSlides/run.json` |

补充：L2 截图目录共 14 个（`docs/review/ppt-upgrade-2026-12-25/runs/<slug>/*.png`），`pipipi-pikachu__pptxtojson` 与 `ssine__pptx2md` 仅产出 `converted.json`/`converted.md`，无渲染图；`op7418__guizang-ppt-skill` 仅 1 张模板截图；`marp-cli` 有 4 张 PNG；其余每个 1–2 张。所有试跑均未使用 LibreOffice/Office/Pandoc；PPTX 预览依赖 `pptx-preview`（Chrome headless），读回依赖 `python-pptx`。

## 4. 近期/高星项目 Top 5 推荐

| 排名 | 仓库 | 星标/许可/等级 | 推荐理由 | 建议用法 |
| --- | --- | --- | --- | --- |
| 1 | [hugohe3/ppt-master](https://github.com/hugohe3/ppt-master) | 86,803 / MIT / L1 | 本轮最高星且定位最贴近「内容→原生 PPTX」，强调原生形状/转场与可编辑输出，MIT 商用友好 | 作为设计与管线参考；若未来做 PPTX 导出，优先复用其内容结构/设计规则，不引入其 LLM 依赖 |
| 2 | [hakimel/reveal.js](https://github.com/hakimel/reveal.js) | 72,818 / MIT / L2 成功 | 事实标准 HTML 演示框架，深色主题/大标题/分步显现成熟，L2 中文样例渲染无越界 | 参考主题对比度、层级、stagger 节奏与响应式；不引入运行时 |
| 3 | [gitbrent/PptxGenJS](https://github.com/gitbrent/PptxGenJS) | 6,500 / MIT / L2 成功（2 次尝试） | 纯 JS/Node 生成可编辑 PPTX，无 Office/LibreOffice 依赖，MIT 可商用；L2 已产出 5 页中文 deck 并可读回/截图 | 作为未来「可编辑 PPTX 导出」首选技术验证对象；注意其原始 zip 需归一化后用 pptx-preview 才可预览 |
| 4 | [op7418/guizang-ppt-skill](https://github.com/op7418/guizang-ppt-skill) | 31,727 / AGPL-3.0 / L2 模板渲染 | 杂志/Swiss 版式的强标题层级、强调线、编号与留白，对短视频封面/分镜卡片最直观有参考价值 | **仅作设计参考**；AGPL-3.0，不复制代码/模板文件进产品（本升级的层级/强调线/编号/留白规则为独立实现） |
| 5 | [marp-team/marp-cli](https://github.com/marp-team/marp-cli) | 3,979 / MIT / L2 成功（2 次尝试） | 同一份 Markdown 可同时导出 PNG 与可编辑 PPTX，CLI 轻量、MIT、不依赖 LibreOffice；L2 已验证中文 deck | 作为可选的「Markdown/脚本→PNG/PPTX」离线导出或对照验证工具 |

备选/补充：`scanny/python-pptx`（MIT，PPTX 读回/模板填充基线，L2 校验成功）、`lewislulu/html-ppt-skill`（MIT，24 主题/31 版式，L2 静态模板）、`slidevjs/slidev`（MIT，开发者演示主题）、`atharva9167j/dom-to-pptx`（MIT，HTML→可编辑 PPTX，L2 成功）、`singerla/pptx-automizer`（MIT，模板替换，L2 成功）。

## 5. 许可与商用注意

- **MIT（56）/Apache-2.0（8）/BSD-2-Clause（1）/ISC（1）/CC0-1.0（2）**：可商用/修改，但 MIT/BSD/ISC/Apache 需保留版权与许可声明；Apache-2.0 含专利授权与 NOTICE 要求；CC0 无署名要求。
- **AGPL-3.0（6：`op7418/guizang-ppt-skill`、`Anionex/banana-slides`、`chuspeeism/dashi-ppt-skill`、`pipipi-pikachu/PPTist`、`CRui5in/paper-ppt-agent`、`mujingquan835/Dawang-ppt`）**：网络服务/分发场景有强 copyleft 传染；仅参考设计思想，不复制代码、模板或资源文件。
- **GPL-3.0（1：`YOOTeam/OpenPPT`）**：分发衍生作品需 GPL；不复制代码。
- **NOASSERTION/未识别（11，含 null 与自定义）**：`unidoc/unioffice`、`shower/shower`、`tmcw/big`、`PHPOffice/PHPPresentation`、`sunbigfly/ppt-agent-skills`、`favourhong/Awesome-Marp`、`robonuggets/marp-slides`、`HuiMi24/chatppt`、`rnd195/my-marp-themes` 等；以及 `apache/poi`、`hiroppy/fusuma` 的 meta 许可证字段为 null。未确认许可前不得复制代码/模板；`unidoc/unioffice` 另有商业授权模式，需单独评估。
- **本轮落地情况**：本升级未新增第三方依赖/未拷入第三方代码；`backend/src/ppt-storyboard.ts`、`backend/engines/motion-engine.py` 的设计规则（5 模板、token、换行/高亮/下划线）均为独立实现，调研项目仅作为规则参考与验证基准。

## 6. 对 devflow PPT 升级的映射（v3 已落地 vs 仅参考）

### 6.1 已落到代码（`backend/src/ppt-storyboard.ts` 等）

| 设计/能力 | 来源/依据 | 落地位置与规则 |
| --- | --- | --- |
| 5 模板体系 | 调研中「AI 生成/Agent skill 的主题版式库」路线（ppt-master、guizang、lewislulu 等） | `PPT_TEMPLATES` 扩展为 `ppt-steps`/`ppt-compare-cards`/`ppt-metrics`/`ppt-quote`/`ppt-matrix`；新增 `extractMetrics`/`extractQuote`/`extractMatrix`、评分与 `selectPptShots`/`withPptStoryboards` 适配 |
| 统一设计 token | reveal.js 深色高对比 + 杂志/Swiss 版式 + 模板设计系统路线 | `PPT_TOKENS`（version 3）：business 深色/暖橙与 sketch 纸感两套色板；对比度 ≥4.5（business 正文 ≥7）；字号阶梯 display 66 / cardTitle 42 / body 33 / eyebrow 26 / badge 28 / metric 60（模板内 88+38 单位）/ footer 24；内容带 y=430–1360、左右 56；圆角/阴影/辉光/动效时长集中管理 |
| 画幅适配 | HTML 框架的响应式画幅 + 既有 T-56 约束 | `PPT_CANVAS_SCALES`：9:16 = 1（1080）/0.667（720）；16:9 与 1:1 = 0.8（1080）/0.533（720）；全部经过 `validateTimeline` 安全区/字号/内容占比校验 |
| P1 对比页去重 | 独立基线 P1-1（`X vs X`） | `deriveComparePageTitle` 去重生成「做内容全靠灵感 vs 用固定流程」；A/B 卡标题剥离前后缀后若同名回退为区分短语；A 中性/B 强调卡 + 「以前/现在」pill + A/B 徽标 + VS 圆环 |
| P2-1 高亮跟随内容 | 独立基线 P2-1（空高亮框 0.4–0.6s） | `scheduleSteps`：`card.activeFrom = starts[i] + 3*stagger`（与 `step-title` 入场同步），`activeTo = next.at`；rail 同步；`scheduleCompare` 独立分组错峰 |
| P2-2 下划线间距 | 独立基线 P2-2（2px 过近） | `backend/engines/motion-engine.py` `apply_emphasis`：按 glyph bbox 底部下移 5px、线高 3px；紧盒才回退到 ≥2px 且不越出画布；实测合成用例下划线 top = glyph bottom + 5 |
| 标题换行/孤字 | 中文排版经验（T-60 既有） | `wrapPptTitleLines` 短语边界断行 + 宽度测量 + 守卫生成；steps/compare 共用，12–18 字中文标题无 1 字孤行 |
| 新模板版式 | 模板/设计系统路线 + lewislulu/guizang 版式分类 | `buildMetricsBody`（2×2 指标卡、88px 数值+38px 单位、01–04 pill、accent bar、count-up）；`buildQuoteBody`（大引号、84px 金句、辅助句/署名、accent bar）；`buildMatrixBody`（2×2 象限卡、标题+说明、编号 pill、accent bar） |
| 共享类型/管线适配 | 既有 PPT 开关与回退约束 | `illustration.ts`/`motion-spec.ts`/`pipeline.ts`/`storyboard-motion.ts`/`types.ts` 用 `startsWith('ppt-')` 泛化支持 5 模板；`illustrations.js` 增加 3 个中文标签；旧项目重规划到 v3，缓存键随版本变化 |

### 6.2 仅参考/未落地

- **第三方 LLM/生图生成管线**（ppt-master、guizang-ppt-skill、frontend-slides、banana-slides、presenton、PPTAgent 等）：devflow 已有自有脚本生成/分镜管线，本轮只借鉴模板与版式规则，未接入任何模型/生图服务。
- **可编辑 PPTX 导出/导入**（PptxGenJS、marp-cli、python-pptx、pptx-automizer、dom-to-pptx、pptxtojson、pptx2md）：已完成 L2 可行性验证（生成/读回/渲染），但当前产品主线输出 `MotionTimeline`→mp4/分镜图，未新增导出入口；作为下一阶段候选（优先 PptxGenJS + python-pptx 校验）。
- **HTML 幻灯片运行时/主题包**（reveal.js、impress.js、slidev、WebSlides、bespoke、slidekit/s6 等）：只做版式/动效/响应式规则参考；不引入前端演示框架，避免增加包体与运行时复杂度。
- **咨询/学术模板库**（hire-your-mck、Mck-ppt-design-skill、BeamerStyleSlides、marp-theme-academic、Dawang-ppt）：版式分层/配色参考；受 AGPL/语言/定位限制未直接复用。
- **需要 Office/COM 或重型服务的项目**（ppt-mcp、unioffice、apache/poi、Office-PowerPoint-MCP-Server 等）：本机与目标部署无 Office/LibreOffice，明确不采用。

## 7. 全量仓库总表（86 个，按星标降序）

列说明：证据路径中 `meta/<slug>.json`、`readmes/<slug>.md` 位于 `docs/research/data/ppt/`；L2 的 `runs/<slug>/run.json` 位于 `docs/research/data/ppt/runs/`，截图位于 `docs/review/ppt-upgrade-2026-12-25/runs/<slug>/`（无截图者在 L2 表已注明）。

| # | 仓库 | 星标 | 许可 | 语言 | 最后推送 | 类别路线 | 等级 | 尝试/重试 | 证据路径 | 与 devflow 借鉴点 | 结论 |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | [hugohe3/ppt-master](https://github.com/hugohe3/ppt-master) | 86803 | MIT | Python | 2026-12-24 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/hugohe3__ppt-master.json`、`readmes/hugohe3__ppt-master.md` | AI 原生 PPTX 端到端管线（主题/文档→大纲→设计→原生形状与转场），结构化内容组织 | 流程与设计规则参考；未集成其 LLM/Python 运行时（MIT） |
| 2 | [hakimel/reveal.js](https://github.com/hakimel/reveal.js) | 72818 | MIT | JavaScript | 2026-09-30 | HTML 幻灯片框架 | L2 | 1 次成功 | `runs/hakimel__reveal.js/run.json` + `review/runs/hakimel__reveal.js/` | 深色主题、巨大标题层级、分步显现与转场节奏、响应式画幅 | 已吸收深色高对比与 stagger 节奏；不引入框架运行时（L2 成功，MIT） |
| 3 | [slidevjs/slidev](https://github.com/slidevjs/slidev) | 49927 | MIT | TypeScript | 2026-12-21 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/slidevjs__slidev.json`、`readmes/slidevjs__slidev.md` | 开发者 Markdown 演示的主题/布局/动效系统 | 仅参考主题与层级；不引入 Vue/Vite 运行时（MIT） |
| 4 | [impress/impress.js](https://github.com/impress/impress.js) | 38148 | MIT | JavaScript | 2026-07-23 | HTML 幻灯片框架 | L2 | 1 次成功 | `runs/impress__impress.js/run.json` + `review/runs/impress__impress.js/` | CSS3 变换与空间转场、极简舞台 | 仅参考转场创意；L2 实测 16:9 纵向溢出（scrollH 740>429），不采用布局（MIT） |
| 5 | [zarazhangrui/frontend-slides](https://github.com/zarazhangrui/frontend-slides) | 35096 | MIT | JavaScript | 2026-06-23 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/zarazhangrui__frontend-slides.json`、`readmes/zarazhangrui__frontend-slides.md` | coding agent 生成网页幻灯片的技能组织与视觉主题指令 | 参考主题/指令分层；未引入（MIT） |
| 6 | [op7418/guizang-ppt-skill](https://github.com/op7418/guizang-ppt-skill) | 31727 | AGPL-3.0 | HTML | 2026-10-30 | AI PPT 生成/Agent Skill | L2 | 1 次成功（仅随仓模板渲染） | `runs/op7418__guizang-ppt-skill/run.json` + `review/runs/op7418__guizang-ppt-skill/` | 杂志/Swiss 版式、超大标题、强调下划线、编号徽标与强留白 | 设计规则参考并部分落地（标题层级/强调线/编号/留白）；AGPL-3.0，不复制代码（L2 仅模板渲染） |
| 7 | [Anionex/banana-slides](https://github.com/Anionex/banana-slides) | 16270 | AGPL-3.0 | Python | 2026-12-24 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/Anionex__banana-slides.json`、`readmes/Anionex__banana-slides.md` | 模板/素材解析、一句话/大纲生成、区域改写、可编辑导出 | 架构参考；AGPL-3.0 + 依赖生图模型，不集成 |
| 8 | [gnab/remark](https://github.com/gnab/remark) | 12992 | MIT | JavaScript | 2024-06-19 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/gnab__remark.json`、`readmes/gnab__remark.md` | 浏览器内 Markdown 驱动的极简演示 | 仅参考；不引入（MIT） |
| 9 | [marp-team/marp](https://github.com/marp-team/marp) | 12857 | MIT | TypeScript | 2026-11-07 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/marp-team__marp.json`、`readmes/marp-team__marp.md` | Markdown 演示生态（Marp/Marpit/Marp CLI）统一主题与导出分层 | 参考 Markdown→主题→导出分层；不引入（MIT） |
| 10 | [presenton/presenton](https://github.com/presenton/presenton) | 12436 | Apache-2.0 | TypeScript | 2026-12-22 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/presenton__presenton.json`、`readmes/presenton__presenton.md` | 开源 AI 演示生成器/API 与模板系统 | 参考 API 化/模板分层；不集成（Apache-2.0） |
| 11 | [chuspeeism/dashi-ppt-skill](https://github.com/chuspeeism/dashi-ppt-skill) | 12063 | AGPL-3.0 | JavaScript | 2026-11-06 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/chuspeeism__dashi-ppt-skill.json`、`readmes/chuspeeism__dashi-ppt-skill.md` | 多视觉主题 + 浏览器可编辑演示生成 | 参考主题 token；AGPL-3.0 不复制代码 |
| 12 | [open-slide/open-slide](https://github.com/open-slide/open-slide) | 10421 | MIT | TypeScript | 2026-12-23 | HTML 幻灯片框架 | L1 | —（未本地运行） | `meta/open-slide__open-slide.json`、`readmes/open-slide__open-slide.md` | 面向 Agent 的 slide framework 与布局组件 | 仅参考；不引入（MIT） |
| 13 | [ksky521/nodeppt](https://github.com/ksky521/nodeppt) | 10318 | MIT | JavaScript | 2021-01-25 | HTML 幻灯片框架 | L1 | —（未本地运行） | `meta/ksky521__nodeppt.json`、`readmes/ksky521__nodeppt.md` | 中文 Web 演示工具、主题与布局 | 参考中文排版与主题；不引入（MIT） |
| 14 | [FormidableLabs/spectacle](https://github.com/FormidableLabs/spectacle) | 10202 | MIT | TypeScript | 2026-12-23 | HTML 幻灯片框架 | L1 | —（未本地运行） | `meta/FormidableLabs__spectacle.json`、`readmes/FormidableLabs__spectacle.md` | React JSX 演示库、主题与布局组件化 | 参考主题组件化；不引入 React（MIT） |
| 15 | [pipipi-pikachu/PPTist](https://github.com/pipipi-pikachu/PPTist) | 9564 | AGPL-3.0 | Vue | 2026-12-20 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/pipipi-pikachu__PPTist.json`、`readmes/pipipi-pikachu__PPTist.md` | 在线 PPT 编辑器的画布/元素模型/导出 | 参考对象模型；AGPL-3.0 + 体量大，不集成 |
| 16 | [lewislulu/html-ppt-skill](https://github.com/lewislulu/html-ppt-skill) | 9536 | MIT | HTML | 2026-09-14 | AI PPT 生成/Agent Skill | L2 | 1 次成功（静态模板运行时，未走 LLM 管线） | `runs/lewislulu__html-ppt-skill/run.json` + `review/runs/lewislulu__html-ppt-skill/` | 24 主题/31 版式/20+ 动画的 HTML PPT 模板库与运行时 | 版式与动画分类参考（metrics/quote/matrix 卡片结构、accent bar/quote glyph）；L2 仅静态模板，MIT |
| 17 | [ningzimu/codex-ppt-skill](https://github.com/ningzimu/codex-ppt-skill) | 8681 | MIT | Python | 2026-11-16 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/ningzimu__codex-ppt-skill.json`、`readmes/ningzimu__codex-ppt-skill.md` | GPT-Image 图片型 PPT 生成 skill | 参考图片型生成；devflow 不改图片型路线 |
| 18 | [yhatt/marp](https://github.com/yhatt/marp) | 7833 | MIT | 未知 | 2019-09-15 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/yhatt__marp.json`、`readmes/yhatt__marp.md` | 经典 Marp Markdown 编辑器 | 参考；不引入（MIT） |
| 19 | [gitbrent/PptxGenJS](https://github.com/gitbrent/PptxGenJS) | 6500 | MIT | TypeScript | 2025-11-28 | PPTX 生成/转换库 | L2 | 2 次：首轮原始 zip 在 pptx-preview 渲染 0 页→python-pptx 归一化后重渲染成功（5 页） | `runs/gitbrent__PptxGenJS/run.json` + `review/runs/gitbrent__PptxGenJS/` | 纯 JS/Node 生成可编辑 PPTX（形状/文本/图表） | 未来可编辑 PPTX 导出首选候选（MIT），本轮未集成；L2 2 次尝试（原始 zip 经 pptx-preview 0 页，归一化后 5 页渲染成功） |
| 20 | [webslides/WebSlides](https://github.com/webslides/WebSlides) | 6328 | MIT | JavaScript | 2022-12-10 | HTML 幻灯片框架 | L2 | 1 次成功 | `runs/webslides__WebSlides/run.json` + `review/runs/webslides__WebSlides/` | HTML 演示模板框架与响应式版式 | 参考网格/比例；L2 实测 outsideNodes 5/14，不直接采用（MIT） |
| 21 | [hiroppy/fusuma](https://github.com/hiroppy/fusuma) | 5352 | null/未识别 | JavaScript | 2024-12-05 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/hiroppy__fusuma.json`、`readmes/hiroppy__fusuma.md` | Markdown 制作 Web 幻灯片 | 参考；不引入（MIT） |
| 22 | [icip-cas/PPTAgent](https://github.com/icip-cas/PPTAgent) | 5347 | MIT | Python | 2026-12-21 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/icip-cas__PPTAgent.json`、`readmes/icip-cas__PPTAgent.md` | 反思式 Agent PPT 生成框架 | 参考两阶段生成/反思；不引入（MIT） |
| 23 | [unidoc/unioffice](https://github.com/unidoc/unioffice) | 4951 | NOASSERTION | Go | 2026-12-09 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/unidoc__unioffice.json`、`readmes/unidoc__unioffice.md` | Go Office 文档库（含 PPTX） | 不引入（Go/许可未识别 NOASSERTION） |
| 24 | [shower/shower](https://github.com/shower/shower) | 4877 | NOASSERTION | JavaScript | 2026-12-22 | HTML 幻灯片框架 | L1 | —（未本地运行） | `meta/shower__shower.json`、`readmes/shower__shower.md` | HTML 演示引擎与主题 | 参考主题；许可未识别，不复制 |
| 25 | [bespokejs/bespoke](https://github.com/bespokejs/bespoke) | 4786 | MIT | JavaScript | 2020-09-08 | HTML 幻灯片框架 | L2 | 1 次成功（微框架仅导航，视觉自写 CSS） | `runs/bespokejs__bespoke/run.json` + `review/runs/bespokejs__bespoke/` | DIY 演示微框架（仅导航内核，视觉自写 CSS） | 不采用为视觉参考；L2 成功（MIT） |
| 26 | [Zulko/eagle.js](https://github.com/Zulko/eagle.js) | 4042 | ISC | JavaScript | 2022-07-10 | HTML 幻灯片框架 | L1 | —（未本地运行） | `meta/Zulko__eagle.js.json`、`readmes/Zulko__eagle.js.md` | Vue 可编程演示框架 | 参考；不引入（ISC） |
| 27 | [marp-team/marp-cli](https://github.com/marp-team/marp-cli) | 3979 | MIT | TypeScript | 2026-09-08 | Markdown 幻灯片 | L2 | 2 次均成功：PNG 渲染 + `--pptx` 导出 | `runs/marp-team__marp-cli/run.json` + `review/runs/marp-team__marp-cli/` | Markdown→HTML/PNG/PDF/PPTX CLI 导出 | 参考/未来可选导出（本机无 LibreOffice 仍能产 PPTX）；L2 2 次均成功（PNG + PPTX，MIT） |
| 28 | [ningzimu/image-to-editable-ppt-skill](https://github.com/ningzimu/image-to-editable-ppt-skill) | 3782 | MIT | Python | 2026-12-12 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/ningzimu__image-to-editable-ppt-skill.json`、`readmes/ningzimu__image-to-editable-ppt-skill.md` | 图片/PDF/图片型 PPTX 转可编辑 PPT | 参考逆向可编辑思路；不集成 |
| 29 | [scanny/python-pptx](https://github.com/scanny/python-pptx) | 3620 | MIT | Python | 2024-08-07 | PPTX 生成/转换库 | L2 | 1 次成功 | `runs/scanny__python-pptx/run.json` + `review/runs/scanny__python-pptx/` | Python 生成/编辑 PPTX（Open XML） | 作为 PPTX 回读/校验/模板填充基线（MIT）；L2 已用于校验，未集成到产品运行时 |
| 30 | [tmcw/big](https://github.com/tmcw/big) | 3316 | NOASSERTION | JavaScript | 2025-11-07 | HTML 幻灯片框架 | L1 | —（未本地运行） | `meta/tmcw__big.json`、`readmes/tmcw__big.md` | 大字号极简浏览器演示 | 参考大字号/极简；许可未识别，不复制 |
| 31 | [allweonedev/presentation-ai](https://github.com/allweonedev/presentation-ai) | 3102 | MIT | TypeScript | 2026-12-10 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/allweonedev__presentation-ai.json`、`readmes/allweonedev__presentation-ai.md` | 开源 Gamma 替代 AI 演示生成 | 参考交互/模板；不集成（MIT） |
| 32 | [apache/poi](https://github.com/apache/poi) | 2298 | null/未识别 | Java | 2026-12-25 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/apache__poi.json`、`readmes/apache__poi.md` | Java Office API（HSLF/XSLF） | 不引入（Java 运行时；meta license 为 null） |
| 33 | [brianlee0113/hire-your-mck](https://github.com/brianlee0113/hire-your-mck) | 2188 | MIT | Python | 2026-12-20 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/brianlee0113__hire-your-mck.json`、`readmes/brianlee0113__hire-your-mck.md` | 麦肯锡风格 deck 生成（结构化叙事/图表） | 参考咨询式版式与叙事结构；不集成（MIT） |
| 34 | [GongRzhe/Office-PowerPoint-MCP-Server](https://github.com/GongRzhe/Office-PowerPoint-MCP-Server) | 1863 | MIT | Python | 2025-12-31 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/GongRzhe__Office-PowerPoint-MCP-Server.json`、`readmes/GongRzhe__Office-PowerPoint-MCP-Server.md` | 基于 python-pptx 的 MCP server | 参考工具化接口；不引入（MIT） |
| 35 | [animotionjs/animotion](https://github.com/animotionjs/animotion) | 1766 | MIT | Svelte | 2026-07-23 | HTML 幻灯片框架 | L1 | —（未本地运行） | `meta/animotionjs__animotion.json`、`readmes/animotionjs__animotion.md` | Svelte 演示与动画 | 参考动画；不引入（MIT） |
| 36 | [marp-team/marpit](https://github.com/marp-team/marpit) | 1405 | MIT | JavaScript | 2026-12-23 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/marp-team__marpit.json`、`readmes/marp-team__marpit.md` | Marp 核心框架（Markdown→slide） | 参考；不引入（MIT） |
| 37 | [PHPOffice/PHPPresentation](https://github.com/PHPOffice/PHPPresentation) | 1367 | NOASSERTION | PHP | 2026-11-09 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/PHPOffice__PHPPresentation.json`、`readmes/PHPOffice__PHPPresentation.md` | PHP 读写 PPTX | 不引入（语言/许可 NOASSERTION） |
| 38 | [wzpan/BeamerStyleSlides](https://github.com/wzpan/BeamerStyleSlides) | 1313 | MIT | TeX | 2022-01-20 | 模板/设计系统 | L1 | —（未本地运行） | `meta/wzpan__BeamerStyleSlides.json`、`readmes/wzpan__BeamerStyleSlides.md` | Beamer 风格模板集（PPT/Keynote） | 参考学术版式/配色；不直接复用模板（MIT） |
| 39 | [ssine/pptx2md](https://github.com/ssine/pptx2md) | 1283 | Apache-2.0 | Python | 2026-04-21 | PPTX 生成/转换库 | L2 | 1 次成功 | `runs/ssine__pptx2md/run.json` | PPTX→Markdown 转换 | 参考结构化导出；L2 成功；不集成（Apache-2.0） |
| 40 | [arnehilmann/markdeck](https://github.com/arnehilmann/markdeck) | 1268 | MIT | HTML | 2023-02-04 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/arnehilmann__markdeck.json`、`readmes/arnehilmann__markdeck.md` | Markdown as code 离线演示构建 | 参考；不引入（MIT） |
| 41 | [NyxTides/ppt-image-first](https://github.com/NyxTides/ppt-image-first) | 1258 | Apache-2.0 | Python | 2026-05-08 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/NyxTides__ppt-image-first.json`、`readmes/NyxTides__ppt-image-first.md` | 图片优先 PPT skill | 参考；不采用图片型路线（Apache-2.0） |
| 42 | [stackblitz/bolt-slides](https://github.com/stackblitz/bolt-slides) | 1193 | MIT | TypeScript | 2026-07-30 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/stackblitz__bolt-slides.json`、`readmes/stackblitz__bolt-slides.md` | Agent 生成交互式演示 | 参考；不引入（MIT） |
| 43 | [marp-team/marp-core](https://github.com/marp-team/marp-core) | 1169 | MIT | TypeScript | 2026-10-20 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/marp-team__marp-core.json`、`readmes/marp-team__marp-core.md` | Marp 核心渲染 | 参考；不引入（MIT） |
| 44 | [YOOTeam/OpenPPT](https://github.com/YOOTeam/OpenPPT) | 1103 | GPL-3.0 | TypeScript | 2025-09-17 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/YOOTeam__OpenPPT.json`、`readmes/YOOTeam__OpenPPT.md` | 基于 ChatPPT 的在线编辑 | 参考；GPL-3.0 不复制 |
| 45 | [favourhong/Awesome-Marp](https://github.com/favourhong/Awesome-Marp) | 1069 | null/未识别 | HTML | 2026-08-21 | 模板/设计系统 | L1 | —（未本地运行） | `meta/favourhong__Awesome-Marp.json`、`readmes/favourhong__Awesome-Marp.md` | Marp 主题生态 | 参考主题配色/排版；许可未识别 |
| 46 | [CRui5in/paper-ppt-agent](https://github.com/CRui5in/paper-ppt-agent) | 1056 | AGPL-3.0 | Python | 2026-11-02 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/CRui5in__paper-ppt-agent.json`、`readmes/CRui5in__paper-ppt-agent.md` | 论文 PDF/LaTeX → 可编辑 PPT | 参考结构化抽取；AGPL-3.0 不复制 |
| 47 | [nexu-io/codex-slides](https://github.com/nexu-io/codex-slides) | 1023 | MIT | TypeScript | 2026-12-23 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/nexu-io__codex-slides.json`、`readmes/nexu-io__codex-slides.md` | Codex 内 AI slide studio（图片型） | 参考；不集成（MIT） |
| 48 | [sunbigfly/ppt-agent-skills](https://github.com/sunbigfly/ppt-agent-skills) | 937 | NOASSERTION | Python | 2026-06-08 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/sunbigfly__ppt-agent-skills.json`、`readmes/sunbigfly__ppt-agent-skills.md` | 代码驱动演示生成框架 | 参考工程化分层；许可未识别 |
| 49 | [addsumtech/slides_maker](https://github.com/addsumtech/slides_maker) | 766 | MIT | Python | 2026-12-25 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/addsumtech__slides_maker.json`、`readmes/addsumtech__slides_maker.md` | 论文/代码/文档 → 可编辑 PPTX | 参考；不集成（MIT） |
| 50 | [g21589/PPTX2HTML](https://github.com/g21589/PPTX2HTML) | 653 | MIT | JavaScript | 2026-10-24 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/g21589__PPTX2HTML.json`、`readmes/g21589__PPTX2HTML.md` | 纯 JS PPTX→HTML | 参考解析；不集成（MIT） |
| 51 | [zhouwei713/luobo-ppt](https://github.com/zhouwei713/luobo-ppt) | 568 | MIT | Python | 2026-10-22 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/zhouwei713__luobo-ppt.json`、`readmes/zhouwei713__luobo-ppt.md` | 生成/美化可编辑原生 PPT skill | 参考美化规则；不集成（MIT） |
| 52 | [pipipi-pikachu/pptxtojson](https://github.com/pipipi-pikachu/pptxtojson) | 459 | MIT | JavaScript | 2026-12-16 | PPTX 生成/转换库 | L2 | 1 次成功 | `runs/pipipi-pikachu__pptxtojson/run.json` | PPTX→JSON | L2 成功，作为未来导入解析候选（MIT） |
| 53 | [ShapeCrawler/ShapeCrawler](https://github.com/ShapeCrawler/ShapeCrawler) | 449 | MIT | C# | 2026-12-22 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/ShapeCrawler__ShapeCrawler.json`、`readmes/ShapeCrawler__ShapeCrawler.md` | .NET 读写/生成 PPTX | 不引入（.NET） |
| 54 | [otahina/PowerPoint-Generator-Python-Project](https://github.com/otahina/PowerPoint-Generator-Python-Project) | 420 | MIT | Python | 2023-11-10 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/otahina__PowerPoint-Generator-Python-Project.json`、`readmes/otahina__PowerPoint-Generator-Python-Project.md` | GPT-3.5 生成 PPT Web 应用 | 参考；不集成（MIT） |
| 55 | [atharva9167j/dom-to-pptx](https://github.com/atharva9167j/dom-to-pptx) | 404 | MIT | JavaScript | 2026-12-01 | PPTX 生成/转换库 | L2 | 1 次成功 | `runs/atharva9167j__dom-to-pptx/run.json` + `review/runs/atharva9167j__dom-to-pptx/` | 浏览器端 HTML 元素→可编辑 PPTX | 未来 HTML→PPTX 导出候选；L2 成功（1 页 21 形状读回，MIT） |
| 56 | [hustcer/pptx-nova](https://github.com/hustcer/pptx-nova) | 382 | Apache-2.0 | JavaScript | 2026-12-25 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/hustcer__pptx-nova.json`、`readmes/hustcer__pptx-nova.md` | 面向 Agent 的 PPTX 创建/编辑/翻译 | 参考 Agent 操作接口；不集成（Apache-2.0） |
| 57 | [likaku/Mck-ppt-design-skill](https://github.com/likaku/Mck-ppt-design-skill) | 381 | Apache-2.0 | Python | 2026-11-03 | 模板/设计系统 | L1 | —（未本地运行） | `meta/likaku__Mck-ppt-design-skill.json`、`readmes/likaku__Mck-ppt-design-skill.md` | 咨询风格设计系统、70 版式 + 扁平设计 | 参考版式库/设计规则分层；不集成（Apache-2.0） |
| 58 | [oil-oil/oil-slide](https://github.com/oil-oil/oil-slide) | 354 | MIT | Python | 2026-12-16 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/oil-oil__oil-slide.json`、`readmes/oil-oil__oil-slide.md` | 先设计整页图片再重建可编辑的生成器 | 参考两阶段；不采用图片路线（MIT） |
| 59 | [helloo1568/slidemuse](https://github.com/helloo1568/slidemuse) | 343 | MIT | Python | 2026-12-24 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/helloo1568__slidemuse.json`、`readmes/helloo1568__slidemuse.md` | PDF/论文/报告→图片 PPT/可编辑 | 参考；不集成（MIT） |
| 60 | [robonuggets/marp-slides](https://github.com/robonuggets/marp-slides) | 336 | null/未识别 | 未知 | 2026-04-08 | 模板/设计系统 | L1 | —（未本地运行） | `meta/robonuggets__marp-slides.json`、`readmes/robonuggets__marp-slides.md` | Marp 22 示例 deck/SVG 图表/暗亮主题 | 参考示例主题；许可未识别 |
| 61 | [zweix123/jyyslide-md](https://github.com/zweix123/jyyslide-md) | 326 | MIT | Python | 2025-06-17 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/zweix123__jyyslide-md.json`、`readmes/zweix123__jyyslide-md.md` | 基于 Reveal.js 的中文 Markdown 幻灯片 | 参考中文主题；不引入（MIT） |
| 62 | [CyberTimon/Powerpointer-For-Local-LLMs](https://github.com/CyberTimon/Powerpointer-For-Local-LLMs) | 317 | Apache-2.0 | Python | 2025-06-12 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/CyberTimon__Powerpointer-For-Local-LLMs.json`、`readmes/CyberTimon__Powerpointer-For-Local-LLMs.md` | 本地 LLM 生成 PowerPoint | 参考本地化；不集成（Apache-2.0） |
| 63 | [HuiMi24/chatppt](https://github.com/HuiMi24/chatppt) | 306 | null/未识别 | Python | 2026-03-14 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/HuiMi24__chatppt.json`、`readmes/HuiMi24__chatppt.md` | ChatGPT/ollama 生成 PPT | 参考；许可未识别 |
| 64 | [meshesha/PPTXjs](https://github.com/meshesha/PPTXjs) | 285 | MIT | TypeScript | 2026-12-06 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/meshesha__PPTXjs.json`、`readmes/meshesha__PPTXjs.md` | 浏览器渲染/编辑 PPTX | 参考渲染；不集成（MIT） |
| 65 | [kaisugi/marp-theme-academic](https://github.com/kaisugi/marp-theme-academic) | 284 | MIT | CSS | 2023-07-14 | 模板/设计系统 | L1 | —（未本地运行） | `meta/kaisugi__marp-theme-academic.json`、`readmes/kaisugi__marp-theme-academic.md` | 学术 Marp 主题 | 参考学术版式；不复制 CSS（MIT） |
| 66 | [Akxan/ppt-agent-skill](https://github.com/Akxan/ppt-agent-skill) | 279 | MIT | HTML | 2026-11-18 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/Akxan__ppt-agent-skill.json`、`readmes/Akxan__ppt-agent-skill.md` | 26 风格/18 图表 AI 演示生成 | 参考风格/图表清单；不集成（MIT） |
| 67 | [SlideSpeak/presentation-design-prompts](https://github.com/SlideSpeak/presentation-design-prompts) | 266 | MIT | 未知 | 2026-09-30 | 模板/设计系统 | L1 | —（未本地运行） | `meta/SlideSpeak__presentation-design-prompts.json`、`readmes/SlideSpeak__presentation-design-prompts.md` | 幻灯片设计提示词（design.md） | 参考设计规则/提示词分层；不集成（MIT） |
| 68 | [singerla/pptx-automizer](https://github.com/singerla/pptx-automizer) | 256 | MIT | TypeScript | 2026-12-05 | PPTX 生成/转换库 | L2 | 1 次成功 | `runs/singerla__pptx-automizer/run.json` + `review/runs/singerla__pptx-automizer/` | Node 模板化 PPTX 生成（named shapes 替换） | 未来模板导出候选；L2 成功（2 页/18 形状读回，MIT） |
| 69 | [LangChat/langchat-slides](https://github.com/LangChat/langchat-slides) | 219 | Apache-2.0 | Vue | 2026-01-15 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/LangChat__langchat-slides.json`、`readmes/LangChat__langchat-slides.md` | Vue3 AI PPT 产品 | 参考；不集成（Apache-2.0） |
| 70 | [tslide/tslide](https://github.com/tslide/tslide) | 216 | MIT | JavaScript | 2017-03-13 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/tslide__tslide.json`、`readmes/tslide__tslide.md` | 终端 Markdown 幻灯片 | 不适用视频分镜；仅参考（MIT） |
| 71 | [mujingquan835/Dawang-ppt](https://github.com/mujingquan835/Dawang-ppt) | 195 | AGPL-3.0 | JavaScript | 2026-12-25 | 模板/设计系统 | L1 | —（未本地运行） | `meta/mujingquan835__Dawang-ppt.json`、`readmes/mujingquan835__Dawang-ppt.md` | 纯 Node 中文演示组版引擎（Sparkline/漏斗/架构组件，4 版式/11 配色） | 参考零丢内容版式与组件；AGPL-3.0 不复制 |
| 72 | [slideshow-s9/slideshow](https://github.com/slideshow-s9/slideshow) | 190 | CC0-1.0 | Ruby | 2019-02-21 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/slideshow-s9__slideshow.json`、`readmes/slideshow-s9__slideshow.md` | Ruby 纯文本 Markdown 幻灯片 | 参考；不引入（CC0-1.0） |
| 73 | [heavysixer/node-pptx](https://github.com/heavysixer/node-pptx) | 190 | MIT | JavaScript | 2025-11-21 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/heavysixer__node-pptx.json`、`readmes/heavysixer__node-pptx.md` | Node 生成 PPTX | 参考；已被 PptxGenJS 覆盖，不引入（MIT） |
| 74 | [doersino/markdeep-slides](https://github.com/doersino/markdeep-slides) | 189 | BSD-2-Clause | JavaScript | 2025-02-19 | Markdown 幻灯片 | L2 | 1 次成功 | `runs/doersino__markdeep-slides/run.json` + `review/runs/doersino__markdeep-slides/` | Markdeep 浏览器幻灯片 | 参考；L2 实测纵向溢出（scrollH 567>429、6 outside nodes），不采用（BSD-2-Clause） |
| 75 | [ykuwai/ppt-mcp](https://github.com/ykuwai/ppt-mcp) | 161 | MIT | Python | 2026-12-23 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/ykuwai__ppt-mcp.json`、`readmes/ykuwai__ppt-mcp.md` | Windows 实时控制 PowerPoint 的 MCP | 依赖 Office，不适用无 Office 环境 |
| 76 | [aiden0z/pptx-renderer](https://github.com/aiden0z/pptx-renderer) | 156 | Apache-2.0 | TypeScript | 2026-10-18 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/aiden0z__pptx-renderer.json`、`readmes/aiden0z__pptx-renderer.md` | 浏览器原生 OOXML→HTML/SVG 渲染 | 参考预览渲染；不集成（Apache-2.0） |
| 77 | [Splines/pptypst](https://github.com/Splines/pptypst) | 151 | MIT | TypeScript | 2026-12-03 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/Splines__pptypst.json`、`readmes/Splines__pptypst.md` | Typst→PPTX | 参考；不引入（MIT） |
| 78 | [rnd195/my-marp-themes](https://github.com/rnd195/my-marp-themes) | 121 | NOASSERTION | CSS | 2026-10-18 | 模板/设计系统 | L1 | —（未本地运行） | `meta/rnd195__my-marp-themes.json`、`readmes/rnd195__my-marp-themes.md` | Marp 主题集合 | 参考配色；许可未识别，不复制 |
| 79 | [Hasasasa/html-to-editable-pptx](https://github.com/Hasasasa/html-to-editable-pptx) | 104 | MIT | Python | 2026-07-07 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/Hasasasa__html-to-editable-pptx.json`、`readmes/Hasasasa__html-to-editable-pptx.md` | HTML deck→原生可编辑 PPTX | 未来导出候选；不集成（MIT） |
| 80 | [ASML-Labs/PPTX.jl](https://github.com/ASML-Labs/PPTX.jl) | 98 | MIT | Julia | 2026-11-30 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/ASML-Labs__PPTX.jl.json`、`readmes/ASML-Labs__PPTX.jl.md` | Julia 生成 PPTX | 不引入（Julia） |
| 81 | [slidesk/slidesk](https://github.com/slidesk/slidesk) | 97 | MIT | TypeScript | 2026-12-22 | Markdown 幻灯片 | L1 | —（未本地运行） | `meta/slidesk__slidesk.json`、`readmes/slidesk__slidesk.md` | Markdown 幻灯片（翻译/包含/演讲者视图） | 参考；不引入（MIT） |
| 82 | [slidekit/s6](https://github.com/slidekit/s6) | 91 | CC0-1.0 | JavaScript | 2017-11-18 | HTML 幻灯片框架 | L2 | 1 次成功 | `runs/slidekit__s6/run.json` + `review/runs/slidekit__s6/` | Bespoke.js 幻灯片模板 | 参考；L2 成功，不引入（CC0-1.0） |
| 83 | [xingjunm/autoppt](https://github.com/xingjunm/autoppt) | 73 | MIT | CSS | 2026-11-02 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/xingjunm__autoppt.json`、`readmes/xingjunm__autoppt.md` | AI 备课互动课件生成 | 参考；不集成（MIT） |
| 84 | [ZhouXing-AI/zhouxing-ppt-skill](https://github.com/ZhouXing-AI/zhouxing-ppt-skill) | 64 | MIT | HTML | 2026-12-25 | AI PPT 生成/Agent Skill | L1 | —（未本地运行） | `meta/ZhouXing-AI__zhouxing-ppt-skill.json`、`readmes/ZhouXing-AI__zhouxing-ppt-skill.md` | 六套中英离线 HTML 演示主题 | 参考主题；不集成（MIT） |
| 85 | [SlideSpeak/slide-design-skill](https://github.com/SlideSpeak/slide-design-skill) | 52 | MIT | TypeScript | 2026-12-18 | 模板/设计系统 | L1 | —（未本地运行） | `meta/SlideSpeak__slide-design-skill.json`、`readmes/SlideSpeak__slide-design-skill.md` | AI 演示风格推导引擎 | 参考风格推导；不集成（MIT） |
| 86 | [kwlo/python-pptx-templater](https://github.com/kwlo/python-pptx-templater) | 45 | MIT | Python | 2021-03-20 | PPTX 生成/转换库 | L1 | —（未本地运行） | `meta/kwlo__python-pptx-templater.json`、`readmes/kwlo__python-pptx-templater.md` | python-pptx 模板填充 | 参考模板填充；不集成（MIT） |

> 主表 86 个仓库：L2 15 个、L1 71 个；另有 L2 试跑仓库 `webpro/reveal-md` 因 meta/readme 抓取失败未入主表（见 §3.3）。

## 8. 证据与复现

- 原始搜索：`docs/research/data/ppt/search/*.json`（29 个结果文件，2,614 条，去重 1,642）+ `index.json`/`index.csv`。
- 元数据与 README：`docs/research/data/ppt/meta/*.json`（91 个文件，86 个有效 + 5 个失败日志）、`readmes/*.md`、`meta-summary.json`/`.csv`、`curated.json`。
- 采集脚本：`collect-search.ps1`、`collect-meta.ps1`、`clone-repos.ps1`；试跑脚本：`run-static.mjs`、`run-pptx.mjs`、`run-marp.mjs`、`run-md-clis.mjs`、`run-skill-html.mjs`、`run-convert.mjs`。
- L2 证据：`docs/research/data/ppt/runs/<slug>/`（16 目录：run.json + 产物/输入）与 `docs/review/ppt-upgrade-2026-12-25/runs/<slug>/*.png`（14 目录截图）。
- 统计复现：本报告数字由 `docs/research/data/ppt/**` 直接聚合（可用 `docs/research/data/ppt/runs/*.json`、`meta-summary.json`、`curated.json` 重新计算），未修改原始抓取字段。

## 9. 未验证项与风险

- 无 LibreOffice/Office/Pandoc：未验证真实 Office 打开/排版/转 PDF；`pptx-preview` 与 `python-pptx` 读回只能作为结构/渲染近似证据（PptxGenJS 原始 zip 在 `pptx-preview` 即出现 0 页，需归一化）。
- 各 AI PPT skill 的 LLM 生成质量未评测（本轮未调用外部模型服务，L2 只验证模板/静态/程序化路径）。
- 5 个抓取失败仓库（含 `webpro/reveal-md`）的星标/许可/语言字段未获得，未入主表；其中 `reveal-md` 有 L2 试跑证据。
- 星标/推送时间为 2026-12-25 快照；L2 试跑在本地临时目录/临时 npm 镜像完成，未保留 `node_modules`，复现需联网装包。
- 截图位于 docs/review 且受 DSH 文件保护影响，读取前按环境要求复制到临时目录；本报告未嵌入图片。
