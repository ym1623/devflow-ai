# 12 · 便携版打包与分发

面向**非开发用户**的单文件可执行版本：下载一个可执行文件即可启动 VoiceStage 口播工场，不需要安装 Node。实现与取舍见 `docs/adr/0004-portable-build.md`。

## 1. 构建

构建机器需要 Node ≥ 23.6；首次构建先安装构建期工具 `postject`（仅构建用，运行时零依赖）：

```bash
npm install                 # 安装 devDependencies（postject）
node scripts/build-portable.mjs            # 产物：dist/devflow-ai-<platform>-<arch>[.exe]
node scripts/build-portable.mjs --out dist --prepare-only   # 只生成资源包与 SEA blob，不注入
```

也可以 `npm run build:portable`。如果环境里已有 postject，可避免安装：

```bash
POSTJECT_CLI=/path/to/postject/dist/cli.js node scripts/build-portable.mjs
```

说明：

- 构建脚本把 `backend/src`、`backend/engines`、`backend/skills`、`frontend/public`、`database/migrations`、`database/seeds`、`scripts/backup.mjs`、`package.json`、`LICENSE`、`THIRD_PARTY_NOTICES.md` 与 `licenses/` 打包为嵌入资源（当前 105 个文件），并注入 Node 运行时副本；`LICENSE`、`THIRD_PARTY_NOTICES.md` 与 `licenses/` 同时复制到 exe 同级目录随包分发。
- 产物约 90 MB（Windows x64 实测 94 MB）。
- 当前实际验证平台为 Windows x64；Linux 使用相同流程，macOS 会额外尝试 `codesign --sign -`（发布分发仍需公证）。
- `dist/` 已被 `.gitignore` 忽略，产物不提交。

## 2. 运行与首次启动

双击可执行文件，或命令行运行：

```bash
./devflow-ai-win32-x64.exe
# 打开 http://127.0.0.1:8787/
```

首次启动会自动完成：

