# 数字人主播口型同步升级评审报告（2026-12-25）

- 范围：`backend/engines/wav2lip_core.py`、`backend/engines/wav2lip_onnx_runner.py`、`backend/src/lip-sync.ts`（缓存版本）、相关单测与文档；不改 PPT 设计文件、不改 `docs/06-task-list.md`、不 push/部署。
- 本机环境：Windows，16 逻辑核，**无 GPU、无 Docker**；Node 24.19；Python 3.12（`.tools/wav2lip/env` 用于本地验证，`.tools/pyenv` 为仓库默认 2D 头像环境）；ffmpeg 9.1；onnxruntime 1.32.0 CPU；librosa 1.0.1；OpenCV 5.1.0。
- **v2 更新（2026-12-28）**：按独立复核 P2 打磨口型增强——收紧嘴/下巴椭圆并让其正确响应 `face_mode`/`pads`、移除死参数、以增强路径 `full_mask_gamma=0.6` 收敛脸颊锐化外溢。真实 4s A/B：嘴部 Laplacian **166.442（基线 2.42×）**、脸颊 Laplacian **93.388（+1.58%，v1 为 +21.9%）**、Tenengrad 3.13×、色度 MAE −16.6%、活跃帧比例不变、耗时基本持平（最终 2 次中位 +5.5%，满足 +<10%，机器波动内），`enhance=0` 仍与旧基线逐字节一致；另新增并真实跑通 **60s E2E**（233.18s 渲染、73.08s 成片、1080×1920、H.264+AAC、全片解码通过）。v1 的历史指标与证据保留在 §1–§6；v2 详见 **§7** 与 `v2/**`、ADR-0010。
- **v3 更新（2026-12-29，T-69）**：算法/产品代码不变；新增并本机真实跑通 **60s 上传照片 Wav2Lip E2E**（`tests/e2e/render-60s-photo.test.mjs`，`E2E=1` opt-in；渲染 259.89s、成片 76.4s、1080×1920、H.264+AAC、全片解码通过、7,845,418B，日志 `renderedWith` 含 `Wav2Lip 照片口型`、无回退/缓存命中）；4s A/B 指标与 v2 数值一致、`enhance=0`/`enhance=1` 及 `face_mode/pads` 变体逐字节一致；脸颊 Tenengrad 残留 +25% 经参数诊断决定保留 v2（不通过削弱嘴部/过度柔化脸颊凑指标）。详见 **§8** 与 `v3/**`、ADR-0011。

## 1. 模型与素材来源（真实、校验、不入 git）

| 项 | 来源 / 校验 | 许可 |
| --- | --- | --- |
| `wav2lip.onnx`（145,175,572B） | SHA256 `5a19fe74e61afc1f95ad639c21f208b27e0075094e2bdbf8fc9726806ee95488`，与 `scripts/install-wav2lip-models.mjs` 官方清单一致；本机 Google Drive 不可达，经 GitHub LFS 镜像 `guzmanvitar/wav2lip-onnx-HQ-custom`（同一 LFS oid）下载 | Wav2Lip 权重/上游代码非商用/研究；`instant-high/wav2lip-onnx-HQ` 无根 LICENSE |
| `recognition.onnx`（96,095,343B） | SHA256 `6ef0de933121d149b1309debf2fda080edadfc81a6671fabef5adfa99c51ae1c`，与官方清单一致（当前推理路径未读取，仅用于权重清单校验） | 同上 |
| `scrfd_2.5g_bnkps.onnx`（3,290,207B） | 仓库 `instant-high/wav2lip-onnx-HQ` commit `35f25fe` 的 `utils/scrfd_2.5g_bnkps.onnx`，SHA256 `bc24bb349491481c3ca793cf89306723162c280cb284c5a5e49df3760bf5c2ce` | 上游仓库无根 LICENSE（随 Wav2Lip ONNX HQ 分发） |
| 固定人脸样本 `docs/research/data/lipsync/samples/face-480x640.jpg` | 仓库既有评审证据 `docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/source_face.jpg`（公开合成/演示真人正脸，480×640，非客户上传） | 仓库内既有素材 |
| 固定音频 `audio-4s.wav` | Edge TTS `zh-CN-XiaoxiaoNeural` 合成，截取 4.00s，16k 单声道 WAV（另保留 `audio-4s.mp3`） | 自合成，无第三方版权 |

- 模型仅存放在本机 `.tools/research-lipsync/models/wav2lip-onnx-hq/`（git 忽略，未提交；另生成 `SHA256SUMS` 供本地 `DEVFLOW_LIP_SYNC_MODEL_DIR` 验证）。
- 部署环境安装方式不变：`node scripts/install-wav2lip-models.mjs --download` 下载到 `data/models/wav2lip-onnx-hq/` 并 `--verify` 校验 SHA256；权重不入 git/镜像/便携包。若 Google Drive 被网络阻断，可用同一 SHA256 的镜像手动落盘后执行 `--verify`。本轮未改安装脚本，也未把镜像地址写死进产品代码。
- 本机之所以需要 `.tools/wav2lip/env`：生产默认依赖 `.tools/pyenv` 本地缺 `onnxruntime/cv2/librosa`（仅 `numpy/Pillow/pypinyin`），且 `data/models/wav2lip-onnx-hq` 在 worktree 中缺失；通过 `DEVFLOW_LIP_SYNC_PYTHON` / `DEVFLOW_LIP_SYNC_MODEL_DIR` 指向本地验证环境，未改生产 provider 判定逻辑。生产 Docker 依赖锁 `deploy/docker/requirements-lipsync.lock.txt` 不变。
- 本轮**未新增任何 Python/Node 运行时依赖**；升级只用现有 `cv2`/`numpy`（生产 runner 已要求）。

