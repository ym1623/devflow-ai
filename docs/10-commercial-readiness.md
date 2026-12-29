# 10 · 商用上架准备清单与验收记录

- **日期**：2026-12-18
- **范围**：P6 硬化（T-32…T-36）：任务恢复与可观测性、动作条缓存、火柴人引擎一致性、片头标题避让 PiP、商用运维（备份 / 清理 / 优雅停机 / 健康检查）
- **结论**：**可提交 stream 上架（受控商用/内测）**。主线出片、恢复、缓存、多用户认证+RBAC、本地离线 TTS 兜底、异地加密备份+恢复演练、监控告警、健康检查与公网部署链路均已验证；平台自动发布（T-27）、3D 数字人（T-26）、多租户/计费/SSO 与平台后台实名信息为明确后置/外部依赖（见 §6–§8 与 `docs/13-stream-submission/`）。

## 1. 交付清单

| 任务 | 内容 | 提交 | 验证 |
| --- | --- | --- | --- |
| T-32 | 启动恢复 `running/queued` → `interrupted`；项目释放；任务日志耗时分解；`VOICESTAGE_LOG=1` 结构化 JSON 日志 | `342de35` | `tests/integration/recovery.test.mjs`（5 例）+ `tests/unit/observability.test.mjs`（3 例）；真实渲染日志含 `耗时分解：配音 … · 插图 … · 人物动画 … · 合成 … · 总耗时 …` |
| T-33 | 无角色底板 + 36 帧动作条缓存：scene/seed/尺寸/表情/标注/帧数/引擎哈希；`.tmp-*` 原子写入；统一 36 帧 3 秒循环 | `ab82ea4` | `tests/unit/motion-cache.test.mjs`（6 例）：同参数二次命中、8 参数各自区分 key、缺帧重建、失败无残留 |
| T-34 | 火柴人 skill / Python 引擎 / TS 规则一致；`--check` 自检；20 场景与确定性/隐藏角色/动画冒烟测试 | `b2b8ae4` | `tests/unit/stick-engine.test.mjs`（7 例）；`stick_illustration.py --check` 返回 `ok:true` |
| T-35 | 片头标题限制在 PiP 左侧安全区（`\clip` + 3 行换行，不以下一行标点开头） | `d2e4fe4` | `tests/unit/media-title.test.mjs`（7 例，3 画幅 × 2 分辨率）；30 秒成片抽帧目检无重叠 |
| T-36 | 备份脚本、启动清理过期临时目录与缓存暂存、优雅停机、健康检查补齐 DB/字体/插图引擎/磁盘、商用清单 | `fcd8e2d` / `bee9822` | `tests/integration/backup.test.mjs`（5 例）+ `maintenance` / `lifecycle` / `disk-health` 单元测试；`/api/health` 新 checks |
| T-25 | 内容配方化：账号级语气 / 句式 / 金句密度 / 语言，预设与优先级，创建/设置/账号/批量 UI | `de25b73` | `recipe.ts` + 迁移 `0003`；`recipe.test` / `script-recipe.test` / `api.test` 配方用例 |
| T-28 | 多语言：英文脚本模板、英文音色自动匹配、英文单词断行（ASS/SRT）、英文时长估算与 QC | `33a95ec` | `script-en.test` / `media-en-subtitle.test` / `tts-voice.test` |
| T-23 | 长视频分段渲染 2–3 段并行（有界并发、按索引拼回、失败收敛） | `e3a4683` | `concurrency.test` |
| T-29 | 前端 `project.js` 按面板拆分为 `views/project/*` 模块 | `3631c31` | `project-panes.test` + 浏览器冒烟 17/17 |
| T-24 | 便携单文件可执行：Node SEA 嵌入资源 + 首启解压 + 自动探测 Python + 首启下载 ffmpeg | `f0debde` | `portable.test`（4 例）+ `portable-build.test`（2 例，真实 exe 无 Node PATH 启动）；`docs/12-packaging.md` + ADR-0004 |
| T-37 | 多用户认证 + RBAC（admin/editor/viewer）、scrypt 哈希、会话/Cookie/CSRF/登录限流、admin 初始化/重置、平滑 hybrid→users 切换与回滚 | `e2d432a` | `auth.test`（6 例）+ `auth-rbac.test`（7 例）+ 既有 Basic/off 测试；线上 deploy `20261218-131351-937aed` hybrid 验证通过后切 users，健康 200 migrations=4、未登录 `/api/projects` 401 JSON、登录/Cookie/CSRF/注销验证通过 |
| T-38 | Edge TTS 自动重试 + 本地离线兜底（Windows SAPI / Linux espeak-ng）、`/api/health` 与任务日志降级状态 | `63c5399` | `tts-fallback.test`（6 例）+ 集成模拟 Edge 失败仍真实出片（2 例）；Docker 构建内置 espeak-ng 中文自检；ADR-0006 |
| T-39 | 每日异地加密备份（DB+media/uploads，保留 7 份）+ 真实恢复演练、监控告警（health/磁盘/任务失败/TTS 降级，ntfy+飞书） | `c63c5fd` | `ops.test`（5 例）；线上 deploy `20261218-132333-325e2a`：备份仓库 `ym1623/devflow-backups` commit `1898dc5`（6.11MB 加密归档）、恢复演练全匹配（integrity ok / 4 migrations / 3 项目 / 25 media 文件 / 1 用户）、ntfy+飞书告警实测成功、cron 已安装 |
| T-40 | stream 手动上架提交包：产品简介/定价/隐私支持 + 技术截图/演示/安装部署/第三方许可清单 + 外部依赖 | `3cec380` / `3dc1be3` | `docs/13-stream-submission/`（8 张真实 UI 截图、14.256s/1,043,898 字节真实成片且逐镜手工批注、许可清单、安装部署、外部依赖）；验收 P2/P3 修复：`3dc1be3` + 部署 job `20261218-145849-7fbf3f`，镜像内 `license files: OK 20 files`、便携 exe 实测携带 LICENSE/THIRD_PARTY_NOTICES/licenses；见 `docs/reports/test/2026-12-18-acceptance-fixes.md` |
| T-41 | 便携 exe Python/Pillow 依赖降低与跨平台限制记录 | `a7c1584` | `portable.test` 新增 5 组 Python 检测/自动 pip 安装/关闭安装/失败指引；`docs/12-packaging.md` 写明降级边界、未内置原因与 Linux/macOS 未实机验证限制 |
| T-45 | 口型同步环境/模型：离线锁定 ONNX Runtime CPU 依赖 + librosa 缓存预热；自研无头 runner（SCRFD 预检/对齐/mel/Wav2Lip 推理/融合）；权重 manifest/sha256 校验与安装脚本；`/api/health`/`/api/bootstrap` 返回 `lipSync` 降级状态；许可与非商用差距登记 | 见 M1 提交 | `lip-sync.test`（状态/校验/缓存键/超时/fake 回退）、`wav2lip-runner.test`（CLI 退出码/核心形状）、`lip-sync-status.test`（health/bootstrap 200 降级）；`node scripts/install-wav2lip-models.mjs --verify` 校验挂载卷权重；详见 `docs/reports/test/2026-12-21-lipsync-m1-t45-t47.md` |
| T-47 | 内置 2D 形象动画依赖恢复：Dockerfile 补 `numpy/pypinyin` 并断言 `PIL,numpy,pypinyin`；`avatar.ts` 缺失依赖原因透传；health/bootstrap `animation.ready` 恢复 | 见 M1 提交 | `avatar-engine.test`（真实 20 帧渲染/帧差/尺寸）、`avatar-animation.test`（容器/本地 health 与 bootstrap ready） |
| T-55 后续（2026-12-25） | 口型融合质量升级：Wav2Lip ONNX 嘴部椭圆掩膜 + 源脸高频细节迁移 + 轻度锐化 + 静默帧时序稳定；`--enhance 0|1` A/B；缓存版本 2；零新增依赖，provider/降级契约不变 | 见 worktree 分支提交 | `wav2lip-enhance.test` 4/4；`node scripts/check.mjs` 94 模块；单元 270/269 pass/1 skip；真实 4s 成片前后对比：嘴部 Laplacian 2.39×、Tenengrad 3.17×、色度误差 −18%、活跃帧比例不变、CPU 耗时 +4.9%；证据 `docs/review/lipsync-upgrade-2026-12-25/`、`docs/research/2026-12-25-lipsync-github-projects.md`、`docs/adr/0009-lipsync-quality-upgrade.md` |
| T-55 后续 v2（2026-12-28） | 口型 v2 打磨：修复独立复核 P2-5（`build_mouth_mask` 响应 `face_mode`/`pads`、统一粘贴窗口、移除死参数 `source_sub`）；`full_mask_gamma=0.6` 收敛脸颊锐化外溢；新增 60s 真实 E2E `tests/e2e/render-60s.test.mjs`；零新增依赖、旧 `enhance=0` 逐字节不变 | 见 worktree 分支提交 | `check` 94 模块；相关单测 44/43 pass/1 skip；全量单测 272/271 pass/0 fail/1 skip；集成 8/8；真实 4s A/B：嘴部 Laplacian 2.42×、脸颊 +1.58%（v1 +21.9%）、Tenengrad 3.13×、色度 −16.6%、活跃比例不变、耗时最终 +5.5%（满足 +<10%，波动内）；真实 TS `renderLipSync` 冒烟首次 10.272s/缓存 7ms 同 SHA；60s E2E 1/1 pass（渲染 233.18s、成片 73.08s、1080×1920 H.264+AAC、解码通过）；证据 `docs/review/lipsync-upgrade-2026-12-25/v2/`、`docs/adr/0010-lipsync-v2-cheek-convergence.md`；说明：60s E2E 为内置 2D 形象，上传照片 Wav2Lip 60s 成片未本轮重跑 |
| T-69（2026-12-29） | 口型 v3：60s 上传照片 Wav2Lip 真实 E2E（本机 CPU）+ 4s A/B 回归 + 脸颊 Tenengrad 残留评估；算法/产品代码不变，Wav2Lip 非商用许可红线不变 | 见 worktree 分支提交（待 PM 合入） | 新 `tests/e2e/render-60s-photo.test.mjs`（`E2E=1`，隔离 temp data/端口 8894，本地 SAPI 离线）**1/1 pass**：渲染 job wall **259.89s**（pipeline 总耗时 259.4s，口型同步 111.6s / 1907 帧），请求 60s → 成片 **76.4s**、1080×1920、H.264+AAC、全片解码通过、**7,845,418B**，日志含 Wav2Lip 开始/完成且无回退/缓存命中，`renderedWith` 含 `Wav2Lip 照片口型`；4s 指标与 v2 一致（嘴部 Lap 2.42×、脸颊 Lap +1.58%、色度 −16.6%、active 0.4948），`enhance=0`/`enhance=1` 及非默认变体 SHA 一致；脸颊 Tenengrad +25% 保留 v2（参数诊断不通过，见 ADR-0011）；门禁 check 94/相关单测 42 pass/全量 276 pass/集成 8/8；证据 `docs/review/lipsync-upgrade-2026-12-25/v3/`、`docs/adr/0011-lipsync-v3-60s-photo-e2e-cheek-assessment.md` |


