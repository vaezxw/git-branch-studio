pub mod commands;

use gbs_core::git::worktree::RepoLockRegistry;
use gbs_core::watcher::RepoWatcherState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(RepoLockRegistry::default())
        .manage(RepoWatcherState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::open_repository,
            commands::init_workflow_config,
            commands::preview_merge,
            commands::get_branch_commits,
            commands::scan_hotfix_sync,
            commands::create_workflow_branch,
            commands::push_branch_to_remote,
            commands::fetch_remote,
            commands::execute_merge,
            commands::rebuild_integration_branch,
            commands::sync_hotfix_batch,
            commands::list_backups,
            commands::rollback_backup,
            commands::list_platform_accounts,
            commands::save_platform_account,
            commands::delete_platform_account,
            commands::fetch_remote_mrs,
            commands::create_remote_mr,
            commands::open_external_url,
            commands::get_commit_detail,
            commands::get_commit_file_diff,
            commands::get_working_tree_status,
            commands::get_working_file_diff,
            commands::stage_files,
            commands::unstage_files,
            commands::discard_files,
            commands::commit_changes,
            commands::checkout_branch,
            commands::pull_branch,
            commands::revert_commit,
            commands::reset_branch_to_commit,
            commands::delete_branch,
            commands::unwatch_repository,
            commands::scan_git_repositories,
            commands::batch_fetch_repositories,
            commands::batch_create_branch,
            commands::get_commit_graph,
            commands::get_repo_summaries,
            commands::get_launch_repo_arg,
            commands::get_uninstall_info,
            commands::uninstall_client,
            commands::add_to_gitignore,
            commands::open_in_file_manager,
            commands::open_in_terminal,
            commands::open_in_editor,
            commands::scan_stale_branches,
            commands::delete_branches_batch,
            commands::list_stashes,
            commands::get_stash_detail,
            commands::get_stash_file_diff,
            commands::create_stash,
            commands::apply_stash,
            commands::drop_stash,
            commands::list_tags,
            commands::create_tag,
            commands::push_tag,
            commands::delete_tag,
            commands::collect_multi_repo_commits,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
