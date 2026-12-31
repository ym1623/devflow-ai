# T-72 Pilot 对接报告：`hakimel/reveal.js` 实际接入 devflow-ai

- **状态**：`READY_FOR_QA`（实现、1 分钟成片、自动测试、实现者 UI/视觉证据均完成；独立 QA / PM UI 验收与合并待执行）
- **项目**：`hakimel/reveal.js`（MIT）— PPT 分镜渲染模式
- **日期**：2026-12-31
- **分支/worktree**：`ym1623/marron`（Orca worktree `C:\Users\admin\orca\workspaces\devflow-ai\marron`），基线 `main=86ecad5`
- **代码 commit**：
  - `f334530` `chore(vendor): vendor reveal.js 6.0.2 MIT dist files and register license`
  - `3270956` `feat(ppt): add optional reveal.js storyboard renderer with explicit fallback`
  - `fb03564` `test(ppt): cover reveal.js renderer, fallback, precedence and 60s E2E`
  - 本报告与台账/证据的 docs/evidence 提交随后提交在同一分支（见 `git log --oneline 86ecad5..HEAD`）
- **不触碰**：未修改主仓库工作树、未停/重启本地 8130 服务、未修改 Cloudflare/DNS/隧道/主 `data/`；所有验证用独立临时 `VOICESTAGE_DATA` 和独立端口（8931/8933/8934）。

## 1. 实际对接内容（不是文案/别名）

### 1.1 开关与默认路径
- 新增可选设置 `render.pptRenderer = 'builtin' | 'reveal-js'`，以及项目级覆盖 `project.renderOverrides.pptRenderer`；优先级 **项目显式 > 全局设置 > 默认 `builtin`**（`resolvePptRenderer`，`backend/src/enhancements.ts:260`）。
- 默认仍为内置 Pillow 渲染：`buildPptPreviewPng` 在 `renderer !== 'reveal-js'` 时调用原 `renderTimelinePreview`，v3.2 默认路径与既有测试保持不变；既有 `RenderEnhancements` 四字段契约不变。
- `PUT /api/settings` 与 `PATCH /api/projects/:id` 严格校验新值（非法值返回 400，不静默落库）；`/api/health`、`/api/bootstrap` 暴露 `reveal` 可用性（vendor 是否存在、版本、Chrome 路径/不可用原因、支持的模板）。
- 设置页与项目「成片设置」弹窗新增「PPT 渲染器」下拉（继承全局/内置 Pillow/reveal.js），项目详情页与弹窗摘要显示当前渲染器及来源；健康卡显示 `reveal.js PPT 渲染` 可用/未就绪原因；默认 UI 结构与旧控件保持。

