# 独立 QA / 美工验收报告：T-72 reveal.js + T-73 mowshon/lipsync（Pilot）

- **验收角色**：独立验收人（非实现者；未修改产品功能代码、未合并/推送 main、未触碰 8130 服务/Cloudflare/DNS/主数据）
- **验收日期**：2026-12-31
- **验收基线**：`main`（本机 `D:\workspace\git\ai\orca\devflow-ai`，HEAD `4390203`，含 T-74 报告 `1654694`/`4390203`；T-72/T-73 分支基线均为 `86ecad5`）
- **验收对象**：
  - **T-72 `hakimel/reveal.js` 6.0.2（MIT）**：分支 `ym1623/marron`，worktree `C:\Users\admin\orca\workspaces\devflow-ai\marron`；commits `f334530`（vendor+notice）、`3270956`（feat）、`fb03564`（tests+60s E2E）、`236c731`（REPORT+tracker）、`d28e04f`（evidence）。
  - **T-73 `mowshon/lipsync` 0.1.0（PyPI / GitHub）**：分支 `ym1623/ling`，worktree `C:\Users\admin\orca\workspaces\devflow-ai\ling`；commits `313d312`（feat）、`1fee1d3`（tests+4s smoke+60s E2E）、`bea6a62`（README/evidence/notice）。
- **独立证据副本**：本目录 `qa-evidence/`（从保留的 60s 成片与独立复跑产物抽取，见 §5）。

---

## 0. 结论（Go / No-Go）

| 项目 | 真实对接 | 1 分钟成片（55–65s / 9:16 1080×1920 / H.264+AAC / 全解码） | 自动测试与回归 | UI / 美工 | P0 | P1 | P2 | 验收结论 | 是否允许合并 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **T-72 reveal.js** | ✅ 真实 HTML→本机 Chrome 截图→PNG 入成片；非 Pillow 冒充 | ✅ 独立复跑 59.5s / 1080×1920 / 25fps / H.264+AAC / 6.25MB / 解码 0 错；PPT 镜头干净 | ✅ check 96 modules；新增 unit 6/6、integration 3/3、相关回归 9/9；全量 unit 287 pass/2 skip/0 fail；60s E2E 独立复跑 PASS | ✅ 桌面 1440×900 + 移动 390×844 + 不可用态；独立重截验证通过，无 P0/P1 | 0 | 0 | 4 | **T-72: Go** | **允许**（小批次合并；保留 P2） |
| **T-73 mowshon/lipsync** | ✅ 真实 `lipsync.LipSync.sync` 调用；缓存/审计/健康/降级契约齐全；默认 `wav2lip-onnx` 未变 | ❌ 成片参数合格（59.5s / 1080×1920 / H.264+AAC / 5.99MB / 解码 0 错），但 **全屏口播与 PiP 人脸随时间累积退化/方形重影**（P1-1） | ✅ check 94 modules；新增 unit 6/6、集成/回归 14/14；全量 unit 287 pass/2 skip/0 fail；真实 4s smoke 独立复跑 PASS | ✅ 无 UI 代码改动；独立核验默认 UI 无回归（桌面/移动、无 console 错误、无横向溢出）；成片视觉不通过（同 P1-1） | 0 | **1** | 3 | **T-73: No-Go** | **不允许**；退回实现者修复后复验，不合并 |

**最终状态：`QA_REJECT`** —— 因 **T-73 存在 1 个 P1（成片视觉）**，T-73 不合并、退回实现者修复；**T-72 单独评估为 Go**，无 P0/P1，可按流程小批次合并。
T-72/T-73 均仅在各自特性分支，**main 未被修改、无需回滚 main**；不要 push/merge main。

---

## 1. T-72：`hakimel/reveal.js` 6.0.2 验收明细

### 1.1 真实对接核验（读 diff + 独立运行）— 通过

