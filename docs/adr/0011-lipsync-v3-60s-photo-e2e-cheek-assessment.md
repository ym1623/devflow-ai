# ADR-0011：口型 v3 — 60s 上传照片 Wav2Lip 真实 E2E 与脸颊 Tenengrad 残留评估（保留 v2 融合参数）

- 日期：2026-12-29
- 状态：本机验证完成（未 push、未部署、未改 main）
- 关联：ADR-0009、ADR-0010；`docs/review/lipsync-upgrade-2026-12-25/README.md` §8；`docs/review/lipsync-upgrade-2026-12-25/v3/**`；`tests/e2e/render-60s-photo.test.mjs`；任务 T-69（item 42）

## 背景

v2（ADR-0010）已完成 4s A/B 与 2D 60s E2E，仍留两项口型验证缺口：

1. **60s 上传照片 Wav2Lip 真实成片未验证**：既有 `tests/e2e/render-60s.test.mjs` 使用默认内置 2D 形象；上传照片路径只有 4s runner A/B、4s TS `renderLipSync` 冒烟和 fake/回退集成测试。
2. **脸颊 Tenengrad 仍 +25.0%**（Laplacian 已收敛到 +1.58%）：需要判断能否在不让嘴部/色度/活跃帧退化的情况下安全降低该指标，或记录取舍。

本任务不改变 Wav2Lip 非商用/研究许可红线，不新增依赖、GPU 或付费服务，不改 2D 动画/降级/缓存契约。

## 决策

1. **算法代码保持不变**：不修改 `backend/engines/wav2lip_core.py`、`wav2lip_onnx_runner.py` 与 `backend/src/lip-sync.ts`，沿用 v2 默认融合参数（`center=(128,192), axes=(44,28), blur=5.0, full_mask_gamma=0.6, detail_strength=0.9, post_sharpen_amount=0.55`）。
2. **新增 opt-in 真实 60s 上传照片 E2E**：`tests/e2e/render-60s-photo.test.mjs`（`E2E=1` 才运行，默认端口 8894、隔离 temp data/缓存；与既有 2D 60s E2E 分开）。测试上传仓库既有真人样本 `docs/research/data/lipsync/samples/face-480x640.jpg`，创建 60s 项目，强制 `render.lipSync=on`，走真实 `POST /api/projects/:id/render` → `pipeline.ts` → `renderLipSync` → `wav2lip_onnx_runner.py` ONNX 路径，并断言：
   - job 日志包含 `口型同步开始：Wav2Lip 照片口型（CPU）` 与 `照片级口型合成完成（Wav2Lip，CPU）`，无缓存命中、无降级/回退警告，耗时分解含正的 `口型同步`；
   - 项目 `media.renderedWith` 含 `Wav2Lip 照片口型` 且不含 `2D 口型动画`；
   - 成片 ≥55s、1080×1920、H.264+AAC、`ffmpeg -v error -i video.mp4 -f null -` 全片解码无错；
   - 抽帧校验人像构图（中央 ROI 暖肤色比例/纹理）与口型区域 0.25s 帧差运动；保存 report/log/contact sheet/poster，成片 <8MB 时一并入库为证据。
   - 模型/Python/ffmpeg 缺失时干净跳过（exit 0，并在配置了报告路径时写 skipped 原因），不影响 CI。
3. **脸颊 Tenengrad 残留保留 v2、不通过调参凑指标**：用相同 4s 预测做参数诊断（`v3/cheek_diag.py` / `v3/cheek-diag.json`），所有能降低脸颊 Tenengrad 的参数改动都会同时损伤嘴部清晰度或脸颊 Laplacian，故不采用（见下）。脸颊 Tenengrad 偏高是“下半脸保留源细节、不做旧路径整块模糊”的预期视觉取舍，而非回归。

## 脸颊 Tenengrad 诊断（同 4s 预测，97 帧，480×640，25fps，相对 `enhance=0` 基线）

