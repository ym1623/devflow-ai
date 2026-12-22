# T-56 PPT 风分镜模板视觉升级 · 实现与自检报告

- **日期**：2026-12-22
- **任务**：T-56（P0，覆盖原 T-53）：`ppt-steps` / `ppt-compare-cards` 视觉升级（设计/计划 + TDD 实现 + 本地证据/自检）
- **状态**：**实现/自检完成，待 T-57 独立美工走查与产品验收**（未部署线上；未做 T-57 真实项目抽帧；实现方不自签美工走查通过）
- **PRD**：`docs/16-ppt-storyboard-visual-upgrade.md` @ `dcce556`
- **设计规格**：`docs/superpowers/specs/2026-12-22-ppt-storyboard-visual-upgrade-design.md`
- **实施计划**：`docs/superpowers/plans/2026-12-22-ppt-storyboard-visual-upgrade-plan.md`
- **证据目录**：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`
- **提交**：
  - `307f6c7` docs(ppt): add T-56 visual upgrade design and implementation plan
  - `322cca7` test(ppt): add failing visual upgrade acceptance tests（先写失败测试，RED 见 `red-tests.txt`）
  - `55c9687` feat(motion): extend timeline style contract and renderer for PPT v2
  - `ecd7d59` feat(ppt): implement v2 tokens, adaptive layouts, titles, metrics and motion schedule
  - `0853c65` feat(motion): support exact-time preview frames for evidence
  - `03a13fb` fix(ppt): keep entrance end safely within AC5 caps
  - 本报告/证据/脚本/任务状态在随后的 `docs(ppt): add T-56 local evidence and self-check report` 提交中（见 `git log`）

## 1. 改动文件摘要

| 文件 | 改动 |
| --- | --- |
| `backend/src/ppt-storyboard.ts` | 新增 `PPT_STORYBOARD_VERSION=2`、`PPT_TOKENS`、`PPT_CANVAS_SCALES`、`pptCanvasScale`、`deriveStepsPageTitle`、`deriveComparePageTitle`、`derivePptMetric`；重构 steps/compare 布局（标题去重、metric 单位、9:16 纵向 2–5 步自适应/5 步紧凑、当前卡 active/rail/连接线、9:16 compare 上下 A/VS/B 堆叠+clamp+A 中性/B 强调、16:9/1:1 并排/网格自适应、双风格同尺度）；新增 `schedulePptSteps/Compare` 时序（错峰 0.15–0.2s、hold≥1.2s、steps≤6.95s、compare≤4.95s、activeFrom/To、句首对齐/压缩、失败回退 null）；`meta.templateVersion=2`；business 背景柔光 |
| `backend/src/motion-spec.ts` | `MotionElementStyle`/`MotionElementBase`/`MotionTimeline` 可选字段扩展（`lineHeight`、`fillEnd`、`border/borderWidth`、`shadow*`、`glow*`、`activeBorder*`、`bulletColor/bulletInset`、`unit/unitFontSize`、`shape`、`activeFrom/activeTo`、`background.glow`、`meta.templateVersion`）；`validateTimeline` 读取 `style.lineHeight` 并校验 lineHeight/active 区间（旧 timeline 默认 1.35 兼容，不放松旧检查） |
| `backend/engines/motion-engine.py` | 支持 `style.lineHeight`、要点圆点、metric 单位（count-up 数字+单位）、shape 渐变/半透明 border/圆角/阴影/柔光/active 描边窗口、badge pill/描边、background radial glow、active 可见窗与淡出；全部静态层缓存；`--time` 精确时刻预览（默认仍 86% duration）；旧字段默认行为/像素保持 |
| `tests/unit/ppt-visual-upgrade.test.mjs`（新建） | AC1–AC6/AC8 可执行断言（14 项）：token/对比度、字号、9:16 steps 4–5/2–3 几何与内容占比、compare 上下堆叠/clamp/占比/底部空白、16:9/1:1 并排自适应、标题去重/metric、双风格同几何异视觉、时序/active/连接线/VS、全矩阵长文本/2–5 步/2–4 要点、旧项目重规划/关闭回退、模板版本缓存 key/元素数上限、引擎新样式像素测试、business vs sketch 真实预览像素差异 |
| `tests/unit/ppt-storyboard.test.mjs` | 更新旧断言：1:1 720p steps 保留全部 3 步（不再丢弃到 2 卡）；compare 连接物从旧 `divider` 改为 VS 圆徽标 + A/B 表面差异；连接线仅在 9:16 steps 要求；保留选择/回退/确定性/rich 效果测试 |
| `tests/unit/motion-spec.test.mjs` | 新增 `lineHeight`/active 区间校验与旧 timeline 兼容断言 |
| `scripts/ops/t56-ppt-visual-evidence.mjs`（新建） | 生成 token/几何/时序断言 JSON+文本、24 张预览 PNG、1080p 三阶段帧、390 手机预览、before/after 对照、AC6 54 组合矩阵 |
| `scripts/ops/t56-local-perf.mjs`（新建） | 隔离临时数据目录跑真实 30s / 1080p 服务端 E2E 渲染，记录耗时分解、导出 `motion-*.json` 与真实成片 1080p 抽帧 + 390 手机缩略（不改用户项目数据） |
| `docs/...` | 设计/计划、本报告、证据目录、`docs/06-task-list.md` T-56 状态（实现/自检完成，待 T-57） |

未改动：安全区 `safeArea()` 数值、字幕模板、片头片尾、工作室头像、前端 DOM/CSS、依赖清单/字体（沿用 Noto Sans CJK SC 与既有回退链）、数据库 schema、既有用户项目数据。

## 2. 测试真实输出（证据文件）

| 检查 | 命令 | 真实结果 | 证据 |
| --- | --- | --- | --- |
| RED（先写失败测试） | `node --test tests/unit/ppt-visual-upgrade.test.mjs tests/unit/ppt-storyboard.test.mjs`（实现前） | 14 项新/更新断言失败（`PPT_TOKENS` 未导出、标题/metric/布局/引擎新字段未实现等），EXIT=1 | `evidence/2026-12-22-ppt-visual-upgrade/red-tests.txt` |
| 静态检查 | `node scripts/check.mjs` | **✓ 94 modules parse**（新增 2 个 ops 脚本） | `.../check.txt` |
| 定向测试 | `node --test tests/unit/ppt-visual-upgrade.test.mjs tests/unit/ppt-storyboard.test.mjs tests/unit/motion-spec.test.mjs tests/unit/motion-engine.test.mjs tests/unit/underline.test.mjs tests/unit/storyboard-motion.test.mjs` | **44 tests / 44 pass / 0 fail**（7.56s） | `.../targeted-tests.txt` |
| 全量 unit+integration | `node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | **286 tests / 285 pass / 1 skipped（POSIX-only）/ 0 fail**（114.8s） | `.../full-suite.txt` |
| 相关 E2E（最终代码） | `E2E=1 node --test tests/e2e/render.test.mjs tests/e2e/storyboard-motion.test.mjs tests/e2e/driver-storyboard.test.mjs` | **3/3 pass**（driver 22.8s / render 120.9s / storyboard 38.1s；总 124.1s） | `.../e2e-final.txt` |
| 本地 30s 请求 / 1080p 真实 E2E | `node scripts/ops/t56-local-perf.mjs` | 项目 `prj_8d55eed2e8` / job `job_e04584d3aa` **done**；耗时：`配音 6.0s · 插图 2.0s · 人物动画 0.0s · 分镜动画 50.0s · 合成 25.7s · 总耗时 83.6s`；3 镜 = `ppt-steps`(28 元素) + `ppt-compare-cards`(21 元素) + hand-drawn；成片 45.97s / 2,283,272B；真实 1080p 三阶段抽帧 + 390 预览 | `.../perf-30s.json`、`frames/e2e30-*`、`mobile-390/mobile-390-e2e30-*`、`e2e30-timelines/` |
| 证据生成器 | `node scripts/ops/t56-ppt-visual-evidence.mjs` | previews=24、frames=7、mobile=4、AC6 matrix **54/54**、全部 `validateTimeline.ok=true` | `.../timeline-assertions.json|txt`、`previews/`、`frames/`、`before-after/` |
| 浏览器冒烟 | 未重跑 | 本轮无前端/DOM/CSS 改动；预览 PNG 由后端新时间轴/引擎自动生成，已由 integration（真实预览 PNG 存在）+ E2E 成片覆盖；T-57 产品验收阶段可随全流程重跑 | — |

