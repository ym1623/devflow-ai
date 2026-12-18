# 本地引擎说明

## 定位

`backend/engines/stick_illustration.py` 是 VoiceStage 的本地插画渲染器：用 Pillow 程序化绘制火柴人与低科技道具，输出 PNG。动作条引擎在 `backend/engines/stick_animate.py`。

- **纯本地**：不调用任何云端图像模型，不发网络请求，不依赖 API key。
- **确定性**：同一场景、尺寸、seed 与标注，输出可复现。
- **角色固定**：角色几何、颜色、线宽集中在同一套常量里，所有场景共用同一个绘制函数，因此跨场景的轮廓、比例、帽子、螺旋桨、线条风格天然一致。
- 先以 2 倍超采样绘制，再按目标尺寸 LANCZOS 缩放，避免细线锯齿。

角色参数的规范来源是 `character-sheet.md`；引擎实现必须与其一致，两边不同步时以设定卡为准。

## 运行

以下命令都在**仓库根目录**执行：

```powershell
.\.tools\pyenv\Scripts\python.exe backend\engines\stick_illustration.py --spec spec.json
# Linux / macOS / Docker: python3 backend/engines/stick_illustration.py --spec spec.json
# 本地 Windows venv 之外的系统 Python 也可以，只要装了 Pillow
```

使用仓库自带的 `.tools/pyenv` Python（Linux/macOS 为 `.tools/pyenv/bin/python`），不要改全局环境；容器内使用 `/usr/bin/python3`。路径含空格时整体加引号。

单张快捷方式：

```powershell
.\.tools\pyenv\Scripts\python.exe backend\engines\stick_illustration.py --scene pit --out a.png --width 1080 --height 1920 --seed 3 --labels "大坑,绕开"
```

引擎自检（不写仓库文件，在系统临时目录做小图验证）：

```powershell
.\.tools\pyenv\Scripts\python.exe backend\engines\stick_illustration.py --check
```

返回一行 JSON，包含 `ok`、`sceneMeta`（20 个场景的名称与默认标注）、`expressions`、`poses`、`motionFrames`、`font` 与 `checks`（`scenes_complete` / `scene_meta` / `expressions` / `poses` / `font` / `deterministic` / `hide_character` / `rig`）。任何一项结构检查失败时 `ok:false` 且退出码为 1。

20 个场景的缩略接触表（用于一次性目检角色与场景）：

```powershell
.\.tools\pyenv\Scripts\python.exe backend\engines\stick_illustration.py --sheet qa-sheet.png
```

成功时在标准输出打印一行 JSON，例如：

```json
{"ok": true, "items": [{"scene": "pit", "out": "a.png"}]}
```

以这行 JSON 里的 `scene` 为准核对实际渲染了哪个场景——未知 id 会被静默回退到 `bulb`，不会报错。

## spec 格式

