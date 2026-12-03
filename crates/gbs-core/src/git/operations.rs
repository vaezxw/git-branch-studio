use crate::git::analyzer::list_remote_names;
use crate::git::executor::GitExecutor;
use crate::git::worktree::{
    apply_branch_oid, unsanitize_branch_from_backup, RepoLockRegistry, TempWorktree,
};
use crate::workflow::config::load_workflow_config;
use crate::workflow::rules::{
    check_flow_rule, classify_branch, classify_branch_with_remotes, strip_known_remote_prefix,
    strip_remote_prefix,
};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeExecuteResult {
    pub success: bool,
    pub source_branch: String,
    pub target_branch: String,
    pub new_commit_hash: Option<String>,
    pub backup_ref: Option<String>,
    pub pushed: bool,
    pub conflict_files: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebuildStepResult {
    pub branch: String,
    pub ok: bool,
    pub conflict_files: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebuildTestResult {
    pub success: bool,
    pub dry_run: bool,
    pub target_branch: String,
    pub base_branch: String,
    pub new_commit_hash: Option<String>,
    pub backup_ref: Option<String>,
    pub pushed: bool,
    pub steps: Vec<RebuildStepResult>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotfixTargetSyncOutcome {
    pub target_branch: String,
    /// "synced" | "skipped" | "conflict" | "error"
    pub status: String,
    pub applied_count: usize,
    pub conflict_files: Vec<String>,
    pub backup_ref: Option<String>,
    pub pushed: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchHotfixSyncResult {
    pub hotfix_branch: String,
    pub outcomes: Vec<HotfixTargetSyncOutcome>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSnapshot {
    pub backup_ref: String,
    pub target_branch: String,
    pub commit_hash: String,
    pub timestamp: i64,
    pub subject: String,
}

pub async fn collect_unmerged_files<P: AsRef<Path>>(wt_path: P) -> Vec<String> {
    GitExecutor::run_raw(
        wt_path.as_ref(),
        &["diff", "--name-only", "--diff-filter=U"],
    )
    .await
    .ok()
    .filter(|o| o.exit_code == 0)
    .map(|o| {
        o.stdout
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect()
    })
    .unwrap_or_default()
}

pub async fn push_branch(
    repo_path: &Path,
    branch_name: &str,
    force_with_lease: bool,
) -> Result<(), String> {
    let mut args = vec!["push"];
    if force_with_lease {
        args.push("--force-with-lease");
    }
    args.push("origin");
    args.push(branch_name);

    GitExecutor::run(repo_path, &args)
        .await
        .map_err(|e| format!("推送到远端 origin/{} 失败: {}", branch_name, e))?;
    Ok(())
}

/// 在隔离 Worktree 中执行合并，成功则原子更新目标分支并留存备份
pub async fn execute_merge(
    locks: &RepoLockRegistry,
    raw_path: &str,
    source_branch: &str,
    target_branch: &str,
    no_ff: bool,
    push_after: bool,
) -> Result<MergeExecuteResult, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;

    let repo_path = Path::new(raw_path);
    let (config, _) = load_workflow_config(repo_path)?;
    let known_remotes = list_remote_names(repo_path).await;
    let (source_role, _) = classify_branch_with_remotes(source_branch, &config, &known_remotes);
    let (target_role, _) = classify_branch_with_remotes(target_branch, &config, &known_remotes);

    if let Some(reason) = check_flow_rule(&source_role, &target_role, &config) {
        return Err(format!("违反分支治理规范，禁止执行合并: {}", reason));
    }

    let local_target = strip_known_remote_prefix(target_branch, &known_remotes).to_string();
    if local_target != target_branch {
        return Err(format!(
            "目标分支 `{}` 为纯远端引用，请先检出为本地分支 `{}` 后再合并。",
            target_branch, local_target
        ));
    }

    let wt = TempWorktree::create(repo_path, &local_target).await?;

    let merge_msg = format!("Merge branch '{}' into {}", source_branch, local_target);
    let mut args = vec!["merge"];
    if no_ff {
        args.push("--no-ff");
    }
    args.push("-m");
    args.push(&merge_msg);
    args.push(source_branch);

    let out = GitExecutor::run_raw(&wt.worktree_path, &args)
        .await
        .map_err(|e| e.to_string())?;

    if out.exit_code != 0 {
        let conflicts = collect_unmerged_files(&wt.worktree_path).await;
        let _ = GitExecutor::run_raw(&wt.worktree_path, &["merge", "--abort"]).await;
        wt.cleanup().await;

        return Ok(MergeExecuteResult {
            success: false,
            source_branch: source_branch.to_string(),
            target_branch: local_target,
            new_commit_hash: None,
            backup_ref: None,
            pushed: false,
            conflict_files: conflicts,
            message: if out.stderr.trim().is_empty() {
                "合并发生冲突，已安全中止且未改动原分支".to_string()
            } else {
                format!("合并未完成: {}", out.stderr.trim())
            },
        });
    }

    let new_oid = wt.head_oid().await?;
    wt.cleanup().await;

    let backup_ref = apply_branch_oid(repo_path, &local_target, &new_oid).await?;

    let mut pushed = false;
    let mut msg = format!("已成功将 {} 合并入 {}", source_branch, local_target);
    if push_after {
        push_branch(repo_path, &local_target, false).await?;
        pushed = true;
        msg.push_str(" 并推送到 origin");
    }

    Ok(MergeExecuteResult {
        success: true,
        source_branch: source_branch.to_string(),
        target_branch: local_target,
        new_commit_hash: Some(new_oid),
        backup_ref,
        pushed,
        conflict_files: Vec::new(),
        message: msg,
    })
}

/// 一键安全重组测试分支（支持 Dry-run 预演与实际重建 + 自动备份）
pub async fn rebuild_integration_branch(
    locks: &RepoLockRegistry,
    raw_path: &str,
    target_branch: &str,
    base_branch: &str,
    feature_branches: &[String],
    dry_run: bool,
    push_force: bool,
) -> Result<RebuildTestResult, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;

    let repo_path = Path::new(raw_path);
    let (config, _) = load_workflow_config(repo_path)?;
    let local_target = strip_remote_prefix(target_branch).trim().to_string();
    if local_target.is_empty() {
        return Err("目标集成分支名不能为空".to_string());
    }

    let (target_role, is_protected) = classify_branch(&local_target, &config);
    if is_protected || target_role == "production" || target_role == "release" {
        return Err(format!(
            "目标分支 `{}` 属于受保护或发布基线 ({})，禁止执行覆盖式重建！仅允许重建 test 等集成测试分支。",
            local_target, target_role
        ));
    }

    let wt = TempWorktree::create(repo_path, base_branch).await?;
    let mut steps = Vec::new();
    let mut failed = false;

    for feat in feature_branches {
        let msg = format!("Merge '{}' into rebuilt '{}'", feat, local_target);
        let out = GitExecutor::run_raw(
            &wt.worktree_path,
            &["merge", "--no-ff", "-m", &msg, feat],
        )
        .await
        .map_err(|e| e.to_string())?;

        if out.exit_code == 0 {
            steps.push(RebuildStepResult {
                branch: feat.clone(),
                ok: true,
                conflict_files: Vec::new(),
                message: "合入成功".to_string(),
            });
        } else {
            let conflicts = collect_unmerged_files(&wt.worktree_path).await;
            let _ = GitExecutor::run_raw(&wt.worktree_path, &["merge", "--abort"]).await;
            let detail = if conflicts.is_empty() {
                out.stderr.trim().to_string()
            } else {
                format!("存在 {} 个冲突文件", conflicts.len())
            };
            steps.push(RebuildStepResult {
                branch: feat.clone(),
                ok: false,
                conflict_files: conflicts,
                message: detail,
            });
            failed = true;
            break;
        }
    }

    if failed {
        wt.cleanup().await;
        return Ok(RebuildTestResult {
            success: false,
            dry_run,
            target_branch: local_target,
            base_branch: base_branch.to_string(),
            new_commit_hash: None,
            backup_ref: None,
            pushed: false,
            steps,
            message: "按顺序重建过程中检测到冲突，已中止并保持原分支不变。请调整合入分支列表或顺序后重试。".to_string(),
        });
    }

    let new_oid = wt.head_oid().await?;
    wt.cleanup().await;

    if dry_run {
        return Ok(RebuildTestResult {
            success: true,
            dry_run: true,
            target_branch: local_target,
            base_branch: base_branch.to_string(),
            new_commit_hash: Some(new_oid),
            backup_ref: None,
            pushed: false,
            steps,
            message: format!(
                "预演通过！基于 {} 顺序合入 {} 个分支均无冲突。",
                base_branch,
                feature_branches.len()
            ),
        });
    }

    let backup_ref = apply_branch_oid(repo_path, &local_target, &new_oid).await?;
    let mut pushed = false;
    let mut msg = format!(
        "已基于 {} 成功重建 `{}`（共合入 {} 个分支）",
        base_branch,
        local_target,
        feature_branches.len()
    );

    if push_force {
        push_branch(repo_path, &local_target, true).await?;
        pushed = true;
        msg.push_str("，并已 --force-with-lease 推送至 origin");
    }

    Ok(RebuildTestResult {
        success: true,
        dry_run: false,
        target_branch: local_target,
        base_branch: base_branch.to_string(),
        new_commit_hash: Some(new_oid),
        backup_ref,
        pushed,
        steps,
        message: msg,
    })
}

/// 批量将 Hotfix 缺失提交按时间正序 Cherry-pick 回流到多个目标分支
pub async fn sync_hotfix_batch(
    locks: &RepoLockRegistry,
    raw_path: &str,
    hotfix_branch: &str,
    target_branches: &[String],
    push_after: bool,
) -> Result<BatchHotfixSyncResult, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;

    let repo_path = Path::new(raw_path);
    let mut outcomes = Vec::new();

    for target in target_branches {
        if target.starts_with("origin/") {
            outcomes.push(HotfixTargetSyncOutcome {
                target_branch: target.clone(),
                status: "error".to_string(),
                applied_count: 0,
                conflict_files: Vec::new(),
                backup_ref: None,
                pushed: false,
                message: "纯远端分支无法直接本地 cherry-pick，请先检出对应本地分支".to_string(),
            });
            continue;
        }

        let range = format!("{}...{}", target, hotfix_branch);
        let log_out = GitExecutor::run_raw(
            repo_path,
            &[
                "log",
                "--no-merges",
                "--cherry-pick",
                "--right-only",
                "--reverse",
                "--format=%H",
                &range,
            ],
        )
        .await
        .map_err(|e| e.to_string())?;

        if log_out.exit_code != 0 {
            outcomes.push(HotfixTargetSyncOutcome {
                target_branch: target.clone(),
                status: "error".to_string(),
                applied_count: 0,
                conflict_files: Vec::new(),
                backup_ref: None,
                pushed: false,
                message: log_out.stderr.trim().to_string(),
            });
            continue;
        }

        let commits: Vec<String> = log_out
            .stdout
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();

        if commits.is_empty() {
            outcomes.push(HotfixTargetSyncOutcome {
                target_branch: target.clone(),
                status: "skipped".to_string(),
                applied_count: 0,
                conflict_files: Vec::new(),
                backup_ref: None,
                pushed: false,
                message: "已包含全部补丁，无需回流".to_string(),
            });
            continue;
        }

        let wt = match TempWorktree::create(repo_path, target).await {
            Ok(w) => w,
            Err(e) => {
                outcomes.push(HotfixTargetSyncOutcome {
                    target_branch: target.clone(),
                    status: "error".to_string(),
                    applied_count: 0,
                    conflict_files: Vec::new(),
                    backup_ref: None,
                    pushed: false,
                    message: e,
                });
                continue;
            }
        };

        let mut cp_args = vec!["cherry-pick"];
        for c in &commits {
            cp_args.push(c.as_str());
        }

        let cp_out = GitExecutor::run_raw(&wt.worktree_path, &cp_args)
            .await
            .map_err(|e| e.to_string())?;

        if cp_out.exit_code != 0 {
            let conflicts = collect_unmerged_files(&wt.worktree_path).await;
            let _ = GitExecutor::run_raw(&wt.worktree_path, &["cherry-pick", "--abort"]).await;
            wt.cleanup().await;

            outcomes.push(HotfixTargetSyncOutcome {
                target_branch: target.clone(),
                status: "conflict".to_string(),
                applied_count: 0,
                conflict_files: conflicts,
                backup_ref: None,
                pushed: false,
                message: if cp_out.stderr.trim().is_empty() {
                    "Cherry-pick 发生代码冲突，已回滚当前分支状态".to_string()
                } else {
                    cp_out.stderr.trim().to_string()
                },
            });
            continue;
        }

        let new_oid = wt.head_oid().await?;
        wt.cleanup().await;

        match apply_branch_oid(repo_path, target, &new_oid).await {
            Ok(backup_ref) => {
                let mut pushed = false;
                let mut msg = format!("成功回流 {} 个提交", commits.len());
                if push_after {
                    match push_branch(repo_path, target, false).await {
                        Ok(()) => {
                            pushed = true;
                            msg.push_str(" 并推送到 origin");
                        }
                        Err(push_err) => {
                            msg.push_str(&format!("（本地已更新，但推送失败: {}）", push_err));
                        }
                    }
                }
                outcomes.push(HotfixTargetSyncOutcome {
                    target_branch: target.clone(),
                    status: "synced".to_string(),
                    applied_count: commits.len(),
                    conflict_files: Vec::new(),
                    backup_ref,
                    pushed,
                    message: msg,
                });
            }
            Err(err) => {
                outcomes.push(HotfixTargetSyncOutcome {
                    target_branch: target.clone(),
                    status: "error".to_string(),
                    applied_count: 0,
                    conflict_files: Vec::new(),
                    backup_ref: None,
                    pushed: false,
                    message: err,
                });
            }
        }
    }

    Ok(BatchHotfixSyncResult {
        hotfix_branch: hotfix_branch.to_string(),
        outcomes,
    })
}

/// 列出仓库内所有的 refs/gbs-backup/* 快照
pub async fn list_backups(raw_path: &str) -> Result<Vec<BackupSnapshot>, String> {
    let repo_path = Path::new(raw_path);
    let out = GitExecutor::run_raw(
        repo_path,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname)%09%(objectname:short)%09%(subject)",
            "refs/gbs-backup",
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    if out.exit_code != 0 {
        return Ok(Vec::new());
    }

    let mut list = Vec::new();
    for line in out.stdout.lines() {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 3 {
            continue;
        }
        let backup_ref = cols[0].trim().to_string();
        let trimmed = backup_ref.strip_prefix("refs/gbs-backup/").unwrap_or(&backup_ref);
        let parts: Vec<&str> = trimmed.rsplitn(2, '/').collect();
        if parts.len() != 2 {
            continue;
        }
        let timestamp = parts[0].parse::<i64>().unwrap_or(0);
        let target_branch = unsanitize_branch_from_backup(parts[1]);

        list.push(BackupSnapshot {
            backup_ref,
            target_branch,
            commit_hash: cols[1].trim().to_string(),
            timestamp,
            subject: cols[2].trim().to_string(),
        });
    }

    list.sort_by_key(|a| std::cmp::Reverse(a.timestamp));
    Ok(list)
}

/// 将指定分支回滚到某次操作前自动保存的备份快照
pub async fn rollback_backup(
    locks: &RepoLockRegistry,
    raw_path: &str,
    backup_ref: &str,
    target_branch: &str,
) -> Result<String, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;

    let repo_path = Path::new(raw_path);
    let oid_out = GitExecutor::run(repo_path, &["rev-parse", "--verify", backup_ref])
        .await
        .map_err(|e| format!("找不到备份引用 {}: {}", backup_ref, e))?;
    let target_oid = oid_out.trim();

    apply_branch_oid(repo_path, target_branch, target_oid).await?;
    Ok(format!(
        "已将分支 `{}` 回滚至快照 {} ({})",
        target_branch,
        &target_oid[..target_oid.len().min(7)],
        backup_ref
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchRepoOpItem {
    pub repo_path: String,
    pub repo_name: String,
    pub ok: bool,
    pub message: String,
}

/// 批量对多个仓库执行 git fetch --all --prune
pub async fn batch_fetch_repositories(
    locks: &RepoLockRegistry,
    repo_paths: &[String],
) -> Vec<BatchRepoOpItem> {
    let mut results = Vec::new();
    for raw_path in repo_paths {
        let path = Path::new(raw_path);
        let repo_name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| raw_path.clone());

        let _guard = match locks.acquire_write_lock(raw_path).await {
            Ok(g) => g,
            Err(e) => {
                results.push(BatchRepoOpItem {
                    repo_path: raw_path.clone(),
                    repo_name,
                    ok: false,
                    message: e,
                });
                continue;
            }
        };

        match GitExecutor::run(path, &["fetch", "--all", "--prune"]).await {
            Ok(_) => results.push(BatchRepoOpItem {
                repo_path: raw_path.clone(),
                repo_name,
                ok: true,
                message: "Fetch 同步成功".to_string(),
            }),
            Err(e) => results.push(BatchRepoOpItem {
                repo_path: raw_path.clone(),
                repo_name,
                ok: false,
                message: e.to_string(),
            }),
        }
    }
    results
}

async fn resolve_default_base_branch(repo_path: &Path) -> String {
    for candidate in ["main", "master"] {
        let full_ref = format!("refs/heads/{}", candidate);
        if let Ok(o) = GitExecutor::run_raw(repo_path, &["show-ref", "--verify", "--quiet", &full_ref]).await {
            if o.exit_code == 0 {
                return candidate.to_string();
            }
        }
    }
    "HEAD".to_string()
}

/// 跨多仓库联动切出同名分支（适合前后端联调共同开启同一需求分支）
pub async fn batch_create_branch(
    locks: &RepoLockRegistry,
    repo_paths: &[String],
    branch_name: &str,
    base_branch_override: Option<&str>,
    checkout: bool,
    push_to_remote: bool,
) -> Vec<BatchRepoOpItem> {
    let trimmed = branch_name.trim();
    let mut results = Vec::new();

    for raw_path in repo_paths {
        let path = Path::new(raw_path);
        let repo_name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| raw_path.clone());

        if trimmed.is_empty() || trimmed.contains(char::is_whitespace) {
            results.push(BatchRepoOpItem {
                repo_path: raw_path.clone(),
                repo_name,
                ok: false,
                message: "分支名不能为空或含空格".to_string(),
            });
            continue;
        }

        let _guard = match locks.acquire_write_lock(raw_path).await {
            Ok(g) => g,
            Err(e) => {
                results.push(BatchRepoOpItem {
                    repo_path: raw_path.clone(),
                    repo_name,
                    ok: false,
                    message: e,
                });
                continue;
            }
        };

        let base = match base_branch_override {
            Some(b) if !b.trim().is_empty() => b.trim().to_string(),
            _ => resolve_default_base_branch(path).await,
        };

        let create_res = if checkout {
            GitExecutor::run(path, &["checkout", "-b", trimmed, &base]).await
        } else {
            GitExecutor::run(path, &["branch", trimmed, &base]).await
        };

        if let Err(e) = create_res {
            results.push(BatchRepoOpItem {
                repo_path: raw_path.clone(),
                repo_name,
                ok: false,
                message: format!("基于 {} 建分支失败: {}", base, e),
            });
            continue;
        }

        if push_to_remote {
            if let Err(e) = GitExecutor::run(path, &["push", "-u", "origin", trimmed]).await {
                results.push(BatchRepoOpItem {
                    repo_path: raw_path.clone(),
                    repo_name,
                    ok: false,
                    message: format!("本地已建，推送 origin 失败: {}", e),
                });
                continue;
            }
        }

        results.push(BatchRepoOpItem {
            repo_path: raw_path.clone(),
            repo_name,
            ok: true,
            message: format!(
                "已基于 {} 创建 {}{}",
                base,
                trimmed,
                if push_to_remote { " 并推送" } else { "" }
            ),
        });
    }

    results
}
