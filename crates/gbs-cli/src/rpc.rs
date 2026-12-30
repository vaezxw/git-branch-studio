use gbs_core::git::advanced;
use gbs_core::git::analyzer;
use gbs_core::git::executor::{GitExecutor, GitOpResult, GitProgressEvent, ProgressSink, SharedProgressSink};
use gbs_core::git::extras;
use gbs_core::git::operations;
use gbs_core::git::release::{self, ReleasePreflightInput};
use gbs_core::git::workbench::{self, PullBranchOptions};
use gbs_core::git::worktree::RepoLockRegistry;
use gbs_core::platform::{self, CreateMrRequest, SaveAccountPayload};
use gbs_core::watcher::{RepoWatchEvent, RepoWatcherState, WatchEventSink};
use gbs_core::workflow::config::{
    load_workflow_config, save_workflow_config, sync_workflow_config_to_repos, WorkflowConfig,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::io::{self, AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;

pub struct RpcContext {
    pub locks: RepoLockRegistry,
    pub watcher: RepoWatcherState,
    pub data_dir: PathBuf,
    pub out_tx: mpsc::UnboundedSender<Value>,
    pub ui_storage_lock: tokio::sync::Mutex<()>,
}

impl RpcContext {
    pub fn new(data_dir: PathBuf, out_tx: mpsc::UnboundedSender<Value>) -> Self {
        Self {
            locks: RepoLockRegistry::default(),
            watcher: RepoWatcherState::default(),
            data_dir,
            out_tx,
            ui_storage_lock: tokio::sync::Mutex::new(()),
        }
    }

    fn emit_event(&self, event: &str, payload: Value) {
        let _ = self.out_tx.send(json!({
            "jsonrpc": "2.0",
            "method": "gbs/event",
            "params": {
                "event": event,
                "payload": payload
            }
        }));
    }

    fn progress_sink(&self) -> SharedProgressSink {
        struct ChannelSink(mpsc::UnboundedSender<Value>);
        impl ProgressSink for ChannelSink {
            fn emit_progress(&self, ev: GitProgressEvent) {
                let _ = self.0.send(json!({
                    "jsonrpc": "2.0",
                    "method": "gbs/event",
                    "params": {
                        "event": "git://op-progress",
                        "payload": ev
                    }
                }));
            }
        }
        Arc::new(ChannelSink(self.out_tx.clone()))
    }

    fn watch_sink(&self) -> WatchEventSink {
        let tx = self.out_tx.clone();
        Arc::new(move |ev: RepoWatchEvent| {
            let (name, repo_path) = match ev {
                RepoWatchEvent::RefsChanged(p) => ("repo-fs-changed", p),
                RepoWatchEvent::IndexChanged(p) => ("repo-index-changed", p),
            };
            let _ = tx.send(json!({
                "jsonrpc": "2.0",
                "method": "gbs/event",
                "params": {
                    "event": name,
                    "payload": repo_path
                }
            }));
        })
    }
}

fn parse_params<T: for<'de> Deserialize<'de>>(params: Value) -> Result<T, String> {
    serde_json::from_value(params).map_err(|e| format!("参数格式错误: {}", e))
}

fn to_json<T: serde::Serialize>(val: T) -> Result<Value, String> {
    serde_json::to_value(val).map_err(|e| format!("结果序列化失败: {}", e))
}

/// 分发单条 RPC 命令（全量对齐 src/api/tauri.ts）
pub async fn dispatch_rpc_method(ctx: &RpcContext, method: &str, params: Value) -> Result<Value, String> {
    match method {
        "open_repository" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            let snapshot = analyzer::inspect_repository(&p.repo_path).await?;
            ctx.watcher.watch_repo(ctx.watch_sink(), &snapshot.repo_path);
            to_json(snapshot)
        }
        "init_workflow_config" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            let (config, _) = load_workflow_config(&p.repo_path)?;
            to_json(save_workflow_config(&p.repo_path, &config)?)
        }
        "preview_merge" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                source_branch: String,
                target_branch: String,
            }
            let p: P = parse_params(params)?;
            to_json(analyzer::preview_merge(&p.repo_path, &p.source_branch, &p.target_branch).await?)
        }
        "get_branch_commits" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                branch: String,
                base_branch: Option<String>,
                limit: Option<usize>,
            }
            let p: P = parse_params(params)?;
            to_json(
                analyzer::list_branch_commits(
                    &p.repo_path,
                    &p.branch,
                    p.base_branch.as_deref(),
                    p.limit.unwrap_or(50),
                )
                .await?,
            )
        }
        "scan_hotfix_sync" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(analyzer::scan_hotfix_sync(&p.repo_path).await?)
        }
        "create_workflow_branch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                branch_name: String,
                base_branch: String,
                checkout: bool,
                push_to_remote: bool,
            }
            let p: P = parse_params(params)?;
            let _guard = ctx.locks.acquire_write_lock(&p.repo_path).await?;
            analyzer::create_workflow_branch(
                &p.repo_path,
                &p.branch_name,
                &p.base_branch,
                p.checkout,
                p.push_to_remote,
            )
            .await?;
            Ok(Value::Null)
        }
        "push_branch_to_remote" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                branch_name: String,
                op_id: Option<String>,
            }
            let p: P = parse_params(params)?;
            let _guard = ctx.locks.acquire_write_lock(&p.repo_path).await?;
            let trimmed = p.branch_name.trim();
            let (out, logs) = GitExecutor::run_streaming_raw(
                Some(ctx.progress_sink()),
                p.op_id.as_deref(),
                Path::new(&p.repo_path),
                &["push", "--progress", "-u", "origin", trimmed],
            )
            .await
            .map_err(|e| format!("启动推送失败: {}", e))?;

            let res = if out.exit_code == 0 {
                let up_to_date = out.stderr.contains("Everything up-to-date");
                let msg = if up_to_date {
                    format!("远端 origin/{} 已是最新，无需额外推送", trimmed)
                } else {
                    format!("已成功将分支 `{}` 推送至 origin/{}", trimmed, trimmed)
                };
                GitOpResult {
                    ok: true,
                    message: msg,
                    logs,
                }
            } else {
                let detail = if !out.stderr.trim().is_empty() {
                    out.stderr.trim().to_string()
                } else {
                    out.stdout.trim().to_string()
                };
                GitOpResult {
                    ok: false,
                    message: format!("推送分支 `{}` 到 origin 失败: {}", trimmed, detail),
                    logs,
                }
            };
            to_json(res)
        }
        "fetch_remote" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                remote_name: Option<String>,
                op_id: Option<String>,
            }
            let p: P = parse_params(params)?;
            let _guard = ctx.locks.acquire_write_lock(&p.repo_path).await?;
            to_json(
                analyzer::fetch_remote_streaming(
                    Some(ctx.progress_sink()),
                    p.op_id.as_deref(),
                    &p.repo_path,
                    p.remote_name.as_deref(),
                )
                .await?,
            )
        }
        "execute_merge" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                source_branch: String,
                target_branch: String,
                no_ff: bool,
                push_after: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                operations::execute_merge(
                    &ctx.locks,
                    &p.repo_path,
                    &p.source_branch,
                    &p.target_branch,
                    p.no_ff,
                    p.push_after,
                )
                .await?,
            )
        }
        "rebuild_integration_branch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                target_branch: String,
                base_branch: String,
                feature_branches: Vec<String>,
                dry_run: bool,
                push_force: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                operations::rebuild_integration_branch(
                    &ctx.locks,
                    &p.repo_path,
                    &p.target_branch,
                    &p.base_branch,
                    &p.feature_branches,
                    p.dry_run,
                    p.push_force,
                )
                .await?,
            )
        }
        "sync_hotfix_batch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                hotfix_branch: String,
                target_branches: Vec<String>,
                push_after: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                operations::sync_hotfix_batch(
                    &ctx.locks,
                    &p.repo_path,
                    &p.hotfix_branch,
                    &p.target_branches,
                    p.push_after,
                )
                .await?,
            )
        }
        "list_backups" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(operations::list_backups(&p.repo_path).await?)
        }
        "rollback_backup" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                backup_ref: String,
                target_branch: String,
            }
            let p: P = parse_params(params)?;
            to_json(
                operations::rollback_backup(
                    &ctx.locks,
                    &p.repo_path,
                    &p.backup_ref,
                    &p.target_branch,
                )
                .await?,
            )
        }
        "list_platform_accounts" => to_json(platform::load_accounts(&ctx.data_dir)?),
        "save_platform_account" => {
            #[derive(Deserialize)]
            struct P {
                payload: SaveAccountPayload,
            }
            let p: P = parse_params(params)?;
            to_json(platform::save_account(&ctx.data_dir, p.payload).await?)
        }
        "delete_platform_account" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                account_id: String,
            }
            let p: P = parse_params(params)?;
            platform::remove_account(&ctx.data_dir, &p.account_id)?;
            Ok(Value::Null)
        }
        "fetch_remote_mrs" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            let remote_url = GitExecutor::run_raw(Path::new(&p.repo_path), &["remote", "get-url", "origin"])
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
            to_json(platform::fetch_repo_merge_requests(&ctx.data_dir, remote_url.as_deref()).await?)
        }
        "create_remote_mr" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                request: CreateMrRequest,
            }
            let p: P = parse_params(params)?;
            let _guard = ctx.locks.acquire_write_lock(&p.repo_path).await?;
            let remote_url = GitExecutor::run(Path::new(&p.repo_path), &["remote", "get-url", "origin"])
                .await
                .map_err(|e| format!("读取远端 origin 地址失败: {}", e))?;
            to_json(
                platform::create_remote_mr(
                    &ctx.data_dir,
                    Path::new(&p.repo_path),
                    remote_url.trim(),
                    &p.request,
                )
                .await?,
            )
        }
        "get_commit_detail" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                commit_hash: String,
            }
            let p: P = parse_params(params)?;
            to_json(workbench::get_commit_detail(&p.repo_path, &p.commit_hash).await?)
        }
        "get_commit_file_diff" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                commit_hash: String,
                file_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(
                workbench::get_commit_file_diff(&p.repo_path, &p.commit_hash, &p.file_path).await?,
            )
        }
        "get_working_tree_status" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(workbench::get_working_tree_status(&p.repo_path).await?)
        }
        "get_working_file_diff" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                file_path: String,
                staged: bool,
            }
            let p: P = parse_params(params)?;
            to_json(workbench::get_working_file_diff(&p.repo_path, &p.file_path, p.staged).await?)
        }
        "stage_files" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                paths: Vec<String>,
                stage_all: bool,
            }
            let p: P = parse_params(params)?;
            workbench::stage_files(&ctx.locks, &p.repo_path, &p.paths, p.stage_all).await?;
            Ok(Value::Null)
        }
        "unstage_files" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                paths: Vec<String>,
                unstage_all: bool,
            }
            let p: P = parse_params(params)?;
            workbench::unstage_files(&ctx.locks, &p.repo_path, &p.paths, p.unstage_all).await?;
            Ok(Value::Null)
        }
        "discard_files" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                tracked_paths: Vec<String>,
                untracked_paths: Vec<String>,
            }
            let p: P = parse_params(params)?;
            workbench::discard_files(
                &ctx.locks,
                &p.repo_path,
                &p.tracked_paths,
                &p.untracked_paths,
            )
            .await?;
            Ok(Value::Null)
        }
        "commit_changes" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                message: String,
                amend: bool,
                push_after: bool,
                op_id: Option<String>,
            }
            let p: P = parse_params(params)?;
            to_json(
                workbench::commit_changes(
                    Some(ctx.progress_sink()),
                    p.op_id.as_deref(),
                    &ctx.locks,
                    &p.repo_path,
                    &p.message,
                    p.amend,
                    p.push_after,
                )
                .await?,
            )
        }
        "checkout_branch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                branch_name: String,
                op_id: Option<String>,
            }
            let p: P = parse_params(params)?;
            to_json(
                workbench::checkout_branch(
                    Some(ctx.progress_sink()),
                    p.op_id.as_deref(),
                    &ctx.locks,
                    &p.repo_path,
                    &p.branch_name,
                )
                .await?,
            )
        }
        "pull_branch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                options: PullBranchOptions,
                op_id: Option<String>,
            }
            let p: P = parse_params(params)?;
            to_json(
                workbench::pull_branch(
                    Some(ctx.progress_sink()),
                    p.op_id.as_deref(),
                    &ctx.locks,
                    &p.repo_path,
                    p.options,
                )
                .await?,
            )
        }
        "revert_commit" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                commit_hash: String,
            }
            let p: P = parse_params(params)?;
            to_json(workbench::revert_commit(&ctx.locks, &p.repo_path, &p.commit_hash).await?)
        }
        "reset_branch_to_commit" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                commit_hash: String,
                mode: String,
            }
            let p: P = parse_params(params)?;
            to_json(
                workbench::reset_branch_to_commit(
                    &ctx.locks,
                    &p.repo_path,
                    &p.commit_hash,
                    &p.mode,
                )
                .await?,
            )
        }
        "delete_branch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                branch_name: String,
                force: bool,
                delete_remote: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                workbench::delete_branch(
                    &ctx.locks,
                    &p.repo_path,
                    &p.branch_name,
                    p.force,
                    p.delete_remote,
                )
                .await?,
            )
        }
        "add_to_gitignore" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                patterns: Vec<String>,
                use_local_exclude: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                extras::add_to_gitignore(&ctx.locks, &p.repo_path, &p.patterns, p.use_local_exclude)
                    .await?,
            )
        }
        "open_in_file_manager" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                relative_path: Option<String>,
            }
            let p: P = parse_params(params)?;
            extras::open_in_file_manager(&p.repo_path, p.relative_path.as_deref()).await?;
            Ok(Value::Null)
        }
        "open_in_terminal" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            extras::open_in_terminal(&p.repo_path).await?;
            Ok(Value::Null)
        }
        "open_in_editor" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                relative_path: Option<String>,
                editor: String,
            }
            let p: P = parse_params(params)?;
            extras::open_in_editor(&p.repo_path, p.relative_path.as_deref(), &p.editor).await?;
            Ok(Value::Null)
        }
        "scan_stale_branches" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                base_branch: Option<String>,
            }
            let p: P = parse_params(params)?;
            to_json(extras::scan_stale_branches(&p.repo_path, p.base_branch.as_deref()).await?)
        }
        "delete_branches_batch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                branch_names: Vec<String>,
                force: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                extras::delete_branches_batch(&ctx.locks, &p.repo_path, &p.branch_names, p.force)
                    .await?,
            )
        }
        "list_stashes" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(extras::list_stashes(&p.repo_path).await?)
        }
        "get_stash_detail" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                stash_ref: String,
            }
            let p: P = parse_params(params)?;
            to_json(extras::get_stash_detail(&p.repo_path, &p.stash_ref).await?)
        }
        "get_stash_file_diff" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                stash_ref: String,
                file_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(extras::get_stash_file_diff(&p.repo_path, &p.stash_ref, &p.file_path).await?)
        }
        "create_stash" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                message: Option<String>,
                include_untracked: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                extras::create_stash(
                    &ctx.locks,
                    &p.repo_path,
                    p.message.as_deref(),
                    p.include_untracked,
                )
                .await?,
            )
        }
        "apply_stash" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                stash_ref: String,
                pop: bool,
            }
            let p: P = parse_params(params)?;
            to_json(extras::apply_stash(&ctx.locks, &p.repo_path, &p.stash_ref, p.pop).await?)
        }
        "drop_stash" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                stash_ref: String,
            }
            let p: P = parse_params(params)?;
            to_json(extras::drop_stash(&ctx.locks, &p.repo_path, &p.stash_ref).await?)
        }
        "list_tags" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(extras::list_tags(&p.repo_path).await?)
        }
        "create_tag" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                tag_name: String,
                target_ref: String,
                annotated: bool,
                message: Option<String>,
                push_after: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                extras::create_tag(
                    &ctx.locks,
                    &p.repo_path,
                    &p.tag_name,
                    &p.target_ref,
                    p.annotated,
                    p.message.as_deref(),
                    p.push_after,
                )
                .await?,
            )
        }
        "push_tag" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                tag_name: String,
                remote_name: Option<String>,
            }
            let p: P = parse_params(params)?;
            to_json(
                extras::push_tag(
                    &ctx.locks,
                    &p.repo_path,
                    &p.tag_name,
                    p.remote_name.as_deref(),
                )
                .await?,
            )
        }
        "delete_tag" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                tag_name: String,
                delete_remote: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                extras::delete_tag(&ctx.locks, &p.repo_path, &p.tag_name, p.delete_remote)
                    .await?,
            )
        }
        "collect_multi_repo_commits" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
                author: Option<String>,
                since_ts: i64,
                until_ts: i64,
                exclude_merges: bool,
                all_branches: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                extras::collect_multi_repo_commits(
                    p.repo_paths,
                    p.author,
                    p.since_ts,
                    p.until_ts,
                    p.exclude_merges,
                    p.all_branches,
                )
                .await?,
            )
        }
        "collect_multi_repo_stats" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
                since_ts: i64,
                until_ts: i64,
                exclude_merges: bool,
                all_branches: bool,
                include_numstat: bool,
                exclude_noise_files: bool,
                max_commits_per_repo: Option<usize>,
            }
            let p: P = parse_params(params)?;
            to_json(
                extras::collect_multi_repo_stats(
                    p.repo_paths,
                    p.since_ts,
                    p.until_ts,
                    p.exclude_merges,
                    p.all_branches,
                    p.include_numstat,
                    p.exclude_noise_files,
                    p.max_commits_per_repo,
                )
                .await?,
            )
        }
        "scan_release_branches" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
            }
            let p: P = parse_params(params)?;
            to_json(release::scan_release_branches(p.repo_paths).await?)
        }
        "preflight_release_plan" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                items: Vec<ReleasePreflightInput>,
            }
            let p: P = parse_params(params)?;
            to_json(release::preflight_release_plan(p.items).await?)
        }
        "apply_hunk_patch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                patch_text: String,
                cached: bool,
                reverse: bool,
            }
            let p: P = parse_params(params)?;
            workbench::apply_hunk_patch(
                &ctx.locks,
                &p.repo_path,
                &p.patch_text,
                p.cached,
                p.reverse,
            )
            .await?;
            Ok(Value::Null)
        }
        "scan_staged_risks" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(workbench::scan_staged_risks(&p.repo_path).await?)
        }
        "get_file_history" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                file_path: String,
                limit: Option<usize>,
            }
            let p: P = parse_params(params)?;
            to_json(workbench::get_file_history(&p.repo_path, &p.file_path, p.limit).await?)
        }
        "compare_commits" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                base_hash: String,
                target_hash: String,
            }
            let p: P = parse_params(params)?;
            to_json(workbench::compare_commits(&p.repo_path, &p.base_hash, &p.target_hash).await?)
        }
        "get_compare_file_diff" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                base_hash: String,
                target_hash: String,
                file_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(
                workbench::get_compare_file_diff(
                    &p.repo_path,
                    &p.base_hash,
                    &p.target_hash,
                    &p.file_path,
                )
                .await?,
            )
        }
        "get_conflict_state" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::get_conflict_state(&p.repo_path).await?)
        }
        "get_file_conflict_chunks" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                file_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::get_file_conflict_chunks(&p.repo_path, &p.file_path).await?)
        }
        "resolve_conflict_file" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                file_path: String,
                resolved_content: String,
                stage_after: bool,
            }
            let p: P = parse_params(params)?;
            advanced::resolve_conflict_file(
                &ctx.locks,
                &p.repo_path,
                &p.file_path,
                &p.resolved_content,
                p.stage_after,
            )
            .await?;
            Ok(Value::Null)
        }
        "continue_repo_operation" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::continue_repo_operation(&ctx.locks, &p.repo_path).await?)
        }
        "abort_repo_operation" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::abort_repo_operation(&ctx.locks, &p.repo_path).await?)
        }
        "get_reflog" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                limit: Option<usize>,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::get_reflog(&p.repo_path, p.limit).await?)
        }
        "restore_reflog_branch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                target_hash: String,
                new_branch_name: String,
                checkout: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                advanced::restore_reflog_branch(
                    &ctx.locks,
                    &p.repo_path,
                    &p.target_hash,
                    &p.new_branch_name,
                    p.checkout,
                )
                .await?,
            )
        }
        "list_worktrees" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::list_worktrees(&p.repo_path).await?)
        }
        "create_parallel_worktree" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                dir_path: String,
                branch_name: String,
                create_new_branch: bool,
                base_ref: Option<String>,
            }
            let p: P = parse_params(params)?;
            to_json(
                advanced::create_parallel_worktree(
                    &ctx.locks,
                    &p.repo_path,
                    &p.dir_path,
                    &p.branch_name,
                    p.create_new_branch,
                    p.base_ref.as_deref(),
                )
                .await?,
            )
        }
        "remove_parallel_worktree" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                worktree_path: String,
                force: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                advanced::remove_parallel_worktree(
                    &ctx.locks,
                    &p.repo_path,
                    &p.worktree_path,
                    p.force,
                )
                .await?,
            )
        }
        "interactive_rebase" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                base_hash: String,
                entries: Vec<advanced::RebasePlanEntry>,
            }
            let p: P = parse_params(params)?;
            to_json(
                advanced::interactive_rebase(&ctx.locks, &p.repo_path, &p.base_hash, &p.entries)
                    .await?,
            )
        }
        "get_bisect_status" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::get_bisect_status(&p.repo_path).await?)
        }
        "bisect_start" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                bad_ref: String,
                good_ref: String,
            }
            let p: P = parse_params(params)?;
            to_json(
                advanced::bisect_start(&ctx.locks, &p.repo_path, &p.bad_ref, &p.good_ref).await?,
            )
        }
        "bisect_mark" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                verdict: String,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::bisect_mark(&ctx.locks, &p.repo_path, &p.verdict).await?)
        }
        "bisect_reset" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::bisect_reset(&ctx.locks, &p.repo_path).await?)
        }
        "generate_release_notes" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                from_ref: Option<String>,
                to_ref: Option<String>,
            }
            let p: P = parse_params(params)?;
            to_json(
                advanced::generate_release_notes(
                    &p.repo_path,
                    p.from_ref.as_deref(),
                    p.to_ref.as_deref(),
                )
                .await?,
            )
        }
        "batch_pull_repositories" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
            }
            let p: P = parse_params(params)?;
            to_json(advanced::batch_pull_repositories(&ctx.locks, &p.repo_paths).await)
        }
        "batch_checkout_repositories" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
                branch_name: String,
            }
            let p: P = parse_params(params)?;
            to_json(
                advanced::batch_checkout_repositories(&ctx.locks, &p.repo_paths, &p.branch_name)
                    .await,
            )
        }
        "batch_rebuild_test_repositories" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
                dry_run: bool,
                push_force: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                advanced::batch_rebuild_test_repositories(
                    &ctx.locks,
                    &p.repo_paths,
                    p.dry_run,
                    p.push_force,
                )
                .await,
            )
        }
        "merge_remote_mr" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                mr_number: u64,
                merge_method: String,
                remove_source_branch: bool,
            }
            let p: P = parse_params(params)?;
            let remote_url =
                GitExecutor::run(Path::new(&p.repo_path), &["remote", "get-url", "origin"])
                    .await
                    .map_err(|e| format!("读取远端地址失败: {}", e))?
                    .trim()
                    .to_string();
            to_json(
                platform::merge_remote_mr(
                    &ctx.data_dir,
                    &remote_url,
                    p.mr_number,
                    &p.merge_method,
                    p.remove_source_branch,
                )
                .await?,
            )
        }
        "publish_remote_release" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                tag_name: String,
                title: String,
                body: String,
                prerelease: bool,
            }
            let p: P = parse_params(params)?;
            let remote_url =
                GitExecutor::run(Path::new(&p.repo_path), &["remote", "get-url", "origin"])
                    .await
                    .map_err(|e| format!("读取远端地址失败: {}", e))?
                    .trim()
                    .to_string();
            to_json(
                platform::publish_remote_release(
                    &ctx.data_dir,
                    &remote_url,
                    &p.tag_name,
                    &p.title,
                    &p.body,
                    p.prerelease,
                )
                .await?,
            )
        }
        "save_workflow_config_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                config: WorkflowConfig,
            }
            let p: P = parse_params(params)?;
            to_json(save_workflow_config(&p.repo_path, &p.config)?)
        }
        "sync_workflow_config_to_repos_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                config: WorkflowConfig,
                target_repos: Vec<String>,
            }
            let p: P = parse_params(params)?;
            to_json(sync_workflow_config_to_repos(&p.config, &p.target_repos))
        }
        "unwatch_repository" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
            }
            let p: P = parse_params(params)?;
            ctx.watcher.unwatch_repo(&p.repo_path);
            Ok(Value::Null)
        }
        "scan_git_repositories" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                root_dir: String,
                max_depth: Option<usize>,
            }
            let p: P = parse_params(params)?;
            to_json(
                analyzer::scan_git_repositories(&p.root_dir, p.max_depth.unwrap_or(2)).await?,
            )
        }
        "batch_fetch_repositories" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
            }
            let p: P = parse_params(params)?;
            to_json(operations::batch_fetch_repositories(&ctx.locks, &p.repo_paths).await)
        }
        "batch_create_branch" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
                branch_name: String,
                base_branch_override: Option<String>,
                checkout: bool,
                push_to_remote: bool,
            }
            let p: P = parse_params(params)?;
            to_json(
                operations::batch_create_branch(
                    &ctx.locks,
                    &p.repo_paths,
                    &p.branch_name,
                    p.base_branch_override.as_deref(),
                    p.checkout,
                    p.push_to_remote,
                )
                .await,
            )
        }
        "get_commit_graph" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_path: String,
                branch_filter: Option<String>,
                include_remotes: bool,
                sort_mode: String,
                limit: Option<usize>,
            }
            let p: P = parse_params(params)?;
            to_json(
                workbench::get_commit_graph(
                    &p.repo_path,
                    p.branch_filter.as_deref(),
                    p.include_remotes,
                    &p.sort_mode,
                    p.limit.unwrap_or(150),
                )
                .await?,
            )
        }
        "get_repo_summaries" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                repo_paths: Vec<String>,
            }
            let p: P = parse_params(params)?;
            to_json(analyzer::get_repo_summaries(p.repo_paths).await)
        }
        "pick_directory" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                title: Option<String>,
            }
            let p: P = parse_params(params)?;
            let title = p.title.unwrap_or_else(|| "选择目录".to_string());
            pick_directory_native(title).await
        }
        "open_external_url" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                url: String,
            }
            let p: P = parse_params(params)?;
            open_external_url_native(&p.url)?;
            Ok(Value::Null)
        }
        "get_ui_storage" => {
            let _guard = ctx.ui_storage_lock.lock().await;
            let map = read_ui_storage_map(&ctx.data_dir)?;
            Ok(Value::Object(map))
        }
        "set_ui_storage" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                key: String,
                value: Option<String>,
            }
            let p: P = parse_params(params)?;
            let _guard = ctx.ui_storage_lock.lock().await;
            let mut map = read_ui_storage_map(&ctx.data_dir)?;
            match p.value {
                Some(v) => {
                    map.insert(p.key, Value::String(v));
                }
                None => {
                    map.remove(&p.key);
                }
            }
            write_ui_storage_map(&ctx.data_dir, &map)?;
            Ok(json!(true))
        }
        "check_plugin_update" => {
            to_json(crate::upgrade::check_update_structured().await?)
        }
        "execute_plugin_upgrade" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                force: Option<bool>,
                sync_plugins: Option<bool>,
            }
            let p: P = parse_params(params)?;
            to_json(
                crate::upgrade::execute_upgrade_structured(
                    p.force.unwrap_or(false),
                    p.sync_plugins.unwrap_or(true),
                )
                .await?,
            )
        }
        "ping" => Ok(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") })),
        other => Err(format!("未知 RPC 命令: {}", other)),
    }
}

