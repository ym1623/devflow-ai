# HyperLips 专项实测与选型结论（2026-12-28）

- **问题（Owner 追问）**：`semchan/HyperLips` 能否解决 devflow-ai 当前无 GPU / 商用许可 / 4 秒人脸+音频样本的口型同步问题？
- **一句话结论**：**No-Go（当前路线不可用）**。本机完成了 L1（克隆、文件树、50/50 脚本语法编译、入口导入/`--help` 尝试），但**官方权重不可达、代码硬编码 CUDA（无 CPU 路径）、仓库无 LICENSE 且基于非商用 Wav2Lip**；L2 无法进行。仅可作为“未来有 GPU 且作者补充权重镜像/许可后”的高分辨率研究候选，优先级低于 MuseTalk/LatentSync。
- **时间盒**：2026-12-28，约 20 分钟（只读调研；未改产品代码；克隆/探测均在 `%TEMP%\hyperlips-eval` 或本地临时目录，未提交权重/大文件）。

## 1. 仓库与许可核查

| 项 | 实测结果 |
| --- | --- |
| 仓库 | `https://github.com/semchan/HyperLips`（`main`），HEAD `3276904865bb467abb05d6f29013e9378625a97a`（`2024-03-09 Update README.md`） |
| Stars / 元数据 | 214★（2026-12-25/28 API 快照一致）；214 stars / 24 forks；GitHub license 字段为空（`license=null` / 清单中 `NOASSERTION`） |
| LICENSE 文件 | **无**：`git ls-files` 中没有任何 `LICENSE`/`COPYING`/`NOTICE`；`checkpoints/readme.txt` 仅 “Put checkpoint here.”；README 无许可/授权/商用声明 |
| 上游牵连 | README `Acknowledgement` 明确 “built upon ... Wav2Lip and IP_LAP”。Wav2Lip 上游权重/代码为**非商用/研究**许可；IP_LAP（Weizhi-Zhong/IP_LAP）为 Apache-2.0（本清单快照）。按默认著作权规则，无 LICENSE 即未授予复制/分发/商用权利；叠加 Wav2Lip 派生代码的风险，**不可直接商用**，需作者明确授权并做代码/权重/依赖法务审计 |
| 依赖目录许可 | 仓库内 `face_detection/`、`face_parsing/`、`gfpgan/` 等目录也未随附许可证文件（`git ls-files` 无 LICENSE/COPYING/NOTICE），进一步增加再分发不确定性 |

## 2. 权重获取尝试（真实请求与错误）

官方 README 只给出一个百度网盘链接：`https://pan.baidu.com/s/1wy986BiROq5bkXweHxSvVA?pwd=6666`，要求放到 `checkpoints/`：至少 `hyperlipsbase_lrs2.pth`（Base 阶段），可选 `--checkpoint_path_HR`（HR 阶段，如 `hyperlipshr_mead_128.pth`）、`face_segmentation.pth`（face-parsing）、可选 `GFPGANv1.3.pth`。

| 渠道 | 实测 | 结论 |
| --- | --- | --- |
| 百度网盘分享页 | `GET https://pan.baidu.com/s/1wy986BiROq5bkXweHxSvVA?pwd=6666` → HTTP 200，标题 **百度网盘 请输入提取码**（即使带 pwd 仍要求页面 JS/Cookie 验证；页面含 `shareid=38226658629`） | 无浏览器/客户端无法直接取得文件列表 |
| 百度网盘 verify API | 带 pwd=6666 调用 `POST https://pan.baidu.com/share/verify` → HTTP 200，响应 `{"errno":-12,"err_msg":"","request_id":"315946152267335415"}`（-12 需验证码/登录/风控） | 未能换取下载凭据；Baidu 大文件还需登录/客户端/会员，不可作为离线部署来源 |
| issue #8 评论里的 Google Drive 镜像 | `https://drive.google.com/drive/folders/1ftBtZPoY1tgUIhiVBweO2mM3FAEwroj5` → `操作超时`（本机 Google Drive 不可达） | 不可用；非官方 README 渠道 |
| issue #4/#20 | 多个用户反馈无法从百度下载、请求 Google Drive/OneDrive 镜像；维护者未在 README 增补官方镜像（issue #20 仍 open） | 官方权重实际获取门槛高，不能作为产品依赖 |
| 仓库 Releases | `gh api repos/semchan/HyperLips/releases` 无资产（当前无 release 包） | 无 GitHub Release 权重 |
| GitHub forks | 最大 fork 体积均与原仓库一致（`size=50998KB`，无权重入库） | 无可复用权重 |
| 非官方 HR 权重镜像 | `Shariqaftab20/HyperLips_Checkpoints`（0★，无 license）含 6 个 `hyperlipshr_{lrs2,mead}_{128,256,512}.pth`，大小 1.6–3.4MB；抽查 `hyperlipshr_lrs2_128.pth` 头为 PyTorch zip（`PK\x03\x04...archive/data.pkl`），但**缺 Base 权重、缺少 face_segmentation / GFPGAN**，且非官方上传、无校验/许可 | 仅能证明 HR 小模型可能可被镜像；不能单独推理，也不能作为官方权重证据 |
| HuggingFace 镜像 | `Frontman302/Hyperlips`（2025-12-08 创建，0 downloads）仅有 `hyper_lips_v1_PNY-11.safetensors`（228,470,164B），无 README/model card、无 LICENSE、格式与官方 `*.pth` 不一致 | 非官方、来源/键名/许可未核实，**未下载、未采信** |
| 本地 `checkpoints/` | 仅 `readme.txt`（22B）；克隆后无任何 `.pth` | 无权重可用 |

