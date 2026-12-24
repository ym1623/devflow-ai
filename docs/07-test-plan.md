# 07 · 测试计划

## 1. 分层

| 层 | 位置 | 覆盖 | 运行时机 | 耗时 |
| --- | --- | --- | --- | --- |
| 静态检查 | `scripts/check.mjs` | 所有 `.ts` / `.js` / `.mjs` 能被 Node 解析 | 每次提交 | < 3s |
| 单元 | `tests/unit` | 纯函数与规则：字数/时长、脚本生成、场景排序、表情选择 | 每次提交 | < 1s |
| 集成 | `tests/integration` | 真实进程 + 真实 SQLite + 真实 HTTP | 每次提交 | ~10s |
| 端到端 | `tests/e2e` | 真实渲染出一条 mp4 | 按需（`E2E=1`） | ~80s（30s 片） |
| 浏览器冒烟 | `tests/browser` | 真实 UI：改文案、换配图、渲染、播放、图文版、任务中心 | 发版前 / 改前端后 | ~4min（含一次渲染） |
| 手工验收 | — | 实时演播室、Wav2Lip | 发版前 | 人工 |

```bash
./scripts/test.ps1                 # check + unit + integration（默认，必须全绿）
E2E=1 ./scripts/test.sh            # 追加端到端
# 浏览器冒烟：先在 9333 起一个 headless 浏览器，再跑
msedge --headless=new --remote-debugging-port=9333 --user-data-dir=/tmp/edge about:blank &
node tests/browser/ui-smoke.mjs http://127.0.0.1:8787 9333
node --test "tests/unit/*.test.mjs"           # 单跑一层
```

## 2. 单元测试（89 例）

`tests/unit/maintenance.test.mjs`（T-36）
- 过期 `data/tmp` 渲染目录被清理、未过期保留；`data/cache/motion/.tmp-*` 暂存目录清理、已完成缓存保留；`VOICESTAGE_TMP_TTL_HOURS` 生效；二次清理无副作用

`tests/unit/lifecycle.test.mjs`（T-36）
- 优雅停机顺序：取消活动任务 → 关闭 HTTP（含 SSE 强制收敛）→ 等待队列 → 实时服务退出 → WAL checkpoint → 关闭 SQLite → exit 0；重复信号只执行一次；超时/错误不阻塞退出

`tests/unit/disk-health.test.mjs`（T-36）
- 数据盘剩余空间正常、低于 `DEVFLOW_MIN_FREE_MB` 报错、目录不存在不抛异常

`tests/unit/recipe.test.mjs`（T-25）
- 配方归一化、非法值回退；全局 → 账号 → 显式配方 → 语气优先级；预设与 UI 选项完整

`tests/unit/script-recipe.test.mjs`（T-25）
- 语气驱动开场句；短句拆句更短且去赘词；叙事加入第一人称铺垫
- 金句密度：短脚本 0/1/≥2、长视频章节金句数 low < medium < high，时长与单镜上限仍达标

`tests/unit/script-en.test.mjs`（T-28）
- 英文短/长脚本全英文、目标时长与单镜上限达标；金句密度 low < medium < high
- 英文短句/叙事句式、六种改写、英文选题角度不混入中文

`tests/unit/media-en-subtitle.test.mjs`（T-28）
- 英文 ASS / SRT 按单词断行、不丢词、行宽受控；中英文字幕换行策略不同

`tests/unit/tts-voice.test.mjs`（T-28）
- 英文项目遇到中文音色时自动切换到英文种子音色；无英文种子时回退 `en-US-AriaNeural`；中文项目不改音色

`tests/unit/portable.test.mjs` 新增（T-41）
- 无 Python 时的下载/降级提示；已有 Pillow 不触发安装；缺 Pillow 时自动 `pip install --user pillow numpy` 并复检成功；`DEVFLOW_AUTO_INSTALL_PYTHON=0` 关闭自动安装给出手动命令；pip 失败给出手动指引

`tests/unit/ops.test.mjs`（T-39）
- 告警：通用 webhook JSON 投递、ntfy topic/标题/优先级投递且不回显 topic、通道失败返回 ok:false、无通道报错
- 监控：health 失败/磁盘低于阈值/失败任务/TTS degraded 告警、冷却与任务去重、新任务与健康失败再次告警、dry-run 不投递、runMonitor 实际投递与状态去重
- 备份辅助：`.env` 解析、7 份轮转排序、GitHub token 提取

