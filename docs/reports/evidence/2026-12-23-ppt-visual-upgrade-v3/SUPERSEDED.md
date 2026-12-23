# SUPERSEDED：v3 60s/30s 线上样例证据被 V-01g v4 取代

- **日期**：2026-12-23
- **原因**：V-01g（通用内容字幕断词残留，P1）修复后，字幕**行内换行优先标点/clause 边界**（并修复数字+单位/范围/第X步/货币/时间戳等通用 token 与前导标点保留），v3 的 60s/30s 线上样例 SRT/ASS 断行已发生变化（如 60s `今天没选题，明天没方向，/ 后天还是重复。`、`第二步，做小样，/ 验证核心假设，/ 记录用户反馈并复盘结论。`、30s hook 等），因此 v3 的 60s/30s 真实样片、SRT/ASS、抽帧、390、bbox 与 cue 对照证据已被 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/` 取代。
- **保留范围**：v3 的部署/测试/V-01 修复及 PM 独立复验历史记录仍保留作历史证据；仅被 v4 重出的 60s/30s 样例与相关派生证据（60s/30s/extra/old/before-after/contact-sheet/timeline assertions 中引用旧样片的部分）标记为 superseded。当前有效样例证据 = **v4**。
- **旧样片**：`prj_b4959ed8b8`/`job_5f21ebd74d`（60s）、`prj_fcf066a27c`/`job_ae9826399e`（30s）保留在数据库不删除，仅证据不再作为当前样片；当前最终有效证据为 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/` + `docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v4-v01g-evidence.md`（PM 最终签署 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174`：V-01g 关闭、美工走查通过、产品验收 Go）。
- **备注**：旧 61.6s/旧 30s（V-01 前）证据继续维持 `2026-12-22-ppt-visual-upgrade-online-final/SUPERSEDED.md` 作废状态。
