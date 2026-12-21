# Wav2Lip 嘴部偏色热修报告（2026-12-21 深夜 / 2026-12-22 凌晨）

- **范围**：仅修复 Wav2Lip 生成下半脸/嘴部紫/黄绿偏色；独立热修分支基于线上 `hotfix/underline-6c354e9`（head `e434b82`），**未夹带 main `63cd238`/T-50b 批次**；main/T-50b 继续冻结未部署。为让部署通过，仅附带已修复的 `deploy.sh` + `scripts/ops/offsite-backup.mjs` + `tests/unit/ops.test.mjs`（来自 main `8d57a0f`，不涉及 T-50b 功能）。
- **分支**：`hotfix/wav2lip-color-e434b82`
  - 最终修复代码提交：`00a03e3`（`fix(lipsync): feed full face before masked in BGR (correct Wav2Lip color hotfix)`）
  - 当前分支 head：`8220110`（仅线上复核脚本微调，不改应用推理代码）
  - 部署使用 ref `hotfix/wav2lip-color-e434b82` + `scripts/ops/deploy-d1.sh`
- **状态**：线上容器已部署最终修复镜像（image `sha256:ccb53005ffb0795a02c8cf89f9476d4d3350e43d9956c37142dfafd999cb1d8d`），容器 healthy、health 200、migrations=5、deps/6 权重 OK。PM 在 `2026-12-21T18:10:40Z` 自行开始最终版重渲（`prj_119a022d28` status=rendering），期间无任何额外部署/重启/容器操作；main/T-50b 仍未部署。

## 1. 真实模型契约与根因

### 1.1 上游/模型输入输出契约

- 只读核对上游 `instant-high/wav2lip-onnx-HQ` commit `35f25fe` 的 `inference_onnxModel.py`：
  - `mel_spectrogram`: `[batch, 1, 80, 16]`；`video_frames`: `[batch, 6, 96, 96]`；输出 `predicted_frames`: `[batch, 3, 96, 96]`；
  - 输入归一化仅 `/255`（0–1），**无 mean/std**；输出 `*255`（浮点经 Sigmoid，0–1）后转 `uint8`；
  - 读图用 `cv2.imread`（BGR），输出直接写回 BGR `aligned_face`；上游代码拼接顺序写的是 `(img_masked, img_batch)`（masked-first）。
- **但实际部署权重（`/app/data/models/wav2lip-onnx-hq/wav2lip.onnx`，sha256 `5a19fe74…`）的真实契约与上游脚本顺序不一致**：用真实正脸图 + 2s 中文语音做 6 组真实 A/B 推理（同一输入/参数，仅改变半脸顺序与 RGB/BGR 通道转换），结果见 `docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/ab2/ab2-summary.json` 与 `ab2_contact_sheet.jpg`：

| 变体（输入顺序 / 通道 / 输出） | patch MAE | mouth MAE | lower p99 饱和度 | lower frac sat>80 | 预测均值 RGB | 观感 |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| V1 当前 `[masked, face]` BGR，输出 BGR | 4.837 | 8.778 | 77 | 0.0066 | 105.8, 82.8, 69.9 | 嘴/下巴紫+黄绿（原 bug） |
| V2 `[masked, face]` RGB，输出 BGR | 4.792 | 8.791 | 107 | 0.0350 | 106.0, 83.6, 71.4 | 红/黄/绿高饱和噪点 |
| V3 `[masked, face]` RGB，输出 RGB | 25.432 | 36.337 | 106 | 0.0343 | 71.4, 83.6, 106.0 | 蓝紫脸 |
| V4 `[masked, face]` BGR，输出反序 | 26.046 | 36.886 | 77 | 0.0065 | 69.9, 82.8, 105.8 | 蓝紫脸 |
| V5 `[face, masked]` RGB，输出 BGR | 2.737 | 2.586 | 81 | 0.0115 | 105.8, 83.4, 70.4 | 自然，但略逊于 V6 |
| **V6 `[face, masked]` BGR，输出 BGR** | **2.591** | **2.527** | **80** | **0.0088** | **105.7, 82.7, 69.2** | **自然（正确契约）** |

- 结论：真正错误是 **`video_frames` 6 通道的两半顺序反了**——模型期望 `channels 0..2 = 完整 face，channels 3..5 = masked face（下半脸置 0）`，全程 BGR、0–1、无 RGB 翻转；旧代码按上游脚本思路先 masked 后完整 face，导致生成的下半脸颜色语义错误（嘴唇紫、下巴黄绿）；未改动的上半脸近似直通所以正常。**RGB 翻转不是修复方案**（V2–V4 均更糟；曾先部署的 RGB 尝试 `e7c9d27` 产出高饱和红绿噪点，已被线上复核立即识别并撤销）。
- 其余链路核对：`wav2lip_onnx_runner.py` `cv2.imread`→BGR→`align_face`/`sub_face_for`（BGR）→`run_wav2lip`→`blend_frames`（BGR，base_frame BGR）→`ffmpeg -pix_fmt bgr24` 编码，无二次翻转；mel 不变；paste-back/blend 不变。仅修改 `backend/engines/wav2lip_core.py` 的 `run_wav2lip` 一处（拼接顺序 `[face, masked]`，保持 BGR，无输出反序）。

