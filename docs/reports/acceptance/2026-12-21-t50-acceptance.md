# T-50 最终验收报告（2026-12-22，T-50b 部署/线上抽检完成 + 独立复评补证）

> **口径**：本报告由实现/测试方整理并已按独立技术复评意见补证；**不自行宣称最终 Go**。最终 Go/No-Go 由非实现者交叉验证与产品经理按 PRD AC 实拍/实跑后给出。产品验收结论另见 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`（产品经理，v5 案例）。

## 1. 最终版本、部署与合并门禁

- **版本归属**：应用代码部署提交 **`80d0e44`**（含 `63cd238` 的 underline 集成/T-50b/`50b390f`/T-52、offsite 修复 `8d57a0f`/`96a8cec`、颜色+口型运动修复 `03cfb85`、T-53/T-54、最终证据测试；验收时 main `39d2c7e`；之后 `c4b0b6e`/`17fc6d6` 仅为证据收集脚本/PM 产品验收报告，不改应用代码）。本轮独立复评补证仅提交文档/证据/测试文案与分支清理，**不改代码逻辑、不部署、不重启线上**。
- **最终部署**：job **`20261222-032518-5212ef`**，ref=`main`，script=`scripts/ops/deploy-d1.sh`，**state=success**（2026-12-22 03:25:20–03:34:19，约 539s）；远端公网 `https://devflow-ai.codit.top/` 200/6927B，tunnel active+ready，ingress 指向 8121；未改根域/tunnel/其他容器。
- **offsite 备份修复在线结果（区分两次 main 部署）**：
  - **首次在线验证** job `20261222-023427-7937b8`（commit `0ed7e16`，旧核心/已验收 T-50b 版本）：monitor `18:35:04Z` → perf probe `18:37:14Z`（offsite 步骤约 130s）；预部署备份 `devflow-backup-20261221-183439`（DB `552,960B`/5 migrations/integrity ok/projects=22 jobs=21 publishPlans=4；media `381 files/99,609,588B`）；offsite 输出 `ok:true`，归档 `devflow-backup-20261221-183505.tar.gz.enc` `93,994,432B` sha256 `bbf5d33c…`，远端 commit `3cbcc65f…`、kept=7（`131854/140518/142608/145212/172523/175409/183505`）、restore drill ok（integrity ok/migrations=5/projects=22/jobs=21/publishPlans=4/users=1/media=381/uploads=0）。
  - **最终部署** job `20261222-032518-5212ef`（commit `80d0e44`）：monitor `19:25:52Z` → perf probe `19:28:50Z`（offsite 步骤约 178s，仍远低于 clone 240s×2 / push 300s，总部署 539s < 900s）；预部署备份 `devflow-backup-20261221-192529`（DB `610,304B` sha `12e1a3ab…`/5 migrations/integrity ok/projects=24 jobs=23 publishPlans=4；media `417 files/105,961,223B`；uploads 0；磁盘可用约 32.6–33GB）；offsite 输出 `ok:true`，备份 `devflow-backup-20261221-192553`，归档 `devflow-backup-20261221-192553.tar.gz.enc` **`100,119,712B` sha256 `6cc750e7…`**，远端 commit `753211668c9bfa546ea6d01e2ec81dbce8265f7d`、kept=7（`142608/145212/172523/175409/183505/191702/192553`）、restore drill ok（integrity ok/migrations=5/projects=24/jobs=23/publishPlans=4/users=1/mediaFiles=417/uploads=0）。
  - 两次均未再出现此前 `20261222-002121-1ae6c4` 的 180s 超时失败；修复有效。
