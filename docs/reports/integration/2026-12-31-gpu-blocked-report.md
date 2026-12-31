# B7 GPU/受限口型数字人项目可用性探测与阻塞报告（T-74，2026-12-31）

- **状态**：`BLOCKED_REPORT_READY`
- **基线**：`86ecad5`（`docs(tasks): add T-71..T-73 for GitHub integration program and pilots`），工作区为 Orca worktree 分支 `ym1623/fusilier`
- **任务**：对 B7 GPU/受限口型数字人项目做真实、可复核的本机可用性探测，逐项目给出「能否在本机生成 1 分钟成片」结论；不能的按失败/阻塞回滚并写清具体问题，不伪造对接或 1 分钟成片
- **探测时间**：2026-12-31 10:05–10:20（+08:00），在 40 分钟时间盒内
- **探测范围**：任务清单中的 10 个核心项目 + 调研报告中 12 个高星 GPU/受限口型/数字人项目，共 **22 个**（另有附录 B 列出调研报告中其余高星 GPU-only 候选）
- **边界**：未修改产品代码、未改主仓库工作树、未停/重启 8130 本地服务、未动 Cloudflare/DNS/隧道/主数据；未安装大依赖（>500MB）、未下载权重、未提交权重/大文件/密钥；仅新增报告与小体积证据文档
- **交付**：本报告 + `docs/review/integration-2026-12-31/gpu-probe/` 证据日志；1 个 docs commit，未 push/merge main
- **台账**：台账 `docs/reports/integration/2026-12-31-github-integration-tracker.md` 未直接改（避免共享文件冲突），由 PM 按本报告更新

## 1. 结论摘要

1. **本机无 GPU/CUDA**：`nvidia-smi`、`nvcc`、`nvcuda*.dll` 均不存在；WMI 仅识别 Intel UHD Graphics 730 与两个虚拟显示适配器；现有 CPU 虚拟环境 `torch 2.15.0+cpu` 实测 `torch.cuda.is_available() == False`、`device_count == 0`；内存 16GB（空闲约 2.8GB）、无 Docker。
2. **22/22 项目均不能在本机 CPU 上于本次时间盒内生成 1 分钟成片**；本轮 **没有生成任何 1 分钟成片，也没有任何项目接入产品默认路径或合并主线**。
3. **结论分布**：`BLOCKED_GPU` 为主 18 项；`NOT_FEASIBLE_CPU` 1 项（SadTalker，代码有 `--cpu` 回退但未安装依赖/权重且时间盒不可行）；`BLOCKED_LICENSE` 为主 2 项（Sonic 非商用、V-Express 模型权重仅非商用研究）；`BLOCKED_WEIGHTS` 为主 1 项（HyperLips 官方权重仅百度网盘提取码）。其中多项同时叠加 GPU/许可/权重/体积问题，详见逐项目表。
4. **权重可达性实测**：HuggingFace 上被探测的模型 API 均为 `gated=false`，关键权重文件 `HEAD` 均为 HTTP 200（302 跳转 CDN 后 200）；但体积巨大（单文件 3.2MB–30.5GB，HF 仓库占用 0.77–160.54GB）。实测 HF 下载速度约 **414,001 B/s（0.41 MB/s）**，60s 成片所需权重下载耗时约 4.6 小时（6.34GB）到 115.7 小时（160.54GB），远超 40 分钟时间盒。
5. **硬性阻塞**：LatentSync 推理代码写死 `.to("cuda")`、Sonic 许可为 CC BY-NC-SA 4.0（非商用）、V-Express 模型权重仅限非商用研究、HunyuanVideo-Avatar 为 Tencent Hunyuan 社区许可（EU/UK/韩国不适用、100M MAU 条款）、Duix-Avatar 为 DUIX.COM 社区许可（MAU/商业条款）、HyperLips 无 LICENSE/官方权重不可得且代码无 CUDA 直接抛错。
6. **可重试前提**：提供 NVIDIA GPU（不同项目需 ≥8GB 至 96GB VRAM，建议至少 12–16GB 起步）、对应 CUDA 版本、足够磁盘与下载时间、可商用/内测许可审查；HyperLips 还需官方权重镜像与明确 LICENSE，Sonic/V-Express 还需模型权重授权。无 GPU 下不建议安装这些重型依赖/权重硬跑。

## 2. 本机系统实测（证据：`docs/review/integration-2026-12-31/gpu-probe/system-probe.txt`）

| 项 | 实测结果 |
| --- | --- |
| 时间 | 2026-12-31T10:17:32+08:00 |
| OS | Microsoft Windows 11 专业版 10.0.26300 |
| CPU | Intel Core i5-14400，10 核 16 线程 |
| 内存 | 总 16,837,066,752 B（约 15.7GiB），空闲约 2.95GB |
| 显卡 | WMI：GameViewer Virtual Display Adapter、OrayIddDriver Device、Intel UHD Graphics 730；**无 NVIDIA 显卡** |
| NVIDIA/CUDA | `nvidia-smi` 不存在、`nvcc` 不存在、`C:/Windows/System32/nvcuda*.dll` 0 个 |
| Docker / WSL | Docker 不存在；WSL 命令存在但未使用/未配置 GPU |
| 磁盘 | C: 可用 55.2GB（已用 143.9GB）；D: 可用 290GB；E: 可用 447GB |
| Python | 默认 `Python 3.13.14`，`import torch` → `ModuleNotFoundError: No module named 'torch'` |
| 已有 CPU venv | 主仓库 `.tools/wav2lip/env` Python 3.12.14，`torch 2.15.0+cpu`，`cuda_available=False`，`cuda_version=None`，`device_count=0` |
| ffmpeg | 当前 worktree PATH 无 ffmpeg（主仓库 `.tools/ffmpeg/bin/ffmpeg.exe` 存在，未加入 PATH；本轮未用于推理） |
| HF 下载速度 | 4MB Range 实测：4,194,304 B / 10.131s = **414,001 B/s**（约 0.41 MB/s） |

> 说明：调研报告（2026-12-25）记录的 `.tools/wav2lip/env` 位于主仓库 `D:/workspace/git/ai/orca/devflow-ai/.tools`；本轮只读探测了该已有 venv，未安装/升级任何包。

## 3. 探测方法与证据

