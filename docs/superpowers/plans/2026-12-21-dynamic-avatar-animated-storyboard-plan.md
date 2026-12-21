# Dynamic Avatar Lip Sync + Animated Storyboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `devflow-ai` 现有本机 CPU/离线流水线上交付上传照片口型同步、内置 2D 形象动画恢复、内置手绘/自定义图/PPT 风分镜元素级动效，以及全局/项目级开关、状态、回退、缓存与验收证据。

**Architecture:** 保持 Node 单进程 + SQLite + `spawn` 本地 Python 引擎的架构：口型由自研 `backend/engines/wav2lip_onnx_runner.py`（CPU ONNX）在独立子进程执行，TS 层负责 sha256/人脸预检/20 分钟超时/缓存/回退；分镜动效由自研 `backend/engines/motion-engine.py` 按版本化 `MotionTimeline` JSON 渲染 RGBA 帧序列，由现有 `media.ts` FFmpeg 合成；全局+项目级设置在 `enhancements.ts` 解析，项目覆盖只增列持久化；不新增常驻服务、Chromium 或 npm 运行时依赖。

**Tech Stack:** Node 24/TypeScript（无构建、直接运行）、SQLite 迁移、原生 ES Module 前端、Python 3.11.2、Pillow 9.4.0、numpy 1.26.4、onnxruntime 1.19.2（CPU）、opencv-python-headless 4.10.0.84、librosa 0.10.2.post1、pypinyin（版本实施时锁定）、FFmpeg 5.1.9。

**Spec:** `docs/superpowers/specs/2026-12-21-dynamic-avatar-animated-storyboard-design.md`（辅以 PRD `docs/15-dynamic-avatar-animated-storyboard.md`、实验报告 `docs/reports/experiments/2026-12-21-wav2lip-onnx-feasibility.md`、ADR-0007/ADR-0008）

## Global Constraints

- 运行环境：Linux 容器 `devflow-ai-app`（Python 3.11.2、FFmpeg 5.1.9、Pillow 9.4.0）、8 核 CPU/16GB/无 GPU；保持离线运行，服务运行时不联网下载模型/权重。
- 权重入卷不入库：`data/models/wav2lip-onnx-hq/` 只放挂载卷，写 `SHA256SUMS` + manifest；`data/`/`.tools/`/`*.log`/`*.db` 不入 git；不复制上游无 LICENSE 源码进仓库/镜像。
- 口型时间预算：30s 成片口型阶段 ≤10 分钟，硬超时默认 20 分钟（`DEVFLOW_LIP_SYNC_TIMEOUT_MS` 覆盖）；30s 总 E2E ≤12 分钟、60s ≤25 分钟；失败/无脸/缺模型/超时一律 `warn` + 回退静态，`job=done`。
- 口型预检：恰好 1 张脸、检测 score ≥0.5、双眼连线倾角 ≤15°、人脸/关键点大小正常；拒绝无脸/多脸/旋转/低分/过小；输出 25fps、默认 `pads=4`、`face_mode=0`、`max_side=1280`、模型 `wav2lip.onnx`（可选 `wav2lip_gan.onnx` 默认不加载）。
- 动效约束：安全区=标题左上（`titleLayout`）、右上 PiP 保守框（`w=0.20×width,h=0.20×width×4/3,x=width-w-round(0.028×width),y=round(0.05×height)`，外加 `gap=max(8,round(0.012×width))`）、底部字幕带（`y ≥ height-subtitleMargin`），禁止任何元素/文本侵入；文本换行截断防溢出；同组元素错峰 0.15–0.4s、关键元素起点偏差 ≤1.0s、出现后保持 ≥1.2s。
- 开关：`lipSync: on|off|auto`、`motion: off|basic|rich`、`motionStyle: auto|business|sketch`、`pptStoryboard: boolean`；默认 `auto/rich/auto/true`；优先级 项目显式 > 全局 > 默认，项目未设继承全局；`off` 不加载模型/不 spawn/不增加阶段耗时，渲染静默等价旧路径。
- 兼容：迁移只追加 `database/migrations/0005_render_overrides.sql`；不改已应用迁移、不改 PRD、不破坏旧项目/旧设置/旧媒体 JSON；Windows FFmpeg 9 与 Linux FFmpeg 5.1 均兼容（`media.ts` `filterScript()`）；不引入 npm 运行时依赖/便携包新依赖。
- 权限/安全：`PUT /api/settings` 仅 admin + CSRF；项目覆盖/插图/预览写接口要求 editor/admin + CSRF；路径参数用 `safeJoin`/白名单防穿越；日志不输出用户照片/音频内容或密钥；上传沿用 PNG/JPG/WebP 文件头校验与 10MB 上限。
- 验证命令：`node scripts/check.mjs`、`node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`、`E2E=1 node --test "tests/e2e/*.test.mjs"`、`node tests/browser/ui-smoke.mjs http://127.0.0.1:8787 9333`；每任务先写失败测试→跑失败→最小实现→跑通过→提交；每任务由非实现者复审。

## Review Focus

1. **非正脸/坏照片**：上传无脸、多脸、旋转 >15°、侧脸/半脸遮挡或人脸过小的照片——provider 必须预检拒绝并 warn 回退静态，不能把失配/伪影当成功输出（T-45/T-46 测试）。
2. **权重缺失/被删/校验失败/模型忙**：模型目录为空、`SHA256SUMS` 不匹配或运行中被删——`/api/health` 仍 200/`ok:true` 仅 `lipSync.ready=false`，不联网下载，任务 warn 回退且不阻塞出片（T-45/T-46 测试）。
3. **旧数据/旧设置**：旧项目无 `renderOverrides`/无 `kind/timeline`、旧设置只有 `illustrationMotion`/`digitalHuman.animation/photoMode`——按映射规则渲染与展示，不迁移失败、不回归既有 E2E/冒烟（T-46/T-48/T-49 测试）。
4. **极端台词/时长与文本**：很短镜头窗口、超长中英文/数字/标点、空文本/无标点——PPT/手绘时间轴不得文本溢出、不得出现 hold<1.2s 或侵入标题/PiP/字幕区，应自动缩短/降级（basic/手绘/跳过）而非崩溃（T-48/T-51 测试）。
5. **关闭开关/超时/取消**：`off` 时不 spawn 口型或动效引擎、不增加阶段耗时；超时/取消时杀子进程并清理临时文件/缓存 `.tmp-*`，任务可重试且成片可播（T-46/T-48 测试）。

## 任务映射（`docs/06-task-list.md` T-45…T-51，按 M1→M4）

| 里程碑 | 任务 ID | PRD 功能/AC | 依赖 | 本计划 Task |
| --- | --- | --- | --- | --- |
| M1 | T-45 口型同步环境与模型 | F5/F7、AC11/AC14 | —（实验部分已完成） | Task 1 |
| M1 | T-47 2D 形象动画恢复 | F2、AC4 | 共享 T-45 Dockerfile 依赖层 | Task 2 |
| M2 | T-46 照片角色口型同步管线 | F1/F5、AC1/AC2/AC3/AC5/AC9/AC10/AC11 | T-45、T-47、Task 3 `enhancements.ts` | Task 3 |
| M3 | T-48 分镜动效引擎与合成（手绘/自定义） | F3/F4/F5、AC5–AC10 | T-46 设置模型 | Task 4 |
| M3 | T-51 内置 PPT 风结构化分镜（F8） | F8/F5、AC6/AC7/AC12 | T-48 时间轴/引擎 | Task 5 |
| M3 | T-49 设置/状态/预览/前端 | F5/F6、AC10/AC13（P1 预览可延后） | T-46/T-48/T-51（Task 3 后端 API 已含） | Task 6 |
| M4 | T-50 文档/测试/性能/验收 | F7、AC14/AC15 | T-45…T-49、T-51 | Task 7 |

可并行项：Task 1 与 Task 2 的 Python/测试部分可并行（Dockerfile 共享依赖文件由 Task 1 先建、Task 2 追加 `pypinyin`）；Task 4 的 `motion-engine.py`/`motion-spec.ts` 与 Task 5 的 `ppt-storyboard.ts` 在时间轴接口（§6.2 设计契约）冻结后可并行；Task 6 的前端在 Task 3 后端 API 合并后可先行开发，Task 5 完成后补 PPT 展示与冒烟断言。

---

### Task 1: T-45 口型同步环境、权重、provider 状态与自研 runner

**PRD / AC：** T-45（F5/F7，AC11/AC14）；实验部分已完成（`docs/reports/experiments/2026-12-21-wav2lip-onnx-feasibility.md`：清理磁盘 4.7G→21G、下载权重并记录 sha256、验证 onnxruntime CPU、8s 真实推理 84.8s 热/156.2s 冷、口型帧差与异常观察）。**本任务剩余实现**：Dockerfile 离线依赖与预热、权重安装/校验脚本、自研 runner/状态/缓存键与 health 状态、许可登记。

**Files:**
- Create: `deploy/docker/requirements-lipsync.txt`
- Create: `scripts/warmup-lipsync.py`
- Create: `scripts/install-wav2lip-models.mjs`
- Create: `backend/src/lip-sync.ts`
- Create: `backend/engines/wav2lip_onnx_runner.py`
- Create: `backend/engines/wav2lip_core.py`
- Modify: `backend/src/wav2lip.ts`（改为兼容别名，移除旧 `.tools/wav2lip` 路径）
- Modify: `backend/src/server.ts`（导入 `lipSyncStatus`；`/api/health`、`/api/bootstrap` 增加 `lipSync` 与 `animation`）
- Modify: `deploy/docker/Dockerfile`、`deploy.sh`（依赖安装、构建期 import 断言、许可证校验清单）
- Modify: `THIRD_PARTY_NOTICES.md`、`docs/10-commercial-readiness.md`、`docs/13-stream-submission/04-third-party-licenses.md`
- Create: `licenses/onnxruntime-MIT.txt`、`licenses/opencv-Apache-2.0.txt`、`licenses/librosa-ISC.txt`、`licenses/scipy-BSD-3-Clause.txt`、`licenses/soxr-LGPL-2.1-or-later.txt`（及实施时确认的传递依赖许可文本；`licenses/numpy-BSD-3-Clause.txt` 已有）
- Test: `tests/unit/lip-sync.test.mjs`、`tests/unit/wav2lip-runner.test.mjs`、`tests/integration/lip-sync-status.test.mjs`

