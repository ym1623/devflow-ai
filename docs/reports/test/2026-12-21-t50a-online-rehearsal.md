# 2026-12-21 T-50a：照片口型线上冒烟 + 长镜动效性能优化 + 60 秒成片线上彩排报告

> **阶段记录**：本文记录当时阶段状态；最终部署/验收口径以 `docs/reports/acceptance/2026-12-21-t50-acceptance.md` 与 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md` 为准。

- **最终部署提交**：`6c354e9`（`perf(motion): parallelize shot motion renders and speed up frame encoding (T-50a)`；含 M3 全部 P1/P2 修复、`8d3709f` 自适应超时）
- **主部署 job**：`20261221-225135-6cae53`（`deploy-d1.sh`，subdomain `devflow-ai` / 端口 8121）— **success**，22:51:35–23:01:39（约 10m04s）；`verify` 200；容器 healthy；auth mode=users。
- **T-50a 在线作业**：`20261221-230251-0f094e`（`t50a-online.sh`，`skip_route=true`）执行了 photo smoke（188s）、no-face smoke（54s）、60s rehearsal（690s）；**该 deploy_repo 包装作业在 900s 上层硬超时处被截断**，但三个真实渲染任务已在服务器队列完成；随后证据收集 job `20261221-232253-2b3399`（`t50a-collect.sh`，success，14s）读取既有项目完成全部校验与证据输出（`failures=[]`, `notes=[]`）。

## 1. 本次性能/超时优化（代码 + 真实线上数据）

1. **并行渲染多镜动效**：`pipeline.ts` 分镜动画阶段由串行改为有界并发（默认 3，`DEVFLOW_MOTION_CONCURRENCY` 可调 1–4）；每镜 timeline/key 独立，结果按镜头顺序归并、日志/回退顺序确定；`renderStoryboardMotion` 缓存 in-flight 合并与原子暂存对并行安全。
2. **引擎帧编码加速**：`motion-engine.py` 临时缓存帧 PNG 改 `compress_level=1`（无损、FFmpeg 立即消费），降低每帧编码 CPU 开销。
3. **保留并验证自适应单镜超时**（`8d3709f`）：`motionRenderTimeoutMs = clamp(ceil(frames*550ms*(w*h)/(1080*1920))+15s, 60s, 300s)`；11.5s/1080p（288 帧）≈173s 预算、15s/1080p≈221s、720p≈85s；超时仍 SIGKILL+清理+静态回退。
4. **单测/回归**：新增并行确定性/缓存 coalesce 测试、自适应预算/覆盖测试、压缩后 engine 像素/确定性测试、失败回退测试仍通过；`check.mjs` → `✓ 86 modules parse`；全量 unit+integration **258 tests / 257 pass / 1 skipped（POSIX-only）/ 0 fail**（110.5s）；E2E storyboard-motion **1 pass**（32.5s）、driver-storyboard **1 pass**（21.9s）、既有 30s render E2E **1 pass**（109.5s）。
5. **线上实测结果**：
   - 30s 冒烟（3 镜，1080p）：**分镜动画 83.8s**（旧串行 160.7s，降幅约 48%；满足 30s 片 ≤90s 预算），**3/3 镜有元素动效**（warn 空，`分镜动效已生成（3 镜，缓存命中 0 镜，风格 auto）`），总耗时 **314.2s**（≤12min AC15）。
   - 60s 彩排（6 镜，1080p）：**分镜动画 156.4s**（满足 60s 片 ≤180s 预算），**6/6 镜有元素动效**，总耗时 **690.0s（11.5min）**（≤25min AC15）。

## 2. 最终线上验证（job `20261221-225135-6cae53`）

- 部署前：磁盘可用 35G（78% used）；权重 6 文件 sha256 OK；部署前备份 `/app/data/backups/devflow-backup-20261221-145146`（DB 266,240B sha256 `89187733...`，5 migrations，integrity ok，projects=8/jobs=7，media 119 files/67,140,716B）；离地备份 `devflow-backup-20261221-145212.tar.gz.enc`（sha256 `8f254ff2...`，kept=7，恢复演练 ok）；auth hybrid/users 校验、license 26、告警/监控/cron 全通过；deps 版本与 weights 容器内校验通过。
- 公网 `/api/health` 200 `ok:true`、`migrations=5`、`lipSync ready=true/degraded=false`、`animation.ready=true`、`motionEngine.ready=true`、`storyboard ready/templates=[ppt-steps,ppt-compare-cards]`；`/api/bootstrap` 登录后本地及公网 200（未登录 401 users 模式）；默认生效 `{lipSync:"auto",motion:"rich",motionStyle:"auto",pptStoryboard:true}` 全 global。
- **30s 冒烟**：project `prj_fc708bde0f` / job `job_3d11023889` done，313,991ms / 总 314.2s；耗时分解 `配音 8.5s · 插图 4.0s · 人物动画 0.0s · 数字人 162.3s · 分镜动画 83.8s · 合成 55.6s`；成片 23.68s / 1,602,924B / 1080×1920 H264 25fps+AAC HTTP 200；renderedWith `Edge TTS + 2D 口型动画 + PPT 风分镜 + 分镜动效 + FFmpeg`；时间轴 19/14/6 元素；抽帧 `frame-1@1.2s / frame-2@11.84s（3 卡+footer+3 行字幕无遮挡）/ frame-3@22.28s`；证据 `docs/reports/evidence/2026-12-21-d1/`。

## 3. 真实照片口型线上冒烟（必做，已通过）

- **测试素材**：服务器可行性实验只读正脸图 `/root/wav2lip-exp/inputs/face.jpg`（由 `t50a-online.sh` 临时 copy 到容器 `/tmp`，未触碰任何用户项目/用户照片；face 与用户头像文件均未修改）。
- **项目/job**：project `prj_472919691a` / job `job_a80d5132a3`，**done**，耗时 **187.56s**（187.6s）。默认增强 `{lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}`。
- **耗时分解**：`配音 7.1s · 插图 3.1s · 人物动画 0.0s · 口型同步 97.4s · 分镜动画 58.6s · 合成 21.3s · 总耗时 187.6s` — 真实口型推理阶段存在且非 0。
- **真实口型证据**：`renderedWith=Edge TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`；日志含真实推理进度 `人脸预检 1/1`、`口型推理 1..313/313`、`融合编码 1..313/313` 及 `照片级口型合成完成`（313 帧，约 12.5s 音频，真实 pipeline 非静态回退）；无口型失败/回退 warn（仅 TTS 状态 info）。
- **成片**：12.6s / **1,583,583B** / 1080×1920 H264+AAC；登录媒体 HTTP 200 字节一致；插图为 `ppt-steps, hand-drawn`；抽帧 `photo-frame-1@0.8s`（正脸对话全屏）、`photo-frame-2@4.5s`（PiP/PPT）。证据 `docs/reports/evidence/2026-12-21-t50a/`。
- **无脸回退线上验证**：project `prj_2baf8b3b64` / job `job_0b06b92609`，**done**（53.0s）；`renderedWith=Edge TTS + 分镜动效 + FFmpeg`（无 Wav2Lip），日志 warn `口型同步失败，回退静态角色（code=no_face）：口型同步人脸预检拒绝：no_face`；成片可播（6.3s）；证明无脸/非正脸线上 warn 降级且不阻断出片。

## 4. 60 秒成片线上端到端彩排（必做，已通过）

- **项目/job**：project `prj_fa92775e1f` / job `job_b1d5d2d51b`，**done**，总耗时 **690.0s（11.5 分钟）**（PRD AC15 60s ≤25min 通过）。
- **输入**：同一清晰正脸照片 avatar + 6 镜完整中文脚本（方法/案例/钩子/金句/方法/行动，约 278 字，实际 61.4s 成片）；默认 lipSync=auto / motion=rich / motionStyle=auto / pptStoryboard=true，无项目 override。
- **耗时分解**：`配音 23.1s · 插图 10.8s · 人物动画 0.0s · 口型同步 383.4s · 分镜动画 156.4s · 合成 116.3s · 总耗时 690.0s`。
- **口型**：`renderedWith=Edge TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`；真实口型同步 383.4s；PiP/全屏转场/片尾均由同一 Wav2Lip driver 视频派生（抽帧可见正脸口型主播 PiP 与全屏转场）。
- **动效/版式**：6 个镜头插图 `kinds=[ppt-steps, ppt-compare-cards, hand-drawn×4]`（两类 PPT 版式均出现）；`分镜动效已生成（6 镜，缓存命中 0 镜，风格 auto）`，无任何分镜动效失败/回退 warn；6 份 timeline 元素数 19/14/其他 5–6，窗口合计约 58s；分镜动画 156.4s（≤180s 60s 片预算）。
- **成片**：**61.4s / 7,143,403B / 1080×1920 H264 25fps + AAC**，HTTP 200 字节一致；抽帧 7 张（`rehearsal-frame-1..7.jpg`，时间 1.1 / 9.54 / 22.26 / 31.88 / 40.25 / 49.59 / 59.6s）：可见真实照片口型主播 PiP、steps 3 卡+footer+3 行字幕无遮挡、compare 双卡 A/B+竖向 divider+字幕、hand-drawn 安全区、片尾 CTA；无元素进入标题/PiP/字幕安全区。
- **既有数据保护**：`prj_0212f0d7b9` 状态/updatedAt `2026-12-18T10:45:11.281Z` 未变 untouched=true；未触碰任何用户项目/用户照片。三个冒烟项目（`prj_472919691a`、`prj_2baf8b3b64`、`prj_fa92775e1f`）及 30s 项目 `prj_fc708bde0f` 保留作证据。

## 5. 证据、提交与遗留

- **证据目录**：`docs/reports/evidence/2026-12-21-t50a/`（`evidence.json`、`summary.json`、`photo-frame-*.jpg`、`noface-frame-*.jpg`、`rehearsal-frame-1..7.jpg`、`photo-motion-*.json`、`rehearsal-motion-shot_r_*.json`）；30s 证据在 `docs/reports/evidence/2026-12-21-d1/`。
- **提交**：`6c354e9`（并行/压缩优化 + T50a 脚本）、`454c98d`/`55a8f97`（T-50a 证据收集脚本）、最终报告/证据提交见回执；均已推 `origin/main`。
- **回滚**：`devflow-ai-app:previous`（本次为 `8d3709f`），也可 `deploy_repo(ref=<commit>)`；部署前备份 `devflow-backup-20261221-145146`；离地备份 `devflow-backup-20261221-145212.tar.gz.enc`（远端保留 7 份）。
- **遗留**：T-49 前端设置/预览（P1 延后）、T-50 完整验收/交叉验证（含 60s 浅色/横屏/方画幅与长视频交叉验证）；真实口型画质主观抽检按 PRD 由产品/验收确认。无 P0 阻塞，线上已具备 1 分钟商用案例渲染能力。
