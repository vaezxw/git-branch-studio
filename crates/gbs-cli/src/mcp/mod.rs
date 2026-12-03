pub mod tools;

use gbs_core::git::analyzer;
use gbs_core::git::executor::GitExecutor;
use gbs_core::git::operations;
use gbs_core::git::workbench;
use gbs_core::platform::{self, CreateMrRequest};
use gbs_core::workflow::config::load_workflow_config;
use gbs_core::workflow::rules::{check_flow_rule, classify_branch_with_remotes};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::io::{self, AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;

const PROTOCOL_VERSION_DEFAULT: &str = "2025-03-26";
const EMBEDDED_MCP_APP_HTML: &str = include_str!(concat!(env!("OUT_DIR"), "/mcp-app.html"));

fn load_mcp_app_html() -> String {
    if let Ok(override_path) = std::env::var("GBS_MCP_APP_HTML") {
        let p = override_path.trim();
        if !p.is_empty() {
            if let Ok(content) = std::fs::read_to_string(p) {
                if !content.trim().is_empty() {
                    return content;
                }
            }
        }
    }
    EMBEDDED_MCP_APP_HTML.to_string()
}

pub struct McpContext {
    pub rpc: crate::rpc::RpcContext,
}

impl McpContext {
    pub fn new(data_dir: PathBuf) -> Self {
        let (out_tx, _out_rx) = tokio::sync::mpsc::unbounded_channel();
        Self {
            rpc: crate::rpc::RpcContext::new(data_dir, out_tx),
        }
    }
}

fn resolve_repo_path(args: &Value) -> Result<String, String> {
    if let Some(raw) = args.get("repoPath").and_then(|v| v.as_str()) {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    let cwd = std::env::current_dir()
        .map_err(|e| format!("未传 repoPath 且读取当前工作目录失败: {}", e))?;
    Ok(cwd.to_string_lossy().into_owned())
}

fn required_str<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("缺少必填字符串参数 `{}`", key))
}

fn opt_bool(args: &Value, key: &str, default: bool) -> bool {
    args.get(key).and_then(|v| v.as_bool()).unwrap_or(default)
}

