use gbs_core::git::advanced::{
    self, BisectStatus, ConflictState, FileConflictData, RebasePlanEntry, ReflogItem,
    ReleaseNotesReport, WorktreeItem,
};
use gbs_core::git::analyzer::{
    self, CommitItem, HotfixSyncReport, MergePreviewResult, RepoSnapshot, RepoSummaryItem,
    ScannedRepoItem,
};
use gbs_core::git::executor::{GitExecutor, GitOpResult, GitProgressEvent, ProgressSink, SharedProgressSink};
use gbs_core::git::extras::{
    self, BatchBranchCleanResult, MultiRepoCommitReport, MultiRepoStatsReport, StaleBranchItem,
    StashItem, TagItem,
};
use gbs_core::git::operations::{
    self, BackupSnapshot, BatchHotfixSyncResult, BatchRepoOpItem, MergeExecuteResult,
    RebuildTestResult,
};
use gbs_core::git::release::{
    self, ReleaseDiscoveryReport, ReleasePreflightInput, ReleasePreflightReport,
};
use gbs_core::git::workbench::{
    self, CommitCompareResult, CommitDetail, CommitGraphResponse, FileDiffView, FileHistoryItem,
    PullBranchOptions, PullBranchResult, StagedRiskReport, WorkingTreeStatus,
};
use gbs_core::git::worktree::RepoLockRegistry;
use gbs_core::platform::{
    self, CreateMrRequest, MergeRequestInfo, PlatformAccount, RemoteMrSyncResult,
    SaveAccountPayload,
};
use gbs_core::watcher::{RepoWatchEvent, RepoWatcherState, WatchEventSink};
use gbs_core::workflow::config::{
    load_workflow_config, save_workflow_config, sync_workflow_config_to_repos,
    SyncWorkflowConfigItem, WorkflowConfig,
};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

struct TauriProgressSink(AppHandle);

impl ProgressSink for TauriProgressSink {
    fn emit_progress(&self, event: GitProgressEvent) {
        let _ = self.0.emit("git://op-progress", event);
    }
}

fn make_progress_sink(app: &AppHandle) -> SharedProgressSink {
    Arc::new(TauriProgressSink(app.clone()))
}

fn resolve_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败: {}", e))
}

fn make_watch_sink(app: &AppHandle) -> WatchEventSink {
    let app_handle = app.clone();
    Arc::new(move |ev: RepoWatchEvent| match ev {
        RepoWatchEvent::RefsChanged(repo) => {
            let _ = app_handle.emit("repo-fs-changed", &repo);
        }
        RepoWatchEvent::IndexChanged(repo) => {
            let _ = app_handle.emit("repo-index-changed", &repo);
        }
    })
}

#[tauri::command]
pub async fn open_repository(
    app: AppHandle,
    watcher: State<'_, RepoWatcherState>,
    repo_path: String,
) -> Result<RepoSnapshot, String> {
    let snapshot = analyzer::inspect_repository(&repo_path).await?;
    watcher.watch_repo(make_watch_sink(&app), &snapshot.repo_path);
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
    let _guard = locks.acquire_write_lock(&repo_path).await?;
    analyzer::create_workflow_branch(&repo_path, &branch_name, &base_branch, checkout, push_to_remote)
        .await
}

#[tauri::command]
pub async fn push_branch_to_remote(
    app: AppHandle,
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    branch_name: String,
    op_id: Option<String>,
) -> Result<GitOpResult, String> {
    let _guard = locks.acquire_write_lock(&repo_path).await?;
    let trimmed = branch_name.trim();
    let (out, logs) = GitExecutor::run_streaming_raw(
        Some(make_progress_sink(&app)),
        op_id.as_deref(),
        Path::new(&repo_path),
        &["push", "--progress", "-u", "origin", trimmed],
    )
    .await
    .map_err(|e| format!("启动推送失败: {}", e))?;

    if out.exit_code == 0 {
        let up_to_date = out.stderr.contains("Everything up-to-date");
        let msg = if up_to_date {
            format!("远端 origin/{} 已是最新，无需额外推送", trimmed)
        } else {
            format!("已成功将分支 `{}` 推送至 origin/{}", trimmed, trimmed)
        };
        Ok(GitOpResult {
            ok: true,
            message: msg,
            logs,
        })
    } else {
        let detail = if !out.stderr.trim().is_empty() {
            out.stderr.trim().to_string()
        } else {
            out.stdout.trim().to_string()
        };
        Ok(GitOpResult {
            ok: false,
            message: format!("推送分支 `{}` 到 origin 失败: {}", trimmed, detail),
            logs,
        })
    }
}