- **D1 在线冒烟**：project `prj_f9c67d0919` / job `job_eef3912fca` **done 302.5s**（配音 8.2s、插图 4.6s、数字人 161.9s、分镜动画 82.7s、合成 45.0s）；illustrations=`ppt-steps`/`ppt-compare-cards`/`hand-drawn`；video 23.68s / `1,596,089B`；`defaultsEffective={lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}`、`defaultsMatchDesign=true`、migrations=5、`lipSyncReady`/`animationReady`/`motionEngineReady`/`storyboardReady=true`、`publicHealthStatus=200`、`publicBootstrapAuthStatus=200`、`failures=[]`。
- **合并后门禁（真实输出）**：
  - `node scripts/check.mjs` → **✓ 92 modules parse**。
  - `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` → **271 tests / 270 pass / 1 skipped（POSIX-only）/ 0 fail**（111.9s；日志 `data/final2-full.log`）。
  - E2E 3/3 全绿：storyboard 32.4s / driver 19.3s / render 109.5s（`data/final2-e2e-*.log`）。
  - **最终 main 浏览器冒烟重跑**：`ui-smoke` **25/25 passed**（exit 0；隔离应用源码副本 + 隔离数据 DB/media 副本 + 本地 8795 服务 + headless Edge CDP 9345；渲染 job `job_8a29f7178e` done，成片 1080×1920/55.7s readyState=4，图文版 8 页，设置/项目页增强断言与无前端异常全部通过）；归档 `docs/reports/evidence/2026-12-21-t50b/browser-smoke-final.txt`，截图 `data/tmp/browser-t50b/shots/`（13 张，不提交）；QA 断言未改动。T-50b 阶段记录仍保留于 `browser-smoke.txt`。
  - 合并内容核对：underline `glyph_bottom = y + int(bbox[3])` / `line_height = 3` 在；Wav2Lip `masked-first BGR + fmin=55 + match_source_chroma` 在且无 RGB 翻转；offsite `snapshotGitSteps`/`OFFSITE_PUSH_TIMEOUT_MS` 在；`deploy.sh` 失败打印 `offsite backup FAILED: ${backup_json}` 在；T-52/T-53/T-54/T-55 均在 `docs/06-task-list.md`。

## 2. 线上复验（原始关键输出）

- 容器 healthy；`GET /api/health` → 200，`ok:true`，`db.migrations=5`，`ffmpeg 5.1.9`，`lipSync.provider=wav2lip-onnx / ready=true / degraded=false`，3 个必需权重 sha256 校验 ok（wav2lip 145,175,572B `5a19fe74…`；recognition 96,095,343B `6ef0de93…`；scrfd 3,290,207B `bc24bb34…`），`animation.ready=true`、`motionEngine.ready=true`、`storyboard.ready=true`（`ppt-steps`/`ppt-compare-cards`）。
- deps：`PIL 9.4.0 / numpy 1.26.4 / pypinyin 0.55.0 / onnxruntime 1.19.2 / cv2 4.10.0 / librosa 0.10.2.post1`；6 个权重 `sha256sum -c` 全 OK。
- 登录后 `GET /api/bootstrap` → 200，增强设置字段/有效值/来源与健康状态齐全；全局默认有效值 `{lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}`；**全局 `outroSeconds=3.2`**（30s 实测脚本断言通过）。
- 既有项目只读核对（30s 实测前后快照一致，未由本轮测试修改）：
  - `prj_119a022d28`：done / updatedAt `2026-12-21T18:18:51.261Z` 为本轮 30s 抽检时快照（该时间为 PM v4 `job_418d78bd91` 于旧 `00a03e3` 的成片，口型静止已判作废，**不能**作为最终 `03cfb85` 人工验收证据）；后续 PM 在 `03cfb85` 上重渲 v5 `job_3062e54452`（688.7s/59.8s/4,757,657B）并记录于产品验收报告 `2026-12-22-t50-product-acceptance.md`。
  - `prj_0212f0d7b9`：done / `2026-12-18T10:45:11.281Z` 未动；
  - `prj_fa92775e1f`：done / `2026-12-21T15:18:48.345Z` 未动。

## 3. 最终版 30s 照片口型实测与 AC1 人工抽帧