## 2. 升级内容（代码）

1. **嘴部聚焦融合**（`wav2lip_core.py`）：旧路径 `sub_mask` 用羽化矩形几乎替换整个下半脸（96×96 预测上采样），导致脸颊、胡须、眼镜、嘴唇整体发糊；新路径在 256×256 对齐坐标只替换羽化嘴/下巴椭圆（中心 `(128,188)`、半轴 `(54,42)`、Gaussian σ=7），其余面部保持原图全分辨率细节。
2. **源脸高频细节迁移 + 锐化**：在 YCrCb 亮度通道，按 `|Y_pred - Y_src|` 做高斯门控，把源脸高频细节迁移到模型未改动区域（闭合/静默时恢复皮肤、胡须、唇缘细节），张嘴等大幅变化区域保留模型运动；随后在 96×96 与对齐 256×256 融合区做轻度 Unsharp（0.32 / 0.55，σ=1.0 / 1.2）。色度继续采用源脸（沿用既有 chroma-transfer 修复，避免紫/绿偏色）。
3. **静默帧时序稳定**：相邻预测帧在嘴部区域的平均绝对差 < 3.0 时，以 0.25 强度向上一帧融合（`temporal_strength=0.25, temporal_gate=3.0`），抑制近静态嘴部抖动；张合动作帧不参与平滑。
4. **性能控制**：源脸细节/色度缓存只算一次；融合/锐化只在嘴部椭圆局部包围盒内做；输出合成复用预计算 inverse 仿射与 2D `full_mask`。
5. **可复现 A/B 开关**：runner 新增 `--enhance 0|1`（默认 1），`--enhance 0` 与旧融合路径**逐帧一致**（见 §3 对比：97 帧平均绝对差 0.0）；JSON 元数据新增 `enhance` 字段；TS 缓存键版本 `CACHE_VERSION` 1 → 2（旧缓存自动失效，参数/模型/runner 哈希机制不变）。
6. **未实现/明确标注**：未新增 GPU provider；GPU 升级路线见调研报告。`--enhance` 默认 1，模型缺失/校验失败/超时/无脸/多脸等降级路径完全沿用原有 `LipSyncError` 与 pipeline 回退静态逻辑（相关单测全绿）。

## 3. 前 vs 后真实对比（同人脸、同 4s 音频、同参数 fps=25/pads=4/face_mode=0/max_side=1280）

样本：`face-480x640.jpg` + `audio-4s.wav`（4.00s 裁剪，97 帧 / 3.88s，480×640，H.264/yuv420p，25fps）。
基线为升级前旧代码 runner 产物（`baseline/onnx-baseline.mp4`，147,347B）；after 为升级后默认产物（`after/onnx-enhanced.mp4`，170,949B）；`enhance=0` 产物（`after/onnx-legacy-repro.mp4`，147,347B）与旧基线逐帧平均绝对差 **0.0**。

### 3.1 客观指标（`metrics.json`，脚本 `measure.py` 可复跑）

| 指标（97 帧均值） | 基线 | 升级后 | 变化 |
| --- | ---: | ---: | ---: |
| 嘴部 ROI Laplacian 方差（清晰度） | 68.664 | **164.281** | **2.39×** |
| 嘴部 ROI Tenengrad（梯度能量） | 570.575 | **1807.943** | **3.17×** |
| 嘴部 ROI 高频标准差 | 1.354 | **2.661** | **1.97×** |
| 下半脸 ROI Laplacian 方差 | 77.010 | **159.013** | **2.06×** |
| 下半脸 ROI Tenengrad | 490.088 | **1475.701** | **3.01×** |
| 整脸 ROI Laplacian 方差 | 1515.117 | 1548.270 | +2.2% |
| 嘴部 chroma MAE（对源脸） | 1.052 | **0.864** | −17.9% |
| 嘴部平均运动幅度（帧差） | 5.686 | 6.334 | +11.4% |
| 嘴部运动 P95 | 12.186 | 14.675 | +20.4% |
| 活跃帧比例（阈值中位数） | 0.4948 | 0.4948 | 不变 |
| 嘴部运动 vs 音频 RMS 相关系数（zero-lag） | 0.1147 | 0.0716 | 粗糙代理，见下 |
| 嘴部运动 vs 音频 RMS 最佳相关 / 滞后 | 0.3354 @ −2 帧 | 0.3246 @ −6 帧 | 基本持平（−0.011） |

- 说明：嘴部运动—音频 RMS 相关只是无监督粗代理（未训练 SyncNet 判别器；同步真值仍以人工抽帧/语音片段为准）。升级未降低活跃帧比例，最佳相关基本持平；最佳滞后从 −2 变 −6 帧可能来自时序平滑与锐化对帧差信号的影响，未观察到肉眼错位。`quiet_frame_motion`（4.47→5.08）受锐化放大帧差影响，不能单独解读为抖动增加；抖动抑制由新增单测（同时序路径 `temporal_strength=0` 对照）验证。
- 色度均值 RGB 保持暖肤顺序（R>G>B）：基线 `(133.4, 92.7, 73.0)` → 升级 `(134.4, 93.5, 74.0)`。

### 3.2 耗时与输出规格（`timings.json`，同机同参数各 2 次）

