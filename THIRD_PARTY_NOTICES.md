# Third-Party Notices · VoiceStage 口播工场

- **适用范围**：`devflow-ai` 源码、Docker 镜像（`deploy/docker/Dockerfile`）与 Windows 便携单文件可执行（`scripts/build-portable.mjs`）
- **更新日期**：2026-12-31（T-72 新增 reveal.js 6.0.2 MIT 发行文件 vendor；此前 2026-12-21 T-45/T-47）
- **应用自身许可**：MIT（见仓库根目录 `LICENSE`）；完整第三方许可证文本位于 `licenses/` 目录。

## 1. 第三方组件与许可摘要

| 组件 | 用途 / 分发位置 | 许可证 | 许可文本 | 商业使用 |
| --- | --- | --- | --- | --- |
| Node.js（含其内嵌第三方组件） | 源码/便携运行时；Docker 基础镜像内置 | MIT 及其他开源许可（见全文） | `licenses/Node-MIT.txt` | 是 |
| FFmpeg（Debian `ffmpeg` 包） | Docker 镜像内视频合成/转码；便携版由用户首启从上游另行下载，不内嵌于 exe | GPL-2.0-or-later（Debian 构建） | `licenses/GPL-2.0.txt`；Docker `/app/licenses/debian/ffmpeg-copyright.txt` | 是（独立进程调用，未修改） |
| espeak-ng（Debian `espeak-ng` 包） | Docker 镜像内 Linux 本地离线 TTS 兜底（独立进程） | GPL-3.0-or-later | `licenses/GPL-3.0.txt`；Docker `/app/licenses/debian/espeak-ng-copyright.txt` | 是（独立进程调用，未修改） |
| edge-tts（PyPI 7.4.2） | Docker 镜像内默认在线 Edge TTS（独立 Python 进程） | LGPL-3.0-only AND MIT | `licenses/edge-tts-LICENSE.txt`、`licenses/LGPL-3.0.txt`、`licenses/GPL-3.0.txt` | 是（独立进程调用，未修改） |
| Python 3（Debian `python3`） | Docker 镜像内脚本引擎运行时 | PSF-2.0 | `licenses/Python-PSF-2.0.txt` | 是 |
| Pillow（Debian `python3-pil` / 本地 venv） | 手绘插图、动作条、素材、图文版 | MIT-CMU | `licenses/Pillow-MIT-CMU.txt` | 是 |
| numpy | 1.26.4（Docker 内置，口型同步/2D 动画/部分引擎；本地 venv 可选） | BSD-3-Clause | `licenses/numpy-BSD-3-Clause.txt` | 是 |
| onnxruntime | 1.19.2（Docker 内置，CPU 口型同步推理，`CPUExecutionProvider`） | MIT | `licenses/onnxruntime-MIT.txt` | 是 |
| opencv-python-headless | 4.10.0.84（Docker 内置，图像处理/人脸检测/融合） | Apache-2.0 | `licenses/opencv-Apache-2.0.txt` | 是 |
| librosa | 0.10.2.post1（Docker 内置，口型 mel 频谱） | ISC | `licenses/librosa-ISC.txt` | 是 |
| scipy | 传递依赖（librosa/scikit-learn，Docker 内置） | BSD-3-Clause | `licenses/scipy-BSD-3-Clause.txt` | 是 |
| soxr | 传递依赖（soundfile/librosa 重采样，Docker 内置动态库） | LGPL-2.1-or-later | `licenses/soxr-LGPL-2.1-or-later.txt` | 是（LGPL，可替换动态库，随附许可与来源说明） |
| pypinyin | 0.55.0（Docker 内置，2D 形象口型拼音） | MIT | `licenses/pypinyin-MIT.txt` | 是 |
| fonts-noto-cjk（Docker 内置） | 中文字幕/标题/插画字体 | SIL Open Font License 1.1 | `licenses/Noto-OFL-1.1.txt`；Docker `/app/licenses/debian/fonts-noto-cjk-copyright.txt` | 是 |
| fonts-arphic-ukai（Docker 内置） | 手绘中文标注字体 | Arphic Public License | Docker `/app/licenses/debian/fonts-arphic-ukai-copyright.txt` | 是 |
| fontconfig（Docker 内置） | 字体发现/回退 | MIT 风格（Debian copyright） | Docker `/app/licenses/debian/fontconfig-copyright.txt` | 是 |
| SQLite（Node 内置 `node:sqlite`） | 本地数据库 | Public Domain | 随 Node.js | 是 |
| Docker 基础镜像 `node:24-bookworm-slim` | 运行镜像基础（Debian 12 slim） | 各 Debian 包许可证 | Docker `/app/licenses/debian/` 与基础镜像 `/usr/share/doc` | 是 |
| postject 1.0.0-alpha.6（及其依赖 commander） | 仅构建期 devDependency（SEA 注入） | MIT | `node_modules/postject/LICENSE`（构建机）、`package-lock.json` | 是；不随运行时分发 |
| reveal.js 6.0.2（T-72） | `frontend/public/vendor/reveal/`（仅 MIT 发行文件 `reveal.js`、`reveal.css`、`reset.css` 与 `LICENSE`；本地 Chrome/Edge 无头截图渲染 PPT 分镜，不修改、不引入 CDN） | MIT | `licenses/reveal.js-MIT.txt`（与 `frontend/public/vendor/reveal/LICENSE` 相同） | 是（MIT，保留版权与许可声明） |
| Wav2Lip / `instant-high/wav2lip-onnx-HQ` 权重与代码 | 仅内测/演示口型同步 provider（T-45）；权重由运维从上游下载到 `data/models/wav2lip-onnx-hq/`（挂载卷，不入 git/镜像/便携包），代码未拷贝入仓库 | 上游仓库无根 LICENSE；Wav2Lip 原版权重/代码为非商用/研究许可（以官方为准） | 不包含（仅登记来源与固定 sha256；`scripts/install-wav2lip-models.mjs` 记录 manifest） | **禁止进入对外商用发布包**；正式商用需 Sync Labs 授权/接入其商业 API，或升级 GPU 改用 MuseTalk(MIT)/LatentSync(Apache-2.0) |