fn ui_storage_path(data_dir: &Path) -> PathBuf {
    data_dir.join("ui-storage.json")
}

fn read_ui_storage_map(data_dir: &Path) -> Result<serde_json::Map<String, Value>, String> {
    let path = ui_storage_path(data_dir);
    if !path.exists() {
        return Ok(serde_json::Map::new());
    }
    let raw = std::fs::read_to_string(&path)
        .map_err(|e| format!("读取 UI 持久存储失败: {}", e))?;
    if raw.trim().is_empty() {
        return Ok(serde_json::Map::new());
    }
    match serde_json::from_str::<Value>(&raw) {
        Ok(Value::Object(map)) => Ok(map),
        _ => Ok(serde_json::Map::new()),
    }
}

fn write_ui_storage_map(
    data_dir: &Path,
    map: &serde_json::Map<String, Value>,
) -> Result<(), String> {
    std::fs::create_dir_all(data_dir)
        .map_err(|e| format!("创建数据目录失败: {}", e))?;
    let path = ui_storage_path(data_dir);
    let content = serde_json::to_string_pretty(&Value::Object(map.clone()))
        .map_err(|e| format!("序列化 UI 持久存储失败: {}", e))?;
    std::fs::write(&path, content)
        .map_err(|e| format!("写入 UI 持久存储失败: {}", e))
}

