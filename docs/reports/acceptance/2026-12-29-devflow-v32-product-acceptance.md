# 产品验收报告 — devflow-ai v3.2（UI P2 收口 / PPT v3.2 边界 / 口型 v3 60s 上传照片 E2E）（2026-12-29）

- **验收人**：产品经理（PM）；独立复核/浏览器/渲染由非实现者 QA worker（larvacean，Phase C）执行
- **需求来源**：负责人 2026-12-29「继续开发 devflow-ai 项目」；按负责人 2026-12-29 规则先写计划再开发、小批次原子提交、安全回滚
- **计划**：`docs/plan/2026-12-29-v32-ui-ppt-lipsync.md`（commit `e531615`）；任务清单 T-67..T-70（`7350e53`）
- **代码状态**：`origin/main` **`ef3cc23`**（本地与远端一致；已推送）；**未部署**（`devflow.codit.top` 于验收时仍返回 530，事项 28 Needs you）
- **基线**：`85e9105`（含 v3.1/v2 验收及 T-60 文档；更早已知良好 `e82368c`）

## 1. 交付摘要

### 1.1 T-67｜UI P2 收口（item 40）
- 代码：仅 `frontend/public/styles.css`（+31/-2）——桌面 `.btn--primary` 38→40px、`.btn--sm` 31→34px、桌面 `.btn--primary.btn--sm` 40px、移动 primary 保持 44px；≤720px 插图卡标题独占一行+类型/时间次行；≤560px `.illus-grid` 单列；移动新建预览横向紧凑并 `order:-1` 置顶首屏；桌面布局不变。
- 证据：`docs/review/v32-ui-2026-12-29/`（browser-recheck 236/236、mobile-check 57/57、ui-smoke 25/25 见 QA Phase C 复跑；22 张桌面/移动截图、测量 JSON、probe 脚本）。
- 独立 QA 复核：未改既有浏览器脚本/阈值，真实 Chrome 236/236、57/57、25/25；桌面主按钮 40px、移动 44px；移动插图卡 290px 单列无 overlap；移动新建 preview bottom 619/844、表单标题/选题在首屏。

### 1.2 T-68｜PPT v3.2 边界修复（item 41）
- 代码（`backend/src/ppt-storyboard.ts`）：
  - 9:16 4/5 步极长详情：`wrapPptDetailLines` 支持 3 行上限；dense 2 行放不下时进入 extreme 自适应（profile A/B：字号 33→22→16、行高 1.3/1.2、gap 6/4、pad 下限 8/5），最多 3 行、仅 >3 行末尾省略；短语保护词补充；旧 dense 2 行路径不变；
  - 5 步 16:9/1:1：16:9 5 列详情预算 3 行 + 字号自适应（1080p 24→21px）；1:1 改 3×2 紧凑网格（标题 2 行预算、详情 3 行自适应、紧凑 pad/gap）；第 5 步 title=detail 去重/quote/页脚去重保持；
  - 极端边界（docs/16 §7 已披露）：5 步 16:9/1:1 详情 1080p >约 40 字/720p >约 34 字第 3 行省略；5 步标题 >约 13–14 字省略；抽取上限 48 字/条。
- 证据：`docs/review/ppt-upgrade-2026-12-25/v32/`（68 PNG + 68 timeline + 14 联系表 + render-summary + v31-compare ≈9.8MB）；`render-v32-fixtures.mjs` 68/68（48 core + 20 boundary：long4/long5/long40/long405 + extreme5 16:9/1:1 × 双风格）；旧 core 48 项 **44 项 PNG/timeline 与 v31 逐字节一致 + 4 项 5 步 16:9/1:1 预期变化**；独立 QA 临时 worktree 复跑 68/68（wall 50.49s）、68 PNG/68 timeline/14 联系表 SHA256 逐字节一致。
- 文档/测试：`docs/16`、`docs/review/ppt-upgrade-2026-12-25/README.md` §7、`tests/unit/ppt-v32-boundaries.test.mjs`（5 项）、`v32/DELIVERY.md`；`check` 94 modules；QA PPT 单元+集成 58/58；实现者全量 unit 283/270 pass/13 skip（环境跳过）。

