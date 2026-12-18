# 2026-12-18 · 线上阻断修复：FFmpeg 5.1 不支持 `-/filter_complex` 测试与部署记录

- **范围**：修复 `backend/src/media.ts` 的 `filterScript()` 在 Linux 容器（FFmpeg 5.1.9）下产出 FFmpeg 7+ 专属参数 `-/filter_complex` 导致所有成片在合成阶段失败的问题；补回归测试与容器真实渲染验证。
- **修复提交**：`bac4f22`（`fix(media): pass -filter_complex inline on Linux for FFmpeg 5.1`），已推送 `origin/main`。
- **线上部署**：job `20261218-182708-4ea6b8`（`ref=main` @ `bac4f22`，deploy script `scripts/ops/deploy-with-render-smoke.sh`），**success**，端口 8121。
- **容器真实渲染**：项目 `prj_d4d2017b15`，任务 `job_d3804a8779`，`status=done` / `progress=100`，成片 28s、2,373,560 bytes，容器 FFmpeg `5.1.9-0+deb12u1`。

## 1. 根因与修复

- 线上容器（`node:24-bookworm-slim` + Debian 12 `ffmpeg 5.1.9-0+deb12u1`）不认识 `-/filter_complex <file>`（FFmpeg 7+ 的选项文件语法），`renderVideo` / `renderVideoSegmented` / `renderDriverVideo` 均经 `filterScript()` 传入该参数，导致 63%「合成」阶段全部失败并报 `Unrecognized option '/filter_complex'`。
- 修复：`filterScript(workDir, name, filter, platform = process.platform)` 按平台分流：
  - `win32`：继续写滤镜文件并返回 `['-/filter_complex', file]`（本机 FFmpeg 9.1 支持，绕过 32k 命令行上限）；
  - 非 `win32`（Linux/macOS）：直接返回 `['-filter_complex', filter]` 内联传递（Linux `ARG_MAX` 约 2MB，足够容纳滤镜图），不再产出 `-/` 选项文件语法。
- 没有采用 `-filter_complex_script`：FFmpeg 7+ 已弃用/移除该选项，无法同时兼容容器 5.1.9 与本机 9.1；平台分流是唯一同时兼容两版的最小改动。
- `tests/unit/media-filter-script.test.mjs` 新增 3 例：linux/darwin 分支不产出 `-/filter_complex` 也不写文件；win32 分支仍写 `-/filter_complex <file>`；当前平台生成参数用真实 ffmpeg 跑最小滤镜图成功。
- 同步修正 `AGENTS.md` 中过时的「统一改用 `-/filter_complex <文件>`」指引，改为统一走 `filterScript()`。

## 2. FFmpeg 5.1.9 兼容性核对（`media.ts` / `preview.ts` / `server.ts`）

除 `-/filter_complex` 外未发现其他 FFmpeg 7+ 专属参数/滤镜：

| 位置 | 选项 / 滤镜 | 5.1.9 可用性 |
| --- | --- | --- |
| `mixBgm` | `aformat`、`apad=whole_dur`、`asplit`、`atrim`、`afade`、`sidechaincompress`、`amix=inputs=2:duration=first:normalize=0`、`alimiter=limit=0.95` | 均存在（`amix normalize` 4.4+，`alimiter`/`sidechaincompress` 更早） |
| `renderVideo` / 分段 / driver | `scale=...:force_original_aspect_ratio=increase\|decrease`、`crop`、`zoompan=...:fps=`、`setsar=1`、`overlay=...:eval=frame:format=auto:shortest=1`、`format=rgba\|yuv420p`、`fade=...:alpha=1`、`enable='between(t,...)'`、`drawbox=...:t=fill`、`subtitles=...:fontsdir=...`、`tpad=stop_mode=clone:stop_duration=8` | 均存在（`overlay format=auto`、`zoompan fps`、`tpad` 在 4.x/更早即支持） |
| 输入 / 输出 / 进度 | `-loop 1`、`-framerate`、`-start_number`、`-stream_loop -1`、`-filter_complex`、`-map`、`-ss`/`-t`、`libx264`、`aac`、`-movflags +faststart`、`-progress pipe:1`、`-nostats`、`-f concat -safe 0`、`-frames:v 1 -q:v 3` | 均存在 |
| `preview.ts` / `server.ts` | 内联 `-filter_complex`、`-vf scale=...:force_original_aspect_ratio=decrease,pad=...`、`-f lavfi anullsrc` | 均存在 |

