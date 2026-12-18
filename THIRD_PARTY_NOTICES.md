# Third-Party Notices · VoiceStage 口播工场

- **适用范围**：`devflow-ai` 源码、Docker 镜像（`deploy/docker/Dockerfile`）与 Windows 便携单文件可执行（`scripts/build-portable.mjs`）
- **更新日期**：2026-12-18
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
| numpy（可选） | 仅 BGM 生成；未随 Docker 默认镜像或便携 exe 分发，用户环境可自行安装 | BSD-3-Clause | `licenses/numpy-BSD-3-Clause.txt` | 是 |
| fonts-noto-cjk（Docker 内置） | 中文字幕/标题/插画字体 | SIL Open Font License 1.1 | `licenses/Noto-OFL-1.1.txt`；Docker `/app/licenses/debian/fonts-noto-cjk-copyright.txt` | 是 |
| fonts-arphic-ukai（Docker 内置） | 手绘中文标注字体 | Arphic Public License | Docker `/app/licenses/debian/fonts-arphic-ukai-copyright.txt` | 是 |
| fontconfig（Docker 内置） | 字体发现/回退 | MIT 风格（Debian copyright） | Docker `/app/licenses/debian/fontconfig-copyright.txt` | 是 |
| SQLite（Node 内置 `node:sqlite`） | 本地数据库 | Public Domain | 随 Node.js | 是 |
| Docker 基础镜像 `node:24-bookworm-slim` | 运行镜像基础（Debian 12 slim） | 各 Debian 包许可证 | Docker `/app/licenses/debian/` 与基础镜像 `/usr/share/doc` | 是 |
| postject 1.0.0-alpha.6（及其依赖 commander） | 仅构建期 devDependency（SEA 注入） | MIT | `node_modules/postject/LICENSE`（构建机）、`package-lock.json` | 是；不随运行时分发 |
| Wav2Lip（可选外部工具） | 不随产品分发；仅在用户自行下载权重并手工启用照片口型时使用 | 上游研究/非商业许可（以官方为准） | 不包含 | 不随本产品分发；用户需自行确认许可 |

## 2. 实际分发内容与许可文件位置

### Docker 镜像（`/app`）

- `/app/LICENSE`：本产品 MIT 许可。
- `/app/THIRD_PARTY_NOTICES.md`：本声明。
- `/app/licenses/`：`licenses/` 目录下全部许可证全文（Node、Python、Pillow、edge-tts、GPL-2.0、GPL-3.0、LGPL-3.0、OFL-1.1、numpy 等）。
- `/app/licenses/debian/`：镜像构建时从 Debian 包复制的版权/许可证文件：
  - `ffmpeg-copyright.txt`、`python3-copyright.txt`、`python3-pil-copyright.txt`、`espeak-ng-copyright.txt`、`fonts-noto-cjk-copyright.txt`、`fonts-arphic-ukai-copyright.txt`、`fontconfig-copyright.txt`；
  - `GPL-2.0.txt`、`GPL-3.0.txt`、`LGPL-3.0.txt`（来自 `/usr/share/common-licenses`）。
- Dockerfile 在构建期执行 `test -s` 断言上述关键文件存在，缺失时镜像构建直接失败；`deploy.sh` 在容器启动后再次校验并记录文件数量。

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
- Wav2Lip 权重与代码不包含在本仓库、Docker 镜像或便携 exe 中；如用户自行启用，请遵守上游许可。

## 4. 许可证文本来源

- `licenses/Node-MIT.txt`：<https://raw.githubusercontent.com/nodejs/node/main/LICENSE>（2026-12-18 获取）
- `licenses/Python-PSF-2.0.txt`：<https://raw.githubusercontent.com/python/cpython/main/LICENSE>
- `licenses/Pillow-MIT-CMU.txt`：Pillow 13.0.0 dist-info `licenses/LICENSE`
- `licenses/edge-tts-LICENSE.txt`、`licenses/GPL-3.0.txt`：edge-tts 7.4.2 dist-info `licenses/`
- `licenses/GPL-2.0.txt`、`licenses/LGPL-3.0.txt`、`licenses/Noto-OFL-1.1.txt`：SPDX license-list-data 官方文本
- `licenses/numpy-BSD-3-Clause.txt`：<https://raw.githubusercontent.com/numpy/numpy/main/LICENSE.txt>
- Debian 包版权文件：Docker 构建时复制自 `/usr/share/doc/<package>/copyright`。

详细合规清单与上架说明见 `docs/13-stream-submission/04-third-party-licenses.md`。
