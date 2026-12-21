# 2026-12-21 Wav2Lip ONNX CPU 可行性实验（T-45 第一阶段）

- **日期**：2026-12-21
- **范围**：慢流程需求 PRD `docs/15-dynamic-avatar-animated-storyboard.md`（@ `26f5ecb`）第一阶段可行性验证：磁盘清理、权重可下载性、Python 3.11/ONNX Runtime CPU 依赖、真实最小推理、异常路径观察。**未实现 T-46/T-47/T-48/T-49/T-51，未改业务代码逻辑。**
- **环境**：服务器 `root@38.55.252.56`（`ser997268696569`，Linux 6.8，8 核 CPU / 16GB 内存 / 无 GPU）；容器 `devflow-ai-app`（`node:24-bookworm-slim` 系镜像，Python 3.11.2，FFmpeg 5.1.9，Pillow 9.4.0）。
- **执行方式**：通过 Orca 已配对远程终端在服务器上操作；推理使用基于 `devflow-ai-app:latest` 镜像的**临时容器 + 独立 `--target` 依赖目录**，不改线上运行容器镜像/配置。
- **结论**：**可行（技术闭环）**。8 核 CPU 上真实跑通「正脸照片 + 8 秒中文语音 → 口型同步视频」，30 秒成片口型阶段估算 **约 4.8–7.2 分钟（热缓存）/ 5.9–8.4 分钟（含首次冷启动开销）**，满足 PRD AC1「30 秒片 ≤10 分钟」目标；60 秒约 9.4–14.2 分钟（冷启动约 10.6–15.4 分钟），低于 20 分钟自动回退阈值。代价是上游权重为**非商用/研究许可且仓库无根 LICENSE**、依赖体积大（`pydeps` 773MB，权重 630MB）、首次运行有约 50–70 秒 Numba JIT 冷启动、前端检测不拒绝旋转/遮挡脸，需要自研 runner/校验与回退逻辑。详见各节。

---

## 1. 实验输入与边界

| 项 | 值 |
| --- | --- |
| 正脸照片 | `/root/data/devflow-ai/data/media/avatars/upload-7d58a02f.jpg`（线上已有上传头像，1152×1536 JPEG，复制到实验目录只读使用） |
| 主音频 | 8.000s 中文语音（从 `/root/data/devflow-ai/data/media/projects/prj_0212f0d7b9/voice.m4a` 只读截取 0–8s，转 16k 单声道 WAV；**未修改/删除项目 prj_0212f0d7b9**，实验目录副本不进 git） |
| 短音频 | 2.88s（现有 TTS `/root/data/devflow-ai/data/media/tts/f250a10cab6e8f2f.m4a`）与 2.000s（同源截取，异常用例用） |
| 权重目录 | `/root/data/devflow-ai/data/models/wav2lip-onnx-hq/`（挂载卷 `/app/data/models/...`，`data/` 在 `.gitignore` 中，不入 git） |
| 实验目录 | `/root/wav2lip-exp/`（仓库副本/脚本/日志/产物；用户照片与音频衍生帧**不入 git**） |
| 未触碰 | 未改 `devflow-ai` 业务代码与线上容器；未动根域、tunnel 配置、其他容器、数据卷、数据备份；实验用临时容器均已 `--rm`，结束确认无残留容器/进程，`devflow-ai-app` health=200、`healthy`。 |

---

## 2. 服务器磁盘清理（T-45 第一步）

### 2.1 清理前后 `df`

| 时点（+08:00） | `df -h /` | `df -B1 /` Used / Available |
| --- | --- | --- |
| 清理前 2026-12-21T16:36:10 | 155G / 151G 已用 / **4.7G 可用（97%）** | Used 161,265,451,008；Avail **5,021,843,456** |
| 清理后 2026-12-21T16:37:14 | 155G / 135G 已用 / **21G 可用（87%）** | Used 144,396,689,408；Avail **21,890,605,056** |

- `df -B1` 可用差值：**+16,868,761,600 字节（+15.71 GiB）**，立即达到 AC14「清理后可用 ≥10GB」。
- 清理命令与工具自报：
  - `docker builder prune -af` → `Total: 19.13GB`（删除 209 条 build cache，日志 `02a-builder-prune.txt`）
  - `docker image prune -af` → `Total reclaimed space: 1.213GB`（清掉未被任何容器引用的镜像，含 `devflow-ai-app:previous`；日志 `02b-image-prune.txt`）
  - 注：Docker 自报 19.13GB+1.213GB 为镜像层/构建缓存口径；`df` 立即观测到 +15.71GiB，两者口径不同，均按实测记录。
- `docker system df` 对比：

| 项 | 清理前 | 清理后 |
| --- | --- | --- |
| Images | 38 total / 31 active，33.51GB，reclaimable 1.21GB (3%) | 31 / 31，32.3GB，reclaimable 0B |
| Containers | 35 / 34 active，682.9MB | 35 / 34 active，682.9MB |
| Local Volumes | 18 / 17 active，1.216GB | 18 / 17 active，1.216GB（未动） |
| Build Cache | 209 / 0 active，19.13GB，reclaimable 15.57GB | **0** |

