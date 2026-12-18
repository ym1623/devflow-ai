# ADR-0006 · 本地离线 TTS 兜底（SAPI / espeak-ng）

- **状态**：已采纳（2026-12-18）
- **相关**：T-38、`backend/src/tts.ts`、`deploy/docker/Dockerfile`、`docs/12`/上架许可清单

## 背景

配音默认走免费的 Microsoft Edge TTS（在线）。此前 Windows 本地有 SAPI 兜底，但 Docker/Linux 容器只有 Edge TTS，一旦外网或上游服务波动，整个任务失败。需要零订阅费、CPU 可跑、中文可用、许可证允许商用的本地离线兜底，并把降级状态纳入健康检查、任务日志与监控。

## 选型对比

| 方案 | 许可 | 中文 | 资源 | 结论 |
| --- | --- | --- | --- | --- |
| Windows SAPI（已有） | 随 Windows 系统 | 可用 | 无额外 | 保留为 Windows 首选兜底 |
| **eSpeak NG** | GPL-3.0-or-later（Debian 包） | `cmn` 普通话语音 | 约 15–25 MB（引擎 + 语音数据），CPU 极低 | **采纳为 Linux/容器兜底** |
| Piper / VITS / Coqui 等神经网络模型 | 引擎 MIT 但中文模型许可各异（部分 CC-BY-NC 或需核对） | 质量更好 | 50–200 MB+ 模型与运行时，需下载 | 暂不内置：许可与体积风险 |
| 付费云 TTS | 商业 | 好 | 持续费用 | 任务明确不采购 |

说明：eSpeak NG 是独立的 GPL 程序，通过 subprocess 调用、不修改其源码、不链接进应用；按 GPL 要求随镜像保留发行版包许可信息，并在第三方组件清单中登记。合成音质明显弱于 Edge/SAPI，定位是「云端失败时仍能出片」的兜底，不替代主引擎。

## 决策

1. `tts.ts` 增加 provider 抽象与依赖注入：Edge 尝试次数由 `DEVFLOW_TTS_EDGE_ATTEMPTS` 控制（默认 2 次 = 重试 1 次，上限 5）；全部失败后按 `SAPI（Windows）→ espeak-ng（Linux/容器）` 顺序尝试本地兜底；`tts.fallback=false` 时严格失败不降级。
2. 新增 `synthesizeEspeak`：调用 `espeak-ng -v cmn -s <wpm> -w out.wav -f text.txt`，中文 voice 默认 `cmn`（可 `DEVFLOW_ESPEAK_VOICE` 覆盖）；找不到 `cmn`/失败时回退 `zh`；输出 wav 后由现有 ffmpeg 归一化流程处理。支持 `ESPEAK_NG_PATH` 指定二进制。
3. `synthesize()` 返回 `{engine, provider, attempts, retries, degraded, fallbackReason}` 并维护进程内 `ttsRuntimeStatus()`；任务日志逐镜记录 provider/尝试次数/是否降级/原因，并在配音阶段后追加一行 `配音引擎状态：provider=… · 重试 N 次 · 降级=是/否 · 原因…`；JSON 任务完成日志附带 `tts` 字段。
4. `/api/health` 与 `/api/bootstrap` 的 `tts` 增加 `local: {available, provider, sapi, espeak, espeakBinary, voice}`、`runtime: {provider, fallback, degraded, attempts, retries, reason, at}`、`retries`，同时保留原有 `tts.edge` / `tts.sapi` 布尔字段兼容前端。
5. Docker 镜像安装 `espeak-ng` 并在构建期执行 `espeak-ng -v cmn/zh` 合成自检（产物 > 0 字节才允许构建），保证语音数据真正可用。
6. 为可重复的故障演练/测试提供 `DEVFLOW_TTS_SIMULATE_EDGE_FAILURE=1`：只影响 Edge 合成函数，强制走降级链路，默认关闭，文档标注为演练用途。

## 后果

- 镜像体积增加约 15–25 MB（`espeak-ng` + 语音数据），启动/渲染 CPU 开销可忽略。
- 音频质量兜底有限（机械音）；不要求主链路音质。
- `ttsRuntimeStatus` 为进程内状态，重启后清空；监控以最近一次合成状态为准，持续故障需结合任务日志与告警。
- GPL-3.0-or-later 合规：分发镜像内置未修改发行版包，需随附许可证文本与来源说明（上架许可清单登记）。
