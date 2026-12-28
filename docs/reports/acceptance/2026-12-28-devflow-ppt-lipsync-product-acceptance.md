# 产品验收报告 — devflow-ai PPT 设计升级 + 数字人口型升级 + 100+ 高星 GitHub 项目评测（2026-12-28）

- **验收人**：产品经理（PM）
- **日期**：2026-12-28
- **需求来源**：负责人 2026-12-25：「继续去升级优化 devflow-ai 项目，尤其是 ppt 设计上和数字人主播口型上，去 github 搜索去测试看看哪些项目效果好，不好的重新去试，至少试 100 个高 star 项目去解决那两类问题的项目」；2026-12-28 追加追问 `semchan/HyperLips` 是否测过、能否解决问题。
- **验收范围**：PPT 风分镜 v3 设计升级；数字人主播口型质量升级；两类问题的高星 GitHub 项目调研/实测（≥100 个）；独立复核（非实现者）；独立美工走查；本地合并与真实验证。
- **代码状态**：本地 `main` 已合并 `ym1623/arrowworm`、`ym1623/hermit`、`ym1623/hawksbill` 三支（合并提交 `296e801`、`85dae6b`、`8e81470`、`c357194`；重点 feature commit：`61d4312`、`1f58abb`、`dc50eeb`、`1abd671`、`35566b5`、`f4c287e`、`e9bfe85`；测试/文档修正 `6908322`、`58d553e` 及本验收提交）；已推送/自动推送到 GitHub `origin/main`（见收尾核对）。
- **部署状态**：**未部署**。`devflow.codit.top` / `cf.codit.top` / `codit.top` 自 2026-12-24 起持续 **Cloudflare 530**，服务器 `38.55.252.56` 全端口超时（事项 28：Needs you，待负责人在托管商处恢复机器）；本地无 GPU/Docker，所有验证在本机 CPU 完成。

## 1. 交付摘要

### 1.1 PPT 设计升级（T-61）

- `backend/src/ppt-storyboard.ts`（`PPT_STORYBOARD_VERSION` 2→3，相对 T-60 基线 +1,149 行）：模板从 2 个扩为 **5 个**：`ppt-steps`、`ppt-compare-cards`、`ppt-metrics`（2×2 关键数据，数值 88px + 单位 38px 分字号）、`ppt-quote`（金句卡/大引号/署名）、`ppt-matrix`（四象限矩阵）；统一 `PPT_TOKENS`（business 深色 + 暖橙 / sketch 纸感；字号阶梯 66/42/33/26/24、指标 88/38；间距栅格、圆角、阴影、内容带 y=430–1360）；标题按短语边界换行、不出现 1 字孤行；compare 页标题与 A/B 卡标题去重（如「做内容全靠灵感 vs 用固定流程」，A「做内容全靠灵感」/B「用固定流程」，不再 `X vs X`）；steps 4/5 步正确拆卡、5 步紧凑布局；当前卡高亮与自身标题入场同步（无空高亮框），下一卡交接窗口 ≤0.65s；下划线距字形底部 **2px→5px**（`motion-engine.py` + 单测）；16:9 / 1:1 / 720p 自适应布局。
- 共享小改：`ppt-*` 前缀泛化（illustration/motion-spec/pipeline/storyboard-motion/types），`frontend/public/js/views/project/illustrations.js` 新增 3 个中文标签（关键数据/金句观点/四象限矩阵）；零新增运行时依赖，未引入第三方源码。
- 真实渲染证据（`docs/review/ppt-upgrade-2026-12-25/`）：**before 9 张 PNG + 9 timeline + 联系表**；**after 11 张 PNG + 11 timeline + 联系表**（9:16 1080×1920 steps-4/5、compare-4、metrics、quote、matrix；16:9 steps/compare；1:1 steps/compare；720p steps）；after 实测 7.65–7.69s（11 次预览），与 before 同口径。
- 独立基线 3 个问题均已修复并经独立复核确认：**P1** compare 页标题/A-B 卡同名；**P2** steps 空高亮框（activeFrom 与标题同步）；**P2** 下划线贴字（5px，紧盒回退 ≥2px 且不越界）。

