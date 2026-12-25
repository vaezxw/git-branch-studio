use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use thiserror::Error;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

/// Git 流式操作进度事件回调抽象，供桌面端与 CLI/MCP 适配层统一接入
pub trait ProgressSink: Send + Sync {
    fn emit_progress(&self, event: GitProgressEvent);
}

pub type SharedProgressSink = Arc<dyn ProgressSink>;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Error)]
pub enum GitError {
    #[error("无法启动 git 进程: {0}")]
    SpawnFailed(#[from] std::io::Error),
    #[error("git 命令执行失败 ({args}): {stderr}")]
    CommandFailed { args: String, stderr: String },
    #[error("git 命令执行超时 ({args}, 超过 {timeout_secs}s)")]
    TimedOut { args: String, timeout_secs: u64 },
    #[error("git 输出包含非法 UTF-8 字符: {0}")]
    InvalidUtf8(#[from] std::string::FromUtf8Error),
}

#[derive(Debug, Clone)]
pub struct GitOutput {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitProgressEvent {
    pub op_id: String,
    pub stage: String,
    pub percent: Option<u8>,
    pub line: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitOpResult {
    pub ok: bool,
    pub message: String,
    pub logs: Vec<String>,
}

const PROGRESS_PREFIXES: &[(&str, &str, u8, u8)] = &[
    ("Enumerating objects:", "正在枚举仓库对象", 5, 18),
    ("Counting objects:", "正在统计仓库对象", 10, 26),
    ("Compressing objects:", "正在压缩传输对象", 26, 44),
    ("Receiving objects:", "正在接收远端数据", 36, 82),
    ("Writing objects:", "正在推送本地对象", 44, 88),
    ("Resolving deltas:", "正在解析增量差异", 82, 95),
    ("Updating files:", "正在检出更新文件", 86, 98),
];

fn extract_percent(line: &str) -> Option<u8> {
    let pct_pos = line.find('%')?;
    let prefix = &line[..pct_pos];
    let digits: String = prefix
        .chars()
        .rev()
        .take_while(|c| c.is_ascii_digit())
        .collect::<Vec<char>>()
        .into_iter()
        .rev()
        .collect();
    digits.parse::<u8>().ok().map(|v| v.min(100))
}

fn parse_git_progress(line: &str) -> (&'static str, Option<u8>, Option<&'static str>) {
    for &(prefix, label, min_p, max_p) in PROGRESS_PREFIXES {
        if line.contains(prefix) {
            let mapped = extract_percent(line).map(|raw| {
                let span = (max_p.saturating_sub(min_p)) as u16;
                min_p.saturating_add(((raw as u16 * span) / 100) as u8)
            });
            return (label, mapped, Some(prefix));
        }
    }
    if line.starts_with("remote:") {
        return ("远端服务器处理中...", None, None);
    }
    if line.starts_with("From ") || line.starts_with("To ") {
        return ("已建立远端连接，同步引用中...", Some(20), None);
    }
    ("正在执行 Git 操作...", None, None)
}

async fn drain_stream<R: AsyncRead + Unpin>(
    mut reader: R,
    progress: Option<SharedProgressSink>,
    op_id: Option<String>,
    logs_acc: Arc<Mutex<Vec<String>>>,
) -> String {
    let mut raw_bytes: Vec<u8> = Vec::new();
    let mut line_buf: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 1024];

    let flush_line = |buf: &mut Vec<u8>| {
        if buf.is_empty() {
            return;
        }
        let text = String::from_utf8_lossy(buf).trim().to_string();
        buf.clear();
        if text.is_empty() {
            return;
        }

        let (stage, percent, progress_prefix) = parse_git_progress(&text);

        if let Ok(mut guard) = logs_acc.lock() {
            let replaced = if let Some(prefix) = progress_prefix {
                if let Some(last) = guard.last_mut() {
                    if last.contains(prefix) {
                        *last = text.clone();
                        true
                    } else {
                        false
                    }
                } else {
                    false
                }
            } else {
                false
            };
            if !replaced {
                guard.push(text.clone());
            }
        }

        if let (Some(ref sink), Some(ref id)) = (&progress, &op_id) {
            sink.emit_progress(GitProgressEvent {
                op_id: id.clone(),
                stage: stage.to_string(),
                percent,
                line: text,
            });
        }
    };

    loop {
        match reader.read(&mut chunk).await {
            Ok(0) => break,
            Ok(n) => {
                raw_bytes.extend_from_slice(&chunk[..n]);
                for &b in &chunk[..n] {
                    if b == b'\r' || b == b'\n' {
                        flush_line(&mut line_buf);
                    } else {
                        line_buf.push(b);
                    }
                }
            }
            Err(_) => break,
        }
    }
    flush_line(&mut line_buf);

    String::from_utf8_lossy(&raw_bytes).into_owned()
}

/// 原生 git CLI 调度器
pub struct GitExecutor;

impl GitExecutor {
    /// 执行 git 命令，并统一注入 UTF-8 与无窗口配置；若退出码非 0 返回错误
    pub async fn run<P: AsRef<Path>>(repo_path: P, args: &[&str]) -> Result<String, GitError> {
        let out = Self::run_raw(repo_path, args).await?;
        if out.exit_code != 0 {
            return Err(GitError::CommandFailed {
                args: args.join(" "),
                stderr: out.stderr.trim().to_string(),
            });
        }
        Ok(out.stdout)
    }

    fn build_raw_command(repo_path: &Path, args: &[&str], non_interactive: bool) -> Command {
        let mut cmd = Command::new("git");
        cmd.current_dir(repo_path)
            .arg("-c")
            .arg("core.quotepath=false")
            .args(args)
            .env("LC_ALL", "C")
            .stdin(Stdio::null())
            .kill_on_drop(true);

        if non_interactive {
            cmd.env("GIT_TERMINAL_PROMPT", "0");
        }

        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        cmd
    }

    /// 执行 git 命令并返回完整退出码与输出（用于 merge-tree 等通过退出码表达结果的命令）
    pub async fn run_raw<P: AsRef<Path>>(
        repo_path: P,
        args: &[&str],
    ) -> Result<GitOutput, GitError> {
        let mut cmd = Self::build_raw_command(repo_path.as_ref(), args, false);
        let output = cmd.output().await?;
        Ok(Self::into_git_output(output))
    }

    /// 带超时上限的非交互式 git 命令执行；超时时自动 kill_on_drop 清理子进程，防止卡顿仓库拖死系统
    pub async fn run_raw_with_timeout<P: AsRef<Path>>(
        repo_path: P,
        args: &[&str],
        timeout: Duration,
    ) -> Result<GitOutput, GitError> {
        let mut cmd = Self::build_raw_command(repo_path.as_ref(), args, true);
        let output = tokio::time::timeout(timeout, cmd.output())
            .await
            .map_err(|_| GitError::TimedOut {
                args: args.join(" "),
                timeout_secs: timeout.as_secs().max(1),
            })??;
        Ok(Self::into_git_output(output))
    }

    /// 流式执行 git 命令：实时按 \r/\n 解析进度广播给订阅者，同时折叠整理详细日志返回
    pub async fn run_streaming_raw<P: AsRef<Path>>(
        progress: Option<SharedProgressSink>,
        op_id: Option<&str>,
        repo_path: P,
        args: &[&str],
    ) -> Result<(GitOutput, Vec<String>), GitError> {
        let mut cmd = Self::build_raw_command(repo_path.as_ref(), args, false);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

        let cmd_line = format!("$ git {}", args.join(" "));
        let logs_acc = Arc::new(Mutex::new(vec![cmd_line.clone()]));

        if let (Some(ref sink), Some(id)) = (&progress, op_id) {
            sink.emit_progress(GitProgressEvent {
                op_id: id.to_string(),
                stage: "正在连接 Git 并准备执行...".to_string(),
                percent: Some(5),
                line: cmd_line,
            });
        }

        let mut child = cmd.spawn()?;
        let stdout_pipe = child.stdout.take();
        let stderr_pipe = child.stderr.take();

        let sink_out = progress.clone();
        let id_out = op_id.map(|s| s.to_string());
        let acc_out = Arc::clone(&logs_acc);
        let out_handle = tokio::spawn(async move {
            match stdout_pipe {
                Some(pipe) => drain_stream(pipe, sink_out, id_out, acc_out).await,
                None => String::new(),
            }
        });

        let sink_err = progress;
        let id_err = op_id.map(|s| s.to_string());
        let acc_err = Arc::clone(&logs_acc);
        let err_handle = tokio::spawn(async move {
            match stderr_pipe {
                Some(pipe) => drain_stream(pipe, sink_err, id_err, acc_err).await,
                None => String::new(),
            }
        });

        let (status_res, stdout_res, stderr_res) =
            tokio::join!(child.wait(), out_handle, err_handle);
        let status = status_res?;
        let stdout = stdout_res.unwrap_or_default();
        let stderr = stderr_res.unwrap_or_default();
        let exit_code = status.code().unwrap_or(-1);

        let logs = logs_acc
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();

        Ok((
            GitOutput {
                exit_code,
                stdout,
                stderr,
            },
            logs,
        ))
    }

    /// 带标准输入执行的 git 命令（用于 git apply 等需要通过 stdin 传入 patch 的命令，带 120s 超时防卡死）
    pub async fn run_with_stdin<P: AsRef<Path>>(
        repo_path: P,
        args: &[&str],
        stdin_bytes: &[u8],
    ) -> Result<GitOutput, GitError> {
        use tokio::io::AsyncWriteExt;

        let mut cmd = Self::build_raw_command(repo_path.as_ref(), args, true);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd.spawn()?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(stdin_bytes).await?;
            stdin.shutdown().await?;
        }
        let output = tokio::time::timeout(Duration::from_secs(120), child.wait_with_output())
            .await
            .map_err(|_| GitError::TimedOut {
                args: args.join(" "),
                timeout_secs: 120,
            })??;
        Ok(Self::into_git_output(output))
    }

    fn into_git_output(output: std::process::Output) -> GitOutput {
        let exit_code = output.status.code().unwrap_or(-1);
        let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
        let stderr = String::from_utf8_lossy(&output.stderr).into_owned();

        GitOutput {
            exit_code,
            stdout,
            stderr,
        }
    }
}
