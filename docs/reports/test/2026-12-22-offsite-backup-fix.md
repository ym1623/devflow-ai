# 离线备份故障排查与修复报告（2026-12-22，冻结期间只读排查 + 本地修复）

- **最终状态（2026-12-22 更新）**：本报告保留为 offsite 修复的阶段排查记录；修复已随 T-50b 合并 main 并部署上线。应用代码 `80d0e44`（验收时 main `39d2c7e`；后续仅为文档/验收/PM 产品报告提交）通过最终部署 job `20261222-032518-5212ef` success（2026-12-22 03:25–03:34，约 539s）；首次在线验证 job `20261222-023427-7937b8`（0ed7e16）与最终 job 的 offsite 步骤均 `ok:true`，详见 §5。

> **阶段记录**：以下冻结/未部署描述为 2026-12-22 凌晨排查当时状态，最终部署/验收见上条、§5 与 `docs/reports/acceptance/2026-12-21-t50-acceptance.md`。
- **事件**：热修部署 job `20261222-002121-1ae6c4` 在 `deploy.sh` 的 `running initial offsite backup + real restore drill` 步骤退出 1（00:21:21–00:26:49）。镜像构建/Auth/健康成功，容器已切到热修镜像；随后独立复核 job `20261222-003742-aa65b7` 确认线上热修健康且 underline 修复生效。

## 1. 根因（只读证据）

1. **直接原因：offsite 备份归档过大 + 每次全量上传超过 180s push 超时**
   - 线上部署日志（job `20261222-002121-1ae6c4`）显示部署前备份媒体已从 T-50a 时的 `119 files / 67,140,716 bytes` 增长到 `303 files / 94,091,919 bytes`（PM 1 分钟案例 v1 等新增媒体）。
   - GitHub 只读 API 查远端私有备份仓库 `ym1623/devflow-backups`：
     - `private=true`，`size=284082`（约 284MB/277MiB），`default_branch=main`；
     - 最新 commit `45c680d`（上次成功部署 `6c354e9` 于 22:51 生成），commit 时间 `2026-12-21T14:53:34Z`，仓库 `pushed_at=2026-12-21T14:55:56Z` → **上次 push 约耗时 142s**，已接近脚本 180s 超时；
     - 当前远端 snapshot 共 7 个加密归档，合计 **290,810,976 bytes**（`17,615,904×3 + 56,154,944 + 58,400,560 + 60,596,672 + 62,811,088`），manifest `updatedAt=2026-12-21T14:53:07Z`；
     - 本次失败后远端 `pushed_at` 仍为 `14:55:56Z`，**远端未更新**，证明失败发生在 push 完成之前（不是 restore drill，也不是本地备份）。
   - 归档大小与媒体大小近似同比例（加密 tar.gz，媒体多为已压缩视频/图片）：旧归档 62.8MB（媒体 67.1MB）→ 本次预计约 88MB（媒体 94.1MB）；保留 7 份的新 snapshot 预计约 362MB（旧 290.8MB，约 +24%）。按上次约 142s 上传速度推算需约 176s+，超过 `offsite-backup.mjs` 的 `git push timeout: 180000ms`；失败时间 00:26:49 距 offsite 开始约 00:22:12 约 277s，与“本地备份/克隆/加密 ≈97s + push 180s 超时”高度吻合。
   - **脚本设计问题**：`offsite-backup.mjs` 每次 `git clone --depth 1` 后执行 `fs.rmSync(cloneDir/.git)` + `git init`，生成一个全新的 root snapshot commit 并 `push --force`。这使 clone 得到的旧对象库被丢弃，每次 push 都需重新上传当前 snapshot 的全部 7 个归档（虽保留 7 份的仓库工作树有界，但每次上传量随媒体线性增长，最终必然超过 180s 超时）。此外 `git clone --depth 1` 超时仅 120s，在上次约 82s 完成，余量也不大。