补充：全量 integration 中 `tests/integration/ppt-storyboard.test.mjs` 真实创建项目/导出 `motion-*.json`/预览 PNG、验证 `pptStoryboard` 开关 off→on 恢复、`motion=off` 回退、`custom` 上传保护与时间轴缓存 key；`tests/e2e/render.test.mjs` 30s 真实成片 `done` 且含耗时分解。

## 3. AC1–AC8 自检结果（实现方自检，不等同独立验收）

| AC | 自检结论 | 关键数据/断言 | 证据 |
| --- | --- | --- | --- |
| AC1 字体 | ✅ 自检满足 | 9:16 1080p：title 66（≥64）、cardTitle 42（≥40）、body 33（≥32）、eyebrow 26（26–28）、footer 24（≥24）、badge/tag 28/26（26–30）、metric 60（≥56，带 `步/组` 单位）、核心 text 无 <32；720p 等比 44/28/22/17/16/40；真实 390 宽预览可读 | 单测 AC1×2；`timeline-assertions.json` 每个 preview 字号；`previews/`、`mobile-390/` |
| AC2 布局/留白 | ✅ 自检满足 | 9:16 1080p：steps blockTop=430、blockH 2 步 536 / 3 步 728 / 4 步 872 / 5 步 871（4–5 ∈[651,930]，2–3 ≥512）；4 步卡高 164（144–168）；卡内容占比 steps 0.99–1.00（≥75%）；compare 9:16 上下堆叠、VS 居中，2/3/4 要点卡高 240/281/341（clamp 240–360）、内容占比 90–100%（≥70%）、2 要点底部空 260/930=28.0%（≤30%）、4+4 底部空 58px；16:9/1:1 并排自适应、占比 ≥70%，无固定 642 空卡 | 单测 AC2×3；`timeline-assertions.txt`；`previews/*`；`frames/*`；`before-after/*` |
| AC3 层级/去重 | ✅ 自检满足 | steps 页标题与第 1 步标题去重（含 `3 步流程` 冲突回退）；compare 页标题去「以前是/现在是」并含 `vs`、≠A 卡标题；metric 带单位（`4 步`/`2 组`）；字号阶梯 66/42/33/26 相邻 1.57/1.27/1.27（≥1.25）；business 正文对卡底 ≥7:1、辅助 ≥4.5:1 | 单测 AC1 token/AC3；`timeline-assertions` titleDedup/metric |
| AC4 风格/张力 | ✅ 自检满足 | business：`#14161A` 背景+柔光（α0.06）、卡面 `#1E232B→#181C22`、1px `#FFFFFF1A` 描边、radius 18、shadow、暖橙强调；compare A 中性 `#1A1E25`/灰描边/描边圆 A/「以前」pill，B `#241E1D→#181C22`+2px `#FF5A3C` 描边+柔光+实心橙 B/「现在」pill，VS 圆徽标；sketch 同几何/同字号，纸面/墨线/无阴影，动画集与转场不同；真实引擎像素差异 business vs sketch >50k px；引擎像素断言覆盖渐变/active 描边/隐藏 active/圆点/阴影/pill/metric 单位/lineHeight | 单测 AC4+引擎像素×2；`previews/`；`frames/` |
| AC5 动效/时序 | ✅ 自检满足 | 组内错峰 0.15–0.2s（∈0.15–0.4）；全部 hold ≥1.2s；steps 最后入场 6.95s≤7s、compare 4.95s≤5s；steps 当前卡 `activeFrom/To` 与下一卡 at 衔接、末卡到窗口结束、rail 同步、下一卡出现后前卡回常态；连接线 path-draw（business）/arrow-draw（sketch）对齐徽标轴；VS path-draw/stamp；rich exit fade；basic 仅简单动画；`validateTimeline.ok` 全绿 | 单测 AC5；`timeline-assertions` 时序字段；`frames/*-entrance/stable/exit`；真实成片 `frames/e2e30-*` |
| AC6 兼容/响应式 | ✅ 自检满足 | 9:16/16:9/1:1 × 720p/1080p × 长文本/中英数字/2–5 步/2–4 要点 54/54 组合 `validateTimeline.ok`，无溢出/无安全区侵入，步骤/要点全部保留（超长省略号保护）；旧项目重规划 v2、关闭 PPT/motion=off 回退不变、custom/savedOverride 保护；旧 timeline 无新字段仍校验/渲染 | 单测 AC6×2 + motion-spec 兼容；`timeline-assertions.txt` matrix=54/54；全量 integration/E2E |
| AC7 测试/证据/走查 | 🟡 实现方自检完成；**独立美工走查待 T-57** | check/定向/全量/E2E 全绿；证据齐全（预览 24、1080p 帧 7、真实成片抽帧 6、手机 390 预览 10、before/after、8 类自检清单）；实现方不自签走查通过 | 本报告、`visual-selfcheck.md`、证据目录 |
| AC8 性能 | ✅ 本地自检满足（60s 为估算，T-57 线上 60s 复核） | 绝对阈值：本地 30s 请求 / 1080p 真实 E2E **分镜动画 50.0s ≤ 90s**（总耗时 83.6s）；注意本地 Edge TTS 模拟失败回退 SAPI 使实际成片 45.97s（比 30s 更长，口径更保守）。60s 估算：按 30s 请求线性 2×≈100s，按实际成片时长归一 ≈65s，均 ≤180s（未实跑完整 60s，留 T-57 线上真实 60s 验证）。旧基线参考：T-50 线上 30s 84.6s / 60s 180.2s（不同案例/CPU；本轮 50s 覆盖更多动画秒数，无回归迹象）。元素数 steps ≤34（实际 28/34）、compare ≤22（实际 21）；模板版本 2 写入 meta，缓存 key 必然失效；无新依赖/服务/字体；图层/阴影/光晕缓存 | `perf-30s.json`、`perf-30s.log`；单测 AC8；`motionTimelineKey` 断言 |

