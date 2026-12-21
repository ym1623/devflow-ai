# 下划线热修（underline emphasis）报告 — 2026-12-21

> **阶段记录**：本文记录当时阶段状态；最终部署/验收口径以 `docs/reports/acceptance/2026-12-21-t50-acceptance.md` 与 `docs/reports/acceptance/2026-12-22-t50-product-acceptance.md` 为准。

- **严重级别**：最高优先级商用观感 bug（PM v2 被阻塞）；**仅热修独立部署**，基于线上 `6c354e9`，不夹带 T-50b 批次。
- **热修分支/提交**：`hotfix/underline-6c354e9`（见回执中的热修 commit）；`main` 保持 `50b390f`（T-50b 已提交但**未部署**，等 PM v2 完成后再部署）。
- **根因**：`backend/engines/motion-engine.py` 的 `apply_emphasis()` 将 underline 画在 `line_y = y + h - 4`、线宽 `max(2, min(h, 6))`。文字层 `h` 接近字号（如 29px 字 → h=41），且文本垂直居中渲染；6px 线覆盖 `y+h-7..y+h-1`，正好压住字形底部/descender，视觉上像删除线横穿标题。PPT `step-title-*`/`card-title-*` 与手绘 `label-0` 都走同一路径。
- **修复**（`motion-engine.py`）：
  - `apply_emphasis` 改为接收渲染后的实际图层与落点（`layer=transformed, origin_x, origin_y`），用 `layer.getbbox()`（非透明 alpha 像素包围盒）计算真实字形底边 `glyph_bottom = origin_y + bbox[3]`（Pillow bbox 底为 exclusive 坐标）。
  - 下划线改为独立矩形条：`line_top = glyph_bottom + 2`，高度 3px，从而与最后一行字形像素之间保留 2 个空白像素行（顶边距 bbox 底 +2px、距最后像素行 +3px）；宽度 `min(w, w*p)` 随动画展开；不再使用会向上下扩展的粗 `draw.line`。
  - clamp 保证不超出画布底部；不进入下一行由实际 PPT/手绘布局测试断言（见下）。
  - 同时检查同类强调：文本 `highlight` 在 `render_frame` 已绘制在字形后方，避免 `apply_emphasis` 再在字上叠画一层半透明块（仅跳过 text highlight，非 text 形状保持）；代码中无删除线（strikethrough）绘制路径；bold 描边仅 `stroke_width=1`，不改变字形 bbox 判定。
- **测试（先红后绿）**：新增 `tests/unit/underline.test.mjs`：
  1. 合成 PPT 标题（font 29/h41，真实中文字体）：断言 underline 顶边 ≥ 文本最后像素行 +3（bbox 底 +2px 空白），线高 2–4px，且在标题元素底内。
  2. 真实 `planPptStoryboard`（business/rich/720p，steps + compare）：隔离 `step-title-1..3` 与 `card-title-1/2` 实际元素渲染，逐像素断言 underline 顶边 ≥ 字形底 +2px 且 underline 底 < 下一行元素 y（不进入详情/要点行）。
  3. 真实 `renderIllustrationLayers` + `planMotionTimeline` 手绘 `bridge` 的 `label-0`：以标注图层透明 bbox 计算字形底（含引擎 resize 后尺寸），断言 underline 顶边 ≥ bbox 底 +2px 且在画布内。
  - 红灯原始日志：`data/t50-underline-red.log`（3/3 fail：合成标题 gap 1px、PPT step-title gap 1px、手绘 label underline 顶 793 < 字形底 796 重叠 3px）。
  - 绿灯：`node --test tests/unit/underline.test.mjs` → **3 pass / 0 fail**；相关回归 `underline + motion-engine + ppt-storyboard + storyboard-motion + illustration-fallback` → **25 tests / 25 pass / 0 fail**；`node scripts/check.mjs` → **86 modules parse**；`E2E=1 storyboard-motion` → **1 pass**（32.5s）；`driver-storyboard` → **1 pass**（19.0s）。
