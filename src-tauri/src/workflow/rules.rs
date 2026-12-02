use crate::workflow::config::{BranchRuleConfig, WorkflowConfig};
use regex::Regex;

/// 剥离 origin/ 前缀，提取规范逻辑分支名
pub fn strip_remote_prefix(name: &str) -> &str {
    name.strip_prefix("origin/").unwrap_or(name)
}

/// 根据仓库真实 remote 名称列表剥离任意 `<remote>/` 前缀
pub fn strip_known_remote_prefix<'a>(name: &'a str, remotes: &[String]) -> &'a str {
    let without_remotes_dir = name.strip_prefix("refs/remotes/").unwrap_or(name);
    for remote in remotes {
        if let Some(rest) = without_remotes_dir
            .strip_prefix(remote.as_str())
            .and_then(|s| s.strip_prefix('/'))
        {
            return rest;
        }
    }
    strip_remote_prefix(without_remotes_dir)
}

/// 按 .git-workflow.json 分类分支角色，并检查是否受保护（支持多 remote 前缀）
pub fn classify_branch_with_remotes(
    short_name: &str,
    config: &WorkflowConfig,
    remotes: &[String],
) -> (String, bool) {
    let normalized = strip_known_remote_prefix(short_name, remotes);

    // 优先匹配精确/常规命名规则（按 key 排序保证确定性）
    let mut entries: Vec<(&String, &BranchRuleConfig)> = config.branches.iter().collect();
    entries.sort_by(|a, b| a.0.cmp(b.0));

    for (_, rule) in entries {
        if let Ok(re) = Regex::new(&rule.pattern) {
            if re.is_match(normalized) {
                return (rule.role.clone(), rule.protected);
            }
        }
    }

    // 兼容历史使用 master 作为生产主干的仓库
    if normalized == "master" {
        return ("production".to_string(), true);
    }

    ("other".to_string(), false)
}

/// 按 .git-workflow.json 分类分支角色，并检查是否受保护
pub fn classify_branch(short_name: &str, config: &WorkflowConfig) -> (String, bool) {
    classify_branch_with_remotes(short_name, config, &[])
}

/// 校验合并/拉取流向是否触犯禁止规则，触犯则返回拦截原因
pub fn check_flow_rule(
    source_role: &str,
    target_role: &str,
    config: &WorkflowConfig,
) -> Option<String> {
    for deny in &config.flow_rules.deny {
        if deny.from == source_role && deny.to == target_role {
            return Some(deny.reason.clone());
        }
    }
    // 强制保底规则（兼容旧版 .git-workflow.json）：严禁将 test 集成环境污染合入/拉取到任意非集成分支
    if source_role == "integration" && target_role != "integration" {
        return Some(
            "严禁将 test 测试分支拉取或合并到其他本地分支，仅允许在 test 分支自身同步更新（如需某个功能请单独拉取或 Cherry-pick 对应 feat 分支）"
                .to_string(),
        );
    }
    None
}
