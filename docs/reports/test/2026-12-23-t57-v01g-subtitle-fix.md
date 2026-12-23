# T-57 V-01g 通用字幕断词修复 · 实现与自检报告

- **日期**：2026-12-23
- **任务**：T-57 V-01g（P1，通用内容字幕断词残留；PM 裁定选 A 立即修）
- **状态**：**✅ 完成（独立美工走查通过 + 产品验收 Go，带已知差距；V-01 样例 + V-01g 通用化均关闭）**：PM 最终复验签署报告 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174`：**V-01g 关闭（P1 清零）；独立美工走查通过（P0=0/P1=0）；T-56/T-57 产品验收 Go（带已知差距）**；实现方未自签历史说明保留；v4 为最终有效证据（v3 样例派生证据 SUPERSEDED；v2/旧 61.6s 作废）。
- **代码提交**：`052417221df2454bcb9fbab2ecb8b62d9450dfdc`（`fix(subtitles): V-01g general numeric tokens, clause-first wrapping and punctuation preservation`）
- **CI**：run **`51324210309` success** — <https://github.com/ym1623/devflow-ai/actions/runs/51324210309>
- **部署**：job **`20261223-194646-4ac846` success**（`scripts/ops/deploy-d1.sh`；created 19:46:46 / finished 20:00:31；code commit `0524172`；offsite `devflow-backup-20261223-114739` 190,078,496B 分 3 片 + restore ok；D1 smoke `prj_72f13dfa11`/`job_61546cf91d` 355.4s `failures=[]`；pre 42 → post 44，pre 42 全 unchanged；health 200/migrations=5/权重依赖 OK）
- **v4 线上样例**：60s `prj_56059c37e5`/`job_a2c41522bb`（60.92s / 7,702,636B / 分镜 147.6s≤180s / 总 783.5s）；30s `prj_1368aa1e96`/`job_a22d01a903`（30.08s / 2,516,929B / 分镜 66.4s≤90s / 总 398.7s）
- **证据目录**：`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v4/`；验收输入包：`docs/reports/acceptance/2026-12-23-ppt-visual-upgrade-v4-v01g-evidence.md`；v3 样例证据已标记 `...v3/SUPERSEDED.md`。

## 1. TDD 与验证结果
- **RED**：先写 `tests/unit/t57-v01g-subtitle-general.test.mjs` 5 组通用字面断言并运行，观察到预期失败：`10分钟` 被拆成行尾 `10` / 行首 `分钟`、前导 `，` 丢失、`明天/没方向` 跨行、长英文 token 被字拆为 `supercalifragilisticexpia`+`lidocious`。
- **GREEN**：实现 `backend/src/utils.ts` 通用数字/单位/范围/时间/货币/第X步 token、禁止语义 token 字拆+超宽告警、前导标点保留、clause 优先断行（非标点断行惩罚 0.12 → 25）、极短镜头显式均分规则；另调整旧孤儿测试为多 token 文本、真实旁白宽均衡容差为 6.5 units（clause 优先，保留 60s/30s 原保护词/标点/≤3 行/无孤行/像素宽/cue≥0.8s 断言）。
- **check**：`node scripts/check.mjs` → **94 modules parse**（`local-tests/check.txt`）
- **定向**：`node --test tests/unit/subtitle-wrap-fix.test.mjs tests/unit/t57-v01-subtitle-regressions.test.mjs tests/unit/t57-active-handoff.test.mjs tests/unit/t57-v01g-subtitle-general.test.mjs` → **16/16 pass**（`local-tests/targeted-v01g.txt`）
- **全量**：`node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` → **318 tests / 317 pass / 1 POSIX skip / 0 fail / 114.8s**（`local-tests/full-suite.txt`）
- **E2E**：`E2E=1 node --test tests/e2e/render.test.mjs tests/e2e/storyboard-motion.test.mjs tests/e2e/driver-storyboard.test.mjs` → **3/3 pass / 118.1s**（`local-tests/e2e.txt`）
- **确定性**：固定 `zh`/`en` Segmenter；重复调用与 `LC_ALL/LANG`（zh_CN/en_US/C）变化结果一致（单元断言通过）。

## 2. 通用用例（字面期望，不共用实现词表）
- `2024年`、`三条`、`10分钟`、`第九步`、`第十步`、`第3步`、`10-15秒`、`3到5分钟`、`三到五分钟`、`10至15秒`、`3～5天`、`12345秒`、`86%宽度`、`10:30`、`¥1,234.56`、`$99`、`100元`、`36.5℃`、`50%`、`1.5倍`、`第12期`、`第3点` 全部整 token 保持单一行/不拆。
- 前导标点 `，你好世界。`、`……对，就这样。`、`，“引言”测试。` 全字符保留且标点留在输出首行；不从文本中静默消失。
- clause 优先：`今天没选题，明天没方向，/ 后天还是重复。`（`明天没方向` 同行）；`第二步，做小样，/ 验证核心假设，/ 记录用户反馈并复盘结论。`（`记录用户反馈` 同行）。
- 超宽语义 token：长英文词、30 位数字+秒均整 token 保留不拆字并触发 `console.warn` oversized 告警；不静默按字切。
- 极短镜头：`total=1.0s/2 cues → 0.5+0.5s`；单 cue `0.3s → 0.3s`；`total=1.65s/2 cues → 0.85+0.80s`（严格 0.8s 下限），顺序、不重叠、总和等于实际镜头；规则已写入 `allocateSubtitleCueTimings` 注释与验收文档。
- 保留旧断言：原 60s/30s 真实旁白、V-02 缩短文案、SAPI 长旁白（3 行、保护词不拆、最短 1.896s、边距 278/279px、footer 间距 56px 由本地 perf 复跑）均通过；长文本省略号截断 R-01/R-06/R-09 单测保持。

## 3. v4 线上重渲（因 SRT 断行变化按任务必须重渲）
- v4 与 v3 全部 cue 文本/时间相同，仅行断点按 clause 重排：60s cue2/4/7/9、30s cue1（对照见 `v4/subtitle-cue-comparison-v3-v4.md`）；因此重建 60s/30s 真实样片并重采 SRT/ASS/抽帧/390/bbox。
- 60s 字幕：11 cue、ASS/SRT 11/11 parity、lastEnd 57.2≤57.72、真实帧 3 行/边距 281/282px/footer 间距 58px；30s：4 cue、4/4 parity、frames 3 行/边距 302/327px 与 282/305px/footer 间距 58px；`analyze-online.mjs` EXIT 0。
- 旧 v3 60s/30s 样例与派生证据已标 SUPERSEDED（`docs/reports/evidence/2026-12-23-ppt-visual-upgrade-v3/SUPERSEDED.md`）；v3 的 V-01 历史复验报告仍保留。
- Manifest 补齐：`manifest-v3-v4-full.json` 共 **158 文件**（v4 117 + v3 未覆盖 41；v3 manifest 原覆盖 70），逐项 bytes+sha256；`manifest-v4-full.json` 117 文件；在线 `manifest.json` 78 文件。

## 4. 最终状态/已接受项
- **最终签署**：V-01g 已由 `docs/reports/acceptance/2026-12-23-t57-v01g-final-signoff.md` @`90de174` 签署关闭（P1 清零）；独立美工走查通过（P0=0/P1=0）；T-56/T-57 产品验收 Go（带已知差距）；事项 23 由协调方关闭；实现方未自签历史保留。
- 维持已接受不阻塞项：原始 ASS 未持久化（v4 仍由真实 SRT+shots+仓库 writer 重建并逐条 parity 校验，`rawWorkFilePresent=false`）；V-03/V-04/V-05、Wav2Lip 非商用/清晰度、T-54 `?v` 不改。
- 过程备注：因 SRT 必须重渲、服务器队列单线程顺序执行 60s/30s，v4 全量证据交付略超 30 分钟（已在 20:03 向协调方发送进度说明；代码/CI/部署/渲染/证据均完成）。