## 2. 上线前检查清单

### 2.1 配置与安全

- [x] 服务器 `.env` 已配置初始管理员凭据（`DEVFLOW_AUTH_USER/PASS` 或 `DEVFLOW_BOOTSTRAP_ADMIN_*`，仅哈希入库）；`deploy.sh` 自动 `--env-file` 传入容器并先 hybrid 验证再切 `users`。首次登录后建议在「用户管理」重置强密码并创建编辑/查看账号。
- [x] 公网入口走 HTTPS（Cloudflare 代理 + 隧道）；`users` 模式下仅 `/api/health` 与静态登录页公开，其余 API、媒体、SSE 均需登录会话；Basic 已停用。
- [ ] `LLM apiKey` 等密钥只保存在 SQLite `settings` 表或服务器 `.env`，未写入仓库。
- [x] 口型同步许可已知差距（T-45，2026-12-21）：`instant-high/wav2lip-onnx-HQ` commit `35f25fe` 无根 LICENSE，Wav2Lip 权重/上游代码为非商用/研究许可；**本轮仅内测/演示技术闭环，禁止进入对外商用发布包**。权重不入 git/镜像/便携包，只挂载在 `data/models/wav2lip-onnx-hq/`；正式商用前必须取得 Sync Labs 授权/接入商业 API，或升级 GPU（≥8GB VRAM）改用 MuseTalk(MIT)/LatentSync(Apache-2.0)。依赖许可（onnxruntime MIT、opencv Apache-2.0、librosa ISC、scipy BSD、soxr LGPL-2.1-or-later、pypinyin MIT、numpy BSD）已登记于 `THIRD_PARTY_NOTICES.md` 与 `docs/13-stream-submission/04-third-party-licenses.md`。
- [ ] 上传仅接受通过文件头校验的 PNG/JPG/WebP，单请求上限 2 MB（JSON）/ 10 MB（上传）。
- [x] 多用户认证 + RBAC 已上线（管理员/编辑/查看）；多租户/SSO/MFA/平台账号体系与计费后置（见 §6）。

