use crate::git::advanced::detect_active_git_operation;
use crate::git::analyzer::{list_remote_names, preview_merge, scan_hotfix_sync};
use crate::git::executor::GitExecutor;
use crate::workflow::config::load_workflow_config;
use crate::workflow::rules::classify_branch;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tokio::sync::Semaphore;

const MAX_CHANGED_FILES: usize = 120;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseBranchInfo {
    pub name: String,
    pub role: String,
    pub protected: bool,
    pub is_current: bool,
    pub last_commit_hash: String,
    pub last_commit_subject: String,
    pub last_commit_author: String,
    pub last_commit_email: String,
    pub last_commit_ts: i64,
    pub upstream: Option<String>,
    pub unpushed: usize,
    pub unpulled: usize,
    pub ahead_of_base: usize,
    pub behind_of_base: usize,
    pub merged_into_base: bool,
    pub merged_into_integration: bool,
    pub changed_files: Vec<String>,
    pub issue_keys: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseRepoDiscovery {
    pub repo_path: String,
    pub repo_name: String,
    pub current_branch: String,
    pub base_branch: String,
    pub integration_branch: Option<String>,
    pub dirty_files: usize,
    pub active_operation: Option<String>,
    pub branches: Vec<ReleaseBranchInfo>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseDiscoveryReport {
    pub detected_author: String,
    pub detected_email: String,
    pub repos: Vec<ReleaseRepoDiscovery>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleasePreflightInput {
    pub repo_path: String,
    pub source_branch: String,
    pub target_branch: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleasePreflightItemResult {
    pub repo_path: String,
    pub repo_name: String,
    pub source_branch: String,
    pub target_branch: String,
    pub label: Option<String>,
    /// "ready" | "warn" | "blocked"
    pub status: String,
    pub rule_allowed: bool,
    pub rule_reason: Option<String>,
    pub has_conflicts: bool,
    pub conflict_files: Vec<String>,
    pub commits_to_merge: usize,
    pub behind_target: usize,
    pub unpushed: usize,
    pub dirty_files: usize,
    pub active_operation: Option<String>,
    pub missing_hotfix_count: usize,
    pub missing_hotfix_branches: Vec<String>,
    pub changed_files: Vec<String>,
    pub messages: Vec<String>,
    pub raw_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleasePreflightReport {
    pub items: Vec<ReleasePreflightItemResult>,
    pub ready_count: usize,
    pub warn_count: usize,
    pub blocked_count: usize,
    pub checked_at: i64,
}

fn jira_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b").unwrap())
}

fn hash_issue_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"#(\d{1,7})\b").unwrap())
}

fn extract_issue_keys(texts: &[&str]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut keys = Vec::new();
    let jira = jira_regex();
    let hash_re = hash_issue_regex();

    for text in texts {
        for cap in jira.captures_iter(text) {
            if let Some(m) = cap.get(1) {
                let key = m.as_str().to_ascii_uppercase();
                if seen.insert(key.clone()) {
                    keys.push(key);
                }
            }
        }
        for cap in hash_re.captures_iter(text) {
            if let Some(m) = cap.get(1) {
                let key = format!("#{}", m.as_str());
                if seen.insert(key.clone()) {
                    keys.push(key);
                }
            }
        }
        if keys.len() >= 12 {
            break;
        }
    }
    keys
}

fn parse_track_counts(track: &str) -> (usize, usize) {
    let mut ahead = 0usize;
    let mut behind = 0usize;
    let trimmed = track.trim();
    if trimmed.is_empty() {
        return (0, 0);
    }
    for part in trimmed.split(',') {
        let p = part.trim();
        if let Some(rest) = p.strip_prefix("ahead ") {
            ahead = rest.trim().parse::<usize>().unwrap_or(0);
        } else if let Some(rest) = p.strip_prefix("behind ") {
            behind = rest.trim().parse::<usize>().unwrap_or(0);
        }
    }
    (ahead, behind)
}

async fn detect_git_key(sample_repo: Option<&Path>, key: &str) -> String {
    if let Some(repo) = sample_repo {
        if let Ok(out) = GitExecutor::run_raw_with_timeout(
            repo,
            &["config", "--get", key],
            Duration::from_secs(2),
        )
        .await
        {
            let val = out.stdout.trim();
            if out.exit_code == 0 && !val.is_empty() {
                return val.to_string();
            }
        }
    }
    let cwd = std::env::temp_dir();
    if let Ok(out) = GitExecutor::run_raw_with_timeout(
        &cwd,
        &["config", "--global", "--get", key],
        Duration::from_secs(2),
    )
    .await
    {
        let val = out.stdout.trim();
        if out.exit_code == 0 && !val.is_empty() {
            return val.to_string();
        }
    }
    String::new()
}

async fn count_ahead_behind(repo_path: &Path, base: &str, target: &str) -> (usize, usize) {
    if base.is_empty() || target.is_empty() || base == target {
        return (0, 0);
    }
    let range = format!("{}...{}", base, target);
    if let Ok(out) = GitExecutor::run_raw_with_timeout(
        repo_path,
        &["rev-list", "--left-right", "--count", &range],
        Duration::from_secs(3),
    )
    .await
    {
        if out.exit_code == 0 {
            let parts: Vec<&str> = out.stdout.split_whitespace().collect();
            if parts.len() == 2 {
                let behind = parts[0].parse::<usize>().unwrap_or(0);
                let ahead = parts[1].parse::<usize>().unwrap_or(0);
                return (ahead, behind);
            }
        }
    }
    (0, 0)
}

async fn read_changed_files_between(repo_path: &Path, base: &str, branch: &str) -> Vec<String> {
    if base.is_empty() || branch.is_empty() || base == branch {
        return Vec::new();
    }
    let range = format!("{}...{}", base, branch);
    if let Ok(out) = GitExecutor::run_raw_with_timeout(
        repo_path,
        &["diff", "--name-only", &range],
        Duration::from_secs(4),
    )
    .await
    {
        if out.exit_code == 0 {
            return out
                .stdout
                .lines()
                .map(|l| l.trim().replace('\\', "/"))
                .filter(|l| !l.is_empty())
                .take(MAX_CHANGED_FILES)
                .collect();
        }
    }
    Vec::new()
}

async fn read_branch_issue_keys(repo_path: &Path, base: &str, branch: &str) -> Vec<String> {
    let mut texts: Vec<String> = vec![branch.to_string()];
    if !base.is_empty() && base != branch {
        let range = format!("{}..{}", base, branch);
        if let Ok(out) = GitExecutor::run_raw_with_timeout(
            repo_path,
            &["log", "-n30", "--format=%s", &range],
            Duration::from_secs(3),
        )
        .await
        {
            if out.exit_code == 0 {
                for line in out.stdout.lines() {
                    let s = line.trim();
                    if !s.is_empty() {
                        texts.push(s.to_string());
                    }
                }
            }
        }
    }
    let refs: Vec<&str> = texts.iter().map(|s| s.as_str()).collect();
    extract_issue_keys(&refs)
}

async fn scan_single_repo_release(raw_path: String) -> ReleaseRepoDiscovery {
    let repo_path = Path::new(&raw_path);
    let repo_name = repo_path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| raw_path.clone());

    if !repo_path.exists() || !repo_path.join(".git").exists() {
        return ReleaseRepoDiscovery {
            repo_path: raw_path,
            repo_name,
            current_branch: String::new(),
            base_branch: String::new(),
            integration_branch: None,
            dirty_files: 0,
            active_operation: None,
            branches: Vec::new(),
            error: Some("目录不存在或非 Git 仓库".to_string()),
        };
    }

    let (config, _) = match load_workflow_config(repo_path) {
        Ok(c) => c,
        Err(e) => {
            return ReleaseRepoDiscovery {
                repo_path: raw_path,
                repo_name,
                current_branch: String::new(),
                base_branch: String::new(),
                integration_branch: None,
                dirty_files: 0,
                active_operation: None,
                branches: Vec::new(),
                error: Some(e),
            };
        }
    };

    let (refs_res, status_res, active_op, head_res) = tokio::join!(
        GitExecutor::run_raw_with_timeout(
            repo_path,
            &[
                "for-each-ref",
                "--sort=-committerdate",
                "--format=%(refname:short)%09%(objectname:short)%09%(contents:subject)%09%(authorname)%09%(authoremail)%09%(committerdate:unix)%09%(upstream:short)%09%(upstream:track,nobracket)",
                "refs/heads"
            ],
            Duration::from_secs(6)
        ),
        GitExecutor::run_raw_with_timeout(
            repo_path,
            &["status", "--porcelain"],
            Duration::from_secs(5)
        ),
        detect_active_git_operation(repo_path),
        GitExecutor::run_raw_with_timeout(
            repo_path,
            &["symbolic-ref", "--short", "-q", "HEAD"],
            Duration::from_secs(2)
        )
    );

    let current_branch = head_res
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "HEAD".to_string());

    let dirty_files = status_res
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0);

    let refs_out = match refs_res {
        Ok(out) if out.exit_code == 0 => out.stdout,
        Ok(out) => {
            return ReleaseRepoDiscovery {
                repo_path: raw_path,
                repo_name,
                current_branch,
                base_branch: String::new(),
                integration_branch: None,
                dirty_files,
                active_operation: active_op,
                branches: Vec::new(),
                error: Some(out.stderr.trim().to_string()),
            };
        }
        Err(e) => {
            return ReleaseRepoDiscovery {
                repo_path: raw_path,
                repo_name,
                current_branch,
                base_branch: String::new(),
                integration_branch: None,
                dirty_files,
                active_operation: active_op,
                branches: Vec::new(),
                error: Some(e.to_string()),
            };
        }
    };

    struct RawLocalBranch {
        name: String,
        role: String,
        protected: bool,
        hash: String,
        subject: String,
        author: String,
        email: String,
        ts: i64,
        upstream: Option<String>,
        unpushed: usize,
        unpulled: usize,
    }

    let mut raw_branches = Vec::new();
    for line in refs_out.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 6 {
            continue;
        }
        let name = cols[0].trim().to_string();
        if name.is_empty() {
            continue;
        }
        let (role, protected) = classify_branch(&name, &config);
        let raw_email = cols[4].trim().trim_start_matches('<').trim_end_matches('>');
        let upstream = cols
            .get(6)
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
        let (unpushed, unpulled) = cols
            .get(7)
            .map(|s| parse_track_counts(s))
            .unwrap_or((0, 0));

        raw_branches.push(RawLocalBranch {
            name,
            role,
            protected,
            hash: cols[1].trim().to_string(),
            subject: cols[2].trim().to_string(),
            author: cols[3].trim().to_string(),
            email: raw_email.to_string(),
            ts: cols[5].trim().parse::<i64>().unwrap_or(0),
            upstream,
            unpushed,
            unpulled,
        });
    }

    let base_branch = raw_branches
        .iter()
        .find(|b| b.role == "production")
        .or_else(|| raw_branches.iter().find(|b| b.name == "main"))
        .or_else(|| raw_branches.iter().find(|b| b.name == "master"))
        .or_else(|| raw_branches.first())
        .map(|b| b.name.clone())
        .unwrap_or_default();

    let integration_branch = raw_branches
        .iter()
        .find(|b| b.role == "integration")
        .or_else(|| raw_branches.iter().find(|b| b.name == "test"))
        .map(|b| b.name.clone());

    let merged_base_fut = async {
        if base_branch.is_empty() {
            return HashSet::new();
        }
        GitExecutor::run_raw_with_timeout(
            repo_path,
            &["branch", "--merged", &base_branch, "--format=%(refname:short)"],
            Duration::from_secs(3),
        )
        .await
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| {
            o.stdout
                .lines()
                .map(|l| l.trim().to_string())
                .filter(|l| !l.is_empty())
                .collect::<HashSet<_>>()
        })
        .unwrap_or_default()
    };

    let merged_int_fut = async {
        let Some(ref int_b) = integration_branch else {
            return HashSet::new();
        };
        GitExecutor::run_raw_with_timeout(
            repo_path,
            &["branch", "--merged", int_b, "--format=%(refname:short)"],
            Duration::from_secs(3),
        )
        .await
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| {
            o.stdout
                .lines()
                .map(|l| l.trim().to_string())
                .filter(|l| !l.is_empty())
                .collect::<HashSet<_>>()
        })
        .unwrap_or_default()
    };

    let (merged_base, merged_int) = tokio::join!(merged_base_fut, merged_int_fut);

    let mut branches = Vec::with_capacity(raw_branches.len());
    // 只对前 60 个最近活跃分支做文件/单号深扫，避免超大仓库拖慢面板
    for (idx, rb) in raw_branches.into_iter().enumerate() {
        let is_base = rb.name == base_branch;
        let is_integration = integration_branch.as_deref() == Some(rb.name.as_str());
        let (ahead_of_base, behind_of_base) = if is_base {
            (0, 0)
        } else {
            count_ahead_behind(repo_path, &base_branch, &rb.name).await
        };

        let should_deep_scan = !is_base && !is_integration && ahead_of_base > 0 && idx < 60;
        let (changed_files, issue_keys) = if should_deep_scan {
            tokio::join!(
                read_changed_files_between(repo_path, &base_branch, &rb.name),
                read_branch_issue_keys(repo_path, &base_branch, &rb.name)
            )
        } else {
            (Vec::new(), extract_issue_keys(&[rb.name.as_str(), rb.subject.as_str()]))
        };

        branches.push(ReleaseBranchInfo {
            is_current: rb.name == current_branch,
            merged_into_base: is_base || merged_base.contains(&rb.name),
            merged_into_integration: is_integration || merged_int.contains(&rb.name),
            name: rb.name,
            role: rb.role,
            protected: rb.protected,
            last_commit_hash: rb.hash,
            last_commit_subject: rb.subject,
            last_commit_author: rb.author,
            last_commit_email: rb.email,
            last_commit_ts: rb.ts,
            upstream: rb.upstream,
            unpushed: rb.unpushed,
            unpulled: rb.unpulled,
            ahead_of_base,
            behind_of_base,
            changed_files,
            issue_keys,
        });
    }

    ReleaseRepoDiscovery {
        repo_path: raw_path,
        repo_name,
        current_branch,
        base_branch,
        integration_branch,
        dirty_files,
        active_operation: active_op,
        branches,
        error: None,
    }
}

