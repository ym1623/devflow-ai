# 独立复核报告 — Phase 2 PPT 升级（arrowworm）+ 口型最终态（hermit `1abd671`）复验

- **复核角色**：独立复核/审计 worker（非实现者；只读被查分支/主支，仅在本分支 `ym1623/hawksbill` 写报告与证据）
- **复核对象与 commit**
  - PPT（A）：`ym1623/arrowworm` commits `1f58abb` + `61d4312`（`feat(ppt): finalize v3 visual upgrade, after renders, tests and research report`）；基线 `2418b82`
  - 本地 main 合并：`85dae6b`（hermit）、`296e801`（arrowworm）、`8e81470`（hawksbill）；复核期间 main 又前进到 **`63fa2cc`**（`fix(test): align storyboard template count with v3; docs(lipsync): normalise HyperLips level to enum L1`）
  - 口型（B）最终态：`ym1623/hermit` `1abd671`（HyperLips 深挖追加在 `dc50eeb` 之上）
- **复核执行**：2026-12-28（系统时间）；未修改产品代码/未改动 main、hermit、arrowworm 工作树（测试/重渲染在 `%TEMP%` 临时 detached worktree 完成）；未 push、未部署（`devflow.codit.top` 仍不可用）
- **本报告 commit**：`ym1623/hawksbill` 上紧跟 `f4c287e` 的新提交（hash 见 worker_done 回报）
- **证据目录**：`docs/review/independent-baseline-2026-12-25/ppt-phase2/`

## 0. 结论摘要与最终 Go/No-Go 建议

- **PPT Phase 2 独立复核：通过（P0 = 0，P1 = 0）**。Phase 1 基线的 3 个问题均已修复并有独立证据：
  - **P1-1（compare 页标题/A-B 标题重复）已修复**：after `compare-4-9x16` 页标题「做内容全靠灵感 vs 用固定流程」，A 卡标题「做内容全靠灵感」、B 卡「用固定流程」，不再出现 `X vs X`；16:9/1:1 同样修复（timeline + after 图核实）。
  - **P2-1（steps 空高亮框）已修复**：after `steps-4-9x16` 时间线 `card-1..4` 的 `activeFrom` 分别 = `1.00 / 2.05 / 3.58 / 4.63`，与各卡 `step-title` 的 `at` 完全同步（badge 分别更早 0.2s，detail 更晚 0.2s），`activeFrom < titleAt` 的项为 **0**；不再先亮空卡。
  - **P2-2（下划线贴字）已修复**：`motion-engine.py` 下划线间距由 2px 改为 **5px**（线高 3px，紧盒回退 ≥2px 且不越出元素框）；`underline.test.mjs` 断言 `underlineTop ≥ textBottom + 5` 并通过；after 图目检下划线与字形有清晰留白。