### 1.2 真实 reveal.js 调用链
1. **HTML 生成**：`backend/src/ppt-reveal.ts:398 buildRevealPptHtml(timeline)` 使用 reveal.js 标准结构 `<div class="reveal"><div class="slides"><section class="ppt-slide ...">` 和 vendored `reset.css` / `reveal.css` / `reveal.js`，把 v3.2 `MotionTimeline` 的元素（形状/文本/徽标/metric/箭头/线，含 `textLines` 换行、安全区坐标、颜色/字号层级、quote 顺序与署名、steps 卡片/编号/rail）渲染为真实 reveal.js 幻灯片；5 个模板（`ppt-steps`、`ppt-compare-cards`、`ppt-metrics`、`ppt-quote`、`ppt-matrix`）均已适配并真实截图验证，不再只限于两个模板；未知模板显式报 `REVEAL_UNSUPPORTED_TEMPLATE` 并由调用方回退内置。
2. **本机 HTTP 提供页面/资源**：`renderRevealPpt`（`backend/src/ppt-reveal.ts:690`）启动临时 `127.0.0.1` Node HTTP 服务，`/deck/<token>.html` 返回生成的 HTML，`/vendor/reveal/*` 由 Node 读取工作区真实文件返回（Chrome 不直接 `file://` 访问，也不引入 CDN/在线依赖）。
3. **headless Chrome/Edge + CDP 截图**：`findChrome`（`backend/src/ppt-reveal.ts:120`）定位本机 Chrome/Edge（支持 `DEVFLOW_CHROME_PATH` 显式覆盖；显式路径无效时不静默换浏览器）；通过 CDP `Emulation.setDeviceMetricsOverride` 固定 1080×1920（或 720p/16:9/1:1 等 timeline 尺寸）、`Page.navigate` 加载页面，等待 `Reveal.initialize()` + `document.fonts.ready` + `Reveal.layout()` + 双 rAF 后读取页面诊断并 `Page.captureScreenshot`。页面诊断检查：reveal.js 版本/激活 slide/元素数量/缺失元素/文本行或元素 `overflow` 越界；任何异常（页面报错、超时、溢出、尺寸不符、PNG 空/过小）都会抛出带 code 的错误，不伪装成功。本机实测 Chrome `Chrome/155.0.8059.86`，单张 reveal 渲染约 0.7–0.8s。
4. **进入成片**：`media.illustrations` 的 PPT 条目记录实际渲染器 `renderer/rendererRequested/rendererFallbackReason`；`pipeline.ts` 在 reveal-js 成功时跳过 motion-engine 的 timeline 重绘（否则会覆盖 reveal 截图），把 reveal.js 生成的 `ppt-<shotId>.png` 作为静态全帧 PPT 镜头直接送入 FFmpeg 合成（`pipeline.ts:470`），并复制到项目媒体目录。日志输出 `reveal.js 已渲染 2 个 PPT 分镜（本机 Chrome 无头截图，PNG 入成片）...`（`pipeline.ts:418-424`），`media.renderedWith` 明确包含 `reveal.js 分镜（N 镜）`（`pipeline.ts:622/784`）。
5. **显式降级**：Chrome 不存在/启动失败/超时/页面错误/溢出/模板不支持时，`buildPptPreviewPng`（`backend/src/ppt-storyboard.ts:4004`）调用 `onFallback(reason)` 记录原因并回退内置 Pillow 预览，返回 `renderer:'builtin', requested:'reveal-js', fallbackReason:'reveal.js 渲染失败（REVEAL_CHROME_UNAVAILABLE）...回退内置 Pillow...'`；pipeline 写 warn 日志并在媒体元数据保留 `rendererFallbackReason`，`renderedWith` 不会写成 reveal.js。单元测试覆盖「Chrome 不可用严格报错 + 显式回退内置 + 默认路径不变」。

## 2. 第三方合规（reveal.js vendor）
- **项目/版本**：`hakimel/reveal.js` npm `reveal.js@6.0.2`，npm 元数据 `gitHead=75dff6f515d2d08df0c32cf2b7328b89425c6f25`，MIT（Copyright (C) 2011-2026 Hakim El Hattab, http://hakim.se, and reveal.js contributors）。
- **仅 vendor 必要发行文件（未修改、无 CDN）**：
  - `frontend/public/vendor/reveal/reveal.js`（118,912 B，sha256 `AA1BBBF2617B23A623B23612CB3C5BDB63DE512E652BF20FCFA832B045D37844`）
  - `frontend/public/vendor/reveal/reveal.css`（53,963 B，sha256 `615EE850CBBB98A0F688B60ED37B21819A3F54C9F3E6F20E33E63693AB74A0C0`）
  - `frontend/public/vendor/reveal/reset.css`（594 B，sha256 `39413C3490FDCF826427C26FF4C1EE59EA961A0AA8507C18454E0C6DC96C12D8`）
  - `frontend/public/vendor/reveal/LICENSE`（1,108 B，sha256 `B2883E4B610BFA1B4D8FFF84C4D4B825CC7D553CBD9FEC4777C04068A2859DC0`）
- `licenses/reveal.js-MIT.txt` 为同文本副本；`THIRD_PARTY_NOTICES.md`（§1 表、§4、§7）、`licenses/README.md`、`docs/13-stream-submission/04-third-party-licenses.md` 已登记版本/来源/commit/许可/文件哈希。
- 未引入 reveal.js 的 test/docs/demo/plugin 大文件；未提交权重、`.tools`、`data/`、DB 或视频本体。便携构建会随 `frontend/public` 自动携带 vendor 文件与 LICENSE。

## 3. 1 分钟成片实测（真实调用证据）

