# 2026-12-21 数字人口型同步 + 分镜 PPT 式动效设计文档

- **状态**：设计基线（已由技术负责人按长期授权拍板技术方案；作为 TDD 实施与交叉验证依据）
- **日期**：2026-12-21
- **关联**：PRD `docs/15-dynamic-avatar-animated-storyboard.md`（@ `26f5ecb`，T-45…T-51 / F1–F8 / AC1–AC15）；实验报告 `docs/reports/experiments/2026-12-21-wav2lip-onnx-feasibility.md`；ADR-0007 `docs/adr/0007-lip-sync-provider-wav2lip-onnx.md`；ADR-0008 `docs/adr/0008-motion-render-engine.md`；实施计划 `docs/superpowers/plans/2026-12-21-dynamic-avatar-animated-storyboard-plan.md`
- **范围**：本文件只定义设计，不包含业务实现；实施按计划逐任务 TDD 落地。不修改 PRD 范围。

## 1. 目标、非目标与约束

### 1.1 目标（对应 PRD）

1. **F1 口型同步**：上传真人照片（`avatar.kind='upload'`）+ 整轨配音 → Wav2Lip ONNX CPU 生成口型视频；成片的 PiP、镜头间全屏、片尾前画面复用同一动态角色视频；缓存可复用；失败/无脸/模型缺失/超时自动回退静态且 `job=done`，日志 `warn` 带原因。
2. **F2 内置 2D 动画**：镜像补齐 Pillow、numpy、pypinyin 等依赖，`avatar-engine.py` 恢复逐帧口型/眨眼/呼吸/头部动作；`/api/health` 与 `/api/bootstrap` 的 `animation.ready=true`。
3. **F3/F4 分镜动效**：内置手绘分镜（20 场景）升级为元素级动效（角色 + 场景道具/标注/箭头/图表/线条）；自定义上传图（`custom:true`）做基础推拉/平移 + 过渡；动效库覆盖入场、强调、绘制、转场 ≥6 种效果，≥2 套风格（商务 PPT `business` / 手绘 `sketch`），按台词分句错峰对齐、可复现、可缓存、可关闭回退静态。
4. **F8 内置 PPT 风结构化分镜**：按镜头文本/用途自动生成至少 `ppt-steps`（流程步骤版式）与 `ppt-compare-cards`（要点卡片/对比版式）两类分层版式，元素走 F3 动效库与时间轴；文本溢出与安全区保护；可被全局/项目级开关关闭并回退手绘。
5. **F5 设置、优先级、状态与可观测**：全局 + 项目级开关，项目显式 > 全局，项目未设继承全局；字段见 §4.2；`/api/health`、`/api/bootstrap` 返回能力/模型就绪/降级状态且缺失模型不导致 503；任务日志与耗时分解新增「口型同步」「分镜动画」阶段。
6. **F6 预览（P1 可延后）**：预留单镜动效预览字段/接口；本轮 P0 不交付预览播放器，验收时列为已知差距（不阻塞 Go）；若实现必须与成片使用同一时间轴/渲染器/缓存。
7. **F7 环境、许可与文档**：已清理磁盘并完成可行性实验（报告已提交）；实施阶段完成 Dockerfile 离线依赖、自研 runner、权重独立下载/校验、许可登记；模型权重放 `data/models/` 不入 git、运行时离线加载。

### 1.2 非目标与反目标

- 不做真正 `.pptx` 导出、自由拖拽时间轴编辑器、3D/高斯泼溅/全身数字人、直播实时口型、付费云 API/GPU 采购。
- 不把 Wav2Lip 权重或上游仓库代码打包进 git / Docker 镜像 / 便携 exe；不修改上游无 LICENSE 代码并声称可商用。
- 不破坏现有 Node 零运行时依赖/单文件打包边界：不在 Node 进程内加载第三方 npm 运行时包；新增能力放 `backend/engines/*.py`（镜像已有 Python/Pillow，新增 pip 层）与独立 `data/models/` 挂载卷。
- 不改变既有标题/右上 PiP/底部字幕版式规范；动效不得遮挡这些安全区。
- 不以新能力破坏既有项目、旧数据、关闭开关路径或现有测试/冒烟/打包。

### 1.3 服务器与已验证基线（来自实验报告，不虚构）

| 项 | 值 |
| --- | --- |
| 环境 | 8 核 CPU / 16GB 内存 / 无 GPU；Linux `devflow-ai-app`（Python 3.11.2、FFmpeg 5.1.9、Pillow 9.4.0） |
| 磁盘 | 清理前 4.7G 可用（97%）→ 清理后 21G 可用（87%，`df -B1` +15.71GiB）；Docker 自报回收 build cache 19.13GB + 无用镜像 1.213GB |
| 口型推理实测 | 8s 中文语音 + 正脸照片：冷启动 156.2s；热缓存 84.8s（推理循环 72.7s / 197 帧 = 0.369s/帧，2.71 it/s）；4 核限额 2.88s 段 45.5s（未变慢） |
| 预算外推 | 30s 口型阶段 4.8–7.2min（含冷启动 5.9–8.4min）；60s 9.4–14.2min（含冷启动 10.6–15.4min）；极端冷启动线性放大 30s≈9.9min / 60s≈19.8min；满足 AC1 30s≤10min、20min 超时回退 |
| 权重/依赖 | 权重 630M（最小必需 `wav2lip.onnx` 145,175,572B + `recognition.onnx` 96,095,343B + `scrfd_2.5g_bnkps.onnx` 3,290,207B）；实验依赖 37 包 / 773MB；均需 sha256 校验 |
| 口型有效性 | 197 帧中 196 帧活跃；帧差集中在口/颌区域（外接框占 11.33%，覆盖嘴关键点）；ROI 帧差与音频 RMS 相关 r=0.489（滞后 80ms）；同输入两次输出 sha256 一致 |

---

## 2. 现状与总体架构

### 2.1 现有模块（已核对仓库实际代码）

- `backend/src/pipeline.ts`：任务执行顺序 配音 → 整轨/BGM → 数字人（外部 driver / 旧 Wav2Lip / `avatar-engine.py`）→ 手绘插图 → 人物动作条（`motion.ts`）→ 字幕 → FFmpeg 合成 → 落盘；已有 `setStage()` 与 `TimingBreakdown`。
- `backend/src/avatar.ts` / `backend/engines/avatar-engine.py`：2D 形象逐帧动画；`avatarEngineStatus()` 探测 `import PIL, numpy, pypinyin`（TTL 缓存）。
- `backend/src/wav2lip.ts`：旧 Windows `.tools/wav2lip` 路径与旧 PyTorch runner，不适用 ONNX 模型；`backend/src/driver.ts`：外部 HTTP/command 数字人驱动（保留）。
- `backend/src/illustration.ts` + `backend/engines/stick_illustration.py`：20 个手绘场景规划/绘制；已有 `hide_character` 底板与 `.rig.json`；`motion.ts` + `stick_animate.py` 生成 36 帧角色动作条并缓存到 `data/cache/motion/<key>/`。
- `backend/src/media.ts`：`renderVideo` / `renderVideoSegmented` / `renderDriverVideo` 组装 FFmpeg；`filterScript()` 兼容 FFmpeg 5.1（Linux 内联 `-filter_complex`，Windows `-/filter_complex` 文件）；`titleLayout()`、`writeAssFile()` 定义标题安全区与字幕边距。
- `backend/src/server.ts`：路由、`PUT /api/settings`（仅 admin，CSRF）、`/api/health`、`/api/bootstrap`；`sanitizeSettings()` 掩码密钥；`bootstrapPayload()` 已含 `animation`、`wav2lip`、`driver`、`illustration` 等健康项。
- `backend/src/settings.ts`：全局设置存 `settings` 表 JSON；`backend/src/recipe.ts` 的优先级模式可复用；`database/migrations/` 最新 `0004_auth.sql`。
- 前端（原生 ES Module）：`views/settings.js` 全局设置页；`views/project/settings-modal.js` 项目级成片设置（目前仅 bgm/outro/ratio/speed）；`views/project.js` 与 `views/project/{player,shots,illustrations}.js` 项目详情；`api.js` 客户端。

