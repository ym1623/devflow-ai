# T-57 旧线上证据（已作废 / SUPERSEDED）

- **状态**：**作废（superseded）**，仅保留作历史“before / 旧问题”参考，不得作为当前验收、美工走查或 AC1–AC8 通过依据。
- **对应旧版本**：线上运行代码等价 `0d8f5c1`/`7773672`（早于并发 PRD 澄清 `6990c4b`、T-56 复评修复 `edf4fa6`、AC8 优化、offsite 分片 `edf4fa6`、字幕 P1 修复 `530015c`/`cf1c3e5`）；部署 job `20261222-131911-06ea49` failed（offsite > GitHub 100MB）。
- **旧结果（已作废）**：线上 60s 样例 `prj_8930e7507a` / `job_09e7cae41d` 成片 68.8s、分镜动画 **220.8s > 180s**（AC8 未达标）；16:9/1:1 字号/5 步紧凑/要点裁切不满足 `6990c4b`；线上 Edge 字幕长句溢出（旧 60s 帧第三行 x=1..1054）。
- **当前有效证据**：
  - 最终部署与线上 60s/30s 真实抽帧/字幕量测：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade-online-final/`
  - 走查证据包（最终版）：`docs/reports/acceptance/2026-12-22-ppt-visual-upgrade-walkthrough-evidence.md`
  - 本地 self-check 证据：`docs/reports/evidence/2026-12-22-ppt-visual-upgrade/`
- **独立走查**：实现方未自签“通过”；待产品经理或独立评审 worker 按 `visual-design-review` 8 类 + AC1–AC8 独立走查后签署。
