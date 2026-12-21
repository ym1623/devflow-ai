# T-50 最终验收报告（2026-12-22，T-50b 全量部署 + 线上抽检完成 / 待 PM 与评审 Go-No-Go）

> **说明**：本报告由实现/测试方整理，记录最终状态、真实命令输出、线上 job 与证据链接；**不自行宣称最终 Go**。最终 Go/No-Go 由非实现者交叉验证与产品经理按 PRD AC 实拍/实跑后给出。

## 1. 最终版本与部署

- **分支/提交**：`main`；应用代码部署提交 **`80d0e44`**（包含 T-50b/`50b390f`、underline `eac1811` 集成 `63cd238`、T-52、offsite 修复 `8d57a0f`/`96a8cec`、颜色热修 `00a03e3`/`03cfb85`、T-53/T-54 登记及 T-50b 线上复核脚本/证据；后续仅文档/验收报告与运维脚本提交，不改应用代码）。
- **部署 job**：`20261222-032518-5212ef`，ref=`main`，script=`scripts/ops/deploy-d1.sh`，**state=success**（2026-12-22 03:25:20–03:34:19，约 539s）；远端公网验证 `https://devflow-ai.codit.top/` 200/6927B，tunnel active+ready，ingress 已指向 8121，未修改根域/tunnel/其他容器。
- **offsite 备份修复首次在线验证**（本提交前一次 main 部署 job `20261222-023427-7937b8` 及最终 job `20261222-032518-5212ef` 均通过该步骤，最终 job 也进入并完成 D1 验证）：
  - 预部署本地备份：DB `552,960B` / `5 migrations` / integrity ok / projects=22 jobs=21；media `381 files / 99,609,588B`；uploads 0；磁盘可用约 33GB。
  - offsite 输出 `ok:true`：新归档 `devflow-backup-20261221-183505.tar.gz.enc` `93,994,432B` sha256 `bbf5d33c…`；远端 snapshot commit `3cbcc65f…`，`kept=7`（保留列表 `20261221-131854/140518/142608/145212/172523/175409/183505`），`state=exists`；真实 restore drill `ok:true`（integrity ok / migrations=5 / projects=22 / jobs=21 / publishPlans=4 / users=1 / media=381 / uploads=0）。未再出现此前 `20261222-002121-1ae6c4` 的 180s 超时失败。详见 `docs/reports/test/2026-12-22-offsite-backup-fix.md`。
- **D1 在线冒烟**：project `prj_f9c67d0919` / job `job_eef3912fca` **done 302.5s**（配音 8.2s、插图 4.6s、数字人 161.9s、分镜动画 82.7s、合成 45.0s）；`renderedWith=Edge TTS + 2D 口型动画 + PPT 风分镜 + 分镜动效 + FFmpeg`；illustrations=`ppt-steps`/`ppt-compare-cards`/`hand-drawn`；video 23.68s / `1,596,089B`；`defaultsEffective={lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}`，`defaultsMatchDesign=true`，migrations=5，`lipSyncReady/animationReady/motionEngineReady/storyboardReady=true`，`publicHealthStatus=200`，`publicBootstrapAuthStatus=200`，`failures=[]`。

## 2. 合并后门禁（真实输出）

- `node scripts/check.mjs` → **✓ 92 modules parse**。
- 全量 unit+integration（`node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`）→ **271 tests / 270 pass / 1 skipped（POSIX-only）/ 0 fail**，duration `111.9s`。
- `E2E=1 node --test tests/e2e/storyboard-motion.test.mjs` → 1 pass，`32.4s`；
  `E2E=1 node --test tests/e2e/driver-storyboard.test.mjs` → 1 pass，`19.3s`；
  `E2E=1 node --test tests/e2e/render.test.mjs` → 1 pass，`109.5s`（3/3 全绿）。