**Interfaces:**
- Consumes: `DATA_DIR`/`TOOLS_DIR`/`ENGINE_DIR`（`config.ts`）、`createProbeCache`（`probe-cache.ts`）、`safeJoin`、现有 health/bootstrap 形状。
- Produces（供 Task 2/3/6 使用）：
  - `lipSyncStatus(options?: { force?: boolean; deps?: LipSyncDeps }): Promise<LipSyncStatus>`，`LipSyncStatus = { provider:'wav2lip-onnx'|'none'; ready:boolean; degraded:boolean; timeoutMs:number; modelDir:string; python:{ok:boolean;path:string}; models:Array<{file:string;ok:boolean;bytes:number;sha256?:string;message:string}>; message:string }`（必需文件 `wav2lip.onnx`/`recognition.onnx`/`scrfd_2.5g_bnkps.onnx`）。
  - `lipSyncTimeoutMs(): number`（默认 `1_200_000`；`DEVFLOW_LIP_SYNC_TIMEOUT_MS` 正整数夹紧 `100..3_600_000`）。
  - `buildLipSyncCacheKey(input: { imagePath:string; audioPath:string; params?: { fps?:number; pads?:number; faceMode?:number; maxSide?:number; model?:string } }): Promise<string>`（sha256 截断/全 hex；包含照片/音频/三权重 sha256、runner 版本、参数版本）。
  - `renderLipSync(input: LipSyncInput): Promise<LipSyncResult>` 与 `class LipSyncError extends Error { code: 'disabled'|'not_ready'|'model_missing'|'checksum_mismatch'|'python_missing'|'no_face'|'multiple_faces'|'low_face_score'|'tilted_or_side_face'|'face_too_small'|'timeout'|'runner_failed'|'invalid_output'|'canceled'; detail?:string }`；缓存目录 `data/cache/lipsync/<key>/{result.mp4,meta.json}`，原子 `.tmp-<key>-<pid>-<rand>`；超时 `SIGTERM`→2s→`SIGKILL`。
  - 环境变量：`DEVFLOW_LIP_SYNC_MODEL_DIR`、`DEVFLOW_LIP_SYNC_PYTHON`、`DEVFLOW_LIP_SYNC_TIMEOUT_MS`、`DEVFLOW_LIP_SYNC_PROVIDER`、`DEVFLOW_LIP_SYNC_CACHE_DIR`、测试替身 `DEVFLOW_LIP_SYNC_FAKE=ok|fail|timeout|no_face|bad_output` + `DEVFLOW_LIP_SYNC_STUB_COUNT_FILE`（仅测试）。
  - Runner CLI：`python3 backend/engines/wav2lip_onnx_runner.py --check-deps | --probe --image <path> --models-dir <dir> | --image <path> --audio <path> --out <mp4> --work <dir> --models-dir <dir> --fps 25 --pads 4 --face-mode 0 --max-side 1280`；退出码 `0/2/3/4/5`；stdout 最后一行 JSON `{ok,frames,fps,width,height,durationSec,face}`。

- [ ] **Step 1: 写失败测试（状态/权重校验/缓存键/超时/health）**

`tests/unit/lip-sync.test.mjs`（关键断言）：
```js
test('empty model dir reports degraded lipSync without throwing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lipsync-status-'));
  const status = await lipSyncStatus({ force: true, deps: { modelDir: dir, probePython: async () => ({ ok: true, path: 'python3' }) } });
  assert.equal(status.provider, 'wav2lip-onnx');
  assert.equal(status.ready, false);
  assert.equal(status.degraded, true);
  assert.deepEqual(status.models.map((m) => m.file), ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx']);
});

test('SHA256SUMS mismatch marks not ready with checksum reason', async () => { /* 写 3 个小文件 + 错误 SHA256SUMS，断言 ready=false 且 message 含“校验/不匹配” */ });
test('cache key changes with image, audio, model hash and params', async () => { /* 改图片/音频/模型 manifest/params 任一 → key 不同；同输入稳定 */ });
test('timeout env override is clamped', () => { /* DEVFLOW_LIP_SYNC_TIMEOUT_MS=200 → 200；0/NaN → 默认 1200000 */ });
```
`tests/integration/lip-sync-status.test.mjs`：启动真实 server（临时 `VOICESTAGE_DATA` + 空 `data/models`，`DEVFLOW_AUTH_MODE=off`），断言 `GET /api/health` 为 `200`、`ok===true`、`lipSync.ready===false`、`lipSync.degraded===true`、含 `models` 三文件与 `timeoutMs===1200000`，并断言 `animation` 字段存在；`GET /api/bootstrap` 的 `health` 含同一 `lipSync` 且仍保留 `wav2lip` 兼容别名。

- [ ] **Step 2: 跑失败测试确认红**

Run: `node --test tests/unit/lip-sync.test.mjs tests/integration/lip-sync-status.test.mjs`
Expected: FAIL（`Cannot find module .../lip-sync.ts` 或 `lipSyncStatus` 未导出/字段缺失）。

- [ ] **Step 3: 添加离线依赖与构建期预热**

`deploy/docker/requirements-lipsync.txt` 锁定：
```text
numpy==1.26.4
onnxruntime==1.19.2
opencv-python-headless==4.10.0.84
librosa==0.10.2.post1
```
`deploy/docker/Dockerfile` 在现有 `apt-get` 后新增（同层保持 `--no-cache-dir`）：
```dockerfile
COPY deploy/docker/requirements-lipsync.txt /tmp/requirements-lipsync.txt
RUN python3 -m pip install --no-cache-dir --break-system-packages -r /tmp/requirements-lipsync.txt \
  && python3 -c "import onnxruntime, numpy, cv2, librosa, PIL; print(onnxruntime.__version__, onnxruntime.get_available_providers())" \
  && rm -f /tmp/requirements-lipsync.txt
COPY scripts/warmup-lipsync.py /app/scripts/warmup-lipsync.py
ENV NUMBA_CACHE_DIR=/root/.cache/numba
RUN python3 /app/scripts/warmup-lipsync.py
```
`scripts/warmup-lipsync.py`：生成 0.5s 16k 静音 numpy 数组并调用 `librosa.stft`/`librosa.feature.melspectrogram` 一次（与 runner mel 路径相同），确保镜像内 `.nbc/.nbi` Numba 缓存预热；退出码 0 且打印 JSON `{"ok":true,"librosa":"...","cache":"..."}`。

- [ ] **Step 4: 实现 `lip-sync.ts` 与 runner/core，跑绿状态/缓存键测试**

- `backend/src/lip-sync.ts`：`lipSyncModelDir()`（`DATA_DIR/models/wav2lip-onnx-hq` 或环境覆盖）；解析 `SHA256SUMS`（格式 `<64hex>  <filename>`）并对必需三文件校验大小与 sha256（流式哈希，缓存结果按 mtime/size/manifest 内容；缓存失效重算）；`probePython` 默认 `spawn(python, ['-c','import PIL,numpy,cv2,librosa,onnxruntime'])`；状态用 `createProbeCache`。`buildLipSyncCacheKey` 按设计 §4.4；`renderLipSync` 实现 provider/模型校验、测试 fake 分支、spawn runner+超时/取消、解析 stdout JSON、ffprobe 校验、原子缓存、并发合并。`backend/src/wav2lip.ts` 改为：
```ts
export { lipSyncStatus as wav2lipStatus, renderLipSync as renderPhotoTalkingHead } from './lip-sync.ts';
```
- `backend/engines/wav2lip_core.py`：自研 `detect_faces(image, det_thresh=0.3)`（SCRFD 预处理/输出解码/NMS，输入 `scrfd_2.5g_bnkps.onnx`）、`align_face`（5 点模板 RANSAC affine）、`compute_mel_chunks(wav16k, fps=25)`（等价实验 librosa mel 参数，`n_mels=80, n_fft=800, hop_length=200, win_length=800, fmin=0, fmax=7600, preemphasis=0.97, ref_level_db=20, min_level_db=-100, symmetric_mels=True, max_abs_value=4, allow_clipping=True`，输出 shape `[chunks,80,16,1]`）、`run_wav2lip(session, sub_faces, mels)`、`blend_frames`（使用 static mask 与 affine 逆变换，逻辑与实验一致，代码自写）。
- `backend/engines/wav2lip_onnx_runner.py`：`--check-deps`、`--probe`、完整推理；`providers=['CPUExecutionProvider']`；人脸预检规则按 Global Constraints（不满足退出码 4，stderr `REASON=<code>`）；图片长边缩放至 `--max-side`；音频经 `ffmpeg` 转 16k 单声道到 `--work/input.wav`；输出视频用 ffmpeg（`-f rawvideo` 管道 + `libx264 -pix_fmt yuv420p -r 25` 或等价）写 `--out`；临时目录用 `--work/run-<uuid>` 并清理；stdout 最后一行 JSON 元数据；不调用上游脚本/不复制上游源码。
- 运行单测确认 `lip-sync.test.mjs` 通过；`wav2lip-runner.test.mjs` 断言 `--help` 退出 0、`--probe --models-dir <empty>` 退出 3 且输出可读 JSON/错误（无模型时跳过依赖缺失分支），若 python 不可用 `test.skip`。

