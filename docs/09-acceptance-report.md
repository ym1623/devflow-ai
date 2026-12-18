# 09 · 验收报告

- **日期**：2026-12-08
- **范围**：P5 工程化交付（目录重构为 agent 项目 + 迁移体系 + 种子外置 + 三层测试 + 文档）
- **结论**：**通过**，主线功能在重构后与原实现等价，测试全绿。

## 1. 交付物

| 类别 | 内容 |
| --- | --- |
| 工程骨架 | `docs/ frontend/ backend/ database/ tests/ deploy/ scripts/` + `AGENTS.md` `README.md` `.gitignore` `.env.example` |
| 后端 | `backend/src`（27 个模块）、`backend/engines`（12 个 Python 引擎）、`backend/skills` |
| 前端 | `frontend/public`（1 个 HTML + 1 个 CSS + 14 个 JS 模块） |
| 数据库 | `database/migrations`（2 个版本）、`database/seeds`（形象 7 / 音色 5） |
| 测试 | 单元 16 例 + 集成 8 例 + 端到端 1 例 |
| 部署 | `deploy/docker`（Dockerfile、compose）、`deploy/scripts/release.sh` |
| 脚本 | `dev` / `test` / `setup-tools`（sh + ps1）、`migrate.mjs`、`export-seeds.mjs`、`check.mjs` |
| 文档 | `docs/00–09` 十篇 + `adr/0001–0003` + 评审与测试报告 |

## 2. 验收项与结果

| # | 验收项 | 方法 | 结果 |
| --- | --- | --- | --- |
| A1 | 目录结构与设计原则一致 | 逐项对照任务书 | ✅ 见 §3 |
| A2 | 代码可解析、无语法错误 | `node scripts/check.mjs` | ✅ 46 个模块全通过 |
| A3 | 单元 + 集成测试全绿 | `scripts/test.ps1` | ✅ 24 例通过，11.9 秒 |
| A4 | 端到端能出片 | `E2E=1 node --test tests/e2e` | ✅ 30 秒片渲染 79.7 秒，产物齐全 |
| A5 | 迁移体系可用 | `node scripts/migrate.mjs` | ✅ `0001_init`、`0002_project_outro` 已应用，`schema_migrations` 有账本 |
| A6 | 种子数据外置生效 | 空库启动 → `/api/bootstrap` | ✅ 7 形象 / 5 音色来自 `database/seeds/*.json` |
| A7 | 二进制不进仓库 | 检查 `.gitignore` 与目录 | ✅ `.tools/`、`data/` 均忽略 |
| A8 | 新机器零手工步骤 | 空数据目录启动 | ✅ 自动建库、迁移、种子、生成素材 |
| A9 | 主线功能等价 | 创建项目 → 渲染 → 校验产物 | ✅ 60 秒项目 59.8 秒成片，插图/字幕/封面齐全 |
| A10 | 长视频不回归 | 10 分钟项目（74 段插图）复渲 | ✅ 分段渲染，660 秒成片，全部 74 段入片 |
| A11 | 云端配音失败不阻断 | 观察 e2e 期间网络抖动 | ✅ 自动重试 + SAPI 兜底，任务继续 |
| A12 | 文档可指导改动 | 按 `AGENTS.md` 走一遍「改一处 + 加测试」 | ✅ 流程自洽，命令可复制执行 |

## 3. 目录设计原则对照

| 目录 | 作用 | 落实方式 |
| --- | --- | --- |
| `docs` | 项目知识库 | 10 篇主文档 + 3 篇 ADR + 两类报告；每个决策有落点 |
| `frontend` | 前端工程 | 独立 `package.json` 与 `check` 脚本；无构建，后端托管 |
| `backend` | 后端工程 | 独立 `package.json`；`src` 与 `engines` 分离；可单独启动 |
| `database` | 数据库变更 | 迁移按版本执行并记账；可重放；种子外置 |
| `tests` | 自动化测试 | unit / integration / e2e 三层，AI 与人都按同一入口跑 |
| `deploy` | 部署工程 | 镜像、编排、发布脚本；环境差异走环境变量 |
| `scripts` | 工程脚本 | dev / test / setup-tools 可重复执行，含 Windows 与 bash 两份 |

## 4. 实测数据

| 指标 | 数值 | 环境 |
| --- | --- | --- |
| 静态检查 | 46 模块 / < 3s | Node 24.19 |
| 单元测试 | 16 例 / < 1s | 同上 |
| 集成测试 | 8 例 / ~11s | 同上 |
| 端到端（30 秒片） | 79.7s | 同上，CPU 渲染 |
| 60 秒片渲染 | ~100s（前次）/ 59.8s 成片 | 同上 |
| 10 分钟片渲染 | ~25min（74 段插图，分段渲染）| 同上 |
| 数据库迁移 | 2 个版本，< 100ms | SQLite WAL |
| 冷启动（空数据目录） | ~6s（含生成素材） | 同上 |