- **PPT 交付物独立复现**：在临时 main 副本（`63fa2cc`）运行 `node docs/review/ppt-upgrade-2026-12-25/render-upgrade-fixtures.mjs --phase=after` → 11/11 planned、5 模板、耗时 **7.65s**，生成的 **11/11 张 after PNG 与 arrowworm 提交版本 SHA256 逐字节相同**；after 11 张 PNG（1080×1920 / 1920×1080 / 1080×1080 / 720×1280）+ 11 timeline + 联系表齐全。
- **86 条 PPT 清单审计通过**：86 入表 / 唯一 86 / 重复 0 / 字段合法 / 每类阈值（≥55）PASS；随机抽 15 个 `gh api` 全部存在、license/archived 一致、star 漂移 -1~+14（0 flags）；JSON 与 CSV（均含 BOM）均可被独立审计工具解析为 86/86；原始 19 查询 / 29 文件 / 2,614 记录 / 1,642 去重与 L0=1,551、L2=16、L1=71 全部与报告一致。唯一统计口径差异：报告「星标中位数 1,103」是 86 个偶数样本的下中位数，标准中位数（中间两值 1103 与 1169 的均值）为 **1,136**（P2 文档修正）。
- **测试**：`node scripts/check.mjs` ✓ 94 modules；main 全量 unit **270 tests / 269 pass / 0 fail / 1 skipped**（POSIX SIGKILL；与实现者声明一致）；PPT 集成 `ppt-storyboard.test.mjs` **5/5 pass**。发现 main `8e81470` 时 `lip-sync-health.test.mjs` 旧断言 `templates.length === 2` 失败（实际 5）；main 后续 `63fa2cc` 已改为 5，本复核在该 commit 上重跑 **1/1 pass**（日志均留存）。
- **hermit 最终 `1abd671` 复审**：83 清单仍为 83 唯一 / 阈值 PASS；报告与 `repos.json` 元数据统计已更新为 `L2=5 / L1=46 / L0=32`，但该 commit 把 `semchan/HyperLips` 的 `level` 写成非枚举字符串 `"L1 (blocked: weights/GPU)"`（Markdown 对应格写「L1（权重/GPU 阻塞；见 2026-12-28 深挖）」），导致严格字段/表格一致性 1 处 mismatch；**main `63fa2cc` 已将其规范为枚举 `L1` 并加注释**，复核后 `repos.json/csv/md` 与统计（L2=5/L1=46/L0=32）0 mismatch。HyperLips 深挖报告与证据 JSON 路径存在、结论 **No-Go 有据**（无 LICENSE、代码硬编码 CUDA、官方权重不可得；上游 API HEAD `3276904…`/214★/24 fork/license null/releases=0 与证据一致）。
- **最终 Go/No-Go 建议**
  - **本地技术验收/合入主线：Go**（PPT P0/P1 清零、复现一致；口型 P0/P1 清零且 main 已修复 2 处测试/文档遗留；P2 列为已知差距）。
  - **对外商用发布/生产上线：No-Go（暂缓）**：① 本轮未部署、未跑 30s/60s E2E 成片与线上真实抽检（A/B 均未跑）；② Wav2Lip 权重/上游非商用红线未解决，正式商用仍需 Sync Labs 授权/商业 API 或 GPU 替代模型；③ 新模板 16:9/1:1/720p 与 sketch 的 after 视觉证据不足（仅单测矩阵覆盖，见 P2-2）。补齐 E2E/线上真实样例、视觉证据与法务/GPU 路线决策后再考虑生产 Go。

## 1. PPT 86 条 GitHub 清单独立审计

### 1.1 工具与命令

- 工具：`docs/research/independent/audit-github-list.mjs`（本轮使用其超时保护版本；读取由 `git show ym1623/arrowworm:docs/research/data/ppt/meta-summary.json` 提取到 `%TEMP%` 的文件）。
- 命令：
  `node docs/research/independent/audit-github-list.mjs --input <meta-summary.json> --out <ppt-phase2> --sample 15 --max-api 20 --delay-ms 250 --min-per-category 55 --cache %TEMP%/ind-ppt-gh-cache.json`
- 输出：`ppt-phase2/github-audit.json`、`github-audit.md`；数据一致性/统计另存 `ppt-phase2/ppt-dataset-audit.json`。
- 速率/隐私：`gh api rate_limit` 检查 5000/5000；15 次抽样调用（15 calls, 0 cache hits），未读取/打印 token。

### 1.2 清单结构与统计（`ppt-dataset-audit.json`，全部核对）