### 2.2 目标模块与数据流

```
前端（设置页/项目设置/项目页/分镜页）
        │  HTTP/SSE（现有 api.js）
        ▼
backend/src/server.ts
  ├── enhancements.ts      全局+项目级开关解析/归一化/优先级
  ├── lip-sync.ts          provider 状态、权重预检、缓存、runner 调度、超时
  ├── motion-spec.ts       时间轴 JSON 类型、安全区/文本/时序校验、缓存键
  ├── ppt-storyboard.ts    F8：ppt-steps / ppt-compare-cards 生成
  ├── storyboard-motion.ts 时间轴规划 + 引擎调用 + 帧缓存 + P1 预览（预留）
  ├── illustration.ts      手绘规划/分层资产（扩展）
  ├── media.ts             FFmpeg 合成（支持 RGBA 帧序列覆盖层与转场）
  └── pipeline.ts          阶段编排、耗时分解、日志、回退
        │ spawn（现有 Python 调用模式，带超时/清理/原子缓存）
        ▼
backend/engines/
  ├── wav2lip_onnx_runner.py + wav2lip_core.py   自研 ONNX CPU 无头 runner
  ├── avatar-engine.py                           已有 2D 动画（仅依赖补齐）
  ├── stick_illustration.py                      + --layers 元素分层
  ├── stick_animate.py                           角色动作条（复用）
  └── motion-engine.py                           PIL/numpy 分层时间轴渲染器
        │
        ▼
data/models/wav2lip-onnx-hq/（挂载卷，权重+sha256，不入 git）
data/cache/{motion,storyboard-frames,lipsync}/（可清空重建）
data/media/projects/<id>/（成片、插图、时间轴 JSON、预览（P1））
```

技术取舍：保持单进程 Node 队列与 `spawn` Python 引擎模式；不新增常驻服务、不引入 Chromium/Node 第三方运行时依赖；动效采用 ADR-0008 选定的自研 Python/PIL/numpy 时间轴渲染器 + 现有 FFmpeg。

---

## 3. 数据模型、设置与优先级

### 3.1 新类型与设置字段

新建 `backend/src/enhancements.ts`（纯函数、可单测）：

```ts
export type LipSyncMode = 'on' | 'off' | 'auto';
export type MotionLevel = 'off' | 'basic' | 'rich';
export type MotionStyle = 'auto' | 'business' | 'sketch';

export interface RenderEnhancements {
  lipSync: LipSyncMode;       // 默认 'auto'
  motion: MotionLevel;        // 默认 'rich'
  motionStyle: MotionStyle;   // 默认 'auto'
  pptStoryboard: boolean;     // 默认 true
}

export type RenderOverrides = {
  [K in keyof RenderEnhancements]?: RenderEnhancements[K] | null; // null=清除覆盖、继承全局
};

export interface EffectiveEnhancements {
  effective: RenderEnhancements;
  sources: Record<keyof RenderEnhancements, 'project' | 'global' | 'default'>;
}

export function normalizeRenderEnhancements(input: unknown, fallback?: RenderEnhancements): RenderEnhancements;
export function normalizeRenderOverrides(input: unknown): RenderOverrides;
export function resolveRenderEnhancements(globalRender: Partial<RenderEnhancements>, projectOverrides?: RenderOverrides): EffectiveEnhancements;
export function mergeRenderOverrides(current: RenderOverrides, patch: unknown): RenderOverrides; // null 删除键
```

- **字段语义**：
  - `lipSync`：`on` = 对适用角色强制尝试口型生成，失败/缺失 `warn` 后回退静态；`off` = 不加载模型、不 spawn 引擎、不增加耗时，完全走静态头像/旧静态流程；`auto` = 仅当对应引擎就绪（`lipSyncStatus().ready` / `avatarEngineStatus().ready`）时启用，不就绪静默跳过并可在日志 `info/warn` 记录降级原因；默认 `auto`（就绪即开启、不就绪自动降级，满足「默认开启 + 缺失不回退阻断」）。
  - `motion`：`off` = 不渲染任何新增分镜动效/角色动作条、不生成 PPT 新版式，手绘与自定义图均静态并回退既有静态流程（关闭开关等价静态流程，优先级高于 `pptStoryboard`）；`basic` = 基础动效（自定义图推拉/平移 + 过渡；手绘只保留角色循环与标注淡入/整体淡入滑入；PPT 卡片仅 fade/slide，无数字滚动/绘制等复杂效果）；`rich` = 完整元素级动效库与错峰编排（默认）。
  - `motionStyle`：`auto` 按分镜类型自动选择（`ppt-*` → `business`，手绘/自制 → `sketch`）；`business`/`sketch` 强制对应风格。
  - `pptStoryboard`：是否允许自动生成内置 PPT 风结构化分镜；`false` 时全部回退手绘场景规划；默认 `true`。
- **旧设置兼容**：`AppSettings.render` 保留旧字段 `illustrationMotion`、`illustrationExpression`；`AppSettings.digitalHuman` 保留旧 `provider/animation/photoMode`。读取旧库时若 `render.lipSync/motion/motionStyle/pptStoryboard` 缺失：`motion = illustrationMotion === false ? 'off' : 'rich'`；`lipSync = (digitalHuman.photoMode === 'static' && digitalHuman.animation === 'static') ? 'off' : 'auto'`；`motionStyle='auto'`；`pptStoryboard=true`。保存新设置时旧字段同步兼容（`illustrationMotion = motion !== 'off'`; `photoMode = lipSync === 'off' ? 'static' : 'wav2lip'`; `animation = lipSync === 'off' ? 'static' : '2d'`），确保旧客户端/测试读旧字段不回归。
- **项目级持久化**：迁移 `database/migrations/0005_render_overrides.sql`：
  ```sql
  ALTER TABLE projects ADD COLUMN render_overrides_json TEXT NOT NULL DEFAULT '{}';
  ```
  `Project.renderOverrides: RenderOverrides` 存 `projects.render_overrides_json`；`store.ts` 的 `rowToProject`/`insertProject`/`updateProject` 映射 `renderOverrides`（只增不改列）。未设置/`{}`/字段缺失 = 继承全局；显式 `'off'`/`false` 必须保留，不能用 truthy 判断。PATCH 合并规则：`mergeRenderOverrides(current, patch)`，值 `null` 删除覆盖键，非法枚举忽略还是拒绝由 API 层决定：**返回 400** 并在错误信息说明字段（保证状态可控）。

### 3.2 API 变化