- **调用链真实**：`backend/src/ppt-reveal.ts`（新增 927 行）`buildRevealPptHtml()` 生成 reveal.js 标准结构（`.reveal > .slides > section`，引用 vendored `reset.css`/`reveal.css`/`reveal.js`，无 CDN/无 `file://`）；`renderRevealPpt()` 启动临时 `127.0.0.1` Node HTTP 服务（`/deck/<token>.html` + `/vendor/reveal/*`）；`findChrome()` 定位本机 Chrome/Edge；通过 CDP `Emulation.setDeviceMetricsOverride` + `Page.navigate` 加载页面，等待 `Reveal.initialize()`、`document.fonts.ready`、`Reveal.layout()`、双 rAF 后读取页面诊断（版本/激活 slide/缺失元素/越界/溢出）并 `Page.captureScreenshot` 输出 1080×1920 PNG；任何异常（无 Chrome、超时、页面异常、溢出、尺寸不符、空 PNG）均抛带 code 的 `RevealRenderError`，不伪装成功。
- **PNG 真实进入成片**：`backend/src/ppt-storyboard.ts` `buildPptPreviewPng()` 默认 `builtin` 仍走原 `renderTimelinePreview`（Pillow）；`renderer='reveal-js'` 时走真实 Chrome 截图，失败/模板不支持时显式 `onFallback(reason)` 并回退 Pillow，元数据标 `renderer/rendererRequested/rendererFallbackReason`。`backend/src/illustration.ts` 将实际/请求渲染器写入 `media.illustrations`；`pipeline.ts` 对 `renderer==='reveal-js'` 的 PPT 镜头跳过 motion-engine 重绘（避免覆盖 reveal 截图），直接以 `ppt-<shotId>.png` 作为静态全帧插图交给 FFmpeg；日志输出 `reveal.js 已渲染 N 个 PPT 分镜（本机 Chrome 无头截图，PNG 入成片）`、`renderedWith` 含 `reveal.js 分镜（N 镜）`；降级时写 warn 且不写入 reveal 标签。
- **默认路径不变**：`resolvePptRenderer()` 优先级 项目显式 > 全局 > 默认 `builtin`；`GET /api/bootstrap` 默认 `settings.render.pptRenderer='builtin'`；`effectiveEnhancements` 保持旧四字段；`RenderEnhancements`/`RenderOverrides` 旧字段兼容；`PUT /api/settings` / `PATCH /api/projects` 非法值 400。
- **Vendor / 许可**：`frontend/public/vendor/reveal/{reveal.js,reveal.css,reset.css,LICENSE}` 与报告哈希逐一复核一致（reveal.js `AA1BBBF2…`、reveal.css `615EE850…`、reset.css `39413C34…`、LICENSE `B2883E4B…`；`licenses/reveal.js-MIT.txt` 与 vendor LICENSE 同哈希）；文件头为 reveal.js MIT（`Copyright (C) 2011-2026 Hakim El Hattab`），含 `6.0.2` 标记；`THIRD_PARTY_NOTICES.md` §1/§4/§7、`licenses/README.md`、`docs/13-stream-submission/04-third-party-licenses.md` 均登记版本/commit/哈希/许可；无 test/docs/demo/plugin 大文件。
- **无假测试/绕过**：只新增 3 个测试文件（`git diff --name-status 86ecad5..HEAD -- tests/` 全为 `A`，未改旧测试）；新增单测用真实 Chrome 渲染全部 5 个模板并做 PNG 结构/诊断断言；集成测试用真实服务 + 真实 Chrome 生成 steps/quote PNG；60s E2E 删除 `DEVFLOW_LIP_SYNC_FAKE`、使用真实 Wav2Lip 且禁用 reveal 降级警告。默认 Pillow 回归由集成测试覆盖。
- **仓库清洁**：`git diff --stat 86ecad5..HEAD` 新增仅代码/测试/文档/证据及 vendor；无 `.mp4`、权重、`.tools`、`data/`、DB、密钥入库；最大新增文件为 UI 截图（~590KB）与 vendor JS（119KB）。

### 1.2 1 分钟成片核验 — 通过

**独立复跑（新缓存/独立临时 data，非实现者原产物）**：
- 命令：`E2E=1 node --test tests/e2e/render-60s-reveal.test.mjs`（env：`VOICESTAGE_TOOLS`/`FFMPEG_PATH`/`FFPROBE_PATH`/`E2E_REVEAL_IMAGE` 指向主仓库只读头像、`E2E_LIPSYNC_MODEL_DIR` 只读模型、`E2E_REVEAL_EVIDENCE_DIR=redfish/.tmp/qa-reveal-e2e-60s`、`E2E_REVEAL_KEEP_DATA=1`；独立端口 8931）。
- 结果：**PASS**（test 278.7s；render wall **227.36s**）；项目 `prj_3e9b59eb5a` / job `job_7c8176cad5`；成片 `C:\Users\admin\AppData\Local\Temp\devflow-e2e-60s-reveal-wrdbva\media\projects\prj_3e9b59eb5a\video.mp4`。
- 独立 `ffprobe`：`59.500s`、`1080×1920`、`h264 High yuv420p`、`25fps`、`aac 24000Hz mono`、`6,253,490 B`、`sha256 2DD74B2F40A302D4A1F4D150675811235C29344BE83B0E600798E7EEB315EF9E`；`ffmpeg -v error -i video.mp4 -f null -` 退出 0、无 stderr。
- 真实 reveal 证据：`reveal.renderLog = "reveal.js 已渲染 2 个 PPT 分镜（本机 Chrome 无头截图，PNG 入成片）：shot-02:ppt-steps、shot-04:ppt-quote"`；`fallbackWarnings=[]`；`renderedWith = "Edge TTS + Wav2Lip 照片口型 + reveal.js 分镜（2 镜） + PPT 风分镜 + 分镜动效 + FFmpeg"`；PPT PNG 哈希与实现者原证据完全一致（steps `92a7e3f6…` 198,831B；quote `247d8824…` 221,205B），说明渲染确定性且非 Pillow 图冒充；`finalIllustrations` 中 shot-02/04 `renderer='reveal-js'`、`rendererFallbackReason=null`；`lipSync` 为真实 `Wav2Lip 照片口型`、无缓存命中/无回退；`jobWarnings=[]`。独立复跑报告副本：`qa-evidence/reveal-60s-e2e-report-independent.json`。
- **保留的原 60s 成片**同样独立核对：`devflow-e2e-60s-reveal-Xp0uyE/.../video.mp4`（59.5s、1080×1920、6,441,433B、`sha256 1A24E0D3…`，解码 0 错），与实现者 REPORT/报告 JSON 完全一致。
- **目检（联系表 + reveal 原图 + 独立抽帧 `qa-evidence/reveal-60s-independent-t13.95-steps.jpg`、`…-t34.45-quote.jpg`）**：
  - `ppt-steps`：标题「4 步流程」、4 张卡片、右侧「4步」指标、底部 attribution 层级清晰，文字无溢出/截断/孤字，无白屏/残影/双曝；PiP 与指标/标题不重叠，底部字幕不遮挡卡片或页脚。
  - `ppt-quote`：深色卡+暖橙描边，「这句话：好内容不是灵感，是流程」与署名、引号装饰完整，无穿线/溢出；底部字幕在安全区，不遮挡卡片。
  - 手绘镜头与全屏口播镜头（Wav2Lip）画面正常；PiP、字幕、水印位置与既有成片一致。
  - 实现者已声明的 P2：reveal 镜头按「一镜一张最终帧 PNG」静态入片（FFmpeg 仍做镜间淡入淡出），不逐帧编码页内转场。

