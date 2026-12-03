use crate::git::executor::{GitError, GitExecutor, GitOpResult, SharedProgressSink};
use crate::workflow::config::{load_workflow_config, WorkflowConfig};
use crate::workflow::rules::{
    check_flow_rule, classify_branch, classify_branch_with_remotes, strip_known_remote_prefix,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::Semaphore;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInfo {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteBranchInfo {
    pub name: String,
    pub remote_name: String,
    pub short_name: String,
    pub role: String,
    pub commit_hash: String,
    pub commit_time: i64,
    pub author: String,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSnapshot {
    pub repo_path: String,
    pub repo_name: String,
    pub current_branch: String,
    pub base_branch: String,
    pub dirty_files: usize,
    pub remote_url: Option<String>,
    pub platform_type: String,
    pub is_default_config: bool,
    pub config: WorkflowConfig,
    pub branches: Vec<BranchInfo>,
    pub remotes: Vec<RemoteInfo>,
    pub remote_branches: Vec<RemoteBranchInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchInfo {
    /// 用于 git 命令的精确引用名（本地分支为 feat/xxx，纯远端分支为 origin/feat/xxx）
    pub name: String,
    /// 去掉 origin/ 后的规范分支名
    pub short_name: String,
    pub full_ref: String,
    pub role: String,
    pub is_protected: bool,
    pub is_current: bool,
    pub has_remote: bool,
    pub is_remote_only: bool,
    pub upstream_name: Option<String>,
    pub upstream_ahead: usize,
    pub upstream_behind: usize,
    pub commit_hash: String,
    pub commit_time: i64,
    pub author: String,
    pub subject: String,
    pub ahead: usize,
    pub behind: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergePreviewResult {
    pub source_branch: String,
    pub target_branch: String,
    pub source_role: String,
    pub target_role: String,
    pub rule_allowed: bool,
    pub rule_reason: Option<String>,
    pub has_conflicts: bool,
    pub conflict_files: Vec<String>,
    pub commits_to_merge: usize,
    pub raw_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitItem {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    pub timestamp: i64,
    pub is_unique_to_branch: bool,
    pub parents: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotfixSyncReport {
    pub hotfix_branch: String,
    pub hotfix_short_name: String,
    pub targets: Vec<HotfixTargetStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotfixTargetStatus {
    pub target_branch: String,
    pub target_role: String,
    pub missing_count: usize,
    pub missing_commits: Vec<CommitItem>,
}

struct RawRef {
    short_ref: String,
    full_ref: String,
    commit_hash: String,
    commit_time: i64,
    author: String,
    subject: String,
    is_current: bool,
    is_remote: bool,
    upstream_name: Option<String>,
    upstream_ahead: usize,
    upstream_behind: usize,
}

fn parse_upstream_track(track: &str) -> (usize, usize) {
    let mut ahead = 0;
    let mut behind = 0;
    for part in track.split(',') {
        let p = part.trim();
        if let Some(num) = p.strip_prefix("ahead ") {
            ahead = num.trim().parse::<usize>().unwrap_or(0);
        } else if let Some(num) = p.strip_prefix("behind ") {
            behind = num.trim().parse::<usize>().unwrap_or(0);
        }
    }
    (ahead, behind)
}

pub async fn read_remotes(repo_path: &Path) -> Vec<RemoteInfo> {
    let out = GitExecutor::run_raw(repo_path, &["remote", "-v"]).await;
    let Ok(res) = out else {
        return Vec::new();
    };
    if res.exit_code != 0 {
        return Vec::new();
    }
    let mut seen: HashSet<String> = HashSet::new();
    let mut list = Vec::new();
    for line in res.stdout.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 2 {
            let name = parts[0].to_string();
            let url = parts[1].to_string();
            if seen.insert(name.clone()) {
                list.push(RemoteInfo { name, url });
            }
        }
    }
    list
}

pub async fn list_remote_names(repo_path: &Path) -> Vec<String> {
    read_remotes(repo_path)
        .await
        .into_iter()
        .map(|r| r.name)
        .collect()
}

fn detect_platform_type(remote_url: Option<&str>, config: &WorkflowConfig) -> String {
    let cfg_type = config.platform.platform_type.trim().to_lowercase();
    if cfg_type == "gitlab" || cfg_type == "github" {
        return cfg_type;
    }
    if let Some(url) = remote_url {
        let lower = url.to_lowercase();
        if lower.contains("github.com") {
            return "github".to_string();
        }
        if lower.contains("gitlab") {
            return "gitlab".to_string();
        }
        if let Some(host) = &config.platform.host {
            if !host.is_empty() && lower.contains(&host.to_lowercase()) {
                return "gitlab".to_string();
            }
        }
    }
    "other".to_string()
}

async fn read_all_refs(
    repo_path: &Path,
    known_remotes: &[String],
) -> Result<(Vec<BranchInfo>, Vec<RemoteBranchInfo>), String> {
    let (config, _) = load_workflow_config(repo_path)?;

    let out = GitExecutor::run(
        repo_path,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)%09%(refname)%09%(objectname:short)%09%(committerdate:unix)%09%(authorname)%09%(subject)%09%(HEAD)%09%(upstream:short)%09%(upstream:track,nobracket)",
            "refs/heads",
            "refs/remotes",
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    let mut raw_refs: Vec<RawRef> = Vec::new();
    for line in out.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 6 {
            continue;
        }
        let short_ref = cols[0].trim();
        let full_ref = cols[1].trim();
        if full_ref.ends_with("/HEAD")
            || (!short_ref.contains('/') && full_ref.starts_with("refs/remotes/"))
        {
            continue;
        }

        let is_remote = full_ref.starts_with("refs/remotes/");
        let commit_hash = cols[2].trim().to_string();
        let commit_time = cols[3].trim().parse::<i64>().unwrap_or(0);
        let author = cols[4].trim().to_string();
        let subject = cols[5].trim().to_string();
        let is_current = cols.get(6).map(|s| s.trim() == "*").unwrap_or(false);
        let upstream_name = cols
            .get(7)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let (upstream_ahead, upstream_behind) = cols
            .get(8)
            .map(|s| parse_upstream_track(s))
            .unwrap_or((0, 0));

        raw_refs.push(RawRef {
            short_ref: short_ref.to_string(),
            full_ref: full_ref.to_string(),
            commit_hash,
            commit_time,
            author,
            subject,
            is_current,
            is_remote,
            upstream_name,
            upstream_ahead,
            upstream_behind,
        });
    }

    // 收集完整的远端分支树（包含与本地同名的 origin/main、origin/test 等）
    let mut remote_branches: Vec<RemoteBranchInfo> = Vec::new();
    let mut remote_names: HashSet<String> = HashSet::new();
    let mut local_names: HashSet<String> = HashSet::new();

    for r in &raw_refs {
        if r.is_remote {
            let stripped = strip_known_remote_prefix(&r.short_ref, known_remotes);
            let (remote_name, short_name) = if stripped != r.short_ref {
                let rn = r
                    .short_ref
                    .strip_suffix(stripped)
                    .map(|prefix| prefix.trim_end_matches('/'))
                    .unwrap_or("origin");
                (rn.to_string(), stripped.to_string())
            } else {
                match r.short_ref.split_once('/') {
                    Some((rn, sn)) => (rn.to_string(), sn.to_string()),
                    None => ("origin".to_string(), r.short_ref.clone()),
                }
            };
            remote_names.insert(short_name.clone());
            let (role, _) = classify_branch(&short_name, &config);
            remote_branches.push(RemoteBranchInfo {
                name: r.short_ref.clone(),
                remote_name,
                short_name,
                role,
                commit_hash: r.commit_hash.clone(),
                commit_time: r.commit_time,
                author: r.author.clone(),
                subject: r.subject.clone(),
            });
        } else {
            local_names.insert(r.short_ref.clone());
        }
    }

    let mut merged: Vec<BranchInfo> = Vec::new();
    let mut seen_logical: HashSet<String> = HashSet::new();

    // 先收集本地分支
    for r in raw_refs.iter().filter(|r| !r.is_remote) {
        let logical = r.short_ref.clone();
        seen_logical.insert(logical.clone());
        let (role, is_protected) = classify_branch(&logical, &config);
        merged.push(BranchInfo {
            name: r.short_ref.clone(),
            short_name: logical.clone(),
            full_ref: r.full_ref.clone(),
            role,
            is_protected,
            is_current: r.is_current,
            has_remote: r.upstream_name.is_some() || remote_names.contains(&logical),
            is_remote_only: false,
            upstream_name: r.upstream_name.clone(),
            upstream_ahead: r.upstream_ahead,
            upstream_behind: r.upstream_behind,
            commit_hash: r.commit_hash.clone(),
            commit_time: r.commit_time,
            author: r.author.clone(),
            subject: r.subject.clone(),
            ahead: 0,
            behind: 0,
        });
    }

    // 再补充仅存在远端的分支（供泳道画布展示）
    for r in raw_refs.iter().filter(|r| r.is_remote) {
        let logical = strip_known_remote_prefix(&r.short_ref, known_remotes).to_string();
        if local_names.contains(&logical) || seen_logical.contains(&logical) {
            continue;
        }
        seen_logical.insert(logical.clone());
        let (role, is_protected) = classify_branch(&logical, &config);
        merged.push(BranchInfo {
            name: r.short_ref.clone(),
            short_name: logical,
            full_ref: r.full_ref.clone(),
            role,
            is_protected,
            is_current: false,
            has_remote: true,
            is_remote_only: true,
            upstream_name: None,
            upstream_ahead: 0,
            upstream_behind: 0,
            commit_hash: r.commit_hash.clone(),
            commit_time: r.commit_time,
            author: r.author.clone(),
            subject: r.subject.clone(),
            ahead: 0,
            behind: 0,
        });
    }

    Ok((merged, remote_branches))
}

fn pick_base_branch(branches: &[BranchInfo], current_branch: &str) -> String {
    if let Some(b) = branches
        .iter()
        .find(|b| b.role == "production" && !b.is_remote_only && b.short_name == "main")
    {
        return b.name.clone();
    }
    if let Some(b) = branches
        .iter()
        .find(|b| b.role == "production" && !b.is_remote_only)
    {
        return b.name.clone();
    }
    if let Some(b) = branches.iter().find(|b| b.role == "production") {
        return b.name.clone();
    }
    if let Some(b) = branches.iter().find(|b| b.name == current_branch) {
        return b.name.clone();
    }
    branches
        .first()
        .map(|b| b.name.clone())
        .unwrap_or_else(|| current_branch.to_string())
}

fn normalize_repo_path_str(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('\\', "/");
    if raw.len() > 3 && raw.ends_with('/') {
        raw.trim_end_matches('/').to_string()
    } else {
        raw
    }
}

struct FastGitMeta {
    is_regular_git_dir: bool,
    current_branch: Option<String>,
    remote_url: Option<String>,
    remotes: Vec<RemoteInfo>,
}

/// 零进程直接解析 .git/HEAD 与 .git/config（遇到 worktree/.git 文件或异常时自动降级到 Git CLI）
fn fast_read_git_meta(repo_path: &Path) -> FastGitMeta {
    let git_entry = repo_path.join(".git");
    if !git_entry.is_dir() {
        return FastGitMeta {
            is_regular_git_dir: false,
            current_branch: None,
            remote_url: None,
            remotes: Vec::new(),
        };
    }

    let current_branch = std::fs::read_to_string(git_entry.join("HEAD"))
        .ok()
        .and_then(|content| {
            let trimmed = content.trim();
            if let Some(branch) = trimmed.strip_prefix("ref: refs/heads/") {
                Some(branch.trim().to_string())
            } else if let Some(other_ref) = trimmed.strip_prefix("ref: ") {
                Some(
                    other_ref
                        .trim()
                        .rsplit('/')
                        .next()
                        .unwrap_or("HEAD")
                        .to_string(),
                )
            } else if is_hex_oid(trimmed) {
                Some("HEAD".to_string())
            } else {
                None
            }
        });

    let mut remotes: Vec<RemoteInfo> = Vec::new();
    let mut seen_remotes: HashSet<String> = HashSet::new();
    if let Ok(config_text) = std::fs::read_to_string(git_entry.join("config")) {
        let mut active_remote: Option<String> = None;
        for line in config_text.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with(';') {
                continue;
            }
            if trimmed.starts_with('[') && trimmed.ends_with(']') {
                let inner = &trimmed[1..trimmed.len() - 1].trim();
                let lower = inner.to_ascii_lowercase();
                if lower.starts_with("remote \"") && inner.ends_with('"') && inner.len() > 9 {
                    let name = &inner[8..inner.len() - 1];
                    active_remote = Some(name.to_string());
                } else {
                    active_remote = None;
                }
                continue;
            }

            if let Some(ref remote_name) = active_remote {
                if let Some((key, val)) = trimmed.split_once('=') {
                    if key.trim().eq_ignore_ascii_case("url") && !seen_remotes.contains(remote_name) {
                        let url = val.trim().trim_matches('"').to_string();
                        if !url.is_empty() {
                            seen_remotes.insert(remote_name.clone());
                            remotes.push(RemoteInfo {
                                name: remote_name.clone(),
                                url,
                            });
                        }
                    }
                }
            }
        }
    }

    let remote_url = remotes
        .iter()
        .find(|r| r.name == "origin")
        .or_else(|| remotes.first())
        .map(|r| r.url.clone());

    FastGitMeta {
        is_regular_git_dir: true,
        current_branch,
        remote_url,
        remotes,
    }
}

async fn compute_ahead_behind(
    repo_path: &Path,
    base_branch: &str,
    target_branch: &str,
) -> (usize, usize) {
    if base_branch.is_empty() || base_branch == target_branch {
        return (0, 0);
    }
    let range = format!("{}...{}", base_branch, target_branch);
    let out = GitExecutor::run_raw_with_timeout(
        repo_path,
        &["rev-list", "--left-right", "--count", &range],
        Duration::from_secs(3),
    )
    .await;
    if let Ok(res) = out {
        if res.exit_code == 0 {
            let parts: Vec<&str> = res.stdout.split_whitespace().collect();
            if parts.len() == 2 {
                let behind = parts[0].parse::<usize>().unwrap_or(0);
                let ahead = parts[1].parse::<usize>().unwrap_or(0);
                return (ahead, behind);
            }
        }
    }
    (0, 0)
}

pub async fn inspect_repository(raw_path: &str) -> Result<RepoSnapshot, String> {
    let input_path = Path::new(raw_path);
    if !input_path.exists() {
        return Err(format!("路径不存在: {}", raw_path));
    }

    let toplevel = GitExecutor::run(input_path, &["rev-parse", "--show-toplevel"])
        .await
        .map_err(|e| format!("所选目录不是有效的 Git 仓库: {}", e))?;
    let repo_root_str = toplevel.trim().to_string();
    let repo_path = Path::new(&repo_root_str);

    let repo_name = repo_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| repo_root_str.clone());

    let fast_meta = fast_read_git_meta(repo_path);

    let (branch_fallback, status_res, remotes_fallback) = tokio::join!(
        async {
            if let Some(b) = fast_meta.current_branch.clone() {
                Some(b)
            } else {
                GitExecutor::run_raw_with_timeout(
                    repo_path,
                    &["rev-parse", "--abbrev-ref", "HEAD"],
                    Duration::from_secs(3),
                )
                .await
                .ok()
                .filter(|o| o.exit_code == 0)
                .map(|o| o.stdout.trim().to_string())
            }
        },
        GitExecutor::run_raw_with_timeout(
            repo_path,
            &["status", "--porcelain"],
            Duration::from_secs(10),
        ),
        async {
            if !fast_meta.remotes.is_empty() {
                fast_meta.remotes.clone()
            } else {
                read_remotes(repo_path).await
            }
        }
    );

    let current_branch = branch_fallback.unwrap_or_else(|| "HEAD".to_string());
    let dirty_files = status_res
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0);

    let remotes = remotes_fallback;
    let remote_url = remotes
        .iter()
        .find(|r| r.name == "origin")
        .or_else(|| remotes.first())
        .map(|r| r.url.clone());

    let (config, is_default_config) = load_workflow_config(repo_path)?;
    let platform_type = detect_platform_type(remote_url.as_deref(), &config);

    let known_remote_names: Vec<String> = remotes.iter().map(|r| r.name.clone()).collect();
    let (mut branches, remote_branches) = read_all_refs(repo_path, &known_remote_names).await?;
    let base_branch = pick_base_branch(&branches, &current_branch);

    // 使用并发信号量限流计算 ahead/behind，避免几十个分支串行启动子进程拖慢打开速度
    let sem = Arc::new(Semaphore::new(8));
    let mut handles = Vec::with_capacity(branches.len());
    for (idx, b) in branches.iter().enumerate() {
        let sem_clone = Arc::clone(&sem);
        let repo_buf = repo_path.to_path_buf();
        let base_str = base_branch.clone();
        let target_str = b.name.clone();
        handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            let ab = compute_ahead_behind(&repo_buf, &base_str, &target_str).await;
            (idx, ab)
        }));
    }
    for h in handles {
        if let Ok((idx, (ahead, behind))) = h.await {
            if let Some(branch) = branches.get_mut(idx) {
                branch.ahead = ahead;
                branch.behind = behind;
            }
        }
    }

    Ok(RepoSnapshot {
        repo_path: repo_root_str,
        repo_name,
        current_branch,
        base_branch,
        dirty_files,
        remote_url,
        platform_type,
        is_default_config,
        config,
        branches,
        remotes,
        remote_branches,
    })
}