| 方法 | 路径 | 变化 |
| --- | --- | --- |
| PUT | `/api/settings` | 现有 admin + CSRF 不变；`render` 新增四字段经 `normalizeRenderEnhancements` 校验保存；旧字段仍接受并同步；`sanitizeSettings()` 返回归一化后设置 |
| GET | `/api/health` | 新增 `lipSync`、`animation`、`motionEngine`、`storyboard` 状态；**不计入 `ok`**，模型/依赖缺失时 `ok` 仍为 true、HTTP 200（仅真实关键项 ffmpeg/db/fonts/illustration/disk 失败才 503） |
| GET | `/api/bootstrap` | `health` 含同样状态（保留旧 `wav2lip` 别名兼容前端）；新增 `capabilities`（口型/2D/动效/PPT 就绪与降级原因）、`meta.enhancementOptions`（枚举与中文标签）；`settings.render` 含新字段；项目列表 `items` 与详情响应附带 `enhancements`（见下） |
| GET | `/api/projects/:id` | 返回 `project.renderOverrides` 与计算字段 `effectiveEnhancements`（不写库，由 `resolveRenderEnhancements(settings.render, project.renderOverrides)` 得到） |
| PATCH | `/api/projects/:id` | 接受 `renderOverrides`（仅 admin/editor，CSRF 现有机制）；校验/合并；响应返回更新后项目及 `effectiveEnhancements` |
| POST | `/api/projects/:id/shots/:shotId/motion-preview` | **P1 预留，P0 不实现**；接口契约：返回 `{ preview: { url, status, durationMs, version } }`；需与成片同时间轴/同渲染器；未实现时前端不调用，验收报告列为已知差距 |
| POST | `/api/projects/:id/illustrations` | 现有接口继续支持单镜重绘；PPT 规划在渲染/创建时按 effective 设置自动生成；可扩展返回 `kind/template/timeline`；P0 不做强制手动切换 |

`/api/health` 新增字段形态：

```jsonc
{
  "lipSync": {
    "provider": "wav2lip-onnx", "ready": false, "degraded": true,
    "timeoutMs": 1200000, "modelDir": "…/data/models/wav2lip-onnx-hq",
    "python": { "ok": true, "path": "/usr/bin/python3" },
    "models": [
      { "file": "wav2lip.onnx", "ok": false, "bytes": 0, "message": "缺失" },
      { "file": "recognition.onnx", "ok": false, "bytes": 0, "message": "缺失" },
      { "file": "scrfd_2.5g_bnkps.onnx", "ok": false, "bytes": 0, "message": "缺失" }
    ],
    "message": "口型同步权重未安装（data/models/wav2lip-onnx-hq）"
  },
  "animation": { "ready": true, "python": "/usr/bin/python3", "message": "内置 2D 口型动画可用" },
  "motionEngine": { "ready": true, "python": "/usr/bin/python3", "script": "…/motion-engine.py", "message": "…" },
  "storyboard": { "ready": true, "templates": ["ppt-steps", "ppt-compare-cards"] }
}
```

- 所有状态探测走 `createProbeCache`（TTL 默认 30s，`DEVFLOW_PROBE_TTL_MS` 可调），并发合并、负结果可过期重探；权重校验结果按文件 mtime/size + `SHA256SUMS` 缓存，避免每个请求重复哈希 245MB。
- 错误响应沿用 `{ message, error: { message } }`；鉴权沿用 `users` RBAC（GET 对已登录角色开放；写/设置/项目覆盖：editor 可改项目覆盖，admin 可改全局设置；`PUT /api/settings` 仅 admin）与 CSRF/Origin。

---

## 4. 口型同步 provider 设计（T-45/T-46）

### 4.1 Provider 与状态接口

新建 `backend/src/lip-sync.ts`，替换旧 Windows `.tools/wav2lip` 实现；`backend/src/wav2lip.ts` 保留为兼容别名（导出 `lipSyncStatus as wav2lipStatus`、`renderLipSync as renderPhotoTalkingHead`），`server.ts`/`pipeline.ts` 改为直接使用新模块。

```ts
export type LipSyncProviderId = 'wav2lip-onnx' | 'none';
export type LipSyncErrorCode =
  | 'disabled' | 'not_ready' | 'model_missing' | 'checksum_mismatch' | 'python_missing'
  | 'no_face' | 'multiple_faces' | 'low_face_score' | 'tilted_or_side_face' | 'face_too_small'
  | 'timeout' | 'runner_failed' | 'invalid_output' | 'canceled';

export interface LipSyncModelFileStatus { file: string; ok: boolean; bytes: number; sha256?: string; message: string; }
export interface LipSyncStatus {
  provider: LipSyncProviderId;
  ready: boolean;
  degraded: boolean;
  timeoutMs: number;
  modelDir: string;
  python: { ok: boolean; path: string };
  models: LipSyncModelFileStatus[];
  message: string;
}

export interface LipSyncFaceProbe {
  ok: boolean; faces: number; score?: number; eyeAngleDeg?: number;
  mouthSpanPx?: number; bbox?: [number, number, number, number]; reason?: string;
}

export interface LipSyncInput {
  imagePath: string;        // work/avatar.png 副本
  audioPath: string;        // work/voice.wav 整轨（不含 BGM）
  outPath: string;          // work/photo-lipsync.mp4
  workDir: string;
  duration: number;
  projectId: string;
  jobId: string;
  onProgress?: (message: string) => void;
  signal?: AbortSignal;     // 取消/超时
}

export interface LipSyncResult {
  path: string; provider: 'wav2lip-onnx'; cached: boolean;
  cacheKey: string; durationMs: number;
  info: { frames: number; fps: number; width: number; height: number; durationSec: number };
}

export class LipSyncError extends Error {
  code: LipSyncErrorCode;
  detail?: string;
}

export function lipSyncModelDir(): string;
export function lipSyncTimeoutMs(): number; // 默认 1_200_000；DEVFLOW_LIP_SYNC_TIMEOUT_MS 覆盖（正整数，夹紧 100..3_600_000）
export async function lipSyncStatus(options?: { force?: boolean }): Promise<LipSyncStatus>;
export async function buildLipSyncCacheKey(input: { imagePath: string; audioPath: string; params?: Partial<LipSyncParams> }): Promise<string>;
export async function renderLipSync(input: LipSyncInput): Promise<LipSyncResult>;
export async function probeLipSyncFace(imagePath: string): Promise<LipSyncFaceProbe>; // runner --probe
```

- **Provider 选择**：本轮唯一真实 provider 为 `wav2lip-onnx`；`none` 用于关闭/测试回退（`DEVFLOW_LIP_SYNC_PROVIDER=none` 或 `lipSync='off'`）。保留后续 `musetalk-gpu`/商用 API 的 provider 枚举扩展点（不实现）。
- **优先级**：`settings.digitalHuman.provider !== 'local'` 的外部 driver 保持现状（外部驱动优先）；否则按 `resolveRenderEnhancements` 的 `lipSync` 决定：上传照片 → `wav2lip-onnx`；内置 `kind='builtin'` → 现有 `avatar-engine.py`（T-47）；`auto` 时引擎未就绪则跳过并记录原因；`on` 时未就绪/失败记录 `warn` 并回退静态；`off` 完全不读取/加载模型/不 spawn python。
- **模型目录与 sha256**：默认 `DATA_DIR/models/wav2lip-onnx-hq/`，可用 `DEVFLOW_LIP_SYNC_MODEL_DIR` 覆盖（测试/运维）。必需文件 `wav2lip.onnx`、`recognition.onnx`、`scrfd_2.5g_bnkps.onnx`；从同目录 `SHA256SUMS` 读取期望 sha256 并计算校验（使用流式 `crypto.createHash('sha256')` 异步，缓存结果按 `mtimeMs+size+manifest`）；缺失/不匹配 → `ready=false`、给出明确 `message`，不影响 `/api/health` 主状态；运行前若缓存失效/失败再校验一次，防止运行中权重被删/篡改（AC11）。
- **语言/依赖检查**：`python` 取 `VOICESTAGE_PYTHON || /usr/bin/python3 || python3`（沿用 `avatar.ts` candidates 顺序，可 `DEVFLOW_LIP_SYNC_PYTHON` 覆盖）；`lipSyncStatus` 以 TTL 缓存探测 `import onnxruntime, numpy, cv2, librosa, PIL`（通过 runner `--check-deps` 或 `python3 -c`，与 `avatar.ts` 模式一致）。T-45 把依赖写入 Docker 镜像，使状态 `ready=true`。

