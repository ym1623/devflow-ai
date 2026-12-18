# 10 · 商用上架准备清单与验收记录

- **日期**：2026-12-18
- **范围**：P6 硬化（T-32…T-36）：任务恢复与可观测性、动作条缓存、火柴人引擎一致性、片头标题避让 PiP、商用运维（备份 / 清理 / 优雅停机 / 健康检查）
- **结论**：**可上架受控商用 / stream 内测**。主线出片、恢复、缓存、备份、健康检查与公网部署链路均已验证；单用户认证、平台自动发布、多租户计费、本地离线 TTS 等列为上架后的明确差距（见 §7–§8）。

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
| T-24 | 便携单文件可执行：Node SEA 嵌入资源 + 首启解压 + 自动探测 Python + 首启下载 ffmpeg | `本次提交` | `portable.test`（4 例）+ `portable-build.test`（2 例，真实 exe 无 Node PATH 启动）；`docs/12-packaging.md` + ADR-0004 |

## 2. 上线前检查清单

### 2.1 配置与安全

- [ ] 服务器 `.env` 已设置 `DEVFLOW_AUTH_USER` 与强密码 `DEVFLOW_AUTH_PASS`（不入库、不提交；`deploy.sh` 自动 `--env-file` 传入容器）。
- [ ] 确认公网入口走 HTTPS（Cloudflare 代理 + 隧道/反代），`GET /api/health` 之外全部接口、页面、媒体与 SSE 均要求 Basic Auth。
- [ ] `LLM apiKey` 等密钥只保存在 SQLite `settings` 表或服务器 `.env`，未写入仓库。
- [ ] 上传仅接受通过文件头校验的 PNG/JPG/WebP，单请求上限 2 MB（JSON）/ 10 MB（上传）。
- [ ] 如接入真实用户，需替换 Basic Auth 为平台账号体系（见 §8）。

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

- [ ] `node scripts/check.mjs` 全绿（67 模块）。
- [ ] `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` 全绿（124 例：单元 89 + 集成 35）。
- [ ] `E2E=1 node --test "tests/e2e/*.test.mjs"` 通过（真实 30 秒成片，含耗时分解断言）。
- [ ] 浏览器冒烟 `tests/browser/ui-smoke.mjs` 通过（17 项）。
- [ ] 线上 `https://devflow.codit.top/api/health` 返回 200 且 `ok:true`；Basic Auth 拦截未授权访问。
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

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 静态检查 | `node scripts/check.mjs` | ✅ 67 个模块可解析 |
| 单元 + 集成 | `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | ✅ 124 例通过（单元 89 + 集成 35，0 失败，约 44s） |
| 真实引擎自检 | `.tools/pyenv/Scripts/python.exe backend/engines/stick_illustration.py --check` | ✅ `ok:true`，20 场景 / 8 表情 / 16 姿势 / 36 帧 |
| 30 秒真实成片 | E2E + T-35 抽帧验证 | ✅ E2E 1 例通过（86.7s）；标题/PiP 抽帧无重叠，耗时分解可见 |
| 浏览器冒烟 | `tests/browser/ui-smoke.mjs`（headless Edge CDP） | ✅ 17/17 通过（T-25/T-28/T-29 后复跑，含真实渲染完成、成片播放、图文版 8 页、控制台无异常） |
| 任务恢复与重试 | `tests/integration/recovery.test.mjs` | ✅ running/queued → interrupted，项目释放，retry 实际执行流水线 |
| 备份/恢复 | `tests/integration/backup.test.mjs` | ✅ 快照可恢复、integrity ok、`--keep` 保留最新 |
| 健康检查 | `tests/integration/api.test.mjs` | ✅ `db` / `fonts` / `illustration` / `disk` 新增 checks 全部 ok |
| 线上部署 | `deploy_repo` job `20261218-113853-3f0f2a`（`ref=main` @ `bce6880`，`deploy.sh`，端口 8121；前序 `20261218-112804-9ea0b7` / `20261218-113719-62b8e3`） | ✅ 镜像构建、容器启动、`/api/health` 通过；`https://devflow.codit.top` 与 `https://devflow-ai.codit.top` 均返回 200 `ok:true`（含新 `db`/`fonts`/`illustration`/`disk` checks）且未认证访问返回 401 Basic |

