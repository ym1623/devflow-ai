# 独立复核基线报告（Phase 1）— PPT 分镜 / 数字人口型 / GitHub 调研清单审计

- **日期**：2026-12-25
- **角色**：独立复核/审计 worker（非实现者，不改产品代码）
- **基线 commit**：`2418b8239357e56daac8b210ad85d25be5d09e54`（`fix(t60): balance PPT title wrapping and avoid orphan last lines`）
- **分支/worktree**：`ym1623/hawksbill` @ `C:\Users\admin\orca\workspaces\devflow-ai\hawksbill`
- **基线状态**：A（arrowworm/PPT）与 B（hermit/口型）均尚未合入本基线；本报告所有截图/指标均来自上述 commit 的产品代码（未修改 `backend/src/**`、`frontend/**`、既有产品测试、`docs/06-task-list.md`、`docs/15-*`、`docs/16-*` 及 A/B 正在写入的目录）。
- **环境**：Windows，Node 24.19.0，无 GPU/无 Docker；Python `D:/workspace/git/ai/orca/devflow-ai/.tools/pyenv/Scripts/python.exe`（Pillow 13.0.0 / numpy 2.5.5 / pypinyin）；ffmpeg/ffprobe 9.1（共享工具）；`devflow.codit.top` 当前不可用（530），未部署、未 push。
- **证据目录**：`docs/review/independent-baseline-2026-12-25/`；**独立工具**：`docs/research/independent/`。

---

## 1. 本轮交付物与证据清单

| 类别 | 路径 | 说明 |
| --- | --- | --- |
| PPT 基线渲染脚本 | `docs/research/independent/render-ppt-baseline.mjs` | 直接调用仓库 `backend/src/ppt-storyboard.ts` 的 `planPptStoryboard` + `backend/engines/motion-engine.py --preview`，固定中文测试内容、seed=20261225，不改产品代码 |
| PPT 基线帧 | `docs/review/independent-baseline-2026-12-25/ppt/steps-early.png` / `steps-late.png` / `compare-early.png` / `compare-late.png` | 9:16 1080×1920，business/rich，2 帧/模板 |
| PPT 联系表 | `docs/review/independent-baseline-2026-12-25/ppt/contact-sheet.png` | 4 帧 2×2 联系表（540px 缩略） |
| PPT 可复现数据 | `docs/review/independent-baseline-2026-12-25/ppt/manifest.json`、`timeline-steps.json`、`timeline-compare.json` | 固定文案、元素几何/字号/时间、耗时、命令环境；timeline 可重放 |
| PPT 走查清单 | `docs/review/independent-baseline-2026-12-25/PPT-CHECKLIST.md` | 一页式量化走查表（字号/对比度/留白/安全区/去重/动效/兼容/性能，P0/P1/P2 门禁），供后续 before/after 复核 |
| 口型输入样本 | `docs/review/independent-baseline-2026-12-25/lipsync/input/` | `portrait-av_linlan.png`（内置 2D 形象，720×960）、`audio-4s.wav`（4.0s 合成中文 TTS，24kHz mono）、`avatar-script.json`（0–4s 中文台词脚本）、`audio-3s-16k.wav`（Wav2Lip 尝试用 3s/16k） |
| 口型基线成片/抽帧 | `docs/review/independent-baseline-2026-12-25/lipsync/avatar-output-4s.mp4`、`avatar-frame-*.png`（5 帧）、`avatar-contact-sheet.png` | 内置 2D avatar-engine 4s/25fps/100 帧，720×960，H.264；抽帧 0.0/0.8/2.0/3.0/3.8s |
| 口型指标评测 | `docs/research/independent/eval-lipsync.mjs` + `lipsync-metrics.py` + `make-contact-sheet.py`；结果在 `docs/review/independent-baseline-2026-12-25/lipsync/eval-avatar/` | 独立抽帧/联系表/元数据/口部运动能量-音频包络相关性（含局限说明） |
| Wav2Lip 就绪/失败证据 | `docs/review/independent-baseline-2026-12-25/lipsync/wav2lip-status.json` | provider `--check-deps`、模型目录缺失、legacy PyTorch 人脸检测失败记录 |
| GitHub 清单审计脚本 | `docs/research/independent/audit-github-list.mjs` | JSON/CSV 输入，查重/分类阈值/抽样 `gh api` 校验（存在/star/许可/归档），JSON+Markdown 输出，缓存到 `%TEMP%`、限流保护、不打印 token |