### 1.3 自动测试与回归（独立执行）

| 命令 | 结果 |
| --- | --- |
| `node scripts/check.mjs` | ✅ `✓ 96 modules parse` |
| `node --test tests/unit/ppt-reveal.test.mjs` | ✅ 6 pass / 0 fail（7.6s；含真实 Chrome 渲染 5 模板、图像诊断非空 PNG、Chrome 不可用严格报错、显式回退内置、默认/优先级/校验） |
| `node --test "tests/unit/*.test.mjs"`（注入主仓库只读 tools 环境） | ✅ tests 289：**287 pass / 2 skip / 0 fail**（约 43s）。注：一次与 T-73 全量单测并发时旧测试 `underline.test.mjs` 出现 1 次瞬时失败；单独运行 3/3 pass、单独全量复跑 0 fail，非 T-72 改动引入 |
| `node --test tests/integration/ppt-reveal.test.mjs`（tools env） | ✅ 3 pass / 0 fail（33.3s；health/bootstrap 选项与默认 builtin；真实服务生成 reveal steps+quote PNG；全局/项目/null 优先级、非法值 400、builtin 回归） |
| `node --test --test-concurrency=1 tests/integration/settings-priority.test.mjs tests/integration/ppt-storyboard.test.mjs`（tools env + ffmpeg 入 PATH） | ✅ 9 pass / 0 fail（42.8s；settings 4 + ppt-storyboard 5）。注：首次仅设 `FFMPEG_PATH` 未把 ffmpeg 加入 PATH 时 `ppt-storyboard.test.mjs` 旧 `ensureBg` 调用 `ffmpeg` 失败（环境问题，与报告备注一致）；按报告方式补 PATH 后全过 |
| `E2E=1 node --test tests/e2e/render-60s-reveal.test.mjs` | ✅ 1 pass / 0 fail（278.7s；见 §1.2） |
| 独立 UI 截图脚本（复制 `capture-ui-evidence.mjs`，ROOT 指向 marron、端口 8941/8942、独立临时 data） | ✅ 真实 Chrome/CDP 6 项检查全过、`consoleErrors=[]`（见 §1.4；证据 `qa-evidence/reveal-ui-evidence-independent.json`） |

### 1.4 UI / 美工验收（`visual-design-review` 清单）— 通过（P0=0，P1=0）

独立用真实 Chrome 重截（端口 8941 正常、8942 指定无效 `DEVFLOW_CHROME_PATH` 不可用态；桌面 1440×900、移动 390×844；新临时 data），逐张目检实现者截图与独立重截结果一致：

- 桌面设置页：新增「PPT 渲染器」select 值与选项正确（`内置 Pillow（默认）` / `reveal.js（Chrome 截图）`）；健康卡新增「reveal.js PPT 渲染」= `可用 · reveal.js 6.0.2 · chrome.exe`；与旧控件（口型同步/分镜动效/动效风格/PPT 分镜/保存按钮）布局、主题一致。
- 项目详情页：`PPT 渲染器 reveal.js · 项目 · Chrome 就绪` 行对齐、来源清晰，无换行破版；与 `PPT 分镜` 等既有 meta 行样式一致。
- 项目成片设置弹窗：`PPT 渲染器` 选择框与「继承全局（当前：reveal.js · 项目覆盖）」标签正确；「当前生效状态」摘要 `reveal.js · 项目 · Chrome 就绪`；桌面弹窗无横向溢出、滚动正常。
- 移动 390×844：设置页选择框 rect `252×44`（实测高度 44px）、项目弹窗 `300×44`；`overflowX=false`；长 modal 既有滚动行为正常，文案不截断。
- 不可用态（8942）：健康卡显示 `未就绪` + `指定的 Chrome/Edge 不存在：C:/definitely-missing/Chrome/chrome.exe`（两行内完整显示），页面仍可操作/保存，无横向溢出。
- 8 类清单：①主题一致 ✅ ②字体层级 ✅（标签/辅助说明/对比度与旧控件一致，无孤字/截断）③间距栅格 ✅ ④按钮/可点区域 ✅（新增 select 44px；沿用既有控件）⑤交互与状态 ✅（继承/项目覆盖/null/非法 400/不可用态/摘要一致，无死按钮，`consoleErrors=[]`）⑥响应式 ✅（无横向溢出/重叠）⑦成片视觉内容 ✅（PPT 两模板清晰、对齐/留白/层级合理，无白屏/残影/溢出/遮挡；静态入片为已知 P2）⑧一致性细节 ✅（文案、来源、badge、无 404/报错）。

### 1.5 T-72 问题清单

**P0：无。P1：无。**