## 5. 已知偏差与遗留

| 项 | 说明 | 后续 |
| --- | --- | --- |
| 前端交互无自动化测试 | 引入浏览器测试会破坏零依赖 | T-29 评估开发依赖 |
| 10 分钟长片不进 e2e | 25 分钟太慢 | 发版前手工跑并存档 |
| `project.js` 41KB 单文件 | 缺少模块拆分 | T-29 |
| 单进程单队列 | 长任务串行 | P6 拆队列 |
| Go + Vue 未采用 | 本次明确「技术不变」 | ADR-0001 记录复审条件 |

## 6. 浏览器实测（第二轮）

在 8787 上用 headless Edge（CDP）驱动真实界面，跑 `tests/browser/ui-smoke.mjs`：

| # | 检查 | 结果 |
| --- | --- | --- |
| 1 | 工作台加载 | ✅ |
| 2 | 作品库列出 4 个项目 | ✅ |
| 3 | 新建口播向导可打开 | ✅ |
| 4 | 分镜可编辑（6 文本框 / 6 配图 / 6 选择框） | ✅ |
| 5 | 6 个标签齐全 | ✅ |
| 6 | 改一句文案 → 保存 → 回读落库 | ✅ |
| 7 | 下拉换场景 → 配图重绘（door → clock） | ✅ |
| 8 | 手绘图标签页 6 张卡片 | ✅ |
| 9 | 质检标签页渲染 | ✅ |
| 10 | 设置页 5 个开关 | ✅ |
| 11 | 点「生成成片」→ 任务入队 | ✅ |
| 12 | 任务跑到 100% done | ✅ |
| 13 | 成片在浏览器里播放（1080×1920、55.9s、readyState=4） | ✅ |
| 14 | 图文版生成（8 页） | ✅ |
| 15 | 发布包标签页可渲染 | ✅ |
| 16 | 任务中心 9 行记录 | ✅ |
| 17 | 控制台无异常 | ✅ |

**本轮实测发现并修复的两个缺陷**：

| 缺陷 | 现象 | 修复 |
| --- | --- | --- |
| 图文版被渲染覆盖 | 先生成图文版（8 页），再点「重新生成成片」，图文版记录消失（文件还在磁盘） | `pipeline.ts` 写 `media` 时改为保留未被渲染拥有的派生字段（`...project.media`）；回归：8 页 → 渲染 → 8 页 |
| 示例项目没有配图 | 空库首次启动的 3 个示例项目全是「未配图」，看起来像坏了 | 抽出 `attachIllustrations` 到 `illustration.ts`，种子复用它；老库用 `scripts/backfill-illustrations.mjs` 补齐 |

## 7. 签署

| 角色 | 结论 | 日期 |
| --- | --- | --- |
| 实现 | 完成 P5 全部任务项（T-01…T-12） | 2026-12-08 |
| 评审 | 见 `reports/code-review/2026-12-08-p5-migration.md` | 2026-12-08 |
| 测试 | 见 `reports/test/2026-12-08-p5-test-run.md` | 2026-12-08 |

## 8. 商用硬化验收（2026-12-18）

范围：P6 硬化 T-32…T-36（启动恢复、耗时分解与结构化日志、动作条缓存、火柴人 skill/引擎一致性、片头标题避让 PiP、备份/清理/优雅停机/健康检查）。