### 1.2 数字人口型升级（T-62）

- `backend/engines/wav2lip_core.py`：旧路径以羽化矩形替换几乎整个下半脸（96×96 预测上采样，脸颊/胡须/唇缘整体发糊）→ 新路径在 256×256 对齐坐标只替换**嘴/下巴椭圆掩膜**（中心 128,188；半轴 54,42；Gaussian σ=7），其余面部保留源图全分辨率；YCrCb 亮度通道按 `|Y_pred−Y_src|` 高斯门控迁移源脸高频细节，张口区保留模型运动，做轻度 Unsharp；色度继续使用源脸（沿用既有 chroma 修复）；静默帧（嘴部平均绝对差 <3.0）以 0.25 强度向上一帧平滑，张嘴帧不平滑；细节/色度缓存一次、局部包围盒计算控制耗时。
- `backend/engines/wav2lip_onnx_runner.py`：新增 `--enhance 0|1`（默认 1；`0` 与旧融合路径逐字节一致）；JSON 元数据新增 `enhance`。
- `backend/src/lip-sync.ts`：`CACHE_VERSION` 1→2 使旧缓存失效；参数/模型/runner 哈希机制、provider 降级/超时/无脸/多脸回退、权重安装脚本不变；零新增生产依赖。
- 真实 4s 样本（`face-480x640.jpg` + 4.00s TTS，97 帧 / 480×640 / 25fps，同参数同音频）：
  - 嘴部 Laplacian 方差 **68.664→164.281（2.39×）**；Tenengrad **570.575→1807.943（3.17×）**；高频标准差 1.354→2.661（1.97×）；嘴部色度 MAE 1.052→0.864（−17.9%）；活跃帧比例 0.4948 不变；平均运动幅度 +11.4%；
  - runner 耗时中位数 7.93s→8.32s（+4.9%）；独立复核口径 7.66→8.16s（+6.5%）；`enhance=0` 与旧基线逐帧差 **0.0**；
  - 视觉：旧版下半脸“发糊块”消失，嘴周皮肤/胡须/唇缘清晰，张嘴帧保留模型口型运动，未见接缝/重影/色偏（`docs/review/lipsync-upgrade-2026-12-25/` 联系表、前后对照图、97 帧成片）。
- 调优/证据：`docs/review/lipsync-upgrade-2026-12-25/{metrics.json,timings.json,measure.py}`、before/after 联系表与对照图、mp4 成片；ADR-0009；`docs/15`、`docs/10`、`THIRD_PARTY_NOTICES.md` 更新。

### 1.3 GitHub ≥100 高星项目评测与 HyperLips 专项

