# 2026-12-18 · 商用硬化代码评审（T-32…T-36）

- 范围：`backend/src/{observability,recovery,motion,illustration,media,pipeline,queue,server,maintenance,lifecycle,health,disk}.ts`、`backend/engines/stick_*.py`、`scripts/backup.mjs`、`frontend/public/js/{util.js,views/jobs.js,views/project.js}`
- 结论：**通过**。改动均为最小范围、无新增运行时依赖、schema 未变、原有测试保持全绿并新增 39 个测试。

## 逐项评审

### T-32 恢复与可观测性

- 恢复逻辑独立在 `recovery.ts`，在监听前执行；只处理 `running/queued` 任务与 `rendering/queued` 项目，已完成任务不受影响。任务状态扩展 `interrupted` 同步到类型、前端徽标与重试按钮。
- 失败/取消路径同样写入 JSON 事件与总耗时；耗时分解作为 `job.logs` 的一条 `info` 记录持久化，任务中心可见，日志超过 200 行时因追加在末尾不会被裁掉。
- 注意：`VOICESTAGE_LOG=1` 才输出 JSON 行，默认保持静默（与 T-31 HTTP 日志约定一致）；已在 docs/08 与 docs/10 建议生产开启。

### T-33 动作条缓存

- 缓存 key 覆盖 scene / seed / 尺寸 / 表情 / 标注 / 帧数 / 引擎内容哈希与版本；引擎文件变化自动失效。
- 原子写入：先写 `.tmp-<key>-<pid>-<rand>`，校验必需文件后 rename；失败清理暂存目录；命中校验帧数，缺帧自动重建；对同 key 并发完成有回退复用逻辑。
- 缓存位于 `data/cache/motion`，不进入备份的必要范围；清空安全。`buildMotionStrip` 与 `stick_animate.py` 默认帧数统一为 36（3 秒 / 12fps）。
- 注意：缓存 key 包含 seed；同一场景不同镜头 seed 不同（由 `(index+1)*23 + scene.length` 决定），跨项目同位置/同场景可复用，位置变化会重新生成——这是 T-33 要求的按 seed 缓存语义，后续若要更高跨项目命中率可把 seed 改为按 scene 固定。

### T-34 引擎与 skill 一致性

- `SCENE_META` 上移为场景默认标注唯一来源，20 个场景改为 `ctx.lab(SCENE_META[id][1])`，消除字面量漂移；`pit` 默认标注改为「大坑」以满足 2–8 字规范；TS `SCENE_DEFAULTS` 与 `extractLabels`（最多 3 条）对齐。
- `--check` 不修改仓库，验证场景/元数据/表情/姿势/字体，并在临时目录做确定性、`hide_character`、rig 检查；stdout 显式 UTF-8，跨平台可解析。
- 测试在无 Pillow 环境自动 skip，不阻塞 CI；本地真实执行 7 例。

### T-35 标题避让 PiP

- 标题安全区按最宽 PiP（含 driver 路径）预留并留 gap；事件使用 `\an8\pos(...)\clip(...)`，样式 MarginL/MarginR 同步；标题按 em 宽度严格换行（最多 3 行）、英文按词、闭标点不落到下一行开头、超长以省略号收尾。
- 修复过程中发现 `wrapText` 允许 `maxChars+4` 的硬上限，不适合标题安全区；新增 `wrapTitleLines` 独立实现，未改动字幕断行逻辑。
- 注意：3 行超长标题在 9:16 顶部占约 200px 高，但仍与 PiP 水平错开；若标题超过约 39 个汉字会被省略号截断，符合「片头标题」的可读性预期。

### T-36 商用运维

- 备份使用 `VACUUM INTO` 获取 WAL 一致性快照，重新打开快照做 `PRAGMA integrity_check` 与迁移/行数统计，再复制 media/uploads 并原子改名；失败清理暂存，`--keep` 只清理匹配备份命名规则的目录。
- 优雅停机：先取消活动任务再关 HTTP（空闲连接立即关闭，1.5s 内强制关闭 SSE），总预算默认 5s；依次 best-effort 关闭实时服务、checkpoint、close DB、exit 0；重复信号共享同一 Promise。未完成任务由下次启动恢复兜底，SQLite 写入同步，无数据丢失窗口。
- 启动清理仅删除过期（默认 24h）`data/tmp` 条目与缓存 `.tmp-*`，不触碰有效缓存；环境变量可调。
- 健康检查 `/api/health` 增加 db/fonts/illustration/disk 并据此返回 200/503；`/api/bootstrap` 复用；保持 health 免认证供编排器探活。
- 注意：Linux 容器无 SAPI 兜底，Edge TTS 仍是外部单点（见 docs/10 §6 已知差距）；备份默认落在本地，需运维配置异地。

## 未发现阻塞问题

- 未修改任何迁移文件；`docs/03` 仅同步状态枚举说明。
- 无新增 npm 依赖；Python 引擎仍只依赖 Pillow。
- `scripts/check.mjs` 覆盖新脚本与后端模块（55 个）。
