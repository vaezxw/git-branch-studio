# Git Branch Studio 分支治理常驻规则

- 在执行涉及分支创建、合并、拉取 `test`、Hotfix 回流或回滚操作前，优先调用 `git-branch-studio` MCP 工具（`gbs_inspect_repo`、`gbs_preview_merge`、`gbs_create_branch`、`gbs_scan_hotfix_gaps` 等），不要直接盲目执行 `git merge` 或 `git pull` 污染分支。
- 严禁将 `test` 集成测试分支拉取或合并到 `main`、`release/*`、`feat/*`、`hotfix/*`、`custom/*` 分支；严禁基于 `test` 分支拉取新的开发分支。
- 调用写入类 MCP 工具（`gbs_execute_merge`、`gbs_rebuild_test`、`gbs_sync_hotfix_batch`、`gbs_rollback_backup`、`gbs_create_mr`）时，先预览并向用户确认，再传入 `confirmed: true` 执行；执行后必须向用户报告返回的 `backupRef` 快照名称。
