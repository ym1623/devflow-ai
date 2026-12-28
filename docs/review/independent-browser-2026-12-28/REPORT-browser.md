# 独立浏览器复验报告 — 事项 39 Phase A（本地 UI 实测 + 独立验证准备）

- **日期**：2026-12-28（系统时间）
- **角色**：独立复核/QA worker（非实现者；本阶段**未修改** `backend/**`、`frontend/**`、既有产品测试、`docs/06-task-list.md`）
- **复核基线**：`main` `2cf38ed`（`docs(acceptance): record PPT/lipsync upgrade, 169-repo research, visual review, E2E 30s pass and Go/No-Go`）
- **分支/worktree**：`ym1623/larvacean` @ `C:\Users\admin\orca\workspaces\devflow-ai\larvacean`（独立 worktree，从 main `2cf38ed` 起步；未 push/deploy）
- **范围**：当前 main 的真实浏览器 UI 复验 + Phase B（PPT v3.1 / 口型 v2）独立验证工具与 before 基线准备；**不评判尚未交付的 A/B v3.1 改动**
- **结论（Phase A）**：真实浏览器复验**通过**（无 P0/P1 阻断项；2 项产品既有 P2 观察见 §6）；3 个新模板标签（`关键数据` / `金句观点` / `四象限矩阵`）在 API 与项目详情插图面板均实际渲染可见；Phase B 工具已就绪并在当前 main 上跑通 baseline/self-test。所有结论均有实际截图/日志/JSON 证据，未跑的项在 §8 列明。

---

## 1. 本地服务、端口与数据隔离

| 项 | 实际值 |
| --- | --- |
| 浏览器 UI 复验服务 | `http://127.0.0.1:8895`，`HOST=127.0.0.1`，`PORT=8895`，`DEVFLOW_AUTH_MODE=users`（真实登录/会话/CSRF） |
| 复验数据目录（隔离） | `%TEMP%\devflow-browser-data-20261228`（`VOICESTAGE_DATA`；全新空库启动，触发 seed） |
| `ui-smoke.mjs` 服务 | `http://127.0.0.1:8896`，`DEVFLOW_AUTH_MODE=off`（既有脚本无登录步骤），数据目录 `%TEMP%\devflow-ui-smoke-data-20261228`（独立第二份空库） |
| 工具链引用 | 未在 worktree 复制 `.tools`；通过 `VOICESTAGE_TOOLS=D:\workspace\git\ai\orca\devflow-ai\.tools` 只读引用共享工具链（Python 3.12 + Pillow 13.0.0/numpy 2.5.5；ffmpeg/ffprobe 9.1；Wav2Lip 评测 env 的 OpenCV 5.1.0/numpy 2.5.4） |
| 登录测试账号 | 仅通过临时环境变量 `DEVFLOW_BOOTSTRAP_ADMIN_USER/PASS` 注入一次性本地管理员（`qa_review` + 本地临时口令）；口令未写入任何报告、日志、脚本或 git 文件 |
| 服务启动方式 | PowerShell `Start-Process` 因系统环境同时存在 `NO_PROXY` 与 `no_proxy` 报“字典中的关键字冲突”，改用 Node detached `spawn(node, ['backend/src/server.ts'], { env, detached: true, stdio: ['ignore', logOut, logErr] })` 成功启动（未改产品代码） |
| 健康检查 | 启动后 `GET /api/health` = **200**；`health.storyboard.ready=true`，`templates=["ppt-steps","ppt-compare-cards","ppt-metrics","ppt-quote","ppt-matrix"]`；`motionEngine.ready=true`、`illustration.ready=true`、`ffmpeg.ok=true`、`tts.local.available=true`；`lipSync.ready=false/degraded`（隔离 data 无 Wav2Lip 权重，属本地环境预期） |
| 服务日志 | `logs/server.out.log`、`logs/server.err.log`、`logs/server8896.out.log`、`logs/server8896.err.log`（`VOICESTAGE_LOG=1`；`/api/health` 与 API 状态均 200） |
| 线上状态 | `devflow.codit.top` 仍 530；本轮全部本地验证，不依赖线上 |

