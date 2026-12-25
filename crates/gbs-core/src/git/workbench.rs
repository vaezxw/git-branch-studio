use crate::git::analyzer::list_remote_names;
use crate::git::executor::{GitExecutor, GitOpResult, SharedProgressSink};
use crate::git::operations::collect_unmerged_files;
use crate::git::worktree::{create_backup_ref, RepoLockRegistry};
use crate::workflow::config::load_workflow_config;
use crate::workflow::rules::{check_flow_rule, classify_branch, strip_known_remote_prefix};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};

const MAX_PREVIEW_BYTES: usize = 200 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFile {
    pub path: String,
    /// A(新增) | M(修改) | D(删除) | R(重命名) | T | U
    pub status: String,
    pub additions: usize,
    pub deletions: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetail {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub body: String,
    pub author: String,
    pub email: String,
    pub timestamp: i64,
    pub parents: Vec<String>,
    pub files: Vec<ChangedFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiffView {
    pub file_path: String,
    pub diff_text: String,
    pub file_content: Option<String>,
    pub is_binary: bool,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingFileItem {
    pub path: String,
    pub status_code: String,
    pub staged: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingTreeStatus {
    pub current_branch: String,
    pub staged: Vec<WorkingFileItem>,
    pub unstaged: Vec<WorkingFileItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedRiskItem {
    pub path: String,
    /// large_file | sensitive_file | debug_code | secret_leak
    pub kind: String,
    /// warn | high
    pub severity: String,
    pub message: String,
    pub line_preview: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedRiskReport {
    pub items: Vec<StagedRiskItem>,
    pub scanned_files: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryItem {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    pub email: String,
    pub timestamp: i64,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitCompareResult {
    pub base_hash: String,
    pub target_hash: String,
    pub files: Vec<ChangedFile>,
    pub ahead_count: usize,
}

pub(crate) fn sanitize_preview_text(raw: &[u8]) -> (String, bool, bool) {
    let truncated = raw.len() > MAX_PREVIEW_BYTES;
    let slice = if truncated {
        &raw[..MAX_PREVIEW_BYTES]
    } else {
        raw
    };
    if slice.contains(&0) {
        return (String::new(), true, truncated);
    }
    (
        String::from_utf8_lossy(slice).into_owned(),
        false,
        truncated,
    )
}

pub(crate) fn resolve_safe_repo_child(repo_path: &Path, relative_path: &str) -> Result<PathBuf, String> {
    let rel = Path::new(relative_path);
    if rel.is_absolute() {
        return Err("禁止使用绝对路径".to_string());
    }
    for comp in rel.components() {
        match comp {
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("非法文件路径: {}", relative_path));
            }
            _ => {}
        }
    }
    Ok(repo_path.join(rel))
}

pub(crate) fn extract_new_path_from_numstat(raw: &str) -> String {
    if let (Some(lbrace), Some(rbrace)) = (raw.find('{'), raw.rfind('}')) {
        if lbrace < rbrace {
            let inner = &raw[lbrace + 1..rbrace];
            if let Some((_, new_part)) = inner.split_once(" => ") {
                let prefix = &raw[..lbrace];
                let suffix = &raw[rbrace + 1..];
                return format!("{}{}{}", prefix, new_part, suffix).replace("//", "/");
            }
        }
    }
    if let Some((_, new_part)) = raw.split_once(" => ") {
        return new_part.trim().to_string();
    }
    raw.to_string()
}

/// 获取指定 Commit 的元信息及改动文件清单（含增删行数）
pub async fn get_commit_detail(raw_path: &str, commit_hash: &str) -> Result<CommitDetail, String> {
    let repo_path = Path::new(raw_path);

    let meta_out = GitExecutor::run(
        repo_path,
        &[
            "show",
            "--no-patch",
            "--format=%H%x1f%h%x1f%s%x1f%b%x1f%an%x1f%ae%x1f%at%x1f%P",
            commit_hash,
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    let cols: Vec<&str> = meta_out.trim_end().split('\x1f').collect();
    if cols.len() < 8 {
        return Err(format!("无法解析提交 {} 的元信息", commit_hash));
    }

    let hash = cols[0].trim().to_string();
    let short_hash = cols[1].trim().to_string();
    let subject = cols[2].trim().to_string();
    let body = cols[3].trim().to_string();
    let author = cols[4].trim().to_string();
    let email = cols[5].trim().to_string();
    let timestamp = cols[6].trim().parse::<i64>().unwrap_or(0);
    let parents: Vec<String> = cols[7]
        .split_whitespace()
        .map(|s| s.to_string())
        .collect();

    // 1. 提取文件变更状态（--root 兼容首次根提交，-m --first-parent 兼容 merge 提交）
    let status_out = GitExecutor::run_raw(
        repo_path,
        &[
            "diff-tree",
            "--no-commit-id",
            "--name-status",
            "-r",
            "--root",
            "-m",
            "--first-parent",
            &hash,
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    // 2. 提取每个文件的增删行数
    let numstat_out = GitExecutor::run_raw(
        repo_path,
        &[
            "diff-tree",
            "--no-commit-id",
            "--numstat",
            "-r",
            "--root",
            "-m",
            "--first-parent",
            &hash,
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    let mut stat_map: HashMap<String, (usize, usize)> = HashMap::new();
    for line in numstat_out.stdout.lines() {
        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() >= 3 {
            let add = parts[0].trim().parse::<usize>().unwrap_or(0);
            let del = parts[1].trim().parse::<usize>().unwrap_or(0);
            let file = extract_new_path_from_numstat(parts.last().unwrap().trim());
            stat_map.insert(file, (add, del));
        }
    }

    let mut files = Vec::new();
    for line in status_out.stdout.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() < 2 {
            continue;
        }
        let raw_status = parts[0].trim();
        let status = raw_status.chars().next().unwrap_or('M').to_string();
        let path = parts.last().unwrap().trim().to_string();
        let (additions, deletions) = stat_map.get(&path).copied().unwrap_or((0, 0));

        files.push(ChangedFile {
            path,
            status,
            additions,
            deletions,
        });
    }

    Ok(CommitDetail {
        hash,
        short_hash,
        subject,
        body,
        author,
        email,
        timestamp,
        parents,
        files,
    })
}

/// 获取某个 Commit 下单个文件的 Unified Diff 与完整文件内容
pub async fn get_commit_file_diff(
    raw_path: &str,
    commit_hash: &str,
    file_path: &str,
) -> Result<FileDiffView, String> {
    let repo_path = Path::new(raw_path);

    let diff_out = GitExecutor::run_raw(
        repo_path,
        &[
            "show",
            "--format=",
            "-m",
            "--first-parent",
            commit_hash,
            "--",
            file_path,
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    let (diff_text, diff_binary, diff_truncated) =
        sanitize_preview_text(diff_out.stdout.as_bytes());

    let spec = format!("{}:{}", commit_hash, file_path);
    let content_out = GitExecutor::run_raw(repo_path, &["show", &spec]).await;

    let (file_content, content_binary, content_truncated) = match content_out {
        Ok(o) if o.exit_code == 0 => {
            let (txt, bin, trunc) = sanitize_preview_text(o.stdout.as_bytes());
            (if bin { None } else { Some(txt) }, bin, trunc)
        }
        _ => (None, false, false),
    };

    Ok(FileDiffView {
        file_path: file_path.to_string(),
        diff_text,
        file_content,
        is_binary: diff_binary || content_binary,
        truncated: diff_truncated || content_truncated,
    })
}

/// 读取当前工作区的 Staged / Unstaged 文件列表
pub async fn get_working_tree_status(raw_path: &str) -> Result<WorkingTreeStatus, String> {
    let repo_path = Path::new(raw_path);

    let current_branch = GitExecutor::run_raw(repo_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .await
        .map(|o| o.stdout.trim().to_string())
        .unwrap_or_else(|_| "HEAD".to_string());

    let out = GitExecutor::run(repo_path, &["status", "--porcelain=v1", "-uall"])
        .await
        .map_err(|e| e.to_string())?;

    let mut staged = Vec::new();
    let mut unstaged = Vec::new();

    for line in out.lines() {
        if line.len() < 4 {
            continue;
        }
        let bytes = line.as_bytes();
        let x = bytes[0] as char;
        let y = bytes[1] as char;
        let raw_file = line[3..].trim();
        let path = if let Some((_, new_name)) = raw_file.split_once(" -> ") {
            new_name.trim().trim_matches('"').to_string()
        } else {
            raw_file.trim_matches('"').to_string()
        };

        if x == '?' && y == '?' {
            unstaged.push(WorkingFileItem {
                path,
                status_code: "??".to_string(),
                staged: false,
            });
            continue;
        }

        if x != ' ' {
            staged.push(WorkingFileItem {
                path: path.clone(),
                status_code: x.to_string(),
                staged: true,
            });
        }
        if y != ' ' {
            unstaged.push(WorkingFileItem {
                path,
                status_code: y.to_string(),
                staged: false,
            });
        }
    }

    Ok(WorkingTreeStatus {
        current_branch,
        staged,
        unstaged,
    })
}

/// 获取工作区某个修改文件的 Diff 与本地当前全文
pub async fn get_working_file_diff(
    raw_path: &str,
    file_path: &str,
    staged: bool,
) -> Result<FileDiffView, String> {
    let repo_path = Path::new(raw_path);
    let safe_child = resolve_safe_repo_child(repo_path, file_path)?;

    let (file_content, content_binary, content_truncated) = if safe_child.exists() && safe_child.is_file() {
        match std::fs::read(&safe_child) {
            Ok(bytes) => {
                let (txt, bin, trunc) = sanitize_preview_text(&bytes);
                (if bin { None } else { Some(txt) }, bin, trunc)
            }
            Err(_) => (None, false, false),
        }
    } else {
        (None, false, false)
    };

    let diff_args: Vec<&str> = if staged {
        vec!["diff", "--cached", "--", file_path]
    } else {
        vec!["diff", "--", file_path]
    };

    let diff_out = GitExecutor::run_raw(repo_path, &diff_args)
        .await
        .map_err(|e| e.to_string())?;

    let mut diff_text = diff_out.stdout;
    let mut diff_binary = false;
    let mut diff_truncated = false;

    if diff_text.trim().is_empty() && !staged {
        // 对于未追踪的新增文件（??），构造便于阅读的新增 Diff 视图
        if let Some(ref content) = file_content {
            let mut synthetic = format!("--- /dev/null\n+++ b/{}\n@@ -0,0 +1,{} @@\n", file_path, content.lines().count().max(1));
            for line in content.lines() {
                synthetic.push('+');
                synthetic.push_str(line);
                synthetic.push('\n');
            }
            diff_text = synthetic;
        }
    } else {
        let (sanitized, bin, trunc) = sanitize_preview_text(diff_text.as_bytes());
        diff_text = sanitized;
        diff_binary = bin;
        diff_truncated = trunc;
    }

    Ok(FileDiffView {
        file_path: file_path.to_string(),
        diff_text,
        file_content,
        is_binary: diff_binary || content_binary,
        truncated: diff_truncated || content_truncated,
    })
}

pub async fn stage_files(
    locks: &RepoLockRegistry,
    raw_path: &str,
    paths: &[String],
    stage_all: bool,
) -> Result<(), String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    if stage_all {
        GitExecutor::run(repo_path, &["add", "-A"])
            .await
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    if paths.is_empty() {
        return Ok(());
    }
    let mut args = vec!["add", "--"];
    for p in paths {
        args.push(p.as_str());
    }
    GitExecutor::run(repo_path, &args)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn unstage_files(
    locks: &RepoLockRegistry,
    raw_path: &str,
    paths: &[String],
    unstage_all: bool,
) -> Result<(), String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let has_head = GitExecutor::run_raw(repo_path, &["rev-parse", "--verify", "HEAD"])
        .await
        .map(|o| o.exit_code == 0)
        .unwrap_or(false);

    if !has_head {
        // 尚无首次提交的空仓库，使用 git rm --cached 退回暂存区
        let mut args = vec!["rm", "--cached", "-r", "--"];
        if unstage_all {
            args.push(".");
        } else {
            for p in paths {
                args.push(p.as_str());
            }
        }
        GitExecutor::run(repo_path, &args)
            .await
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    if unstage_all {
        GitExecutor::run(repo_path, &["reset", "HEAD"])
            .await
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    if paths.is_empty() {
        return Ok(());
    }
    let mut args = vec!["reset", "HEAD", "--"];
    for p in paths {
        args.push(p.as_str());
    }
    GitExecutor::run(repo_path, &args)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn discard_files(
    locks: &RepoLockRegistry,
    raw_path: &str,
    tracked_paths: &[String],
    untracked_paths: &[String],
) -> Result<(), String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    if !tracked_paths.is_empty() {
        for chunk in tracked_paths.chunks(50) {
            let mut args = vec!["checkout", "--"];
            for p in chunk {
                args.push(p.as_str());
            }
            GitExecutor::run(repo_path, &args)
                .await
                .map_err(|e| format!("还原文件修改失败: {}", e))?;
        }
    }

    for rel in untracked_paths {
        let target = resolve_safe_repo_child(repo_path, rel)?;
        if target.exists() {
            if target.is_dir() {
                std::fs::remove_dir_all(&target)
                    .map_err(|e| format!("删除未追踪目录 {} 失败: {}", rel, e))?;
            } else {
                std::fs::remove_file(&target)
                    .map_err(|e| format!("删除未追踪文件 {} 失败: {}", rel, e))?;
            }
        }
    }

    Ok(())
}

pub async fn commit_changes(
    progress: Option<SharedProgressSink>,
    op_id: Option<&str>,
    locks: &RepoLockRegistry,
    raw_path: &str,
    message: &str,
    amend: bool,
    push_after: bool,
) -> Result<GitOpResult, String> {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err("提交说明（Commit Message）不能为空".to_string());
    }

    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let mut args = vec!["commit"];
    if amend {
        args.push("--amend");
    }
    args.push("-m");
    args.push(trimmed);

    let (commit_out, mut logs) =
        GitExecutor::run_streaming_raw(progress.clone(), op_id, repo_path, &args)
            .await
            .map_err(|e| format!("提交失败: {}", e))?;

    if commit_out.exit_code != 0 {
        let detail = if !commit_out.stderr.trim().is_empty() {
            commit_out.stderr.trim().to_string()
        } else {
            commit_out.stdout.trim().to_string()
        };
        return Ok(GitOpResult {
            ok: false,
            message: format!("提交失败: {}", detail),
            logs,
        });
    }

    let current = GitExecutor::run(repo_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .await
        .map(|s| s.trim().to_string())
        .unwrap_or_default();

    if push_after && !current.is_empty() && current != "HEAD" {
        let (push_out, push_logs) = GitExecutor::run_streaming_raw(
            progress,
            op_id,
            repo_path,
            &["push", "--progress", "origin", &current],
        )
        .await
        .map_err(|e| format!("提交已保存，但启动推送失败: {}", e))?;
        logs.extend(push_logs);

        if push_out.exit_code != 0 {
            let err_text = if !push_out.stderr.trim().is_empty() {
                push_out.stderr.trim().to_string()
            } else {
                push_out.stdout.trim().to_string()
            };
            return Ok(GitOpResult {
                ok: false,
                message: format!(
                    "已在 `{}` 分支保存提交，但推送到 origin/{} 失败: {}",
                    current, current, err_text
                ),
                logs,
            });
        }

        return Ok(GitOpResult {
            ok: true,
            message: format!("已提交改动并推送至 origin/{}", current),
            logs,
        });
    }

    Ok(GitOpResult {
        ok: true,
        message: format!("已在 `{}` 分支完成提交", current),
        logs,
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullBranchOptions {
    pub remote: String,
    pub remote_branch: String,
    #[serde(default)]
    pub rebase: bool,
    #[serde(default)]
    pub no_commit: bool,
    #[serde(default)]
    pub include_log: bool,
    #[serde(default)]
    pub no_ff: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullBranchResult {
    pub ok: bool,
    pub message: String,
    pub has_conflicts: bool,
    pub conflict_files: Vec<String>,
    #[serde(default)]
    pub logs: Vec<String>,
}

pub async fn checkout_branch(
    progress: Option<SharedProgressSink>,
    op_id: Option<&str>,
    locks: &RepoLockRegistry,
    raw_path: &str,
    branch_name: &str,
) -> Result<GitOpResult, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    let known_remotes = list_remote_names(repo_path).await;
    let local_name = strip_known_remote_prefix(branch_name, &known_remotes);

    let args: Vec<&str> = if local_name != branch_name {
        vec!["checkout", "-b", local_name, "--track", branch_name]
    } else {
        vec!["checkout", branch_name]
    };

    let (out, logs) = GitExecutor::run_streaming_raw(progress, op_id, repo_path, &args)
        .await
        .map_err(|e| format!("切换分支失败: {}", e))?;

    if out.exit_code != 0 {
        let detail = if !out.stderr.trim().is_empty() {
            out.stderr.trim().to_string()
        } else {
            out.stdout.trim().to_string()
        };
        return Ok(GitOpResult {
            ok: false,
            message: format!("切换到分支 {} 失败: {}", branch_name, detail),
            logs,
        });
    }

    let success_msg = if local_name != branch_name {
        format!("已检出并跟踪远端分支 {}", local_name)
    } else {
        format!("已切换到分支 {}", branch_name)
    };
    Ok(GitOpResult {
        ok: true,
        message: success_msg,
        logs,
    })
}

pub async fn pull_branch(
    progress: Option<SharedProgressSink>,
    op_id: Option<&str>,
    locks: &RepoLockRegistry,
    raw_path: &str,
    options: PullBranchOptions,
) -> Result<PullBranchResult, String> {
    let remote = options.remote.trim();
    if remote.is_empty() {
        return Err("请选择要拉取的远程仓库".to_string());
    }

    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let head_out = GitExecutor::run_raw(repo_path, &["symbolic-ref", "--short", "HEAD"])
        .await
        .map_err(|e| e.to_string())?;
    if head_out.exit_code != 0 {
        return Err("当前处于游离 HEAD 状态，请先切换到本地分支后再拉取".to_string());
    }
    let current_branch = head_out.stdout.trim().to_string();
    if current_branch.is_empty() {
        return Err("无法识别当前本地分支名".to_string());
    }

    // 避免在工作区尚有未解决冲突时叠加拉取
    let existing_conflicts = collect_unmerged_files(repo_path).await;
    if !existing_conflicts.is_empty() {
        return Err(format!(
            "当前工作区尚有 {} 个未解决冲突文件，请先处理冲突或中止当前合并后再拉取",
            existing_conflicts.len()
        ));
    }

    let known_remotes = list_remote_names(repo_path).await;
    let raw_remote_branch = options.remote_branch.trim();
    let remote_branch_short = raw_remote_branch
        .strip_prefix(&format!("{}/", remote))
        .unwrap_or_else(|| strip_known_remote_prefix(raw_remote_branch, &known_remotes))
        .trim();
    if remote_branch_short.is_empty() {
        return Err("请选择要拉取的远端分支".to_string());
    }

    // 分支流向规范校验（防止将 test 分支拉取/合入到本地非 test 分支）
    let (config, _) = load_workflow_config(repo_path)?;
    let (source_role, _) = classify_branch(remote_branch_short, &config);
    let (target_role, _) = classify_branch(&current_branch, &config);
    if let Some(reason) = check_flow_rule(&source_role, &target_role, &config) {
        return Err(format!(
            "违反分支治理规范，禁止将 `{}/{}` 拉取到当前分支 `{}`：{}",
            remote, remote_branch_short, current_branch, reason
        ));
    }

    let mut args = vec!["pull", "--progress"];
    if options.rebase {
        args.push("--rebase");
    } else {
        if options.no_commit {
            args.push("--no-commit");
        }
        if options.include_log {
            args.push("--log");
        }
        if options.no_ff {
            args.push("--no-ff");
        }
    }
    args.push(remote);
    args.push(remote_branch_short);

    let (out, logs) = GitExecutor::run_streaming_raw(progress, op_id, repo_path, &args)
        .await
        .map_err(|e| format!("拉取远端更新失败: {}", e))?;

    if out.exit_code == 0 {
        let trimmed = out.stdout.trim();
        let summary = if trimmed.is_empty() {
            format!(
                "已从 {}/{} 拉取同步到本地 {}",
                remote, remote_branch_short, current_branch
            )
        } else if trimmed == "Already up to date." {
            format!(
                "本地分支 {} 已与 {}/{} 保持最新一致",
                current_branch, remote, remote_branch_short
            )
        } else {
            trimmed
                .lines()
                .last()
                .unwrap_or("已完成 Pull 同步")
                .to_string()
        };
        return Ok(PullBranchResult {
            ok: true,
            message: summary,
            has_conflicts: false,
            conflict_files: Vec::new(),
            logs,
        });
    }

    // 若因合并/变基产生冲突，保留工作区现场供用户解决
    let conflict_files = collect_unmerged_files(repo_path).await;
    if !conflict_files.is_empty()
        || out.stdout.contains("CONFLICT")
        || out.stderr.contains("CONFLICT")
    {
        let count_desc = if conflict_files.is_empty() {
            "部分文件".to_string()
        } else {
            format!("{} 个文件", conflict_files.len())
        };
        return Ok(PullBranchResult {
            ok: false,
            message: format!(
                "从 {}/{} 拉取时有 {} 发生冲突，已保留冲突现场在工作区，请解决冲突后暂存提交",
                remote, remote_branch_short, count_desc
            ),
            has_conflicts: true,
            conflict_files,
            logs,
        });
    }

    let err_msg = out.stderr.trim();
    let fallback = out.stdout.trim();
    let detail = if !err_msg.is_empty() { err_msg } else { fallback };
    Ok(PullBranchResult {
        ok: false,
        message: format!(
            "拉取远端 {}/{} 失败: {}",
            remote, remote_branch_short, detail
        ),
        has_conflicts: false,
        conflict_files: Vec::new(),
        logs,
    })
}

pub async fn revert_commit(
    locks: &RepoLockRegistry,
    raw_path: &str,
    commit_hash: &str,
) -> Result<String, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let out = GitExecutor::run_raw(repo_path, &["revert", "--no-edit", commit_hash])
        .await
        .map_err(|e| e.to_string())?;

    if out.exit_code != 0 {
        let _ = GitExecutor::run_raw(repo_path, &["revert", "--abort"]).await;
        return Err(format!(
            "Revert 提交 {} 发生冲突，已自动中止并恢复工作区: {}",
            &commit_hash[..commit_hash.len().min(7)],
            out.stderr.trim()
        ));
    }

    Ok(format!(
        "已生成反向撤销提交（Revert {}）",
        &commit_hash[..commit_hash.len().min(7)]
    ))
}

pub async fn reset_branch_to_commit(
    locks: &RepoLockRegistry,
    raw_path: &str,
    commit_hash: &str,
    mode: &str,
) -> Result<String, String> {
    let flag = match mode {
        "soft" => "--soft",
        "mixed" => "--mixed",
        "hard" => "--hard",
        _ => return Err("不支持的 Reset 模式，仅允许 soft / mixed / hard".to_string()),
    };

    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let current = GitExecutor::run_raw(repo_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .await
        .map(|o| o.stdout.trim().to_string())
        .unwrap_or_default();

    let backup_ref = if !current.is_empty() && current != "HEAD" {
        create_backup_ref(repo_path, &current).await?
    } else {
        None
    };

    GitExecutor::run(repo_path, &["reset", flag, commit_hash])
        .await
        .map_err(|e| format!("Reset 回滚失败: {}", e))?;

    let short = &commit_hash[..commit_hash.len().min(7)];
    if let Some(bref) = backup_ref {
        Ok(format!(
            "已将 `{}` ({}) 回滚到 {}，原快照已存为 {}",
            current, mode, short, bref
        ))
    } else {
        Ok(format!("已执行 git reset {} {}", flag, short))
    }
}

pub async fn delete_branch(
    locks: &RepoLockRegistry,
    raw_path: &str,
    branch_name: &str,
    force: bool,
    delete_remote: bool,
) -> Result<String, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let current = GitExecutor::run_raw(repo_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .await
        .map(|o| o.stdout.trim().to_string())
        .unwrap_or_default();

    if branch_name == current {
        return Err(format!("无法删除当前正在使用的分支 `{}`，请先切换到其他分支", current));
    }

    let (config, _) = load_workflow_config(repo_path)?;
    let (role, is_protected) = classify_branch(branch_name, &config);
    if is_protected || role == "production" {
        return Err(format!(
            "分支 `{}` 属于受保护主干或发布线 ({})，已被规则拦截删除！",
            branch_name, role
        ));
    }

    let known_remotes = list_remote_names(repo_path).await;
    let short_candidate = strip_known_remote_prefix(branch_name, &known_remotes);
    if short_candidate != branch_name {
        let remote_name = branch_name
            .strip_suffix(short_candidate)
            .map(|p| p.trim_end_matches('/'))
            .filter(|s| !s.is_empty())
            .unwrap_or("origin");
        GitExecutor::run(repo_path, &["push", remote_name, "--delete", short_candidate])
            .await
            .map_err(|e| format!("删除远端分支 {} 失败: {}", branch_name, e))?;
        return Ok(format!("已删除远端分支 {}/{}", remote_name, short_candidate));
    }

    let flag = if force { "-D" } else { "-d" };
    GitExecutor::run(repo_path, &["branch", flag, branch_name])
        .await
        .map_err(|e| format!("删除本地分支 {} 失败（若未合并可勾选强制删除）: {}", branch_name, e))?;

    if delete_remote {
        GitExecutor::run(repo_path, &["push", "origin", "--delete", branch_name])
            .await
            .map_err(|e| format!("本地已删除，但删除远端 origin/{} 失败: {}", branch_name, e))?;
        return Ok(format!("已同步删除本地与远端分支 {}", branch_name));
    }

    Ok(format!("已删除本地分支 {}", branch_name))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefBadge {
    pub name: String,
    /// "head" | "local" | "remote" | "tag"
    pub kind: String,
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphCommitItem {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    pub timestamp: i64,
    pub parents: Vec<String>,
    pub refs: Vec<RefBadge>,
    pub is_head_commit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitGraphResponse {
    pub commits: Vec<GraphCommitItem>,
    pub has_more: bool,
}

/// 读取仓库 Commit 拓扑图谱（支持全部分支/单分支、过滤远端、排序模式与安全防污染）
pub async fn get_commit_graph(
    raw_path: &str,
    branch_filter: Option<&str>,
    include_remotes: bool,
    sort_mode: &str,
    limit: usize,
) -> Result<CommitGraphResponse, String> {
    let repo_path = Path::new(raw_path);
    let safe_limit = limit.clamp(20, 1000);
    let fetch_limit = safe_limit + 1;
    let limit_arg = format!("-n{}", fetch_limit);

    // 1. 解析当前 HEAD 所指分支与提交 SHA
    let head_branch = GitExecutor::run_raw(repo_path, &["symbolic-ref", "--short", "-q", "HEAD"])
        .await
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty());

    let head_oid = GitExecutor::run_raw(repo_path, &["rev-parse", "--verify", "HEAD"])
        .await
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.trim().to_string());

    // 2. 用 show-ref 精确构造 commit_hash -> RefBadge 列表
    let show_ref_out = GitExecutor::run_raw(repo_path, &["show-ref", "--dereference"])
        .await
        .map_err(|e| e.to_string())?;

    let mut tag_deref_map: HashMap<String, String> = HashMap::new();
    let mut raw_refs: Vec<(String, String)> = Vec::new();

    if show_ref_out.exit_code == 0 {
        for line in show_ref_out.stdout.lines() {
            let mut parts = line.splitn(2, ' ');
            let Some(oid) = parts.next() else { continue };
            let Some(refname) = parts.next() else { continue };
            let oid = oid.trim().to_string();
            let refname = refname.trim().to_string();

            if let Some(base_tag) = refname.strip_suffix("^{}") {
                tag_deref_map.insert(base_tag.to_string(), oid);
            } else {
                raw_refs.push((oid, refname));
            }
        }
    }

    let mut refs_by_oid: HashMap<String, Vec<RefBadge>> = HashMap::new();
    for (oid, refname) in raw_refs {
        if refname.starts_with("refs/gbs-backup/")
            || refname == "refs/stash"
            || refname.ends_with("/HEAD")
        {
            continue;
        }
        let effective_oid = tag_deref_map.get(&refname).cloned().unwrap_or(oid);

        let badge = if let Some(local_name) = refname.strip_prefix("refs/heads/") {
            let is_cur = head_branch.as_deref() == Some(local_name);
            Some(RefBadge {
                name: local_name.to_string(),
                kind: "local".to_string(),
                is_current: is_cur,
            })
        } else if let Some(remote_name) = refname.strip_prefix("refs/remotes/") {
            if !include_remotes {
                None
            } else {
                Some(RefBadge {
                    name: remote_name.to_string(),
                    kind: "remote".to_string(),
                    is_current: false,
                })
            }
        } else {
            refname.strip_prefix("refs/tags/").map(|tag_name| RefBadge {
                name: tag_name.to_string(),
                kind: "tag".to_string(),
                is_current: false,
            })
        };

        if let Some(b) = badge {
            refs_by_oid.entry(effective_oid).or_default().push(b);
        }
    }

    // 对同一个 commit 上的徽章按优先级排序：当前分支 > 本地分支 > 远端分支 > Tag
    for list in refs_by_oid.values_mut() {
        list.sort_by_key(|b| {
            let tier = if b.is_current {
                0
            } else if b.kind == "local" {
                1
            } else if b.kind == "remote" {
                2
            } else {
                3
            };
            (tier, b.name.clone())
        });
    }

    // 3. 构造 git log 参数（绝不用 --all 以免引入 refs/gbs-backup/*）
    let mut args: Vec<String> = vec!["log".to_string(), limit_arg];
    if sort_mode == "topo" {
        args.push("--topo-order".to_string());
    } else {
        args.push("--date-order".to_string());
    }
    args.push("--format=%H%x09%h%x09%s%x09%an%x09%at%x09%P".to_string());

    if let Some(branch) = branch_filter.map(str::trim).filter(|s| !s.is_empty()) {
        args.push(branch.to_string());
    } else {
        args.push("--branches".to_string());
        if include_remotes {
            args.push("--remotes".to_string());
        }
        args.push("--tags".to_string());
        if head_oid.is_some() {
            args.push("HEAD".to_string());
        }
    }

    let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
    let log_out = GitExecutor::run_raw(repo_path, &arg_refs)
        .await
        .map_err(|e| e.to_string())?;

    if log_out.exit_code != 0 {
        // 兼容刚初始化、尚无任何 Commit 的空仓库
        if head_oid.is_none() {
            return Ok(CommitGraphResponse {
                commits: Vec::new(),
                has_more: false,
            });
        }
        return Err(format!("读取提交拓扑图失败: {}", log_out.stderr.trim()));
    }

    let mut commits = Vec::new();
    let mut has_more = false;

    for line in log_out.stdout.lines() {
        if line.trim().is_empty() {
            continue;
        }
        if commits.len() >= safe_limit {
            has_more = true;
            break;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 5 {
            continue;
        }
        let hash = cols[0].trim().to_string();
        let parents: Vec<String> = cols
            .get(5)
            .map(|p| p.split_whitespace().map(|s| s.to_string()).collect())
            .unwrap_or_default();
        let is_head_commit = head_oid.as_deref() == Some(hash.as_str());
        let mut refs = refs_by_oid.get(&hash).cloned().unwrap_or_default();

        // 若处于分离头指针状态（detached HEAD），补充一个 HEAD 徽章
        if is_head_commit && head_branch.is_none() {
            refs.insert(
                0,
                RefBadge {
                    name: "HEAD".to_string(),
                    kind: "head".to_string(),
                    is_current: true,
                },
            );
        }

        commits.push(GraphCommitItem {
            hash,
            short_hash: cols[1].trim().to_string(),
            subject: cols[2].trim().to_string(),
            author: cols[3].trim().to_string(),
            timestamp: cols[4].trim().parse::<i64>().unwrap_or(0),
            parents,
            refs,
            is_head_commit,
        });
    }

    Ok(CommitGraphResponse { commits, has_more })
}

/// 对单个 Hunk Patch 执行局部暂存（cached=true, reverse=false）、局部取消暂存（cached=true, reverse=true）或局部丢弃（cached=false, reverse=true）
pub async fn apply_hunk_patch(
    locks: &RepoLockRegistry,
    raw_path: &str,
    patch_text: &str,
    cached: bool,
    reverse: bool,
) -> Result<(), String> {
    if patch_text.trim().is_empty() {
        return Err("Patch 内容不能为空".to_string());
    }
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let mut normalized = patch_text.replace("\r\n", "\n");
    if !normalized.ends_with('\n') {
        normalized.push('\n');
    }

    let mut args = vec!["apply", "--unidiff-zero", "--whitespace=nowarn"];
    if cached {
        args.push("--cached");
    }
    if reverse {
        args.push("--reverse");
    }

    let out = GitExecutor::run_with_stdin(repo_path, &args, normalized.as_bytes())
        .await
        .map_err(|e| e.to_string())?;

    if out.exit_code != 0 {
        let err_msg = out.stderr.trim();
        return Err(if err_msg.is_empty() {
            "应用 Hunk Patch 失败".to_string()
        } else {
            format!("应用 Hunk Patch 失败: {}", err_msg)
        });
    }
    Ok(())
}

/// 扫描暂存区潜在提交风险（超大文件、敏感凭证文件名、新增代码中的调试语句与疑似硬编码密钥）
pub async fn scan_staged_risks(raw_path: &str) -> Result<StagedRiskReport, String> {
    let repo_path = Path::new(raw_path);
    let mut items = Vec::new();

    let has_head = GitExecutor::run_raw(repo_path, &["rev-parse", "--verify", "HEAD"])
        .await
        .map(|o| o.exit_code == 0)
        .unwrap_or(false);

    let staged_files_out = if has_head {
        GitExecutor::run_raw(repo_path, &["diff", "--cached", "--name-status"])
            .await
            .map_err(|e| e.to_string())?
    } else {
        GitExecutor::run_raw(repo_path, &["status", "--porcelain=v1", "-uall"])
            .await
            .map_err(|e| e.to_string())?
    };

    let mut staged_paths: Vec<String> = Vec::new();
    for line in staged_files_out.stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if has_head {
            let parts: Vec<&str> = trimmed.split('\t').collect();
            if parts.len() >= 2 {
                let status = parts[0].chars().next().unwrap_or('M');
                if status == 'D' {
                    continue;
                }
                let file_p = parts.last().copied().unwrap_or("").trim();
                if !file_p.is_empty() {
                    staged_paths.push(file_p.to_string());
                }
            }
        } else if line.len() >= 4 {
            let x = line.as_bytes()[0] as char;
            if x != ' ' && x != '?' && x != 'D' {
                let raw_file = line[3..].trim();
                let path = if let Some((_, new_name)) = raw_file.split_once(" -> ") {
                    new_name.trim().trim_matches('"').to_string()
                } else {
                    raw_file.trim_matches('"').to_string()
                };
                staged_paths.push(path);
            }
        }
    }

    const LARGE_FILE_BYTES: u64 = 5 * 1024 * 1024;
    for rel in &staged_paths {
        let lower = rel.to_lowercase();
        let file_name = Path::new(&lower)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("");

        let is_sensitive_name = file_name == ".env"
            || file_name.starts_with(".env.")
            || file_name.ends_with(".pem")
            || file_name.ends_with(".key")
            || file_name.ends_with(".p12")
            || file_name.ends_with(".pfx")
            || file_name == "id_rsa"
            || file_name == "id_ed25519"
            || file_name.contains("credentials")
            || (file_name.contains("secret") && !file_name.ends_with(".md") && !file_name.ends_with(".ts") && !file_name.ends_with(".rs"));

        if is_sensitive_name {
            items.push(StagedRiskItem {
                path: rel.clone(),
                kind: "sensitive_file".to_string(),
                severity: "high".to_string(),
                message: "疑似环境配置或私钥凭证文件，通常不应直接提交进 Git 仓库".to_string(),
                line_preview: None,
            });
        }

        if let Ok(full_path) = resolve_safe_repo_child(repo_path, rel) {
            if let Ok(meta) = std::fs::metadata(&full_path) {
                if meta.is_file() && meta.len() >= LARGE_FILE_BYTES {
                    let mb = meta.len() as f64 / (1024.0 * 1024.0);
                    items.push(StagedRiskItem {
                        path: rel.clone(),
                        kind: "large_file".to_string(),
                        severity: "warn".to_string(),
                        message: format!("文件体积达到 {:.1} MB（超过 5 MB 警戒阈值），建议确认是否误暂存构建产物或大文件", mb),
                        line_preview: None,
                    });
                }
            }
        }
    }

    // 扫描已暂存的文本 diff 新增行中的调试语句与疑似硬编码密钥
    let diff_out = GitExecutor::run_raw(repo_path, &["diff", "--cached", "--unified=0"])
        .await
        .map_err(|e| e.to_string())?;

    let mut current_file = String::new();
    let mut debug_hits_per_file: HashMap<String, usize> = HashMap::new();
    let mut secret_hits_per_file: HashMap<String, usize> = HashMap::new();

    for line in diff_out.stdout.lines() {
        if let Some(rest) = line.strip_prefix("+++ b/") {
            current_file = rest.trim().to_string();
            continue;
        }
        if line.starts_with("+++ ") || !line.starts_with('+') || current_file.is_empty() {
            continue;
        }
        let added = &line[1..];
        let trimmed = added.trim();
        if trimmed.is_empty() {
            continue;
        }

        let is_secret_leak = trimmed.contains("-----BEGIN PRIVATE KEY-----")
            || trimmed.contains("-----BEGIN RSA PRIVATE KEY-----")
            || trimmed.contains("ghp_")
            || trimmed.contains("glpat-")
            || trimmed.contains("AKIA") && trimmed.len() >= 20;

        if is_secret_leak {
            let cnt = secret_hits_per_file.entry(current_file.clone()).or_insert(0);
            *cnt += 1;
            if *cnt <= 2 {
                items.push(StagedRiskItem {
                    path: current_file.clone(),
                    kind: "secret_leak".to_string(),
                    severity: "high".to_string(),
                    message: "新增代码行疑似包含明文 Token 或私钥片段".to_string(),
                    line_preview: Some(trimmed.chars().take(120).collect()),
                });
            }
        }

        let lower_line = trimmed.to_lowercase();
        let is_debug = (lower_line.contains("console.log(") && !trimmed.starts_with("//"))
            || lower_line == "debugger;"
            || lower_line == "debugger";

        if is_debug {
            let cnt = debug_hits_per_file.entry(current_file.clone()).or_insert(0);
            *cnt += 1;
            if *cnt <= 3 {
                items.push(StagedRiskItem {
                    path: current_file.clone(),
                    kind: "debug_code".to_string(),
                    severity: "warn".to_string(),
                    message: "新增代码包含未清理的调试语句（console.log / debugger）".to_string(),
                    line_preview: Some(trimmed.chars().take(120).collect()),
                });
            }
        }
    }

    Ok(StagedRiskReport {
        items,
        scanned_files: staged_paths.len(),
    })
}

/// 获取单个文件的提交变更历史（支持追踪重命名 --follow）
pub async fn get_file_history(
    raw_path: &str,
    file_path: &str,
    limit: Option<usize>,
) -> Result<Vec<FileHistoryItem>, String> {
    let repo_path = Path::new(raw_path);
    let safe_limit = limit.unwrap_or(50).clamp(1, 200);
    let limit_arg = format!("-n{}", safe_limit);

    let out = GitExecutor::run_raw(
        repo_path,
        &[
            "log",
            "--follow",
            "--name-status",
            &limit_arg,
            "--format=__GBS_COMMIT__%x1f%H%x1f%h%x1f%s%x1f%an%x1f%ae%x1f%at",
            "--",
            file_path,
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    if out.exit_code != 0 {
        return Err(format!("读取文件历史失败: {}", out.stderr.trim()));
    }

    let mut list: Vec<FileHistoryItem> = Vec::new();
    let mut current: Option<FileHistoryItem> = None;

    for line in out.stdout.lines() {
        if let Some(rest) = line.strip_prefix("__GBS_COMMIT__\x1f") {
            if let Some(prev) = current.take() {
                list.push(prev);
            }
            let cols: Vec<&str> = rest.split('\x1f').collect();
            if cols.len() >= 6 {
                current = Some(FileHistoryItem {
                    hash: cols[0].trim().to_string(),
                    short_hash: cols[1].trim().to_string(),
                    subject: cols[2].trim().to_string(),
                    author: cols[3].trim().to_string(),
                    email: cols[4].trim().to_string(),
                    timestamp: cols[5].trim().parse::<i64>().unwrap_or(0),
                    status: "M".to_string(),
                });
            }
            continue;
        }
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            if let Some(ref mut item) = current {
                if let Some(code) = trimmed.split('\t').next() {
                    if let Some(ch) = code.chars().next() {
                        item.status = ch.to_string();
                    }
                }
            }
        }
    }
    if let Some(last) = current.take() {
        list.push(last);
    }

    Ok(list)
}

/// 对比任意两个 Commit（base_hash -> target_hash）的文件改动清单
pub async fn compare_commits(
    raw_path: &str,
    base_hash: &str,
    target_hash: &str,
) -> Result<CommitCompareResult, String> {
    let repo_path = Path::new(raw_path);

    let status_out = GitExecutor::run_raw(
        repo_path,
        &["diff", "--name-status", base_hash, target_hash],
    )
    .await
    .map_err(|e| e.to_string())?;
    if status_out.exit_code != 0 {
        return Err(format!("对比两次提交失败: {}", status_out.stderr.trim()));
    }

    let numstat_out = GitExecutor::run_raw(
        repo_path,
        &["diff", "--numstat", base_hash, target_hash],
    )
    .await
    .map_err(|e| e.to_string())?;

    let mut stat_map: HashMap<String, (usize, usize)> = HashMap::new();
    for line in numstat_out.stdout.lines() {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() >= 3 {
            let add = cols[0].trim().parse::<usize>().unwrap_or(0);
            let del = cols[1].trim().parse::<usize>().unwrap_or(0);
            let path = extract_new_path_from_numstat(cols[2].trim());
            stat_map.insert(path, (add, del));
        }
    }

    let mut files = Vec::new();
    for line in status_out.stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cols: Vec<&str> = trimmed.split('\t').collect();
        if cols.len() < 2 {
            continue;
        }
        let status = cols[0].chars().next().unwrap_or('M').to_string();
        let file_path = cols.last().copied().unwrap_or("").trim().to_string();
        let (additions, deletions) = stat_map.get(&file_path).copied().unwrap_or((0, 0));
        files.push(ChangedFile {
            path: file_path,
            status,
            additions,
            deletions,
        });
    }

    let range = format!("{}..{}", base_hash, target_hash);
    let ahead_count = GitExecutor::run_raw(repo_path, &["rev-list", "--count", &range])
        .await
        .ok()
        .and_then(|o| o.stdout.trim().parse::<usize>().ok())
        .unwrap_or(0);

    Ok(CommitCompareResult {
        base_hash: base_hash.to_string(),
        target_hash: target_hash.to_string(),
        files,
        ahead_count,
    })
}

/// 获取任意两个 Commit 之间某个文件的代码差异与目标版全文
pub async fn get_compare_file_diff(
    raw_path: &str,
    base_hash: &str,
    target_hash: &str,
    file_path: &str,
) -> Result<FileDiffView, String> {
    let repo_path = Path::new(raw_path);
    let diff_out = GitExecutor::run_raw(
        repo_path,
        &["diff", base_hash, target_hash, "--", file_path],
    )
    .await
    .map_err(|e| e.to_string())?;

    let (diff_text, diff_binary, diff_truncated) = sanitize_preview_text(diff_out.stdout.as_bytes());

    let spec = format!("{}:{}", target_hash, file_path);
    let show_out = GitExecutor::run_raw(repo_path, &["show", &spec]).await;
    let (file_content, content_binary, content_truncated) = match show_out {
        Ok(o) if o.exit_code == 0 => {
            let (txt, bin, trunc) = sanitize_preview_text(o.stdout.as_bytes());
            (if bin { None } else { Some(txt) }, bin, trunc)
        }
        _ => (None, false, false),
    };

    Ok(FileDiffView {
        file_path: file_path.to_string(),
        diff_text,
        file_content,
        is_binary: diff_binary || content_binary,
        truncated: diff_truncated || content_truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn init_temp_repo() -> PathBuf {
        let unique = format!(
            "gbs_workbench_test_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let dir = std::env::temp_dir().join(unique);
        std::fs::create_dir_all(&dir).unwrap();
        let run = |args: &[&str]| {
            let out = Command::new("git")
                .current_dir(&dir)
                .args(args)
                .output()
                .unwrap();
            assert!(out.status.success(), "git {:?} failed: {}", args, String::from_utf8_lossy(&out.stderr));
        };
        run(&["init"]);
        run(&["config", "user.email", "test@example.com"]);
        run(&["config", "user.name", "Test User"]);
        std::fs::write(dir.join("app.ts"), "const a = 1;\nconst b = 2;\n").unwrap();
        run(&["add", "-A"]);
        run(&["commit", "-m", "init"]);
        dir
    }

    #[tokio::test]
    async fn test_hunk_stage_and_risk_scan_and_history() {
        let dir = init_temp_repo();
        let locks = RepoLockRegistry::default();
        let path_str = dir.to_string_lossy().to_string();

        // 修改 app.ts 并通过 Hunk Patch 局部暂存
        std::fs::write(
            dir.join("app.ts"),
            "const a = 1;\nconsole.log('debug');\nconst b = 2;\n",
        )
        .unwrap();

        let diff_view = get_working_file_diff(&path_str, "app.ts", false).await.unwrap();
        assert!(diff_view.diff_text.contains("console.log"));

        apply_hunk_patch(&locks, &path_str, &diff_view.diff_text, true, false)
            .await
            .unwrap();

        let risks = scan_staged_risks(&path_str).await.unwrap();
        assert!(risks.items.iter().any(|r| r.kind == "debug_code"));

        let hist = get_file_history(&path_str, "app.ts", Some(10)).await.unwrap();
        assert_eq!(hist.len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
