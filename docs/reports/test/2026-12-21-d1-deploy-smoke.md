# 2026-12-21 D1 部署与线上真实冒烟报告（M3 评审整改后最终重部署）

- **目标**：将可出片纵向链路（M1 数字人 + M2 口型/设置 + M3 分镜动效/PPT）部署线上并做部署前门禁与线上真实冒烟。
- **部署提交**：`0f75981`（`fix(storyboard): address M3 review P1/P2 safety, style, cache and fallback`；含 M3 全部 P1/P2 修复与回归测试）
- **部署 job**：`20261221-220438-9bc131`（`ref=main`，`deploy_script=scripts/ops/deploy-d1.sh`，`subdomain=devflow-ai`，端口 8121）— **state=success**，`created_at=2026-12-21T22:04:38+0800`，`started_at=22:04:41`，`finished_at=22:14:30`（约 9 分 49 秒）
- **入口**：`https://devflow.codit.top` 与 `https://devflow-ai.codit.top` 均路由到 127.0.0.1:8121；tunnel `active=True ready=True pid=1878529`；ingress 未改（`ingress for devflow-ai.codit.top already points to 8121`），未触碰根域、tunnel 配置、其他容器。
- **历史说明**：此前首轮部署 job `20261221-211717-9e8472`（提交 `6b6f136`）在 21:26 成功切换并完成冒烟，随后收到 M3 评审退回（P1 安全区/错峰/风格/缓存/回退/证据问题）；已按评审要求立即如实回报线上现状、暂停后续操作，完成 P1/P2 修复与本地门禁全绿后以 `0f75981` 重新部署覆盖，本报告为最终线上状态。

## 1. 部署前门禁（提交 `0f75981`，本地真实输出）

