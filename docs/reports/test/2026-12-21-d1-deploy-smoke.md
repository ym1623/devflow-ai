# 2026-12-21 D1 部署与线上真实冒烟报告

- **目标**：将可出片纵向链路（M1 数字人 + M2 口型/设置 + M3 分镜动效/PPT）部署到线上并做部署前门禁与线上真实冒烟。
- **部署提交**：`6b6f136`（`test(lipsync): synchronize abort with fake timeout generation start`，包含 `b5a39d8` M2 评审补丁、`c49ff57` M3、`e69ebae` D1 运维脚本；应用代码与 `b5a39d8` 相同）
- **部署 job**：`20261221-211717-9e8472`（`ref=main`，`deploy_script=scripts/ops/deploy-d1.sh`，`subdomain=devflow-ai`，端口 8121）— **state=success**，`created_at=2026-12-21T21:17:17+0800`，`started_at=21:17:20`，`finished_at=21:26:55`（总约 9 分 35 秒）
- **入口**：`https://devflow.codit.top` 与 `https://devflow-ai.codit.top` 均路由到 127.0.0.1:8121；tunnel `active=True ready=True pid=1878529`，ingress 未改（`ingress for devflow-ai.codit.top already points to 8121`），未触碰根域、tunnel 配置、其他容器。

## 1. 部署前门禁（当前工作区，最新提交）

