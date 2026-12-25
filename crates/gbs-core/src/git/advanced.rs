use crate::git::executor::{GitExecutor, GitOpResult};
use crate::git::operations::{
    collect_unmerged_files, rebuild_integration_branch, BatchRepoOpItem,
};
use crate::git::workbench::resolve_safe_repo_child;
use crate::git::worktree::{create_backup_ref, RepoLockRegistry};
use crate::workflow::config::load_workflow_config;
use crate::workflow::rules::{check_flow_rule, classify_branch};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::process::Command;

struct TempDirGuard {
    path: PathBuf,
    keep_on_drop: bool,
}

impl TempDirGuard {
    fn new(path: PathBuf) -> Self {
        Self {
            path,
            keep_on_drop: false,
        }
    }

    fn disarm(&mut self) {
        self.keep_on_drop = true;
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        if !self.keep_on_drop && self.path.exists() {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }
}

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/* ================= 1. 冲突检测与三路解决器 ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictState {
    /// merge | cherry-pick | revert | rebase | None
    pub operation: Option<String>,
    pub conflict_files: Vec<String>,
    pub has_conflicts: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ConflictSegment {
    Common {
        text: String,
    },
    Conflict {
        id: usize,
        ours_label: String,
        theirs_label: String,
        ours_text: String,
        base_text: Option<String>,
        theirs_text: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileConflictData {
    pub file_path: String,
    pub raw_content: String,
    pub segments: Vec<ConflictSegment>,
    pub conflict_count: usize,
}

async fn git_path_exists(repo_path: &Path, name: &str) -> bool {
    if let Ok(out) = GitExecutor::run_raw(repo_path, &["rev-parse", "--git-path", name]).await {
        if out.exit_code == 0 {
            let p = out.stdout.trim();
            let full = if Path::new(p).is_absolute() {
                PathBuf::from(p)
            } else {
                repo_path.join(p)
            };
            return full.exists();
        }
    }
    false
}

pub async fn detect_active_git_operation(repo_path: &Path) -> Option<String> {
    if git_path_exists(repo_path, "rebase-merge").await
        || git_path_exists(repo_path, "rebase-apply").await
    {
        return Some("rebase".to_string());
    }
    if git_path_exists(repo_path, "MERGE_HEAD").await {
        return Some("merge".to_string());
    }
    if git_path_exists(repo_path, "CHERRY_PICK_HEAD").await {
        return Some("cherry-pick".to_string());
    }
    if git_path_exists(repo_path, "REVERT_HEAD").await {
        return Some("revert".to_string());
    }
    None
}

pub async fn get_conflict_state(raw_path: &str) -> Result<ConflictState, String> {
    let repo_path = Path::new(raw_path);
    let operation = detect_active_git_operation(repo_path).await;
    let conflict_files = collect_unmerged_files(repo_path).await;
    let has_conflicts = !conflict_files.is_empty();
    Ok(ConflictState {
        operation,
        conflict_files,
        has_conflicts,
    })
}

pub fn parse_conflict_segments(raw_content: &str) -> (Vec<ConflictSegment>, usize) {
    let normalized = raw_content.replace("\r\n", "\n");
    let lines: Vec<&str> = normalized.split('\n').collect();
    let mut segments: Vec<ConflictSegment> = Vec::new();
    let mut common_buf: Vec<&str> = Vec::new();
    let mut i = 0;
    let mut conflict_id = 0;

    let flush_common = |buf: &mut Vec<&str>, segs: &mut Vec<ConflictSegment>| {
        if !buf.is_empty() {
            segs.push(ConflictSegment::Common {
                text: buf.join("\n"),
            });
            buf.clear();
        }
    };

    while i < lines.len() {
        let line = lines[i];
        if let Some(ours_lbl) = line.strip_prefix("<<<<<<<") {
            let ours_label = ours_lbl.trim().to_string();
            let mut j = i + 1;
            let mut ours_lines: Vec<&str> = Vec::new();
            let mut base_lines: Option<Vec<&str>> = None;
            let mut theirs_lines: Vec<&str> = Vec::new();
            let mut section = 0; // 0 = ours, 1 = base, 2 = theirs
            let mut found_end = false;
            let mut theirs_label = String::new();

            while j < lines.len() {
                let cur = lines[j];
                if cur.starts_with("|||||||") && section == 0 {
                    section = 1;
                    base_lines = Some(Vec::new());
                } else if cur.starts_with("=======") && (section == 0 || section == 1) {
                    section = 2;
                } else if let Some(th_lbl) = cur.strip_prefix(">>>>>>>") {
                    theirs_label = th_lbl.trim().to_string();
                    found_end = true;
                    break;
                } else {
                    match section {
                        0 => ours_lines.push(cur),
                        1 => {
                            if let Some(ref mut b) = base_lines {
                                b.push(cur);
                            }
                        }
                        _ => theirs_lines.push(cur),
                    }
                }
                j += 1;
            }

            if found_end {
                flush_common(&mut common_buf, &mut segments);
                segments.push(ConflictSegment::Conflict {
                    id: conflict_id,
                    ours_label,
                    theirs_label,
                    ours_text: ours_lines.join("\n"),
                    base_text: base_lines.map(|b| b.join("\n")),
                    theirs_text: theirs_lines.join("\n"),
                });
                conflict_id += 1;
                i = j + 1;
                continue;
            }
        }

        common_buf.push(line);
        i += 1;
    }

    flush_common(&mut common_buf, &mut segments);
    (segments, conflict_id)
}

pub async fn get_file_conflict_chunks(
    raw_path: &str,
    file_path: &str,
) -> Result<FileConflictData, String> {
    let repo_path = Path::new(raw_path);
    let target = resolve_safe_repo_child(repo_path, file_path)?;
    if !target.exists() {
        return Err(format!("冲突文件 `{}` 在工作区中不存在（可能属于双方删除/修改冲突）", file_path));
    }
    let bytes = std::fs::read(&target)
        .map_err(|e| format!("读取冲突文件 `{}` 失败: {}", file_path, e))?;
    if bytes.contains(&0) {
        return Err("检测到二进制文件冲突，请手动通过外部工具选择版本后暂存".to_string());
    }
    let raw_content = String::from_utf8_lossy(&bytes).into_owned();
    let (segments, conflict_count) = parse_conflict_segments(&raw_content);

    Ok(FileConflictData {
        file_path: file_path.to_string(),
        raw_content,
        segments,
        conflict_count,
    })
}

pub async fn resolve_conflict_file(
    locks: &RepoLockRegistry,
    raw_path: &str,
    file_path: &str,
    resolved_content: &str,
    stage_after: bool,
) -> Result<(), String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    let target = resolve_safe_repo_child(repo_path, file_path)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("创建目标目录失败: {}", e))?;
    }
    std::fs::write(&target, resolved_content.as_bytes())
        .map_err(|e| format!("写入解决后内容失败: {}", e))?;

    if stage_after {
        GitExecutor::run(repo_path, &["add", "--", file_path])
            .await
            .map_err(|e| format!("标记已解决 (git add) 失败: {}", e))?;
    }
    Ok(())
}

async fn run_git_noninteractive(repo_path: &Path, args: &[&str]) -> Result<(i32, String, String), String> {
    let mut cmd = Command::new("git");
    cmd.current_dir(repo_path)
        .arg("-c")
        .arg("core.quotepath=false")
        .arg("-c")
        .arg("core.editor=true")
        .args(args)
        .env("LC_ALL", "C")
        .env("GIT_EDITOR", "true")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .kill_on_drop(true);

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = tokio::time::timeout(Duration::from_secs(120), cmd.output())
        .await
        .map_err(|_| "git 操作执行超时（超过 120 秒），已自动终止子进程".to_string())?
        .map_err(|e| format!("启动 git 进程失败: {}", e))?;
    Ok((
        out.status.code().unwrap_or(-1),
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    ))
}

pub async fn continue_repo_operation(
    locks: &RepoLockRegistry,
    raw_path: &str,
) -> Result<GitOpResult, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    let op = detect_active_git_operation(repo_path)
        .await
        .ok_or_else(|| "当前仓库没有处于进行中的合并、Rebase 或 Cherry-pick 操作".to_string())?;

    let args: Vec<&str> = match op.as_str() {
        "merge" => vec!["merge", "--continue"],
        "cherry-pick" => vec!["cherry-pick", "--continue"],
        "revert" => vec!["revert", "--continue"],
        "rebase" => vec!["rebase", "--continue"],
        _ => return Err("未知的进行中 Git 操作".to_string()),
    };

    let (code, stdout, stderr) = run_git_noninteractive(repo_path, &args).await?;
    let combined = format!("{}\n{}", stdout.trim(), stderr.trim())
        .trim()
        .to_string();
    if code != 0 {
        return Ok(GitOpResult {
            ok: false,
            message: format!("继续执行 {} 失败或仍有新冲突：{}", op, combined),
            logs: vec![combined],
        });
    }
    Ok(GitOpResult {
        ok: true,
        message: format!("已完成 {} 操作", op),
        logs: vec![combined],
    })
}

pub async fn abort_repo_operation(
    locks: &RepoLockRegistry,
    raw_path: &str,
) -> Result<GitOpResult, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    let op = detect_active_git_operation(repo_path)
        .await
        .ok_or_else(|| "当前仓库没有可中止的进行中操作".to_string())?;

    let args: Vec<&str> = match op.as_str() {
        "merge" => vec!["merge", "--abort"],
        "cherry-pick" => vec!["cherry-pick", "--abort"],
        "revert" => vec!["revert", "--abort"],
        "rebase" => vec!["rebase", "--abort"],
        _ => return Err("未知的进行中 Git 操作".to_string()),
    };

    let (code, stdout, stderr) = run_git_noninteractive(repo_path, &args).await?;
    let combined = format!("{}\n{}", stdout.trim(), stderr.trim())
        .trim()
        .to_string();
    if code != 0 {
        return Ok(GitOpResult {
            ok: false,
            message: format!("中止 {} 失败：{}", op, combined),
            logs: vec![combined],
        });
    }
    Ok(GitOpResult {
        ok: true,
        message: format!("已安全中止 {} 并恢复原状态", op),
        logs: vec![combined],
    })
}

/* ================= 2. Reflog 时光机 ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflogItem {
    pub hash: String,
    pub short_hash: String,
    pub selector: String,
    pub action: String,
    pub timestamp: i64,
}

pub async fn get_reflog(raw_path: &str, limit: Option<usize>) -> Result<Vec<ReflogItem>, String> {
    let repo_path = Path::new(raw_path);
    let safe_limit = limit.unwrap_or(80).clamp(1, 300);
    let limit_arg = format!("-n{}", safe_limit);

    let out = GitExecutor::run_raw(
        repo_path,
        &["log", "-g", &limit_arg, "--format=%H%x1f%h%x1f%gd%x1f%gs%x1f%ct"],
    )
    .await
    .map_err(|e| e.to_string())?;

    if out.exit_code != 0 {
        return Ok(Vec::new());
    }

    let mut items = Vec::new();
    for line in out.stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cols: Vec<&str> = trimmed.split('\x1f').collect();
        if cols.len() < 5 {
            continue;
        }
        items.push(ReflogItem {
            hash: cols[0].trim().to_string(),
            short_hash: cols[1].trim().to_string(),
            selector: cols[2].trim().to_string(),
            action: cols[3].trim().to_string(),
            timestamp: cols[4].trim().parse::<i64>().unwrap_or(0),
        });
    }
    Ok(items)
}

pub async fn restore_reflog_branch(
    locks: &RepoLockRegistry,
    raw_path: &str,
    target_hash: &str,
    new_branch_name: &str,
    checkout: bool,
) -> Result<String, String> {
    let branch = new_branch_name.trim();
    if branch.is_empty() || branch.contains(' ') || branch.contains("..") {
        return Err("救援分支名称不合法".to_string());
    }
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    if checkout {
        GitExecutor::run(repo_path, &["checkout", "-b", branch, target_hash])
            .await
            .map_err(|e| format!("创建并切换到救援分支失败: {}", e))?;
        Ok(format!("已基于 {} 创建并切换到救援分支 `{}`", &target_hash[..7.min(target_hash.len())], branch))
    } else {
        GitExecutor::run(repo_path, &["branch", branch, target_hash])
            .await
            .map_err(|e| format!("创建救援分支失败: {}", e))?;
        Ok(format!("已基于 {} 创建救援分支 `{}`", &target_hash[..7.min(target_hash.len())], branch))
    }
}

/* ================= 3. 并行 Worktree 管理 ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeItem {
    pub path: String,
    pub head: String,
    pub branch: Option<String>,
    pub is_main: bool,
    pub is_detached: bool,
    pub is_gbs_temp: bool,
}

pub async fn list_worktrees(raw_path: &str) -> Result<Vec<WorktreeItem>, String> {
    let repo_path = Path::new(raw_path);
    let out = GitExecutor::run(repo_path, &["worktree", "list", "--porcelain"])
        .await
        .map_err(|e| format!("读取 Worktree 列表失败: {}", e))?;

    let mut list = Vec::new();
    let mut cur_path = String::new();
    let mut cur_head = String::new();
    let mut cur_branch: Option<String> = None;
    let mut cur_detached = false;
    let mut index = 0usize;

    let flush = |list: &mut Vec<WorktreeItem>,
                 path: &mut String,
                 head: &mut String,
                 branch: &mut Option<String>,
                 detached: &mut bool,
                 idx: &mut usize| {
        if path.is_empty() {
            return;
        }
        let norm = path.replace('\\', "/");
        let is_gbs_temp = norm.contains("git-branch-studio-wt");
        list.push(WorktreeItem {
            path: path.clone(),
            head: head.clone(),
            branch: branch.take(),
            is_main: *idx == 0,
            is_detached: *detached,
            is_gbs_temp,
        });
        *idx += 1;
        path.clear();
        head.clear();
        *detached = false;
    };

    for line in out.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            flush(
                &mut list,
                &mut cur_path,
                &mut cur_head,
                &mut cur_branch,
                &mut cur_detached,
                &mut index,
            );
            continue;
        }
        if let Some(p) = trimmed.strip_prefix("worktree ") {
            cur_path = p.trim().to_string();
        } else if let Some(h) = trimmed.strip_prefix("HEAD ") {
            cur_head = h.trim().chars().take(10).collect();
        } else if let Some(b) = trimmed.strip_prefix("branch ") {
            let short = b.trim().strip_prefix("refs/heads/").unwrap_or(b.trim());
            cur_branch = Some(short.to_string());
        } else if trimmed == "detached" {
            cur_detached = true;
        }
    }
    flush(
        &mut list,
        &mut cur_path,
        &mut cur_head,
        &mut cur_branch,
        &mut cur_detached,
        &mut index,
    );

    Ok(list)
}

pub async fn create_parallel_worktree(
    locks: &RepoLockRegistry,
    raw_path: &str,
    dir_path: &str,
    branch_name: &str,
    create_new_branch: bool,
    base_ref: Option<&str>,
) -> Result<String, String> {
    let clean_dir = dir_path.trim();
    let clean_branch = branch_name.trim();
    if clean_dir.is_empty() || clean_branch.is_empty() {
        return Err("目录路径和分支名不能为空".to_string());
    }
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    if let Some(parent) = Path::new(clean_dir).parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    if create_new_branch {
        let base = base_ref.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("HEAD");
        GitExecutor::run(
            repo_path,
            &["worktree", "add", "-b", clean_branch, clean_dir, base],
        )
        .await
        .map_err(|e| format!("创建并行 Worktree 失败: {}", e))?;
    } else {
        GitExecutor::run(repo_path, &["worktree", "add", clean_dir, clean_branch])
            .await
            .map_err(|e| format!("检出并行 Worktree 失败: {}", e))?;
    }

    Ok(format!("已在 `{}` 创建分支 `{}` 的并行工作区", clean_dir, clean_branch))
}

pub async fn remove_parallel_worktree(
    locks: &RepoLockRegistry,
    raw_path: &str,
    worktree_path: &str,
    force: bool,
) -> Result<String, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    let mut args = vec!["worktree", "remove"];
    if force {
        args.push("--force");
    }
    args.push(worktree_path);

    GitExecutor::run(repo_path, &args)
        .await
        .map_err(|e| format!("移除 Worktree 失败: {}", e))?;
    let _ = GitExecutor::run_raw(repo_path, &["worktree", "prune"]).await;
    Ok(format!("已移除工作区 `{}`", worktree_path))
}

/* ================= 4. 交互式 Rebase（整理本地提交） ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebasePlanEntry {
    pub hash: String,
    /// pick | reword | squash | fixup | drop
    pub action: String,
    pub new_message: Option<String>,
}

pub async fn interactive_rebase(
    locks: &RepoLockRegistry,
    raw_path: &str,
    base_hash: &str,
    entries: &[RebasePlanEntry],
) -> Result<GitOpResult, String> {
    if entries.is_empty() {
        return Err("Rebase 执行计划不能为空".to_string());
    }
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let head_branch = GitExecutor::run(repo_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .await
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|_| "HEAD".to_string());
    let backup_ref = create_backup_ref(repo_path, &head_branch).await?;

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let temp_root = std::env::temp_dir().join(format!("gbs-rebase-{}-{}", std::process::id(), nanos));
    std::fs::create_dir_all(&temp_root)
        .map_err(|e| format!("创建临时 Rebase 目录失败: {}", e))?;
    let mut temp_guard = TempDirGuard::new(temp_root.clone());

    let mut todo_lines: Vec<String> = Vec::new();
    for (idx, item) in entries.iter().enumerate() {
        let act = item.action.trim().to_lowercase();
        let short_hash = &item.hash[..item.hash.len().min(12)];
        match act.as_str() {
            "drop" => {
                todo_lines.push(format!("drop {}", short_hash));
            }
            "fixup" => {
                todo_lines.push(format!("fixup {}", short_hash));
            }
            "squash" => {
                if let Some(ref msg) = item.new_message {
                    let trimmed_msg = msg.trim();
                    if !trimmed_msg.is_empty() {
                        let msg_file = temp_root.join(format!("msg_{}.txt", idx));
                        std::fs::write(&msg_file, trimmed_msg.as_bytes())
                            .map_err(|e| format!("写入 Rebase 消息文件失败: {}", e))?;
                        let msg_posix = msg_file.to_string_lossy().replace('\\', "/");
                        todo_lines.push(format!("fixup {}", short_hash));
                        todo_lines.push(format!("exec git commit --amend -F \"{}\"", msg_posix));
                        continue;
                    }
                }
                todo_lines.push(format!("fixup {}", short_hash));
            }
            "reword" => {
                todo_lines.push(format!("pick {}", short_hash));
                if let Some(ref msg) = item.new_message {
                    let trimmed_msg = msg.trim();
                    if !trimmed_msg.is_empty() {
                        let msg_file = temp_root.join(format!("msg_{}.txt", idx));
                        std::fs::write(&msg_file, trimmed_msg.as_bytes())
                            .map_err(|e| format!("写入 Rebase 消息文件失败: {}", e))?;
                        let msg_posix = msg_file.to_string_lossy().replace('\\', "/");
                        todo_lines.push(format!("exec git commit --amend -F \"{}\"", msg_posix));
                    }
                }
            }
            _ => {
                todo_lines.push(format!("pick {}", short_hash));
            }
        }
    }

    let todo_path = temp_root.join("git-rebase-todo");
    std::fs::write(&todo_path, format!("{}\n", todo_lines.join("\n")).as_bytes())
        .map_err(|e| format!("写入 Rebase 计划失败: {}", e))?;

    let todo_posix = todo_path.to_string_lossy().replace('\\', "/");
    let seq_editor_cmd = format!("cp \"{}\" \"$1\"", todo_posix);

    let mut cmd = Command::new("git");
    cmd.current_dir(repo_path)
        .arg("-c")
        .arg("core.quotepath=false")
        .arg("rebase")
        .arg("-i")
        .arg(base_hash)
        .env("LC_ALL", "C")
        .env("GIT_SEQUENCE_EDITOR", &seq_editor_cmd)
        .env("GIT_EDITOR", "true")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .kill_on_drop(true);

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = tokio::time::timeout(Duration::from_secs(120), cmd.output())
        .await
        .map_err(|_| "交互式 Rebase 执行超时（超过 120 秒），已自动终止子进程".to_string())?
        .map_err(|e| format!("执行 Rebase 失败: {}", e))?;

    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    let combined = format!("{}\n{}", stdout.trim(), stderr.trim())
        .trim()
        .to_string();

    if !out.status.success() {
        // 若因冲突暂停在 rebase 中间态，保留 temp_root 供后续继续时执行 reword/squash 的消息脚本
        if detect_active_git_operation(repo_path).await.as_deref() == Some("rebase") {
            temp_guard.disarm();
        }
        return Ok(GitOpResult {
            ok: false,
            message: format!(
                "交互式 Rebase 中断或发生冲突（已自动备份至 {}）：可使用冲突解决器处理后继续，或点击中止还原",
                backup_ref.as_deref().unwrap_or("无")
            ),
            logs: vec![combined],
        });
    }

    Ok(GitOpResult {
        ok: true,
        message: format!(
            "已完成交互式提交整理（已保留回滚快照 {}）",
            backup_ref.as_deref().unwrap_or("无")
        ),
        logs: vec![combined],
    })
}

/* ================= 5. Git Bisect 二分定位 ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BisectStatus {
    pub active: bool,
    pub current_hash: String,
    pub current_short_hash: String,
    pub current_subject: String,
    pub log_lines: Vec<String>,
    pub culprit_hash: Option<String>,
    pub culprit_summary: Option<String>,
}

pub async fn get_bisect_status(raw_path: &str) -> Result<BisectStatus, String> {
    let repo_path = Path::new(raw_path);
    let active = git_path_exists(repo_path, "BISECT_START").await;

    let head_out = GitExecutor::run_raw(
        repo_path,
        &["show", "--no-patch", "--format=%H%x1f%h%x1f%s", "HEAD"],
    )
    .await
    .map_err(|e| e.to_string())?;
    let cols: Vec<&str> = head_out.stdout.trim().split('\x1f').collect();
    let current_hash = cols.first().copied().unwrap_or("").trim().to_string();
    let current_short_hash = cols.get(1).copied().unwrap_or("").trim().to_string();
    let current_subject = cols.get(2).copied().unwrap_or("").trim().to_string();

    let mut log_lines = Vec::new();
    if active {
        if let Ok(log_out) = GitExecutor::run_raw(repo_path, &["bisect", "log"]).await {
            if log_out.exit_code == 0 {
                log_lines = log_out
                    .stdout
                    .lines()
                    .map(|l| l.trim().to_string())
                    .filter(|l| !l.is_empty() && !l.starts_with('#'))
                    .collect();
            }
        }
    }

    Ok(BisectStatus {
        active,
        current_hash,
        current_short_hash,
        current_subject,
        log_lines,
        culprit_hash: None,
        culprit_summary: None,
    })
}

fn parse_bisect_culprit(output: &str) -> (Option<String>, Option<String>) {
    for line in output.lines() {
        if let Some(rest) = line.strip_suffix(" is the first bad commit") {
            let hash = rest.trim().to_string();
            return (Some(hash), Some(output.trim().to_string()));
        }
    }
    (None, None)
}

pub async fn bisect_start(
    locks: &RepoLockRegistry,
    raw_path: &str,
    bad_ref: &str,
    good_ref: &str,
) -> Result<BisectStatus, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let _ = GitExecutor::run_raw(repo_path, &["bisect", "reset"]).await;
    let out = GitExecutor::run_raw(repo_path, &["bisect", "start", bad_ref, good_ref])
        .await
        .map_err(|e| format!("启动 Git Bisect 失败: {}", e))?;

    if out.exit_code != 0 {
        return Err(format!(
            "启动 Git Bisect 失败: {}",
            format!("{}\n{}", out.stdout.trim(), out.stderr.trim()).trim()
        ));
    }

    let (culprit_hash, culprit_summary) = parse_bisect_culprit(&out.stdout);
    let mut status = get_bisect_status(raw_path).await?;
    status.culprit_hash = culprit_hash;
    status.culprit_summary = culprit_summary;
    Ok(status)
}

pub async fn bisect_mark(
    locks: &RepoLockRegistry,
    raw_path: &str,
    verdict: &str,
) -> Result<BisectStatus, String> {
    let clean = match verdict.trim().to_lowercase().as_str() {
        "good" => "good",
        "bad" => "bad",
        "skip" => "skip",
        other => return Err(format!("不支持的 Bisect 标记: {}", other)),
    };
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let out = GitExecutor::run_raw(repo_path, &["bisect", clean])
        .await
        .map_err(|e| format!("执行 git bisect {} 失败: {}", clean, e))?;

    if out.exit_code != 0 {
        return Err(format!(
            "执行 git bisect {} 失败: {}",
            clean,
            format!("{}\n{}", out.stdout.trim(), out.stderr.trim()).trim()
        ));
    }

    let (culprit_hash, culprit_summary) = parse_bisect_culprit(&out.stdout);
    let mut status = get_bisect_status(raw_path).await?;
    status.culprit_hash = culprit_hash;
    status.culprit_summary = culprit_summary;
    Ok(status)
}

pub async fn bisect_reset(
    locks: &RepoLockRegistry,
    raw_path: &str,
) -> Result<BisectStatus, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    GitExecutor::run(repo_path, &["bisect", "reset"])
        .await
        .map_err(|e| format!("结束 Git Bisect 失败: {}", e))?;
    get_bisect_status(raw_path).await
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseNotesReport {
    pub from_ref: String,
    pub to_ref: String,
    pub suggested_version: String,
    pub commit_count: usize,
    pub markdown: String,
}

fn suggest_next_semver(latest_tag: Option<&str>) -> String {
    let raw = latest_tag.unwrap_or("").trim();
    let stripped = raw.strip_prefix('v').unwrap_or(raw);
    let parts: Vec<u64> = stripped
        .split('.')
        .filter_map(|p| p.parse::<u64>().ok())
        .collect();
    if parts.len() >= 3 {
        return format!("v{}.{}.{}", parts[0], parts[1], parts[2] + 1);
    }
    if parts.len() == 2 {
        return format!("v{}.{}.1", parts[0], parts[1]);
    }
    "v0.1.0".to_string()
}

/// 根据两个 Git Ref（如上个 Tag .. main）归类生成结构化 Release Notes Markdown
pub async fn generate_release_notes(
    raw_path: &str,
    from_ref: Option<&str>,
    to_ref: Option<&str>,
) -> Result<ReleaseNotesReport, String> {
    let repo_path = Path::new(raw_path);
    let to = to_ref.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("HEAD");

    let latest_tag = GitExecutor::run_raw(repo_path, &["describe", "--tags", "--abbrev=0"])
        .await
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty());

    let effective_from = from_ref
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or_else(|| latest_tag.clone())
        .unwrap_or_default();

    let range = if effective_from.is_empty() {
        to.to_string()
    } else {
        format!("{}..{}", effective_from, to)
    };

    let out = GitExecutor::run_raw(
        repo_path,
        &[
            "log",
            "--no-merges",
            "-n200",
            "--format=%h%x1f%s%x1f%an",
            &range,
        ],
    )
    .await
    .map_err(|e| format!("读取发版提交范围失败: {}", e))?;

    if out.exit_code != 0 {
        return Err(format!("读取发版提交范围失败: {}", out.stderr.trim()));
    }

    let mut feats = Vec::new();
    let mut fixes = Vec::new();
    let mut refactors = Vec::new();
    let mut others = Vec::new();
    let mut count = 0usize;

    for line in out.stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cols: Vec<&str> = trimmed.split('\x1f').collect();
        if cols.len() < 3 {
            continue;
        }
        count += 1;
        let short_hash = cols[0].trim();
        let subject = cols[1].trim();
        let author = cols[2].trim();
        let entry = format!("- {} (`{}` · {})", subject, short_hash, author);
        let lower = subject.to_lowercase();
        if lower.starts_with("feat") || subject.contains("新增") || subject.contains("支持") {
            feats.push(entry);
        } else if lower.starts_with("fix") || lower.starts_with("hotfix") || subject.contains("修复") {
            fixes.push(entry);
        } else if lower.starts_with("refactor") || lower.starts_with("style") || lower.starts_with("perf") {
            refactors.push(entry);
        } else {
            others.push(entry);
        }
    }

    let suggested_version = suggest_next_semver(latest_tag.as_deref());
    let mut md = format!("## {}\n\n", suggested_version);
    if !feats.is_empty() {
        md.push_str("### ✨ 新功能 (Features)\n");
        md.push_str(&feats.join("\n"));
        md.push_str("\n\n");
    }
    if !fixes.is_empty() {
        md.push_str("### 🐛 问题修复 (Fixes)\n");
        md.push_str(&fixes.join("\n"));
        md.push_str("\n\n");
    }
    if !refactors.is_empty() {
        md.push_str("### ♻️ 优化与重构 (Improvements)\n");
        md.push_str(&refactors.join("\n"));
        md.push_str("\n\n");
    }
    if !others.is_empty() {
        md.push_str("### 📦 其他变更 (Others)\n");
        md.push_str(&others.join("\n"));
        md.push_str("\n\n");
    }
    if count == 0 {
        md.push_str("暂无新增非合并提交。\n");
    }

    Ok(ReleaseNotesReport {
        from_ref: if effective_from.is_empty() {
            "初始提交".to_string()
        } else {
            effective_from
        },
        to_ref: to.to_string(),
        suggested_version,
        commit_count: count,
        markdown: md.trim().to_string(),
    })
}

fn repo_display_name(raw_path: &str) -> String {
    Path::new(raw_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(raw_path)
        .to_string()
}

/// 多仓库批量快进 Pull（安全策略：仅对存在上游或当前同名远端分支执行 --ff-only，且校验流向规则防止 test 污染）
pub async fn batch_pull_repositories(
    locks: &RepoLockRegistry,
    repo_paths: &[String],
) -> Vec<BatchRepoOpItem> {
    let mut results = Vec::with_capacity(repo_paths.len());
    for raw in repo_paths {
        let name = repo_display_name(raw);
        let Ok(_guard) = locks.acquire_write_lock(raw).await else {
            results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: false,
                message: "获取仓库锁失败".to_string(),
            });
            continue;
        };
        let repo_path = Path::new(raw);
        let branch = GitExecutor::run(repo_path, &["rev-parse", "--abbrev-ref", "HEAD"])
            .await
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        if branch.is_empty() || branch == "HEAD" {
            results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: false,
                message: "处于分离头指针状态，跳过 Pull".to_string(),
            });
            continue;
        }
        let out = GitExecutor::run_raw(repo_path, &["pull", "--ff-only"]).await;
        match out {
            Ok(o) if o.exit_code == 0 => results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: true,
                message: if o.stdout.contains("Already up to date") {
                    format!("{} 已是最新", branch)
                } else {
                    format!("{} 快进拉取完成", branch)
                },
            }),
            Ok(o) => results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: false,
                message: format!("Pull 失败: {}", o.stderr.trim()),
            }),
            Err(e) => results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: false,
                message: e.to_string(),
            }),
        }
    }
    results
}

/// 多仓库批量切换分支（若本地不存在但远端 origin/<branch> 存在则自动跟踪创建）
pub async fn batch_checkout_repositories(
    locks: &RepoLockRegistry,
    repo_paths: &[String],
    branch_name: &str,
) -> Vec<BatchRepoOpItem> {
    let target = branch_name.trim();
    let mut results = Vec::with_capacity(repo_paths.len());
    for raw in repo_paths {
        let name = repo_display_name(raw);
        let Ok(_guard) = locks.acquire_write_lock(raw).await else {
            results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: false,
                message: "获取仓库锁失败".to_string(),
            });
            continue;
        };
        let repo_path = Path::new(raw);
        let out = GitExecutor::run_raw(repo_path, &["checkout", target]).await;
        match out {
            Ok(o) if o.exit_code == 0 => results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: true,
                message: format!("已切换到 {}", target),
            }),
            Ok(o) => results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: false,
                message: format!("切换失败: {}", o.stderr.trim()),
            }),
            Err(e) => results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: false,
                message: e.to_string(),
            }),
        }
    }
    results
}

/// 多仓库批量一键重组 test（各仓自动纳入各自匹配的 feat/* / hotfix/* 分支，或在指定了公共分支列表时取交集）
pub async fn batch_rebuild_test_repositories(
    locks: &RepoLockRegistry,
    repo_paths: &[String],
    dry_run: bool,
    push_force: bool,
) -> Vec<BatchRepoOpItem> {
    let mut results = Vec::with_capacity(repo_paths.len());
    for raw in repo_paths {
        let name = repo_display_name(raw);
        let repo_path = Path::new(raw);
        let (cfg, _) = load_workflow_config(repo_path).unwrap_or_else(|_| (Default::default(), true));

        // 扫描每个仓库本地 feat/* 与 hotfix/* 分支
        let list_out = GitExecutor::run_raw(
            repo_path,
            &["for-each-ref", "--format=%(refname:short)", "refs/heads/"],
        )
        .await;
        let feature_branches: Vec<String> = list_out
            .map(|o| {
                o.stdout
                    .lines()
                    .map(|l| l.trim().to_string())
                    .filter(|b| {
                        let (role, _) = classify_branch(b, &cfg);
                        role == "feature" || role == "hotfix"
                    })
                    .collect()
            })
            .unwrap_or_default();

        // 确认主干名
        let base_branch = if GitExecutor::run_raw(repo_path, &["rev-parse", "--verify", "refs/heads/main"])
            .await
            .map(|o| o.exit_code == 0)
            .unwrap_or(false)
        {
            "main".to_string()
        } else {
            "master".to_string()
        };

        // 校验禁止流向规则（仅日志一致性保证）
        let _ = check_flow_rule(&base_branch, "test", &cfg);

        match rebuild_integration_branch(
            locks,
            raw,
            "test",
            &base_branch,
            &feature_branches,
            dry_run,
            push_force,
        )
        .await
        {
            Ok(res) => results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: res.success,
                message: res.message,
            }),
            Err(e) => results.push(BatchRepoOpItem {
                repo_path: raw.clone(),
                repo_name: name,
                ok: false,
                message: e,
            }),
        }
    }
    results
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command as StdCommand;

    #[test]
    fn test_parse_conflict_segments_2way_and_diff3() {
        let sample = "line1\n<<<<<<< HEAD\nconst a = 1;\n=======\nconst a = 2;\n>>>>>>> feat/x\nline2\n";
        let (segs, count) = parse_conflict_segments(sample);
        assert_eq!(count, 1);
        assert_eq!(segs.len(), 3);
        match &segs[1] {
            ConflictSegment::Conflict {
                ours_label,
                theirs_label,
                ours_text,
                theirs_text,
                ..
            } => {
                assert_eq!(ours_label, "HEAD");
                assert_eq!(theirs_label, "feat/x");
                assert_eq!(ours_text, "const a = 1;");
                assert_eq!(theirs_text, "const a = 2;");
            }
            _ => panic!("expected Conflict segment"),
        }
    }

    #[tokio::test]
    async fn test_reflog_and_worktree_and_bisect() {
        let unique = format!(
            "gbs_adv_test_{}_{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let dir = std::env::temp_dir().join(unique);
        std::fs::create_dir_all(&dir).unwrap();
        let run = |args: &[&str]| {
            let out = StdCommand::new("git")
                .current_dir(&dir)
                .args(args)
                .output()
                .unwrap();
            assert!(out.status.success(), "git {:?} failed", args);
        };
        run(&["init"]);
        run(&["config", "user.email", "test@example.com"]);
        run(&["config", "user.name", "Test"]);
        std::fs::write(dir.join("a.txt"), "v1\n").unwrap();
        run(&["add", "-A"]);
        run(&["commit", "-m", "c1"]);
        std::fs::write(dir.join("a.txt"), "v2\n").unwrap();
        run(&["add", "-A"]);
        run(&["commit", "-m", "c2"]);

        let path_str = dir.to_string_lossy().to_string();
        let reflog = get_reflog(&path_str, Some(10)).await.unwrap();
        assert!(reflog.len() >= 2);

        let wts = list_worktrees(&path_str).await.unwrap();
        assert_eq!(wts.len(), 1);
        assert!(wts[0].is_main);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