#[tauri::command]
pub async fn fetch_remote(
    app: AppHandle,
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    remote_name: Option<String>,
    op_id: Option<String>,
) -> Result<GitOpResult, String> {
    let _guard = locks.acquire_write_lock(&repo_path).await?;
    analyzer::fetch_remote_streaming(
        Some(make_progress_sink(&app)),
        op_id.as_deref(),
        &repo_path,
        remote_name.as_deref(),
    )
    .await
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
    let data_dir = resolve_data_dir(&app)?;
    platform::load_accounts(&data_dir)
}

#[tauri::command]
pub async fn save_platform_account(
    app: AppHandle,
    payload: SaveAccountPayload,
) -> Result<PlatformAccount, String> {
    let data_dir = resolve_data_dir(&app)?;
    platform::save_account(&data_dir, payload).await
}

#[tauri::command]
pub async fn delete_platform_account(app: AppHandle, account_id: String) -> Result<(), String> {
    let data_dir = resolve_data_dir(&app)?;
    platform::remove_account(&data_dir, &account_id)
}

#[tauri::command]
pub async fn fetch_remote_mrs(
    app: AppHandle,
    repo_path: String,
) -> Result<RemoteMrSyncResult, String> {
    let data_dir = resolve_data_dir(&app)?;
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

    platform::fetch_repo_merge_requests(&data_dir, remote_url.as_deref()).await
}

#[tauri::command]
pub async fn create_remote_mr(
    app: AppHandle,
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    request: CreateMrRequest,
) -> Result<MergeRequestInfo, String> {
    let data_dir = resolve_data_dir(&app)?;
    let _guard = locks.acquire_write_lock(&repo_path).await?;

    let remote_url = GitExecutor::run(Path::new(&repo_path), &["remote", "get-url", "origin"])
        .await
        .map_err(|e| format!("读取远端 origin 地址失败: {}", e))?;

    platform::create_remote_mr(&data_dir, Path::new(&repo_path), remote_url.trim(), &request).await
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
    app: AppHandle,
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    message: String,
    amend: bool,
    push_after: bool,
    op_id: Option<String>,
) -> Result<GitOpResult, String> {
    workbench::commit_changes(
        Some(make_progress_sink(&app)),
        op_id.as_deref(),
        &locks,
        &repo_path,
        &message,
        amend,
        push_after,
    )
    .await
}

#[tauri::command]
pub async fn checkout_branch(
    app: AppHandle,
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    branch_name: String,
    op_id: Option<String>,
) -> Result<GitOpResult, String> {
    workbench::checkout_branch(
        Some(make_progress_sink(&app)),
        op_id.as_deref(),
        &locks,
        &repo_path,
        &branch_name,
    )
    .await
}

