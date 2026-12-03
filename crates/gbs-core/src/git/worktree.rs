use crate::git::executor::GitExecutor;
use std::collections::HashMap;
use std::fs::{File, OpenOptions, TryLockError};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::{Mutex, OwnedMutexGuard};

/// 跨进程 + 进程内双层仓库写锁守卫，Drop 时自动释放文件锁与进程内互斥锁
pub struct RepoWriteGuard {
    _in_proc: OwnedMutexGuard<()>,
    _lock_file: File,
}

fn fnv1a_64(input: &str) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in input.as_bytes() {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn normalize_repo_key(repo_path: &str) -> String {
    let trimmed = repo_path.trim().replace('\\', "/");
    let canonical = std::fs::canonicalize(Path::new(repo_path))
        .ok()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or(trimmed);
    let cleaned = canonical
        .strip_prefix("//?/")
        .unwrap_or(&canonical)
        .trim_end_matches('/');
    cleaned.to_lowercase()
}

/// 按仓库根目录维护进程内与跨进程写操作互斥锁，防止多客户端并发修改 .git/index.lock
#[derive(Default)]
pub struct RepoLockRegistry {
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

impl RepoLockRegistry {
    pub async fn lock_for(&self, repo_path: &str) -> Arc<Mutex<()>> {
        let key = normalize_repo_key(repo_path);
        let mut guard = self.locks.lock().await;
        guard
            .entry(key)
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    /// 获取进程内互斥锁 + 跨进程文件排他锁（支持 30 秒超时保护）
    pub async fn acquire_write_lock(&self, repo_path: &str) -> Result<RepoWriteGuard, String> {
        let key = normalize_repo_key(repo_path);
        let mutex = {
            let mut guard = self.locks.lock().await;
            guard
                .entry(key.clone())
                .or_insert_with(|| Arc::new(Mutex::new(())))
                .clone()
        };
        let in_proc = mutex.lock_owned().await;

        let locks_dir = std::env::temp_dir().join("git-branch-studio-locks");
        std::fs::create_dir_all(&locks_dir)
            .map_err(|e| format!("创建跨进程仓库锁目录失败: {}", e))?;
        let lock_path = locks_dir.join(format!("{:016x}.lock", fnv1a_64(&key)));

        let file = OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .open(&lock_path)
            .map_err(|e| format!("打开仓库写锁文件失败: {}", e))?;

        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            match file.try_lock() {
                Ok(()) => {
                    return Ok(RepoWriteGuard {
                        _in_proc: in_proc,
                        _lock_file: file,
                    });
                }
                Err(TryLockError::WouldBlock) => {
                    if Instant::now() >= deadline {
                        return Err(format!(
                            "等待仓库写锁超时（30s）：可能有另一个 Git Branch Studio 客户端或 AI 工具正在修改 `{}`",
                            repo_path
                        ));
                    }
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
                Err(TryLockError::Error(e)) => {
                    return Err(format!("获取跨进程仓库写锁失败: {}", e));
                }
            }
        }
    }
}

/// 隔离的临时 Git Worktree，用于在不切换主工作区分支的情况下执行 merge / cherry-pick / rebuild
pub struct TempWorktree {
    pub repo_path: PathBuf,
    pub worktree_path: PathBuf,
}

impl TempWorktree {
    pub async fn create<P: AsRef<Path>>(repo_path: P, start_point: &str) -> Result<Self, String> {
        let repo = repo_path.as_ref().to_path_buf();
        let base_dir = std::env::temp_dir().join("git-branch-studio-wt");
        std::fs::create_dir_all(&base_dir)
            .map_err(|e| format!("创建临时 worktree 父目录失败: {}", e))?;

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let wt_dir = base_dir.join(format!("wt-{}-{}", std::process::id(), nanos));
        let wt_str = wt_dir.to_string_lossy().into_owned();

        GitExecutor::run(&repo, &["worktree", "add", "--detach", &wt_str, start_point])
            .await
            .map_err(|e| format!("创建隔离临时工作树失败 (基线 {}): {}", start_point, e))?;

        Ok(Self {
            repo_path: repo,
            worktree_path: wt_dir,
        })
    }

    pub async fn head_oid(&self) -> Result<String, String> {
        let out = GitExecutor::run(&self.worktree_path, &["rev-parse", "HEAD"])
            .await
            .map_err(|e| e.to_string())?;
        Ok(out.trim().to_string())
    }

    pub async fn cleanup(self) {
        let wt_str = self.worktree_path.to_string_lossy().into_owned();
        let _ = GitExecutor::run_raw(&self.repo_path, &["worktree", "remove", "--force", &wt_str]).await;
        if self.worktree_path.exists() {
            let _ = std::fs::remove_dir_all(&self.worktree_path);
        }
        let _ = GitExecutor::run_raw(&self.repo_path, &["worktree", "prune"]).await;
    }
}

/// 将分支名转为安全的备份引用路径片段
pub fn sanitize_branch_for_backup(branch: &str) -> String {
    branch.replace('/', "__")
}

pub fn unsanitize_branch_from_backup(segment: &str) -> String {
    segment.replace("__", "/")
}

/// 创建隐式备份引用 refs/gbs-backup/<branch>/<timestamp>
pub async fn create_backup_ref<P: AsRef<Path>>(
    repo_path: P,
    branch_name: &str,
) -> Result<Option<String>, String> {
    let full_ref = format!("refs/heads/{}", branch_name);
    let rev = GitExecutor::run_raw(repo_path.as_ref(), &["rev-parse", "--verify", &full_ref])
        .await
        .map_err(|e| e.to_string())?;

    if rev.exit_code != 0 {
        return Ok(None);
    }

    let oid = rev.stdout.trim();
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let backup_ref = format!(
        "refs/gbs-backup/{}/{}",
        sanitize_branch_for_backup(branch_name),
        ts
    );

    GitExecutor::run(repo_path.as_ref(), &["update-ref", &backup_ref, oid])
        .await
        .map_err(|e| format!("创建分支备份快照失败: {}", e))?;

    Ok(Some(backup_ref))
}

/// 检查目标分支是否被主工作区或其它 worktree 检出，并安全更新分支指针
pub async fn apply_branch_oid<P: AsRef<Path>>(
    repo_path: P,
    target_branch: &str,
    new_oid: &str,
) -> Result<Option<String>, String> {
    let repo = repo_path.as_ref();
    let backup_ref = create_backup_ref(repo, target_branch).await?;

    let current = GitExecutor::run_raw(repo, &["rev-parse", "--abbrev-ref", "HEAD"])
        .await
        .map(|o| o.stdout.trim().to_string())
        .unwrap_or_default();

    let full_ref = format!("refs/heads/{}", target_branch);

    if current == target_branch {
        // 如果主工作区正停留在该分支，必须确保工作区干净再同步指针与工作区
        let status = GitExecutor::run(repo, &["status", "--porcelain"])
            .await
            .map_err(|e| e.to_string())?;
        if !status.trim().is_empty() {
            return Err(format!(
                "当前主工作区正检出在 `{}` 分支且存在未提交改动，为避免覆盖您的代码，请先提交/暂存改动或切换到其他分支后重试。",
                target_branch
            ));
        }
        GitExecutor::run(repo, &["update-ref", &full_ref, new_oid])
            .await
            .map_err(|e| e.to_string())?;
        GitExecutor::run(repo, &["reset", "--hard", new_oid])
            .await
            .map_err(|e| format!("同步当前工作区指针失败: {}", e))?;
    } else {
        GitExecutor::run(repo, &["update-ref", &full_ref, new_oid])
            .await
            .map_err(|e| e.to_string())?;
    }

    Ok(backup_ref)
}
