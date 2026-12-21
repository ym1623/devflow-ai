# ADR-0007 口型同步 provider 选型：Wav2Lip ONNX CPU（草案）

- **状态**：草案 / Proposed（待协调者/评审汇总；尚未实施）
- **日期**：2026-12-21
- **关联**：PRD `docs/15-dynamic-avatar-animated-storyboard.md` §2.4、§3 F1/F5、§4 AC1/AC2/AC3/AC11/AC14；实验报告 `docs/reports/experiments/2026-12-21-wav2lip-onnx-feasibility.md`；任务 T-45/T-46（仅实验验证，未改业务代码）

## 背景

PRD 要求上传真人照片 + 配音生成口型同步的动态角色，运行环境为 8 核 CPU / 16GB 内存 / 无 GPU 的 Linux 容器（Python 3.11.2、FFmpeg 5.1.9、Pillow 可用，numpy/cv2/onnxruntime 初始缺失）。PRD §2.4 已初定接入 `instant-high/wav2lip-onnx-HQ`（备选 `Rudrabha/Wav2Lip` 原版 CPU），实现为可插拔 provider（`wav2lip-onnx` / `none`，预留后续 `musetalk-gpu`/商用 API），并明确 Wav2Lip 非商用许可风险。本 ADR 依据 T-45 第一阶段真实实验数据，给出 provider 选型与落地约束草案。

## 实验结论摘要（真实实测，2026-12-21）

- **可行**：8 核 CPU 临时容器（`devflow-ai-app` 同镜像 + Python 3.11.2 + ONNX Runtime 1.19.2 CPU）跑通正脸照片 + 8s 中文语音 → 197 帧 / 25fps / 1152×1536 / 7.99s MP4。
- **耗时**：8s 语音热缓存全流程 84.8s（推理循环 72.7s，0.369s/帧，2.71 it/s，阶段：模型/依赖加载 4.6s、mel 2.7s、Wav2Lip 模型加载 1.5s、封装 0.5s）；首次冷启动 156.2s（额外 ~70s 为 librosa/numba 首次 JIT 编译）；2.88s 短段 8 核 53.7s / 4 核 45.5s（与线上 `--cpus 4.0` 对齐，4 核未变慢）。
- **外推**：30s 成片口型阶段约 **4.8–7.2 分钟（热）/ 5.9–8.4 分钟（含冷启动）**；60s 约 **9.4–14.2 分钟（热）/ 10.6–15.4 分钟（含冷启动）**；极端保守按冷启动整体线性放大为 30s≈9.9 分钟、60s≈19.8 分钟。满足 AC1「30s ≤10 分钟」与「>20 分钟自动回退」阈值，但余量受抖动/冷启动影响。
- **有效性**：帧差 196/197 帧活跃，变化集中在口/颌区域（外接框占画面 11.33%，覆盖嘴部关键点），ROI 帧差与音频 RMS 最佳相关 r=0.49（滞后 80ms）；同输入两次输出字节一致。
- **异常路径**：无脸图 → 上游 `AssertionError: No face detected`（退出 1）；缺失权重 → `ONNXRuntimeError: NoSuchFile`（退出 1，且准备 12.5s 后才失败）；旋转 60°/85° 与半脸遮挡 → 检测器仍检出（score 0.64–0.66）且上游正常退出产出视频，但旋转输出帧差覆盖 75–99% 画面（失配/伪影），半脸输出未拒绝；当前运行容器缺 numpy/onnxruntime（`ModuleNotFoundError`）。
- **资源**：权重 630M 放 `/root/data/devflow-ai/data/models/wav2lip-onnx-hq/`（`data/` 不入 git）；依赖 37 包 / 773MB（llvmlite、scipy、sklearn、numba 等）；磁盘清理后可用 21G（清理前 4.7G；Docker build cache 19.13GB + 无用镜像 1.213GB）。
- **许可**：`instant-high/wav2lip-onnx-HQ` 仓库无根 LICENSE；Wav2Lip 原版 README 明确仅限个人/研究/学术、禁止商业用途，商用需 Sync Labs 授权或商业 API。PRD §2.4 的非商用已知差距成立。

## 决策建议

1. **采用 `wav2lip-onnx` 作为本轮口型同步 provider**，以 `instant-high/wav2lip-onnx-HQ`（commit `35f25fe`）的 `wav2lip.onnx` + `recognition.onnx` + `scrfd_2.5g_bnkps.onnx` 为默认推理权重，提供 `none` 回退；保留 `musetalk-gpu` / 商用 API 的 provider 扩展点。
2. **定位限定**：本轮只用于技术闭环、内测/演示；**不得进入对外商用发布包**。正式商用前必须二选一：取得 Sync Labs 授权/接入其商业 API，或升级 GPU（≥8GB VRAM、≥10GB 磁盘）改用 MuseTalk（MIT）/LatentSync（Apache-2.0）。在 `THIRD_PARTY_NOTICES.md`、`docs/10-commercial-readiness.md`、`docs/13-stream-submission` 登记已知许可差距。
3. **自研薄 runner 封装上游脚本**（T-45），不要直接暴露上游交互式 CLI：
   - CPU provider（`CPUExecutionProvider`，去掉上游硬编码 CUDA）；
   - 无头自动人脸/裁剪 ROI（替换 `cv2.selectROI` 交互；`temp/` 目录创建；Linux `ffmpeg` 调用）；
   - 默认参数：`--fps 25`、`--pads 4`、`--face_mode 0`、`--checkpoint_path wav2lip.onnx`；关闭 `--enhancer`/`--frame_enhancer`/`--face_mask`/`--face_occluder`/`--denoise`；保留 `wav2lip_gan.onnx`、`blendmasker.onnx`、`clear_reality_x4.onnx` 作可选但默认不加载；
   - 输出尺寸建议按显示用途裁剪（PiP 480×640 量级、全屏 720p–1080p 量级），避免对 1152×1536 全幅反复 warp/blend；输入头像先校验正脸、大小与格式。