数据隔离核对：main 的 `D:\workspace\git\ai\orca\devflow-ai\data` 未被本流程读写；本轮只写 `%TEMP%` 两份隔离 data、`%TEMP%` 临时浏览器 profile 与本复核目录。服务器进程与 Chrome 进程均只在本机临时端口运行，验证后已停止（记录见 `logs/*.pid`）。

### 1.1 浏览器与视口

- 真实 Chrome：`C:/Program Files/Google/Chrome/Application/chrome.exe`，HeadlessChrome/155.0.0.0，over CDP（`--headless=new --remote-debugging-port=...`），**不是** jsdom/静态检查。
- 桌面视口：**1440×900**（`browser-recheck.mjs`、`layout-probe.mjs`）；既有 `ui-smoke.mjs` 使用 1440×980。
- 移动视口：**390×844**（`browser-recheck.mjs`、`layout-probe.mjs`、`mobile-check.mjs`）。
- 截图写入工作树 `docs/review/independent-browser-2026-12-28/`（Node `fs.writeFileSync`/`copyFileSync`）；预览目检用 Node `fs.copyFileSync` 复制到 `%TEMP%\devflow-preview` 后 `read_image`，符合 DSH 文件保护要求。

---

## 2. 实际命令与结果（可复现）

### 2.1 Fixture 创建（真实 users 登录 + CSRF，POST /api/projects）

```powershell
node docs/review/independent-browser-2026-12-28/scripts/create-fixture.mjs `
  --base http://127.0.0.1:8895 `
  --out docs/review/independent-browser-2026-12-28/logs/fixture.json
```

- 结果：**exit 0**，`fixture.json` / `logs/fixture-run.log`。
- 5 镜头合并样本项目：`prj_0c494b43ba`（`独立复核：PPT 五模板浏览器样本`），5 个镜头文本分别命中 5 个模板分类；服务端 `selectPptShots max = 2`，实际生成 `ppt-steps` + `ppt-quote` 两张 PPT 插图，其余 3 镜为生成的手绘 fallback（与产品规则一致）。
- 3 个单镜头专门项目（用于让 3 个新标签各自物化到插图面板）：
  - `prj_f1067e5198` `独立复核：关键数据模板` → `kind=ppt-metrics`，`sceneName=关键数据`
  - `prj_6171c05199` `独立复核：金句观点模板` → `kind=ppt-quote`，`sceneName=金句观点`
  - `prj_da7310ca18` `独立复核：四象限矩阵模板` → `kind=ppt-matrix`，`sceneName=四象限矩阵`
- 另外种子数据自带示例项目；`/api/projects` 共 8 个项目（含 5 个 fixture）。

### 2.2 独立真实浏览器 recheck（桌面 + 移动）

```powershell
node docs/review/independent-browser-2026-12-28/scripts/browser-recheck.mjs `
  --base http://127.0.0.1:8895 `
  --fixture docs/review/independent-browser-2026-12-28/logs/fixture.json `
  --out docs/review/independent-browser-2026-12-28/screenshots `
  --measure-out docs/review/independent-browser-2026-12-28/logs/browser-measurements.json
