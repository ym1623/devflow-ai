# ADR-0008 分镜动效渲染引擎选型：自研 Python/PIL/numpy 分层时间轴 + FFmpeg

- **状态**：已采纳 / Accepted（2026-12-21，技术负责人按长期授权拍板；作为 T-48/T-51 设计与实施基线）
- **日期**：2026-12-21
- **关联**：PRD `docs/15-dynamic-avatar-animated-storyboard.md` §2.3/§2.4、F3/F4/F8、AC5–AC9/AC12/AC15；设计文档 `docs/superpowers/specs/2026-12-21-dynamic-avatar-animated-storyboard-design.md`；实施计划 `docs/superpowers/plans/2026-12-21-dynamic-avatar-animated-storyboard-plan.md`

## 背景与约束

- 现有服务器为 8 核 CPU / 16GB 内存 / 无 GPU，离线可运行；`devflow-ai` 采用 Node 单进程 + SQLite + `spawn` 本地 Python 引擎（Pillow 已在镜像），FFmpeg 负责最终合成与编码。
- PRD 要求：内置 20 个火柴人手绘分镜具备**元素级动效**（角色 + 场景道具/标注/箭头/图表/线条）；自定义上传图具备基础推拉/平移 + 过渡；新增内置 PPT 风结构化分镜（流程步骤、要点卡片/对比）；元素错峰入场、高亮/数字滚动/连线生长、镜头转场，与台词分句时序对齐，可复现、可缓存、可关闭回退静态，**不新增常驻服务**，优先 MIT/Apache 或自研，不破坏现有 Docker/单文件打包与离线部署。
- 产品约束：不新增 Chromium/浏览器/Node 运行时依赖；P1 预览可延后，但若实现须与成片同源；不采购 GPU/付费渲染服务。

## 候选方案评估

| 方案 | 许可/依赖 | 能力与优点 | 成本/风险 | 结论 |
| --- | --- | --- | --- | --- |
| **自研 Python/PIL/numpy 分层时间轴渲染 + FFmpeg**（选定） | 仓库 MIT + 镜像已有 Pillow（MIT-CMU）/numpy（BSD-3，随口型依赖或单独安装）；复用现有 Python 引擎调用与 FFmpeg 合成链路 | 完全离线、CPU 可跑；元素级/时间轴/缓存/安全区可控；时间轴 JSON 可持久化/导出/同源预览；不新增服务/浏览器/Node 依赖；沿用现有 `spawn` 超时/回退模式 | 动效代码需自研维护；需要给 `stick_illustration.py` 增加元素分层并管理图层/字体/文本溢出；逐帧 PIL 合成有 CPU 成本 | **采用** |
| Manim（MIT） | Python + Cairo/Pango/LaTeX/ffmpeg 等重型依赖；需额外字体/排版工具链 | 数学/图表动画能力强，CPU 可渲染，开源可商用 | 依赖镜像膨胀（LaTeX/系统库/字体），偏代码式场景而非数据驱动时间轴；逐镜透明度叠加、字幕安全区、与现有 `media.ts`/缓存集成成本高；团队维护成本高 | 不采用（能力过剩/依赖重） |
| Motion Canvas / Slidev / reveal.js / GSAP + headless 浏览器 | Node/npm 生态 + Chromium/无头浏览器（约数百 MB 起步），或需浏览器渲染服务 | 网页交互动效/转场丰富，天然适合预览；生态成熟 | 破坏「零 npm 运行时依赖 / 单文件打包 / 不新增常驻服务」边界；镜像体积与内存大增，无头渲染在 8 核 CPU 慢且不稳定；预览与成片双栈一致性风险；许可（GSAP 部分商用条款）需核查 | 不采用（本轮边界不允许） |
| Remotion | React/Node + Chromium；自定义许可（≤3 人免费，商用规模需授权） | 组件化视频渲染能力强 | 引入 Chromium/Node 构建/打包链，镜像与内存成本高；许可与离线部署风险；与当前无构建步骤的 Node 架构冲突 | 不采用 |
| 纯 FFmpeg 滤镜（overlay/zoompan/drawtext/xfade 等） | 已有 FFmpeg（GPL-2.0-or-later Debian 包，独立进程调用） | 无新增依赖、编码快、现有合成链路已用 | 复杂元素级时序（错峰、逐字/数字滚动、曲线绘制、文本换行/溢出保护、多图层安全区）表达困难，滤镜图迅速膨胀并触发内存/命令行上限；可复现/可预览数据模型弱 | 仅作**合成与编码后端**，不作动效编排引擎 |
| 远程渲染/付费云动效 | 网络与持续费用 | 能力可能更强 | 违背本地离线、不接付费云 API、隐私不上传第三方约束 | 不采用 |