## 4. 本地 30s E2E 性能与 60s 估算说明

- 运行方式：`scripts/ops/t56-local-perf.mjs` 启动隔离数据目录（复制 DB/背景/头像占位，不触碰现有用户项目），设置 1080p / motion=rich / pptStoryboard=true / lipSync=off / 静态人物，创建 30s 请求、3 镜（steps 11s + compare 11s + hand-drawn 8s）项目并真实渲染。
- 结果：job `job_e04584d3aa` **done**；`耗时分解：配音 6.0s · 插图 2.0s · 人物动画 0.0s · 分镜动画 50.0s · 合成 25.7s · 总耗时 83.6s`；`分镜动画 50.0s`（绝对阈值 90s，通过）；`motion` 为 `prj_8d55eed2e8`，实际成片 **45.97s**（本地 SAPI 长句配音比 30s 目标长，动画帧更多；因此 50s 是保守口径）。
- 60s 估算与限制：未在本轮跑完整 60s 成片；依据 30s 实测：①按请求时长线性外推 `50.0 × (60/30) = 100s`；②按实际成片时长归一 `50.0 × (60/45.97) ≈ 65s`；两者均低于 180s。参考旧 T-50 线上 30s 84.6s / 60s 180.2s（旧案例 33.4s/59.8s 成片、不同 CPU/TTS，仅作诊断说明）。
- 控制措施：steps 元素 28（4 步）/34（5 步），compare 17–21（上限 22）；所有 shape/badge/text/shadow/glow/active 层按 id 缓存；背景光晕小图缓存；不新增每帧大图重建；不新增字体/依赖/服务。
- 若 T-57 线上 60s 实测 >180s：按设计 §8 降级顺序（关闭/减弱背景 glow → 阴影 blur/缓存核查 → 对齐/错峰收紧但不低于 0.15s → 减少非必要装饰层）优化并回报，不静默放宽阈值。