### 1.3 T-69｜口型 v3 60s 上传照片 Wav2Lip E2E（item 42）
- **核心交付：真实 60s 上传照片 Wav2Lip 端到端验证通过**
  - 新测试 `tests/e2e/render-60s-photo.test.mjs`（opt-in `E2E=1`，与 2D 60s E2E 分开）：上传仓库既有真实人像 `face-480x640.jpg`、创建 60s 项目、强制 `render.lipSync=on`，走真实 `POST /api/projects/:id/render → pipeline → renderLipSync → wav2lip_onnx_runner.py` ONNX CPU 路径；断言日志含 `口型同步开始：Wav2Lip 照片口型（CPU）`/`照片级口型合成完成（Wav2Lip，CPU）`、`renderedWith` 含 `Wav2Lip 照片口型` 且不含 2D、无缓存/回退/警告，成片 ≥55s、1080×1920、H.264+AAC、`ffmpeg -f null -` 全片解码 0 错、人像构图/口型区帧差；模型缺失时干净 skip。
  - 实现者真实结果：**1/1 pass**，renderWall **259.89s**、成片 **76.4s / 1080×1920 / 7,845,418B**，口型同步 111.6s（1907 帧）、分镜动效 47.0s、合成 82.8s、配音 13.1s、插图 4.7s；日志/报告证明真实 Wav2Lip 路径、`cached:false`、`fallback:false`、warnings []。
  - 独立 QA 复跑：**1/1 pass**，renderWall **196.67s**（机器空闲）、成片 **76.4s / 1080×1920 / 7,946,484B**、口型同步 102.4s、分镜 32.5s、合成 45.8s、配音 10.5s、插图 4.0s；全片解码 0 错，真实 Wav2Lip 路径、无缓存/回退。
  - 证据：`docs/review/lipsync-upgrade-2026-12-25/v3/`（`e2e-60s-photo-report.json`、`e2e-60s-photo.log`、`e2e-60s-photo.mp4` 7.85MB、contact sheet/poster、`metrics.json`、`variants.json`、`cheek-diag.json`、`bench-10s.json`、`ts-pipeline-smoke.json`）。
- **4s 指标回归**：独立重跑 runner 5 组全 exit 0；SHA 与 v2 逐字节一致（enhance1 `a186595d…`、enhance0 `e47aa44d…`、variants `867716f2…`/`9717e6ef…`/`26ae6506…`）；mouth Laplacian 68.664→166.442（2.42×）、Tenengrad 570.575→1785.106（3.13×）、cheek Laplacian 91.938→93.388（+1.58%）、全脸 +1.37%、chroma 1.052→0.877、active 0.4948 不变、enhance0 97/97 帧差 0。
- **脸颊 Tenengrad +25.0% 评估**：`docs/adr/0011-lipsync-v3-60s-photo-e2e-cheek-assessment.md` 用 11 个参数变体（gamma 0.35/0.45/0.50、mask axes、center、detail_strength、post_sharpen 等）证明降低 Tenengrad 均伴随嘴部清晰度或脸颊 Lap 退化；决定**保留 v2 融合参数**并记录单 4s 样本/单人脸/固定 ROI 局限；非商用许可红线未变，算法/依赖/契约零改动（`wav2lip_core.py`/runner/`lip-sync.ts` diff 为空）。
- 文档：`docs/15`、`docs/10`、`docs/review/lipsync-upgrade-2026-12-25/README.md` §8、ADR-0011；测试/集成：check 94；相关单测 42 pass/2 skip；全量 unit 独立 283/282 pass/1 skip；口型相关 52/51 pass/1 skip；集成 8/8。

### 1.4 T-70｜独立复核 Phase C + 美工复验 + 产品验收
- 独立 QA 报告：`docs/review/independent-browser-2026-12-29/REPORT-phase3-v32.md`（3 个原子提交 `3d6f32c`/`af4761c`/`8e06281`，合并 `ef3cc23`）：
  - 综合 **Go（P0/P1=0）**：UI Go（P2 0 新增，Phase A 3 项全部关闭）；PPT Go（P2-1 安全余量观察）；口型 Go（P2-2 脸颊 Tenengrad/单样本范围、P2-3 E2E 日志编码观察）；
  - 独立复跑：Chrome 236/236、57/57、25/25；PPT 68/68 SHA 一致；口型 5 组 runner SHA 一致 + 60s 照片 E2E 1/1 pass；check 94；全量 unit 283/282/1 skip；PPT 58/58；口型 52/51/1；未改动既有测试/QA 阈值（防作弊核对通过）。
- PM 美工复验：`docs/reports/acceptance/2026-12-29-devflow-v32-visual-rereview.md`（通过 P0/P1=0）。
- PM 合并后全量串行验证：`node --test --test-concurrency=1 tests/unit/*.test.mjs tests/integration/*.test.mjs` → 351 tests / 345 pass / 5 fail / 1 skipped；5 fail 全部为 `tests/integration/recovery.test.mjs` 与 QA 并发服务抢占默认端口 8895（`IT_RECOVERY_PORT`），改用空闲端口 `IT_RECOVERY_PORT=8893` 复跑 **5/5 pass**，即合并 main 有效 **350 pass / 0 product fail / 1 skip**；`node scripts/check.mjs` 94 modules parse。详见 §2。

## 2. 最终验证证据（真实输出）