| 检查项 | 报告声称 | 独立实测 | 结论 |
| --- | --- | --- | --- |
| 入表仓库 / 唯一 | 86 个不同仓库 | 86 条、唯一 86、重复 0、无效 0、字段问题 0 | ✅ |
| 阈值 ≥55 | — | 未分类=86 ≥ 55（PASS）；审计 tool 阈值判定 PASS | ✅ |
| Markdown 总表 | 86 行按 stars 降序 | 86 行、降序、与 JSON/curated 逐行（repo/stars/license/language/pushed/category）**0 mismatch** | ✅ |
| `meta-summary.csv` | 原始字段 | 8 列、86 行；与 JSON 语义 0 mismatch（3 个 null language 在 CSV 中为空串，属序列化等价）；文件带 UTF-8 BOM，审计工具按 CSV 输入仍解析 86/86 | ✅ |
| 检索阶段 | 19 组查询、29 结果文件、2,614 条记录、去重 1,642；≥1k 724 / ≥500 794 / ≥100 1,084 | 19 indexed queries、29 个 search JSON、记录合计 2,614、去重 1,642；724 / 794 / 1,084 | ✅ |
| curated / 失败 | 91 curated；86 成功 meta+README；5 失败（不编造） | curated 91、meta-summary 86；5 个失败 = `jxnblk/mdx-deck`、`maaslalani/slides`、`mfontanini/presenterm`、`sinedied/backslide`、`webpro/reveal-md`；`meta/*.json` 91 个、`readmes/*.md` 91 个，5 个失败文件内为真实 EOF/TLS 错误日志 | ✅ |
| 分类路线 | AI PPT 31 / PPTX 20 / Markdown 14 / HTML 12 / 模板 9 | 31 / 20 / 14 / 12 / 9 | ✅ |
| 许可证分布 | MIT 56 / 未识别 11 / Apache-2.0 8 / AGPL-3.0 6 / CC0-1.0 2 / GPL-3.0 1 / BSD-2-Clause 1 / ISC 1 | MIT 56 / Apache 8 / AGPL 6 / GPL 1 / CC0 2 / BSD-2 1 / ISC 1 / NOASSERTION 6 / null 5（未识别合计 11） | ✅ |
| 语言分布 | Python 24 / JavaScript 22 / TypeScript 18 / HTML 6 / CSS 3 / unknown 3 / 其余 10 个各 1 | 一致（Vue 2、Svelte/Ruby/PHP/Java/Go/C#/Julia/TeX 各 1） | ✅ |
| 星标统计 | 合计 541,479；最高 86,803；≥10k 14 / 3k–10k 17 / 1k–3k 16 / <1k 39；≥1k 47；中位数 1,103 | 合计 541,479；最高 86,803；最低 45；分箱 14/17/16/39；≥1k 47；**中间两值 1103 与 1169，标准中位数 1136** | ⚠️ 除中位数外 ✅（P2-1） |
| 归档 | 4 个 archived | `ksky521/nodeppt`、`hiroppy/fusuma`、`yhatt/marp`、`GongRzhe/Office-PowerPoint-MCP-Server`（JSON 字段 true） | ✅ |
| 分级数量 | L0=1,551（1,642−91）、L1=71（86−15 L2）、L2=16 运行目录（15 入主表 + reveal-md） | L0 计算 1,551；主表 L2 行 15 个 + `webpro/reveal-md` 单独运行 = 16；L1=86−15=71 | ✅ |

- BOM 兼容：`meta-summary.json`、`meta-summary.csv`、`search/index.json` 均带 UTF-8 BOM；独立审计工具剥离 BOM 后正常解析（JSON 86/86、CSV 86/86）；原生 `JSON.parse` 直接读带 BOM 文件会报错（P2-4 文档数据卫生，不影响本轮审计）。
- 许可复核：报告 §5 声明未引入任何第三方源码/依赖（diff 仅自研 TS/Python 与文档/证据）；AGPL-6/GPL-1/NOASSERTION-11 已列明「仅参考/不复制」，与代码 diff 一致。

### 1.3 `gh api` 抽样（15 个随机仓库，全部匹配）

| 仓库 | 列表 ★ → API ★ | 许可（列表→API） | 归档（列表→API） | 结果 |
| --- | --- | --- | --- | --- |
| ykuwai/ppt-mcp | 161→163 (+2) | MIT→MIT | false→false | OK |
| slidesk/slidesk | 97→101 (+4) | MIT→MIT | false→false | OK |
| unidoc/unioffice | 4951→4951 | NOASSERTION→NOASSERTION | false→false | OK |
| ShapeCrawler/ShapeCrawler | 449→450 (+1) | MIT→MIT | false→false | OK |
| zhouwei713/luobo-ppt | 568→570 (+2) | MIT→MIT | false→false | OK |
| tmcw/big | 3316→3316 | NOASSERTION→NOASSERTION | false→false | OK |
| singerla/pptx-automizer | 256→256 | MIT→MIT | false→false | OK |
| likaku/Mck-ppt-design-skill | 381→384 (+3) | Apache-2.0→Apache-2.0 | false→false | OK |
| Zulko/eagle.js | 4042→4041 (−1) | ISC→ISC | false→false | OK |
| pipipi-pikachu/PPTist | 9564→9567 (+3) | AGPL-3.0→AGPL-3.0 | false→false | OK |
| CRui5in/paper-ppt-agent | 1056→1056 | AGPL-3.0→AGPL-3.0 | false→false | OK |
| slidekit/s6 | 91→91 | CC0-1.0→CC0-1.0 | false→false | OK |
| Anionex/banana-slides | 16270→16284 (+14) | AGPL-3.0→AGPL-3.0 | false→false | OK |
| otahina/PowerPoint-Generator-Python-Project | 420→420 | MIT→MIT | false→false | OK |
| marp-team/marp-cli | 3979→3985 (+6) | MIT→MIT | false→false | OK |