| 验收项 | 方法 | 结果 |
| --- | --- | --- |
| 静态检查 | `node scripts/check.mjs` | ✅ 55 个模块可解析 |
| 单元 + 集成 | `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | ✅ 87 例通过（0 失败） |
| 真实引擎自检 | `stick_illustration.py --check` | ✅ `ok:true`（20 场景、默认标注一致、确定性、隐藏角色、rig） |
| 启动恢复与重试 | `tests/integration/recovery.test.mjs` | ✅ `running/queued` → `interrupted`、项目释放、重试实际执行、任务日志含耗时分解 |
| 备份与恢复 | `tests/integration/backup.test.mjs` | ✅ 数据库快照 `integrity_check=ok`、媒体/上传副本、恢复演练、保留策略 |
| 健康检查 | `tests/integration/api.test.mjs` | ✅ `db` / `fonts` / `illustration` / `disk` 均 ok，`/api/bootstrap` 同步返回 |
| 优雅停机 | `tests/unit/lifecycle.test.mjs` | ✅ 取消任务 → 关 HTTP → drain → checkpoint → close DB → exit 0；超时不阻塞 |
| 标题与 PiP | `tests/unit/media-title.test.mjs` + 30 秒成片抽帧 | ✅ 标题始终在 PiP 左侧安全区，无重叠 |
| 商用准备清单 | `docs/10-commercial-readiness.md` | ✅ 上线检查清单、SOP、实测记录、已知差距与决策事项 |

结论：**可上架受控商用 / stream 内测**；多租户认证、平台自动发布、付费/本地 TTS、桌面打包等差距与负责人决策事项见 `docs/10-commercial-readiness.md` §6–§7。

## 9. 非阻塞迭代验收（2026-12-18）

范围：T-23（分段并行渲染）、T-24（便携单文件可执行 + 首启下载 ffmpeg）、T-25（账号级内容配方）、T-28（英文脚本/TTS/断行）、T-29（前端 `project.js` 按面板拆分）。

| 验收项 | 方法 | 结果 |
| --- | --- | --- |
| 静态检查 | `node scripts/check.mjs` | ✅ 67 个模块可解析 |
| 单元 + 集成 | `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | ✅ 124 例通过（单元 89 + 集成 35，0 失败） |
| 端到端真实渲染 | `E2E=1 node --test tests/e2e/render.test.mjs` | ✅ 1 例通过（30 秒成片 108.7s） |
| 浏览器冒烟 | `tests/browser/ui-smoke.mjs`（headless Edge CDP） | ✅ 17/17 通过（含真实渲染与成片播放） |
| 便携单文件可执行 | `node scripts/build-portable.mjs` + 去掉 PATH 中 Node 后运行 | ✅ 94MB exe 启动成功：`/api/bootstrap` 200、迁移 3、种子 7 形象 / 7 音色、前端页面正常 |
| 内容配方与多语言 | `recipe` / `script-recipe` / `script-en` / `media-en-subtitle` / `tts-voice` + api.test | ✅ 语气/句式/金句密度/语言优先级生效；英文项目默认英文音色与英文词边界断行 |
| 分段并行 | `tests/unit/concurrency.test.mjs` | ✅ 有界并发 2–3、失败收敛、索引顺序保持 |

详细记录见 `docs/reports/test/2026-12-18-nonblocking-iteration.md` 与 `docs/reports/code-review/2026-12-18-nonblocking-iteration.md`；打包说明见 `docs/12-packaging.md` 与 `docs/adr/0004-portable-build.md`。

## 10. stream 上架冲刺批次验收（2026-12-18）

范围：T-37 多用户认证+RBAC、T-38 本地离线 TTS 兜底、T-39 异地备份/监控告警、T-40 stream 手动上架提交包、T-41 便携版 Python/Pillow 依赖降低与限制记录。