### 2.2 清理后线上运行确认

- `docker ps` 仍列出全部运行容器（含 `devflow-ai-app`、`aipm-app` 等 34 个运行中容器，无容器被删除/重启）。
- `curl http://127.0.0.1:8121/api/health` → **200**；`docker inspect -f '{{.State.Health.Status}}' devflow-ai-app` → **healthy**。
- 未删容器、数据卷、`data/backups` 与现有数据。

> 补充：实验进行到后期再次查看 `df -h /` 时曾出现 27G→39G 可用（非本实验显式删除操作，宿主侧另有空间释放/延迟回收，原因未查明）。本报告以清理步骤当场记录的前后快照（4.7G→21G）与 Docker 回收日志为准。

---

## 3. 权重可下载性、来源与 sha256

### 3.1 代码仓库

- 仓库：<https://github.com/instant-high/wav2lip-onnx-HQ>，`git clone --depth 1`，HEAD `35f25fe`（`Update README.md`）。
- 仓库**无根目录 LICENSE**；仅 `enhancers/Codeformer/LICENSE`、`enhancers/GFPGAN/LICENSE`、`enhancers/GPEN/LICENSE` 等子目录许可。README 说明模型来自 Wav2Lip 原版、SimSwap（人脸检测）、FaceID、BlendFace、Face-Upscalers-ONNX、facefusion-assets、resemble-denoise。
- 上游 Wav2Lip README 明确：代码/模型仅限个人、研究、学术用途；**任何商业用途被禁止**，商用需联系 Sync Labs（`rudrabha@synclabs.so` / `prajwal@synclabs.so`）或使用其商用 API。PRD §2.4 已知差距成立。

### 3.2 权重下载（Google Drive 文件夹 `wav2lip_onnx_models`）

- 文件夹：<https://drive.google.com/drive/folders/1BGl9bmMtlGEMx_wwKufJrZChFyqjnlsQ>
- 服务器可直连（`drive=200`）；用 `gdown 7.0.0` 下载，约 6.5–7 MB/s。**可下载性通过**，无需启用备选。

| 文件（来源 URL） | 字节数 | sha256 | 用途 |
| --- | ---: | --- | --- |
| `wav2lip_onnx_models.zip` — <https://drive.google.com/uc?id=1_l4QC2RJ9nXapSQRD61-Q4KbSApc53HM> | 270,887,899 | `288beeb3064ef660928f02c4b01821457bf5fc186517c328256c7a89dd1a8592` | 压缩包，含下方两个模型 |
| ↳ `wav2lip.onnx`（解压自 zip） | 145,175,572 | `5a19fe74e61afc1f95ad639c21f208b27e0075094e2bdbf8fc9726806ee95488` | **本次实测使用**（普通 Wav2Lip） |
| ↳ `wav2lip_gan.onnx`（解压自 zip） | 145,175,440 | `d31d22b9e175be65cc6ebf72c1798403267b4aba1ace8c87978d53269509ae30` | 可选（GAN 视觉质量版，未测速/未测画质） |
| `recognition.onnx` — <https://drive.google.com/uc?id=1MS7tuOk8kCNuuxz453M3dIZWoP8VECOb> | 96,095,343 | `6ef0de933121d149b1309debf2fda080edadfc81a6671fabef5adfa99c51ae1c` | 上游脚本必选（目标人脸特征选择） |
| `blendmasker.onnx` — <https://drive.google.com/uc?id=1ZMNjr1sf7H1FioxQLcpuqy6mJy6VDMKP> | 268,374,957 | `9f9423b4e7fd32c97e77b1f30242dc3772f3817dc4f0d14205dbfbff6852ef44` | 可选（仅 `--face_mask` 需要；本次未启用） |
| 仓库自带 `utils/scrfd_2.5g_bnkps.onnx` | 3,290,207 | `bc24bb349491481c3ca793cf89306723162c280cb284c5a5e49df3760bf5c2ce` | 必选人脸检测 |
| 仓库自带 `enhancers/RealEsrgan/clear_reality_x4.onnx` | 1,718,947 | `bbce9d5a653281cfae07788d620bd4ec45712709bdf6349a06a893159efd97ce` | 可选（`--frame_enhancer`，本次未启用） |

- **落盘**：全部复制到 `/root/data/devflow-ai/data/models/wav2lip-onnx-hq/`，并生成 `SHA256SUMS`；`du -sh` = **630M**。最小默认路径实际只需 `wav2lip.onnx` + `recognition.onnx` + `scrfd_2.5g_bnkps.onnx`（约 233MiB/244MB 量级）；PRD 原先按 ~173MB 预估偏小，全量下载（含可选模型）约 630M。
- 未下载/未验证备选 `Rudrabha/Wav2Lip` 原版 PyTorch 权重（主选已跑通；原版与主选同一 Wav2Lip 非商用许可，且 PyTorch CPU 更重，仅作为未来主选不可用时的兜底）。