```

- 结果：**236 项检查，225 通过 / 11 失败**；`logs/browser-recheck.log`、`logs/browser-measurements.json`。
- 11 项失败**全部**为桌面端同一项规范阈值：主按钮高度 38px（普通 `.btn--primary`）或 31px（顶栏/紧凑 `.btn--primary.btn--sm`）低于视觉清单“桌面主按钮 ≥40px”的阈值（详见 §6 P2-2）；**不是**溢出/报错/按钮不可用。
- 其余全部通过：
  - 桌面 1440×900 与移动 390×844 的登录、登录错误态、工作台、作品库、5 个 fixture 项目详情（分镜面板 + 插图面板）、新建向导、设置页：全部 **无横向溢出**（`scrollWidth === clientWidth`：1440/390）、无可见元素越界、无页面错误态、可见图片全部加载（broken=0）、无 console error/exception/非预期 4xx/5xx/失败请求（全流程 raw 事件 4 条均为登录页 `/api/auth/me` 401 与错误口令 `/api/auth/login` 401 的预期响应）。
  - 移动端全部页面：顶栏操作无裁切、面包屑单行（高度 19px）、h1 无孤字、可交互触控目标全部 ≥44px（各页计数 1/16/19/43/27/27/27/27/30/20）、主按钮高度 44px；`mobile-check` 独立复核 57/57 通过（下）。
  - 登录：默认态、错误口令态（内联红字 `用户名或密码错误`，提交按钮恢复可用）、真实表单登录并进入工作台均通过。

### 2.3 既有 `tests/browser/mobile-check.mjs` 原样运行

```powershell
node tests/browser/mobile-check.mjs http://127.0.0.1:8895 `
  --out docs/review/independent-browser-2026-12-28/existing-mobile-check `
  --project prj_0c494b43ba --user qa_review --pass <local-temp-password>
```

- 结果：**57/57 PASS**，exit 0；`logs/existing-mobile-check.log`、`existing-mobile-check/measurements.json`、12 张截图。
- 覆盖 `/`、`/create`、`/projects`、`/projects/prj_0c494b43ba`、`/settings`、`/jobs`、`/publish`、`/library`、`/users` 在 390×844 与 1440×900 的溢出/顶栏/面包屑/触控/孤字/项目操作行/无前端运行时错误断言；全绿。

### 2.4 既有 `tests/browser/ui-smoke.mjs` 原样运行（含真实渲染/播放/图文/设置覆盖）

```powershell
# 独立 auth-off 服务 8896（数据 %TEMP%\devflow-ui-smoke-data-20261228）
# headless Chrome CDP 9333
$env:BROWSER_SHOT_DIR = 'docs/review/independent-browser-2026-12-28/ui-smoke'
node tests/browser/ui-smoke.mjs http://127.0.0.1:8896 9333
```

- 结果：**25/25 PASS**，exit 0；`logs/ui-smoke.log`、`ui-smoke/` 13 张截图。
- 关键真实结果：改文案→保存落库；换场景重绘；手绘图标签页 5 张；渲染任务 `job_a1fd94d9ee` 入队→**done @ 100%**；成片在浏览器播放 **1080×1920 / 40.5s / readyState=4**；图文版 **7 页**；设置页口型/动效/PPT 控件与项目级覆盖/继承/清除全部断言通过；无前端异常。
- 说明：既有脚本不含登录步骤，因此在独立 8896 auth-off 服务上运行；users 模式登录流程由 2.2 与 2.3 单独实测。测试项目与 main data 无关。

### 2.5 布局定点测量（移动卡片 / 桌面侧栏）

```powershell
node docs/review/independent-browser-2026-12-28/scripts/layout-probe.mjs --base http://127.0.0.1:8895
```

- 结果：`logs/layout-probe.json`、`logs/layout-probe.log`。
- 桌面 1440×900：侧栏所有导航项完整在视口内（最后一项“设置” `top=840 bottom=882`，`hitSelf=true`；`outOfViewport=[]`），1440×980 同样正常 → **无侧栏截断**（此前缩略图观感易误判，实测排除）。
- 移动 390×844：`.illus-grid` 两列每列 **138px**；卡片标题 `.illus-card__title` 宽 112px，内部 `b` 标题 / 类型标签 / 时间被挤到 40/32/24px 宽，`四象限矩阵` 标题 2–3 行、标签 2–3 行、时间 2 行（见 §6 P2-1）。

---

## 3. 关键断言实测结果汇总