### 2.2 数据与备份

- [ ] 首次部署后执行一次 `node scripts/backup.mjs --keep 7`（默认输出到 `$VOICESTAGE_DATA/backups`，容器内即持久卷 `/app/data/backups`）并确认 manifest 中 `database.integrity = "ok"`。
- [ ] 用 cron / systemd timer 每日定时备份；至少保留 7 份，并将备份复制到与宿主机不同的位置。
- [ ] 定期做恢复演练：停服 → 复制 `voicestage.db`、`media/`、`uploads/` 回 `data/` → 删除旧的 `-wal` / `-shm` → 启动服务 → 打开项目与任务中心核对。
- [ ] 备份目录在容器内可通过 `--out /app/data/backups`（位于挂载卷）或宿主机挂载路径输出。
- [ ] 磁盘剩余空间低于 `DEVFLOW_MIN_FREE_MB`（默认 500 MB）时 `/api/health` 返回 503，监控告警已配置。

### 2.3 运行与可观测性

- [ ] `/api/health` 返回 200 且 `ok:true`，`ffmpeg` / `db` / `fonts` / `illustration` / `disk` 均为 `ok:true`。
- [ ] 服务器 `.env` 建议设置 `VOICESTAGE_LOG=1`，将 JSON 行（`kind:"http" | "job" | "recovery" | "cleanup" | "shutdown"`）交给日志采集。
- [ ] 任务中心能看到阶段、进度、错误与「耗时分解」；服务重启后旧任务显示「已中断」并可一键重试。
- [ ] 停服使用 SIGTERM / SIGINT（`docker stop` 亦可）：服务停止接收连接、取消活动任务、WAL checkpoint、关闭 SQLite 后退出；未完成任务下次启动自动恢复为 `interrupted`。
- [ ] `data/tmp` 中超过 `VOICESTAGE_TMP_TTL_HOURS`（默认 24 小时）的目录与 `data/cache/motion/.tmp-*` 在启动时自动清理；`data/cache/` 可随时安全清空。