- 浏览器冒烟：T-50b 阶段 25/25 全绿（`docs/reports/evidence/2026-12-21-t50b/browser-smoke.txt`，截图目录 `data/tmp/browser-checks/`）；本轮合并后前端未改动（仅后端 Wav2Lip 通道/色度、运维脚本与文档），未重跑浏览器冒烟，列为边界说明。
- 合并内容核对：underline `glyph_bottom = y + int(bbox[3])` / `line_height = 3` 在；Wav2Lip `masked-first BGR + fmin=55 + match_source_chroma` 在且无 RGB 翻转；offsite `snapshotGitSteps`/`OFFSITE_PUSH_TIMEOUT_MS` 在；`deploy.sh` 失败打印 `offsite backup FAILED: ${backup_json}` 在；T-52/T-53/T-54 均在 `docs/06-task-list.md`。

## 3. 线上复验（原始关键输出）

- 容器 healthy；`GET /api/health` → 200，`ok:true`，`db.migrations=5`，`ffmpeg 5.1.9`，`lipSync.provider=wav2lip-onnx / ready=true / degraded=false`，3 个必需权重 sha256 校验 `ok`（wav2lip 145,175,572B `5a19fe74…`；recognition 96,095,343B `6ef0de93…`；scrfd 3,290,207B `bc24bb34…`），`animation.ready=true`、`motionEngine.ready=true`、`storyboard.ready=true`（templates 两版式）。
- 容器 deps：`PIL 9.4.0 / numpy 1.26.4 / pypinyin 0.55.0 / onnxruntime 1.19.2 / cv2 4.10.0 / librosa 0.10.2.post1`；6 个权重 `sha256sum -c` 全 OK。
- 登录后 `GET /api/bootstrap` → 200，含增强设置/有效值/来源/健康字段；全局默认有效值 `{lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}`；**全局 `outroSeconds=3.2`**（30s 实测脚本断言通过）。
- 既有项目只读核对（30s 实测前后快照一致）：
  - `prj_119a022d28`：done / updatedAt `2026-12-21T18:18:51.261Z`（PM 最终版 v4；协调人记录 job `job_418d78bd91` done 490.9s，final 59.8s/1080×1920/4,314,099B）；
  - `prj_0212f0d7b9`：done / `2026-12-18T10:45:11.281Z`；
  - `prj_fa92775e1f`：done / `2026-12-21T15:18:48.345Z`。
  三者前后未变，未被本轮测试修改；PM 案例最终渲染使用清洁头像 `av_up_ce4651a5`，outro 双品牌消除（PM 复核）。

## 4. 最终线上 30s 照片口型实测（AC15 / T-46 / T-48 / T-50 / T-51）

- **job**：`20261222-033752-f635f4` **success**（skip_route，独立小样，不动 PM 项目）；project `prj_63b659eec3` / job `job_a55cebd2e9` **done**；`wallMs=344,822ms`（**344.8s**；≤720s AC15 通过）。
- **耗时分解**：`配音 9.0s · 插图 3.7s · 人物动画 0.0s · 口型同步 195.2s · 分镜动画 84.6s · 合成 52.1s · 总耗时 344.6s`（30s 片口型阶段 195.2s ≤10min；分镜动画 84.6s ≤90s）。
- **渲染方式**：`renderedWith=Edge TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`；真实口型（非静态回退），3 镜动效：`分镜动效已生成（3 镜，缓存命中 0 镜，风格 auto）`；illustrations=`ppt-steps / ppt-compare-cards / hand-drawn`；warnings 仅 TTS info（无口型/动效失败回退）；`failures=[]`，`all 30s photo smoke checks passed`。
- **成片**：`33.4s / 3,577,355B / 1080×1920 H264 25fps + AAC`，HTTP 200 字节一致（3,577,355B）；抽帧证据：
  - `docs/reports/evidence/2026-12-21-t50b/online-30s-photo/t50b-30s-photo-steps.jpg`（1.1s，PPT 步骤版式，标题/下划线/字幕/PiP 正常）
  - `.../t50b-30s-photo-compare.jpg`（21.26s，对比双卡 A/B + 手绘 PiP）
  - `.../t50b-30s-photo-hand.jpg`（28.34s，内置火柴人手绘分镜）
  - `.../t50b-30s-photo-outro.jpg`（31.9s，片尾品牌卡，outroSeconds=3.2）
  - `.../summary.json`（完整 job/耗时/健康/既有项目快照）