> 结论：**官方 Base/HR/segmentation 权重在本机网络与可公开验证渠道均不可得**；非官方镜像不完整/无许可；因此 L2 真实推理无法开展，也不会用未验证的第三方 228MB safetensors 冒充官方权重。

## 3. 依赖、硬件与代码路径（CPU 可行性）

- **README 要求**：Python 3.8.16、`torch 1.10.1+cu113`、`torchvision 0.11.2+cu113`、ffmpeg；`requirements.txt` 固定 `librosa==0.9.2`、`numpy==1.21.5`、`opencv( -contrib)-python==4.7.0.72`、`mediapipe==0.10.1`、`facexlib==0.2.5`、`basicsr==1.4.2`、`lpips==0.1.4`、`numba==0.56.4`、`tqdm==4.65.0`；`environment.yml` 为 conda Python 3.8.16 全套旧依赖。
- **本机环境**：Windows，无 GPU，Python 3.12.14，torch 2.15.0+cpu，onnxruntime 1.32 CPU，numpy 2.5.4，opencv 5.1.0，无 mediapipe/basicsr/facexlib。
- **硬编码 CUDA（无 CPU 降级）**：
  - `inference.py:4` 写死 `os.environ["CUDA_VISIBLE_DEVICES"] = '1'`（单卡机器需改代码）；
  - `HYPERLIPS.py:145-150`：`if not torch.cuda.is_available() or (gpu_id > (torch.cuda.device_count() - 1)): raise ValueError('Existing gpu configuration problem...')`，随后 `self.device = torch.device(f'cuda:{gpu_id}')`；
  - `HYPERLIPS.py:171` face detection 写死 `device='cuda:{}'.format(self.gpu_id)`；推理逐帧 `.to(self.device)`；结尾 `torch.cuda.empty_cache()`；
  - 代码没有 `CPUExecutionProvider`/CPU fallback 分支；要走 CPU 必须修改多处源码并承担未验证的算子/显存外行为。
- **输入/输出与两阶段结构**：
  - `inference.py` 输入 `--face`（默认 `test/video5/video5.mp4`，代码用 `cv2.VideoCapture` 读取视频帧）与 `--audio`（默认 `.wav`；非 wav 用 ffmpeg 转 16k 单声道）；README 虽写 video/image，但 `_HyperlipsInference` 实际走 `VideoCapture`，**不是 devflow 的“上传照片+音频”单图接口**，需先把照片转视频或改代码。
  - Base 阶段：画面缩放到 `--img_size`（128/256/512，默认 128），`hyper_batch_size` 默认 128；输出先写临时 `result.avi`（DIVX），再与音频 ffmpeg 合并；结果视频尺寸沿用输入视频帧尺寸，人脸区域内部为 128/256/512。
  - HR 阶段：通过 `--checkpoint_path_HR` 可选启用，`img_size` 可为 128/256/512（`HYPERLIPS.py:134-142` 只接受这三个值，`rescaling` 分别 1/2/4）；`HYPERLIPS.py` 还加载 face-parsing 分割网络与可选 GFPGANv1.3 人脸增强（`--no_faceenhance` 可关）；即同时加载 Base + HR（可选）+ face-parsing + GFPGAN（可选）多个网络。
  - 依赖体量与旧栈：按 requirements 需 mediapipe/facexlib/basicsr/旧版 numpy/opencv；本机 Python 3.12 无法直接装 requirements 的旧 pin（且本机 50/50 个 `.py` 仅通过语法编译，`import HYPERLIPS` / `inference.py --help` 在 `ModuleNotFoundError: No module named 'mediapipe'` 即止，未继续安装整套旧栈，因为权重与 CPU 两个硬阻塞已确定）。