## 决策

**采用并锁定：自研 `backend/engines/motion-engine.py`（Python + Pillow + numpy）按版本化 `MotionTimeline` JSON 分层渲染局部时间窗 RGBA 帧序列，由现有 `backend/src/media.ts` 的 FFmpeg 合成链路叠加到成片；P1 预览复用同一时间轴 JSON 与同一引擎/缓存。**

### 行为约定

1. **时间轴数据**（`backend/src/motion-spec.ts` 定义并校验）：
   - 每个分镜生成一个 `MotionTimeline`（version 1），包含 `kind`（`hand-drawn`/`ppt-steps`/`ppt-compare-cards`/`custom`）、`style`（`business`/`sketch`）、`motionLevel`（`basic`/`rich`）、画布宽高/fps/seed、`window`（在成片中的起止/局部时长）、背景与 `elements[]`（id、kind、layer、bbox、文本/数值、`at/duration/hold`、入场/强调/退场动画、资源引用）。
   - 时间轴是唯一事实来源：成片帧、缓存键、预览、审计导出都用同一份 JSON；`meta` 记录 scene/template/labels/expression/sourceHash。
2. **元素级动效库**（满足 ≥6 种具体效果、覆盖 3 类 + 转场）：
   - 入场：`fade`、`slide-up/left/right`、`scale-in`、`wipe`、`typewriter`；
   - 强调：`highlight`（高亮底色/荧光笔）、`underline`、`pulse`、`count-up`（数字滚动）、`progress`（进度条/柱状/折线增长）；
   - 绘制：`arrow-draw`、`path-draw`（箭头/连线/流程节点/图表曲线）；
   - 转场：`fade`、`slide`、`zoom`、`wipe`（窗口入/退场，烘焙进 RGBA 帧 alpha/变换，成片与预览一致）。
   - 风格：`business`（干净卡片、擦除/高亮/数字滚动/连线，配色随字幕模板 accent）；`sketch`（手绘抖动/弹跳/标签/涂鸦下划线/箭头生长）。`auto` 根据分镜类型解析为 `business`（PPT）或 `sketch`（手绘/自定义）。
3. **图层来源**：
   - 手绘：`backend/engines/stick_illustration.py` 扩展 `layers` 模式，把 `Ctx` 绘制按 `ctx.element(id)` 分组并把 `ctx.ann` 标注自动拆成独立透明 PNG 图层；角色沿用 `stick_animate.py` 36 帧循环（经 `motion.ts` 缓存）；每场景至少 2 个非角色元素层。
   - PPT：`backend/src/ppt-storyboard.ts` 生成 `ppt-steps`（编号步骤卡片 + 连线/箭头 + 标签/页脚）与 `ppt-compare-cards`（左右/上下对比卡片 + 要点 + 指标高亮/箭头）的分层元素与文本，不依赖 LLM/网络。
   - 自定义图：仅背景图元素，支持 Ken Burns 推拉/平移 + 过渡，不做假图层拆分。
4. **渲染器**（`motion-engine.py`）：
   - 输入 `--timeline`、`--layers-dir`（手绘图层）/`--font-file`（由 `fonts.ts` 传入 CJK 字体，保证可复现）、`--out-dir`、`--width/--height/--fps`；纯函数式：遍历 `0..round(window.duration*fps)-1`，按 `layer` 顺序合成背景/图层/文本/形状/指标；每帧只计算该时刻可见元素与缓动进度，输出 `frame-%05d.png`（RGBA，便于转场 alpha 遮罩；输出目录原子写入由 TS 侧 `.tmp-*`→rename 管理）。
   - 文本先由 TS `wrapTitleLines` 类逻辑按元素宽度/行数换行截断并写入 `textLines`，引擎只绘制已验证行，禁止溢出元素框；坐标统一按最后成片尺寸计算，避免二次缩放误差。
   - 不访问网络、不读用户输入路径（资源目录与时间轴由服务端生成/校验）；不执行任意代码/表达式，仅解释固定动画枚举。