总证据体积约 2.4MB（以 `docs/review/independent-baseline-2026-12-25` 为主），均为小型可复现证据。

---

## 2. PPT 基线（固定中文内容）

### 2.1 固定测试内容与渲染口径

- 项目：`id=independent-baseline-2026-12-25`、`title=独立基线样本`、`topic=短视频内容产线`、ratio=`9:16`、resolution=`1080p`、style=`business`、motionLevel=`rich`、seed=`20261225`。
- `ppt-steps`（8s）：`第一步，锁定人群：明确一个具体人群的真实问题。第二步，拆解脚本：用钩子、三点论证和行动结尾组织内容。第三步，匹配分镜：按台词节奏选择流程步骤和对比卡片。第四步，渲染发布：检查画面字幕后导出竖屏成片。`
- `ppt-compare-cards`（7s）：`以前做内容，选题靠灵感，制作靠熬夜，发布看心情；现在做内容，选题有模板，制作有流水线，发布有排期。`
- 命令：`node docs/research/independent/render-ppt-baseline.mjs`（实际使用 `D:/workspace/git/ai/orca/devflow-ai/.tools/pyenv/Scripts/python.exe` 与 `C:/Windows/Fonts/msyhbd.ttc`；`motion-engine.py --preview --time ... --width 1080 --height 1920 --fps 25`）。
- 耗时：每张 preview 帧 605–655ms（含 Python 启动与引擎加载），4 帧约 2.5s；生成 2 份 timeline + manifest + 联系表总耗时 <10s。
- 未叠层说明：独立 preview 只渲染分镜图层，不含最终成片叠加的应用标题/PiP/字幕。顶部 y=0–430 与底部约 y=1345 以下留白属于安全区，不单独判为「空白缺陷」；最终成片构图需在 A 交付后结合真实渲染复核。

### 2.2 基线实测数据（来自 manifest/timeline）

| 项 | ppt-steps | ppt-compare-cards |
| --- | --- | --- |
| 模板/页标题 | `4 步流程` | `对比：做内容 vs 做内容` |
| metric | `4 步`（带单位） | `2 组`（带单位） |
| labels | 锁定人群 / 拆解脚本 / 匹配分镜 / 渲染发布 | 以前做内容 / 现在做内容 |
| 元素数 | 28 | 19 |
| 字号阶梯 | 页标题 66 / 卡片标题 42 / 正文 33 / eyebrow 26 / metric 60(单位 32) / footer 24 / 徽标 28 | 页标题 66 / 卡片标题 42 / 要点 33 / eyebrow 26 / metric 60 / 徽标 28 / 标签 26 / VS 28 / footer 24 |
| 内容几何 | 页头 y=430–598；4 卡 y=598–1302（单卡 968×164，卡间距 16）；footer y=1313–1341；内容带 y=430–1341 占 930px 的 98% | 页头 y=430–568；A 卡 y=580–861（968×281）、VS 849–913、B 卡 y=901–1182（968×281）；footer y=1313；卡片内容占比约 98%（3 要点） |
| 对比度（token） | 正文 `#CBD5E1`/卡片 `#1E232B`=10.63:1；辅助 `#94A3B8`/底 `#14161A`=7.06:1；强调 `#FF5A3C`/底=5.85:1 | 同左；A 卡中性标题 `#E5E7EB`/`#1A1E25`=13.50；B 卡正文 `#F1F5F9`/`#181C22`=15.61 |
| 采样帧 | 2.2s（入场中，前 2 卡）、7.0s（稳定态，4 卡 + 当前卡强调） | 1.8s（入场中，仅 A 卡 + 要点）、5.2s（稳定态，A/B + VS + 全部要点） |

### 2.3 基线可见问题清单（按优先级）

