# 03 · 数据库设计

## 1. 选型

- **SQLite**（`node:sqlite`，WAL 模式）：单机单用户，无需运维，备份就是复制文件。
- **schema 由迁移管理**：`database/migrations/NNNN_name.sql`，按文件名顺序执行一次，记录在 `schema_migrations`。
- **应用层不做 DDL**：`backend/src/db.ts` 只负责连接与执行迁移；新增字段必须写迁移文件。

## 2. 迁移策略

| 规则 | 说明 |
| --- | --- |
| 只增不改 | 已应用的迁移文件不得修改，变更一律追加新文件 |
| 幂等优先 | 新表用 `CREATE TABLE IF NOT EXISTS`，老库可直接采纳迁移体系 |
| 兼容老库 | 若 SQLite 报 `duplicate column name`，执行器把该版本记为已应用（`skipped`），不中断启动 |
| 事务 | 每个迁移在一个事务里执行，失败回滚并抛出，服务不启动 |
| 检查 | `node scripts/migrate.mjs --check` 在有待应用迁移时退出码 1，可用于 CI |

现有迁移：

| 版本 | 内容 |
| --- | --- |
| `0001_init` | 全部基础表与索引 |
| `0002_project_outro` | 片尾 CTA 两列（`outro_enabled`、`outro_text`） |
| `0003_content_recipe` | 项目内容配方快照 `projects.recipe_json` + 账号风格配置 `accounts.style_json` |
| `0004_auth` | 多用户账号 `users`、服务端会话 `sessions`、登录限流 `login_attempts` |
| `0005_render_overrides` | 项目级渲染增强覆盖 `projects.render_overrides_json`（默认 `{}`；T-46） |

## 3. 表结构

### projects — 一条内容一行

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | `prj_xxxxxxxx` |
| `title` | TEXT | 标题（也用于封面） |
| `status` | TEXT | `draft` / `queued` / `rendering` / `done` / `failed` |
| `topic` / `angle` | TEXT | 选题原文与选中的角度标题 |
| `platform` | TEXT | 抖音 / 小红书 / 视频号 / B站 |
| `ratio` | TEXT | `9:16` / `16:9` / `1:1` |
| `target_duration` | INTEGER | 目标秒数（15–900） |
| `avatar_id` / `voice_id` | TEXT | 关联形象与音色 |
| `subtitle_style` | TEXT | 字幕风格 id |
| `bgm` | TEXT | BGM 曲目 id 或 `none` |
| `speed` | REAL | 语速系数 |
| `script_json` | TEXT | 分镜脚本（见下） |
| `recipe_json` | TEXT | 生成脚本时使用的内容配方快照（`{"tone":"干货","sentenceStyle":"balanced","goldenLineDensity":"medium","language":"zh"}`） |
| `publish_json` | TEXT | 标题/正文/话题/封面建议 |
| `qc_json` | TEXT? | 质检报告 |
| `cost_json` | TEXT? | 成本估算 |
| `media_json` | TEXT | 产物地址、时长、逐段插图（可含 `kind`/`template`/`timeline`/`preview*`，见 T-46/T-48/T-51）、图文版 |
| `render_overrides_json` | TEXT | 项目级增强覆盖 JSON（`lipSync` / `motion` / `motionStyle` / `pptStoryboard`，`null` 删除键；默认 `{}`，迁移 0005） |
| `outro_enabled` / `outro_text` | INTEGER / TEXT | 片尾 CTA |
| `error` | TEXT? | 最近一次失败原因 |
| `created_at` / `updated_at` | TEXT | ISO 时间 |

`script_json` 结构（`types.ts` 的 `ScriptPayload`）：

```jsonc
{
  "title": "…", "tone": "干货", "persona": "主理人", "hook": "…",
  "shots": [
    { "id": "shot_xxx", "purpose": "钩子", "text": "…", "visual": "…", "seconds": 8.8 }
  ]
}
```

`media_json` 结构（`ProjectMedia`）：

```jsonc
{
  "videoUrl": "/media/projects/prj_x/video.mp4?v=a2c41522bb",
  "audioUrl": "/media/projects/prj_x/voice.m4a?v=a2c41522bb",
  "srtUrl": "/media/projects/prj_x/subtitles.srt?v=a2c41522bb",
  "assUrl": "/media/projects/prj_x/subtitles.ass?v=a2c41522bb",
  "posterUrl": "/media/projects/prj_x/poster.jpg?v=a2c41522bb",
  "durationSec": 59.8,
  "renderedWith": "Edge TTS + 2D 口型动画 + 动态手绘 + FFmpeg",
  "illustrations": [
    { "shotId": "shot_xxx", "scene": "clock", "sceneName": "时钟",
      "labels": ["时间"], "expression": "confused",
      "start": 3.0, "end": 14.2, "custom": false, "url": "/media/projects/prj_x/illustration-1.png?v=a2c41522bb" }
  ],
  "carousel": { "pages": [{ "image": "…", "text": "…", "label": "方法" }] }
}
```

### jobs — 每次渲染一行

| 列 | 说明 |
| --- | --- |
| `id` | `job_xxxxxxxx` |
| `project_id` | 所属项目 |
| `type` | 目前只有 `render` |
| `status` | `queued` / `running` / `done` / `failed` / `canceled` / `interrupted`（服务重启导致中断，可重试） |
| `stage` | 当前阶段中文名（准备中…整理产物） |
| `progress` | 0–100 |
| `logs_json` | `[{ level, message, at }]` |
| `error` | 失败原因 |
| `created_at` / `started_at` / `finished_at` | 时间 |

### avatars — 数字人形象