fn opt_str_list(args: &Value, key: &str) -> Result<Vec<String>, String> {
    let arr = args
        .get(key)
        .and_then(|v| v.as_array())
        .ok_or_else(|| format!("缺少数组参数 `{}`", key))?;
    let list: Vec<String> = arr
        .iter()
        .filter_map(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if list.is_empty() {
        return Err(format!("参数 `{}` 不能为空列表", key));
    }
    Ok(list)
}

fn tool_ok(summary: String, structured: Value) -> Value {
    json!({
        "content": [{ "type": "text", "text": summary }],
        "structuredContent": structured,
        "isError": false
    })
}

fn tool_err(message: impl Into<String>) -> Value {
    let msg = message.into();
    json!({
        "content": [{ "type": "text", "text": format!("错误：{}", msg) }],
        "structuredContent": { "error": msg },
        "isError": true
    })
}

async fn exec_inspect_repo(args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let snap = analyzer::inspect_repository(&repo_path).await?;

    let mut lines = vec![
        format!("### 仓库巡检：{}", snap.repo_name),
        format!("- 路径：`{}`", snap.repo_path),
        format!(
            "- 当前分支：`{}` | 默认基线：`{}` | 未提交改动：{} 个",
            snap.current_branch, snap.base_branch, snap.dirty_files
        ),
        format!(
            "- 代码平台：`{}` | 规则来源：{}",
            snap.platform_type,
            if snap.is_default_config {
                "内置默认规范（尚未落盘 .git-workflow.json）"
            } else {
                ".git-workflow.json"
            }
        ),
        String::new(),
        "| 本地分支 | 角色 | 受保护 | 上游领先/落后 | 相对基线领先/落后 | 最新提交 |".to_string(),
        "| :--- | :--- | :---: | :---: | :---: | :--- |".to_string(),
    ];

    for b in snap.branches.iter().take(40) {
        let mark = if b.is_current { " *(当前)*" } else { "" };
        lines.push(format!(
            "| `{}`{} | `{}` | {} | ↑{} / ↓{} | +{} / -{} | `{}` {} |",
            b.name,
            mark,
            b.role,
            if b.is_protected { "是" } else { "否" },
            b.upstream_ahead,
            b.upstream_behind,
            b.ahead,
            b.behind,
            b.commit_hash,
            b.subject.replace('|', "/")
        ));
    }
    if snap.branches.len() > 40 {
        lines.push(format!(
            "\n> 注：共 {} 条分支，Markdown 表格仅展示前 40 条，完整列表见 `structuredContent`。",
            snap.branches.len()
        ));
    }

    Ok((lines.join("\n"), serde_json::to_value(&snap).map_err(|e| e.to_string())?))
}

async fn exec_init_workflow_config(args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let (config, is_default) = load_workflow_config(&repo_path)?;
    let saved_path = gbs_core::workflow::config::save_workflow_config(&repo_path, &config)?;
    let msg = if is_default {
        format!("已在仓库根目录生成默认规范文件：`{}`", saved_path)
    } else {
        format!("已确认并规范化写入配置文件：`{}`", saved_path)
    };
    Ok((
        msg,
        json!({ "savedPath": saved_path, "wasDefault": is_default, "config": config }),
    ))
}

async fn exec_preview_merge(args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let source = required_str(args, "sourceBranch")?;
    let target = required_str(args, "targetBranch")?;
    let preview = analyzer::preview_merge(&repo_path, source, target).await?;

    let mut lines = vec![
        format!("### 合并预检：`{}` → `{}`", preview.source_branch, preview.target_branch),
        format!(
            "- 角色流向：`{}` → `{}`",
            preview.source_role, preview.target_role
        ),
        format!(
            "- 规范校验：{}",
            if preview.rule_allowed {
                "允许"
            } else {
                "禁止（已拦截）"
            }
        ),
    ];
    if let Some(ref reason) = preview.rule_reason {
        lines.push(format!("- 拦截原因：{}", reason));
    }
    if preview.rule_allowed {
        lines.push(format!(
            "- 冲突预演（`merge-tree`）：{}（待合入提交数：{}）",
            if preview.has_conflicts {
                format!("发现 {} 个冲突文件", preview.conflict_files.len())
            } else {
                "无冲突，可安全合并".to_string()
            },
            preview.commits_to_merge
        ));
        if !preview.conflict_files.is_empty() {
            lines.push("- 冲突文件列表：".to_string());
            for f in &preview.conflict_files {
                lines.push(format!("  - `{}`", f));
            }
        }
    }
    if let Some(ref raw) = preview.raw_message {
        lines.push(format!("- 详情：{}", raw));
    }

    Ok((lines.join("\n"), serde_json::to_value(&preview).map_err(|e| e.to_string())?))
}

async fn exec_execute_merge(ctx: &McpContext, args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let source = required_str(args, "sourceBranch")?;
    let target = required_str(args, "targetBranch")?;
    let no_ff = opt_bool(args, "noFf", true);
    let push_after = opt_bool(args, "pushAfter", false);
    let confirmed = opt_bool(args, "confirmed", false);

    if !confirmed {
        let preview = analyzer::preview_merge(&repo_path, source, target).await?;
        let text = format!(
            "### 合并安全确认（当前 `confirmed=false`，仅执行预检，未修改任何分支）\n\
            - 路径：`{}` → `{}`（`{}` → `{}`）\n\
            - 规则校验：{}\n\
            - 冲突测算：{}\n\
            - 待合入提交数：{}\n\n\
            若确认无误，请以 `confirmed: true` 重新调用 `gbs_execute_merge` 执行隔离 Worktree 合并（执行前将自动保存 `refs/gbs-backup/*` 快照）。",
            preview.source_branch,
            preview.target_branch,
            preview.source_role,
            preview.target_role,
            if preview.rule_allowed { "通过" } else { preview.rule_reason.as_deref().unwrap_or("禁止") },
            if preview.has_conflicts {
                format!("存在 {} 个冲突文件: {}", preview.conflict_files.len(), preview.conflict_files.join(", "))
            } else {
                "无冲突".to_string()
            },
            preview.commits_to_merge
        );
        return Ok((
            text,
            json!({ "requiresConfirmation": true, "preview": preview }),
        ));
    }

    let res = operations::execute_merge(
        &ctx.rpc.locks,
        &repo_path,
        source,
        target,
        no_ff,
        push_after,
    )
    .await?;

    let mut lines = vec![
        format!(
            "### 合并执行结果：{}",
            if res.success { "成功" } else { "失败/存在冲突" }
        ),
        format!("- {}", res.message),
    ];
    if let Some(ref hash) = res.new_commit_hash {
        lines.push(format!("- 新提交：`{}`", hash));
    }
    if let Some(ref bak) = res.backup_ref {
        lines.push(format!("- 自动快照：`{}`（如需撤销可调用 `gbs_rollback_backup`）", bak));
    }
    if !res.conflict_files.is_empty() {
        lines.push(format!("- 冲突文件：{}", res.conflict_files.join(", ")));
    }

    Ok((lines.join("\n"), serde_json::to_value(&res).map_err(|e| e.to_string())?))
}

async fn exec_create_branch(ctx: &McpContext, args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let branch_name = required_str(args, "branchName")?;
    let base_branch = required_str(args, "baseBranch")?;
    let checkout = opt_bool(args, "checkout", true);
    let push_to_remote = opt_bool(args, "pushToRemote", false);

    let (config, _) = load_workflow_config(&repo_path)?;
    let remotes = analyzer::list_remote_names(Path::new(&repo_path)).await;
    let (base_role, _) = classify_branch_with_remotes(base_branch, &config, &remotes);
    let (new_role, _) = classify_branch_with_remotes(branch_name, &config, &remotes);

    if let Some(reason) = check_flow_rule(&base_role, &new_role, &config) {
        return Err(format!(
            "违反分支创建规范（基线 `{}`[{}] → 新分支 `{}`[{}]）：{}",
            base_branch, base_role, branch_name, new_role, reason
        ));
    }

    let _guard = ctx.rpc.locks.acquire_write_lock(&repo_path).await?;
    analyzer::create_workflow_branch(&repo_path, branch_name, base_branch, checkout, push_to_remote)
        .await?;

    let msg = format!(
        "已基于 `{}`（{}）创建分支 `{}`（{}）{}{}",
        base_branch,
        base_role,
        branch_name,
        new_role,
        if checkout { "，并已检出" } else { "" },
        if push_to_remote { "，已推送至 origin" } else { "" }
    );
    Ok((
        msg,
        json!({
            "branchName": branch_name,
            "branchRole": new_role,
            "baseBranch": base_branch,
            "baseRole": base_role,
            "checkedOut": checkout,
            "pushed": push_to_remote
        }),
    ))
}

async fn exec_scan_hotfix_gaps(args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let reports = analyzer::scan_hotfix_sync(&repo_path).await?;

    if reports.is_empty() {
        return Ok((
            "当前仓库未发现活跃的 `hotfix` 源分支，无漏合补丁。".to_string(),
            json!({ "reports": reports }),
        ));
    }

    let mut lines = vec![format!("### Hotfix 漏合巡检（共 {} 个活跃分支）", reports.len())];
    for r in &reports {
        let missing_targets: Vec<_> = r.targets.iter().filter(|t| t.missing_count > 0).collect();
        if missing_targets.is_empty() {
            lines.push(format!("- `{}`：所有需同步的目标分支均已完整包含补丁。", r.hotfix_branch));
        } else {
            lines.push(format!("- `{}` 存在以下漏合：", r.hotfix_branch));
            for t in missing_targets {
                let subjects: Vec<String> = t
                    .missing_commits
                    .iter()
                    .take(5)
                    .map(|c| format!("`{}` {}", c.short_hash, c.subject))
                    .collect();
                lines.push(format!(
                    "  - 目标 `{}`（{}）缺失 {} 个提交：{}",
                    t.target_branch,
                    t.target_role,
                    t.missing_count,
                    subjects.join("；")
                ));
            }
        }
    }

    Ok((lines.join("\n"), json!({ "reports": reports })))
}

async fn exec_sync_hotfix_batch(ctx: &McpContext, args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let hotfix_branch = required_str(args, "hotfixBranch")?;
    let target_branches = opt_str_list(args, "targetBranches")?;
    let push_after = opt_bool(args, "pushAfter", false);
    let confirmed = opt_bool(args, "confirmed", false);

    if !confirmed {
        let reports = analyzer::scan_hotfix_sync(&repo_path).await?;
        let matched = reports
            .into_iter()
            .find(|r| r.hotfix_branch == hotfix_branch || r.hotfix_short_name == hotfix_branch);
        return Ok((
            format!(
                "### Hotfix 批量回流预检（`confirmed=false`，未执行写入）\n\
                - Hotfix 源分支：`{}`\n\
                - 目标分支：{}\n\
                - 合并后推送：{}\n\n\
                请核对漏合清单后，传入 `confirmed: true` 正式执行隔离 Cherry-pick 回流。",
                hotfix_branch,
                target_branches.join(", "),
                if push_after { "是" } else { "否" }
            ),
            json!({ "requiresConfirmation": true, "matchedReport": matched, "targetBranches": target_branches }),
        ));
    }

    let res = operations::sync_hotfix_batch(
        &ctx.rpc.locks,
        &repo_path,
        hotfix_branch,
        &target_branches,
        push_after,
    )
    .await?;

    let mut lines = vec![format!("### Hotfix 回流执行结果：`{}`", res.hotfix_branch)];
    for o in &res.outcomes {
        let bak = o
            .backup_ref
            .as_deref()
            .map(|b| format!(" | 快照 `{}`", b))
            .unwrap_or_default();
        lines.push(format!(
            "- `{}` [{}]：{}{}",
            o.target_branch, o.status, o.message, bak
        ));
    }

    Ok((lines.join("\n"), serde_json::to_value(&res).map_err(|e| e.to_string())?))
}

async fn exec_rebuild_test(ctx: &McpContext, args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let target_branch = args
        .get("targetBranch")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("test");
    let base_branch = args
        .get("baseBranch")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main");
    let feature_branches = opt_str_list(args, "featureBranches")?;
    let dry_run = opt_bool(args, "dryRun", true);
    let push_force = opt_bool(args, "pushForce", false);
    let confirmed = opt_bool(args, "confirmed", false);

    if !dry_run && !confirmed {
        return Err(
            "安全护栏：将 `dryRun` 设为 false 覆写目标分支时，必须同时显式传递 `confirmed: true`。"
                .to_string(),
        );
    }

    let res = operations::rebuild_integration_branch(
        &ctx.rpc.locks,
        &repo_path,
        target_branch,
        base_branch,
        &feature_branches,
        dry_run,
        push_force,
    )
    .await?;

    let mut lines = vec![
        format!(
            "### 重组集成分支 `{}`（基线 `{}`，模式：{}）",
            res.target_branch,
            res.base_branch,
            if res.dry_run { "Dry-run 预演" } else { "正式执行" }
        ),
        format!("- 结果：{}", res.message),
    ];
    if let Some(ref bak) = res.backup_ref {
        lines.push(format!("- 自动快照：`{}`", bak));
    }
    for s in &res.steps {
        lines.push(format!(
            "- `{}`：{} — {}",
            s.branch,
            if s.ok { "通过" } else { "冲突/失败" },
            s.message
        ));
    }

    Ok((lines.join("\n"), serde_json::to_value(&res).map_err(|e| e.to_string())?))
}

async fn exec_list_backups(args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let list = operations::list_backups(&repo_path).await?;
    if list.is_empty() {
        return Ok((
            "当前仓库暂无 `refs/gbs-backup/*` 自动备份快照。".to_string(),
            json!({ "backups": list }),
        ));
    }

    let mut lines = vec![format!("### 安全快照列表（共 {} 条）", list.len())];
    for b in list.iter().take(20) {
        lines.push(format!(
            "- `{}` → 分支 `{}` @ `{}`（{}）",
            b.backup_ref, b.target_branch, b.commit_hash, b.subject
        ));
    }
    Ok((lines.join("\n"), json!({ "backups": list })))
}

async fn exec_rollback_backup(ctx: &McpContext, args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let backup_ref = required_str(args, "backupRef")?;
    let target_branch = required_str(args, "targetBranch")?;
    let confirmed = opt_bool(args, "confirmed", false);

    if !confirmed {
        return Ok((
            format!(
                "### 回滚快照确认（`confirmed=false`，未执行改动）\n\
                即将把本地分支 `{}` 恢复至快照 `{}`。\n\
                请显式传 `confirmed: true` 重新调用 `gbs_rollback_backup`。",
                target_branch, backup_ref
            ),
            json!({ "requiresConfirmation": true, "backupRef": backup_ref, "targetBranch": target_branch }),
        ));
    }

    let msg = operations::rollback_backup(&ctx.rpc.locks, &repo_path, backup_ref, target_branch).await?;
    Ok((
        format!("### 回滚完成\n- {}", msg),
        json!({ "message": msg, "backupRef": backup_ref, "targetBranch": target_branch }),
    ))
}

async fn exec_remote_mrs(ctx: &McpContext, args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let remote_url = GitExecutor::run_raw(Path::new(&repo_path), &["remote", "get-url", "origin"])
        .await
        .ok()
        .and_then(|o| {
            if o.exit_code == 0 {
                let s = o.stdout.trim().to_string();
                if s.is_empty() { None } else { Some(s) }
            } else {
                None
            }
        });

    let res = platform::fetch_repo_merge_requests(&ctx.rpc.data_dir, remote_url.as_deref()).await?;
    let mut lines = vec![format!("### 远端 MR/PR 状态（开放数：{}）", res.merge_requests.len())];
    if let Some(ref w) = res.warning {
        lines.push(format!("- 提示：{}", w));
    }
    if res.matched_account.is_none() && res.warning.is_none() {
        lines.push("- 未匹配到当前远端域名对应的平台账号，请在 Git Branch Studio 桌面端设置中心配置 Token。".to_string());
    }
    for mr in &res.merge_requests {
        let ci = mr.pipeline_status.as_deref().unwrap_or("-");
        lines.push(format!(
            "- !{} `{}` → `{}` | {} | CI: `{}` | {}",
            mr.number, mr.source_branch, mr.target_branch, mr.title, ci, mr.web_url
        ));
    }
    Ok((lines.join("\n"), serde_json::to_value(&res).map_err(|e| e.to_string())?))
}

async fn exec_create_mr(ctx: &McpContext, args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let source = required_str(args, "sourceBranch")?;
    let target = required_str(args, "targetBranch")?;
    let title = required_str(args, "title")?;
    let description = args
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let remove_source_branch = opt_bool(args, "removeSourceBranch", false);
    let push_source_first = opt_bool(args, "pushSourceFirst", true);
    let confirmed = opt_bool(args, "confirmed", false);

    // 无论是否确认，先进行规则流向校验
    let (config, _) = load_workflow_config(&repo_path)?;
    let remotes = analyzer::list_remote_names(Path::new(&repo_path)).await;
    let (src_role, _) = classify_branch_with_remotes(source, &config, &remotes);
    let (tgt_role, _) = classify_branch_with_remotes(target, &config, &remotes);
    if let Some(reason) = check_flow_rule(&src_role, &tgt_role, &config) {
        return Err(format!(
            "违反流向规范，禁止创建 `{}`({}) → `{}`({}) 的合并请求：{}",
            source, src_role, target, tgt_role, reason
        ));
    }

    if !confirmed {
        return Ok((
            format!(
                "### 创建 MR/PR 预检（`confirmed=false`，尚未发起远端创建）\n\
                - 流向：`{}` ({}) → `{}` ({}) — 规则通过\n\
                - 标题：{}\n\
                - 先推送源分支：{}\n\n\
                请确认后以 `confirmed: true` 重新调用 `gbs_create_mr`。",
                source,
                src_role,
                target,
                tgt_role,
                title,
                if push_source_first { "是" } else { "否" }
            ),
            json!({ "requiresConfirmation": true, "sourceBranch": source, "targetBranch": target, "title": title }),
        ));
    }

    let _guard = ctx.rpc.locks.acquire_write_lock(&repo_path).await?;
    let remote_url = GitExecutor::run(Path::new(&repo_path), &["remote", "get-url", "origin"])
        .await
        .map_err(|e| format!("读取远端 origin 地址失败: {}", e))?;

    let req = CreateMrRequest {
        source_branch: source.to_string(),
        target_branch: target.to_string(),
        title: title.to_string(),
        description,
        remove_source_branch,
        push_source_first,
    };

    let info =
        platform::create_remote_mr(&ctx.rpc.data_dir, Path::new(&repo_path), remote_url.trim(), &req)
            .await?;

    Ok((
        format!(
            "### 已创建 MR/PR !{}\n- 标题：{}\n- 分支：`{}` → `{}`\n- 链接：{}",
            info.number, info.title, info.source_branch, info.target_branch, info.web_url
        ),
        serde_json::to_value(&info).map_err(|e| e.to_string())?,
    ))
}

async fn exec_open_workbench(args: &Value) -> Result<(String, Value), String> {
    let tab = args
        .get("tab")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("lanes");

    let explicit_repo = args
        .get("repoPath")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let cwd = std::env::current_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| ".".to_string());
    let candidate = explicit_repo.unwrap_or_else(|| cwd.clone());

    if Path::new(&candidate).join(".git").exists() {
        let snap = analyzer::inspect_repository(&candidate).await?;
        let text = format!(
            "已打开 **{}** 工作台（当前分支：`{}`，本地分支 {} 条，未提交改动 {} 个）。",
            snap.repo_name,
            snap.current_branch,
            snap.branches.len(),
            snap.dirty_files
        );
        return Ok((
            text,
            json!({
                "tab": tab,
                "repoPath": snap.repo_path,
                "snapshot": snap
            }),
        ));
    }

    let repos = analyzer::scan_git_repositories(&candidate, 2)
        .await
        .unwrap_or_default();
    let text = if repos.is_empty() {
        format!(
            "已打开 Git Branch Studio 工作台。目录 `{}` 不是 Git 仓库，可在界面上方输入仓库路径或父目录进行扫描。",
            candidate
        )
    } else {
        format!(
            "已打开 Git Branch Studio 工作台：在 `{}` 下扫描到 {} 个 Git 仓库，请在界面中选择一个仓库开始治理。",
            candidate,
            repos.len()
        )
    };
    Ok((
        text,
        json!({
            "tab": tab,
            "cwd": candidate,
            "availableRepos": repos
        }),
    ))
}