- 口型颜色/运动：最终 `wav2lip_core.py` 在保留 masked-first BGR + 模型亮度/口型运动的前提下迁移源脸对齐裁剪色度；30s 抽帧嘴部肤色自然、无紫/黄绿/红噪点；ROI 等价性见 §5；2s 真实 A/B 见 `docs/reports/test/2026-12-21-wav2lip-color-hotfix.md`。

## 5. Runner ROI / 等价抽检（最终版）

- job `20261222-033541-39a8c0` **success**（`scripts/ops/t50b-roi.sh`，真实 8s 与 2.88s 音频；对比实验基线 `base_8s_wav2lip.mp4` / 实验 2.88s 输出）：

| 输入 | 指标 | 实验基线 | 自研 runner（最终） | 结论 |
| --- | --- | ---: | ---: | --- |
| 8s | activeFrames / activeFraction | 143 / 0.7296 | **148 / 0.7551** | 活跃度相当（略高），非静态 |
| 8s | meanRoiDiff | 1.4223 | **2.5501** | 运动量充足 |
| 8s | bestCorr / lag | 0.4035 / -3 帧 (-120ms) | **0.4353 / -3 帧 (-120ms)** | 音频相关性更高、滞后一致 |
| 2.88s | activeFrames / activeFraction | 57 / 0.8261 | **58 / 0.8406** | 活跃度相当（略高） |
| 2.88s | meanRoiDiff | 1.7625 | **2.9297** | 运动量充足 |
| 2.88s | bestCorr / lag | 0.3637 / -4 帧 (-160ms) | **0.4150 / -4 帧 (-160ms)** | 相关性更高、滞后一致 |

- 结论：口型运动活跃帧比例与音频 RMS 最佳相关性/滞后均与实验基线等价（略优），并保留 TM-45 的确定性（同输入/参数可复现；runner 2s 两次输出一致）；无口型静止问题。

## 6. AC1–AC15 对照