| 验证项 | 来源 | 实际结果 |
| --- | --- | --- |
| check | PM / QA / workers | ✓ 94 modules parse |
| 合并后全量（PM） | `node --test --test-concurrency=1 tests/unit/*.test.mjs tests/integration/*.test.mjs`（af858b8 合并三支） | 351 tests / 345 pass / 5 fail（均 recovery 端口 8895 被 QA 并发占用）/ 1 skip；`IT_RECOVERY_PORT=8893 node --test tests/integration/recovery.test.mjs` → 5/5 pass；有效 350 pass / 0 fail / 1 skip |
| 全量 unit（QA 独立） | `node --test tests/unit/*.test.mjs` | 283 tests / 282 pass / 0 fail / 1 skipped（22.3s） |
| PPT 单测+集成（QA 独立） | PPT 相关 unit + `tests/integration/ppt-storyboard.test.mjs` | 58/58 pass（31.2s） |
| 口型相关（QA 独立） | 口型 unit/integration | 52 tests / 51 pass / 0 fail / 1 skipped（143.4s） |
| UI 浏览器（QA 独立，空闲环境） | `browser-recheck` / `mobile-check` / `ui-smoke`（真实 Chrome/CDP，隔离 temp data + 端口 8895/8896/9333） | **236/236**、**57/57**、**25/25**（含 40s 真实渲染 done@100%、1080×1920 readyState=4 播放）；无溢出/console error/资源 404；既有脚本/阈值零修改 |
| PPT v3.2 复现（QA 独立） | 临时 detached worktree af858b8 `render-v32-fixtures.mjs` | 68/68 渲染、0 fail、wall 50.49s；68 PNG + 68 timeline + 14 联系表 SHA256 与提交证据逐字节一致；long4/long40 9:16 2 行完整无单行回退；extreme5 5步16:9/1:1 3 行完整；44/48 core v31 逐字节一致 + 4 项预期变化 |
| 口型 60s 上传照片 E2E（实现者） | `E2E=1 node --test tests/e2e/render-60s-photo.test.mjs` | 1/1 pass；render 259.89s；成片 76.4s / 1080×1920 / 7,845,418B；口型 111.6s/1907 帧；全片解码 0 错；真实 Wav2Lip、无缓存/回退 |
| 口型 60s 上传照片 E2E（QA 独立复跑） | 同上（模型 hermit `.tools/research-lipsync/models/wav2lip-onnx-hq`） | 1/1 pass；render 196.67s；成片 76.4s / 1080×1920 / 7,946,484B；口型 102.4s；全片解码 0 错；`cached:false`/`fallback:false`/warnings [] |
| 口型 4s A/B + variants（QA 独立） | 真实 Wav2Lip ONNX runner 5 组 + 指标 | 5/5 exit 0；SHA 与 v2 一致；mouth 2.42×、cheek Lap +1.58%、全脸 +1.37%、chroma 1.052→0.877、active 不变；enhance0 97/97 帧差 0 |
| 独立复核 | `REPORT-phase3-v32.md`（`ef3cc23`） | UI/PPT/口型均 Go；综合 P0/P1=0；P2 见 §4 |
| 美工复验 | `2026-12-29-devflow-v32-visual-rereview.md` | 通过 P0/P1=0；Phase A UI 3 项 P2 全部关闭 |
| 部署检查 | `https://devflow.codit.top/api/health` | 530（服务器不可达/未恢复）；本轮未部署、无线上抽检 |

## 3. 验收判断

- **本地产品/技术验收：Go（可合入/推送；带已知 P2）** — P0/P1=0；独立复核与美工复验均通过；计划先行、原子提交、可回滚；`origin/main` 已推送 `ef3cc23`；T-67..T-70 全部交付。
- **对外商用发布/生产上线：No-Go 暂缓**：
  1. `devflow.codit.top` 仍 530（事项 28 Needs you；需托管方/负责人恢复服务器），本轮未部署、无线上真实浏览器/抽帧复验；
  2. **Wav2Lip 非商用/研究许可红线未变**：正式商用需 Sync Labs 商业授权/API 或 GPU 替换 MuseTalk/LatentSync 等（本轮未实测 GPU；本机 CPU-only）；
  3. 60s 上传照片 E2E 已本机真实通过（两次），但不等于线上容器/GPU 性能与全量并发验证；30s 2D E2E 与 60s 2D E2E 既有基线未改动；
  4. PPT 原生 PPTX/Office 兼容仍无 LibreOffice/Office 验证；极端文案上限见 §4。

## 4. 已知差距 / P2（不阻塞本地验收）