### 4.2 自研无头 runner（不复制上游无 LICENSE 代码）

- 新建 `backend/engines/wav2lip_onnx_runner.py`（CLI/流程编排）与 `backend/engines/wav2lip_core.py`（人脸检测/对齐、mel、模型推理、融合），**代码为本仓库 MIT 自研**，只读取 `data/models/wav2lip-onnx-hq` 下的权重与上游 `hparams` 等公开数学参数；不把上游仓库源码拷入仓库/镜像（上游无根 LICENSE）。
- 运行模式：
  - `--check-deps`：仅导入依赖并输出版本 JSON；
  - `--probe --image <path> --models-dir <dir>`：只跑人脸检测/质量预检并输出 JSON（`faces/score/eyeAngleDeg/mouthSpanPx/bbox`，失败退出码 `4`）；
  - 完整生成：`--image --audio --out --work --models-dir --fps 25 --pads 4 --face-mode 0 --max-side 1280`，输出视频（H.264/yuv420p，25fps，视频流；不混 BGM/字幕）；stderr 只输出简短进度，stdout 最后一行输出 JSON 元数据（`ok, frames, fps, width, height, durationSec, face`）。
- CPU 强制：`onnxruntime.InferenceSession(..., providers=['CPUExecutionProvider'])`；禁用上游 CUDA 路径与 GUI（无 `selectROI`）；不自带 enhancer/denoise/face_mask/occluder；`ffmpeg` 路径由 `FFMPEG_PATH` 或 PATH 定位（Linux 无 `ffmpeg.exe` 假设）；临时目录使用调用方 `--work` 唯一子目录并在结束时清理。
- 人脸预检（在加载 Wav2Lip / mel 之前）：使用 `scrfd_2.5g_bnkps.onnx`，`det_thresh=0.3` 检测后按产品策略校验：**恰好 1 张脸、score ≥ 0.5、双眼连线倾角 ≤ 15°、人脸框占画面比例合理（宽/高不小于阈值且不为 0）、5 点关键点完备**；不满足退出码 `4` + `reason`（`no_face`/`multiple_faces`/`low_face_score`/`tilted_or_side_face`/`face_too_small`）。该规则来自实验观察：无脸图上游抛异常；旋转 60°/85° 与半脸图上游不拒绝但旋转输出帧差覆盖 75–99% 画面（失配），因此必须由 provider 拒绝旋转/低质量输入并回退。
- 输入规范：图片缩放到长边 ≤1280（不放大，保持宽高比；`--max-side` 可配，写入缓存参数版本）；音频先由 ffmpeg 抽成 16k 单声道 WAV，计算 mel 分块（与实验一致的 librosa 0.10.2.post1 路径；首次 Numba JIT 缓存通过 Dockerfile 构建期预热到 `NUMBA_CACHE_DIR=/root/.cache/numba`，避免每次任务 ~70s 冷启动；mel 自实现优化列为 ADR-0007 未决优化项，不在本轮承诺）。
- 输出校验：文件存在、大小 > 阈值、ffprobe 视频流 25fps、帧数 > 0、时长与音频时长差 ≤ 0.25s（允许上游 mel 截断差异）；不满足 → `invalid_output`。
- 退出码约定：`0` 成功；`2` 参数/环境错误；`3` 模型加载失败；`4` 人脸预检失败；`5` 推理/合成失败；TS 侧超时由父进程 `SIGTERM`→2s 后 `SIGKILL` 处理并记为 `timeout`。

### 4.3 超时、取消与回退

- 硬超时：默认 **20 分钟（1,200,000 ms）**，`DEVFLOW_LIP_SYNC_TIMEOUT_MS` 可覆盖（测试用短超时）；与任务取消（`canceled` 集合）联动：pipeline 的 `assertNotCanceled` 在阶段前后检查，超时/取消时 kill 子进程树并清理临时文件；测试环境通过 `DEVFLOW_LIP_SYNC_FAKE=timeout` 可快进验证。
- 回退：`renderLipSync` 抛 `LipSyncError`（含 code/detail），`pipeline` 捕获后写 `warn` 日志：`口型同步失败，回退静态角色（code=…）：…`，`driverVideo=null`，后续仍用 `renderVideo` 渲染静态头像，`job.status=done`、项目 `status=done`；不因口型失败把任务标 failed。`auto` 且未就绪时跳过并 `info/warn` 记录原因（不 spawn、不增加耗时）。`off` 时完全不进入该阶段、不读模型、不 spawn。
- P1/产品提示（可选）：`POST /api/avatars/:id/preview` 仍有内置限制；上传照片质量预检由 `probeLipSyncFace` 在服务端渲染前的 provider 内自动完成，不新增阻塞交互。

### 4.4 结果缓存（AC3）

- 目录：`DATA_DIR/cache/lipsync/<key>/`（`cacheVersion=1`）；缓存键：
  `sha256("lipsync-v1|" + imageSha256 + "|" + audioSha256 + "|" + wav2lipModelSha256 + "|" + recognitionSha256 + "|" + scrfdSha256 + "|" + runnerVersion + "|" + paramsVersion)`
  其中 `paramsVersion` 包含 `fps=25,pads=4,face_mode=0,max_side=1280,model=wav2lip.onnx`；`runnerVersion` 为 runner 源文件哈希；照片/音频哈希按文件全量 sha256（小文件直接流式读取；缓存按路径+mtime+size 避免重复哈希）；模型哈希用 `SHA256SUMS` 对应值（若校验失败拒绝生成）。任何照片/音轨/模型/参数变化导致不同 key 重新推理。
- 缓存内容：`result.mp4` + `meta.json`（key、各哈希、参数版本、字节数、输出 sha256、帧数、宽高、fps、创建时间）。写入先到 `cache/lipsync/.tmp-<key>-<pid>-<rand>/`，校验通过后原子 `rename` 到正式目录；命中时校验目录、`meta.json` 与 `result.mp4` 存在且非空（可校验文件大小/哈希），损坏/缺失则重建并清残。并发同一 key 用一个 in-flight Promise 合并（参考 `probe-cache.ts` 思路）。
- 日志：命中写 `口型同步缓存命中（key 前 8 位）`（info/success）；未命中写 `口型同步开始/完成`；耗时计入 `timings.lipSyncMs`（缓存命中时也记录实际耗时，通常很小）。`maintenance.ts` 扩展清理 `data/cache/lipsync/.tmp-*`（不自动删除有效缓存；清空 `data/cache/` 安全）。
- 缓存文件由 pipeline 作为 `renderDriverVideo` 的 `video` 使用；`renderDriverVideo` 仍以当前任务 `renderAudio`（含 BGM）为音轨合成，因此同照片+同音轨可跨任务复用口型视频。

---

## 5. 2D 形象动画依赖恢复（T-47）