1. **仓库元数据**：`gh api repos/<owner>/<repo>` 核对 stars、license、默认分支、pushed_at、归档状态、仓库大小（`github-meta.json`）；`git ls-remote` 记录 22 个仓库当日 HEAD（`git-heads.json`，在 `%TEMP%` 下执行，避免 worktree 内 `git ls-remote` 的本地配置异常）。
2. **README/requirements/LICENSE 实测拉取**：按当日 HEAD 从 `raw.githubusercontent.com` 拉取根目录 README、requirements、LICENSE 文本，记录 HTTP 状态与字节数（`repo-root-files.json`、`raw-fetch-log.json`）；行号引用均基于当日 HEAD 原文。
3. **代表项目浅克隆**：对 5 个代表项目（MuseTalk、SadTalker、LivePortrait、LatentSync、Sonic）执行 `git clone --depth 1 --filter=blob:none --no-checkout`，记录耗时、HEAD、文件树文件数与体积（`shallow-clone-log.json`）；不下载 blob/权重，不完整 checkout。
4. **入口脚本 readiness probe**：拉取 6 个入口脚本（MuseTalk `scripts/inference.py`、SadTalker `inference.py`、SadTalker `src/utils/runtime.py`、LivePortrait `inference.py`、LatentSync `scripts/inference.py`、Sonic `demo.py`），核对设备/CUDA/CPU 处理代码（`entry-device-checks.json`）；用已有 CPU venv 做 `py_compile` 与 `--help`（`entry-probe.txt`），不安装依赖。
5. **权重可达性 HEAD**：HuggingFace API 查询模型文件与 `usedStorage`（`hf-model-index.json`）；对每个项目关键权重执行 `curl -I -L` 记录状态码与 `content-length`（`weight-head-log.json`）；仅 HEAD/4MB range 测速，不下载权重。
6. **外部权重源**：`gh api .../releases` 核对 SadTalker/Duix 资产；对 Google Drive 分享页、百度网盘分享页取 HTTP 状态与页面 title，确认是否为直链（`external-source-probe.txt`）；HyperLips 复用并复核 `docs/research/2026-12-28-hyperlips-deepdive.md` 结论。
7. **证据体积控制**：仓库内仅保存小型文本/JSON 日志（约 79KB）；临时文件在 `%TEMP%\b7-probe`，完成后已删除。

## 4. 逐项目探测结果表

> 说明：`本机 CPU 1 分钟成片` 一列按满分 60s/25fps=1500 帧、9:16 1080×1920 成片要求判断；具体估算依据见 §6。所有项目均**未下载权重、未安装依赖、未实际推理**；所有项目均**未改产品代码、未接入默认路径、未合并主线**，因此回滚说明统一为「无代码改动，无合并，无需 revert；仅保留 docs 探测证据」。

