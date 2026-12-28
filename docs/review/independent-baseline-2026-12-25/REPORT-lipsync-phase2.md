# 独立复核报告 — Phase 2 口型 / 数字人升级（hermit commit `dc50eeb`）

- **复核角色**：独立复核/审计 worker（非实现者；只读被查分支，仅在本分支 `ym1623/hawksbill` 写 docs/证据/独立工具）
- **被查对象**：分支 `ym1623/hermit`，commit `dc50eeb7c215fd757a304639a84d4208a59339dc`（`feat(lipsync): mouth-focused detail-preserving blend + quality/perf A/B (ADR-0009)`，未 push；基线 `2418b82`）
- **复核执行**：系统时间 2026-12-28（对应 2026-12-25 轮次交付；未部署、未 push；未触碰 hermit/arrowworm 工作树，测试在临时 detached worktree 中运行）
- **本报告 commit**：`ym1623/hawksbill` 上紧跟 `35566b5` 的新提交（具体 hash 见 worker_done 回报）
- **证据目录**：`docs/review/independent-baseline-2026-12-25/lipsync-phase2/`
- **独立工具**：`docs/research/independent/audit-github-list.mjs`（本轮补充 `gh api` 超时保护）、`lipsync-ab-metrics.py`（本轮新增独立 A/B 指标脚本）

## 0. 结论摘要

- **技术复核结论：通过（P0 = 0，P1 = 0）**。`dc50eeb` 的口型融合升级在可复现性、正确性、性能、测试与回退契约上均得到独立验证；没有发现阻断性/明显缺陷。
- **独立实测与声明一致**：`--enhance 0` 输出与升级前基线逐字节一致（97 帧逐帧差 0.0）；`--enhance 1` 与默认路径输出逐字节一致；独立重跑得到相同 SHA256（`e47aa44d…` / `078c8e8a…`）。嘴部 Laplacian 方差 68.664→164.281（2.392×）、Tenengrad 570.575→1807.943（3.168×）、嘴部色度 MAE 1.052→0.864（−17.9%）、活跃帧比例 0.4948 不变；CPU runner 2 次均值 7.6625s→8.1625s（+0.50s / +6.5%，wall 8.41s→8.88s），与实现者报告的 +4.9% 同一量级，仍约 0.4× 实时。
- **测试**：`node scripts/check.mjs` ✓ 94 modules；全量 unit **270 tests / 269 pass / 0 fail / 1 skipped**（POSIX SIGKILL 跳过，与声明一致）；相关 integration 单独运行 8/8 通过（`lip-sync-health` 1/1、`lip-sync-status` 2/2、`lipsync-fallback` 5/5）；`avatar-engine.test` 3/3 通过。
- **清单审计**：`repos.json` 83 条 / 唯一 83 / 重复 0 / 字段合法；Markdown 表 83 行、CSV 83 行均与 JSON 完全一致（0 处 mismatch）；分类 L2=5 / L1=45 / L0=33 与声明一致；原始检索 JSON 15 个文件（11 成功 + 4 失败）聚合 711 个唯一候选，与声明一致；随机抽样 15 个 + 5 个 L2 + 2 个归档仓库经 `gh api` 核验，仓库存在/stars/许可/归档全部一致（stars 漂移 0–17，≤0.3%）；JSON/CSV 加 UTF-8 BOM 后仍能正确解析（83/83，阈值 PASS）。
- **许可红线**：模型权重未入 git，SHA256 与官方清单一致；Wav2Lip 非商用/研究许可红线与商用替代路径已写入 `THIRD_PARTY_NOTICES.md`、`docs/10-commercial-readiness.md`、`docs/13-stream-submission/04-third-party-licenses.md`、`docs/15-*`、ADR-0009 与调研报告。**本结论不等于可商用发布**：正式商用前仍须取得 Sync Labs 授权/商业 API 或切换 GPU 替代模型。
- **遗留 P2（不阻塞本轮技术接受）**：L1 证据路径空缺 / README 快照数量表述偏大、相关性代理对窗口敏感、`timings.json` 含 BOM、少量代码清洁度与未来 `face_mode/pads` 覆盖缺口、研究数据入库体积/`.gitignore` 例外建议加护栏。见 §7。

## 1. 复核范围与变更审阅

`git diff --stat 2418b82..dc50eeb`：98 files changed（96,789 insertions）。产品相关改动仅：