**P2（不阻断 Go，记录为已知差距/后续优化）**：
1. **reveal 镜头静态帧入片**：使用 reveal.js 截图最终帧 PNG 经 FFmpeg 镜间淡入淡出，不逐帧编码 reveal 页内转场动画；README/REPORT 已披露。若产品要求页内动画需另设计时间轴逐帧截图链路。
2. **quotation 文本「这句话：」前缀**：`shot-04` 继承 v3.2 `extractQuote` 既有抽取结果「这句话：好内容不是灵感，是流程」，内置 Pillow 模式同样如此，非 reveal 引入；可在后续文本抽取优化。
3. **Windows Wav2Lip 进度日志乱码**：`e2e-60s-reveal-job-log.txt` 中 `口型同步进度：����…` 为既有 T-70 P2，不影响成片与参数；独立复跑同样出现。
4. **reveal.js 依赖本机浏览器**：不可用时降级区明确可见（健康卡 + 可保存），但选择框未禁用；渲染时会显式回退 Pillow 并写 warn/元数据，不冒充成功。另：`REPORT.md` 实现者 unit 统计 281 pass/8 skip 与独立环境 287 pass/2 skip 的差异来自本机工具链（Python/ffmpeg）可用性，非伪造。
5. UI 小建议（不影响验收）：项目弹窗在移动端内容较长（既有 modal 高度 ~1949px 可滚动）；reval 健康卡成功态只显示 `reveal.js 6.0.2 · chrome.exe`，可考虑附带版本来源/路径 tooltip。

---

## 2. T-73：`mowshon/lipsync` 验收明细

### 2.1 真实对接核验（读 diff + 独立运行）— 通过

- **真实调用**：`backend/engines/mowshon_lipsync_runner.py`（新增 453 行）真实 `from lipsync import LipSync`、`lip = LipSync(model='wav2lip', checkpoint_path=..., nosmooth=True, device='cpu', cache_dir=work, img_size=96, save_cache=False, pads=[0,12,0,0], static=True, fps=..., ffmpeg_loglevel='error', box=SCRFD框)` 并执行 `lip.sync(image, audio_wav, raw_out)`；随后用显式 ffmpeg 转码为无声 H.264/yuv420p（长边 ≤1280），输出 JSON 审计（lipsync 版本/路径/hash、torch、checkpoint hash、SCRFD box/score、帧数/耗时、avMode=stub 等）。本机安装的 `lipsync 0.1.0`（`site-packages/lipsync/__init__.py` SHA256 `415bee13…`）被真实 import/执行；`av` stub 仅因上游顶层 `import av` 而图片路径不使用，审计明确记录 `avMode=stub`。
- **provider 隔离与默认不变**：新增 `LipSyncSelectableProvider='wav2lip-onnx'|'mowshon'`；`resolveLipSyncProvider()` 优先级 env（含 `none` kill switch）> 项目 `lipSyncProvider` > 全局 `render.lipSyncProvider` > 默认 `wav2lip-onnx`；项目字段通过迁移 `0006_project_lip_sync_provider.sql` 持久化；`/api/health` 的 `lipSync.providers` 同时返回两个 provider 状态（权重/依赖/许可提示）；mowshon 缓存 key 含 `provider=mowshon`、checkpoint SHA256、SCRFD SHA256、runner hash、参数版本，`CacheMeta.provider` 校验隔离；真实运行命令/engine 写入 `media.lipSync` 与日志。默认 `wav2lip-onnx` 分支保持原校验/缓存/降级/日志契约。
- **许可与降级红线**：`THIRD_PARTY_NOTICES.md`、`.env.example`、README 均保留「mowshon/lipsync 与 wav2lip_gan.pth 仅个人/研究/非商用，不得进入对外商用发布包/镜像/便携包」；权重未入 git/镜像；缺失权重/依赖/超时/人脸拒绝/失败均抛明确 `LipSyncError` 并 warn 回退静态角色，不冒充成功；权重哈希与来源在报告中登记。
- **仓库清洁**：`git diff --name-status 86ecad5..HEAD` 新增为 runner、迁移、frontend 无改动、测试 4 个、文档/小图证据；无 `.mp4/.pth/.onnx/.wav`/密钥入库；60s 成片仅在临时 data。
- **无假测试**：新测试 4 个文件均为 `A`，未改旧测试；unit/integration 使用 `DEVFLOW_LIP_SYNC_FAKE` 仅作确定性管道测试并断言 fake 标记；真实 4s smoke/60s E2E 显式 `delete DEVFLOW_LIP_SYNC_FAKE`、使用真实权重/真实 `lipsync`，断言 `engine='mowshon/lipsync'`、真实命令、无回退警告。
- **独立复跑真实 4s smoke**：`E2E=1 node --test tests/e2e/mowshon-smoke.test.mjs`（参数 `E2E_MOWSHON_PYTHON=...\.tools\wav2lip\env\Scripts\python.exe`、`E2E_MOWSHON_CHECKPOINT=...\.tools\wav2lip\checkpoints\wav2lip_gan.pth`、`E2E_LIPSYNC_MODEL_DIR=...\data\models\wav2lip-onnx-hq`）→ **PASS**（37.4s；wallMs 23673）；输出 480×640 / 97 帧 / 3.88s / 89,537 B / 无音轨 H.264 / 解码 0 错；`engine.engine='mowshon/lipsync'`、`checkpointSourceKind=training_checkpoint`、`box=[10,516,69,396]`（SCRFD，score 0.8338）、`avMode=stub`；第二次命中缓存同 cacheKey。证据 `qa-evidence/mowshon-smoke-4s-independent.json`。

### 2.2 1 分钟成片核验 — **不通过（P1-1）**