- [ ] **Step 5: 实现 health/bootstrap 状态并跑绿集成测试**

`server.ts`：`/api/health` 并行探测加入 `lipSyncStatus()` 与 `avatarEngineStatus()`，响应新增 `lipSync`、`animation`；`bootstrapPayload()` 的 `health.lipSync` 同步（保留 `wav2lip: lipSyncStatus()` 兼容别名），`meta` 增加 `enhancementOptions` 的接口留待 Task 3。确保 `ok` 计算不包含 `lipSync`/`animation`（仅 ffmpeg/db/fonts/illustration/disk）。Run: `node --test tests/unit/lip-sync.test.mjs tests/integration/lip-sync-status.test.mjs` → PASS。

- [ ] **Step 6: 权重安装脚本与许可登记**

`scripts/install-wav2lip-models.mjs`：显式运维脚本（不被 server 调用）：支持 `--verify`（校验 `data/models/wav2lip-onnx-hq` 的必需文件 + `SHA256SUMS`，失败非零退出）与 `--download`（按实验报告固定 Google Drive id 下载 `wav2lip_onnx_models.zip` / `recognition.onnx` / `scrfd_2.5g_bnkps.onnx` 到临时目录，`python3 -m zipfile` 解压，校验 sha256 与报告一致后原子落盘，写 `SHA256SUMS` 与 `manifest.json` 记录来源 URL/体积/sha256/许可提示；不写入 git）。Verification: `node scripts/install-wav2lip-models.mjs --verify`（在已放权重的服务器/临时目录通过；空目录返回非零且给出缺失文件）。
更新 `THIRD_PARTY_NOTICES.md`/`docs/10-commercial-readiness.md`/`docs/13-stream-submission/04-third-party-licenses.md` 与 `licenses/` 许可文本；更新 `Dockerfile`/`deploy.sh` 的 license 校验清单包含新增文件；`data/models/` 与权重不进入 git（`git status` 无相关文件）。

- [ ] **Step 7: 验证与提交**

Run:
```bash
node scripts/check.mjs
node --test tests/unit/lip-sync.test.mjs tests/unit/wav2lip-runner.test.mjs tests/integration/lip-sync-status.test.mjs
docker build -f deploy/docker/Dockerfile -t devflow-ai-app:test .
docker run --rm --entrypoint python3 devflow-ai-app:test -c "import onnxruntime,numpy,cv2,librosa,PIL; print('deps-ok')"
# 有权限/镜像的服务器上验证真实权重（结果写入报告，不提交权重）：
node scripts/install-wav2lip-models.mjs --verify
```
Expected: 全部 PASS；`deps-ok`；权重校验通过（无权重环境 `--verify` 给缺失清单且 `/api/health` 仍 200 仅 `lipSync.ready=false`）。
Commit split:
1. `feat(lipsync): offline CPU dependencies and numba cache warmup (T-45)`
2. `feat(lipsync): provider status, weight manifest verification and cache key (T-45)`
3. `feat(lipsync): self-owned headless ONNX CPU runner with face precheck (T-45)`
4. `chore(lipsync): model installer, license texts and third-party notices (T-45)`

---

### Task 2: T-47 内置 2D 形象动画依赖恢复

**PRD / AC：** T-47（F2，AC4）；依赖 T-45 的共享依赖层（`numpy` 已装；本任务补 `pypinyin` 并验证 `PIL,numpy,pypinyin`）。

**Files:**
- Modify: `deploy/docker/requirements-lipsync.txt`（追加 `pypinyin` 锁定版本，实施时以 `pip show pypinyin` 实测锁定）、`deploy/docker/Dockerfile`（构建期断言 `import PIL, numpy, pypinyin`）
- Modify: `backend/src/avatar.ts`（`checkPython` 保持 `import PIL, numpy, pypinyin`，状态消息含缺失依赖原因；保持 TTL 缓存）
- Test: `tests/unit/avatar-engine.test.mjs`、`tests/integration/avatar-animation.test.mjs`

**Interfaces:**
- Consumes: `backend/engines/avatar-engine.py` 现有 CLI（`--avatar --voice --duration --fps --out-dir --script --no-blink --ink-mouth`）、`avatarEngineStatus()`、`avatar.ts` `renderAvatarFrames()`、`/api/health` `animation` 字段（Task 1 已加）。
- Produces: 无新 API；`/api/health`、`/api/bootstrap.health.animation` 返回 `{ready:true,python,message}`，`renderAvatarFrames()` 可在容器内按现有逻辑产出 `%05d.png`。

- [ ] **Step 1: 写失败测试**

`tests/unit/avatar-engine.test.mjs`（若 `spawnSync(python,['-c','import PIL,numpy,pypinyin'])` 非零则 `test.skip`，并打印缺依赖原因）：
```js
test('avatar-engine renders changing mouth/eye/head frames for short speech', () => {
  // 在 temp 目录用最小 PNG（720x960）与 0.8s 24k 单声道 wav + speech.json（shots:[{start:0,end:0.8,text:'你好世界'}]）
  // spawn python3 backend/engines/avatar-engine.py --avatar <png> --voice <wav> --duration 0.8 --fps 25 --out-dir <dir> --script <json>
  // 断言退出码 0、PNG 数量 == 20、首/中/末帧 sha256 两两不同、帧尺寸 720x960
});
```
`tests/integration/avatar-animation.test.mjs`：启动 server（临时数据目录，`DEVFLOW_AUTH_MODE=off`），若 Python 依赖不可用则 skip；断言 `/api/health` `animation.ready===true`、`/api/bootstrap` `health.animation.ready===true`。

- [ ] **Step 2: 跑失败测试（缺 pypinyin/未安装依赖时红）**

Run: `node --test tests/unit/avatar-engine.test.mjs tests/integration/avatar-animation.test.mjs`
Expected: FAIL（`ModuleNotFoundError: pypinyin` 或 health `animation.ready=false`）。

- [ ] **Step 3: 添加 `pypinyin` 并更新容器构建断言**

在实施临时容器执行 `python3 -m pip install --no-cache-dir --break-system-packages pypinyin` 与 `python3 -m pip show pypinyin`，把输出中的 `Version` 精确写成 `deploy/docker/requirements-lipsync.txt` 的 `pypinyin==<Version>`，并把版本/来源/许可（从 dist-info metadata 读取）记录到 `THIRD_PARTY_NOTICES.md` 与测试报告；Dockerfile 的 import 断言扩展为 `python3 -c "import PIL,numpy,pypinyin,onnxruntime,cv2,librosa"`。`avatar.ts` 无需算法改动，仅确认 `checkPython` 与消息覆盖依赖缺失；如实施发现 `avatar-engine.py` 在 Python 3.11/新版 numpy 下报错，先补失败测试再最小修复（不改动作/口型算法）。

- [ ] **Step 4: 跑绿测试并验证容器依赖**

Run:
```bash
node --test tests/unit/avatar-engine.test.mjs tests/integration/avatar-animation.test.mjs
docker run --rm --entrypoint python3 devflow-ai-app:test -c "import PIL,numpy,pypinyin; print('avatar-deps-ok')"
```
Expected: PASS；`avatar-deps-ok`。Commit: `feat(avatar): restore 2D avatar animation deps and verify animation ready (T-47)`。

---

### Task 3: T-46 照片角色口型同步管线（开关/优先级/缓存/回退/耗时）

**PRD / AC：** T-46（F1/F5，AC1/AC2/AC3/AC5/AC9/AC10/AC11）；依赖 T-45（provider）与 T-47（2D 状态）。

**Files:**
- Create: `database/migrations/0005_render_overrides.sql`
- Create: `backend/src/enhancements.ts`
- Modify: `backend/src/types.ts`（`Project.renderOverrides: RenderOverrides`；预留 `ProjectIllustration` 字段供 Task 4/6）
- Modify: `backend/src/settings.ts`（`render` 新字段 + 默认值 + 旧字段映射/归一化）
- Modify: `backend/src/store.ts`（`renderOverrides` 读写映射 `projects.render_overrides_json`）
- Modify: `backend/src/server.ts`（`PUT /api/settings` 校验；`PATCH /api/projects/:id` `renderOverrides`；`GET /api/projects/:id` 返回 `effectiveEnhancements`；bootstrap `meta.enhancementOptions` 与 items 生效值）
- Modify: `backend/src/pipeline.ts`（按 effective `lipSync` 分流上传/内置/外部 driver；口型阶段/缓存/回退/日志/耗时）
- Modify: `backend/src/observability.ts`（`TimingBreakdown` 新增 `lipSyncMs?`、`storyboardMotionMs?`；`formatTimingBreakdown` 追加 `口型同步`、`分镜动画`）
- Modify: `backend/src/maintenance.ts`（清理 `data/cache/lipsync/.tmp-*`）
- Test: `tests/unit/enhancements.test.mjs`、`tests/unit/lip-sync-cache.test.mjs`、`tests/unit/observability.test.mjs`、`tests/integration/lipsync-fallback.test.mjs`、`tests/integration/settings-priority.test.mjs`