| 文件 | 变更 | 复核结论 |
| --- | --- | --- |
| `backend/engines/wav2lip_core.py` | 新增 `ENHANCE_CONFIG`、`enhance_prediction`、`build_mouth_mask`、`blend_frame_enhanced`；`blend_frames(..., enhance=True)` 默认走增强，`enhance=False` 保留旧 `blend_frame` 路径 | 自研代码，无新第三方代码/依赖；`--enhance 0` 与旧输出逐字节一致（见 §4） |
| `backend/engines/wav2lip_onnx_runner.py` | `--enhance 0|1` 默认 1；`_encode_frames` 传入 `enhance`；JSON 结果加 `enhance` 字段 | CLI/JSON 契约向后兼容；默认行为为增强 |
| `backend/src/lip-sync.ts` | 仅 `CACHE_VERSION` 1→2 | 旧缓存失效；缓存键/并发/超时/错误码逻辑未改；相关单测通过 |
| `tests/unit/wav2lip-enhance.test.mjs` | 新增 4 项单测 | 4/4 通过（细节迁移/张嘴保留/仅嘴部替换/静默帧平滑/`--enhance` CLI） |
| `tests/unit/lip-sync*.test.mjs` | `cacheVersion` 断言 1→2 | 单测通过 |
| `.gitignore` / `THIRD_PARTY_NOTICES.md` / `docs/10` / `docs/15` / `docs/adr/0009-*` / `docs/research/*` | 文档/许可/研究证据 | 见 §6；未改 `docs/06-task-list.md`、`docs/16-*`、`scripts/install-wav2lip-models.mjs`、Docker 依赖文件 |

未发现越界修改产品其它模块、未发现新运行时依赖（Python 仍只用既有 `cv2`/`numpy`；Node 无新增依赖）。

## 2. 独立测试与门禁

在临时 detached worktree（`dc50eeb`，`%TEMP%\ind-hermit-review`，`.tools` 只读链接到共享工具）执行：

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 语法/模块检查 | `node scripts/check.mjs` | ✓ 94 modules parse（exit 0） |
| 全量 unit | `node --test "tests/unit/*.test.mjs"` | 270 tests / **269 pass / 0 fail / 1 skipped**（POSIX SIGKILL；与实现者声明一致） |
| 相关单测 | `wav2lip-enhance`、`lip-sync`、`lip-sync-cache`、`wav2lip-runner`、`wav2lip-color*`、`avatar-engine` | 42 tests / 40 pass / 0 fail / 2 skip（首次未链接 `.tools` 时）；链接后全量 unit 已覆盖：enhance 4/4、avatar 3/3 通过 |
| 集成 | 单独运行 `lip-sync-health`（1/1）、`lip-sync-status`（2/2）、`lipsync-fallback`（5/5） | **8/8 pass**（见下方环境说明） |
| 未运行 | `E2E=1` 30s 完整成片、30s/60s 渲染耗时、线上 health | 未验证（与实现者一致；见 §8） |

- **环境说明（如实记录）**：首次把 3 个 integration 文件并行放在临时 detached worktree 跑时 8/8 失败：临时工作树没有 `.tools`（`findBinary('ffmpeg')` 返回 null）且并行启动 server 互相干扰；链接共享 `.tools` 并逐个单独运行后全部通过。另首次全量 unit 在未链接 `.tools` 且把 `VOICESTAGE_PYTHON` 指向 wav2lip env 时跳过 3 项（avatar-engine 缺 pypinyin、ffmpeg 不在 `.tools`、POSIX）；按各自环境重跑后为 269 pass/1 skip。因此这些失败/跳过是**复核环境差异**，不是产品回归。
- 关键测试日志已保存到 `lipsync-phase2/tests/`（`check.log`、`unit-full.log`、`unit-selected.log`、`integration-rerun.log`、`avatar-engine-test.log`）。

## 3. 调研清单审计（83 个仓库 / 711 候选）

### 3.1 独立工具与执行

- 工具：`docs/research/independent/audit-github-list.mjs`；本轮修复 `gh api` 无超时可能导致挂起的问题（`ghApiRepo` 25s、`rateLimitInfo` 15s 超时；并在 `--help` 之外无行为变化），提交到本分支。
- 命令（输入由 `git show ym1623/hermit:docs/research/data/lipsync/repos.json` 提取到 `%TEMP%`）：
  `node docs/research/independent/audit-github-list.mjs --input <repos.json> --out <lipsync-phase2> --sample 15 --max-api 20 --delay-ms 250 --min-per-category 55 --cache %TEMP%/ind-hermit-gh-cache.json`