- **执行方式**：`E2E=1 node --test tests/e2e/render-60s-reveal.test.mjs`（opt-in E2E，真实启动 worktree 代码的独立服务，端口 `8931`，独立临时 `VOICESTAGE_DATA`，`DEVFLOW_AUTH_MODE=off`，模型由主仓库只读复制到临时 data 后使用）。
- **临时项目/作业**：
  - 项目 id：`prj_889bc4c76c`；job id：`job_e94be041af`
  - 临时 data：`C:\Users\admin\AppData\Local\Temp\devflow-e2e-60s-reveal-Xp0uyE`（**保留**，视频本体不提交 git）
  - 成片路径：`C:\Users\admin\AppData\Local\Temp\devflow-e2e-60s-reveal-Xp0uyE\media\projects\prj_889bc4c76c\video.mp4`
  - 视频参数：**59.500s**、**1080×1920**、25fps、**6,441,433 B**、H.264 High `yuv420p` + AAC 24kHz 单声道，整体码率 866,075 bps；`ffmpeg -v error -i video.mp4 -f null -` 全片解码退出 0、stderr 为空（耗时 1.687s）；`ffprobe` 校验通过。
  - 渲染耗时：render wall **288.88s**（E2E 总计 314.88s）；任务日志耗时分解：`耗时分解：配音 22.0s · 插图 8.0s · 人物动画 0.0s · 口型同步 134.5s · 分镜动画 39.9s · 合成 82.8s · 总耗时 287.3s`。
- **脚本/素材**：7 镜 246 字《好内容不是灵感，是流程》（`shot-01..shot-07`），`voiceId=vo_yunxi`（Edge TTS，7 段 provider=edge、重试 0、降级否，实际整轨 59.5s），头像为主仓库 `data/media/avatars/upload-bc401f38.jpg`（sha256 `a739ad15fa6070a0887bbf35d5dc133d6c6711f5cccd495faceda474a69bfd15`）上传为「主理人」（id `av_up_8174cfb0`，kind upload），`render.lipSync='on'` → 真实 **Wav2Lip 照片口型**：日志 `口型同步开始：Wav2Lip 照片口型（CPU）` → `照片级口型合成完成（Wav2Lip，CPU）`（1486 帧，134.5s，无缓存命中、无降级/回退 warning）。
- **reveal.js 真实调用证据**：
  - 最终媒体 `renderedWith`：`Edge TTS + Wav2Lip 照片口型 + reveal.js 分镜（2 镜） + PPT 风分镜 + 分镜动效 + FFmpeg`
  - 任务日志：
    - `reveal.js 已渲染 2 个 PPT 分镜（本机 Chrome 无头截图，PNG 入成片）：shot-02:ppt-steps、shot-04:ppt-quote`
    - `已为 7 个镜头配好手绘/PPT 分镜（成片插入 7 张，其中自定义 0 张）`
    - `分镜动效已生成（5 镜，缓存命中 0 镜，风格 business）；reveal.js PPT 分镜 2 镜使用截图 PNG 静态入片`
    - 警告列表为空（`jobWarnings: []`；无 reveal.js 失败/回退、无口型失败/回退）。
  - PPT 镜头：
    - `shot-02`：`ppt-steps`，显示窗口 9.5s–18.4s；reveal PNG `ppt-shot-02.png` 1080×1920 / 198,831 B / sha256 `92a7e3f6f0dc477103ffa51cfd5887c98e285b764d567072e8ba121cd92627b4`；证据副本 `reveal-steps.png`。
    - `shot-04`：`ppt-quote`，显示窗口 32.5s–36.4s；reveal PNG `ppt-shot-04.png` 1080×1920 / 221,205 B / sha256 `247d8824a05082f534014fc25ffe1bb1542e8ae2c321774e94776b200b4735c2`；证据副本 `reveal-quote.png`。
  - 成片抽帧（`frames/frame-03..05` 为 steps，`frame-07..09` 为 quote）均命中 reveal.js 画面，无白屏/溢出：例如 steps 中段帧（11.0s）`meanLuma=33.93, stdLuma=32.88, colorBuckets=186`；quote 中段帧（34.45s）`meanLuma=35.04, stdLuma=37.61, colorBuckets=169`；所有 12 帧 `stdLuma>=6`，PPT 帧 `brightRatio>0.01`、`stdLuma>=12`、`meanLuma<235`。