2. **次要原因：部署错误不可见**
   - `deploy.sh` 第 292 行 `backup_json=$(/usr/bin/node ... 2>&1)` 在 `set -e` 下失败时直接退出，命令替换捕获的 stderr/JSON 错误（offsite 脚本已打印 `{"ok":false,"error":...}`）未写入日志，导致部署日志只显示 `running initial offsite backup + real restore drill` 后退出 1，无法定位具体步骤。
3. **排除项**
   - 磁盘：`/api/health` 与部署前日志显示磁盘可用约 33.5–35GB，非磁盘满；`nix` 健康/DB 正常（5 migrations、integrity ok）；不是备份内容损坏（本地 backup 成功、T-50a 相同流程 62.8MB 归档曾成功推送且 restore drill ok）。

## 2. 修复（本地提交，后已合并并部署）

1. **`deploy.sh` 保留失败诊断并明确标记**：
   ```bash
   if ! backup_json=$(/usr/bin/node "$APP_DIR/scripts/ops/offsite-backup.mjs" --app-dir "$APP_DIR" --container "${APP_SLUG}-app" 2>&1); then
     log "offsite backup FAILED: ${backup_json}"
     return 1
   fi
   ```
   不再因 `set -e` 吞掉 offsite 脚本的 JSON 错误；下次失败可看到具体 step/原因（含 git 超时命令、clone/push/restore drill 错误）。
2. **`scripts/ops/offsite-backup.mjs` 复用已克隆对象库 + 有界 orphan snapshot**：
   - 常量 `OFFSITE_CLONE_TIMEOUT_MS=240000`（原 120000，减少 3 次重试为 2 次，避免部署 900s 总时限被 clone 重试占满）、`OFFSITE_PUSH_TIMEOUT_MS=300000`（原 180000，留出上传波动余量）。
   - `snapshotGitSteps({cloned, encryptedName})`：clone 成功时**保留 `.git` 对象库**，在修改工作树前 `git checkout --orphan backup-snapshot`，修改备份/清理旧归档/写 manifest 后 `git add -A && git commit -m backup:... && git push --force origin backup-snapshot:main`。远端仍保持“仅一个 root snapshot commit、只含 kept 个归档”的有界仓库形态；本地 clone 已有旧归档对象，push 预期只上传新归档约 88MB（+新 tree/commit/manifest），避免每次重传全部 ~362MB。clone 失败/空仓库时保留原 `git init` fallback 路径（完整上传一次）。
   - 保留原归档轮转 `rotateBackupNames(keep=7)`、manifest 格式、restore drill 校验（SQLite integrity/migrations/counts/media/uploads 数量）不变。
   - 恢复 drill 仍从本地刚生成的加密归档解密验证；远端 snapshot 仅包含 kept 归档 + manifest。
3. **测试**（`tests/unit/ops.test.mjs`，新增 2 用例）：
   - `snapshotGitSteps` clone 路径包含 `checkout --orphan backup-snapshot`、`push --force origin backup-snapshot:main`，不包含 `init`/`remote add`；fallback 路径保留 `init -b main`/`remote add`/`push --force origin main`；断言 clone timeout ≥240s、push timeout ≥300s。
   - 源码回归断言：`deploy.sh` 使用 `if ! backup_json=$(...)` 并打印 `offsite backup FAILED: ${backup_json}`；offsite 脚本不再无条件 `rm .git`；使用 `OFFSITE_PUSH_TIMEOUT_MS`。
   - `node --test tests/unit/ops.test.mjs` → **7 pass / 0 fail**（含新 2 用例）；最终 main 全量 unit+integration `271 tests / 270 pass / 1 skipped / 0 fail`（111.9s）；`node scripts/check.mjs` → `92 modules parse`；E2E `storyboard 32.4s / driver 19.3s / render 109.5s` 各 1 pass；`node --check scripts/ops/offsite-backup.mjs`、`bash -n deploy.sh` 通过。

## 3. 部署前核对（main `63cd238`，阶段记录）