- 输出：`lipsync-phase2/github-audit.json`、`github-audit.md`；另有 `dataset-audit.json`（字段/一致性/BOM 校验）、`l2-and-archived-repo-checks.json`（L2 与归档仓库额外 API 核验）。
- 速率/隐私：`gh api rate_limit` 检查时剩 4997/5000；本轮抽样 15 个仓库共 8 次实际 API 调用 + 7 次本地缓存命中（缓存由本复核早先被中断的同 seed 运行写入 `%TEMP%`），未读取/打印 token；缓存只含公开仓库元数据。

### 3.2 数据完整性（`dataset-audit.json`，全部通过）

| 检查项 | 结果 |
| --- | --- |
| `repos.json` | 83 条、唯一 83；`unique_candidates=711`、`curated_repos=83` 与顶层 `level_counts` 一致；L2=5 / L1=45 / L0=33 一致；必需 15 字段类型合法（含 `full_name/url/stars/forks/license_spdx/language/pushed_at/archived/level/evidence` 等；字段问题 0）；无 BOM |
| Markdown 总表 | 83 行编号行；逐行 repo 链接、stars、license、level 与 JSON **0 mismatch**；L2 5 行 = `Rudrabha/Wav2Lip`、`DanielSWolf/rhubarb-lip-sync`、`instant-high/wav2lip-onnx-HQ`、`mowshon/lipsync`、`oaifaye/HeyGem12` |
| `repos.csv` | 16 列、83 行、唯一 83；与 JSON 比较 stars/license/archived/level/url **0 mismatch**；无 BOM |
| 原始检索 JSON | 15 个 `search-*.json` 全部可解析；11 个成功（各 100 条，最后一条 `search-15` 返回 23 条，共 11×100+23=1123 条返回）+ 4 个失败（`reenactment` / `realtime-avatar` / `wav2lip-onnx` / `lip-sync-high`，0 条）；`aggregate-all.json`：711 条、唯一 711、`count=711`，字段合法（`full_name/stars/license/archived/fork` 等） |
| 分层证据 | L2 目录 10 个文件：4 个试跑 MP4（Rudrabha/instant-high/mowshon/HeyGem12）、4 个联系表 JPG、2 个 Rhubarb cues JSON（中文 phonetic **29 cues**、英文 pocketSphinx **27 cues**，与报告一致）；l1-evidence.json 含 30 个仓库 clone 记录；README 快照 23 个 `.md`（见 P2-1） |
| BOM 兼容 | 把 `repos.json` 与 `repos.csv` 分别加上 UTF-8 BOM 后调用审计工具：两者 exit 0、entries=83、unique=83、阈值 PASS（`dataset-audit.json` 的 `bomCompat`） |
| 样例来源 | `samples/face-480x640.jpg` SHA256 `476129ea…` 与基线仓库既有 `docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/source_face.jpg` **完全一致**（非客户上传素材）；`audio-4s.wav` 128,078B（Edge TTS 合成，4.0s） |

### 3.3 `gh api` 抽样核验（22 个仓库，全部一致）

- 随机抽样 15 个（seeded，见 `github-audit.md`）：`antgroup/echomimic_v2`、`livliv-dev/player`、`semchan/HyperLips`、`jdh-algo/JoyVASA`、`pawansharmaaaa/Lip_Wise`、`Ampixa/talkinghead`、`bytedance/LatentSync`、`Zz-ww/SadTalker-Video-Lip-Sync`、`yerfor/Real3DPortrait`、`primepake/wav2lip_288x288`、`duixcom/Duix-Mobile`、`hecomi/uLipSync`、`anliyuan/Ultralight-Digital-Human`、`OpenTalker/video-retalking`、`shibing624/AIAvatar`。
  - 仓库存在：15/15；许可一致：15/15（`NOASSERTION`/空映射为未检测到许可，与列表口径一致）；归档状态一致：15/15；star 漂移：0–17（最大 `bytedance/LatentSync` 6455→6472，+0.3%），0 个 flag。