- **成片视觉证据**（均已提交到本目录）：
  - `contact-sheet.jpg`：12 帧 4×3 联系表（开场/7 镜中点/每张 reveal PPT 的入镜与靠后帧，覆盖全部 7 镜与 2 个 reveal PPT 镜头）；目检：PPT 镜头无白屏/溢出/孤字，顶部 PiP 与右上指标不重叠，底部字幕不遮挡 reveal 页脚，主理人 PiP 与口型画面正常。
  - `poster.jpg`（成片 poster，1080×1920）、`frames/frame-01..12.jpg`（360×640 抽帧）。
  - `e2e-60s-reveal-report.json`、`e2e-60s-reveal-job-log.txt`（完整任务日志，含 garbled 进度行；见已知问题 P2）。

## 4. 自动测试结果

| 命令 | 结果 |
| --- | --- |
| `node scripts/check.mjs` | ✓ 96 modules parse |
| `node --test tests/unit/ppt-reveal.test.mjs` | 6/6 pass（配置/优先级/校验、HTML 生成、5 模板真实 Chrome 截图、Chrome 不可用严格报错与显式回退内置、默认内置回归） |
| `node --test tests/unit/*.test.mjs` | 289 tests：281 pass / 8 skipped（环境依赖）/ 0 fail |
| `node --test tests/integration/ppt-reveal.test.mjs` | 3/3 pass（health/bootstrap 选项、项目覆盖 reveal-js 生成 steps+quote PNG、全局/项目/null 优先级、非法值 400、默认 builtin 回归） |
| `node --test --test-concurrency=1 tests/integration/settings-priority.test.mjs tests/integration/ppt-storyboard.test.mjs`（`PATH`/`VOICESTAGE_TOOLS` 指向主仓库只读 `.tools`） | settings-priority 4/4 pass；ppt-storyboard 5/5 pass（首次因 worktree 无 `.tools` 且 `ffmpeg` 不在 PATH 导致既有测试 `prepareData` 无法生成背景图；复用主仓库 `.tools` 只读加入 PATH/环境后 5/5 通过，与本改动无关） |
| `E2E=1 node --test tests/e2e/render-60s-reveal.test.mjs` | 1/1 pass（真实 Chrome + Wav2Lip + Edge TTS + reveal.js 60s 成片，见 §3） |
| `node docs/review/integration-2026-12-31/reveal-js/capture-ui-evidence.mjs` | 真实 Chrome/CDP 截图 + 断言全过（见 §5） |

> 备注：未跑全量 `npm test`（包含所有 integration/e2e，耗时且部分项目依赖本机数据/工具）；已跑全量 unit + 新增/相关 integration + 完整 60s E2E。`tests/unit` 8 项 skip 为既有 Python/ffmpeg/POSIX 环境依赖测试（合计 289 项）。

## 5. UI/美工实现者证据与已知 P2

- **真实 Chrome 截图**（`ui-evidence.json` 记录断言全过，consoleErrors=[]）：
  - 桌面 1440×900：`ui-settings-desktop-1440x900.png`（全局设置页「PPT 渲染器」= reveal.js，健康卡「reveal.js PPT 渲染 可用 · reveal.js 6.0.2 · chrome.exe」）、`ui-project-detail-desktop-1440x900.png`（项目信息 `PPT 渲染器 reveal.js · 项目 · Chrome 就绪`）、`ui-project-modal-desktop-1440x900.png`（项目成片设置弹窗，PPT 渲染器选择 reveal.js，摘要 `reveal.js · 项目 · Chrome 就绪`）。
  - 移动 390×844：`ui-settings-mobile-390x844.png`（PPT 渲染器选择框在屏内，高 44px 触控目标，无横向溢出）、`ui-project-modal-mobile-390x844.png`（弹窗内选择框宽 300px，无横向溢出）。
  - 不可用态：`ui-settings-unavailable-desktop-1440x900.png`（独立 server 指定无效 `DEVFLOW_CHROME_PATH`，健康卡「reveal.js PPT 渲染 未就绪 · 指定的 Chrome/Edge 不存在：...」，页面仍可选/可保存，无横向溢出）。
