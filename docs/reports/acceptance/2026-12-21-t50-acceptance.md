# T-50 最终验收报告（2026-12-22，T-50b 部署/线上抽检 + 复评补证 + PM v5 最终验收）

> **口径**：本报告由实现/测试方整理，记录最终版本、真实命令输出/线上 job 与证据；独立技术评审结论与签署见 §8。产品经理最终产品验收结论见 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`（Go with known gaps）。PM 已正式接受 `03cfb85` 纳入本轮 T-50b（必要回归修复：face-first 颜色热修 `00a03e3` 导致口型静止），并用当前已部署版重渲 v5 最终案例通过 QA；过程应先发变更说明再部署，作为流程偏差记录，不改变技术结论。

## 1. 版本、部署、offsite 与合并门禁

- **最终版本**：应用代码部署提交 **`80d0e44`**（含 `63cd238` underline 集成/T-50b/`50b390f`/T-52、offsite 修复 `8d57a0f`/`96a8cec`、颜色+口型运动修复 `03cfb85`、T-53/T-54、最终证据测试；验收时 main `39d2c7e`；此后 `c4b0b6e`、`17fc6d6`（PM 产品验收报告）及本次复评补证提交仅文档/证据/收集器，不改应用代码）。
- **最终部署**：job **`20261222-032518-5212ef`**，ref=`main`，script=`scripts/ops/deploy-d1.sh`，**state=success**（2026-12-22 03:25:20–03:34:19，约 539s）；公网 `https://devflow-ai.codit.top/` 200/6927B，tunnel active+ready，ingress 指向 8121；未改根域/tunnel/其他容器。
- **offsite 备份修复在线结果（拆分为两次部署）**：
  - **首次在线验证** job `20261222-023427-7937b8`（commit `0ed7e16`，旧核心版本）：monitor `18:35:04Z` → perf probe `18:37:14Z`（offsite 步骤约 130s）。预部署备份 `devflow-backup-20261221-183439`：DB `552,960B` / 5 migrations / integrity ok / projects=22 jobs=21 publishPlans=4；media `381 files / 99,609,588B`；uploads 0。offsite `ok:true`：归档 `devflow-backup-20261221-183505.tar.gz.enc` `93,994,432B` sha256 `bbf5d33c…`；远端 commit `3cbcc65f…`、kept=7（`131854/140518/142608/145212/172523/175409/183505`）、`state=exists`；restore drill ok（integrity ok/migrations=5/projects=22/jobs=21/publishPlans=4/users=1/media=381/uploads=0）。
  - **最终部署** job `20261222-032518-5212ef`（commit `80d0e44`）：monitor `19:25:52Z` → perf probe `19:28:50Z`（offsite 步骤约 178s，低于 clone 240s×2 / push 300s，总部署 539s < 900s）。预部署备份 `devflow-backup-20261221-192529`：DB `610,304B` sha `12e1a3ab…` / 5 migrations / integrity ok / projects=24 jobs=23 publishPlans=4；media `417 files / 105,961,223B`；uploads 0；磁盘可用约 32.6–33GB。offsite `ok:true`：备份 `devflow-backup-20261221-192553`；归档 `devflow-backup-20261221-192553.tar.gz.enc` **`100,119,712B` sha256 `6cc750e7…`**；远端 commit `753211668c9bfa546ea6d01e2ec81dbce8265f7d`、kept=7（`142608/145212/172523/175409/183505/191702/192553`）、`state=exists`；restore drill ok（integrity ok/migrations=5/projects=24/jobs=23/publishPlans=4/users=1/mediaFiles=417/uploads=0）。
  - 两次均未再出现 `20261222-002121-1ae6c4` 的 180s 超时；修复有效（详见 `docs/reports/test/2026-12-22-offsite-backup-fix.md` §5）。