- `main` 当前提交 `63cd238`（上一提交 `50b390f`、`277a5a4`、`fba2369`）；本地工作区干净并已推 `origin/main`（新增 offsite 修复提交见回执）。
- `63cd238` 内容核对：
  - **underline 热修**：`backend/engines/motion-engine.py` 已集成 eac1811 的 `apply_emphasis` 修复（按 layer alpha bbox 字形底 +2px、3px 矩形条、text highlight 防二次叠画）；`tests/unit/underline.test.mjs` 已存在并在 main 通过；`docs/reports/test/2026-12-21-underline-hotfix.md` 与 `docs/reports/evidence/2026-12-21-underline-hotfix/` 已包含本地/线上复核帧。
  - **T-50b**：`fba2369` + `277a5a4` + `50b390f` 的复评修复（`savedOverride` 开关恢复、1:1 两卡详情、base 同变换、sketch 样式层顺序、路由异常边界）、T-49 非预览前端（`enhancements-ui.js`、settings/modal/project/jobs）、`deploy/docker/requirements-lipsync.lock.txt`、`THIRD_PARTY_NOTICES.md §5`/docs 02/03/04/06/07/10/13、T-50b 实施/待验收报告与证据均在 main。
  - **T-52**：`docs/06-task-list.md` 新增“照片口型全屏呈现优化（后续改进，非本轮阻塞）”。
  - **本地验证（main 集成后）**：`node scripts/check.mjs` → **91 modules parse**；全量 unit+integration → **269 tests / 268 pass / 1 skipped（POSIX-only）/ 0 fail**（109.4s，含 offsite 新增 2 用例最终复跑通过）；E2E main 全部通过：storyboard 33.4s / driver 19.0s / render 107.5s（各 1 pass）；浏览器冒烟 25/25（T-50b 阶段在 50b390f 跑过，前端此后未改）。
  - 既有线上项目保护：热修与复核期间 `prj_119a022d28` 状态/updatedAt 未变（PM 自行启动 v2 渲染时为 `rendering`，复核前后未动）；`prj_0212f0d7b9` 等未修改。

## 4. 解冻后部署清单（等 PM v2 完成通知后执行）

1. **确认解冻**：确认 PM 案例 v2 渲染完成/队列空闲，且冻结令解除；线上仍运行 underline 热修 `eac1811`，工作区干净、main HEAD（含 offsite 修复）已推。
2. **部署 main**：`deploy_repo(repo_url='https://github.com/ym1623/devflow-ai.git', subdomain='devflow-ai', deploy_script='scripts/ops/deploy-d1.sh', ref='main')`（部署前自动 pre-deploy 备份/权重校验/镜像构建/auth/告警/offsite/30s 冒烟）。监控 deploy job，核对：
   - offsite 输出 `{"ok":true,...}`：新归档 bytes/kept=7/restoreDrill.ok=true，日志中有 `offsite backup: ...` 或失败时有完整 `offsite backup FAILED: ...`；
   - container healthy、deps/6 权重 `sha256sum -c` OK、auth users 验证通过；
   - 若 deploy_repo 900s 包装仍接近上限，检查 offsite 耗时并拆分/延长编排（脚本自身 push timeout 300s；clone 240s×2 最坏可能超 900s，需观察本次实际耗时，必要时下一次将 clone 重试减为 1 次）。