| 项目 | 真实结果 |
| --- | --- |
| `git status` / 推送 | 干净；`HEAD == origin/main == 0f75981` |
| `node scripts/check.mjs` | `✓ 85 modules parse`（exit 0） |
| 全量 unit+integration `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | **256 tests / 255 pass / 1 skipped（POSIX-only SIGTERM→SIGKILL 在 Windows 跳过）/ 0 fail**（109.0s，exit 0） |
| `E2E=1 node --test tests/e2e/storyboard-motion.test.mjs` | **1 pass / 0 fail**（test 39.2s / duration 42.5s；新证据抽帧含 steps 后段 3 卡+footer+3 行字幕、compare 双卡 A/B+竖向 divider、手绘安全区） |
| `E2E=1 node --test tests/e2e/render.test.mjs`（既有 30s 片） | **1 pass / 0 fail**（render 120.2s / test 123.3s，exit 0） |
| `E2E=1 node --test tests/e2e/driver-storyboard.test.mjs` | **1 pass / 0 fail**（test 18.7s / duration 21.9s；口型驱动+PPT 动效 PiP/全屏/片尾像素断言） |
| 定向审查回归 `node --test tests/unit/{motion-spec,ppt-storyboard,storyboard-motion,motion-engine,illustration-fallback,media-motion,stick-engine}.test.mjs` | **35 tests / 35 pass / 0 fail**（7.1s） |

## 2. 上线前准备（`deploy-d1.sh` 部署前真实日志）

- **磁盘**：`/dev/vda1 155G / 已用 121G / 可用 35G（78%）`；root 可用 KB `35,910,020`；部署后 monitor 显示 `freeGb=34.2`（22.1%）。
- **权重**：部署前主机校验 `/root/data/devflow-ai/data/models/wav2lip-onnx-hq` **OK 6 files**；部署后容器内 `sha256sum -c SHA256SUMS` 全 OK：`blendmasker.onnx`、`clear_reality_x4.onnx`、`recognition.onnx`、`scrfd_2.5g_bnkps.onnx`、`wav2lip.onnx`、`wav2lip_gan.onnx`。
- **部署前备份**：通过运行中旧容器 `scripts/backup.mjs --out /app/data/backups --keep 7`：
  - 路径：`/app/data/backups/devflow-backup-20261221-140451`（宿主机 `/root/data/devflow-ai/data/backups/devflow-backup-20261221-140451`）
  - 数据库：225,280 bytes，sha256 `ae5c6ac5dd3a40b7a90963ad8ebad85e68696bca31121de8b141788ff8415228`，`integrity ok`，**5 个迁移**（0001–0005），projects=6 / jobs=5 / publishPlans=4；media 83 files / 62,497,637 bytes；uploads 0。
  - 备份保留列表含该份及 12-20/12-21 历史份（仅保留 7 份）。
- **密钥安全**：未打印/提交 `.env` 与管理员凭据；`migration 0005` 自动应用，线上 health `migrations=5`。

## 3. 部署结果（job `20261221-220438-9bc131`）

- 镜像：`devflow-ai-app:latest` 构建成功（基础/口型依赖层缓存命中，新代码层 COPY+license 校验；manifest `sha256:735b08e1...`）；旧镜像被 deploy.sh 预标记 `devflow-ai-app:previous`（本次为上一提交 `6b6f136`）。
- 认证：hybrid 8 项全过 → users 10 项全过；**auth mode=users**（多会话+RBAC，Basic 关闭）。
- 合规/运维：license files `OK 26 files`；告警实测 ntfy HTTP 200 + 飞书 `sent`、ntfy 回读收到；monitor dry-run 通过（health=true、disk freeGb=34.2、failedJobs=0、tts edge/local ok）；ops cron 已安装；`deploy.sh` 离地备份 `devflow-backup-20261221-140518.tar.gz.enc`（sha256 `5e3ff127...`，远端保留 7 份）+ 恢复演练 `integrity=ok`、5 migrations、projects6/media83；性能探针公网 `/api/health` p95_total 96.3ms、`/api/bootstrap` p95_total 85.6ms。
- 容器：Docker health **healthy**；Python deps `PIL 9.4.0 / numpy 1.26.4 / pypinyin 0.55.0 / onnxruntime 1.19.2 / cv2 4.10.0 / librosa 0.10.2.post1`；容器内 `/api/health` 200（2221 bytes）。
- 部署工具验证：`verify: {url: https://devflow-ai.codit.top/, status: 200, title: "VoiceStage 口播工场 · 一个人的数字人口播团队", bytes: 6927}`，`DEPLOY success`。

## 4. 线上验证（最终状态）

**公网只读（本地 curl）**：
- `https://devflow.codit.top/api/health` → **200**，`ok=true`，`migrations=5`，`ffmpeg=5.1.9-0+deb12u1`，`lipSync={provider:wav2lip-onnx,ready:true,degraded:false}`，`animation.ready=true`，`motionEngine.ready=true`，`storyboard.ready=true templates=[ppt-steps,ppt-compare-cards]`。
- `https://devflow.codit.top/api/bootstrap` 未登录 → **401**（users 模式预期）；容器内登录后本地及公网 URL `/api/bootstrap` 均 **200**；`/` 登录页 200（deploy verify）。

**容器内 `/api/health` 关键原始字段（`docs/reports/evidence/2026-12-21-d1/health.json`）**：`ok:true`、`db.migrations:5`、`animation.ready:true`、`lipSync.provider=wav2lip-onnx` / `ready:true` / `degraded:false` / `message:"口型同步模型可用（Wav2Lip ONNX，CPU）"`、`motionEngine.ready:true` / `message:"分镜动效引擎可用（Python + Pillow/numpy，本机 CPU）"`、`storyboard.ready:true` / `templates:["ppt-steps","ppt-compare-cards"]`、`disk.freeBytes=36,851,531,776` / `freePercent=22.2`。

**`/api/bootstrap`（登录后）**：`settings.render={lipSync:"auto",motion:"rich",motionStyle:"auto",pptStoryboard:true,illustrationMotion:true,resolution:"1080p",illustrationMode:"per-shot",illustrations:true}`；`meta.pptTemplates` 两项；`health` 同步含 `lipSync/animation/motionEngine/storyboard`。

**默认生效设置（新 smoke 项目 `prj_a9f27ed76e`，无 override）**：`renderOverrides={}`，`effectiveEnhancements.effective={lipSync:"auto",motion:"rich",motionStyle:"auto",pptStoryboard:true}`，`sources` 全 `global`，`defaultsMatchDesign=true` — 默认确为设计默认开启，未修改全局设置，无需开启命令。

**既有数据保护**：`prj_0212f0d7b9` 冒烟前后均 `status=done`、`updatedAt=2026-12-18T10:45:11.281Z`，`untouched=true`；未修改/删除任何既有项目。新冒烟项目 `prj_a9f27ed76e` 保留供检查（上一轮 `prj_bf090b23c9` 同为自建冒烟项目，未触碰他人数据）。

## 5. 容器环境真实 30s 冒烟（`prj_a9f27ed76e` / `job_dde55f66f8`）

- **创建**：`POST /api/projects`（内置 2D 形象 `av_linlan` / 音色 `vo_xiaoxiao`，无上传照片，3 镜显式脚本：方法/案例/钩子；outro 开启，BGM none；target duration=30、9:16、实际 1080p）。
- **渲染**：`status=done`，`elapsedMs=398,232`（398s），日志总耗时 **396.6s**；耗时分解：`配音 8.9s · 插图 4.1s · 人物动画 0.0s · 数字人 163.3s · 分镜动画 164.4s · 合成 55.9s · 总耗时 396.6s`。
- **进度轨迹**：`配音合成 5% @0s` → `音频拼接 54% @8s` → `数字人动画 58% @10s` → `手绘插图 59% @173s` → `分镜动画 61% @177s` → `画面渲染 63% @342s` → `done 100% @398s`。
- **成片**：`/app/data/media/projects/prj_a9f27ed76e/video.mp4`，**23.72s**、**1,535,758 bytes**、H.264 1080×1920 25fps + AAC；登录会话 HTTP GET 媒体 → 200 且字节一致（可播放证据）。
- **renderedWith**：`Edge TTS + 2D 口型动画 + PPT 风分镜 + 分镜动效 + FFmpeg`。
- **分镜/时间轴**（证据 `docs/reports/evidence/2026-12-21-d1/motion-shot_d1_*.json`）：
  - `shot_d1_steps`：ppt-steps，1080×1920，19 元素，window 0.9–12.4s，9,820 bytes；
  - `shot_d1_compare`：ppt-compare-cards，1080×1920，14 元素，window 13.7–20.2s，7,416 bytes；
  - `shot_d1_hook`：hand-drawn，1080×1920，6 元素，window 21–22s，2,691 bytes。
- **抽帧证据**：`frame-1.jpg @1.2s`（17,298B sha256 `f6efec4c...`）、`frame-2.jpg @11.86s`（16,690B sha256 `a777aeec...`，steps 3 卡+footer+3 行字幕无重叠）、`frame-3.jpg @22.32s`（5,232B sha256 `a60e8d76...`，片尾 CTA）。
- **检查结果**：`D1_SUMMARY` `failures=[]`、`notes=[]`；health/bootstrap/defaults/video/timeline/existingProject 全部断言通过。

### 5.1 真实风险/遗留（留 T-50）

- 冒烟日志仍有：`分镜动效生成失败，回退静态插图（shot_d1_steps）：动效引擎退出码 null`；已将 pipeline 单镜动效超时从 60s 提到 90s 但该 11.5s×25fps=288 帧、19 元素的 1080p 镜头在容器 CPU 下仍超过 90s 被 kill，pipeline 按设计**回退静态插图且不阻断出片**（最终 2/3 镜有元素动效，成片完整可播；分镜动画阶段 164.4s）。建议 T-50 评估并发渲染/动态超时/长镜头降分辨率或帧预算，避免长步骤镜头静态回退；本轮不阻塞 P0 出片。
- 真实照片口型冒烟本轮按允许口径未跑（`lipSync.ready=true/degraded=false`、6 权重与 deps 校验全过），留产品经理 1 分钟案例/T-50 容器验收。
- 公网未登录 `/api/bootstrap` 401 属 users 模式设计；登录后公网/本地均 200。

## 6. 证据与回滚

- **证据目录**：`docs/reports/evidence/2026-12-21-d1/`（`evidence.json`、`health.json`、`bootstrap.json`、`defaults.json`、`public-checks.json`、`existing-project.json`、`smoke-summary.json`、`deploy-summary.txt`、`motion-shot_d1_{steps,compare,hook}.json`、`frame-{1,2,3}.jpg`）。
- **回滚方法**：
  1. 应用：`deploy.sh` 构建前把上一镜像 tag 为 `devflow-ai-app:previous`（本次为 `6b6f136`，该镜像含 M3 评审 P1 问题，不推荐直接回滚到它）；推荐用 `deploy_repo(ref=<期望提交>)` 重新部署（如回滚到安装前基线可用 `c49ff57`/`b5a39d8`），认证/健康失败时 deploy.sh 会自动 rollback 到 previous/hybrid。
  2. 数据库/媒体：部署前完整备份 `/root/data/devflow-ai/data/backups/devflow-backup-20261221-140451`（5 迁移库 225,280B + media 83 文件/62MB，integrity ok）；如需回滚数据，停容器后用该目录 DB/media 恢复 `/root/data/devflow-ai/data` 再启动；恢复前建议先备份当前库。
  3. 离地备份：`devflow-backup-20261221-140518.tar.gz.enc`（远端保留 7 份）+ 恢复演练均 ok。
- **未改动**：根域、tunnel 配置、其他容器、已有用户项目数据、备份策略；`.env`/管理员凭据未打印。
