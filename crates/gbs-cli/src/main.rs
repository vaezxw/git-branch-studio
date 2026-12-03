pub mod guard;
pub mod mcp;
pub mod rpc;
pub mod setup;
pub mod upgrade;
#[cfg(test)]
mod tests;

use gbs_core::git::analyzer;
use gbs_core::git::executor::GitExecutor;
use gbs_core::platform;
use gbs_core::workflow::config::load_workflow_config;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

fn print_help() {
    println!(
        "Git Branch Studio CLI / MCP Server v{}\n\n\
        用法:\n\
          gbs mcp [--data-dir <path>]             启动标准 MCP Server (stdio 模式)\n\
          gbs rpc [--data-dir <path>]             启动 IDE 扩展 JSON-RPC 守护服务 (stdio 模式)\n\
          gbs setup [--platform <p>] [--repo <path>] [--dry-run] [--register-protocol]\n\
                                                  一键自动配置 Antigravity / Cursor / Codex / WorkBuddy\n\
          gbs open [<repoPath>]                   唤起 Git Branch Studio 桌面端并打开指定仓库\n\
          gbs upgrade [--check] [--force] [--no-sync]\n\
                                                  从 GitHub Releases 在线检查并升级 gbs 及插件二进制\n\
          gbs check-cmd [--repo <path>] <cmd...>  校验拟执行的 Git 命令是否违反分支治理规范 (拦截退出码 2)\n\
          gbs doctor [--repo <path>]              检查本地 Git、平台账号配置与仓库规则健康状态\n\
          gbs --version                           显示版本号\n\
          gbs --help                              显示帮助信息",
        env!("CARGO_PKG_VERSION")
    );
}

fn resolve_data_dir_arg(args: &[String]) -> Result<PathBuf, String> {
    let mut idx = 0;
    while idx < args.len() {
        if args[idx] == "--data-dir" {
            let val = args
                .get(idx + 1)
                .ok_or_else(|| "--data-dir 缺少目录路径参数".to_string())?;
            return Ok(PathBuf::from(val));
        }
        idx += 1;
    }
    platform::default_data_dir()
}

fn parse_repo_and_rest(args: &[String]) -> Result<(Option<PathBuf>, Vec<String>), String> {
    let mut repo: Option<PathBuf> = None;
    let mut rest = Vec::new();
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--repo" {
            let val = args
                .get(i + 1)
                .ok_or_else(|| "--repo 缺少仓库路径参数".to_string())?;
            repo = Some(PathBuf::from(val));
            i += 2;
            continue;
        }
        rest.push(args[i].clone());
        i += 1;
    }
    Ok((repo, rest))
}

async fn run_doctor(repo_arg: Option<PathBuf>, data_dir: &Path) -> ExitCode {
    println!("Git Branch Studio 诊断报告 (v{})", env!("CARGO_PKG_VERSION"));
    println!("================================================");

    // 1. 检查 Git 版本
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let target_repo = repo_arg.unwrap_or_else(|| cwd.clone());
    match GitExecutor::run_raw(&cwd, &["--version"]).await {
        Ok(out) if out.exit_code == 0 => {
            println!("[OK] Git 环境：{}", out.stdout.trim());
        }
        Ok(out) => {
            println!("[WARN] Git 返回非零退出码：{}", out.stderr.trim());
        }
        Err(e) => {
            println!("[FAIL] 未检测到可用 git 可执行文件：{}", e);
            return ExitCode::from(1);
        }
    }

    // 2. 检查平台数据目录与账号绑定
    println!("[INFO] 数据配置目录：{}", data_dir.display());
    match platform::load_accounts(data_dir) {
        Ok(accounts) => {
            println!("[OK] 已配置远端平台账号数量：{}", accounts.len());
            for acc in accounts {
                println!(
                    "     - {} ({}) @ {} [用户: {}]",
                    acc.name,
                    acc.platform_type,
                    acc.host,
                    acc.username.as_deref().unwrap_or("未验证")
                );
            }
        }
        Err(e) => {
            println!("[WARN] 读取平台账号配置失败：{}", e);
        }
    }

    // 3. 检查目标仓库与规则文件
    if target_repo.join(".git").exists() {
        match load_workflow_config(&target_repo) {
            Ok((cfg, is_default)) => {
                println!(
                    "[OK] 目标仓库：`{}`（规范：{}，配置规则分支类：{} 类）",
                    target_repo.display(),
                    if is_default {
                        "内置默认规则"
                    } else {
                        ".git-workflow.json"
                    },
                    cfg.branches.len()
                );
            }
            Err(e) => {
                println!("[FAIL] 读取仓库规范配置失败：{}", e);
                return ExitCode::from(1);
            }
        }
        if let Ok(snap) = analyzer::inspect_repository(&target_repo.to_string_lossy()).await {
            println!(
                "[OK] 当前分支：`{}` | 本地分支：{} 个 | 未提交改动：{} 个",
                snap.current_branch,
                snap.branches.len(),
                snap.dirty_files
            );
        }
    } else {
        println!(
            "[INFO] 目标目录 `{}` 不是 Git 仓库根目录（可通过 --repo <path> 指定仓库）。",
            target_repo.display()
        );
    }

    ExitCode::SUCCESS
}

