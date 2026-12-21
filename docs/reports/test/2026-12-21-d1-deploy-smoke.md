# 2026-12-21 D1 部署与线上真实冒烟报告（M3 评审 P1/P2 + 自适应超时后上线）

> **最新最终状态**：在 T-50a 性能优化后已由提交 `6c354e9` / 部署 job `20261221-225135-6cae53` 覆盖（30s 冒烟 `prj_fc708bde0f`/`job_3d11023889`，分镜动画 83.8s，3/3 镜动效，总 314.2s）；最新完整数据（含照片口型、无脸回退、60s 彩排与最终线上状态）见 `docs/reports/test/2026-12-21-t50a-online-rehearsal.md` 与 `docs/reports/evidence/2026-12-21-t50a/`。下文正文为 8d3709f 上一轮部署记录，仅作历史参考。

- **目标**：将可出片纵向链路（M1 数字人 + M2 口型/设置 + M3 分镜动效/PPT）部署线上并做部署前门禁与线上真实冒烟。
- **部署提交**：`8d3709f`（`fix(storyboard): scale per-shot motion timeout for long 1080p shots`；基于 `0f75981` 的 M3 7 项 P1 + P2 修复）
- **部署 job**：`20261221-222533-2df00d`（`ref=main`，`deploy_script=scripts/ops/deploy-d1.sh`，`subdomain=devflow-ai`，端口 8121）— **state=success**，`created_at=2026-12-21T22:25:33+0800`，`started_at=22:25:35`，`finished_at=22:36:01`（约 10 分 28 秒）
- **入口**：`https://devflow.codit.top` 与 `https://devflow-ai.codit.top` → 127.0.0.1:8121；tunnel `active=True ready=True pid=1878529`；ingress 未改；未触碰根域、tunnel 配置、其他容器。
- **历史说明**：首轮部署 `20261221-211717-9e8472` @ `6b6f136`（含 P1 缺陷）和整改后部署 `20261221-220438-9bc131` @ `0f75981`（仍存在长镜头 60/90s 超时回退静态）均已被本次 `8d3709f` 部署覆盖；最终线上状态如下。

## 1. 部署前门禁（提交 `8d3709f`，本地真实输出）