- Dockerfile（与 T-45 共享 Python 依赖层）安装 `numpy==1.26.4`、`pypinyin`（版本在实施时验证锁定并记录）、`Pillow`（已有 9.4.0）与 ONNX 依赖；在构建期断言：
  `python3 -c "import PIL, numpy, pypinyin"` 以及口型依赖 `python3 -c "import onnxruntime, numpy, cv2, librosa, PIL"`。
- `avatar.ts` 的 `avatarEngineStatus()` 继续探测 `import PIL, numpy, pypinyin`（TTL 缓存、`DEVFLOW_PROBE_TTL_MS` 可调），消息区分缺失依赖原因；`/api/health` 与 `/api/bootstrap` 均返回 `animation`（顶部 health 新增，bootstrap 已有）。
- pipeline 内置形象分支按 effective `lipSync` 控制：`off` 不用 2D 动画（静态头像）；`auto` 且就绪/`on` 且成功 → 调 `renderAvatarFrames`（现有 `avatar-engine.py`，输出 `avatar-frames/%05d.png`），失败 `warn` 回退静态；日志写 `2D 口型动画已生成（N 帧）`，耗时计入 `avatarMs`（若产品期望统一日志名，可在任务日志与耗时分解同时保留 `数字人`/`2D 动画`说明；AC10 要求「口型同步」「分镜动画」阶段，详见 §7）。
- 不改 `avatar-engine.py` 算法（除非测试发现依赖兼容问题）；`avatar.ts` 的 `checkPython` 与 `avatarEngineStatus` 复用 `probe-cache.ts`。

---

## 6. 分镜动效引擎设计（T-48/T-51/T-49，ADR-0008）

### 6.1 总体方案

采用 **自研 Python/PIL/numpy 分层时间轴渲染器 `backend/engines/motion-engine.py` + 现有 FFmpeg 合成**（ADR-0008 选定），时间轴以 JSON 持久化并由 TS 生成/校验：

```
share same timeline JSON
  hand-drawn (stick_illustration.py --layers)
        ─┐
  ppt-storyboard.ts (ppt-steps / ppt-compare-cards) ─┼─► MotionTimeline JSON ─► motion-engine.py ─► RGBA frame-%05d.png
  custom upload (base image + Ken Burns)             ─┘        （同源缓存）          │
                                                                                   ├─► media.ts / FFmpeg 合成成片
                                                                                   └─► P1 单镜预览（同一渲染器/时间轴，预留）
```

- 每个分镜（illustration）有 `MotionTimeline`（版本化 JSON，可导出检查 AC5）；由 `storyboard-motion.ts` 按 shot 时间窗、文本分句、风格、seed、effective `motion` 生成并写入 `ProjectIllustration.timeline` 与 `data/media/projects/<id>/motion-<shotId>.json`（供审计/预览）。
- `motion-engine.py` 只负责按时间轴渲染局部时间窗帧序列；成片仍由 `media.ts` 用 FFmpeg 叠加帧序列/PiP/字幕/音频，不改变现有合成主链路与 FFmpeg 5.1 兼容处理。

### 6.2 `MotionTimeline` 数据契约（`backend/src/motion-spec.ts`）

```ts
export type StoryboardKind = 'hand-drawn' | 'ppt-steps' | 'ppt-compare-cards' | 'custom';
export type MotionStyleResolved = 'business' | 'sketch';
export type ElementAnimation =
  | 'none' | 'fade' | 'slide-up' | 'slide-left' | 'slide-right' | 'scale-in' | 'wipe'
  | 'typewriter' | 'highlight' | 'underline' | 'pulse' | 'count-up' | 'progress'
  | 'arrow-draw' | 'path-draw' | 'stamp';
export type ShotTransition = 'fade' | 'slide' | 'zoom' | 'wipe';

export interface MotionElementBase {
  id: string;                 // 确定性 id，例如 'title','card-1','label-0','character','prop:chart-curve'
  kind: 'background' | 'image' | 'shape' | 'text' | 'badge' | 'metric' | 'line' | 'arrow' | 'character';
  layer: number;              // zIndex，越大越在上
  x: number; y: number; w: number; h: number; // 本地画布像素坐标
  at: number;                 // 相对本镜窗口起点的秒（≥0）
  duration: number;           // 入场动画时长
  hold: number;               // 出现后保持时长（校验 ≥1.2s，除非窗口不足）
  animation: ElementAnimation;
  style?: { color?: string; accent?: string; fill?: string; fontScale?: number; align?: 'left'|'center'|'right'; bold?: boolean; };
  text?: string; textLines?: string[]; // 预换行后的文本（校验不溢出）
  asset?: string;             // 相对 layers 目录的 PNG 文件名（手绘元素/角色）
  value?: number;             // count-up/progress 目标值
  emphasis?: ElementAnimation; emphasisAt?: number; emphasisDuration?: number;
  exitAnimation?: ElementAnimation;
  safe?: boolean;             // 是否要求位于安全区（默认 true）
}

export interface MotionTimeline {
  version: 1;
  projectId: string; shotId: string; kind: StoryboardKind;
  style: MotionStyleResolved; motionLevel: 'basic' | 'rich';
  width: number; height: number; fps: 25; seed: number;
  window: { start: number; end: number; duration: number }; // 全局成片秒 + 局部时长
  background: { color: string };
  elements: MotionElementBase[];
  meta: { scene?: string; template?: 'ppt-steps' | 'ppt-compare-cards'; custom?: boolean; labels?: string[]; expression?: string; sourceHash?: string; };
}
```

`motion-spec.ts` 纯函数接口：
- `sentenceSegments(text, duration): { text: string; start: number; end: number }[]`：按中文/英文句读与字符权重切分台词时间（确定性，保证每句 ≥0.4s；单句文本无标点时按逗号/长度权重切）；
- `validateTimeline(timeline, opts): { ok: boolean; issues: { code: string; elementId?: string; message: string }[] }`：校验元素边界/安全区/文本溢出/时序/保持时长/枚举/最多元素数（≤60/镜，防止性能失控）；
- `safeArea(ratio, resolution): { title: Rect; pip: Rect; subtitle: Rect; canvas: Rect }` 与 `intersectsSafeZone(element, area)`：见 §6.5；
- `motionTimelineKey(timeline, engineHash): string`（sha256 截断）与 `motionSeed(projectId, shotId, kind, labels, expression)`；
- `planElementAnimations(...)`：依据 `motionLevel`/`style`/句子时段生成/裁剪元素入场/强调时序（basic 与 rich 的差异规则集中在此，便于单测）。

### 6.3 手绘分镜元素级动效（F3）

- **分层资产**：扩展 `backend/engines/stick_illustration.py` 与 `backend/src/illustration.ts`：
  - `RenderSpecItem.layers = true` 时，`stick_illustration.py` 输出：`<out>`（无角色底板，`hide_character` 语义）和 `<out>.elements.json` + `<out>.layers/<element-id>.png`（裁剪后的透明 RGBA 元素图 + `x,y,w,h,kind,labelIndex` 元数据）；保留原 `hide_character`/`.rig.json` 行为不变（既有测试不回归）。
  - `Ctx` 增加轻量分层能力：`with ctx.element(id, kind=None, bbox=None)`/`ctx.end_element()` 将绘制重定向到透明层；`ctx.ann()` 自动把每条标注输出为独立 `label-<i>` 元素；20 个场景函数按“环境/关键道具/路径或图表线/标注”分组（每场景至少 2 个非角色元素层，例如 `steps`：`stairs`、`flag`、labels；`chart`：`axes`、`curve`、`bars`/`metric`；`pit`：`ground`、`pit`；`target`：`target`、`arrow`；`clock`：`clock-face`、`hands`；`loop`：`loop-arrows` 等；全部 20 场景清单写入 `SCENES` 元数据/自检 `--check` 校验 `layers` 完整性）。
  - 角色继续由 `stick_animate.py`（现有 36 帧循环）提供，经 `motion.ts` 缓存；时间轴中 `character` 元素引用其帧目录，支持延迟入场/轻微弹跳/高亮（由 motion engine 合成透明角色帧）。