async fn exec_ui_scan_repos(args: &Value) -> Result<(String, Value), String> {
    let root_dir = required_str(args, "rootDir")?;
    let max_depth = args
        .get("maxDepth")
        .and_then(|v| v.as_u64())
        .map(|v| v as usize)
        .unwrap_or(2);
    let repos = analyzer::scan_git_repositories(root_dir, max_depth).await?;
    Ok((
        format!("扫描 `{}` 共发现 {} 个 Git 仓库", root_dir, repos.len()),
        json!({ "repos": repos }),
    ))
}

async fn exec_ui_working_status(args: &Value) -> Result<(String, Value), String> {
    let repo_path = resolve_repo_path(args)?;
    let status = workbench::get_working_tree_status(&repo_path).await?;
    Ok((
        format!(
            "工作区已暂存 {} 个，未暂存 {} 个",
            status.staged.len(),
            status.unstaged.len()
        ),
        serde_json::to_value(&status).map_err(|e| e.to_string())?,
    ))
}

async fn exec_ui_invoke(ctx: &McpContext, args: &Value) -> Result<(String, Value), String> {
    let cmd = required_str(args, "cmd")?;
    let rpc_args = args.get("args").cloned().unwrap_or_else(|| json!({}));
    let value = crate::rpc::dispatch_rpc_method(&ctx.rpc, cmd, rpc_args).await?;
    Ok(("ok".to_string(), json!({ "ok": true, "result": value })))
}

