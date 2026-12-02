use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use thiserror::Error;
use tokio::process::Command;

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
