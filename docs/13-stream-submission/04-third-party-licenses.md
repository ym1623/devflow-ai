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

## 2. 合规操作清单（发版前）

- [x] 应用自身 `LICENSE`（MIT）保留在仓库根目录与镜像 `/app/LICENSE`（Dockerfile `COPY` 仅复制了 AGENTS/README 等；发布镜像时建议加入 `COPY LICENSE ./`——当前镜像构建上下文已有 `LICENSE`，下个镜像可补；源码仓库已具备）。
- [ ] Docker 镜像发布时随附：`/usr/share/doc/ffmpeg/copyright`、`/usr/share/doc/python3/copyright`、`/usr/share/doc/python3-pil/copyright`、`/usr/share/doc/espeak-ng/copyright`、`/usr/share/doc/fonts-noto-cjk/copyright`、`/usr/share/doc/fonts-arphic-ukai/copyright`、`/usr/share/doc/fontconfig/copyright`、Node LICENSE、`edge_tts-*.dist-info/LICENSE`。可在 Dockerfile 末尾增加 `COPY THIRD_PARTY_NOTICES.md /app/` 与 `RUN mkdir -p /app/licenses && cp ...`；当前通过本清单与上游许可证链接满足信息告知，商业发布前由产品/法务确认是否需随包附全文。
- [ ] 便携 exe 发布时随附 `LICENSE`、`docs/13-stream-submission/04-third-party-licenses.md` 与 ffmpeg/Node 许可证说明。
- [ ] GPL/LGPL 组件（FFmpeg、espeak-ng、edge-tts）均作为独立进程调用，不修改、不与应用代码静态链接；如修改其源码再分发，需按对应许可证开源修改。
- [ ] 字体仅用于渲染输出与界面；不单独销售字体文件；OFL 字体保留名称要求已满足（未改名再分发）。
- [ ] Wav2Lip 权重不打包、不预置下载链接；产品中仅保留“自备权重”接口说明。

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

> 说明：版本号来自 2026-12-18 Docker 构建日志与本地 `.tools`/`METADATA` 实测；最终上架页的“许可与第三方组件”字段可引用本文件，产品/法务如需完整许可证全文，可在此基础上附 `licenses/` 目录。