| 模式 | run | runner 内部耗时 | 端到端 wall | 帧数 / 分辨率 | 文件大小 |
| --- | ---: | ---: | ---: | --- | ---: |
| `--enhance 0`（旧路径） | 1 | 8.083s | 8.95s | 97 / 480×640 / 25fps | 147,347B |
| `--enhance 0`（旧路径） | 2 | 7.771s | 8.50s | 97 / 480×640 / 25fps | 147,347B |
| `--enhance 1`（升级默认） | 1 | 8.353s | 9.07s | 97 / 480×640 / 25fps | 170,949B |
| `--enhance 1`（升级默认） | 2 | 8.282s | 8.98s | 97 / 480×640 / 25fps | 170,949B |

- 中位数 runner 耗时 7.93s → 8.32s（+0.39s，约 +4.9%）；4s 视频仍 <10s 完成（约 0.41× 实时），满足本机 CPU 内测可用性。升级前旧代码首跑记录 9.676s，机器负载波动已如实保留在调研报告。
- 输出规格不变：480×640（不放大原图）、25fps、H.264/yuv420p、无音轨（音轨由 pipeline 合成阶段复用 TTS 轨）；ffprobe 97 帧 / 3.88s。

### 3.3 视觉证据

- `baseline/contact-sheet.jpg`、`after/after-contact-sheet.jpg`：全脸 16 格联系表。
- `baseline/baseline-mouth-contact-sheet.jpg`、`after/after-mouth-contact-sheet.jpg`：嘴部 ROI 放大联系表。
- `after/compare-mouth-before-after.jpg`：5 个时间点（帧 12/30/48/66/84）上=基线、下=升级的嘴部放大对照。
- `after/compare-full-before-after.jpg`：同 5 时间点整脸上=基线、下=升级对照。
- `baseline/frame-030-baseline.png` vs `after/frame-030-enhanced.png`、`frame-066-*`：单帧 PNG 对照。
- `baseline/onnx-baseline.mp4`（147KB）、`after/onnx-enhanced.mp4`（171KB）、`after/onnx-legacy-repro.mp4`（147KB）：小体积真实成片。
- 观察：升级后旧路径“整块下半脸发糊、胡须/唇缘糊成一片”的问题消失，嘴周皮肤/胡须/唇线清晰，张嘴帧仍保留模型口型运动，未见明显接缝/色偏；模型 96×96 的嘴内部细节（牙齿）仍受原模型分辨率限制，属于后续 GFPGAN/更高分辨率模型方向。

## 4. 测试与门禁（实际输出）

- `node scripts/check.mjs`：`✓ 94 modules parse`。
- 单元测试 `node --test "tests/unit/*.test.mjs"`：**270 tests / 269 pass / 0 fail / 1 skipped**（跳过项为既有 POSIX SIGKILL 语义测试）。
- 新增 `tests/unit/wav2lip-enhance.test.mjs`：4/4 通过（细节/锐化/色度/张嘴保留、仅嘴部椭圆替换且 `enhance=False` 与旧融合逐帧相等、静默帧抖动下降且强运动保留、runner `--enhance` CLI）。
- 既有相关单测：`lip-sync.test.mjs`、`lip-sync-cache.test.mjs`、`wav2lip-runner.test.mjs`、`wav2lip-color.test.mjs`、`wav2lip-color-evidence.test.mjs`、`avatar-engine.test.mjs` 全绿（`cacheVersion` 断言更新为 2）。
- 集成测试：`tests/integration/lip-sync-health.test.mjs` 单跑 **1 pass**（并行跑全量时曾因同机同时下载/编译导致 server shell 启动超时的环境抖动，源码未改）。全量 unit+integration 并行运行时另见 `tests/integration/ppt-storyboard.test.mjs` 的 PPT 替换图用例失败，属于并行 PPT worker 的范围，本 worker 未改 PPT 文件；提交前单元全量与 `check.mjs` 已确认通过。
- 未运行：`E2E=1` 30s 完整成片（时间盒 + 本机 CPU 约需数分钟且依赖 `data/` 种子与媒体，服务器宕机不部署）；本轮以真实 4s runner 成片 + 单测/集成验证为准。
- 未 push、未部署（按任务要求；`GIT_AUTO_PUSH_DISABLE=1` 提交）。

## 5. 风险与后续

- **许可**：Wav2Lip 权重/代码非商用/研究红线不变；本轮升级只改自研融合代码，不改变权重许可。正式商用仍需 Sync Labs 授权/商业 API 或 GPU 替换 MuseTalk（MIT 代码，权重条款见其 Commercial FAQ）/LatentSync（Apache-2.0 代码）等，详见 `docs/research/2026-12-25-lipsync-github-projects.md`。
- **依赖**：未新增生产依赖；本地验证环境额外装了 `onnx`/`onnxruntime`/`face_alignment` 等仅用于调研（`.tools/` 不入 git），不影响部署镜像。
- **硬件**：无 GPU 下 ONNX 4s≈8–9s，10–30s 成片预计 1–2 分钟（pipeline 仍受 20 分钟超时与自动回退保护）；GPU 路线（MuseTalk/LatentSync/Sonic 等）未在本机验收，不能宣称已验证。
- **已知边界**：嘴内部牙齿/高光仍受 96×96 原子模型限制；时序平滑强度/阈值是保守默认，长语音/夸张表情可按真实反馈微调；未做多脸/侧脸新逻辑（沿用既有预检拒绝）。

## 6. 证据索引