- 15/15 存在；license/archived 全部一致；star 漂移 −1~+14（≤0.3%），0 个 missing/license/archived/star drift flags。`github-audit.md` 同时输出 10 个随机人工复核点清单供后续人工点开核对（本轮以 API 元数据 + L2 产物核对完成）。

## 2. 16 个 L2 试跑目录与报告一致性

- 独立核对 `docs/research/data/ppt/runs/*/run.json`：**16 个目录**（`atharva9167j__dom-to-pptx`、`bespokejs__bespoke`、`doersino__markdeep-slides`、`gitbrent__PptxGenJS`、`hakimel__reveal.js`、`impress__impress.js`、`lewislulu__html-ppt-skill`、`marp-team__marp-cli`、`op7418__guizang-ppt-skill`、`pipipi-pikachu__pptxtojson`、`scanny__python-pptx`、`singerla__pptx-automizer`、`slidekit__s6`、`ssine__pptx2md`、`webpro__reveal-md`、`webslides__WebSlides`）。
- 尝试记录共 **18 次**，每条 attempt 的 `result` 均为 **success**（16/16 目录至少 1 次成功）。重试/追加 2 处，与报告一致：
  - `gitbrent__PptxGenJS`：2 次；第 1 次生成 5 页 16:9 sample.pptx（118,087B、genMs 23）成功；第 2 次 `pptx-preview` 对原始 zip 渲染 0 页，经 python-pptx `Presentation().save()` 归一化后重渲染成功（5 页、1 张 `slide-render-1.png`），`note` 明示 `screenshot is normalized rendering of the generated deck`。
  - `marp-team__marp-cli`：2 次；第 1 次 `--images png` 成功（4 张 PNG）；第 2 次 `--pptx` 成功（`status:0`、`deck.pptx` 386,993B = 377.9KiB）。
- 截图/产物：14 个目录有运行时截图，共 **25 张 PNG**（与 README「14 目录/25 PNG」一致）；`pipipi-pikachu__pptxtojson`、`ssine__pptx2md` 仅 JSON/MD 输出、无 UI 截图（与报告一致）；run.json 引用的产物路径均存在于提交树。
- 报告中「L2 共 16 个实际运行目录、15 个入主表 + `webpro/reveal-md` 元数据失败但试跑成功」与数据完全一致。

## 3. PPT 渲染、时间线与视觉复核

### 3.1 独立重渲染与证据完整性

- 在 `%TEMP%\ind-main-review`（`main@63fa2cc` 临时 detached worktree，`.tools` 只读链接共享工具）运行：
  `node docs/review/ppt-upgrade-2026-12-25/render-upgrade-fixtures.mjs --phase=after`
  - 输出：`planned=11 / total=11`，5 模板（`ppt-steps`、`ppt-compare-cards`、`ppt-metrics`、`ppt-quote`、`ppt-matrix`），**耗时 7.65s**（与 README ≈7.69s 一致；单张 preview ~0.6s）。
  - 与 arrowworm 提交的 after PNG 逐文件 SHA256 比对：**11/11 完全一致**（证据 `ppt-phase2/render-rerun-after.json`）。
- 证据计数核对：after `*.png` 11 张、after `timelines/*.json` 11 份、`after/render-summary.json`（templateVersion=3、5 templates、11 scenarios + contact-sheet）；before 9 张 PNG、9 份 timeline；`after/contact-sheet.jpg`（11 图）与 `before/contact-sheet.jpg`（9 图）存在。
- 图片尺寸核验：9:16 = 1080×1920；16:9 = 1920×1080；1:1 = 1080×1080；720p = 720×1280；全部符合预期。
- 11 份 after timeline 程序化检查：
  - 所有元素坐标/宽高均在画布内（`outOfCanvas = 0`）；无末行单字孤行（`titleLines/textLines` 末行 >1 字，0 个孤字告警）；
  - 5 模板齐全：steps/compare/metrics/quote/matrix 均被正确识别；字号不低于阈值（9:16：标题 66、卡片标题 42、正文 33/最小 24；720p：step-detail 22px，满足 720p 正文 ≥16px 下限，为 0.667×33 的预期缩放）；
  - 11 份 `render-summary` 全部 `planned=true`；`metrics/quote/matrix` 的 before 为 `planned=false`（v2 无此模板），after 正常产出。

### 3.2 Phase 1 基线问题修复确认