- **job**：`20261222-033752-f635f4` **success**（skip_route，独立小样，不动 PM 项目）；project `prj_63b659eec3` / job `job_a55cebd2e9` **done**；`wallMs=344,822ms`（**344.8s**；≤720s AC15 通过）。
- **耗时分解**：`配音 9.0s · 插图 3.7s · 人物动画 0.0s · 口型同步 195.2s · 分镜动画 84.6s · 合成 52.1s · 总耗时 344.6s`（30s 片口型阶段 195.2s ≤10min；分镜动画 84.6s ≤90s）。
- **渲染方式**：`Edge TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`；真实口型（非静态回退）；3 镜：分镜动效已生成（3 镜，缓存命中 0 镜，风格 auto）；illustrations=`ppt-steps`（0.9–13.1s）/`ppt-compare-cards`（14.5–24.9s）/`hand-drawn`（26.2–30.1s）；无口型/动效失败回退 warn；`failures=[]`。
- **成片**：`33.4s / 3,577,355B / 1080×1920 H264 25fps + AAC`，HTTP 200 字节一致；**33.4s 含 3.2s 片尾 outro**（正片部分约 30.2s；实际 TTS 时长以项目为准）。
- **AC1 最终版人工抽帧**（只读抽取自 `prj_63b659eec3/video.mp4`，不改项目数据；collector job `20261222-041043-c4170c`；目录 `docs/reports/evidence/2026-12-21-t50b/final-ac1-frames/`，`summary.json` 含项目/镜时段/帧清单）：
  - ≥6 帧覆盖不同语音时间点（避开前 0.5–0.8s 淡入）：`speech-0.8s.jpg`、`speech-1.6s.jpg`、`speech-2.4s.jpg`、`speech-3.2s.jpg`、`speech-4.5s.jpg`、`speech-6.0s.jpg`；
  - PiP 相隔 0.5s 两帧：`pip-3.0s.jpg` / `pip-3.5s.jpg`（全帧）及 `pip-crop-3.0s.jpg` / `pip-crop-3.5s.jpg`（右上 PiP 区域裁切）；
  - 稳定 steps 卡片帧：`steps-stable-8.0s.jpg`（选 8.0s，steps 镜 0.9–13.1s 中段，避开 1.1s 淡入）；
  - 汇总拼图 `contact-sheet.jpg`。
  - 复评口径：人工抽帧已产出；**本实现报告不写“已由 PM 确认最终版”**，最终人工确认以产品经理按最终版新抽帧结论为准（PM v4 于 `00a03e3` 已作废；PM 产品验收报告另见 `2026-12-22-t50-product-acceptance.md`）。
- 口型颜色/运动：最终 `wav2lip_core.py` 保留 masked-first BGR 输入与模型亮度/口型运动并迁移源脸对齐裁剪 Cr/Cb 色度；2s A/B 色度 MAE 4.65→0.85，ROI 等价性见 §4；30s 抽帧嘴部肤色自然、无紫/黄绿/红噪点。
- 既有 `online-30s-photo/` 4 帧（steps 1.1s、compare 21.26s、hand 28.34s、outro 31.9s）与 `summary.json` 保留作为渲染/时间线证据。

## 4. Runner ROI / 等价抽检（最终版）

- job `20261222-033541-39a8c0` **success**（`scripts/ops/t50b-roi.sh`，真实 8s 与 2.88s 音频；对比实验基线 `base_8s_wav2lip.mp4` / 实验 2.88s 输出）；结果归档 `docs/reports/evidence/2026-12-21-t50b/online-30s-photo/roi-equivalence.json`：

| 输入 | 指标 | 实验基线 | 自研 runner（最终） | 结论 |
| --- | --- | ---: | ---: | --- |
| 8s | activeFrames / activeFraction | 143 / 0.7296 | **148 / 0.7551** | 活跃度相当（略高），非静态 |
| 8s | meanRoiDiff | 1.4223 | **2.5501** | 运动量充足 |
| 8s | bestCorr / lag | 0.4035 / -3 帧 (-120ms) | **0.4353 / -3 帧 (-120ms)** | 相关性更高、滞后一致 |
| 2.88s | activeFrames / activeFraction | 57 / 0.8261 | **58 / 0.8406** | 活跃度相当（略高） |
| 2.88s | meanRoiDiff | 1.7625 | **2.9297** | 运动量充足 |
| 2.88s | bestCorr / lag | 0.3637 / -4 帧 (-160ms) | **0.4150 / -4 帧 (-160ms)** | 相关性更高、滞后一致 |

- 对照：被废弃的 face-first 版本（`0ed7e16`/`00a03e3` 行为）此前 ROI job `20261222-025206-095e1d` 实测 activeFraction `8s=0.0 / 2.88s=0.0145`（基线 0.7296/0.8261），证实 `03cfb85` 修复口型静止回归是必要的；最终版活跃度与音频相关性/滞后均与基线等价（略优）。

## 5. 颜色/口型运动修复记录

- 2s 真实 A/B（同一正脸+2s 中文，1.2s 帧）：`docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/`（`before_frame_2s.jpg`、`after_frame_2s.jpg`、`source_face.jpg`、`ab-before-after-2s.jpg`、`chroma-ab-contact-sheet.jpg`、`color-metrics.json`）；嘴部 chroma MAE 4.65→**0.85**、下巴 2.30→**0.95**、嘴+下巴 3.17→**0.94**，修后皮肤保持暖肤 RGB 顺序、高饱和噪点 0；28–32 帧口型区域平均帧差 3.46（非静态）。详见 `docs/reports/test/2026-12-21-wav2lip-color-hotfix.md`（diffstat 已按 core +19/-9、测试 +28/-27 更正）。

