# 2026-12-18 · 非阻塞迭代测试记录（T-23 / T-24 / T-25 / T-28 / T-29）

- 环境：Windows，Node v24.19，本地 `.tools`（ffmpeg + Python venv/Pillow + CJK 字体），Edge headless CDP
- 运行方式：`danger-full-access`（DSH 沙箱阻止 Node 子进程 spawn）；测试数据均在系统临时目录，结束后清理

## 1. 静态检查

```text
$ node scripts/check.mjs
✓ 67 modules parse
```

## 2. 单元 + 集成

```text
$ node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
ℹ tests 124
ℹ pass 124
ℹ fail 0
ℹ duration_ms 43683.7844
```

分层：单元 89 例（4.6s）+ 集成 35 例（含真实服务、真实 SQLite、真实单文件可执行启动）。

新增/相关测试：

| 文件 | 例数 | 内容 |
| --- | --- | --- |
| `tests/unit/recipe.test.mjs` | 3 | 配方归一化/非法值回退、四级优先级、预设与选项 |
| `tests/unit/script-recipe.test.mjs` | 5 | 语气驱动开场句；短句更短且去赘词；叙事第一人称；金句密度 short 0/1/≥2、长视频 low<medium<high |
| `tests/unit/script-en.test.mjs` | 5 | 英文短/长脚本全英文且达目标时长；句式与金句密度；英文改写/角度不混入中文 |
| `tests/unit/media-en-subtitle.test.mjs` | 3 | 英文 ASS/SRT 按词断行不丢词；中英换行策略不同 |
| `tests/unit/tts-voice.test.mjs` | 4 | 英文项目自动切英文音色、回退 `en-US-AriaNeural`、中文项目不改音色 |
| `tests/unit/concurrency.test.mjs` | 4 | 有界并发、结果索引、失败收敛、`segmentConcurrency` 默认/环境变量 |
| `tests/unit/project-panes.test.mjs` | 1 | 拆分后的 8 个面板模块独立渲染 |
| `tests/unit/portable.test.mjs` | 4 | bundle 解压与路径穿越拒绝、ZIP 解压 ffmpeg/ffprobe、首启下载回退源、已有 ffmpeg 跳过 |
| `tests/integration/portable-build.test.mjs` | 2 | `--prepare-only` 产出 89 文件 bundle + SEA blob；真实单文件 exe 在 PATH 无 Node 下启动成功（`/api/bootstrap` 200、种子/迁移/页面正常、数据落 `DEVFLOW_HOME`） |
| `tests/integration/api.test.mjs` | 11 | 新增配方设置/账号/项目、显式配方 `ai/script`、英文项目默认英文音色与英文脚本 |

## 3. 端到端（真实渲染）

```text
$ $env:E2E=1; node --test tests/e2e/render.test.mjs
✔ a project renders to a playable mp4 (108743.6386ms)
ℹ tests 1 / pass 1 / fail 0
```

## 4. 浏览器冒烟（真实 UI，headless Edge CDP）

```text
$ node smoke_run.mjs
PASS  工作台加载 — /
PASS  作品库列出项目 — 4 个入口
PASS  新建口播向导可打开
PASS  分镜逐镜可编辑 — 6 文本框 / 6 配图 / 6 选择框
PASS  分镜标签齐全 — 分镜脚本 手绘图 图文版 质检报告 发布包 任务记录
PASS  改文案→保存→落库 — 浏览器冒烟 83571
PASS  换场景重绘配图 — door → clock
PASS  手绘图标签页有内容 — 6 张
PASS  质检标签页可渲染
PASS  设置页可打开 — 5 个开关
PASS  渲染任务入队 — job_4610d00fa5
PASS  渲染完成 — done @ 100%
PASS  成片在浏览器里播放 — 1080x1920 56.1s readyState=4
PASS  图文版生成 — 8 页
PASS  发布包标签页可渲染
PASS  任务中心显示任务 — 12 行
PASS  无前端异常
17/17 passed
```

## 5. 便携单文件可执行实测

```text
$ node scripts/build-portable.mjs --out <tmp>
{"ok":true,"prepared":false,"artifact":"...devflow-ai-win32-x64.exe","bytes":94144000,"files":89,"sourceBytes":881720,"blobBytes":1192219}
```

在 `PATH` 只保留 `C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0`（无 Node）、`DEVFLOW_HOME=<tmp>` 下运行该 exe：

```json
{
  "ok": true,
  "db": { "ok": true, "migrations": 3 },
  "fonts": { "ok": true, "family": "Microsoft YaHei" },
  "illustration": true,
  "avatars": 7,
  "voices": 7,
  "projects": 3,
  "pageIsHtml": true,
  "dataExists": true,
  "appDirs": ["app-17ad883129"]
}
```

说明：首启自动解压 89 个应用文件、建库迁移、写种子、生成素材；前端页面由嵌入资源提供；退出后临时目录已清理。

## 6. 线上部署

- `deploy_repo` job `20261218-123915-8b55bf`（`ref=main` @ `f0debde`，`deploy.sh`，端口 8121）部署成功。
- 校验：`https://devflow.codit.top/api/health` 返回 200 `ok:true`，`db.migrations=3`（新迁移 `0003_content_recipe` 已应用）；`https://devflow.codit.top/` 未认证返回 401 Basic。

## 7. 结论

- 5 项非阻塞迭代（T-23、T-24、T-25、T-28、T-29）全部实现并有自动化测试覆盖；check / unit / integration / E2E / 浏览器冒烟全绿。
- 构建期新增 devDependency `postject`（仅 `npm run build:portable` 需要，运行时与 Docker 镜像仍零 npm 依赖），取舍见 `docs/adr/0004-portable-build.md`。
- 未做需要负责人授权或付费的事项：T-26（GPU 3D 数字人）、T-27（平台自动发布/资质）、付费 TTS/LLM/云资源、异地备份存储。