| Phase 1 基线问题 | 独立核对证据 | 结论 |
| --- | --- | --- |
| **P1-1** compare 页标题/A-B 标题重复（`对比：做内容 vs 做内容`，A/B 均「做内容」） | after `compare-4-9x16/16x9/1x1` timeline：页标题均为「做内容全靠灵感 vs 用固定流程」；A 卡标题「做内容全靠灵感」、B 卡「用固定流程」（A 中性/A 徽标/以前，B 暖橙描边/B 徽标/现在），中间 VS 圆环；after 图目检无 `X vs X` | **已修复** |
| **P2-1** steps 当前卡空高亮（activeFrom 早于内容 0.4–0.6s） | after `steps-4-9x16` timeline：`card-1` at 0.4 / badge 0.8 / title 1.0 / activeFrom **1.0** / activeTo 1.45；`card-2` at 1.45 / badge 1.85 / title 2.05 / activeFrom **2.05** / activeTo 2.98；`card-3` activeFrom **3.58** = title 3.58；`card-4` activeFrom **4.63** = title 4.63；`activeFrom < titleAt` 项 = 0；activeTo 覆盖本卡 title/detail 入场并交接下一卡；after 图目检只高亮第 4 卡、无空框 | **已修复**（下一卡高亮与上一卡交接间短暂无高亮窗口为预期） |
| **P2-2** 卡片标题下划线距字底仅 2px | `backend/engines/motion-engine.py` diff：`line_height=3`、`gap=5`、`desired=glyph_bottom+5`，紧盒仅回退 ≥2px 且不越界；`underline.test.mjs` 断言 `underlineTop >= textBottom+5` 且底边 ≤ 元素底；全量 unit 通过；after 图目检下划线与字形明显留白 | **已修复** |

### 3.3 5 模板/多画幅目检与观察（非阻塞 P2）

已查看 `after/contact-sheet.jpg` 全部 11 格，并单独查看 `steps-4-9x16`、`compare-4-9x16`、`metrics-4-9x16`、`quote-9x16`、`matrix-4-9x16`；`steps-4-16x9`、`compare-4-16x9`、`steps-4-1x1`、`compare-4-1x1`、`steps-4-9x16-720p`、`steps-5-9x16` 在联系表中核对：

- 5 模板层级/留白/配色统一（business 深色 + 暖橙强调）；metrics 2×2 数值卡（38%/45%/5 条/40 分钟、88px 数值+38px 单位、01–04 pill）、quote 大引号金句、matrix 2×2 象限卡均清晰可读，无溢出/遮挡/穿线。
- 16:9/1:1 的 steps 为横向/2×2 布局，compare 为左右并排 + 自适应高度；720p 等比缩放；5 步 9:16 紧凑排版 5 卡完整落入安全区；未见文字重叠或越界。16:9/1:1 compare A 卡 4 要点、B 卡 3 要点导致 A 卡略高、VS 居中，符合自适应高度约束。
- **P2 观察（README 已披露，非本轮回归）**：
  1. 9:16 4 步 fixture 详情单行预算被省略号截断（after `steps-4-9x16.png` 卡 1/2/4 末尾「…」）；这是避免溢出的保护，但会丢失长文案尾部语义；若产品要求全文展示需允许详情 2 行并重新校验卡高/内容占比与 AC2。
  2. `quote-9x16` 页脚与卡内署名文案重复（fixture title/purpose 组合导致）；5 步 fixture 第 5 步标题与详情相同（before 亦如此）；均为样例文案现象，非布局缺陷。
  3. after 视觉证据仅覆盖 business 风格：5 模板均只有 9:16 1080p after 图；16:9/1:1/720p 仅 steps/compare，metrics/quote/matrix 的新画幅与 sketch 风格没有 after 截图（仅单测矩阵覆盖，全量 unit 通过）。若按 `visual-design-review` 对「声明支持的画幅/风格需各给样例」严格执行，存在证据缺口（P2-2）。

## 4. 测试与 main 状态核验

在 `%TEMP%\ind-main-review`（初始 `main@8e81470`；`.tools` 只读链接共享工具）实际输出：