---

## 4. 依赖安装与 Python 3.11 兼容性

### 4.1 安装方式

- `devflow-ai-app` 容器内 Python 3.11.2、pip 23.0.1、Pillow 9.4.0 已有；numpy/cv2/onnxruntime/librosa 初始全部缺失（实测 `import numpy` / `import onnxruntime` 均 `ModuleNotFoundError`）。
- 尝试 `python3 -m venv` 失败：镜像未安装 `python3.11-venv`（`ensurepip` 缺失）。
- 采用**临时容器 + 独立 target 目录**：以 `devflow-ai-app:latest` 临时容器运行
  `python3 -m pip install --break-system-packages --no-cache-dir --target /root/wav2lip-exp/pydeps ...`，运行时挂载该目录并通过 `PYTHONPATH=/root/wav2lip-exp/pydeps` 加载；未修改线上容器与镜像。
- **兼容性验证通过**：
  - 同一镜像临时容器：`onnxruntime 1.19.2`，providers `['AzureExecutionProvider', 'CPUExecutionProvider']`，device `CPU`；`numpy 1.26.4`、`cv2 4.10.0`、`librosa 0.10.2.post1`、`PIL 9.4.0`、`scipy 1.17.1`、`numba 0.68.1`、`soundfile 0.14.0` 均可导入。
  - **实际运行中的 `devflow-ai-app` 容器内**：临时 `docker cp` pydeps 到容器 `/tmp/wav2lip-pydeps-test`（13.4s），以 `docker exec -e PYTHONPATH=... python3 -c "import onnxruntime, numpy, cv2, librosa, PIL"` → **rc=0**，打印 `running_container_import_ok 1.19.2 ['AzureExecutionProvider','CPUExecutionProvider'] numpy 1.26.4 cv2 4.10.0 PIL 9.4.0`；随即 `rm -rf` 清理，确认 `/tmp` 无残留，容器基线仍无 numpy/onnxruntime，`/api/health` 200、healthy。证明依赖在真实容器 Python/glibc 环境可用，但正式接入需写入 Dockerfile（T-45）。

### 4.2 依赖清单（版本 / 来源 / 许可 / 体积）

来源：全部为 PyPI（pip 下载，Python 3.11 Linux x86_64 wheel/sdist）；安装于 `/root/wav2lip-exp/pydeps`，`du -sh` = **773MB**，共 **37** 个包（`10-meta.txt`）。

**直接依赖（本次显式安装）**

| 包 | 版本 | 许可（metadata） | 说明 |
| --- | --- | --- | --- |
| numpy | 1.26.4 | BSD-3-Clause（License 字段为完整 BSD 文本） | 数组/数值；锁 1.26 避开 numpy 2 与旧 libs 兼容问题 |
| onnxruntime | 1.19.2 | MIT | CPUExecutionProvider；上游 requirements 为 1.14.1，改用 1.19.2 适配 Python 3.11 并兼容模型 |
| opencv-python-headless | 4.10.0.84 | Apache 2.0 | 无 GUI 依赖，替代上游 `opencv-python==4.8.0.76` |
| librosa | 0.10.2.post1 | ISC | mel 频谱；引入 numba/llvmlite/scipy/sklearn 等重依赖 |
| tqdm | 4.66.5 | MPL-2.0 AND MIT | 进度条（可去，保留便于观察） |
| imutils | 0.5.4 | **UNKNOWN**（metadata 未声明） | 上游 requirements 遗留项；实测代码路径未 import，生产建议移除或先核实许可 |
| Pillow | 9.4.0 | HPND（PIL 许可） | 镜像已有，未重复安装 |

**传递依赖（37 包全量，来源均 PyPI）**

| 包 | 版本 | 许可 |
| --- | --- | --- |
| audioread | 3.1.0 | MIT |
| certifi | 2026.11.20 | MPL-2.0 |
| cffi | 2.1.1 | MIT-0 |
| charset-normalizer | 3.5.3 | MIT |
| cloudpickle | 3.1.3 | BSD-3-Clause |
| coloredlogs | 15.0.1 | MIT |
| decorator | 5.3.2 | BSD-2-Clause |
| flatbuffers | 26.12.11 | Apache 2.0 |
| humanfriendly | 10.1 | MIT |
| idna | 3.22 | BSD-3-Clause |
| joblib | 1.6.0 | BSD-3-Clause |
| lazy-loader | 0.6 | BSD-3-Clause |
| llvmlite | 0.50.0 | BSD-2-Clause AND Apache-2.0 WITH LLVM-exception |
| mpmath | 1.3.0 | BSD |
| msgpack | 1.2.4 | Apache-2.0 |
| narwhals | 2.31.0 | MIT |
| numba | 0.68.1 | BSD |
| packaging | 26.4 | Apache-2.0 OR BSD-2-Clause |
| platformdirs | 4.16.0 | MIT |
| pooch | 1.9.0 | BSD-3-Clause |
| protobuf | 7.37.1 | BSD-3-Clause |
| pycparser | 3.12 | BSD-3-Clause |
| requests | 2.34.2 | Apache-2.0 |
| scikit-learn | 1.9.1 | BSD-3-Clause |
| scipy | 1.17.1 | BSD-3-Clause（License 字段为完整 BSD 文本） |
| soundfile | 0.14.0 | BSD 3-Clause |
| soxr | 1.2.0 | LGPL-2.1-or-later |
| sympy | 1.14.0 | BSD |
| threadpoolctl | 3.8.0 | BSD-3-Clause |
| typing_extensions | 4.16.0 | PSF-2.0 |
| urllib3 | 2.8.1 | MIT |