**Interfaces:**
- Consumes: Task 1 `lipSyncStatus`、`renderLipSync`、`LipSyncError`、`renderLipSync` 缓存/fake 钩子；现有 `avatarEngineStatus()`、`renderAvatarFrames()`、`renderDriverVideo()`。
- Produces:
  - `enhancements.ts`：`RenderEnhancements`、`RenderOverrides`、`EffectiveEnhancements`、`DEFAULT_RENDER_ENHANCEMENTS = {lipSync:'auto',motion:'rich',motionStyle:'auto',pptStoryboard:true}`、`normalizeRenderEnhancements(input,fallback?)`、`normalizeRenderOverrides(input)`、`mergeRenderOverrides(current,patch)`（`null` 删除键）、`resolveRenderEnhancements(globalRender, projectOverrides?)`（返回 `{effective, sources}`，字段来源 `project|global|default`）。
  - `GET /api/projects/:id` 响应新增 `project.renderOverrides` 与顶层 `effectiveEnhancements`；`GET /api/bootstrap` `settings.render` 含归一化新字段、`meta.enhancementOptions` 返回 `{lipSync:[{id:'auto',label:'自动'},{id:'on',label:'开启'},{id:'off',label:'关闭'}], motion:['rich'丰富/'basic'基础/'off'关闭], motionStyle:['auto'自动/'business'商务 PPT/'sketch'手绘], pptStoryboard:boolean}`；项目列表 `items` 附带 `effectiveEnhancements`。
  - `observability.ts` 输出示例：`耗时分解：配音 1.2s · 插图 2.1s · 人物动画 0.0s · 口型同步 4.8s · 分镜动画 1.3s · 合成 20.0s · 总耗时 29.4s`（仅在对应耗时 ≥100ms 时追加 `口型同步`/`分镜动画`，既有顺序保持）。
  - pipeline 日志与阶段：`setStage(job,'口型同步',58)`；`warn` 格式 `口型同步失败，回退静态角色（code=<code>）：<detail>`；`info` 缓存命中 `口型同步缓存命中（key 前 8 位）`；`renderedWith` 含 `Wav2Lip 照片口型`（成功）或 `2D 口型动画`。

- [ ] **Step 1: 写失败测试**

`tests/unit/enhancements.test.mjs`（必须覆盖 3 种优先级）：
```js
test('project explicit overrides beat global while unset inherits global', () => {
  const global = { lipSync: 'off', motion: 'off', motionStyle: 'sketch', pptStoryboard: false };
  assert.deepEqual(resolveRenderEnhancements(global, { lipSync: 'on' }).effective.lipSync, 'on');       // 全局关+项目开→开
  assert.deepEqual(resolveRenderEnhancements({ ...global, lipSync: 'on', motion: 'rich', motionStyle: 'auto', pptStoryboard: true }, { lipSync: 'off', motion: 'off', motionStyle: null, pptStoryboard: null }).effective, { lipSync: 'off', motion: 'off', motionStyle: 'auto', pptStoryboard: true }); // 项目显式 off/null 清除继承
  assert.equal(resolveRenderEnhancements(global, {}).effective.lipSync, 'off'); // 未设→继承全局
});
test('legacy settings map to new fields and invalid enum is rejected', () => { /* illustrationMotion=false→motion off; photoMode/animation static→lipSync off; normalizeRenderEnhancements 无效值回退/校验 */ });
test('mergeRenderOverrides merges and clears with null', () => { /* {lipSync:'on'} + {lipSync:null,motion:'basic'} → {motion:'basic'} */ });
```
`tests/unit/lip-sync-cache.test.mjs`（测试替身 `DEVFLOW_LIP_SYNC_FAKE=ok` + 计数文件）：
```js
test('same photo+audio+model+params hits cache and does not invoke runner again', async () => { /* 第一次 renderLipSync ok 返回 cached=false、counter=1；第二次 cached=true、counter=1、meta 完整；改音频或参数→cached=false、counter=2 */ });
test('fail / no_face / timeout / bad_output map to LipSyncError codes', async () => { /* 分别设置 fake mode（及 timeout 200ms）断言 code、tmp 残留为空 */ });
```
扩展 `tests/unit/observability.test.mjs`：断言 `lipSyncMs`/`storyboardMotionMs` 输出顺序与阈值（<100ms 不出现，≥100ms 出现，既有四阶段断言仍绿）。

`tests/integration/lipsync-fallback.test.mjs`（真实 server 临时数据目录 + 上传测试头像/短脚本，`DEVFLOW_LIP_SYNC_FAKE` 控制；用 ffmpeg 生成 1–2s 合法输入/假输出；`DEVFLOW_LIP_SYNC_MODEL_DIR` 指向 temp）：
- `off`：fake 计数文件不存在（或计数 0）；渲染 job `done`；`renderedWith` 不含 Wav2Lip；耗时日志不含 `口型同步`。
- `fail`/`no_face`/`bad_output`（`lipSync:'on'`）：job `done`、日志 `warn` 含 `口型同步失败` 与 code、`video.mp4` 存在可探测时长 >1s、`renderedWith` 不含 Wav2Lip；`timeout`（`DEVFLOW_LIP_SYNC_TIMEOUT_MS=200`、fake timeout）同上且总耗时 <20s。
- `auto`：`lipSync.ready=false`（空模型目录）时不 spawn（计数 0）、job done、无失败尝试；`on` 同样空模型时 warn 回退。
- 缓存：同一项目/照片/音轨/参数连续两次 render（fake ok）：第一次计数 1，第二次计数不变、日志含 `口型同步缓存命中`；PATCH 项目文案/换音轨后计数 +1。

`tests/integration/settings-priority.test.mjs`：`PUT /api/settings` 保存新字段并持久化（重启/重新 bootstrap 仍在）；`PATCH /api/projects/:id` 设置/清除 `renderOverrides`（含 `null` 清除）；三种优先级通过 API 生效值断言；非法枚举返回 400 + `{message,error:{message}}`；`bootstrap.meta.enhancementOptions` 存在；`editor` 可写项目覆盖但不能 `PUT /api/settings`（403），`admin` 可保存（复用 `DEVFLOW_AUTH_MODE=users` 或现有 auth 夹具）。

- [ ] **Step 2: 跑失败测试确认红**

Run: `node --test tests/unit/enhancements.test.mjs tests/unit/lip-sync-cache.test.mjs tests/unit/observability.test.mjs tests/integration/lipsync-fallback.test.mjs tests/integration/settings-priority.test.mjs`
Expected: FAIL（模块/接口/字段不存在）。

- [ ] **Step 3: 实现设置/覆盖数据模型与 API**

- `database/migrations/0005_render_overrides.sql`：`ALTER TABLE projects ADD COLUMN render_overrides_json TEXT NOT NULL DEFAULT '{}';`。
- `enhancements.ts` 实现纯函数（含旧字段映射、`normalizeRenderOverrides` 丢弃非法键或抛出可被 server 转 400 的错误、`resolveRenderEnhancements` 仅 `project` 中存在的键（非 undefined/null）覆盖，`null` 清除）。
- `types.ts`/`settings.ts`/`store.ts` 接入；`server.ts` `PUT /api/settings` 对 `body.render` 用 `normalizeRenderEnhancements` 校验（无效返回 400），`PATCH /api/projects/:id` 处理 `body.renderOverrides`（其余字段照旧，更新后响应附带 `effectiveEnhancements`），`GET /api/projects/:id`、bootstrap 项目列表附带 `effectiveEnhancements`/`enhancementOptions`；注意 `project.renderOverrides` 在 `rowToProject` 缺省 `{}`，`updateProject` 序列化 `renderOverrides` → `render_overrides_json`。

- [ ] **Step 4: 实现 pipeline 口型分流、缓存、回退与耗时**

在 `pipeline.ts` 的 avatar 阶段前解析 `const enhancements = resolveRenderEnhancements(settings.render, project.renderOverrides).effective`：
1. `settings.digitalHuman.provider !== 'local'`：保持现有外部 driver 分支与 `warn` 回退（耗时计入 `lipSyncMs` 或保留 `avatarMs`，建议 `lipSyncMs`）。
2. 上传照片 && `enhancements.lipSync !== 'off'`：
   - 若 `auto` 且 `!(await lipSyncStatus()).ready` → `pushLog(job,'info','口型同步未就绪，自动跳过并回退静态角色：<message>')`，不 spawn；
   - 否则 `setStage(job,'口型同步',58)`，`t0=Date.now()`，`try { const res = await renderLipSync({imagePath:work/avatar.png,audioPath:track.wav,outPath:work/photo-lipsync.mp4,workDir:path.join(work,'lipsync'),duration:totalDuration,projectId:project.id,jobId:job.id,onProgress:m=>pushLog(job,'info',m)}) ; driverVideo=res.path; driverLabel='Wav2Lip 照片口型'; pushLog(job, res.cached?'info':'success', res.cached?'口型同步缓存命中（...）':'照片级口型合成完成（Wav2Lip，CPU）'); } catch (e) { pushLog(job,'warn',`口型同步失败，回退静态角色（code=${e.code??'runner_failed'}）：${e.message}`); } finally { timings.lipSyncMs = Date.now()-t0; }`。
3. 内置形象 && `enhancements.lipSync !== 'off'`：与 `avatarEngineStatus()` 做 `auto` 跳过/`on` 尝试；调用 `renderAvatarFrames`（保留 `noBlink`/`inkMouth` 对 `av_stick`）；成功 `avatarFramesDir`；失败/未就绪 `warn` 回退；耗时 `timings.avatarMs`。
4. `lipSync==='off'`：跳过 2/3，不调用 `lipSyncStatus`（避免任何权重哈希/进程），`driverVideo=null`、`avatarFramesDir=''`；静态渲染走现有 `renderVideo`。
- 在 `roundedTimings`/`logJson('job',{timings})` 增加 `lipSyncMs`、`storyboardMotionMs`（Task 4 使用，先初始化为 0 并输出若 >0）；`renderedWith` 更新；`maintenance.ts` 增加清理 `data/cache/lipsync/.tmp-*`。

- [ ] **Step 5: 跑绿单元/集成测试**

Run: `node --test tests/unit/enhancements.test.mjs tests/unit/lip-sync-cache.test.mjs tests/unit/observability.test.mjs tests/integration/lipsync-fallback.test.mjs tests/integration/settings-priority.test.mjs`
Expected: PASS。Commit split:
1. `feat(settings): render enhancement overrides, precedence and migration (T-46)`
2. `feat(lipsync): pipeline lip sync stage, cache, timeout fallback and timings (T-46)`
3. `test(lipsync): cover fallback modes, cache hits and settings precedence (T-46)`