| AC | 要求摘要 | 状态 | 真实证据 |
| --- | --- | --- | --- |
| AC1 | 上传照片渲染 done；≥6 帧嘴型随语音开合、无明显错位/静止；PiP/全屏动态；30s 口型≤10min | ✅ 实现/线上通过 | 30s 照片口型 job `job_a55cebd2e9` done 344.6s/口型 195.2s；final D1 30s 2D job `job_eef3912fca` done 302.5s；60s 彩排 `job_b1d5d2d51b` done 690.0s/口型 383.4s（`docs/reports/test/2026-12-21-t50a-online-rehearsal.md`）；30s 抽帧 4 张 + 2s A/B 帧；ROI active/corr 见 §5；PM v4 最终案例 `prj_119a022d28` / `job_418d78bd91` 抽帧确认口型自然（协调人记录） |
| AC2 | 无脸/侧脸、缺模型、口型超时、关闭口型 4 类回退，job done + warn + 可播放 | ✅ 测试通过 | `docs/reports/test/2026-12-21-lipsync-m2-t46.md` 与 `tests/unit`/`tests/integration` 回退用例；T-50b 30s 增项脚本与失败模式测试全绿（全量 271/270/1/0） |
| AC3 | 同照片+音轨+参数二次渲染口型缓存命中，调用 1 次/日志命中；变更失效 | ✅ 测试通过 | T-46/M2 缓存实现与测试（`docs/reports/test/2026-12-21-lipsync-m2-t46.md`）；T-50b 报告；最终无变化 |
| AC4 | `/api/health` + `/api/bootstrap` animation.ready；内置形象 ≥3 时点变化；重建镜像 import | ✅ 线上通过 | final D1 `/api/health`/`bootstrap` 200 `animation.ready=true`；30s 内置 2D 抽帧 `docs/reports/evidence/2026-12-21-t50b/30s-builtin-avatar-*.jpg`；deps import 通过 |
| AC5 | 30/60s 样例 ≥3 镜手绘每镜 ≥2 元素动效、≥3 类效果、非整图位移 | ✅ 通过 | 最终 30s 照片分镜动画 3/3 镜 `分镜动效已生成（3 镜…）` + `online-30s-photo` 抽帧；60s 6/6 镜（T-50a 报告）；本地 16:9/1:1 实帧；`storyboard-motion` E2E/单测通过 |
| AC6 | 动效时序与台词偏差 ≤1.0s、保持 ≥1.2s | ✅ 测试/抽帧通过 | `tests/unit/storyboard-*`、E2E storyboard（32.4s pass）、T-50a 60s 抽帧与 T-50b 证据 |
| AC7 | 安全区不遮挡（标题/PiP/字幕/PPT 文本不溢出） | ✅ 测试/抽帧通过 | T-35 既有回归全绿；最终 30s 抽帧 steps/compare/hand/outro；T-50b 手绘/PPT 实帧 |
| AC8 | 同项目/素材/seed 两次渲染可复现；动效缓存命中 | ✅ 测试通过 | T-48/T-51 单测与 E2E；T-50a/PM v4 缓存命中日志（PM v4 分镜 9/9 缓存命中） |
| AC9 | 自定义图替换一镜有推拉+过渡基础动效；关闭变静态 | ✅ 实现/测试通过 | T-50b `motion-engine`/storyboard 测试与 16:9/1:1 实帧（`docs/reports/evidence/2026-12-21-t50b/local-aspect-summary.json`） |
| AC10 | 全局/项目级四项增强开关、优先级、刷新保持、状态/耗时展示、旧字段兼容 | ✅（F6 见 AC13） | 单测 `enhancement-ui`/`project-panes`；浏览器冒烟 25/25 `docs/reports/evidence/2026-12-21-t50b/browser-smoke.txt`；最终 30s `effective`/`sources` 输出；设置/项目页代码 |
| AC11 | 模型缺失时 health 200 降级、不联网下载阻塞、sha 失败回退 | ✅ 测试/文档通过 | T-45/M1 报告；`wav2lip-runner.test.mjs` 缺模型/依赖测试；最终 health 校验；`docs/reports/test/2026-12-21-t50a-online-rehearsal.md` 无脸回退 |
| AC12 | PPT 步骤/对比两版式、≥2 元素动效、文本不溢出/安全区；关闭回退手绘/静态 | ✅ 线上通过 | 最终 30s `illustrations` 含 `ppt-steps`/`ppt-compare-cards`/`hand-drawn`；抽帧 `t50b-30s-photo-steps/compare`；T-50b 报告与测试；T-50a 60s 两模板 |
| AC13 | F6 分镜动效预览播放器（P1 可延后） | ⏸ **P1 延后/已知差距** | 未实现；产品经理已列已知差距，按 PRD 不阻塞本轮 Go；时间轴/预览字段已预留（T-49 标 P1 延后） |
| AC14 | 清理磁盘≥10GB、权重/依赖不入 git、许可/架构/API/测试文档更新；check+unit+integration+E2E+浏览器冒烟通过 | ✅ 完成（浏览器冒烟为 T-50b 25/25，本轮前端未改） | 磁盘可用约 33GB；`.gitignore` 排除 data/models；`THIRD_PARTY_NOTICES.md §5` + `docs/13-stream-submission/04-third-party-licenses.md` + `deploy/docker/requirements-lipsync.lock.txt`；check 92 / 全量 271/270/1/0 / E2E 3/3；浏览器冒烟 25/25；文档 02/03/04/06/07/10/13 更新 |
| AC15 | 30s≤12min、60s≤25min；30s 分镜≤90s、60s≤180s | ✅ 线上实测通过 | 30s 照片口型 **344.6s**（≤12min）/分镜 84.6s（≤90s）；60s 彩排 690.0s（≤25min）/分镜 156.4s（≤180s）；最终 30s 2D D1 302.5s；数据见 §4、§5 与 T-50a 报告 |

