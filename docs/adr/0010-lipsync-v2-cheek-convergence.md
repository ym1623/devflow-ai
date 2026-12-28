# ADR-0010：口型 v2 打磨 — 脸颊锐化收敛、`face_mode`/`pads` 掩膜契约与 60s 端到端验证

- 日期：2026-12-28
- 状态：已落地本机验证（未部署、未 push）
- 关联：ADR-0009；`docs/review/lipsync-upgrade-2026-12-25/README.md` §7；`docs/review/lipsync-upgrade-2026-12-25/v2/**`；独立复核 P2-5（`docs/review/independent-baseline-2026-12-25/REPORT-lipsync-phase2.md`）

## 背景

独立复核（P0=0/P1=0）遗留两项代码 P2：

1. `build_mouth_mask(face_mode, pads)` 忽略两个参数（固定 256 坐标中心 `(128,188)`），`blend_frame_enhanced` 的 `source_sub` 参数传入后立即被 `source_cache[0]` 覆盖，属于死参数；非默认 `face_mode=1` / `pads` 组合没有增强路径测试。
2. 脸颊 ROI（480×640 源图坐标 `(95,300)-(175,365)`）Laplacian 方差从基线 `91.938` 升到 `112.075`（**+21.9%**），复核判断为锐化/细节迁移略超出嘴部椭圆影响区。

另外上一轮只验证了真实 4s runner A/B，30s E2E 已通过但 60s 完整成片没有真实运行记录。

## 诊断（可复现，非猜测）

- 用同一 4s 样本 + 模型对齐后，脸颊 ROI 映射到 256 对齐坐标约 `x=88..111, y=154..173`；嘴部 ROI 映射到 `x=109..146, y=168..199`。旧嘴部椭圆 `(128,188)` 半轴 `(54,42)` σ=7 覆盖脸颊 ROI 的平均权重高达 **0.841**，覆盖嘴部 ROI 1.0。
- 但即便把嘴部掩膜在脸颊处降为 0，编码后脸颊 Laplacian 仍高于基线：`full_mask` 在下半脸羽化外圈允许约 40% 原始底图高频透过（用于保持源图细节），而基线旧路径把整个下半脸替换成 96×96 模糊预测。即脸颊指标同时受“椭圆替换区”和“下半脸羽化外圈底图泄漏”两部分影响；单纯缩椭圆只能收敛一部分。
- 因此 v2 同时做两件事：收紧/收缩嘴部椭圆（并正确响应 `pads`/`face_mode`），以及在增强路径提高下半脸 `full_mask` 权重（`full_mask_gamma`）以减少底图高频泄漏；不削弱嘴部锐化。

## 决策

1. **统一粘贴窗口**：新增 `_paste_window(face_mode, pads) -> (top, bottom, left, right)`，`pads` 夹到 `[-15,15]` 后 `top=65-pad_y, bottom=241-pad_y`；`face_mode=0` 为 `left=62,right=194`（132px 竖版裁切），`face_mode=1` 为 `left=42,right=214`（172px 方形裁切）。`sub_face_for`、旧 `blend_frame`、`blend_frame_enhanced` 与 `build_mouth_mask` 全部共用同一几何；旧路径输出逐字节不变。
2. **让 `build_mouth_mask(face_mode, pads)` 真实生效**：
   - 椭圆仍锚定 5 点模板的嘴/下巴（对齐空间固定），v2 参数为 `center=(128,192), axes=(44,28), blur=5.0`；脸颊对齐 ROI 平均权重 `0.841 → 0.181`，嘴部 ROI `1.0 → 0.9705`。
   - 水平半轴按 `face_mode` 裁切宽度比例缩放（`mask_ref_crop_width=132`）：`face_mode=0` 半轴 44，`face_mode=1` 约 57，体现更宽的方形裁切视野；并裁剪到对应列窗口（62..194 / 42..214）。
   - 掩膜乘以 `pads`/`face_mode` 对应的粘贴窗口（2px 高斯软边再乘二值窗口，保证窗口外严格为 0），增强路径不会对模型未生成区域的源像素做后锐化。例如 `pads=15` 时窗口底部为 226，`mask[230,128]` 由 `0.0275` 变为 `0.0`。
   - 默认 `(face_mode=0, pads=4)` 的等价调参结果作为生产默认；非默认组合增加单测与真实 runner 冒烟（`v2/variants.json`）。