---

### Task 4: T-48 分镜动效引擎与合成（手绘元素级 + 自定义基础动效）

**PRD / AC：** T-48（F3/F4/F5，AC5/AC6/AC7/AC8/AC9/AC10）；依赖 Task 3 的 effective 设置与 API。动效引擎选型见 ADR-0008。

**Files:**
- Create: `backend/src/motion-spec.ts`
- Create: `backend/src/storyboard-motion.ts`
- Create: `backend/engines/motion-engine.py`
- Modify: `backend/src/illustration.ts`（`RenderSpecItem.layers?`、分层渲染/资产读取；`ProjectIllustration` 规划扩展）
- Modify: `backend/engines/stick_illustration.py`（`Ctx.element()` 分层/标注拆层、20 场景元素分组、`--layers`/自检）
- Modify: `backend/src/motion.ts`（引擎指纹纳入 `motion-engine.py`/分层版本；缓存路径/清理兼容）
- Modify: `backend/src/media.ts`（`RenderIllustration.animated`、序列输入、bakedTransition、`renderVideo*`/`renderDriverVideo`）
- Modify: `backend/src/types.ts`（`ProjectIllustration` 增加 `kind?: StoryboardKind`、`template?: string`、`timeline?: MotionTimeline`、`preview*` 预留字段）
- Modify: `backend/src/pipeline.ts`（按 effective `motion` 规划/渲染分镜帧、回退、`storyboardMotionMs`、`分镜动画` 阶段/日志、`renderedWith`）
- Modify: `backend/src/maintenance.ts`（清理 `data/cache/storyboard-frames/.tmp-*`）
- Modify: `backend/src/server.ts`（插图重生成/创建按 effective `motion` 生成 timeline/资产；`/api/health` 增加 `motionEngine`、`storyboard` 状态）
- Test: `tests/unit/motion-spec.test.mjs`、`tests/unit/storyboard-motion.test.mjs`、`tests/unit/motion-engine.test.mjs`、`tests/unit/media-motion.test.mjs`；扩展 `tests/unit/stick-engine.test.mjs`、`tests/unit/observability.test.mjs`

**Interfaces:**
- Consumes: `RenderEnhancements`/`resolveRenderEnhancements`、`renderIllustrations`/`illustrationSize`/`SCENES`/`applySavedIllustrations`、`ensureMotionCache`/`MOTION_FRAMES`、`mediaFontFiles()`/CJK 字体路径、`runFfmpeg`/`filterScript`、`TimingBreakdown`。
- Produces:
  - `MotionTimeline`/`MotionElementBase`/`StoryboardKind`/`ElementAnimation`/`ShotTransition` 等（设计 §6.2）；`sentenceSegments(text,duration): {text,start,end}[]`；`safeArea(ratio,resolution)`；`wrapElementText(text,{width,height,fontScale,maxLines}): string[]`；`validateTimeline(timeline) : {ok,issues}`；`motionTimelineKey(timeline, engineHash)`；`motionSeed(...)`；`resolveMotionStyle(style,kind)`。
  - `planMotionTimeline(input: { project: Project; illustration: ProjectIllustration; timing: ShotTiming; effective: RenderEnhancements; layers?: LayerAssetManifest }): Promise<MotionTimeline>`（手绘/custom；PPT 由 Task 5 接入）。
  - `renderStoryboardMotion(input: { projectId:string; shotId:string; timeline:MotionTimeline; layersDir?:string; width:number; height:number; fps:25; timeoutMs?:number; cacheRoot?:string; runEngine?:typeof spawnMotionEngine }): Promise<{ key:string; dir:string; frames:number; fps:number; cached:boolean; durationMs:number }>`；默认缓存 `DATA_DIR/cache/storyboard-frames/<key>/`；`spawnMotionEngine` 默认 spawn `python3 backend/engines/motion-engine.py`。
  - `motion-engine.py` CLI：`--timeline <json> --layers-dir <dir> --out-dir <dir> --width <w> --height <h> --fps 25 --font-file <path> [--frames-only]`；输出 `frame-00001.png...` + `meta.json`；退出 0 成功、非 0 错误。
  - `RenderIllustration.animated?: { dir:string; frames:number; fps:number; bakedTransition:boolean }`；将 `media.ts` 现有内部函数 `illustrationArgs(items, duration, rel)`、`illustrationChain(items, fps, startLabel)` 导出（不改变行为）供 `media-motion.test.mjs` 断言。
  - `ProjectIllustration` 新字段：`kind?: StoryboardKind`（缺省按 `hand-drawn`）、`template?`、`timeline?: MotionTimeline`、`previewUrl?`/`previewStatus?`/`previewDurationMs?`/`previewVersion?`；`media/projects/<id>/motion-<shotId>.json` 同步写出时间轴供导出审计。

- [ ] **Step 1: 写失败测试（时间轴/安全区/时序/引擎/缓存/媒体/分层）**

`tests/unit/motion-spec.test.mjs`：
```js
test('safe areas match media.ts title/PiP/subtitle zones', () => {
  const a = safeArea('9:16', '1080p');
  assert.equal(a.canvas.width, 1080); assert.equal(a.canvas.height, 1920);
  assert.equal(a.subtitle.y, 1560); // 1920 - 360
  assert.ok(a.pip.x <= 1080 - 216 - 30); // 0.20*1080=216, margin=round(.028*1080)=30
  assert.equal(a.title.right, titleLayout('9:16', '1080p').right);
});
test('validateTimeline rejects text/element intruding title, PiP and subtitle bands', () => { /* 构造 overlay 元素与各安全区相交 → issues 含 code 'safe_area_overlap'/'text_overflow' */ });
test('element timings keep 0.15-0.4s stagger, <=1.0s key alignment and >=1.2s hold', () => {
  const segs = sentenceSegments('第一步，先写目标。第二步，再做小样。第三步，复盘。', 9);
  const timings = buildElementTimings([{ id:'step-1', key:true }, { id:'step-2', key:true }, { id:'step-3', key:true }], segs, { start: 0.9, end: 8.8, level:'rich' });
  // 断言相邻组 stagger 在 [0.15, 0.40]；每个 key 的 at 与对应 seg.start 偏差 ≤ 1.0；hold ≥ 1.2
});
test('same seed produces identical timeline; labels/seed/style change cache key', () => {
  assert.deepEqual(planMotionTimeline(sameInput), planMotionTimeline(sameInput));
  assert.notEqual(motionTimelineKey(t1), motionTimelineKey(t2WithDifferentSeed));
});
test('long Chinese/English/number text wraps and truncates within box', () => { /* 断言每行宽 <= width、行数<=maxLines、末尾省略号、无溢出 */ });
```
扩展 `tests/unit/stick-engine.test.mjs`：
```js
test('every hand-drawn scene exposes at least two non-character element layers', () => {
  // 对 20 个公开 scene 调 `stick_illustration.py --spec`（含 layers:true）
  // 断言 elements.json 存在、过滤 kind!=='character' 数量 >=2、每个 PNG 尺寸>0、同参数两次输出哈希一致、旧 --check 仍 ok:true
});
```
`tests/unit/motion-engine.test.mjs`（Python/Pillow 不可用则 skip）：用固定小画布 timeline（title + 2 cards + count-up + arrow-draw + highlight + wipe 入场）运行 `motion-engine.py`，断言帧数 = `round(duration*25)`、首/中/末帧 sha256 不同、入场过渡帧含 alpha<255 且稳定期 alpha=255、同 timeline 两次运行输出哈希一致、非法 timeline 退出非零且不留半成品。
`tests/unit/storyboard-motion.test.mjs`：注入 fake `runEngine` 写帧/meta 并计数；同 timeline 二次命中缓存（计数不增、`cached=true`）；改 seed/labels/style 未命中（计数增）；引擎抛错清理 `.tmp-*` 且无正式缓存目录；`motion='off'` 不调用引擎；`custom` timeline 含 Ken Burns + 过渡、`basic` 少于 `rich` 效果。
`tests/unit/media-motion.test.mjs`：测试导出的参数/滤镜助手：带 `animated` 的插图生成 `-framerate 25 -start_number 1 -i <dir>/frame-%05d.png`；`bakedTransition=true` 时不追加 FFmpeg fade，静态/未烘焙路径保持旧 fade；`renderVideoSegmented`/`renderDriverVideo` 共用助手。

- [ ] **Step 2: 跑失败测试确认红**

Run: `node --test tests/unit/motion-spec.test.mjs tests/unit/storyboard-motion.test.mjs tests/unit/motion-engine.test.mjs tests/unit/media-motion.test.mjs tests/unit/stick-engine.test.mjs`
Expected: FAIL（模块/分层/引擎/类型不存在）。

- [ ] **Step 3: 实现手绘分层与 manifest（`stick_illustration.py`/`illustration.ts`）**

- 扩展 `Ctx`：新增 `self.layers=[]`, `self.current_layer`, `begin_element(id, kind='prop', bbox=None)`/`end_element()`；绘制时若在元素层内，写入独立 RGBA 透明画布并在结束时裁切 bbox 存 `<out>.layers/<safe-id>.png`；`ctx.ann` 在分层模式改为自动生成 `label-<i>` 元素层并保留原有文本/框信息；`hide_character` 仍写底板和 `.rig.json`；`render_one` 增加 `layers` 字段，写 `<out>.elements.json`：`{version:1, scene, base:{file,width,height}, elements:[{id,kind,file,x,y,w,h,text?,labelIndex?}]}`；`run_check()` 增加 `layers`/`elements` 自检（20 场景 ≥2 非角色层、确定性）。
- 修改 `illustration.ts`：`RenderSpecItem` 增加 `layers?: boolean`；新增 `renderIllustrationLayers(specs)` 调用引擎并读取 `.elements.json`；保留 `renderIllustrations()` 原行为（旧测试/旧缓存兼容）；为 20 场景在 TS 侧补充元素默认动画映射（`SCENE_ELEMENT_ANIMATIONS`：如 `steps.stairs → wipe`、`chart.curve → path-draw`、`target.target → pulse`、`door.arrow → arrow-draw` 等，写全 20 场景并在单测校验覆盖）。