**保留成片独立核对**：
- 保留临时 data `C:\Users\admin\AppData\Local\Temp\devflow-e2e-60s-mowshon-L5BHbZ` 仍存在；成片 `media\projects\prj_57b45e10b1\video.mp4` 独立 `ffprobe`：`59.500s`、`1080×1920`、`h264 High yuv420p`、`25fps`、`aac 24000Hz mono`、`5,995,560 B`、`sha256 DEBBA5F2EFFF1F613B11E0C8ADB3D0AD4E42E1A2CBC8C72C62D381DAEB545566`；`ffmpeg -v error -i video.mp4 -f null -` 退出 0；与 `e2e-60s-mowshon-report.json` / `.log` 完全一致（`prj_57b45e10b1` / `job_114e933ecc` / render 221.26s；`lipSync.provider='mowshon'`、`cached=false`、1486 帧、59.44s、1280×714、`inferenceMs=82049`、checkpoint sha256 `188686b2…`、真实命令含 `mowshon_lipsync_runner.py --checkpoint ... --detector-dir ...`、`renderedWith='Edge TTS + mowshon/lipsync 照片口型 + PPT 风分镜 + 分镜动效 + FFmpeg'`；日志无口型回退 warn）。
- 保留的 driver 输出 `cache\lipsync\454ddf…\result.mp4`（1280×714、59.44s、1486 帧、1,529,101B）同样存在并复现下述问题。

**P1-1（阻断）：mowshon 口型基座视频随时间累积退化，成片全屏口播与后段 PiP 出现明显方形替换块/重影模糊**

- **现象（亲自看 `read_image`；独立抽帧证据见 `qa-evidence/`）**：
  - 实际成片（不是仅 driver）在 `48.0s` 全屏口播画面（`qa-evidence/mowshon-60s-t48-full.jpg`，另实现者已提交的 `frame-07.jpg` 即 48s 同样可见）：整张脸下半部被一个边界分明的矩形模糊块覆盖，出现重影/双层五官/下颌错位，与开头干净人脸差异巨大（对照 `frame-01/02` 及独立抽帧）。
  - 实际成片在 `56.0s` 过渡帧及右上角 PiP（`qa-evidence/mowshon-60s-t56-full.jpg`、`mowshon-60s-t56-pip-crop.jpg`）：PiP 小窗内人脸同样糊成重影块；`58.3s` outro 叠在退化全屏人脸之上。
  - 实际成片按报告自身 `sampleTimes`（0.8/8/16/24/32/40/48/58.3s）独立重抽的联系表 `qa-evidence/mowshon-60s-actual-sampletimes.jpg` 显示：`0.8s`（全屏口播）尚可、`8s` 全屏带 PiP、`16s` PPT steps、`24s` 手绘、`32s` 全屏口播、`40s` 手绘、`48s` 严重退化全屏、`58.3s` outro 退化。实现者提交的 `contact-sheet-60s.jpg` 用 `fps=2/15` 抽帧（约 8 帧多落在插图/字卡上），只在 48s/末段暴露部分退化，且 README 把这问题降级描述为 P2「全屏特写时更软、可见方形替换边界」，**与实际严重程度不符**，也未在 60s E2E 中做任何视觉质量断言。
- **根因（已定位并独立复现）**：
  - `mowshon_lipsync_runner.py:334-354` 以 `static=True` 一次性调用上游 `LipSync.sync()`；上游 `lipsync.py` `_perform_inference()` 按 `wav2lip_batch_size=128` 分批；`static=True` 时 `_write_predicted_frames()` 把 96×96 预测脸放大后**原地写回** `frame` 数组（`f[y1:y2, x1:x2] = p_resized`），而该数组正被后续批次继续当作输入（`static`/单帧路径下的浅拷贝与视图），导致每 128 帧一档把上一批放大后的模糊脸再次送进模型，逐批累积重采样/重影。
  - 数学关系：25fps 下每批 128 帧 ≈ 5.1s；`4s`（97 帧）仅 1 批，所以 4s smoke 看不出；`60s`（1486 帧）有 12 批，退化随播放时间加剧（约 1–8s 轻，16s+ 可见方形边界，48s 后严重）。
  - **独立复现（不依赖实现者 60s 产物）**：把保留成片音频截 24s（16k mono wav），直接在 OS 临时目录 `C:\Users\admin\AppData\Local\Temp\qa-repro8` 运行同一 runner（同 `avatar.jpg`、同 state_dict checkpoint `188686b2…`、同 SCRFD 模型、`--fps 25 --device cpu`）：
    - `4s` 输入 → 97 帧（1 批）画面干净；
    - `8s` → 197 帧（2 批）仅轻微；
    - `24s` → 597 帧（5 批）、23.88s、box `[23,609,482,874]`：`t=1s` 干净（`qa-evidence/mowshon-driver24s-t1.jpg`）→ `t=11s` 出现清晰矩形替换块与模糊（`mowshon-driver24s-t11.jpg`）→ `t=21s / 23.5s` 严重重影/糊块（`mowshon-driver24s-t23.5.jpg`）。命令行与输出 JSON：`elapsedMs=34088`、`inferenceMs=25003`、`frames=597`、`width=1280`、`height=714`、`faceScore=0.8218`。
  - **结论**：真实对接本身成立（不是假调用/别名），但当前集成直接把上游 static 多批问路的缺陷带入成片，60s 成片在关键口播/收尾段落视觉不可接受；按 `visual-design-review` 清单第 7 类与坏味道「全屏人脸/素材严重模糊」及本门禁「P0/P1 必须为 0 才 Go」判定为 **P1**（非 P2）。
