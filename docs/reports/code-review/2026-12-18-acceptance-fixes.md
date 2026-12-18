# 2026-12-18 · 上架验收 P2/P3 修复代码评审

- 结论：**通过**。所有 P2/P3 项已按验收报告修复并留真实重拍/重渲/构建证据；无新增运行时依赖；Docker 与便携产物均包含许可文件；本地 154 例测试 + E2E 通过；线上部署 job `20261218-145849-7fbf3f` 验证通过。

## 变更要点

1. **手工批注持久化（P2-3 根因修复）**
   - `illustration.ts` 新增并导出 `applySavedIllustrations(plans, saved)`：渲染重规划时合并项目已保存的 scene/labels/expression，校验合法 scene/expression、labels trim 后最多 2 条 8 字；无效值时回退自动计划。
   - `pipeline.ts` 在 `planIllustrations()` 后应用该函数，使手工标注不再被自动提取覆盖。
   - `server.ts` 的 `POST /api/projects/:id/illustrations` 支持并校验 `expression`（`EXPRESSIONS` + 回退现有/自动表情），便于逐镜手工指定。
   - 新增单测 2 例 + 集成真实渲染 1 例（使用 8899 端口避免与 hardening 测试 8894 冲突）。
2. **许可与第三方声明随包（P2-4）**
   - 新增 `THIRD_PARTY_NOTICES.md` 与 `licenses/` 全文（从官方/本地 dist-info 获取，来源记录在 `licenses/README.md` 与声明文档）。
   - `Dockerfile` 复制 `/app/LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/`，构建期复制 Debian 版权文件到 `/app/licenses/debian/` 并 `test -s` 断言；`deploy.sh` 启动后再次校验（实测量 20 files）。
   - `build-portable.mjs` 将许可文件打入 SEA bundle 并在输出目录复制同级文件；便携测试真实构建 exe 并断言三处许可文件存在。
   - `04-third-party-licenses.md` §2 修正为全 `[x]` 并如实写明 Docker/便携分发差异、GPL/LGPL 独立进程与源码链接。
3. **截图与演示重做（P2-1/P2-2/P2-3）**
   - 07 用户管理截图改用 `#user-list [data-user-row]` + 「角色权限」等待条件并提前拍摄（避免多次导航残留 SSE 占用连接）；截图显示管理员账号/角色徽章/权限说明。
   - 04 项目详情截图将 video 暂停并 seek 到 4.5s 稳定插画帧，显示干净插画 + 画中画 + 字幕。
   - 演示视频重渲为 14.256s（1,043,898 字节）：逐镜手工批注 留不住人/开头三秒/手绘图/用起来，抽帧确认 1.0/3.0/4.5/8.5s 干净无叠影/截断；`03` 与 README 同步更新。
4. **P3 文档**
   - 提交产品经理修正的 `docs/11-stream-listing.md`；修正 `docs/12` 标题/Basic 描述/文件数；修正 `docs/08` 旧 Basic 段落；调整 `docs/09` §9/§10 顺序并新增 §11。

## 风险与边界

- 渲染过渡仍保留原 0.34s 淡入淡出设计（需求 FR-6），稳定帧干净；演示选用的抽检时间点均落在稳定窗口。未改动既有渲染转场行为，避免影响既有成片风格与 E2E。
- 便携 exe 仍不内嵌 FFmpeg/espeak/fonts（由用户系统/首启下载），声明中已如实说明其分发性质并同样附带许可文本。
- Docker 镜像新增许可证拷贝层，体积增量极小（约 500KB 级文本）；构建与启动校验通过。
- 线上部署后磁盘剩余 5.14GB / 3.3%（阈值 5GB / 3%），监控告警会按阈值提醒；本次不处理宿主机磁盘清理。
