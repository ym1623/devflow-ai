# Wav2Lip 嘴部偏色热修报告（2026-12-21 深夜 / 2026-12-22 凌晨，最终版）

- **范围**：仅修复 Wav2Lip 生成下半脸/嘴部紫/黄绿色偏色并保持真实口型运动；独立热修分支基于线上 `hotfix/underline-6c354e9`（head `e434b82`），未夹带 main `63cd238`/T-50b 批次；附带 main 的 offsite 备份修复（`deploy.sh` / `scripts/ops/offsite-backup.mjs` / `tests/unit/ops.test.mjs`）。
- **分支**：`hotfix/wav2lip-color-e434b82`（后续已合并入 main；最终修复代码在 main `80d0e44` / 更早 `03cfb85`）。
- **最终部署**：main `80d0e44`（应用代码；后续运维脚本/文档提交不改变应用代码）通过 `deploy_repo(ref=main, deploy_script=scripts/ops/deploy-d1.sh)` 部署，job `20261222-032518-5212ef` success；线上当前运行最终修复版本（含 masked-first BGR + fmin55 + 源脸色度迁移）；不再运行前两版中间尝试（已废弃）。

## 1. 根因与纠错过程

### 1.1 上游/模型契约核对

- 上游 `instant-high/wav2lip-onnx-HQ` commit `35f25fe`：
  - `inference_onnxModel.py` 输入 `mel_spectrogram [B,1,80,16]`、`video_frames [B,6,96,96]`，输出 `predicted_frames [B,3,96,96]`；输入仅 `/255`（0–1，无 mean/std），输出 `Sigmoid` 值 `*255`；BGR（`cv2.imread`/`warpAffine`）。
  - 训练/推理拼接顺序为 **masked-first**：`img_masked = img_batch.copy(); img_masked[:, 48:] = 0; concat((img_masked, img_batch))`，即 channels 0..2 = 上半脸可见/下半脸置 0，channels 3..5 = 完整脸（BGR）。
  - 上游 `hparams.py` 的 mel **`fmin=55`**（我们原实现为 `fmin=0.0`，已修正为 55；对偏色影响很小但属于契约偏差）。
  - 上游基线 `base_8s_wav2lip.mp4` 实测：闭口帧（1.2s）看起来自然，但**张嘴峰值帧（2.16s）同样出现紫色口腔/唇部与黄绿下巴偏色** → 偏色是该 ONNX 权重/上游链路的固有生成色度偏差，并非单纯输入通道翻转。
- 真实 A/B（`wav2lip-color-ab3.py`，5 个音频块，真实模型）量化“运动”与“色度”：
  - **masked-first** 变体运动量 ~4.18–4.25（口型随音频变化）；**face-first** 变体运动量仅 0.36–0.64（近乎静态复制）。
  - BGR masked-first（原始，V1）：运动 4.18，但张嘴帧口腔紫/下巴黄绿；RGB masked-first（V2）运动 4.22，但产生高饱和红/绿噪点；单侧翻转（V3/V4）整脸蓝紫；face-first（V5/V6）颜色自然但口型静止。
  - 结论：**必须保持 masked-first BGR 才能保留口型运动；不能靠改通道顺序解决生成区域色偏**。
- 前两版中间尝试（已废弃，仅留查错记录）：
  1. `e7c9d27`（RGB 双向转换 / masked-first）：线上 2s 项目抽帧出现红/绿高饱和噪点；废弃。
  2. `00a03e3`（BGR face-first）：颜色自然，但 2026-12-22 线上 ROI 抽检暴露 **口型静止**（8s runner `activeFraction=0.0` vs 实验基线 0.7296；2.88s `0.0145` vs 0.8261）；废弃。该结果直接促使我们重新做运动+色度联合 A/B。
- **最终修复（`03cfb85`）**：
  1. 恢复 `wav2lip_core.py` 的 masked-first BGR 6 通道输入（与上游一致），保持输出 BGR；
  2. `MEL_CONFIG["fmin"]` 由 `0.0` 改为上游 `55.0`（`fmax=7600`、其他 mel 参数不变）；
  3. 新增 `match_source_chroma(predicted_bgr, source_bgr)`：在 YCrCb 空间保留模型预测的 **Y（亮度/口型运动/细节）**，将 **Cr/Cb 色度替换为对齐源脸 `sub_face`**，再转回 BGR 送入原有 paste-back/blend。这样消除生成区域紫/黄绿色偏，同时完整保留真实口型开合运动。
  - 代码仅改 `backend/engines/wav2lip_core.py` 一处（相对已验收 `0ed7e16`：core +19/-9、`tests/unit/wav2lip-color.test.mjs` +28/-27），无其他链路通道改动；`sub_face`/blend/ffmpeg bgr24 路径保持原样。

### 1.2 修复后的 2s 真实 A/B 与色度指标

- 同一输入：真实正脸 `/root/wav2lip-exp/inputs/face.jpg` + 2s 中文语音 `audio_2s.wav`；1.2s 帧对比。
- 证据（`docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/`）：
  - `before_frame_2s.jpg`（旧 masked-first V1：紫唇/黄绿下巴）
  - `after_frame_2s.jpg`（最终修复：保留运动/亮度 + 源脸色度）
  - `source_face.jpg`、`ab-before-after-2s.jpg`、`color-metrics.json`
  - `chroma-ab-contact-sheet.jpg`（V1 raw / chroma100 / chroma70 / V2 raw / V2 chroma100 / V6 static 对照；V1+chroma100 运动 4.247、自然彩色）