- **正式入表 169 个不重复仓库**（目标 ≥100，两类各 ≥55）：
  - **PPT 类 86 个**（`docs/research/2026-12-25-ppt-github-projects.md`）：19 组查询 / 29 个结果文件 / 2,614 条记录 → 去重 1,642 候选；curated 91，86 成功取得 meta+README，5 个抓取失败（EOF/TLS，未编造字段）；路线：AI PPT 生成/Agent Skill 31、Markdown 幻灯片 14、HTML 框架 12、PPTX 生成/转换 20、模板/设计系统 9；星标合计 541,479、最高 86,803（hugohe3/ppt-master）、≥1k 47 个、中位数 1,136（下中位数 1,103）；许可 MIT 56 / Apache-2.0 8 / AGPL 6 / GPL 1 / CC0 2 / BSD 1 / ISC 1 / 未识别 11。试跑：**L2=16 个实际运行目录**（其中 15 个在 86 主表内 + webpro/reveal-md 元数据失败但 L2 成功；18 次尝试，PptxGenJS 预览 0 页→归一化重渲染成功、marp-cli 追加 pptx 导出；含 html/marp/slidev/reveal/pptx 生成/读回/截图/转换类）；**L1=71**（meta+README 分类抽取，未本地运行）；**L0=1,551** 搜索候选池（未抓 meta，不计入 86 表）。
  - **口型/数字人类 83 个**（`docs/research/2026-12-25-lipsync-github-projects.md`）：15 组查询（11 成功/4 网络抖动失败，原始记录保留）→ 711 去重候选；精选 83 入表（覆盖 Wav2Lip 系、SadTalker、MuseTalk、LatentSync、LivePortrait、Hallo、EchoMimic、Sonic、V-Express、HunyuanVideo-Avatar、HeyGem/Duix、Linly-Talker、JoyVASA、OmniAvatar、PersonaLive、2D/轻量方案等）；**L2=5**（Rudrabha Wav2Lip 18.47s/4s、instant-high ONNX-HQ 11.28s、mowshon/lipsync 8.39s、Rhubarb 0.45s、HeyGem12/DINet 199.39s（1.55s/帧）；含下载/依赖失败与重试记录）；**L1=46**（clone/README/许可/权重可获取性核对，30 仓有 blobless clone 元数据；其余仅资料核对，未宣称安装/运行）；**L0=32**；L2 低于 8–12 目标原因：其余高星模型均需 CUDA GPU/1–10GB 权重，本机无 GPU/Docker、网络约 0.4MB/s。
- **HyperLips 专项实测（owner 2026-12-28 追问）**：`docs/research/2026-12-28-hyperlips-deepdive.md` + `hyperlips-evidence.json`：浅克隆 HEAD `3276904`（92 文件/115MB）、`py_compile` 50/50 通过；`import HYPERLIPS`/`--help` 因缺 mediapipe 失败；仓库无 LICENSE/COPYING/NOTICE、基于 Wav2Lip（非商用）与 IP_LAP；官方权重仅百度网盘（提取码验证 `errno -12`/需登录，Drive 镜像超时，无 Release，非官方权重不完整/许可不明）；`inference.py` 硬编码 `CUDA_VISIBLE_DEVICES='1'`、`HYPERLIPS.py` 无 CUDA 直接抛错、无 CPU fallback；输入走 `cv2.VideoCapture` 视频；**结论 No-Go**：不能解决 devflow 当前无 GPU/商用/4s 照片+音频问题，不接入；清单等级规范为 **L1**（blockers 写说明）；83 项统计 L2=5/L1=46/L0=32。
- 交付说明（诚实口径）：**不是 100 个项目都做了完整集成运行**；已做到 **169 个高星项目入表并完成分级评测**（其中 21 个真实 L2 试跑/运行；117 个 L1 资料/clone/冒烟；其余 L0 搜索池/未选入表）；所有未跑/失败/许可限制均有真实证据，不把看 README 写成跑通；PPT 调研产物（可编辑 pptx 导出等）只作候选/验证，本轮未接产品主线。

## 2. 验证证据（命令与真实结果）