内置形象的 `kind='builtin'`，上传真人照片为 `kind='upload'`；`image` 是 `/media/avatars/xxx.png` 形式的地址，`tags_json` 存放标签数组。

### voices — 音色

`engine` 为 `edge` / `sapi` / `auto`，`voice_key` 是引擎内的音色标识（如 `zh-CN-XiaoxiaoNeural`、`Microsoft Huihui Desktop`）。

### settings — 键值配置

`key` 为配置域（`brand` / `llm` / `tts` / `render` / `costs` / `publish`），`value` 是 JSON 文本。读取时有默认值合并，缺字段不会报错。 `render` 新增 `lipSync`（`on|off|auto`，默认 `auto`）、`motion`（`off|basic|rich`，默认 `rich`）、`motionStyle`（`auto|business|sketch`，默认 `auto`）、`pptStoryboard`（默认 `true`）；旧 `illustrationMotion` 与 `digitalHuman.photoMode/animation` 在读取时映射到新字段，保存新字段时同步旧字段（T-46）。

### 认证与权限 — `users` / `sessions` / `login_attempts`（迁移 0004）

- `users`：`id`（`usr_…`）、`username`（唯一小写）、`password_hash`（`scrypt$N$r$p$salt$hash`，仅存强哈希）、`role`（`admin|editor|viewer`）、`display_name`、`status`（`active|disabled`）、`created_at`、`updated_at`、`last_login_at`。
- `sessions`：`id` = `sha256(cookie token)`（不存原始 token）、`user_id`、`csrf_token`、`created_at`、`expires_at`、`last_seen_at`、`ip`、`user_agent`；索引 `user_id` / `expires_at`。
- `login_attempts`：`attempt_key` = `sha256(ip + "\0" + username)` 主键、`ip`、`username`、`attempts`、`window_start`、`locked_until`，用于失败限流与锁定；成功登录/过期清理。
- 备份与恢复：三张表随 SQLite 一起备份；恢复后会话与限流状态一并恢复，用户密码哈希保持可用。

### accounts / publish_plans / metrics — 发布台

- `accounts`：平台账号（handle、粉丝数、状态、`style_json` 内容配方：语气 / 句式 / 金句密度 / 语言）。
- `publish_plans`：排期（项目、账号、标题、正文、话题、计划时间、状态、实际发布时间）。
- `metrics`：发布后的数据快照（播放、点赞、评论、转发、收藏、涨粉、完播率、平均观看时长），按 `plan_id` 一行。

### schema_migrations — 迁移账本

`version`（去扩展名的文件名）+ `applied_at`。

## 4. 索引

| 索引 | 用途 |
| --- | --- |
| `idx_projects_updated` | 作品库按更新时间倒序 |
| `idx_jobs_project` | 项目详情页取最近任务 |
| `idx_plans_scheduled` | 发布日历按时间查询 |
| `idx_plans_project` | 项目 ↔ 排期关联 |
| `idx_metrics_project` | 30 天分析聚合 |

## 5. 种子数据

- `database/seeds/avatars.json`、`voices.json`：内置形象与音色。`seed.ts` 优先读这两个文件，文件缺失时回退到代码里的数组（`scripts/export-seeds.mjs` 可从代码导出）。
- 首次启动且 `projects` 为空时，会写入 4 个示例项目（带脚本、质检、成本）。
- 静态素材（形象 PNG、背景、BGM）不放进仓库：首次启动由 `ensureArtwork()` 调用 Python 引擎生成到 `data/media/`。

## 6. 备份与恢复

```bash
# 备份（服务运行中也可以：VACUUM INTO 生成一致性快照；默认输出到 data/backups）
node scripts/backup.mjs --out ./backups --keep 7

# 产物：backups/devflow-backup-YYYYMMDD-HHMMSS/
#   voicestage.db   SQLite 快照（已通过 PRAGMA integrity_check）
#   media/          data/media 完整副本
#   uploads/        data/uploads（若存在）
#   manifest.json   大小、sha256、迁移列表、表行数、恢复提示

# 恢复
stop service
cp backups/<name>/voicestage.db data/voicestage.db
rm -rf data/media && cp -r backups/<name>/media data/media
cp -r backups/<name>/uploads data/uploads 2>/dev/null || true
rm -f data/voicestage.db-wal data/voicestage.db-shm
start service   # 启动时会自动补齐未应用的迁移
```

备份先写入 `.tmp-*` 暂存目录，数据库完整性校验与文件复制都成功后才原子改名为正式目录；失败不会留下半成品。`--keep N` 按修改时间清理较旧备份（默认保留 7 份）。

## 7. 数据量预期

单用户场景下：每 100 条视频约 1 万行（项目 + 任务 + 排期），媒体文件是大头（1 分钟成片约 5–8 MB，10 分钟约 60 MB）。SQLite 在此规模无需分库分表。

## T-50b 增量说明（2026-12-21）

- 本次 T-49/T-50b **无新增迁移**（migrations 仍为 5 个：0001–0005）。
- `projects.media_json` 中的插图记录新增可选字段 `savedOverride: true`：仅在用户通过单镜手动重绘接口显式保存手绘覆盖时写入；自动手绘/PPT 回退不写该字段。批量重绘与管线渲染会保留该字段，用于在切换 `pptStoryboard` off→on 时保护手动覆盖，同时允许自动手绘恢复 PPT。
- `settings` 表仍以 JSON 行保存配置：`render.lipSync/motion/motionStyle/pptStoryboard` 为单一事实来源；读取时同时派生旧字段 `render.illustrationMotion` 与 `digitalHuman.photoMode/animation`，旧客户端/旧 UI 兼容。