- 额外核验 5 个 L2 + 2 个列表归档仓库（`l2-and-archived-repo-checks.json`）：5 个 L2 全部存在、license/archived 与列表一致（stars 漂移：Rudrabha +4、Rhubarb +15、instant-high 0、mowshon 0、HeyGem12 0）；归档仓库 `Markfryazino/wav2lip-hq`、`instant-high/wav2lip-onnx-256` API 均为 archived=true、其余字段一致。
- L2 产物体检（`ffprobe`）：`rudrabha-wav2lip-gan-cpu.mp4` 480×640/25fps/97 帧/4.0s/132,338B；`instant-high-onnx-cpu.mp4` mpeg4 480×640/25fps/97 帧/3.88s/351,224B；`mowshon-lipsync-cpu.mp4` H.264 480×640/25fps/97 帧/4.0s/130,077B；`heygem12-dinet-cpu.mp4` H.264 480×640/25fps/100 帧/4.0s/296,954B——与报告表格 / 证据文件大小一致。
- 人工抽检点：`github-audit.md` 按工具约定输出 10 个随机人工复核点（含清单字段与 API 结果对照）；本复核按上述 22 个仓库的 API 元数据（description/pushed_at/license/archived）与 L2 产物完成了实际核对，未发现与清单矛盾。

## 4. 独立重跑 A/B 与指标复核

### 4.1 独立重跑（同一代码、同一 4s 样本、同一模型权重）

- 在 detached worktree `dc50eeb` 用 `wav2lip_onnx_runner.py`，Python 为共享 `.tools/wav2lip/env`（Python 3.12.14、cv2 5.1.0、onnxruntime 1.32.0 CPU），模型从 hermit 本地 `.tools/research-lipsync/models/wav2lip-onnx-hq` 复制到 `%TEMP%`；独立计算权重 SHA256：
  - `wav2lip.onnx` 145,175,572B `5a19fe74e61afc1f95ad639c21f208b27e0075094e2bdbf8fc9726806ee95488`
  - `recognition.onnx` 96,095,343B `6ef0de933121d149b1309debf2fda080edadfc81a6671fabef5adfa99c51ae1c`
  - `scrfd_2.5g_bnkps.onnx` 3,290,207B `bc24bb349491481c3ca793cf89306723162c280cb284c5a5e49df3760bf5c2ce`
  - 三者与 `scripts/install-wav2lip-models.mjs` 官方清单/文档声明一致。
- 输入：`face-480x640.jpg`（SHA256 `476129ea…`，49,117B）+ `audio-4s.wav`（128,078B）；参数 `--fps 25 --pads 4 --face-mode 0 --max-side 1280`。
- 结果（`lipsync-phase2/independent-run.json`；输出副本 `lipsync-phase2/ab/onnx-enhance0.mp4`、`onnx-enhance1.mp4`）：
  - `--enhance 0`：147,347B，SHA256 `e47aa44db08d59a971573ac0fce9460ffcd9f206f76895cd69a1e7ae3ea98319`——与 hermit `baseline/onnx-baseline.mp4`、`after/onnx-legacy-repro.mp4` **逐字节相同**。
  - `--enhance 1`：170,949B，SHA256 `078c8e8af9c41b20b376c6d6b4d9156e2701ed4d33512ad89d051e8825004f10`——与 hermit `after/onnx-enhanced.mp4` **逐字节相同**。
  - 不带 `--enhance`（默认）：170,949B，SHA256 同上（默认=增强）；JSON 返回 `"enhance": true`、`frames:97, fps:25, 480x640, durationSec:3.88`、face `ok:true, faces:1, score:0.8338`。
  - 输出规格：H.264 / yuv420p / 480×640 / 25fps / 97 帧 / 3.88s（与声明一致；无音轨）。
- 耗时（独立 2 次/模式，同机 CPU；`independent-run.json`）：`--enhance 0` runner 7.881s、7.444s（均值 7.6625s；wall 8.619s、8.199s，均值 8.409s）；`--enhance 1` runner 8.264s、8.061s（均值 8.1625s；wall 8.995s、8.758s，均值 8.877s）。增量 **+0.50s / +6.5%**（wall +0.47s / +5.6%），与实现者 2 次测量 +0.39s / +4.9% 一致；4s 片段仍 <9s（约 0.41× 实时），无性能回退风险。

### 4.2 独立 A/B 指标（`lipsync-ab-metrics.py` → `lipsync-phase2/independent-ab-metrics.json`）

独立用 OpenCV/numpy 重写指标（固定 ROI 与实现者一致以便横比），结果：

