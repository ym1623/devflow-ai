# 04 · 第三方字体 / 组件 / 引擎许可清单

- **状态**：技术侧核对（2026-12-18）
- **原则**：运行时零 npm 依赖；应用自身源码采用 MIT（见仓库 `LICENSE`）；以下为分发形态（Docker 镜像 / 便携 exe / 源码运行）涉及的第三方组件与字体。所有组件均允许商业使用，需遵守各自署名/源码提供/许可证文本随附义务。

## 1. 组件清单

| 组件 | 版本（实测） | 许可证 | 用途 / 分发位置 | 合规注意 |
| --- | --- | --- | --- | --- |
| Node.js | 24.x（Docker 基础镜像 & SEA 便携 exe 内嵌） | MIT | 运行时 | 随附 Node LICENSE（Docker 镜像内 `/usr/local/LICENSE`；便携 exe 建议随包附 LICENSE 文本） |
| FFmpeg（Debian `ffmpeg` 包） | 5.1.9-0+deb12u1 | GPL-2.0-or-later（Debian 构建；含 GPL 组件如 libx264） | 视频合成/转码/探针（独立进程调用，不链接进应用） | 通过 subprocess 调用未修改发行版二进制；商用允许；需随附许可证与源码获取说明（Debian `/usr/share/doc/ffmpeg/copyright`；源码 `https://deb.debian.org/debian/pool/main/f/ffmpeg/`）。便携 exe 自动下载的 ffmpeg 构建（gyan.dev essentials，GPL）同样适用 |
| Python | 3.11（Debian `python3`） | PSF-2.0 | 手绘/动作条/素材/BGM 引擎运行时 | 随附 PSF License |
| Pillow | 12.x/13.x（Docker `python3-pil`；本地 venv 13.0.0） | MIT-CMU（HPND 风格） | 手绘插画、动作条、素材、图文版 | 商业友好；随附许可证 |
| edge-tts | 7.4.2（pip 安装，Docker 内置） | LGPL-3.0-only AND MIT（METADATA `License-Expression`） | 默认在线 Edge TTS 语音合成（独立 Python 进程调用） | 以独立可执行方式调用，不修改/静态链接；随附许可证与源码链接（`https://github.com/rany2/edge-tts`）；LGPL 合规需保留许可证文本 |
| espeak-ng | Debian 1.51（Docker 内置） | GPL-3.0-or-later | Linux 本地离线 TTS 兜底（独立进程） | 未修改发行版包，独立进程调用；随附 Debian `copyright` 与源码链接（`https://github.com/espeak-ng/espeak-ng` / Debian 源码包）；商用允许 |
| numpy | 1.26.4（Docker 内置；本地 venv 可选） | BSD-3-Clause | 口型同步/2D 形象动画/部分素材引擎数组计算 | 商业友好；已随镜像附 `licenses/numpy-BSD-3-Clause.txt` |
| onnxruntime | 1.19.2（Docker 内置，CPU） | MIT | 口型同步 Wav2Lip ONNX CPU 推理（`CPUExecutionProvider`） | 商业友好；随附 `licenses/onnxruntime-MIT.txt` |
| opencv-python-headless | 4.10.0.84（Docker 内置） | Apache-2.0 | 人脸检测预处理、对齐、帧融合 | 商业友好；随附 `licenses/opencv-Apache-2.0.txt` |
| librosa | 0.10.2.post1（Docker 内置） | ISC | 口型同步 mel 频谱分块 | 商业友好；随附 `licenses/librosa-ISC.txt` |
| scipy / soxr（传递依赖） | scipy 1.17.1 / soxr 1.2.0（Docker 内置） | BSD-3-Clause / LGPL-2.1-or-later | librosa 数值/重采样依赖 | scipy 宽松；soxr 为未修改动态库、可替换，随附 `licenses/scipy-BSD-3-Clause.txt`、`licenses/soxr-LGPL-2.1-or-later.txt` |
| pypinyin | 0.55.0（Docker 内置） | MIT | 2D 形象口型拼音（`avatar-engine.py`） | 商业友好；随附 `licenses/pypinyin-MIT.txt` |
| reveal.js（T-72） | 6.0.2（vendor 于 `frontend/public/vendor/reveal/`：reveal.js/reveal.css/reset.css/LICENSE，commit `75dff6f`） | MIT | 可选 PPT 分镜渲染模式（本机 Chrome/Edge 无头截图，默认不启用） | 商业友好；未修改、无 CDN/在线依赖；随附 `licenses/reveal.js-MIT.txt` 与 vendor LICENSE；源 <https://github.com/hakimel/reveal.js> |
| fonts-noto-cjk（Noto Sans/Serif CJK） | Debian 包（Docker 内置） | SIL Open Font License 1.1 | 中文字幕/标题/插画字体 | OFL-1.1：允许商用与嵌入；不得单独出售字体；随附 OFL 文本（`/usr/share/doc/fonts-noto-cjk/copyright`） |
| fonts-arphic-ukai | Debian 包（Docker 内置） | Arphic Public License（Debian copyright） | 手绘中文标注字体 | 允许商用与再分发；随附许可证文本（`/usr/share/doc/fonts-arphic-ukai/copyright`） |
| fontconfig | Debian 包（Docker 内置） | MIT-style（Debian copyright） | 字体发现/回退 | 随附许可证 |
| SQLite（Node `node:sqlite` 内置） | 随 Node 24 | Public Domain | 本地数据库 | 无限制 |
| Docker 基础镜像 `node:24-bookworm-slim` | Debian 12 slim | 各 Debian 包许可证（MIT/BSD/GPL/LGPL 等） | 运行镜像 | 基础镜像已有 LICENSE；Docker 分发保留发行版包版权信息 |
| `postject`（仅构建期 devDependency） | 1.0.0-alpha.6 | MIT | 便携 exe 构建注入 SEA blob | 不随运行时分发；`commander`（依赖）MIT；**仅构建机 npm install 需要**，运行时零 npm 依赖 |
| Wav2Lip / `instant-high/wav2lip-onnx-HQ`（T-45） | 上游 commit `35f25fe`；权重由运维下载到挂载卷 `data/models/wav2lip-onnx-hq/`（不入 git/镜像/便携包） | 上游仓库无根 LICENSE；Wav2Lip 原版权重/代码为研究/非商用许可 | 仅内测/演示照片口型 provider；自研 runner 不拷贝上游源码 | **禁止进入对外商用发布包**；正式商用需 Sync Labs 授权/商业 API 或升级 GPU 改用 MuseTalk(MIT)/LatentSync(Apache-2.0)；镜像仅含 Python 依赖 MIT/BSD/Apache/ISC/LGPL 库 |