`tests/unit/auth.test.mjs`（T-37）
- scrypt 哈希随机盐/非明文/校验失败；密码策略；用户创建/重复/最后管理员保护；会话只存 token 哈希、过期、改密撤销；登录限流锁定与窗口重置；CSRF/Origin/Cookie 属性；bootstrap admin 只创建一次

`tests/integration/auth-rbac.test.mjs`（T-37）
- `users` 模式：health/SPA 公开、API/SSE/media 未登录 401 JSON 且无 Basic 挑战；管理员 bootstrap 登录、Cookie HttpOnly/SameSite/Secure（https 转发）、会话轮换；CSRF 缺失/错误/坏 Origin 403；角色矩阵（viewer 只读、editor 写内容不可管用户/设置、admin 全权）；注销旧 cookie 失效；改密/重置撤销会话；3 次失败后 429 + Retry-After

`tests/unit/tts-fallback.test.mjs`（T-38）
- Edge 连续失败重试后自动降级本地 provider，记录 attempts/retries/degraded/reason 状态
- Edge 第二次成功不算降级但记录重试次数；Linux 无 SAPI 时用 espeak-ng；无本地 provider 时报错且状态为 none；`allowFallback=false` 严格失败；auto 模式 Edge 不可用直接走本地

`tests/integration/tts-fallback.test.mjs`（T-38）
- 启动服务并设置 `DEVFLOW_TTS_SIMULATE_EDGE_FAILURE=1`：真实出片任务仍 `done`，日志含降级告警与 `配音引擎状态：provider=… · 重试 1 次 · 降级=是`，`/api/health.tts.runtime.degraded=true`

`tests/unit/portable.test.mjs`（T-24）
- 嵌入 bundle 解压、路径穿越拒绝；ZIP 解析/解压 ffmpeg 与 ffprobe（store/deflate）；首启下载回退第二个源、已有 ffmpeg 跳过、无下载源给出手动指引

`tests/integration/portable-build.test.mjs`（T-24）
- `--prepare-only` 产出含全部运行时文件的 bundle 与 SEA blob，解压后服务端入口可解析
- 安装 postject 时构建真实单文件可执行并在 PATH 无 Node 的环境启动：`/api/bootstrap` 200、种子/迁移/前端页面正常、数据落在 `DEVFLOW_HOME`

`tests/unit/project-panes.test.mjs`（T-29）
- 拆出的 common/player/shots/illustrations/carousel/qc/publish/jobs 面板模块可独立渲染：标签页、播放器、分镜、手绘图、图文版、质检、发布包、任务重试按钮

`tests/unit/concurrency.test.mjs`（T-23）
- `runWithConcurrency` 同时在飞数量不超过 limit、索引结果不乱序、空任务安全
- 首个失败后不再派发新段、等待在飞段收尾再抛错
- `segmentConcurrency` 默认 2–3、环境变量 1–4 生效并夹紧

`tests/unit/utils.test.mjs`
- 字数统计：中文按字、英文按词、标点打折
- 时长估算：随字数增长、随语速下降、有下限
- `round1` 四舍五入到一位
- `truncate` 只在截断时加省略号
- `wrapText` 断行不超硬上限、行首不出现标点
- `hashString` 稳定且区分输入

`tests/unit/media-title.test.mjs`（T-35）
- 9:16 / 16:9 / 1:1 与 1080p / 720p：Title 样式与事件 `\clip` 右边界始终在 PiP 左侧安全区外
- 长标题最多 3 行、每行不超安全宽度、不以标点开头；短标题保持单行

`tests/unit/stick-engine.test.mjs`（T-34，真实 Python 引擎；无 Pillow 环境自动 skip）
- TS `SCENES` / `SCENE_DEFAULTS` / `EXPRESSIONS` 与引擎 `SCENE_META` 完全一致
- skill 文档路径、`--frames 36`、36 张 / 3 秒循环说明与引擎实现一致
- `stick_illustration.py --check` 返回 `ok:true`；20 个场景经 `--spec` 全部出图并回显 scene id
- 同参数像素一致、换 seed 改变抖动；`hide_character` 去掉角色但保留 rig 几何
- `stick_animate.py` 默认输出 36 张 RGBA 透明帧 + `tile.json`

