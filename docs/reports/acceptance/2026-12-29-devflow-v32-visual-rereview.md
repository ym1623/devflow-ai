# 美工复验报告 — devflow-ai v3.2（UI P2 收口 / PPT v3.2 边界 / 口型 v3 60s 照片 E2E）（2026-12-29）

- **复验人**：产品经理（PM）；独立浏览器/渲染复核由非实现者 QA worker（larvacean，Phase C）执行
- **范围与基线**：`origin/main` `ef3cc23`；v3.2 代码/证据在 `85e9105..af858b8`（UI/PPT/口型三支），QA Phase C 在 `ef3cc23`；计划 `docs/plan/2026-12-29-v32-ui-ppt-lipsync.md`
- **实看证据（PM 亲自 `read_image` 目检）**：
  - UI：`docs/review/v32-ui-2026-12-29/screenshots/mobile/07-create.png`、`mobile/06-project-matrix-illustrations.png`、`desktop/02-dashboard.png`、`desktop/06-project-matrix-illustrations.png`；并核对 `probe/probe-measurements.json`；
  - PPT：`docs/review/ppt-upgrade-2026-12-25/v32/long40-9x16-1080p-business.png`、`long405-9x16-1080p-business.png`、`extreme5-16x9-1080p-business.png`、`extreme5-1x1-1080p-business.png`（另 QA 目检 14 联系表/关键图）；
  - 口型：`docs/review/lipsync-upgrade-2026-12-25/v3/e2e-60s-photo-contact-sheet.jpg`、`e2e-60s-photo-poster.jpg`（另 QA 独立复跑联系表/海报已目检）；
  - 独立 Chrome 证据：`docs/review/independent-browser-2026-12-29/screenshots/{desktop,mobile}/`（22 张）、`ui-smoke/`（13 张）、`logs/`。

## 1. 结论

**美工复验通过（P0 = 0，P1 = 0）；上一轮 Phase A 的 3 项 UI P2 全部关闭；新增/遗留仅 P2 观察项，不阻塞本地验收。**

| 模块 | 复核项 | 结果 | 证据 |
| --- | --- | --- | --- |
| UI v3.2 | **移动插图卡可读性**（原 Phase A P2-1） | ✅ 关闭：≤560px 改单列（实测列宽 290px）；卡片标题 15px 独占一行（`lines=1`）、类型标签 11px 与时间 11px 在下一行左右分布，无重叠/挤压/裁切；图片完整 288×360；目检 `mobile/06-project-matrix-illustrations.png` 标题「四象限矩阵」/类型/时间清晰 | `logs/browser-measurements.json`、`probe/probe-measurements.json`、截图 |
| UI v3.2 | **桌面主按钮 ≥40px**（原 Phase A P2-2） | ✅ 关闭：`.btn--primary` 38→40px、`.btn--sm` 31→34px、桌面 `.btn--primary.btn--sm` 40px；实测所有页面 `primaryMinHeight=40`（登录/工作台/作品库/项目/新建/设置）；移动保持 44px；目检 `desktop/02-dashboard.png` 顶栏「新建口播」与「生成选题」按钮加高后布局正常、无溢出/错位 | `probe/probe-measurements.json`、`logs/browser-recheck.log` |
| UI v3.2 | **移动新建首屏预览置顶**（原 Phase A P2-3） | ✅ 关闭：390×844 下预览区在步骤条之后、表单之前（`previewOrder:-1`、`previewBeforeStep:true`、`previewFullyInFirstScreen:true`，预览 bottom 619/844）；预览为横向紧凑（150px 手机 + meta 摘要）；目检 `mobile/07-create.png`：首屏可见完整手机预览与「先定选题」标题/选题输入框，无溢出/裁切；桌面保持左右并排 | 截图、`probe-measurements.json` |
| UI v3.2 | 回归门禁 | ✅ 独立 QA 真实 Chrome 空闲环境：`browser-recheck` **236/236**（原 11 项按钮高度失败清零）、`mobile-check` **57/57**、`ui-smoke` **25/25**（真实 40s 渲染 done@100%、1080×1920 readyState=4 播放）；无横向溢出/console error/资源 404/失败请求；QA 确认未修改/放宽既有浏览器脚本阈值；实现 worker 曾因 CPU 被口型 60s E2E 占用出现 21/25（渲染超时 @63%），空闲复跑未复现，非 CSS 回归 | `REPORT-phase3-v32.md` §2、`docs/review/independent-browser-2026-12-29/logs/` |
| PPT v3.2 | **9:16 极长步骤详情**（原 Phase B P2-1） | ✅ 关闭：`long40`（4 步）/`long405`（5 步，末步 title=detail）9:16 1080p+720p×双风格渲染中，每条详情 **2 行完整**（时间线无单行回退/无 `…`）；5 步第 5 步仅标题；卡片无重叠、不压页脚/字幕；目检 `long40-9x16` 四条详情完整两行、`long405-9x16` 5 步紧凑完整 | `v32/long40*`、`long405*`、`v32/render-summary.json`、`REPORT-phase3-v32.md` §3 |
| PPT v3.2 | **5 步 16:9/1:1 详情**（原已知边界） | ✅ 关闭常规 27–32 字/33–42 字 fixture：16:9 5 列 3 行（自适应字号）、1:1 3×2 紧凑网格（第 5 步标题 2 行、跨 2 列）；目检 `extreme5-16x9` 详情 3 行完整、`extreme5-1x1` 5 卡排布均衡无孤字/溢出；旧 core 48 项 **44 项逐字节一致 + 4 项 5 步 16:9/1:1 预期变化**；独立复跑 68/68、68 PNG/68 timeline/14 联系表 SHA 逐字节一致 | `v32/extreme5-*`、`v32/v31-compare.json`、`REPORT-phase3-v32.md` §3 |
| 口型 v3 | **60s 上传照片 Wav2Lip 成片视觉** | ✅ 通过：真实上传人像照片经 Wav2Lip ONNX CPU 全流程渲染；`e2e-60s-photo-contact-sheet.jpg` 目检：人像 PiP 与全屏人脸帧、PPT 矩阵/金句、火柴人分镜、字幕、片尾合成正常，无破图/错位/遮挡；poster 人像口型帧自然；独立 QA 复跑 1/1 pass（真实路径 `cached:false`/`fallback:false`） | `v3/e2e-60s-photo-*`、`REPORT-phase3-v32.md` §4 |
| 口型 v3 | 4s A/B 与脸颊外溢 | ✅ 不退化：mouth Lap 2.42×、Ten 3.13×、cheek Lap +1.58%、全脸 +1.37%、chroma 1.052→0.877、active 0.4948 不变；`enhance0` 与 v2 逐字节一致；5 组 runner 变体 SHA 一致；无算法/依赖/许可改动 | `v3/metrics.json`、`v3/variants.json`、`REPORT-phase3-v32.md` §4 |