- **本地真实抽帧证据**：`docs/reports/evidence/2026-12-21-underline-hotfix/`
  - `local-ppt-shot_steps.png`（PPT steps，3 个 step-title 下划线在字形下方）；
  - `local-ppt-shot_compare.png`（PPT compare 双卡标题下划线在字形下方，不压要点行）；
  - `local-hand-drawn-label.png`（手绘「先做」下划线在字形下方）；
  - `local-summary.json`（emphasis 元素与几何）。
- **独立部署（仅热修）**：
  - 部署 ref：`hotfix/underline-6c354e9`；脚本 `scripts/ops/deploy-d1.sh`，subdomain `devflow-ai`；部署前自动备份/权重/auth/health 流程启动。**部署代码提交：`eac1811`**（基于线上 `6c354e9`；不含 T-50b 的 T-49 UI / 残留 / 依赖锁定改动；后续同分支 `00e481d`/`1b6a7ef`/`f486918` 仅验证脚本/测试调整，未再次重启）。
  - 部署 job：`20261222-002121-1ae6c4`（00:21:21–00:26:49）。镜像构建/Auth hybrid→users 切换/许可证/健康均成功，容器已切到热修镜像；**该 job 最终 exit 1 于 deploy.sh 的“initial offsite backup + real restore drill”步骤**（`set -e` 下 offsite-backup 失败且输出被命令替换吞掉，未打印具体错误），因此 deploy-d1 后续权重/30s 冒烟步骤未在该 job 内执行；经快速只读复核确认容器实际运行热修镜像且健康，未再次重启（避免打断 PM v2 渲染）。offsite 失败根因已只读定位并本地修复（媒体增长至 94MB → 7 份远端 snapshot ~362MB，旧脚本每次 fresh init 全量重传超过 180s push 超时；详见 `docs/reports/test/2026-12-22-offsite-backup-fix.md`）。
  - **线上独立复核（成功）**：job `20261222-003742-aa65b7`（`scripts/ops/underline-verify.sh`，skip_route=true，`ref=hotfix/underline-6c354e9`）**success**（00:37:42–00:38:11）。容器 `healthy`，deps `PIL 9.4.0/numpy 1.26.4/onnxruntime 1.19.2/cv2 4.10.0/librosa 0.10.2.post1/pypinyin 0.55.0`，权重 6/6 `OK`，本地 `/api/health` 200（`migrations=5`，`lipSync/animation/motionEngine/storyboard ready=true`）。未触碰 PM 案例项目：复核前后 `prj_119a022d28` 均为 `status=rendering, updatedAt=2026-12-21T16:37:22.673Z`（untouched=true，PM 正在渲染 v2）。独立小样项目 `prj_abbeb1af24` 通过线上真实引擎生成 PPT 预览（不触发视频渲染队列），帧证据：
    - `docs/reports/evidence/2026-12-21-underline-hotfix/online-shot_steps.png`（1080×1920）：`step-title-1` 字形底 686 / 下划线 689–691（3px，2px 空白间隙）/ 下一行字形顶 699（8px 间距）；`step-title-2` 904 / 907–909 / 下一行 917（8px）；`step-title-3` emphasisAt=6.044s 晚于预览时刻 6.020s 尚未开始（px 检查跳过；几何由单测隔离渲染覆盖）。
    - `docs/reports/evidence/2026-12-21-underline-hotfix/online-shot_compare.png`（1080×1920）：`card-title-1/2` 字形底 705 / 下划线 708–710（3px）/ 下一行字形顶 718（8px）。
    - 完整数据 `online-evidence.json`、`online-summary.json`（`failures=[]`）。前两次复核 job（`20261222-002839-095cd7`/`20261222-003339-7fc4bc`）仅因 verifier 裁剪范围/灰色详情字阈值/未开始强调的判定误报（非引擎问题），修正后最终 job 全绿；PM 项目始终未修改。
- **T-50b / T-52 说明**：T-50b 已在 `main`（`50b390f`，未部署；本热修分支不包含 T-50b 改动）；按协调人要求暂缓 T-50b 全量部署，等 PM v2 渲染完成通知。PM QA 提出的“照片口型全屏巨型上采样脸”呈现级改进登记为 `docs/06-task-list.md` T-52（后续改进、非本轮阻塞，不在本热修改实现）。