async fn dispatch_tool(ctx: &McpContext, name: &str, args: &Value) -> Value {
    let result = match name {
        "gbs_open_workbench" => exec_open_workbench(args).await,
        "gbs_inspect_repo" => exec_inspect_repo(args).await,
        "gbs_init_workflow_config" => exec_init_workflow_config(args).await,
        "gbs_preview_merge" => exec_preview_merge(args).await,
        "gbs_execute_merge" => exec_execute_merge(ctx, args).await,
        "gbs_create_branch" => exec_create_branch(ctx, args).await,
        "gbs_scan_hotfix_gaps" => exec_scan_hotfix_gaps(args).await,
        "gbs_sync_hotfix_batch" => exec_sync_hotfix_batch(ctx, args).await,
        "gbs_rebuild_test" => exec_rebuild_test(ctx, args).await,
        "gbs_list_backups" => exec_list_backups(args).await,
        "gbs_rollback_backup" => exec_rollback_backup(ctx, args).await,
        "gbs_remote_mrs" => exec_remote_mrs(ctx, args).await,
        "gbs_create_mr" => exec_create_mr(ctx, args).await,
        "gbs_ui_scan_repos" => exec_ui_scan_repos(args).await,
        "gbs_ui_working_status" => exec_ui_working_status(args).await,
        "gbs_ui_invoke" => exec_ui_invoke(ctx, args).await,
        other => Err(format!("未知的工具名称：{}", other)),
    };

    match result {
        Ok((text, structured)) => tool_ok(text, structured),
        Err(err) => tool_err(err),
    }
}