5. **合成与集成**：
   - `media.ts` 的 `RenderIllustration.animated` 支持 RGBA 图像序列；`bakedTransition=true` 时不再叠加 FFmpeg fade，直接按 timeline 烘焙的 alpha/位移动画叠加；现有静态插图/角色动作条/自定义图路径保留以兼容旧项目与回退。
   - `pipeline.ts` 在 `motion='off'` 时跳过新动效引擎与角色动作条（静态流程）；`basic` 只启用简版（自定义推拉/过渡、卡片 fade/slide、角色循环/标注淡入），禁用数字滚动/路径绘制等重效果；`rich` 启用完整元素编排。
   - 失败/超时（如单镜渲染超过 60s 或引擎异常/校验失败）→ `warn` + 回退该镜静态图与现有 fade；不阻断出片。缓存目录 `data/cache/storyboard-frames/<timelineKey>/`（key = timeline 规范化哈希 + 引擎源码哈希 + 字体/尺寸/fps/参数版本）；同参数跨任务复用，清空 `data/cache/` 安全。

### 安全区与排版约束

- 复用 `media.ts` 的 `ratioSize`/`titleLayout` 口径：标题安全区左上方（`title.left..title.right`, `title.top..title.top+3.2×fontSize`）、右上 PiP 保守区（`w=max(0.20w)`, `h=0.20w×4/3`, `x=width-w-margin`, `y=0.05h`，加 gap）、底部字幕带（`y ≥ height-subtitleMargin`）一律禁止动效元素进入；画布左右 ≥4% 边距。
- 文本溢出：按 CJK/ASCII 字宽计算换行，保留收尾标点不落行首，超出行/宽度截断加省略号；`validateTimeline` 强制文本行高/宽与 bbox 约束；超限自动缩短/删除次要元素并记录。
- 时序：同组元素错峰 0.15–0.4s；关键元素出现与对应台词句开始偏差 ≤1.0s；出现后保持 ≥1.2s；不满足时合并/减少次要元素。

### 性能预算（T-48/T-50 实测验收，非当前实测数据）

| 项 | 预算目标（8 核 CPU，无 GPU） |
| --- | --- |
| 单镜 3s 窗（75 帧）首次渲染 | ≤15s；缓存命中 <0.5s |
| 30s 成片（≤5 镜）分镜动效阶段 | ≤90s；60s 成片 ≤180s（不含口型阶段；总 E2E 仍满足 AC15 30s≤12min / 60s≤25min） |
| 内存 | 单进程峰值 ≤1.5GB（逐帧合成、及时释放；分段渲染可限制并发） |
| 回退 | 单镜超时/失败回退静态 fade，整片不失败 |

若实测超预算：优先减少复杂效果与元素数、按 `basic` 降级、缓存时间轴帧、在现有 `renderVideoSegmented` 分段中复用并发上限；必要时评估将纯背景/自定义 Ken Burns 交回 FFmpeg（仅作为优化，不改变时间轴事实来源）。仍不达标时保持静态回退并记录 T-50 性能证据。

## 后果

**正面**：满足离线、CPU、零新增服务/浏览器依赖；复用镜像 Pillow 与现有 Python/FFmpeg/缓存/超时模式；时间轴 JSON 可导出审计、同源预览、确定性可复现；手绘、PPT、自定义图统一数据模型；元素级效果覆盖 PRD F3/F4/F8 且可开关回退。

**负面/风险**：自研动效渲染/图层代码需持续维护；需要改造 `stick_illustration.py` 20 场景分层（保留 `--check`/确定性测试以防回归）；PIL 逐帧渲染在 1080p 高元素数时可能慢，需靠缓存/降级/预算控制；文本排版与安全区在 9:16/16:9/1:1、720p/1080p、中英文混排下需测试覆盖；P1 预览若不交付则为已知差距（时间轴/字段/接口已预留）。

## 未决项

- T-48 实施时按 20 场景清单确认每镜 ≥2 个非角色元素层及默认动效映射；若个别场景元素拆分粒度过细，保持“至少 2 个有效元素层 + ≥6 效果覆盖”验收底线。
- T-50 实测性能后确认预算是否达标及是否需要进一步降级/优化（如 720p 分层渲染、批量合成、可选 FFmpeg 背景动效）。
- P1 单镜预览是否在本轮末尾排期（默认可延后，不阻塞 Go）。