## 6. AC1–AC15 对照

| AC | 要求摘要 | 状态 | 真实证据 |
| --- | --- | --- | --- |
| AC1 | 上传照片渲染 done；≥6 帧嘴型随语音开合、无明显错位/静止；PiP/全屏动态；30s 口型≤10min | ✅ 实现/自动验证通过；最终人工确认待 PM 按最终版新抽帧确认 | 最终版 30s 照片口型 job `job_a55cebd2e9` done 344.6s/口型 195.2s；ROI active/corr 见 §4；人工抽帧 6 语音帧+PiP 2 帧+稳定 steps 帧见 `final-ac1-frames/`；2s A/B 见 §5；PM v4 案例（`job_418d78bd91`，`00a03e3`）已作废、不可作为最终版证据（产品验收报告 v5 `job_3062e54452` 另列） |
| AC2 | 无脸/侧脸、缺模型、口型超时、关闭口型 4 类回退，job done + warn + 可播放 | ✅ 测试通过 | `docs/reports/test/2026-12-21-lipsync-m2-t46.md` 与 `tests/unit`/`tests/integration` 回退用例；全量 271/270/1/0；T-50a 无脸回退 done 53.0s |
| AC3 | 同照片+音轨+参数二次渲染口型缓存命中，调用 1 次/日志命中；变更失效 | ✅ 测试通过 | T-46/M2 缓存实现与测试（`docs/reports/test/2026-12-21-lipsync-m2-t46.md`）；T-50b 报告；本轮未改缓存逻辑 |
| AC4 | `/api/health` + `/api/bootstrap` animation.ready；内置形象 ≥3 时点变化；重建镜像 import | ✅ 线上通过 | final D1 `/api/health`/`bootstrap` 200 `animation.ready=true`；30s 内置 2D 抽帧 `docs/reports/evidence/2026-12-21-t50b/30s-builtin-avatar-*.jpg`；deps import 通过 |
| AC5 | 30/60s 样例 ≥3 镜手绘每镜 ≥2 元素动效、≥3 类效果、非整图位移 | ✅ 通过 | 最终 30s 照片 3/3 镜动效（`分镜动效已生成（3 镜…）`）+ 抽帧；60s 6/6 镜（T-50a 报告，旧核心 `6c354e9`）；本地 16:9/1:1 实帧；`storyboard-motion` E2E/单测通过 |
| AC6 | 动效时序与台词偏差 ≤1.0s、保持 ≥1.2s | ✅ 测试/抽帧通过 | `tests/unit/storyboard-*`、E2E storyboard（32.4s pass）、T-50a 60s 抽帧与 T-50b 证据 |
| AC7 | 安全区不遮挡（标题/PiP/字幕/PPT 文本不溢出） | ✅ 测试/抽帧通过 | T-35 既有回归全绿；最终 30s 抽帧 steps/compare/hand/outro + final-ac1-frames；T-50b 实帧 |
| AC8 | 同项目/素材/seed 两次渲染可复现；动效缓存命中 | ✅ 测试通过 | T-48/T-51 单测与 E2E；T-50a/T-50b 缓存用例与产品报告 v5 9/9 缓存命中记录 |
| AC9 | 自定义图替换一镜有推拉+过渡基础动效；关闭变静态 | ✅ 实现/测试通过 | T-50b `motion-engine`/storyboard 测试与 16:9/1:1 实帧（`docs/reports/evidence/2026-12-21-t50b/local-aspect-summary.json`，仅本地） |
| AC10 | 全局/项目级四项增强开关、优先级、刷新保持、状态/耗时展示、旧字段兼容 | ✅（F6 见 AC13） | 单测 `enhancement-ui`/`project-panes`；最终 main 浏览器冒烟 **25/25**（`browser-smoke-final.txt`）；最终 30s `effective`/`sources` 输出 |
| AC11 | 模型缺失时 health 200 降级、不联网下载阻塞、sha 失败回退 | ✅ 测试/文档通过 | T-45/M1 报告；`wav2lip-runner.test.mjs` 缺模型/依赖测试；最终 health 校验；T-50a 无脸回退 |
| AC12 | PPT 步骤/对比两版式、≥2 元素动效、文本不溢出/安全区；关闭回退手绘/静态 | ✅ 线上通过 | 最终 30s `illustrations` 含 `ppt-steps`/`ppt-compare-cards`/`hand-drawn`；抽帧 `t50b-30s-photo-steps/compare`；T-50b 报告与测试；T-50a 60s 两模板 |
| AC13 | F6 分镜动效预览播放器（P1 可延后） | ⏸ **P1 延后/已知差距** | 未实现；产品经理与 PRD 已列已知差距，不阻塞本轮 Go；时间轴/预览字段已预留（T-49 标 P1 延后） |
| AC14 | 清理磁盘≥10GB、权重/依赖不入 git、许可/架构/API/测试文档更新；check+unit+integration+E2E+浏览器冒烟通过 | ✅ 完成（最终 main 浏览器冒烟 25/25 已重跑） | 磁盘可用约 32.6–33GB；`.gitignore` 排除 data/models；`THIRD_PARTY_NOTICES.md §5` + `docs/13-stream-submission/04-third-party-licenses.md` + `deploy/docker/requirements-lipsync.lock.txt`（**审计锁，Dockerfile 当前按直接依赖安装**）；check 92 / 全量 271/270/1/0 / E2E 3/3；浏览器冒烟 25/25（最终复跑）；文档 02/03/04/06/07/10/13 更新；历史阶段报告已标“阶段记录” |
| AC15 | 30s≤12min、60s≤25min；30s 分镜≤90s、60s≤180s | ✅ 30s 通过；**60s 最终核心未复测（待 PM 裁定/已知差距）** | 最终 30s 照片口型 **344.6s**（≤12min）/分镜 84.6s（≤90s）；最终 30s 2D D1 302.5s；60s 彩排 690.0s/分镜 156.4s 数据来自**旧核心 `6c354e9`**（T-50a 报告）；最终核心 `03cfb85` 仅 mel fmin/色度后处理变化，性能影响预计小，但实现方未复跑 60s（PM 产品验收报告 v5 1 分钟案例 `job_3062e54452` 在 `03cfb85` 上 688.7s/59.8s 为产品侧证据）；是否补最终核心 60s 由 PM 裁定或列已知差距 |

