# SUPERSEDED — online-final（2026-12-23 独立美工走查 V-01 退回修复）

- **状态**：**被取代（SUPERSEDED），不得用于复验/验收**。
- **原因**：产品经理独立美工走查（`docs/reports/acceptance/2026-12-23-t57-visual-design-review.md` @ `014f363`）判定 **不通过（P0=0，P1=1 V-01，P2=4）**：
  - 60s 真实 SRT cue3→4「真实用户**反 / 馈**」、cue4→5「每周**检 / 查**」、cue6→7「复盘靠**感 / 觉**」，行内「第 / 二步」「标 / 题」「配 / 图」「拆多 / 镜」；
  - 30s steps/compare 同样存在行内断词；
  - SRT 未按 outroStart 裁剪而 ASS 裁剪（cue12 位于 outro 帧）。
- **修复版本**：代码提交 `4f2e37e`/`1d898ff`（V-01 语义字幕/outro 一致 + active 交接），新部署与重采集证据见 `docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/`，新验收证据说明见 `docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v3-evidence.md`。
- **保留原因**：仅作历史对照（旧版线上 `prj_c79c38e192` / `job_7003419fff`、`prj_cd23838b86` / `job_98cd8fc753`、旧阈值/旧字幕）。不要再引用本目录作为「当前有效」证据。