- **修复要求（退回实现者）**：
  1. 在自研 runner 内消除上游原地覆写：例如子类/包装 `LipSync` 重写 `_perform_inference`/`_write_predicted_frames`，保证每批输入都从**原始未改动帧**取脸、预测仅写入输出帧副本（不得改回源帧）；或按 ≤128 帧分块、每块用原始图重新初始化（注意音频 mel 相位与拼接一致性）；不要修改 site-packages 或提交权重。
  2. 增加多批回归测试：至少 6–10s 输入（≥2 批）断言源图不被原地修改/后段人脸区域清晰度不退化（可比较末批与首批人脸区域清晰度或断言 `full_frames` 未被逐批覆盖），并保留 4s 单批 smoke；在 60s E2E 中增加/导出全屏口播基座帧（0.5s、8.5s、48s、56s、58s 等）与 PiP 放大帧并人工/指标复核，避免证据只覆盖插图帧。
  3. 修复后重跑 4s 真实 smoke + 60s 真实 E2E（新缓存），更新 README/REPORT 如实描述能力与限制，重新提交独立 QA 复验；复验前 **T-73 不合并**。

### 2.3 自动测试与回归（独立执行）

| 命令 | 结果 |
| --- | --- |
| `node scripts/check.mjs` | ✅ `✓ 94 modules parse` |
| `node --test tests/unit/mowshon-lipsync.test.mjs` | ✅ 6 pass / 0 fail（规范化/优先级/默认不变、双 provider 健康、缓存 key 隔离、fake 元数据、明确错误码、checkpoint 路径） |
| `node --test "tests/unit/*.test.mjs"`（tools env） | ✅ tests 289：**287 pass / 2 skip / 0 fail**（约 43s；含新增 6 例） |
| `node --test --test-concurrency=1 tests/integration/mowshon-provider.test.mjs tests/integration/lipsync-fallback.test.mjs tests/integration/lip-sync-status.test.mjs tests/integration/lip-sync-health.test.mjs tests/integration/settings-priority.test.mjs` | ✅ 14 pass / 0 fail（203s；含 provider 选择/400、假引擎管道日志/元数据、既有降级/缓存、status/health、settings 优先级） |
| `E2E=1 node --test tests/e2e/mowshon-smoke.test.mjs`（真实 Python/权重/SCRFD） | ✅ PASS（37.4s；见 §2.1；证据 `qa-evidence/mowshon-smoke-4s-independent.json`） |
| 真实 runner 24s 独立复现 | ✅ 完成（见 §2.2 P1-1；PASS 指命令成功，同时暴露视觉退化） |
| 独立默认 UI 截图（端口 8943、临时 data、真实 Chrome 1440×900 + 390×844） | ✅ 页面正常、`consoleErrors=[]`、无横向溢出；见 §2.4；证据 `qa-evidence/ling-default-ui-evidence-independent.json` |

> 未重跑 60s mowshon E2E（成本约 4 分钟；且已用保留的 60s 成片 + driver + 独立 24s runner 复现 P1，证据充分）；未重跑既有 Wav2Lip 60s 回归（已核对实现者报告 JSON 的 ffprobe/日志/renderedWith 与代码/回归测试，且 4s 真实 smoke 中 ONNX 环境健康通过）。

### 2.4 UI / 美工验收 — 默认 UI 无回归；成片视觉不通过（P1-1）

- **无 UI 代码改动**：`git diff --name-status 86ecad5..HEAD -- frontend/` 为空；mowshon 仅通过项目/全局设置 API 与环境变量配置（任务允许）。默认 UI 与基线一致，不存在新增控件截断/对齐/触控尺寸问题。
- **独立默认 UI 核验**：端口 8943 起独立服务（临时 data、真实 Chrome、`DEVFLOW_AUTH_MODE=off`），桌面 1440×900 与移动 390×844 打开 `/settings`：页面标题/导航/引擎健康卡正常渲染；`overflowX=false`；`consoleErrors=[]`；`bootstrap.settings.render` 含 `lipSyncProvider`（默认 `wav2lip-onnx`），`/api/health` `lipSync.provider='wav2lip-onnx'` 且 `providers=['wav2lip-onnx','mowshon']`；无 `pptRenderer`（符合 T-73 无 UI 改动）。桌面截图见 `redfish/.tmp/qa-ling-ui/ling-settings-desktop-1440x900.png`，证据 JSON 见 `qa-evidence/ling-default-ui-evidence-independent.json`。
- **成片视觉**：见 §2.2 P1-1（全屏口播/PiP 后段严重退化），不通过；字幕可读、PPT/手绘分镜正常、嘴部有动作但基座脸质量问题构成 P1。

### 2.5 T-73 问题清单

**P0：无。**

**P1（阻断，必须修复后复验）**：
- **P1-1 成片口型基座随时间累积退化/方形重影**：见 §2.2（复现：保留 60s 成片 `48s/56s/58.3s` + 独立 24s runner 复现；证据 `qa-evidence/mowshon-60s-t48-full.jpg`、`mowshon-60s-t56-full.jpg`、`mowshon-60s-t56-pip-crop.jpg`、`mowshon-60s-actual-sampletimes.jpg`、`mowshon-driver24s-t1.jpg`、`-t11.jpg`、`-t23.5.jpg`；实现者 `frame-07.jpg` 亦可见）。修复要求见 §2.2。