```json
{
  "items": [
    {
      "scene": "pit",
      "out": "a.png",
      "width": 1080,
      "height": 1920,
      "labels": ["坑", "绕开"],
      "seed": 3
    }
  ]
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `items` | 是 | 任务数组，可一次提交多张；按顺序渲染 |
| `scene` | 是 | 20 个场景 id 之一，见下表 |
| `out` | 是 | 输出 PNG 路径；相对路径按当前工作目录解析，目录不存在会自动创建 |
| `width` / `height` | 否 | 默认 1080 × 1920；决定画幅比例与角色大小档位 |
| `labels` | 否 | 0–3 条中文短标注，每条 2–8 字；也可写成 `"坑,绕开"` 字符串 |
| `seed` | 否 | 默认 0；控制线条抖动相位，同场景同尺寸同 seed 输出一致 |

标注补充规则（影响文案控制）：引擎每张最多 3 条标注，**你给的标注优先**，不足 3 条时由场景默认词（`SCENE_META`）补齐。所以要精确控制画面文字，就写满 3 条；写超过 3 条只取前 3 条。每条按 2–8 字排版约定（`--check` 会校验默认标注满足 2–8 字），过长会挤占留白、可能压到线条。TS 侧的 `SCENE_DEFAULTS` 与本文件场景表、`SCENE_META` 三处保持一致。

## 场景 id

| id | 物件 | 主要动作 |
| --- | --- | --- |
| `steps` | 台阶 | 爬升 |
| `pit` | 坑 | 跨过 / 卡住 |
| `toolbox` | 工具箱 | 取用 / 修 |
| `chart` | 增长曲线 | 爬升 |
| `clock` | 时钟 | 推针 / 等 |
| `bulb` | 灯泡 | 接通 / 点亮 |
| `scale` | 天平 | 称重 |
| `target` | 靶心 | 瞄准 |
| `bridge` | 桥 | 搭桥 |
| `loop` | 飞轮 | 回流 |
| `magnifier` | 放大镜 | 观察 |
| `filter` | 漏斗 | 筛选 |
| `door` | 门 | 开门 |
| `stack` | 纸箱堆 | 搬运 / 变重 |
| `split` | 岔路 | 选择 |
| `conveyor` | 传送带 | 分拣 / 接力 |
| `mail` | 邮筒 | 投递 |
| `magnet` | 磁铁 | 吸引 |
| `ladder` | 梯子 | 爬升 |
| `gear` | 齿轮 | 带动 |

每个场景适合表达的含义、火柴人姿势与默认标注候选，见 `metaphor-library.md` 的对照表。不要自造 id。

## 尺寸与版式

| 用途 | 尺寸 | 比例 | 角色高度 | 地线位置 |
| --- | --- | --- | --- | --- |
| 口播竖屏主画面 | 1080 × 1920 | 9:16 | 约 0.27 H（≈518 px） | 约 0.665 H |
| 横屏正文 / 封面 | 1920 × 1080 | 16:9 | 约 0.44 H（≈475 px） | 约 0.78 H |
| 方形图文卡片 | 1080 × 1080 | 1:1 | 约 0.37 H（≈400 px） | 约 0.75 H |

竖屏角色偏小是为底部字幕与口播安全区留空间；这是引擎的固定档位，不要为了让人物更大而改用非标准尺寸——那会改变字号、线宽与构图关系，破坏跨图一致性。

任意 `width` / `height` 都能渲，但只建议上表三种比例。角色大小按 `W/H` 落入档位：宽高比大于 1.2 用横屏档，0.85–1.2 用方形档，小于 0.85 用竖屏档。

## 人物动画（让火柴人动起来）

静态图之外，引擎还能把角色单独做成可循环的动作条，叠在静止的画面（道具 + 批注）上，视频里就是「手绘在讲解、火柴人在动」。

1. 每次渲染都会在旁边写一份 `<png>.rig.json`：`cx` / `foot` / `height` / `pose` / `facing` / `bbox` / `motion` / `scene` / `expression`。
2. `python backend/engines/stick_animate.py --rig a.png.rig.json --out-dir motion-a --frames 36` 输出 36 张透明 PNG（`frame-00001.png`…`frame-00036.png`）和 `tile.json`（`x/y/w/h` 叠放位置）。`--frames` 默认 36。
3. 动作由姿势派生：`walk`（走/跑/搬）、`climb`（爬梯/上台阶）、`push`（推）、`point`（指）、`reach`（够）、`idle`（呼吸+微小摆动）。手上有道具的场景（桥的木板、齿轮曲柄、磁铁、放大镜、邮筒信封、天平、纸箱堆、飞轮）强制 `idle`，避免道具和手脱节。
4. 动画统一为 **36 张画、3 秒循环**：在 25fps 成片里按 12fps 播放（每张画停 2 帧，画二拍），并叠加 **3 张画循环的线条微沸**（同一姿势换 3 组抖动 seed）——这是从 Cel Studio（CartoonAI）搬来的手绘动画节奏；不要改回 25fps 逐帧重画，那样线会一直抖。
5. 视频合成时用「无角色底图（`hide_character: true`）+ 动作条叠加」，这样不会出现原图和动画重叠的双影。TS 侧 `backend/src/motion.ts` 会把底板与动作条按 scene/seed/尺寸/表情/标注/帧数/引擎哈希缓存到 `data/cache/motion/<key>/`，默认帧数同为 36。

## seed 与可复现

- 抖动线由 `random.Random(seed)` 驱动，桨叶角度、标注轻微倾斜、线条振幅都由它派生。
- 同 `scene` + 同 `width/height` + 同 `seed` + 同 `labels` → 像素级一致。
- 换 seed 只改变抖动与细节位置，不改角色比例、构图与语义；想“换个感觉”时先用 seed，不要动 scene。
- 交付时把每张图的 `scene` 与 `seed` 记进 spec 留档，便于复现与改版。

## 一致性保证

- 角色只由一个绘制函数产出；场景负责画道具和指定姿势，不重画角色。
- 颜色常量固定为线稿 `#1E1E1E`、帽 `#2A56A0`、红 `#D64A34`、橙 `#E68C2E`、蓝 `#3A74B8`、底 `#FFFFFF`。
- 同一批图共用一个尺寸与一组 role 参数；不要逐张调参去“适配构图”。
- 新增场景必须复用同一角色函数，并在同一套颜色、线宽、字号体系内绘制；同时更新本文件与 `metaphor-library.md` 的对照表。

## 工作流

1. 按内容写 shot list，给每张图选 `scene`、定 `labels`（0–3 条）。
2. 写 spec.json，一个 items 里放整批图，`out` 按 `01-...png` 顺序命名。
3. 运行命令，读 stdout 的 JSON，确认 `ok` 与每项 `scene`。
4. 按 `qa-checklist.md` 检查；有问题改 spec 重渲染，不改生成后的图片。
5. 把最终图移入交付目录，保留 spec 与 seed。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 中文变问号或乱码 | spec.json 必须 UTF-8（无 BOM）；控制台显示乱码不影响 PNG |
| `ModuleNotFoundError: PIL` | 用了没装 Pillow 的系统 Python；改用 `.tools\pyenv\Scripts\python.exe`（Linux/macOS 为 `.tools/pyenv/bin/python`） |
| 标注像印刷体、没有手写感 | 字体回退链依序取 `simkai.ttf`、`msyh.ttc`、`simhei.ttf`，缺字体时装回中文字体 |
| 渲染的不是想要的场景 | `scene` 写错会静默回退 `bulb`，核对 stdout JSON 的 `scene` |
| 标注条数比预期多 | 不足 3 条时会补场景默认词；写满 3 条即可锁定 |
| 竖屏人物显得小 | 竖屏档位固定为 0.27 H（≈518 px），属预期；放大应换画幅，不要改尺寸 |
| 路径报错 | 含空格或中文的路径加引号；优先用工作目录内的相对路径 |

## 边界

- 引擎只画已实现的 20 个场景，不做任意构图、任意文字排版或复杂数据图。
- 不读取网络内容，不生成提示词，不调用图像模型；选择场景和写标注仍是人的判断。
- 本 skill 只驱动引擎与质检，不改引擎以外的仓库文件。