- 体积 Top（`pydeps` 773MB）：llvmlite 173M、scipy 113M、sympy 80M、cv2 74M、opencv_python_headless.libs 63M、sklearn 51M、numpy 42M、onnxruntime 41M、numpy.libs 37M、numba 35M、scipy.libs 30M。
- 依赖风险：`soxr` 为 LGPL-2.1-or-later（动态库使用需保留许可与可替换性说明）；`imutils` 许可 metadata 缺失且未被测试路径使用；`librosa+numba+llvmlite+scipy+sklearn+soxr` 使依赖达 773MB，并带来首次 JIT 编译约 50–70s 冷启动。正式实现可评估用 numpy/scipy 自实现等价 mel 频谱以去掉 numba/llvmlite/sklearn 等（约可减 400MB+ 并消除冷启动）；本轮未改上游 `audio.py`。

### 4.3 上游代码在 Linux/无 GUI 环境的必要适配（仅在实验副本，未提交业务代码）

1. `inference_onnxModel.py` 在静态图分支仍调用 `cv2.selectROI` 交互框选裁剪/选脸，无 GUI 会失败；实验用 `headless_runner.py` 在导入前 monkeypatch `selectROI` 返回整图 ROI、`imshow/waitKey/destroyAllWindows/namedWindow` 为 no-op。
2. 上游 mux 命令硬编码 Windows `ffmpeg.exe`；Linux 下需用真实 `ffmpeg`（实验在临时容器创建 `/usr/local/bin/ffmpeg.exe -> /usr/bin/ffmpeg`）。
3. 上游使用小写 `temp/temp.wav`，而仓库只有大小写不敏感的 `Temp/`；Linux 需先 `mkdir temp`。
4. 上游人脸检测器与 faceID 识别器硬编码 `CUDAExecutionProvider`（`inference_onnxModel.py` 1 处、`faceID/faceID.py` 2 处）；实验副本改为 `CPUExecutionProvider`（diff 存服务器 `/root/wav2lip-exp/work-cpu-patches.diff`）。
5. `os.system('cls')` 在 Linux 仅打印 `sh: 1: cls: not found`，不影响结果。
6. 上游静态图自动置 `--static`，输出帧数由音频 mel chunks 决定：8s@25fps 产 197 帧（7.88s 视频流）+ 7.99s 音频容器，末尾约 0.11s 差异，正式管线需检查音画齐尾（或 `--pingpong`/补齐尾帧）。

---

## 5. 真实最小推理实验与性能外推

### 5.1 运行命令（临时容器）

```bash
docker run --rm --name wav2lip-exp-run --cpus 8 \
  -e PYTHONPATH=/root/wav2lip-exp/pydeps -e OMP_NUM_THREADS=8 \
  -v /root/wav2lip-exp:/root/wav2lip-exp \
  -v /root/data/devflow-ai/data/models:/root/data/devflow-ai/data/models:ro \
  --entrypoint /bin/bash devflow-ai-app:latest -lc '
    ln -sf /usr/bin/ffmpeg /usr/local/bin/ffmpeg.exe
    cd /root/wav2lip-exp/work
    exec /usr/bin/python3 /root/wav2lip-exp/headless_runner.py \
      --checkpoint_path checkpoints/wav2lip.onnx \
      --face /root/wav2lip-exp/inputs/face.jpg \
      --audio /root/wav2lip-exp/inputs/audio_8s.wav \
      --outfile /root/wav2lip-exp/results/timed_8s_wav2lip.mp4 \
      --fps 25 --pads 4 --face_mode 0
  '
```

### 5.2 实测汇总