- **D1 冒烟**：project `prj_f9c67d0919` / job `job_eef3912fca` **done 302.5s**（配音 8.2s、插图 4.6s、数字人 161.9s、分镜动画 82.7s、合成 45.0s；`ppt-steps`/`ppt-compare-cards`/`hand-drawn`；film 23.68s/1,596,089B；`defaultsEffective={lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}`、`defaultsMatchDesign=true`、migrations=5、`lipSyncReady`/`animationReady`/`motionEngineReady`/`storyboardReady=true`、`publicHealthStatus=200`、`publicBootstrapAuthStatus=200`、`failures=[]`）。
- **合并后门禁**：
  - `node scripts/check.mjs` → **92 modules parse**；
  - 全量 unit+integration → **271 tests / 270 pass / 1 skipped（POSIX-only）/ 0 fail**（111.9s；补证后复跑 111.5s）；
  - E2E 3/3 全绿：storyboard 32.4s / driver 19.3s / render 109.5s；
  - **最终 main 浏览器冒烟重跑**：`ui-smoke` **25/25 passed**（exit 0；隔离应用源码副本 + 隔离数据 DB/media 副本 + 本地 8795 + headless Edge CDP 9345；渲染 job `job_8a29f7178e` done、成片 1080×1920/55.7s readyState=4、图文版 8 页、设置/项目页增强断言与无前端异常全通过；QA 断言未改）；归档 `docs/reports/evidence/2026-12-21-t50b/browser-smoke-final.txt`，截图 `data/tmp/browser-t50b/shots/`（13 张，不提交）。T-50b 阶段记录保留于 `browser-smoke.txt`。
- **合并内容核对**：underline `glyph_bottom = y + int(bbox[3])` / `line_height = 3` 在；Wav2Lip `masked-first BGR + fmin=55 + match_source_chroma` 在且无 RGB 翻转；offsite `snapshotGitSteps`/`OFFSITE_PUSH_TIMEOUT_MS` 在；`deploy.sh` 失败打印 `offsite backup FAILED: ${backup_json}` 在；T-52/T-53/T-54/T-55 均在 `docs/06-task-list.md`。

## 2. 线上复验与最终 v5 案例