| 检查 | 命令 | 实际结果 |
| --- | --- | --- |
| 语法/模块 | `node scripts/check.mjs` | ✓ 94 modules parse（exit 0） |
| 全量 unit | `node --test "tests/unit/*.test.mjs"` | **270 tests / 269 pass / 0 fail / 1 skipped**（POSIX SIGKILL；exit 0；含 PPT 新增/更新单测） |
| PPT 集成 | `node --test tests/integration/ppt-storyboard.test.mjs` | **5/5 pass**（health/catalogue、生成 timeline+motion JSON、开关回退/覆盖、renderOverrides 回退、自定义图保护） |
| 口型 health（`8e81470`） | `node --test tests/integration/lip-sync-health.test.mjs` | **失败**：`5 !== 2`（旧断言 `storyboard.templates.length === 2`，v3 已 5 模板） |
| 口型 health（`63fa2cc`） | 同上（main 已更新为 5） | **1/1 pass**（exit 0） |

- `main` 时间线：复核开始时 `8e81470`（含 hermit/arrowworm/hawksbill 三合并）；复核中收到 `63fa2cc`（仅改 `tests/integration/lip-sync-health.test.mjs` 的 2→5、`docs/research` HyperLips 等级规范及报告注释；**未改产品代码**）。`63fa2cc` 后重跑口型 health 通过；`check/unit` 结果对产品代码仍然有效（两 commit 间仅测试/文档差异）。
- 日志：`ppt-phase2/tests/check-main.log`、`unit-full-main.log`、`ppt-integration.log`、`lipsync-health-main-8e81470-fail.log`、`lipsync-health-main-63fa2cc-pass.log`。
- 未运行：全量 integration（耗时/并行端口冲突风险）、30s/60s E2E、真实成片渲染、浏览器 UI 截图（本轮时间盒 20–25 分钟，按任务要求只跑关键集合）。

## 5. hermit 最终 `1abd671` 复审（HyperLips 深挖 + 83 清单）

### 5.1 数据/统计一致性（`ppt-phase2/lipsync-phase2/final/hermit-1abd671-dataset-audit.json`）

- `repos.json`：83 条、唯一 83、无重复；`unique_candidates=711`、`curated_repos=83` 不变。
- 统计：报告文字已更新为 **L2=5 / L1=46 / L0=32**；`repos.json` 元数据 `level_counts` 也更新为 `{total:83, L2:5, L1:46, L0:32}`。
- **P2（1abd671 本身，已被 main `63fa2cc` 修复）**：`semchan/HyperLips` 的 `level` 字段写成非枚举字符串 `"L1 (blocked: weights/GPU)"`，其余 82 条为 `L0/L1/L2`；按该字段实际统计为 `L2=5 / L1=45 / L0=32 / 非枚举=1`，无法与元数据 `L1=46` 严格对齐。Markdown 表第 68 行等级格写「L1（权重/GPU 阻塞；见 2026-12-28 深挖）」，与 JSON 字段严格比较有 **1 处 mismatch**；`repos.csv` 与 JSON 一致（同为非枚举串，0 mismatch）。
- `evidence` 字段补齐 HyperLips 后，仍为空：L1 21/46、L0 31/32、L2 0/5；报告仍称「README 原文快照 25+ 个 / 约 25 个」，实际提交 `readmes/*.md` 仍为 23 个（Phase 2 已记录，未修复，P2 文档准确性）。
- 独立审计工具在该 83 条清单上：entries 83 / unique 83 / 阈值 PASS / 重复 0 / 无效 0；随机 15 个抽样（缓存命中 15，0 新调用）0 flags（输出 `final/github-audit.json/.md`）。

### 5.2 HyperLips 深挖证据/结论复核

- 路径存在且可读：`docs/research/2026-12-28-hyperlips-deepdive.md`（约 12.0KB）、`docs/research/data/lipsync/hyperlips-evidence.json`（约 5.7KB）；报告与 JSON 的 evidence 字段均指向这两处。
- 证据与结论自洽：无 LICENSE 文件（`license_spdx=null`、`license_files_tracked=[]`）、无 CPU 路径（`cpu_path=false`，硬编码 `CUDA_VISIBLE_DEVICES='1'` 与 `torch.cuda.is_available()` 抛错记录）、50/50 `.py` `py_compile` 通过、入口 import 止于缺 `mediapipe`、官方权重仅百度网盘（verify `errno -12`）/Drive 超时/无 Release 资产、非官方 HR/HF 镜像不完整未采信；结论 **No-Go**（当前无 GPU/商用/4s 图片+音频路线不可用，仅未来 GPU 且有官方权重+许可后再评估）合理、未夸大为已跑通。
- 独立向上游元数据核对（`gh api repos/semchan/HyperLips`）：`main` HEAD = `3276904865bb467abb05d6f29013e9378625a97a`（与证据一致）、stars 214、forks 24、`license=null`、archived=false、`pushed_at=2024-03-09`，Releases 数 = **0**，与证据 JSON 一致。
- 未独立复跑项：未重新 clone 该仓/未复现百度/Drive/非官方镜像下载尝试（证据记录在 JSON，受时间盒/网络限制）；引用该证据为「实现者自查 + 本次 API/字段核对」，非本机完整重放。