- **动效编排（rich）**：按 `sentenceSegments` 的关键句起始时间分配元素组：
  - 入场：`fade`、`slide-up/left/right`、`scale-in`、`wipe`（角色/标注/卡片错峰 0.15–0.4s）；
  - 强调：`highlight`（高亮底色/荧光笔）、`underline`、`pulse`、`count-up`（数字，PPT/图表指标）、`progress`（进度条/柱状/折线增长）；
  - 绘制：`arrow-draw`、`path-draw`（箭头/连线/流程节点/图表曲线按路径揭示，手绘层用左→右/沿 bbox 擦除实现）；
  - 转场：镜头窗入场/退场 `fade|slide|zoom|wipe`（由引擎烘焙进 RGBA 帧序列，见 §6.4）；`basic` 下仅保留角色循环、标注淡入与整体 fade/slide，关闭高亮/滚动/绘制等强调绘制效果。
- **自定义上传图（F4）**：`kind='custom'` 无元素图层，`MotionTimeline` 仅包含 `background-image` 元素；`rich`/`basic` 均支持 Ken Burns（推拉/平移）+ 入场/退场过渡（fade/slide/zoom/wipe 中至少 2 种）；`motion='off'` 直接静态图（等价旧流程）。

### 6.4 渲染与合成集成（`storyboard-motion.ts` / `media.ts` / `pipeline.ts`）

- **渲染流程**：`pipeline.ts` 在插图规划/生成后调用 `storyboard-motion.ts` 的 `renderStoryboardMotion()`：
  - 若 effective `motion === 'off'`：跳过新引擎与角色动作条，沿用静态插图/自定义图（旧 `renderVideo` 静态路径），`timings.storyboardMotionMs` 不增加（或 0）。
  - 若 `basic|rich`：对每个分镜生成时间轴（手绘/PPT/custom），调用 `motion-engine.py --timeline <json> --layers-dir <...> --out-dir <...> --width --height --fps 25 --font-file <...>`，输出 `frame-%05d.png`（**RGBA**，带 alpha）到 `data/cache/storyboard-frames/<timelineKey>/`（含 `meta.json` 帧数/尺寸/时长/key；`.tmp-*` 原子 rename；key 包含 timeline 规范化 JSON、引擎文件哈希、字体/width/height/fps、动画参数版本；同参数跨项目复用；失败清理临时目录）。
  - 时间轴持久化与缓存联动：`ProjectIllustration.timeline` 保存 JSON；改文案/样式/尺寸/开关后重新规划产生新 key；同项目同素材同 seed 连续渲染命中缓存（AC8）。
  - 单镜失败（引擎超时/异常/校验失败/帧缺失）→ `warn` 日志，回退该镜静态手绘图/自定义图并使用现有 fade 流程；整片仍 `done`。
- **`media.ts` 扩展**：
  - `RenderIllustration` 增加 `animated?: { dir: string; frames: number; fps: number; bakedTransition?: boolean }`（保留 `file` 作为首帧/静态回退/海报；手绘/PPT/custom 均可带 `animated`）。
  - `illustrationInputs()`/`illustrationArgs()` 对 `animated` 使用 `-framerate <fps> -start_number 1 -i <dir>/frame-%05d.png` 作为图像序列输入；`illustrationChain()` 在 `bakedTransition=true` 时直接 overlay（不叠加 FFmpeg fade，转场由帧 alpha/位移烘焙，保证成片与 P1 预览同源），`bakedTransition=false`/静态沿用现有 fade；`renderVideo`、`renderVideoSegmented`、`renderDriverVideo` 三条路径都支持。图像序列为 RGBA，overlay 用 `format=auto` 保留 alpha；输入帧无限时长由 `enable='between(t,start,end)'` 控制（并在 overlay 后仍按现有窗口截断）。
  - 现有分段渲染（插图 >12 段）与 Windows/Linux `filterScript()` 兼容规则保持；新增滤镜必须用 FFmpeg 5.1 支持语法（不使用 7+ 专属参数；合成后按 `tests/reports/test/2026-12-18-ffmpeg51-filter-complex.md` 逐项核对）。
  - 安全区：`media.ts` 的 `renderVideo`/`renderDriverVideo` 不改变标题/字幕/PiP 位置；动效引擎按 §6.5 布局避免遮挡；PiP 继续使用动态角色视频/帧。
- **性能预算（设计目标，待 T-48/T-50 实测）**：单镜 ≤3s 窗口（75 帧）在 8 核 CPU 上 motion 阶段首次 ≤15s；30s 成片（≤5 镜）分镜动效阶段（不含口型）≤90s，60s ≤180s；缓存命中单镜 <0.5s；若超预算，优先减少元素数/关闭复杂强调、降帧采样、保留静态回退，保证总 E2E 在 AC15 预算内（30s ≤12min、60s ≤25min）。
- **`pipeline.ts` 阶段与耗时**：新增 `setStage(job,'分镜动画',60.5)`/日志（如 `分镜动效已生成（N 镜，缓存命中 M 镜）`）；`timings.storyboardMotionMs` 记录实际耗时；`renderedWith` 追加 `分镜动效`/`PPT 分镜`；`illustrationMedia` 条目增加 `kind/template/timeline/preview*` 字段。

### 6.5 安全区、布局与文本溢出

- 与现有版式一致的**安全区**（所有坐标按项目 `ratio` 与 `render.resolution` 计算，复用 `media.ts` 的 `ratioSize`/`titleLayout` 口径）：
  - **标题区**：`x ∈ [titleLayout.left, titleLayout.right]`，`y ∈ [titleLayout.top, titleLayout.top + 3.2 × titleLayout.fontSize]`（顶部左侧）；动效元素（标题/卡片/标注）不得进入或覆盖此区（PPT 自有标题如位于顶部，需放在标题安全区下方或避免与 ASS 标题重叠；建议 PPT/手绘内容安全区从 `y ≥ title.top + 3.4 × title.fontSize` 或右侧无标题区域开始；标题安全区本身仅允许 ASS 标题使用）。
  - **右上 PiP 区**：保守取 `pipW = round(width × 0.20)`、`pipH = round(width × 0.20 × 4/3)`（覆盖内置 2D 与 driver 两条路径的最宽/最高 PiP），`pipX = width - pipW - round(width × 0.028)`，`pipY = round(height × 0.05)`；并外扩 `gap = max(8, round(width × 0.012))` 的禁入间距。任何元素不得进入 `[pipX-gap, pipY-gap, width, pipY+pipH+gap]`。
  - **底部字幕带**：`y ≥ height - subtitleMargin`（`ratioSize` 已给：9:16 1080p 360px / 720p 240px；16:9 96/64px；1:1 160/107px）为字幕保留，不放元素；字幕本身不由动效引擎绘制。
  - **画布边距**：左右 `≥4% width`，顶部/底部在安全区外至少 `2% height`，文本不得越界/溢出画布。
