use gbs_core::git::analyzer;
use gbs_core::git::executor::{GitExecutor, GitOpResult, GitProgressEvent, ProgressSink, SharedProgressSink};
use gbs_core::git::operations;
use gbs_core::git::workbench::{self, PullBranchOptions};
use gbs_core::git::worktree::RepoLockRegistry;
use gbs_core::platform::{self, CreateMrRequest, SaveAccountPayload};
use gbs_core::watcher::{RepoWatchEvent, RepoWatcherState, WatchEventSink};
use gbs_core::workflow::config::{load_workflow_config, save_workflow_config};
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
}

impl RpcContext {
    pub fn new(data_dir: PathBuf, out_tx: mpsc::UnboundedSender<Value>) -> Self {
        Self {
            locks: RepoLockRegistry::default(),
            watcher: RepoWatcherState::default(),
            data_dir,
            out_tx,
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
        "ping" => Ok(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") })),
        other => Err(format!("未知 RPC 命令: {}", other)),
    }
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