### 2.4 部署与回归

- [x] `node scripts/check.mjs` 全绿（75 模块）。
- [x] `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` 全绿（151 例：单元 108 + 集成 43）。
- [ ] `E2E=1 node --test "tests/e2e/*.test.mjs"` 通过（真实 30 秒成片，含耗时分解断言）。
- [ ] 浏览器冒烟 `tests/browser/ui-smoke.mjs` 通过（17 项）。
- [x] 线上 `https://devflow.codit.top/api/health` 返回 200 且 `ok:true`（migrations=4，tts.local=espeak）；未登录 `/api/projects` 返回 401 JSON（无 Basic 挑战），`/` 返回登录页 200。
- [ ] 通过 `cf.codit.top` 的 `deploy_repo` 使用仓库 `deploy.sh` 重新部署，构建与健康检查成功。

## 3. 运维 SOP

### 3.1 部署 / 升级

```bash
# 由 cf.codit.top 的 deploy_repo 调用仓库 deploy.sh；本地手工等价命令：
git pull
node scripts/check.mjs
node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
./deploy.sh        # Docker 构建 + 启动 + 等待 /api/health
```

迁移只增不改，启动时自动应用；回滚代码不需要回滚数据库（需要回滚数据时用备份恢复）。

### 3.2 备份与恢复

```bash
# 备份（服务运行中可执行，VACUUM INTO 保证一致性；默认输出到 data/backups）
node scripts/backup.mjs --out ./backups --keep 7

# 产物：backups/devflow-backup-YYYYMMDD-HHMMSS/
#   voicestage.db   已做 integrity_check 的 SQLite 快照
#   media/          data/media 完整副本
#   uploads/        data/uploads（若存在）
#   manifest.json   大小、sha256、迁移列表、表行数、恢复提示

# 恢复
docker stop <container>            # 或停止 node 服务
cp backups/<name>/voicestage.db data/voicestage.db
rm -rf data/media data/uploads && cp -r backups/<name>/media data/media
cp -r backups/<name>/uploads data/uploads 2>/dev/null || true
rm -f data/voicestage.db-wal data/voicestage.db-shm
docker start <container>           # 启动会自动应用未应用迁移
```

### 3.3 健康检查与排障

`GET /api/health`（无需认证，供负载均衡/容器/编排器探活）关键字段：

```jsonc
{
  "ok": true,
  "ffmpeg": { "ok": true, "path": "…", "version": "…" },
  "db": { "ok": true, "path": "…", "migrations": 2 },
  "fonts": { "ok": true, "family": "KaiTi", "files": 1, "path": "…" },
  "illustration": { "ok": true, "ready": true, "python": "…", "script": "…" },
  "disk": { "ok": true, "freeBytes": 0, "totalBytes": 0, "freePercent": 0, "minFreeBytes": 0 },
  "tts": { "edge": true, "sapi": false },
  "llm": { "configured": false },
  "queue": { "pending": 0, "running": false, "activeJobId": null }
}
```

任一项关键检查失败时返回 HTTP 503（`ok:false`），Docker `HEALTHCHECK` 与 `deploy.sh` 的 `curl -fsS` 会判定失败。

| 现象 | 排查 |
| --- | --- |
| `/api/health` 503 | 看 `db` / `fonts` / `illustration` / `disk` 对应 `message`，检查字体包、Python/Pillow、磁盘剩余空间 |
| 任务卡在「已中断」 | 服务重启导致；在任务中心点「重试」即可重新入队 |
| 渲染异常慢 | 看任务日志「耗时分解」；首次生成动作条会入缓存，同场景跨项目会命中 `data/cache/motion` |
| 备份失败 | 确认 `data/voicestage.db` 存在且有读权限；检查输出目录可写；失败不会留下 `.tmp-*` 半成品 |
| 端口/进程退出 | `docker logs` 搜索 JSON 行 `kind:"shutdown"`；数据写入是同步 SQLite，下次启动自动恢复 |