| 指标（97 帧均值） | 基线（enhance=0） | 升级后（enhance=1） | 独立复核 |
| --- | ---: | ---: | --- |
| 嘴部 ROI Laplacian 方差 | 68.664 | 164.281 | **2.392×**，与实现者 68.664→164.281 完全一致 |
| 嘴部 ROI Tenengrad | 570.575 | 1807.943 | **3.168×**，完全一致 |
| 嘴部 ROI 高频 std | 1.354 | 2.661 | **1.965×**，完全一致 |
| 下半脸 ROI Laplacian / Tenengrad | 77.010 / 490.088 | 159.013 / 1475.701 | 2.065× / 3.011×，完全一致 |
| 整脸 ROI Laplacian | 1515.117 | 1548.270 | +2.2%，完全一致 |
| 脸颊 ROI Laplacian | 91.938 | 112.075 | +21.9%（实现者未列，属锐化外溢的客观副作用；见 P2-5） |
| 嘴部 chroma MAE（对源脸） | 1.052 | 0.864 | −17.9%，完全一致；mean RGB 133.4/92.7/73.0 → 134.4/93.5/74.0（暖肤色顺序保持） |
| 嘴部平均运动 / P95 | 5.686 / 12.186 | 6.334 / 14.675 | 完全一致 |
| 活跃帧比例 | 0.4948 | 0.4948 | 不变，完全一致 |
| `--enhance 0` vs 基线逐帧差 | — | 97 帧 mean/max abs diff = 0.0 / 0.0 | 与实现者一致；且输出字节相同 |
| 运动—音频包络相关性（自算口径） | zero-lag 0.0937；best 0.3999 @ −6 帧 | zero-lag 0.0594；best 0.4029 @ −6 帧 | 与实现者口径（不同音频分帧窗）数值不同：0.1147→0.0716，best 0.3354@−2→0.3246@−6；结论一致：**均为弱代理、时序指标不稳健，不能作为同步准确率判据**（P2-3） |

### 4.3 目检（对照图）

已查看 `lipsync-phase2/ab/hermit-mouth-before-after.jpg` 与 `hermit-full-before-after.jpg`（从 hermit commit 提取的原始对比图；帧 12/30/48/66/84 上=基线、下=升级）：基线整块下半脸/嘴周明显糊、胡须与唇线糊成一片；升级后嘴唇/胡须/皮肤纹理清晰、颜色与肤色一致，张嘴帧仍保留口型运动，未见明显接缝、双脸或紫/绿偏色。残留：嘴内部（牙齿/口腔）仍受 96×96 原子模型限制偏软，锐化后脸颊/胡须高频增强（见指标），但未达 P1。

## 5. 回退、缓存、降级与许可红线核验

- **`--enhance 0` 回退**：输出与旧基线逐字节相同（§4.1）；`blend_frames(enhance=False)` 仍调用旧 `blend_frame`，单测断言与直接旧路径逐帧相等。
- **默认行为**：runner 默认 `--enhance 1`；不带参数运行输出等于增强输出；JSON 增加 `"enhance": true` 字段（不破坏旧字段）。
- **缓存失效**：`lip-sync.ts` `CACHE_VERSION` 1→2；`lip-sync.test`/`lip-sync-cache.test` 的 `meta.cacheVersion===2` 断言通过；缓存键其它维度（图片/音频/模型 hash/参数）未变。
- **降级/回退**：集成测试 `lip-sync-health`（启动预热、health 有界 200）、`lip-sync-status`（无权重时 health/bootstrap 200 + 降级状态 + 旧 `wav2lip` 别名）、`lipsync-fallback`（off 不 spawn、auto 缺权重跳过、on 缺权重 warn `model_missing` 回退出片、假失败模式 `no_face/timeout/bad_output` 回退、缓存命中与输入变化失效、日志不泄漏脚本/密钥）全部通过（8/8）。说明 provider 状态/错误码/自动回退静态/20 分钟超时机制未被本次改动破坏。
- **无新增生产依赖**：`deploy/docker/requirements-lipsync.*`、Dockerfile 未改（diff 无此文件）；`wav2lip_core.py` 只用既有 `cv2/numpy`。
- **模型权重不入 git**：`git ls-tree -r dc50eeb` 无 `.onnx/.pth/.pt/.ckpt/.safetensors/.bin` 模型文件；权重仅存在 hermit `.tools/research-lipsync`（未跟踪，git 忽略）；`.gitignore` 新增的仅 `!docs/research/data/**`（研究证据 4.4MB，无单文件 >2MB，无模型文件）。
- **许可红线文档**：`THIRD_PARTY_NOTICES.md` 新增 §6（升级为自研代码；Wav2Lip 非商用红线不变；验证权重来源/SHA256 说明；不入 git/镜像/便携包）；`docs/10-commercial-readiness.md` 新增 T-55 后续行（证据/指标/测试）；`docs/13-stream-submission/04-third-party-licenses.md` 已有 Wav2Lip 非商用红线与商业替代路径（本轮未改，内容仍适用）；`docs/15-*` 追加 §10 本机验证说明；`docs/adr/0009-lipsync-quality-upgrade.md` 记录决策/否选/后果/许可；调研报告 §2 逐项许可评估与 §7 商用差距。未发现把 Wav2Lip 描述为可商用或把权重提交入库的情况。