`tests/unit/motion-cache.test.mjs`（T-33）
- 缓存 key 对 8 个参数（scene/seed/width/height/expression/labels/frames/sceneHash）敏感
- 同参数第二次渲染全部命中缓存，引擎调用次数不增加；不同参数生成不同 key 并重渲染
- `.tmp-*` 暂存目录原子写入、缺帧重建、失败无残留
- 默认动作条 36 帧（3 秒 / 12fps 循环）

`tests/unit/script.test.mjs`
- `shortSubject` 去掉句首疑问词（「怎么做 AI 数字人」→「AI 数字人」）
- `generateAngles` 返回 3 条完整角度
- 60 秒脚本：镜头数在区间内、总时长偏差 < 12 秒、首镜是钩子、末镜是行动
- 600 秒脚本：镜头 ≥ 40、总时长偏差 < 12 秒、单镜 ≤ 14.1 秒、至少 3 句金句、标题含「分钟」
- 480 秒脚本：每镜时长不低于下限

`tests/unit/illustration.test.mjs`
- 20 个场景元数据完整
- `rankScenes` 命中关键词的场景排在前面
- `extractLabels` 产出 1–6 个 2–8 字标签
- `chooseExpression`：笑点→laugh、反转→surprised、痛点→confused、平铺→blank
- `illustrationSize`：三种画幅与 720p 尺寸
- 字体解析（`tests/unit/fonts.test.mjs`）：微软雅黑 / Noto CJK / 文泉驿 / 苹方映射到 libass 字体族；缺失字体回退 `sans-serif` 并标记 `ok:false`
- 媒体 URL 版本化（`tests/unit/media-url.test.mjs`）：`?v=` 追加/替换、保留其他 query、编码；`mediaFilePath()` 剥离前缀与 query
- 成片 ASS 留档：E2E 断言 `subtitles.ass` 存在且含 `[Script Info]`、`media.assUrl` 带版本；播放器单测断言 ASS 下载入口

## 3. 集成测试

`tests/integration/recovery.test.mjs`（T-32）：带 `running`/`queued` 任务的库重启 → 任务变 `interrupted`、项目释放为 `failed`、JSON 恢复日志、可 retry；再用单镜短片真实渲染断言任务日志含 `耗时分解`。

`tests/integration/backup.test.mjs`（T-36）：`scripts/backup.mjs` 生成带 sha256 与 integrity_check 的数据库快照 + 媒体/上传副本；可恢复到新数据目录；`--keep` 清理旧备份；数据库缺失时非零退出；失败不残留 `.tmp-*` 暂存目录。

`tests/integration/auth.test.mjs` / `hardening.test.mjs`（T-31）：Basic Auth、安全响应头、畸形 URL、路径穿越、413/400、上传文件头校验。

`tests/integration/api.test.mjs` —— 启动真实服务（临时数据目录 + 独立端口 8891）：

1. `/api/health` 报 ffmpeg 可用
2. `/api/bootstrap` 从 `database/seeds` 读到 ≥5 形象、≥3 音色
3. 创建项目：返回 201、镜头 ≥3、每镜一张配图、QC 分值 >0
4. 项目可列出、可按 id 读取
5. `PATCH` 改标题生效
6. 单镜重绘只影响该镜，其余条目数量不变
7. `/api/illustrations` 暴露 20 个场景
8. 新数据库的任务列表为空

测试隔离：每个用例集用 `fs.mkdtempSync` 建独立数据目录，结束后删除；端口可通过 `IT_PORT` 覆盖，避免与开发服务冲突。

## 4. 端到端（1 例）

`tests/e2e/render.test.mjs`：创建 30 秒项目 → 入队渲染 → 轮询任务 → 断言 `done` / 进度 100 / `video.mp4` 存在且 > 100KB / 字幕与逐段插图产物齐全。

- 依赖：本地 ffmpeg、Python venv（首次启动会自动生成素材）。
- 外部依赖：TTS。云端不可用时依赖 `tts.fallback` 走 SAPI 兜底，测试不因网络抖动失败。
- 超时：默认 15 分钟，可用 `E2E_TIMEOUT_MS` 覆盖。

## 5. 测试数据策略

| 场景 | 做法 |
| --- | --- |
| 数据库 | 每个测试自己建临时目录，不碰 `data/` |
| 端口 | 单元无端口；集成分 8891；e2e 分 8892（可用环境变量改） |
| 媒体素材 | 由服务启动时的 `ensureArtwork()` 生成，不提交二进制 |
| 网络 | 不 mock TTS 之外的任何外部调用；TTS 失败可视作通过路径 |

## 6. 未覆盖（已知缺口）