- `docs/review/lipsync-upgrade-2026-12-25/{metrics.json,timings.json,measure.py}`
- `docs/review/lipsync-upgrade-2026-12-25/baseline/**`、`docs/review/lipsync-upgrade-2026-12-25/after/**`
- `docs/research/data/lipsync/**`（GitHub 原始检索 JSON、83 个仓库数据集、L1 克隆/编译证据、L2 试跑视频/联系表/日志、样本）
- `docs/research/2026-12-25-lipsync-github-projects.md`（≥55 项目评测报告与选型）
- `docs/adr/0009-lipsync-quality-upgrade.md`


## 7. v2 打磨（2026-12-28）：脸颊锐化收敛 + face_mode/pads 契约 + 60s E2E

> 本节为 v2 增量；§1–§6 的 v1 指标/证据原样保留（v1 独立复核 P0=0/P1=0）。ADR：`docs/adr/0010-lipsync-v2-cheek-convergence.md`。

### 7.1 修复项（独立复核 P2-5）

1. **`build_mouth_mask(face_mode, pads)` 真实生效**：新增统一 `_paste_window(face_mode, pads)`（`pads` 夹 [-15,15] 后 `top=65-pad\_y, bottom=241-pad\_y`；`face_mode=0` 列 62..194 / 132px，`face_mode=1` 列 42..214 / 172px），`sub_face_for`、旧 `blend_frame`、`blend_frame_enhanced`、`build_mouth_mask` 共用同一几何。椭圆锚定模板嘴/下巴，v2 默认 `center=(128,192), axes=(44,28), blur=5.0`（v1 为 `(128,188),(54,42),7.0`）；水平半轴随 `face_mode` 裁切宽度按 `mask_ref_crop_width=132` 缩放；掩膜按对应粘贴窗口软边裁剪（窗口外严格为 0），不再对模型未生成像素后锐化。脸颊对齐 ROI 覆盖权重 0.841→**0.181**，嘴部 ROI 1.0→**0.9705**。
2. **脸颊锐化外溢收敛**：诊断发现除椭圆覆盖外，下半脸羽化外圈约 40% 原始底图高频透过也是脸颊 Laplacian 来源；增强路径对 warp 后 `full_mask` 应用 `full_mask_gamma=0.6`（旧 `enhance=False` 路径不变，逐字节对齐旧基线）。
3. **死参数清理**：`blend_frame_enhanced` 移除传入即被覆盖的 `source_sub` 形参；无 `source_cache` 时用 `sub_face_for(aligned_face, face_mode, pads, 96)` 兜底。
4. **新增单测**：`tests/unit/wav2lip-enhance.test.mjs` 增加 `build_mouth_mask honors pads and face_mode and excludes the cheek ROI` 与 `non-default face_mode/pads enhanced blends work and keep legacy parity`（含宽椭圆测试覆盖窗口裁剪分支、死参数移除断言、非默认参数旧/新路径 parity）。

### 7.2 真实 4s A/B（同人同音频/同参数，`v2/metrics.json`、`v2/timings.json`）

输入：`face-480x640.jpg` SHA256 `476129ea…` + `audio-4s.wav` SHA256 `0519e5cc…`；模型同 v1（权重不入 git）。基线 `v2/baseline-enhance0.mp4` 与旧 `baseline/onnx-baseline.mp4` 逐字节一致（147,347B，SHA256 `e47aa44db08d59a971573ac0fce9460ffcd9f206f76895cd69a1e7ae3ea98319`）；v2 `v2/after-enhance1.mp4` 144,821B，SHA256 `a186595d91c6790c8bd6071e9c1a51d49aaa4e72ee1e822d3dc1d1fdaba88124`（两次运行一致）。

| 指标（97 帧均值） | 基线 | v1 (`after/onnx-enhanced.mp4`) | **v2** | v2 相对基线 / 目标 |
| --- | ---: | ---: | ---: | --- |
| 嘴部 ROI Laplacian 方差 | 68.664 | 164.281 | **166.442** | **2.42×**（≥2× ✓） |
| 嘴部 ROI Tenengrad | 570.575 | 1807.943 | **1785.106** | **3.13×**（提升 ✓） |
| 嘴部 ROI 高频标准差 | 1.354 | 2.661 | **2.652** | 1.96× |
| 脸颊 ROI Laplacian 方差 | 91.938 | 112.075 (+21.9%) | **93.388** | **+1.58%**（≤+10% ✓） |
| 脸颊 ROI Tenengrad | 172.225 | 248.018 | 215.285 | +25.0%（残留，见 §7.5） |
| 脸颊 ROI 高频标准差 | 1.358 | 1.558 | 1.454 | +7.1% |
| 全脸 ROI Laplacian 方差 | 1515.117 | 1548.270 | 1535.905 | +1.37% |
| 全脸 ROI Tenengrad | 2562.738 | 2959.237 | 2898.875 | +13.1% |
| 下半脸 ROI Laplacian 方差 | 77.010 | 159.013 | 146.853 | 1.91×（优于基线） |
| 下半脸 ROI Tenengrad | 490.088 | 1475.701 | 1376.830 | 2.81× |
| 嘴部色度 MAE（对源脸） | 1.052 | 0.864 | **0.877** | **−16.6%**（≤基线 ✓） |
| 嘴部平均运动 / P95 | 5.686 / 12.186 | 6.334 / 14.675 | 6.313 / 14.549 | 基本持平 |
| 活跃帧比例 | 0.4948 | 0.4948 | **0.4948** | 不变 ✓ |
| 运动-音频相关（弱代理，非准确率判据） | zero 0.1147；best 0.3354@−2 | zero 0.0716；best 0.3246@−6 | zero 0.0705；best 0.3217@−6 | 粗代理，保持免责声明 |
| `enhance=0` vs 旧基线逐帧差 | — | 0.0 / 0.0 | **0.0 / 0.0** + SHA 一致 | 逐字节一致 ✓ |