3. **线上健康/兼容复验**：公开 `/api/health` 200（`ok:true`, migrations=5, lipSync/animation/motionEngine/storyboard ready），登录后 `/api/bootstrap` 200 且默认 `{lipSync:auto,motion:rich,motionStyle:auto,pptStoryboard:true}` 生效；`prj_0212f0d7b9`/`prj_119a022d28` 等既有项目状态/updatedAt 未变；30s 冒烟 job 成功且 3/3 镜动效。
4. **线上 30s 照片口型实测（AC15）**：`deploy_repo(ref='main', deploy_script='scripts/ops/t50b-30s-photo.sh', skip_route=true)`（独立小样，不碰 PM 项目）；解析 `T50B30_B64` 证据与 `T50B30_SUMMARY`，确认 ≤12min、真实 Wav2Lip、`耗时分解` 口型/分镜、3 镜动效、两 PPT 版式、视频可播与抽帧，归档证据。
5. **runner ROI 等价抽检**：`deploy_repo(ref='main', deploy_script='scripts/ops/t50b-roi.sh', skip_route=true)`（8s/2.88s 输入自研 runner vs 实验基线），记录 ROI 活跃帧比例/最佳相关/滞后与结论，写入 T-50 报告。
6. **收尾**：更新 T-50/T-50b/underline/offsite 报告与 `docs/06`（T-48/T-51 待 T-50 验收状态，T-49 F6 预览已知差距），提交推送；最终交叉验证由非实现者技术评审 + 产品经理按 AC 实跑，本实施不自行宣称最终 Go。

## 5. 其它说明

- 远端备份仓库只读查询未做任何修改；下次部署前远端仍为旧 7 份快照（最后成功 `45c680d`）。
- `docs/02-install-deploy.md` 备份说明已同步为“复用已克隆对象库的 bounded orphan snapshot + 超时/错误定位”。

## 5. 最终在线结果（2026-12-22 更新）

- **首次在线验证（job `20261222-023427-7937b8`，commit `0ed7e16`）**：
  - 预部署备份：DB `552,960B`（5 migrations / integrity ok / projects=22 / jobs=21 / publishPlans=4），media `381 files / 99,609,588B`，uploads 0；
  - offsite 返回 `ok:true`：归档 `devflow-backup-20261221-183505.tar.gz.enc` `93,994,432B` sha256 `bbf5d33c…`；远端 commit `3cbcc65f…`、`kept=7`（`20261221-131854/140518/142608/145212/172523/175409/183505`）、`state=exists`；restore drill `ok:true`（integrity ok / migrations=5 / projects=22 / jobs=21 / publishPlans=4 / users=1 / media=381 / uploads=0）；
  - 时间戳：monitor `18:35:04Z` → perf probe `18:37:14Z`，offsite 步骤约 130s（clone/push 均在 240s/300s 超时内）；随后 D1 30s 冒烟与部署成功。
- **最终部署 job `20261222-032518-5212ef`（commit `80d0e44`，state=success）**：
  - 预部署备份：`devflow-backup-20261221-192529`；DB `610,304B` sha256 `12e1a3ab…`、5 migrations、integrity ok、projects=24 / jobs=23 / publishPlans=4；media `417 files / 105,961,223B`；uploads 0；磁盘可用约 32.6–33GB；
  - offsite 返回 `ok:true`：备份 `devflow-backup-20261221-192553`（DB sha `a22753b1…`），归档 `devflow-backup-20261221-192553.tar.gz.enc` `100,119,712B` sha256 `6cc750e7…`；远端 commit `753211668c9bfa546ea6d01e2ec81dbce8265f7d`、`kept=7`（`20261221-142608/145212/172523/175409/183505/191702/192553`）、`state=exists`；restore drill `ok:true`（integrity ok / migrations=5 / projects=24 / jobs=23 / publishPlans=4 / users=1 / mediaFiles=417 / uploads=0）；
  - 时间戳：monitor `19:25:52Z` → perf probe `19:28:50Z`，offsite 步骤约 178s（仍在 clone 240s×2 / push 300s 内，总部署 539s < orchestrator 900s）；随后 D1 冒烟 `prj_f9c67d0919`/`job_eef3912fca` done 302.5s、全部检查通过、部署 success。
- **结论**：offsite 修复两次 main 部署均首次在线成功，未再出现 180s 超时；归档随媒体增长至约 100MB 但保留 7 份 snapshot 与 restore drill 正常，验证了复用 clone 对象库 + bounded orphan snapshot + 放宽超时的修复有效。