| 断言 | 桌面 1440×900 | 移动 390×844 | 证据 |
| --- | --- | --- | --- |
| 无横向溢出 `scrollWidth <= clientWidth` | 全部页面 1440=1440 | 全部页面 390=390 | `logs/browser-measurements.json`；`existing-mobile-check/measurements.json` |
| 无可见元素越界/遮挡 | 全部 clean | 全部 clean（顶栏 actions 无裁切、面包屑单行） | 同上 |
| 无 console error / 资源 404 / 请求失败 | 0 非预期（2 条登录预期 401） | 0 非预期（2 条登录预期 401） | `browser-measurements.json.problems`、`ui-smoke.log`、`existing-mobile-check.log` |
| 可见图片加载 | broken=0（dashboard 3、projects 8、项目详情 1–6、create 1） | broken=0 | `browser-measurements.json` |
| 触控目标 ≥44px（移动） | — | 全部页面 PASS（含登录 1、工作台 16、作品库 19、项目分镜 43、项目插图 27、新建 30、设置 20） | `browser-measurements.json`、`existing-mobile-check.log` |
| 主按钮尺寸 | 38px（普通）/ 31px（`.btn--sm`）→ 低于 ≥40px 规范，记 P2-2 | 全部 44px PASS | `browser-measurements.json` + §6 |
| h1 无孤字 | 全部 PASS | 全部 PASS | `browser-measurements.json`、`existing-mobile-check.log` |
| 3 个新模板标签 | 渲染 PASS | 渲染 PASS | 见 §4 + 截图 |

---

## 4. 3 个新模板标签验证结果

1. **API 文案**（浏览器已登录会话内 `fetch`）：
   - `/api/bootstrap` → `meta.pptTemplates` 5 项，name 为 `流程步骤 / 要点卡片/对比 / 关键数据 / 金句观点 / 四象限矩阵`；`health.storyboard.templates` 5 个 id 全含。
   - `/api/illustrations` → `templates` 5 项（`ppt-steps / ppt-compare-cards / ppt-metrics / ppt-quote / ppt-matrix`）。
2. **页面渲染**：
   - 合并 5 镜项目 `prj_0c494b43ba` 手绘图面板实际显示 5 张卡片，含 `流程步骤`（`0.9–7.9s`）与 `金句观点`（`23.9–28.9s`）；其余 3 镜按产品规则（最多 2 个 PPT 分镜/项目）为手绘。
   - 专门项目插图面板分别显示 **`关键数据`**（`0.9–6.9s`）、**`金句观点`**（`0.9–5.9s`）、**`四象限矩阵`**（`0.9–6.9s`），每张预览图 `1080×1920` 实际加载成功；桌面与移动均验证。
   - 设置页本地引擎/分镜健康卡片显示 5 个模板 id（含 `ppt-metrics` / `ppt-quote` / `ppt-matrix`）。
3. **结论**：3 个新模板标签在 API、项目详情插图面板、桌面与移动视口均正确出现，且配合真实渲染的 PNG 预览；通过。截图：`screenshots/desktop|mobile/06-project-{metrics,quote,matrix}-illustrations.png`、`05-project-combined-illustrations.png`。

---

## 5. 截图清单与目检结论（逐张）

路径均相对 `docs/review/independent-browser-2026-12-28/`。`screenshots/desktop/*` 为 1440×900 视口；`screenshots/mobile/*` 为 390×844 视口；项目插图页因页面较长使用全页截图（1440×1608/1723、390×2864–3609），保证标签与卡片在图中可见。**以下 22 张均实际用 `read_image` 目检**。