- **PPT v3.2 P2-1（安全余量）**：9:16 5 步极长 `long5/long405` 卡底距字幕线仅 2px（1080p）/0px（720p），当前无 footer、无实际重叠、时间线校验通过；后续调字号/内边距需注意。极端上限：5 步 16:9/1:1 详情 1080p >约 40 字/720p >约 34 字第 3 行省略；5 步标题 >约 13–14 字省略；单条详情抽取上限 48 字。
- **口型 v3 P2-2（脸颊 Tenengrad）**：cheek Laplacian 已收敛 +1.58%，脸颊 Tenengrad 仍 +25.0%（172.225→215.285）；ADR-0011 参数诊断支持保留 v2（降低 Tenengrad 会牺牲嘴部清晰度/脸颊 Lap）；诊断仅单 4s 样本/单人脸/固定 ROI，后续多视频/多人脸再评估。
- **口型 v3 P2-3（日志编码）**：`e2e-60s-photo.log` 有 396 个 `U+FFFD` 替换字符（Python runner 进度行 stdout 编码误读）；核心报告 JSON/断言/成片不受影响；后续可显式 UTF-8/GBK 解码。
- **UI P2-5（观感）**：移动预览手机 150px 紧凑，预览内标题/副标题为 10–10.5px 装饰性缩略；表单正文/触控正常；可接受。
- **沿用上轮 P2/边界**：Wav2Lip 非商用许可；无 GPU/Docker；无 LibreOffice/Office；移动端其他非本轮页面未改；`docs/review` 证据包含较大 PNG/视频（总计约 40MB+，符合项目证据规范）；全量 integration 并发测试注意端口隔离（`IT_RECOVERY_PORT` / QA 8895 冲突）。
- **流程改进观察**：UI worker 在并发 CPU 重渲染下跑 `ui-smoke` 超时（21/25），空闲环境 QA 复跑 25/25；后续浏览器重渲染类门禁建议串行/避开 60s 口型 E2E，避免误判；worker 时间盒到点后由 PM 收尾并在独立 QA 复核后关闭。

## 5. 交付物 / 提交批次 / 回滚

### 5.1 提交批次（小量、多批次、原子；均已在 origin/main）
| 阶段 | 提交 |
| --- | --- |
| 计划/任务 | `e531615` docs(plan) v3.2 计划；`7350e53` docs(tasks) T-67..T-70 |
| UI v3.2 | `b7744cb` fix(ui) styles.css；`bfe75d0` test(ui) 浏览器证据；`455a6ce` docs(ui) 报告；merge `af858b8` |
| PPT v3.2 | `6927a80` fix(ppt) 9:16 极长详情；`3062c8d` fix(ppt) 5 步 16:9/1:1；`26b9836` test(ppt)；`96f3856` docs(ppt)；`bb84187` docs(evidence) 68 渲染；`72629b1` docs(ppt) 交付报告；merge `4dc22fc` |
| 口型 v3 | `2c1badd` test(lipsync) 60s 照片 E2E；`1a81a75` docs(lipsync)；`8f372fe` docs(evidence) 4s/60s/诊断；`26c9646` docs(evidence) 日志；`68c0bed` docs(lipsync) 引用修正；merge `9090841` |
| QA Phase C | `3d6f32c` test(review) probe 脚本；`af4761c` docs(review) 证据；`8e06281` docs(review) 报告；merge `ef3cc23` |
| 验收 | 本报告 + 美工复验 + 任务清单更新（独立 docs 提交，见 git log） |

### 5.2 回滚方式
- 每个逻辑提交/合并均可独立 `git revert <sha>`（合并提交可用 `git revert -m 1 <merge>` 或 revert 其分支提交后再合并）；无 DB schema/数据迁移，无需数据回滚。
- 已知良好基线：`e82368c`（v3.1/v2 验收）或 `85e9105`（v3.2 起点）；整轮回退可 `git revert` 上述批次或部署回退到基线镜像（服务器恢复后）。
- 证据文件随提交保留；若需释放仓库体积可后续用 git-filter-repo/LFS 迁移（当前未执行，避免改写共享历史）。

## 6. 后续建议
1. 服务器恢复后（事项 28）部署 `ef3cc23` 并按验收清单补线上复验：`/api/health`、桌面/移动真实浏览器（browser-recheck/mobile-check/ui-smoke 隔离数据）、真实 30/60s 出片抽帧（2D 与上传照片 Wav2Lip）、PPT 新模板 16:9/1:1/sketch 线上 after。
2. 商用决策：Wav2Lip 授权或 GPU 替代路线；决定后可按计划单独立项。
3. 口型后续：E2E 日志编码修复（小任务）；多人脸 4s 样本评估脸颊 Tenengrad；60s 上传照片在容器/GPU 的性能基准。
4. PPT 后续：极端详情安全余量/超长文案上限（生成端字数约束）；原生 PPTX 导出评估（需 Office/LibreOffice）。
5. UI 后续：其他未覆盖页面/组件的响应式与按钮规范延续检查；将 `ui-smoke` 渲染类测试调度与重渲染 E2E 错峰。