- [ ] **Step 4: 实现 `motion-spec.ts` 与 `storyboard-motion.ts`**

- `motion-spec.ts` 实现 §6.2 纯函数：`sentenceSegments`（按标点与字权切分并保证每段 ≥0.4s）、`buildElementTimings`（按组分配：同组 stagger 0.15–0.4s、key 对齐句子起点 ±1.0s、hold≥1.2s、窗口不足时合并/减少次要元素并记 issue）、`safeArea`/`wrapElementText`/`validateTimeline`（元素数量 ≤60、安全区、文本/边界、hold/stagger、枚举）、`resolveMotionStyle`、`motionSeed`、`motionTimelineKey`。
- `storyboard-motion.ts`：`planMotionTimeline`（hand-drawn 从分层 manifest 生成 background/character/element 元素并按 style/level 赋动画；custom 生成单一背景图 + Ken Burns + transition；`motion='off'` 返回 null 并让调用方走静态）；`renderStoryboardMotion`（缓存校验/临时目录/字体传递/spawn 引擎/超时/atomic rename；使用 `createProbeCache` 或 in-flight Map 合并同 key）；`spawnMotionEngine` 使用 `spawn(python, [script, ...])`，timeout 默认 60s/镜，stderr 截断；失败清理 `.tmp-*`。
- 将 `motion-engine.py` 按设计 §6.2/ADR-0008 实现：读 timeline/layers/字体；逐帧合成背景、图片层（含 alpha/bbox/变换）、文本层（`textLines`）、形状/徽标/指标（count-up 按 progress 数字插值）、箭头/路径（按 progress 擦除/绘制）；应用入场/强调/退场动画与窗口入场/退场 transition（RGBA alpha 烘焙）；写 `frame-%05d.png` + `meta.json`（帧数/key/timeline 校验和）；输入校验失败退出 2，不写半成品。
- 更新 `motion.ts` `engineFingerprint()` 包含 `motion-engine.py` 与 `stick_illustration.py` 源哈希（并保持旧测试 `motion-cache.test.mjs` 通过）。

- [ ] **Step 5: 接入 `media.ts` 与 `pipeline.ts`，跑绿并验证合成**

- `media.ts`：`RenderIllustration` 加 `animated`；`illustrationInputs`/`illustrationArgs` 支持序列输入；`illustrationChain` 支持 `bakedTransition`（无 FFmpeg fade）与静态旧路径；`renderVideo`/`renderVideoSegmented`/`renderDriverVideo` 透传 `animated`；实现/导出测试助手。保持 `filterScript` FFmpeg 5.1 兼容；分段渲染的插图段也支持 `animated`（按全局帧偏移取序列或由同一帧目录生成，确保时间轴正确）。
- `pipeline.ts`：在插图规划/渲染阶段，根据 effective `motion`：
  - `off`：跳过新引擎与角色动作条，保留现有静态插图路径，`storyboardMotionMs=0`。
  - `basic|rich`：对手绘/自定义分镜创建 timeline（`planMotionTimeline`），调用 `renderStoryboardMotion`，把返回 `{dir,frames,fps,bakedTransition:true}` 填入 `inserts` 的 `animated`；`file` 仍指向首帧/静态海报用于回退/缩略图；`ProjectIllustration.kind/timeline` 写入 `media.illustrations`（同时写 `motion-<shotId>.json`）；单镜失败 `warn` 回退静态 `file`；整阶段 `try/catch` 失败回退旧静态插图流程（不阻断出片）。`setStage(job,'分镜动画',60.5)`、`timings.storyboardMotionMs = Date.now()-t0`、日志 `分镜动效已生成（N 镜，缓存命中 M 镜，风格 X）`；`renderedWith` 追加 `分镜动效`/`自定义图动效`/`PPT 风分镜`。
  - `server.ts`：`POST /api/projects/:id/illustrations` 与创建项目时按 effective `motion` 生成/保留 timeline+静态预览；`GET /api/health` 增加 `motionEngine`（探测 `motion-engine.py` 存在 + Python/PIL 可用，TTL 缓存）与 `storyboard`（ready/templates 预留，Task 5 填模板）。
- `maintenance.ts`：清理 `data/cache/storyboard-frames/.tmp-*`。

- [ ] **Step 6: 验证与提交**

Run:
```bash
node scripts/check.mjs
node --test tests/unit/motion-spec.test.mjs tests/unit/storyboard-motion.test.mjs tests/unit/motion-engine.test.mjs tests/unit/media-motion.test.mjs tests/unit/stick-engine.test.mjs tests/unit/motion-cache.test.mjs tests/unit/observability.test.mjs
# 可选真实合成烟测（有 ffmpeg/python 时）：
E2E=1 node --test tests/e2e/*.test.mjs
```
Expected: PASS；`stick-engine` 20 场景 layers 自检通过；`motion-engine` 确定性/效果帧差通过；现有 `motion-cache` 与 E2E 不回归。
Commit split:
1. `feat(illustration): layered hand-drawn elements and manifests (T-48)`
2. `feat(motion): timeline spec, safe areas, text wrap and timing rules (T-48)`
3. `feat(motion): self-owned PIL/numpy motion engine and frame cache (T-48)`
4. `feat(media): animated illustration frame sequences in FFmpeg render paths (T-48)`
5. `feat(pipeline): storyboard motion stage, custom basic motion and off fallback (T-48)`

---

### Task 5: T-51 内置 PPT 风结构化分镜生成（F8）

**PRD / AC：** T-51（F8/F5，AC6/AC7/AC12）；依赖 Task 4 的 `MotionTimeline`/引擎/媒体合成。

**Files:**
- Create: `backend/src/ppt-storyboard.ts`
- Modify: `backend/src/illustration.ts`（规划钩子 `withPptStoryboards`，保留手绘回退/保存覆盖/custom 优先）
- Modify: `backend/src/server.ts`（`GET /api/illustrations` 返回 `templates`；创建/重生成插图按 effective `pptStoryboard` 执行；`meta` 暴露 PPT 模板；`/api/health.storyboard.templates`）
- Modify: `backend/src/pipeline.ts`（渲染时按当前 effective `pptStoryboard` 确保 PPT 分镜存在/回退手绘，PPT 时间轴走 Task 4 渲染/缓存）
- Modify: `frontend/public/js/views/project/illustrations.js`（显示 PPT 模板名/kind 标记；详见 Task 6 的完整 UI）
- Test: `tests/unit/ppt-storyboard.test.mjs`、`tests/integration/ppt-storyboard.test.mjs`；扩展 `tests/e2e/storyboard-motion.test.mjs`（或新增 opt-in E2E）

**Interfaces:**
- Consumes: `MotionTimeline`/`safeArea`/`wrapElementText`/`validateTimeline`/`sentenceSegments`/`buildElementTimings`（Task 4）；`planIllustrations`/`attachIllustrations`/`applySavedIllustrations`（`illustration.ts`）；`resolveRenderEnhancements`（Task 3）。
- Produces:
  - `export const PPT_TEMPLATES = [{ id:'ppt-steps', name:'流程步骤' }, { id:'ppt-compare-cards', name:'要点卡片/对比' }] as const;`
  - `export function scorePptTemplate(shot: Shot): { template: 'ppt-steps' | 'ppt-compare-cards'; score: number; signals: string[] };`
  - `export function planPptStoryboard(project: Project, shot: Shot, timing: ShotTiming, options: { style: MotionStyle; motionLevel: MotionLevel; seed: number }): { kind:'ppt-steps'|'ppt-compare-cards'; template; labels: string[]; timeline: MotionTimeline; reason: string } | null;`
  - `export function selectPptShots(project: Project, timings: ShotTiming[], options: { enabled: boolean; max?: number; excludeCustomShotIds?: string[] }): Array<{ shotId: string; template: 'ppt-steps' | 'ppt-compare-cards'; reason: string }>;`
  - `export function withPptStoryboards(plans: PlanItem[], project: Project, timings: ShotTiming[], options: { enabled: boolean; style: MotionStyle; motionLevel: MotionLevel }): PlanItem[];`
  - 输出 `ProjectIllustration` 字段：`kind: 'ppt-steps' | 'ppt-compare-cards'`、`template`、`reason`（命中信号/降级说明）、`sceneName`（模板中文名）、`labels`、`url`（最终帧/静态预览 PNG）、`timeline`；PPT 元素独立层：标题/眉题、卡片（背景/边框）、编号/徽标、要点文本、箭头/连线、指标数字（count-up）或标签、页脚。

- [ ] **Step 1: 写失败测试**