## 5. 与 docs/16 的偏差/说明（无阻塞项）

1. **AC1 基线口径**：字号绝对阈值按 PRD §3.2 的 9:16 1080×1920 基准断言；9:16 720p 按 2/3 等比；16:9 / 1:1 使用独立画布比例表（1080p 0.6 / 720p 0.4）以保证安全区内可排下且保持同层级——否则 16:9 415px 有效高度无法容纳 64px 标题 + 240px 对比卡 + 页脚。
2. **内容带 y=430–1360 与安全区**：内容带 930 保留为口径/分母；实际元素底部钳制到 `area.subtitle.y=1341`（页脚 1313–1341 不压字幕）。9:16 页头从 y=430 起排，但页头文字宽度钳制到 PiP 左缘前、metric 放 PiP 下方、卡片 bodyTop 钳制到 PiP 底+1；4/5 步块高 872/871，2/3 步 536/728；compare 2/3/4 要点块高 670/752/872。
3. **5 步紧凑内边距**：5 步全宽堆叠在 930 内容带 + 最小字号下纵向内边距收紧至约 9px、卡间距 12（4 步仍 24/16）；2 要点 compare 底部空 260/930=28.0% 接近但满足 ≤30%。
4. **compare 9:16**：VS 64px 圆徽标居中叠在 40px 卡缝（上下各压卡边 12px，位于卡内边距空白，不压要点文字）；页头不设 300×6 高亮条（steps 有），为 4+4 要点留出高度；卡片显示标题去掉「以前是/现在是」前缀（由 pill 标签表达）。
5. **素材观察**：本地 30s E2E 成片因 TTS fallback 使用长句，既有字幕模板出现左右横向截断（非 T-56 改动范围，字幕/安全区未改；PPT 内容未与字幕带重叠），列为 T-57 线上抽帧观察项。
6. **未做/留 T-57**：线上部署、真实项目 `prj_9f405b81f3` 重生成/新建与 before/after 抽帧、独立美工走查（P0/P1 清零）、产品验收、60s 线上实测；浏览器冒烟未重跑（无前端改动）。

