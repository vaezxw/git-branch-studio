use crate::git::analyzer::list_remote_names;
use crate::git::executor::{GitExecutor, GitOpResult};
use crate::git::workbench::{
    extract_new_path_from_numstat, resolve_safe_repo_child, sanitize_preview_text, ChangedFile,
    CommitDetail, FileDiffView,
};
use crate::git::worktree::{create_backup_ref, RepoLockRegistry};
use crate::workflow::config::load_workflow_config;
use crate::workflow::rules::classify_branch;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/* ================= .gitignore / 本地排除 ================= */

pub async fn add_to_gitignore(
    locks: &RepoLockRegistry,
    raw_path: &str,
    patterns: &[String],
    use_local_exclude: bool,
) -> Result<String, String> {
    let mut cleaned: Vec<String> = Vec::new();
    for raw in patterns {
        let p = raw.trim().replace('\\', "/");
        if p.is_empty() {
            continue;
        }
        if p.contains('\n') || p.contains('\r') {
            return Err("忽略规则不能包含换行符".to_string());
        }
        if !cleaned.contains(&p) {
            cleaned.push(p);
        }
    }
    if cleaned.is_empty() {
        return Err("请至少提供一条有效的忽略规则".to_string());
    }

    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    let target_file = if use_local_exclude {
        let info_dir = repo_path.join(".git").join("info");
        if !info_dir.exists() {
            std::fs::create_dir_all(&info_dir)
                .map_err(|e| format!("创建 .git/info 目录失败: {}", e))?;
        }
        info_dir.join("exclude")
    } else {
        repo_path.join(".gitignore")
    };

    let existing_raw = if target_file.exists() {
        std::fs::read_to_string(&target_file)
            .map_err(|e| format!("读取忽略文件失败: {}", e))?
    } else {
        String::new()
    };

    let existing_lines: HashSet<String> = existing_raw
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .collect();

    let to_add: Vec<String> = cleaned
        .into_iter()
        .filter(|p| !existing_lines.contains(p))
        .collect();

    let label = if use_local_exclude {
        ".git/info/exclude"
    } else {
        ".gitignore"
    };

    if to_add.is_empty() {
        return Ok(format!("所选规则已存在于 {}", label));
    }

    let mut next_content = existing_raw;
    if !next_content.is_empty() && !next_content.ends_with('\n') {
        next_content.push('\n');
    }
    for rule in &to_add {
        next_content.push_str(rule);
        next_content.push('\n');
    }

    std::fs::write(&target_file, next_content)
        .map_err(|e| format!("写入 {} 失败: {}", label, e))?;

    Ok(format!("已将 {} 条规则写入 {}", to_add.len(), label))
}

/* ================= 外部工具直达（资源管理器 / 终端 / 编辑器） ================= */

fn resolve_target_path(raw_path: &str, relative_path: Option<&str>) -> Result<PathBuf, String> {
    let repo_path = Path::new(raw_path);
    if !repo_path.exists() {
        return Err(format!("仓库路径不存在: {}", raw_path));
    }
    match relative_path.map(str::trim).filter(|s| !s.is_empty()) {
        Some(rel) => resolve_safe_repo_child(repo_path, rel),
        None => Ok(repo_path.to_path_buf()),
    }
}

pub async fn open_in_file_manager(
    raw_path: &str,
    relative_path: Option<&str>,
) -> Result<(), String> {
    let target = resolve_target_path(raw_path, relative_path)?;
    let existing = if target.exists() {
        target.clone()
    } else if let Some(parent) = target.parent().filter(|p| p.exists()) {
        parent.to_path_buf()
    } else {
        PathBuf::from(raw_path)
    };

    #[cfg(target_os = "windows")]
    {
        let win_path = existing.to_string_lossy().replace('/', "\\");
        let mut cmd = std::process::Command::new("explorer");
        if existing.is_file() {
            cmd.arg(format!("/select,{}", win_path));
        } else {
            cmd.arg(win_path);
        }
        cmd.spawn()
            .map_err(|e| format!("打开系统资源管理器失败: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if existing.is_file() {
            cmd.arg("-R").arg(&existing);
        } else {
            cmd.arg(&existing);
        }
        cmd.spawn()
            .map_err(|e| format!("打开 Finder 失败: {}", e))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if existing.is_file() {
            existing.parent().unwrap_or(Path::new(raw_path))
        } else {
            existing.as_path()
        };
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("打开文件管理器失败: {}", e))?;
    }

    Ok(())
}

pub async fn open_in_terminal(raw_path: &str) -> Result<(), String> {
    let repo_path = Path::new(raw_path);
    if !repo_path.exists() {
        return Err(format!("仓库路径不存在: {}", raw_path));
    }

    #[cfg(target_os = "windows")]
    {
        let win_path = repo_path.to_string_lossy().replace('/', "\\");
        let wt_res = std::process::Command::new("wt.exe")
            .args(["-d", &win_path])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();

        if wt_res.is_err() {
            let escaped = win_path.replace('\'', "''");
            let ps_cmd = format!("Set-Location -LiteralPath '{}'", escaped);
            std::process::Command::new("cmd")
                .args([
                    "/C",
                    "start",
                    "",
                    "powershell.exe",
                    "-NoExit",
                    "-Command",
                    &ps_cmd,
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("打开系统终端失败: {}", e))?;
        }
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-a", "Terminal"])
            .arg(repo_path)
            .spawn()
            .map_err(|e| format!("打开 Terminal 失败: {}", e))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let mut launched = false;
        for term in ["x-terminal-emulator", "gnome-terminal", "konsole"] {
            if std::process::Command::new(term)
                .current_dir(repo_path)
                .spawn()
                .is_ok()
            {
                launched = true;
                break;
            }
        }
        if !launched {
            return Err("未找到可用的系统终端程序".to_string());
        }
    }

    Ok(())
}

pub async fn open_in_editor(
    raw_path: &str,
    relative_path: Option<&str>,
    editor: &str,
) -> Result<(), String> {
    let bin = match editor.trim().to_lowercase().as_str() {
        "cursor" => "cursor",
        "code" => "code",
        other => return Err(format!("不支持的编辑器类型: {}", other)),
    };

    let target = resolve_target_path(raw_path, relative_path)?;
    let existing = if target.exists() {
        target
    } else {
        PathBuf::from(raw_path)
    };

    #[cfg(target_os = "windows")]
    {
        let win_path = existing.to_string_lossy().replace('/', "\\");
        std::process::Command::new("cmd")
            .args(["/C", bin, &win_path])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("唤起 {} 失败（请确认已将其加入系统 PATH）: {}", bin, e))?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new(bin)
            .arg(&existing)
            .spawn()
            .map_err(|e| format!("唤起 {} 失败（请确认 CLI 命令已安装）: {}", bin, e))?;
    }

    Ok(())
}