| 截图 | 状态/视口 | 目检结论 |
| --- | --- | --- |
| `screenshots/desktop/01-login.png` | 登录默认，1440×900 | 居中卡片，标题/用户名/密码/登录按钮完整；无溢出、无裁切；主按钮 322×38（见 P2-2） |
| `screenshots/desktop/01b-login-error.png` | 错误口令内联错误，1440×900 | 红字“用户名或密码错误”清晰可见，按钮恢复可点，表单未抖动/未溢出 |
| `screenshots/desktop/02-dashboard.png` | 工作台，1440×900 | 左导航 10 项完整（含“设置”）；主标题两行正常、不孤字；输入区/统计卡/流程卡/最近作品布局均衡；无遮挡 |
| `screenshots/desktop/03-projects.png` | 作品库，1440×900 | 8 个项目卡（含 5 个 fixture），标题与缩略图正常，筛选/搜索/主按钮完整；无横向溢出 |
| `screenshots/desktop/04-project-combined-shots.png` | 合并项目分镜脚本，1440×900 | 标题/操作行（草稿、安排发布、复制、删除、生成成片）完整；6 个标签齐全；右侧项目信息/成本/质检正常；预览无重叠 |
| `screenshots/desktop/05-project-combined-illustrations.png` | 合并项目手绘图（全页 1440×1723） | 5 张卡片：流程步骤（PPT 预览）、传送带、增长曲线、金句观点（PPT 预览）、门；标签/时间/描述齐全；图片无破图、卡片无越界；无遮挡 |
| `screenshots/desktop/06-project-metrics-illustrations.png` | 关键数据模板（全页 1440×1608） | 卡片标题显示 `关键数据` + 类型 `关键数据` + `0.9–6.9s`；PPT 预览 2×2 数值卡（45% / 3 倍）清晰；无裁切 |
| `screenshots/desktop/06-project-quote-illustrations.png` | 金句观点模板（全页 1440×1608） | 标题显示 `金句观点`；PPT 金句卡预览大引号/金句/署名完整，无溢出；卡片标题与类型/时间同行不挤 |
| `screenshots/desktop/06-project-matrix-illustrations.png` | 四象限矩阵模板（全页 1440×1608） | 标题显示 `四象限矩阵`；PPT 2×2 矩阵预览完整（四卡标题/详情均在卡内）；无遮挡 |
| `screenshots/desktop/07-create.png` | 新建向导，1440×900 | 左侧表单（主题/平台/时长/语气/语言/句式/金句密度）+ 右侧手机预览并排；控件完整无截断；主按钮 38px（P2-2） |
| `screenshots/desktop/08-settings.png` | 设置页，1440×900 | 引擎卡/开关/输入框对齐；侧栏“设置”激活态完整可见；无溢出 |
| `screenshots/mobile/01-login.png` | 登录默认，390×844 | 卡片宽 318px 居中，输入/按钮完整；触控 44px；无溢出 |
| `screenshots/mobile/01b-login-error.png` | 错误口令，390×844 | 红字错误可见，按钮可点；无溢出/遮挡 |
| `screenshots/mobile/02-dashboard.png` | 工作台，390×844 | 顶栏两行折叠正常（新建口播/头像/退出不挤）；侧栏缩为图标栏；主标题“今天，想说什么？”完整；输入区换行正常；无横向滚动 |
| `screenshots/mobile/03-projects.png` | 作品库，390×844 | 操作行/筛选 chips 换行正常；搜索框不溢出；项目卡单列；无截断 |
| `screenshots/mobile/04-project-combined-shots.png` | 合并项目分镜，390×844 | 顶栏不挤；标题两行；操作行换行完整；预览卡与字幕文本无越界；标签行可横向滚动（非页面溢出） |
| `screenshots/mobile/05-project-combined-illustrations.png` | 合并项目手绘图（全页 390×3609） | 5 卡片 2 列布局正常；标签/时间可见；但卡片标题列过窄导致换行零碎（P2-1）；无横向溢出/遮挡 |
| `screenshots/mobile/06-project-metrics-illustrations.png` | 关键数据模板（全页 390×2864） | `关键数据` 标签可见（标题/类型各自 2 行，P2-1）；预览图加载；信息区/成本/质检正常 |
| `screenshots/mobile/06-project-quote-illustrations.png` | 金句观点模板（全页 390×2881） | `金句观点` 标签可见（2 行，P2-1）；金句预览/元信息完整 |
| `screenshots/mobile/06-project-matrix-illustrations.png` | 四象限矩阵模板（全页 390×2961） | `四象限矩阵` 标签可见；标题/类型各 3 行、时间 2 行，列宽 40/32/24px（P2-1 典型） |
| `screenshots/mobile/07-create.png` | 新建向导，390×844 | 首屏为标题+步骤条+手机预览（`wizard__preview { order:-1 }`），主题表单在首屏以下（P2-3 观察）；无溢出/遮挡 |
| `screenshots/mobile/08-settings.png` | 设置页，390×844 | 按钮/卡片堆叠正常，主按钮 44px；无溢出/截断 |