`tests/unit/ppt-storyboard.test.mjs`：
```js
test('step-like shot maps to ppt-steps; contrast shot maps to ppt-compare-cards', () => {
  const stepsShot = { id:'shot_1', purpose:'方法', text:'第一步，先把目标写清楚。第二步，再做一个小样。第三步，复盘再放大。', visual:'', seconds:8 };
  const compareShot = { id:'shot_2', purpose:'案例', text:'有人靠日更涨粉，但多数人输在没复盘；一边是持续产出，一边是每次重来。', visual:'', seconds:8 };
  assert.equal(scorePptTemplate(stepsShot).template, 'ppt-steps');
  assert.equal(scorePptTemplate(compareShot).template, 'ppt-compare-cards');
});
test('both templates emit layered elements with safe area and wrap guards', () => { /* 9:16/16:9/1:1 × 720p/1080p：validateTimeline(timeline).ok===true；元素含标题/卡片/编号或箭头/页脚；长文本 textLines 不溢出；无元素侵入 title/PiP/subtitle */ });
test('planPptStoryboard is deterministic and rich has stagger/count-up/underline effects', () => { /* 同 seed 两次 timeline 深度相等；rich 含 count-up/path-draw/highlight/underline 等 ≥3 种，basic 只含 fade/slide 类 */ });
test('selection ensures at least one PPT storyboard for 30s/60s scripts with suitable shots, off falls back hand-drawn', () => { /* generateScript 30s/60s 项目：enabled true 至少 1 镜；enabled false 0 镜全部 hand-drawn；custom 上传镜不被替换 */ });
```
`tests/integration/ppt-storyboard.test.mjs`：启动真实 server（临时数据目录，关闭 auth），`POST /api/projects`（脚本含步骤+对比镜头）→ `project.media.illustrations` 含 `kind='ppt-steps'` 与/或 `ppt-compare-cards` 且 `timeline` 合法；`GET /api/illustrations` 含 `templates` 两项；`PATCH /api/projects/:id` 设 `renderOverrides:{pptStoryboard:false}` → `POST /api/projects/:id/illustrations` 重生成后全部 `kind` 为 `hand-drawn`（或无 PPT）；`custom` 上传图仍 `custom:true` 优先。`tests/e2e/storyboard-motion.test.mjs`（`E2E=1`）：30s 样例（≥3 镜含 1 手绘 + 1 PPT）真实渲染 job done、媒体含 timeline、`renderedWith` 含 PPT/分镜动效、mp4 可探测时长 > 10s。

- [ ] **Step 2: 跑失败测试确认红**

Run: `node --test tests/unit/ppt-storyboard.test.mjs tests/integration/ppt-storyboard.test.mjs`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 PPT 分类/生成器与版式**

- `ppt-storyboard.ts`：
  - 分类：`scorePptTemplate` 按设计 §6.6 关键词/purpose 计分；空/过短文本不强行生成 PPT（返回 score 0/null），防止坏版式。
  - 文本抽取：`extractSteps(text)`（序号/第一步…/先…再…/句读切分，产出 2–5 条 `{title,detail}`）；`extractCompare(text)`（按 `但/而/一边…一边/不是…而是/；/，` 等切两边，产出 2 张卡片 × 2–4 条；不足时用短句补齐并截断）；输出经 `wrapElementText` 计算 `textLines`，任何溢出截断/省略并记录 `reason`。
  - 版式：
    - `ppt-steps`：顶部标题/眉题（位于标题安全区下方）、中间 2–5 张编号步骤卡片（竖排/横排随画幅自适应；卡片含编号圆/矩形、步骤标题、说明文本），卡片间连接线/箭头（`path-draw`/`arrow-draw`），页脚标签；元素 bbox 全部位于 contentSafe（排除标题/PiP/字幕安全区）；rich 模式下卡片按句错峰 `slide-up/fade`，编号/箭头 `path-draw`，标题 `wipe`，重点词 `highlight`/`underline`，数字 `count-up`；basic 仅卡片 `fade/slide`。
    - `ppt-compare-cards`：标题/眉题、左右或上下 2 张对比卡片（各带 badge/标题 + 2–4 条要点，文本已 wrap）、中间分隔/箭头、指标数字（若有数字则 `count-up`）或高亮标签、页脚；坐标按画幅自适应并避开安全区。
  - `planPptStoryboard` 根据 `template` 生成基础元素与 `buildElementTimings`（按 `sentenceSegments` 分配，seed 确定性）；`selectPptShots` 按分数取前 N（默认最多 2/片且至少 1 个当存在合适镜头；排除 `custom` 镜头和已保存手绘自定义覆盖？用户保存的覆盖按 `applySavedIllustrations` 优先）；`withPptStoryboards` 将选中的手绘 plan 替换为 PPT plan，未选中保留手绘。
- `illustration.ts`：在 `planIllustrations()`/`attachIllustrations()` 出口调用 `withPptStoryboards`（受 `settings.render.pptStoryboard`/effective 与 `motion` 控制；`motion='off'` 时按既有静态流程回退手绘/自定义，不生成 PPT 新版式；`pptStoryboard=false` 回退手绘）；`buildPptPreviewPng` 用 `motion-engine.py` 输出最终帧（或首帧/完整帧）到 `media/projects/<id>` 作为 `url`；渲染时（pipeline）按当前 effective 重新解析（旧项目/开关切换在重渲染生效）：`motion!=='off'` 且 `pptStoryboard=true` 且无 PPT/被关闭后重新开启 → 按规则生成/替换；否则回退手绘 plans。
- `server.ts`：`GET /api/illustrations` 返回 `templates: PPT_TEMPLATES`（保留 `scenes`/`engine` 字段兼容）；`bootstrap.meta` 暴露 `pptTemplates`；`/api/health.storyboard.templates = PPT_TEMPLATES.map(t=>t.id)`；`POST /api/projects/:id/illustrations` 重绘时遵守 effective `pptStoryboard`（单镜 `{shotId, scene}` 仍走手绘单镜，不破坏现有测试）。

- [ ] **Step 4: 跑绿单测/集成测试与提交**

Run: `node --test tests/unit/ppt-storyboard.test.mjs tests/integration/ppt-storyboard.test.mjs tests/unit/motion-spec.test.mjs tests/unit/storyboard-motion.test.mjs`
Expected: PASS。Commit split:
1. `feat(ppt): structured PPT storyboard templates and classification (T-51)`
2. `feat(ppt): planning hook, preview assets, switch fallback and API catalogue (T-51)`
3. `test(ppt): layout/safe-area/toggle coverage and integration render (T-51)`

---

### Task 6: T-49 设置/状态/预览（P1）/前端与浏览器冒烟

**PRD / AC：** T-49（F5/F6，AC10/AC13 P1 可延后）；依赖 Task 3 后端设置 API、Task 4/5 分镜数据；预览按钮/接口预留，P0 不交付预览播放器（验收报告列为已知差距）。

**Files:**
- Modify: `frontend/public/js/views/settings.js`（新增「口型同步与分镜动效」区块：`lipSync`、`motion`、`motionStyle`、`pptStoryboard` 控件 + `health.lipSync/animation/motionEngine/storyboard` 就绪/降级状态 badge；保存 payload 写入 `render` 新字段；`recheck` 刷新状态）
- Modify: `frontend/public/js/views/project/settings-modal.js`（项目级覆盖控件，默认「继承全局」= `null`，选项含开/关/自动、关/基础/丰富、auto/business/sketch、PPT 开关；显示当前生效值与来源；保存 `renderOverrides`）
- Modify: `frontend/public/js/views/project.js`（项目信息/侧栏显示当前生效的 lipSync/motion/motionStyle/pptStoryboard 与就绪/降级状态）
- Modify: `frontend/public/js/views/project/illustrations.js`（显示 `kind/template`（手绘/PPT 流程步骤/要点卡片/自定义）、timeline 效果摘要；`previewUrl` 存在时显示预览按钮，P0 无预览不渲染假按钮）
- Modify: `frontend/public/js/api.js`（预留 `motionPreview(projectId, shotId)` 调 `POST /api/projects/:id/shots/:shotId/motion-preview`，P0 不调用；不新增运行时依赖）
- Modify: `backend/src/server.ts`（`bootstrapPayload` 的 capabilities/meta/effective 字段对齐前端；若实现 P1 预览才注册预览路由，P0 不注册但文档/字段预留）
- Test: `tests/unit/project-panes.test.mjs`（更新/新增断言）、`tests/browser/ui-smoke.mjs`（现有 17 项 + 新增设置/状态/优先级/项目页断言；总项数与最终 `docs/07-test-plan.md` 一致）

**Interfaces:**
- Consumes: Task 3 `GET /api/bootstrap`/`settings`、`PUT /api/settings`、`PATCH /api/projects/:id`、`effectiveEnhancements`、`meta.enhancementOptions`；Task 4/5 `health.motionEngine/storyboard`、`ProjectIllustration.kind/template/timeline/preview*`。
- Produces:
  - 全局设置页控件选择器/字段：`[data-setting="lipSync"]`、`[data-setting="motion"]`、`[data-setting="motionStyle"]`、`data-toggle="pptStoryboard"`（或现有 `#set-*` 风格，保持 `settings.js` 现有 save payload 结构兼容）；项目级控件 `id="ps-lipSync"`/`ps-motion`/`ps-motionStyle`/`ps-ppt`（含 `<option value="inherit">继承全局</option>`）；状态展示文案含 `就绪/未就绪/降级` 与 `health.lipSync.message`。
  - 浏览器冒烟新增检查：设置页显示四开关与状态；切换并保存 `motion='basic'`/`pptStoryboard=false` 后刷新仍保持且 `boot.settings.render` 值正确；项目设置保存显式覆盖（如全局关+项目开）后刷新/重新拉取 `effectiveEnhancements` 生效；项目详情显示状态/生效值；无 console error。
  - 预览 P1：字段/接口按设计 §6.7 预留；P0 不实现路由/播放器；`tests/` 不伪造预览功能。

- [ ] **Step 1: 写失败测试/断言**