#[tauri::command]
pub async fn pull_branch(
    app: AppHandle,
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    options: PullBranchOptions,
    op_id: Option<String>,
) -> Result<PullBranchResult, String> {
    workbench::pull_branch(
        Some(make_progress_sink(&app)),
        op_id.as_deref(),
        &locks,
        &repo_path,
        options,
    )
    .await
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
    let account_count = resolve_data_dir(app)
        .ok()
        .and_then(|dir| platform::load_accounts(&dir).ok())
        .map(|v| v.len())
        .unwrap_or(0);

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
pub fn get_launch_repo_arg() -> Option<String> {
    parse_launch_repo_from_args(std::env::args().skip(1))
}

fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_launch_repo_from_args<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    let list: Vec<String> = args.into_iter().collect();
    let mut i = 0;
    while i < list.len() {
        let arg = list[i].trim();
        if arg == "--open" {
            if let Some(next) = list.get(i + 1) {
                let cleaned = next.trim();
                if !cleaned.is_empty() {
                    if let Some(parsed) = parse_gbs_deep_link(cleaned) {
                        return Some(parsed);
                    }
                    return Some(cleaned.to_string());
                }
            }
        } else if let Some(parsed) = parse_gbs_deep_link(arg) {
            return Some(parsed);
        }
        i += 1;
    }
    None
}

fn parse_gbs_deep_link(raw: &str) -> Option<String> {
    let rest = raw.strip_prefix("gbs://")?;
    let query = rest.split_once('?')?.1;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == "repo" && !v.trim().is_empty() {
                return Some(percent_decode_utf8(v.trim()));
            }
        }
    }
    None
}

#[tauri::command]
pub async fn get_uninstall_info(app: AppHandle) -> Result<UninstallInfo, String> {
    Ok(detect_uninstall_target(&app))
}

