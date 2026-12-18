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
| numpy | 本地 venv（可选）；Docker 默认未安装 | BSD-3-Clause | `make-bgm.py` 生成 BGM（仅 BGM） | 商业友好；如镜像/环境补装，随附 BSD 文本；Docker 默认跳过 BGM 生成并如实记录 |
| fonts-noto-cjk（Noto Sans/Serif CJK） | Debian 包（Docker 内置） | SIL Open Font License 1.1 | 中文字幕/标题/插画字体 | OFL-1.1：允许商用与嵌入；不得单独出售字体；随附 OFL 文本（`/usr/share/doc/fonts-noto-cjk/copyright`） |
| fonts-arphic-ukai | Debian 包（Docker 内置） | Arphic Public License（Debian copyright） | 手绘中文标注字体 | 允许商用与再分发；随附许可证文本（`/usr/share/doc/fonts-arphic-ukai/copyright`） |
| fontconfig | Debian 包（Docker 内置） | MIT-style（Debian copyright） | 字体发现/回退 | 随附许可证 |
| SQLite（Node `node:sqlite` 内置） | 随 Node 24 | Public Domain | 本地数据库 | 无限制 |
| Docker 基础镜像 `node:24-bookworm-slim` | Debian 12 slim | 各 Debian 包许可证（MIT/BSD/GPL/LGPL 等） | 运行镜像 | 基础镜像已有 LICENSE；Docker 分发保留发行版包版权信息 |
| `postject`（仅构建期 devDependency） | 1.0.0-alpha.6 | MIT | 便携 exe 构建注入 SEA blob | 不随运行时分发；`commander`（依赖）MIT；**仅构建机 npm install 需要**，运行时零 npm 依赖 |
| Wav2Lip（可选外部工具） | 不随产品分发 | Wav2Lip 官方权重/代码为研究/非商业限制（以上游为准） | 仅当用户自行下载权重并手工启用照片口型时使用 | **不包含在 Docker 镜像、便携 exe 或仓库分发中**；产品默认不启用；上架页与文档已注明需自备并自行确认许可 |

## 2. 合规操作清单（已随仓库 / 镜像 / 便携产物分发）

