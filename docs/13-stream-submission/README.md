# VoiceStage 口播工场 · stream 手动上架提交包

- **日期**：2026-12-18
- **产品**：VoiceStage 口播工场（仓库 `devflow-ai`）
- **适用**：stream 平台手动上架（本轮不做自动发布，不依赖平台开放 API）
- **状态**：可提交（产品侧内容由产品经理 Bot 定稿；技术侧补齐截图/演示、安装部署说明、第三方许可清单；平台后台必填项见 §7 外部依赖）

## 0. 提交包结构

| 文件 | 内容 | 状态 |
| --- | --- | --- |
| `README.md` | 目录、提交清单、外部依赖 | ✅ |
| `01-product-intro.md` | 产品简介、卖点、目标用户、适用场景、已知限制（技术事实已同步） | ✅ 产品定稿 + 技术同步 |
| `02-install-deploy.md` | 安装/部署说明（云端 Docker、本机、便携 exe）、管理员初始化/重置、备份告警 | ✅ 技术侧 |
| `03-screenshots-demo.md` | 上架截图（8 张真实界面）与演示视频/字幕/封面 | ✅ 技术侧 |
| `04-third-party-licenses.md` | 第三方字体/组件/引擎许可清单与合规注意事项 | ✅ 技术侧 |
| `05-pricing-and-license.md` | 定价、费用边界与授权条款（EULA 摘要） | ✅ 产品定稿 |
| `06-privacy-support.md` | 隐私政策事实、数据流、安全措施、支持信息 | ✅ 产品定稿 + 技术事实已同步 |
| `07-external-dependencies.md` | 唯一外部依赖（平台资质/实名/后台信息） | ✅ 如实列出 |
| `screenshots/*.png` | 真实界面截图（1440×980，headless Edge 实拍） | ✅ 8 张 |
| `demo/voicestage-demo.mp4` | 真实渲染演示成片（720×1280 / 25fps / H.264+AAC / 14.256s / 1.04MB；逐镜手工批注 留不住人/开头三秒/手绘图/用起来） | ✅ |
| `demo/voicestage-demo.srt`、`demo/poster.png`、`demo/demo-info.json` | 演示字幕、封面与生成元数据 | ✅ |

参考：
- 产品原始定稿：`docs/11-stream-listing.md`（本包与其保持同步，已知限制按本轮实现更新）
- 快/慢内容流程定义：`docs/14-content-workflows.md`
- 商用就绪清单与验收证据：`docs/10-commercial-readiness.md`
- 测试/评审报告：`docs/reports/test/2026-12-18-stream-release-batch.md`、`docs/reports/code-review/2026-12-18-stream-release-batch.md`

## 1. 提交前自检

- [x] 产品简介与卖点（≤30 字/短描述/长描述/核心卖点/适用场景/明确不做）
- [x] 截图（登录、工作台、作品库、项目详情/成片、创建向导、发布台、用户管理 RBAC、设置）
- [x] 演示视频（真实渲染 15.8s 成片）、字幕、封面
- [x] 安装/部署说明（Docker/云端、本机、便携 exe）、管理员初始化/重置、备份恢复、监控告警
- [x] 定价与授权方案、隐私与支持信息
- [x] 第三方字体/组件许可清单（含 GPL/LGPL/OFL 合规注意）
- [x] 多用户认证 + RBAC 已上线（不再是 Basic Auth）；Linux 离线 TTS espeak-ng 已内置；每日异地加密备份 + 恢复演练 + 监控告警已上线
- [x] 自动发布（T-27）与 3D/高斯泼溅数字人（T-26）明确后置/不做并写明原因
- [ ] stream 后台开发者实名主体、客服邮箱、类目、结算/分成设置 —— **唯一外部依赖**，需由平台后台有权限的账号填写（见 `07-external-dependencies.md`）

## 2. 当前线上入口

- 地址：<https://devflow.codit.top>（多用户登录 + RBAC；静态登录页公开，API/媒体需登录）
- 健康检查：<https://devflow.codit.top/api/health>（公开，200 `ok:true`，DB migrations=4）
- 保护：HTTPS（Cloudflare 代理/隧道）+ 应用层 scrypt 密码、HttpOnly/SameSite/Secure 会话 Cookie、CSRF、登录限流、角色权限
- 数据：服务器 Docker 单机，SQLite + 本地媒体卷；每日 03:17 加密备份到私有 GitHub 仓库并做恢复演练；每 10 分钟监控健康/磁盘/失败任务/TTS 并告警（ntfy + 飞书）
