# T-57 旧线上证据（已作废 / SUPERSEDED）

- **状态**：**作废（superseded）**，仅保留作历史“before / 旧问题”参考，不得作为当前验收、美工走查或 AC1–AC8 通过依据。
- **对应旧版本**：线上运行代码等价 `0d8f5c1`/`7773672`（早于并发 PRD 澄清 `6990c4b`、T-56 复评修复 `edf4fa6`、AC8 优化、offsite 分片 `edf4fa6`、字幕 P1 修复 `530015c`/`cf1c3e5`）；部署 job `20261222-131911-06ea49` failed（offsite > GitHub 100MB）。
- **旧结果（已作废）**：线上 60s 样例 `prj_8930e7507a` / `job_09e7cae41d` 成片 68.8s、分镜动画 **220.8s > 180s**（AC8 未达标）；16:9/1:1 字号/5 步紧凑/要点裁切不满足 `6990c4b`；线上 Edge 字幕长句溢出（旧 60s 帧第三行 x=1..1054）。
- **当前最终有效证据**：`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/` + `docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v4-v01g-evidence.md`（PM 最终签署 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174`：V-01g 关闭、独立美工走查通过 P0=0/P1=0、T-56/T-57 产品验收 Go；v3 的 V-01 复验保留历史，v3 样例派生证据 SUPERSEDED）。
- **历史复验链**：v2 旧 61.6s 作废（`online-final/SUPERSEDED.md`）→ v3 V-01 修复及 PM 复验历史（`2026-12-23-ppt-visual-upgrade-v3/`、`2026-12-23-t57-visual-design-review-rereview.md`）→ v4 V-01g 通用化最终有效（`2026-12-23-ppt-visual-upgrade-v4/`、`2026-12-23-t57-v01g-final-signoff.md`）。本地 self-check 证据仍保留在 `docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`。