**P0：无**（本轮固定样本中未发现溢出、遮挡、文字穿线、不可读、截断等阻断问题；像素级/安全区量化已目检）。

**P1**
- **P1-1 `ppt-compare-cards` 页标题与 A/B 卡片标题重复、对比主题不成立**（证据：`ppt/compare-late.png`、`ppt/compare-early.png`、`manifest.json`）。
  - 现象：页标题渲染为 `对比：做内容 vs 做内容`；A 卡标题=`做内容`、B 卡标题=`做内容`。页标题仅通过剥离「以前/现在」前缀拼出，前缀剥离后 A/B 同名时产生重复；卡片 A/B 的可区分性仅剩小号标签（26px「以前/现在」）和颜色/描边，标题本身完全同名，削弱「以前 vs 现在」对比张力与信息层级。
  - 期望：页标题去重且有意义（如 `以前 vs 现在` 或保留区分性短语）；A/B 卡片标题应能区分（或回退保留原短语/改用「以前做内容 / 现在做内容」），不能出现 `X vs X`。

**P2 / 观察项**
- **P2-1 steps 当前卡高亮早于内容出现（空高亮卡闪烁窗口）**（证据：`ppt/steps-early.png` @2.2s 与 `timeline-steps.json`）。
  - 现象：`card-2` 的 `activeFrom=1.786s`、卡片形状 `at=1.786s`（0.45s 入场），但 `badge-2 at=2.186s`、`step-title-2 at=2.386s`、`step-detail-2 at=2.586s`。2.2s 采样帧里出现「橙色描边+左 rail 的空白卡片」，约 0.4–0.6s 后才出现文字内容；观感像加载空框/误渲染。
  - 建议：强调态跟随内容/徽标出现（或将 activeFrom 延后到 badge/标题入场附近），避免先亮空卡。
- **P2-2 卡片标题下划线贴字过近**（证据：`ppt/steps-late.png` 局部目检）：`锁定人群/拆解脚本/匹配分镜/渲染发布` 的强调下划线距中文字形底部仅约 2px（`motion-engine.py` 按 glyph bbox 下 2px 绘制），在中文字形下缘几乎粘成一体，手机上可能显得像删除线/底部描边；建议下移 4–6px 或在走查时结合手机缩略图确认。
- **P2-3 入场中帧较空属正常动效过程，但需在成片抽帧时同时检查节奏**：`compare-early @1.8s` 仅 A 卡可见，B 卡 3.36s 才入场、VS 2.33s 绘制；单帧看下半屏空，但这是入场时序，不计为静态留白缺陷；后续复核需用连续抽帧确认无「空高亮/双曝/拖沓」。`steps` 页脚/连接线在最终卡入场后正常出现。

**已达标观察（同口径记录，便于 A 交付后对比是否回归）**：页标题/卡片标题/正文字号达到或超过 `docs/16` AC1 下限；metric 带单位；`ppt-steps` 页标题 `4 步流程` ≠ 第 1 步标题；内容带高度/卡片内容占比达标；business token 对比度均 ≥4.5:1；强调色/描边/rail/VS 风格统一。

### 2.4 PPT 未验证项（Phase 1 限制，转入 A 交付复核）

- 未渲染/未走查：5 步紧凑模式、2–3 步、16:9/1:1、720p、`sketch` 风格、长文案/长要点/中英数字混排边界、`validateTimeline` 全矩阵。
- 未跑：整段动画帧序列（仅 preview 代表帧）、30s/60s 成片分镜动画实际耗时（AC8 绝对阈值 ≤90s/≤180s）、缓存复用、开关关闭回退、旧项目重渲、最终成片叠加字幕/PiP 后的构图、真实手机宽度预览。
- 未做：A 实现提交后的 before/after 截图对照与 `visual-design-review` 独立美工走查（走查人不得为实现者），留待下一轮 handoff。

---

## 3. 口型 / 数字人基线

### 3.1 样本（隐私安全、可复用）