- **显存/耗时估计**：README 未给出任何显存或 FPS 数据；issue #6 专门询问 “Latency + GPU Requirement”，无回复；本次无权重无法实测。可确认的只有：两阶段+分割+GFPGAN 的 GPU 推理路径、`hyper_batch_size=128` 的较大批，**不是 CPU 路径**；具体 VRAM/耗时需在 GPU 机器上用官方权重实测，当前不能给出可信数字（不编造）。

## 4. L1 / L2 实测记录（真实命令与输出）

- 克隆（`%TEMP%\hyperlips-eval`，防 DSH 保护，未提交）：`git clone --depth 1 https://github.com/semchan/HyperLips.git %TEMP%\hyperlips-eval` → 成功，耗时 105.93s，92 个文件，115.01MB；`git rev-parse HEAD` → `3276904865bb467abb05d6f29013e9378625a97a`。
- 语法编译：`.tools/wav2lip/env/Scripts/python.exe -m py_compile <每个 .py>` → **ok=50 / fail=0**。
- 入口导入/CLI：`python inference.py --help` 与 `python -c "import HYPERLIPS"` → 均失败于 `models/model_hyperlips.py:12: import mediapipe as mp → ModuleNotFoundError: No module named 'mediapipe'`（未安装旧版 requirements；非代码语法错误）。
- 权重：见 §2（百度 errno -12、Drive 超时、无非官方完整镜像、Releases 无资产）→ **L2 无法进行**。
- 结论等级：**L1（blocked：权重不可得 + 仅 CUDA/无 CPU + 无 LICENSE）**；不是 L2，也不把它写成“已跑通”。

## 5. 对 devflow-ai 的明确结论

**No-Go（当前不接入）**，原因按优先级：

1. **权重不可获得且不可复现**：官方仅百度网盘（需提取码验证/登录/客户端；本机 verify errno -12），issue 中的 Google Drive 镜像超时；无非官方完整 Base+segmentation 权重；无法进入部署/校验流程，更不能把不可信 third-party safetensors 带进产品。
2. **无 GPU 不可运行**：代码硬编码 CUDA（且 `CUDA_VISIBLE_DEVICES='1'`），无 CPU fallback；与 devflow 当前“无 GPU、CPU 合成、任意上传照片 4s 出片”的核心约束冲突。改 CPU 需要 fork 多处源码并重测，成本高且未验证。
3. **许可无法支撑商用**：仓库无 LICENSE、无授权声明；基于 Wav2Lip（非商用/研究）；即便未来拿到权重，也不能解决 devflow 的商用许可缺口，反而增加法务不确定性。
4. **输入/集成不匹配**：`inference.py` 走视频输入 `VideoCapture`，devflow 是“单张照片+整轨音频”；需要额外把照片合成视频/改推理入口，接入成本高于现有 Wav2Lip ONNX 路径。
5. **效果/速度/显存均无本机证据**：两阶段 Base+HR 理论上是更高分辨率方向（128/256/512），但没有官方 benchmark/本机实测；不能宣称优于当前已升级的 Wav2Lip CPU 路径（4s≈8.3s，2.39× 清晰度提升）；与 MuseTalk（MIT 代码、实时）、LatentSync（Apache-2.0）相比也无生态/许可优势。

**若未来只作为 GPU 高分辨率研究选项**：先确认作者给出官方权重镜像 + LICENSE/商用授权（含 IP_LAP/Wav2Lip 牵连说明），再在 ≥12–16GB VRAM GPU 上实测 Base/HR 128/256/512 的质量、FPS、显存与输入适配；在此之前不进入 devflow 路线图，不替换现有 provider，也不作为商用替代方案。

## 6. 证据与未验证项

- 本地克隆/探测目录：`%TEMP%\hyperlips-eval`（未提交；证据 JSON：`docs/research/data/lipsync/hyperlips-evidence.json`）。
- 已核对：GitHub metadata、无 LICENSE、README 无授权声明、`git ls-files` 无 LICENSE/COPYING/NOTICE、`python -m py_compile` 50/50、`import HYPERLIPS`/`--help` 的 mediapipe 缺失错误、CUDA 硬编码行号、requirements/environment pin、Baidu HTTP/verify 错误、Drive 超时、Releases 无资产、forks 无权重、非官方 HR/HF 镜像内容与缺失项。
- 未验证（如实）：未下载/未运行任何 HyperLips 权重（官方不可达；非官方不完整不可信）；未安装 requirements 旧栈（mediapipe/facexlib/basicsr 等）；未在 GPU 上测 VRAM/FPS/画质；未验证单图输入路径（代码只走 VideoCapture）；论文声称的质量/高清效果未在本机复现。
- 已同步更新：`docs/research/2026-12-25-lipsync-github-projects.md` 中 HyperLips 行（L0→L1 blocked，证据指向本报告）、`docs/research/data/lipsync/repos.{json,csv}`（level/证据字段、统计 L2=5 / L1=46 / L0=32）。
