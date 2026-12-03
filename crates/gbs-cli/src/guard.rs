use gbs_core::git::executor::GitExecutor;
use gbs_core::workflow::config::load_workflow_config;
use gbs_core::workflow::rules::{check_flow_rule, classify_branch_with_remotes};
use regex::Regex;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GuardVerdict {
    pub allowed: bool,
    pub reason: Option<String>,
    pub suggestion: Option<String>,
}

/// 拆分单行 shell 命令为粗粒度参数段（支持双引号/单引号）
fn tokenize_command(input: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut chars = input.chars().peekable();

    while let Some(c) = chars.next() {
        match quote {
            Some(q) if c == q => {
                quote = None;
            }
            Some(_) => current.push(c),
            None if c == '\'' || c == '"' => {
                quote = Some(c);
            }
            None if c.is_whitespace() => {
                if !current.is_empty() {
                    tokens.push(std::mem::take(&mut current));
                }
            }
            None => current.push(c),
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

/// 从 git 子命令参数中提取非 flag 的位置参数
fn extract_positional_args(args: &[String]) -> Vec<&str> {
    let mut res = Vec::new();
    let mut skip_next = false;
    for arg in args {
        if skip_next {
            skip_next = false;
            continue;
        }
        if matches!(
            arg.as_str(),
            "-m" | "-F" | "-s" | "-X" | "--strategy" | "--into" | "--onto"
        ) {
            skip_next = true;
            continue;
        }
        if arg.starts_with('-') {
            continue;
        }
        res.push(arg.as_str());
    }
    res
}

fn find_git_subcommand<'a>(tokens: &'a [String]) -> Option<(&'a str, &'a [String])> {
    let mut i = 0;
    while i < tokens.len() {
        let tok = tokens[i].as_str();
        let is_git_bin = tok == "git"
            || tok.ends_with("\\git")
            || tok.ends_with("/git")
            || tok.eq_ignore_ascii_case("git.exe")
            || tok.to_ascii_lowercase().ends_with("\\git.exe")
            || tok.to_ascii_lowercase().ends_with("/git.exe");

        if is_git_bin {
            let mut j = i + 1;
            while j < tokens.len() {
                let next = tokens[j].as_str();
                if matches!(next, "-C" | "-c" | "--git-dir" | "--work-tree") {
                    j += 2;
                    continue;
                }
                if next.starts_with('-') {
                    j += 1;
                    continue;
                }
                return Some((next, &tokens[j + 1..]));
            }
        }
        i += 1;
    }
    None
}

async fn current_branch_name(repo_path: &Path) -> Option<String> {
    let out = GitExecutor::run_raw(repo_path, &["symbolic-ref", "--short", "HEAD"])
        .await
        .ok()?;
    if out.exit_code != 0 {
        return None;
    }
    let name = out.stdout.trim().to_string();
    if name.is_empty() { None } else { Some(name) }
}

/// 校验拟执行的终端命令是否触犯 Git Branch Studio 分支治理与高危操作红线
pub async fn check_git_command(repo_path: Option<&Path>, raw_command: &str) -> GuardVerdict {
    // 支持 && / ; / | 连接的多段命令逐段检查
    let split_re = Regex::new(r"\s*(?:&&|\|\||;|\|)\s*").unwrap();
    for segment in split_re.split(raw_command) {
        let trimmed = segment.trim();
        if trimmed.is_empty() {
            continue;
        }
        let tokens = tokenize_command(trimmed);
        let Some((subcmd, rest)) = find_git_subcommand(&tokens) else {
            continue;
        };

        let (config, remotes, cur_branch) = match repo_path {
            Some(path) if path.join(".git").exists() => {
                let cfg = load_workflow_config(path).map(|(c, _)| c).unwrap_or_default();
                let rems = gbs_core::git::analyzer::list_remote_names(path).await;
                let branch = current_branch_name(path).await;
                (cfg, rems, branch)
            }
            _ => (Default::default(), vec!["origin".to_string()], None),
        };

        let target_branch = cur_branch.as_deref().unwrap_or("HEAD");
        let (target_role, _) = classify_branch_with_remotes(target_branch, &config, &remotes);
        let positional = extract_positional_args(rest);

        match subcmd {
            "merge" => {
                if rest.iter().any(|a| a == "--abort" || a == "--continue" || a == "--quit") {
                    continue;
                }
                for src in positional {
                    let (src_role, _) = classify_branch_with_remotes(src, &config, &remotes);
                    if let Some(reason) = check_flow_rule(&src_role, &target_role, &config) {
                        return GuardVerdict {
                            allowed: false,
                            reason: Some(format!(
                                "禁止执行 `git merge {}`（当前分支 `{}` 角色为 `{}`）：{}",
                                src, target_branch, target_role, reason
                            )),
                            suggestion: Some(
                                "请改用 MCP 工具 `gbs_preview_merge` 预检，并由 `gbs_execute_merge` 执行隔离合并与自动快照。"
                                    .to_string(),
                            ),
                        };
                    }
                    // 兜底：当未知当前分支名时，至少拦截把 test 合入非 test 分支
                    if cur_branch.is_none() && src_role == "integration" {
                        return GuardVerdict {
                            allowed: false,
                            reason: Some(format!(
                                "检测到疑似合并集成测试分支 `{}` 的命令，当前未确认目标分支是否同为集成环境。",
                                src
                            )),
                            suggestion: Some(
                                "请改用 MCP 工具 `gbs_preview_merge` 指定源分支和目标分支进行规则校验。"
                                    .to_string(),
                            ),
                        };
                    }
                }
            }
            "pull" => {
                // git pull [remote] [branch...]
                let branch_candidates: Vec<&str> = if positional.len() >= 2 {
                    positional[1..].to_vec()
                } else {
                    positional.clone()
                };
                for src in branch_candidates {
                    let (src_role, _) = classify_branch_with_remotes(src, &config, &remotes);
                    if let Some(reason) = check_flow_rule(&src_role, &target_role, &config) {
                        return GuardVerdict {
                            allowed: false,
                            reason: Some(format!(
                                "禁止执行 `git pull` 拉取 `{}` 到当前分支 `{}`：{}",
                                src, target_branch, reason
                            )),
                            suggestion: Some(
                                "请先通过 `gbs_preview_merge` 检查流向规范，或单独拉取目标 feat 分支。"
                                    .to_string(),
                            ),
                        };
                    }
                    if cur_branch.is_none() && src_role == "integration" {
                        return GuardVerdict {
                            allowed: false,
                            reason: Some(format!(
                                "检测到直接拉取集成测试分支 `{}` 的高危操作。",
                                src
                            )),
                            suggestion: Some(
                                "请先确认当前分支或改用 `gbs_inspect_repo` / `gbs_preview_merge`。"
                                    .to_string(),
                            ),
                        };
                    }
                }
            }
            "checkout" | "switch" => {
                // 检测 git checkout -b <new> [base] 或 git switch -c <new> [base]
                let is_create = rest
                    .iter()
                    .any(|a| a == "-b" || a == "-B" || a == "-c" || a == "-C");
                if is_create && !positional.is_empty() {
                    let new_branch = positional[0];
                    let base_branch = positional.get(1).copied().unwrap_or(target_branch);
                    let (base_role, _) =
                        classify_branch_with_remotes(base_branch, &config, &remotes);
                    let (new_role, _) =
                        classify_branch_with_remotes(new_branch, &config, &remotes);
                    if let Some(reason) = check_flow_rule(&base_role, &new_role, &config) {
                        return GuardVerdict {
                            allowed: false,
                            reason: Some(format!(
                                "禁止基于 `{}` 创建新分支 `{}`：{}",
                                base_branch, new_branch, reason
                            )),
                            suggestion: Some(
                                "请改用 MCP 工具 `gbs_create_branch` 基于 `main` 或规范允许的基线创建分支。"
                                    .to_string(),
                            ),
                        };
                    }
                }
            }
            "branch" => {
                // 检测 git branch <new> <base>（排除 -d/-D/-m/-M 等管理参数）
                let has_mgmt_flag = rest.iter().any(|a| {
                    matches!(
                        a.as_str(),
                        "-d" | "-D" | "-m" | "-M" | "-a" | "-r" | "-v" | "-vv" | "--list" | "--delete"
                    )
                });
                if !has_mgmt_flag && positional.len() >= 2 {
                    let new_branch = positional[0];
                    let base_branch = positional[1];
                    let (base_role, _) =
                        classify_branch_with_remotes(base_branch, &config, &remotes);
                    let (new_role, _) =
                        classify_branch_with_remotes(new_branch, &config, &remotes);
                    if let Some(reason) = check_flow_rule(&base_role, &new_role, &config) {
                        return GuardVerdict {
                            allowed: false,
                            reason: Some(format!(
                                "禁止基于 `{}` 创建分支 `{}`：{}",
                                base_branch, new_branch, reason
                            )),
                            suggestion: Some(
                                "请改用 `gbs_create_branch` 按团队规范创建分支。".to_string(),
                            ),
                        };
                    }
                }
            }
            "push" => {
                let is_force = rest.iter().any(|a| {
                    a == "--force" || a == "-f" || a == "--force-with-lease"
                });
                if is_force {
                    let mut touched_protected = false;
                    let mut protected_name = String::new();
                    for arg in &positional {
                        let branch_part = arg.rsplit(':').next().unwrap_or(arg);
                        let (role, protected) =
                            classify_branch_with_remotes(branch_part, &config, &remotes);
                        if protected || role == "production" || role == "release" {
                            touched_protected = true;
                            protected_name = branch_part.to_string();
                            break;
                        }
                    }
                    if !touched_protected && positional.len() <= 1 && (target_role == "production" || target_role == "release") {
                        touched_protected = true;
                        protected_name = target_branch.to_string();
                    }
                    if touched_protected {
                        return GuardVerdict {
                            allowed: false,
                            reason: Some(format!(
                                "禁止对受保护分支 `{}` 执行强制推送（`--force` / `-f`）",
                                protected_name
                            )),
                            suggestion: Some(
                                "受保护分支仅允许普通快进推送或通过 `gbs_create_mr` 提交合并请求。"
                                    .to_string(),
                            ),
                        };
                    }
                }
            }
            "reset" => {
                if rest.iter().any(|a| a == "--hard") {
                    return GuardVerdict {
                        allowed: false,
                        reason: Some(
                            "检测到 `git reset --hard` 破坏性操作，存在未备份丢失提交的风险。"
                                .to_string(),
                        ),
                        suggestion: Some(
                            "如需回退分支指针，请先通过 GBS 创建快照或使用 `gbs_list_backups` / `gbs_rollback_backup`。"
                                .to_string(),
                        ),
                    };
                }
            }
            _ => {}
        }
    }

    GuardVerdict {
        allowed: true,
        reason: None,
        suggestion: None,
    }
}