fn is_hex_oid(s: &str) -> bool {
    let trimmed = s.trim();
    (trimmed.len() == 40 || trimmed.len() == 64) && trimmed.chars().all(|c| c.is_ascii_hexdigit())
}

fn parse_conflict_files(stdout: &str) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    // 1. 优先解析 `git merge-tree --write-tree --name-only` 的第 1 段文件清单：
    // 第 1 行为合并树 OID，随后直到第一个空行为止，每行即一个纯冲突文件路径
    let mut lines = stdout.lines().peekable();
    if let Some(first) = lines.peek() {
        if is_hex_oid(first) {
            lines.next();
            for line in lines.by_ref() {
                if line.trim().is_empty() {
                    break;
                }
                let path = match line.split_once('\t') {
                    Some((_, right)) => right.trim(),
                    None => line.trim(),
                };
                if !path.is_empty()
                    && !path.starts_with("Auto-merging ")
                    && !path.starts_with("CONFLICT (")
                    && seen.insert(path.to_string())
                {
                    files.push(path.to_string());
                }
            }
        }
    }

    if !files.is_empty() {
        return files;
    }

    // 2. 兜底解析信息区的 CONFLICT (...) 行
    for line in stdout.lines() {
        let trimmed = line.trim();
        if let Some(idx) = trimmed.find("CONFLICT (") {
            let rest = &trimmed[idx..];
            let candidate = if let Some(merge_idx) = rest.find("): Merge conflict in ") {
                rest[merge_idx + "): Merge conflict in ".len()..].trim()
            } else if let Some(colon_idx) = rest.find("): ") {
                let after = rest[colon_idx + 3..].trim();
                after
                    .split(" deleted in ")
                    .next()
                    .unwrap_or(after)
                    .split(" renamed ")
                    .next()
                    .unwrap_or(after)
                    .trim()
            } else {
                ""
            };
            if !candidate.is_empty() && seen.insert(candidate.to_string()) {
                files.push(candidate.to_string());
            }
        }
    }
    files
}