| 区域 | 原因 | 计划 |
| --- | --- | --- |
| 前端交互 | 冒烟只覆盖 17 条主路径，不做元素级回归 | T-29 拆分模块时再评估 Playwright 作为开发依赖 |
| 实时演播室 | 需要摄像头与常驻 Python 服务 | 手工验收 |
| Wav2Lip 照片口型 | 单条 30 秒约 2 分钟，且需下载权重 | 手工验收，记录在验收报告 |
| 10 分钟长片的 e2e | 约 25 分钟，太慢 | 发版前手工跑一次并存档 |
| 并发与中断恢复 | 当前单队列串行 | T-32 已补启动恢复与重试测试 |

## 7. 缺陷分级

| 级别 | 定义 | 处理 |
| --- | --- | --- |
| P0 | 出不了片 / 数据丢失 | 立即修，挡发布 |
| P1 | 主要功能不可用（如配音失效） | 当日修 |
| P2 | 影响体验但不阻断（如表情不匹配） | 本迭代修 |
| P3 | 文案、样式、日志措辞 | 排期修 |

## 8. 浏览器冒烟（17 项）

`tests/browser/ui-smoke.mjs` 用 CDP 驱动真实浏览器，断言用户能看到的东西：

1. 工作台加载
2. 作品库列出项目
3. 新建口播向导可打开
4. 分镜逐镜可编辑（文本框 / 配图 / 选择框数量）
5. 分镜标签齐全（6 个）
6. 改文案 → 保存 → 落库（回读 API 校验）
7. 换场景 → 重绘配图（对比插图 scene）
8. 手绘图标签页有卡片
9. 质检标签页可渲染
10. 设置页可打开
11. 渲染任务入队
12. 渲染完成（100%）
13. 成片在浏览器里能播放（`readyState>=2`、时长 > 0、分辨率正确）
14. 图文版生成（页数 > 1）
15. 发布包标签页可渲染
16. 任务中心显示任务
17. 控制台无异常（`console.error` / `exceptionThrown` 为空）

截图落在 `data/tmp/browser-checks/`，失败项会打印名称并以退出码 1 结束。

## 9. CI 草案

```yaml
# 伪代码：每次 push
- node scripts/check.mjs
- node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
- node scripts/migrate.mjs --check     # 有未提交迁移即失败
- 夜间任务：E2E=1 node --test "tests/e2e/*.test.mjs"
```

## 9. 手工验收清单（发版前）

- [ ] 新建口播：选题 → 角度 → 脚本可正常生成与编辑
- [ ] 分镜里改一句文字，保存后字幕与配音都变了
- [ ] 换一张配图（下拉），成片里对应段变了
- [ ] 上传一张自己的图，角标显示「自定义」，重渲染仍生效
- [ ] 10 分钟项目：74 段插图全部入片（抽 5 个时间点核对）
- [ ] 任务中心：进度、阶段、日志、失败原因可读
- [ ] 图文版：导出 zip 能打开，页数与镜头数匹配
- [ ] 发布台：排期、登记发布、回填数据、30 天分析正确

## 10. T-49/T-50 验收测试与证据（2026-12-21）

### 10.1 自动化命令与阈值

- `node scripts/check.mjs`：当前 **92 modules parse**。
- `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`：当前 **271 tests / 270 pass / 1 skipped（POSIX-only SIGTERM→SIGKILL 用例在 Windows 跳过）/ 0 fail**（约 111–115s，exit 0）；原始日志 `data/final2-full.log`（本地运行态，不提交）。
- `E2E=1 node --test tests/e2e/storyboard-motion.test.mjs tests/e2e/driver-storyboard.test.mjs tests/e2e/render.test.mjs`：3 项真实渲染 E2E 最终复跑全绿（storyboard 32.4s / driver 19.3s / render 109.5s；日志 `data/final2-e2e-*.log`）。
- 浏览器冒烟：`node tests/browser/ui-smoke.mjs <BASE> <CDP>`（隔离数据目录副本 + 隔离应用副本 + headless Edge CDP）；原有 17 项 + T-49 新增 8 项（全局设置保存/派生旧字段/刷新持久化、项目有效状态来源、项目级覆盖与清除继承、任务耗时）共 25 项。T-50b 阶段记录 `docs/reports/evidence/2026-12-21-t50b/browser-smoke.txt`；最终 main 复跑记录 `docs/reports/evidence/2026-12-21-t50b/browser-smoke-final.txt` 与截图 `data/tmp/browser-t50b/shots/`（见验收报告结果）。
- **测试夹具前置条件（CI 说明）**：`tests/integration/*.test.mjs` 与 `tests/e2e/*.test.mjs` 中多个用例通过 `prepareData()` 复制本地 `data/voicestage.db`（及 `data/media/backgrounds`）作为种子项目/设置夹具；仓库不提交 `data/`。CI 目前只跑 `scripts/check.mjs` + 单元测试；本地跑集成/E2E 前须已启动过一次服务或预置种子数据库（`node scripts/migrate.mjs` 建库 + 种子），或由测试使用新建项目的用例（部分 E2E/browser 依赖种子项目）。缺失时这些复制步骤会跳过，依赖种子项目 ID 的用例会失败；该隐含依赖已在 T-50b 报告中明确记录，后续可抽出显式 fixture seed 脚本。
- TDD 红灯原始日志归档：`docs/reports/evidence/2026-12-21-t50b/red-unit.txt`、`red-integration.txt`（M2/M3）、`red-tests.txt`（T-50b P2/P3 4 项红灯：selectPptShots off→on、1:1 步骤详情、base 变换、sketch 风格层被不透明 base 覆盖）。

