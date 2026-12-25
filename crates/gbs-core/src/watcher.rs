use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone)]
pub enum RepoWatchEvent {
    RefsChanged(String),
    IndexChanged(String),
}

pub type WatchEventSink = Arc<dyn Fn(RepoWatchEvent) + Send + Sync>;

const MAX_ACTIVE_WATCHERS: usize = 8;

/// 管理多个同时打开仓库的文件系统监听器（设置上限避免多标签页常驻过多 OS 句柄）
#[derive(Default)]
pub struct RepoWatcherState {
    watchers: Mutex<HashMap<String, ActiveWatcher>>,
    order: Mutex<Vec<String>>,
}

struct ActiveWatcher {
    _watcher: RecommendedWatcher,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ChangeKind {
    None,
    IndexOnly,
    RefsChanged,
}

fn normalize_watch_key(repo_path: &str) -> String {
    repo_path.replace('\\', "/").to_lowercase()
}

fn classify_git_change(paths: &[PathBuf]) -> ChangeKind {
    let mut kind = ChangeKind::None;
    for p in paths {
        let s = p.to_string_lossy().replace('\\', "/");
        if s.ends_with(".lock") {
            continue;
        }
        if s.ends_with("/.git/HEAD")
            || s.ends_with("/.git/packed-refs")
            || s.ends_with("/.git-workflow.json")
            || s.contains("/.git/refs/")
        {
            return ChangeKind::RefsChanged;
        }
        if s.ends_with("/.git/index") {
            kind = ChangeKind::IndexOnly;
        }
    }
    kind
}

impl RepoWatcherState {
    pub fn watch_repo(&self, sink: WatchEventSink, repo_path: &str) {
        let key = normalize_watch_key(repo_path);
        let mut guard = match self.watchers.lock() {
            Ok(g) => g,
            Err(_) => return,
        };

        if guard.contains_key(&key) {
            return;
        }

        let repo_root = Path::new(repo_path);
        let git_dir = repo_root.join(".git");
        if !git_dir.exists() {
            return;
        }

        let repo_str = repo_path.to_string();
        let last_refs_emit = Mutex::new(Instant::now() - Duration::from_secs(5));
        let last_index_emit = Mutex::new(Instant::now() - Duration::from_secs(5));

        let watcher_res = RecommendedWatcher::new(
            move |res: Result<Event, notify::Error>| {
                if let Ok(event) = res {
                    match classify_git_change(&event.paths) {
                        ChangeKind::RefsChanged => {
                            if let Ok(mut last) = last_refs_emit.lock() {
                                if last.elapsed() < Duration::from_millis(500) {
                                    return;
                                }
                                *last = Instant::now();
                            }
                            sink(RepoWatchEvent::RefsChanged(repo_str.clone()));
                        }
                        ChangeKind::IndexOnly => {
                            if let Ok(mut last) = last_index_emit.lock() {
                                if last.elapsed() < Duration::from_millis(500) {
                                    return;
                                }
                                *last = Instant::now();
                            }
                            sink(RepoWatchEvent::IndexChanged(repo_str.clone()));
                        }
                        ChangeKind::None => {}
                    }
                }
            },
            Config::default(),
        );

        if let Ok(mut watcher) = watcher_res {
            let refs_dir = git_dir.join("refs");
            if refs_dir.exists() {
                let _ = watcher.watch(&refs_dir, RecursiveMode::Recursive);
            }
            let head_file = git_dir.join("HEAD");
            if head_file.exists() {
                let _ = watcher.watch(&head_file, RecursiveMode::NonRecursive);
            }
            let index_file = git_dir.join("index");
            if index_file.exists() {
                let _ = watcher.watch(&index_file, RecursiveMode::NonRecursive);
            }
            let packed_refs = git_dir.join("packed-refs");
            if packed_refs.exists() {
                let _ = watcher.watch(&packed_refs, RecursiveMode::NonRecursive);
            }
            let _ = watcher.watch(repo_root, RecursiveMode::NonRecursive);

            guard.insert(
                key.clone(),
                ActiveWatcher {
                    _watcher: watcher,
                },
            );
            if let Ok(mut ord) = self.order.lock() {
                ord.retain(|k| k != &key);
                ord.push(key);
                while ord.len() > MAX_ACTIVE_WATCHERS {
                    let evicted = ord.remove(0);
                    guard.remove(&evicted);
                }
            }
        }
    }

    pub fn unwatch_repo(&self, repo_path: &str) {
        let key = normalize_watch_key(repo_path);
        if let Ok(mut guard) = self.watchers.lock() {
            guard.remove(&key);
        }
        if let Ok(mut ord) = self.order.lock() {
            ord.retain(|k| k != &key);
        }
    }
}