- 对齐后脸颊 ROI 覆盖诊断：v2 嘴部椭圆在脸颊 ROI（`(95,300)-(175,365)` → 对齐坐标约 `x=88..111, y=154..173`）的平均掩膜权重 **0.2026**、最大 **0.9134**；嘴部 ROI 平均权重 **0.9715**。
- 因此 +25% 脸颊 Tenengrad 主要来自：① 椭圆羽化上缘少量覆盖脸颊 ROI，而嘴部锐化/细节迁移后该区域梯度能量为基线的 3.13×（Tenengrad 为梯度平方均值，对小比例高锐度像素更敏感）；② 增强路径保留下半脸源图细节、`full_mask_gamma=0.6` 仍允许少量底图高频透过；旧基线把整个下半脸替换成 96×96 模糊预测，所以基线脸颊 Tenengrad 很低。

| 变体 | 嘴部 Lap（相对基线） | 嘴部 Tenengrad | 脸颊 Laplacian | 脸颊 Tenengrad | 色度 MAE | 活跃帧 | 结论 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 基线 `enhance=0` | 1.000× (68.664) | 570.575 | 91.938 | 172.225 | 1.052 | 0.4948 | 旧路径基准 |
| **v2 当前（保留）** | **2.424× (166.442)** | **1785.106 (3.129×)** | **93.388 (+1.58%)** | **215.285 (+25.0%)** | **0.877** | **0.4948** | 保留 |
| `full_mask_gamma=0.50` | 2.421× | 1787.446 | 92.198 (+0.28%) | 212.151 (+23.18%) | 0.890 | 0.4948 | 收益小，脸颊略柔化 |
| `full_mask_gamma=0.45` | 2.407× | 1788.772 | 89.510 (−2.64%) | 210.583 (+22.27%) | 0.866 | 0.4948 | 脸颊低于基线（过度柔化） |
| `full_mask_gamma=0.35` | 2.371× | 1789.160 | 80.030 (−12.95%) | 206.758 (+20.05%) | 0.863 | 0.4948 | 用脸颊过度模糊换 5pp，不采纳 |
| `mask_axes=(44,24)` | 2.398× | 1724.451 (3.022×) | 99.792 (+8.54%) | 207.831 (+20.67%) | 0.891 | 0.4948 | 嘴部 Tenengrad 降、脸颊 Lap 反升，不采纳 |
| `mask_axes=(44,22)` | 2.401× | 1682.220 (2.948×) | 100.597 (+9.42%) | 211.257 (+22.66%) | 0.901 | 0.4948 | 同上且更差，不采纳 |
| `center=(128,194), axes=(44,26)` | 2.441× | 1723.849 (3.021×) | 97.381 (+5.92%) | 207.885 (+20.71%) | 0.893 | 0.4948 | 脸颊 Lap 恶化，不采纳 |
| `detail_strength=0.6` | 1.960× | 1441.649 (2.527×) | 97.817 (+6.39%) | 210.408 (+22.17%) | 0.905 | 0.4948 | 嘴部 Lap 跌破 2× 目标，不采纳 |
| `detail_strength=0` | 1.403× | 971.206 (1.702×) | 90.670 (−1.38%) | 191.615 (+11.26%) | 0.914 | 0.4948 | 嘴部清晰度大幅退化，不采纳 |
| `post_sharpen_amount=0` | 1.856× | 1354.825 (2.374×) | 94.599 (+2.89%) | 206.179 (+19.71%) | 0.993 | 0.4948 | 嘴部 Lap <2× 且色度变差，不采纳 |

结论：不存在“只动现有参数、同时让嘴部 Lap/Tenengrad 与脸颊 Lap 不退化”的调参方案；若未来要显著降低脸颊 Tenengrad，应把高频细节迁移/锐化按空间权重限制在嘴部核心（显式排除脸颊 ROI）并重新做 4s A/B + 联系表目检，不能通过整体降低 detail/sharpen 或模糊脸颊凑数。本轮保留 v2。

## 60s 上传照片真实 E2E 结果（`v3/e2e-60s-photo-report.json`、`v3/e2e-60s-photo.log`）