## 4. 验收实测记录（2026-12-18，本地 Windows + Node 24.19）

本批（T-37…T-41）最终校验：`node scripts/check.mjs` 75 模块可解析；`node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` **151 例通过 / 0 失败**（单元 108 + 集成 43）；E2E 真实 30 秒成片通过；浏览器冒烟 17/17 通过。详细见 `docs/reports/test/2026-12-18-stream-release-batch.md`。

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 静态检查 | `node scripts/check.mjs` | ✅ 75 个模块可解析 |
| 单元 + 集成 | `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | ✅ 151 例通过（单元 108 + 集成 43，0 失败，约 46s） |
| 真实引擎自检 | `.tools/pyenv/Scripts/python.exe backend/engines/stick_illustration.py --check` | ✅ `ok:true`，20 场景 / 8 表情 / 16 姿势 / 36 帧 |
| 30 秒真实成片 | E2E + T-35 抽帧验证 | ✅ E2E 1 例通过（86.7s）；标题/PiP 抽帧无重叠，耗时分解可见 |
| 浏览器冒烟 | `tests/browser/ui-smoke.mjs`（headless Edge CDP） | ✅ 17/17 通过（T-25/T-28/T-29 后复跑，含真实渲染完成、成片播放、图文版 8 页、控制台无异常） |
| 任务恢复与重试 | `tests/integration/recovery.test.mjs` | ✅ running/queued → interrupted，项目释放，retry 实际执行流水线 |
| 备份/恢复 | `tests/integration/backup.test.mjs` | ✅ 快照可恢复、integrity ok、`--keep` 保留最新 |
| 健康检查 | `tests/integration/api.test.mjs` | ✅ `db` / `fonts` / `illustration` / `disk` 新增 checks 全部 ok |
| 线上部署（验收修复） | `deploy_repo` job `20261218-145849-7fbf3f`（`ref=main` @ `3dc1be3`，`deploy.sh`，端口 8121；前序 `20261218-135007-9c6c63` @ `3cec380`） | ✅ hybrid→users 认证验证通过；容器许可校验 `license files: OK 20 files`；告警实测 ntfy HTTP 200 + 飞书 sent；监控 dry-run 通过；加密备份保留 3/7（commit `f1019dc`）+ 恢复演练 integrity=ok / 4 migrations / 3 项目 / 25 media 全部匹配；公网 `/api/health` 200 `ok:true`（migrations=4）、`/api/projects` 未登录 401 JSON、`/` 200 |

## 5. 性能与容量记录

- 30 秒 9:16 成片（3 镜、3 张手绘图、36 帧动作条、2D 口型动画，1080p）实测约 78 秒（配音 12s + 插图 0.7s + 人物动画 2.2s + 数字人 38.3s + 合成 24.4s），耗时分解写入任务日志。
- 60 秒 9:16 成片（2026-12-28 本机 v2 E2E，6 镜、本地 SAPI 音色、内置 2D 形象+分镜动效+PPT 分镜，1080×1920）实测 job wall **233.18s**（约 3 分 53 秒）：配音 12.5s + 插图 3.9s + 数字人 129.6s + 分镜动画 30.3s + 合成 56.7s；请求 60s 实际成片 73.08s，5.79MB，H.264+AAC，全片解码通过；证据 `docs/review/lipsync-upgrade-2026-12-25/v2/e2e-60s-report.json`。上传照片 Wav2Lip 60s 成片未在本轮重跑。
- 60 秒 9:16 上传照片成片（2026-12-29 本机 T-69 真实 Wav2Lip E2E，6 镜、本地 SAPI 音色 `vo_huihui`、上传真人样本 `face-480x640.jpg`、Wav2Lip ONNX CPU + 分镜动效 + PPT 分镜 + 手绘/PPT 插图，1080×1920）实测渲染 job wall **259.89s**（pipeline 总耗时 259.4s）：配音 13.1s + 插图 4.7s + 口型同步 111.6s（1907 帧）+ 分镜动画 47.0s + 字幕 0.1s + 合成 82.8s；请求 60s 实际成片 76.4s，**7.85MB**，H.264/yuv420p/25fps + AAC 单声道 24kHz，全片解码通过；job 日志含 Wav2Lip 开始/完成、无缓存命中/回退，`renderedWith=本地 TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`；证据 `docs/review/lipsync-upgrade-2026-12-25/v3/e2e-60s-photo-report.json`、`v3/e2e-60s-photo.log`、`v3/e2e-60s-photo.mp4`、联系表/封面。
- 动作条/底板按参数哈希缓存在 `data/cache/motion`，同参数第二次渲染零重复绘制。
- 10 分钟 / 74 段插图仍走分段渲染，约 25 分钟量级（CPU）；单队列串行，未做分段并行（T-23）。
- 每 1 分钟成片约 5–8 MB，10 分钟约 60 MB；备份体积主要是 `data/media`。

## 5.1 异地备份、监控告警与费用（T-39）

- **方案**：服务器每天 03:17 由 `scripts/ops/offsite-backup.mjs` 调容器内 `scripts/backup.mjs`（`VACUUM INTO` DB 快照 + media/uploads）→ `openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000` 加密 → 推送到私有 GitHub 仓库 `ym1623/devflow-backups`（由服务器现有 gh token 自动创建，单提交保留最近 7 份）→ 解密最新归档做真实恢复演练（SQLite integrity、项目/任务/发布计划行数、migrations、media/uploads 文件数逐项比对）。
- **监控**：cron 每 10 分钟执行容器内 `scripts/ops/monitor.mjs`，覆盖 `/api/health`、磁盘剩余（<5GB 或 <3%）、近 30 分钟失败任务、TTS 降级/不可用；带冷却与任务去重；状态写 `data/ops-monitor-state.json`。
- **告警通道**：ntfy.sh 随机 topic（存服务器 `.env`，不入库；运维在 ntfy App 订阅）+ 复用现有 `/root/.config/feishu.json` 应用只读挂载进容器发送飞书消息；`scripts/ops/alert.mjs --test` 做真实投递验证。备份失败脚本自动发告警并非 0 退出。
- **运行方式**：由 `deploy.sh` 自动生成 `DEVFLOW_ALERT_NTFY_TOPIC` / `DEVFLOW_BACKUP_PASSPHRASE` 到服务器 `.env`、幂等安装 root cron、首次运行备份+恢复演练+告警测试；日志在 `data/ops-backup.log` / `data/ops-monitor.log`。
- **实测证据（2026-12-18，deploy job `20261218-132333-325e2a`）**：
  - 告警测试：`alert.mjs --test` → ntfy HTTP 200 + 飞书 sent；宿主机轮询 ntfy 确认收到 `VoiceStage 告警通道测试`；
  - 监控 dry-run：`health=true`、`disk.freeGb=5.47 / freePercent=3.5`（阈值 5GB/3%）、`failedJobs=0`、`tts.edge=true`、`tts.local.available=true / provider=espeak`；
  - 首次异地备份：备份 `devflow-backup-20261218-052404`（DB 159,744 字节 / media 25 文件 6.14MB）→ 加密归档 6,111,408 字节 SHA-256 `3d611217…` → 自动创建私有仓库 `ym1623/devflow-backups` 并推送 commit `1898dc51997ca3ef076c1002ce3e220b349f2b3b`（保留 1/7）；
  - 恢复演练：解密归档 → SQLite `integrity=ok`、migrations `[0001_init, 0002_project_outro, 0003_content_recipe, 0004_auth]`、projects=3 / jobs=0 / publishPlans=0 / users=1、mediaFiles=25 / uploadsFiles=0 与 manifest 完全一致；
  - cron：`17 3 * * *` 异地备份 + `*/10 * * * *` 监控（docker exec）已写入 root crontab；
  - 认证切换：hybrid 验证通过（Basic 仍在、会话可登录/注销）→ 切 users 验证通过（未登录 API 401 JSON 无 Basic 挑战、登录/Cookie/CSRF/注销旧会话失效均通过）。备用方案：若未来媒体备份超出 GitHub 仓库建议容量，再评估 Cloudflare R2（约 $0.015/GB/月）或 Backblaze B2。
- **风险**：服务器根盘当前已用 96%（约 7.2GB 可用），已受磁盘阈值告警监控；备份加密口令存服务器 `.env`，需运维异地另行保管，否则丢失后无法解密历史备份。

## 6. 已知差距与不做的项（诚实清单）

| 项 | 影响 | 现状 / 计划 |
| --- | --- | --- |
| 多用户认证/RBAC 已完成；无多租户隔离 / 自助注册 / MFA / SSO / 计费 | 单工作区共享数据，账号由管理员分配 | 平台统一结算则无需自建支付；对外开放注册与多租户隔离需后续任务；SSO 列企业定制 |
| Linux 容器本地离线 TTS 为 espeak-ng（T-38） | 兜底音质机械，弱于 Edge/SAPI；GPL-3.0 许可已登记 | 主链路仍用 Edge；长时间断网时兜底可保证出片；如需高质量离线可后续评估许可清晰的神经模型 |
| 平台自动发布（T-27） | 抖音/小红书等不能自动上传 | 目前导出发布包 + 发布台登记；需平台开放平台资质 |
| 便携单文件可执行（T-24） | 非开发用户可免装 Node | 已提供 Node SEA 单文件版；macOS 签名公证与内置 Python 留待后续 |
| 便携版仍依赖 Python 3 + Pillow（T-24 / T-41） | 有 Python 时自动补装 Pillow/numpy；无 Python 时素材生成/手绘/动作条跳过、完整出片可能受阻 | 已做清晰检测+自动补装+文档说明；未内置 Python 运行时（约 30–80MB/平台，需签名）；`docs/12-packaging.md` §4 写明限制与替代方案 |
| 前端组件已按面板拆分（T-29） | 维护成本降低 | 已完成 |
| 异地备份/恢复演练/监控告警已完成（T-39） | GitHub 私有仓库容量与加密口令保管 | 增量费用 ¥0/月；若媒体超出免费建议容量评估 R2/B2；`DEVFLOW_BACKUP_PASSPHRASE` 仅存服务器 `.env`，需运维异地备份口令 |
| 10 分钟长片不进自动 E2E | 约 25 分钟太慢 | 发版前手工跑并归档 |
| CI 只跑 check + unit | 集成/E2E 依赖本地工具链 | 新远端 GitHub Actions 已配置 check + unit |

## 7. 需要负责人决策或授权的事项

1. **认证与开放范围**：已按产品经理决策上线多用户登录 + RBAC（admin/editor/viewer），替代 Basic；自助注册/多租户/计费/SSO 仍后置，是否投入由负责人决定。
2. **付费资源**：是否开通付费 TTS（如 Azure/火山/OpenAI）与 LLM API，以解决 Linux 容器配音单点依赖并提升音质。
3. **平台发布资质**：抖音/小红书/视频号开放平台账号与发布权限（T-27）。
4. **备份与运维**：异地备份存储位置、保留周期、监控告警通道（邮件/IM）。
5. **公网域名与认证**：当前沿用 `devflow.codit.top` + 多用户会话/RBAC；如需 Cloudflare Access/统一登录（SSO）后续再评估。
6. **stream 平台资质（唯一外部依赖）**：开发者实名主体、客服邮箱、类目、结算设置需由平台后台有权限的账号填写；详见 `docs/13-stream-submission/07-external-dependencies.md`。截至 2026-12-18 其余技术/产品材料、截图演示、备份监控均已就绪，未发现其他需负责人确认事项。

## 8. 签署

| 角色 | 结论 | 日期 |
| --- | --- | --- |
| 实现 | T-32…T-36 + T-23/T-24/T-25/T-28/T-29 + T-37/T-38/T-39/T-40/T-41 完成，check/unit/integration/E2E/浏览器冒烟全绿，线上已切换多用户认证并验证备份/恢复/告警 | 2026-12-18 |
| 测试 | 见 `docs/reports/test/2026-12-18-commercial-hardening.md`、`docs/reports/test/2026-12-18-nonblocking-iteration.md`、`docs/reports/test/2026-12-18-stream-release-batch.md` | 2026-12-18 |
| 评审 | 见 `docs/reports/code-review/2026-12-18-commercial-hardening.md`、`docs/reports/code-review/2026-12-18-nonblocking-iteration.md`、`docs/reports/code-review/2026-12-18-stream-release-batch.md` | 2026-12-18 |

## 9. T-45–T-51 交付与验收状态（2026-12-22 更新，最终版）

- **已完成并上线（6c354e9）**：口型同步管线（真实照片 10s 冒烟 done 187.6s / 口型 97.4s；60s 彩排 done 690.0s / 口型 383.4s；无脸 warn 回退 done 53.0s）；分镜动效并行+压缩优化（30s 分镜 83.8s ≤90s；60s 分镜 156.4s ≤180s）；PPT 双版式与手绘风格；T-50a 线上证据见 `docs/reports/test/2026-12-21-t50a-online-rehearsal.md`。
- **T-50b 已部署上线并完成线上抽检（2026-12-22）**：复评残留 P2/P3 修复、T-49 非预览增强设置与状态展示（F6 预览 P1 延后）、许可复核（`THIRD_PARTY_NOTICES §5` 与 `deploy/docker/requirements-lipsync.lock.txt` 审计锁，Dockerfile 当前按直接依赖安装）；最终门禁 check 92 / 全量 271 tests / 270 pass / 1 skip / 0 fail / E2E 3/3 / 浏览器冒烟（T-50b 25/25，最终 main 复跑结果见验收报告）；应用代码 `80d0e44` 部署 job `20261222-032518-5212ef` success，offsite 修复首次在线通过，30s 照片口型 done 344.6s、ROI 等价抽检通过；详见 `docs/reports/acceptance/2026-12-21-t50-acceptance.md` 与产品报告 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`。
- **2026-12-24 交付补强**：T-58 已落地媒体 URL 版本化（`?v=`，覆盖成片/音轨/字幕/封面/插画/自定义图/图文版，T-54 关闭）；T-59 已将渲染 ASS 落盘到 `subtitles.ass` 并在 `media.assUrl` 暴露（含发布包 zip 导出），原始 ASS 未持久化项关闭。全量 check 94 模块、单元+集成 322 例（321 pass / 1 POSIX skip / 0 fail）、E2E 30 秒真实成片通过（110s）；已部署线上（deploy job `20261224-102600-2ab90b` success，代码 `14a2374`；线上 `/api/health` 200 `ok:true`/migrations=5，前端已含 ASS 下载入口，未登录 `/api/projects` 401 JSON），详见 `docs/reports/acceptance/2026-12-24-media-version-ass-deploy.md`。
- **已知差距/未关闭项**：AC13 F6 预览 P1 延后；Wav2Lip 非商用红线、内测定位与商用替换路径；T-52 工作室自动化、T-53 compare 留白（已并入 T-56 视觉升级）、T-55 Wav2Lip 输入/mel/chroma 深度探索（本轮 03cfb85 已修口型静止+偏色并验收，其余探索不做）；**T-54 成片 URL 缓存已由 T-58 落地（2026-12-24）：所有成片/封面/字幕/插画/自定义图/图文版 URL 带 `?v=` 版本，重渲染后自动变化）**；v5 最终核心 60s 级案例 `job_3062e54452` done 688.7s 已实测（分镜 180.2s 贴 180s 边界记后续性能项）；集成/E2E 依赖本地 `data/voicestage.db` 与种子素材、CI 仅 check+unit；16:9/1:1 仅本地实帧；30s 成片 33.4s 含 3.2s outro。最终 Go/No-Go 以产品经理与评审签署为准。

