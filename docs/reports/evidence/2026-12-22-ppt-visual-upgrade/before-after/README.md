# T-56 before / after 对照证据（本地，无线上部署）

- **before（旧模板）**：`before-steps-old-template-1080p.png` 由旧版 `data/bench-steps-1080.json`（1080p 9:16，旧字号/旧布局）经新引擎向后兼容渲染；`before-v5-steps-stable-26s.jpg` 与 `before-t50b-compare-17.93s.jpg` 复制自 T-50/T-50b 既有证据（线上旧版抽帧）；`before-local-compare-old-template.png` 为 T-50b 本地旧模板预览。
- **after（新模板 v2）**：`after-steps-business-1080p.png` / `after-compare-business-1080p.png` 为本次新实现 1080p 9:16 真实渲染稳定帧；`after-steps-sketch-1080p.png` / `after-compare-sketch-1080p.png` 为 sketch 风格同尺度渲染。
- **口径**：本目录只做本地升级前后对照，不代表线上真实项目 v6 抽帧（留 T-57 部署后只读抽取 `prj_9f405b81f3` 或新建项目）。