- 命令：`E2E=1 node --test tests/e2e/render-60s-photo.test.mjs`（本机 CPU、无 GPU；环境 `E2E_LIPSYNC_PYTHON`、`E2E_LIPSYNC_MODEL_DIR`、`FFMPEG_PATH`、`FFPROBE_PATH`、`VOICESTAGE_TOOLS` 指向只读 `.tools` 与本地模型；模型 SHA256 与清单一致：`wav2lip.onnx 5a19fe74…`、`recognition.onnx 6ef0de93…`、`scrfd_2.5g_bnkps.onnx bc24bb34…`）。
- 结果：**1/1 pass**；请求 60s → 6 镜本地 SAPI（`vo_huihui`）整轨 **76.4s** → 成片 **76.4s**（≥55s）。
- 耗时：渲染 job wall **259.89s**（约 4 分 20 秒；pipeline 总耗时 259.4s）；测试进程 duration **333.92s**（report `testTotalMs` 299.19s，其余为抽帧/帧检查等）。耗时分解：`配音 13.1s · 插图 4.7s · 人物动画 0.0s · 口型同步 111.6s · 分镜动画 47.0s · 字幕 0.1s · 合成 82.8s · 总耗时 259.4s`；口型同步共 1907 帧（76.4s × 25fps）。
- 输出规格：1080×1920、H.264 / yuv420p / 25fps、AAC 单声道 24kHz（音轨 76.4s）、**7,845,418B**（<8MB，已作为证据入库 `v3/e2e-60s-photo.mp4`）；ffprobe 705ms；`ffmpeg -v error -i video.mp4 -f null -` 全片解码 2,346ms 无错误。
- 真实路径证据：上传头像 `kind=upload`（`av_up_3f4bedc3`）；job 日志有 `口型同步开始：Wav2Lip 照片口型（CPU）`、1907 帧推理进度、`照片级口型合成完成（Wav2Lip，CPU）`；无缓存命中/回退警告；`media.renderedWith = 本地 TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`；项目产物含 `video.mp4`、`poster.jpg`、`subtitles.srt/.ass`、`voice.m4a`、6 张插图（含 2 张 PPT 分镜）与 6 个动效时间轴 JSON。
- 成片构图/运动：默认开启插图，分镜插图覆盖大部分镜头；29 个等间隔抽样帧中 2 帧（t=39s、54s）为纯人像底帧（中央 ROI 肤色比例 0.9526 / 0.8315，灰度标准差 48.27 / 54.85，梯度 19.34 / 22.92）；t=39→39.25s 口型 ROI 平均绝对差 17.458、中央 ROI 17.488，证明 Wav2Lip 人像底片带口型运动；其余帧为插图/PPT 分镜 + 右上角人像 PiP。目检 `v3/e2e-60s-photo-contact-sheet.jpg` 与 `v3/e2e-60s-photo-poster.jpg`：真实人像底片、PiP、字幕、手绘/PPT 分镜与片尾均正常，无破图/错位。
- 跳过路径：未设 `E2E=1` 或缺少 ffmpeg/模型/Python 时 clean skip（exit 0）；已本机验证缺 ffmpeg 时输出 skipped 报告。

## 后果与限制

- 默认 `enhance=1` 算法/输出与 v2 **逐字节一致**：4s `enhance=0` 147,347B SHA256 `e47aa44d…`（等于旧基线）；`enhance=1` 144,821B SHA256 `a186595d…`；`face_mode/pads` 3 个非默认变体 SHA/大小与 v2 完全一致；4s 指标与 v2 `metrics.json` 数值一致（mouth Lap 2.42×、cheek Lap +1.58%、chroma MAE 0.877 −16.6%、active 0.4948、legacy 逐帧差 0.0）。
- 无 GPU/无 Docker；60s 上传照片 CPU 口型约 111.6s（口型阶段），全流程约 260s，属于本机 CPU 验证；GPU 替换与商用许可决策仍未决（Wav2Lip 权重/上游代码非商用/研究红线原样保留，权重不入 git/镜像/便携包）。
- 60s E2E 为本地 SAPI 离线 TTS（`vo_huihui`）+ 默认插图开启；成片时长 76.4s 由 SAPI 实际语速决定，大于请求 60s；未在线部署。
- 观察（未改代码）：runner 进度行在 Windows 管道下中文出现 GBK/UTF-8 乱码（数字进度仍可读），可在后续通过设置 `PYTHONIOENCODING=utf-8` 统一；不影响合成结果与证据哈希。
- 测试为 opt-in（`E2E=1`），CI 默认仍只跑 check + unit；E2E 每次会把模型临时复制到隔离 temp data 目录供 Python runner 读取（服务端仍按 `SHA256SUMS` 校验权重），运行后清理。