- 色度均值 RGB 保持暖肤顺序（R>G>B）：基线 (133.4, 92.7, 73.0) → v1 (134.4, 93.5, 74.0) → v2 (134.5, 93.5, 73.9)。
- **耗时**（同机 2 次/模式）：

| 模式 | wall 1 / 2（中位） | runner elapsed 1 / 2（中位） | 输出大小 / SHA |
| --- | --- | --- | --- |
| `--enhance 0` | 9.062s / 8.768s（**8.915s**） | 8.300s / 8.029s（**8.165s**） | 147,347B `e47aa44d…` |
| `--enhance 1`（v2） | 9.175s / 9.629s（**9.402s**） | 8.378s / 8.819s（**8.599s**） | 144,821B `a186595d…` |

  中位墙钟 **+0.487s（+5.5%）**、runner **+0.434s（+5.3%）**，满足“基本持平（+<10%）”；此前同一代码另一批 2 次测量为 −5.9% / −5.0%，两批在 0 附近波动，v1 为 +4.9%/+6.5%，同一量级。
- **非默认参数真实 runner 冒烟**（`v2/variants.json`，同一输入/权重，均 97 帧）：`face_mode=1,pads=8` 158,266B / wall 9.492s；`face_mode=0,pads=15` 138,924B / 9.311s；`face_mode=1,pads=4` 157,719B / 9.214s。
- **目检**（已查看 `v2/after-full/mouth/cheek-contact-sheet.jpg` 与 `v2/compare-full/mouth/cheek-before-after.jpg`）：v2 嘴周/胡须/唇缘清晰、张嘴帧口型运动保留；全脸与嘴部对比未见接缝、双脸/假脸、过锐光晕或偏色；脸颊 ROI 与基线观感接近；相较 v1 下半脸略柔和但显著清晰于基线（下半脸 Laplacian 仍为基线 1.91×）。

### 7.3 60s 端到端真实渲染（`v2/e2e-60s-report.json`、`v2/e2e-60s.log`、`tests/e2e/render-60s.test.mjs`）

- 新增 `tests/e2e/render-60s.test.mjs`：`E2E=1` 才运行，隔离 temp data、端口 8893（`E2E_60_PORT` 可覆盖），项目 60s、音色 `vo_huihui`（本地 Windows SAPI，不依赖外部网络），断言 mp4 可播放、时长 ≥55s、含视频/音轨、字幕/插图资产、`ffmpeg -f null -` 全片解码无错；不改既有 30s `render.test.mjs`。
- 命令：`E2E=1 node --test tests/e2e/render-60s.test.mjs`
- 结果：**1/1 pass**；测试进程 duration 267.35s（墙钟 267.58s），渲染 job wall **233.18s**（约 3 分 53 秒）；请求 60s → 6 镜 SAPI 整轨 73.08s → 成片 **73.08s**（≥55s）。
- 规格/校验：1080×1920、H.264 / yuv420p / 25fps、AAC 单声道 24kHz（音轨 73.045s）、5,793,585B；ffprobe 890ms；全片解码 1,588ms 无错误。
- 耗时分解日志：`耗时分解：配音 12.5s · 插图 3.9s · 人物动画 0.0s · 数字人 129.6s · 分镜动画 30.3s · 合成 56.7s · 总耗时 233.1s`；产物含 `video.mp4`、`poster.jpg`、`subtitles.srt/.ass`、4 张插图（含 2 张 PPT 分镜）与动效时间轴 JSON。抽帧联系表 `v2/e2e-60s-contact-sheet.jpg`（可见 PiP 2D 主播、手绘/PPT 分镜、字幕与片尾）与封面 `v2/e2e-60s-poster.jpg`。
- **口径说明**：该 60s E2E 使用默认内置 2D 形象，覆盖真实 TTS/插图/分镜动效/2D 人物动画/字幕/合成/解码全链路；上传照片 Wav2Lip 口型路径本轮由真实 4s runner A/B、TS `renderLipSync` 真实冒烟（首次 10.272s 输出 SHA256 与 `after-enhance1.mp4` 一致；二次缓存命中 7ms）、集成回退测试验证，**未在 60s 上传照片场景重跑**（时间盒原因，不伪造）。

### 7.4 测试与门禁（真实输出）

- `node scripts/check.mjs`：`✓ 94 modules parse`（`v2/tests/check.log`）。
- 相关单测（wav2lip-enhance/lip-sync/lip-sync-cache/wav2lip-runner/wav2lip-color/wav2lip-color-evidence/avatar-engine）：**44 tests / 43 pass / 0 fail / 1 skip**（`v2/tests/unit-related.log`；skip 为环境项）。
- 全量单测 `node --test tests/unit/*.test.mjs`：**272 tests / 271 pass / 0 fail / 1 skipped**（20.9s；skip 为既有 `runRunnerProcess escalates SIGTERM to SIGKILL` 的 POSIX 信号语义，`v2/tests/unit-full.log`）。
- 集成（顺序跑）`lip-sync-health` + `lip-sync-status` + `lipsync-fallback`：**8/8 pass**（177.4s；含 health 降级 200、prewarm、缺权重 auto 跳过/on 回退静态、上传照片进 fake 口型+缓存命中/失效、失败模式`no_face/timeout/bad_output`回退，`v2/tests/integration-lipsync.log`）。
- 真实 TS 口型管线冒烟（非 fake，模型来自本地 `.tools`，`v2/ts-pipeline-smoke.json` / `v2/tests/ts-real-smoke.log`）：`lipSyncStatus ready=true`；首次渲染 10,272ms、97 帧/480×640/3.88s、SHA256 `a186595d…` 与 runner v2 输出一致；二次请求 `cached=true`、7ms、输出同哈希。
- 未运行：全量 integration 其他文件、浏览器冒烟、线上部署（本轮范围外）；既有 30s E2E `tests/e2e/render.test.mjs` 未改动、未重跑（main 验收报告记录 1/1 pass、115.37s）；模型权重/环境 `.tools` 仅本机引用，未入 git。