- **文本溢出保护**：PPT/手绘文本统一用 `wrapTitleLines` 同类算法（按字符宽度 CJK=1em、ASCII≈0.6em，保留标点不落行首；超出行数/宽度截断并加省略号），在 `motion-spec.ts` 产出 `textLines` 后再交引擎绘制；`validateTimeline` 校验每个文本元素行数×行高 ≤ 元素高度、宽度 ≤ 元素宽度；卡片内边距/最小字号约束；测试覆盖长标题/多标点/英文长词/数值滚动。
- **时序规则（AC6）**：`at`/`hold` 由 `sentenceSegments` 与台词顺序生成：同组元素入场间隔 **0.15–0.4s**；关键元素（卡片标题/首个关键标注/核心数字）出现时间与对应句开始偏差 **≤1.0s**；元素出现后保持 **≥1.2s**（若镜头剩余窗口不足，合并/减少次要元素，确保关键元素满足；最后一个元素至少留到窗口结束前 0.2s）；`validateTimeline` 对违规返回问题，`planElementAnimations` 自动修复（紧凑排版/降级为 basic 或减少元素）。
- **可复现**：`seed` 由 `sha256(project.id|shot.id|kind|labels|expression|style)` 确定性生成，不使用时间/随机；所有动画缓动/抖动（线稿 boil）由 seed+元素 id 确定性推导；同参数两次渲染时间轴 JSON 与关键帧一致（AC8）；缓存 key 含 timeline 与引擎哈希。

### 6.6 内置 PPT 风结构化分镜生成（F8，T-51）

- 新建 `backend/src/ppt-storyboard.ts`：
  - 模板常量 `PPT_TEMPLATES = [{id:'ppt-steps',name:'流程步骤'}, {id:'ppt-compare-cards',name:'要点卡片/对比'}]`；
  - 候选评分 `scorePptTemplate(shot): { template; score; signals }`：
    - `ppt-steps` 命中：`purpose ∈ {方法,说明}` 或文本含步骤/流程/顺序词（第一步/第二步/步骤/流程/先…再…/1./2./列举/阶段/清单/路线）；提取 2–5 个步骤（按序号、分句、先/再/然后/最后、逗号句号分段，短化到每步 ≤ 标题 12 字/说明 28 字）；
    - `ppt-compare-cards` 命中：`purpose ∈ {案例,痛点,补充,金句}` 或对比词（但/而/对比/取舍/区别/前者/后者/不是…而是/一边…一边/优劣势/方案 A/B/原因/结果）；提取 2 张卡片（左右或上下）：每张卡片 1 标题 + 2–4 条要点（从句子成对/对比结构或同句拆分；不足 2 条时用短句补充并截断，保证不溢出）；
    - 评分并列时按 `ppt-steps > ppt-compare-cards` 与镜头顺序稳定排序；与手绘规划并行，`withPptStoryboards(project, plans, timings, options)` 在 effective `pptStoryboard=true` 时选出 ≥1 个高分镜头替换为 PPT 分镜（30/60s 项目中有步骤/对比文本时保证至少 1 镜；若全片都不合适，不强行生成坏版式，记录原因，但典型生成脚本的 `方法`/`说明`/`案例` 镜头必命中）；
  - 布局函数 `buildPptStepsTimeline(...)` / `buildPptCompareCardsTimeline(...)`：生成分层元素（标题/眉题、编号卡片、步骤文本、箭头/连线、标签/指标、页脚），元素坐标按安全区计算（顶部避开 ASS 标题/PiP、底部避开字幕带），默认配色随 `subtitleStyle`/accent（`impact` 用暖橙/墨黑，`paper` 用纸白/棕，`cinema` 冷蓝，`neon` 紫蓝），默认 `business` 风格；
  - 输出 `PlanItem` 扩展（`kind:'ppt-steps'|'ppt-compare-cards'`, `template`, `timeline?` 由 `storyboard-motion.ts` 构造）与 `ProjectIllustration` 扩展（`kind`, `template`, `timeline`, `url`（静态首帧/最终帧预览）, `reason` 说明命中信号）。
- **触发、开关与回退**：创建项目/生成分镜时（`attachIllustrations`/`POST /api/projects/:id/illustrations`）与渲染时按 effective `pptStoryboard` 决定；`motion='off'`（优先级最高）或 `pptStoryboard=false` → 跳过 PPT，回退既有手绘/自定义静态流程 `planPerShot`/`planByRules`；`custom:true` 用户上传图永远优先且不生成 PPT；保存的手工场景/标签/表情覆盖仍通过 `applySavedIllustrations` 保留。
- 缓存：PPT 版式生成是纯确定性函数（无网络、无 LLM 依赖）；时间轴/帧缓存按 §6.4。

### 6.7 单镜动效预览（F6，P1 可延后）

- 预留数据字段（写入 `ProjectIllustration`，可不填）：
  ```ts
  previewUrl?: string;           // /media/projects/<id>/preview-<shotId>.mp4
  previewStatus?: 'none' | 'pending' | 'ready' | 'error';
  previewDurationMs?: number;
  previewVersion?: string;       // 与 timeline/cache key 关联
  ```
- 预留 API：`POST /api/projects/:id/shots/:shotId/motion-preview`（admin/editor，CSRF）→ 若实现，调用 `storyboard-motion.ts` 的 `renderShotPreview()`，复用同一 `MotionTimeline` 与 `motion-engine.py`，以 ffmpeg 合成带音轨（该镜头音频段）的单镜 mp4 写入 `data/media/projects/<id>/preview-<shotId>.mp4`，缓存命中直接返回；不重渲染整片。
- 本轮默认**不交付预览 UI**（P1 可延后）；T-49 仅在项目详情预留/展示占位或跳过，验收报告列为已知差距，不阻塞本轮 Go。

---

## 7. 流水线、日志与耗时分解

- `backend/src/observability.ts` `TimingBreakdown` 新增可选字段：
  - `lipSyncMs?: number`（上传照片口型/外部驱动口型生成，对应「口型同步」）；
  - `storyboardMotionMs?: number`（元素级/PPT/自定义分镜动效渲染，对应「分镜动画」）；
  - 保留 `avatarMs`（2D 内置形象）、`motionMs`（既有角色动作条）、`illustrationMs`、`ttsMs`、`renderMs`、`subtitleMs`、`publishMs`。
- `formatTimingBreakdown()` 在现有 `配音/插图/人物动画/合成/总耗时` 顺序与文案基础上，**当对应耗时 ≥100ms 时**追加 `口型同步 X.Xs`、`分镜动画 X.Xs`（例如放在 `人物动画` 之后、`合成` 之前；既有 E2E 正则 `/配音 .*插图 .*人物动画 .*合成 .*总耗时/` 仍匹配，`observability.test` 现有用例通过；新增测试断言新字段出现与顺序）。JSON 日志 `logJson('job', {timings})` 自动带新字段。
- `pipeline.ts` 阶段与日志：
  - 上传照片口型：`setStage(job,'口型同步',58)`；开始/缓存命中/完成/失败 warn 日志（含 provider、缓存 key 前 8 位、失败 code/原因）；阶段耗时累加 `timings.lipSyncMs`；`renderedWith` 含 `Wav2Lip 照片口型`（低分辨率/回退等按实际）。
  - 内置 2D：`setStage(job,'数字人动画',58)`（或 `2D 形象动画`，保持现有任务中心可读）；日志 `2D 口型动画已生成（N 帧…）`；`timings.avatarMs`；`renderedWith` 含 `2D 口型动画`。
  - 分镜动效：`setStage(job,'分镜动画',60.5)`；日志列出镜数/风格/缓存命中数/失败回退；`timings.storyboardMotionMs`；`renderedWith` 含 `动态分镜`/`PPT 风分镜`/`自定义图动效`（按实际）。
  - 关闭开关：不进入口型/分镜动效阶段（或跳过且不 spawn/不增加耗时），日志说明已关闭/自动跳过；耗时分解不出现对应非零阶段。