| 验证项 | 命令/来源 | 实际结果 |
| --- | --- | --- |
| 静态检查 | `node scripts/check.mjs`（合并后 main） | `✓ 94 modules parse`（exit 0） |
| 全量单测+集成（串行） | `node --test --test-concurrency=1 tests/unit/*.test.mjs tests/integration/*.test.mjs` | **338 tests / 337 pass / 0 fail / 1 skipped**（exit 0；1 skip 为环境相关既有项；并行跑时多 integration server 启动争用，串行稳定） |
| PPT 单测/集成 | 实现者 8 个 PPT 测试文件；独立复核 | 实现者 55/55；独立复核 main unit 270 tests/269 pass/0 fail/1 skip；PPT integration `ppt-storyboard.test.mjs` 5/5；`lip-sync-health` 在 `63fa2cc` 修复后 1/1 |
| 口型相关 | `wav2lip-enhance` 4/4、`lip-sync`/cache/runner/avatar/color 等；独立复核 | 独立复核重跑全量 unit 269 pass；独立重跑 4s A/B 逐字节对齐（enhance0 与旧基线一致、enhance1 与 after 一致）；API 抽查 22 仓匹配 |
| 30 秒真实 E2E 渲染 | `E2E=1 node --test tests/e2e/render.test.mjs`（隔离 temp data，合并后 main） | **1/1 pass，115.37s**（播放器可播放 mp4；含真实媒体管线/FFmpeg/插图/合成） |
| 独立复核 Phase 1 | `docs/review/independent-baseline-2026-12-25/REPORT.md`（`35566b5`） | PPT 基线 P0=0/P1 compare 标题与 A/B 同名/P2 验证；2D 数字人 4s 7.2s、相关 0.3547；Wav2Lip ONNX 主仓库权重缺失/legacy 不认卡通脸如实记录 |
| 独立复核 Phase 2 口型 | `REPORT-lipsync-phase2.md`（`f4c287e`） | **通过，P0=0/P1=0**；83 清单审计（83 唯一、0 重复、字段合法、22 仓 API 匹配）；独立重跑指标与 before/after 逐字节一致；P2 见 §4 |
| 独立复核 Phase 2 PPT + hermit 最终态 | `REPORT-ppt-phase2.md`（`e9bfe85`） | **通过，P0=0/P1=0**；86 清单审计（86 唯一、0 重复、字段合法、15 仓 API 匹配；统计核对除中位数口径外全一致，中位数已在本次文档修正为 1,136）；独立在临时 main 副本重渲染 after **11/11 PNG 逐字节一致**（7.65s）；独立重跑 check/unit/PPT 集成通过；hermit 83 清单在 `63fa2cc` 规范化后 0 mismatch；**最终建议：本地技术验收/合入主线 Go；对外商用发布/生产上线 No-Go 暂缓** |
| 独立美工走查 | `docs/reports/acceptance/2026-12-28-ppt-lipsync-visual-design-review.md` | **通过，P0/P1=0**；实看 before/after 联系表与 steps/compare/metrics/quote/matrix、16:9/1:1、口型 4s 前后对照；8 类清单逐项；P2 6 项已知差距 |

## 3. 真实验收判断

- **本地技术/产品验收：Go（带已知差距）**
  - 两类升级共 169 个高星项目入表评测，超过「≥100」目标；两类各 ≥55；关键候选真实试跑/重试，证据可审计、无编造；HyperLips 专项给出 No-Go 实测证据；
  - PPT v3 设计、口型增强均已合并 main，全量 338 测试 0 fail、30s E2E 渲染通过；独立复核两阶段均通过（P0=0/P1=0）；独立美工走查通过（P0/P1=0）；
  - P2 与未验证项已如实记录并可追溯。
- **对外商用发布 / 生产上线：No-Go（暂缓，待条件满足后复评）**：
  1. **未部署 / 无线上验证**：`devflow.codit.top` 仍 530，无法部署与线上真实样例/浏览器复验（外部阻塞在事项 28，需负责人恢复服务器）；
  2. **Wav2Lip 非商用许可红线未解决**：当前口型权重/上游仅研究/非商用；正式对外商用需 Sync Labs 授权/商业 API，或 GPU 替换 MuseTalk/LatentSync 等（本轮仅调研未实测验收）；
  3. **验证覆盖缺口**：60s E2E/线上完整成片（含真实字幕/PiP/片头片尾/耗时阈值）未复测；E2E 30s 已在本地通过；PPT 新模板 metrics/quote/matrix 的 16:9/1:1/720p 与 sketch 风格 after 视觉证据不足（单测矩阵覆盖）；口型 83 项中 L2 仅 5（其余需 GPU/权重，未实测）；PPT 86 项中 L2 16（其余 L1/L0，非全部运行）；
  4. **许可/合规**：Wav2Lip/ONNX 权重不可入 git（仅脚本安装/校验）；AGPL/GPL 项目只参考未复制代码；调研报告和商用差距已更新。