| 运行 | 输入 | CPU 限额 | 输出帧 | 墙钟耗时 | 进程内耗时 | 说明 |
| --- | --- | --- | ---: | ---: | ---: | --- |
| A 冷启动首次 | 8s 语音 | 8 核 | 197（7.88s，25fps，1152×1536） | **156,169 ms** | — | 首次运行触发 librosa/numba JIT 编译（写入 pydeps 的 46 个 `.nbc/.nbi` 缓存）；产物 `base_8s_wav2lip.mp4` |
| B 复跑（热缓存，带分阶段计时） | 8s 语音 | 8 核 | 197（同上） | **84,796 ms** | 82.628s（mux_done） | 产物 `timed_8s_wav2lip.mp4`；与 A 产物字节完全相同（sha256 `e500aa49…`） |
| C 复测短段 | 2.88s TTS | 8 核 | 70（2.90s，1152×1536） | 53,731 ms | 50.911s | 短任务启动摊销/宿主波动导致吞吐较低（1.79 it/s） |
| D 4 核限额复测 | 2.88s TTS | **4 核** | 70（2.90s，1152×1536） | 45,508 ms | 42.812s | 与线上 `devflow-ai-app` `--cpus 4.0` 对齐；未变慢（2.12 it/s），说明该模型主要是单线程/弱扩展，4 核限额可接受（仍建议单队列） |

- A 与 B 输出文件大小均为 **2,025,560 字节**、sha256 均为 `e500aa49145831e6c18e3398aeb1dd378dc6d28097b5ccd247f209ce4fee9a37`（确定性好）。
- `ffprobe`（输出 B）：视频 `mpeg4` 1152×1536，`25 fps`，197 帧；音频 `mp3` 44.1kHz 立体声 128kbps，307 帧；容器时长 `7.992993s`。
- 第 B 次分阶段计时（进程内，从 `[TIMING]` 日志）：

| 阶段 | 完成时刻(s) | 阶段耗时(s) |
| --- | ---: | ---: |
| 进程启动（含 numpy/cv2/librosa 导入、人脸检测器与 FaceID 识别器初始化） | 4.597 | 4.597 |
| 静态图裁剪 + 目标人脸首帧选择 | 4.917 | 0.320 |
| 音频 ffmpeg 抽取 + mel chunks 计算 | 7.627 | 2.710 |
| 静态图人脸检测（1 帧） | 7.898 | 0.271 |
| Wav2Lip ONNX 会话加载 | 9.389 | 1.491 |
| **推理循环（197 帧）** | 82.096 | **72.707**（0.369 s/帧，**2.71 it/s**） |
| ffmpeg 封装输出 | 82.628 | 0.532 |
| 容器启动/退出开销（墙钟 84.796 - 进程内 82.628） | — | 2.168 |

- 冷启动差异：A 比 B 慢 **71.4s**，主要是首次 librosa→numba JIT 编译（pydeps 下生成 46 个缓存文件；后续运行复用后消失）。若容器可持久运行（Docker 容器内同一 `pydeps` 挂载/层保留缓存），该开销只发生一次；若每次新建容器且 pydeps 只读/无缓存，则每次任务都需付出。
- 推理期间 CPU 使用约 200%（1 个主线程近满载 + ORT 工作线程少量活动），不是 8 核线性加速；`--cpus 4` 与新版本 ORT 多线程无收益。

### 5.3 30s / 60s 外推（对照 PRD 预算）

外推模型：`耗时 ≈ 固定开销(准备+封装) + 输出帧数 × 每帧耗时`；输出帧数 = 时长 × 25fps。以下同时给保守上界（按 A 冷启动整体线性放大）与分阶段模型：

| 场景 | 每帧耗时 / 帧率 | 30s（750 帧）口型阶段 | 60s（1500 帧）口型阶段 |
| --- | --- | ---: | ---: |
| 热缓存，B（8s 实测 2.71 it/s） | 0.369 s / 帧 | **~4.8 分钟**（286.7s + 容器开销） | **~9.4 分钟**（563.6s） |
| 4 核限额，D（2.12 it/s） | 0.472 s / 帧 | **~6.1 分钟**（364s） | **~12.0 分钟**（719s） |
| 最慢短段观测，C（1.79 it/s） | 0.559 s / 帧 | **~7.2 分钟**（431s） | **~14.2 分钟**（850s） |
| 以上再叠加首次冷启动固定额外 +71s | — | **~6.0–8.4 分钟** | **~10.6–15.4 分钟** |
| 极端保守：按 A 冷启动整体线性放大（不拆固定开销） | — | **~9.9 分钟** | **~19.8 分钟** |

- 对照 PRD AC1：**30 秒片口型阶段 ≤10 分钟** → 所有实测外推均满足；即使极端保守的冷启动线性放大也约 9.9 分钟。**>20 分钟自动回退**：60 秒冷启动极端线性放大 19.8 分钟贴近但未越线，分阶段模型 10.6–15.4 分钟，均满足；仍必须保留 20 分钟超时自动回退。
- 对照 PRD AC15：30 秒成片总耗时 ≤12 分钟 / 60 秒 ≤25 分钟。口型阶段按 4.8–8.4 分钟（30s）/ 9.4–15.4 分钟（60s）估算，留给配音、分镜动效、合成等阶段约 3.6–7.2 分钟（30s）/ 9.6–15.6 分钟（60s）；需在 T-46/T-50 用完整 E2E 实测确认，并优先做缓存与参数优化。
- 缓存/优化建议（用于 T-46）：① 同一照片+音轨+参数缓存口型结果（PRD AC3）；② 容器/镜像预热 numba 缓存或去掉 librosa/numba 依赖；③ 限制 25fps、头像裁剪到实际显示尺寸（避免 1152×1536 全幅反复 warp/blend）；④ 单队列执行口型任务，避免并发抢 CPU；⑤ 20 分钟硬超时 + 失败回退静态。