## 7. 交叉验证发现关闭情况 / 已知差距

- **已关闭**：underline 穿字（eac1811/63cd238）；Wav2Lip 嘴部紫/黄绿偏色 + face-first 口型静止回归（`03cfb85`/`80d0e44`：masked-first BGR + fmin=55 + 源脸色度迁移；2s 色度 4.65→0.85，ROI 0.7551/0.8406 与基线等价；旧 face-first `00a03e3` 已废弃）；offsite 180s 超时（8d57a0f/96a8cec，两次 main 部署首次在线通过，最终 job 归档 100,119,712B/kept=7/restore ok）；outro 双品牌（PM 换清洁头像 `av_up_ce4651a5`，v5 消除）；outroSeconds 已恢复并复核 3.2；T-53/T-54/T-55 已登记；废弃热修分支 `hotfix/wav2lip-color-e434b82` 已删除（保留历史提交记录，防误部署回口型静止）。
- **已知差距/未关闭项**：
  1. **AC13/F6 分镜动效预览 P1 延后**（T-49 标 P1 延后，未实现）；
  2. **Wav2Lip 许可红线**：权重/上游仅个人/研究/学术用途，不得进入商业发布包；商用前需 Sync Labs 授权/商用 API 或 GPU 商用模型替换（`THIRD_PARTY_NOTICES.md` / `docs/10` / ADR 0007）；本轮仅内测/演示定位；
  3. **Wav2Lip 96×96 清晰度上限**：全屏放大偏柔；T-52 后续做工作室卡片/PiP 自动构图（PM v5 已用手工合成头像验证方案）；
  4. **T-53**：PPT 对比卡片 2–3 条要点时下半部空白偏多，后续模板优化；
  5. **T-54**：成片 `videoUrl` 可能被 Cloudflare 缓存旧版，建议带 `?v=<jobId/updatedAt>` 或改文件名（PM 案例已用 `?v=` 规避；本轮不改实现）；
  6. **T-55**：Wav2Lip 输入/mel/chroma 深度质量改进探索转后续（本轮只保留并验收 `03cfb85` 的口型运动/偏色修复，不继续实验）；
  7. **60s 最终核心未复测**：690.0s/分镜 156.4s 为旧核心 `6c354e9`；`03cfb85` 仅改 mel fmin=55 与后处理色度迁移，预计性能差异小；PM 产品报告的 v5 1 分钟案例 688.7s 在 `03cfb85` 上可作为产品侧 60s 近似证据；实现方未另行跑 60s 彩排，待 PM 裁定是否补跑或列已知差距；
  8. **集成/E2E 夹具依赖**：`tests/integration`/`tests/e2e` 部分用例依赖本地 `data/voicestage.db` 与种子素材（`prepareData()` 复制）；仓库不提交 `data/`；CI 仅跑 `scripts/check.mjs` + 单元测试；本地跑集成/E2E 需预置种子 DB/素材（已文档化）；
  9. **依赖锁口径**：`deploy/docker/requirements-lipsync.lock.txt` 为线上实际解析的审计锁；Dockerfile 当前按直接依赖安装（未改为全量 `-r lockfile`）；若后续改为锁文件安装需另行构建/验证，不在本轮范围；
  10. **16:9/1:1 实帧**：为本地真实引擎/PPT 渲染证据，未在线上容器重跑 16:9/1:1 视频；
  11. **30s 成片时长**：33.4s 含 3.2s outro（正片约 30.2s / TTS 实际时长），不是精确 30.0s；
  12. **浏览器冒烟**：最终 main 已在隔离环境重跑 **25/25**（`browser-smoke-final.txt`，截图 `data/tmp/browser-t50b/shots/`），T-50b 阶段 25/25 记录保留；QA 断言未改；
  13. **最终 Go/No-Go**：独立技术复评为“有条件 Go（无 P0 代码缺陷）”，本报告补齐复评证据；最终签署以独立评审/产品经理为准，本实现报告不自行宣称最终 Go。

