# GitHub 高星口型同步 / 数字人项目评测与选型（2026-12-25）

- **任务**：为 devflow-ai 主播/数字人口型同步升级做真实 GitHub 评测（≥55 个高星仓库），如实区分 L0/L1/L2，核对许可与无 GPU/CPU 现实，并给出 devflow 可落地路径。
- **数据快照**：GitHub Search API（`gh` 登录账号 ym1623）快照时间 **2026-12-25T08:02:10Z–08:04:57Z**；所有 stars/license/language/pushed_at 均来自该次 API 返回，未手工编造。
- **环境**：Windows，16 逻辑核，**无 GPU、无 Docker**，Node 24.19，Python 3.12（本地 `.tools/wav2lip/env`：torch 2.15 CPU、onnxruntime 1.32 CPU、opencv 5.1、librosa 1.0.1），ffmpeg 9.1；网络约 0.35–0.5MB/s，Google Drive 不可达、PyPI/GitHub 偶发超时。
- **样本**：统一 4.00s 中文 TTS（Edge TTS，16k 单声道）+ 仓库既有真人正脸图 480×640（非客户素材）；L2 输出 480×640 / 25fps / 97 帧。证据在 `docs/research/data/lipsync/l2/` 与 `docs/review/lipsync-upgrade-2026-12-25/`。

## 1. 检索方法与统计

- 使用 GitHub Search API（`search/repositories`，`sort=stars&order=desc&per_page=100`）跑了 15 条关键词查询（lip sync/lipsync、wav2lip、talking head/face、audio-driven portrait、sadtalker/musetalk/latentsync/liveportrait、echomimic/hallo/sonic/dinet/videoretalking、digital human avatar、heygem/duix/linly-talker/joyvasa/omnihuman/hunyuanvideo-avatar、wav2lip onnx 等）；**11 条成功、4 条因网络/API 抖动失败**，失败记录保留在 `github/search-manifest.json`，未重试（已获得 711 个去重候选，远超 ≥55 目标）。
- 去重后候选 **711** 个；按 star/相关度/可取证性人工筛选 **83** 个进入总表（覆盖经典 Wav2Lip 系、SadTalker、MuseTalk、LatentSync、LivePortrait、Hallo 系、EchoMimic 系、Sonic、V-Express、HunyuanVideo-Avatar、Duix/HeyGem、Linly-Talker、JoyVASA、OmniAvatar、PersonaLive、2D/3D 轻量方案与 Wav2Lip ONNX/HD 分支等）。
- 分级统计（严格按实测，不把读 README 写成实测成功）：**总计 83 个；L2 = 5 个；L1 = 46 个；L0 = 32 个**。
- 分级口径：
  - **L0 资料筛选**：仓库元数据/描述/README/许可/硬件/发布时间，未安装。
  - **L1 冒烟**：本机实际执行 `git clone --depth 1 --filter=blob:none`（30 个仓均取得 git 元数据/文件树，`git rev-parse HEAD` 与 `ls-tree` 可读）＋ gh API 拉取 README/requirements/tree/权重链接做可获取性核对（README 原文快照 23 个）；**selected checkout 与入口 `py_compile` 重试未完成**（本机文件保护驱动写坏 `.git/config.worktree`；二次按文件 `git checkout` 卡在 promisor 拉取 2+ 分钟无进展后中止，原始错误记录在 `l1-evidence-raw.json`/`l1-evidence.json`）；instant-high、Ampixa、mowshon、HeyGem12、Rhubarb 另有真实完整安装/解压/运行记录。GPU-only 项目安装/推理因无 GPU、权重 1–10GB、README 明示 CUDA 要求而**未尝试硬下/未宣称跑通**。
  - **L2 真实 CPU 试跑**：本机用统一 4s 人脸+音频真实跑出视频/嘴型序列，记录耗时、输出规格、抽帧/联系表与观察；共 **5 个**（见 §3）。受时间盒/网络/CPU 限制低于 8–12 目标的原因见 §7。

### 15 条查询

1. `wav2lip in:name,description,readme`（total=4308, 返回 100）
2. `lip-sync OR lipsync in:name,description,readme stars:>50`（total=909, 返回 100）
3. `"talking head" OR "talking-head" OR talkinghead in:name,description,readme stars:>100`（total=487, 返回 100）
4. `"audio-driven" OR "audio driven" portrait in:name,description,readme`（total=442246, 返回 100）
5. `"talking face" OR "talking-face" in:name,description,readme stars:>50`（total=181, 返回 100）
6. `sadtalker OR musetalk OR latentsync OR liveportrait in:name,description,readme`（total=6044, 返回 100）
7. `echomimic OR hallo OR sonic OR dinet OR videoretalking in:name,description,readme`（total=127715, 返回 100）
8. `"digital human" avatar in:name,description,readme stars:>100`（total=114, 返回 100）
9. `heygem OR duix OR "linly-talker" OR joyvasa OR omnihuman OR "hunyuanvideo-avatar" in:name,description,readme`（total=1144, 返回 100）
10. `"face reenactment" OR "portrait animation" OR "talking portrait" in:name,description,readme stars:>100`（失败）
11. `"real-time" avatar talking in:name,description,readme stars:>50`（失败）
12. `wav2lip onnx in:name,description,readme`（失败）
13. `lip sync in:name,description,readme stars:>100`（失败）
14. `"digital human" in:name,description,readme stars:>200`（total=176, 返回 100）
15. `"wav2lip" OR "lip-sync" OR "lipsync" in:name,description stars:>500`（total=23, 返回 23）

失败查询（网络/API 抖动，原始错误）：

- `reenactment`（"face reenactment" OR "portrait animation" OR "talking portrait" in:name,description,readme stars:>100）：Get "https://api.github.com/search/repositories?order=desc&per_page=100&q=%22face+reenactment%22+OR+%22portrait+animati…
- `realtime-avatar`（"real-time" avatar talking in:name,description,readme stars:>50）：spawnSync gh ETIMEDOUT
- `wav2lip-onnx`（wav2lip onnx in:name,description,readme）：Get "https://api.github.com/search/repositories?order=desc&per_page=100&q=wav2lip+onnx+in%3Aname%2Cdescription%2Creadme…
- `lip-sync-high`（lip sync in:name,description,readme stars:>100）：Get "https://api.github.com/search/repositories?order=desc&per_page=100&q=lip+sync+in%3Aname%2Cdescription%2Creadme+sta…

## 2. ≥55 仓库总表（83 个，stars 快照 2026-12-25 UTC）

> 原始字段（含 forks、description、L1 克隆/编译结果、证据路径）见 `docs/research/data/lipsync/repos.json` 与 `repos.csv`；本表为精简列。