- **健康/依赖**：容器 healthy；`GET /api/health` 200，`ok:true`，`db.migrations=5`，ffmpeg 5.1.9，`lipSync.provider=wav2lip-onnx / ready=true / degraded=false`，3 权重 sha256 校验 OK（wav2lip 145,175,572B `5a19fe74…`；recognition 96,095,343B `6ef0de93…`；scrfd 3,290,207B `bc24bb34…`）；`animation.ready=true`、`motionEngine.ready=true`、`storyboard.ready=true`；deps `PIL 9.4.0 / numpy 1.26.4 / pypinyin 0.55.0 / onnxruntime 1.19.2 / cv2 4.10.0 / librosa 0.10.2.post1`；6 权重 `sha256sum -c` 全 OK。
- **设置**：登录后 `GET /api/bootstrap` 200，增强设置/有效值/来源/健康字段齐全；全局默认有效值 `{lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}`；**全局 `outroSeconds=3.2`**（30s 实测脚本断言通过）。
- **PM v5 最终案例（最终核心 `03cfb85`/`80d0e44` 真实重渲）**：项目 `prj_119a022d28` / 最终 job **`job_3062e54452`** **done 688.7s**（配音 24.8s · 插图 15.7s · 口型 348.5s · 分镜动画 180.2s · 合成 119.4s）；成片 **59.8s / 1080×1920 H264 25fps + AAC / 4,757,657B**；`renderedWith=Edge TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`；缓存破坏链接 `?v=3062e54452`。只读 DB/video 复核：status=done、updatedAt `2026-12-21T20:04:18.240Z` UTC、duration 59.8、size 4,757,657B、9 镜（7 内置手绘 + `ppt-steps` 16–27.7s + `ppt-compare-cards` 29–38.8s）。**v5 产品 QA 通过**：口型运动恢复（PM 独立测 studio 切镜 mouth 区域连续帧差 **2.65–9.90**，对比 v4 仅 **0.08–0.54**），肤色/嘴色自然无紫/红/黄绿；工作室切镜/PiP 动态、underline 不穿字、PPT steps/compare 与 7 镜手绘元素动效、标题单行、字幕安全区、outro 无重复品牌、9 镜时间轴对齐、outroSeconds 恢复 3.2（PM 产品验收报告 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`）。
- **v4 案例作废说明**：`prj_119a022d28` 的旧 `job_418d78bd91`（490.9s）渲染于废弃 face-first `00a03e3`，口型静止（ROI activeFraction 0），**不可**作为最终 `03cfb85` 人工验收证据；已由 v5 取代。
- **既有项目未动**：`prj_0212f0d7b9` done / `2026-12-18T10:45:11.281Z`；`prj_fa92775e1f` done / `2026-12-21T15:18:48.345Z`；`prj_119a022d28` 在 30s 实测前后快照一致（当时 v4 done `2026-12-21T18:18:51.261Z`），之后由 PM 自行重渲为 v5（我方抽帧只读、未修改项目）。

## 3. 最终版 30s 照片口型实测与 AC1 抽帧证据

- **30s 最终核心实测**：job `20261222-033752-f635f4` success；project `prj_63b659eec3` / job **`job_a55cebd2e9`** **done**；`wallMs=344,822ms`（**344.8s**；内部耗时分解总耗时 **344.6s**，≤720s AC15 通过）。耗时分解：`配音 9.0s · 插图 3.7s · 人物动画 0.0s · 口型同步 195.2s · 分镜动画 84.6s · 合成 52.1s`。成片 `33.4s / 3,577,355B / 1080×1920 H264+AAC`，HTTP 200 字节一致；3 镜=`ppt-steps`/`ppt-compare-cards`/`hand-drawn`，分镜动效 3/3 镜，无失败回退；`outroSeconds=3.2`；33.4s 含 3.2s 片尾 outro（正片约 30.2s）。
- **AC1 最终版人工抽帧（主证据：PM v5 最终案例 `prj_119a022d28` / `job_3062e54452`，最终 `80d0e44` 生成）**：只读抽取自现有 `video.mp4`（collector job `20261222-043715-33b4c0`；**不改项目数据/不排队渲染/不重启**）；目录 **`docs/reports/evidence/2026-12-21-t50b/final-ac1-frames/v5/`**（`summary.json` 含项目/job/镜时段/帧清单，`collect-v5.sh` 只读收集器，`contact-sheet.jpg`）：
  - 9 帧覆盖不同语音时间点/镜头（避开前 0.5–0.8s 淡入与 6s 转场、58s 片尾）：`speech-2s.jpg`（手绘齿轮）、`speech-10s.jpg`（手绘时钟）、`speech-14s.jpg`（分岔路）、`speech-18s.jpg`（PPT steps 入场）、`speech-34s.jpg`（PPT 对比双卡）、`speech-42s.jpg`（放大镜）、`speech-46s.jpg`（靶心）、`speech-50s.jpg`（工作室全屏切镜）、`speech-54s.jpg`（增长曲线）；
  - PiP 相隔 0.5s 两帧：`pip-3.0s.jpg` / `pip-3.5s.jpg` 全帧 + `pip-crop-3.0s.jpg` / `pip-crop-3.5s.jpg` 右上 PiP 裁切；
  - 稳定 PPT steps 卡片帧：`steps-stable-26s.jpg`（4 步全部可见；steps 镜 16–27.7s 中段，非淡入阶段）；
  - 另保留最终核心 **30s 成片补充抽帧**：`final-ac1-frames/30s/`（`speech-0.8/1.6/2.4/3.2/4.5/6.0s.jpg`、`steps-stable-8.0s.jpg`、PiP 3.0/3.5 全帧+裁切、`contact-sheet.jpg`、`summary.json`）；两套目录说明见 `final-ac1-frames/README.md`。
- **AC1 人工/自动结论**：PM v5 QA（mouth 帧差 2.65–9.90；肤色/嘴色自然；切镜/PiP/underline/PPT/手绘/安全区/outro 通过）+ 上述 v5 最终抽帧 + 30s 最终核心实测；实现报告仅登记证据与 PM 产品验收报告引用，不替代产品签认。

## 4. Runner ROI / 等价抽检（最终版）

- job `20261222-033541-39a8c0` success（`scripts/ops/t50b-roi.sh`，真实 8s 与 2.88s 音频；对比实验基线；结果 `docs/reports/evidence/2026-12-21-t50b/online-30s-photo/roi-equivalence.json`）：

| 输入 | 指标 | 实验基线 | 自研 runner（最终） | 结论 |
| --- | --- | ---: | ---: | --- |
| 8s | activeFrames / activeFraction | 143 / 0.7296 | **148 / 0.7551** | 活跃度相当（略高），非静态 |
| 8s | meanRoiDiff | 1.4223 | **2.5501** | 运动量充足 |
| 8s | bestCorr / lag | 0.4035 / -3 帧 (-120ms) | **0.4353 / -3 帧 (-120ms)** | 相关性更高、滞后一致 |
| 2.88s | activeFrames / activeFraction | 57 / 0.8261 | **58 / 0.8406** | 活跃度相当（略高） |
| 2.88s | meanRoiDiff | 1.7625 | **2.9297** | 运动量充足 |
| 2.88s | bestCorr / lag | 0.3637 / -4 帧 (-160ms) | **0.4150 / -4 帧 (-160ms)** | 相关性更高、滞后一致 |

- 回归对照：被废弃 face-first `0ed7e16`/`00a03e3` 的 ROI job `20261222-025206-095e1d`：activeFraction `8s=0.0 / 2.88s=0.0145`（基线 0.7296/0.8261）→ 证实 `03cfb85` 为必要回归修复；最终版运动/相关性/滞后与基线等价（略优）。

## 5. 颜色/口型运动修复（03cfb85）与决策

- 根因与修复：真实 A/B 证明原始 masked-first BGR 契约（上游 `fmin=55`）才能保留口型运动；上游权重在张嘴帧本身有 chroma 偏色；最终 `03cfb85`：恢复 masked-first BGR 6 通道输入、`MEL_CONFIG.fmin=55`、新增 `match_source_chroma()` 保留预测 Y（运动/细节）并迁移源脸对齐裁剪 Cr/Cb。
- 2s A/B（`docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/`）：嘴部 chroma MAE **4.65→0.85**、下巴 2.30→0.95、嘴+下巴 3.17→0.94；修后暖肤 RGB 顺序、高饱和噪点 0；28–32 帧口型区域平均帧差 3.46（非静止）；见 `docs/reports/test/2026-12-21-wav2lip-color-hotfix.md`（diffstat：core +19/-9、测试 +28/-27）。
- **PM 裁定**：接受 `03cfb85` 纳入本轮 T-50b（必要回归修复，避免口型静止）；部署前应先发变更说明，记录为流程偏差；v5 用 `03cfb85` 重渲通过 QA。

## 6. AC1–AC15 对照（最终口径）

| AC | 要求摘要 | 状态 | 真实证据 |
| --- | --- | --- | --- |
| AC1 | 上传照片渲染 done；≥6 帧嘴型随语音开合、无明显错位/静止；PiP/全屏动态；30s 口型≤10min | ✅ 通过（自动 ROI/真实推理 + PM v5 QA + v5 抽帧） | v5 最终案例 `job_3062e54452` 59.8s/9 镜/口型 348.5s；PM 独立 QA mouth 帧差 2.65–9.90（v4 0.08–0.54）、颜色自然/切镜/PiP/安全区通过（`2026-12-22-t50-product-acceptance.md`）；v5 抽帧 `final-ac1-frames/v5/`（9 语音帧+PiP 对+稳定 steps）；30s 最终核心 `job_a55cebd2e9` done 344.8s/口型 195.2s + `final-ac1-frames/30s/`；ROI 见 §4；v4 `job_418d78bd91` 已作废 |
| AC2 | 无脸/侧脸、缺模型、口型超时、关闭口型 4 类回退，job done + warn + 可播放 | ✅ 测试通过 | `docs/reports/test/2026-12-21-lipsync-m2-t46.md` 与 `tests/unit`/`tests/integration` 回退用例；全量 271/270/1/0；T-50a 无脸回退 done 53.0s |
| AC3 | 同照片+音轨+参数二次渲染口型缓存命中，调用 1 次/日志命中；变更失效 | ✅ 测试通过 | T-46/M2 缓存实现与测试；T-50b 报告；本轮未改缓存逻辑 |
| AC4 | `/api/health` + `/api/bootstrap` animation.ready；内置形象 ≥3 时点变化；重建镜像 import | ✅ 线上通过 | final D1 `/api/health`/`bootstrap` 200 + `animation.ready=true`；30s 内置 2D 抽帧 `docs/reports/evidence/2026-12-21-t50b/30s-builtin-avatar-*.jpg`；deps import 通过 |
| AC5 | 30/60s 样例 ≥3 镜手绘每镜 ≥2 元素动效、≥3 类效果、非整图位移 | ✅ 通过 | v5 9/9 镜元素级动效（7 手绘 + PPT steps/compare，PM QA）；30s 最终核心 3/3 镜；60s 旧彩排 6/6；本地 16:9/1:1 实帧；E2E/单测通过 |
| AC6 | 动效时序与台词偏差 ≤1.0s、保持 ≥1.2s | ✅ 测试/抽帧通过 | 单测 `storyboard-*`、E2E storyboard（32.4s pass）、v5 9 镜时间轴对齐（PM QA）、T-50a 60s 抽帧 |
| AC7 | 安全区不遮挡（标题/PiP/字幕/PPT 文本不溢出） | ✅ 测试/抽帧通过 | T-35 回归全绿；v5 标题单行/字幕安全区/PiP/PPT 文本通过（PM QA）；最终 30s/v5 抽帧 |
| AC8 | 同项目/素材/seed 两次渲染可复现；动效缓存命中 | ✅ 测试通过 | 单测/E2E 确定性；T-50a/T-50b 缓存用例；PM 产品报告记录 v3/v4 9/9 动效缓存命中；v5 首渲分镜 180.2s |
| AC9 | 自定义图替换一镜有推拉+过渡基础动效；关闭变静态 | ✅ 实现/测试通过 | T-50b `motion-engine`/storyboard 测试与 16:9/1:1 实帧（`docs/reports/evidence/2026-12-21-t50b/local-aspect-summary.json`，仅本地） |
| AC10 | 全局/项目级四项增强开关、优先级、刷新保持、状态/耗时展示、旧字段兼容 | ✅（F6 见 AC13） | 单测 `enhancement-ui`/`project-panes`；最终 main 浏览器冒烟 **25/25**（`browser-smoke-final.txt`）；v5/30s effective/sources 输出 |
| AC11 | 模型缺失时 health 200 降级、不联网下载阻塞、sha 失败回退 | ✅ 测试/文档通过 | T-45/M1 报告；`wav2lip-runner.test.mjs`；最终 health 校验；T-50a 无脸回退 |
| AC12 | PPT 步骤/对比两版式、≥2 元素动效、文本不溢出/安全区；关闭回退手绘/静态 | ✅ 线上通过 | v5 9 镜含 `ppt-steps`/`ppt-compare-cards` 且 PM QA 通过；30s 最终核心两版式抽帧；T-50b 报告/测试；T-50a 60s 两模板 |
| AC13 | F6 分镜动效预览播放器（P1 可延后） | ⏸ **P1 延后/已知差距** | 未实现；产品经理在最终签认中明确列为已知差距、不阻塞本轮 Go；时间轴/预览字段已预留（T-49 标 P1 延后） |
| AC14 | 清理磁盘≥10GB、权重/依赖不入 git、许可/架构/API/测试文档更新；check+unit+integration+E2E+浏览器冒烟通过 | ✅ 完成 | 磁盘可用约 32.6–33GB；`.gitignore` 排除 data/models；`THIRD_PARTY_NOTICES.md §5` + `docs/13-stream-submission/04-third-party-licenses.md` + `deploy/docker/requirements-lipsync.lock.txt`（**审计锁，Dockerfile 当前按直接依赖安装**）；check 92 / 全量 271/270/1/0（111.5–111.9s）/ E2E 3/3；浏览器冒烟最终 main **25/25**；文档 02/03/04/06/07/10/13 更新；历史阶段报告标注“阶段记录” |
| AC15 | 30s≤12min、60s≤25min；30s 分镜≤90s、60s≤180s | ✅ 最终核心通过（60s 分镜 180.2s 贴边界记后续） | 30s 最终核心 `job_a55cebd2e9` done **344.8s**（内部分解总 344.6s；分镜 84.6s≤90s）；**v5 最终核心 60s 级案例 `job_3062e54452` 688.7s（≤25min；配音 24.8/插图 15.7/口型 348.5/分镜 180.2/合成 119.4；59.8s/1080×1920/4,757,657B）**；旧核心 6c354e9 60s 彩排 690.0s 仅历史对照；PM 明确无需再跑 60s；分镜 180.2s 略超 180s 子预算 0.2s，记后续性能优化项 |

## 7. 交叉验证发现关闭情况 / 已知差距

- **已关闭**：underline 穿字（eac1811/63cd238）；Wav2Lip 紫/黄绿偏色与 face-first 口型静止回归（`03cfb85`/`80d0e44`：masked-first BGR + fmin=55 + 源脸色度迁移；ROI 0.7551/0.8406 vs 旧 0.0/0.0145；色度 4.65→0.85；PM 接受回归修复并重渲 v5 通过 QA；流程应先说明再部署记为偏差）；AC1 版本归属（v4 作废，v5 成片+PM QA+抽帧）；60s 旧核（v5 688.7s 最终核心）；offsite 180s 超时（两次 main 部署在线成功，最终归档 100,119,712B/kept7/restore ok）；outro 双品牌（v5 消除）；outroSeconds=3.2；T-53/T-54/T-55 登记；废弃 remote/local `hotfix/wav2lip-color-e434b82` 已删除（防误部署回口型静止；保留提交历史）；最终 main 浏览器冒烟 25/25 已重跑归档；文档/offsite/审计锁/种子 DB 说明已同步（见下）。
- **已知差距/未关闭项（不阻塞本轮内测/演示 Go）**：
  1. **F6 分镜动效预览预览器（AC13）**：P1 延后，PM 最终签认已知差距；
  2. **Wav2Lip 非商用红线**：仅个人/研究/非商用；本轮仅内测/演示，不得进对外商用发布包；正式商用需 Sync Labs 授权/商业 API 或 GPU 换 MuseTalk（MIT）/LatentSync（Apache）；
  3. **Wav2Lip 96×96 清晰度上限**：全屏放大偏柔；T-52 全屏呈现/自动工作室优化（PM v5 已用手工合成头像验证方案）；
  4. **T-53**：PPT compare 卡片要点少时下半部空白偏多（后续模板优化）；
  5. **T-54**：成片 `videoUrl` 被 Cloudflare 缓存旧版，建议 `?v=<jobId/updatedAt>` 或改文件名（v5 已用 `?v=3062e54452` 规避；本轮不改实现）；
  6. **T-55**：Wav2Lip 输入/mel/chroma 进一步质量探索（非本轮阻塞；注明 `03cfb85` 回归修复已纳入本轮，T-55 为后续继续探索）；
  7. **性能边界**：v5 分镜动画 180.2s 略超 60s 180s 子预算 0.2s（总耗时 688.7s≤25min）；后续性能优化项记录；
  8. **集成/E2E 夹具依赖**：部分 `tests/integration`/`tests/e2e` 依赖本地 `data/voicestage.db` 与种子素材（`prepareData()` 复制）；仓库不提交 `data/`；CI 仅 check+unit；
  9. **依赖锁口径**：`deploy/docker/requirements-lipsync.lock.txt` 为线上解析审计锁；Dockerfile 当前按直接依赖安装（未改全量 `-r`）；如改需另行构建/验证；
  10. **16:9/1:1 实帧**：为本地真实引擎/PPT 渲染证据，未在线上重跑；
  11. **30s 成片时长**：33.4s 含 3.2s outro（正片约 30.2s，TTS 实际时长）；
  12. **流程偏差**：`03cfb85` 必要回归修复部署前未先发变更说明（PM 接受并记录流程偏差，仅记录不阻塞）；
  13. **浏览器冒烟**：最终 main 隔离环境重跑 25/25（`browser-smoke-final.txt`，截图 `data/tmp/browser-t50b/shots/`）；T-50b 阶段 25/25 保留；QA 断言未改；
  14. **最终 Go/No-Go**：独立技术评审结论见 §8（Go with known gaps），产品验收见 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`（Go with known gaps）。