说明：上述滤镜/参数中除 driver 的 `tpad` 与分段路径的若干分支外，均由下方容器内真实 28 秒成片渲染实际执行验证。

## 3. 自动化校验（本地真实结果）

```text
$ node scripts/check.mjs
✓ 78 modules parse

$ node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
ℹ tests 166
ℹ pass 166
ℹ fail 0

$ $env:E2E=1; node --test tests/e2e/render.test.mjs
✔ a project renders to a playable mp4 (83026.0019ms)
ℹ tests 1 / pass 1 / fail 0
```

- 新增 `tests/unit/media-filter-script.test.mjs` 3/3 通过（含 Windows 本机 FFmpeg 9.1 最小滤镜图实测）。
- 新增部署/容器烟测脚本在本地 users 模式临时服务上实测通过：`render-smoke.mjs --duration 15` 创建项目、渲染完成 `done`、成片 28s / 2.6MB（FFmpeg 9.1）。
- E2E 30 秒真实渲染 1/1 通过，确认 Windows 选项文件分支无回归。

## 4. 部署与容器真实渲染证据

- **部署**：`deploy_repo(repo='https://github.com/ym1623/devflow-ai.git', subdomain='devflow-ai', ref='main', deploy_script='scripts/ops/deploy-with-render-smoke.sh')` → job `20261218-182708-4ea6b8`，`state=success`，`https://devflow-ai.codit.top` verify 200。`deploy.sh` 内 hybrid→users 认证校验、许可文件、告警、监控、备份恢复演练与测速均通过，`[deploy] DEPLOY success: devflow-ai (auth mode: users)`。
- **容器健康**：部署后公网 `GET https://devflow-ai.codit.top/api/health` 200，`ok:true`、`ffmpeg.version=ffmpeg version 5.1.9-0+deb12u1`、`db.ok=true`、`fonts.ok=true`；ingress 仍指向 `127.0.0.1:8121`，tunnel `active=True ready=True pid=1878529` 未变。
- **容器真实渲染（≥15s）**：部署脚本随后在新容器内执行 `node /app/scripts/ops/render-smoke.mjs --duration 30`：
  - 项目：`prj_d4d2017b15`（新建验证项目，标题 `FFmpeg 5.1 容器渲染验证 …`）
  - 任务：`job_d3804a8779` → `status=done`、`progress=100`、`stage=已完成`
  - 成片：`durationSec=28`、`videoBytes=2,373,560`、`videoUrl=/media/projects/prj_d4d2017b15/video.mp4`、`renderedWith=Edge TTS + 动态手绘 + FFmpeg`
  - 耗时分解：`配音 14.6s · 插图 3.0s · 人物动画 8.2s · 合成 124.9s · 总耗时 150.7s`
  - 结果行：`{"ok":true,"jobId":"job_d3804a8779",...,"ffmpegVersion":"ffmpeg version 5.1.9-0+deb12u1 ..."}`
- **未触碰目标项目**：`prj_0212f0d7b9` 未被读取/修改/删除；烟测仅通过公开 API 新建独立验证项目，产品经理可在部署完成后自行对 `prj_0212f0d7b9` 点「重试渲染」验收。

## 5. 新增可复用烟测工具

| 文件 | 作用 |
| --- | --- |
| `scripts/ops/render-smoke.mjs` | 容器内运行：用容器环境管理员凭据登录本地 API，新建验证项目 → 入队渲染 → 轮询到 `done`，校验成片时长 ≥15s、文件大小 >100KB、可访问；不打印密码/Cookie/CSRF，不改既有项目。 |
| `scripts/ops/deploy-with-render-smoke.sh` | 供 `deploy_repo` 使用的部署包装脚本：先执行 `bash deploy.sh`，成功后 `docker exec` 运行 30 秒真实渲染烟测；普通部署仍可直接用 `deploy.sh`。 |

## 6. 结论

阻断根因已定位并修复，Windows 分支保持原行为、Linux 分支兼容 FFmpeg 5.1.9；单元/集成/E2E 全绿，修复已推送并部署线上，容器健康且真实渲染 28 秒成片为 `done`（`job_d3804a8779`）。
