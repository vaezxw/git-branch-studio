use crate::guard::check_git_command;
use crate::mcp::{handle_json_rpc, McpContext};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

struct TempGitRepo {
    path: PathBuf,
    data_dir: PathBuf,
}

impl TempGitRepo {
    fn create() -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let root = std::env::temp_dir().join(format!("gbs-test-{}-{}", std::process::id(), nanos));
        let repo = root.join("repo");
        let data_dir = root.join("data");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&data_dir).unwrap();

        Self::git(&repo, &["init", "-b", "main"]);
        Self::git(&repo, &["config", "user.name", "GBS Test"]);
        Self::git(&repo, &["config", "user.email", "gbs@example.com"]);

        std::fs::write(repo.join("README.md"), "# GBS Test Repo\n").unwrap();
        Self::git(&repo, &["add", "-A"]);
        Self::git(&repo, &["commit", "-m", "chore: initial commit"]);
        Self::git(&repo, &["branch", "test", "main"]);

        Self { path: repo, data_dir }
    }

    fn git(repo: &Path, args: &[&str]) {
        let out = Command::new("git")
            .current_dir(repo)
            .args(args)
            .output()
            .expect("执行测试 git 命令失败");
        assert!(
            out.status.success(),
            "git {:?} 失败: {}",
            args,
            String::from_utf8_lossy(&out.stderr)
        );
    }
}

impl Drop for TempGitRepo {
    fn drop(&mut self) {
        if let Some(parent) = self.path.parent() {
            let _ = std::fs::remove_dir_all(parent);
        }
    }
}

async fn call_tool(ctx: &McpContext, id: u64, name: &str, arguments: Value) -> Value {
    let req = json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": "tools/call",
        "params": {
            "name": name,
            "arguments": arguments
        }
    })
    .to_string();
    let resp = handle_json_rpc(ctx, &req).await.expect("tools/call 必须有响应");
    resp["result"].clone()
}

#[tokio::test]
async fn test_guard_blocks_dangerous_git_commands() {
    let tmp = TempGitRepo::create();

    // 在 main 分支上合并 test：必须拦截
    let v1 = check_git_command(Some(&tmp.path), "git merge origin/test").await;
    assert!(!v1.allowed, "应拦截向 main 合并 origin/test");

    // 在 main 分支上拉取 test：必须拦截
    let v2 = check_git_command(Some(&tmp.path), "git pull origin test").await;
    assert!(!v2.allowed, "应拦截从 test 拉取到 main");

    // 基于 test 创建 feat 分支：必须拦截
    let v3 = check_git_command(Some(&tmp.path), "git checkout -b feat/bad test").await;
    assert!(!v3.allowed, "应拦截基于 test 创建 feat 分支");

    // 对受保护分支强推：必须拦截
    let v4 = check_git_command(Some(&tmp.path), "git push --force origin main").await;
    assert!(!v4.allowed, "应拦截对 main 强制推送");

    // 常规安全命令：放行
    let ok1 = check_git_command(Some(&tmp.path), "git status").await;
    assert!(ok1.allowed, "git status 应放行");

    let ok2 = check_git_command(Some(&tmp.path), "git checkout -b feat/good main").await;
    assert!(ok2.allowed, "基于 main 创建 feat/good 应放行");
}

