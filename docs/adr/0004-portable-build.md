# ADR-0004 · 便携单文件可执行（Node SEA）

- **状态**：已采纳（2026-12-18）
- **相关**：T-24、`scripts/build-portable.mjs`、`scripts/portable-launcher.cjs`、`docs/12-packaging.md`

## 背景

目标用户里有一部分不是开发者：不愿意安装 Node、不会配置 .env，也不熟悉命令行。现有 Docker 部署对服务器友好，但桌面场景希望「下载一个 exe，双击就能用」。仓库坚持零运行时依赖、无构建步骤，不能为此引入大型打包器或改变运行时代码的模块结构。

评估过的方案：

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| `pkg` / `nexe` | 不采用 | 依赖老旧，对新 Node 版本和 ESM `.ts` 支持不佳；引入重打包链 |
| Electron / Tauri 桌面壳 | 不采用 | 体积与维护成本高；现有本地 Web 形态已满足使用，见 ADR-0001 |
| 分发「绿色文件夹」（node.exe + 源码 + launcher） | 不满足验收 | 不是单文件；用户仍要管理多个文件 |
| **Node SEA + 嵌入式资源包 + 启动器** | **采用** | Node 24 内置 SEA；运行时仍零 npm 依赖；单文件可执行 |

## 决策

1. **用 Node SEA（Single Executable Application）把应用变成单文件**：
   - 构建脚本把运行时所需文件（`backend/src`、`backend/engines`、`backend/skills`、`frontend/public`、`database/migrations`、`database/seeds`、`scripts/backup.mjs`、`package.json`）打包为 `app-bundle.json`，通过 SEA `assets` 嵌入可执行文件。
   - SEA 主脚本是 `scripts/portable-launcher.cjs`（CJS，因为 SEA 主脚本以 CommonJS 方式注入）：首启把资源解压到 `~/.devflow-ai/app-<内容哈希>/`，设置数据目录 `~/.devflow-ai/data`、工具目录 `~/.devflow-ai/tools`，然后动态 `import()` 解压出的 `backend/src/server.ts`。实测 Node 24 SEA 允许从文件系统动态导入 ESM / `.ts`（类型剥离默认开启），因此不需要为打包改写服务端模块结构。
   - 应用版本变化时资源哈希变化，自动解压到新目录，旧目录可安全删除。
2. **构建期依赖 `postject`**：SEA 只生成 `blob`，注入 Node 可执行文件需要 postject。它只在构建阶段使用，登记在 `package.json` 的 `devDependencies`（`npm install` 仅打包时需要）；运行时、CI 的 check/unit、Docker 镜像都不依赖它。可用 `POSTJECT_CLI` 指定已有路径。
3. **首启引导下载 ffmpeg**：启动器检测 `FFMPEG_PATH`、`~/.devflow-ai/tools/ffmpeg` 与 PATH；缺失时自动下载免安装 ffmpeg 发行包（Windows 为 zip，用内置 zlib 实现 ZIP 解析/解压；Linux 为 tar.xz 用系统 tar 解压），失败则打印手动安装指引并继续启动（功能降级）。
4. **Python/Pillow 仍为可选前置**：启动器自动探测带 Pillow 的 Python 3 并写入 `VOICESTAGE_PYTHON`，未找到时打印指引；手绘插图与 2D 口型动画自动跳过，其余功能可用。打包内置 Python 运行时会显著增大体积且涉及跨平台分发，留待后续按需评估。
5. **不改变运行时零依赖原则**：服务端仍只用 Node 内置模块；SEA 可执行文件只是把现有 Node 运行时和源码装进一个文件。

## 后果

- 产物约 90MB（Node 24 + ~1MB 资源），首次运行会解压 89 个文件到用户目录并按需下载 ffmpeg。
- 运行时仍需要 Python 3 + Pillow 才能使用手绘插图 / 2D 口型动画（health 会如实返回 503 并给出 `illustration.message`）；完整离线免依赖的桌面体验需要后续把 Python 运行时也打包。
- 构建机需要 `npm install` 安装 postject（开发依赖）；不安装时 `build:portable` 给出明确报错，`--prepare-only` 与单测仍可运行。
- Linux/macOS 的 SEA 构建路径已实现（macOS 额外尝试 ad-hoc 签名），但当前实际验证以 Windows x64 为主；macOS 未签名/公证分发需另行处理。

## 复审条件

- Node 官方 SEA 自带注入能力（无需 postject）时，移除构建期 devDependency。
- 需要完整桌面安装器（开始菜单、自动更新、内置 Python）时，评估 Tauri 或换成带运行时的安装包。