## 4. 已知差距 / P2 清单（不阻塞本地验收）

- **独立复核口型 P2**：部分 L1 证据路径空缺/术语说明（本次已修正 README 快照数 23、补充 L1 证据口径）；口型运动-音频相关只是弱粗代理（独立口径 zero-lag 0.094→0.059、best≈0.40@−6，与实现者数值不同但同为弱代理）；`timings.json` 带 BOM；`wav2lip_core.py` 存在未用参数/build_mouth_mask 忽略 face_mode/pads、脸颊锐化外溢 +21.9%（视觉未见假脸）；研究数据 4.4MB 与 `.gitignore` 例外需护栏。
- **独立复核 PPT P2**：PPT 报告星标中位数已由 1,103 改为 1,136（下中位数 1,103）；部分数据文件带 UTF-8 BOM（原生 JSON.parse 需剥离，审计工具已兼容）；metrics/quote/matrix 仅 9:16 after 图、无 sketch after；steps 长详情单行省略（fixture 约 48 字，README 已披露；建议内容生成限字数或后续允许 2 行）；quote 页署名/辅助句顺序与 5 步第 5 步标题=详情为 fixture 文案现象；`gitbrent/PptxGenJS` attempts 字段 result/status 混用需按 result 统计；无 LibreOffice/Office/Pandoc，未验证原生 pptx 排版/导出。
- **美工走查 P2**：见 `2026-12-28-ppt-lipsync-visual-design-review.md` §4（V-P2-1..6：长详情省略、quote 辅助句、新模板画幅证据、5 步重复、脸颊锐化、3 个前端标签未单独截 UI 图）。
- **其他**：部署后需补线上部署验证/移动端+桌面浏览器检查/60s 成片耗时与真实抽帧；`docs/16-ppt-storyboard-visual-upgrade.md` 仍为 v2 主 spec 文字（v3 规则记于 `docs/review/ppt-upgrade-2026-12-25/README.md` §2.3 与调研报告）；前端 3 个标签为文案级改动，未单独做 UI 截图；GPU 路线（MuseTalk/LatentSync/Sonic 等）未实测；HyperLips 无权重无法 L2/显存/FPS/画质实测（已从清单 L0→L1 blocked，No-Go）。

## 5. 交付物与证据索引

- 研究：`docs/research/2026-12-25-ppt-github-projects.md`、`docs/research/2026-12-25-lipsync-github-projects.md`、`docs/research/2026-12-28-hyperlips-deepdive.md`；原始数据 `docs/research/data/ppt/**`、`docs/research/data/lipsync/**`。
- 实现：`backend/src/ppt-storyboard.ts`、`backend/engines/motion-engine.py`、`backend/engines/wav2lip_core.py`、`backend/engines/wav2lip_onnx_runner.py`、`backend/src/lip-sync.ts`、共享 `ppt-*` 泛化、前端 3 标签；`docs/adr/0009-lipsync-quality-upgrade.md`。
- 视觉证据：`docs/review/ppt-upgrade-2026-12-25/{before,after,runs}/`、`docs/review/lipsync-upgrade-2026-12-25/{baseline,after}/`。
- 独立复核：`docs/review/independent-baseline-2026-12-25/{REPORT.md,REPORT-lipsync-phase2.md,REPORT-ppt-phase2.md,PPT-CHECKLIST.md}` + 证据子目录；工具 `docs/research/independent/**`。
- 走查/验收：`docs/reports/acceptance/2026-12-28-ppt-lipsync-visual-design-review.md`、本报告；`docs/06-task-list.md` 新增 T-61/T-62/T-63。
- **后续动作**：① 服务器恢复后（事项 28）部署 main → 线上 `/api/health`、真实 30s/60s 样例出片与抽帧、桌面+移动浏览器走查、线上 16:9/1:1/sketch after 补图；② 负责人决策 Wav2Lip 商用许可（Sync Labs/商业 API）或 GPU 替代路线；③ P2 打磨项进后续迭代。