### 5.3 main `63fa2cc` 修正后复验

- `63fa2cc` 将 HyperLips `level` 规范为 `L1`（阻塞原因保留在 `l1_py_compile` 字段与报告注释），Markdown 表第 68 行等级改为 `L1` 并加注说明；`repos.csv` 同步。
- 本复核在 `63fa2cc` 上重新计算：`L2=5 / L1=46 / L0=32` 与元数据/报告完全一致；Markdown 83 行与 JSON 严格比较 **0 mismatch**；`HyperLips level=L1`；注释存在；独立审计工具 83/83 / 阈值 PASS（`final/main-63fa2cc/github-audit.json/.md`）。因此 Phase 2 口型最终态在 main 上无未解决的数据等级问题。

## 6. 问题清单（P0 / P1 / P2）

### P0（阻断）
- 无。

### P1（明显问题）
- 无（复核截止 `main@63fa2cc`：PPT 与口型遗留 P1 均清零；`8e81470` 的 `lip-sync-health` 旧断言失败已由 `63fa2cc` 修复并复跑通过，`1abd671` 的非枚举 level 也已由 `63fa2cc` 修复）。

### P2（建议改进 / 文档准确性 / 已知差距，不阻塞技术验收）

| ID | 位置 | 问题与证据 | 建议 | 归属 |
| --- | --- | --- | --- | --- |
| P2-1 | `docs/research/2026-12-25-ppt-github-projects.md` §1/§3.1 | 报告「星标中位数 1,103」；86 个样本为偶数，排序后中间两值 1103 与 1169，标准中位数应为 **1,136**（`ppt-dataset-audit.json`）。其余星标统计（总和 541,479、分箱、≥1k 47）正确 | 改为「中位数 1,136」或明确写「下中位数 1,103」 | A（文档） |
| P2-2 | `docs/review/ppt-upgrade-2026-12-25/after/` | after 视觉证据全为 business：5 模板仅 9:16 1080p 有图；16:9/1:1/720p 仅 steps/compare；metrics/quote/matrix 的新画幅与 sketch 风格无 after 截图（仅单测矩阵覆盖） | 补 3 新模板的 16:9/1:1/720p + sketch after 图/联系表，或由产品确认接受此证据差距 | A（证据） |
| P2-3 | `after/steps-4-9x16.png`、`after/quote-9x16.png` | steps 9:16 详情单行截断（fixture 卡 1/2/4 末尾省略号，README 已披露）；quote 页脚与署名重复、5 步第 5 步标题=详情为 fixture 文案现象（README 已披露） | 产品确认单行省略是否符合「语义不截断」口径；若需全文展示允许 2 行并重验卡高/占比；quote/5 步样例文案可优化 | A/产品 |
| P2-4 | `docs/research/data/ppt/{meta-summary.json,meta-summary.csv,search/index.json}` | 3 个数据文件带 UTF-8 BOM，原生 `JSON.parse` 直接读取失败（本复核审计工具已兼容，JSON/CSV 均 86/86 通过） | 统一保存无 BOM UTF-8，或在 README 说明工具读取需剥离 BOM | A（数据卫生） |
| P2-5 | `docs/research/2026-12-25-lipsync-github-projects.md`、`repos.json`（`63fa2cc` 仍存在） | README 原文快照声称「25+ / 约 25 个」，实际提交 `readmes/*.md` = 23 个；`evidence` 为空仍为 L1 21/46、L0 31/32（L2 0/5）；L1 仅 30 个有 clone 证据、无 `py_compile`/CLI 冒烟（报告已如实说明） | 更正快照数量或补足 2+ 份；补齐 L1 evidence 路径；等级图例明确「L1=资料/克隆核对，不代表可运行」 | B（文档） |
| P2-6 | `semchan/HyperLips`（仅 `1abd671`，已被 `63fa2cc` 修复） | `repos.json` level 非枚举 `L1 (blocked: weights/GPU)`，与元数据 L1=46 及 Markdown 等级列严格比较不齐（仅 1 条） | `63fa2cc` 已改回枚举 `L1` 并保留阻塞说明；后续提交保持枚举字段 | B（已修） |
| P2-7 | PPT 证据/验收 | PPT 尚未跑 30s/60s E2E 实际成片耗时（AC8 绝对阈值 ≤90s/≤180s）与线上真实样例；无部署/push；浏览器 UI 未复核 | 上线前补一次完整 30s/60s 渲染耗时与真实成片抽帧（含字幕/PiP）；当前只作技术验收 | A/PM |
| P2-8 | hermit L2 运行证据（`run.json`） | `gitbrent__PptxGenJS`/`marp-cli` 的 `attempts` 字段混用 `result:"success"` 与 `status:0`，且 gitbrent 第 1 次为「生成成功但 pptx-preview 0 页、第 2 次归一化后 5 页」；报告虽已解释，但机器统计「attempts 全部 success」时需按 `result` 而非 `status` 字段 | 统一 attempt 状态字段（`result` 枚举 + 可选 `exitCode`），避免后续统计误读 | A（可选） |