| 验收项 | 方法 | 结果 |
| --- | --- | --- |
| 静态检查 | `node scripts/check.mjs` | ✅ 75 个模块可解析 |
| 单元 + 集成 | `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | ✅ 151 例通过（单元 108 + 集成 43，0 失败） |
| 端到端真实渲染 | `E2E=1 node --test tests/e2e/render.test.mjs` | ✅ 1 例通过（103.9s） |
| 浏览器冒烟 | `tests/browser/ui-smoke.mjs`（headless Edge CDP） | ✅ 17/17 通过（含 1080×1920 真实成片播放、图文版 7 页） |
| 多用户认证 + RBAC | 线上 deploy job `20261218-131351-937aed` hybrid→users 验证 | ✅ Basic 保护下先验证会话登录，再切 users；未登录 API/media 401 JSON，登录 Cookie/CSRF/注销/旧会话失效全过；`/api/health` migrations=4 |
| 离线 TTS 兜底 | 单测+集成模拟 Edge 失败 + 线上 health | ✅ Edge 重试 1 次后降级本地 SAPI/espeak 仍真实出片；线上 `tts.local.provider=espeak` |
| 异地备份 + 恢复演练 | deploy job `20261218-132333-325e2a` | ✅ 私有仓库 `ym1623/devflow-backups` commit `1898dc5`；6.11MB 加密归档；恢复 integrity=ok、4 migrations、3 项目、25 媒体文件、1 用户全匹配；cron 每日 03:17 + 每 10 分钟监控 |
| 监控告警 | `alert.mjs --test` + ntfy 轮询 + monitor dry-run | ✅ ntfy HTTP 200 + 飞书 sent，ntfy 收到；health/disk/tts.local=espeak 检查正常；增量费用 ¥0/月 |
| 手动上架提交包 | `docs/13-stream-submission/` | ✅ 7 份文档 + 8 张真实截图 + 14.256s 真实成片（720×1280 H.264/AAC 1,043,898 字节；逐镜手工批注 留不住人/开头三秒/手绘图/用起来）+ SRT/封面/元数据；许可清单；唯一外部依赖为平台后台实名/客服邮箱/类目/结算；验收 P2/P3 修复见 §11 |
| 便携 Python/Pillow | `portable.test` 新增 5 组 + `docs/12` | ✅ 无 Python 指引 / 缺 Pillow 自动 pip / 关闭开关 / 失败指引；未内置 Python 与 macOS/Linux 限制如实记录 |

详细记录见 `docs/reports/test/2026-12-18-stream-release-batch.md` 与 `docs/reports/code-review/2026-12-18-stream-release-batch.md`；提交包见 `docs/13-stream-submission/`；验收 P2/P3 修复记录见 §11 与 `docs/reports/test/2026-12-18-acceptance-fixes.md`。

## 11. 产品验收 P2/P3 修复验收（2026-12-18）

依据：`docs/reports/acceptance/2026-12-18-stream-launch-acceptance.md`（产品经理复验：T-37…T-41 Go，上架提交包有条件通过）。修复提交 `3dc1be3`；线上部署 job `20261218-145849-7fbf3f`（`ref=main` @ `3dc1be3`）success。

| 编号 | 问题 | 修复与真实证据 | 状态 |
| --- | --- | --- | --- |
| P2-1 | 07 用户管理截图停在「正在载入…」 | 等待 `#user-list [data-user-row]` + 「角色权限」后真实浏览器重拍；新图显示 @admin、管理员/启用徽章与角色权限说明 | ✅ 关闭 |
| P2-2 | 04 项目截图在过渡帧出现头像叠影 | 播放器暂停并 seek 到 4.5s 稳定插画帧重拍；新图为干净插画 + 画中画 + 字幕，无残影 | ✅ 关闭 |
| P2-3 | 演示视频过渡叠影 + 批注「为什么你的口」截断 | 修复渲染保留手工批注（`applySavedIllustrations`）+ API 支持手工 expression；重渲 14.256s / 1,043,898 字节，手工批注 留不住人/开头三秒/手绘图/用起来；抽帧 1.0/3.0/4.5/8.5s 均干净无叠影/截断；`03` 与 README 同步 | ✅ 关闭 |
| P2-4 | 许可清单矛盾、GPL/LGPL/字体许可未随镜像/便携分发 | 新增 `THIRD_PARTY_NOTICES.md` + `licenses/` 全文；Dockerfile 复制并 `test -s` 校验（含 Debian 版权 + GPL-2/GPL-3/LGPL-3），线上日志 `license files: OK 20 files`；便携构建嵌入并同级复制，真实 exe 测试 2/2 断言通过；许可清单 §2 全 `[x]` | ✅ 关闭 |
| P3-1 | `docs/11-stream-listing.md` 旧 Basic Auth 句 | 产品经理修正的多用户会话 + RBAC 描述已随 `3dc1be3` 入库 | ✅ 关闭 |
| P3-2 | `docs/12-packaging.md` 标题 11 / 环境表 Basic Auth | 标题改为 `# 12`；环境表改为 `DEVFLOW_AUTH_MODE=users` 多用户认证并指向 docs/08；更新 105 文件与许可文件说明 | ✅ 关闭 |
| P3-3 | `docs/08` 旧 Basic 段落；`docs/09` §10 在 §9 前 | docs/08 旧段改为 users 模式/迁移兼容说明；docs/09 已重排为 §9 → §10 → §11 | ✅ 关闭 |

测试与校验：`node scripts/check.mjs` 75 模块；单元+集成 **154 例通过 / 0 失败**（含新增 `illustration-overrides` 2 例 + `illustration-labels` 1 例 + 更新便携许可断言）；E2E 1 例通过（83.9s）；便携真实 exe 构建测试 2/2 通过并验证许可文件；线上 `/api/health` 200 `ok:true`（migrations=4）、未登录 `/api/projects` 401 JSON、`/` 200 登录页 HTML。详细见 `docs/reports/test/2026-12-18-acceptance-fixes.md` 与 `docs/reports/code-review/2026-12-18-acceptance-fixes.md`。

**产品经理最终复验签认（2026-12-18）**：独立复验 `3dc1be3` 快照——check 75 模块；unit+integration 153 pass / 0 fail（便携 exe 1 项因快照无 postject 跳过，另设 `POSTJECT_CLI` 重跑 portable-build 2/2 通过）；30 秒 E2E 1/1（96.9s）；查看新截图 04/07 与演示视频抽帧（720×1280 / 14.256s / 1,043,898 字节，批注完整无叠影）；远程实查线上容器 `/app/LICENSE`、`THIRD_PARTY_NOTICES.md`、`/app/licenses` 与 `/app/licenses/debian` 共 20 个许可文件；线上 health 200（migrations=4）、`/api/projects` 401 JSON、`/` 200 登录页。P2-1…P2-4、P3-1…P3-3 全部关闭；**T-37…T-41 与上架提交包验收结论更新为 Go**（详见 `docs/reports/acceptance/2026-12-18-stream-launch-acceptance.md` §6）。唯一剩余外部依赖：stream 后台实名/客服邮箱/类目/结算设置需平台账号填写。