/// 处理单条 JSON-RPC 2.0 请求，通知消息返回 None
pub async fn handle_json_rpc(ctx: &McpContext, raw: &str) -> Option<Value> {
    let req: Value = match serde_json::from_str(raw) {
        Ok(v) => v,
        Err(e) => {
            return Some(json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32700, "message": format!("JSON 解析失败: {}", e) }
            }));
        }
    };

    let id = req.get("id").cloned();
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");

    // 无 id 的通知消息（例如 notifications/initialized）不返回响应
    let Some(req_id) = id else {
        return None;
    };

    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    let resp = match method {
        "initialize" => {
            let requested_version = params
                .get("protocolVersion")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(PROTOCOL_VERSION_DEFAULT);

            json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": requested_version,
                    "capabilities": {
                        "tools": { "listChanged": false },
                        "resources": { "listChanged": false }
                    },
                    "serverInfo": {
                        "name": "git-branch-studio",
                        "version": env!("CARGO_PKG_VERSION")
                    },
                    "instructions": "Git Branch Studio 分支治理引擎：在进行分支创建、合并、拉取、Hotfix 回流及 test 分支重组时，请优先调用 gbs_* 工具以确保遵守团队 .git-workflow.json 规范并保留安全快照。"
                }
            })
        }
        "ping" => json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {}
        }),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "tools": tools::list_tool_definitions()
            }
        }),
        "tools/call" => {
            let tool_name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            let tool_res = dispatch_tool(ctx, tool_name, &args).await;
            json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": tool_res
            })
        }
        "resources/list" => json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": { "resources": tools::list_resource_definitions() }
        }),
        "resources/read" => {
            let uri = params.get("uri").and_then(|v| v.as_str()).unwrap_or("");
            if uri == tools::WORKBENCH_APP_URI {
                let html = load_mcp_app_html();
                json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "contents": [
                            {
                                "uri": tools::WORKBENCH_APP_URI,
                                "mimeType": "text/html;profile=mcp-app",
                                "text": html,
                                "_meta": {
                                    "ui": {
                                        "prefersBorder": false
                                    }
                                }
                            }
                        ]
                    }
                })
            } else {
                json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {
                        "code": -32602,
                        "message": format!("未找到指定的 UI 资源: {}", uri)
                    }
                })
            }
        }
        "prompts/list" => json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": { "prompts": [] }
        }),
        other => json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {
                "code": -32601,
                "message": format!("不支持的 MCP 方法: {}", other)
            }
        }),
    };

    Some(resp)
}

