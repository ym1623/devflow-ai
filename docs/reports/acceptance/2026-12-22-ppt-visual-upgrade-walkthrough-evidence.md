# T-57 PPT 视觉升级线上证据包（最终部署版，交独立美工走查用）

> **已作废（SUPERSEDED，2026-12-23）**：本证据包对应旧线上样例被产品经理独立美工走查 `docs/reports/acceptance/2026-12-23-t57-visual-design-review.md`（`014f363`）以 V-01 字幕断词/断句（P1）退回；当前有效修复证据请使用 `docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v3-evidence.md` 与 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/`；旧 `online-final/` 已加 `SUPERSEDED.md`。后续 PM 复验与产品验收终验见 `docs/reports/acceptance/2026-12-23-t57-visual-design-review-rereview.md`（@`cd249f0`，通过/Go）。

- **日期**：2026-12-23
- **任务**：T-57（最终部署 + 线上真实 60s/30s 样例 + 抽帧/390/before-after/字幕量测 + AC1–AC8 证据整理）
- **性质**：**实现方整理的自检/走查输入材料，不是美工走查报告，不由实现方签署「通过」**；独立走查结论由产品经理或独立评审 worker 按 `visual-design-review` 8 类 + AC1–AC8 独立走查后签署，随后产品验收。
- **当前结论**：最终部署 job **success**（含 offsite 分片+真实 restore drill）；最终线上样例 **60s 成片 61.6s / 分镜动画 155.0s ≤180s**、**30s 成片 30.08s / 分镜动画 67.3s ≤90s**；线上 Edge 字幕 3 行/左右边距 ≥56px/footer 间距 58px、SAPI 本地长字幕同修复验证；timeline 断言全过（`ok=true`）。实现方自检未发现未关闭 P0/P1；**独立美工走查/产品验收尚未进行，实现方未自签**（P0/P1 清零结论与签署待独立评审）。
- **最终代码部署提交**：`b4f7f27`（`perf(motion): reuse static storyboard frames and add AC8 benchmark evidence`）；CI（GitHub Actions）run **`51277151242` success**：<https://github.com/ym1623/devflow-ai/actions/runs/51277151242>。其后 `8545da8`/`297de3e` 及本次证据提交均为 `docs/**` 纯文档/证据脚本改动，按 `.github/workflows/ci.yml` 的 `paths-ignore` 不触发新 CI run。
- **旧 T-57 证据状态**：**作废（superseded）**——`docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online/`（提交 `4834fcb`，旧 60s 68.8s / 分镜 220.8s / 旧字幕/旧阈值/旧几何）已加 `SUPERSEDED.md`；旧部署 job `20261222-131911-06ea49` failed、旧样例 `prj_8930e7507a` / `job_09e7cae41d` 等结果不再作为验收/走查依据。本文件与 `docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/` 为当前有效版本。
- **证据目录**：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/`
  - `manifest.json`：从线上拉取的 66 个证据文件清单（bytes/sha256；本地另生成 contact sheet/before-after/快照对比）
  - `pre/`、`post/`：最终部署前/后只读快照（health/container/deps/weights/backups/既有项目列表）
  - `post/snapshot-comparison.json`：部署前后项目对比（pre 34 / post 38 / **changedCount=0**；原始 27 基线 **base27Changed=[]**）
  - `60s/summary.json|subtitles.srt|timelines/|frames/|mobile-390/`：最终线上 60s 样例
  - `30s/summary.json|timelines/|frames/`：最终线上 30s 样例
  - `online-timeline-assertions.json|txt`：本地用仓库 `validateTimeline`/PRD `6990c4b` 断言线上 timeline 的真实输出
  - `deploy-job-summary.json`、`deploy-logs-excerpt.txt`：最终部署 job 与关键日志摘要
  - `before-after/online-before-after-steps.jpg`、`online-before-after-compare.jpg`：before（旧模板本地证据）/after（最终线上 60s 真实成片帧）并排
  - `contact-sheet-online-60s.jpg`、`60s/mobile-390/contact-sheet-mobile-390.jpg`
  - 采集脚本：`create-60s.sh` / `collect-60s-existing.sh` / `create-30s.sh` / `collect-pre.sh` / `collect-post.sh` / `fetch-evidence.mjs` / `analyze-online.mjs` / `make-online-sheets.py` / `cleanup-evidence.sh`（线上临时 `/_t57-evidence` 与 `data/t57-evidence` 已在下载后清理）

## 1. 最终部署记录与门禁

- **部署方式**：`cf.codit.top` 的 `deploy_repo(repo='https://github.com/ym1623/devflow-ai.git', subdomain='devflow-ai', ref='main', deploy_script='scripts/ops/deploy-d1.sh')`
- **最终部署 job**：**`20261223-153514-850777`** **success**（created `2026-12-23T15:35:14+08:00`，finished `2026-12-23T15:49:06+08:00`）
  - 部署 checkout commit：`b4f7f27`（日志：`[deploy-d1] D1 deployment and online smoke finished for commit b4f7f27`）
  - 容器镜像：`sha256:13ee0e9e83b55bf0b270f58e9a8978c7d0628b19b1510b16395fb1fd422a82da`，创建/启动于 `2026-12-23T07:35:49Z`，`docker health=healthy`（`post/container-post.json`）
  - 鉴权：hybrid 8/8 检查通过 → users 10/10 检查通过；当前 `auth mode: users`；合规/许可文件 26 个 OK；告警真实测试 ntfy HTTP 200 + feishu sent；monitor dry-run `ok=true, failedJobs=0, tts.edge=true, degraded=false`；ops cron 已安装
  - 依赖：`PIL 9.4.0 / numpy 1.26.4 / pypinyin 0.55.0 / onnxruntime 1.19.2 / cv2 4.10.0 / librosa 0.10.2.post1`（`post/deps-post.txt`）
  - 权重：6 个模型文件 `sha256sum -c` 全 OK（`post/weights-post.txt`）
  - 健康：`post/health-post.json` 与公网 `https://devflow-ai.codit.top/api/health` **200**、`ok=true`、`db.migrations=5`、`ffmpeg` 可用、`lipSync.ready=true`（Wav2Lip ONNX 3 权重校验通过）、`animation.ready=true`、`motionEngine.ready=true`、`storyboard.ready=true`（`ppt-steps`/`ppt-compare-cards`）、`tts.edge=true/fallback=false/degraded=false`、`disk free 45,362,520,064B (27.3%)`
  - 部署 D1 线上 30s 冒烟：项目 `prj_6b38d7a570` / job `job_b0da9d900a` **done**；`耗时分解：配音 12.2s · 插图 6.2s · 人物动画 0.0s · 数字人 193.1s · 分镜动画 88.9s · 合成 69.8s · 总耗时 370.4s`；23.68s / 1,653,688B；`failures=[]`；`defaultsMatchDesign=true`；`[d1-verify] all online checks passed`
- **Offsite 备份（本次最终部署 job 内真实执行）**：
  - 本地备份 `devflow-backup-20261223-073601`（DB 946,176B / media 792 文件 156,070,039B / uploads 0）
  - 归档 `devflow-backup-20261223-073601.tar.gz.enc` 总 **148,531,040B**，自动分片为 **2 片**：`part001` **94,371,840B**、`part002` **54,159,200B**（均 <90MiB，避开 GitHub 100MB 限）
  - 远端 `ym1623/devflow-backups` 提交 `b6ead3b267f4c1b0d627a0b38c9876e432f64c33`，保留 7 个逻辑归档
  - **真实 restore drill：`ok=true`，重装分片 sha 校验通过，integrity=ok，migrations 5，counts projects=34/jobs=35/publishPlans=4，users=1，mediaFiles=792，uploadsFiles=0**
  - 证据：`deploy-job-summary.json`、`deploy-logs-excerpt.txt`、`post/ops-backup-tail.txt`、`post/backups-post.txt`
- **既有数据未动**：部署前 34 个项目、部署/最终证据完成后 38 个项目，**pre 34 个全部 unchanged（changedCount=0）**；原始 T-57 基线 27 个项目 `base27Changed=[]`（`post/snapshot-comparison.json`）。新增项目均为本次新建：最终部署 D1 冒烟 `prj_6b38d7a570`、最终 60s 样例 `prj_c79c38e192`、最终 30s 样例 `prj_cd23838b86`，以及 1 个未采用的 60s pilot `prj_589915ccbe`（见 §6）。未触碰根域、tunnel/ingress 配置、其他容器或既有用户项目。
- **说明（中间部署）**：`20261223-150158-d46d56`（部署 `8fd9ddd`，不含最终静态帧复用优化 b4f7f27）曾先完成一次成功部署用于快速验证；其 D1 冒烟分镜 140.5s、30s pilot `prj_9b9115afc2`（79.4s）仅作中间诊断，**均不作为最终证据**；最终部署以 `20261223-153514-850777`（b4f7f27）为准。

## 2. 最终线上 60s 真实样例（after）

- **项目**：`prj_c79c38e192`（`别再用灵感做内容了（复评修复样片）`，9:16，目标 60s，9 镜：2 手绘 + `ppt-steps` 5 步 + `ppt-compare-cards` + 5 手绘）；上传清晰正脸照片新形象 `av_up_1f87d7b0` + `vo_xiaoxiao` + **Edge TTS** + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效（rich/auto）+ FFmpeg；`outroEnabled=true`；实际生效 `lipSync=auto/motion=rich/motionStyle=auto/pptStoryboard=true`。
- **job**：**`job_7003419fff`** **done**（0 failures；`60s/summary.json`）
  - `耗时分解：配音 36.8s · 插图 19.1s · 人物动画 0.0s · 口型同步 429.6s · 分镜动画 155.0s · 合成 149.1s · 总耗时 790.1s`
  - 成片：**61.6s**（58–62s 达标）/ **7,388,210B** / 1080×1920 / H264 25fps + AAC / sha256 `1d1f7779…`；视频 HTTP 本地 200 且字节数一致
  - 9 镜实际时段：hook 0.9–2.6、bg 3.9–5.9、**steps 7.3–27.6**、**compare 28.9–42.2**、line 43.5–46.4、shoot 47.7–50.7、trans 52.0–54.6、quote 55.9–57.8、end 58.6–59.6（+ 片尾）
  - `AC8：分镜动画 155.0s ≤ 180s`（绝对阈值；60s 样例成片 61.6s 在 58–62s）
- **timeline 断言**（`online-timeline-assertions.json|txt`，`validateTimeline.ok=true, issues=[]`）：
  - `ppt-steps`（`shot_t57_steps`，**5 步紧凑**，33 elements，v2）：
    - 页标题 `5 步流程`（≠第 1 步 `定目标`）；metric `5 步`（font 60，带单位）；eyebrow 26
    - 字号：title **66** / step-title **42** / step-detail **33** / eyebrow **26** / metric **60** / badge 28；5 步紧凑 **省略 footer**（PRD 允许）
    - 几何：5 卡 **145/145/145/145/145px**（142–150）、纵向 pad **16**（16–20）、gap **8**（8–12）、页头（eyebrow→首卡）**154**（140–155）、整块 **911**（651–930）、内容占比 **1.00×5**（≥0.75）
    - 长详情（第 2 步）`验证核心假设和关键指标数据并记录真实用户反馈与完…` 有可见省略号；卡片内元素不越界
    - 入场 maxEntranceEnd **6.95s ≤7s**，stagger/hold/active 区间等断言通过
  - `ppt-compare-cards`（`shot_t57_compare`，17 elements，v2）：
    - 页标题 `手工排期 vs 内容产线`（≠A 卡 `手工排期`，含 vs）；metric `2 组`（font 60，带单位）；eyebrow 26
    - 字号：title **66** / card-title **42** / points **33** / eyebrow **26** / footer **24** / metric **60** / badge [28,26,28,26,28]
    - 9:16 上下堆叠 A 中性 `#1A1E25` / B 强调 `#FF5A3C` 2px+柔光 / 中间 VS 圆徽标；A/B 卡高 **270 / 240px**（clamp 240–360）、pads [24,33]、内容占比 **1.00 / 0.99**（≥0.70）、底部空 211px（≤30% 带宽）
    - 每卡要点 **2 / 2**（2–4 内），长要点带可见省略号 `…`（`每天反复确认…非常…`）；`footerBottom=1341`
    - 入场 maxEntranceEnd **4.6s ≤5s**
- **60s 抽帧/预览（`60s/`）**：
  - 1080p 真实成片帧（11 张）：`frames/60s-steps-1080p-entrance.jpg`、`-stable.jpg`、`-exit.jpg`；`frames/60s-compare-1080p-entrance.jpg`、`-vs.jpg`、`-stable.jpg`、`-exit.jpg`；`frames/60s-hand-drawn-1080p-stable.jpg`；`frames/60s-intro-1080p.jpg`；`frames/60s-outro-1080p.jpg`；`frames/60s-subtitle-3line.jpg`
    - `*-exit.jpg` 为真实成片在镜头切换/退场时刻的抽帧（画面已进入下一镜人物+字幕转场）；steps/compare 的入场/稳定/VS 均可见完整 PPT 版式
  - 手机 390 预览（11 张）：`mobile-390/mobile-390-60s-steps|compare-*`、`mobile-390-60s-hand-drawn-stable.jpg`、`mobile-390-60s-intro.jpg`、`mobile-390-60s-outro.jpg`、`mobile-390-60s-subtitle-3line.jpg` + `contact-sheet-mobile-390.jpg`
  - 总览：`contact-sheet-online-60s.jpg`
- **Before/After 对照**：
  - `before-after/online-before-after-steps.jpg`：左旧 T-50b 旧模板 1080p 本地渲染（小字号/重复标题/裸 metric/多卡留白），右最终线上 60s `60s-steps-1080p-stable.jpg`（5 步紧凑、字号 66/42/33、无重复标题、metric 带单位）
  - `before-after/online-before-after-compare.jpg`：左旧 T-50b 本地 compare 模板（并排大空卡/无 A-B 张力），右最终线上 60s `60s-compare-1080p-stable.jpg`（9:16 上下堆叠、A 中性/B 强调、VS、要点 2+2、长要点省略号、底部留白大幅收敛）
  - 旧模板 before 参考：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/before-after/`（未改 `prj_9f405b81f3` 等旧项目）

## 3. 最终线上 30s 真实样例

- **项目**：`prj_cd23838b86`（`T57 线上 30 秒证据样例 20261223082554`，9:16，4 镜：手绘 hook + `ppt-steps` 3 步 + `ppt-compare-cards` 2+2 要点 + 手绘 end）；内置形象 `av_linlan` + `vo_xiaoxiao` + **Edge TTS** + 2D 口型动画 + PPT 风分镜 + 分镜动效 + FFmpeg
- **job**：**`job_98cd8fc753`** **done**（`30s/summary.json`，0 failures）
  - `耗时分解：配音 16.4s · 插图 8.6s · 人物动画 0.0s · 数字人 243.9s · 分镜动画 67.3s · 合成 80.3s · 总耗时 416.4s`
  - 成片：**30.08s**（28–32s 达标）/ **2,566,924B** / 1080×1920 / H264 25fps + AAC
  - **分镜动画 67.3s ≤ 90s**；`分镜动效并发 4（默认按 CPU 自适应）`
  - 抽帧：`30s/frames/30s-steps-1080p-stable.jpg`、`30s/frames/30s-compare-1080p-stable.jpg`
- **timeline 断言**（全部 `ok=true`）：
  - `ppt-steps`（3 步，22 elements）：title 66 / card-title 42 / body 33 / eyebrow 26 / **footer 24** / metric 60；`3 步流程`、`3 步`；cards 176×3、pads 31、gaps 16、blockH 728、ratio 0.99×3
  - `ppt-compare-cards`（17 elements，2+2 要点）：title 66 / card-title 42 / body 33 / eyebrow 26 / footer 24 / badge [28,26,28,26,28] / metric 60；`手工排期 vs 内容产线`、`2 组`；cards 240/240、pads 33/33、ratio 0.99/0.99、bottomGap 241

## 4. 线上字幕验证（Edge TTS）与 SAPI 同修复验证

- **线上 Edge TTS（60s compare 长句，真实成片）**：
  - SRT（与 ASS 同一 cue 计划/时序，仓库单测覆盖 parity）：`60s/subtitles.srt` 共 12 cue；compare 段 **2 个顺序 cue**：cue 6（28.000–37.306s，**3 行**，9.306s）、cue 7（37.306–42.300s，**2 行**，4.994s）；不重叠、最短 **4.994s ≥0.8s**、与 compare 说话段对齐
  - 像素量测（compare 镜头 28.9–42.2s，每 0.25s 采样 57 帧，白字幕像素区 y=1341..1660）：**maxLinesObserved=3**，56 帧有字幕、36 帧为 3 行；选中 3 行帧（35.44s）`frames/60s-subtitle-3line.jpg`
  - 1080×1920 9:16 文本 bbox：**left=261px（≥56，亦 >56）、right margin=262px（xmax=818 ≤1024）**；字幕 top=1399、bottom=1551；compare **footer 底=1341 → 字幕顶间距 58px ≥40px**；帧内无覆盖 footer/PPT
  - 结论（自检）：Edge TTS 正常换行、≤3 行、无横向溢出、不压 footer/PPT，cue 时长与配音段对齐
- **SAPI 本地长字幕（同修复）**：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/perf-30s.json` 的 `subtitleSapi`（本地真实 E2E，SAPI fallback 长句）：`pass=true`；对比镜 compare 2 个顺序 cue（各 3 行，最短 8.667s），真实帧 `frames/e2e30-subtitle-3line.jpg`：3 行、bbox x=**234–846**（左右边距 234 ≥56/≤1024）、top 1397、footer 1341 → **间距 56px ≥40px**；SRT `subtitle-sapi.srt` 可查
- **模板未改**：字幕字体/字号/颜色/位置/安全区边距模板设计未改，仅换行/cue 拆分与对齐修复（`backend/src/utils.ts`/`media.ts`/`pipeline.ts`；单测 `subtitle-wrap-fix.test.mjs` 3 项 + 全量通过）

## 5. AC1–AC8 自检状态（实现方自检，不替代独立走查/验收）

| AC | 自检状态 | 关键数据/证据 |
| --- | --- | --- |
| AC1 字体可读性 | ✅ 自检达标 | 9:16 1080p 线上（60s/30s）：title 66 / card-title 42 / body 33 / eyebrow 26 / footer 24（5 步 steps 省略）/ metric 60（带单位）/ badge 26–28；16:9/1:1 新阈值：本地矩阵 1080p 53/34/26/21/19、720p 35/22/18/14/13 ≥ PRD 下限（`timeline-assertions.json` matrix54/54 + 单测 R-02）；390 预览见 `60s/mobile-390/`（已知 footer 等效约 8.7px，见 §7） |
| AC2 布局/留白 | ✅ 自检达标 | 线上 60s 5 步：145px×5/pad16/gap8/header154/block911/ratio 1.00；compare 270/240、ratio 1.00/0.99、bottomGap 211；30s 3 步 footer 保留、176×3/pad31/gap16/block728；16:9/1:1 垂直均衡由本地单测 R-02 断言 |
| AC3 层级/去重 | ✅ 自检达标 | 线上 `5 步流程`≠`定目标`、`手工排期 vs 内容产线`≠`手工排期`；metric `5 步`/`2 组`（60 + 单位 32）；字号阶梯 66/42/33/26；对比度/单位拆分单测通过 |
| AC4 风格/对比张力 | ✅ 自检达标 | 线上 compare A 中性 `#1A1E25`/B 暖橙 `#FF5A3C` 2px+柔光+VS；tests 真实像素断言 business vs sketch（阴影/描边/渐变/平纸）差异；`previews/` 31 张 |
| AC5 动效/时序 | ✅ 自检达标 | 线上 timeline：stagger 合法、hold≥1.2、steps 入场 6.95≤7、compare 4.6≤5、activeFrom/To 连贯；单测覆盖 active 0.2s 淡出、detail/point 0.25s、连接线/VS path-draw、转场不双曝；抽帧入场/稳定/VS/退场 |
| AC6 兼容/响应式 | ✅ 自检达标 | 9:16/16:9/1:1×720p/1080p 长文本/2–5 步/2–4 要点本地矩阵 **54/54**；线上 `validateTimeline.ok=true`；旧项目/开关/回退/缓存单测通过；安全区/无裁切单测 R-01/R-06/R-09；390 手机宽度预览见 `60s/mobile-390/` |
| AC7 测试/证据/独立走查 | 🟡 测试与证据完成；**独立美工走查待进行** | 本地 check 94 modules parse；定向 69/69；全量 305（304 pass/1 POSIX skip/0 fail）；E2E 3/3；CI run `51277151242` success（最终代码 b4f7f27）；旧 `4834fcb` 证据已标 SUPERSEDED。**本项通过需产品经理/独立评审按 `visual-design-review` 8 类 + AC1–AC8 独立走查签署，实现方未自签** |
| AC8 性能 | ✅ 自检达标（绝对阈值） | 线上 60s：分镜动画 **155.0s ≤180s**，成片 **61.6s（58–62s）**；线上 30s：分镜动画 **67.3s ≤90s**，成片 **30.08s（28–32s）**；最终部署 D1 冒烟 88.9s；静态帧复用优化：本地 463 帧 35.909s→17.188s（≈2.09×）且逐帧 PNG SHA-256 完全一致（0 diff，`ac8-static-frame-benchmark.txt`）；本地 30s 实测 26.8s（`perf-30s.json`） |

**CI 记录**：`02b9ec2` run `50987837479` success；`edf4fa6` run `50994819076` success；`cf1c3e5` run `51245553708` success；`3c3431f` run `51271275204` success；最终代码 `b4f7f27` run **`51277151242` success**；其后的纯 docs 提交 `8fd9ddd`/`8545da8`/`297de3e` 及本次证据提交按 `ci.yml paths-ignore` 不触发新 run。

## 6. 实现方按 `visual-design-review` 8 类的自检要点（供独立走查参考，不代表通过）

1. **整体风格/主题**：business 深色底+暖橙强调、卡片渐变/1px 描边/轻阴影一致；A 中性/B 强调对比明显；sketch 本地预览/像素测试保留风格差异；线上 before/after 对照见文件。
2. **字体与层级**：9:16 1080p 66/42/33/26/24/60 阶梯清晰，390 预览关键文字可读；5 步紧凑保持 42/33 不缩；长文本 `…` 截断。
3. **间距与栅格**：5 步 145/pad16/gap8/header154/block911；compare pads 24/33、卡间距 40、底部留白 211px；安全区 y=430 起排、元素底部 ≤1341。
4. **按钮与可点区域**：不适用（无前端 DOM/CSS/按钮改动）。
5. **交互与状态**：渲染队列/进度/取消/缓存/开关/回退由 T-56 回归与本次线上真实 job 验证；部署 auth 验证通过。
6. **布局与响应式**：9:16 线上真实帧无裁切/穿线/孤字/安全区遮挡（单测与断言支撑）；16:9/1:1 仅本地矩阵与预览证据（无线上新样例）。
7. **视觉内容与动效**：入场/稳定/VS/转场帧可见；当前卡强调、VS、连接线、要点错峰/淡出、hold 达标；无旧版大空白/重复标题/裸 metric；AC8 达标。
8. **一致性与细节**：单位、圆点、下划线、pill、圆角/描边/阴影/渐变统一；旧项目 `prj_9f405b81f3` 等 34 个 pre 项目未动；旧证据已作废。

**实现方自检发现的已知差距/取舍（P2/待评审判断，非隐藏）**：
1. **9:16 footer 24px 在 390 手机约 8.7px 偏小**（PRD 允许 footer 24–26px；5 步紧凑直接省略 footer）；待独立美工判断是否接受或调 token。
2. **9:16 顶部安全区保留 y=430**（上方深色留白 + 右上 PiP），与既有安全区一致；是否在视觉上进一步利用由美工判断。
3. **5 步紧凑省略 footer**（为在字幕安全区上放下 5 卡且保卡高 142–150/pad16–20；PRD 允许 footer 省略/保留）。
4. **长文本 R-06 截断**：标题>12 字、详情/要点>28 字带 `…`；compare 长要点第 2 行出现 `非常…`（语义完整截断保护，非裁切）。
5. **16:9/1:1 无线上新建样例**：仅本地 `timeline-assertions.json` 54/54、31 张预览与单测覆盖新字号下限/垂直均衡/要点不裁切；线上样例为 9:16。
6. **浏览器冒烟**：本轮无前端/ DOM/CSS 改动，未重跑隔离浏览器 25/25（历史 T-50b 记录保留）；部署 PUBLIC `/` 与 `/api/health` 200、auth 检查通过。
7. **中间 pilot 产物（非最终证据）**：`prj_9b9115afc2`（30s，8fd9ddd 中间部署 79.4s）与 `prj_589915ccbe`（60s 早期 pilot，成片 63.8s 超出 58–62s，未采用）；最终证据只取 `prj_c79c38e192`/`job_7003419fff` 与 `prj_cd23838b86`/`job_98cd8fc753`（均运行于最终部署 b4f7f27）。
8. **`post/deployed-commit.txt` 显示 `297de3e`**：这是证据采集时服务端 checkout HEAD（纯 docs 脚本提交）；**实际容器镜像/代码部署提交为 b4f7f27**（见部署 job 日志 `D1 deployment and online smoke finished for commit b4f7f27`、`deploy-job-summary.json`、容器创建时间 07:35:49Z）。最终证据提交将是其后另一个纯 docs 提交，不触发 CI/不改变线上镜像。

**待独立走查清单**：
- 独立美工/产品经理按 `visual-design-review` 8 类 + AC1–AC8 对以上最终线上 60s/30s 真实帧、390 预览、before/after 并排与字幕量测独立评审；
- 给出 P0/P1/P2 清单并签署走查报告；若 P0/P1 需修复，实现方按流程修复后重部署重采集；
- 产品验收（含 9:16 footer 24px/顶部安全区/5 步省略 footer/长文本截断等取舍的接受决定）。

## 7. 复现/校验命令摘要

- 线上证据采集：`deploy_repo` skip_route 执行 `collect-pre.sh` → `deploy-d1.sh`（最终部署）→ `create-60s.sh`（render job `job_7003419fff`）→ `create-30s.sh`（render job `job_98cd8fc753`）→ `collect-post.sh` → 本地 `fetch-evidence.mjs` → `analyze-online.mjs` / `make-online-sheets.py` → `cleanup-evidence.sh`（临时证据已清理）。
- 本地校验：`node scripts/check.mjs`（94 modules parse）；定向 `node --test`（69/69）；全量 `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`（305 / 304 pass / 1 skip / 0 fail）；`E2E=1 node --test tests/e2e/render.test.mjs tests/e2e/storyboard-motion.test.mjs tests/e2e/driver-storyboard.test.mjs`（3/3）；`node scripts/ops/t56-local-perf.mjs`（`perf-30s.json`：分镜 26.8s，成片 45.97s，`subtitleSapi.pass=true`）；旧/新引擎 463 帧对比（`ac8-static-frame-benchmark.txt`）。
- 证据文件：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/`、`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`、`docs/reports/test/2026-12-22-ppt-visual-upgrade.md`、`docs/06-task-list.md`。

## 8. 结论

- 实现方完成最终部署（job `20261223-153514-850777` **success**、offsite 分片+restore 通过、health 200/migrations=5/权重依赖 OK、既有项目未动）与线上 60s/30s 真实样例、抽帧/390/before-after、Edge 字幕量测与 timeline 断言；**AC8 绝对阈值达标**（60s 155.0s≤180s 且 61.6s；30s 67.3s≤90s 且 30.08s），**旧 4834fcb 证据作废**。
- **实现方自检结论不构成独立走查或验收通过**；实现方未自签。P0/P1 清零与最终通过结论由产品经理或独立评审 worker 按 `visual-design-review` 8 类 + AC1–AC8 独立走查后签署。