#[tauri::command]
pub async fn uninstall_client(app: AppHandle, clear_user_data: bool) -> Result<String, String> {
    if clear_user_data {
        if let Ok(dir) = resolve_data_dir(&app) {
            let _ = platform::clear_all_accounts(&dir);
        }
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

/* ================= Phase 4: 忽略规则 / 外部工具 / 陈旧分支 / Stash / Tag ================= */

#[tauri::command]
pub async fn add_to_gitignore(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    patterns: Vec<String>,
    use_local_exclude: bool,
) -> Result<String, String> {
    extras::add_to_gitignore(&locks, &repo_path, &patterns, use_local_exclude).await
}

#[tauri::command]
pub async fn open_in_file_manager(
    repo_path: String,
    relative_path: Option<String>,
) -> Result<(), String> {
    extras::open_in_file_manager(&repo_path, relative_path.as_deref()).await
}

#[tauri::command]
pub async fn open_in_terminal(repo_path: String) -> Result<(), String> {
    extras::open_in_terminal(&repo_path).await
}

#[tauri::command]
pub async fn open_in_editor(
    repo_path: String,
    relative_path: Option<String>,
    editor: String,
) -> Result<(), String> {
    extras::open_in_editor(&repo_path, relative_path.as_deref(), &editor).await
}

#[tauri::command]
pub async fn scan_stale_branches(
    repo_path: String,
    base_branch: Option<String>,
) -> Result<Vec<StaleBranchItem>, String> {
    extras::scan_stale_branches(&repo_path, base_branch.as_deref()).await
}

#[tauri::command]
pub async fn delete_branches_batch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    branch_names: Vec<String>,
    force: bool,
) -> Result<BatchBranchCleanResult, String> {
    extras::delete_branches_batch(&locks, &repo_path, &branch_names, force).await
}

#[tauri::command]
pub async fn list_stashes(repo_path: String) -> Result<Vec<StashItem>, String> {
    extras::list_stashes(&repo_path).await
}

#[tauri::command]
pub async fn get_stash_detail(
    repo_path: String,
    stash_ref: String,
) -> Result<CommitDetail, String> {
    extras::get_stash_detail(&repo_path, &stash_ref).await
}

#[tauri::command]
pub async fn get_stash_file_diff(
    repo_path: String,
    stash_ref: String,
    file_path: String,
) -> Result<FileDiffView, String> {
    extras::get_stash_file_diff(&repo_path, &stash_ref, &file_path).await
}

#[tauri::command]
pub async fn create_stash(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    message: Option<String>,
    include_untracked: bool,
) -> Result<GitOpResult, String> {
    extras::create_stash(&locks, &repo_path, message.as_deref(), include_untracked).await
}

#[tauri::command]
pub async fn apply_stash(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    stash_ref: String,
    pop: bool,
) -> Result<GitOpResult, String> {
    extras::apply_stash(&locks, &repo_path, &stash_ref, pop).await
}

#[tauri::command]
pub async fn drop_stash(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    stash_ref: String,
) -> Result<String, String> {
    extras::drop_stash(&locks, &repo_path, &stash_ref).await
}

#[tauri::command]
pub async fn list_tags(repo_path: String) -> Result<Vec<TagItem>, String> {
    extras::list_tags(&repo_path).await
}

#[tauri::command]
pub async fn create_tag(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    tag_name: String,
    target_ref: String,
    annotated: bool,
    message: Option<String>,
    push_after: bool,
) -> Result<GitOpResult, String> {
    extras::create_tag(
        &locks,
        &repo_path,
        &tag_name,
        &target_ref,
        annotated,
        message.as_deref(),
        push_after,
    )
    .await
}

#[tauri::command]
pub async fn push_tag(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    tag_name: String,
    remote_name: Option<String>,
) -> Result<GitOpResult, String> {
    extras::push_tag(&locks, &repo_path, &tag_name, remote_name.as_deref()).await
}

#[tauri::command]
pub async fn delete_tag(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    tag_name: String,
    delete_remote: bool,
) -> Result<String, String> {
    extras::delete_tag(&locks, &repo_path, &tag_name, delete_remote).await
}

#[tauri::command]
pub async fn collect_multi_repo_commits(
    repo_paths: Vec<String>,
    author: Option<String>,
    since_ts: i64,
    until_ts: i64,
    exclude_merges: bool,
    all_branches: bool,
) -> Result<MultiRepoCommitReport, String> {
    extras::collect_multi_repo_commits(
        repo_paths,
        author,
        since_ts,
        until_ts,
        exclude_merges,
        all_branches,
    )
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn collect_multi_repo_stats(
    repo_paths: Vec<String>,
    since_ts: i64,
    until_ts: i64,
    exclude_merges: bool,
    all_branches: bool,
    include_numstat: bool,
    exclude_noise_files: bool,
    max_commits_per_repo: Option<usize>,
) -> Result<MultiRepoStatsReport, String> {
    extras::collect_multi_repo_stats(
        repo_paths,
        since_ts,
        until_ts,
        exclude_merges,
        all_branches,
        include_numstat,
        exclude_noise_files,
        max_commits_per_repo,
    )
    .await
}

#[tauri::command]
pub async fn scan_release_branches(
    repo_paths: Vec<String>,
) -> Result<ReleaseDiscoveryReport, String> {
    release::scan_release_branches(repo_paths).await
}

#[tauri::command]
pub async fn preflight_release_plan(
    items: Vec<ReleasePreflightInput>,
) -> Result<ReleasePreflightReport, String> {
    release::preflight_release_plan(items).await
}

#[tauri::command]
pub async fn save_text_file_with_dialog(
    app: AppHandle,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
    content: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let sanitized_name: String = default_name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => c,
        })
        .collect();

    let ext_owned: Vec<String> = extensions
        .into_iter()
        .map(|e| e.trim().trim_start_matches('.').to_string())
        .filter(|e| !e.is_empty())
        .collect();

    let picked = tokio::task::spawn_blocking(move || {
        let mut builder = app.dialog().file().set_file_name(&sanitized_name);
        if !ext_owned.is_empty() {
            let ext_refs: Vec<&str> = ext_owned.iter().map(|s| s.as_str()).collect();
            let label = if filter_name.trim().is_empty() {
                "导出文件"
            } else {
                filter_name.trim()
            };
            builder = builder.add_filter(label, &ext_refs);
        }
        builder.blocking_save_file()
    })
    .await
    .map_err(|e| format!("打开另存为对话框失败: {}", e))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };

    let target_path = file_path
        .into_path()
        .map_err(|e| format!("解析保存路径失败: {}", e))?;
    if let Some(parent) = target_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("创建目标目录失败: {}", e))?;
        }
    }
    std::fs::write(&target_path, content.as_bytes())
        .map_err(|e| format!("写入文件失败: {}", e))?;

    Ok(Some(target_path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn apply_hunk_patch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    patch_text: String,
    cached: bool,
    reverse: bool,
) -> Result<(), String> {
    workbench::apply_hunk_patch(&locks, &repo_path, &patch_text, cached, reverse).await
}

#[tauri::command]
pub async fn scan_staged_risks(repo_path: String) -> Result<StagedRiskReport, String> {
    workbench::scan_staged_risks(&repo_path).await
}

#[tauri::command]
pub async fn get_file_history(
    repo_path: String,
    file_path: String,
    limit: Option<usize>,
) -> Result<Vec<FileHistoryItem>, String> {
    workbench::get_file_history(&repo_path, &file_path, limit).await
}

#[tauri::command]
pub async fn compare_commits(
    repo_path: String,
    base_hash: String,
    target_hash: String,
) -> Result<CommitCompareResult, String> {
    workbench::compare_commits(&repo_path, &base_hash, &target_hash).await
}

#[tauri::command]
pub async fn get_compare_file_diff(
    repo_path: String,
    base_hash: String,
    target_hash: String,
    file_path: String,
) -> Result<FileDiffView, String> {
    workbench::get_compare_file_diff(&repo_path, &base_hash, &target_hash, &file_path).await
}

#[tauri::command]
pub async fn get_conflict_state(repo_path: String) -> Result<ConflictState, String> {
    advanced::get_conflict_state(&repo_path).await
}

#[tauri::command]
pub async fn get_file_conflict_chunks(
    repo_path: String,
    file_path: String,
) -> Result<FileConflictData, String> {
    advanced::get_file_conflict_chunks(&repo_path, &file_path).await
}

#[tauri::command]
pub async fn resolve_conflict_file(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    file_path: String,
    resolved_content: String,
    stage_after: bool,
) -> Result<(), String> {
    advanced::resolve_conflict_file(&locks, &repo_path, &file_path, &resolved_content, stage_after)
        .await
}

#[tauri::command]
pub async fn continue_repo_operation(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
) -> Result<GitOpResult, String> {
    advanced::continue_repo_operation(&locks, &repo_path).await
}

#[tauri::command]
pub async fn abort_repo_operation(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
) -> Result<GitOpResult, String> {
    advanced::abort_repo_operation(&locks, &repo_path).await
}

#[tauri::command]
pub async fn get_reflog(repo_path: String, limit: Option<usize>) -> Result<Vec<ReflogItem>, String> {
    advanced::get_reflog(&repo_path, limit).await
}

#[tauri::command]
pub async fn restore_reflog_branch(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    target_hash: String,
    new_branch_name: String,
    checkout: bool,
) -> Result<String, String> {
    advanced::restore_reflog_branch(&locks, &repo_path, &target_hash, &new_branch_name, checkout)
        .await
}

#[tauri::command]
pub async fn list_worktrees(repo_path: String) -> Result<Vec<WorktreeItem>, String> {
    advanced::list_worktrees(&repo_path).await
}

#[tauri::command]
pub async fn create_parallel_worktree(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    dir_path: String,
    branch_name: String,
    create_new_branch: bool,
    base_ref: Option<String>,
) -> Result<String, String> {
    advanced::create_parallel_worktree(
        &locks,
        &repo_path,
        &dir_path,
        &branch_name,
        create_new_branch,
        base_ref.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn remove_parallel_worktree(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    worktree_path: String,
    force: bool,
) -> Result<String, String> {
    advanced::remove_parallel_worktree(&locks, &repo_path, &worktree_path, force).await
}

#[tauri::command]
pub async fn interactive_rebase(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    base_hash: String,
    entries: Vec<RebasePlanEntry>,
) -> Result<GitOpResult, String> {
    advanced::interactive_rebase(&locks, &repo_path, &base_hash, &entries).await
}

#[tauri::command]
pub async fn get_bisect_status(repo_path: String) -> Result<BisectStatus, String> {
    advanced::get_bisect_status(&repo_path).await
}

#[tauri::command]
pub async fn bisect_start(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    bad_ref: String,
    good_ref: String,
) -> Result<BisectStatus, String> {
    advanced::bisect_start(&locks, &repo_path, &bad_ref, &good_ref).await
}

#[tauri::command]
pub async fn bisect_mark(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
    verdict: String,
) -> Result<BisectStatus, String> {
    advanced::bisect_mark(&locks, &repo_path, &verdict).await
}

#[tauri::command]
pub async fn bisect_reset(
    locks: State<'_, RepoLockRegistry>,
    repo_path: String,
) -> Result<BisectStatus, String> {
    advanced::bisect_reset(&locks, &repo_path).await
}

#[tauri::command]
pub async fn generate_release_notes(
    repo_path: String,
    from_ref: Option<String>,
    to_ref: Option<String>,
) -> Result<ReleaseNotesReport, String> {
    advanced::generate_release_notes(&repo_path, from_ref.as_deref(), to_ref.as_deref()).await
}

#[tauri::command]
pub async fn batch_pull_repositories(
    locks: State<'_, RepoLockRegistry>,
    repo_paths: Vec<String>,
) -> Result<Vec<BatchRepoOpItem>, String> {
    Ok(advanced::batch_pull_repositories(&locks, &repo_paths).await)
}

#[tauri::command]
pub async fn batch_checkout_repositories(
    locks: State<'_, RepoLockRegistry>,
    repo_paths: Vec<String>,
    branch_name: String,
) -> Result<Vec<BatchRepoOpItem>, String> {
    Ok(advanced::batch_checkout_repositories(&locks, &repo_paths, &branch_name).await)
}

#[tauri::command]
pub async fn batch_rebuild_test_repositories(
    locks: State<'_, RepoLockRegistry>,
    repo_paths: Vec<String>,
    dry_run: bool,
    push_force: bool,
) -> Result<Vec<BatchRepoOpItem>, String> {
    Ok(
        advanced::batch_rebuild_test_repositories(&locks, &repo_paths, dry_run, push_force).await,
    )
}

#[tauri::command]
pub async fn merge_remote_mr(
    app: AppHandle,
    repo_path: String,
    mr_number: u64,
    merge_method: String,
    remove_source_branch: bool,
) -> Result<String, String> {
    let data_dir = resolve_data_dir(&app)?;
    let remote_url = GitExecutor::run(Path::new(&repo_path), &["remote", "get-url", "origin"])
        .await
        .map_err(|e| format!("读取远端地址失败: {}", e))?
        .trim()
        .to_string();
    platform::merge_remote_mr(
        &data_dir,
        &remote_url,
        mr_number,
        &merge_method,
        remove_source_branch,
    )
    .await
}

#[tauri::command]
pub async fn publish_remote_release(
    app: AppHandle,
    repo_path: String,
    tag_name: String,
    title: String,
    body: String,
    prerelease: bool,
) -> Result<String, String> {
    let data_dir = resolve_data_dir(&app)?;
    let remote_url = GitExecutor::run(Path::new(&repo_path), &["remote", "get-url", "origin"])
        .await
        .map_err(|e| format!("读取远端地址失败: {}", e))?
        .trim()
        .to_string();
    platform::publish_remote_release(&data_dir, &remote_url, &tag_name, &title, &body, prerelease)
        .await
}

#[tauri::command]
pub async fn save_workflow_config_cmd(
    repo_path: String,
    config: WorkflowConfig,
) -> Result<String, String> {
    save_workflow_config(&repo_path, &config)
}

#[tauri::command]
pub async fn sync_workflow_config_to_repos_cmd(
    config: WorkflowConfig,
    target_repos: Vec<String>,
) -> Result<Vec<SyncWorkflowConfigItem>, String> {
    Ok(sync_workflow_config_to_repos(&config, &target_repos))
}
