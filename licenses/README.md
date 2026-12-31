# licenses 目录

本目录保存 VoiceStage 口播工场分发所需的第三方许可证全文，供 Docker 镜像（复制到 `/app/licenses/`）与便携 exe（嵌入资源并随产物复制到 exe 同级）附带。组件与分发位置映射见仓库根目录 `THIRD_PARTY_NOTICES.md` 与 `docs/13-stream-submission/04-third-party-licenses.md`。

| 文件 | 对应组件 | 许可证 |
| --- | --- | --- |
| `Node-MIT.txt` | Node.js 运行时（含其内嵌第三方组件） | MIT 及其他（见全文） |
| `Python-PSF-2.0.txt` | Python 3 | PSF-2.0 |
| `Pillow-MIT-CMU.txt` | Pillow | MIT-CMU |
| `edge-tts-LICENSE.txt` | edge-tts | LGPL-3.0-only AND MIT |
| `LGPL-3.0.txt` | edge-tts（LGPLv3 部分） | LGPL-3.0 |
| `GPL-3.0.txt` | espeak-ng、edge-tts 引用 | GPL-3.0 |
| `GPL-2.0.txt` | FFmpeg（Debian 构建） | GPL-2.0 |
| `Noto-OFL-1.1.txt` | fonts-noto-cjk | SIL OFL 1.1 |
| `numpy-BSD-3-Clause.txt` | numpy（Docker 内置口型同步/2D 动画依赖；本地可选 BGM） | BSD-3-Clause |
| `scipy-BSD-3-Clause.txt` | scipy（librosa 依赖） | BSD-3-Clause |
| `onnxruntime-MIT.txt` | onnxruntime（CPU 口型同步推理） | MIT |
| `opencv-Apache-2.0.txt` | opencv-python-headless（图像处理） | Apache-2.0 |
| `librosa-ISC.txt` | librosa（口型 mel 频谱） | ISC |
| `soxr-LGPL-2.1-or-later.txt` | soxr（librosa/soundfile 重采样动态库） | LGPL-2.1-or-later |
| `pypinyin-MIT.txt` | pypinyin（2D 形象口型拼音） | MIT |
| `reveal.js-MIT.txt` | reveal.js 6.0.2（T-72，`frontend/public/vendor/reveal/` 本地 PPT 分镜渲染） | MIT |

Debian 包版权文件（`ffmpeg-copyright.txt`、`python3-copyright.txt`、`python3-pil-copyright.txt`、`espeak-ng-copyright.txt`、`fonts-noto-cjk-copyright.txt`、`fonts-arphic-ukai-copyright.txt`、`fontconfig-copyright.txt`）在 Docker 构建时从镜像内 `/usr/share/doc/<包>/copyright` 复制到 `/app/licenses/debian/`，并由 Dockerfile 的 `test -s` 断言校验。

## T-50 许可复核附注（2026-12-21）

- 本目录中的 `soxr-LGPL-2.1-or-later.txt` 不是唯一 copyleft 依赖；FFmpeg/espeak-ng（GPL，独立进程）、edge-tts（LGPL-3.0/MIT，独立进程）、libsndfile1（LGPL-2.1-or-later，Debian 包 1.2.0-1+deb12u1；soundfile wheel 随附 libsndfile 动态库）等也存在相应义务；应用未修改这些组件源码。
- `opencv-python-headless==4.10.0.84` wheel 随附 OpenCV 及打包的第三方图像/多媒体库（libjpeg-turbo、libpng、libtiff、zlib、libwebp、protobuf 等），其许可随 wheel 的 `opencv_python_headless.libs/` 与 OpenCV 上游第三方声明提供；系统镜像保留 `libsndfile1`、`libgomp1`、`libllvm15`、`libespeak-ng1` 的 Debian 版权文件于 `/usr/share/doc/<pkg>/copyright`。
- `llvmlite==0.50.0` 为 Apache-2.0 WITH LLVM-exception，`numba==0.68.1` 为 BSD-2-Clause；线上 2026-12-21 的 47 个 Python 解析版本见 `deploy/docker/requirements-lipsync.lock.txt`。
- 完整的组件/版本/许可对应见根目录 `THIRD_PARTY_NOTICES.md` §5 与 `docs/13-stream-submission/04-third-party-licenses.md`。