- 色度统计（对比源脸同区域，YCrCb 的 Cr/Cb 平均绝对误差；原始 RGB MAE 因真实张嘴形状变化不用于色度判断）：

| 区域 | 修前 chroma MAE | 修后 chroma MAE | 修后 RGB 均值（源脸） | 修后 sat>80 比例 |
| --- | ---: | ---: | --- | ---: |
| 嘴部 mouth | 4.65 | **0.85** | 见 `color-metrics.json`（保持 R>G>B 暖肤） | 0.0 |
| 下巴 chin | 2.30 | **0.95** | 同上 | 0.0 |
| 嘴+下巴 | 3.17 | **0.94** | 同上 | 0.0001 |
| 面颊 cheek | 1.11 | **0.77** | 同上 | 0.0 |

- 部署前用新 core 直接跑真实 2s runner 验证：47 帧、1.88s、960×1280，嘴/下巴区域 `lower_sat_p99=77`、`frac_sat>80=0.00045`（无紫/红/绿噪点），28–32 帧口型区域平均帧差 **3.46**（非静态），实拍帧观察嘴部自然。
- 测试：
  - `tests/unit/wav2lip-color.test.mjs`：Stub ONNX 验证 masked-first BGR 输入布局、`fmin=55`、`match_source_chroma` 输出色度；先红后绿；
  - `tests/unit/wav2lip-color-evidence.test.mjs`：验证真实 A/B 色度误差下降 ≥50%、保持暖肤 RGB 顺序、无高饱和噪点；
  - `node --test tests/unit/wav2lip-color.test.mjs tests/unit/wav2lip-color-evidence.test.mjs tests/unit/ops.test.mjs` → 9 pass / 0 fail；全量门禁见第 5 节。

## 2. 部署与线上复核（最终版）

- **最终部署成功**：main `80d0e44`（含最终颜色修复/测试/证据 + 颜色热修合并 + underline + offsite + T-50b/T-53/T-54）经 `deploy-d1.sh` 部署，job **`20261222-032518-5212ef`**（2026-12-22 03:25:20–03:34:19，约 539s，state=success）；offsite 备份步骤通过；D1 在线冒烟 project `prj_f9c67d0919` / job `job_eef3912fca` done 302.5s（数字人 161.9s、分镜动画 82.7s、合成 45.0s，3 镜 PPT 两版式+手绘、video 23.68s/1,596,089B、defaultsMatchDesign=true、migrations=5、全权重/依赖校验通过）。
- **最终线上 ROI/等价性抽检**（job `20261222-033541-39a8c0` success，修复后 runner 真实推理）：
  - 8s：runner activeFraction **0.7551** / meanRoiDiff 2.5501 / bestCorr **0.4353** / lag **-3 帧（-120ms）**；实验基线 activeFraction 0.7296 / meanRoiDiff 1.4223 / bestCorr 0.4035 / lag -3 帧（-120ms）。
  - 2.88s：runner activeFraction **0.8406** / meanRoiDiff 2.9297 / bestCorr **0.4150** / lag **-4 帧（-160ms）**；基线 activeFraction 0.8261 / meanRoiDiff 1.7625 / bestCorr 0.3637 / lag -4 帧（-160ms）。
  - 结论：口型运动活跃度与音频相关性达到并略优于实验基线（不再静态），色度自然。
- **最终线上 30s 照片口型 AC15**：见最终验收报告 `docs/reports/acceptance/2026-12-21-t50-acceptance.md`（job `20261222-033752-f635f4`；口型颜色自然、3/3 镜动效/PPT 两版式/outroSeconds=3.2/既有项目未动）。
- 先前中间部署 job（已废弃/覆盖）：`20261222-012445-094604`（e7c9d27 RGB 候选）、`20261222-015332-337c55`（00a03e3 face-first 候选，因 PM 渲染排队超时但应用已切）、`20261222-023427-7937b8`（0ed7e16 主部署，offsite 修复首次在线成功，随后被本次最终部署覆盖）。
- 线上固定项目未动：`prj_119a022d28`（PM v4 `job_418d78bd91` 渲染于废弃的 `00a03e3`，之后由 PM 在 `03cfb85` 上重渲 v5 `job_3062e54452` 并记入 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`）、`prj_0212f0d7b9`、`prj_fa92775e1f`。

## 3. 已知边界

- 最终修复保留模型预测亮度/口型运动，色度来自源脸对齐裁剪；对极端光照/口红色差异场景，可能呈现源脸唇色而非生成唇色（视觉上无紫/黄绿/红噪点，优先保证自然肤色与真实口型）。
- 上游 Wav2Lip 权重非商用红线不变；T-52/T-53/T-54 为后续改进。

## 4. 证据索引

- `docs/reports/evidence/2026-12-21-wav2lip-color-hotfix/`：`before_frame_2s.jpg`、`after_frame_2s.jpg`、`source_face.jpg`、`ab-before-after-2s.jpg`、`chroma-ab-contact-sheet.jpg`、`color-metrics.json`。
- 诊断脚本：`scripts/ops/wav2lip-color-*.py|sh|mjs`（ab/ab2/ab3/ab4/ab5/ab6/ab7/newcore-check/verify）。
- 相关报告：`docs/reports/test/2026-12-22-offsite-backup-fix.md`、`docs/reports/test/2026-12-21-underline-hotfix.md`、`docs/reports/acceptance/2026-12-21-t50-acceptance.md`。