## 8. 签署

| 角色 | 结论 | 日期 |
| --- | --- | --- |
| 实现/测试（本轮补证） | 合并门禁全绿（check 92 / 全量 271/270/1/0 / E2E 3/3 / 最终 main 浏览器冒烟 25/25）、main 应用代码 `80d0e44` 部署成功、线上复验 + 30s 照片口型 + ROI 抽检通过，AC1 最终版人工抽帧已归档待 PM 确认；复评证据/文档已补齐；**不自行宣称最终 Go** | 2026-12-22 |
| 非实现者技术评审 | 有条件 Go（无 P0 代码缺陷；要求补齐 AC1 抽帧、报告口径、文档同步、浏览器冒烟、废弃分支清理——见本报告对应章节） | 2026-12-22 |
| 产品经理 AC 实跑 / 产品验收 | 见独立产品验收报告 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`（PM v5 案例于 `03cfb85` 重渲；v4 已作废） | 2026-12-22 |

## 9. 证据索引

- AC1 最终版人工抽帧：`docs/reports/evidence/2026-12-21-t50b/final-ac1-frames/`（6 语音帧、PiP 全帧+裁切 2 对、稳定 steps 帧、`contact-sheet.jpg`、`summary.json`、`collect.sh` 只读收集器）
- 30s 照片口型：`docs/reports/evidence/2026-12-21-t50b/online-30s-photo/`（`summary.json`、4 张抽帧、`roi-equivalence.json`）
- 最终部署/汇总：`docs/reports/evidence/2026-12-21-t50b/final-verification-summary.json`（两轮部署+offsite 原始结果/30s/ROI/门禁/`finalAc1Frames`/`finalBrowserSmoke`/knownGaps）
- 浏览器冒烟：`docs/reports/evidence/2026-12-21-t50b/browser-smoke-final.txt`（最终 main 25/25；截图 `data/tmp/browser-t50b/shots/`）
- 颜色热修：`docs/reports/test/2026-12-21-wav2lip-color-hotfix.md`、`docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/`
- offsite 修复：`docs/reports/test/2026-12-22-offsite-backup-fix.md`（含 §5 两次最终在线原始结果）
- underline 热修：`docs/reports/test/2026-12-21-underline-hotfix.md`
- 历史阶段报告（均标注“阶段记录”）：`docs/reports/test/2026-12-21-t50b-implementation.md`、`docs/reports/test/2026-12-21-t50a-online-rehearsal.md`、`docs/reports/acceptance/2026-12-21-t50-pending-acceptance.md`
- 产品验收：`docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`