补充留档（非全部逐张目检）：
- `ui-smoke/01-home.png` … `13-jobs.png`：既有脚本回归截图；本次目检了关键 4 张：`04-shots.png`（1440×980 分镜页完整）、`06-illustrations.png`（手绘图面板真实渲染）、`09-rendered.png`（成片就绪 `0:00/0:40` + 真实渲染画面 + 耗时分解 `配音23.1s/插图3.7s/动画0s/数字人77.6s/分镜动画20.9s/合成33.6s/总158.9s`）、`10-playback.png`（成片在 `<video>` 中播放，1080×1920 竖屏画面可见）；其余 9 张由脚本断言通过并留档，未逐张目检。
- `existing-mobile-check/*.png`：既有 `mobile-check.mjs` 生成的 12 张回归截图，脚本断言 57/57 通过；未逐张目检（与 `screenshots/` 同页面/同流程）。

---

## 6. 发现的问题（P0 / P1 / P2）

**P0：无。P1：无（本轮浏览器复验范围内）。**

| ID | 优先级 | 页面/位置 | 现状与证据 | 影响 | 归属/建议 |
| --- | --- | --- | --- | --- | --- |
| P2-1 | P2 | 移动 390×844 · 项目详情 → 手绘图/PPT 插图卡片标题 | `.illus-grid` 两列每卡仅 138px，`.illus-card__title` 宽 112px，`<b>` 标题 / 类型标签 / 时间被压到 40/32/24px 宽：`四象限矩阵` 标题与类型各 2–3 行、`0.9–6.9s` 2 行；`关键数据`/`金句观点` 也成 2 行。证据：`screenshots/mobile/06-project-{metrics,quote,matrix}-illustrations.png`、`logs/layout-probe.json`（`mobileCards`） | 可读但排版零碎、卡片视觉不齐；未遮挡/未截断文本，不影响功能与标签识别 | 产品既有卡片布局（非本轮新增组件；新 4 字标签使其更明显）。建议：移动端将标题/类型/时间改为两行堆叠（标题独行 + 标签/时间下一行）或单列卡片，避免 24–40px 窄列；修复后复验截图 |
| P2-2 | P2 | 桌面 1440×900 · 全局主按钮尺寸 | `.btn` 高 38px（登录/保存设置/生成选题/生成成片等）、`.btn--sm` 高 31px（顶栏“新建口播”、分镜“试听/保存”等），低于视觉清单“主按钮桌面 ≥40px、次按钮 ≥36/40px”指南；证据：`logs/browser-recheck.log` 11 项 primarySize 失败、`logs/browser-measurements.json` 各页 `primaryButtons`；截图各桌面页 | 桌面端略偏小、紧凑，未影响点击/可读性；移动端已全部 ≥44px 通过 | 产品既有设计 token（非本轮引入）。建议：桌面 `.btn` 提到 ≥40px（或至少主操作 40px）、`.btn--sm` ≥34–36px；若产品接受紧凑规范，在验收清单中书面豁免并记录 |
| P2-3 | P2 | 移动 390×844 · 新建口播首屏 | 移动断点把手机预览置顶（`wizard__preview { order:-1 }`），首屏只见标题/步骤条/预览，主题输入在首屏以下；证据：`screenshots/mobile/07-create.png`、`logs/browser-measurements.json` 中 `mobile.create` | 首次进入看不到主操作表单，需要滚动；无溢出/遮挡 | 产品既有响应式取舍（非本轮引入）。建议：移动端把预览改为折叠/缩小或放在表单之后；不阻塞本轮 |