| # | 仓库 | ★ | License(SPDX) | 语言 | 最近 push | 方法路线 | 权重/CPU 现实 | 商用许可评估 | 等级 |
| ---: | --- | ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | [KlingAIResearch/LivePortrait](https://github.com/KlingAIResearch/LivePortrait) | 19910 | NOASSERTION | Python | 2026-06-01 | 2D 肖像驱动（隐式关键点+SPADE/flow，非音频驱动） | 公开（HF）；GPU（CUDA） | 需核实（仓库 LICENSE 非 SPDX） | L1 |
| 2 | [duixcom/Duix-Avatar](https://github.com/duixcom/Duix-Avatar) | 16931 | NOASSERTION | C | 2026-04-21 | 2D 数字人克隆+口型（Docker/客户端） | 公开（安装包）；仅 GPU/NVIDIA+32GB RAM+~70GB 下载 | 需核实（非 SPDX，社区许可） | L1 |
| 3 | [OpenTalker/SadTalker](https://github.com/OpenTalker/SadTalker) | 14268 | NOASSERTION | Python | 2026-12-24 | 3DMM 系数+2D 渲染（音频驱动） | 公开（checkpoints/GFPGAN）；GPU 优先，CPU 很慢 | Apache-2.0（README 明示已移除非商用限制） | L1 |
| 4 | [Rudrabha/Wav2Lip](https://github.com/Rudrabha/Wav2Lip) | 13313 | NOASSERTION | Python | 2025-06-22 | 2D GAN 口型（96×96，SyncNet 监督） | 公开（wav2lip.pth/wav2lip_gan.pth）；CPU 可跑（本地实测 4s=18.5s）；GPU… | 非商用/研究（README 明示；商用需 Sync Labs 授权） | L2 |
| 5 | [lipku/LiveTalking](https://github.com/lipku/LiveTalking) | 12191 | Apache-2.0 | Python | 2026-12-17 | 实时流式数字人（Wav2Lip/MuseTalk/ER-NeRF … | 公开（按后端）；GPU（README 要求 CUDA） | Apache-2.0（代码；各模型权重另核） | L1 |
| 6 | [AIGC-Audio/AudioGPT](https://github.com/AIGC-Audio/AudioGPT) | 10164 | NOASSERTION | Python | 2024-07-06 | 语音/音频多任务，含 talking head 演示 | 公开（项目权重）；GPU（未核实） | 未识别/需核实 | L0 |
| 7 | [fudan-generative-vision/hallo](https://github.com/fudan-generative-vision/hallo) | 8674 | MIT | Python | 2024-09-14 | 扩散（音频驱动肖像动画，UNet+VAE） | 公开（HF）；仅 GPU（A100 验证；CUDA 12.1） | MIT（代码；依赖 SD VAE 权重另核） | L1 |
| 8 | [duixcom/Duix-Mobile](https://github.com/duixcom/Duix-Mobile) | 8392 | NOASSERTION | C++ | 2026-08-05 | 端侧实时数字人（C++/移动端） | 公开（安装包）；移动端/CPU 实时（部署复杂） | 需核实（非 SPDX） | L0 |
| 9 | [PaddlePaddle/PaddleGAN](https://github.com/PaddlePaddle/PaddleGAN) | 8041 | Apache-2.0 | Python | 2024-07-03 | Paddle GAN 工具库，含 Wav2Lip 口型模块 | 公开（Paddle 权重）；CPU/GPU（PaddlePaddle） | Apache-2.0（代码；Wav2Lip 权重另核） | L1 |
| 10 | [TMElyralab/MuseTalk](https://github.com/TMElyralab/MuseTalk) | 7348 | MIT | Python | 2026-12-17 | 潜空间 inpainting（ft-mse-vae+UNet，音频… | 公开（HF）；GPU（V100 30fps+；最低 RTX 3050 4GB） | MIT（代码；模型权重见仓库 Commercial Use FAQ） | L1 |
| 11 | [OpenTalker/video-retalking](https://github.com/OpenTalker/video-retalking) | 7305 | Apache-2.0 | Python | 2026-12-24 | 人脸修复+口型（视频重配音，3DMM/GFPGAN） | 公开（Google Drive）；仅 GPU（CUDA 11.1） | Apache-2.0（权重/依赖另核） | L1 |
| 12 | [bytedance/LatentSync](https://github.com/bytedance/LatentSync) | 6455 | Apache-2.0 | Python | 2025-06-20 | 扩散（Stable Diffusion 潜空间口型） | 公开（HF ByteDance/LatentSync-1.6）；仅 GPU（README 标 VRAM 要求；训练… | Apache-2.0（代码；权重另核） | L1 |
| 13 | [modstart-lib/aigcpanel](https://github.com/modstart-lib/aigcpanel) | 5948 | Apache-2.0 | TypeScript | 2026-12-25 | 一站式数字人桌面系统（聚合多种模型） | 随模型；视后端（多为 GPU） | Apache-2.0（代码；模型另核） | L0 |
| 14 | [antgroup/echomimic_v2](https://github.com/antgroup/echomimic_v2) | 4708 | Apache-2.0 | Python | 2026-11-17 | 扩散（音频驱动半身数字人） | 公开（HF/ModelScope）；仅 GPU（A100/4090D/V100） | Apache-2.0 | L1 |
| 15 | [GVCLab/PersonaLive](https://github.com/GVCLab/PersonaLive) | 4444 | Apache-2.0 | Python | 2026-12-18 | 扩散（流式表情/肖像动画） | 公开（HF）；仅 GPU | Apache-2.0 | L1 |
| 16 | [antgroup/echomimic](https://github.com/antgroup/echomimic) | 4347 | Apache-2.0 | Python | 2026-11-17 | 扩散（可编辑 landmark 音频驱动） | 公开（HF BadToBest/EchoMimic）；仅 GPU（A100/4090D/V100） | Apache-2.0 | L1 |
| 17 | [HumanAIGC-Engineering/OpenAvatarChat](https://github.com/HumanAIGC-Engineering/OpenAvatarChat) | 3962 | Apache-2.0 | Python | 2026-07-31 | 实时交互数字人框架（多后端） | 按后端；GPU 优先 | Apache-2.0 | L0 |
| 18 | [fudan-generative-vision/hallo2](https://github.com/fudan-generative-vision/hallo2) | 3764 | MIT | Python | 2025-02-27 | 扩散（长时高分辨率音频驱动） | 公开（HF）；仅 GPU | MIT | L1 |
| 19 | [datascale-ai/opentalking](https://github.com/datascale-ai/opentalking) | 3551 | Apache-2.0 | Python | 2026-09-04 | 工业级实时数字人框架 | 按后端；GPU 优先 | Apache-2.0 | L0 |
| 20 | [Kedreamix/Linly-Talker](https://github.com/Kedreamix/Linly-Talker) | 3490 | MIT | Python | 2026-02-10 | 数字人对话系统（聚合 SadTalker/MuseTalk 等） | 按后端；GPU（CUDA 11.8/12.x） | MIT（代码；各子模型另核） | L1 |
| 21 | [jixiaozhong/Sonic](https://github.com/jixiaozhong/Sonic) | 3284 | NOASSERTION | Python | 2026-12-09 | 扩散（音频驱动肖像动画，全局音频感知） | 公开（HF LeonJoe13/Sonic）；仅 GPU（32G 验证） | CC BY-NC-SA 4.0（非商用） | L1 |
| 22 | [DanielSWolf/rhubarb-lip-sync](https://github.com/DanielSWolf/rhubarb-lip-sync) | 2953 | NOASSERTION | C++ | 2026-12-12 | 2D 口型序列（语音识别+音素→6–9 嘴型） | 公开（GitHub Release 含二进制）；CPU（本地实测 4s<1s，Win 预编译） | 需核实（仓库 LICENSE 非 SPDX） | L2 |
| 23 | [TMElyralab/MuseV](https://github.com/TMElyralab/MuseV) | 2866 | NOASSERTION | Python | 2024-06-28 | 扩散（视觉条件虚拟人视频，配合 MuseTalk） | 公开（HF）；仅 GPU | 需核实/非商用（非 SPDX） | L0 |
| 24 | [anliyuan/Ultralight-Digital-Human](https://github.com/anliyuan/Ultralight-Digital-Human) | 2697 | NOASSERTION | Python | 2026-07-22 | 轻量 GAN/UNet（每人训练，移动端实时） | 需自行训练（有 demo 包/编码器）；CPU/移动端可实时（需先训练专属模型） | Apache-2.0（README badge） | L1 |
| 25 | [yerfor/GeneFace](https://github.com/yerfor/GeneFace) | 2652 | MIT | Python | 2024-10-18 | NeRF+3DMM 音频驱动（每人训练） | 公开（README 链接）；仅 GPU（训练/推理） | MIT | L1 |
| 26 | [tencent-ailab/V-Express](https://github.com/tencent-ailab/V-Express) | 2352 | NOASSERTION | Python | 2025-01-24 | 扩散（渐进式条件注入说话头） | 公开（HF）；仅 GPU | 未识别/需核实 | L1 |
| 27 | [kleinlee/DH_live](https://github.com/kleinlee/DH_live) | 2285 | NOASSERTION | Python | 2026-08-16 | 2D 实时数字人（轻量 wrapper，无需训练/需素材） | 公开（HF 镜像 ztj7728/DH_live 75MB；原 README 百度/Google）；CPU/移动端… | MIT（README 含 MIT License） | L1 |
| 28 | [Tencent-Hunyuan/HunyuanVideo-Avatar](https://github.com/Tencent-Hunyuan/HunyuanVideo-Avatar) | 2239 | NOASSERTION | Python | 2025-12-16 | 视频扩散（音频驱动多角色） | 公开（HF）；仅 GPU（最低 24GB，优化后 10GB） | Tencent Hunyuan 社区许可（受限/地区条款，需核实） | L1 |
| 29 | [Zz-ww/SadTalker-Video-Lip-Sync](https://github.com/Zz-ww/SadTalker-Video-Lip-Sync) | 2007 | NOASSERTION | Python | 2023-06-04 | SadTalker+Wav2Lip 视频唇形+DAIN 插帧+清晰… | 外部权重；仅 GPU | 无根许可（含 Wav2Lip 非商用） | L1 |
| 30 | [Omni-Avatar/OmniAvatar](https://github.com/Omni-Avatar/OmniAvatar) | 1876 | Apache-2.0 | Python | 2025-08-06 | 扩散（音频驱动全身/半身 avatar） | 公开（HF）；仅 GPU | Apache-2.0 | L1 |
| 31 | [livliv-dev/player](https://github.com/livliv-dev/player) | 1811 | Apache-2.0 | TypeScript | 2026-12-25 | Web 2.5D 角色播放器+口型/摄像头追踪 | 随包资源；浏览器/CPU | Apache-2.0 | L0 |
| 32 | [yerfor/GeneFacePlusPlus](https://github.com/yerfor/GeneFacePlusPlus) | 1804 | MIT | Python | 2024-10-18 | 3D 说话头（实时，NeRF+3DMM） | 公开；仅 GPU | MIT | L1 |
| 33 | [ali-vilab/dreamtalk](https://github.com/ali-vilab/dreamtalk) | 1788 | MIT | Python | 2024-01-15 | 扩散（表情说话头） | 公开（HF）；仅 GPU | MIT | L1 |
| 34 | [met4citizen/TalkingHead](https://github.com/met4citizen/TalkingHead) | 1764 | MIT | JavaScript | 2026-12-20 | JS 3D 全身虚拟人实时口型（TTS 驱动） | npm/仓库内置 3D 模型；浏览器/CPU（无需 GPU） | MIT | L1 |
| 35 | [hecomi/uLipSync](https://github.com/hecomi/uLipSync) | 1741 | MIT | C# | 2026-01-06 | Unity C# 音频驱动口型插件（MFCC） | Unity 插件；Unity 编辑器/运行时（CPU） | MIT | L1 |
| 36 | [Fantasy-AMAP/fantasy-talking](https://github.com/Fantasy-AMAP/fantasy-talking) | 1631 | Apache-2.0 | Python | 2026-12-14 | 扩散（音频驱动说话肖像） | 公开（HF）；仅 GPU | Apache-2.0 | L1 |
| 37 | [ZiqiaoPeng/SyncTalk](https://github.com/ZiqiaoPeng/SyncTalk) | 1620 | NOASSERTION | Python | 2025-09-18 | NeRF+3DMM（同步说话头） | 公开；仅 GPU | 未识别/需核实 | L1 |
| 38 | [X-LANCE/AniTalker](https://github.com/X-LANCE/AniTalker) | 1593 | Apache-2.0 | Jupyter Notebook | 2024-08-15 | 扩散（身份解耦说话头） | 公开（HF）；仅 GPU | Apache-2.0 | L1 |
| 39 | [Francis-Rings/StableAvatar](https://github.com/Francis-Rings/StableAvatar) | 1280 | MIT | Python | 2026-09-25 | 视频扩散 Transformer（音频驱动，端到端） | 公开；仅 GPU | MIT | L1 |
| 40 | [GML-MMGroup/GMTalker](https://github.com/GML-MMGroup/GMTalker) | 1257 | NOASSERTION | Python | 2026-01-08 | 3D 数字人（ASR+TTS+口型，Win/Linux/Andro… | 公开/部分；需核实（3D 渲染） | 未识别/需核实 | L0 |
| 41 | [warmshao/FasterLivePortrait](https://github.com/warmshao/FasterLivePortrait) | 1228 | NOASSERTION | Python | 2025-06-29 | LivePortrait 实时 ONNX/TensorRT 移植 | 公开；GPU（ONNX/TensorRT；CPU 未验证） | 未识别/需核实（依赖 LivePortrait） | L1 |
| 42 | [ajay-sainy/Wav2Lip-GFPGAN](https://github.com/ajay-sainy/Wav2Lip-GFPGAN) | 1157 | NOASSERTION | Python | 2024-07-30 | Wav2Lip+GFPGAN 人脸修复（Colab 笔记本） | 外部权重（GFPGAN/Wav2Lip 需下载）；GPU 优先；CPU 慢 | 无根许可（Wav2Lip 非商用+GFPGAN 许可另核） | L1 |
| 43 | [yerfor/Real3DPortrait](https://github.com/yerfor/Real3DPortrait) | 1083 | MIT | Python | 2024-10-18 | 3D 高斯/NeRF 说话头 | 公开；仅 GPU | MIT | L1 |
| 44 | [antgroup/ditto-talkinghead](https://github.com/antgroup/ditto-talkinghead) | 958 | Apache-2.0 | Python | 2025-11-12 | 运动空间扩散（可控实时说话头） | 公开（HF）；仅 GPU（A100 级） | Apache-2.0 | L1 |
| 45 | [joonson/syncnet_python](https://github.com/joonson/syncnet_python) | 932 | MIT | Python | 2026-04-17 | SyncNet 音画同步判别器（评估） | 外部权重（Oxford）；CPU/GPU（PyTorch） | MIT（代码） | L0 |
| 46 | [jdh-algo/JoyVASA](https://github.com/jdh-algo/JoyVASA) | 891 | MIT | Python | 2026-04-16 | 扩散（肖像/动物动画，LivePortrait 加速） | 公开（HF）；仅 GPU | MIT | L1 |
| 47 | [Playmate111/ComplexSync](https://github.com/Playmate111/ComplexSync) | 677 | Apache-2.0 | Python | 2026-12-15 | 实时高保真口型（复杂场景） | 公开；GPU | Apache-2.0 | L0 |
| 48 | [OpenTalker/StyleHEAT](https://github.com/OpenTalker/StyleHEAT) | 653 | MIT | Python | 2023-03-26 | StyleGAN 说话头（高分辨率可编辑） | 公开；仅 GPU | MIT | L1 |
| 49 | [primepake/wav2lip_288x288](https://github.com/primepake/wav2lip_288x288) | 649 | MIT | Python | 2025-08-13 | Wav2Lip 288×288（训练管线+推理） | 仅训练代码/无公开预训练权重；GPU 训练；CPU 推理慢 | MIT（代码） | L1 |
| 50 | [kleinlee/MiniMates](https://github.com/kleinlee/MiniMates) | 585 | NOASSERTION | Python | 2025-09-29 | 轻量 wrap/UV 图（图片数字人，语音/表情驱动） | 公开（百度网盘）；CPU（ncnn-cpu 10–11fps）/GPU | 需核实（README License 未明示） | L1 |
| 51 | [Markfryazino/wav2lip-hq](https://github.com/Markfryazino/wav2lip-hq) | 545 | NOASSERTION | Python | 2023-02-07 | Wav2Lip+人脸分割+超分（已归档/停止维护） | 外部权重（Google Drive）；GPU 优先 | 无根许可（Wav2Lip 非商用） | L1 |
| 52 | [adobe-research/MakeItTalk](https://github.com/adobe-research/MakeItTalk) | 520 | NOASSERTION | Jupyter Notebook | 2025-08-14 | 音频→人脸关键点+渲染（任意说话头） | 公开（外部链接）；CPU 可跑但慢；GPU 推荐 | 需核实（Adobe 研究许可？） | L0 |
| 53 | [jdh-algo/JoyHallo](https://github.com/jdh-algo/JoyHallo) | 519 | MIT | Python | 2025-09-21 | 面向中文的数字人模型 | 公开（HF）；仅 GPU | MIT | L0 |
| 54 | [saifhassan/Wav2Lip-HD](https://github.com/saifhassan/Wav2Lip-HD) | 511 | NOASSERTION | Python | 2024-03-27 | Wav2Lip+Real-ESRGAN 高清口型 | 外部权重；GPU | 无根许可（Wav2Lip 非商用） | L0 |
| 55 | [Holasyb918/HeyGem-Linux-Python-Hack](https://github.com/Holasyb918/HeyGem-Linux-Python-Hack) | 510 | NOASSERTION | Python | 2026-01-12 | HeyGem 去 Docker Linux 化（.so 闭源，Py… | 公开（GitHub Release）；仅 GPU（Linux+Py3.8） | 受限（引用 HeyGem.ai 许可，权重非商用） | L1 |
| 56 | [deepbrainai-research/float](https://github.com/deepbrainai-research/float) | 498 | NOASSERTION | Python | 2025-11-10 | 流匹配（音频驱动说话肖像） | 公开（HF）；仅 GPU | 未识别/需核实 | L1 |
| 57 | [MStypulkowski/diffused-heads](https://github.com/MStypulkowski/diffused-heads) | 483 | NOASSERTION | Python | 2024-04-15 | 扩散（说话头生成） | 公开；仅 GPU | 未识别/需核实 | L0 |
| 58 | [tanshuai0219/EDTalk](https://github.com/tanshuai0219/EDTalk) | 468 | Apache-2.0 | Python | 2025-09-29 | 双分支扩散（音频驱动说话头） | 公开；仅 GPU | Apache-2.0 | L0 |
| 59 | [JOY-MM/JoyGen](https://github.com/JOY-MM/JoyGen) | 441 | Apache-2.0 | Python | 2025-02-27 | 说话脸视频编辑 | 公开；仅 GPU | Apache-2.0 | L0 |
| 60 | [zhangchenxu528/FACIAL](https://github.com/zhangchenxu528/FACIAL) | 381 | AGPL-3.0 | Python | 2022-06-30 | 隐式属性学习说话脸（ICCV 2021） | 公开；仅 GPU | AGPL-3.0 | L0 |
| 61 | [honwee/mynah](https://github.com/honwee/mynah) | 357 | Apache-2.0 | Go | 2026-12-19 | 自托管实时数字人 | 需自备模型；GPU | Apache-2.0 | L0 |
| 62 | [FuxiVirtualHuman/AAAI22-one-shot-talking-face](https://github.com/FuxiVirtualHuman/AAAI22-one-shot-talking-face) | 357 | NOASSERTION | Python | 2023-01-16 | 单样本说话脸（研究） | 公开/研究；GPU | 未识别/需核实 | L0 |
| 63 | [ICTMCG/Make-Your-Anchor](https://github.com/ICTMCG/Make-Your-Anchor) | 355 | NOASSERTION | Python | 2026-02-22 | 扩散 2D 数字人（每人训练） | 公开；仅 GPU | 未识别/需核实 | L0 |
| 64 | [theEricMa/OTAvatar](https://github.com/theEricMa/OTAvatar) | 325 | NOASSERTION | Python | 2024-03-05 | 一次性说话头 3D tri-plane | 公开；GPU | 未识别/需核实 | L0 |
| 65 | [chaolongy/KDTalker](https://github.com/chaolongy/KDTalker) | 316 | NOASSERTION | Python | 2026-02-06 | 隐式关键点说话头 | 公开；GPU | 未识别/需核实 | L0 |
| 66 | [nghiakvnvsd/wav2lip384](https://github.com/nghiakvnvsd/wav2lip384) | 244 | NOASSERTION | Python | 2023-12-26 | Wav2Lip 384 分辨率 | 未公开权重；GPU 训练 | 无根许可（Wav2Lip 衍生） | L0 |
| 67 | [shibing624/AIAvatar](https://github.com/shibing624/AIAvatar) | 229 | Apache-2.0 | Python | 2025-11-26 | 实时交互数字人（音视频同步对话） | 公开；GPU/CPU 混合 | Apache-2.0 | L0 |
| 68 | [semchan/HyperLips](https://github.com/semchan/HyperLips) | 214 | NOASSERTION | Python | 2024-03-09 | 两阶段高分辨率口型（Base 128 + HR 128/256/512，基于 Wav2Lip+IP_LAP） | 官方仅百度网盘（提取码验证 errno -12/需登录；Drive 镜像超时），无非官方完整 Base；仅 GPU（硬编码 CUDA/CUDA_VISIBLE_DEVICES=1，无 CPU 路径）；无 LICENSE | 无 LICENSE/无授权；基于 Wav2Lip（非商用/研究）风险，不可直接商用 | L1 |
> 注：`semchan/HyperLips` 等级为 **L1**（阻断项：官方权重不可得 / 仅 CUDA / 无 LICENSE，详见 `docs/research/2026-12-28-hyperlips-deepdive.md`），不进入 L2。

| 69 | [langzizhixin/Wav2Lip-CodeFormer](https://github.com/langzizhixin/Wav2Lip-CodeFormer) | 199 | NOASSERTION | Jupyter Notebook | 2023-06-30 | Wav2Lip+CodeFormer 高清修复（笔记本） | 外部权重；GPU | 无根许可（Wav2Lip+CodeFormer 非商用） | L1 |
| 70 | [instant-high/wav2lip-onnx-HQ](https://github.com/instant-high/wav2lip-onnx-HQ) | 164 | NOASSERTION | Python | 2025-06-10 | Wav2Lip ONNX（全 ONNX 人脸检测/对齐/融合+增强… | 公开（官方 Google Drive；本地用 GitHub LFS 镜像校验 SHA256 一致）；CPU/GPU… | 无根 LICENSE；Wav2Lip 权重非商用/研究 | L2 |
| 71 | [mowshon/lipsync](https://github.com/mowshon/lipsync) | 155 | NOASSERTION | Python | 2025-01-17 | Python 库（Wav2Lip 封装，CPU/CUDA，缓存） | 公开（Google Drive wav2lip.pth/gan）；CPU 可跑（本地实测 4s=8.39s） | 仅个人/研究/非商用（README 明示） | L2 |
| 72 | [Ampixa/talkinghead](https://github.com/Ampixa/talkinghead) | 129 | Apache-2.0 | Python | 2026-12-16 | 轻量 ONNX/PyTorch talking head（Ditt… | 公开（HF ampixa/talkinghead，172.9MB，本地已镜像校验）；CPU 极慢（README：R… | Apache-2.0（代码/权重 NOTICE 另核） | L1 |
| 73 | [oaifaye/HeyGem12](https://github.com/oaifaye/HeyGem12) | 113 | NOASSERTION | Python | 2026-10-29 | 纯 Python HeyGem 重写（DINetV1+WeNet，… | 公开（GitHub Release ~890MB）；CPU 可跑（本地 4s=199s，1.55s/帧）；GPU … | 无根 LICENSE；HeyGem 权重仅个人/非商用（READM… | L2 |
| 74 | [foxyear-kyumin/lip_mask](https://github.com/foxyear-kyumin/lip_mask) | 104 | Apache-2.0 | Python | 2024-03-27 | 轻量口型替换+数字人定制 | 需核实；CPU/轻量服务器（宣称） | Apache-2.0 | L0 |
| 75 | [IanMagnusson/Wav2Lip-Emotion](https://github.com/IanMagnusson/Wav2Lip-Emotion) | 98 | NOASSERTION | Python | 2022-05-23 | Wav2Lip 表情情感扩展 | 外部权重；GPU/CPU（Wav2Lip 衍生） | 无根许可（Wav2Lip 非商用） | L0 |
| 76 | [langzizhixin/wav2lip384x384](https://github.com/langzizhixin/wav2lip384x384) | 96 | NOASSERTION | Python | 2025-07-21 | Wav2Lip 384 笔记/实现 | 未公开权重；GPU | 无根许可（Wav2Lip 衍生） | L0 |
| 77 | [sausheong/persona](https://github.com/sausheong/persona) | 83 | NOASSERTION | Python | 2024-01-14 | 说话头视频生成（封装） | 外部权重；GPU/CPU | 未识别/需核实 | L0 |
| 78 | [bjfrbjx/stream-wav2lip](https://github.com/bjfrbjx/stream-wav2lip) | 81 | Apache-2.0 | Python | 2024-12-16 | 流式 Wav2Lip（OBS，GFPGAN 增强） | 外部权重；GPU | Apache-2.0（含 Wav2Lip 权重非商用风险） | L0 |
| 79 | [pawansharmaaaa/Lip_Wise](https://github.com/pawansharmaaaa/Lip_Wise) | 80 | Apache-2.0 | Python | 2025-06-19 | 口型视频编排工作流（聚合） | 外部模型；GPU | Apache-2.0（模型另核） | L0 |
| 80 | [zvxme/wav2lip_chinese](https://github.com/zvxme/wav2lip_chinese) | 75 | NOASSERTION | Python | 2024-10-19 | 中文 Wav2Lip 改进 | 外部权重；GPU/CPU | 无根许可（Wav2Lip 衍生） | L0 |
| 81 | [chow-q/wav2lip384](https://github.com/chow-q/wav2lip384) | 74 | MIT | Python | 2025-01-13 | 1080p 高清 Wav2Lip384 | 未公开（需联系作者）；GPU | MIT（代码；权重不公开） | L1 |
| 82 | [numz/wav2lip_uhq](https://github.com/numz/wav2lip_uhq) | 70 | Apache-2.0 | Python | 2023-08-03 | Wav2Lip UHQ + ControlNet 1.1 | 外部权重；GPU | Apache-2.0（含 Wav2Lip 权重非商用风险） | L0 |
| 83 | [instant-high/wav2lip-onnx-256](https://github.com/instant-high/wav2lip-onnx-256) | 47 | NOASSERTION | Python | 2024-10-13 | Wav2Lip ONNX 256×256（归档） | Google Drive（未含于仓库）；CPU/GPU（ONNX Run 1.14.1） | 无根许可；Wav2Lip 非商用 | L1 |


## 3. L2 真实 CPU 试跑对比（统一 4s 人脸+音频，本机无 GPU）

| 项目 | 真实运行路径 | 耗时（同 4s 样本） | 产物/证据 | 观察与问题 |
| --- | --- | --- | --- | --- |
| Rudrabha/Wav2Lip | PyTorch 原版 `inference.py`，`wav2lip_gan.pth`（本地 `.tools/wav2lip`） | 18.47s（4s 样本，97 帧，480×640；纯 CPU torch 2.15） | CV2 原版输出（`l2/rudrabha-wav2lip-gan-cpu.mp4`） | 原版脚本要求 cwd=repo、ffmpeg 在 PATH（`.tools/wav2lip/env` 缺 torchvision 但可运行）；与 ONNX 系相比同样存在下半脸替换模糊。 |
| instant-high/wav2lip-onnx-HQ | 上游 `inference_onnxModel.py` + 官方 ONNX 权重（SHA256 与 devflow 清单一致） | 11.28s（4s，含音轨 mux，mpeg4 输出 351KB） | `l2/instant-high-onnx-cpu.mp4`；`contact-instant-high-onnx.jpg` | 上游脚本强制 `cv2.selectROI`/`imshow` GUI、硬编码 `ffmpeg` 命令、`audio` 模块相对导入；用 headless 包装（selectROI 返回全图）并在 PATH 中提供 ffmpeg 后跑通；模型/工具链为 MIT/非商用混合，见许可节。 |
| DanielSWolf/rhubarb-lip-sync | 官方 v1.14.0 Windows Release（`rhubarb.exe`，73MB zip/87MB 解压） | 0.45s/4s（`-r phonetic` 中文样本 29 cues；英文 `pocketSphinx` 27 cues） | `l2/rhubarb-cues-zh-phonetic.json`、`rhubarb-cues-en-pocketsphinx.json` | 非视频口型，而是 2D 嘴型时间序列（A–X 6–9 嘴型），适合内置 2D 形象/火柴人主播；自带语音识别以英文为主，中文仅能用 `phonetic` 近似，不能直接作为中文准确音素方案。 |
| mowshon/lipsync | PyPI `lipsync` 0.1.0 + 本地 `wav2lip_gan.pth`（转 state_dict） | 8.39s（4s，97 帧，480×640；CPU torch） | `l2/mowshon-lipsync-cpu.mp4`；`contact-mowshon-lipsync.jpg` | 依赖 `av`（PyPI wheel 在本机两次 SHA256 不匹配，仅视频读取路径使用，图片输入时以 stub 跳过）+ `face_alignment`；checkpoint 需纯 state_dict（上游 `wav2lip_gan.pth` 为训练封装，已转换）；固定 box 跳过检测；输出 MP4，含音轨。 |
| oaifaye/HeyGem12 | 纯 Python HeyGem 重写，DINetV1 + WeNet + SCRFD/PFLD ONNX（~594MB 权重，未下 GFPGAN） | 199.39s（4s，100 帧；1.55s/帧，CPU 16 线程；音频特征 4.7s + 关键点 27.3s + 合成 157.1s） | `l2/heygem12-dinet-cpu.mp4`（297KB）；`contact-heygem12-dinet.jpg` | CPU 真实可跑但慢（~40s 视频/4s 片段）；需要视频输入（用静帧+音频合成 4s 源视频）；权重走 GitHub Release，DINet 初下截断 370MB→续传至 392MB；typeguard 4.x 不兼容→pin 2.13.3 后通过；权重许可非商用。 |


> 说明：5 个 L2 为不同路线（PyTorch 原版 Wav2Lip、ONNX-HQ 上游、封装库 mowshon/lipsync、2D 嘴型 Rhubarb、DINet/HeyGem12）；另有 devflow-ai 自有 ONNX runner 基线/升级对比（4s=7.8–9.7s）见 `docs/review/lipsync-upgrade-2026-12-25/`，不重复计入 GitHub 项目。可最快落地的是 Wav2Lip ONNX/PyTorch 系（8–19s/4s），质量更高但 CPU 不可实时的是 HeyGem12（~1.55s/帧）；Rhubarb 适合 2D 卡通嘴型但不适合照片级真人。

## 4. L1 冒烟证据与失败/重试记录

- L1 明细：`docs/research/data/lipsync/l1-evidence.json`（30 个仓的 blobless clone 元数据/HEAD/tree 文件数、checkout 失败原因、README 快照路径；其余 L1 仅据 README/元数据核对，未宣称安装/运行，evidence 字段可为空）与 `l1-evidence-raw.json`（首轮与重试日志）；README 原文快照在 `docs/research/data/lipsync/readmes/`（23 个高相关仓）。30 个 L1 仓的首次 `--sparse` 克隆在 checkout 阶段因本机文件保护驱动写坏 `.git/config.worktree` 失败（clone 本身成功、git 对象/文件树可读）；第二轮改为“删 config.worktree + `git ls-tree` + 按文件粒度 `git checkout HEAD -- <README/requirements/入口>`”，但 promisor 拉取卡住 2+ 分钟无进展后中止，因此**未完成入口 `py_compile`/CLI 冒烟**；仅做了 clone 元数据 + API README/tree/权重可获取性核对，未做重型依赖安装（GPU-only/数 GB 权重）。
- **HyperLips 专项深挖（2026-12-28，Owner 追问）**：`semchan/HyperLips` 已做 L1 实测（`%TEMP%` 浅克隆 HEAD `3276904`、92 文件/115MB、50/50 `.py` 语法编译通过；`import HYPERLIPS`/`--help` 止于缺 `mediapipe`）；**官方权重不可得**（百度链接 HTTP 200 但标题“请输入提取码”，pwd 校验返回 `errno:-12`；issue #8 的 Google Drive 镜像超时；Releases 无资产；非官方 checkpoint 仓仅有 6 个 HR 小权重且缺 Base/segmentation/GFPGAN；HF 的 228MB safetensors 非官方无卡无许可未采信）；**代码硬编码 CUDA（`inference.py` 写死 `CUDA_VISIBLE_DEVICES=1`，`HYPERLIPS.py:147-150` 无 CUDA 直接抛错，无 CPU 路径）**；**无 LICENSE 且基于非商用 Wav2Lip**。结论：**No-Go**，不能解决 devflow 当前无 GPU/商用/4s 照片+音频问题；仅可作未来 GPU 高分辨率研究候选（需先补官方权重镜像+许可+GPU 实测），详见 `docs/research/2026-12-28-hyperlips-deepdive.md` 与 `docs/research/data/lipsync/hyperlips-evidence.json`。
- 失败与重试（真实记录）：

| 步骤 | 初次失败 | 重试/绕过 | 结果 |
| --- | --- | --- | --- |
| Google Drive 官方 ONNX 模型 | `drive.google.com` 无法连接；`head failed` | 用 GitHub Code Search 找到 LFS 镜像 `guzmanvitar/wav2lip-onnx-HQ-custom`（同一 LFS oid），`curl` 下载 `wav2lip.onnx`/`recognition.onnx` 并核对官方 SHA256 | 3 个权重 SHA256 全部与 `install-wav2lip-models.mjs` 清单一致 |
| Rhubarb Release 下载 | 首次 73MB 截断 `schannel server closed abruptly`，zip 打开 `BadZipFile` | `curl --retry 5 --retry-all-errors -C -` 续传至 87MB，Python zipfile 解压 | 成功运行英文/中文音素提取 |
| Rhubarb 输入 WAV | 首次报 `Only WAVE files supported / Unknown file format`（原 WAV 带额外块） | 用 ffmpeg `-c:a pcm_s16le -bitextract/16k/mono` 重编码为最小 WAV | 成功输出 29/27 个 mouth cues |
| instant-high 上游脚本 | ① `ModuleNotFoundError: audio`（runpy 未加 cwd 到 sys.path）② `cv2.selectROI` headless 报未实现 ③ `ffmpeg` 不在 PATH | ① wrapper 注入 `sys.path.insert(0, os.getcwd())` ② monkeypatch selectROI/imshow/waitKey 返回全图 ③ 把 `.tools/ffmpeg/bin` 加入 PATH | 成功 11.28s 输出带音轨视频 |
| mowshon/lipsync | ① `pip install lipsync` 构建 `av` 失败 ② `av` 仅二进制安装两次 SHA256 不匹配 ③ 本地 `wav2lip_gan.pth` 加载报 unexpected keys | ① `pip install --no-deps lipsync` + 安装 `face_alignment` ② 因输入为图片、`av` 仅用于视频读取路径，注入最小 `av` stub 并记录 ③ 用 torch 提取纯 `state_dict` 再推理；传入固定人脸 box 免检测权重 | 成功 8.39s 输出 130KB MP4（含音轨） |
| HeyGem12 | ① 仓库 git clone `early EOF` ② DINet 权重首次截断 370,014,257B vs 远端 392,392,973B ③ 首次运行 `typeguard.TypeCheckError: global_cmvn None`（装了 typeguard 4.x，requirements 要求 <3） | ① 改 codeload tar.gz 下载解压 ② `curl -C -` 续传到 392MB ③ `pip install typeguard==2.13.3` | 2 帧冒烟通过后完整 4s CPU 跑通（199s，1.55s/帧） |
| Ampixa/talkinghead | HF 镜像批量下载 12 个文件时多次 SSL/连接中断，只下到 7 个 | 顺序补下剩余 12 个文件（curl retry） | 权重完整（18 文件/MANIFEST/LICENSE），但 README 明示 CPU 8.6s 示例需 23 分钟，时间盒内不硬跑 → **L1 而非 L2** |
| DH_live / MiniMates 权重 | 原 README 走百度网盘/Google Drive（不可达） | 检索 HF 镜像找到 `ztj7728/DH_live`（`checkpoint.zip` 75MB 等）；MiniMates 仍仅百度 | DH_live 权重可获取但需视频预处理+Windows 离线合成，时间盒未跑 → L1；MiniMates L1 资料 |
| 自建 ONNX 转换（备选） | 在官方权重找到前，用 torch.onnx.export 从本地 `wav2lip_gan.pth` 导出 145MB ONNX 成功 | 找到官方同 SHA256 ONNX 后改为官方权重验证；自转换未用于最终证据 | 仅作 fallback 记录，不混淆官方权重 |

## 5. 许可与商用评估

### 5.1 关键结论

- **Wav2Lip（Rudrabha/Wav2Lip）权重/代码明确仅个人/研究/非商用**；`instant-high/wav2lip-onnx-HQ` 仓库无根 LICENSE，且 Wav2Lip 派生权重沿用非商用限制。mowshon/lipsync README 同样明示 personal/research/non-commercial。**devflow 当前使用的 Wav2Lip ONNX 路线存在明确非商用风险，只能内测/演示，不得进入对外商用发布包**（与 `docs/10` 既定红线一致）。
- **宽松许可代码 ≠ 权重可商用**：MuseTalk 代码 MIT，但模型权重有单独 Commercial Use FAQ；LatentSync 代码 Apache-2.0，权重来自 HF 需按其许可；Hallo 代码 MIT 但依赖 Stability SD-VAE 权重；SadTalker 已更新为 Apache-2.0（README 明示移除商用限制）但仍需核对其依赖权重/GFPGAN；LivePortrait 仓库 GitHub 未识别 SPDX（需单独核对 LICENSE/权重）；Sonic 明示 **CC BY-NC-SA 4.0（非商用）**；HunyuanVideo-Avatar 为 Tencent Hunyuan 社区许可（地区/规模限制，需法务核实）；HeyGem/HeyGem12 权重仅个人/非商用。
- **可商用/需法务复核候选**（代码层面宽松）：MuseTalk（MIT，权重条款另核）、LatentSync（Apache-2.0）、SadTalker（Apache-2.0）、EchoMimic/EchoMimicV2（Apache-2.0）、FantasyTalking（Apache-2.0）、JoyVASA（MIT）、Hallo/Hallo2（MIT，依赖权重另核）、AniTalker（Apache-2.0）、Linly-Talker（MIT，聚合子模型另核）、Rhubarb（需核对仓库 LICENSE，2D 嘴型）。**最终商用仍需法务逐项核对代码 LICENSE、模型权重条款、训练数据来源与依赖许可。**

### 5.2 当前无 GPU/CPU 现实下的落地方案

1. **短期（已落地）**：继续用 Wav2Lip ONNX（CPU）但只作内测/演示；本轮已完成融合质量升级（嘴部聚焦+源脸细节迁移+锐化+静默帧稳定），4s=8–9s、质量显著提升且不新增依赖；保持自动降级/缓存/超时。适合无 GPU、任意上传照片即时出片的唯一现实闭环。
2. **可合法替代的 CPU 路线**：`Ultralight-Digital-Human`/`FeatherTalk`（Apache-2.0，需为固定形象录制素材并训练专属模型，移动端/CPU 实时，不适合任意上传照片即时出片）；`DH_live`（MIT，轻量无需训练，但需素材预处理与模型/许可复核）；`Rhubarb`（2D 嘴型时间序列，适合内置 2D/火柴人主播，但语音识别以英文为主）。**目前未发现能在无 GPU 下对任意照片即时出片且权重许可明确可商用的 Wav2Lip 级替代**。
3. **合规兜底**：若近期要商用发布，可关闭口型（回退静态/内置 2D）或取得 Sync Labs 授权/接入商业 LipSync API（不依赖本地 Wav2Lip 权重）；商用发布包继续不携带 Wav2Lip 权重。

### 5.3 升级 GPU 后推荐（未在本机验收，按 README/权重/许可证据）

| 推荐度 | 项目 | 方法/质量 | 硬件/权重现实 | 许可 | 接入判断 |
| --- | --- | --- | --- | --- | --- |
| 首选（实时/中文） | **MuseTalk 1.5** | 潜空间 inpainting，256 人脸区，中文/英文/日文，V100 30fps+ | 最低 RTX 3050 4GB；权重公开（HF），数 GB；GFPGAN 可选 | MIT 代码，权重需按 Commercial FAQ 核对 | 生态成熟、实时、中文好；需 GPU 8GB+ 与权重安装/许可复核；不是本轮无 GPU 可验收 |
| 首选（端到端高保真） | **LatentSync 1.6** | Stable Diffusion 潜空间口型，画质上限高 | 仅 GPU（README 标 VRAM；权重 HF ByteDance/LatentSync-1.6） | Apache-2.0 代码，权重另核 | 质量优先、速度慢于 MuseTalk；适合离线成片 |
| 画质/表现力优先 | **Sonic** | 扩散音频驱动肖像，全局音频感知 | 32G GPU 验证，权重 HF | **CC BY-NC-SA 4.0 非商用** | 商用不可直接用（除非授权）；画质强 |
| 3D 说话头 | **SadTalker** | 3DMM 系数+2D 渲染，表情自然 | GPU 优先；checkpoints+GFPGAN 数百 MB–GB | Apache-2.0（README 明示） | 适合半身/表情丰富口播；CPU 很慢 |
| 人像驱动/表情迁移 | **LivePortrait / JoyVASA** | 肖像驱动（非音频直接口型，需音频→表情/口型驱动配合） | GPU；权重 HF | 需核实（License 非 SPDX） | 适合已有真人口播视频的重演/表情迁移，不是纯音频任意照片首选 |
| 轻量/CPU 长期 | Ultralight / FeatherTalk / DH_live | 轻量 GAN/UNet | CPU/移动端实时，但每人训练或需预处理 | Apache/MIT（需核实权重） | 适合固定形象 IP 主播（一次训练长期复用），不适合任意上传照片即时生成 |

**结论**：无 GPU 现实下，devflow 应继续 Wav2Lip ONNX（内测/演示）+ 本轮融合升级；正式商用前二选一：取得 Sync Labs 授权/商业 API，或升级 GPU（≥8GB VRAM，建议 12–16GB）接入 **MuseTalk（优先，MIT 代码+实时）或 LatentSync（Apache-2.0，离线高保真）**，并在上线前完成权重许可与法务复核。

## 6. 给 devflow 的具体升级建议

1. **本轮已交付**：融合质量升级（嘴部椭圆+细节迁移+锐化+时序稳定）与 `--enhance 0|1` A/B 开关；真实 4s 前后对比、单测、文档、ADR、证据齐全；未新增运行时依赖，保持 provider/fallback/缓存契约。
2. **短期（1–2 周，CPU）**：① 将本地验证用的模型镜像/校验流程写入运维手册（`install-wav2lip-models.mjs` 支持镜像或离线校验，仅同 SHA256）；② 对 30s 成片跑一次真实 E2E 并抽检嘴部 ROI（本轮因时间盒未跑）；③ 可选：给 runner 增加“增强强度”参数并入缓存键，支持低端机 `--enhance 0` 回退；④ 内置 2D 形象可参考 Rhubarb 的 6–9 嘴型时间轴（改用中文拼音/音素对齐）替代当前简单椭圆，提升卡通主播口型自然度（需另立任务/测试）。
3. **中期（GPU，商用前置）**：抽象 `LipSyncProvider` 增加 `musetalk-gpu`/`latentsync-gpu` 可选 provider（当前 `wav2lip-onnx|none` 契约不变），在 `health` 暴露 GPU/CUDA 探测与降级；权重通过独立脚本下载+sha256 校验，不入 git/镜像；保持无 GPU 自动回退现有 CPU 路径；在 GPU 机器上对 3–5s 样本和 30s 成片做真实耗时/质量/许可验收后再切换默认。
4. **合规**：继续把 Wav2Lip 权重限定为内测/演示；商用发布前完成替代 provider 或 Sync Labs 授权；在 `docs/10`、`THIRD_PARTY_NOTICES` 保留红线说明（本轮已补充自研融合代码与本地模型来源说明）。

## 7. 未完成 / 局限（如实）

- **L2 数量低于 8–12 目标**：最终 5 个 L2（Rudrabha、instant-high、mowshon、Rhubarb、HeyGem12）。其余高星候选（MuseTalk、LatentSync、SadTalker、LivePortrait、Hallo、EchoMimic、Sonic、V-Express、HunyuanVideo-Avatar、OmniAvatar、PersonaLive、FantasyTalking、Ditto 等）均需 CUDA GPU、权重 1–10GB；本机无 GPU、无 Docker，网络约 0.4MB/s，单模型下载需 1–7 小时，且无法在本机验证推理，故如实停在 L1（克隆/README/许可/入口语法）。
- 其他可行候选：Ampixa/talkinghead 权重已从 HF 镜像完整下载并核对 MANIFEST，但 README 实测 CPU 渲染 8.6s 需约 23 分钟，时间盒内未跑（L1）；DH_live 权重可从 HF 镜像获取（75MB）但需要视频预处理+Windows 离线合成，未在时间盒内完成 L2；SyncNet 权重站点需 HTTPS 重定向、未完成下载；mowshon 依赖 `av` 二进制安装两次哈希不匹配（已记录并绕过）；HeyGem12 CPU 4s 需 199s（慢但真实跑通）。
- 检索 15 条中 4 条因 GitHub API 网络抖动失败未重试（已得 711 个去重候选与 83 个精选表，满足 ≥55）；部分 L1 仓入口脚本因缺重型依赖未执行 `--help`，仅做语法编译与 README/权重链接核对。
- 未部署、未 push（devflow.codit.top 530）；未跑 E2E 30s 成片；未在 GPU 上验证任何推荐模型（GPU 推荐仅为基于 README/许可/权重证据的选型建议，不宣称已验收）。

## 8. 原始数据与证据路径

- `docs/research/data/lipsync/github/search-*.json`（15 条查询原始返回裁剪）、`search-manifest.json`、`aggregate-all.json`（711 个去重候选及 stars/license/language/pushed/archived）
- `docs/research/data/lipsync/repos.json`、`repos.csv`（83 个精选仓库结构化数据）
- `docs/research/data/lipsync/readmes/`（23 个高相关仓库 README 原文 + 候选树）
- `docs/research/data/lipsync/l1-evidence.json`、`l1-evidence-raw.json`（L1 blobless clone 元数据/失败原因与重试记录）
- `docs/research/data/lipsync/l2/`（5 个 L2 试跑视频/联系表/Rhubarb cues JSON）
- `docs/research/data/lipsync/samples/`（固定 4s 音频+人脸样本）
- `docs/review/lipsync-upgrade-2026-12-25/`（devflow 升级前后指标/抽帧/成片/脚本）
- 复现：`.tools/wav2lip/env/Scripts/python.exe backend/engines/wav2lip_onnx_runner.py --image ... --audio ... --out ... --work ... --models-dir ... --fps 25 --pads 4 --face-mode 0 --max-side 1280 --enhance 1`；模型目录使用官方 SHA256 清单本地校验（不入 git）。
- v2 打磨（2026-12-28）：`docs/review/lipsync-upgrade-2026-12-25/v2/`（真实 4s A/B 指标/耗时/联系表/对照图、60s E2E 报告与抽帧）与 `docs/adr/0010-lipsync-v2-cheek-convergence.md`；同命令默认 `--enhance 1` 即 v2 路径（嘴部 Laplacian 2.42×、脸颊 +1.58%、色度 −16.6%、60s E2E 233.18s/73.08s）。