pub async fn preview_merge(
    raw_path: &str,
    source_branch: &str,
    target_branch: &str,
) -> Result<MergePreviewResult, String> {
    let repo_path = Path::new(raw_path);
    let (config, _) = load_workflow_config(repo_path)?;
    let known_remotes = list_remote_names(repo_path).await;

    let (source_role, _) = classify_branch_with_remotes(source_branch, &config, &known_remotes);
    let (target_role, _) = classify_branch_with_remotes(target_branch, &config, &known_remotes);

    let rule_reason = check_flow_rule(&source_role, &target_role, &config);
    let rule_allowed = rule_reason.is_none();

    let count_range = format!("{}..{}", target_branch, source_branch);
    let commits_to_merge = GitExecutor::run_raw(repo_path, &["rev-list", "--count", &count_range])
        .await
        .ok()
        .and_then(|o| {
            if o.exit_code == 0 {
                o.stdout.trim().parse::<usize>().ok()
            } else {
                None
            }
        })
        .unwrap_or(0);

    // 若规则已经明确禁止，直接返回拦截结果（但仍附带待合入提交数供参考）
    if !rule_allowed {
        return Ok(MergePreviewResult {
            source_branch: source_branch.to_string(),
            target_branch: target_branch.to_string(),
            source_role,
            target_role,
            rule_allowed: false,
            rule_reason,
            has_conflicts: false,
            conflict_files: Vec::new(),
            commits_to_merge,
            raw_message: None,
        });
    }

    // 使用 git merge-tree --write-tree --name-only 进行无感冲突预检（保留信息与文件清单，Git >= 2.38）
    let out = GitExecutor::run_raw(
        repo_path,
        &[
            "merge-tree",
            "--write-tree",
            "--name-only",
            target_branch,
            source_branch,
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    if out.exit_code == 0 {
        return Ok(MergePreviewResult {
            source_branch: source_branch.to_string(),
            target_branch: target_branch.to_string(),
            source_role,
            target_role,
            rule_allowed: true,
            rule_reason: None,
            has_conflicts: false,
            conflict_files: Vec::new(),
            commits_to_merge,
            raw_message: None,
        });
    }

    if out.exit_code == 1 {
        let conflict_files = parse_conflict_files(&out.stdout);
        return Ok(MergePreviewResult {
            source_branch: source_branch.to_string(),
            target_branch: target_branch.to_string(),
            source_role,
            target_role,
            rule_allowed: true,
            rule_reason: None,
            has_conflicts: true,
            conflict_files,
            commits_to_merge,
            raw_message: Some(out.stdout.trim().to_string()),
        });
    }

    Err(format!(
        "git merge-tree 执行异常 (code {}): {}",
        out.exit_code,
        out.stderr.trim()
    ))
}

pub async fn list_branch_commits(
    raw_path: &str,
    branch: &str,
    base_branch: Option<&str>,
    limit: usize,
) -> Result<Vec<CommitItem>, String> {
    let repo_path = Path::new(raw_path);
    let safe_limit = limit.clamp(1, 200);
    let limit_arg = format!("-n{}", safe_limit);

    let unique_hashes: HashSet<String> = if let Some(base) = base_branch {
        if !base.is_empty() && base != branch {
            let range = format!("{}..{}", base, branch);
            GitExecutor::run_raw(repo_path, &["rev-list", &limit_arg, &range])
                .await
                .ok()
                .filter(|o| o.exit_code == 0)
                .map(|o| o.stdout.lines().map(|l| l.trim().to_string()).collect())
                .unwrap_or_default()
        } else {
            HashSet::new()
        }
    } else {
        HashSet::new()
    };

    let out = GitExecutor::run(
        repo_path,
        &[
            "log",
            &limit_arg,
            "--format=%H%x09%h%x09%s%x09%an%x09%at%x09%P",
            branch,
        ],
    )
    .await
    .map_err(|e| e.to_string())?;

    let mut items = Vec::new();
    for line in out.lines() {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 5 {
            continue;
        }
        let hash = cols[0].trim().to_string();
        let parents = cols
            .get(5)
            .map(|p| {
                p.split_whitespace()
                    .map(|s| s.to_string())
                    .collect::<Vec<String>>()
            })
            .unwrap_or_default();

        items.push(CommitItem {
            is_unique_to_branch: unique_hashes.contains(&hash),
            hash,
            short_hash: cols[1].trim().to_string(),
            subject: cols[2].trim().to_string(),
            author: cols[3].trim().to_string(),
            timestamp: cols[4].trim().parse::<i64>().unwrap_or(0),
            parents,
        });
    }

    Ok(items)
}

pub async fn scan_hotfix_sync(raw_path: &str) -> Result<Vec<HotfixSyncReport>, String> {
    let repo_path = Path::new(raw_path);
    let (config, _) = load_workflow_config(repo_path)?;
    let known_remotes = list_remote_names(repo_path).await;
    let (branches, _) = read_all_refs(repo_path, &known_remotes).await?;

    let source_roles: HashSet<&str> = config
        .hotfix_tracking
        .source_roles
        .iter()
        .map(|s| s.as_str())
        .collect();
    let target_roles: HashSet<&str> = config
        .hotfix_tracking
        .must_sync_to_roles
        .iter()
        .map(|s| s.as_str())
        .collect();

    let hotfix_branches: Vec<&BranchInfo> = branches
        .iter()
        .filter(|b| source_roles.contains(b.role.as_str()))
        .collect();

    let target_branches: Vec<&BranchInfo> = branches
        .iter()
        .filter(|b| target_roles.contains(b.role.as_str()))
        .collect();

    let mut reports = Vec::new();
    // 缓存 target -> hotfix 扫描结果
    let mut cache: HashMap<(String, String), Vec<CommitItem>> = HashMap::new();

    for hf in hotfix_branches {
        let mut targets = Vec::new();

        for target in &target_branches {
            if target.name == hf.name {
                continue;
            }
            let key = (target.name.clone(), hf.name.clone());
            let missing_commits = if let Some(cached) = cache.get(&key) {
                cached.clone()
            } else {
                let range = format!("{}...{}", target.name, hf.name);
                let out = GitExecutor::run_raw(
                    repo_path,
                    &[
                        "log",
                        "--no-merges",
                        "--cherry-pick",
                        "--right-only",
                        "--format=%H%x09%h%x09%s%x09%an%x09%at",
                        &range,
                    ],
                )
                .await
                .map_err(|e| e.to_string())?;

                let mut commits = Vec::new();
                if out.exit_code == 0 {
                    for line in out.stdout.lines() {
                        let cols: Vec<&str> = line.split('\t').collect();
                        if cols.len() < 5 {
                            continue;
                        }
                        commits.push(CommitItem {
                            hash: cols[0].trim().to_string(),
                            short_hash: cols[1].trim().to_string(),
                            subject: cols[2].trim().to_string(),
                            author: cols[3].trim().to_string(),
                            timestamp: cols[4].trim().parse::<i64>().unwrap_or(0),
                            is_unique_to_branch: true,
                            parents: Vec::new(),
                        });
                    }
                }
                cache.insert(key, commits.clone());
                commits
            };

            targets.push(HotfixTargetStatus {
                target_branch: target.name.clone(),
                target_role: target.role.clone(),
                missing_count: missing_commits.len(),
                missing_commits,
            });
        }

        reports.push(HotfixSyncReport {
            hotfix_branch: hf.name.clone(),
            hotfix_short_name: hf.short_name.clone(),
            targets,
        });
    }

    Ok(reports)
}

pub async fn create_workflow_branch(
    raw_path: &str,
    branch_name: &str,
    base_branch: &str,
    checkout: bool,
    push_to_remote: bool,
) -> Result<(), String> {
    let trimmed = branch_name.trim();
    if trimmed.is_empty() || trimmed.contains(char::is_whitespace) {
        return Err("分支名称不能为空且不能包含空白字符".to_string());
    }
    let repo_path = Path::new(raw_path);
    if checkout {
        GitExecutor::run(repo_path, &["checkout", "-b", trimmed, base_branch])
            .await
            .map_err(|e| e.to_string())?;
    } else {
        GitExecutor::run(repo_path, &["branch", trimmed, base_branch])
            .await
            .map_err(|e| e.to_string())?;
    }
    if push_to_remote {
        GitExecutor::run(repo_path, &["push", "-u", "origin", trimmed])
            .await
            .map_err(|e| format!("本地分支 `{}` 已创建，但推送到 origin 失败: {}", trimmed, e))?;
    }
    Ok(())
}

pub async fn fetch_remote_streaming(
    progress: Option<SharedProgressSink>,
    op_id: Option<&str>,
    raw_path: &str,
    remote_name: Option<&str>,
) -> Result<GitOpResult, String> {
    let repo_path = Path::new(raw_path);
    let target_remote = remote_name.map(str::trim).filter(|s| !s.is_empty());
    let args: Vec<&str> = match target_remote {
        Some(remote) => vec!["fetch", remote, "--prune", "--progress"],
        None => vec!["fetch", "--all", "--prune", "--progress"],
    };

    let (out, logs) = GitExecutor::run_streaming_raw(progress, op_id, repo_path, &args)
        .await
        .map_err(|e| e.to_string())?;

    if out.exit_code == 0 {
        let msg = match target_remote {
            Some(remote) => format!("已完成远端 `{}` 的 Fetch 同步", remote),
            None => "已完成全部远程仓库的 Fetch 同步".to_string(),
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
            message: format!("Fetch 同步失败: {}", detail),
            logs,
        })
    }
}

pub async fn fetch_remote(raw_path: &str, remote_name: Option<&str>) -> Result<String, String> {
    let res = fetch_remote_streaming(None, None, raw_path, remote_name).await?;
    if res.ok {
        Ok(res.message)
    } else {
        Err(res.message)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedRepoItem {
    pub repo_path: String,
    pub repo_name: String,
    pub current_branch: String,
    pub remote_url: Option<String>,
}

const SCAN_IGNORE_DIRS: &[&str] = &[
    "node_modules",
    "target",
    ".git",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".output",
    ".pnpm-store",
    "vendor",
    ".venv",
    "venv",
    "__pycache__",
    ".gradle",
    ".idea",
    ".vscode",
    "coverage",
    "tmp",
    "temp",
    "out",
];

fn collect_git_dirs(dir: &Path, depth: usize, max_depth: usize, out: &mut Vec<std::path::PathBuf>) {
    if out.len() >= 100 {
        return;
    }
    if dir.join(".git").exists() {
        out.push(dir.to_path_buf());
        return;
    }
    if depth >= max_depth {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || SCAN_IGNORE_DIRS.contains(&name.as_str()) {
            continue;
        }
        collect_git_dirs(&path, depth + 1, max_depth, out);
    }
}

/// 扫描指定父目录（含 Junction 子目录）下的全部 Git 仓库（零进程高速解析常规 .git 目录）
pub async fn scan_git_repositories(
    root_dir: &str,
    max_depth: usize,
) -> Result<Vec<ScannedRepoItem>, String> {
    let root_owned = root_dir.to_string();
    let clamped_depth = max_depth.clamp(1, 3);

    // 将文件遍历移入阻塞线程池，避免阻塞异步运行时
    let found_dirs = tokio::task::spawn_blocking(move || -> Result<Vec<std::path::PathBuf>, String> {
        let root = Path::new(&root_owned);
        if !root.exists() || !root.is_dir() {
            return Err(format!("所选扫描目录不存在或不是文件夹: {}", root_owned));
        }
        let mut dirs = Vec::new();
        collect_git_dirs(root, 0, clamped_depth, &mut dirs);
        Ok(dirs)
    })
    .await
    .map_err(|e| format!("扫描目录任务异常: {}", e))??;

    // 4 并发解析：常规仓库纯文件读取（0 子进程）；仅 worktree/submodule 降级走带超时 CLI
    let sem = Arc::new(Semaphore::new(4));
    let mut handles = Vec::with_capacity(found_dirs.len());

    for dir in found_dirs {
        let sem_clone = Arc::clone(&sem);
        handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            let fast_meta = fast_read_git_meta(&dir);

            let canonical = if fast_meta.is_regular_git_dir {
                normalize_repo_path_str(&dir)
            } else {
                GitExecutor::run_raw_with_timeout(
                    &dir,
                    &["rev-parse", "--show-toplevel"],
                    Duration::from_secs(2),
                )
                .await
                .ok()
                .filter(|o| o.exit_code == 0)
                .map(|o| o.stdout.trim().replace('\\', "/"))
                .unwrap_or_else(|| normalize_repo_path_str(&dir))
            };

            let path_obj = Path::new(&canonical);
            let repo_name = path_obj
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| canonical.clone());

            let current_branch = if let Some(b) = fast_meta.current_branch {
                b
            } else {
                GitExecutor::run_raw_with_timeout(
                    path_obj,
                    &["rev-parse", "--abbrev-ref", "HEAD"],
                    Duration::from_secs(2),
                )
                .await
                .ok()
                .filter(|o| o.exit_code == 0)
                .map(|o| o.stdout.trim().to_string())
                .unwrap_or_else(|| "HEAD".to_string())
            };

            let remote_url = if fast_meta.is_regular_git_dir {
                fast_meta.remote_url
            } else {
                GitExecutor::run_raw_with_timeout(
                    path_obj,
                    &["remote", "get-url", "origin"],
                    Duration::from_secs(2),
                )
                .await
                .ok()
                .filter(|o| o.exit_code == 0)
                .map(|o| o.stdout.trim().to_string())
                .filter(|s| !s.is_empty())
            };

            ScannedRepoItem {
                repo_path: canonical,
                repo_name,
                current_branch,
                remote_url,
            }
        }));
    }

    let mut results = Vec::new();
    for h in handles {
        if let Ok(item) = h.await {
            results.push(item);
        }
    }

    results.sort_by_key(|a| a.repo_name.to_lowercase());
    results.dedup_by(|a, b| a.repo_path.eq_ignore_ascii_case(&b.repo_path));
    Ok(results)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSummaryItem {
    pub repo_path: String,
    pub repo_name: String,
    pub current_branch: String,
    pub dirty_files: usize,
    pub platform_type: String,
    pub missing_hotfix_count: usize,
    /// "ok" | "timeout" | "error"
    pub status: String,
    pub error_message: Option<String>,
    pub updated_at: i64,
}