## 7. 交叉验证发现关闭情况 / 已知差距

- **已关闭**：underline 穿字（eac1811/63cd238，PM v2/v3/v4 抽帧确认）；Wav2Lip 嘴部紫/黄绿偏色（最终 `03cfb85`/`80d0e44` masked-first BGR + fmin55 + 源脸色度迁移，2s 色度误差 4.65→0.85，ROI 活跃 0.7551/0.8406 与基线等价，PM 复核自然；中间 face-first 导致静止已由 ROI 发现并修正）；offsite 备份 180s 超时（8d57a0f/96a8cec，首次在线成功）；outro 双品牌（PM 换清洁头像 `av_up_ce4651a5` 后消除）；outroSeconds 已确认恢复 3.2；T-53/T-54 已登记。
- **已知差距（不阻塞本轮 Go，按产品/PRD 记录）**：
  1. **AC13/F6 分镜动效预览 P1 延后**（T-49 标 P1 延后，未实现）；
  2. **Wav2Lip 许可红线**：权重/上游仅个人/研究/学术用途，不得进入商业发布包；商用前需 Sync Labs 商业授权/API 或 GPU 商用模型替换（`THIRD_PARTY_NOTICES.md` / `docs/10` / ADR 0007）；
  3. **Wav2Lip 96×96 清晰度限制**：全屏放大仍偏糊，T-52 后续做工作室卡片/PiP 自动构图；当前 PM v4 手工合成工作室头像；
  4. **T-53**：PPT 对比卡片 2–3 条要点时下半部空白偏多，后续模板优化；
  5. **T-54**：成片 URL（`video.mp4`）可能被 Cloudflare 缓存旧版，建议 `videoUrl` 带 `?v=<jobId/updatedAt>` 或改文件名（PM v4 实测旧 4,535,629B vs 加 `?v=418d78bd91` 4,314,099B）；本轮不改实现；
  6. 30s 冒烟脚本 TTS 实际成片 33.4s（截图/耗时以实际项目为准）；16:9/1:1 实帧为本地真实引擎/PPT 渲染证据，未在线上重跑；
  7. 浏览器冒烟 25/25 为 T-50b 阶段结果（前端本轮未改，未在最终合并后重跑）；最终 Go 需 PM 与交叉验证人确认。

## 8. 签署

| 角色 | 结论 | 日期 |
| --- | --- | --- |
| 实现/测试（本轮） | 合并门禁全绿（check 92 / 全量 271/270/1/0 / E2E 3/3）、main 80d0e44 部署成功、线上复验+30s 照片口型+ROI 抽检通过，验收材料与证据已归档；**待非实现者交叉验证与产品经理最终 Go/No-Go** | 2026-12-22 |
| 非实现者技术评审 | 待执行 | — |
| 产品经理 AC 实跑 | 待执行/最终 Go 由 PM 给出（PM v4 已验证颜色/口型/underline/PPT/工作室切镜/CTA/outro 双品牌消除） | — |

## 9. 证据索引

- 颜色热修：`docs/reports/test/2026-12-21-wav2lip-color-hotfix.md`，`docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/`（before/after 帧、色度指标、chroma 对照图）
- offsite 修复：`docs/reports/test/2026-12-22-offsite-backup-fix.md`
- underline 热修：`docs/reports/test/2026-12-21-underline-hotfix.md`
- 30s 照片口型：`docs/reports/evidence/2026-12-21-t50b/online-30s-photo/`（summary.json + 4 张抽帧）
- T-50b 实施/证据：`docs/reports/test/2026-12-21-t50b-implementation.md`、`docs/reports/evidence/2026-12-21-t50b/`（红日志、本地 16:9/1:1 实帧、browser-smoke.txt 等）
- T-50a 线上彩排：`docs/reports/test/2026-12-21-t50a-online-rehearsal.md`
- 待验收原文件：`docs/reports/acceptance/2026-12-21-t50-pending-acceptance.md`（保留，本文件为最终执行版）