## 10. T-69 口型 v3 / 60s 上传照片 Wav2Lip E2E 与脸颊评估（2026-12-29 本机验证，未部署）

- **交付**：`tests/e2e/render-60s-photo.test.mjs`（`E2E=1` opt-in，与既有 2D 60s E2E 分开；隔离 temp data/cache、端口 8894、本地 SAPI 离线、模型缺失/Python/ffmpeg 缺失 clean skip）；4s A/B 复跑与 TS `renderLipSync` 冒烟证据；脸颊 Tenengrad 诊断脚本与结论。算法/产品代码未改，Wav2Lip 非商用/研究许可红线原样保留。
- **真实 60s 上传照片 E2E**：1/1 pass；渲染 job wall 259.89s（口型同步 111.6s / 1907 帧），请求 60s → 成片 76.4s、1080×1920、H.264+AAC、全片解码通过、7,845,418B；非伪造路径证据见 job 日志 + `renderedWith`；报告/日志/联系表/封面/成片（<8MB）入库 `docs/review/lipsync-upgrade-2026-12-25/v3/`。
- **4s 回归**：嘴部 Laplacian 2.42×、Tenengrad 3.13×、脸颊 Laplacian +1.58%、脸颊 Tenengrad +25.0%、色度 MAE −16.6%、active 0.4948 不变；`enhance=0`（SHA `e47aa44d…`）与旧基线、`enhance=1`（SHA `a186595d…`）与 v2 逐字节一致；非默认 `face_mode/pads` 3 变体 SHA/大小与 v2 一致。
- **脸颊 Tenengrad 评估**：保留 v2（不通过削弱嘴部/过度柔化脸颊凑数）；同 4s 预测参数诊断表明 `gamma=0.35`、缩椭圆、降 detail/post-sharpen 均伴随嘴部 Lap/Tenengrad 或脸颊 Lap 退化，详细表见 ADR-0011 与 `v3/cheek-diag.json`；后续如需改进应按空间权重把锐化/细节限制在嘴部核心并重跑 A/B + 目检。
- **门禁**：check 94 modules；相关单测 44 tests/42 pass/0 fail/2 skipped；全量单测 278 tests/276 pass/0 fail/2 skipped；口型集成 8/8；日志 `v3/tests/`。
- **商用差距/未验证项**：Wav2Lip 权重/上游代码非商用/研究红线不变（权重不入 git/镜像/便携包，正式商用需授权或 GPU 替代，见 `docs/10-commercial-readiness.md` §2.1/§7 与 `THIRD_PARTY_NOTICES.md`）；无 GPU/Docker，未跑 GPU 替代模型；未在线部署/未抽检线上；60s E2E 为本地 SAPI 离线 TTS + 默认插图开启（成片 76.4s 由 SAPI 语速决定）；既有 2D 60s / 30s E2E 与全量 integration 其他文件本轮未重跑；runner 进度行中文在 Windows 管道下偶发乱码（未改代码）。