### 7.5 已知边界 / 风险 / 许可

- 脸颊 Tenengrad 仍 +25%（v1 +44%）、全脸 Laplacian +1.37%、下半脸 Laplacian 1.91× 基线：下半脸外圈仍保留源细节而非旧路径整块模糊，这是有意的视觉取舍；未通过模糊脸颊或削弱嘴部锐化来凑指标。若需完全匹配基线脸颊模糊度，只能回退旧 paste-back（会重新引入下半脸发糊），不采用。
- 60s E2E 为内置 2D 形象 + 本地 SAPI 离线 TTS；上传照片 Wav2Lip 60s 完整成片未本轮重跑；无 GPU/Docker 环境；耗时存在机器负载波动；运动-音频相关仍是弱代理，不作为同步准确率判据。
- 许可红线不变：Wav2Lip 权重/上游代码非商用/研究；权重不入 git/镜像/便携包；商用前需授权或 GPU 替代（见 `THIRD_PARTY_NOTICES.md`、ADR-0009、`docs/10-commercial-readiness.md`、`docs/research/2026-12-25-lipsync-github-projects.md`）。
- 未 push、未部署；未改 PPT 文件、`docs/16`、`docs/06-task-list.md`。

### 7.6 v2 证据索引（`docs/review/lipsync-upgrade-2026-12-25/v2/`）

- `baseline-enhance0.mp4`（147,347B，与旧基线/独立复核逐字节一致）、`after-enhance1.mp4`（144,821B，v2 默认增强）
- `metrics.json`（基线/after 全部 ROI 指标 + legacy 逐帧 parity，无 BOM）、`timings.json`（2×2 runner 耗时/规格/SHA，无 BOM）、`variants.json`（face_mode=1/pads=15 真实冒烟）
- `after-full-contact-sheet.jpg`、`after-mouth-contact-sheet.jpg`、`after-cheek-contact-sheet.jpg`
- `compare-full-before-after.jpg`、`compare-mouth-before-after.jpg`、`compare-cheek-before-after.jpg`
- `e2e-60s-report.json`、`e2e-60s.log`、`e2e-60s-contact-sheet.jpg`、`e2e-60s-poster.jpg`
- `ts-pipeline-smoke.json`、`tests/{check,unit-related,unit-full,integration-lipsync,ts-real-smoke}.log`

## 8. v3（2026-12-29，T-69）：60s 上传照片 Wav2Lip 真实 E2E + 4s 指标回归 + 脸颊 Tenengrad 评估

> 本节为 v3 增量；§1–§7 的 v1/v2 指标/证据原样保留。**算法/产品代码未改**（`wav2lip_core.py` / `wav2lip_onnx_runner.py` / `lip-sync.ts` 与 v2 一致）；ADR：`docs/adr/0011-lipsync-v3-60s-photo-e2e-cheek-assessment.md`；证据目录：`docs/review/lipsync-upgrade-2026-12-25/v3/`。

### 8.1 新增 opt-in 60s 上传照片 E2E（`tests/e2e/render-60s-photo.test.mjs`）

- `E2E=1` 才运行；与既有 `tests/e2e/render-60s.test.mjs`（内置 2D 形象）分开：隔离 temp data/cache、默认端口 8894、本地 SAPI 音色 `vo_huihui`（离线）；上传仓库既有真人样本 `docs/research/data/lipsync/samples/face-480x640.jpg`（SHA256 `476129ea…`），创建 60s 项目，`render.lipSync=on` + `digitalHuman.provider=local`，走真实 `POST /api/projects/:id/render` → `pipeline.ts` → `renderLipSync` → `wav2lip_onnx_runner.py` ONNX 路径。
- 断言：job 日志含 `口型同步开始：Wav2Lip 照片口型（CPU）` 与 `照片级口型合成完成（Wav2Lip，CPU）`、无缓存命中/回退警告、耗时分解含 `口型同步`；`media.renderedWith` 含 `Wav2Lip 照片口型` 且非 `2D 口型动画`；成片 ≥55s、1080×1920、H.264+AAC、`ffmpeg -v error -i video.mp4 -f null -` 全片解码无错；抽帧校验人像构图与口型运动。
- 环境缺失（未设 `E2E=1`、缺模型/Python/ffmpeg 或 Python 依赖）时 clean skip（exit 0），配置报告路径时写 skipped 原因；本机已验证缺 ffmpeg 的 skip 路径。
- 运行环境（只读引用，不入 git）：`E2E_LIPSYNC_PYTHON=D:\workspace\git\ai\orca\devflow-ai\.tools\wav2lip\env\Scripts\python.exe`、`E2E_LIPSYNC_MODEL_DIR=C:\Users\admin\orca\workspaces\devflow-ai\hermit\.tools\research-lipsync\models\wav2lip-onnx-hq`、`FFMPEG_PATH`/`FFPROBE_PATH`、`VOICESTAGE_TOOLS`；模型 SHA256 与清单一致（`wav2lip.onnx 5a19fe74…`、`recognition.onnx 6ef0de93…`、`scrfd_2.5g_bnkps.onnx bc24bb34…`）。测试把模型临时复制到隔离 temp data 供 runner 读取，服务端仍按 `SHA256SUMS` 校验，运行后清理。