- [x] **应用自身 `LICENSE`（MIT）**：仓库根目录 `LICENSE`；Docker 镜像 `/app/LICENSE`（Dockerfile `COPY LICENSE`）；便携 exe 嵌入资源并首次解压到 app 目录，同时在 exe 同级复制 `LICENSE`。
- [x] **第三方声明 `THIRD_PARTY_NOTICES.md` 与 `licenses/` 全文**：仓库根目录包含 `THIRD_PARTY_NOTICES.md`、`licenses/README.md` 及许可证全文（Node-MIT、Python-PSF-2.0、Pillow-MIT-CMU、edge-tts-LICENSE、GPL-2.0、GPL-3.0、LGPL-3.0、Noto-OFL-1.1、numpy-BSD-3-Clause）。Docker 镜像复制到 `/app/THIRD_PARTY_NOTICES.md` 与 `/app/licenses/`；便携构建将其嵌入 SEA 资源（首次解压到 `%USERPROFILE%\.devflow-ai\app-<hash>/`）并在 exe 同级复制 `THIRD_PARTY_NOTICES.md` 与 `licenses/`。
- [x] **Docker 镜像真实包含第三方许可证与 Debian 版权文件**：Dockerfile 构建期从已安装 Debian 包复制 `/usr/share/doc/{ffmpeg,python3,python3-pil,espeak-ng,fonts-noto-cjk,fonts-arphic-ukai,fontconfig}/copyright` 到 `/app/licenses/debian/<pkg>-copyright.txt`，并从 `/usr/share/common-licenses` 复制 `GPL-2.0.txt`、`GPL-3.0.txt`、`LGPL-3.0.txt`；构建期执行 `test -s` 逐项断言 `/app/LICENSE`、`/app/THIRD_PARTY_NOTICES.md`、`/app/licenses/` 关键文本（含 Node/Python/Pillow/edge-tts/GPL-2/GPL-3/LGPL-3/OFL 与全部 Debian 版权文件），任一缺失镜像构建失败；`deploy.sh` 在容器启动后再次 `docker exec` 校验并记录 `/app/licenses` 文件数量。实际线上构建验证：deploy job `20261218-145849-7fbf3f` 日志 `license files: OK 20 files`（Dockerfile 构建期 `test -s` 校验通过），详见 `docs/reports/test/2026-12-18-acceptance-fixes.md`。
- [x] **便携产物真实包含许可文件**：`scripts/build-portable.mjs` 将 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/` 打入 `app-bundle.json` 并在输出目录与 exe 同级复制；`tests/integration/portable-build.test.mjs`（2 例）真实构建单文件 exe 并断言 bundle、解压后的 app 目录与 exe 同级均存在 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/Node-MIT.txt`、`licenses/GPL-2.0.txt`、`licenses/GPL-3.0.txt`、`licenses/LGPL-3.0.txt`、`licenses/Noto-OFL-1.1.txt` 等（真实构建实测通过）。
- [x] **GPL / LGPL 合规**：FFmpeg（Debian 包，GPL-2.0-or-later）与 espeak-ng（Debian 包，GPL-3.0-or-later）以未修改发行版二进制形式安装在 Docker 镜像，通过独立进程调用、不静态/动态链接；edge-tts（LGPL-3.0-only AND MIT）通过 pip 安装未修改，以独立 Python 进程调用。许可证全文与 Debian 版权文件随镜像分发，源码获取链接见 `THIRD_PARTY_NOTICES.md` §3。便携 exe 不内嵌 FFmpeg/espeak-ng（FFmpeg 由用户首启从上游下载，属独立程序；espeak-ng 仅 Linux 容器兜底），仍随附声明与许可文本。
- [x] **字体许可**：Noto CJK（SIL OFL 1.1）与 Arphic UKai（Arphic Public License）仅随 Docker 镜像分发，OFL 全文在 `licenses/Noto-OFL-1.1.txt`，Debian copyright 在 `/app/licenses/debian/`；仅用于渲染/界面，不单独售卖字体，未改名再分发。便携 exe 不携带字体（使用系统/用户字体）。
- [x] **Wav2Lip**：权重与代码不包含在仓库、Docker 镜像或便携 exe 中，仅保留“自备权重”接口说明；上架页已注明需自行确认上游许可。
- [x] **CI/测试留痕**：`tests/integration/portable-build.test.mjs` 覆盖便携许可文件断言；`node scripts/check.mjs` 与全部测试结果见 `docs/reports/test/2026-12-18-acceptance-fixes.md`。
## 3. 上游来源

- Node.js：<https://github.com/nodejs/node/blob/main/LICENSE>（MIT）
- FFmpeg：<https://ffmpeg.org/legal.html>，Debian 包版权文件 `/usr/share/doc/ffmpeg/copyright`
- Python：<https://docs.python.org/3/license.html>（PSF-2.0）
- Pillow：<https://github.com/python-pillow/Pillow/blob/main/LICENSE>（MIT-CMU）
- edge-tts：<https://github.com/rany2/edge-tts>（LGPL-3.0-only AND MIT）
- espeak-ng：<https://github.com/espeak-ng/espeak-ng>（GPL-3.0-or-later）
- numpy：<https://numpy.org/doc/stable/license.html>（BSD-3-Clause）
- Noto CJK：<https://github.com/notofonts/noto-cjk>（SIL OFL 1.1）
- Arphic UKai：Debian `fonts-arphic-ukai` 包版权（Arphic Public License）
- 本产品：`LICENSE`（MIT）

> 说明：版本号来自 2026-12-18 Docker 构建日志与本地 `.tools`/`METADATA` 实测；最终上架页的“许可与第三方组件”字段可引用本文件；完整许可证全文已随仓库 `licenses/`、Docker 镜像 `/app/licenses/` 与便携 exe 随包文件分发，无需另行附送。