| 项目 | 真实结果 |
| --- | --- |
| `git status` / 推送 | 干净；`HEAD == origin/main == 6b6f136`（部署前确认无未推送提交） |
| `node scripts/check.mjs` | `✓ 85 modules parse`（exit 0） |
| 全量 unit+integration `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | **247 tests / 246 pass / 1 skipped（POSIX-only SIGTERM→SIGKILL 在 Windows 跳过）/ 0 fail**（106.7s，exit 0） |
| `E2E=1 node --test tests/e2e/render.test.mjs`（既有 30s 片） | **1 pass / 0 fail**（121.5s，exit 0） |
| `E2E=1 node --test tests/e2e/storyboard-motion.test.mjs` | **1 pass / 0 fail**（38.6s，exit 0） |
| `E2E=1 node --test tests/e2e/driver-storyboard.test.mjs` | **1 pass / 0 fail**（19.1s，exit 0） |

**首轮门禁发现并修复的测试时序问题**：在 `e69ebae` 首轮运行全量时，既有 M2 单测 `tests/unit/lip-sync-cache.test.mjs` 的 `aborting during an in-flight fake timeout removes staging dirs` 失败一次（期望 fake 生成启动计数 1，实际 0）：测试用固定 60ms 定时 abort，高并发下模型校验/缓存键哈希耗时超过 60ms，导致 abort 在 fake 生成启动前触发。修复方式为**等待 fake 生成计数出现后再 abort**，断言（`spawns===1`、取消错误、staging 清理）全部保留、不跳过、不弱化；提交 `6b6f136`。随后门禁全量重跑全部通过（上表结果）。首轮失败日志保留在本地忽略目录 `data/d1-gate-full.log`，重跑日志 `data/d1-gate2-*.log`。

## 2. 上线前准备（位于 `scripts/ops/deploy-d1.sh` 的部署前段真实日志）

- **磁盘**：`/dev/vda1 155G / 已用 119G / 可用 36G（77%）`，root 可用 KB `37,638,116`；无需清理，未触碰任何容器/数据卷/备份；部署后监控显示 free `34.34GB`。
- **权重**：部署前主机校验 `/root/data/devflow-ai/data/models/wav2lip-onnx-hq` **OK 6 files**；部署后容器内 `sha256sum -c SHA256SUMS` 全部 OK：`blendmasker.onnx`、`clear_reality_x4.onnx`、`recognition.onnx`、`scrfd_2.5g_bnkps.onnx`、`wav2lip.onnx`、`wav2lip_gan.onnx`。
- **部署前备份**：通过运行中旧容器执行仓库 `scripts/backup.mjs --out /app/data/backups --keep 7`：
  - 路径：`/app/data/backups/devflow-backup-20261221-131731`（宿主机 `/root/data/devflow-ai/data/backups/devflow-backup-20261221-131731`）
  - 数据库：`voicestage.db` 192,512 bytes，sha256 `8a9f04179cbdb86e7e76f61ef567d6c33649820599b017fab428b02cf30b8dce`，`integrity ok`，旧库 4 个迁移，projects=5 / jobs=4；media 61 files / 18,024,463 bytes；uploads 0。
  - 备份保留列表含该份及 12-18/19/20 历史份。
- **备份与配置安全**：未打印/提交 `.env` 密钥与管理员凭据；`migration 0005` 由新容器启动自动应用（线上 health `db.migrations=5`）。

## 3. 部署结果

- 镜像构建：`devflow-ai-app:latest` 构建/导出成功（基础层与口型依赖层命中缓存；新代码层重新 COPY；image manifest `sha256:662772...`）。
- 认证切换：`hybrid` 模式 8 项检查全过（Basic 保留、应用登录/会话/退出）→ `users` 模式 10 项检查全过（未登录 401 JSON、SPA 公开、登录 HttpOnly/SameSite、CSRF 403/200、logout 后旧会话 401）；**auth mode: users**（多用户会话+RBAC，Basic Auth 关闭）。
- 合规/运维验证：license files `OK 26 files`；告警实测 ntfy HTTP 200 + 飞书 `sent`，ntfy 订阅回读收到；monitor dry-run 通过（health=true、disk freeGb=34.34、failedJobs=0、tts edge/local ok）；ops cron 已安装；deploy.sh 内置离地备份+恢复演练成功；性能探针完成。
- 容器：Docker health **healthy**；Python 依赖导入成功：`deps ok PIL 9.4.0 / numpy 1.26.4 / pypinyin 0.55.0 / onnxruntime 1.19.2 / cv2 4.10.0 / librosa 0.10.2.post1`；容器内 `/api/health` HTTP 200（2221 bytes）。
- 部署后部署工具验证：`verify: {url: https://devflow-ai.codit.top/, status: 200, title: "VoiceStage 口播工场 · 一个人的数字人口播团队", bytes: 6927}`，`DEPLOY success`。

## 4. 线上验证（原始关键字段与公网状态）

**公网只读验证（本地执行 curl）**：
- `https://devflow.codit.top/api/health` → **200**，`ok:true`，`db.migrations=5`，`lipSync.provider=wav2lip-onnx / ready=true / degraded=false`，`animation.ready=true`，`motionEngine.ready=true`，`storyboard.ready=true / templates=["ppt-steps","ppt-compare-cards"]`。
- `https://devflow.codit.top/` → 200；`https://devflow-ai.codit.top/` → 200。
- `https://devflow.codit.top/api/bootstrap` 未登录 → **401**（`users` 认证模式设计使然：API 需要登录会话）；容器内通过公网 URL 登录后 `/api/bootstrap` → **200**；本地 `127.0.0.1:8787/api/bootstrap` 登录后 → **200**。

**容器内 `/api/health` 原始关键字段（`docs/reports/evidence/2026-12-21-d1/health.json`）**：

```json
{
  "healthStatus": 200,
  "ok": true,
  "migrations": 5,
  "ffmpeg": "ffmpeg version 5.1.9-0+deb12u1 Copyright (c) 2000-2026 the FFmpeg developers",
  "animation": { "ready": true },
  "lipSync": { "provider": "wav2lip-onnx", "ready": true, "degraded": false, "message": "口型同步模型可用（Wav2Lip ONNX，CPU）" },
  "motionEngine": { "ready": true, "message": "分镜动效引擎可用（Python + Pillow/numpy，本机 CPU）" },
  "storyboard": { "ready": true, "templates": ["ppt-steps", "ppt-compare-cards"] },
  "disk": { "ok": true, "path": "/app/data", "freeBytes": 36851531776, "freePercent": 22.2 }
}
```

**`/api/bootstrap`（登录后）关键字段**：
- `settings.render = {lipSync:"auto", motion:"rich", motionStyle:"auto", pptStoryboard:true, illustrationMotion:true, resolution:"1080p", illustrationMode:"per-shot", illustrations:true}`
- `meta.pptTemplates = [{id:"ppt-steps",name:"流程步骤"},{id:"ppt-compare-cards",name:"要点卡片/对比"}]`
- `health` 同步包含 `lipSync/animation/motionEngine/storyboard`；`avatars/voices` 种子可用。

**默认生效设置确认（新项目无 override）**：
- 新建冒烟项目 `prj_bf090b23c9` 的 `renderOverrides={}`，返回 `effectiveEnhancements.effective = {lipSync:"auto", motion:"rich", motionStyle:"auto", pptStoryboard:true}`，`sources` 全部 `"global"`。
- **默认值确为设计默认开启**（`defaultsMatchDesign=true`），未修改任何全局设置；无需执行开启命令。

**既有用户数据保护**：
- `prj_0212f0d7b9` 冒烟前后均为 `status=done`、`updatedAt=2026-12-18T10:45:11.281Z`，`untouched=true`；未修改/删除任何既有项目。
- 新冒烟项目仅 `prj_bf090b23c9`（D1 线上冒烟 20261221132044），按既有部署流程保留供检查；如需清理仅删除该冒烟项目即可。

## 5. 容器环境真实 30s 冒烟（非单测）

- **创建**：`POST /api/projects`（内置 2D 形象 `av_linlan` / 播报音色 `vo_xiaoxiao`，无上传照片，3 镜显式脚本：方法/案例/钩子；outro 开启，BGM none；`duration=30`、9:16、1080p 实际生效）→ `prj_bf090b23c9`。
- **渲染 job**：`job_42f5b01220`，`status=done`，耗时 **364.2s**（`elapsedMs=364202`），总耗时日志 **363.5s**。
- **耗时分解**（原始日志）：`耗时分解：配音 12.5s · 插图 4.8s · 人物动画 0.0s · 数字人 166.6s · 分镜动画 122.6s · 合成 57.0s · 总耗时 363.5s`。
- **进度轨迹**：`配音合成 5%` → `音频拼接 54% @10s` → `数字人动画 58% @14s` → `手绘插图 59% @179s` → `分镜动画 61% @185s` → `画面渲染 63% @308s` → `done 100% @364s`；日志显示 `2D 口型动画已生成（592 帧，含眨眼、呼吸与头部动作）`、`已为 3 个镜头配好手绘/PPT 分镜（共 3 张，自定义 0 张）`、`分镜动效已生成（2 镜，缓存命中 0 镜，风格 auto）`。
- **成片**：`/app/data/media/projects/prj_bf090b23c9/video.mp4`，**23.72s**（TTS 实际时长 23.7s，目标 duration=30），**1,584,837 bytes**，H.264 1080×1920 25fps + AAC；经登录会话 HTTP GET `/media/projects/prj_bf090b23c9/video.mp4` → 200 且字节一致（可播放证据）。
- **renderedWith**：`Edge TTS + 2D 口型动画 + PPT 风分镜 + 分镜动效 + FFmpeg`。
- **分镜与时间轴**（`docs/reports/evidence/2026-12-21-d1/motion-*.json`）：
  - `shot_d1_steps`：`ppt-steps`，1080×1920，19 元素，window `0.9–12.4s`（11.5s），`motion-shot_d1_steps.json` 8,885 bytes；
  - `shot_d1_compare`：`ppt-compare-cards`，1080×1920，14 元素，window `13.7–20.2s`（6.5s），`motion-shot_d1_compare.json` 6,722 bytes；
  - `shot_d1_hook`：`hand-drawn`，1080×1920，6 元素，window `21.0–22.0s`（1.0s），`motion-shot_d1_hook.json` 2,446 bytes。
- **抽帧证据**（`docs/reports/evidence/2026-12-21-d1/frame-*.jpg`，已人工查看）：
  - `frame-1.jpg` @1.2s（17,413 bytes，sha256 `84b98186...`）：PPT 步骤卡片 + 右上角 2D 主播 PiP + 底部字幕 + 标题；
  - `frame-2.jpg` @11.86s（16,976 bytes，sha256 `fb80e702...`）：步骤卡片全屏 + PiP + 字幕；
  - `frame-3.jpg` @22.32s（5,224 bytes，sha256 `2c23622b...`）：片尾暗色 CTA 卡片（VoiceStage 口播工场/关注引导）。
- **检查结果**：`D1_SUMMARY` 中 `failures=[]`、`notes=[]`；health/bootstrap/defaults/video/timeline/existingProject 全部断言通过。

### 5.1 冒烟发现的真实风险（重要，留 T-50 / 产品体验优化）

- 日志显示：`分镜动效生成失败，回退静态插图（shot_d1_steps）：动效引擎退出码 null`，随后 `分镜动效已生成（2 镜...）`。原因定位：`pipeline.ts` 对单镜动效渲染的默认超时为 **60s**，`shot_d1_steps` 在 1080p 下 11.5s×25fps=288 帧、19 个元素，容器 CPU 下单镜渲染超过 60s 被 `spawnMotionEngine` 定时器 `SIGKILL`（退出码 null、无 stderr），随后 pipeline 按设计**回退该镜为静态插图且不阻断出片**（最终视频仍正常包含 PPT 卡片，其他 2 镜有元素动效）。结论：**降级链路工作正常、成片无破损**，但长镜头在 1080p/容器 CPU 下单镜 60s 超时会触发静态回退；30s 冒烟总耗时 364s（数字人 166.6s + 分镜 122.6s + 合成 57s），60s 案例会更久。建议 T-50 评估：按镜头时长/分辨率动态提高单镜动效超时或并发渲染/降低长镜头帧率或窗口预算，并在报告中明确降级可见性。
- 真实照片口型冒烟本轮**未跑**（按 D1 允许的节约时间口径）：已确认 `lipSync.ready=true/degraded=false`、6 个权重 SHA256 全部通过、容器 `PIL/numpy/pypinyin/onnxruntime/cv2/librosa` 导入正常；真实照片口型链路留待产品经理 1 分钟案例/T-50 容器验收。
- 公网未登录 `/api/bootstrap` 返回 401 属 `users` 模式预期；登录后公网 `/api/bootstrap` 与 `/api/health` 均 200。

## 6. 证据与回滚

- **证据目录**：`docs/reports/evidence/2026-12-21-d1/`
  - `evidence.json`（完整验证证据含时间轴/抽帧 base64）、`health.json`、`bootstrap.json`、`defaults.json`、`public-checks.json`、`existing-project.json`
  - `smoke-summary.json`、`motion-shot_d1_{steps,compare,hook}.json`、`frame-{1,2,3}.jpg`
- **回滚方法**：
  1. 应用镜像：`deploy.sh` 构建前已将上一镜像 tag 为 `devflow-ai-app:previous`，并在 hybrid/users 验证失败时自动回滚到 previous（hybrid 保护）。手工回滚可用 `deploy_repo` 指定上一提交（如 `b5a39d8` 或 `c49ff57`）重新部署，或使用 `devflow-ai-app:previous` 镜像以原 env/`/app/data` 卷启动 8121；部署失败时 `deploy.sh` 自带 rollback 逻辑。
  2. 数据库/媒体：部署前完整备份在 `/root/data/devflow-ai/data/backups/devflow-backup-20261221-131731`（4 迁移库快照 + media 61 文件/18MB）；如需回滚数据，停新容器后用该目录 DB/media 恢复 `/root/data/devflow-ai/data` 对应内容再启动旧镜像（恢复前建议对当前新库再备份一份）。
- **未改动**：根域、tunnel 配置、其他容器、已有用户项目数据、备份策略；`.env`/管理员凭据未打印。