### 8.2 60s 上传照片真实 E2E 结果（`v3/e2e-60s-photo-report.json`、`v3/e2e-60s-photo.log`、`v3/e2e-60s-photo.mp4`）

- 命令：`E2E=1 node --test tests/e2e/render-60s-photo.test.mjs` → **1/1 pass**（本机 Windows CPU，无 GPU）。
- 耗时：渲染 job wall **259.89s**（约 4 分 20 秒；pipeline 总耗时 259.4s）；测试进程 duration **333.92s**（报告 `testTotalMs` 299.19s，含抽帧/帧检查/联系表）。耗时分解：`配音 13.1s · 插图 4.7s · 人物动画 0.0s · 口型同步 111.6s · 分镜动画 47.0s · 字幕 0.1s · 合成 82.8s · 总耗时 259.4s`；口型同步 1907 帧（76.4s × 25fps）。
- 规格/校验：请求 60s → 6 镜 SAPI 整轨 **76.4s** → 成片 **76.4s**（≥55s）；1080×1920、H.264/yuv420p/25fps、AAC 单声道 24kHz（音轨 76.4s）、**7,845,418B**（<8MB，已入库）、ffprobe 705ms、全片解码 2,346ms 无错误。
- 真实路径证据：头像 `kind=upload`（`av_up_3f4bedc3`）；日志有 Wav2Lip 开始/完成与 1907 帧进度；无缓存命中/回退警告；`renderedWith=本地 TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`；产物含 `video.mp4`、`poster.jpg`、`subtitles.srt/.ass`、`voice.m4a`、6 张插图（含 2 张 PPT 分镜）与 6 个动效时间轴 JSON。
- 成片构图/口型运动：默认插图开启，分镜插图覆盖大部分镜头；29 个等间隔抽样帧中 2 帧（t=39s、54s）为纯人像底帧（中央 ROI 肤色比例 0.9526/0.8315、灰度标准差 48.27/54.85、梯度 19.34/22.92），t=39→39.25s 口型 ROI 平均绝对差 17.458、中央 ROI 17.488；其余为插图/PPT 分镜 + 右上角人像 PiP。目检 `v3/e2e-60s-photo-contact-sheet.jpg`、`v3/e2e-60s-photo-poster.jpg`：人像底片/PiP/字幕/分镜/片尾正常，无破图/错位。
- 对照：既有 2D 60s E2E `v2/e2e-60s-report.json`（233.18s、73.08s、5,793,585B）未改动、未重跑；上传照片 60s 耗时多约 27s（Wav2Lip 口型 111.6s vs 2D 数字人 129.6s，分镜/合成耗时随成片时长与机器负载波动）。

### 8.3 4s A/B 指标与回归（`v3/metrics.json`、`v3/timings.json`、`v3/variants.json`、`v3/ts-pipeline-smoke.json`）

- 同 4s 样本/参数重跑（`face-480x640.jpg` SHA `476129ea…` + `audio-4s.wav` SHA `0519e5cc…`，97 帧/480×640/25fps）；全部指标与 v2 **数值一致**：

| 指标（97 帧均值） | 基线 `enhance=0` | v2 / v3 当前 | 相对基线 |
| --- | ---: | ---: | ---: |
| 嘴部 ROI Laplacian 方差 | 68.664 | **166.442** | **2.42×** ✓ |
| 嘴部 ROI Tenengrad | 570.575 | **1785.106** | **3.13×** ✓ |
| 脸颊 ROI Laplacian 方差 | 91.938 | **93.388** | **+1.58%** ✓（≤+10%） |
| 脸颊 ROI Tenengrad | 172.225 | 215.285 | +25.0%（见 §8.4） |
| 全脸 ROI Laplacian 方差 | 1515.117 | 1535.905 | +1.37% |
| 下半脸 ROI Laplacian 方差 | 77.010 | 146.853 | 1.91× |
| 嘴部色度 MAE（对源脸） | 1.052 | **0.877** | **−16.6%** ✓ |
| 活跃帧比例 | 0.4948 | **0.4948** | 不变 ✓ |
| 嘴部平均运动 / P95 | 5.686 / 12.186 | 6.313 / 14.549 | 基本持平 |
| 运动-音频相关（弱代理） | zero 0.1147；best 0.3354@−2 | zero 0.0705；best 0.3217@−6 | 粗代理，保持免责声明 |

- 逐字节回归：`enhance=0` 147,347B SHA256 `e47aa44db08d59a971573ac0fce9460ffcd9f206f76895cd69a1e7ae3ea98319`（= 旧基线 = v2）；`enhance=1` 144,821B SHA256 `a186595d91c6790c8bd6071e9c1a51d49aaa4e72ee1e822d3dc1d1fdaba88124`（= v2，确定性复跑一致）；legacy 逐帧差 0.0 / 0.0。
- 非默认变体（真实 runner，97 帧，SHA/大小与 v2 完全一致）：`face_mode=1,pads=8` 158,266B `867716f2…`；`face_mode=0,pads=15` 138,924B `9717e6ef…`；`face_mode=1,pads=4` 157,719B `26ae6506…`。
- 耗时（2 次/模式，同机）：`enhance=0` wall 14.653s / 11.831s（中位 13.242s，runner 12.308s），首跑为冷启动；`enhance=1` wall 12.035s / 12.369s（中位 12.202s，runner 11.047s）；中位差 −7.9% / −10.2% 属同机波动（代码未改；v2 为 +5.5%/+5.3%）；4s 仍约 12s 内完成。
- 10s 基准（`v3/bench-10s.json`）：247 帧/9.88s，wall 19.226s、runner 18.224s（约 0.51× 实时）；用于 60s 预估，实际 60s E2E 口型 111.6s。
- TS 真实 `renderLipSync` 冒烟（`v3/ts-pipeline-smoke.json`）：`status.ready=true`；首跑 11,674ms、97 帧/480×640/3.88s、144,821B、SHA256 `a186595d…`（与 runner 一致）、cacheKey `9cb67dd7…`（与 v2 一致）；二次 `cached=true`、10ms、同 SHA。