## 6. 问题清单（P0 / P1 / P2）

### P0（阻断）
- 无。

### P1（明显问题）
- 无。

### P2（建议改进 / 文档准确性 / 已知边界，不阻塞本轮技术接受）

| ID | 位置 | 问题与证据 | 建议 | 建议归属 |
| --- | --- | --- | --- | --- |
| P2-1 | `docs/research/2026-12-25-lipsync-github-projects.md`、`repos.json` | 文档称原始字段含「证据路径」且「README 原文快照 25+ 个」；实际 `repos.json` 中 `evidence` 为空的有 53/83（L1 21/45、L0 32/33、L2 0/5）；提交的 `readmes/*.md` 快照为 **23** 个（另有 11 个 tree.json + candidates.json） | 补齐 L1 证据路径或改写口径为「有快照的仓库列路径，其余为空」；把「25+」更正为 23（或把 tree.json 计入时明确写清） | B（文档） |
| P2-2 | L1 等级含义 | 45 个 L1 中仅 30 个在 `l1-evidence.json` 有 clone 证据；`py_compile`/CLI 冒烟未完成（报告已如实说明），但读者可能把 L1 误读为「已验证可运行」 | 保持报告现有如实说明，建议在表头/等级图例加一句「L1=资料/克隆核对，不代表可运行」 | B（文档） |
| P2-3 | `metrics.json` / 调研报告相关性指标 | 运动-音频包络相关是弱代理且对分帧窗口敏感：实现者口径 zero-lag 0.1147→0.0716、best 0.3354@−2→0.3246@−6；本复核独立口径（逐帧 RMS 窗）得 zero-lag 0.0937→0.0594、best 0.3999/0.4029 均 @−6。两套口径都说明该指标不能作同步准确率判据 | 保留其「粗代理」免责声明；验收以人工抽帧/口型开合目检为准，不把相关性写进通过阈值 | B/验收 |
| P2-4 | `docs/review/lipsync-upgrade-2026-12-25/timings.json` | 文件带 UTF-8 BOM；原生 `JSON.parse` 直接报 `Unexpected token '﻿'`（本复核审计脚本会剥离 BOM；`repos.json`/`repos.csv` 无 BOM） | 保存为无 BOM UTF-8（或在读取处统一 BOM 兼容） | B（文档） |
| P2-5 | `wav2lip_core.py` | `blend_frame_enhanced` 的 `source_sub` 参数传入后立即被 `source_cache[0]` 覆盖（死参数）；`build_mouth_mask(face_mode, pads)` 忽略两个参数（固定 256 坐标中心 128,188）；当前默认 `face_mode=0,pads=4` 已独立验证正确，但非默认参数组合无增强路径测试。另脸颊 Laplacian +21.9% 显示锐化/细节迁移略超出嘴部椭圆影响区（视觉可接受） | 清理死参数；为 `face_mode=1`/`pads` 变体增加快速单测或明确标注仅默认参数验证；未来若调整对齐参数需同步复核 mask 中心 | B（代码/测试） |
| P2-6 | 仓库体积/`.gitignore` | 调研数据一次性提交 4.4MB（约 9.6 万行 JSON/tree/README 快照）与 L2 小视频/图片；`.gitignore` 以 `!docs/research/data/**` 整体放开，当前无模型文件/无 >2MB 文件，但未来误放权重不会被忽略 | 保留现有数据；建议加一个轻量检查/约定：`docs/research/data` 只允许文本/小图/小视频，禁止模型权重后缀 | B/仓库维护 |

