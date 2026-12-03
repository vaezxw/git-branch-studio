---
name: git-branch-studio
description: Git 分支治理与多仓库研发规范引擎：在创建分支、合并分支、重组 test、发版巡检 Hotfix 漏合、回滚安全快照及创建 MR/PR 时提供规则拦截、无感冲突预检与隔离 Worktree 执行保障。
---

# Git Branch Studio 研发分支治理 SOP

当你在支持 MCP 的 AI 开发环境（Antigravity、Cursor、Codex、WorkBuddy）中协助用户处理 Git 分支操作时，**严禁直接裸跑高危 `git merge` / `git pull` / `git reset --hard`**，请严格遵循以下工作流调用 `git-branch-studio`（`gbs_*`）MCP 工具：

## 1. 先巡检，后动手
- 首次进入仓库或不清楚分支角色时，先调用 `gbs_inspect_repo` 获取：
  - 当前分支、工作区脏文件数
  - 依据 `.git-workflow.json`（或内置默认规范）识别的分支角色（`production` / `integration` / `release` / `feature` / `hotfix` / `customer`）
  - 各分支领先/落后情况

## 2. 规范创建分支
- 需要新建需求、修复或定制分支时，调用 `gbs_create_branch`。
- **红线**：绝不允许从 `test`（`integration` 集成测试分支）拉取新功能或修复分支，必须基于 `main` 或规范允许的基线创建。工具会自动拦截违规基线。

## 3. 合并前必做预检，执行必过安全确认
1. **流向与冲突预检（只读）**：合并任意分支前，先调用 `gbs_preview_merge`。它会在不切换用户当前工作区的前提下完成：
   - 分支流向规范校验（如禁止 `test -> main` / `test -> feat/*` / `custom/* -> main`）；
   - `git merge-tree --write-tree` 无感冲突测算，直接列出冲突文件路径。
2. **执行合并**：
   - 若无冲突且需要由工具执行合并，调用 `gbs_execute_merge`（先以 `confirmed: false` 呈现确认卡片，获得用户确认后再传 `confirmed: true` 执行隔离 Worktree 合并）。
   - 执行成功后务必把返回的 `backupRef`（`refs/gbs-backup/*`）告知用户，方便随时兜底。
   - 若预检发现冲突，向用户报告具体冲突文件清单，引导解决后再合并。

## 4. 集成测试分支重组（Rebuild `test`）
- 当 `test` 分支积累了过多未上线代码或需要剔除某个废弃需求时，调用 `gbs_rebuild_test`：
  - **第一步必须保持 `dryRun: true`**，定位哪一个功能分支合并时发生冲突并调整顺序；
  - 仅在 `dryRun` 全绿且用户明确确认后，才以 `dryRun: false, confirmed: true` 执行安全重组。

## 5. 发版前 Hotfix 漏合巡检与批量回流
- 发版或修复紧急 Bug 后，调用 `gbs_scan_hotfix_gaps` 检查活跃 `hotfix/*` 在 `main`、`release/*`、`test`、`custom/*` 上是否漏合。
- 发现漏合时，先整理缺失提交报告给用户；用户确认后调用 `gbs_sync_hotfix_batch(confirmed: true)` 批量 Cherry-pick 回流并自动留存快照。

## 6. 随时可回滚的安全底线
- 所有重型写操作均会自动产生 `refs/gbs-backup/*` 快照。
- 如用户要求撤销刚才的合并、重组或回流，先调 `gbs_list_backups` 确认快照名，经确认后调用 `gbs_rollback_backup(confirmed: true)` 秒级还原。