#[tokio::test]
async fn test_mcp_end_to_end_workflow() {
    let tmp = TempGitRepo::create();
    let repo_str = tmp.path.to_string_lossy().into_owned();
    let ctx = McpContext::new(tmp.data_dir.clone());

    // 1. initialize 与通知
    let init_resp = handle_json_rpc(
        &ctx,
        r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}"#,
    )
    .await
    .unwrap();
    assert_eq!(init_resp["result"]["serverInfo"]["name"], "git-branch-studio");

    let notif = handle_json_rpc(&ctx, r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).await;
    assert!(notif.is_none(), "通知不应产生 JSON-RPC 响应");

    // 2. tools/list 应包含 16 个工具（13 模型可见 + 3 App-only）
    let list_resp = handle_json_rpc(&ctx, r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#)
        .await
        .unwrap();
    let tools = list_resp["result"]["tools"].as_array().unwrap();
    assert_eq!(tools.len(), 16);

    // 2.1 验证 resources/list 与 resources/read（MCP Apps SEP-1865）
    let res_list = handle_json_rpc(&ctx, r#"{"jsonrpc":"2.0","id":201,"method":"resources/list"}"#)
        .await
        .unwrap();
    let resources = res_list["result"]["resources"].as_array().unwrap();
    assert_eq!(resources.len(), 1);
    assert_eq!(resources[0]["uri"], "ui://git-branch-studio/workbench.html");

    let res_read = handle_json_rpc(
        &ctx,
        r#"{"jsonrpc":"2.0","id":202,"method":"resources/read","params":{"uri":"ui://git-branch-studio/workbench.html"}}"#,
    )
    .await
    .unwrap();
    let html_text = res_read["result"]["contents"][0]["text"].as_str().unwrap();
    assert!(html_text.contains("<!doctype html") || html_text.contains("<!DOCTYPE html"));

    // 2.2 验证 gbs_open_workbench 空参数 {} 调用安全降级
    let wb_empty = call_tool(&ctx, 203, "gbs_open_workbench", json!({})).await;
    assert_eq!(wb_empty["isError"], false);

    // 3. 巡检仓库
    let inspect = call_tool(&ctx, 3, "gbs_inspect_repo", json!({ "repoPath": repo_str })).await;
    assert_eq!(inspect["isError"], false);
    assert_eq!(inspect["structuredContent"]["currentBranch"], "main");

    // 4. 拦截从 test 创建 feat 分支
    let bad_branch = call_tool(
        &ctx,
        4,
        "gbs_create_branch",
        json!({
            "repoPath": repo_str,
            "branchName": "feat/polluted",
            "baseBranch": "test"
        }),
    )
    .await;
    assert_eq!(bad_branch["isError"], true);

    // 5. 允许从 main 创建 feat/demo 并提交一个改动
    let good_branch = call_tool(
        &ctx,
        5,
        "gbs_create_branch",
        json!({
            "repoPath": repo_str,
            "branchName": "feat/demo",
            "baseBranch": "main",
            "checkout": true
        }),
    )
    .await;
    assert_eq!(good_branch["isError"], false);

    std::fs::write(tmp.path.join("feature.txt"), "hello gbs\n").unwrap();
    TempGitRepo::git(&tmp.path, &["add", "-A"]);
    TempGitRepo::git(&tmp.path, &["commit", "-m", "feat: add feature.txt"]);
    TempGitRepo::git(&tmp.path, &["checkout", "main"]);

    // 6. 合并预检（feat/demo -> test 允许且无冲突）
    let preview = call_tool(
        &ctx,
        6,
        "gbs_preview_merge",
        json!({
            "repoPath": repo_str,
            "sourceBranch": "feat/demo",
            "targetBranch": "test"
        }),
    )
    .await;
    assert_eq!(preview["isError"], false);
    assert_eq!(preview["structuredContent"]["ruleAllowed"], true);
    assert_eq!(preview["structuredContent"]["hasConflicts"], false);

    // 7. 两阶段执行合并：未传 confirmed 仅预检
    let merge_dry = call_tool(
        &ctx,
        7,
        "gbs_execute_merge",
        json!({
            "repoPath": repo_str,
            "sourceBranch": "feat/demo",
            "targetBranch": "test"
        }),
    )
    .await;
    assert_eq!(merge_dry["structuredContent"]["requiresConfirmation"], true);

    // 8. confirmed=true 执行隔离合并并生成备份快照
    let merge_exec = call_tool(
        &ctx,
        8,
        "gbs_execute_merge",
        json!({
            "repoPath": repo_str,
            "sourceBranch": "feat/demo",
            "targetBranch": "test",
            "confirmed": true
        }),
    )
    .await;
    assert_eq!(merge_exec["isError"], false);
    assert_eq!(merge_exec["structuredContent"]["success"], true);
    assert!(merge_exec["structuredContent"]["backupRef"].as_str().is_some());

    // 9. 验证快照列表可查到刚生成的快照
    let backups = call_tool(&ctx, 9, "gbs_list_backups", json!({ "repoPath": repo_str })).await;
    assert_eq!(backups["isError"], false);
    assert!(!backups["structuredContent"]["backups"].as_array().unwrap().is_empty());

    // 10. 验证 RPC dispatch_rpc_method 可直接调用 open_repository
    let (tx, _rx) = tokio::sync::mpsc::unbounded_channel();
    let rpc_ctx = crate::rpc::RpcContext::new(tmp.data_dir.clone(), tx);
    let rpc_snap = crate::rpc::dispatch_rpc_method(
        &rpc_ctx,
        "open_repository",
        json!({ "repoPath": repo_str }),
    )
    .await
    .expect("RPC open_repository 应成功");
    assert_eq!(rpc_snap["currentBranch"], "main");

    // 11. 验证 App-only gbs_ui_invoke 透传 open_repository 与 ui-storage 读写
    let ui_open = call_tool(
        &ctx,
        10,
        "gbs_ui_invoke",
        json!({
            "cmd": "open_repository",
            "args": { "repoPath": repo_str }
        }),
    )
    .await;
    assert_eq!(ui_open["isError"], false);
    assert_eq!(ui_open["structuredContent"]["ok"], true);
    assert_eq!(ui_open["structuredContent"]["result"]["currentBranch"], "main");

    let ui_set = call_tool(
        &ctx,
        11,
        "gbs_ui_invoke",
        json!({
            "cmd": "set_ui_storage",
            "args": { "key": "git-branch-studio:test-key", "value": "hello-mcp-ui" }
        }),
    )
    .await;
    assert_eq!(ui_set["isError"], false);
    assert_eq!(ui_set["structuredContent"]["result"], true);

    let ui_get = call_tool(
        &ctx,
        12,
        "gbs_ui_invoke",
        json!({
            "cmd": "get_ui_storage",
            "args": {}
        }),
    )
    .await;
    assert_eq!(ui_get["isError"], false);
    assert_eq!(
        ui_get["structuredContent"]["result"]["git-branch-studio:test-key"],
        "hello-mcp-ui"
    );
}

#[test]
fn test_setup_merges_cursor_and_codex_configs_without_clobbering() {
    let existing_json = r#"{"mcpServers":{"other":{"command":"npx","args":["other"]}}}"#;
    let merged = crate::setup::merge_mcp_json_content(
        Some(existing_json),
        "git-branch-studio",
        "C:/Tools/gbs.exe",
    )
    .unwrap();
    let parsed: Value = serde_json::from_str(&merged).unwrap();
    assert_eq!(parsed["mcpServers"]["other"]["command"], "npx");
    assert_eq!(
        parsed["mcpServers"]["git-branch-studio"]["command"],
        "C:/Tools/gbs.exe"
    );

    let existing_toml = "model = \"gpt-5-codex\"\n\n[mcp_servers.other]\ncommand = \"echo\"\n";
    let updated_toml = crate::setup::upsert_codex_mcp_toml(Some(existing_toml), "C:/Tools/gbs.exe");
    assert!(updated_toml.contains("[mcp_servers.other]"));
    assert!(updated_toml.contains("[mcp_servers.git-branch-studio]"));
    assert!(updated_toml.contains("C:/Tools/gbs.exe"));

    // 幂等更新：再次写入不会产生重复段
    let updated_again =
        crate::setup::upsert_codex_mcp_toml(Some(&updated_toml), "D:/New/gbs.exe");
    assert_eq!(
        updated_again.matches("[mcp_servers.git-branch-studio]").count(),
        1
    );
    assert!(updated_again.contains("D:/New/gbs.exe"));
}

#[test]
fn test_upgrade_semver_and_safe_replace() {
    assert!(crate::upgrade::is_newer_version("v0.3.5", "0.3.4"));
    assert!(crate::upgrade::is_newer_version("0.4.0", "0.3.9"));
    assert!(!crate::upgrade::is_newer_version("v0.3.4", "0.3.4"));
    assert!(!crate::upgrade::is_newer_version("v0.3.3", "0.3.4"));

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_dir = std::env::temp_dir().join(format!("gbs-upg-test-{}-{}", std::process::id(), nanos));
    std::fs::create_dir_all(&tmp_dir).unwrap();
    let old_file = tmp_dir.join("gbs.exe");
    let new_file = tmp_dir.join("gbs.new.exe");
    std::fs::write(&old_file, b"old-binary").unwrap();
    std::fs::write(&new_file, b"new-binary").unwrap();

    crate::upgrade::replace_executable_safe(&new_file, &old_file).unwrap();
    assert_eq!(std::fs::read(&old_file).unwrap(), b"new-binary");

    let _ = std::fs::remove_dir_all(&tmp_dir);
}