/* ================= 陈旧分支扫描与批量清理 ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaleBranchItem {
    pub name: String,
    pub short_name: String,
    /// "gone"（远端已删除） | "merged"（已合入主干）
    pub category: String,
    pub role: String,
    pub upstream_name: Option<String>,
    pub commit_hash: String,
    pub commit_time: i64,
    pub author: String,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchBranchCleanError {
    pub branch_name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchBranchCleanResult {
    pub deleted: Vec<String>,
    pub failed: Vec<BatchBranchCleanError>,
    pub backup_refs: Vec<String>,
}

pub async fn scan_stale_branches(
    raw_path: &str,
    base_branch_override: Option<&str>,
) -> Result<Vec<StaleBranchItem>, String> {
    let repo_path = Path::new(raw_path);
    let (config, _) = load_workflow_config(repo_path)?;

    let current_branch = GitExecutor::run_raw(repo_path, &["symbolic-ref", "--short", "-q", "HEAD"])
        .await
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.trim().to_string())
        .unwrap_or_default();

    let ref_out = GitExecutor::run_raw(
        repo_path,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)%09%(upstream:short)%09%(upstream:track)%09%(objectname:short)%09%(committerdate:unix)%09%(authorname)%09%(subject)",
            "refs/heads",
        ],
    )
    .await
    .map_err(|e| format!("读取本地分支失败: {}", e))?;

    if ref_out.exit_code != 0 {
        return Ok(Vec::new());
    }

    struct LocalRow {
        name: String,
        role: String,
        is_protected: bool,
        upstream_name: Option<String>,
        track: String,
        commit_hash: String,
        commit_time: i64,
        author: String,
        subject: String,
    }

    let mut rows: Vec<LocalRow> = Vec::new();
    for line in ref_out.stdout.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 7 {
            continue;
        }
        let name = cols[0].trim().to_string();
        if name.is_empty() {
            continue;
        }
        let (role, is_protected) = classify_branch(&name, &config);
        rows.push(LocalRow {
            name,
            role,
            is_protected,
            upstream_name: Some(cols[1].trim().to_string()).filter(|s| !s.is_empty()),
            track: cols[2].trim().to_string(),
            commit_hash: cols[3].trim().to_string(),
            commit_time: cols[4].trim().parse::<i64>().unwrap_or(0),
            author: cols[5].trim().to_string(),
            subject: cols[6].trim().to_string(),
        });
    }

    let base_branch = base_branch_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| {
            rows.iter()
                .find(|r| r.role == "production" && r.name == "main")
                .or_else(|| rows.iter().find(|r| r.role == "production"))
                .map(|r| r.name.clone())
        });

    let mut merged_set: HashSet<String> = HashSet::new();
    if let Some(ref base) = base_branch {
        if let Ok(merged_out) = GitExecutor::run_raw(
            repo_path,
            &["branch", "--merged", base, "--format=%(refname:short)"],
        )
        .await
        {
            if merged_out.exit_code == 0 {
                for line in merged_out.stdout.lines() {
                    let b = line.trim();
                    if !b.is_empty() {
                        merged_set.insert(b.to_string());
                    }
                }
            }
        }
    }

    let mut items: Vec<StaleBranchItem> = Vec::new();
    for r in rows {
        if r.name == current_branch {
            continue;
        }
        if base_branch.as_deref() == Some(r.name.as_str()) {
            continue;
        }
        if r.is_protected || r.role == "production" || r.role == "integration" {
            continue;
        }

        let is_gone = r.track.contains("[gone]");
        let is_merged = merged_set.contains(&r.name);
        if !is_gone && !is_merged {
            continue;
        }

        items.push(StaleBranchItem {
            short_name: r.name.clone(),
            name: r.name,
            category: if is_gone {
                "gone".to_string()
            } else {
                "merged".to_string()
            },
            role: r.role,
            upstream_name: r.upstream_name,
            commit_hash: r.commit_hash,
            commit_time: r.commit_time,
            author: r.author,
            subject: r.subject,
        });
    }

    items.sort_by(|a, b| {
        let tier_a = if a.category == "gone" { 0 } else { 1 };
        let tier_b = if b.category == "gone" { 0 } else { 1 };
        tier_a
            .cmp(&tier_b)
            .then_with(|| a.commit_time.cmp(&b.commit_time))
    });

    Ok(items)
}

pub async fn delete_branches_batch(
    locks: &RepoLockRegistry,
    raw_path: &str,
    branch_names: &[String],
    force: bool,
) -> Result<BatchBranchCleanResult, String> {
    if branch_names.is_empty() {
        return Err("请至少选择一个要清理的分支".to_string());
    }

    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    let (config, _) = load_workflow_config(repo_path)?;

    let current = GitExecutor::run_raw(repo_path, &["symbolic-ref", "--short", "-q", "HEAD"])
        .await
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.trim().to_string())
        .unwrap_or_default();

    let flag = if force { "-D" } else { "-d" };
    let mut deleted = Vec::new();
    let mut failed = Vec::new();
    let mut backup_refs = Vec::new();

    for raw_name in branch_names {
        let name = raw_name.trim();
        if name.is_empty() || name.starts_with('-') {
            continue;
        }
        if name == current {
            failed.push(BatchBranchCleanError {
                branch_name: name.to_string(),
                reason: "当前正检出在此分支，已跳过".to_string(),
            });
            continue;
        }
        let (role, is_protected) = classify_branch(name, &config);
        if is_protected || role == "production" || role == "integration" {
            failed.push(BatchBranchCleanError {
                branch_name: name.to_string(),
                reason: format!("受保护或核心治理分支 ({})，禁止批量清理", role),
            });
            continue;
        }

        if let Ok(Some(bref)) = create_backup_ref(repo_path, name).await {
            backup_refs.push(bref);
        }

        match GitExecutor::run_raw(repo_path, &["branch", flag, name]).await {
            Ok(out) if out.exit_code == 0 => deleted.push(name.to_string()),
            Ok(out) => {
                let reason = if !out.stderr.trim().is_empty() {
                    out.stderr.trim().to_string()
                } else {
                    out.stdout.trim().to_string()
                };
                failed.push(BatchBranchCleanError {
                    branch_name: name.to_string(),
                    reason,
                });
            }
            Err(e) => {
                failed.push(BatchBranchCleanError {
                    branch_name: name.to_string(),
                    reason: e.to_string(),
                });
            }
        }
    }

    Ok(BatchBranchCleanResult {
        deleted,
        failed,
        backup_refs,
    })
}

/* ================= Stash（贮藏区）管理 ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashItem {
    pub index: usize,
    pub ref_name: String,
    pub branch: String,
    pub message: String,
    pub hash: String,
    pub short_hash: String,
    pub timestamp: i64,
}

fn validate_stash_ref(stash_ref: &str) -> Result<String, String> {
    let trimmed = stash_ref.trim();
    let Some(rest) = trimmed.strip_prefix("stash@{") else {
        return Err(format!("无效的 Stash 引用: {}", stash_ref));
    };
    let Some(idx_str) = rest.strip_suffix('}') else {
        return Err(format!("无效的 Stash 引用: {}", stash_ref));
    };
    if idx_str.is_empty() || !idx_str.chars().all(|c| c.is_ascii_digit()) {
        return Err(format!("无效的 Stash 索引: {}", stash_ref));
    }
    Ok(trimmed.to_string())
}

fn parse_stash_subject(raw: &str) -> (String, String) {
    if let Some(rest) = raw.strip_prefix("WIP on ") {
        if let Some((branch, tail)) = rest.split_once(": ") {
            let msg = tail
                .split_once(' ')
                .map(|(_, m)| m.trim())
                .filter(|m| !m.is_empty())
                .unwrap_or(tail.trim());
            return (branch.trim().to_string(), format!("WIP: {}", msg));
        }
    }
    if let Some(rest) = raw.strip_prefix("On ") {
        if let Some((branch, msg)) = rest.split_once(": ") {
            return (branch.trim().to_string(), msg.trim().to_string());
        }
    }
    ("HEAD".to_string(), raw.trim().to_string())
}

pub async fn list_stashes(raw_path: &str) -> Result<Vec<StashItem>, String> {
    let repo_path = Path::new(raw_path);
    let out = GitExecutor::run_raw(
        repo_path,
        &["stash", "list", "--format=%gd%x09%H%x09%h%x09%ct%x09%gs"],
    )
    .await
    .map_err(|e| format!("读取 Stash 列表失败: {}", e))?;

    if out.exit_code != 0 {
        return Ok(Vec::new());
    }

    let mut list = Vec::new();
    for line in out.stdout.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 5 {
            continue;
        }
        let ref_name = cols[0].trim().to_string();
        let index = ref_name
            .strip_prefix("stash@{")
            .and_then(|s| s.strip_suffix('}'))
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(list.len());
        let (branch, message) = parse_stash_subject(cols[4].trim());
        list.push(StashItem {
            index,
            ref_name,
            branch,
            message,
            hash: cols[1].trim().to_string(),
            short_hash: cols[2].trim().to_string(),
            timestamp: cols[3].trim().parse::<i64>().unwrap_or(0),
        });
    }

    Ok(list)
}

pub async fn get_stash_detail(raw_path: &str, stash_ref: &str) -> Result<CommitDetail, String> {
    let safe_ref = validate_stash_ref(stash_ref)?;
    let repo_path = Path::new(raw_path);

    let meta_out = GitExecutor::run(
        repo_path,
        &[
            "log",
            "-1",
            "--format=%H%x1f%h%x1f%s%x1f%b%x1f%an%x1f%ae%x1f%at%x1f%P",
            &safe_ref,
        ],
    )
    .await
    .map_err(|e| format!("读取 Stash 元信息失败: {}", e))?;

    let cols: Vec<&str> = meta_out.trim_end().split('\x1f').collect();
    if cols.len() < 8 {
        return Err(format!("无法解析 Stash {} 的元信息", safe_ref));
    }

    let mut status_out = GitExecutor::run_raw(
        repo_path,
        &["stash", "show", "--include-untracked", "--name-status", &safe_ref],
    )
    .await
    .map_err(|e| e.to_string())?;
    if status_out.exit_code != 0 {
        status_out = GitExecutor::run_raw(
            repo_path,
            &["stash", "show", "--name-status", &safe_ref],
        )
        .await
        .map_err(|e| e.to_string())?;
    }

    let mut numstat_out = GitExecutor::run_raw(
        repo_path,
        &["stash", "show", "--include-untracked", "--numstat", &safe_ref],
    )
    .await
    .map_err(|e| e.to_string())?;
    if numstat_out.exit_code != 0 {
        numstat_out = GitExecutor::run_raw(
            repo_path,
            &["stash", "show", "--numstat", &safe_ref],
        )
        .await
        .map_err(|e| e.to_string())?;
    }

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
        hash: cols[0].trim().to_string(),
        short_hash: cols[1].trim().to_string(),
        subject: cols[2].trim().to_string(),
        body: cols[3].trim().to_string(),
        author: cols[4].trim().to_string(),
        email: cols[5].trim().to_string(),
        timestamp: cols[6].trim().parse::<i64>().unwrap_or(0),
        parents: cols[7].split_whitespace().map(|s| s.to_string()).collect(),
        files,
    })
}

pub async fn get_stash_file_diff(
    raw_path: &str,
    stash_ref: &str,
    file_path: &str,
) -> Result<FileDiffView, String> {
    let safe_ref = validate_stash_ref(stash_ref)?;
    let repo_path = Path::new(raw_path);
    let _ = resolve_safe_repo_child(repo_path, file_path)?;

    let parent_ref = format!("{}^1", safe_ref);
    let diff_out = GitExecutor::run_raw(
        repo_path,
        &["diff", &parent_ref, &safe_ref, "--", file_path],
    )
    .await
    .map_err(|e| e.to_string())?;

    let spec = format!("{}:{}", safe_ref, file_path);
    let content_out = GitExecutor::run_raw(repo_path, &["show", &spec]).await;

    // 若跟踪区 diff 与 show 都为空，检查 stash 的第 3 父提交（-u 贮藏的未追踪文件）
    if diff_out.stdout.trim().is_empty()
        && !content_out.as_ref().map(|o| o.exit_code == 0).unwrap_or(false)
    {
        let untracked_spec = format!("{}^3:{}", safe_ref, file_path);
        if let Ok(u_out) = GitExecutor::run_raw(repo_path, &["show", &untracked_spec]).await {
            if u_out.exit_code == 0 {
                let (txt, bin, trunc) = sanitize_preview_text(u_out.stdout.as_bytes());
                let diff_text = if bin {
                    String::new()
                } else {
                    let mut buf = format!(
                        "diff --git a/{0} b/{0}\nnew file mode 100644\n--- /dev/null\n+++ b/{0}\n",
                        file_path
                    );
                    let line_count = txt.lines().count();
                    buf.push_str(&format!("@@ -0,0 +1,{} @@\n", line_count.max(1)));
                    for line in txt.lines() {
                        buf.push('+');
                        buf.push_str(line);
                        buf.push('\n');
                    }
                    buf
                };
                return Ok(FileDiffView {
                    file_path: file_path.to_string(),
                    diff_text,
                    file_content: if bin { None } else { Some(txt) },
                    is_binary: bin,
                    truncated: trunc,
                });
            }
        }
    }

    let (diff_text, diff_binary, diff_truncated) =
        sanitize_preview_text(diff_out.stdout.as_bytes());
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

pub async fn create_stash(
    locks: &RepoLockRegistry,
    raw_path: &str,
    message: Option<&str>,
    include_untracked: bool,
) -> Result<GitOpResult, String> {
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let mut args: Vec<&str> = vec!["stash", "push"];
    if include_untracked {
        args.push("--include-untracked");
    }
    let clean_msg = message.map(str::trim).filter(|s| !s.is_empty());
    if let Some(m) = clean_msg {
        args.push("-m");
        args.push(m);
    }

    let out = GitExecutor::run_raw(repo_path, &args)
        .await
        .map_err(|e| format!("创建 Stash 失败: {}", e))?;

    let combined = format!("{}\n{}", out.stdout.trim(), out.stderr.trim())
        .trim()
        .to_string();
    if out.exit_code != 0 {
        return Ok(GitOpResult {
            ok: false,
            message: format!("创建 Stash 失败: {}", combined),
            logs: vec![combined],
        });
    }

    if out.stdout.contains("No local changes to save") {
        return Ok(GitOpResult {
            ok: false,
            message: "工作区没有可贮藏的本地改动（若有未追踪新文件请勾选「包含未追踪文件」）".to_string(),
            logs: vec![combined],
        });
    }

    Ok(GitOpResult {
        ok: true,
        message: "已将当前工作区改动存入贮藏区 (Stash)".to_string(),
        logs: vec![combined],
    })
}

pub async fn apply_stash(
    locks: &RepoLockRegistry,
    raw_path: &str,
    stash_ref: &str,
    pop: bool,
) -> Result<GitOpResult, String> {
    let safe_ref = validate_stash_ref(stash_ref)?;
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let sub = if pop { "pop" } else { "apply" };
    let out = GitExecutor::run_raw(repo_path, &["stash", sub, &safe_ref])
        .await
        .map_err(|e| format!("恢复 Stash 失败: {}", e))?;

    let combined = format!("{}\n{}", out.stdout.trim(), out.stderr.trim())
        .trim()
        .to_string();

    if out.exit_code != 0 {
        return Ok(GitOpResult {
            ok: false,
            message: format!(
                "{} {} 时发生冲突或失败（贮藏记录已保留）：{}",
                sub, safe_ref, combined
            ),
            logs: vec![combined],
        });
    }

    Ok(GitOpResult {
        ok: true,
        message: if pop {
            format!("已弹出并应用 {} 到当前工作区", safe_ref)
        } else {
            format!("已应用 {} 到当前工作区（贮藏记录已保留）", safe_ref)
        },
        logs: vec![combined],
    })
}

pub async fn drop_stash(
    locks: &RepoLockRegistry,
    raw_path: &str,
    stash_ref: &str,
) -> Result<String, String> {
    let safe_ref = validate_stash_ref(stash_ref)?;
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    GitExecutor::run(repo_path, &["stash", "drop", &safe_ref])
        .await
        .map_err(|e| format!("删除 {} 失败: {}", safe_ref, e))?;

    Ok(format!("已删除贮藏记录 {}", safe_ref))
}

/* ================= Tag（标签）管理 ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagItem {
    pub name: String,
    pub target_hash: String,
    pub short_hash: String,
    pub is_annotated: bool,
    pub tagger: String,
    pub message: String,
    pub timestamp: i64,
}

fn validate_tag_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() || name.starts_with('-') || name.chars().any(|c| c.is_whitespace()) {
        return Err("标签名称不合法（不能为空、含空格或以 - 开头）".to_string());
    }
    Ok(name.to_string())
}

async fn pick_default_remote(repo_path: &Path, remote_override: Option<&str>) -> Result<String, String> {
    if let Some(r) = remote_override.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(r.to_string());
    }
    let remotes = list_remote_names(repo_path).await;
    if remotes.is_empty() {
        return Err("当前仓库尚未配置远程仓库".to_string());
    }
    if remotes.iter().any(|r| r == "origin") {
        Ok("origin".to_string())
    } else {
        Ok(remotes[0].clone())
    }
}

pub async fn list_tags(raw_path: &str) -> Result<Vec<TagItem>, String> {
    let repo_path = Path::new(raw_path);
    let out = GitExecutor::run_raw(
        repo_path,
        &[
            "for-each-ref",
            "--sort=-creatordate",
            "--format=%(refname:short)%09%(objecttype)%09%(objectname)%09%(*objectname)%09%(taggername)%09%(creatordate:unix)%09%(contents:subject)%09%(authorname)",
            "refs/tags",
        ],
    )
    .await
    .map_err(|e| format!("读取标签列表失败: {}", e))?;

    if out.exit_code != 0 {
        return Ok(Vec::new());
    }

    let mut tags = Vec::new();
    for line in out.stdout.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 7 {
            continue;
        }
        let name = cols[0].trim().to_string();
        if name.is_empty() {
            continue;
        }
        let is_annotated = cols[1].trim() == "tag";
        let obj_hash = cols[2].trim();
        let deref_hash = cols[3].trim();
        let target_hash = if !deref_hash.is_empty() {
            deref_hash.to_string()
        } else {
            obj_hash.to_string()
        };
        let short_hash = target_hash.chars().take(7).collect();
        let tagger_raw = cols[4].trim();
        let author_fallback = cols.get(7).map(|s| s.trim()).unwrap_or("");
        let tagger = if !tagger_raw.is_empty() {
            tagger_raw.to_string()
        } else {
            author_fallback.to_string()
        };

        tags.push(TagItem {
            name,
            target_hash,
            short_hash,
            is_annotated,
            tagger,
            message: cols[6].trim().to_string(),
            timestamp: cols[5].trim().parse::<i64>().unwrap_or(0),
        });
    }

    Ok(tags)
}

pub async fn create_tag(
    locks: &RepoLockRegistry,
    raw_path: &str,
    tag_name: &str,
    target_ref: &str,
    annotated: bool,
    message: Option<&str>,
    push_after: bool,
) -> Result<GitOpResult, String> {
    let safe_tag = validate_tag_name(tag_name)?;
    let safe_target = target_ref.trim();
    if safe_target.is_empty() || safe_target.starts_with('-') {
        return Err("无效的目标提交或分支引用".to_string());
    }

    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    let msg_text = message
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&safe_tag);

    let tag_out = if annotated {
        GitExecutor::run_raw(
            repo_path,
            &["tag", "-a", &safe_tag, "-m", msg_text, safe_target],
        )
        .await
    } else {
        GitExecutor::run_raw(repo_path, &["tag", &safe_tag, safe_target]).await
    }
    .map_err(|e| format!("创建标签失败: {}", e))?;

    if tag_out.exit_code != 0 {
        let detail = if !tag_out.stderr.trim().is_empty() {
            tag_out.stderr.trim().to_string()
        } else {
            tag_out.stdout.trim().to_string()
        };
        return Ok(GitOpResult {
            ok: false,
            message: format!("创建标签 {} 失败: {}", safe_tag, detail),
            logs: vec![detail],
        });
    }

    let mut logs = vec![format!("已创建标签 {} -> {}", safe_tag, safe_target)];
    if push_after {
        let remote = pick_default_remote(repo_path, None).await?;
        let tag_ref = format!("refs/tags/{}", safe_tag);
        let push_out = GitExecutor::run_raw(repo_path, &["push", &remote, &tag_ref])
            .await
            .map_err(|e| format!("标签已本地创建，但推送至 {} 失败: {}", remote, e))?;
        let push_log = format!("{}\n{}", push_out.stdout.trim(), push_out.stderr.trim())
            .trim()
            .to_string();
        if !push_log.is_empty() {
            logs.push(push_log.clone());
        }
        if push_out.exit_code != 0 {
            return Ok(GitOpResult {
                ok: false,
                message: format!("标签 {} 已创建，但推送至 {} 失败: {}", safe_tag, remote, push_log),
                logs,
            });
        }
        return Ok(GitOpResult {
            ok: true,
            message: format!("已创建标签 {} 并推送至 {}", safe_tag, remote),
            logs,
        });
    }

    Ok(GitOpResult {
        ok: true,
        message: format!("已创建本地标签 {}", safe_tag),
        logs,
    })
}

pub async fn push_tag(
    locks: &RepoLockRegistry,
    raw_path: &str,
    tag_name: &str,
    remote_name: Option<&str>,
) -> Result<GitOpResult, String> {
    let safe_tag = validate_tag_name(tag_name)?;
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);
    let remote = pick_default_remote(repo_path, remote_name).await?;

    let tag_ref = format!("refs/tags/{}", safe_tag);
    let out = GitExecutor::run_raw(repo_path, &["push", &remote, &tag_ref])
        .await
        .map_err(|e| format!("推送标签 {} 失败: {}", safe_tag, e))?;

    let combined = format!("{}\n{}", out.stdout.trim(), out.stderr.trim())
        .trim()
        .to_string();
    if out.exit_code != 0 {
        return Ok(GitOpResult {
            ok: false,
            message: format!("推送标签 {} 至 {} 失败: {}", safe_tag, remote, combined),
            logs: vec![combined],
        });
    }

    Ok(GitOpResult {
        ok: true,
        message: format!("已推送标签 {} 至 {}", safe_tag, remote),
        logs: vec![combined],
    })
}

pub async fn delete_tag(
    locks: &RepoLockRegistry,
    raw_path: &str,
    tag_name: &str,
    delete_remote: bool,
) -> Result<String, String> {
    let safe_tag = validate_tag_name(tag_name)?;
    let _guard = locks.acquire_write_lock(raw_path).await?;
    let repo_path = Path::new(raw_path);

    GitExecutor::run(repo_path, &["tag", "-d", &safe_tag])
        .await
        .map_err(|e| format!("删除本地标签 {} 失败: {}", safe_tag, e))?;

    if delete_remote {
        let remote = pick_default_remote(repo_path, None).await?;
        let tag_ref = format!("refs/tags/{}", safe_tag);
        GitExecutor::run(repo_path, &["push", &remote, "--delete", &tag_ref])
            .await
            .map_err(|e| format!("本地标签已删除，但删除远端 {}/{} 失败: {}", remote, safe_tag, e))?;
        return Ok(format!("已同步删除本地与远端 ({}) 标签 {}", remote, safe_tag));
    }

    Ok(format!("已删除本地标签 {}", safe_tag))
}

/* ================= 跨仓提交汇总（工作日报 / 周报生成器） ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiRepoCommitEntry {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    pub email: String,
    pub timestamp: i64,
    pub refs: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiRepoCommitGroup {
    pub repo_path: String,
    pub repo_name: String,
    pub current_branch: String,
    pub commits: Vec<MultiRepoCommitEntry>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiRepoCommitReport {
    pub detected_author: String,
    pub groups: Vec<MultiRepoCommitGroup>,
    pub total_commits: usize,
}

async fn detect_git_user_name(sample_repo: Option<&Path>) -> String {
    if let Some(repo) = sample_repo {
        if let Ok(out) = GitExecutor::run_raw_with_timeout(
            repo,
            &["config", "--get", "user.name"],
            Duration::from_secs(2),
        )
        .await
        {
            let name = out.stdout.trim();
            if out.exit_code == 0 && !name.is_empty() {
                return name.to_string();
            }
        }
    }
    let cwd = std::env::temp_dir();
    if let Ok(out) = GitExecutor::run_raw_with_timeout(
        &cwd,
        &["config", "--global", "--get", "user.name"],
        Duration::from_secs(2),
    )
    .await
    {
        let name = out.stdout.trim();
        if out.exit_code == 0 && !name.is_empty() {
            return name.to_string();
        }
    }
    String::new()
}

async fn collect_single_repo_commits(
    raw_path: String,
    author_filter: Option<String>,
    since_ts: i64,
    until_ts: i64,
    exclude_merges: bool,
    all_branches: bool,
) -> MultiRepoCommitGroup {
    let repo_path = Path::new(&raw_path);
    let repo_name = repo_path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| raw_path.clone());

    if !repo_path.exists() || !repo_path.join(".git").exists() {
        return MultiRepoCommitGroup {
            repo_path: raw_path,
            repo_name,
            current_branch: String::new(),
            commits: Vec::new(),
            error: Some("目录不存在或非 Git 仓库".to_string()),
        };
    }

    let branch_fut = GitExecutor::run_raw_with_timeout(
        repo_path,
        &["symbolic-ref", "--short", "-q", "HEAD"],
        Duration::from_secs(2),
    );

    let since_arg = format!("--since=@{}", since_ts.max(0));
    let until_arg = format!("--until=@{}", until_ts.max(0));
    let mut args: Vec<String> = vec![
        "log".to_string(),
        "--date-order".to_string(),
        since_arg,
        until_arg,
        "-n200".to_string(),
        "--format=%H%x09%h%x09%s%x09%an%x09%ae%x09%at%x09%D".to_string(),
    ];
    if exclude_merges {
        args.push("--no-merges".to_string());
    }
    if let Some(ref a) = author_filter {
        args.push("--fixed-strings".to_string());
        args.push("--regexp-ignore-case".to_string());
        args.push(format!("--author={}", a));
    }
    if all_branches {
        args.push("--branches".to_string());
    } else {
        args.push("HEAD".to_string());
    }

    let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
    let (branch_res, log_res) = tokio::join!(
        branch_fut,
        GitExecutor::run_raw_with_timeout(repo_path, &arg_refs, Duration::from_secs(5))
    );

    let current_branch = branch_res
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "HEAD".to_string());

    match log_res {
        Ok(out) if out.exit_code == 0 => {
            let mut commits = Vec::new();
            for line in out.stdout.lines() {
                if line.trim().is_empty() {
                    continue;
                }
                let cols: Vec<&str> = line.split('\t').collect();
                if cols.len() < 6 {
                    continue;
                }
                commits.push(MultiRepoCommitEntry {
                    hash: cols[0].trim().to_string(),
                    short_hash: cols[1].trim().to_string(),
                    subject: cols[2].trim().to_string(),
                    author: cols[3].trim().to_string(),
                    email: cols[4].trim().to_string(),
                    timestamp: cols[5].trim().parse::<i64>().unwrap_or(0),
                    refs: cols.get(6).map(|s| s.trim().to_string()).unwrap_or_default(),
                });
            }
            MultiRepoCommitGroup {
                repo_path: raw_path,
                repo_name,
                current_branch,
                commits,
                error: None,
            }
        }
        Ok(out) => {
            let err_lower = out.stderr.to_lowercase();
            if err_lower.contains("does not have any commits")
                || err_lower.contains("bad default revision")
                || err_lower.contains("unknown revision")
            {
                return MultiRepoCommitGroup {
                    repo_path: raw_path,
                    repo_name,
                    current_branch,
                    commits: Vec::new(),
                    error: None,
                };
            }
            MultiRepoCommitGroup {
                repo_path: raw_path,
                repo_name,
                current_branch,
                commits: Vec::new(),
                error: Some(out.stderr.trim().to_string()),
            }
        }
        Err(e) => MultiRepoCommitGroup {
            repo_path: raw_path,
            repo_name,
            current_branch,
            commits: Vec::new(),
            error: Some(e.to_string()),
        },
    }
}

pub async fn collect_multi_repo_commits(
    repo_paths: Vec<String>,
    author: Option<String>,
    since_ts: i64,
    until_ts: i64,
    exclude_merges: bool,
    all_branches: bool,
) -> Result<MultiRepoCommitReport, String> {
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
    let detected_author = detect_git_user_name(first_existing.as_deref()).await;

    let clean_author = author
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let sem = Arc::new(Semaphore::new(4));
    let mut handles = Vec::with_capacity(unique_paths.len());

    for (idx, path) in unique_paths.into_iter().enumerate() {
        let sem_clone = Arc::clone(&sem);
        let author_clone = clean_author.clone();
        handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            let group = collect_single_repo_commits(
                path,
                author_clone,
                since_ts,
                until_ts,
                exclude_merges,
                all_branches,
            )
            .await;
            (idx, group)
        }));
    }

    let mut indexed = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(pair) = h.await {
            indexed.push(pair);
        }
    }
    indexed.sort_by_key(|(idx, _)| *idx);

    let groups: Vec<MultiRepoCommitGroup> = indexed.into_iter().map(|(_, g)| g).collect();
    let total_commits = groups.iter().map(|g| g.commits.len()).sum();

    Ok(MultiRepoCommitReport {
        detected_author,
        groups,
        total_commits,
    })
}

/* ================= 跨仓提交统计、代码热力图与报表分析 ================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoStatsCommit {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    pub email: String,
    pub timestamp: i64,
    pub is_merge: bool,
    pub commit_type: String,
    pub additions: u64,
    pub deletions: u64,
    pub files_changed: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoStatsGroup {
    pub repo_path: String,
    pub repo_name: String,
    pub current_branch: String,
    pub commits: Vec<RepoStatsCommit>,
    pub truncated: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiRepoStatsReport {
    pub detected_author: String,
    pub detected_email: String,
    pub numstat_included: bool,
    pub groups: Vec<RepoStatsGroup>,
    pub total_commits: usize,
}

async fn detect_git_user_config_key(sample_repo: Option<&Path>, key: &str) -> String {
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

fn classify_commit_type(subject: &str) -> String {
    let trimmed = subject.trim().to_ascii_lowercase();
    let prefixes: &[(&str, &str)] = &[
        ("feat", "feat"),
        ("fix", "fix"),
        ("refactor", "refactor"),
        ("perf", "perf"),
        ("docs", "docs"),
        ("style", "style"),
        ("test", "test"),
        ("chore", "chore"),
        ("build", "build"),
        ("ci", "ci"),
        ("revert", "revert"),
    ];
    for (prefix, label) in prefixes {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            if rest.starts_with(':')
                || rest.starts_with('(')
                || rest.starts_with('!')
            {
                return (*label).to_string();
            }
        }
    }
    if trimmed.starts_with("merge ") {
        return "merge".to_string();
    }
    "other".to_string()
}

fn normalize_numstat_path(raw_path: &str) -> String {
    let trimmed = raw_path.trim().replace('\\', "/");
    if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.find('}')) {
        if start < end {
            let inner = &trimmed[start + 1..end];
            if let Some((_, new_part)) = inner.split_once(" => ") {
                let mut rebuilt = String::new();
                rebuilt.push_str(&trimmed[..start]);
                rebuilt.push_str(new_part);
                rebuilt.push_str(&trimmed[end + 1..]);
                return rebuilt.replace("//", "/");
            }
        }
    }
    if let Some((_, new_part)) = trimmed.split_once(" => ") {
        return new_part.trim().to_string();
    }
    trimmed
}

fn is_noise_file(raw_path: &str) -> bool {
    let normalized = normalize_numstat_path(raw_path).to_ascii_lowercase();
    let file_name = normalized
        .rsplit('/')
        .next()
        .unwrap_or(normalized.as_str());

    const NOISE_FILENAMES: &[&str] = &[
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "bun.lockb",
        "bun.lock",
        "cargo.lock",
        "composer.lock",
        "go.sum",
        "poetry.lock",
        "pipfile.lock",
        "gemfile.lock",
        "podfile.lock",
        "pubspec.lock",
        ".ds_store",
    ];
    if NOISE_FILENAMES.contains(&file_name) {
        return true;
    }

    const NOISE_SUFFIXES: &[&str] = &[
        ".min.js",
        ".min.css",
        ".map",
        ".snap",
        ".pb.go",
        ".g.dart",
        ".generated.ts",
        ".generated.js",
    ];
    if NOISE_SUFFIXES.iter().any(|suf| file_name.ends_with(suf)) {
        return true;
    }

    const NOISE_DIRS: &[&str] = &[
        "dist/",
        "build/",
        "target/",
        "node_modules/",
        ".next/",
        "coverage/",
        "vendor/",
    ];
    if NOISE_DIRS
        .iter()
        .any(|dir| normalized.starts_with(dir) || normalized.contains(&format!("/{}", dir)))
    {
        return true;
    }

    false
}

fn parse_stats_log(
    stdout: &str,
    since_ts: i64,
    until_ts: i64,
    exclude_noise_files: bool,
) -> Vec<RepoStatsCommit> {
    let mut commits = Vec::new();
    let mut seen_hashes = HashSet::new();

    for record in stdout.split('\x1e') {
        let trimmed_record = record.trim_start_matches(['\r', '\n']);
        if trimmed_record.is_empty() {
            continue;
        }
        let mut lines = trimmed_record.lines();
        let Some(header) = lines.next() else {
            continue;
        };
        let cols: Vec<&str> = header.split('\t').collect();
        if cols.len() < 6 {
            continue;
        }
        let hash = cols[0].trim();
        if hash.is_empty() || !seen_hashes.insert(hash.to_string()) {
            continue;
        }
        let timestamp = cols[5].trim().parse::<i64>().unwrap_or(0);
        if timestamp < since_ts || timestamp > until_ts {
            continue;
        }
        let short_hash = cols[1].trim().to_string();
        let subject = cols[2].trim().to_string();
        let author = cols[3].trim().to_string();
        let email = cols[4].trim().to_string();
        let parents = cols.get(6).copied().unwrap_or("");
        let is_merge = parents.split_whitespace().count() > 1;
        let commit_type = classify_commit_type(&subject);

        let mut additions: u64 = 0;
        let mut deletions: u64 = 0;
        let mut files_changed: u64 = 0;

        for stat_line in lines {
            let line = stat_line.trim();
            if line.is_empty() {
                continue;
            }
            let parts: Vec<&str> = line.splitn(3, '\t').collect();
            if parts.len() < 3 {
                continue;
            }
            if exclude_noise_files && is_noise_file(parts[2]) {
                continue;
            }
            files_changed = files_changed.saturating_add(1);
            if let Ok(a) = parts[0].trim().parse::<u64>() {
                additions = additions.saturating_add(a);
            }
            if let Ok(d) = parts[1].trim().parse::<u64>() {
                deletions = deletions.saturating_add(d);
            }
        }

        commits.push(RepoStatsCommit {
            hash: hash.to_string(),
            short_hash,
            subject,
            author,
            email,
            timestamp,
            is_merge,
            commit_type,
            additions,
            deletions,
            files_changed,
        });
    }

    commits
}

#[allow(clippy::too_many_arguments)]
async fn collect_single_repo_stats(
    raw_path: String,
    since_ts: i64,
    until_ts: i64,
    exclude_merges: bool,
    all_branches: bool,
    include_numstat: bool,
    exclude_noise_files: bool,
    max_commits: usize,
) -> RepoStatsGroup {
    let repo_path = Path::new(&raw_path);
    let repo_name = repo_path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| raw_path.clone());

    if !repo_path.exists() || !repo_path.join(".git").exists() {
        return RepoStatsGroup {
            repo_path: raw_path,
            repo_name,
            current_branch: String::new(),
            commits: Vec::new(),
            truncated: false,
            error: Some("目录不存在或非 Git 仓库".to_string()),
        };
    }

    let branch_fut = GitExecutor::run_raw_with_timeout(
        repo_path,
        &["symbolic-ref", "--short", "-q", "HEAD"],
        Duration::from_secs(2),
    );

    // 前后各放宽 1 天避免 committer date / author date 轻微差异导致漏抓，解析后按 timestamp 精准裁剪
    let since_arg = format!("--since=@{}", since_ts.saturating_sub(86400).max(0));
    let until_arg = format!("--until=@{}", until_ts.saturating_add(86400).max(0));
    let limit_plus_one = max_commits.saturating_add(1);
    let mut args: Vec<String> = vec![
        "log".to_string(),
        "--date-order".to_string(),
        since_arg,
        until_arg,
        format!("-n{}", limit_plus_one),
        "--format=%x1e%H%x09%h%x09%s%x09%an%x09%ae%x09%at%x09%P".to_string(),
    ];
    if include_numstat {
        args.push("--numstat".to_string());
    }
    if exclude_merges {
        args.push("--no-merges".to_string());
    }
    if all_branches {
        args.push("--branches".to_string());
    } else {
        args.push("HEAD".to_string());
    }

    let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
    let timeout = if include_numstat {
        Duration::from_secs(20)
    } else {
        Duration::from_secs(10)
    };
    let (branch_res, log_res) = tokio::join!(
        branch_fut,
        GitExecutor::run_raw_with_timeout(repo_path, &arg_refs, timeout)
    );

    let current_branch = branch_res
        .ok()
        .filter(|o| o.exit_code == 0)
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "HEAD".to_string());

    match log_res {
        Ok(out) if out.exit_code == 0 => {
            let raw_count = out.stdout.split('\x1e').filter(|r| !r.trim().is_empty()).count();
            let truncated = raw_count >= limit_plus_one;
            let mut commits = parse_stats_log(
                &out.stdout,
                since_ts,
                until_ts,
                include_numstat && exclude_noise_files,
            );
            if commits.len() > max_commits {
                commits.truncate(max_commits);
            }
            RepoStatsGroup {
                repo_path: raw_path,
                repo_name,
                current_branch,
                commits,
                truncated,
                error: None,
            }
        }
        Ok(out) => {
            let err_lower = out.stderr.to_lowercase();
            if err_lower.contains("does not have any commits")
                || err_lower.contains("bad default revision")
                || err_lower.contains("unknown revision")
            {
                return RepoStatsGroup {
                    repo_path: raw_path,
                    repo_name,
                    current_branch,
                    commits: Vec::new(),
                    truncated: false,
                    error: None,
                };
            }
            RepoStatsGroup {
                repo_path: raw_path,
                repo_name,
                current_branch,
                commits: Vec::new(),
                truncated: false,
                error: Some(out.stderr.trim().to_string()),
            }
        }
        Err(e) => RepoStatsGroup {
            repo_path: raw_path,
            repo_name,
            current_branch,
            commits: Vec::new(),
            truncated: false,
            error: Some(e.to_string()),
        },
    }
}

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
        detect_git_user_config_key(first_existing.as_deref(), "user.name"),
        detect_git_user_config_key(first_existing.as_deref(), "user.email")
    );

    let max_commits = max_commits_per_repo.unwrap_or(5000).clamp(100, 20000);
    let sem = Arc::new(Semaphore::new(4));
    let mut handles = Vec::with_capacity(unique_paths.len());

    for (idx, path) in unique_paths.into_iter().enumerate() {
        let sem_clone = Arc::clone(&sem);
        handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            let group = collect_single_repo_stats(
                path,
                since_ts,
                until_ts,
                exclude_merges,
                all_branches,
                include_numstat,
                exclude_noise_files,
                max_commits,
            )
            .await;
            (idx, group)
        }));
    }

    let mut indexed = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(pair) = h.await {
            indexed.push(pair);
        }
    }
    indexed.sort_by_key(|(idx, _)| *idx);

    let groups: Vec<RepoStatsGroup> = indexed.into_iter().map(|(_, g)| g).collect();
    let total_commits = groups.iter().map(|g| g.commits.len()).sum();

    Ok(MultiRepoStatsReport {
        detected_author,
        detected_email,
        numstat_included: include_numstat,
        groups,
        total_commits,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_SEQ: AtomicU64 = AtomicU64::new(1);

    struct TempRepo {
        root: PathBuf,
        repo: PathBuf,
    }

    impl TempRepo {
        fn new() -> Self {
            let seq = TEST_SEQ.fetch_add(1, Ordering::Relaxed);
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let root = std::env::temp_dir().join(format!(
                "gbs-extras-test-{}-{}-{}",
                std::process::id(),
                nanos,
                seq
            ));
            let repo = root.join("repo");
            std::fs::create_dir_all(&repo).unwrap();

            Self::git(&repo, &["init", "-b", "main"]);
            Self::git(&repo, &["config", "user.name", "GBS Test"]);
            Self::git(&repo, &["config", "user.email", "gbs@example.com"]);
            std::fs::write(repo.join("README.md"), "# Test\n").unwrap();
            Self::git(&repo, &["add", "-A"]);
            Self::git(&repo, &["commit", "-m", "init"]);
            Self::git(&repo, &["branch", "test", "main"]);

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
    async fn test_add_to_gitignore_and_local_exclude() {
        let tmp = TempRepo::new();
        let locks = RepoLockRegistry::default();
        let repo_str = tmp.path_str();

        let msg1 = add_to_gitignore(
            &locks,
            &repo_str,
            &["*.log".to_string(), ".git-workflow.json".to_string()],
            false,
        )
        .await
        .unwrap();
        assert!(msg1.contains("2 条"));

        // 重复添加应去重
        let msg2 = add_to_gitignore(&locks, &repo_str, &["*.log".to_string()], false)
            .await
            .unwrap();
        assert!(msg2.contains("已存在"));

        let gitignore = std::fs::read_to_string(tmp.repo.join(".gitignore")).unwrap();
        assert_eq!(gitignore.lines().filter(|l| *l == "*.log").count(), 1);

        let msg3 = add_to_gitignore(&locks, &repo_str, &["local.env".to_string()], true)
            .await
            .unwrap();
        assert!(msg3.contains(".git/info/exclude"));
        let exclude =
            std::fs::read_to_string(tmp.repo.join(".git/info/exclude")).unwrap();
        assert!(exclude.contains("local.env"));
    }

    #[tokio::test]
    async fn test_scan_and_clean_stale_branches() {
        let tmp = TempRepo::new();
        let locks = RepoLockRegistry::default();
        let repo_str = tmp.path_str();

        // 创建已合入分支 feat/done 与未合入分支 feat/wip
        TempRepo::git(&tmp.repo, &["checkout", "-b", "feat/done", "main"]);
        std::fs::write(tmp.repo.join("done.txt"), "ok\n").unwrap();
        TempRepo::git(&tmp.repo, &["add", "-A"]);
        TempRepo::git(&tmp.repo, &["commit", "-m", "feat done"]);
        TempRepo::git(&tmp.repo, &["checkout", "main"]);
        TempRepo::git(&tmp.repo, &["merge", "--no-ff", "feat/done", "-m", "merge done"]);

        TempRepo::git(&tmp.repo, &["branch", "feat/wip", "main"]);
        TempRepo::git(&tmp.repo, &["checkout", "feat/wip"]);
        std::fs::write(tmp.repo.join("wip.txt"), "wip\n").unwrap();
        TempRepo::git(&tmp.repo, &["add", "-A"]);
        TempRepo::git(&tmp.repo, &["commit", "-m", "feat wip"]);
        TempRepo::git(&tmp.repo, &["checkout", "main"]);

        let stale = scan_stale_branches(&repo_str, Some("main")).await.unwrap();
        assert!(stale.iter().any(|b| b.name == "feat/done" && b.category == "merged"));
        assert!(!stale.iter().any(|b| b.name == "feat/wip"));
        assert!(!stale.iter().any(|b| b.name == "main" || b.name == "test"));

        let res = delete_branches_batch(
            &locks,
            &repo_str,
            &["feat/done".to_string(), "test".to_string()],
            false,
        )
        .await
        .unwrap();
        assert_eq!(res.deleted, vec!["feat/done".to_string()]);
        assert_eq!(res.failed.len(), 1);
        assert_eq!(res.failed[0].branch_name, "test");
        assert!(!res.backup_refs.is_empty());
    }

    #[tokio::test]
    async fn test_stash_lifecycle_with_untracked() {
        let tmp = TempRepo::new();
        let locks = RepoLockRegistry::default();
        let repo_str = tmp.path_str();

        std::fs::write(tmp.repo.join("README.md"), "# Modified\n").unwrap();
        std::fs::write(tmp.repo.join("untracked.txt"), "hello\n").unwrap();

        let created = create_stash(&locks, &repo_str, Some("save wip"), true)
            .await
            .unwrap();
        assert!(created.ok);
        assert!(!tmp.repo.join("untracked.txt").exists());

        let stashes = list_stashes(&repo_str).await.unwrap();
        assert_eq!(stashes.len(), 1);
        assert_eq!(stashes[0].ref_name, "stash@{0}");

        let detail = get_stash_detail(&repo_str, "stash@{0}").await.unwrap();
        assert!(detail.files.iter().any(|f| f.path == "README.md"));
        assert!(detail.files.iter().any(|f| f.path == "untracked.txt"));

        let u_diff = get_stash_file_diff(&repo_str, "stash@{0}", "untracked.txt")
            .await
            .unwrap();
        assert!(u_diff.diff_text.contains("+hello"));

        let applied = apply_stash(&locks, &repo_str, "stash@{0}", false)
            .await
            .unwrap();
        assert!(applied.ok);
        assert!(tmp.repo.join("untracked.txt").exists());

        let dropped = drop_stash(&locks, &repo_str, "stash@{0}").await.unwrap();
        assert!(dropped.contains("stash@{0}"));
        assert!(list_stashes(&repo_str).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_tag_lifecycle() {
        let tmp = TempRepo::new();
        let locks = RepoLockRegistry::default();
        let repo_str = tmp.path_str();

        let res = create_tag(
            &locks,
            &repo_str,
            "v1.0.0",
            "main",
            true,
            Some("Release 1.0.0"),
            false,
        )
        .await
        .unwrap();
        assert!(res.ok);

        let tags = list_tags(&repo_str).await.unwrap();
        assert_eq!(tags.len(), 1);
        assert_eq!(tags[0].name, "v1.0.0");
        assert!(tags[0].is_annotated);
        assert_eq!(tags[0].message, "Release 1.0.0");

        let del = delete_tag(&locks, &repo_str, "v1.0.0", false).await.unwrap();
        assert!(del.contains("v1.0.0"));
        assert!(list_tags(&repo_str).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_collect_multi_repo_commits() {
        let tmp1 = TempRepo::new();
        let tmp2 = TempRepo::new();

        TempRepo::git(&tmp1.repo, &["checkout", "-b", "feat/work", "main"]);
        std::fs::write(tmp1.repo.join("a.txt"), "a\n").unwrap();
        TempRepo::git(&tmp1.repo, &["add", "-A"]);
        TempRepo::git(&tmp1.repo, &["commit", "-m", "feat: add module a"]);

        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);

        let report = collect_multi_repo_commits(
            vec![tmp1.path_str(), tmp2.path_str()],
            Some("GBS Test".to_string()),
            now - 3600,
            now + 60,
            true,
            true,
        )
        .await
        .unwrap();

        assert_eq!(report.detected_author, "GBS Test");
        assert_eq!(report.groups.len(), 2);
        assert!(report.total_commits >= 3);
        assert!(report.groups[0]
            .commits
            .iter()
            .any(|c| c.subject == "feat: add module a"));
    }

    #[tokio::test]
    async fn test_collect_multi_repo_stats_and_noise_filter() {
        let tmp = TempRepo::new();
        std::fs::write(tmp.repo.join("src_main.ts"), "line1\nline2\nline3\n").unwrap();
        std::fs::write(tmp.repo.join("package-lock.json"), "a\nb\nc\nd\ne\n").unwrap();
        TempRepo::git(&tmp.repo, &["add", "-A"]);
        TempRepo::git(&tmp.repo, &["commit", "-m", "feat(core): add main file"]);

        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);

        let filtered = collect_multi_repo_stats(
            vec![tmp.path_str()],
            now - 3600,
            now + 60,
            true,
            true,
            true,
            true,
            Some(500),
        )
        .await
        .unwrap();

        assert_eq!(filtered.detected_author, "GBS Test");
        assert_eq!(filtered.detected_email, "gbs@example.com");
        assert!(filtered.numstat_included);
        let feat_commit = filtered.groups[0]
            .commits
            .iter()
            .find(|c| c.subject == "feat(core): add main file")
            .unwrap();
        assert_eq!(feat_commit.commit_type, "feat");
        assert_eq!(feat_commit.additions, 3);
        assert_eq!(feat_commit.files_changed, 1);

        let unfiltered = collect_multi_repo_stats(
            vec![tmp.path_str()],
            now - 3600,
            now + 60,
            true,
            true,
            true,
            false,
            Some(500),
        )
        .await
        .unwrap();
        let raw_commit = unfiltered.groups[0]
            .commits
            .iter()
            .find(|c| c.subject == "feat(core): add main file")
            .unwrap();
        assert_eq!(raw_commit.additions, 8);
        assert_eq!(raw_commit.files_changed, 2);
    }
}