### 8.4 脸颊 Tenengrad 残留 +25% 评估（`v3/cheek_diag.py`、`v3/cheek-diag.json`）

- 结论：**保留 v2，不改算法**。对齐后脸颊 ROI 覆盖：v2 嘴部椭圆在脸颊 ROI 的平均掩膜权重 0.2026、最大 0.9134（嘴部 ROI 0.9715）；+25% 主要来自 ① 椭圆羽化上缘少量覆盖脸颊 ROI 而该处被锐化/细节迁移放大（Tenengrad 对梯度平方敏感）② 增强路径保留下半脸源细节（旧基线整块替换为 96×96 模糊预测）。
- 参数诊断（同 4s 预测；所有能量化降低脸颊 Tenengrad 的改动都伴随退化）：`full_mask_gamma=0.35` 使脸颊 Tenengrad +20.05% 但脸颊 Laplacian −12.95%（过度柔化）、嘴部 Lap 2.371×；`mask_axes=(44,24)` 脸颊 Lap 反升到 +8.54%、嘴部 Tenengrad 降到 3.022×；`detail_strength=0.6` 嘴部 Lap 1.960×（跌破 2×）；`post_sharpen_amount=0` 嘴部 Lap 1.856× 且色度 MAE 0.993；`detail_strength=0` 嘴部 Lap 1.403×。均不采纳。
- 后续建议：若未来要显著压低脸颊 Tenengrad，把高频细节迁移/锐化按空间权重限制在嘴部核心（显式排除脸颊 ROI），并重跑 4s A/B + 联系表目检；不要整体削弱嘴部清晰度或人为模糊脸颊。

### 8.5 测试与门禁（真实输出，日志在 `v3/tests/`）

- `node scripts/check.mjs`：`✓ 94 modules parse`（`v3/tests/check.log`）。
- 相关单测（wav2lip-enhance/runner/color/color-evidence、lip-sync/lip-sync-cache/avatar-engine）：**44 tests / 42 pass / 0 fail / 2 skipped**（`v3/tests/unit-related.log`；skip 为 avatar-engine 缺 pypinyin 的镜像依赖探测 + 既有 POSIX SIGKILL 用例）。
- 全量单测 `node --test tests/unit/*.test.mjs`：**278 tests / 276 pass / 0 fail / 2 skipped**（25.3s，`v3/tests/unit-full.log`）。
- 集成（顺序跑）`lip-sync-health` + `lip-sync-status` + `lipsync-fallback`：**8/8 pass**（155.1s，`v3/tests/integration-lipsync.log`；含 health 降级 200、prewarm、缺权重跳过/回退、真实 fake 上传照片口型缓存命中/失效、失败模式回退静态）。
- 新 60s 照片 E2E：`E2E=1 node --test tests/e2e/render-60s-photo.test.mjs` **1/1 pass**（`v3/e2e-60s-photo.log`）。
- 未运行：既有 2D 60s E2E / 30s E2E、全量 integration 其他文件、浏览器冒烟、线上部署（本轮范围/T-70 复核范围）。

### 8.6 风险 / 许可 / 已知边界

- **Wav2Lip 非商用/研究许可红线原样保留**：权重/上游代码非商用/研究，权重不入 git/镜像/便携包；商用前需授权或 GPU 替代（见 `THIRD_PARTY_NOTICES.md`、ADR-0009/0010/0011、`docs/10-commercial-readiness.md`）。未引入 GPU/付费依赖/新生产依赖。
- CPU 耗时：60s 上传照片全流程约 4 分 20 秒（口型 111.6s），测试 opt-in；机器负载波动会影响耗时。
- 60s E2E 用本地 SAPI（`vo_huihui`）离线 TTS，成片 76.4s（SAPI 实际语速）而非精确 60.0s；默认插图开启导致纯人像底帧只占抽样帧 2/29；未在线部署。
- 观察（未改代码）：runner 进度行中文在 Windows 管道下出现编码乱码（数字进度可读），后续可设 `PYTHONIOENCODING=utf-8`；不影响合成/指标/哈希。

### 8.7 v3 证据索引（`docs/review/lipsync-upgrade-2026-12-25/v3/`）

- 60s 照片 E2E：`e2e-60s-photo-report.json`、`e2e-60s-photo.log`、`e2e-60s-photo.mp4`（7,845,418B <8MB）、`e2e-60s-photo-contact-sheet.jpg`、`e2e-60s-photo-poster.jpg`
- 4s 回归：`metrics.json`、`timings.json`、`variants.json`、`bench-10s.json`、`ts-pipeline-smoke.json`
- 脸颊评估：`cheek_diag.py`、`cheek-diag.json`
- 测试日志：`tests/{check,unit-related,unit-full,integration-lipsync}.log`