- 依赖传递包（pip 自动安装于 Docker 镜像 Python 环境）：numba（BSD-2-Clause）、llvmlite（Apache-2.0 WITH LLVM-exception）、scikit-learn/joblib/soundfile/pooch/lazy_loader/threadpoolctl/cloudpickle（BSD-3-Clause）、audioread（MIT）、decorator（BSD-2-Clause）、msgpack/flatbuffers/protobuf（Apache-2.0）、pycparser（BSD-3-Clause）、cffi（MIT-0）、coloredlogs/humanfriendly/platformdirs/narwhals（MIT）、requests（Apache-2.0）、urllib3（MIT）、idna（BSD-3-Clause）、certifi（MPL-2.0）、charset-normalizer（MIT）、typing_extensions（PSF-2.0）、sympy/mpmath（BSD）、packaging（Apache-2.0 OR BSD-2-Clause）、python-dateutil/six（Apache-2.0/BSD-3-Clause）等；完整 metadata 见镜像内 `site-packages/*.dist-info/METADATA`。唯一 copyleft 依赖为 soxr（LGPL-2.1-or-later，动态库未修改、可自行替换，已附全文与源码链接）。

## 2. 实际分发内容与许可文件位置

### Docker 镜像（`/app`）

- `/app/LICENSE`：本产品 MIT 许可。
- `/app/THIRD_PARTY_NOTICES.md`：本声明。
- `/app/licenses/`：`licenses/` 目录下全部许可证全文（Node、Python、Pillow、edge-tts、GPL-2.0、GPL-3.0、LGPL-3.0、OFL-1.1、numpy、onnxruntime、opencv、librosa、scipy、soxr、pypinyin 等）。
- `/app/licenses/debian/`：镜像构建时从 Debian 包复制的版权/许可证文件：
  - `ffmpeg-copyright.txt`、`python3-copyright.txt`、`python3-pil-copyright.txt`、`espeak-ng-copyright.txt`、`fonts-noto-cjk-copyright.txt`、`fonts-arphic-ukai-copyright.txt`、`fontconfig-copyright.txt`；
  - `GPL-2.0.txt`、`GPL-3.0.txt`、`LGPL-3.0.txt`（来自 `/usr/share/common-licenses`）。