- **人脸**：`data/media/avatars/av_linlan.png` 的副本（内置 2D 形象林岚，720×960，公开/合成，不含真实用户上传）；复制到 `lipsync/input/portrait-av_linlan.png`。
- **音频**：固定 4.0s 合成中文语音（edge-tts，`zh-CN-XiaoxiaoNeural`）：`大家好，今天用三十秒聊聊短视频内容产线。`，转为 24kHz mono 16-bit PCM WAV（`input/audio-4s.wav`）。无真实用户数据。
- **逐字/口型脚本**：`input/avatar-script.json`（shots 0–4s，文本同上），按产品路径传给 `avatar-engine.py --script` 以启用 viseme 映射。
- 说明：本地没有真实人像上传样本，`data/uploads` 为空；因此 Wav2Lip 真人照片基线无法在本轮用「真人照片」跑通（见 3.3）。

### 3.2 当前内置 2D 数字人（avatar-engine.py）基线 — 已跑通

- 命令（临时目录运行，结果经 Node/PowerShell 复制回证据目录）：
  `python backend/engines/avatar-engine.py --avatar <portrait-av_linlan.png> --voice <audio-4s.wav> --duration 4.0 --fps 25 --out-dir <tmp> --width 720 --height 960 --script <avatar-script.json>`
- 耗时：**约 7.2s**（4.0s / 25fps / 100 帧 / 720×960，CPU，含 Python 启动；无 GPU）；ffmpeg 编码 4s H.264 约 1s，输出 `avatar-output-4s.mp4` 155KB。
- 抽帧/联系表：`avatar-contact-sheet.png`（0.0/0.8/2.0/3.0/3.8s）；原始抽帧 `avatar-frame-01..05`。
- 客观指标（`node docs/research/independent/eval-lipsync.mjs --video ... --audio ... --out .../eval-avatar`）：
  - 视频：720×960，25fps，100 帧，4.0s，H.264。
  - 口部 ROI `(x0=0.33,y0=0.40,x1=0.67,y1=0.56)` 帧差运动能量：mean `0.0130`，max `0.07397`，p95 `0.03977`，98/100 帧有运动。
  - 音频 RMS 包络（归一化）均值 `0.4207`。
  - 口部运动能量 vs 音频包络 Pearson **r=0.3547（lag 0）**；±3 帧内最佳 lag=0（playhead 无滞后），r=0.3547。
  - **局限**：该相关性只是「口部区域活动度 vs 音频响度」粗代理，不是 viseme/口型准确率；ROI 内头部/表情/镜头运动都会计入；固定单 ROI 对构图敏感；仅 3–4s 短片且 ±3 帧搜索易过拟合。不能据此宣称口型同步达标。
- 目检观察：4s 内可见眨眼（0.0s 闭眼 → 0.8s 睁眼）、嘴型随语音开合变化（0.8s 圆/张口、2.0s 大张口、3.0s 接近闭合，3.0s 前后音频包络也回落）、轻微呼吸/头部摆动；整体是简化几何风格（椭圆/弧线嘴型，无牙齿/真实纹理），表情与口型细节有限。
- 基线问题/差距（P 级）：
  - **P1（能力缺口，非本样本可修）**：当前本机 Wav2Lip 上传真人照片口型 provider 未就绪（见 3.3），只有内置 2D avatar 可运行；且本轮只用内置 2D 样本，未验证上传照片/真人 PiP 场景。
  - **P2（观感/同步精度风险）**：口部运动与音频包络相关性仅约 0.35（粗代理），mouth 形状为有限 viseme 枚举 + 能量开合；在连续元音/语速快时可能张口幅度与语音不同步；需 B 交付后用同一 4s 样本 + 更细抽帧/人工目检（≥6 帧）复核，不可只看单帧。
  - 说明：无 P0 级崩溃/损坏；100 帧完整输出、可播放、无空白帧。

### 3.3 Wav2Lip 基线状态（未跑通，如实记录，详见 `lipsync/wav2lip-status.json`）