**P2（修复 P1 后保留/记录）**：
1. 60s 报告 `health.providers['wav2lip-onnx'].ready=false`（该次运行未配置 ONNX Python 环境）；双 provider ready 已由独立 4s smoke 验证（本报告 env 下两 provider ready=true）。
2. 全屏口播使用横幅头像居中裁切，脸部特写偏大；既有构图行为，非本次 provider 引入。
3. 60s 运行残留 `work/` 副本在临时 data（README 已说明）；当前代码在 runner 结束清理（独立 4s smoke 命令 `--work ...\work\mowshon-work-*`，缓存内无残留）。
4. 无 mowshon UI 选择器（仅配置字段/env）；任务允许，属已知差距；若后续开放 UI 需按 `visual-design-review` 走查。
5. 60s 证据抽帧/联系表偏重插图与字卡，未单列全屏口播基座帧与 PiP 放大帧；与 P1-1 一并改进，避免遗漏基座视觉退化。

---

## 3. 未验证项与说明（如实记录）

1. **T-73 60s mowshon E2E 未端到端重跑**：已独立核验保留 60s 成片（ffprobe/全解码/sha256/报告日志一致性/抽帧目检）并用同 runner 独立 24s 真实调用复现 P1；不重跑 60s 不影响 P1 结论。修复 P1 后必须重跑 60s 再验收。
2. **既有 Wav2Lip 60s 回归未重跑**：已核对实现者 `tests/wav2lip-60s-regression-report.json`（`prj_b0550b6e77`、76.4s、1080×1920、H.264+AAC、7,768,039B、renderedWith 含 Wav2Lip 照片口型、无回退）与代码/既有回归测试（lipsync-fallback 等 5 项通过）；4s 真实 smoke 中 Wav2Lip ONNX provider `ready=true`。
3. **音频主观听感未验收**：未人工试听成片音轨；音画时长/编码用 ffprobe/解码核对，口型真实性用真实调用日志/审计元数据 + 逐帧口型变化目检（T-73 的基座退化与音频无关）。
4. **打包产物未实际构建**：未实际构建 Docker 镜像/Windows 便携 exe 核对 reveal vendor 是否随包；已读 `THIRD_PARTY_NOTICES.md` 与 `frontend/public/vendor/reveal` 位置确认静态资源收集机制应自动包含（实现者报告声明）。
5. 运行环境说明：依赖主仓库只读 `.tools`（ffmpeg/ffprobe、pyenv、wav2lip env）与只读模型/头像；外部进程若读到工作区包装数据时采用 OS 临时目录副本（4s smoke/24s 复现/60s E2E 均如此），未当作产品 bug；未触碰 8130 服务、主 `data/`、Cloudflare/DNS/隧道。

---

## 4. 复跑命令与输出摘要（便于复核）

```powershell
# 公共只读工具环境（不写主仓库）
$env:VOICESTAGE_TOOLS='D:\workspace\git\ai\orca\devflow-ai\.tools'
$env:VOICESTAGE_PYTHON='...\.tools\pyenv\Scripts\python.exe'
$env:FFMPEG_PATH='...\.tools\ffmpeg\bin\ffmpeg.exe'
$env:FFPROBE_PATH='...\.tools\ffmpeg\bin\ffprobe.exe'
$env:PATH="$env:PATH;D:\workspace\git\ai\orca\devflow-ai\.tools\ffmpeg\bin"

# T-72 (marron)
node scripts/check.mjs                                       # ✓ 96 modules parse
node --test tests/unit/ppt-reveal.test.mjs                    # 6 pass / 0 fail
node --test "tests/unit/*.test.mjs"                           # 289 tests: 287 pass / 2 skip / 0 fail
node --test tests/integration/ppt-reveal.test.mjs             # 3 pass / 0 fail
node --test --test-concurrency=1 tests/integration/settings-priority.test.mjs tests/integration/ppt-storyboard.test.mjs  # 9 pass / 0 fail
$env:E2E='1'; $env:E2E_REVEAL_EVIDENCE_DIR='...\qa-reveal-e2e-60s'; $env:E2E_REVEAL_KEEP_DATA='1'
$env:E2E_REVEAL_IMAGE='D:\workspace\git\ai\orca\devflow-ai\data\media\avatars\upload-bc401f38.jpg'
$env:E2E_LIPSYNC_MODEL_DIR='D:\workspace\git\ai\orca\devflow-ai\data\models\wav2lip-onnx-hq'
$env:E2E_LIPSYNC_PYTHON='...\.tools\wav2lip\env\Scripts\python.exe'
node --test tests/e2e/render-60s-reveal.test.mjs              # 1 pass; render 227.36s; 59.5s/1080x1920/6,253,490B; decode 0 err
# 独立 UI 重截：复制 capture-ui-evidence.mjs 到临时目录，ROOT=marron，portA=8941/portB=8942
node capture-ui-evidence.mjs                                  # checks 全 true; consoleErrors=[]

# T-73 (ling)
node scripts/check.mjs                                       # ✓ 94 modules parse
node --test tests/unit/mowshon-lipsync.test.mjs               # 6 pass / 0 fail
node --test "tests/unit/*.test.mjs"                           # 289 tests: 287 pass / 2 skip / 0 fail
node --test --test-concurrency=1 tests/integration/mowshon-provider.test.mjs tests/integration/lipsync-fallback.test.mjs tests/integration/lip-sync-status.test.mjs tests/integration/lip-sync-health.test.mjs tests/integration/settings-priority.test.mjs  # 14 pass / 0 fail
$env:E2E='1'; $env:E2E_MOWSHON_PYTHON='...\.tools\wav2lip\env\Scripts\python.exe'
$env:E2E_MOWSHON_CHECKPOINT='...\.tools\wav2lip\checkpoints\wav2lip_gan.pth'
$env:E2E_LIPSYNC_MODEL_DIR='D:\workspace\git\ai\orca\devflow-ai\data\models\wav2lip-onnx-hq'
node --test tests/e2e/mowshon-smoke.test.mjs                  # 1 pass; 480x640/97f/3.88s/89,537B silent H.264; cache hit second

# T-73 P1 独立 runner 复现（OS 临时目录 qa-repro8；4s/8s/24s 音频）
& "...\.tools\wav2lip\env\Scripts\python.exe" `
  "C:\Users\admin\orca\workspaces\devflow-ai\ling\backend\engines\mowshon_lipsync_runner.py" `
  --image avatar.jpg --audio audio-24s.wav --out out-24s.mp4 --work work24 `
  --checkpoint checkpoint.pth --detector-dir models --fps 25 --device cpu --ffmpeg $env:FFMPEG_PATH