### 5.4 口型有效性与非静态证据（抽帧/帧差）

对实测输出 `base_8s_wav2lip.mp4` 做帧差分析（脚本 `08-analyze-output.py`，结果 JSON：`/root/wav2lip-exp/results/analysis-base.json`，抽帧拼图：`/root/wav2lip-exp/results/contact-sheet-base.png`，缓存小图 `...-small.jpg`）：

| 指标 | 实测值 |
| --- | --- |
| 帧数 / fps / 分辨率 | 197 / 25.0 / 1152×1536（与输入照片同尺寸） |
| 相对首帧变化像素（灰度差 >20）的外接框 | `(x0=374, y0=851, x1=913, y1=1223)`（画面面积 11.33%，集中在面部下半/口颌区） |
| 检测到的人脸关键点（正脸参照） | 人脸 bbox `[164.3, 25.7, 949.9, 1241.1]`；5 点关键点中嘴部两点均值 **(565.7, 926.4)**，落在变化框内 |
| 启用帧（ROI 均值差 >0.5） | **196 / 197（99.5%）**，不是静态图 |
| 变化框内平均灰度差 / 最大灰度差 | 1.771 / 4.378（峰值在第 54 帧，t=2.16s；Top5 帧：f54 4.378、f53 4.292、f52 3.733、f139 3.600、f138 3.481） |
| 相邻帧运动均值（ROI） | 0.572 |
| 音频 RMS 包络均值 | 0.0291 |
| ROI 帧差 vs 音频 RMS 最佳相关 | **r = 0.489，滞后 2 帧（80ms）**（在 ±5 帧内搜索；ROI 相邻帧运动 r=0.406，变化像素比例 r=0.447） |

- 结论：输出视频绝大多数帧在口/颌区域发生随时间变化，变化区域与检测到的嘴部位置重合，且变化能量与语音 RMS 正相关（滞后 80ms），**不是静态帧或无效输出**。抽帧拼图已生成在服务器；由于测试素材是线上用户上传头像，**未将含人脸的图片提交到 git**。
- 局限：量化证据只证明「口型区域随语音运动」，不等于主观画质/自然度验收；T-46/T-50 仍需按 PRD AC1 人工抽检 ≥6 帧核对无明显错位，并确认 96×96 口型上采样到全幅后的清晰度可接受。

---

## 6. 异常路径观察

| 用例 | 输入 | 退出码 | 墙钟 | 行为/日志 |
| --- | --- | ---: | ---: | --- |
| 无脸图 | 768×1024 纯色几何图形 PNG + 2s 音频 | **1** | 6.807s | 上游 `select_specific_face` 抛 `AssertionError: No face detected`（`inference_onnxModel.py:152`），无输出文件。需在 provider 层捕获并回退静态。 |
| 旋转 85°（近似侧脸/极端歪头） | 原脸图旋转 85°（1632×1282）+ 2s 音频 | **0** | 33.047s | 检测器仍检出 1 脸（score 0.642，双眼连线倾角 **89.2°**，嘴点距 687px），上游不拒绝并生成 47 帧视频；帧差框覆盖 **98.59%** 画面（正脸为 11.33%），几乎整幅都在变化，属失配/伪影，不应作为有效口型输出。 |
| 旋转 60° | 原脸图旋转 60°（1908×1766）+ 2s 音频 | **0** | 42.760s | 检出 1 脸（score 0.658，眼线倾角 **65.9°**，嘴点距 406.5px），仍生成 47 帧；帧差框覆盖 **75.25%** 画面，同样失配。 |
| 半脸遮挡（右侧 44% 覆盖，侧脸近似） | 遮挡右半脸图（1152×1536）+ 2s 音频 | **0** | 27.510s | 检出 1 脸（score 0.638，眼线倾角 3.0°，嘴点距 233.9px vs 正常 300.4px），仍生成 47 帧视频（366,371 字节），**未自动拒绝**；画质风险未人工抽检，集成时需作为低质量/侧脸近似处理。 |
| 缺失权重 | `--checkpoint_path checkpoints/missing.onnx` + 2s 音频 | **1** | 12.538s | 在准备完音频/人脸后 `load_model` 才失败：`onnxruntime ... NoSuchFile: Load model ... missing.onnx failed`；需在启动前校验权重存在与 sha256，避免浪费 12.5s。 |
| 当前运行容器缺依赖 | 直接 `docker exec devflow-ai-app python3 -c "import numpy/onnxruntime"` | 1 | <1s | `ModuleNotFoundError: No module named 'numpy'` / `onnxruntime`；上线前必须在健康检查/任务入口做就绪门禁（否则直接调用会异常）。 |