#[tokio::main]
async fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(cmd) = args.first().map(String::as_str) else {
        print_help();
        return ExitCode::from(1);
    };

    match cmd {
        "--version" | "-V" | "version" => {
            println!("gbs {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        "--help" | "-h" | "help" => {
            print_help();
            ExitCode::SUCCESS
        }
        "mcp" => {
            let data_dir = match resolve_data_dir_arg(&args[1..]) {
                Ok(dir) => dir,
                Err(e) => {
                    eprintln!("参数错误：{}", e);
                    return ExitCode::from(1);
                }
            };
            if let Err(e) = mcp::run_stdio_server(data_dir).await {
                eprintln!("MCP 服务运行异常：{}", e);
                return ExitCode::from(1);
            }
            ExitCode::SUCCESS
        }
        "rpc" => {
            let data_dir = match resolve_data_dir_arg(&args[1..]) {
                Ok(dir) => dir,
                Err(e) => {
                    eprintln!("参数错误：{}", e);
                    return ExitCode::from(1);
                }
            };
            if let Err(e) = rpc::run_rpc_server(data_dir).await {
                eprintln!("RPC 服务运行异常：{}", e);
                return ExitCode::from(1);
            }
            ExitCode::SUCCESS
        }
        "setup" => {
            let mut platforms = None;
            let mut repo_path = None;
            let mut dry_run = false;
            let mut register_protocol = false;

            let mut i = 1;
            while i < args.len() {
                match args[i].as_str() {
                    "--platform" => {
                        let Some(val) = args.get(i + 1) else {
                            eprintln!("参数错误：--platform 缺少平台名称");
                            return ExitCode::from(1);
                        };
                        match setup::TargetPlatform::from_name(val) {
                            Ok(list) => platforms = Some(list),
                            Err(e) => {
                                eprintln!("参数错误：{}", e);
                                return ExitCode::from(1);
                            }
                        }
                        i += 2;
                    }
                    "--repo" => {
                        let Some(val) = args.get(i + 1) else {
                            eprintln!("参数错误：--repo 缺少目录路径");
                            return ExitCode::from(1);
                        };
                        repo_path = Some(PathBuf::from(val));
                        i += 2;
                    }
                    "--dry-run" => {
                        dry_run = true;
                        i += 1;
                    }
                    "--register-protocol" => {
                        register_protocol = true;
                        i += 1;
                    }
                    other => {
                        eprintln!("未知参数：`{}`", other);
                        return ExitCode::from(1);
                    }
                }
            }

            let opts = setup::SetupOptions {
                platforms,
                repo_path,
                dry_run,
                register_protocol,
            };
            match setup::run_setup(&opts) {
                Ok(outcomes) => {
                    println!(
                        "Git Branch Studio 一键接入{}:",
                        if dry_run { "（预演模式，未写入磁盘）" } else { "完成" }
                    );
                    for o in outcomes {
                        println!(
                            "- [{}] {}",
                            if o.installed { "OK" } else { "SKIP" },
                            o.platform.display_name()
                        );
                        for d in o.details {
                            println!("    {}", d);
                        }
                    }
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("一键接入失败：{}", e);
                    ExitCode::from(1)
                }
            }
        }
        "open" => {
            let target = args
                .get(1)
                .map(PathBuf::from)
                .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
            let abs_target = std::fs::canonicalize(&target).unwrap_or(target);
            let target_str = abs_target
                .to_string_lossy()
                .strip_prefix(r"\\?\")
                .unwrap_or(&abs_target.to_string_lossy())
                .to_string();

            let Some(desktop_exe) = setup::find_desktop_executable() else {
                eprintln!(
                    "未在本机找到 Git Branch Studio 桌面客户端；请从 GitHub Releases 安装桌面版，或在 Cursor/VS Code 中安装扩展。"
                );
                return ExitCode::from(1);
            };
            match std::process::Command::new(&desktop_exe)
                .args(["--open", &target_str])
                .spawn()
            {
                Ok(_) => {
                    println!("已拉起 Git Branch Studio 桌面端打开 `{}`", target_str);
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("启动桌面客户端失败：{}", e);
                    ExitCode::from(1)
                }
            }
        }
        "upgrade" | "update" => {
            let check_only = args[1..].iter().any(|a| a == "--check");
            let force = args[1..].iter().any(|a| a == "--force");
            let sync_plugins = !args[1..].iter().any(|a| a == "--no-sync");
            match upgrade::run_upgrade(check_only, force, sync_plugins).await {
                Ok(()) => ExitCode::SUCCESS,
                Err(e) => {
                    eprintln!("更新失败：{}", e);
                    ExitCode::from(1)
                }
            }
        }
        "check-cmd" => {
            let (repo_arg, rest) = match parse_repo_and_rest(&args[1..]) {
                Ok(v) => v,
                Err(e) => {
                    eprintln!("参数错误：{}", e);
                    return ExitCode::from(1);
                }
            };
            let raw_cmd = if rest.is_empty() {
                // 若未通过参数传入，尝试从 stdin 读取单行命令（兼容 Hook stdin 传入）
                let mut buf = String::new();
                let _ = std::io::Read::read_to_string(&mut std::io::stdin(), &mut buf);
                buf.trim().to_string()
            } else {
                rest.join(" ")
            };
            if raw_cmd.is_empty() {
                return ExitCode::SUCCESS;
            }
            let effective_repo = repo_arg
                .or_else(|| std::env::current_dir().ok());
            let verdict = guard::check_git_command(effective_repo.as_deref(), &raw_cmd).await;
            if verdict.allowed {
                ExitCode::SUCCESS
            } else {
                if let Some(reason) = verdict.reason {
                    eprintln!("[GBS 安全拦截] {}", reason);
                }
                if let Some(suggestion) = verdict.suggestion {
                    eprintln!("[建议方案] {}", suggestion);
                }
                ExitCode::from(2)
            }
        }
        "doctor" => {
            let (repo_arg, rest) = match parse_repo_and_rest(&args[1..]) {
                Ok(v) => v,
                Err(e) => {
                    eprintln!("参数错误：{}", e);
                    return ExitCode::from(1);
                }
            };
            let data_dir = match resolve_data_dir_arg(&rest) {
                Ok(dir) => dir,
                Err(e) => {
                    eprintln!("参数错误：{}", e);
                    return ExitCode::from(1);
                }
            };
            run_doctor(repo_arg, &data_dir).await
        }
        other => {
            eprintln!("未知子命令：`{}`\n", other);
            print_help();
            ExitCode::from(1)
        }
    }
}
