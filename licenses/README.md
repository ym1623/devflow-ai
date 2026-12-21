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

Debian 包版权文件（`ffmpeg-copyright.txt`、`python3-copyright.txt`、`python3-pil-copyright.txt`、`espeak-ng-copyright.txt`、`fonts-noto-cjk-copyright.txt`、`fonts-arphic-ukai-copyright.txt`、`fontconfig-copyright.txt`）在 Docker 构建时从镜像内 `/usr/share/doc/<包>/copyright` 复制到 `/app/licenses/debian/`，并由 Dockerfile 的 `test -s` 断言校验。