3. **脸颊外溢收敛**：`ENHANCE_CONFIG["full_mask_gamma"]=0.6`，仅在增强路径对 warp 后的下半脸 `full_mask` 做 `clip(0..1) ** 0.6`，提高对齐源脸权重、降低底图高频透过；旧 `enhance=False` 路径完全不经过此逻辑，保持逐字节一致（SHA256 `e47aa44d…`）。
4. **删除死参数**：`blend_frame_enhanced` 移除传入即被覆盖的 `source_sub` 形参；无 `source_cache` 时由 `sub_face_for(aligned_face, face_mode, pads, 96)` 兜底。
5. **60s 端到端验证**：新增可选 `tests/e2e/render-60s.test.mjs`（`E2E=1` 才运行，独立 temp data、端口 8893、本地 SAPI 音色 `vo_huihui` 不依赖外网），创建 60s 项目并真实渲染，断言 mp4 可播放、时长 ≥55s、含视频+音轨，记录耗时/大小/分辨率/音视频流/解码校验；不改既有 30s `render.test.mjs`。

## 结果（同人同音频 4s，97 帧，480×640，25fps，`v2/metrics.json`、`v2/timings.json`）

| 指标（97 帧均值） | 基线 `enhance=0` | v1 | **v2** | v2 相对基线 |
| --- | ---: | ---: | ---: | ---: |
| 嘴部 Laplacian 方差 | 68.664 | 164.281 | **166.442** | **2.42×**（≥2× 达标） |
| 嘴部 Tenengrad | 570.575 | 1807.943 | **1785.106** | **3.13×** |
| 脸颊 Laplacian 方差 | 91.938 | 112.075 (+21.9%) | **93.388** | **+1.58%**（≤+10% 达标） |
| 脸颊 Tenengrad | 172.225 | 248.018 | 215.285 | +25.0%（仍高于基线，见下） |
| 全脸 Laplacian 方差 | 1515.117 | 1548.270 | 1535.905 | +1.37% |
| 下半脸 Laplacian 方差 | 77.010 | 159.013 | 146.853 | 1.91× |
| 嘴部色度 MAE | 1.052 | 0.864 | 0.877 | −16.6% |
| 活跃帧比例 | 0.4948 | 0.4948 | 0.4948 | 不变 |
| `enhance=0` 逐帧对齐基线 | — | 0.0 / 0.0 | 0.0 / 0.0（SHA 一致） | 通过 |

- **耗时**（2 次/模式，同机 CPU；最终证据 `v2/timings.json`）：`enhance=0` wall 9.062s / 8.768s（中位 8.915s，runner 8.165s）；`enhance=1` wall 9.175s / 9.629s（中位 9.402s，runner 8.599s）。中位墙钟 **+0.487s（+5.5%）**、runner **+0.434s（+5.3%）**，满足“耗时基本持平（+<10%）”；此前同一代码另一批 2 次测量为 −5.9% / −5.0%，两批在 0 附近波动，v1 为 +4.9%/+6.5%，均同一量级。
- **输出**：`enhance=0` 147,347B SHA256 `e47aa44db08d59a971573ac0fce9460ffcd9f206f76895cd69a1e7ae3ea98319`（与旧基线/独立复核产物逐字节一致）；`enhance=1` 144,821B SHA256 `a186595d91c6790c8bd6071e9c1a51d49aaa4e72ee1e822d3dc1d1fdaba88124`，两次运行哈希一致。
- **非默认参数真实 runner 冒烟**（`v2/variants.json`，均 97 帧成功）：`face_mode=1,pads=8` 158,266B / 9.492s；`face_mode=0,pads=15` 138,924B / 9.311s；`face_mode=1,pads=4` 157,719B / 9.214s。
- **目检**（`v2/after-*-contact-sheet.jpg`、`v2/compare-*-before-after.jpg`）：v2 嘴周/胡须/唇缘清晰，张嘴帧保留模型口型运动，未见接缝、双脸/假脸、过锐光晕或色偏；脸颊 ROI 与基线观感接近；相比 v1 下半脸略柔和但明显优于基线（下半脸 Laplacian 仍为基线 1.91×）。
- **权衡（如实记录）**：脸颊 Tenengrad 仍 +25%（v1 +44%），因为下半脸外圈仍保留源细节而非旧路径整块模糊；未通过把脸颊人为模糊或削弱嘴部锐化来达标。若要完全回到基线模糊度只能回退旧 paste-back，会重新引入“下半脸发糊、胡须糊成一片”的视觉退化，故未采用。