### 10.2 T-50b 新增回归覆盖

- PPT 开关：仅切 `pptStoryboard` off→on 恢复 PPT（不经过 motion=off）；自动 hand-drawn 不排除；单镜手动重绘写入 `savedOverride:true` 且批量重绘/切换后保留；自定义/手动手绘仍排除。
- PPT 1:1 布局：720p/1080p 紧凑两卡并保留 `step-detail-*` 详情；16:9/1:1 全模板时间轴校验通过。
- 手绘版式：`base.png` 与前景同变换并裁剪在安全内容框；sketch 风格层绘制在背景资产之后（引擎像素断言 + 16:9/1:1 实帧证据 `docs/reports/evidence/2026-12-21-t50b/local-*`）。
- 异常边界：生成/预览异常 200+warnings 保留既有插图；路由未预期异常 500+日志；`attachIllustrations` 输出 warnings 日志。
- 前端 helper 单测 + 浏览器冒烟：四项增强控件、继承/覆盖/清除、有效值来源/健康降级、旧字段兼容、耗时展示、无 console 异常。

### 10.3 线上性能与交叉验证准备

- 已有 T-50a 线上实测（6c354e9）：30s 内置 2D 总 314.2s / 分镜 83.8s（≤90s）/ 3 镜全动效；60s 照片口型总 690.0s（≤25min）/ 口型 383.4s / 分镜 156.4s（≤180s）/ 6 镜全动效；真实照片 10s 冒烟 done 187.6s / 口型 97.4s；无脸 warn 回退 done 53.0s。
- T-50b 最终线上实测（2026-12-22）：30s 照片口型 job `20261222-033752-f635f4` / `job_a55cebd2e9` done 344.6s（口型 195.2s·分镜 84.6s·合成 52.1s；33.4s/3,577,355B/1080×1920；kinds=ppt-steps/ppt-compare-cards/hand-drawn；outroSeconds=3.2；既有项目未动）；ROI 等价 job `20261222-033541-39a8c0`：8s runner activeFraction 0.7551 vs 基线 0.7296、bestCorr 0.4353 vs 0.4035、lag -3 帧；2.88s 0.8406 vs 0.8261、0.4150 vs 0.3637、lag -4 帧；PM v5 最终案例 `prj_119a022d28` / `job_3062e54452` done 688.7s（59.8s/1080×1920/4,757,657B；配音 24.8/插图 15.7/口型 348.5/分镜 180.2/合成 119.4；分镜 180.2s 贴 180s 边界记后续性能项；PM 明确无需再跑 60s）；T-50a 690.0s 为旧核心 `6c354e9` 仅历史对照；部署后 health/bootstrap/migrations=5/默认设置/outroSeconds=3.2/既有项目未动复验见最终验收报告。
- 实施测试报告：`docs/reports/test/2026-12-21-t50b-implementation.md`；阶段待验收报告：`docs/reports/acceptance/2026-12-21-t50-pending-acceptance.md`；最终实现验收报告：`docs/reports/acceptance/2026-12-21-t50-acceptance.md`；产品验收报告：`docs/reports/acceptance/2026-12-22-t50-product-acceptance.md`；最终 Go/No-Go 以产品经理与交叉验证评审签署为准。
