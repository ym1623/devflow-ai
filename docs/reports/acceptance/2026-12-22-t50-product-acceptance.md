# T-50 产品验收报告（产品经理，2026-12-22）

- **结论**：**Go（带已知差距）**——T-50b 全量 + 颜色/口型运动回归修复 `03cfb85` 已部署上线并完成线上抽检；本轮的 AC1–AC12、AC14、AC15 通过，AC13（F6 单镜动效预览，P1 可延后）按已知差距放行。**仅限内测/演示：Wav2Lip 非商用许可，不得进入对外商用发布包**；正式商用前必须取得 Sync Labs 授权/商用 API 或升级 GPU 换 MuseTalk/LatentSync。
- **验收人**：产品经理 Bot（非实现者；PRD `docs/15-dynamic-avatar-animated-storyboard.md` 作者）
- **验收对象**：`main` 应用部署提交 `80d0e44`（含 T-50b、underline `eac1811`、离地备份修复、Wav2Lip 颜色/运动修复 `03cfb85`；部署 job `20261222-032518-5212ef` success，03:25–03:34）
- **实现方报告**：`docs/reports/acceptance/2026-12-21-t50-acceptance.md`（§3/§6/§8 中 PM 案例引用为 v4 的文字以本报告 **v5** 为准；2026-12-22 04:05 后产品已把最终案例从 v4 更正为 v5）

## 1. 产品侧独立复验（实跑/实看）

| 项 | 实测 | 结论 |
| --- | --- | --- |
| 线上健康 | `GET https://devflow.codit.top/api/health` 200：ok、migrations=5、lipSync ready/degraded=false、animation.ready=true、motionEngine/storyboard ready=true、templates=ppt-steps,ppt-compare-cards | 通过 |
| 线上设置 | `/api/bootstrap` 200；`render.lipSync=auto`、`motion=rich`、`motionStyle=auto`、`pptStoryboard=true`、**`outroSeconds=3.2`**（临时调 1.8 已恢复）；设置/项目页增强 UI 已随 T-49 上线（浏览器冒烟 25/25） | 通过 |
| 既有项目未动 | `prj_119a022d28`、`prj_0212f0d7b9`、`prj_fa92775e1f` 在 T-50b 30s 实测前后 status/updatedAt 一致 | 通过 |
| 30s 真实照片口型 | `prj_63b659eec3` / `job_a55cebd2e9` done 344.6s：配音 9.0s · 插图 3.7s · 口型 195.2s · 分镜动画 84.6s · 合成 52.1s；33.4s / 3,577,355B / 1080×1920；kinds=ppt-steps、ppt-compare-cards、hand-drawn；warnings 仅 TTS info，无回退；4 张抽帧（steps/compare/hand/outro）已看 | 通过（AC1/AC12/AC15） |
| 60s 彩排 | T-50a：`prj_fa92775e1f` / `job_b1d5d2d51b` done 690.0s（口型 383.4s、分镜动画 156.4s、6/6 镜动效） | 通过（AC15） |
| ROI/口型运动等价 | `roi-equivalence.json`（job `20261222-033541-39a8c0`）：8s activeFraction 0.7551 vs 基线 0.7296，bestCorr 0.4353 vs 0.4035，lag -3 帧一致；2.88s 0.8406 vs 0.8261、corr 0.4150 vs 0.3637、lag -4 帧一致；色度 MAE 4.65→0.85 | 通过（非静止、色度自然） |
| 合并门禁 | check 92 modules；全量 271/270 pass/1 skip/0 fail；E2E 3/3；T-50b 浏览器冒烟 25/25（最终合并后前端未改，未重跑；列为边界） | 通过 |
| offsite 备份 | T-50b 部署 job 内 offsite `ok:true`（归档 93,994,432B、kept=7、restore drill integrity ok/migrations=5/projects=22/media=381） | 通过 |

## 2. 1 分钟案例最终交付（v5）

- 项目：https://devflow.codit.top/projects/prj_119a022d28 《一个人，就是一支内容团队》
- 最终成片（缓存破坏链接）：https://devflow.codit.top/media/projects/prj_119a022d28/video.mp4?v=3062e54452
- 渲染：job `job_3062e54452` done（URL `?v=3062e54452`）：**59.8s / 1080×1920 25fps H.264+AAC / 4,757,657B**，总耗时 **688.7s**（配音 24.8 · 插图 15.7 · 口型 348.5 · 分镜动画 180.2 · 合成 119.4）；`renderedWith=Edge TTS + Wav2Lip 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg`。
- **v4→v5 更正原因**：IT 的 ROI 抽检发现 face-first 颜色热修 `00a03e3` 使口型运动静止（ROI activeFraction=0）；产品独立复核 v4（`job_418d78bd91`）嘴部帧差仅 0.08–0.54，肉眼嘴型基本不动，判定 v4 口型不达标并作废。`03cfb85` 恢复 masked-first BGR + mel fmin=55 + 模型亮度/运动 + 源脸 Cr/Cb 色度迁移并重新部署；用该版本重渲 v5。
- **v5 产品抽帧/实测**：
  - 嘴部运动：演播室切镜 mouth 区域连续帧差 **2.65–9.90**（v4 0.08–0.54），闭嘴/微张/大张变化明显；肤色/嘴色自然，无紫/红/黄绿偏色；
  - 9/9 镜元素级动效：7 镜内置手绘（齿轮/时钟/岔路/放大镜/靶心/增长曲线/门）+ `ppt-steps` 四步流程逐卡入场/连线/高亮 + `ppt-compare-cards`「以前是手工作坊/现在是内容产线」左右错峰/分隔线/要点；
  - 设计/安全区：标题「一个人，就是一支内容团队」单行；underline 全部在字形下方不穿字；标题/右上 PiP/底部字幕无重叠；片尾 outro 无重复品牌；工作室头像 `av_up_ce4651a5` 切镜/PiP 动态；9 镜时间轴按真实配音时长对齐；
  - 已知差距：Wav2Lip 96×96 CPU 全屏切镜清晰度仍偏柔（模型上限，仅内测/演示）；全屏照片呈现采用手工工作室头像（自动构图 T-52）。