## 8. 签署

| 角色 | 结论 | 日期 |
| --- | --- | --- |
| 实现/测试（本轮收尾） | 合并门禁全绿（check 92 / 全量 271/270/1/0 / E2E 3/3 / 最终 main 浏览器冒烟 25/25）、应用 `80d0e44` 部署成功、v5/30s/ROI/offsite/颜色证据齐全；报告/文档已同步最终口径；**不自行替代产品最终签认** | 2026-12-22 |
| **非实现者技术评审**（IT Bot(it) / 独立只读复评） | **技术评审通过（Go with known gaps）**：无未关闭 P0/P1；最终应用代码 `80d0e44`（`03cfb85` masked-first BGR + mel fmin=55 + source Cr/Cb chroma transfer）与上游 instant-high 契约一致，最终 main `39d2c7e` 与已部署应用一致；最终核心 30s `job_a55cebd2e9` 344.8s（内部分解 344.6s）、ROI job `20261222-033541-39a8c0`（activeFraction 0.7551/0.8406，corr 0.4353/0.4150）、v5 最终案例 `job_3062e54452` 688.7s（59.8s/1080×1920/4,757,657B）及产品验收报告均实跑/可核对；复评发现已关闭/列已知：**P0 无**；**P1** AC1 版本归属→v5 已关闭（PM QA mouth 帧差 2.65–9.90 vs v4 0.08–0.54，v5 抽帧已归档）；**P2** 60s 旧核→v5 最终核心 688.7s 已关闭（分镜 180.2s 贴边界记后续性能项）；**P2** 文档/offsite 归属/审计锁口径/种子 DB 依赖/最终浏览器冒烟→已收口或列已知；**P3** 报告笔误/diffstat/失败信息/废弃分支→已修/清理；同意 PM Go（带已知差距）；可关闭事项 **14/15**；剩余为已知差距：Wav2Lip 非商用仅内测/演示（商用需授权或 GPU 换 MuseTalk/LatentSync）、96×96 清晰度/T-52、T-53、T-54、T-55、F6 预览 P1 延后、种子 DB/CI 仅 check+unit、审计锁口径、16:9/1:1 本地、30s 33.4s 含 3.2s outro、分镜 180.2s 边界；**签署：IT Bot (it)，2026-12-22** | 2026-12-22 |
| 产品经理产品验收 | **Go（带已知差距）**：PM 接受 `03cfb85` 纳入本轮 T-50b 回归修复；v5 最终案例 `job_3062e54452` QA 通过；AC13 已知差距；仅限内测/演示，Wav2Lip 非商用红线下不得对外商用 | 2026-12-22 |

