use crate::git::analyzer::{
    self, CommitItem, HotfixSyncReport, MergePreviewResult, RepoSnapshot, ScannedRepoItem,
};
use crate::git::executor::GitExecutor;
use crate::git::operations::{
    self, BackupSnapshot, BatchHotfixSyncResult, BatchRepoOpItem, MergeExecuteResult,
    RebuildTestResult,
};
use crate::git::workbench::{
    self, CommitDetail, CommitGraphResponse, FileDiffView, PullBranchOptions, PullBranchResult,
    WorkingTreeStatus,
};
use crate::git::worktree::RepoLockRegistry;
use crate::platform::{
    self, CreateMrRequest, MergeRequestInfo, PlatformAccount, RemoteMrSyncResult,
    SaveAccountPayload,
};
use crate::watcher::RepoWatcherState;
use crate::workflow::config::{load_workflow_config, save_workflow_config};
use std::path::Path;
use tauri::{AppHandle, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[tauri::command]
pub async fn open_repository(
    app: AppHandle,
    watcher: State<'_, RepoWatcherState>,
    repo_path: String,
) -> Result<RepoSnapshot, String> {
    let snapshot = analyzer::inspect_repository(&repo_path).await?;
    watcher.watch_repo(&app, &snapshot.repo_path);
    Ok(snapshot)
}

#[tauri::command]
pub async fn init_workflow_config(repo_path: String) -> Result<String, String> {
    let (config, _) = load_workflow_config(&repo_path)?;
    save_workflow_config(&repo_path, &config)
}

#[tauri::command]
pub async fn preview_merge(
    repo_path: String,
    source_branch: String,
    target_branch: String,
) -> Result<MergePreviewResult, String> {
    analyzer::preview_merge(&repo_path, &source_branch, &target_branch).await
}

#[tauri::command]
pub async fn get_branch_commits(
    repo_path: String,
    branch: String,
    base_branch: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<CommitItem>, String> {
    analyzer::list_branch_commits(&repo_path, &branch, base_branch.as_deref(), limit.unwrap_or(50))
        .await
}

#[tauri::command]
pub async fn scan_hotfix_sync(repo_path: String) -> Result<Vec<HotfixSyncReport>, String> {
    analyzer::scan_hotfix_sync(&repo_path).await
}

#[tauri::command]
pub async fn create_workflow_branch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    branch_name: String,
    base_branch: String,
    checkout: bool,
    push_to_remote: bool,
) -> Result<(), String> {
    let mutex = locks.lock_for(&repo_path).await;
    let _guard = mutex.lock().await;
    analyzer::create_workflow_branch(&repo_path, &branch_name, &base_branch, checkout, push_to_remote)
        .await
}

#[tauri::command]
pub async fn push_branch_to_remote(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    branch_name: String,
) -> Result<(), String> {
    let mutex = locks.lock_for(&repo_path).await;
    let _guard = mutex.lock().await;
    GitExecutor::run(Path::new(&repo_path), &["push", "-u", "origin", branch_name.trim()])
        .await
        .map_err(|e| format!("推送分支 `{}` 到 origin 失败: {}", branch_name, e))?;
    Ok(())
}

#[tauri::command]
pub async fn fetch_remote(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    remote_name: Option<String>,
) -> Result<String, String> {
    let mutex = locks.lock_for(&repo_path).await;
    let _guard = mutex.lock().await;
    analyzer::fetch_remote(&repo_path, remote_name.as_deref()).await
}

#[tauri::command]
pub async fn execute_merge(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    source_branch: String,
    target_branch: String,
    no_ff: bool,
    push_after: bool,
) -> Result<MergeExecuteResult, String> {
    operations::execute_merge(
        &locks,
        &repo_path,
        &source_branch,
        &target_branch,
        no_ff,
        push_after,
    )
    .await
}

#[tauri::command]
pub async fn rebuild_integration_branch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    target_branch: String,
    base_branch: String,
    feature_branches: Vec<String>,
    dry_run: bool,
    push_force: bool,
) -> Result<RebuildTestResult, String> {
    operations::rebuild_integration_branch(
        &locks,
        &repo_path,
        &target_branch,
        &base_branch,
        &feature_branches,
        dry_run,
        push_force,
    )
    .await
}

#[tauri::command]
pub async fn sync_hotfix_batch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    hotfix_branch: String,
    target_branches: Vec<String>,
    push_after: bool,
) -> Result<BatchHotfixSyncResult, String> {
    operations::sync_hotfix_batch(
        &locks,
        &repo_path,
        &hotfix_branch,
        &target_branches,
        push_after,
    )
    .await
}

#[tauri::command]
pub async fn list_backups(repo_path: String) -> Result<Vec<BackupSnapshot>, String> {
    operations::list_backups(&repo_path).await
}

#[tauri::command]
pub async fn rollback_backup(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    backup_ref: String,
    target_branch: String,
) -> Result<String, String> {
    operations::rollback_backup(&locks, &repo_path, &backup_ref, &target_branch).await
}

#[tauri::command]
pub async fn list_platform_accounts(app: AppHandle) -> Result<Vec<PlatformAccount>, String> {
    platform::load_accounts(&app)
}

#[tauri::command]
pub async fn save_platform_account(
    app: AppHandle,
    payload: SaveAccountPayload,
) -> Result<PlatformAccount, String> {
    platform::save_account(&app, payload).await
}

#[tauri::command]
pub async fn delete_platform_account(app: AppHandle, account_id: String) -> Result<(), String> {
    platform::remove_account(&app, &account_id)
}

#[tauri::command]
pub async fn fetch_remote_mrs(
    app: AppHandle,
    repo_path: String,
) -> Result<RemoteMrSyncResult, String> {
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

    platform::fetch_repo_merge_requests(&app, remote_url.as_deref()).await
}