## 5. 性能与容量记录

- 30 秒 9:16 成片（3 镜、3 张手绘图、36 帧动作条、2D 口型动画，1080p）实测约 78 秒（配音 12s + 插图 0.7s + 人物动画 2.2s + 数字人 38.3s + 合成 24.4s），耗时分解写入任务日志。
- 动作条/底板按参数哈希缓存在 `data/cache/motion`，同参数第二次渲染零重复绘制。
- 10 分钟 / 74 段插图仍走分段渲染，约 25 分钟量级（CPU）；单队列串行，未做分段并行（T-23）。
- 每 1 分钟成片约 5–8 MB，10 分钟约 60 MB；备份体积主要是 `data/media`。

## 6. 已知差距与不做的项（诚实清单）

| 项 | 影响 | 现状 / 计划 |
| --- | --- | --- |
| 单用户 Basic Auth，无 RBAC / 多租户 / 计费 | 不能直接面向多账号 SaaS | 受控商用/内部 stream 可用；对外开放注册需平台账号体系与隔离（新任务） |
| Linux 容器只有 Edge TTS（SAPI 仅 Windows） | 云端配音中断时 Linux 上任务会失败（自动重试 2 次） | 监控配音失败率；建议后续接入付费/本地离线 TTS；需要负责人决策付费资源 |
| 平台自动发布（T-27） | 抖音/小红书等不能自动上传 | 目前导出发布包 + 发布台登记；需平台开放平台资质 |
| 便携单文件可执行（T-24） | 非开发用户可免装 Node | 已提供 Node SEA 单文件版；macOS 签名公证与内置 Python 留待后续 |
| 便携版仍依赖 Python 3 + Pillow（T-24） | 未装时手绘插图 / 2D 口型跳过，其余功能可用 | 打包内置 Python 运行时留待后续；`docs/12-packaging.md` 已写明 |
| 前端组件已按面板拆分（T-29） | 维护成本降低 | 已完成 |
| 备份为本地手动/定时，无异地与加密 | 宿主机磁盘损坏会丢备份 | 上架前由运维配置异地备份与保留策略 |
| 10 分钟长片不进自动 E2E | 约 25 分钟太慢 | 发版前手工跑并归档 |
| CI 只跑 check + unit | 集成/E2E 依赖本地工具链 | 新远端 GitHub Actions 已配置 check + unit |

## 7. 需要负责人决策或授权的事项

1. **认证与开放范围**：是否保持 Basic Auth 受控访问，或投入开发多用户登录/权限/计费（SaaS 上架必需）。
2. **付费资源**：是否开通付费 TTS（如 Azure/火山/OpenAI）与 LLM API，以解决 Linux 容器配音单点依赖并提升音质。
3. **平台发布资质**：抖音/小红书/视频号开放平台账号与发布权限（T-27）。
4. **备份与运维**：异地备份存储位置、保留周期、监控告警通道（邮件/IM）。
5. **公网域名与认证**：是否继续使用 `devflow.codit.top` + Basic Auth，或迁到 Cloudflare Access / 统一登录。

## 8. 签署

| 角色 | 结论 | 日期 |
| --- | --- | --- |
| 实现 | T-32…T-36 + T-23/T-24/T-25/T-28/T-29 完成，check/unit/integration/E2E/浏览器冒烟全绿 | 2026-12-18 |
| 测试 | 见 `docs/reports/test/2026-12-18-commercial-hardening.md`、`docs/reports/test/2026-12-18-nonblocking-iteration.md` | 2026-12-18 |
| 评审 | 见 `docs/reports/code-review/2026-12-18-commercial-hardening.md`、`docs/reports/code-review/2026-12-18-nonblocking-iteration.md` | 2026-12-18 |