## 9. 证据索引

- AC1 最终版抽帧：`docs/reports/evidence/2026-12-21-t50b/final-ac1-frames/`（`v5/` 主证据：9 语音帧+PiP 全帧/裁切对+`steps-stable-26s.jpg`+`contact-sheet.jpg`+`summary.json`+`collect-v5.sh`；`30s/` 补充证据；`README.md` 说明）
- 30s 最终实测：`docs/reports/evidence/2026-12-21-t50b/online-30s-photo/`（`summary.json`、4 帧、`roi-equivalence.json`）
- 汇总：`docs/reports/evidence/2026-12-21-t50b/final-verification-summary.json`、`docs/reports/evidence/2026-12-21-t50b/browser-smoke-final.txt`（最终 main 25/25；截图 `data/tmp/browser-t50b/shots/`）
- 颜色/运动：`docs/reports/test/2026-12-21-wav2lip-color-hotfix.md`、`docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/`
- offsite：`docs/reports/test/2026-12-22-offsite-backup-fix.md`（§5 两次 main 部署原始结果）
- underline：`docs/reports/test/2026-12-21-underline-hotfix.md`
- 历史阶段报告（已标“阶段记录”）：`docs/reports/test/2026-12-21-t50b-implementation.md`、`docs/reports/test/2026-12-21-t50a-online-rehearsal.md`、`docs/reports/acceptance/2026-12-21-t50-pending-acceptance.md`
- 产品验收：`docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`