**非本轮既有/已知项（不计入本轮问题，Phase B 核对）**：`docs/06-task-list.md` T-61 已登记“新模板 16:9/1:1/sketch after 证据不足、长详情单行省略”等已知差距；Phase A 的独立 baseline 矩阵（`phase-b/ppt-before/`）为 Phase B 对照准备（见 §7），其中可见 16:9/1:1 新模板下部留白偏多等 baseline 现象，**待 A/B v3.1 交付后按 before/after 判定，不在本报告下结论**。

---

## 7. Phase B 独立复核准备结果

已准备的可重复脚本与命令清单（详见 `PHASE-B-REVIEW-PLAN.md`）：

| 工具/基线 | 路径 | Phase A 已执行结果 |
| --- | --- | --- |
| PPT v3.1 验证脚本 | `scripts/phase-b-ppt-verify.mjs` | `--phase before` exit 0，生成 `phase-b/ppt-before/`：**30/30** 模板×画幅×风格 case（5 模板 × 9:16/16:9/1:1 × business/sketch）× 2 帧 = 60 张真实 motion-engine PNG + 30 timeline + `contact-business.png`/`contact-sketch.png` + `manifest.json`；矩阵 30/30 计划/`validateTimeline`/画布内边界/非空渲染通过；baseline 检查暴露 **长详情 4/5 步全部单行省略（`longDetail=false`）** 与 **5 步第 5 卡 title===detail（`fiveStepDedup=false`）**，quote 内容顺序记录为 `quote-glyph→quote-text→quote-attribution→quote-support`（`--expect-quote-order` 可按 v3.1 标准强制比对） |
| 口型 v2 验证脚本 | `scripts/phase-b-lipsync-verify.mjs` + `scripts/phase-b-lipsync-metrics.py` | `--self-test` exit 0，`phase-b/lipsync-self-test/metrics.json`：验证 harness 可用并复现 v1 指标——嘴部 Laplacian **68.664→164.281（2.39×）**、Tenengrad **570.575→1807.943（3.17×）**；cheek `motionMean` 0.459→0.400、`chromaMaeMean` 0.704→0.654；`--enhance 0` 与 old baseline **SHA256 完全一致**（`e47aa44d…`）且 97 帧逐帧差 0；与既有 `lipsync-ab-metrics.py` 交叉核对一致。含可选 `--e2e-video/--e2e-report` 校验 60s 成片时长/1080×1920/音轨/报告状态 |
| 命令清单/流程 | `PHASE-B-REVIEW-PLAN.md` | 含 after 复跑命令、期望顺序参数、60s E2E 复跑命令、报告模板与 No-Go 条件 |
| 浏览器复验工具 | `scripts/browser-recheck.mjs`、`scripts/layout-probe.mjs` | A/B 交付后可直接复用（fixture 项目重建 + 同脚本断言） |

Phase B 复核计划（A/B 交付后执行）：
1. 在临时 detached worktree/合并 commit 上确认 A/B 交付 commit，跑 `node scripts/check.mjs` + 相关单测；
2. PPT：`phase-b-ppt-verify.mjs --phase after --compare-before .../phase-b/ppt-before --expect-quote-order <v3.1 标准顺序>`，逐张目检 60 张 PNG + 两张联系表，重点核对长详情 2 行（4/5 步）、quote 顺序、5 步去重、5 模板×3 画幅×sketch 的 before/after；补充检查 `render-ppt-baseline.mjs` 同输入 before/after；
3. 口型：对 v2 4s `after` / `--enhance 0` 产物跑 `phase-b-lipsync-verify.mjs`，核对 mouth 指标提升、cheek 外溢收敛、enhance0 逐字节一致；复跑/核验 60s E2E（时长 55–65s、1080×1920、音轨、耗时分解、health 非降级）；
4. 若 A/B 改动涉及前端/UI，重跑 `create-fixture.mjs` + `browser-recheck.mjs` + `mobile-check.mjs`，对比本报告基线；
5. 输出 `phase-b/REPORT-ppt-v31.md`、`phase-b/REPORT-lipsync-v2.md`，只提交复核 docs/证据，按 P0/P1 清零规则给 Go/No-Go 建议。