- Dockerfile 在构建期执行 `test -s` 断言上述关键文件存在（含新增 `numpy/onnxruntime/opencv/librosa/scipy/soxr/pypinyin` 许可文本），缺失时镜像构建直接失败；`deploy.sh` 在容器启动后再次校验并记录文件数量。

### Windows 便携单文件可执行

- 构建脚本将 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/` 一并嵌入 SEA 资源包；首次运行解压到 `%USERPROFILE%\.devflow-ai\app-<hash>/`（含 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/`）。
- 同时构建脚本在输出目录（`dist/` 或 `--out` 指定目录）的 exe 同级复制 `LICENSE`、`THIRD_PARTY_NOTICES.md` 与 `licenses/` 目录，便于直接随包分发。
- 便携 exe 不内嵌 FFmpeg（首启由用户从上游下载到 `tools/ffmpeg`，属用户自行获取的独立程序，其许可与源码信息见上表/链接）、不内嵌 Python/Pillow/espeak-ng/字体（使用用户系统环境或用户自行安装的 Python + Pillow），但随附完整声明与许可证文本以便核对。

### 源码与构建机

- 仓库根目录 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`、`licenses/` 随源码分发。
- 构建期 `postject` 为 devDependency，`npm install` 后位于 `node_modules/postject`；不进入运行时产物。

## 3. GPL / LGPL 合规说明

- FFmpeg、espeak-ng 均以 Debian 官方未修改二进制包形式安装于 Docker 镜像，并与应用通过独立进程（命令行）交互，不进行静态/动态链接，不修改其源码；许可证全文与 Debian 版权文件随镜像分发。
- edge-tts 通过 `pip install` 安装，未修改，作为独立 Python 进程调用；其 `LICENSE` 与 LGPL-3.0/GPL-3.0 文本随镜像分发。
- 如需对应源码：FFmpeg 源码见 <https://deb.debian.org/debian/pool/main/f/ffmpeg/>（或 <https://ffmpeg.org/download.html>）；espeak-ng 源码见 <https://github.com/espeak-ng/espeak-ng> 或 Debian 源码包；edge-tts 源码见 <https://github.com/rany2/edge-tts>；Python 源码见 <https://www.python.org/downloads/source/>。
- 字体仅用于渲染/界面；Noto CJK 遵循 SIL OFL 1.1（保留字体名称，不单独售卖字体）；Arphic UKai 遵循 Arphic Public License（见 Docker 内 Debian 版权文件）。便携 exe 不携带字体文件，使用系统/用户字体。
- Wav2Lip 权重与上游代码均不包含在本仓库、Docker 镜像或便携 exe 中；Docker 镜像只包含上述 MIT/BSD/Apache/ISC/LGPL 的 Python 依赖库。运维如需内测可显式运行 `node scripts/install-wav2lip-models.mjs --download` 将权重写入挂载卷 `data/models/wav2lip-onnx-hq/`（含 `SHA256SUMS`/`manifest.json`）。
- **Wav2Lip 许可已知差距（T-45/AC11/AC14）**：`instant-high/wav2lip-onnx-HQ`（commit `35f25fe`）无根 LICENSE，Wav2Lip 上游权重/代码明确为非商用/研究用途；本轮仅用于技术闭环与内测/演示，不得进入对外商用发布包。正式商用前二选一：取得 Sync Labs 授权/接入其商业 API，或升级 GPU（≥8GB VRAM、≥10GB 磁盘）改用 MuseTalk(MIT)/LatentSync(Apache-2.0)。`data/models/`、权重与上游源码均不入 git（`.gitignore` 忽略 `data/`）。

## 4. 许可证文本来源

- `licenses/Node-MIT.txt`：<https://raw.githubusercontent.com/nodejs/node/main/LICENSE>（2026-12-18 获取）
- `licenses/Python-PSF-2.0.txt`：<https://raw.githubusercontent.com/python/cpython/main/LICENSE>
- `licenses/Pillow-MIT-CMU.txt`：Pillow 13.0.0 dist-info `licenses/LICENSE`
- `licenses/edge-tts-LICENSE.txt`、`licenses/GPL-3.0.txt`：edge-tts 7.4.2 dist-info `licenses/`
- `licenses/GPL-2.0.txt`、`licenses/LGPL-3.0.txt`、`licenses/Noto-OFL-1.1.txt`：SPDX license-list-data 官方文本
- `licenses/numpy-BSD-3-Clause.txt`：<https://raw.githubusercontent.com/numpy/numpy/main/LICENSE.txt>
- `licenses/onnxruntime-MIT.txt`：<https://raw.githubusercontent.com/microsoft/onnxruntime/main/LICENSE>
- `licenses/opencv-Apache-2.0.txt`：Apache License 2.0（OpenCV 4.10.0.84 `opencv-python-headless` 分发文本）
- `licenses/librosa-ISC.txt`：librosa 0.10.2.post1 / 1.0.1 包内 ISC 许可文本
- `licenses/scipy-BSD-3-Clause.txt`：scipy 包内 BSD-3-Clause 文本
- `licenses/soxr-LGPL-2.1-or-later.txt`：soxr 1.2.0 包内 `COPYING.LGPL`（GNU LGPL 2.1-or-later）
- `licenses/pypinyin-MIT.txt`：pypinyin 0.55.0 包内 MIT 文本（<https://github.com/mozillazg/python-pinyin>）
- `licenses/reveal.js-MIT.txt`：reveal.js 6.0.2 npm 发行包内 `LICENSE`（<https://github.com/hakimel/reveal.js>，commit `75dff6f515d2d08df0c32cf2b7328b89425c6f25`，2026-12-31 获取）
- Debian 包版权文件：Docker 构建时复制自 `/usr/share/doc/<package>/copyright`。

详细合规清单与上架说明见 `docs/13-stream-submission/04-third-party-licenses.md`。

## 5. T-50 许可复核补正（2026-12-21）

- **纠正表述**：此前将 `soxr` 称为“唯一 copyleft/唯一 LGPL 依赖”的说法不准确。按实际分发镜像核查，copyleft/带源码或替换义务的组件至少包括：FFmpeg（Debian 构建，GPL-2.0-or-later，独立进程）、espeak-ng（GPL-3.0-or-later，独立进程）、edge-tts（LGPL-3.0-only AND MIT，独立 Python 进程）、soxr（LGPL-2.1-or-later，动态库）、libsndfile1（LGPL-2.1-or-later，Debian 系统包 1.2.0-1+deb12u1；soundfile wheel 也可能随包自带 libsndfile 动态库），以及基础镜像中的 Debian/Node 内嵌组件。均未修改源码，按“独立进程调用/动态库可替换/随附许可证与来源说明”合规。
- **llvmlite**：`llvmlite==0.50.0` 的许可证为 **Apache-2.0 WITH LLVM-exception**（不是 BSD-2-Clause）；`numba==0.68.1` 为 BSD-2-Clause。`scikit-learn==1.9.1` 及其传递依赖按各自 metadata（BSD-3-Clause/MIT 等）。
- **wheel 随附库说明**：`opencv-python-headless==4.10.0.84` wheel 内随附 OpenCV 及打包的第三方图像/多媒体库（如 libjpeg-turbo、libpng、libtiff、zlib、libwebp、protobuf 等，具体以 wheel 的 `opencv_python_headless.libs/` 与 OpenCV 上游 LICENSE/third-party 声明为准）；`soundfile==0.14.0` wheel 内随附 libsndfile（LGPL-2.1-or-later）及编解码库；`onnxruntime==1.19.2`、`Pillow==9.4.0`、`numpy==1.26.4` 等 wheel 均按各自 METADATA 许可分发。系统侧已确认存在：`libsndfile1 1.2.0-1+deb12u1`、`libgomp1 12.2.0-14+deb12u1`、`libllvm15 1:15.0.6-4+b1`、`libespeak-ng1 1.51+dfsg-10+deb12u2`（Debian 版权文件位于镜像 `/usr/share/doc/<pkg>/copyright`；Docker 基础镜像与 Debian 包版权声明保留）。
- **传递依赖版本锁定**：实际线上镜像 2026-12-21 `pip freeze` 解析版本见 `deploy/docker/requirements-lipsync.lock.txt`（47 个包；直接引脚见 `requirements-lipsync.txt`）。锁文件用于许可/版本审计，例如 `librosa==0.10.2.post1`、`numba==0.68.1`、`llvmlite==0.50.0`、`scipy==1.17.1`、`soxr==1.2.0`、`soundfile==0.14.0`、`protobuf==7.37.1`、`flatbuffers==26.12.11`、`edge-tts==7.4.2`；后续可在 Dockerfile 改为直接安装锁文件。
- **Wav2Lip 非商用红线（保留）**：`instant-high/wav2lip-onnx-HQ` commit `35f25fe` 无根 LICENSE，权重/上游代码为非商用/研究许可；不入 git/镜像/便携包，仅内测/演示挂载。正式商用前必须取得 Sync Labs 授权/商业 API，或升级 GPU 改用许可清晰的替代模型（如 MuseTalk 等），不得将当前 Wav2Lip 权重带入商业发布包。

## 6. 2026-12-25 口型融合升级的许可补充

- `backend/engines/wav2lip_core.py` / `wav2lip_onnx_runner.py` 的质量升级（嘴部椭圆融合、源脸高频细节迁移、锐化、静默帧时序稳定、`--enhance` 开关）均为**自研代码**，只使用既有的 OpenCV/numpy，无新增第三方代码或 Python/Node 运行时依赖；不改变 Wav2Lip 权重/上游代码的非商用/研究许可与“不入 git/镜像/便携包、仅 `data/models/wav2lip-onnx-hq/` 挂载卷内测”红线。
- 2026-12-25 本地验证所用权重经 SHA256 核对与 `scripts/install-wav2lip-models.mjs` 官方清单一致（`wav2lip.onnx` 5a19fe74…、`recognition.onnx` 6ef0de93…、`scrfd_2.5g_bnkps.onnx` bc24bb34…），仅存 `.tools/research-lipsync/`（git 忽略）；因本机 Google Drive 不可达，临时经 GitHub LFS 镜像 `guzmanvitar/wav2lip-onnx-HQ-custom` 取得同 oid 文件，未写入产品代码或安装脚本，镜像仓库无根许可仅作内部验证来源，不随产品分发。
- 商用替代路线与 83 个 GitHub 项目的许可/硬件评估见 `docs/research/2026-12-25-lipsync-github-projects.md`（MuseTalk 权重 Commercial FAQ、LatentSync Apache-2.0、Sonic CC BY-NC-SA 等许可差异已逐项登记）；在法务与 GPU 验收完成前，当前 Wav2Lip 仍只作内测/演示。

## 7. 2026-12-31 T-72 reveal.js vendor 登记

- **项目**：`hakimel/reveal.js`（<https://github.com/hakimel/reveal.js>），npm `reveal.js@6.0.2`，npm 元数据 gitHead `75dff6f515d2d08df0c32cf2b7328b89425c6f25`，许可证 MIT（Copyright (C) 2011-2026 Hakim El Hattab, http://hakim.se, and reveal.js contributors）。
- **vendor 文件**（仅必要发行文件，未修改）：`frontend/public/vendor/reveal/reveal.js`（118,912 B，sha256 `AA1BBBF2617B23A623B23612CB3C5BDB63DE512E652BF20FCFA832B045D37844`）、`reveal.css`（53,963 B，sha256 `615EE850CBBB98A0F688B60ED37B21819A3F54C9F3E6F20E33E63693AB74A0C0`）、`reset.css`（594 B，sha256 `39413C3490FDCF826427C26FF4C1EE59EA961A0AA8507C18454E0C6DC96C12D8`）、`LICENSE`（1,108 B，sha256 `B2883E4B610BFA1B4D8FFF84C4D4B825CC7D553CBD9FEC4777C04068A2859DC0`）；`licenses/reveal.js-MIT.txt` 为同文本副本。
- **使用方式**：仅作为本地 PPT 分镜渲染模式的网页演示框架；由后端临时本地 HTTP 服务加载（不引入 CDN/在线依赖，不打包整仓库的 test/docs/demo）。默认 PPT 渲染仍为内置 Pillow，不启用 reveal.js 时不影响旧路径。
- **合规**：MIT 允许商用、修改与再分发；本仓库未修改 reveal.js 源码，保留 `LICENSE` 与本声明；便携 exe 的 `frontend/public` 资源收集会自动包含 vendor 文件与许可证。