# → 597 帧 / 23.88s / 1280x714 / box [23,609,482,874]；t=1s 干净，t=11s 方形模糊，t=21s/23.5s 严重重影（qa-evidence/mowshon-driver24s-*.jpg）
```

---

## 5. 关键证据清单

| 证据 | 路径 / 值 |
| --- | --- |
| T-72 实现者报告/证据 | `marron/docs/review/integration-2026-12-31/reveal-js/`（REPORT.md、e2e report/log、contact-sheet、frames、reveal-steps/quote.png、6 张 UI 截图、ui-evidence.json） |
| T-72 独立 60s 复跑报告 | `qa-evidence/reveal-60s-e2e-report-independent.json`（`prj_3e9b59eb5a` / `job_7c8176cad5`） |
| T-72 独立 60s 视频（临时保留） | `C:\Users\admin\AppData\Local\Temp\devflow-e2e-60s-reveal-wrdbva\media\projects\prj_3e9b59eb5a\video.mp4`（6,253,490B；sha256 `2DD74B2F…`） |
| T-72 保留原 60s 视频 | `C:\Users\admin\AppData\Local\Temp\devflow-e2e-60s-reveal-Xp0uyE\media\projects\prj_889bc4c76c\video.mp4`（6,441,433B；sha256 `1A24E0D3…`） |
| T-72 独立 UI 证据 | `qa-evidence/reveal-ui-evidence-independent.json`；独立 60s 抽帧 `reveal-60s-independent-t13.95-steps.jpg`、`reveal-60s-independent-t34.45-quote.jpg`（sha256 与实现者 `reveal-steps.png` `92a7e3f6…` / `reveal-quote.png` `247d8824…` 对应） |
| T-73 实现者报告/证据 | `ling/docs/review/integration-2026-12-31/mowshon-lipsync/`（README.md、e2e report/log、contact-sheet-60s.jpg、frame-01..08.jpg、poster.jpg、tests/） |
| T-73 保留 60s 成片 | `C:\Users\admin\AppData\Local\Temp\devflow-e2e-60s-mowshon-L5BHbZ\media\projects\prj_57b45e10b1\video.mp4`（5,995,560B；sha256 `DEBBA5F2…`）；driver `...\cache\lipsync\454ddf…\result.mp4` |
| T-73 P1 独立证据（本报告目录） | `qa-evidence/mowshon-60s-t48-full.jpg`（实际 60s 成片 48s 全屏退化）、`mowshon-60s-t56-full.jpg`、`mowshon-60s-t56-pip-crop.jpg`（PiP 退化）、`mowshon-60s-actual-sampletimes.jpg`（按报告 sampleTimes 实际重抽 8 帧）、`mowshon-driver24s-t1.jpg`/`-t11.jpg`/`-t23.5.jpg`（独立 24s runner 复现梯度） |
| T-73 独立 4s smoke 报告 | `qa-evidence/mowshon-smoke-4s-independent.json` |
| T-73 独立默认 UI 证据 | `qa-evidence/ling-default-ui-evidence-independent.json`（`consoleErrors=[]`、`overflowX=false`、默认 `lipSyncProvider=wav2lip-onnx`） |
| 许可/合规核验 | reveal vendor 4 文件哈希与 REPORT/THIRD_PARTY_NOTICES 一致；`licenses/reveal.js-MIT.txt` 与 vendor LICENSE 同哈希；T-73 权重未入库，非商用红线保留在 THIRD_PARTY_NOTICES/.env.example/README |

---

## 6. 给 PM / 协调者的处理建议

1. **T-72：Go** —— 允许合并（小批次提交：`f334530`、`3270956`、`fb03564`、`236c731`、`d28e04f`，或按仓库流程 squash/保留原子提交）；保留上述 P2 作为已知差距；不 push/merge main 由 PM/授权人按门禁执行。
2. **T-73：No-Go** —— **不合并**；退回实现者修复 P1-1（runner 消除上游 static 多批原地覆写导致的累积退化；补多批回归与全屏/PiP 证据；重跑 4s+60s 真实 E2E 并更新报告）；修复后由独立 QA 复验 §2.2 要求与 60s 成片全屏/PiP 画面，P0/P1 清零后再议合并。
3. 本次验收为独立 QA/美工验收，不代表产品最终上线签字；未触碰 8130/主数据/Cloudflare/DNS/隧道。

---

*验收人：独立 QA worker（Orca task `task_46c7d272c1ee`）；本报告与 `qa-evidence/` 以单个 docs commit 提交在 `docs/qa-pilot-2026-12-31`（基于验收 worktree HEAD `4390203`，未改产品代码、未合并 main）。*