## 2. 新增/遗留 P2 观察（不阻塞）

| ID | 位置 | 现状 | 建议 |
| --- | --- | --- | --- |
| V3-P2-1 | PPT v3.2 · 9:16 5 步极长详情安全余量 | 独立 QA Phase C 测 `long5/long405` 9:16 5 步卡底 1339 vs 字幕安全线 1341（余 2px），720p 卡底 893 vs 字幕线 893（余 0px）；无 footer，时间线/实际画面不重叠、目检无压字 | 当前无视觉故障；后续调字号/内边距时保留安全区校验，避免越界 |
| V3-P2-2 | 口型 v3 · 脸颊 Tenengrad +25.0% | cheek Laplacian 已 +1.58%，Tenengrad 仍 172.225→215.285（+25.0%）；ADR-0011 用 11 个参数变体证明调参会牺牲嘴部清晰度或脸颊 Lap，保留 v2 参数；诊断仅单 4s 样本/单人脸/固定 ROI | 已登记已知边界；后续有多样本时再评估 |
| V3-P2-3 | 口型 v3 · E2E 日志编码 | worker 与 QA 复跑 `e2e-60s-photo.log` 各有 396 个 `U+FFFD`（Python runner 进度行 stdout 编码误读）；关键开始/完成/耗时/报告 JSON/断言与成片正常 | 后续显式 UTF-8/GBK 解码 runner 子进程输出 |
| V3-P2-4 | PPT 极端文案上限 | 5 步 16:9/1:1 详情 1080p 超约 40 字/720p 超约 34 字在第 3 行省略；5 步标题超约 13–14 字省略；抽取上限 48 字/条；已写入 docs/16 §7 | 已知边界；生成端可限制字数 |
| V3-P2-5 | UI 既有观察 | 移动端预览手机 150px 较紧凑（标题/副标题小字号 10–10.5px 在预览中是预期装饰性缩略）；无触控/可读性问题（表单正文 ≥ 正常字号） | 可接受；后续若预览信息要可读可改纵向卡片 |

**门禁**：P0/P1 均为 0；P2 均已登记/有测试保护；线上页面复验仍待服务器恢复后补做。