## 2. 合规操作清单（已随仓库 / 镜像 / 便携产物分发）

- [x] **应用自身 `LICENSE`（MIT）**：仓库根目录 `LICENSE`；Docker 镜像 `/app/LICENSE`（Dockerfile `COPY LICENSE`）；便携 exe 嵌入资源并首次解压到 app 目录，同时在 exe 同级复制 `LICENSE`。
- [x] **第三方声明 `THIRD_PARTY_NOTICES.md` 与 `licenses/` 全文**：仓库根目录包含 `THIRD_PARTY_NOTICES.md`、`licenses/README.md` 及许可证全文（Node-MIT、Python-PSF-2.0、Pillow-MIT-CMU、edge-tts-LICENSE、GPL-2.0、GPL-3.0、LGPL-3.0、Noto-OFL-1.1、numpy-BSD-3-Clause）。Docker 镜像复制到 `/app/THIRD_PARTY_NOTICES.md` 与 `/app/licenses/`；便携构建将其嵌入 SEA 资源（首次解压到 `%USERPROFILE%\.devflow-ai\app-<hash>/`）并在 exe 同级复制 `THIRD_PARTY_NOTICES.md` 与 `licenses/`。
- [x] **Docker 镜像真实包含第三方许可证与 Debian 版权文件**：Dockerfile 构建期从已安装 Debian 包复制 `/usr/share/doc/{ffmpeg,python3,python3-pil,espeak-ng,fonts-noto-cjk,fonts-arphic-ukai,fontconfig}/copyright` 到 `/app/licenses/debian/<pkg>-copyright.txt`，并从 `/usr/share/common-licenses` 复制 `GPL-2.0.txt`、`GPL-3.0.txt`、`LGPL-3.0.txt`；构建期执行 `test -s` 逐项断言 `/app/LICENSE`、`/app/THIRD_PARTY_NOTICES.md`、`/app/licenses/` 关键文本（含 Node/Python/Pillow/edge-tts/GPL-2/GPL-3/LGPL-3/OFL 与全部 Debian 版权文件），任一缺失镜像构建失败；`deploy.sh` 在容器启动后再次 `docker exec` 校验并记录 `/app/licenses` 文件数量。实际线上构建验证：deploy job `20261218-145849-7fbf3f` 日志 `license files: OK 20 files`（Dockerfile 构建期 `test -s` 校验通过），详见 `docs/reports/test/2026-12-18-acceptance-fixes.md`。
- [x] **便携产物真实包含许可文件**：`scripts/build-portable.mjs` 将 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/` 打入 `app-bundle.json` 并在输出目录与 exe 同级复制；`tests/integration/portable-build.test.mjs`（2 例）真实构建单文件 exe 并断言 bundle、解压后的 app 目录与 exe 同级均存在 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/Node-MIT.txt`、`licenses/GPL-2.0.txt`、`licenses/GPL-3.0.txt`、`licenses/LGPL-3.0.txt`、`licenses/Noto-OFL-1.1.txt` 等（真实构建实测通过）。
- [x] **GPL / LGPL 合规**：FFmpeg（Debian 包，GPL-2.0-or-later）与 espeak-ng（Debian 包，GPL-3.0-or-later）以未修改发行版二进制形式安装在 Docker 镜像，通过独立进程调用、不静态/动态链接；edge-tts（LGPL-3.0-only AND MIT）通过 pip 安装未修改，以独立 Python 进程调用。许可证全文与 Debian 版权文件随镜像分发，源码获取链接见 `THIRD_PARTY_NOTICES.md` §3。便携 exe 不内嵌 FFmpeg/espeak-ng（FFmpeg 由用户首启从上游下载，属独立程序；espeak-ng 仅 Linux 容器兜底），仍随附声明与许可文本。
- [x] **字体许可**：Noto CJK（SIL OFL 1.1）与 Arphic UKai（Arphic Public License）仅随 Docker 镜像分发，OFL 全文在 `licenses/Noto-OFL-1.1.txt`，Debian copyright 在 `/app/licenses/debian/`；仅用于渲染/界面，不单独售卖字体，未改名再分发。便携 exe 不携带字体（使用系统/用户字体）。
- [x] **T-45/T-47 口型同步与 2D 动画依赖**：Dockerfile 锁定安装 `numpy==1.26.4`、`onnxruntime==1.19.2`、`opencv-python-headless==4.10.0.84`、`librosa==0.10.2.post1`、`pypinyin==0.55.0`，构建期断言 `import PIL, numpy, pypinyin, onnxruntime, cv2, librosa`；权重不入 git/镜像/便携包，仅由 `scripts/install-wav2lip-models.mjs` 写入挂载卷；许可文本 `licenses/{numpy,onnxruntime,opencv,librosa,scipy,soxr,pypinyin}*` 随镜像分发；Wav2Lip 非商用已知差距已登记于 `THIRD_PARTY_NOTICES.md` 与 `docs/10-commercial-readiness.md`。
- [x] **Wav2Lip**：权重与上游代码不包含在仓库、Docker 镜像或便携 exe 中；`data/models/` 由 `.gitignore` 忽略；`/api/health` 仅报告权重是否就绪/降级。上架页已注明仅内测、需自行确认上游许可与商用替换路径。
- [x] **CI/测试留痕**：`tests/integration/portable-build.test.mjs` 覆盖便携许可文件断言；`node scripts/check.mjs` 与全部测试结果见 `docs/reports/test/2026-12-18-acceptance-fixes.md`。
## 3. 上游来源