## 6. T-57 部署前须知

- 需先推送/部署当前 main（T-56 提交链：`307f6c7` → `322cca7` → `55c9687` → `ecd7d59` → `0853c65` → `03a13fb` → 证据/文档提交）；按 T-57 流程执行 `deploy.sh`/`deploy_repo`，部署后复验 `/api/health`（motionEngine/storyboard ready、templates）与 bootstrap。
- 缓存：`meta.templateVersion=2` 与 `motion-engine.py` hash 变化使旧帧缓存 key 自然失效，部署后首渲为冷缓存；旧项目重新生成/重渲即走 v2 模板；无需清缓存/迁移数据库；不会修改既有项目数据（T-57 新建或经产品同意后重生成真实项目，抽帧只读）。
- T-57 真实项目抽帧：确保项目含 `ppt-steps`（4 步以上）与 `ppt-compare-cards`（2–4 要点）；只读导出 1080p 9:16 入场/稳定/退场帧 + 390 手机预览 + before/after；线上 60s 实测 `分镜动画 ≤180s`；关注长句字幕是否仍有横向截断（既有字幕模板问题，如需修超出 T-56 范围须单独登记）。
- 独立美工走查：由产品经理/独立评审 worker 按 `visual-design-review` 8 类清单 + AC1–AC8 走查，重点看 5 步紧凑内边距、compare 2 要点底部留白（28%）、16:9/1:1 steps 下方留白（P2 建议）、真实成片手机可读性与动效节奏；P0/P1 清零并签字后才进入产品验收；实现方不自签。