fn open_external_url_native(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("仅支持打开 http:// 或 https:// 外链".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
        return Ok(());
    }
}

async fn pick_directory_native(title: String) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let escaped = title.replace('\'', "''");
            let script = format!(
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
                 Add-Type -AssemblyName System.Windows.Forms; \
                 $owner = New-Object System.Windows.Forms.Form; \
                 $owner.TopMost = $true; \
                 $owner.ShowInTaskbar = $false; \
                 $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; \
                 $dlg.Description = '{}'; \
                 $dlg.ShowNewFolderButton = $true; \
                 if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $dlg.SelectedPath }}; \
                 $owner.Dispose()",
                escaped
            );
            let output = std::process::Command::new("powershell")
                .args(["-NoProfile", "-STA", "-Command", &script])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| format!("唤起目录选择器失败: {}", e))?;
            if !output.status.success() {
                let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
                if err.is_empty() {
                    return Ok(Value::Null);
                }
                return Err(format!("目录选择器执行失败: {}", err));
            }
            let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if selected.is_empty() {
                Ok(Value::Null)
            } else {
                Ok(Value::String(selected))
            }
        }

        #[cfg(target_os = "macos")]
        {
            let escaped = title.replace('\\', "\\\\").replace('"', "\\\"");
            let script = format!("POSIX path of (choose folder with prompt \"{}\")", escaped);
            let output = std::process::Command::new("osascript")
                .args(["-e", &script])
                .output()
                .map_err(|e| format!("唤起目录选择器失败: {}", e))?;
            if !output.status.success() {
                return Ok(Value::Null);
            }
            let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if selected.is_empty() {
                Ok(Value::Null)
            } else {
                Ok(Value::String(selected.trim_end_matches('/').to_string()))
            }
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let output = std::process::Command::new("zenity")
                .args(["--file-selection", "--directory", &format!("--title={}", title)])
                .output()
                .map_err(|e| format!("唤起目录选择器失败（请确认已安装 zenity）: {}", e))?;
            if !output.status.success() {
                return Ok(Value::Null);
            }
            let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if selected.is_empty() {
                Ok(Value::Null)
            } else {
                Ok(Value::String(selected))
            }
        }
    })
    .await
    .map_err(|e| format!("目录选择任务异常中断: {}", e))?
}