## 60s 端到端结果（`v2/e2e-60s-report.json`、`v2/e2e-60s.log`）

- 命令：`E2E=1 node --test tests/e2e/render-60s.test.mjs`（本地 SAPI 音色 `vo_huihui`，隔离 temp data，端口 8893；不依赖外网）。
- 结果：**1/1 pass**，测试进程总 duration 267.35s（实际耗时 267.58s）；渲染 job wall **233.18s**（约 3 分 53 秒）；请求 60s → 6 镜 SAPI 整轨 73.08s，成片 **73.08s**（≥55s）。
- 输出规格：1080×1920、H.264 / yuv420p / 25fps、AAC 单声道 24kHz、音轨 73.045s、大小 5,793,585B；ffprobe 890ms；`ffmpeg -f null -` 全片解码校验 1,588ms 无错误。
- 耗时分解：`配音 12.5s · 插图 3.9s · 人物动画 0.0s · 数字人 129.6s · 分镜动画 30.3s · 合成 56.7s · 总耗时 233.1s`；产物含 `video.mp4`、`poster.jpg`、`subtitles.srt/.ass`、4 张插图（含 2 张 PPT 分镜）及动效时间轴文件；抽帧联系表与封面见 `v2/e2e-60s-contact-sheet.jpg`、`v2/e2e-60s-poster.jpg`。
- 边界：该 60s E2E 使用默认内置 2D 形象，覆盖真实 TTS/插图/PPT/分镜动效/字幕/合成/解码全链路；**上传照片 Wav2Lip 口型路径**本轮通过真实 4s runner A/B、真实 TS `renderLipSync` 缓存冒烟（首次 10.272s 输出与 `after-enhance1.mp4` 同 SHA256；二次命中缓存 7ms）、以及 `lipsync-fallback` 集成（模型缺失/失败回退静态）验证，未在 60s 上传照片场景重跑（CPU 耗时数分钟，时间盒内不宣称已验）。

## 备选方案与否决

- **移除 `face_mode`/`pads` 参数、仅标注默认参数验证**：会让 CLI/TS 仍暴露的参数与增强掩膜脱节；改为统一窗口几何 + 显式测试，默认行为不变。
- **只缩椭圆不动 `full_mask`**：实测脸颊 Laplacian 仍停留在 ~109（+18%），无法收敛到 ≤+10%，根因是下半脸羽化外圈底图高频泄漏。
- **外圈回退旧 96×96 模糊 paste**：可匹配基线脸颊数值，但会重新引入整块下半脸/胡须发糊，视觉与全脸细节退化。
- **降低 Unsharp/细节迁移强度**：会削弱嘴部清晰度，违反“不得通过削弱嘴部清晰度达标”。
- **仅 UI/人工调参不写测试**：非默认 `face_mode`/`pads` 仍无回归保护，故补单测 + 真实 runner 冒烟。

## 后果与限制

- 默认 `enhance=1` 输出相对 v1 变化（椭圆/全脸 mask 权重），已重新跑真实 A/B 指标、联系表目检、单测/集成/全量单测与 60s E2E；旧路径 `enhance=0` 保持不变。
- 无 GPU、无 Docker 环境下验证；未跑 GPU 替代模型；Wav2Lip 非商用/研究许可红线不变（见 ADR-0009、`THIRD_PARTY_NOTICES.md`）。
- 60s 上传照片 Wav2Lip 完整成片未在本轮实测；`60s E2E` 使用内置 2D 形象 + 本地 SAPI 声音，非线上环境/非 Docker 容器。
- 时间数据为单机单次会话 2 次采样，存在机器负载波动；相关性代理仍为弱代理，不作为同步准确率判据。
- 未 push、未部署；未改 PPT 文件、`docs/16`、`docs/06-task-list.md`。