**检测器置信/几何指标（`12-validate-faces.py`，`det_thresh=0.3`）**

| 输入 | 检出脸数 | score | 双眼连线倾角 | 嘴点距(px) |
| --- | ---: | ---: | ---: | ---: |
| face.jpg（正脸） | 1 | 0.833 | 0.4° | 300.4 |
| face_half.jpg（半脸） | 1 | 0.638 | 3.0° | 233.9 |
| face_rot60.jpg | 1 | 0.658 | 65.9° | 406.5 |
| face_rot85.jpg | 1 | 0.642 | 89.2° | 687.2 |
| no_face.png | 0 | — | — | — |

**回退设计建议**：provider 在启动推理前做 ①依赖可导入性与模型文件/sha256 校验；②人脸预检（必须恰好 1 脸、score ≥0.5、双眼连线倾角 ≤15°、嘴/眼关键点距离比在正常范围，拒绝旋转/侧脸/无脸）；③对半脸/遮挡等低质量图给出告警或降级（可用额外关键点可见性/对称性检查，或至少在 UI 提示上传正脸清晰照）；④子进程超时（20 分钟）+ 非零退出码/无输出/时长不符均捕获，写 job 日志 `warn` 并回退静态，不阻塞出片。上游脚本自身不会做这些保护（无脸直接异常，旋转/半脸会产出坏结果）。

---

## 7. 建议配置（fps / 输出尺寸 / 人脸裁剪 / 运行参数）

| 项 | 建议 | 依据 |
| --- | --- | --- |
| fps | **25fps**（与实测一致；上游默认 25） | 8s 音频产生 197 帧；30fps 会使帧数+20%，耗时同比上升；如需 30fps 成片可在合成阶段补帧/重采样。 |
| 输出尺寸 | 实测源图 1152×1536（1.77MP）全幅输出；建议按最终显示用途裁剪：PiP 480×640 即可，全屏主播 720×960～1080×1920；避免把 1152×1536 全幅反复 warp/blend | 变化区域仅占画面 11.33%（外接框 539×372），绝大部分计算花在全幅合成；降分辨率可显著省时（上游支持 `--resize_factor`，本轮未单独测速，需在 T-46 复测画质）。 |
| 人脸裁剪 | 去掉交互 `selectROI`，自动检测整图人脸并按上游对齐裁剪；`--pads 4`、`--face_mode 0` 实测可用 | 静态图分支只需首帧选脸；`pads` 可调 0–15 微调嘴位；`face_mode 0` 为矩形裁剪，实测通过。 |
| 模型 | `checkpoints/wav2lip.onnx`（普通版，实测通过）；`wav2lip_gan.onnx` 仅作可选画质对比 | 两模型体积相同，未测 GAN 速度/画质；避免同时加载。 |
| 增强/降噪/遮罩 | **关闭**：`--enhancer none`（默认）、`--frame_enhancer`、`--face_mask`、`--face_occluder`、`--denoise` 全部不启用 | 会额外加载 100–268MB 模型并增加 CPU 耗时；默认路径仅需 3 个 ONNX（wav2lip + recognition + scrfd）。 |
| 封装 | 实验沿用上游 mp4v 中间视频 + 拷贝视频 + MP3 音频；正式实现建议只取生成帧/视频流，由现有 FFmpeg 管线统一编码 H.264/yuv420p 并处理音画齐尾 | 上游 mux 硬编码 `ffmpeg.exe`，且 8s 输出视频流 7.88s、音频 7.99s。 |
| 缓存 | 以「照片 sha256 + 音频 sha256 + 模型版本/参数（fps/pads/face_mode/resize_factor）」为 key 缓存口型阶段产物 | PRD AC3；同输入两次实测输出字节级一致（确定性）。 |
| 并发与超时 | 单队列执行口型阶段；硬超时 20 分钟；记录 prepare/loop/mux 阶段耗时与失败原因 | 8 核占 4 核限额也可接受，但并发会拉长；超时回退静态满足 AC1/AC2。 |
| 依赖与镜像 | Dockerfile 增加 Python 3.11 依赖层（`python3-venv` 或 `pip --target` + `PYTHONPATH`），锁定版本；不要运行时在线下载；权重放挂载卷 `data/models/` 并校验 sha256；`data/` 不入 git | 当前容器无 numpy/onnxruntime；`python3 -m venv` 缺 ensurepip；挂载卷 `data/` 已被 `.gitignore` 忽略。 |

---

## 8. 风险与备选方案

