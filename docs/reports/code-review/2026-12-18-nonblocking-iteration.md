# 2026-12-18 · 非阻塞迭代代码评审（T-23 / T-24 / T-25 / T-28 / T-29）

- 结论：**通过**。改动均带测试与文档；运行时仍零 npm 依赖（仅新增构建期 devDependency `postject`，有 ADR-0004）；迁移只增不改（新增 `0003_content_recipe`）；原有 87 例测试保持通过，新增 37 例，共 124 例全绿。

## 逐项评审

### T-23 分段渲染并行

- 新增通用 `runWithConcurrency`（有界并发、索引结果、首错停止派发并等待在飞任务收尾），`renderVideoSegmented` 按索引回填 concat 列表保证时间轴顺序，进度按完成段数单调上报。
- `segmentConcurrency()` 按 CPU 数默认 2–3，`DEVFLOW_SEGMENT_CONCURRENCY=1..4` 可调（`1` 回退串行）；每段使用独立 ffmpeg 滤镜脚本 `filter-seg-<index>.txt`，不会写冲突。
- 风险：多段并行会提高 CPU/内存峰值；默认留出至少一核并在文档中说明可调为 1。长片实际耗时仍需在部署机按 CPU 实测。

### T-24 便携单文件可执行

- 采用 Node SEA：89 个运行时文件打成 `app-bundle.json` 作为 SEA asset，`portable-launcher.cjs`（CJS，SEA 主脚本要求）首启解压到 `~/.devflow-ai/app-<hash>` 并动态 import 解压后的 `server.ts`；本地 Node 24 实测 SEA 支持外部 ESM/TS 动态导入。
- 首启 ffmpeg bootstrap：内置 ZIP parse/extract（store/deflate，仅用 node:zlib）与 Linux tar.xz 分支；下载失败不阻断启动并给出 `FFMPEG_PATH` 手动指引；已有 ffmpeg/PATH ffmpeg 时不重复下载。下载源可用 `DEVFLOW_FFMPEG_URL` 覆盖。
- 安全：bundle 解压校验相对路径，拒绝 `..` 与盘符路径；ZIP 解压只取 ffmpeg/ffprobe 文件名；下载内容仅落本地工具目录。
- 依赖：构建期 `postject` 作为 devDependency 并写 ADR-0004；`--prepare-only`、单测与 CI check/unit 不依赖 postject；真实 exe 集成测试在缺少 postject 时自动 skip。
- 已知限制：仍需 Python 3 + Pillow 才可手绘/口型；macOS 未签名公证；Linux 下载路径未在本机实机验证。

### T-25 内容配方化

- `recipe.ts` 定义 tone/sentenceStyle/goldenLineDensity/language 与预设；优先级固定为全局 `settings.content` → 账号 `style` → 请求 `recipe` → 显式 `tone`/`language`，所有入口（项目创建、`/api/ai/script`、`/api/ai/angles`、批量）统一走 `resolveRecipe`。
- 迁移 `0003_content_recipe` 给 `projects.recipe_json` 与 `accounts.style_json`，老库由迁移执行器补齐；`rowToProject`/`rowToAccount` 归一化缺失字段，历史数据默认行为不变（默认配方保持原生成结果）。
- 前端设置页/创建向导/账号矩阵/批量排产接入；账号样式只传部分字段时服务端合并保存。
- 风险：短句模式会改写标点与分句，可能改变字幕条数；已通过 `script-recipe` 单测约束最长句与去赘词。LLM 启用时提示词只作风格提示，最终仍以 LLM 输出为准。

### T-28 多语言

- 语言纳入内容配方 `language: zh|en`；英文脚本有独立短/长模板、语气规则、改写/金句/CTA/角度与 QC 判定，全英文输出由测试断言不含 CJK。
- 时长估算 `estimateSeconds` 新增英文词速分支（2.6 words/s），中文分支保持原公式；`detectLanguage` 处理混排。
- 字幕拆分 `wrapEnglish`/`wrapSubtitle`：ASS/SRT 英文按单词断行并保留全部单词；标题复用 `wrapTitleLines` 的 em 宽度逻辑。`writeAssFile`/`writeSrtFile` 增加 `language` 参数，默认 zh 兼容旧调用。
- 英文项目默认英文音色（种子新增 Aria/Guy）；已有中文音色在 pipeline 中用 `selectVoiceForLanguage` 自动切换并记日志；英文 LLM 提示词独立。
- 风险：英文长视频本地模板为通用章节句式，质量弱于启用 LLM；Linux 容器 Edge 英文音色依赖网络；英文 SRT/ASS 断行以字符宽度估算，极端长单词会被切分。

### T-29 前端拆分

- `project.js` 42KB → 约 25KB；面板渲染拆到 `views/project/{common,player,shots,illustrations,carousel,qc,publish,jobs}.js`，设置弹窗拆到 `settings-modal.js`；所有原标记/类名/事件属性保持不变，`project-panes` 单测逐面板断言，浏览器冒烟 17/17 通过。
- 风险：`projectView` 内仍保留交互/状态逻辑（约 25KB），后续可继续按“编辑动作 / 工具栏”拆；当前保持最小改动，不改变行为。

## 未发现阻塞问题

- 无运行时 npm 依赖新增；无已应用迁移被修改；`data/`、`.tools/`、`node_modules/`、`dist/` 未被提交。