4. **预检与回退（AC2/AC11）**：
   - 启动前校验依赖可导入与权重存在 + sha256（`data/models/wav2lip-onnx-hq/SHA256SUMS`）；
   - 人脸预检：恰好 1 张脸、score ≥0.5、双眼连线倾角 ≤15°、关键点距离比正常；无脸/侧脸/旋转/遮挡按拒绝或告警处理，避免上游产出失配视频；
   - 子进程硬超时 20 分钟；非零退出/无输出/时长异常/校验失败 → 写 job 日志 warn + 自动回退静态形象，不阻塞出片，`/api/health` 主状态不 503；
   - 以「照片 sha256 + 音频 sha256 + 模型/参数版本」为 key 缓存口型阶段产物（AC3）。
5. **依赖与部署**：
   - Python 3.11 + 锁定版本：`onnxruntime==1.19.2`（MIT，CPU）、`numpy==1.26.4`（BSD-3-Clause）、`opencv-python-headless==4.10.0.84`（Apache-2.0）、`librosa==0.10.2.post1`（ISC）、`tqdm==4.66.5`（MPL-2.0/MIT）；镜像已有 Pillow 9.4.0；`imutils` 未被路径使用且 metadata 许可 UNKNOWN，建议不装或先核实；
   - 构建期通过 `python3-venv` 或 `pip --target` 安装离线可用（当前镜像缺 `python3.11-venv`）；权重挂载卷 `data/models/` 预置并校验，不入 git，不在线下载；
   - 评估用 numpy/scipy 自实现 mel 频谱替代 librosa+numba+llvmlite+sklearn（可减 ~400MB+ 依赖并消除首次 ~70s JIT 冷启动），并预热/持久化缓存；注意 `soxr` 为 LGPL-2.1-or-later、`imutils` 许可待核实，登记第三方清单。
6. **性能预算与运维**：单队列执行口型阶段（避免并发抢 CPU）；默认 25fps；在 T-46/T-50 用完整 30s/60s E2E 验证 AC15（30s ≤12 分钟、60s ≤25 分钟）并记录耗时分解；若实测超预算，优先降输出尺寸/帧率、复用缓存、禁用增强模型或回退静态。

## 备选方案与未采纳理由

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| `Rudrabha/Wav2Lip` 原版 CPU（PyTorch） | 备选（未实测） | 同一 Wav2Lip 非商用许可限制；依赖旧版 Python/PyTorch 更重、CPU 更慢；仅在 ONNX 路线不可用时兜底 |
| `TMElyralab/MuseTalk`（MIT 代码） | 后续商用升级选项 | 需要 GPU（≥8GB VRAM）与数 GB 权重/磁盘，当前无 GPU；质量/许可更好 |
| `bytedance/LatentSync`（Apache-2.0）、`antgroup/ditto-talkinghead`、`Duix-Avatar` 等 | 不采纳 | 需高端 GPU/A100/大磁盘，服务器不满足（见 PRD §2.2 调研） |
| `Ampixa/talkinghead`、`FeatherTalk`/`Ultralight-Digital-Human` | 不采纳 | CPU 极慢（8.6s 需 23 分钟）或需每人 3–5 分钟视频训练，不支持任意上传照片即时生成 |
| 付费云口型 API | 本轮不采购 | PRD Q3 本轮不接付费云 API、不采购 GPU；保留作未来商用路径 |

## 后果

**正面**：在现有 8 核无 GPU 服务器上以纯 CPU/离线方式跑通任意正脸照片 + 中文音频口型同步；30s/60s 预算内，缓存与降分辨率后可进一步缩短；接口可插拔，后续可平滑切 GPU/商用 API；不破坏现有 Node 零依赖/单文件打包边界（引擎隔离在 Python 依赖层）。

**负面/风险**：Wav2Lip 非商用许可与上游无根 LICENSE，不能直接商用发布；依赖 773MB + 权重 630MB，镜像/磁盘体积增加；首次冷启动 ~70s，运行波动 ±50%；输出 96×96 口型上采样清晰度有限；上游代码有 Windows/GUI 假设与异常不友好（无脸/缺权重直接异常，旋转/半脸不拒绝），必须自研 runner + 校验；音频与视频尾帧存在 ~0.11s 对齐差异需处理。

## 待确认事项

- 协调者汇总本 ADR 草案后决定是否正式采纳（建议正式状态待 T-45 依赖接入与 T-46 首版实现评审后更新）。
- 正式商用发布前的许可路径选择（Sync Labs 授权/API vs GPU+MuseTalk/LatentSync）由产品/负责人决策。
- 是否投入优化去掉 librosa/numba（节省 ~400MB 与冷启动 ~70s）在 T-45/T-46 阶段排期确认。
- 主观画质（全幅 96×96 上采样效果、中文口型自然度）需按 AC1 人工抽检样本确认；必要时对比 `wav2lip_gan.onnx` 或提高裁剪/分辨率策略。