pub async fn scan_release_branches(
    repo_paths: Vec<String>,
) -> Result<ReleaseDiscoveryReport, String> {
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

    let first_existing = unique_paths
        .iter()
        .map(PathBuf::from)
        .find(|p| p.exists() && p.join(".git").exists());
    let (detected_author, detected_email) = tokio::join!(
        detect_git_key(first_existing.as_deref(), "user.name"),
        detect_git_key(first_existing.as_deref(), "user.email")
    );

    let sem = Arc::new(Semaphore::new(4));
    let mut handles = Vec::with_capacity(unique_paths.len());
    for (idx, path) in unique_paths.into_iter().enumerate() {
        let sem_clone = Arc::clone(&sem);
        handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            (idx, scan_single_repo_release(path).await)
        }));
    }

    let mut indexed = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(pair) = h.await {
            indexed.push(pair);
        }
    }
    indexed.sort_by_key(|(idx, _)| *idx);

    Ok(ReleaseDiscoveryReport {
        detected_author,
        detected_email,
        repos: indexed.into_iter().map(|(_, r)| r).collect(),
    })
}

async fn read_branch_unpushed(repo_path: &Path, branch: &str) -> usize {
    if let Ok(out) = GitExecutor::run_raw_with_timeout(
        repo_path,
        &[
            "for-each-ref",
            "--format=%(upstream:track,nobracket)",
            &format!("refs/heads/{}", branch),
        ],
        Duration::from_secs(2),
    )
    .await
    {
        if out.exit_code == 0 {
            return parse_track_counts(&out.stdout).0;
        }
    }
    0
}