---

## 8. 未验证项 / 限制

- **线上环境未验证**：`devflow.codit.top` 仍 530，本轮全部本地隔离验证；未 push、未部署、未改动线上。
- **真实移动设备未测**：仅真实 Chrome headless 以 390×844 视口+移动 emulation 实测，无 iOS Safari/Android WebView/真机触摸/软键盘测试。
- **状态覆盖有限**：重点覆盖登录默认/错误态、空/有数据页面、项目分镜与插图；未系统逐页截图 hover/focus-visible/active/disabled/loading/长文案等全部交互态（浏览器清单 8 类中本轮聚焦布局/触屏/控制台/标签与关键态；其余状态留待后续 UI 走查/Phase B）。
- **`ui-smoke.mjs` 在 auth-off 独立数据上运行**（脚本本身无登录步骤）；users 模式登录/会话/CSRF 由 `browser-recheck.mjs` 与 `mobile-check.mjs` 覆盖；两套服务数据互相隔离，均为本地临时目录。
- **未跑全量单测/集成/E2E**（Phase A 范围外）；`ui-smoke` 真实渲染 40.5s 项目成功，但 60s E2E 与 Wav2Lip 权重实测需 Phase B 在 A/B 交付环境完成（隔离 data 无 Wav2Lip 权重，`health.lipSync.ready=false/degraded=true` 为本地预期）。
- **Chrome 版本**为 HeadlessChrome 155；未在 Edge 重复（既有历史证据用 Edge）；两者 CDP 同源，风险低但如实记录。
- `ui-smoke/` 其余 9 张与 `existing-mobile-check/` 12 张截图仅作回归留档，未逐张目检（目检范围见 §5）。
- 目录体积：截图/证据约 29MB（`screenshots/` 10.45MB、`existing-mobile-check/` 4.64MB、`ui-smoke/` 8.32MB、`phase-b/` 5.25MB），均为可复现证据，随本分支提交（仅 `docs/review/independent-browser-2026-12-28/**`）。

---

## 9. 证据与脚本索引

```text
docs/review/independent-browser-2026-12-28/
├─ REPORT-browser.md                     # 本报告
├─ PHASE-B-REVIEW-PLAN.md                # Phase B 命令清单/流程/模板
├─ scripts/
│  ├─ create-fixture.mjs                 # 真实 API 登录+CSRF 创建 fixture 项目
│  ├─ browser-recheck.mjs                # 独立真实 Chrome/CDP 桌面+移动复验
│  ├─ layout-probe.mjs                   # 侧栏/移动卡片布局定点测量
│  ├─ phase-b-ppt-verify.mjs             # PPT 5模板×多画幅×sketch + 固定断言
│  ├─ phase-b-lipsync-verify.mjs         # 口型 A/B + enhance0 + 60s E2E 校验
│  └─ phase-b-lipsync-metrics.py         # 口型/cheek 外溢指标
├─ screenshots/desktop|mobile/           # 22 张关键态实测截图（已逐张目检）
├─ existing-mobile-check/                # tests/browser/mobile-check.mjs 原样输出 57/57
├─ ui-smoke/                             # tests/browser/ui-smoke.mjs 原样输出 25/25
├─ logs/                                 # fixture / browser / mobile / ui-smoke / layout 日志与测量 JSON
└─ phase-b/
   ├─ ppt-before/                        # 当前 main baseline：30 case×2 帧+timeline+联系表+manifest
   └─ lipsync-self-test/                 # v1 产物 harness 自检（非 v2 实测）
```

---

## 10. 备注：本阶段边界

- 本报告仅代表 **Phase A** 的当前 main 浏览器复验结果与 Phase B 准备；**不构成**对尚未交付的 PPT v3.1 / 口型 v2 改动的通过结论。
- 未修改任何产品代码/既有测试/`docs/06-task-list.md`；全部新增文件位于 `docs/review/independent-browser-2026-12-28/**`；分支提交、未 push。