## 7. 未验证项 / 限制

1. **E2E/真实成片**：未跑 `tests/e2e/*`、30s/60s 成片渲染耗时、最终叠加字幕/PiP 后的构图；A/B 实现者亦未跑；本复核时间盒（~20–25 分钟）只跑 check + 全量 unit + PPT 集成 + 口型 health。
2. **部署/线上**：未部署、未 push、`devflow.codit.top` 不可用，无线上真实样例抽检与浏览器/手机端交互预览。
3. **视觉证据范围**：PPT after 仅 business 风格且新模板仅 9:16；暗色/亮色、sketch、16:9/1:1/720p 新模板未逐张目检（单测矩阵通过）；手机 390px 实际页面未走查。
4. **口型最终态**：本轮只复审 hermit `1abd671` 的清单数据、HyperLips 深挖证据与 main 修复；未重跑口型模型推理/指标（Phase 2 已对 `dc50eeb` 独立重跑验证，后续 `1abd671` 仅文档/数据变更，无产品代码变化）。
5. **API/网络抽样**：PPT 86 条中抽样 15 个 `gh api`（非全量 86），其余依赖原始检索 JSON 与 meta-summary/curated 一致性；HyperLips 权重下载渠道（百度/Drive/非官方镜像）未在本轮回放。
6. **调研 L2**：16 个运行目录核对了 run.json 状态/字段与产物/截图存在性，未重新安装/重跑各项目（时间盒）。

## 8. 证据索引（`docs/review/independent-baseline-2026-12-25/ppt-phase2/`）

- `github-audit.json/.md`：PPT 86 条清单独立审计（阈值/查重/15 抽样/10 人工复核点）。
- `ppt-dataset-audit.json`：PPT meta-summary/CSV/Markdown/搜索原始统计/L2 运行/before-after 计数/Phase1 修复 timeline 校验。
- `render-rerun-after.json`：临时 main 副本独立重渲染 after 11/11 PNG 与提交版 SHA256 比对。
- `evidence/`：before/after 联系表、after 关键模板 PNG（steps/compare/metrics/quote/matrix/16:9/1:1/720p）。
- `tests/`：`check-main.log`、`unit-full-main.log`、`ppt-integration.log`、`lipsync-health-main-8e81470-fail.log`、`lipsync-health-main-63fa2cc-pass.log`。
- `lipsync-phase2/final/`：hermit `1abd671` 83 清单审计与 dataset-audit；`final/main-63fa2cc/`：main 修复后的 83 清单审计。
- 独立工具：`docs/research/independent/audit-github-list.mjs`（本轮超时保护版）、`lipsync-ab-metrics.py`、Phase 1 的 PPT 基线脚本/清单仍可用。

## 9. 复现命令速查

```powershell
# PPT 86 list audit
node docs/research/independent/audit-github-list.mjs --input <meta-summary.json> --out <ppt-phase2> --sample 15 --max-api 20 --delay-ms 250

# 临时 main 副本测试与 after 重渲染（不要在主工作树执行覆盖）
git worktree add --detach %TEMP%\ind-main-review main
# 在 %TEMP%\ind-main-review 中链接 .tools 后：
node scripts/check.mjs
node --test "tests/unit/*.test.mjs"
node --test tests/integration/ppt-storyboard.test.mjs
node --test tests/integration/lip-sync-health.test.mjs
node docs/review/ppt-upgrade-2026-12-25/render-upgrade-fixtures.mjs --phase=after
```
