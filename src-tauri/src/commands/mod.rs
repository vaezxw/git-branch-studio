use crate::git::analyzer::{
    self, CommitItem, HotfixSyncReport, MergePreviewResult, RepoSnapshot, RepoSummaryItem,
    ScannedRepoItem,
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
use serde::Serialize;
use std::path::Path;
use tauri::{AppHandle, Manager, State};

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

#[tauri::command]
pub async fn get_repo_summaries(repo_paths: Vec<String>) -> Result<Vec<RepoSummaryItem>, String> {
    Ok(analyzer::get_repo_summaries(repo_paths).await)
}

/* ================= 客户端一键卸载 ================= */

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallInfo {
    pub supported: bool,
    /// "nsis" | "msi" | "dev" | "portable" | "unsupported"
    pub installer_type: String,
    pub uninstaller_path: Option<String>,
    pub msi_product_code: Option<String>,
    pub exe_path: String,
    pub data_dir: Option<String>,
    pub account_count: usize,
    pub message: String,
}

#[cfg(target_os = "windows")]
fn query_windows_registry_uninstaller() -> Option<(String, Option<String>, Option<String>)> {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let roots = [
        r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall",
        r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        r"HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
    ];

    let product_guid_re = regex::Regex::new(r"\{[0-9A-Fa-f-]{36}\}").ok()?;

    for root in roots {
        let mut search_cmd = std::process::Command::new("reg");
        search_cmd
            .args(["query", root, "/s", "/f", "Git Branch Studio", "/d"])
            .creation_flags(CREATE_NO_WINDOW);
        let Ok(out) = search_cmd.output() else {
            continue;
        };
        if !out.status.success() {
            continue;
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        for line in stdout.lines() {
            let subkey = line.trim();
            if !subkey.starts_with("HKEY_") {
                continue;
            }
            let mut val_cmd = std::process::Command::new("reg");
            val_cmd
                .args(["query", subkey, "/v", "UninstallString"])
                .creation_flags(CREATE_NO_WINDOW);
            let Ok(val_out) = val_cmd.output() else {
                continue;
            };
            if !val_out.status.success() {
                continue;
            }
            let val_text = String::from_utf8_lossy(&val_out.stdout);
            for vline in val_text.lines() {
                if !vline.contains("UninstallString") {
                    continue;
                }
                let raw_val = vline
                    .split("REG_")
                    .nth(1)
                    .and_then(|rest| rest.split_once(char::is_whitespace))
                    .map(|(_, val)| val.trim())
                    .unwrap_or("");
                if raw_val.is_empty() {
                    continue;
                }
                let lower = raw_val.to_ascii_lowercase();
                if lower.contains("msiexec") {
                    if let Some(m) = product_guid_re.find(raw_val) {
                        return Some((
                            "msi".to_string(),
                            None,
                            Some(m.as_str().to_string()),
                        ));
                    }
                } else {
                    let cleaned = raw_val.trim_matches('"').to_string();
                    if Path::new(&cleaned).exists() {
                        return Some(("nsis".to_string(), Some(cleaned), None));
                    }
                }
            }
        }
    }
    None
}

fn detect_uninstall_target(app: &AppHandle) -> UninstallInfo {
    let exe_buf = std::env::current_exe().ok();
    let exe_path = exe_buf
        .as_ref()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    let data_dir = app
        .path()
        .app_data_dir()
        .ok()
        .map(|p| p.to_string_lossy().replace('\\', "/"));
    let account_count = platform::load_accounts(app).map(|v| v.len()).unwrap_or(0);

    if cfg!(debug_assertions) {
        return UninstallInfo {
            supported: false,
            installer_type: "dev".to_string(),
            uninstaller_path: None,
            msi_product_code: None,
            exe_path,
            data_dir,
            account_count,
            message: "当前处于开发调试运行模式，未关联系统卸载程序；您仍可清理本地缓存、配置与平台凭据。".to_string(),
        };
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(exe_dir) = exe_buf.as_ref().and_then(|p| p.parent()) {
            for candidate in ["uninstall.exe", "Uninstall.exe"] {
                let p = exe_dir.join(candidate);
                if p.exists() {
                    return UninstallInfo {
                        supported: true,
                        installer_type: "nsis".to_string(),
                        uninstaller_path: Some(p.to_string_lossy().replace('\\', "/")),
                        msi_product_code: None,
                        exe_path,
                        data_dir,
                        account_count,
                        message: "已检测到 NSIS 安装版卸载程序，卸载完成后将自动移除客户端文件。".to_string(),
                    };
                }
            }
        }

        if let Some((installer_type, uninstaller_path, msi_product_code)) =
            query_windows_registry_uninstaller()
        {
            let msg = if installer_type == "msi" {
                "已从系统注册表检测到 MSI 安装包记录，将调用 Windows Installer 执行卸载。".to_string()
            } else {
                "已从系统注册表检测到安装版卸载程序，卸载完成后将自动移除客户端文件。".to_string()
            };
            return UninstallInfo {
                supported: true,
                installer_type,
                uninstaller_path,
                msi_product_code,
                exe_path,
                data_dir,
                account_count,
                message: msg,
            };
        }

        UninstallInfo {
            supported: false,
            installer_type: "portable".to_string(),
            uninstaller_path: None,
            msi_product_code: None,
            exe_path,
            data_dir,
            account_count,
            message: "未检测到安装包或注册表卸载记录（可能是便携免安装运行方式）。建议先清理本地数据后直接删除程序所在目录。".to_string(),
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        UninstallInfo {
            supported: false,
            installer_type: "unsupported".to_string(),
            uninstaller_path: None,
            msi_product_code: None,
            exe_path,
            data_dir,
            account_count,
            message: "一键系统卸载目前仅面向 Windows 安装包提供；您仍可一键清理本地配置与凭据。".to_string(),
        }
    }
}

#[tauri::command]
pub async fn get_uninstall_info(app: AppHandle) -> Result<UninstallInfo, String> {
    Ok(detect_uninstall_target(&app))
}

#[tauri::command]
pub async fn uninstall_client(app: AppHandle, clear_user_data: bool) -> Result<String, String> {
    if clear_user_data {
        let _ = platform::clear_all_accounts(&app);
    }

    let info = detect_uninstall_target(&app);
    if !info.supported {
        if clear_user_data {
            return Ok(
                "已清除平台账号配置与系统凭据（当前环境无系统卸载程序，如需移除主程序请手动删除运行目录）。"
                    .to_string(),
            );
        }
        return Err(info.message);
    }

    let temp_dir = std::env::temp_dir();

    if info.installer_type == "nsis" {
        if let Some(ref uninst_path) = info.uninstaller_path {
            // 将工作目录设为系统临时目录且不设 CREATE_NO_WINDOW，确保卸载向导正常弹出且不锁住安装目录
            std::process::Command::new(uninst_path)
                .current_dir(&temp_dir)
                .spawn()
                .map_err(|e| format!("启动卸载程序失败: {}", e))?;
        }
    } else if info.installer_type == "msi" {
        if let Some(ref guid) = info.msi_product_code {
            std::process::Command::new("msiexec.exe")
                .args(["/x", guid])
                .current_dir(&temp_dir)
                .spawn()
                .map_err(|e| format!("启动 Windows Installer 卸载程序失败: {}", e))?;
        }
    }

    // 延迟 250ms 退出主进程，彻底解除 Windows 对主 exe 文件的占用锁
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        app_clone.exit(0);
    });

    Ok("已启动系统卸载向导，客户端将在释放文件锁后自动关闭。".to_string())
}