1. **许可风险（最高）**：`instant-high/wav2lip-onnx-HQ` 无根 LICENSE；Wav2Lip 权重为非商用/研究许可（原版 README 明确禁止商用）。本轮只可定位为**内测/演示/技术闭环**，不得进入对外商用发布包。正式商用前二选一：取得 Sync Labs 授权/接入其商业 API，或升级 GPU（≥8GB VRAM、≥10GB 磁盘）改用 MuseTalk（MIT）/ LatentSync（Apache-2.0）。
2. **性能与冷启动波动**：4 次实测每帧 0.369–0.559s（差 ~50%），首次冷启动额外约 70s（Numba JIT），极端保守线性外推 30s≈9.9 分钟、60s≈19.8 分钟贴近阈值。缓解：预热/持久化缓存、去掉 librosa+numba（自算 mel 或预生成）、按显示尺寸裁剪输出、结果缓存、单队列、20 分钟硬超时回退。
3. **输出质量**：模型口型分辨率为 96×96 再贴回原图，输入 1152×1536 时上采样清晰度有限；极端角度/遮挡/眼镜反光可能画质下降。本轮只量化确认口型区域随语音变化（r≈0.49，峰值在 t=2.16s），**主观画质与精确音画同步需按 AC1 人工抽检**；建议产品提示上传正脸清晰照并允许关闭口型。
4. **上游维护性/无根许可**：上游代码含 Windows/GUI 假设且无根许可；T-45 应封装自有 runner（不直接暴露上游 CLI），固化 CPU provider、无头 ROI、临时目录、Linux ffmpeg 调用，并锁定来源/sha256；若后续上游不可用，备选 `Rudrabha/Wav2Lip` 原版 CPU（同许可限制、PyTorch 更重）。
5. **依赖体积与许可**：pydeps 773MB（含 llvmlite/scipy/sklearn 等）会增大镜像；`soxr` 为 LGPL-2.1-or-later，`imutils` metadata 许可 UNKNOWN 且未在路径使用，建议 T-45 增缺或替换时逐项登记 `THIRD_PARTY_NOTICES.md`/`docs/10-commercial-readiness.md`。
6. **磁盘**：清理后立即 21G 可用，装入权重 630M + pydeps 773M + 实验副本后仍安全（实验结束时宿主显示 27G→39G 可用）；正式镜像若把 pydeps 与权重都固化会占镜像层/卷空间，权重必须留在挂载卷。

---

## 9. 复现与证据位置（服务器 `/root/wav2lip-exp/`，均未入 git）

- 清理快照与日志（`/root/wav2lip-exp/` 根目录）：`01-before-cleanup.txt`、`02a-builder-prune.txt`、`02b-image-prune.txt`、`02-after-cleanup.txt`。
- 日志（`/root/wav2lip-exp/logs/`）：`01-inspect.txt`（环境/依赖初查）、`02-download-weights.txt`、`03-prep.txt`、`04-install-deps.txt`（venv 失败记录）、`04b-install-deps.txt`、`05-install-weights.txt`、`06-setup-work.txt`、`07-run-baseline.txt`（+`07-raw.log`）、`07b-run-timed.txt`（+`07b-raw.log`）、`08-analysis-run.txt`、`09-prep-anomaly.txt`、`09-anomaly-runs.txt`（+`anomaly-*-raw.log`）、`10-meta.txt`、`10-container-import.txt`、`10-short_288s_8core.txt`、`10-short_288s_4core.txt`、`11-extra-anomaly.txt`、`12-validate-faces.txt`、`13-final-inventory.txt`。
- 脚本：`scripts/`（`01-inspect.sh` … `13-final-inventory.sh`、`headless_runner.py`、`instrument.py`）；CPU provider 适配 diff：`work-cpu-patches.diff`。
- 实验副本：`wav2lip-onnx-HQ/`（上游克隆）、`work/`（CPU/无头适配副本，含 `temp/` 与 `__pycache__`）。
- 产物：`results/base_8s_wav2lip.mp4`、`results/timed_8s_wav2lip.mp4`（sha256 `e500aa49…`）、`results/short_288s_8core.mp4` / `short_288s_4core.mp4`、`results/anomaly_*.mp4`、`results/analysis-base.json`、`results/contact-sheet-base.png`（含测试者人脸，勿入 git）。
- 权重：`/root/data/devflow-ai/data/models/wav2lip-onnx-hq/`（含 `SHA256SUMS`，630M）。
- 依赖：`/root/wav2lip-exp/pydeps`（773M，37 包）。
- 注意：实验使用线上已有上传头像与项目音轨的只读副本；**未修改/删除项目 `prj_0212f0d7b9`**，未改业务代码、根域、tunnel 与其他容器；线上 `devflow-ai-app` 仍 `healthy`。

---

## 10. ADR 草案

口型同步 provider 选型 ADR 草案见 `docs/adr/0007-lip-sync-provider-wav2lip-onnx.md`（状态：草案/待协调者汇总，未实施）。核心建议：采用可插拔 `wav2lip-onnx` provider（`none` 回退），仅内测/演示；自研无头 runner + 人脸预检 + 权重 sha256 校验 + 20 分钟超时回退 + 结果缓存；正式商用前再按许可路径替换/授权或升级 GPU 方案。