async fn count_missing_hotfix_targets(
    repo_path: &Path,
    refs_stdout: &str,
    known_remotes: &[String],
    config: &WorkflowConfig,
) -> usize {
    let source_roles: HashSet<&str> = config
        .hotfix_tracking
        .source_roles
        .iter()
        .map(|s| s.as_str())
        .collect();
    let target_roles: HashSet<&str> = config
        .hotfix_tracking
        .must_sync_to_roles
        .iter()
        .map(|s| s.as_str())
        .collect();

    if source_roles.is_empty() || target_roles.is_empty() {
        return 0;
    }

    let mut local_names: HashSet<String> = HashSet::new();
    let mut remote_candidates: Vec<(String, String)> = Vec::new();
    // (git_ref_name, logical_short_name)
    let mut active_branches: Vec<(String, String)> = Vec::new();

    for line in refs_stdout.lines() {
        let full_ref = line.trim();
        if full_ref.is_empty() || full_ref.ends_with("/HEAD") {
            continue;
        }
        if let Some(local_short) = full_ref.strip_prefix("refs/heads/") {
            local_names.insert(local_short.to_string());
            active_branches.push((local_short.to_string(), local_short.to_string()));
        } else if let Some(remote_short) = full_ref.strip_prefix("refs/remotes/") {
            if !remote_short.contains('/') {
                continue;
            }
            let logical = strip_known_remote_prefix(remote_short, known_remotes).to_string();
            remote_candidates.push((remote_short.to_string(), logical));
        }
    }

    let mut seen_logical = local_names;
    for (git_ref, logical) in remote_candidates {
        if seen_logical.insert(logical.clone()) {
            active_branches.push((git_ref, logical));
        }
    }

    let mut hotfix_refs: Vec<String> = Vec::new();
    let mut target_refs: Vec<String> = Vec::new();
    for (git_ref, logical) in active_branches {
        let (role, _) = classify_branch(&logical, config);
        if source_roles.contains(role.as_str()) {
            hotfix_refs.push(git_ref.clone());
        }
        if target_roles.contains(role.as_str()) {
            target_refs.push(git_ref);
        }
    }

    if hotfix_refs.is_empty() || target_refs.is_empty() {
        return 0;
    }

    let mut missing_pairs = 0usize;
    for hf in &hotfix_refs {
        for target in &target_refs {
            if target == hf {
                continue;
            }
            let range = format!("{}...{}", target, hf);
            let res = GitExecutor::run_raw_with_timeout(
                repo_path,
                &[
                    "rev-list",
                    "--count",
                    "--no-merges",
                    "--cherry-pick",
                    "--right-only",
                    &range,
                ],
                Duration::from_secs(3),
            )
            .await;

            if let Ok(out) = res {
                if out.exit_code == 0 {
                    let count = out.stdout.trim().parse::<usize>().unwrap_or(0);
                    if count > 0 {
                        missing_pairs += 1;
                    }
                }
            }
        }
    }

    missing_pairs
}