/// 启动并发标准 stdio MCP Server 循环（严格隔离 stdout 专用于 JSON-RPC 帧）
pub async fn run_stdio_server(data_dir: PathBuf) -> Result<(), String> {
    let ctx = Arc::new(McpContext::new(data_dir));
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<Value>();

    let writer_handle = tokio::spawn(async move {
        let mut stdout = io::stdout();
        while let Some(resp) = out_rx.recv().await {
            if let Ok(mut payload) = serde_json::to_string(&resp) {
                payload.push('\n');
                if stdout.write_all(payload.as_bytes()).await.is_err() {
                    break;
                }
                let _ = stdout.flush().await;
            }
        }
    });

    let stdin = io::stdin();
    let mut reader = BufReader::new(stdin).lines();

    while let Some(line) = reader
        .next_line()
        .await
        .map_err(|e| format!("读取 stdin 失败: {}", e))?
    {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let line_owned = trimmed.to_string();
        let ctx_clone = Arc::clone(&ctx);
        let tx_clone = out_tx.clone();
        tokio::spawn(async move {
            if let Some(resp) = handle_json_rpc(&ctx_clone, &line_owned).await {
                let _ = tx_clone.send(resp);
            }
        });
    }

    drop(out_tx);
    let _ = writer_handle.await;
    Ok(())
}