| 项目 | 真实结果 |
| --- | --- |
| `git status` / 推送 | 干净；`HEAD == origin/main == 8d3709f` |
| `node scripts/check.mjs` | `✓ 85 modules parse`（exit 0） |
| 全量 unit+integration `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | **257 tests / 256 pass / 1 skipped（POSIX-only SIGTERM→SIGKILL 在 Windows 跳过）/ 0 fail**（109.1s，exit 0） |
| `E2E=1 node --test tests/e2e/storyboard-motion.test.mjs` | **1 pass / 0 fail**（test 37.1s / duration 40.4s；抽帧含 steps 3 卡+footer+3 行字幕、compare 双卡 A/B+竖向 divider、手绘安全区） |
| `E2E=1 node --test tests/e2e/render.test.mjs`（既有 30s 片） | **1 pass / 0 fail**（render 122.8s / test 126.0s，exit 0） |
| `E2E=1 node --test tests/e2e/driver-storyboard.test.mjs` | **1 pass / 0 fail**（test 18.7s / duration 21.9s；口型驱动+PPT 动效 PiP/全屏/片尾像素断言） |
| 定向审查回归 7 个 unit 文件 | **37 tests / 37 pass / 0 fail**（7.5s） |

## 2. 上线前准备（`deploy-d1.sh` 部署前真实日志）

- **磁盘**：`/dev/vda1 155G / 已用 121G / 可用 35G（78%）`；root 可用 KB `35,752,724`；部署后 monitor `freeGb=34.05`（22%）。
- **权重**：部署前主机校验 `/root/data/devflow-ai/data/models/wav2lip-onnx-hq` **OK 6 files**；部署后容器内 `sha256sum -c SHA256SUMS` 全 OK：`blendmasker.onnx`、`clear_reality_x4.onnx`、`recognition.onnx`、`scrfd_2.5g_bnkps.onnx`、`wav2lip.onnx`、`wav2lip_gan.onnx`。
- **部署前备份**：运行中旧容器 `scripts/backup.mjs --out /app/data/backups --keep 7`：
  - `/app/data/backups/devflow-backup-20261221-142544`（宿主机 `/root/data/devflow-ai/data/backups/devflow-backup-20261221-142544`）
  - DB 245,760 bytes，sha256 `925cb203e9c936db1aa96725ba3ffacf11c00450ed6d4355c9a6cf1ceee7a2b5`，`integrity ok`，5 migrations（0001–0005），projects=7 / jobs=6 / publishPlans=4；media 101 files / 64,812,132 bytes；uploads 0。
- **密钥安全**：未打印/提交 `.env` 与管理员凭据；migration 0005 自动应用。

## 3. 部署结果（job `20261221-222533-2df00d`）

- 镜像 `devflow-ai-app:latest` 构建成功（缓存层；manifest `sha256:98b7c53e...`）；上一镜像（`0f75981`）被预标记 `devflow-ai-app:previous`。
- 认证：hybrid 8 项全过 → users 10 项全过；**auth mode=users**。
- 合规/运维：license `OK 26 files`；告警实测 ntfy HTTP 200 + 飞书 sent + ntfy 回读；monitor dry-run 通过（health=true、disk freeGb=33.96 / health.disk.freeBytes=36,514,562,048（freePercent=22，最终 6c354e9 复验）、failedJobs=0、tts edge/local ok）；ops cron 已安装；离地备份 `devflow-backup-20261221-142608.tar.gz.enc`（sha256 `aa4ccc30...`，远端保留 7 份）+ 恢复演练 `integrity=ok`（5 migrations、projects7、media101）；性能探针公网 `/api/health` p95_total 65.5ms、`/api/bootstrap` p95_total 111.7ms。
- 容器：Docker health **healthy**；Python deps `PIL 9.4.0 / numpy 1.26.4 / pypinyin 0.55.0 / onnxruntime 1.19.2 / cv2 4.10.0 / librosa 0.10.2.post1`；容器内 `/api/health` 200（2219 bytes）。
- 部署工具验证：`verify: {url: https://devflow-ai.codit.top/, status: 200, title: "VoiceStage 口播工场 · 一个人的数字人口播团队", bytes: 6927}`，`DEPLOY success`。

## 4. 线上验证（最终状态）

**公网只读（本地 curl）**：
- `https://devflow.codit.top/api/health` → **200**，`ok=true`，`migrations=5`，`ffmpeg=5.1.9-0+deb12u1`，`lipSync={provider:wav2lip-onnx,ready:true,degraded:false}`，`animation.ready=true`，`motionEngine.ready=true`，`storyboard.ready=true templates=[ppt-steps,ppt-compare-cards]`。
- 未登录 `/api/bootstrap` → **401**（users 模式预期）；容器内登录后本地及公网 `/api/bootstrap` 均 **200**；`/` 登录页 200。

**容器内 `/api/health` 关键字段（`docs/reports/evidence/2026-12-21-d1/health.json`）**：`ok:true`、`db.migrations:5`、`animation.ready:true`、`lipSync.provider=wav2lip-onnx/ready:true/degraded:false/message:"口型同步模型可用（Wav2Lip ONNX，CPU）"`、`motionEngine.ready:true/message:"分镜动效引擎可用（Python + Pillow/numpy，本机 CPU）"`、`storyboard.ready:true/templates:["ppt-steps","ppt-compare-cards"]`、`disk.freeBytes=36851531776/freePercent=22.2`。

**`/api/bootstrap`（登录后）**：`settings.render={lipSync:"auto",motion:"rich",motionStyle:"auto",pptStoryboard:true,illustrationMotion:true,resolution:"1080p",illustrationMode:"per-shot",illustrations:true}`；`meta.pptTemplates` 两项；`health` 同源字段。

**默认生效设置（新 smoke 项目 `prj_dd0eee47fd`，无 override）**：`renderOverrides={}`，`effective={lipSync:"auto",motion:"rich",motionStyle:"auto",pptStoryboard:true}`，`sources` 全 global，`defaultsMatchDesign=true` — 默认确为设计默认开启，未修改全局设置。

**既有数据保护**：`prj_0212f0d7b9` 冒烟前后均 `status=done`、`updatedAt=2026-12-18T10:45:11.281Z`，`untouched=true`；未修改/删除任何既有项目；新冒烟项目 `prj_dd0eee47fd` 保留供检查。

## 5. 容器环境真实 30s 冒烟（`prj_dd0eee47fd` / `job_5f12f32e27`）

- **创建**：内置 2D 形象 `av_linlan` / 音色 `vo_xiaoxiao`，无上传照片，3 镜显式脚本（方法/案例/钩子），outro 开启，BGM none，target duration=30、9:16、实际 1080p。
- **渲染**：`status=done`，`elapsedMs=386,086`（386s），总耗时 **385.5s**；耗时分解：`配音 8.4s · 插图 4.3s · 人物动画 0.0s · 数字人 161.0s · 分镜动画 160.7s · 合成 51.0s · 总耗时 385.5s`。
- **进度轨迹**：`配音合成 5% @0s` → `音频拼接 54% @6s` → `数字人动画 58% @10s` → `手绘插图 59% @171s` → `分镜动画 61% @175s` → `画面渲染 63% @336s` → `done 100% @386s`。
- **动效确认（自适应超时修复验证）**：日志无任何 `分镜动效生成失败/回退` warn；`分镜动效已生成（3 镜，缓存命中 0 镜，风格 auto）` — **3 镜全部有元素动效**（steps 1080p 11.5s/288 帧在自适应约 173s 预算内完成，不再回退静态）；2D 动画 `592 帧`。
- **成片**：`/app/data/media/projects/prj_dd0eee47fd/video.mp4`，**23.68s**、**1,596,469 bytes**、H.264 1080×1920 25fps + AAC；登录会话 HTTP GET → 200 且字节一致（可播放证据）。**时长说明**：30s 冒烟脚本实际 TTS 音频约 23.7s（约 99 字口播），成片时长由实际配音驱动（23.68s），并非 30.0s；AC15 门禁按实际项目/耗时判断，最终 6c354e9 30s 冒烟见 T-50a 报告（314.2s/分镜 83.8s/1,602,924 bytes）。
- **renderedWith**：`Edge TTS + 2D 口型动画 + PPT 风分镜 + 分镜动效 + FFmpeg`。
- **分镜/时间轴**（`docs/reports/evidence/2026-12-21-d1/motion-shot_d1_*.json`）：
  - `shot_d1_steps`：ppt-steps，1080×1920，19 元素，window 0.9–12.4s，9,818 bytes；
  - `shot_d1_compare`：ppt-compare-cards，1080×1920，14 元素，window 13.7–20.2s，7,416 bytes；
  - `shot_d1_hook`：hand-drawn，1080×1920，6 元素，window 21–22s，2,692 bytes。
- **抽帧证据**：`frame-1.jpg @1.2s`（11,785B sha256 `935a4fb4...`）、`frame-2.jpg @11.84s`（16,728B sha256 `3ccf1593...`，steps 3 卡+footer+3 行字幕无遮挡）、`frame-3.jpg @22.28s`（5,234B sha256 `c48ee2f6...`，片尾 CTA）。
- **检查结果**：`D1_SUMMARY` `failures=[]`、`notes=[]`；health/bootstrap/defaults/video/timeline/existingProject 全部断言通过。

### 5.1 遗留说明

- 真实照片口型冒烟本轮按允许口径未跑（`lipSync.ready=true/degraded=false`、6 权重与 deps 校验全过），留产品经理 1 分钟案例/T-50 容器验收。
- 公网未登录 `/api/bootstrap` 401 属 users 模式设计；登录后公网/本地均 200。
- 自适应超时规则：`motionRenderTimeoutMs = clamp(ceil(frames * 550ms * (w*h)/(1080*1920)) + 15s, 60s, 300s)`（11.5s/1080p ≈ 173s，15s/1080p ≈ 221s，720p 相应减小）；仍保留超时 SIGKILL + `.tmp-*` 清理 + 静态回退保护。线上 30s 冒烟 3 镜全部动效成功，长步骤镜头单镜耗时落在预算内（分镜动画阶段 160.7s，反而低于旧超时回退时的 164.4s）。

## 6. 证据与回滚

- **证据目录**：`docs/reports/evidence/2026-12-21-d1/`（`evidence.json`、`health.json`、`bootstrap.json`、`defaults.json`、`public-checks.json`、`existing-project.json`、`smoke-summary.json`、`deploy-summary.txt`、`motion-shot_d1_{steps,compare,hook}.json`、`frame-{1,2,3}.jpg`）。
- **回滚方法**：
  1. 应用：`deploy.sh` 构建前把上一镜像 tag 为 `devflow-ai-app:previous`（本次为 `0f75981`，含 P1/P2 修复但无自适应超时）；推荐 `deploy_repo(ref=<期望提交>)` 重新部署（可回滚到 `0f75981` 或更早基线 `c49ff57`）；认证/健康失败时 deploy.sh 自动 rollback 到 previous/hybrid。
  2. 数据/媒体：部署前完整备份 `/root/data/devflow-ai/data/backups/devflow-backup-20261221-142544`（5 迁移库 245,760B + media 101 文件/64.8MB，integrity ok）；回滚时停容器后恢复 `/root/data/devflow-ai/data` 对应 DB/media 再启动，恢复前建议再备份当前库。
  3. 离地备份 `devflow-backup-20261221-142608.tar.gz.enc`（远端保留 7 份）+ 恢复演练 ok。
- **未改动**：根域、tunnel 配置、其他容器、已有用户项目数据、备份策略；`.env`/管理员凭据未打印。