- Node.js：<https://github.com/nodejs/node/blob/main/LICENSE>（MIT）
- FFmpeg：<https://ffmpeg.org/legal.html>，Debian 包版权文件 `/usr/share/doc/ffmpeg/copyright`
- Python：<https://docs.python.org/3/license.html>（PSF-2.0）
- Pillow：<https://github.com/python-pillow/Pillow/blob/main/LICENSE>（MIT-CMU）
- edge-tts：<https://github.com/rany2/edge-tts>（LGPL-3.0-only AND MIT）
- espeak-ng：<https://github.com/espeak-ng/espeak-ng>（GPL-3.0-or-later）
- numpy：<https://numpy.org/doc/stable/license.html>（BSD-3-Clause）
- onnxruntime：<https://github.com/microsoft/onnxruntime/blob/main/LICENSE>（MIT）
- OpenCV / opencv-python-headless：<https://github.com/opencv/opencv/blob/4.x/LICENSE.txt>（Apache-2.0）
- librosa：<https://github.com/librosa/librosa/blob/main/LICENSE.md>（ISC）
- scipy：<https://github.com/scipy/scipy/blob/main/LICENSE.txt>（BSD-3-Clause）
- soxr：<https://github.com/chirlu/soxr>（LGPL-2.1-or-later，Debian/PyPI 包内 `COPYING.LGPL`）
- pypinyin：<https://github.com/mozillazg/python-pinyin>（MIT，PyPI 0.55.0 metadata）
- reveal.js：<https://github.com/hakimel/reveal.js>（MIT，npm 6.0.2，commit `75dff6f515d2d08df0c32cf2b7328b89425c6f25`；vendor 文件与哈希见 `THIRD_PARTY_NOTICES.md` §7）
- Wav2Lip ONNX 权重来源：<https://github.com/instant-high/wav2lip-onnx-HQ>（commit `35f25fe`，无根 LICENSE，非商用/研究许可，见 ADR-0007）
- Noto CJK：<https://github.com/notofonts/noto-cjk>（SIL OFL 1.1）
- Arphic UKai：Debian `fonts-arphic-ukai` 包版权（Arphic Public License）
- 本产品：`LICENSE`（MIT）