## 7. 未验证项 / 限制

1. **E2E 30s/60s 成片未跑**：本轮验证为真实 4s runner A/B + 全量 unit + 相关 integration；完整 pipeline 30s/60s 成片耗时、PiP/全屏/片尾复用、20 分钟超时回退的实际长视频路径未验证（实现者也未跑）。
2. **未部署/未 push/未测线上**：`devflow.codit.top` 当时不可用；本轮无线上 `/api/health`、Docker 容器内 onnxruntime/依赖环境、上传照片真实项目验收。
3. **GPU 路径与替代模型**：MuseTalk/LatentSync/Sonic/HeyGem12 等仅做资料/CPU 试跑复核，未在 GPU 上验收；无 GPU 环境下不宣称可商用质量/性能。
4. **Wav2Lip 商业许可**：本轮只验证技术升级；Wav2Lip 非商用/研究红线不变，商用前需授权或替换，属已知商业差距而非本提交新增缺陷。
5. **调研 L1/L0 未全量复现**：83 仓库中 L1 30 个 clone 证据、L0 资料筛选的原始 API 数据已校验原始 JSON 一致性，但未逐个重跑 83 个项目；L2 只对 4 个视频产物做了 ffprobe 规格核对与 2 个 Rhubarb cues 计数核对，未重新安装/重跑 5 个 L2。
6. **清单审计 API 抽样**：随机 15 + L2/归档 7 共 22 个仓库通过 `gh api` 复核（22/83）；其余仓库的存在性/字段由 `repos.json` 与原始聚合 JSON 一致性验证，未对全部 83 个逐一调用 API（如需全量：`--sample 83 --max-api 100`）。
7. **A（PPT）交付**：本报告不含 PPT Phase 2，待 A 交付后按 `PPT-CHECKLIST.md` 另出复核报告。

## 8. 证据索引（`docs/review/independent-baseline-2026-12-25/lipsync-phase2/`）

- `github-audit.json/.md`：83 条清单独立审计（阈值/重复/15 随机抽样/10 人工复核点/flags）。
- `dataset-audit.json`：JSON/CSV/Markdown 字段一致性、原始 15 检索文件与 711 聚合计数、L2 文件清单、BOM 兼容测试、模型文件入库检查。
- `l2-and-archived-repo-checks.json`：5 个 L2 + 2 个归档仓库的 `gh api` 核验结果。
- `independent-run.json`：独立 runner 2×2 次运行耗时/规格/SHA256/模型与样本哈希；`ab/onnx-enhance0.mp4`、`ab/onnx-enhance1.mp4`（与 hermit 产物逐字节相同的独立输出）+ `ab/hermit-mouth-before-after.jpg`、`ab/hermit-full-before-after.jpg`（原始对照图）。
- `independent-ab-metrics.json`：独立 A/B 指标（Laplacian/Tenengrad/hfStd/chroma/motion/parity）。
- `tests/`：`check.log`、`unit-full.log`（270/269/1 skip）、`unit-selected.log`、`integration-rerun.log`（8/8）、`avatar-engine-test.log`（3/3）。
- 独立工具：`docs/research/independent/lipsync-ab-metrics.py`；`docs/research/independent/audit-github-list.mjs`（本轮加超时保护）；Phase 1 工具仍在 `docs/research/independent/`。

## 9. 复核后变更提示（不属于 `dc50eeb` 审计范围）

复核期间观察到本地 `ym1623/hermit` 在 `dc50eeb` 之上前进到 `1abd671`（`docs(research): HyperLips deep-dive (L1 blocked: weights/GPU, no LICENSE, No-Go)`）：新增 HyperLips 深挖文档/证据并更新报告、`repos.json`、`repos.csv`（L1=46 / L0=32）。快速 diff 发现该提交把 `semchan/HyperLips` 的 JSON `level` 写成 `"L1 (blocked: weights/GPU)"`（不再是 `L0/L1/L2` 枚举），Markdown 等级列也写成带说明的字符串；若后续以 `1abd671` 为最终交付，本报告中针对 `dc50eeb` 的清单审计结论需要重跑，并建议 `level` 字段保持枚举值（阻塞原因放单独字段/备注），避免分级统计与下游工具解析歧义。该后续提交未纳入本报告对 `dc50eeb` 的产品/测试/指标验证范围。