- 错误处理：口型/动效任何异常都在各自 `try/catch` 内转 warn 并回退静态/原流程；只有核心步骤（脚本为空、TTS 全失败、FFmpeg 不可用、落盘失败）才使 job failed（与现有 TTS 降级/驱动失败回退语义一致）。

---

## 8. 权限、安全、隐私与兼容性

- **权限**：沿用 `users` 模式 RBAC：GET 对已登录角色开放；`PATCH /api/projects/:id`（含 `renderOverrides`）与插图/预览端点要求 editor/admin；`PUT /api/settings` 仅 admin；所有会话写请求校验 CSRF + 同源 Origin（`server.ts` 现有逻辑）；`off/basic/hybrid/users` 模式与既有测试兼容。
- **路径安全/隐私**：
  - `data/models/`、`data/cache/`、`data/media/` 路径通过 `DATA_DIR` 解析；任何来自 API 的 shotId/projectId 经现有 `safeJoin`/白名单校验，禁止 `..`/绝对路径/符号链接穿越；模型权重只从固定模型目录读取，不信任 API 传入路径；`install-wav2lip-models.mjs` 只写固定目录并校验 sha256；
  - 日志只输出文件名/哈希前 8 位、耗时、错误码，不输出用户照片/音频内容或密钥；所有推理本机执行，不上传第三方；下载脚本仅运维显式运行，不在服务请求/启动时联网；
  - 上传校验沿用 PNG/JPG/WebP 文件头嗅探与 10MB 限制；PPT/手绘文本做长度截断与 HTML 转义（前端 `esc`），不执行用户文本为脚本。
- **兼容性**：
  - 旧项目 `media.illustrations` 无 `kind/timeline` 字段按 `hand-drawn`/静态处理；旧 `settings` 无新字段按 §3.1 映射；旧 `digitalHuman` 外部 driver 路径不变；
  - 新迁移只追加 `0005_render_overrides.sql`，不修改已应用迁移；旧项目默认 `render_overrides_json='{}'` 继承全局；
  - Windows 本地开发/测试（FFmpeg 9）与 Linux 容器（FFmpeg 5.1）均保持 `filterScript()` 兼容；便携 SEA 打包不引入新 Node 运行时依赖；模型权重不嵌入便携 exe/镜像；
  - 关闭开关等价旧静态流程：`lipSync='off'` 不加载模型/不 spawn；`motion='off'` 不渲染新动效/角色动作条，输出静态插图与静态自定义图；关闭 `pptStoryboard` 回退手绘；所有路径 job 仍 `done` 可播。

---

## 9. 测试与验收策略

- **测试分层沿用现有**：`scripts/check.mjs`（静态解析所有 `.ts/.js/.mjs`）→ `tests/unit`（纯函数/缓存/时间轴/设置/PPT 生成/引擎自检）→ `tests/integration`（真实服务、临时 SQLite/数据目录、HTTP/任务/健康/优先级/回退/缓存）→ `tests/e2e`（`E2E=1` 真实渲染 30s/样例）→ `tests/browser/ui-smoke.mjs`（真实 headless 浏览器，原有 17 项 + 新增设置/状态/优先级断言）。
- **实验/权重边界**：模型权重不入 git；CI 单测/集成用 `DEVFLOW_LIP_SYNC_FAKE` 测试替身与临时小文件验证状态机、缓存、预检、回退、超时（不下载权重）；真实模型推理验证在具备权重的服务器上按实验报告命令/运维脚本执行，结果记入测试/验收报告，不在 CI 伪造。
- **证据要求**：每任务先写失败测试→跑失败→实现→跑通过→提交；最终 T-50 记录 `check/unit/integration/E2E/浏览器冒烟` 原始输出、30s/60s 真实渲染 job 日志与耗时分解、抽帧/截图、`df`/权重 sha256/依赖体积、上线 `deploy.sh` 部署 job 与健康检查、非实现者复审结论与产品 AC 逐条核对。

---

## 10. 风险、边界与未决项

| 风险/问题 | 影响 | 设计与缓解 | 未决/后续 |
| --- | --- | --- | --- |
| Wav2Lip 非商用许可 + 上游无根 LICENSE | 不能对外商用分发 | 仅内测/演示；权重不入 git/镜像/便携包；license 清单登记；商用前取 Sync Labs 授权/API 或 GPU+MuseTalk/LatentSync | 商用路径由产品/负责人决策（PRD §2.4 已拍板） |
| 首次 Numba JIT ~70s + CPU 波动 | 30s/60s 时长波动 | Dockerfile 构建期预热 `NUMBA_CACHE_DIR`；硬超时 20min；结果缓存；单队列；降分辨率/禁用增强模型；必要时自实现 mel（ADR-0007 未决优化） | mel 自实现与依赖瘦身在 T-45/T-50 评估 |
| 镜像增大（约 773MB 依赖；权重 630MB 在卷） | 部署/磁盘 | 依赖离线预置在镜像层（PRD F5）；权重放 `data/models` 挂载卷不入镜像；记录体积；清理无用依赖（不装 imutils/tqdm 若不需要） | 部署前确认磁盘/镜像构建时间；T-50 记录 |
| 96×96 口型上采样主观画质、半脸/侧脸误检 | 观感不达标 | 预检拒绝旋转/低分/无脸并回退；产品提示正脸清晰照；T-46/T-50 人工抽检 AC1；必要时对比 `wav2lip_gan.onnx` | 画质验收需产品人工确认 |
| 自研动效引擎维护成本/PIL 帧渲染慢 | 开发量/超时 | 元素层缓存、时间轴/帧缓存、≤60 元素/镜、输出帧仅在插图窗生成；失败回退静态；ADR-0008 已评估 Manim/浏览器/Remotion 不合适原因 | 性能在 T-48/T-50 实测 |
| 手绘 20 场景分层改动面大 | 回归风险 | 扩展 `Ctx.element` 保留旧 `--check`/确定性/无角色测试；逐步为 20 场景输出元素清单，单测/自检强制每场景 ≥2 非角色元素 | T-48 实施按场景清单验收 |
| 项目级覆盖/旧设置迁移出错 | 优先级/回归 | `enhancements.ts` 纯函数 + 3 种优先级单测；迁移只增列默认 `{}`；旧字段同步映射 | 无阻塞 |
| 预览 P1 未交付 | 产品已知差距 | 按 PRD P1 可延后；预留字段/接口与同源时间轴；T-49 不做播放器，验收报告列明 | 若时间允许再排期，不阻塞本轮 Go |
| 预览/成片不一致 | AC13 若做预览 | 预览必须复用同一 timeline JSON + motion-engine + cache，不用另一套实现 | 未实现则记录差距 |

**PRD 范围/AC 一致性检查**：未发现需要协调者裁决的范围或 AC 冲突；设计按 PRD F1–F8/AC1–AC15 与实验报告数据对齐；`E2E` 30s 总耗时目标 ≤12min 与口型阶段外推 4.8–8.4min 兼容，但分镜动效+其他阶段需在 T-50 实测确认（若逼近 12min，按 §6.4 降级/优化）。