1. **当前产品 provider `wav2lip-onnx` 就绪检查**：
   - `.tools/pyenv`：`backend/engines/wav2lip_onnx_runner.py --check-deps` 退出码 2，`ModuleNotFoundError: No module named 'cv2'`（缺 cv2/onnxruntime）。
   - `.tools/wav2lip/env`：检查时 `--check-deps` 通过（Python 3.12.14、Pillow 13.0.0、numpy 2.5.4、cv2 5.1.0、librosa 1.0.1、onnxruntime 1.32.0；providers: CPUExecutionProvider）。注：该环境在本轮会话中途由外部（疑似并行 B worker/环境变更）补装了 onnxruntime（16:38 安装），非本 worker 引入；pyenv 仍不可用。
   - **模型权重缺失**：`data/models/wav2lip-onnx-hq/` 不存在，也未在 `D:/workspace/git` 找到 `wav2lip.onnx`、`recognition.onnx`、`scrfd_2.5g_bnkps.onnx`；因此 ONNX runner 的 `--probe`/推理无法执行，未伪造输出。
2. **Legacy PyTorch Wav2Lip 尝试**（借用共享工具 `Wav2Lip-orig` + `checkpoints/wav2lip_gan.pth` + `wav2lip/env`）：
   - 输入：`portrait-av_linlan.png`（720×960 卡通 2D 形象）+ `audio-3s-16k.wav`（3.0s）。
   - 命令：`inference.py --checkpoint_path .../wav2lip_gan.pth --face ... --audio ... --outfile ... --pads 0 12 0 0 --face_det_batch_size 2 --wav2lip_batch_size 8 --fps 25 --nosmooth`。
   - 结果：**失败**，在 `face_detect` 阶段 `ValueError: Face not detected! Ensure the video contains a face in all the frames.`（卡通内置头像无法被 legacy S3FD 人脸检测器检出；不是 CPU 耗时失败，尚未进入推理）。
   - 未继续尝试下载/安装 ONNX 权重或寻找真人照片：按协调者要求控制本轮时间，且本地无隐私安全真人照片样本（公开合成人脸抓取返回 HTML）；记录为未验证项，留待 B 交付时提供其真实 Wav2Lip 样本/输出（含无脸回退、PiP 场景）再复核。
3. **后续 B 复核口径**：
   - 必须提供：模型文件来源/sha256、就绪检查（`/api/health`、`/api/bootstrap`、设置/项目页状态）、真实 Wav2Lip 输出 MP4（≥2–3s 隐私安全样本/公开合成人脸或授权样本，禁止真实用户上传）、输入人脸+音频、抽帧 ≥6 帧/联系表、CPU 耗时/超时回退日志。
   - 用同一工具运行 `node docs/research/independent/eval-lipsync.mjs --video <B输出> --audio <B音频> --out <复核目录> [--roi ...]`，对比本基线指标并人工核对嘴型开合/错位/静止；样本口径不同时标注，不直接横比绝对值。
   - 抽帧人工核对点：至少覆盖 3 个不同语音片段（音节开合/停顿）、PiP 小窗可读性、角色不变形/不裁坏、失败回退静态仍出片（job=done + warn）。

---

## 4. 独立工具：GitHub 清单审计与口型评测

### 4.1 `docs/research/independent/audit-github-list.mjs`