- 实现者目检结论：旧控件（口型同步/分镜动效/动效风格/PPT 分镜/健康卡/保存按钮）布局与主题未破坏；新选择框文案、触控高度（44px）、移动端换行正常。最终 UI/美工验收由独立 QA/PM 执行。
- **已知 P2 / 说明**：
  1. `reveal.js` 在成片中按「一镜一张稳定最终帧 PNG」静态入片（FFmpeg 仍做镜间淡入淡出），不把 reveal.js 的页内转场动画逐帧编码；这是为了把真实 reveal.js 截图产物直接送入现有静态分镜合成链路，避免被 motion-engine 重绘覆盖。若后续需要页内动画，可另行把 reveal.js 时间轴逐帧截取接入。
  2. `shot-04` 的 quote 文本沿用现有 v3.2 `extractQuote` 结果，显示为「这句话：好内容不是灵感，是流程」（`这句话：` 前缀为既有文本抽取行为，内置 Pillow 模式同样如此，不是 reveal.js 引入）；不影响顺序/署名/安全区。
  3. 既有 P2：Windows 下 Wav2Lip 进度日志中文在任务日志中乱码（`e2e-60s-reveal-job-log.txt` 中可见），与本改动无关（T-70 已记录）；不影响渲染与成片。
  4. reveal.js 模式需要本机 Chrome/Edge（无浏览器时自动显式回退内置 Pillow 并记录），不新增常驻服务；默认仍内置渲染，无需浏览器。
  5. `effectiveEnhancements` 保持原有四字段结构（避免破坏 v3.2 API 测试），PPT 渲染器由 `resolvePptRenderer` 解析并在 UI/健康接口/媒体元数据中展示；API 消费者可读 `settings.render.pptRenderer` / `project.renderOverrides.pptRenderer`。

## 6. 复现命令

```powershell
# 静态检查 + 新增/全量 unit
node scripts/check.mjs
node --test tests/unit/ppt-reveal.test.mjs
node --test tests/unit/*.test.mjs

# 集成（工具复用主仓库 .tools 只读）
$env:VOICESTAGE_TOOLS='D:\workspace\git\ai\orca\devflow-ai\.tools'
$env:VOICESTAGE_PYTHON='D:\workspace\git\ai\orca\devflow-ai\.tools\pyenv\Scripts\python.exe'
$env:FFMPEG_PATH='D:\workspace\git\ai\orca\devflow-ai\.tools\ffmpeg\bin\ffmpeg.exe'
$env:FFPROBE_PATH='D:\workspace\git\ai\orca\devflow-ai\.tools\ffmpeg\bin\ffprobe.exe'
node --test tests/integration/ppt-reveal.test.mjs

# 1 分钟成片（约 5 分钟；视频留临时 data，证据写本目录）
$env:E2E='1'
$env:E2E_REVEAL_EVIDENCE_DIR='docs/review/integration-2026-12-31/reveal-js'
$env:E2E_REVEAL_KEEP_DATA='1'
$env:E2E_REVEAL_IMAGE='D:\workspace\git\ai\orca\devflow-ai\data\media\avatars\upload-bc401f38.jpg'
$env:E2E_LIPSYNC_MODEL_DIR='D:\workspace\git\ai\orca\devflow-ai\data\models\wav2lip-onnx-hq'
$env:E2E_LIPSYNC_PYTHON='D:\workspace\git\ai\orca\devflow-ai\.tools\wav2lip\env\Scripts\python.exe'
node --test tests/e2e/render-60s-reveal.test.mjs

# UI 证据（桌面 1440x900 + 移动 390x844 + 不可用态）
node docs/review/integration-2026-12-31/reveal-js/capture-ui-evidence.mjs
```

## 7. 结论

`hakimel/reveal.js` 已在 devflow-ai 中形成真实、可开关、可审计的 PPT 分镜渲染模式：真实 reveal.js 6.0.2 页面经本机 HTTP + headless Chrome 截图进入 1 分钟成片（2 个 PPT 镜头，59.5s，1080×1920，H.264+AAC，全片解码 0 错），默认内置路径回归通过，失败/不可用会显式降级并记录。当前状态 **READY_FOR_QA**，等待独立 QA/PM 完成 UI/美工验收后由 PM 决定合并；未合并到 main。