pub async fn preflight_release_plan(
    items: Vec<ReleasePreflightInput>,
) -> Result<ReleasePreflightReport, String> {
    // 预扫每个涉及仓库的 Hotfix 漏合与工作区状态，避免同仓库多分支重复扫
    let mut unique_repos = Vec::new();
    let mut seen_repos = HashSet::new();
    for item in &items {
        let key = item.repo_path.trim().to_string();
        if key.is_empty() || key.starts_with("demo://") {
            continue;
        }
        if seen_repos.insert(key.to_ascii_lowercase()) {
            unique_repos.push(key);
        }
    }

    struct RepoPreflightMeta {
        dirty_files: usize,
        active_operation: Option<String>,
        missing_hotfix_by_target: HashMap<String, Vec<String>>,
    }

    let mut repo_meta_map: HashMap<String, RepoPreflightMeta> = HashMap::new();
    let sem = Arc::new(Semaphore::new(4));
    let mut meta_handles = Vec::with_capacity(unique_repos.len());

    for rp in unique_repos {
        let sem_clone = Arc::clone(&sem);
        meta_handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            let path = Path::new(&rp);
            if !path.exists() || !path.join(".git").exists() {
                return (
                    rp.to_ascii_lowercase(),
                    RepoPreflightMeta {
                        dirty_files: 0,
                        active_operation: None,
                        missing_hotfix_by_target: HashMap::new(),
                    },
                );
            }
            let (status_res, active_op, hotfix_res, _remotes) = tokio::join!(
                GitExecutor::run_raw_with_timeout(
                    path,
                    &["status", "--porcelain"],
                    Duration::from_secs(5)
                ),
                detect_active_git_operation(path),
                scan_hotfix_sync(&rp),
                list_remote_names(path)
            );
            let dirty_files = status_res
                .ok()
                .filter(|o| o.exit_code == 0)
                .map(|o| o.stdout.lines().filter(|l| !l.trim().is_empty()).count())
                .unwrap_or(0);

            let mut missing_map: HashMap<String, Vec<String>> = HashMap::new();
            if let Ok(reports) = hotfix_res {
                for hr in reports {
                    for t in hr.targets {
                        if t.missing_count > 0 {
                            missing_map
                                .entry(t.target_branch)
                                .or_default()
                                .push(hr.hotfix_branch.clone());
                        }
                    }
                }
            }
            (
                rp.to_ascii_lowercase(),
                RepoPreflightMeta {
                    dirty_files,
                    active_operation: active_op,
                    missing_hotfix_by_target: missing_map,
                },
            )
        }));
    }

    for h in meta_handles {
        if let Ok((k, v)) = h.await {
            repo_meta_map.insert(k, v);
        }
    }

    let mut handles = Vec::with_capacity(items.len());
    for (idx, item) in items.into_iter().enumerate() {
        let sem_clone = Arc::clone(&sem);
        let key_lower = item.repo_path.trim().to_ascii_lowercase();
        let dirty_files = repo_meta_map
            .get(&key_lower)
            .map(|m| m.dirty_files)
            .unwrap_or(0);
        let active_operation = repo_meta_map
            .get(&key_lower)
            .and_then(|m| m.active_operation.clone());
        let missing_hotfix_branches = repo_meta_map
            .get(&key_lower)
            .and_then(|m| m.missing_hotfix_by_target.get(&item.target_branch))
            .cloned()
            .unwrap_or_default();

        handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            let repo_path = Path::new(&item.repo_path);
            let repo_name = repo_path
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| item.repo_path.clone());

            if !repo_path.exists() || !repo_path.join(".git").exists() {
                return (
                    idx,
                    ReleasePreflightItemResult {
                        repo_path: item.repo_path,
                        repo_name,
                        source_branch: item.source_branch,
                        target_branch: item.target_branch,
                        label: item.label,
                        status: "blocked".to_string(),
                        rule_allowed: false,
                        rule_reason: Some("目录不存在或非 Git 仓库".to_string()),
                        has_conflicts: false,
                        conflict_files: Vec::new(),
                        commits_to_merge: 0,
                        behind_target: 0,
                        unpushed: 0,
                        dirty_files: 0,
                        active_operation: None,
                        missing_hotfix_count: 0,
                        missing_hotfix_branches: Vec::new(),
                        changed_files: Vec::new(),
                        messages: vec!["仓库路径无效".to_string()],
                        raw_error: Some("目录不存在或非 Git 仓库".to_string()),
                    },
                );
            }

            let (preview_res, counts, unpushed, changed_files) = tokio::join!(
                preview_merge(&item.repo_path, &item.source_branch, &item.target_branch),
                count_ahead_behind(repo_path, &item.target_branch, &item.source_branch),
                read_branch_unpushed(repo_path, &item.source_branch),
                read_changed_files_between(repo_path, &item.target_branch, &item.source_branch)
            );

            let behind_target = counts.1;
            let mut messages = Vec::new();
            let mut blocked = false;
            let mut warn = false;

            if let Some(ref op) = active_operation {
                blocked = true;
                messages.push(format!("仓库存在未完成的 {} 操作，请先处理", op));
            }
            if dirty_files > 0 {
                warn = true;
                messages.push(format!("工作区有 {} 个未提交改动", dirty_files));
            }
            if unpushed > 0 {
                warn = true;
                messages.push(format!("源分支本地领先远端 {} 个提交（未推送）", unpushed));
            }
            if behind_target > 0 {
                warn = true;
                messages.push(format!("源分支落后目标分支 {} 个提交", behind_target));
            }
            let missing_hotfix_count = missing_hotfix_branches.len();
            if missing_hotfix_count > 0 {
                warn = true;
                messages.push(format!(
                    "目标分支缺失 {} 个线上 Hotfix：{}",
                    missing_hotfix_count,
                    missing_hotfix_branches.join("、")
                ));
            }

            match preview_res {
                Ok(p) => {
                    if !p.rule_allowed {
                        blocked = true;
                        messages.push(
                            p.rule_reason
                                .clone()
                                .unwrap_or_else(|| "工作流规则禁止此次合并".to_string()),
                        );
                    }
                    if p.has_conflicts {
                        blocked = true;
                        messages.push(format!(
                            "预检发现 {} 个冲突文件",
                            p.conflict_files.len()
                        ));
                    }
                    if p.commits_to_merge == 0 && !blocked {
                        warn = true;
                        messages.push("无待合入新提交（可能已合并或尚未提交改动）".to_string());
                    }
                    let status = if blocked {
                        "blocked"
                    } else if warn {
                        "warn"
                    } else {
                        "ready"
                    };
                    (
                        idx,
                        ReleasePreflightItemResult {
                            repo_path: item.repo_path,
                            repo_name,
                            source_branch: item.source_branch,
                            target_branch: item.target_branch,
                            label: item.label,
                            status: status.to_string(),
                            rule_allowed: p.rule_allowed,
                            rule_reason: p.rule_reason,
                            has_conflicts: p.has_conflicts,
                            conflict_files: p.conflict_files,
                            commits_to_merge: p.commits_to_merge,
                            behind_target,
                            unpushed,
                            dirty_files,
                            active_operation,
                            missing_hotfix_count,
                            missing_hotfix_branches,
                            changed_files,
                            messages,
                            raw_error: None,
                        },
                    )
                }
                Err(err) => (
                    idx,
                    ReleasePreflightItemResult {
                        repo_path: item.repo_path,
                        repo_name,
                        source_branch: item.source_branch,
                        target_branch: item.target_branch,
                        label: item.label,
                        status: "blocked".to_string(),
                        rule_allowed: false,
                        rule_reason: Some(err.clone()),
                        has_conflicts: false,
                        conflict_files: Vec::new(),
                        commits_to_merge: 0,
                        behind_target,
                        unpushed,
                        dirty_files,
                        active_operation,
                        missing_hotfix_count,
                        missing_hotfix_branches,
                        changed_files,
                        messages: vec![format!("预检失败：{}", err)],
                        raw_error: Some(err),
                    },
                ),
            }
        }));
    }

    let mut indexed = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(pair) = h.await {
            indexed.push(pair);
        }
    }
    indexed.sort_by_key(|(idx, _)| *idx);

    let results: Vec<ReleasePreflightItemResult> = indexed.into_iter().map(|(_, r)| r).collect();
    let ready_count = results.iter().filter(|r| r.status == "ready").count();
    let warn_count = results.iter().filter(|r| r.status == "warn").count();
    let blocked_count = results.iter().filter(|r| r.status == "blocked").count();
    let checked_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);

    Ok(ReleasePreflightReport {
        items: results,
        ready_count,
        warn_count,
        blocked_count,
        checked_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static SEQ: AtomicU64 = AtomicU64::new(1);

    struct TempRepo {
        root: PathBuf,
        repo: PathBuf,
    }

    impl TempRepo {
        fn new(name: &str) -> Self {
            let seq = SEQ.fetch_add(1, Ordering::Relaxed);
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let root = std::env::temp_dir().join(format!(
                "gbs-release-test-{}-{}-{}",
                std::process::id(),
                nanos,
                seq
            ));
            let repo = root.join(name);
            std::fs::create_dir_all(&repo).unwrap();
            Self::git(&repo, &["init", "-b", "main"]);
            Self::git(&repo, &["config", "user.name", "Release Tester"]);
            Self::git(&repo, &["config", "user.email", "tester@example.com"]);
            std::fs::write(repo.join("shared.txt"), "base line\n").unwrap();
            Self::git(&repo, &["add", "-A"]);
            Self::git(&repo, &["commit", "-m", "chore: init"]);
            Self { root, repo }
        }

        fn git(repo: &Path, args: &[&str]) {
            let out = Command::new("git")
                .current_dir(repo)
                .args(args)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
        }

        fn path_str(&self) -> String {
            self.repo.to_string_lossy().into_owned()
        }
    }

    impl Drop for TempRepo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    #[tokio::test]
    async fn test_scan_release_branches_and_preflight() {
        let web = TempRepo::new("3.0-web");
        let app = TempRepo::new("3.0-app");

        // 同名迭代分支
        TempRepo::git(&web.repo, &["checkout", "-b", "feat/3.0-dec", "main"]);
        std::fs::write(web.repo.join("overdraft.ts"), "export const v = 1;\n").unwrap();
        TempRepo::git(&web.repo, &["add", "-A"]);
        TempRepo::git(&web.repo, &["commit", "-m", "feat(ERP-204): add overdraft ui"]);

        // 异名但同单号分支
        TempRepo::git(&app.repo, &["checkout", "-b", "feat/app-dec-linkage", "main"]);
        std::fs::write(app.repo.join("shared.txt"), "app branch edit\n").unwrap();
        TempRepo::git(&app.repo, &["add", "-A"]);
        TempRepo::git(&app.repo, &["commit", "-m", "feat(ERP-204): link app api"]);

        // 在 app main 上制造冲突改动
        TempRepo::git(&app.repo, &["checkout", "main"]);
        std::fs::write(app.repo.join("shared.txt"), "main conflicting edit\n").unwrap();
        TempRepo::git(&app.repo, &["add", "-A"]);
        TempRepo::git(&app.repo, &["commit", "-m", "fix: hotfix main shared"]);

        let discovery = scan_release_branches(vec![web.path_str(), app.path_str()])
            .await
            .unwrap();
        assert_eq!(discovery.repos.len(), 2);
        assert!(
            discovery.repos[0].error.is_none(),
            "web repo scan error: {:?}",
            discovery.repos[0].error
        );
        let web_feat = discovery.repos[0]
            .branches
            .iter()
            .find(|b| b.name == "feat/3.0-dec")
            .unwrap();
        assert_eq!(web_feat.ahead_of_base, 1);
        assert!(web_feat.issue_keys.contains(&"ERP-204".to_string()));
        assert!(web_feat.changed_files.contains(&"overdraft.ts".to_string()));

        let app_feat = discovery.repos[1]
            .branches
            .iter()
            .find(|b| b.name == "feat/app-dec-linkage")
            .unwrap();
        assert!(app_feat.issue_keys.contains(&"ERP-204".to_string()));

        let preflight = preflight_release_plan(vec![
            ReleasePreflightInput {
                repo_path: web.path_str(),
                source_branch: "feat/3.0-dec".to_string(),
                target_branch: "main".to_string(),
                label: Some("3.0 12月迭代".to_string()),
            },
            ReleasePreflightInput {
                repo_path: app.path_str(),
                source_branch: "feat/app-dec-linkage".to_string(),
                target_branch: "main".to_string(),
                label: Some("3.0 12月迭代".to_string()),
            },
        ])
        .await
        .unwrap();

        assert_eq!(preflight.items.len(), 2);
        assert_eq!(preflight.items[0].status, "ready");
        assert_eq!(preflight.items[1].status, "blocked");
        assert!(preflight.items[1].has_conflicts);
        assert!(preflight.items[1]
            .conflict_files
            .contains(&"shared.txt".to_string()));
    }
}