#[tauri::command]
pub async fn create_remote_mr(
    app: AppHandle,
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    request: CreateMrRequest,
) -> Result<MergeRequestInfo, String> {
    let mutex = locks.lock_for(&repo_path).await;
    let _guard = mutex.lock().await;

    let remote_url = GitExecutor::run(Path::new(&repo_path), &["remote", "get-url", "origin"])
        .await
        .map_err(|e| format!("读取远端 origin 地址失败: {}", e))?;

    platform::create_remote_mr(&app, Path::new(&repo_path), remote_url.trim(), &request).await
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("仅允许打开 http:// 或 https:// 协议链接".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", trimmed])
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| format!("打开系统浏览器失败: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开系统浏览器失败: {}", e))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开系统浏览器失败: {}", e))?;
    }

    Ok(())
}

/* ================= SourceTree 工作台高频命令 ================= */

#[tauri::command]
pub async fn get_commit_detail(
    repo_path: String,
    commit_hash: String,
) -> Result<CommitDetail, String> {
    workbench::get_commit_detail(&repo_path, &commit_hash).await
}

#[tauri::command]
pub async fn get_commit_file_diff(
    repo_path: String,
    commit_hash: String,
    file_path: String,
) -> Result<FileDiffView, String> {
    workbench::get_commit_file_diff(&repo_path, &commit_hash, &file_path).await
}

#[tauri::command]
pub async fn get_working_tree_status(repo_path: String) -> Result<WorkingTreeStatus, String> {
    workbench::get_working_tree_status(&repo_path).await
}

#[tauri::command]
pub async fn get_working_file_diff(
    repo_path: String,
    file_path: String,
    staged: bool,
) -> Result<FileDiffView, String> {
    workbench::get_working_file_diff(&repo_path, &file_path, staged).await
}

#[tauri::command]
pub async fn stage_files(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    paths: Vec<String>,
    stage_all: bool,
) -> Result<(), String> {
    workbench::stage_files(&locks, &repo_path, &paths, stage_all).await
}

#[tauri::command]
pub async fn unstage_files(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    paths: Vec<String>,
    unstage_all: bool,
) -> Result<(), String> {
    workbench::unstage_files(&locks, &repo_path, &paths, unstage_all).await
}

#[tauri::command]
pub async fn discard_files(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    tracked_paths: Vec<String>,
    untracked_paths: Vec<String>,
) -> Result<(), String> {
    workbench::discard_files(&locks, &repo_path, &tracked_paths, &untracked_paths).await
}

#[tauri::command]
pub async fn commit_changes(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    message: String,
    amend: bool,
    push_after: bool,
) -> Result<String, String> {
    workbench::commit_changes(&locks, &repo_path, &message, amend, push_after).await
}

#[tauri::command]
pub async fn checkout_branch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    branch_name: String,
) -> Result<String, String> {
    workbench::checkout_branch(&locks, &repo_path, &branch_name).await
}

#[tauri::command]
pub async fn pull_branch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    options: PullBranchOptions,
) -> Result<PullBranchResult, String> {
    workbench::pull_branch(&locks, &repo_path, options).await
}

#[tauri::command]
pub async fn revert_commit(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    commit_hash: String,
) -> Result<String, String> {
    workbench::revert_commit(&locks, &repo_path, &commit_hash).await
}

#[tauri::command]
pub async fn reset_branch_to_commit(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    commit_hash: String,
    mode: String,
) -> Result<String, String> {
    workbench::reset_branch_to_commit(&locks, &repo_path, &commit_hash, &mode).await
}

#[tauri::command]
pub async fn delete_branch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    branch_name: String,
    force: bool,
    delete_remote: bool,
) -> Result<String, String> {
    workbench::delete_branch(&locks, &repo_path, &branch_name, force, delete_remote).await
}

/* ================= 多仓库管理与批量命令 ================= */

#[tauri::command]
pub async fn unwatch_repository(
    watcher: State<'_, RepoWatcherState>,
    repo_path: String,
) -> Result<(), String> {
    watcher.unwatch_repo(&repo_path);
    Ok(())
}

#[tauri::command]
pub async fn scan_git_repositories(
    root_dir: String,
    max_depth: Option<usize>,
) -> Result<Vec<ScannedRepoItem>, String> {
    analyzer::scan_git_repositories(&root_dir, max_depth.unwrap_or(2)).await
}

#[tauri::command]
pub async fn batch_fetch_repositories(
    locks: State<'_, RepoLockRegistry>,
    repo_paths: Vec<String>,
) -> Result<Vec<BatchRepoOpItem>, String> {
    Ok(operations::batch_fetch_repositories(&locks, &repo_paths).await)
}

#[tauri::command]
pub async fn batch_create_branch(
    locks: State<'_, RepoLockRegistry>,
    repo_paths: Vec<String>,
    branch_name: String,
    base_branch_override: Option<String>,
    checkout: bool,
    push_to_remote: bool,
) -> Result<Vec<BatchRepoOpItem>, String> {
    Ok(operations::batch_create_branch(
        &locks,
        &repo_paths,
        &branch_name,
        base_branch_override.as_deref(),
        checkout,
        push_to_remote,
    )
    .await)
}

#[tauri::command]
pub async fn get_commit_graph(
    repo_path: String,
    branch_filter: Option<String>,
    include_remotes: bool,
    sort_mode: String,
    limit: Option<usize>,
) -> Result<CommitGraphResponse, String> {
    workbench::get_commit_graph(
        &repo_path,
        branch_filter.as_deref(),
        include_remotes,
        &sort_mode,
        limit.unwrap_or(150),
    )
    .await
}