`tests/unit/project-panes.test.mjs` 更新 fixture 加入 `renderOverrides`/`effectiveEnhancements`/`kind/template`，断言：
```js
const illus = illustrationPane({ ...project, media: { illustrations: [{ ...baseIllus, kind: 'ppt-steps', template: 'ppt-steps', sceneName: '流程步骤' }] } });
assert.match(illus, /流程步骤|PPT/);
```
`tests/browser/ui-smoke.mjs` 新增检查（现有 17 项编号后追加）：①设置页包含口型/动效/风格/PPT 四个控件与状态；②保存全局 `motion="basic"`、`pptStoryboard=false` 后刷新仍保持（`/api/bootstrap.settings.render` 断言）；③在项目设置弹窗选择「继承全局」显示生效值，切为项目显式 `lipSync="off"` 后保存并刷新项目详情可见；④项目页显示生效设置与就绪/降级状态；⑤（若 P1 实现）预览播放；P0 断言无未处理 console error 且既有 17 项全过。

- [ ] **Step 2: 跑失败冒烟/单测确认红**

Run: `node --test tests/unit/project-panes.test.mjs`；冒烟按 `docs/07-test-plan.md` 启动 headless 浏览器后 `node tests/browser/ui-smoke.mjs http://127.0.0.1:8787 9333`
Expected: FAIL（控件/文本缺失）。

- [ ] **Step 3: 实现设置页、项目设置弹窗与状态展示**

- `settings.js`：在现有 `settings-grid` 加卡片；渲染 `settings.render.lipSync/motion/motionStyle/pptStoryboard` 当前值；badge 取 `health.lipSync?.ready`、`health.animation?.ready`、`health.motionEngine?.ready`、`health.storyboard?.ready` 与 `message`；`toggles` 增加 `pptStoryboard`；保存 payload 的 `render` 加四字段（保留旧字段如 `illustrationMotion` 同步值或仅新字段由后端 normalize 同步）；不改变现有保存/CSRF 逻辑。
- `settings-modal.js`：读取 `project.renderOverrides || {}` 与 `project.effectiveEnhancements`；加四个字段（`inherit` + 枚举值），显式覆盖发送对应值、inherit 发送 `null`；保存调用 `api.updateProject(id,{renderOverrides: patch})`；显示每个字段当前生效来源（项目/全局/默认）。
- `project.js`：在侧栏/头部新增生效值与就绪状态行，使用 `project.effectiveEnhancements` 与 `boot.health.*`；`rerenderTabs`/刷新后保持一致。
- `illustrations.js`：显示 `kind`→中文名（手绘/PPT 流程步骤/PPT 要点卡片/自定义）；`custom` 仍显示自定义 badge；`timeline` 若存在显示元素动效数量/风格（只读）；`previewUrl` 仅当存在时渲染播放器按钮。
- `api.js` 增加 `motionPreview` 辅助函数（P0 不调用）。
- 若时间允许实现 P1 预览：在 `storyboard-motion.ts`/`preview` 实现 `renderShotPreview` 与 `server.ts` 路由/项目页播放器；否则保持预留并在 T-50 验收报告列为已知差距。

- [ ] **Step 4: 跑绿单测与浏览器冒烟**

Run:
```bash
node --test tests/unit/project-panes.test.mjs tests/integration/settings-priority.test.mjs
node tests/browser/ui-smoke.mjs http://127.0.0.1:8787 9333
```
Expected: PASS（原有 17 项 + 新增设置/状态断言全部 PASS，无 console error；若 P1 未做则记录已知差距）。
Commit split:
1. `feat(ui): global lip sync and motion settings with readiness status (T-49)`
2. `feat(ui): project-level enhancement overrides and effective display (T-49)`
3. `feat(ui): storyboard kind/timeline display and preview hooks; browser smoke assertions (T-49)`

---

### Task 7: T-50 文档、全量回归、真实 30/60 秒性能、上线与验收

**PRD / AC：** T-50（F7，AC1–AC15）；依赖 Task 1–6 全部完成。本任务不新增业务逻辑；发现缺陷必须先补失败测试再修复。

**Files:**
- Modify: `docs/02-architecture.md`（新模块、流水线、缓存、动效引擎、权限/健康状态）
- Modify: `docs/03-database-design.md`（迁移 0005 `render_overrides_json`、`media_json` 新字段/timeline）
- Modify: `docs/04-api-design.md`（设置字段/优先级、项目 PATCH/effective、health/bootstrap 新状态、错误契约、P1 预览接口预留）
- Modify: `docs/07-test-plan.md`（新增测试清单/命令/真实权重验证边界/冒烟项数）
- Modify: `docs/10-commercial-readiness.md`、`docs/13-stream-submission/04-third-party-licenses.md`、`THIRD_PARTY_NOTICES.md`（Wav2Lip 非商用已知差距、依赖/许可/替换路径）
- Modify: `docs/06-task-list.md`（T-45…T-51 状态与可执行验证记录；不改 PRD）
- Modify: `deploy.sh`（如 T-45 未完成）：license 文件校验清单覆盖新增许可文本、部署后健康/状态/模型校验
- Create: `docs/reports/test/2026-12-21-lipsync-storyboard-test.md`
- Create: `docs/reports/code-review/2026-12-21-lipsync-storyboard-review.md`
- Create: `docs/reports/acceptance/2026-12-21-lipsync-storyboard-acceptance.md`（或按现有 `docs/reports/acceptance/` 命名）

**Interfaces:**
- Consumes: 全部实现与测试；`deploy.sh`（cf.codit.top `deploy_repo` / 线上部署流程）；8 核 CPU 服务器/真实上传照片+中文脚本样例；权重挂载卷 `data/models/wav2lip-onnx-hq/`；无头浏览器 CDP 9333。
- Produces: 测试/性能/评审/验收报告与真实运行证据（命令原始输出、job 日志、帧/截图路径、耗时、df、sha256、部署 job id），任务列表状态更新。

- [ ] **Step 1: 非实现者代码复审与问题修复**

由未参与实现的评审者按任务 diff/提交逐项检查：接口契约一致性、安全区/时序/文本溢出、缓存原子写入与并发、超时/取消清理、旧设置映射/迁移、权限/CSRF、无未授权上游代码/权重入库。发现问题→先写失败测试→修复→回归→记录到 `docs/reports/code-review/2026-12-21-lipsync-storyboard-review.md`。

- [ ] **Step 2: 全量静态/单元/集成/E2E/冒烟回归**

Run（记录原始输出到测试报告）：
```bash
node scripts/check.mjs
node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
E2E=1 node --test "tests/e2e/*.test.mjs"
# headless 浏览器启动后：
node tests/browser/ui-smoke.mjs http://127.0.0.1:8787 9333
```
Expected: `check` 全绿；unit+integration 全绿；30s E2E 通过；浏览器冒烟原 17 项 + 新增断言全过、无 console error。任何失败先补测试修复再记录；不伪造结果。

- [ ] **Step 3: 30 秒 / 60 秒真实渲染性能与 AC 证据**

在 8 核 CPU 服务器（生产同构镜像 + `data/models/wav2lip-onnx-hq` 权重）用真实上传正脸照片 + 中文 30s/60s 脚本创建项目并渲染（开启口型 + 分镜动效 + PPT），记录：
- job 日志阶段、`耗时分解`（含 `口型同步`/`分镜动画`）、总耗时：**30s E2E ≤12 分钟、60s ≤25 分钟**；口型阶段 30s ≤10 分钟；失败/超时回退阈值 20 分钟已通过单测/集成验证；
- 抽帧/截图证据：30s 成片抽 ≥6 帧覆盖不同语音片段（与语音同步/嘴型开合、PiP/全屏、无脸/旋转回退样例）；内置手绘分镜每镜 ≥2 元素动效、≥3 类效果（入场/强调/绘制/转场）+ 时间轴导出 JSON；PPT 两类版式（`ppt-steps`、`ppt-compare-cards`）真实渲染抽帧、文本不溢出、安全区不遮挡；
- 缓存/可复现：同项目/同素材同 seed 两次渲染关键帧/时间轴一致、第二次缓存命中（日志证据）；关闭开关（lipSync/motion/pptStoryboard）成片可播且与静态路径等价/无额外阶段耗时；
- 健康状态：`/api/health` 200 `ok:true`，`lipSync/animation/motionEngine/storyboard` 字段；空模型目录降级测试；`/api/bootstrap` 含设置/能力/生效值；
- 资源：`df -h` 可用 ≥10GB，权重 sha256 校验通过、未入 git，镜像/依赖体积记录；把真实结果写入 `docs/reports/test/2026-12-21-lipsync-storyboard-test.md`。

- [ ] **Step 4: 部署上线与线上验证**

使用仓库 `deploy.sh` 经 `cf.codit.top` 的 `deploy_repo`（或等价发布流程）构建/上线新镜像并确认：
- 构建阶段依赖安装/import 断言/许可证校验/权重校验（服务运行时离线）；
- 健康检查 200、`/api/health` 新字段、`/api/bootstrap`、静态资源/登录/权限（users 模式）；`deploy.sh` 输出（hybrid→users 验证、license files 计数、ops/perf）记录到报告；
- 上线后真实项目渲染 30s 样例可播/抽帧；若失败按部署回滚机制回滚并记录；记录部署 job id/时间/commit。

- [ ] **Step 5: 产品验收与文档收尾**

- 产品经理按 PRD AC1–AC15 实跑/核对（提供抽帧/截图/时间轴/耗时证据、已知差距：P1 预览若未交付、Wav2Lip 许可仅内测/演示）；形成 Go/No-Go 与已知差距清单写入 `docs/reports/acceptance/2026-12-21-lipsync-storyboard-acceptance.md`，更新 `docs/06-task-list.md` T-45…T-51 状态/验证与 `docs/10`/`docs/13`。
- 确认 `git status` 无 `data/`、`.tools/`、权重、日志入库。
- Run: `node scripts/check.mjs`（文档/脚本最终提交前复跑）；提交并推送 `origin/main`。Commit split:
  1. `docs: design, ADR and implementation notes for avatar/storyboard (T-50)`
  2. `test: record full regression, 30s/60s perf and deployment evidence (T-50)`
  3. `docs: acceptance report and task-list/license updates (T-50)`