1. **解压应用**：把嵌入的 105 个文件（含 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/`）解压到 `~/.devflow-ai/app-<内容哈希>/`（Windows 为 `%USERPROFILE%\.devflow-ai\app-<hash>`），版本变化时自动使用新目录。
2. **准备数据目录**：`~/.devflow-ai/data` 存放 SQLite 与媒体（可用 `VOICESTAGE_DATA` 覆盖）。
3. **引导下载 ffmpeg**：若 `FFMPEG_PATH`、`~/.devflow-ai/tools/ffmpeg` 与系统 PATH 都找不到 ffmpeg，会下载免安装发行包并解压到 `~/.devflow-ai/tools/ffmpeg/bin`；下载失败会打印指引并继续启动（渲染不可用）。
4. **探测 Python + Pillow**：自动寻找 Python 3；找到但缺少 Pillow 时会尝试 `python -m pip install --user pillow numpy`（可用 `DEVFLOW_AUTO_INSTALL_PYTHON=0` 关闭自动安装），成功则写入 `VOICESTAGE_PYTHON`。找不到 Python 或安装失败时打印清晰指引并继续启动，但素材生成、手绘插图与 2D 口型动作条会被跳过（仅建议用于查看/排产，完整出片需要 Python 3 + Pillow），详见 §4。
5. **启动服务并打开浏览器**：默认监听 `127.0.0.1:8787`，1.8 秒后尝试打开浏览器；可用 `DEVFLOW_OPEN_BROWSER=0` 关闭。

| 环境变量 | 默认 | 作用 |
| --- | --- | --- |
| `DEVFLOW_HOME` | `~/.devflow-ai` | 便携版根目录（app-<hash>、data、tools） |
| `DEVFLOW_OPEN_BROWSER` | `1` | `0` 不自动打开浏览器 |
| `DEVFLOW_FFMPEG_URL` | 平台内置地址 | 逗号分隔的自定义 ffmpeg 压缩包 URL（zip / tar.xz） |
| `FFMPEG_PATH` / `FFPROBE_PATH` | 自动探测 | 显式指定 ffmpeg，跳过自动下载 |
| `VOICESTAGE_PYTHON` | 自动探测 | 显式指定带 Pillow 的 Python 3 |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | 监听地址（公网部署请使用 `DEVFLOW_AUTH_MODE=users` 多用户认证 + RBAC 并做好 HTTPS，见 `docs/08-deployment.md`） |
| `VOICESTAGE_DATA` | `$DEVFLOW_HOME/data` | 数据目录 |

FFmpeg 自动下载源（Windows）：`gyan.dev` 的 `ffmpeg-release-essentials.zip`，失败回退 GitHub release 同名 zip；Linux 使用 `johnvansickle.com` 的静态 tar.xz。下载内容只用于放到本地工具目录，不上传任何数据。

## 3. 数据、升级与卸载

- **数据与缓存**：`~/.devflow-ai/data` 是唯一需要备份的目录；`app-<hash>` 是解压缓存，删除后下次启动会重新解压；`tools` 可保留以复用已下载的 ffmpeg。
- **备份**：直接复制 `~/.devflow-ai/data` 目录即可完整备份；在装有 Node 或 Docker 的环境里，也可对同一数据目录执行 `node scripts/backup.mjs --out <目录> --keep 7`（数据格式与服务器版完全一致）。
- **升级**：替换可执行文件后直接运行，新的内容哈希会解压新版本并继续使用同一 `data/` 目录；数据库迁移在启动时自动应用。
- **卸载**：删除可执行文件与 `~/.devflow-ai` 即可；如自定义了 `VOICESTAGE_DATA`，一并删除对应目录。

## 4. Python 依赖评估与降级边界（T-41）

- **现状**：手绘插图（`stick_illustration.py`）、2D 动作条（`stick_animate.py`）、素材生成（`make-assets.py`）与 BGM（`make-bgm.py`）依赖 Python 3 + Pillow（BGM 另需 numpy）。Python 运行时未内置于 SEA 可执行文件。
- **本轮降低依赖的措施**：启动器明确区分「无 Python」「有 Python 无 Pillow」「有 Pillow」三种情况；有 Python 时自动执行 `pip install --user pillow numpy`（默认开启，`DEVFLOW_AUTO_INSTALL_PYTHON=0` 关闭）；`VOICESTAGE_PYTHON` 可显式指定解释器；失败时给出 python.org 下载链接、Windows PATH 勾选与手动 pip 命令。
- **未安装 Python 时的降级**：应用仍可启动，健康检查 `illustration` 如实报未就绪；菜单/项目/发布排期可访问；但首次素材（形象/背景/BGM）与手绘/动作条不会生成，完整渲染可能因缺少素材而失败——这不是完整功能模式，只是可诊断的降级形态。
- **未内置 Python 的原因**：官方 embeddable Python 与 Pillow/numpy 原生轮子体积约 30–80MB，且需要针对 Windows/Linux/macOS 分别打包与签名；本轮评估后选择「清晰检测 + 自动补装 Pillow + 文档说明」，未把 Python 打进 exe。
- **替代方案**：① 安装 Python 3 + Pillow（推荐个人桌面版）；② 使用 Docker 镜像（内置 python3-pil；numpy 未内置，BGM 生成会跳过，可自行在镜像中补装）；③ 企业内网可预置 `VOICESTAGE_PYTHON` 指向内部分发环境。后续如要做真正免依赖桌面安装器，可在安装包中捆绑 Python 运行时（需评估体积、签名与许可证）。
- **跨平台验证边界（诚实记录）**：Linux 的 espeak-ng 离线 TTS 已在 Docker 构建/健康检查中验证（`tts.local.provider=espeak`）；便携启动器的 Linux ffmpeg tar.xz 下载路径未在 Linux 桌面实机验证；macOS 产物未构建/未签名公证，需在 macOS 机器上构建并 `codesign/notarize`。Windows x64 已实测构建并运行。

## 5. 已知限制

- 仍需要 Python 3 + Pillow 才能生成手绘插图 / 2D 口型动画；未安装时其余功能可用，`/api/health` 的 `illustration` 会如实报未就绪。
- 当前未做代码签名与安装器；Windows SmartScreen 可能提示未知发布者。
- 自动下载 ffmpeg 需要网络；离线环境请提前放置 `~/.devflow-ai/tools/ffmpeg/bin/ffmpeg[.exe]` 或设置 `FFMPEG_PATH`。
- `postject` 仅用于构建期注入 SEA blob，不随应用运行时分发。