### 1.2 修复

```python
# backend/engines/wav2lip_core.py run_wav2lip
masked = face.copy()
masked[img_size // 2 :, :, :] = 0
video_batch = np.concatenate([face, masked], axis=2).astype(np.float32) / 255.0
...
frame = np.clip(frame * 255.0, 0.0, 255.0).astype(np.uint8)  # BGR directly
```

- 新增 `tests/unit/wav2lip-color.test.mjs`：用已知 BGR/RGB 合成图 + Stub ONNX session 断言输入 `channels0..2=完整脸 BGR(10,20,30)`、`channels3..5=masked 下半脸全 0`、输出保持 BGR `(50,100,200)`（先跑红再绿）。
- 新增 `tests/unit/wav2lip-color-evidence.test.mjs`：对真实 A/B 证据 `color-metrics.json` 断言修复后 mouth/chin 误差显著下降且皮肤保持暖色 RGB 顺序（不是仅肉眼）。

## 2. 2 秒真图 A/B 验证

- 输入：真实正脸照片 `/root/wav2lip-exp/inputs/face.jpg` + 2s 中文语音 `/root/wav2lip-exp/inputs/audio_2s.wav`；同一参数 (`--max-side 1280`, 96×96, fps25, pads4, face_mode0)。
- 修前帧：旧 runner（V1 当前线上行为）在 1.2s 抽帧，`docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/before-fixed-2s.jpg`（旧 runner 2s、47 帧；`before_frame_2s.jpg` 同帧；removed 损坏副本，使用 `before-fixed-2s.jpg`）。
- 修后帧：部署 `00a03e3` 后线上容器内执行修复后 runner（同一输入，2s/47 帧/960×1280/133,872B），1.2s 抽帧 `docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/after-after_frame_2s.jpg`（sha256 `2ca95178…`）；源图 `after-source_face.jpg`；并排图 `ab-before-after-2s.jpg`。
- 与源脸区域颜色误差（`color-metrics.json`，口径：对源脸同区域 MAE / 均值 RGB）：

| 区域 | 修前 MAE | 修后 MAE | 修前均值 RGB | 修后均值 RGB | 源脸均值 RGB |
| --- | ---: | ---: | --- | --- | --- |
| 嘴部 mouth | 17.70 | **7.43**（-58%） | 120.3, 83.8, 62.3 | 109.1, 76.5, 56.8 | 111.5, 78.2, 60.2 |
| 下巴 chin | 8.23 | **6.53**（-21%） | 159.1, 138.0, 122.2 | 156.4, 134.6, 118.7 | 159.9, 138.1, 124.5 |
| 嘴+下巴 mouth_chin | 12.20 | **7.10**（-42%） | 131.9, 103.0, 84.7 | 128.2, 100.1, 81.2 | 131.7, 103.1, 86.3 |
| 面颊 cheek | 3.74 | 3.77 | 71.0, 48.3, 32.7 | 69.1, 46.9, 30.9 | 71.9, 48.8, 34.6 |

- 修后嘴/下巴无明显紫/黄绿偏色，肤色与源脸一致；`ab-before-after-2s.jpg` 可直接看到旧帧紫唇+黄绿下巴 vs 修后自然肤色。
- 正确 A/B 变体对照图：`ab2/ab2_contact_sheet.jpg`（V1 紫、V2 红绿噪点、V3/V4 蓝紫、V5/V6 自然，V6 误差最低）。

## 3. 部署与线上复核

### 3.1 offsite 备份修复随热修带上并验证

- 热修分支包含 main 的 offsite 修复：`deploy.sh` 保留 `offsite backup FAILED: ...` 输出；`offsite-backup.mjs` 复用 clone 对象库 + bounded orphan snapshot + clone 240s×2 / push 300s；`tests/unit/ops.test.mjs` 7 pass。
- 第一次部署 job `20261222-012445-094604`（commit `e7c9d27`，错误的 RGB 候选）**全流程成功**（含 offsite backup 步骤、restore drill、30s 冒烟），证明上次 `20261222-002121-1ae6c4` 的 offsite 失败已消除。
- 修正后部署 job `20261222-015332-337c55`（ref `hotfix/wav2lip-color-e434b82`）同样通过 offsite 备份步骤（进入 D1 30s 冒烟阶段）。

### 3.2 两次部署与纠错