| 项目（链接） | 方向/路线 | 尝试动作 / 实测输出 | 本机 CPU 1 分钟成片 | 阻塞阶段 | 具体问题（硬件/权重/许可，含实测证据） | 结论 | 回滚/未合并说明 | 可重试条件 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [TMElyralab/MuseTalk](https://github.com/TMElyralab/MuseTalk) | 2D 视频口型，latent inpainting（256 人脸区；需已有视频输入） | gh API MIT/7419★/HEAD `69963839`；浅克隆 2.51s、101 文件、35.6KB；raw requirements/LICENSE 200；`scripts/inference.py:42` 有 CPU 回退但 `--help` 失败 `ModuleNotFoundError: omegaconf`；HF API 200（usedStorage 6.34GB）；HEAD `musetalkV15/unet.pth` 200、3,400,074,924B | 否：无 GPU；README 要求 Python3.10/CUDA 11.7–11.8、V100 30fps+；权重 6.34GB 按实测 0.41MB/s 约 4.6h，无法在时间盒内取得；CPU diffusion 更不现实 | 权重下载 + GPU/CUDA 运行 | README:21/37 V100 30fps+；README:154/166 CUDA 11.7/11.8、torch 2.0.1+cu118；README:225–228 权重来自 HF；代码 MIT（Commercial Use FAQ 称权重可商用，但模型训练于 HDTF，README 要求与 HDTF 所有者澄清商用）；本机 0 NVIDIA GPU、torch CUDA False | `BLOCKED_GPU` | 未接入代码/无合并/无需 revert；仅新增本报告与探测日志 | NVIDIA GPU ≥8GB VRAM（建议 12GB+）+ CUDA 11.8 + 约 7GB 权重 + HDTF 商用澄清 |
| [bytedance/LatentSync](https://github.com/bytedance/LatentSync) | 2D 扩散口型（Stable Diffusion latent） | gh API Apache-2.0/6479★/HEAD `a229c394`；浅克隆 2.22s、124 文件、35.3KB；requirements `torch==2.5.1` + `--extra-index-url .../cu121`、`onnxruntime-gpu==1.21.0`；`scripts/inference.py:52,74` 写死 `device="cuda"` / `.to("cuda")`；`--help` 失败缺 `omegaconf`；HF API 200（8.97GB）；HEAD `latentsync_unet.pt` 200、5,072,222,488B | 否：无 GPU；README 推断最低 VRAM 1.5 为 8GB、1.6 为 18GB（18GB 已超本机 16GB 总内存）；权重 8.97GB 约 6.5h | GPU/CUDA 运行 | README:108–111 最低 VRAM 8GB（1.5）/18GB（1.6）；代码 Apache-2.0、权重 HF `ByteDance/LatentSync-1.6` 未 gated；README:213 致谢借用 MuseTalk/StyleSync/SyncNet/Wav2Lip 代码，需核对第三方许可/Notice；本机无 GPU/CUDA | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥18GB VRAM（或旧版 1.5 需 8GB）+ CUDA 12.1 + 约 9GB 权重（0.41MB/s 约 6.5h） |
| [OpenTalker/SadTalker](https://github.com/OpenTalker/SadTalker) | 3DMM 系数 + 2D 渲染音频驱动说话头 | gh API 字段 NOASSERTION/14285★/HEAD `ede53c59`；LICENSE 文件实为 Apache-2.0（附第三方组件清单）；浅克隆 2.23s、216 文件；requirements-py311 `torch==2.8.0` 及 Linux CUDA12 wheel；`inference.py:155` 有 `--cpu`、`src/utils/runtime.py:5–11` 无 CUDA 时回退 cpu；`--help`（临时目录拷贝）缺 `src`；Releases API 列出 256/512 safetensors 725MB、`facevid2vid_00189-model.pth.tar` 2,112,619,148B 等；HEAD 该资产 200、2.11GB；Drive 页 HTTP 200 HTML（title `sadtalker.zip - Google 云端硬盘`） | 否：代码存在 `--cpu` 回退但默认 Python 3.13 无 torch/deps，需装 torch 2.8 + 多个依赖与 ≥3.2GB 权重（仅权重下载约 2.2h）；本机 16GB RAM/无 GPU，40 分钟时间盒无法完成依赖+权重+CPU 推理 | CPU 依赖/权重下载（GPU 推荐） | README:42 许可已更新 Apache 2.0 并移除商用限制；README:133–160 权重来自 Google Drive/GitHub Releases/百度；权重实测 Release 可达（2.11GB），Drive 仅分享页面非直链；依赖为 Python 3.11 + torch 2.8.0（requirements-py311）；CPU 模式存在但未安装/未验证 1 分钟耗时 | `NOT_FEASIBLE_CPU` | 未接入/未合并/无需 revert | GPU：≥8GB VRAM + CUDA12 + 约 3.2GB 权重；或另立长时 CPU 实验（安装依赖 + 2.2h 下载 + 数小时推理） |
| [KwaiVGI/LivePortrait](https://github.com/KwaiVGI/LivePortrait)（重定向至 [KlingAIResearch/LivePortrait](https://github.com/KlingAIResearch/LivePortrait)） | 2D 肖像驱动（隐式关键点+SPADE/flow；非音频直接驱动，需驱动视频/表情信号） | gh API：`KwaiVGI` 重定向到 `KlingAIResearch/LivePortrait`，NOASSERTION/19978★/HEAD `9b294b3d`；LICENSE 文件为 MIT（Kuaishou）；浅克隆 2.60s、213 文件；README:106–111 CUDA 11.1/11.8/12.1 对应 torch；requirements `onnxruntime-gpu==1.18.0`；`inference.py --help` 缺 `tyro`；HF `KwaiVGI/LivePortrait` 307→`KlingTeam/LivePortrait` 200（3.37GB）；HEAD `liveportrait/base_models/appearance_feature_extractor.pth` 200、3,387,959B | 否：无 GPU/CUDA；且路线不是音频→口型，需要额外音频驱动/重演管线才能用于口播 | GPU/CUDA 运行 + 路线不匹配 | README:131–136 权重来自 HF `KlingTeam/LivePortrait`（3.37GB，可达）；Windows 安装包也指向 HF；代码/仓库 LICENSE 为 MIT，但 GitHub API 未识别 SPDX，模型权重条款需核对；本机无 GPU；非音频驱动 | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥8GB VRAM + CUDA 11.8/12.1 + 约 3.4GB 权重 + 音频→驱动信号（配合 JoyVASA 等） |
| [fudan-generative-vision/hallo](https://github.com/fudan-generative-vision/hallo) | 扩散音频驱动肖像动画（UNet+VAE） | gh API MIT/8676★/HEAD `8fd7c572`；requirements `torch==2.2.2+cu121`、`onnxruntime-gpu==1.18.0`、diffusers 0.27.2；README:98–99 要求 Ubuntu 20.04/22.04 + CUDA 12.1、Tested GPUs A100；HF API 200（10.54GB）；HEAD `hallo/net.pth` 200、4,850,540,707B（4.63GB） | 否：无 GPU/CUDA；CUDA 12.1/A100 验证；权重 10.54GB 下载约 7.6h | GPU/CUDA 运行 | README:98–99 System requirement CUDA 12.1、Tested GPUs A100；README:141–148 依赖 SD1.5、sd-vae-ft-mse、audio_separator、insightface、wav2vec 等权重（各自条款需核对）；代码 MIT；本机无 GPU/无 CUDA | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥12–16GB VRAM（A100 已验证，消费卡需实测）+ CUDA 12.1 + 约 10.5GB 权重 + 依赖权重复核 |
| [fudan-generative-vision/hallo2](https://github.com/fudan-generative-vision/hallo2) | 扩散长时高分辨率音频驱动 | gh API MIT/3764★/HEAD `58a9aa6c`；requirements `torch==2.2.2+cu118`（README:99）、diffusers 0.32.2；README:79–80 Ubuntu/CUDA 11.8、Tested GPUs A100；HF API 200（12.4GB）；HEAD `hallo2/net.pth` 200、4,850,767,602B | 否：无 GPU/CUDA；权重 12.4GB 下载约 8.9h；扩散推理 CPU 不可行 | GPU/CUDA 运行 | README:79–80 CUDA 11.8、A100；README:121–133 多组依赖权重（SD1.5/sd-vae/audio_separator/CodeFormer/RealESRGAN 等）需核对许可；本机无 GPU/CUDA | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥24GB VRAM（A100 已测）+ CUDA 11.8 + 约 12.4GB 权重 + 依赖许可核对 |
| [antgroup/echomimic](https://github.com/antgroup/echomimic) | 扩散音频驱动（可编辑 landmark） | gh API Apache-2.0/4353★/HEAD `c32b3a55`；requirements `torch>=2.0.1,<=2.2.2`、diffusers 0.24.0；README:152–154 CUDA ≥11.7，Tested GPUs A100(80G)/RTX4090D(24G)/V100(16G)；README:37/40 加速版 V100 约 50s/240 帧；HF API 200（31.69GB）；HEAD `denoising_unet.pth` 200、3,400,035,733B | 否：无 GPU；权重 31.69GB 下载约 22.8h；扩散模型 1500 帧 CPU 不可行 | GPU/CUDA 运行 + 权重体积 | README:152–154 CUDA≥11.7、A100/4090D/V100；README:178 权重来自 HF `BadToBest/EchoMimic`（31.69GB，可达）；依赖 sd-vae/sd-image-variations 等权重条款需核对；本机无 GPU/CUDA、16GB RAM | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥16GB VRAM（V100 16G 已测，建议 24GB）+ CUDA ≥11.7 + 约 32GB 权重（0.41MB/s 约 23h） |
| [antgroup/echomimic_v2](https://github.com/antgroup/echomimic_v2) | 扩散音频驱动半身数字人 | gh API Apache-2.0/4712★/HEAD `38c86809`；requirements torch 2.5.1 cu124/xformers；README:168–169 CUDA ≥11.7、Tested GPUs A100/RTX4090D/V100；README:182 torch 2.5.1+cu124；HF API 200（10.4GB）；HEAD `denoising_unet.pth` 200、1,702,192,597B | 否：无 GPU/CUDA；权重 10.4GB 下载约 7.5h | GPU/CUDA 运行 | README:168–169 CUDA≥11.7、A100/4090D/V100；README:198 权重来自 HF `BadToBest/EchoMimicV2`（10.4GB 可达）；README:43 加速版 60s 生成需 GPU；本机无 GPU/CUDA | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥16GB VRAM（V100 16G/4090D 24G 已测）+ CUDA 12.4 + 约 10.4GB 权重 |
| [jixiaozhong/Sonic](https://github.com/jixiaozhong/Sonic) | 扩散音频驱动肖像动画（全局音频感知） | gh API 字段 NOASSERTION/3283★/HEAD `fd7ad2ea`；LICENSE 文件内容为 CC BY-NC-SA 4.0；README:32 明示 non-commercial、商用需走腾讯云；README:61–62 需 NVIDIA GPU、单卡 32G 测试；requirements diffusers 0.29.0/torch 2.2.1；`demo.py --help` 缺 `sonic`；浅克隆 2.38s、35 文件；HF API 200（6.24GB）；HEAD `Sonic/unet.pth` 200、6,303,636,358B | 否：无 GPU；且许可为非商用，即使有 GPU 也不能按当前许可商用；权重 6.24GB+SVD-XT 下载数小时 | 许可（+GPU/权重） | LICENSE=CC BY-NC-SA 4.0（非商用）；README:14/32 非商用声明；README:92–95 需 HF `LeonJoe13/Sonic` + `stabilityai/stable-video-diffusion-img2vid-xt` + whisper-tiny；SVD-XT 为大型视频扩散模型；本机无 GPU | `BLOCKED_LICENSE`（叠加 `BLOCKED_GPU`） | 未接入/未合并/无需 revert | 先取得商用授权（或仅非商用研究用途）+ ≥32GB VRAM + SVD-XT 与 6.24GB 权重 |
| [Kedreamix/Linly-Talker](https://github.com/Kedreamix/Linly-Talker) | 数字人对话系统聚合（SadTalker/MuseTalk/Wav2Lip 等） | gh API MIT/3493★/HEAD `dc831b3e`；requirements_app.txt 拉取；README:235–253 要求 CUDA 11.8/12.1/12.4、torch 2.4.1；Docker/AutoDL 镜像；HF API 200（15.88GB），含 MuseTalk/SadTalker/Wav2Lip/Qwen/GFPGAN 等权重；HEAD `MuseTalk/musetalk/pytorch_model.bin` 200、3,400,076,549B | 否：无 GPU；系统聚合多模型，权重 15.88GB 下载约 11h；CPU 不可行 | GPU/CUDA 运行 + 权重体积 | README:239–253 CUDA 11.8/12.1/12.4；权重 HF `Kedreamix/Linly-Talker`（15.88GB 可达）；代码 MIT 但聚合子模型（MuseTalk/SadTalker/Wav2Lip/Qwen/GFPGAN）许可各异，其中 Wav2Lip 为非商用；本机无 GPU/CUDA | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥12–16GB VRAM + 对应 CUDA + ≥16GB 权重 + 逐子模型许可审查 |
| [Tencent-Hunyuan/HunyuanVideo-Avatar](https://github.com/Tencent-Hunyuan/HunyuanVideo-Avatar)（任务所写 `TMElyralab/HunyuanVideo-Avatar` 实测 404） | 视频扩散音频驱动多角色数字人 | 任务所写 `TMElyralab/HunyuanVideo-Avatar` gh API 404；实际 `Tencent-Hunyuan/HunyuanVideo-Avatar`：NOASSERTION/2241★/HEAD `8c31d0d4`；README:87–91 需 NVIDIA GPU/CUDA，最低 24GB（704×768×129f 很慢）、推荐 96GB、8GPU 测试环境；README:105 CUDA 12.4/11.8；LICENSE 为 Tencent Hunyuan 社区许可（line 3/17 EU/UK/韩国不适用；line 30 100M MAU 条款）；HF API 200（75.21GB）；HEAD transformer 分片 200、30,513,896,004B | 否：无 GPU；最低 24GB VRAM 已超本机内存；权重 75.21GB 下载约 54h | GPU/CUDA 运行 + 许可 | README:87–91 min 24GB/推荐 96GB；README:28 提及 Wan2GP TeaCache 单卡 10GB 特例，未在本机验证且仍非 CPU 路径；权重 75.21GB（可达）；许可为 Tencent Hunyuan 社区许可（EU/UK/韩国不适用、100M MAU 条款、地区限制），商用需法务审查；本机无 GPU | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥24GB VRAM（推荐 96GB）+ CUDA 12.4/11.8 + 约 75GB 权重（54h@0.41MB/s）+ 地区/MAU 法务审查 |
| [semchan/HyperLips](https://github.com/semchan/HyperLips) | 两阶段高分辨率口型（Base 128 + HR 128/256/512，Wav2Lip+IP_LAP） | gh API license=null/214★/HEAD `3276904865bb467abb05d6f29013e9378625a97a`（与 deepdive 一致）；根目录无 LICENSE/COPYING/NOTICE；requirements 旧栈（numpy 1.21.5/opencv 4.7/mediapipe 等）；今日重测百度分享页 HTTP 200、title `百度网盘 请输入提取码`（需提取码/登录）；deepdive：verify API errno -12、issue Drive 镜像超时、Releases 无资产、无非官方完整 Base；`HYPERLIPS.py:145–150` 无 CUDA 直接 raise、`inference.py:4` 写死 `CUDA_VISIBLE_DEVICES=1`、`import HYPERLIPS`/`--help` 因缺 mediapipe 失败 | 否：无 GPU/CUDA（代码硬编码 CUDA 且无 CPU 分支）；且官方权重不可得、无 LICENSE，不能进入产品 | 权重获取（叠加许可+GPU） | 官方权重仅百度网盘（提取码/登录/风控，不可离线复现）；无 LICENSE；基于 Wav2Lip（非商用）与 IP_LAP；两阶段+分割+GFPGAN 多网络，旧依赖栈 Python3.12 不可直接装；代码输入走 VideoCapture 而非单图；详见 `docs/research/2026-12-28-hyperlips-deepdive.md` 与 `hyperlips-evidence.json` | `BLOCKED_WEIGHTS`（叠加 `BLOCKED_LICENSE`/`BLOCKED_GPU`） | 未接入/未合并/无需 revert；未下载任何 HyperLips 权重 | 官方权重镜像/可校验下载 + 明确 LICENSE/商用授权 + ≥12–16GB GPU + 单图输入适配与重测 |
| [OpenTalker/video-retalking](https://github.com/OpenTalker/video-retalking) | 视频重配音口型（GFPGAN/3DMM） | gh API Apache-2.0/7311★/HEAD `89391381`；README:63–64 安装仅 CUDA 11.1 的 torch 1.9.0+cu111；requirements-py311 拉取；README:72 权重仅 Google Drive 文件夹；Drive 页 HTTP 200 HTML（title `checkpoints - Google 云端硬盘`，非直链，未验证实际文件下载）；未安装 | 否：无 GPU/CUDA；CUDA 11.1 旧栈；权重仅 Drive 页面不确定直链；无 CPU 说明 | GPU/CUDA 运行 + 权重来源 | README:63–64 仅 CUDA 11.1；README:72 权重在 Google Drive（分享页 200 HTML，非自动可下载资产）；代码 Apache-2.0，GFPGAN 等依赖权重/许可另核；本机无 GPU/CUDA、无旧 CUDA 环境 | `BLOCKED_GPU` | 未接入/未合并/无需 revert | NVIDIA GPU + CUDA 11.1（或适配新栈）+ Drive 权重人工下载验证 + 权重许可/体积核对 |
| [duixcom/Duix-Avatar](https://github.com/duixcom/Duix-Avatar) | 2D 数字人克隆+口型（Docker/桌面客户端） | gh API NOASSERTION/16986★/HEAD `1328feb5`；LICENSE 为 DUIX.COM Community License Agreement（line 11/24 含 MAU 与附加商业条款）；README:82–84 要求 i5-13400F/32GB RAM/RTX4070；README:128 下载约 70GB；README:152–153 要求 NVIDIA 显卡与 Docker；Releases API 仅 202MB 客户端安装包；本机无 Docker、无 NVIDIA、内存 16GB | 否：无 GPU/Docker，32GB RAM 与 70GB 下载均不满足/超时盒；且为客户端/Docker 形态非可嵌入模块 | GPU/Docker/资源 + 许可 | README:82–84 RTX4070/32GB RAM；README:128 约 70GB 流量；README:152–153 必须 NVIDIA GPU；LICENSE 为 DUIX.COM 社区许可（含 MAU 商业条款，需法务）；本机无 Docker/无 NVIDIA/16GB RAM | `BLOCKED_GPU` | 未接入/未合并/无需 revert | RTX4070 级 NVIDIA GPU + 32GB RAM + Docker + 约 70GB 下载 + 社区许可审查 |
| [lipku/LiveTalking](https://github.com/lipku/LiveTalking) | 实时流式数字人（Wav2Lip/MuseTalk/ER-NeRF/Ultralight 多后端） | gh API Apache-2.0/12304★/HEAD `9530cd9e`；requirements 拉取；README:87/96 测试环境 Ubuntu22.04/Python3.12/torch 2.9.1/CUDA 12.8；README:222–226 性能表 wav2lip256 RTX3060 60fps、musetalk RTX3080Ti 42fps/RTX4090 72fps；README:116–117 需手工准备 `wav2lip256.pth` 与 avatar tar；本机无 GPU/CUDA | 否：实时流式数字人要求 GPU 推理（每路口型推理消耗 GPU）；本机无 GPU/CUDA 且未准备权重 | GPU/CUDA 运行 + 权重 | README:96 torch cu128/CUDA 12.8；README:214–226 推理帧率依赖 NVIDIA GPU；权重需手动准备（源码/权重许可另核，含 Wav2Lip 非商用风险）；本机无 GPU/CUDA | `BLOCKED_GPU` | 未接入/未合并/无需 revert | NVIDIA GPU + CUDA 12.8 + 权重/avatar 包 + 各后端模型许可核对 |
| [GVCLab/PersonaLive](https://github.com/GVCLab/PersonaLive) | 扩散流式表情/肖像动画 | gh API Apache-2.0/4471★/HEAD `e82e4eeb`；requirements_base `torch==2.1.0`、diffusers 0.27.0 等；README:25 支持 12GB VRAM 流式长视频；README:59–63 权重来自 HF/Google Drive；HF API 200（16.76GB）；HEAD `pretrained_weights/personalive/denoising_unet.pth` 200、4,927,015,578B | 否：无 GPU/CUDA；需 ≥12GB VRAM；权重 16.76GB 下载约 12h | GPU/CUDA 运行 | README:25 12GB VRAM；README:59–68 权重 HF/Drive（HF 16.76GB 可达）；requirements_base torch 2.1.0；基础依赖 sd-image-variations/sd-vae 等许可需核对；本机无 GPU | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥12GB VRAM + CUDA/xformers + 约 16.8GB 权重 |
| [Omni-Avatar/OmniAvatar](https://github.com/Omni-Avatar/OmniAvatar) | 扩散音频驱动全身/半身 avatar（Wan2.1 基础模型） | gh API Apache-2.0/1879★/HEAD `1536bf31`；README:36 torch 2.4.0+cu124；README:42–56 需 Wan2.1-T2V-14B/1.3B 基础模型 + OmniAvatar-14B/1.3B LoRA/音频权重 + wav2vec；HF API：OmniAvatar-1.3B 0.33GB、14B 2.48GB；HEAD 1.3B `pytorch_model.pt` 200、354,748,280B，14B 200、1,237,642,762B；Wan2.1 基础模型未逐个 HEAD（14B 量级，参考同类 Wan2.1-I2V-14B 为 160.54GB） | 否：无 GPU/CUDA；Wan2.1 14B 基础模型体积大/下载不可行；扩散推理 CPU 不可行 | GPU/CUDA 运行 + 权重体积 | README:36/42–56 需 torch cu124、Wan2.1-T2V-14B/1.3B + wav2vec + OmniAvatar 权重；基础模型 14B 体积大，本机磁盘/带宽/时间不满足；本机无 GPU/CUDA | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥24GB VRAM（14B，消费卡需实测/1.3B 可降配但未验证）+ CUDA 12.4 + Wan2.1 基础模型 + 权重 |
| [Fantasy-AMAP/fantasy-talking](https://github.com/Fantasy-AMAP/fantasy-talking) | 扩散音频驱动说话肖像（Wan2.1-I2V-14B） | gh API Apache-2.0/1631★/HEAD `8c2d0c99`；requirements `torch>=2.0.0`、`cupy-cuda12x`；README:32–44 需 Wan2.1-I2V-14B-720P + wav2vec2 + FantasyTalking ckpt；HF `Wan-AI/Wan2.1-I2V-14B-720P` API 200（usedStorage 160.54GB）；HEAD 分片 1 200、9,847,223,624B；HEAD `fantasytalking_model.ckpt` 200、3,361,779,185B | 否：无 GPU/CUDA；权重总量约 164GB（160.54GB+3.36GB），按 0.41MB/s 约 116h；扩散推理 CPU 不可行 | GPU/CUDA 运行 + 权重体积 | README:32–44 依赖 Wan2.1-I2V-14B-720P（HF 160.54GB 实测可达）、wav2vec、3.2GB FantasyTalking；requirements 含 `cupy-cuda12x`（CUDA 硬依赖）；本机无 GPU/CUDA、16GB RAM | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥24–48GB VRAM + CUDA 12 + Wan2.1 160.5GB + 3.2GB 权重（下载约 116h@0.41MB/s） |
| [tencent-ailab/V-Express](https://github.com/tencent-ailab/V-Express) | 扩散渐进式条件注入说话头 | gh API license=null/2352★/HEAD `6814f7db`；根目录未拉取到 LICENSE 文件；README:228 明确「代码学术/商用，但模型权重（manual/auto download）仅限非商用研究」；requirements torch 2.0.1/diffusers 0.29.2；README:116 V100 31s 音频峰值显存 7956MiB；HF API 200（11.07GB）；HEAD `denoising_unet.bin` 200、2,727,563,555B | 否：无 GPU/CUDA；且模型权重非商用研究许可构成许可红线；权重 11.07GB 下载约 7.9h | 许可（+GPU 运行） | README:228 模型权重仅非商用研究；仓库无 LICENSE（GitHub license=null），仅代码 README 声称可商用需结合权重条款；权重 HF `tk93/V-Express`（11.07GB 可达）；本机无 GPU/CUDA | `BLOCKED_LICENSE`（叠加 `BLOCKED_GPU`） | 未接入/未合并/无需 revert | 先取得模型权重商用授权 + ≥12GB VRAM + CUDA + 约 11GB 权重 |
| [X-LANCE/AniTalker](https://github.com/X-LANCE/AniTalker) | 扩散身份解耦说话头 | gh API Apache-2.0/1592★/HEAD `738c5625`；requirements `torch==1.8.0`、pytorch-lightning 1.6.5；README:45–47 Python3.9 + pytorch 1.8.0 + cudatoolkit 11.1；README:58 权重来自 HF `taocode/anitalker_ckpts`；HF API 200（6.55GB）；HEAD `stage1.ckpt` 200、187,780,891B | 否：无 GPU/CUDA；旧 torch 1.8/CUDA 11.1 栈；权重 6.55GB 下载约 4.7h；无 CPU 验证 | GPU/CUDA 运行 | README:45–47 cudatoolkit 11.1 旧栈；README:58 权重 HF（6.55GB 可达）；代码 Apache-2.0；本机无 GPU/CUDA、默认 Python3.13 无 torch | `BLOCKED_GPU` | 未接入/未合并/无需 revert | CUDA 11.1/兼容旧栈 + ≥8–12GB VRAM + 约 6.6GB 权重 |
| [jdh-algo/JoyVASA](https://github.com/jdh-algo/JoyVASA) | 扩散肖像动画（LivePortrait 加速，音频驱动 motion） | gh API MIT/891★/HEAD `916a90f8`；requirements torch 2.2.2/cu118-cu121、onnxruntime-gpu；README:45–51 测试 CUDA 12.1，A100 与 RTX4060 Laptop 8GB VRAM；README:77–92 需 JoyVASA + wav2vec2/hubert 权重 + LivePortrait；HF API 200（0.77GB）；HEAD `motion_generator_hubert_chinese.pt` 200、414,067,833B | 否：无 GPU/CUDA；虽为 22 项中显存门槛最低（8GB），仍需 GPU 与 LivePortrait/音频编码器等配套权重 | GPU/CUDA 运行 | README:45–51 CUDA 12.1、RTX4060 8GB；README:81–92 需 `jdh-algo/JoyVASA`（0.77GB 可达）+ `TencentGameMate/chinese-hubert-base`/wav2vec2 + LivePortrait 权重；代码 MIT；本机无 GPU/CUDA | `BLOCKED_GPU` | 未接入/未合并/无需 revert | ≥8GB VRAM（RTX4060 Laptop 已测）+ CUDA 12.1 + JoyVASA 0.77GB + LivePortrait/音频编码器权重 |
| [antgroup/ditto-talkinghead](https://github.com/antgroup/ditto-talkinghead) | 运动空间扩散可控实时说话头 | gh API Apache-2.0/964★/HEAD `c3e47eee`；根目录无 requirements（使用 environment.yaml）；README:55 GPU A100、Python3.10；README:75–93 需 CUDA/cuDNN/cuda-python/TensorRT；README:96–104 权重来自 HF `digital-avatar/ditto-talkinghead`；HF API 200（6.45GB，含 PyTorch/ONNX/TRT 引擎）；HEAD `lmdm_v0.4_hubert.pth` 200、191,247,715B | 否：无 GPU/CUDA/TensorRT；A100 级别；权重 6.45GB 下载约 4.7h | GPU/CUDA 运行 | README:55 A100；README:75–93 CUDA/cuDNN/TensorRT 硬依赖；HF 权重 6.45GB（可达）；本机无 GPU/CUDA/TensorRT | `BLOCKED_GPU` | 未接入/未合并/无需 revert | A100/≥24GB VRAM + CUDA/cuDNN/TensorRT + 约 6.45GB 权重 |

## 5. 代表项目最小真实探测记录（5 个）

> 完整日志：`docs/review/integration-2026-12-31/gpu-probe/`（见附录 A）。以下均为真实命令输出摘要，未安装依赖、未下载权重。

### 5.1 系统级 probe（所有项目共享前置）

- `nvidia-smi` → `无法将“nvidia-smi”项识别为 cmdlet、函数、脚本文件或可运行程序的名称`（command not found）；`nvcc`、`docker` 同样缺失。
- WMI `Win32_VideoController` → 仅 `GameViewer Virtual Display Adapter`、`OrayIddDriver Device`、`Intel(R) UHD Graphics 730`；无 NVIDIA 设备。
- 已有 CPU venv `D:/workspace/git/ai/orca/devflow-ai/.tools/wav2lip/env/Scripts/python.exe`：`sys 3.12.14`、`torch 2.15.0+cpu`、`cuda_available False`、`cuda_version None`、`device_count 0`。
- 默认 `python`：`Python 3.13.14`，`import torch` → `ModuleNotFoundError: No module named 'torch'`。

### 5.2 MuseTalk（代表：2D 潜空间口型，MIT 代码）

```
git clone --depth 1 --filter=blob:none --no-checkout https://github.com/TMElyralab/MuseTalk.git
→ exit=0, 2.51s, HEAD=69963839c0cdb66f63a6530c98a329dc3015138b, 101 files, 35.6KB
curl -sS -I -L https://huggingface.co/TMElyralab/MuseTalk/resolve/main/musetalkV15/unet.pth
→ HTTP 200, content-length: 3400074924  (3.24GiB)
python scripts/inference.py --help
→ ModuleNotFoundError: No module named 'omegaconf'
```
- 代码 `scripts/inference.py:42`：`device = torch.device(f"cuda:{args.gpu_id}" if torch.cuda.is_available() else "cpu")`（有 CPU 回退，但 README 要求 CUDA 11.7/11.8、V100 30fps+；权重 6.34GB 下载约 4.6h）。
- 结论：`BLOCKED_GPU`（本机无 GPU/CUDA + 权重体积/下载时间）。

### 5.3 LatentSync（代表：SD 扩散口型，代码写死 CUDA）

```
git clone --depth 1 --filter=blob:none --no-checkout https://github.com/bytedance/LatentSync.git
→ exit=0, 2.22s, HEAD=a229c3948406bc2cf6eaf4873e662e70c6a04746, 124 files, 35.3KB
curl -sS -I -L https://huggingface.co/ByteDance/LatentSync-1.6/resolve/main/latentsync_unet.pt
→ HTTP 200, content-length: 5072222488
python scripts/inference.py --help
→ ModuleNotFoundError: No module named 'omegaconf'
```
- 代码 `scripts/inference.py:52,74`：`device="cuda"` 与 `.to("cuda")`（无 CPU 回退）；README:108–111 最低 VRAM：1.5 为 8GB、1.6 为 18GB；HF 仓库占用 8.97GB。
- 结论：`BLOCKED_GPU`（无 GPU；18GB VRAM 超本机 16GB 内存；权重 8.97GB 约 6.5h）。

### 5.4 SadTalker（代表：唯一代码自带 `--cpu` 回退的候选）

```
git clone --depth 1 --filter=blob:none --no-checkout https://github.com/OpenTalker/SadTalker.git
→ exit=0, 2.23s, HEAD=ede53c597821f74383b1e5d4d217b1a18d36197d, 216 files, 38.7KB
curl -sS -I -L https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2/facevid2vid_00189-model.pth.tar
→ HTTP 200, content-length: 2112619148
inference.py:155 parser.add_argument("--cpu", dest="cpu", action="store_true")
src/utils/runtime.py:5-11 if torch.cuda.is_available() ... else "cpu"
```
- 权重 GitHub Releases 可达（2.11GB 等，总计 >3.2GB）；Google Drive 分享页返回 HTML 200（`title=sadtalker.zip - Google 云端硬盘`，非直链）；requirements 为 Python3.11 + torch 2.8.0。
- 结论：`NOT_FEASIBLE_CPU`（代码有 CPU 回退，但本机未装 torch 2.8/deps；仅权重下载约 2.2h，加上依赖安装与 CPU 3DMM 渲染，40 分钟时间盒内无法产出 1 分钟成片；未硬跑，不声称跑通）。

### 5.5 LivePortrait（代表：路线不匹配 + 重定向核查）

```
gh api repos/KwaiVGI/LivePortrait
→ full_name=KlingAIResearch/LivePortrait, stars=19978, license=NOASSERTION
gh api repos/KlingAIResearch/LivePortrait/contents → LICENSE 文件存在（MIT 文本）
git clone --depth 1 --filter=blob:none --no-checkout https://github.com/KlingAIResearch/LivePortrait.git
→ exit=0, 2.60s, HEAD=9b294b3d0536135442ea73cb01e6cb3ca7029dd3, 213 files, 38.3KB
HF API KwaiVGI/LivePortrait → 307 Location: /api/models/KlingTeam/LivePortrait → 200, usedStorage 3.37GB
HEAD liveportrait/base_models/appearance_feature_extractor.pth → HTTP 200, 3387959
python inference.py --help → ModuleNotFoundError: No module named 'tyro'
```
- 该仓库是肖像驱动/重演（非音频→口型），需驱动视频/信号；README:106–111 CUDA 11.1/11.8/12.1；本机无 GPU。结论：`BLOCKED_GPU`（叠加路线不匹配）。

### 5.6 Sonic（附：许可红线核查）

```
git clone --depth 1 --filter=blob:none --no-checkout https://github.com/jixiaozhong/Sonic.git
→ exit=0, 2.38s, HEAD=fd7ad2ead7b92f7eb5dd18eb757fa2efdd905338, 35 files, 31.9KB
LICENSE 文件首行：Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International
HEAD https://huggingface.co/LeonJoe13/Sonic/resolve/main/Sonic/unet.pth → HTTP 200, content-length: 6303636358
python demo.py --help → ModuleNotFoundError: No module named 'sonic'
```
- README:32 明示 non-commercial；README:61–62 需 NVIDIA GPU、32G 单卡测试。结论：`BLOCKED_LICENSE`（叠加 `BLOCKED_GPU`）。

## 6. 本机 CPU 能否产出 1 分钟成片的估算依据

- **输出规格**：计划要求 55–65s、9:16 1080×1920；按 25fps 计，60s = **1,500 帧**（若 30fps 则 1,800 帧）。
- **本地已有 CPU 实测下限参考**：调研报告 L2 记录 `oaifaye/HeyGem12`（DINet，轻量口型，非本报告 B7 项目）在本机 16 线程 CPU 上 4s/100 帧耗时 199.39s（**1.55s/帧**，其中合成 157.1s），换算 60s/1500 帧约 **2,325s ≈ 38.8 分钟**，这还未含模型加载、权重下载、特征提取和视频编码，已接近/超过 40 分钟时间盒；而 B7 项目是 diffusion/UNet/视频扩散（MuseTalk 潜空间 inpainting、LatentSync SD、EchoMimic、Hallo/Hallo2、Sonic、Wan2.1 系等），单帧成本远高于 DINet，且多数没有验证过的 CPU 路径（LatentSync 直接写死 `cuda`，HyperLips 无 CUDA 直接 raise）。
- **权重下载硬下限**：实测 HF 速度 414,001 B/s；按 HF `usedStorage`：MuseTalk 6.34GB≈4.6h、LatentSync 8.97GB≈6.5h、Hallo 10.54GB≈7.6h、Hallo2 12.4GB≈8.9h、EchoMimic 31.69GB≈22.8h、HunyuanVideo-Avatar 75.21GB≈54.2h、Wan2.1-I2V-14B-720P 160.54GB≈115.7h。仅下载就无法在 40 分钟时间盒内完成；未下载权重，也就无法在本机验证任何 B7 项目的 1 分钟成片。
- **内存/显存约束**：本机总内存 16GB（空闲约 2.8GB），而 LatentSync 1.6 推理最低 18GB VRAM、HunyuanVideo-Avatar 最低 24GB（推荐 96GB）、Sonic 32GB、EchoMimic 系列 16–24GB、PersonaLive 12GB、JoyVASA 8GB；无 NVIDIA GPU 与 CUDA，显存条件全部不满足。
- **唯一 CPU 回退候选 SadTalker**：代码支持 `--cpu`，但需 Python3.11 + torch 2.8.0 + 多个依赖（本机未安装）和 >3.2GB 权重（仅下载约 2.2h），且未验证 CPU 1 分钟耗时；在本次 40 分钟时间盒内不可行，故不硬跑、不伪造结果。
- **结论**：**没有任何 B7 项目能在本机 CPU 上于本轮完成 1 分钟成片**。本轮唯一可用的 CPU 口型路线仍是已有基线/其他批次的 Wav2Lip ONNX、mowshon/lipsync、Rhubarb、HeyGem12（分别由 B0/B1/B6 处理，且部分有非商用许可红线），不在本任务范围内，本轮未新做。

## 7. 回滚 / 未合并说明

- 本任务**未修改任何产品代码/配置/默认路径**，未新增 provider/路由/UI，因此没有需要 revert 的功能提交；所有 22 个项目均未接入、未合并、未发布。
- 探测过程中未安装依赖、未下载模型权重、未克隆完整大仓库、未启动/停止 8130 本地服务、未触碰 Cloudflare/DNS/隧道/主数据。
- 临时目录 `%TEMP%\b7-probe`（浅克隆、原始 README/requirements/LICENSE 副本、HF API 原始 JSON）在汇总后已清理；仓库内仅保留 `docs/reports/integration/2026-12-31-gpu-blocked-report.md` 与 `docs/review/integration-2026-12-31/gpu-probe/` 小型证据日志（合计约 80KB，无权重/大文件/密钥）。
- 台账更新由 PM 执行：建议将 B7 行拆分为 22 个项目登记（或至少登记本表 10 个核心项目 + 高星补充项目），状态记为 `BLOCKED`（结论见上表），在「失败/回滚记录」中登记：
  - HyperLips：权重不可得 + 无 LICENSE + CUDA 硬编码（详见 deepdive 与本报告）；
  - Sonic：CC BY-NC-SA 4.0 非商用许可；
  - V-Express：模型权重仅非商用研究；
  - HunyuanVideo-Avatar / Duix-Avatar：社区许可（地区/MAU/商业条款）；
  - 其余：无 NVIDIA GPU/CUDA 且权重体积/下载时间/显存不满足（详见上表），其中 SadTalker 为 `NOT_FEASIBLE_CPU`（有 `--cpu` 但时间盒内不可行）；
  - 证据链接：本报告与 `docs/review/integration-2026-12-31/gpu-probe/`。

## 8. 可重试路线（若后续提供资源）

1. **优先 GPU 路线（按性价比/许可）**：
   - 首选 `MuseTalk`（MIT 代码，权重可商用但需 HDTF 商用澄清，≥8–12GB VRAM，CUDA 11.8，约 7GB 权重）——先做 4s 小样再 60s；
   - 次选 `LatentSync`（Apache-2.0 代码，1.6 需 ≥18GB VRAM，约 9GB 权重，离线高保真）；
   - 再评估 `SadTalker`（Apache-2.0，权重 GitHub Releases 可达，GPU 8GB+；或另立长时 CPU 实验）、`EchoMimicV2`（Apache-2.0，V100 16G/4090D 24G 已测，10.4GB 权重）。
2. **需先解决许可再考虑**：Sonic（非商用→需授权）、V-Express（模型权重非商用→需授权）、HyperLips（无 LICENSE + 权重不可得）、HunyuanVideo-Avatar/Duix-Avatar（社区许可法务审查）。
3. **其他前置条件**：提供 ≥12–16GB VRAM 的 NVIDIA GPU（Hunyuan/FantasyTalking/OmniAvatar 14B 需 24–48GB+）、对应 CUDA 驱动、充足磁盘与下载时间（建议离线/高速网络镜像权重并校验 SHA256）、以及许可审查结论；满足后再按统一门禁做 1 分钟成片→测试→UI 验收，通过才提交，否则继续回滚记录。

## 9. 局限与未验证项（如实声明）

- 未下载任何模型权重（包括 HF/Google Drive/百度网盘），未运行任何 B7 模型推理；权重 `HEAD` 200 仅证明 URL 可达，不代表已下载/完整/校验通过；`content-length` 来自 HEAD/API。
- 未安装 B7 所需 Python 依赖（torch/CUDA/diffusers 等），未尝试在默认 Python 3.13 安装；入口 `--help` 失败均为当前环境缺依赖/拷贝路径导致，不代表代码本身语法错误（`py_compile` 均通过）。
- 未验证 Google Drive 文件的实际直链下载（仅确认分享页 HTML 200 与 title），未验证百度网盘登录/客户端下载；HyperLips 结论基于 `docs/research/2026-12-28-hyperlips-deepdive.md` 与今日重测（HEAD/无 LICENSE/百度 title）。
- README 行号基于 2026-12-31 当日仓库 HEAD 拉取的原文，上游后续改动可能导致行号变化；仓库 HEAD 见 `git-heads.json`。
- 未在 GPU 上验证任何模型的质量/耗时/显存，报告中的 GPU 显存/版本要求来自 README/requirements 原文与调研报告；未编造实测数字。
- 未执行 1 分钟 E2E 视频生成（无可用 GPU/权重/依赖）；B7 全部按失败/阻塞登记，不进入产品默认路径。

## 附录 A：证据文件清单（`docs/review/integration-2026-12-31/gpu-probe/`）

| 文件 | 内容 |
| --- | --- |
| `system-probe.txt` | 系统环境实测（OS/CPU/RAM/GPU/WMI/nvidia-smi/Python/torch/磁盘/ffmpeg） |
| `github-meta.json` | 27 个仓库 gh API 元数据（stars、license、默认分支、size、pushed_at、archived、description） |
| `git-heads.json` | 22 个核心/补充仓库当日 `git ls-remote` HEAD |
| `repo-root-files.json` | 22 个仓库根目录文件列表、requirements/LICENSE 文件名 |
| `raw-fetch-log.json` | README/requirements/LICENSE 拉取 URL、HTTP 状态、字节数 |
| `raw-fetch-log.json` 对账 | `KlingAIResearch/LivePortrait` README 文件名大小写为 `readme.md`（单独补拉 200，21,614B） |
| `shallow-clone-log.json` | 5 个代表项目 blobless 浅克隆耗时/HEAD/文件数/大小 |
| `entry-device-checks.json` | 6 个入口脚本的设备/CUDA/CPU 代码检查匹配行 |
| `entry-probe.txt` | 已有 CPU venv 的 `py_compile` 与 `--help` 实测输出 |
| `hf-model-index.json` | 20 个 HF 模型 API 状态、gated、usedStorage、文件清单 |
| `weight-head-log.json` | 19 个 HF 关键权重 URL 的 HEAD HTTP 状态与 `content-length` |
| `external-source-probe.txt` | HF 4MB 测速、SadTalker Release/Drive、video-retalking Drive、Baidu、重定向/404 记录 |

## 附录 B：调研报告中其余高星 GPU-only 候选（本轮未单独复测）

以下来自 `docs/research/2026-12-25-lipsync-github-projects.md` §2（2026-12-25 快照）；按调研结论均为 GPU-only/需 CUDA 或额外条件，未列入本轮 22 项深测，建议 PM 在台账中按需补登记为 `BLOCKED_GPU`（或按各自许可/权重结论）：

| 项目 | stars | License | 路线/硬件（调研报告） | 本轮处理 |
| --- | ---: | --- | --- | --- |
| TMElyralab/MuseV | 2866 | NOASSERTION | 扩散视觉条件虚拟人视频（配合 MuseTalk）；HF 权重；仅 GPU | 未复测，调研 L0；按 GPU-only 登记 |
| warmshao/FasterLivePortrait | 1228 | NOASSERTION | LivePortrait 实时 ONNX/TensorRT 移植；GPU（CPU 未验证） | 未复测，调研 L1；按 GPU-only 登记 |
| yerfor/Real3DPortrait | 1083 | MIT | 3D 高斯/NeRF 说话头；公开权重；仅 GPU | 已取 gh 元数据；未复测，按 GPU-only 登记 |
| Francis-Rings/StableAvatar | 1280 | MIT | 视频扩散 Transformer 音频驱动；公开权重；仅 GPU | 已取 gh 元数据；未复测，按 GPU-only 登记 |
| yerfor/GeneFace | 2652 | MIT | NeRF+3DMM 音频驱动（每人训练）；公开；仅 GPU | 未复测，调研 L1；按 GPU-only 登记 |
| yerfor/GeneFacePlusPlus | 1804 | MIT | 3D 实时说话头（NeRF+3DMM）；仅 GPU | 未复测，调研 L1；按 GPU-only 登记 |
| ZiqiaoPeng/SyncTalk | 1620 | NOASSERTION | NeRF+3DMM 同步说话头；公开；仅 GPU | 未复测，调研 L1；按 GPU-only 登记 |
| ali-vilab/dreamtalk | 1788 | MIT | 扩散表情说话头；HF 权重；仅 GPU | 未复测，调研 L1；按 GPU-only 登记 |
| OpenTalker/StyleHEAT | 653 | MIT | StyleGAN 说话头；公开；仅 GPU | 未复测，调研 L1；按 GPU-only 登记 |
| adobe-research/MakeItTalk | 520 | NOASSERTION | 音频→关键点+渲染；CPU 可跑但慢、GPU 推荐；权重外部链接 | 未复测，调研 L0；许可/权重待核 |

> 注：以上附录 B 项目未执行本轮命令探测/权重 HEAD，结论仅引用调研报告快照，不作为本轮 22 项实测结论的一部分；本轮实测结论以 §4 表格与 `gpu-probe/` 日志为准。


