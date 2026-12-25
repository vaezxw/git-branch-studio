use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

pub const WORKFLOW_CONFIG_FILENAME: &str = ".git-workflow.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowConfig {
    pub version: String,
    pub platform: PlatformConfig,
    pub branches: HashMap<String, BranchRuleConfig>,
    pub flow_rules: FlowRulesConfig,
    pub hotfix_tracking: HotfixTrackingConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformConfig {
    #[serde(rename = "type")]
    pub platform_type: String,
    pub host: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchRuleConfig {
    pub pattern: String,
    pub role: String,
    #[serde(default)]
    pub protected: bool,
    #[serde(default)]
    pub rebuildable: bool,
    pub base: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowRulesConfig {
    #[serde(default)]
    pub deny: Vec<FlowDenyRule>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowDenyRule {
    pub from: String,
    pub to: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotfixTrackingConfig {
    pub source_roles: Vec<String>,
    pub must_sync_to_roles: Vec<String>,
}

impl Default for WorkflowConfig {
    fn default() -> Self {
        let mut branches = HashMap::new();
        branches.insert(
            "main".to_string(),
            BranchRuleConfig {
                pattern: "^main$".to_string(),
                role: "production".to_string(),
                protected: true,
                rebuildable: false,
                base: None,
            },
        );
        branches.insert(
            "test".to_string(),
            BranchRuleConfig {
                pattern: "^test$".to_string(),
                role: "integration".to_string(),
                protected: false,
                rebuildable: true,
                base: Some("main".to_string()),
            },
        );
        branches.insert(
            "release".to_string(),
            BranchRuleConfig {
                pattern: "^release/v?\\d+\\.\\d+(\\.\\d+)?$".to_string(),
                role: "release".to_string(),
                protected: true,
                rebuildable: false,
                base: Some("main".to_string()),
            },
        );
        branches.insert(
            "feat".to_string(),
            BranchRuleConfig {
                pattern: "^feat/.+$".to_string(),
                role: "feature".to_string(),
                protected: false,
                rebuildable: false,
                base: Some("main".to_string()),
            },
        );
        branches.insert(
            "hotfix".to_string(),
            BranchRuleConfig {
                pattern: "^hotfix/.+$".to_string(),
                role: "hotfix".to_string(),
                protected: false,
                rebuildable: false,
                base: Some("main".to_string()),
            },
        );
        branches.insert(
            "custom".to_string(),
            BranchRuleConfig {
                pattern: "^custom/[^/]+$".to_string(),
                role: "customer".to_string(),
                protected: false,
                rebuildable: false,
                base: Some("main".to_string()),
            },
        );

        Self {
            version: "1.0".to_string(),
            platform: PlatformConfig {
                platform_type: "auto".to_string(),
                host: None,
            },
            branches,
            flow_rules: FlowRulesConfig {
                deny: vec![
                    FlowDenyRule {
                        from: "integration".to_string(),
                        to: "production".to_string(),
                        reason: "严禁将 test 测试分支合并或拉取到生产主干".to_string(),
                    },
                    FlowDenyRule {
                        from: "integration".to_string(),
                        to: "release".to_string(),
                        reason: "严禁将 test 合入发版分支，请逐个合并验收通过的 feat 分支".to_string(),
                    },
                    FlowDenyRule {
                        from: "integration".to_string(),
                        to: "feature".to_string(),
                        reason: "严禁将 test 拉取或合入功能分支，以免混入他人未验收代码并污染后续上线".to_string(),
                    },
                    FlowDenyRule {
                        from: "integration".to_string(),
                        to: "hotfix".to_string(),
                        reason: "严禁将 test 拉取或合入热修复分支，请基于干净主干开发修复".to_string(),
                    },
                    FlowDenyRule {
                        from: "integration".to_string(),
                        to: "customer".to_string(),
                        reason: "严禁将 test 拉取或合入客户定制分支，请逐个合并或 Cherry-pick 目标功能".to_string(),
                    },
                    FlowDenyRule {
                        from: "integration".to_string(),
                        to: "other".to_string(),
                        reason: "严禁将 test 测试分支拉取或合并到其他本地分支，仅允许在 test 分支自身同步更新".to_string(),
                    },
                    FlowDenyRule {
                        from: "customer".to_string(),
                        to: "production".to_string(),
                        reason: "客户定制分支禁止直接合回标准主干，请使用 Cherry-pick 或开关化沉淀".to_string(),
                    },
                ],
            },
            hotfix_tracking: HotfixTrackingConfig {
                source_roles: vec!["hotfix".to_string()],
                must_sync_to_roles: vec![
                    "production".to_string(),
                    "release".to_string(),
                    "integration".to_string(),
                    "customer".to_string(),
                ],
            },
        }
    }
}

/// 读取仓库根目录的 .git-workflow.json，若不存在则返回内置默认配置及 is_default = true
pub fn load_workflow_config<P: AsRef<Path>>(repo_path: P) -> Result<(WorkflowConfig, bool), String> {
    let file_path = repo_path.as_ref().join(WORKFLOW_CONFIG_FILENAME);
    if !file_path.exists() {
        return Ok((WorkflowConfig::default(), true));
    }
    let content = fs::read_to_string(&file_path)
        .map_err(|e| format!("读取 {} 失败: {}", WORKFLOW_CONFIG_FILENAME, e))?;
    let parsed: WorkflowConfig = serde_json::from_str(&content)
        .map_err(|e| format!("解析 {} 失败: {}", WORKFLOW_CONFIG_FILENAME, e))?;
    Ok((parsed, false))
}

/// 将规则配置写入仓库根目录 .git-workflow.json
pub fn save_workflow_config<P: AsRef<Path>>(
    repo_path: P,
    config: &WorkflowConfig,
) -> Result<String, String> {
    let file_path = repo_path.as_ref().join(WORKFLOW_CONFIG_FILENAME);
    let content = serde_json::to_string_pretty(config)
        .map_err(|e| format!("序列化 {} 失败: {}", WORKFLOW_CONFIG_FILENAME, e))?;
    fs::write(&file_path, format!("{}\n", content))
        .map_err(|e| format!("写入 {} 失败: {}", WORKFLOW_CONFIG_FILENAME, e))?;
    Ok(file_path.to_string_lossy().into_owned())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncWorkflowConfigItem {
    pub repo_path: String,
    pub ok: bool,
    pub message: String,
}

/// 将指定规则配置批量同步写入多个目标仓库根目录
pub fn sync_workflow_config_to_repos(
    config: &WorkflowConfig,
    target_repos: &[String],
) -> Vec<SyncWorkflowConfigItem> {
    target_repos
        .iter()
        .map(|repo| match save_workflow_config(repo, config) {
            Ok(p) => SyncWorkflowConfigItem {
                repo_path: repo.clone(),
                ok: true,
                message: format!("已更新 {}", p),
            },
            Err(e) => SyncWorkflowConfigItem {
                repo_path: repo.clone(),
                ok: false,
                message: e,
            },
        })
        .collect()
}
