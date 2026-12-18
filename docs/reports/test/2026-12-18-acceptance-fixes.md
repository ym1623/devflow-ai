# 2026-12-18 · stream 上架验收 P2/P3 修复与验证记录

- 触发：`docs/reports/acceptance/2026-12-18-stream-launch-acceptance.md`（产品经理复验：T-37…T-41 Go；上架提交包有条件通过，需修复 P2-1…P2-4 与 P3 文档项）
- 修复提交：`3dc1be3`（`fix: resolve stream submission acceptance P2/P3 findings and bundle licenses`）
- 部署验证：job `20261218-145849-7fbf3f`（`ref=main` @ `3dc1be3`，`deploy.sh`，端口 8121）**success**

## 1. 自动化校验（本地真实结果）

```text
$ node scripts/check.mjs
✓ 75 modules parse

$ node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
ℹ tests 154
ℹ pass 154
ℹ fail 0
ℹ duration_ms 49924.1675

$ $env:E2E=1; node --test tests/e2e/render.test.mjs
✔ a project renders to a playable mp4 (83922.9684ms)
ℹ tests 1 / pass 1 / fail 0
```

新增/更新测试：

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/illustration-overrides.test.mjs`（2 例） | 手工保存的插画 scene / 2–8 字 labels / expression 在渲染重规划时覆盖自动配置；非法 scene/expression 回退；labels 去空格、截断 8 字、最多 2 条；缺失/空配置不影响原计划 |
| `tests/integration/illustration-labels.test.mjs`（1 例） | 真实服务：创建项目 → `POST /api/projects/:id/illustrations` 保存 `labels:['留不住人']`、`scene:'target'`、`expression:'focused'` → 真实渲染完成 → 项目持久化与日志保留手工 scene/labels/expression 且视频产出（修复前会被 pipeline 自动提取覆盖） |
| `tests/integration/portable-build.test.mjs`（2 例，更新） | `--prepare-only` bundle 与解压后包含 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/Node-MIT.txt`、`GPL-2.0.txt`、`GPL-3.0.txt`、`LGPL-3.0.txt`、`edge-tts-LICENSE.txt`、`Noto-OFL-1.1.txt`；真实构建单文件 exe 后验证 exe 同级 `LICENSE`/`THIRD_PARTY_NOTICES.md`/`licenses/`（≥9 文件）与首次启动解压目录内许可文件实际存在 |

既有 151 例测试保持通过（含浏览器相关 API、离线 TTS 降级真实出片、认证/RBAC 等）。

## 2. P2-1 用户管理截图（真实重拍）

- 原因：首版截图在页面列表 API 尚未渲染完成时截屏，画面停在「正在载入…」。
- 修复：重拍脚本等待 `#user-list [data-user-row]` 出现且 `#view` 文本包含「角色权限」后再截图（并避免多次导航残留 SSE 连接导致请求排队的问题，禁用 bfcache 并提前拍摄）。
- 结果：`docs/13-stream-submission/screenshots/07-users-rbac.png`（1440×980）显示管理员 `@admin` 账号卡片、「管理员」「启用」徽章、编辑/删除按钮，以及下方「角色权限」完整说明（管理员/编辑/查看）；已目检确认。

## 3. P2-2 项目详情截图（稳定帧重拍）

- 修复：播放器等待视频加载后 `pause()` 并 `currentTime=4.5`（第二镜插画稳定窗口 2.6–6.4s 的中点），等待 seek 完成后截图。
- 结果：`docs/13-stream-submission/screenshots/04-project-shots.png`（1440×980）显示干净的手绘插画（标注「开头三秒」+「工具箱」）、右上画中画、底部字幕、项目信息与成本预估，无大头像残影/叠影；播放器时间显示 `0:04 / 0:14`；已目检确认。

## 4. P2-3 演示视频（重渲 + 手工批注）

- 服务端修复：`pipeline.ts` 渲染前用 `applySavedIllustrations()` 合并项目已保存的手绘配置（scene/labels/expression）；`POST /api/projects/:id/illustrations` 支持并校验 `expression`。否则重渲会把手动批注覆盖为自动提取的截断句（如「为什么你的口」）。
- 重渲参数：临时 `users` 模式真实服务 + bootstrap 管理员登录；720p、火柴人插画 + 36 帧动作条、2D 形象、字幕、FFmpeg 合成；4 镜脚本：
  1. 留不住人（手工批注：`留不住人`，插画窗口 0.4–1.4s）
  2. 开头三秒必须给出明确收益，让观众愿意继续看下去。（手工批注：`开头三秒`，2.6–6.4s）
  3. 一张手绘解释图，把抽象概念画成看得见的画面。（手工批注：`手绘图`，7.7–11.0s）
  4. 把这两步用在你的下一条口播里。（手工批注：`用起来`，12.3–14.2s）