/// 启动并发 JSON-RPC 2.0 over stdio 守护服务（供 VS Code / Cursor 扩展使用）
pub async fn run_rpc_server(data_dir: PathBuf) -> Result<(), String> {
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<Value>();
    let ctx = Arc::new(RpcContext::new(data_dir, out_tx));

    let writer_handle = tokio::spawn(async move {
        let mut stdout = io::stdout();
        while let Some(msg) = out_rx.recv().await {
            if let Ok(mut line) = serde_json::to_string(&msg) {
                line.push('\n');
                if stdout.write_all(line.as_bytes()).await.is_err() {
                    break;
                }
                let _ = stdout.flush().await;
            }
        }
    });

    ctx.emit_event("gbs://ready", json!({ "version": env!("CARGO_PKG_VERSION") }));

    let stdin = io::stdin();
    let mut reader = BufReader::new(stdin).lines();
    while let Some(line) = reader
        .next_line()
        .await
        .map_err(|e| format!("读取 RPC stdin 失败: {}", e))?
    {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                let _ = ctx.out_tx.send(json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32700, "message": format!("JSON 解析失败: {}", e) }
                }));
                continue;
            }
        };

        let Some(req_id) = req.get("id").cloned() else {
            continue;
        };
        let method = req
            .get("method")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let params = req.get("params").cloned().unwrap_or_else(|| json!({}));
        let ctx_clone = Arc::clone(&ctx);

        tokio::spawn(async move {
            let resp = match dispatch_rpc_method(&ctx_clone, &method, params).await {
                Ok(result) => json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": result
                }),
                Err(msg) => json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": { "code": -32000, "message": msg }
                }),
            };
            let _ = ctx_clone.out_tx.send(resp);
        });
    }

    drop(ctx);
    let _ = writer_handle.await;
    Ok(())
}