## 3. AC1–AC15 产品验收对照

| AC | 产品结论 | 依据 |
| --- | --- | --- |
| AC1 口型同步 | ✅ | v5 案例抽帧/帧差 2.65–9.90；30s 照片 `job_a55cebd2e9` done 344.6s/口型 195.2s；ROI 等价；PiP/全屏动态 |
| AC2 异常回退 | ✅ | M2 报告与单测/集成测试（无脸/侧脸/缺模型/超时/关闭 4 类，job done + warn）；T-50a 无脸回退 done |
| AC3 口型缓存 | ✅ | M2 单测/集成；同照片+音轨+参数命中缓存/变更失效；线上 30s 报告 |
| AC4 2D 动画 | ✅ | health/bootstrap `animation.ready=true`；30s 内置 2D 抽帧 6 点；镜像 deps import 通过 |
| AC5 手绘分镜动效 | ✅ | 30s/60s 全部镜动效；T-50a 6/6、T-50b 30s 3/3、v5 9/9；E2E/单测 |
| AC6 时序对齐 | ✅ | 时间轴断言 + 抽帧；9 镜按真实 TTS 时长重生成；E2E storyboard |
| AC7 安全区 | ✅ | 30s 抽帧 steps/compare/hand/outro + v5 全片抽帧；T-35 回归 |
| AC8 可复现/缓存 | ✅ | 单测/E2E 确定性；v3/v4 9/9 动效缓存命中；v5 首渲 180.2s 仍在预算 |
| AC9 自定义图基础动效 | ✅ | T-50b 单测 + 16:9/1:1 实帧 + E2E |
| AC10 设置/状态/优先级 | ✅ | 全局/项目级四项设置 API 与 UI、优先级测试、设置/项目页状态显示（浏览器冒烟 25/25）；线上 bootstrap 默认值确认 |
| AC11 模型缺失降级 | ✅ | M1 报告 + 单测/集成；health 200 降级；权重 sha256 校验失败回退 |
| AC12 内置 PPT 风分镜 | ✅ | v5 与 30s 照片均产出 ppt-steps + ppt-compare-cards；文本不溢出/安全区；关闭回退手绘测试 |
| AC13 F6 预览 | ⏸ **P1 延后（已知差距）** | 未实现；产品经理确认按 PRD 不阻塞本轮 Go，记入已知差距 |
| AC14 环境/许可/文档/测试 | ✅ | 磁盘约 33GB 可用；权重/依赖不入 git；许可/架构/API/测试文档更新（含非商用红线与商用替换路径）；check/全量/E2E/冒烟通过（冒烟边界见 §1） |
| AC15 性能 | ✅ | 30s 照片 344.6s ≤720s、分镜 84.6s ≤90s；60s 彩排 690s ≤25min、分镜 156.4s ≤180s；v5 1 分钟案例 688.7s（11.5min） |

## 4. 已知差距与后续任务（不阻塞本轮内测/演示 Go）

1. **许可红线**：Wav2Lip 开源权重仅个人/研究/非商用；本能力仅内测/演示，不进对外商用发布包；正式商用需 Sync Labs 授权/商业 API 或 GPU 换 MuseTalk（MIT）/LatentSync（Apache）。
2. **Wav2Lip 96×96 清晰度上限**：全屏放大偏柔；T-52 自动工作室/PiP 呈现优化（本轮案例已用设计合成头像验证方案）。
3. **T-53**：`ppt-compare-cards` 要点少时下半部留白偏多（模板优化，后续）。
4. **T-54**：`videoUrl` 被 Cloudflare 缓存旧成片（案例已用 `?v=<jobId>` 规避；建议平台版本化 URL）。
5. **T-55**：Wav2Lip 输入/mel/chroma 深度探索（本轮已修复口型运动回归 `03cfb85`，其余实验不做）。
6. **F6 预览**：P1 延后（AC13）。
7. 边界：浏览器冒烟 25/25 为 T-50b 阶段结果（合并后仅后端 Wav2Lip/运维/文档变更，前端未改，未重跑）；16:9/1:1 实帧为本地真实引擎证据；隔离技术评审签字待 IT 完成（本文件为产品验收结论）。

## 5. 签署

| 角色 | 结论 | 日期 |
| --- | --- | --- |
| 产品经理（产品验收） | **Go（带已知差距）**：AC1–AC12、AC14、AC15 通过；AC13（F6 预览）P1 延后按已知差距放行；仅限内测/演示，商用前需替换/授权口型模型 | 2026-12-22 |
| 技术非实现者评审 | 由 IT/独立评审签署（见实现方报告 §8） | — |