> 说明：版本号来自 2026-12-18 Docker 构建日志与本地 `.tools`/`METADATA` 实测；最终上架页的“许可与第三方组件”字段可引用本文件；完整许可证全文已随仓库 `licenses/`、Docker 镜像 `/app/licenses/` 与便携 exe 随包文件分发，无需另行附送。

## T-50 许可复核补正（2026-12-21）

- **copyleft 范围纠正**：不再使用“唯一 copyleft”表述。实际分发中带 copyleft/源码或替换义务的组件包括 FFmpeg（GPL-2.0-or-later，独立进程）、espeak-ng（GPL-3.0-or-later，独立进程）、edge-tts（LGPL-3.0-only AND MIT，独立进程）、soxr（LGPL-2.1-or-later，动态库）、libsndfile1/libsndfile（LGPL-2.1-or-later，Debian 包 1.2.0-1+deb12u1 或 soundfile wheel 随附动态库），以及 Debian/Node 基础镜像内嵌组件；均以独立进程/可替换动态库方式使用并随附许可与来源说明。
- **llvmlite / 传递依赖**：`llvmlite==0.50.0` 为 Apache-2.0 WITH LLVM-exception；`numba==0.68.1` 为 BSD-2-Clause。线上镜像 2026-12-21 实际 `pip freeze` 解析版本共 47 个包，完整清单见 `deploy/docker/requirements-lipsync.lock.txt`；直接引脚仍为 `numpy==1.26.4`、`onnxruntime==1.19.2`、`opencv-python-headless==4.10.0.84`、`librosa==0.10.2.post1`、`pypinyin==0.55.0`，实际解析如 `llvmlite==0.50.0`、`numba==0.68.1`、`scipy==1.17.1`、`soundfile==0.14.0`、`soxr==1.2.0`、`edge-tts==7.4.2`、`protobuf==7.37.1`、`flatbuffers==26.12.11`。
- **libsndfile / opencv wheel 随附库**：`libsndfile1 1.2.0-1+deb12u1` 存在于系统包（Debian copyright 位于 `/usr/share/doc/libsndfile1/copyright`），`soundfile==0.14.0` wheel 也随附 libsndfile 动态库（LGPL-2.1-or-later）及编解码库；`opencv-python-headless==4.10.0.84` wheel 随附 OpenCV 及打包的 libjpeg-turbo/libpng/libtiff/zlib/libwebp/protobuf 等第三方库，许可文本/说明以 wheel `opencv_python_headless.libs/` 与 OpenCV 上游第三方声明为准，应用自身 Apache-2.0 文本已随 `licenses/opencv-Apache-2.0.txt` 分发。系统包 `libgomp1 12.2.0-14+deb12u1`、`libllvm15 1:15.0.6-4+b1`、`libespeak-ng1 1.51+dfsg-10+deb12u2` 的 Debian 版权声明保留在镜像 `/usr/share/doc/`。
- **Wav2Lip 红线不变**：仅内测/演示，不进入商业发布包；正式商用前需取得授权或改用许可清晰的替代方案。