- 渲染后校验项目 `media.illustrations[].labels` 仍为 `[["留不住人"],["开头三秒"],["手绘图"],["用起来"]]`（未被自动覆盖）。
- ffprobe 实测：H.264 720×1280 25fps + AAC，**时长 14.256s**，**1,043,898 字节**（约 1.04MB）；SRT 4 条，`poster.png`、`demo-info.json` 已更新。
- 抽帧目检（`ffmpeg -ss` 导出 PNG 后人工看图）：
  - 1.0s：干净插画 + 批注「留不住人」+ 画中画 + 字幕「留不住人」，无头像叠影；
  - 3.0s / 4.5s：干净插画 + 批注「开头三秒」+ 画中画 + 字幕，无头像叠影、无批注截断；
  - 8.5s：干净插画 + 批注「手绘图」+ 画中画 + 字幕；
  - 所有手工批注 2–8 字完整；场景默认第二标注（第一步/工具箱/方法）也为完整短语，无句子截断/重叠。
- 已同步 `docs/13-stream-submission/03-screenshots-demo.md` 与 `README.md` 的时长/大小/说明。

## 5. P2-4 许可与第三方声明随包分发

- 新增仓库根目录 `THIRD_PARTY_NOTICES.md`、`licenses/README.md` 与许可证全文（`Node-MIT.txt`、`Python-PSF-2.0.txt`、`Pillow-MIT-CMU.txt`、`edge-tts-LICENSE.txt`、`GPL-2.0.txt`、`GPL-3.0.txt`、`LGPL-3.0.txt`、`Noto-OFL-1.1.txt`、`numpy-BSD-3-Clause.txt`）。
- Docker：`deploy/docker/Dockerfile` 复制 `/app/LICENSE`、`/app/THIRD_PARTY_NOTICES.md`、`/app/licenses/`；构建期复制 Debian 包版权文件（`ffmpeg`、`python3`、`python3-pil`、`espeak-ng`、`fonts-noto-cjk`、`fonts-arphic-ukai`、`fontconfig`）与 `/usr/share/common-licenses/{GPL-2,GPL-3,LGPL-3}` 到 `/app/licenses/debian/`，并逐项 `test -s` 断言。`deploy.sh` 在容器启动后再次 `docker exec` 校验并记录数量。
- 便携：`scripts/build-portable.mjs` 把 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/` 打入 `app-bundle.json`（105 个文件）并在输出目录与 exe 同级复制；真实 exe 构建测试 2/2 通过，确认嵌入/解压/同级均含许可文件。
- 实际线上构建验证：deploy job `20261218-145849-7fbf3f` 日志显示 Dockerfile 许可校验通过，容器启动后 `license files: OK 20 files`；认证验证（hybrid→users）通过；告警实测 ntfy HTTP 200 + 飞书 sent；公网核验 `/api/health` 200 `ok:true`（migrations=4）、未登录 `/api/projects` 401 JSON（无 Basic 挑战）、`/` 200 登录页 HTML。
- `docs/13-stream-submission/04-third-party-licenses.md` §2 清单已全部改为 `[x]` 并去除自相矛盾描述，写明 GPL/LGPL 独立进程、未修改、源码链接及实际分发位置。

## 6. P3 文档修正

- `docs/11-stream-listing.md`：产品经理修正的旧句（Basic Auth → 多用户会话 + RBAC 详细描述）随本提交入库。
- `docs/12-packaging.md`：标题改为 `# 12 · 便携版打包与分发`；环境表 Basic Auth 提示改为 `DEVFLOW_AUTH_MODE=users` 多用户认证并指向 `docs/08`；更新资源包文件数 105 及许可文件说明。
- `docs/08-deployment.md`：删除与线上矛盾的旧 Basic Auth 段落，改为说明当前 `users` 模式、hybrid→users 平滑迁移与旧 Basic 仅作兼容/初始管理员凭据来源。
- `docs/09-acceptance-report.md`：§9 非阻塞迭代验收 与 §10 stream 上架冲刺验收 顺序已调整为 §9 在 §10 前；新增 §11 验收修复记录。

## 7. 结论

- P2-1、P2-2、P2-3、P2-4 与 P3 全部关闭；截图/演示已按产品经理要求真实重拍/重渲并目检；Docker 镜像与便携 exe 均真实包含许可文件并验证；线上代码已部署且认证/健康/备份/告警回归通过，等待产品经理复验签认。