1. **第一次尝试（已废弃）**：commit `e7c9d27` 误按 RGB 双向转换实现，部署 job `20261222-012445-094604` 01:24:45–01:32:46 成功；随后线上复核 job `20261222-014047-dcf09b` 创建独立 2s 照片项目 `prj_9bac672c02`/job `f48b06561d`（done 62.5s，口型同步 31.2s，3.32s/1080×1920）抽帧发现嘴部出现严重红/黄/绿噪点；立即用修正 A/B 找到真正根因并撤销该实现。
2. **最终部署**：commit `00a03e3` 重新部署 job `20261222-015332-337c55`（01:53:32 开始）：
   - 镜像构建、auth（hybrid/users）、license、alert、**offsite backup**、权重/deps/health 全部通过；容器已切到最终镜像 `sha256:ccb530…`，health 200（uptime 正常），deps `PIL 9.4.0 / numpy 1.26.4 / pypinyin 0.55.0 / onnxruntime 1.19.2 / cv2 4.10.0 / librosa 0.10.2.post1`，6 个权重 `sha256sum -c` 全 OK。
   - **job `20261222-015332-337c55` 最终被编排层标记 failed（exit 124，900s 包装超时）**：原因是 D1 的 30s 冒烟 job `job_cff6e6af1f`（project `prj_0654a83345`）在队列中等待 **439s**（被 PM 的最终版重渲占用队列），开始后在 900s 时仍在“画面渲染”阶段（elapsed 688s）；**不是应用/镜像/备份失败，也不是健康问题**；应用已在超时前切换并保持 healthy，无回滚/二次重启。
3. **线上复核 job `20261222-021002-afeee5`**：
   - 容器健康/镜像/deps/6 权重/health 200/migrations=5/模型校验全部通过（`wav2lip.onnx` 145,175,572B sha256 `5a19fe74…`、`recognition.onnx` 96,095,343B、`scrfd` 3,290,207B）。
   - 修复后 runner 真实 2s 复核成功：47 帧、1.88s、960×1280、133,872B；1.2s 修后帧见上（sha `2ca95178…`）。
   - `prj_0212f0d7b9` 前后保持 `done / updatedAt 2026-12-18T10:45:11.281Z` 未动；`prj_119a022d28` 在我方复核期间被 **PM 自己**从 `done / 18:04:24Z` 改为 `rendering / 18:10:40Z` 开始最终重渲（我方只做只读 GET 快照，未修改；该变化导致脚本“既有项目 updatedAt 不变”断言报错，属于 PM 行为）。
   - 独立 2s 照片项目 `prj_a621aee0d1` / job `job_06c607364c` 已创建并保持有效增强设置，但排在被 PM 重渲占用的队列后面，240s 轮询内未开始（queued），因此**修正版线上项目级抽帧待 PM 最终渲染结束、队列空闲后补跑**；已完成的 runner 2s A/B 帧可作为当前线上颜色修复证据。
   - 因 PM 正在渲染最终版（约 9–11 分钟），此后未再执行任何 deploy/restart/项目写入；等待 PM 完成后由协调人通知合并 main + 部署 T-50b。
   - 测试产生的独立项目：`prj_9bac672c02`（旧 RGB 尝试，含噪点，废弃）、`prj_a621aee0d1`（排队中 2s 复核，修后队列空闲后可完成或清理）；均未触碰用户项目。

## 4. 测试结果

- 单元测试（红→绿）：`tests/unit/wav2lip-color.test.mjs` 新增合成分通道回归测试，在旧 `[masked,face]` 与错误 RGB 实现下先失败（红色日志 `data/wav2lip-color-red.log`），修复后通过；
- `node --test tests/unit/wav2lip-color.test.mjs tests/unit/wav2lip-color-evidence.test.mjs tests/unit/ops.test.mjs` → **9 pass / 0 fail**；
- `node scripts/check.mjs` → **87 modules parse**（热修分支）；全量 unit+integration 结果见本节末尾追加（热修分支）。
- 真实线上：修复后 runner 2s 复跑成功；修复前后帧/指标/对照图见证据目录；线上健康与权重校验通过。
- 遗留：修正版独立 2s 照片项目在 PM 最终渲染队列后完成/补帧；PM 最终版成片帧复核；随后按协调人指示合并 main + 部署 T-50b 全量（含 30s 照片 AC15、runner ROI 抽检）。

## 5. 证据索引

- `docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/`
  - `before-fixed-2s.jpg`（旧代码 1.2s 帧，紫/黄绿）
  - `after-after_frame_2s.jpg`（最终修复后 1.2s 帧，自然肤色）
  - `after-source_face.jpg`、`ab-before-after-2s.jpg`、`color-metrics.json`
  - `ab2/ab2-summary.json`、`ab2/ab2_contact_sheet.jpg`、`ab2/ab2_V1..V6_*`（正确 6 组 A/B 与指标）
  - `online-summary.json`（线上健康/runner/项目快照）
- 相关报告：`docs/reports/test/2026-12-22-offsite-backup-fix.md`、`docs/reports/test/2026-12-21-underline-hotfix.md`