- 用途：审计 A/B 交付的研究清单（JSON 或 CSV，要求每类 ≥55 条）。
- 用法：
  ```powershell
  node docs/research/independent/audit-github-list.mjs `
    --input docs/research/<research-list>.json `
    --out docs/review/independent-review-2026-12-25/github-audit `
    --sample 10 --seed 20261225 --max-api 40 --delay-ms 450
  # 仅查重/阈值/元数据、不调用 API：加 --no-api
  # 缓存默认 %TEMP%/devflow-review-gh-cache.json（可 --cache 指定），TTL 默认 168h
  ```
- 功能：
  - 兼容 JSON（数组/`{category:[...]}`/带 `items/repos/entries` 嵌套/扁平对象）与 CSV；字段兼容 `repo/full_name/repository/url/github`，`stars/stargazers`，`license/spdx`，`archived`，`category/section/group/template`。
  - 统计：总条数、有效条数、每类总数/唯一仓库数/星标数/许可数/归档数；每类≥55 阈值判定。
  - 查重：大小写不敏感 `owner/repo` 重复组（含跨类），列索引与类别。
  - 抽样 `gh api repos/{owner}/{repo}`：仓库存在性、star 快照差（偏差 >50% 且 >5 才标 flag，避免正常增长误报）、license 一致性（API `NOASSERTION`/缺失对列表宣称许可标 flag）、archived 一致性；403/429 时停止而不是无限 sleep；先查 `gh api rate_limit`，不读取/打印任何 token。
  - 输出：`github-audit.json`（完整记录）与 `github-audit.md`（分类汇总、重复/无效项、抽样对照表、**随机 10 个人工复核点**含复核勾选项）。
- 本轮验证：用 121 条合成 JSON fixture（2 类，61/60 条；含重复与 2 个不存在的仓库）跑通 `--sample 4 --max-api 4`：输出 JSON+MD；检测重复 6 组/64 条、阈值 `ppt` FAIL（唯一 5）与 `lipsync` PASS（唯一 58）、4 次 API 调用（限流前 4902/5000）、missing=2、star drift=2，缓存命中/限流逻辑正常。真实 A/B 调研清单与 CSV 路径待其交付后执行；脚本已支持 CSV，但本轮未用真实 CSV 清单实测（列为待验证）。

### 4.2 `docs/research/independent/eval-lipsync.mjs`（+ `lipsync-metrics.py`、`make-contact-sheet.py`）

- 用途：输入输出视频（MP4）+ 音频 + 可选人脸图，自动复制到临时目录（规避 DSH worktree 文件保护导致 Python/ffmpeg 读仓库媒体报 invalid bytes）、ffprobe 元数据、抽帧（默认 25fps）、抽 16k mono wav、5 帧联系表、口部 ROI 帧差能量与音频 RMS 包络相关性，输出 `meta.json`、`metrics.json`、`SUMMARY.md`、`contact-sheet.png`、5 张 `frame-*.png`、`input-face.*`。
- 用法：`node docs/research/independent/eval-lipsync.mjs --video <out.mp4> --audio <voice.wav> --out <dir> [--face <png>] [--roi 0.33,0.40,0.67,0.56] [--fps 25]`。
- 已在本次内置 avatar 4s 输出上验证（见 §3.2），样本/ROI/局限均已写入输出 JSON。
- `make-contact-sheet.py` 可独立用于任意 PNG/JPG 联系表（支持中文标签）。

### 4.3 `docs/research/independent/render-ppt-baseline.mjs`

- 用途：固定测试内容重渲染基线（可改 `--out`/`--times`），供后续 A 交付后在同一文案/seed/渲染器下输出 before/after；只读产品 TS 与引擎，不写产品文件。
- 依赖：`backend/src/ppt-storyboard.ts`、`backend/engines/motion-engine.py`、`make-contact-sheet.py`；Python 可用 `DEVFLOW_REVIEW_PYTHON` 覆盖，字体可用 `DEVFLOW_REVIEW_FONT` 覆盖。

---

## 5. 后续 A/B 交付独立复核计划（验收口径）

### 5.1 PPT（A: arrowworm）

1. **基线锁定**：A 提交后记录其 commit、变更文件、运行 `git diff 2418b82..<A>` 确认未越界（不改 A/B 禁止范围）。
2. **同内容渲染**：用 `render-ppt-baseline.mjs` 或同一固定内容/seed 渲染 A 的 steps/compare 入场中+稳定态各 ≥2 帧 + 联系表 + timeline/manifest；补充 5 步、2–3 步、长文案、16:9/1:1、720p、sketch 抽样（每类 ≥1 组）。
3. **走查**：按 `PPT-CHECKLIST.md`（8 类量化项 + AC1–AC8）逐项打勾并保存 before/after 对照；重点复验基线 P1-1（标题/对比去重）、P2-1（空高亮）、P2-2（下划线）+ A 自身设计变更；实现者不得自签。
4. **成片/性能**：核验 A 的 30s/60s 实际渲染耗时、缓存/回退、在线或本地真实成片抽帧（≥6 帧含字幕/PiP）、测试日志（unit/integration/E2E 全绿）与 `validateTimeline` 矩阵；证据缺失/无法复现的项标「未验证」而非默认通过。
5. **门禁**：P0/P1 未清零 → 不通过退回；报告中列问题表（ID/模板/现状截图/违反项/建议数值/优先级/归属/状态）。

### 5.2 口型/数字人（B: hermit）

1. **基线锁定**：记录 B commit 与变更；检查 `backend/src/lip-sync.ts`/`avatar.ts`/Dockerfile/依赖与模型说明。
2. **provider 就绪**：检查模型文件存在与 sha256、`/api/health`、`/api/bootstrap`、设置/项目级开关优先级与降级/超时日志（静态回退 job=done）。
3. **样本复核**：要求 B 提供隐私安全样本（≥2–3s；公开合成人脸/授权素材，不用真实用户上传）+ 输入人脸/音频 + 输出视频 + 抽帧 ≥6 帧；用 `eval-lipsync.mjs` 跑指标并人工看嘴型开合/错位/静止/变形；与本次内置 2D 基线和 B 自报耗时对照（CPU 8 核预算、超时回退）。
4. **内置 2D**：用本次同一 4s 输入（`av_linlan.png` + `audio-4s.wav` + `avatar-script.json`）重跑，检查是否出现口型/眨眼/头部微动且不回归；与本次基线指标/抽帧对照。
5. **门禁**：口型同步/2D 动画/开关/回退/健康检查证据齐全，P0/P1 清零；否则退回。

### 5.3 调研清单（A/B 共用）

对交付的研究 JSON/CSV 运行 `audit-github-list.mjs`：核验每类 ≥55、查重、随机 10 项人工复核（打开仓库/README/许可/归档/最近活跃），对许可/归档/星标异常项逐条确认；报告输出 `github-audit.json/.md` 并附人工复核记录（复核人/日期/结论）。

---

## 6. 未验证项与限制汇总

1. **Wav2Lip ONNX/上传照片口型基线未跑通**：模型权重缺失 + 本机无隐私安全真人照片样本；legacy 模型对卡通内置头像人脸检测失败。仅完成内置 2D avatar 基线；Wav2Lip 真实样本与性能留待 B 交付/提供素材后复核（不编造输出）。
2. **PPT 仅验证固定 4 步 steps + 固定 3 要点 compare 的 9:16 1080p business preview 帧**；5 步/2–3 步/16:9/1:1/720p/sketch/长文案/全矩阵校验、最终成片叠加与耗时未测。
3. **口型客观指标局限**：mouth ROI 能量-音频包络 Pearson 仅为活动度粗代理，非口型准确率；同一 ROI/构图对比如有变化需注明；人工目检仍为最终判据，需抽 ≥6 帧覆盖不同语音片段。
4. **环境/过程**：本轮环境有 DSH worktree 文件保护，读写二进制证据均通过 Node/PowerShell 复制到临时目录后处理；`devflow.codit.top` 不可用，未部署/未 push；审计脚本真实清单/CSV 输入未验证；A/B 实际交付未到，后续 handoff 复核。

---

## 7. 复现命令速查

```powershell
# PPT baseline (fixed content, 9:16 1080p, 2 frames/template + contact sheet)
node docs/research/independent/render-ppt-baseline.mjs

# Lipsync baseline (built-in avatar, 4s sample; temp files copied as needed)
# 1) TTS + wav convert + avatar-engine.py --duration 4.0 --fps 25 --width 720 --height 960 --script input/avatar-script.json
# 2) metrics / contact sheet
node docs/research/independent/eval-lipsync.mjs `
  --video docs/review/independent-baseline-2026-12-25/lipsync/avatar-output-4s.mp4 `
  --audio docs/review/independent-baseline-2026-12-25/lipsync/input/audio-4s.wav `
  --face docs/review/independent-baseline-2026-12-25/lipsync/input/portrait-av_linlan.png `
  --out docs/review/independent-baseline-2026-12-25/lipsync/eval-avatar

# GitHub list audit (deliverable JSON/CSV)
node docs/research/independent/audit-github-list.mjs --input <list.json|csv> --out <dir> --sample 10
```