async fn inspect_repo_summary(raw_path: String) -> RepoSummaryItem {
    let now_ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);

    let repo_path = Path::new(&raw_path);
    let normalized_path = normalize_repo_path_str(repo_path);
    let repo_name = Path::new(&normalized_path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| normalized_path.clone());

    if !repo_path.exists() || !repo_path.join(".git").exists() {
        return RepoSummaryItem {
            repo_path: raw_path,
            repo_name,
            current_branch: String::new(),
            dirty_files: 0,
            platform_type: "other".to_string(),
            missing_hotfix_count: 0,
            status: "error".to_string(),
            error_message: Some("目录不存在或已不是 Git 仓库".to_string()),
            updated_at: now_ts,
        };
    }

    let fast_meta = fast_read_git_meta(repo_path);
    let (config, _) =
        load_workflow_config(repo_path).unwrap_or_else(|_| (WorkflowConfig::default(), true));

    let (branch_opt, remote_opt, status_res, refs_res) = tokio::join!(
        async {
            if let Some(b) = fast_meta.current_branch.clone() {
                Some(b)
            } else {
                GitExecutor::run_raw_with_timeout(
                    repo_path,
                    &["rev-parse", "--abbrev-ref", "HEAD"],
                    Duration::from_secs(3),
                )
                .await
                .ok()
                .filter(|o| o.exit_code == 0)
                .map(|o| o.stdout.trim().to_string())
            }
        },
        async {
            if fast_meta.remote_url.is_some() || fast_meta.is_regular_git_dir {
                fast_meta.remote_url.clone()
            } else {
                GitExecutor::run_raw_with_timeout(
                    repo_path,
                    &["remote", "get-url", "origin"],
                    Duration::from_secs(2),
                )
                .await
                .ok()
                .filter(|o| o.exit_code == 0)
                .map(|o| o.stdout.trim().to_string())
                .filter(|s| !s.is_empty())
            }
        },
        GitExecutor::run_raw_with_timeout(
            repo_path,
            &["status", "--porcelain"],
            Duration::from_secs(5),
        ),
        GitExecutor::run_raw_with_timeout(
            repo_path,
            &[
                "for-each-ref",
                "--format=%(refname)",
                "refs/heads/",
                "refs/remotes/",
            ],
            Duration::from_secs(4),
        )
    );

    let current_branch = branch_opt.unwrap_or_else(|| "HEAD".to_string());
    let platform_type = detect_platform_type(remote_opt.as_deref(), &config);

    let dirty_files = match status_res {
        Ok(out) if out.exit_code == 0 => {
            out.stdout.lines().filter(|l| !l.trim().is_empty()).count()
        }
        Ok(out) => {
            return RepoSummaryItem {
                repo_path: raw_path,
                repo_name,
                current_branch,
                dirty_files: 0,
                platform_type,
                missing_hotfix_count: 0,
                status: "error".to_string(),
                error_message: Some(if out.stderr.trim().is_empty() {
                    format!("git status 异常 (code {})", out.exit_code)
                } else {
                    out.stderr.trim().to_string()
                }),
                updated_at: now_ts,
            };
        }
        Err(GitError::TimedOut { .. }) => {
            return RepoSummaryItem {
                repo_path: raw_path,
                repo_name,
                current_branch,
                dirty_files: 0,
                platform_type,
                missing_hotfix_count: 0,
                status: "timeout".to_string(),
                error_message: Some("工作区状态扫描超时（可能包含大型未忽略缓存目录，可点击「打开」进入排查）".to_string()),
                updated_at: now_ts,
            };
        }
        Err(err) => {
            return RepoSummaryItem {
                repo_path: raw_path,
                repo_name,
                current_branch,
                dirty_files: 0,
                platform_type,
                missing_hotfix_count: 0,
                status: "error".to_string(),
                error_message: Some(err.to_string()),
                updated_at: now_ts,
            };
        }
    };

    let known_remote_names: Vec<String> = if !fast_meta.remotes.is_empty() {
        fast_meta.remotes.iter().map(|r| r.name.clone()).collect()
    } else {
        vec!["origin".to_string()]
    };

    let missing_hotfix_count = match refs_res {
        Ok(out) if out.exit_code == 0 => {
            count_missing_hotfix_targets(repo_path, &out.stdout, &known_remote_names, &config)
                .await
        }
        _ => 0,
    };

    RepoSummaryItem {
        repo_path: raw_path,
        repo_name,
        current_branch,
        dirty_files,
        platform_type,
        missing_hotfix_count,
        status: "ok".to_string(),
        error_message: None,
        updated_at: now_ts,
    }
}

/// 批量轻量拉取多个纳管仓库的总览摘要（4 并发限流 + 5 秒超时保护）
pub async fn get_repo_summaries(repo_paths: Vec<String>) -> Vec<RepoSummaryItem> {
    let mut unique_paths = Vec::with_capacity(repo_paths.len());
    let mut seen = HashSet::new();
    for p in repo_paths {
        let key = p.trim().to_string();
        if key.is_empty() || key.starts_with("demo://") {
            continue;
        }
        if seen.insert(key.to_ascii_lowercase()) {
            unique_paths.push(key);
        }
    }

    let sem = Arc::new(Semaphore::new(4));
    let mut handles = Vec::with_capacity(unique_paths.len());

    for (idx, path) in unique_paths.into_iter().enumerate() {
        let sem_clone = Arc::clone(&sem);
        handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            let item = inspect_repo_summary(path).await;
            (idx, item)
        }));
    }

    let mut indexed_results = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(pair) = h.await {
            indexed_results.push(pair);
        }
    }
    indexed_results.sort_by_key(|(idx, _)| *idx);
    indexed_results.into_iter().map(|(_, item)| item).collect()
}
