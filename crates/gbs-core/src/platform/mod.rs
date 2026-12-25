pub mod github;
pub mod gitlab;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;
use url::Url;

const APP_IDENTIFIER: &str = "com.gitbranchstudio.app";
const KEYRING_SERVICE: &str = "git-branch-studio";
const ACCOUNTS_FILENAME: &str = "platform_accounts.json";

/// 解析与 Tauri 桌面端一致的跨平台数据目录，实现桌面端与 CLI/MCP 插件共享账号配置
pub fn default_data_dir() -> Result<PathBuf, String> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let p = PathBuf::from(appdata).join(APP_IDENTIFIER);
            return Ok(p);
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            return Ok(PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join(APP_IDENTIFIER));
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
            if !xdg.trim().is_empty() {
                return Ok(PathBuf::from(xdg).join(APP_IDENTIFIER));
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            return Ok(PathBuf::from(home)
                .join(".local")
                .join("share")
                .join(APP_IDENTIFIER));
        }
    }
    Err("无法解析系统应用数据目录，请通过 --data-dir 参数显式指定".to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformAccount {
    pub id: String,
    pub name: String,
    /// "gitlab" | "github"
    pub platform_type: String,
    /// 例如 "https://git.company.com" 或 "https://github.com"
    pub host: String,
    pub username: Option<String>,
    #[serde(default)]
    pub insecure_tls: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAccountPayload {
    pub id: Option<String>,
    pub name: String,
    pub platform_type: String,
    pub host: String,
    pub token: Option<String>,
    #[serde(default)]
    pub insecure_tls: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteRepoIdentity {
    pub host: String,
    pub base_url: String,
    pub project_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeRequestInfo {
    pub id: u64,
    pub number: u64,
    pub title: String,
    pub state: String,
    pub source_branch: String,
    pub target_branch: String,
    pub web_url: String,
    pub author: String,
    pub draft: bool,
    pub pipeline_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMrRequest {
    pub source_branch: String,
    pub target_branch: String,
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub remove_source_branch: bool,
    #[serde(default = "default_true")]
    pub push_source_first: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteMrSyncResult {
    pub matched_account: Option<PlatformAccount>,
    pub remote_identity: Option<RemoteRepoIdentity>,
    pub merge_requests: Vec<MergeRequestInfo>,
    pub warning: Option<String>,
}

pub fn normalize_host_url(raw: &str, platform_type: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let effective = if trimmed.is_empty() {
        if platform_type == "github" {
            "https://github.com".to_string()
        } else {
            return Err("请输入平台服务器地址（例如 https://git.company.com）".to_string());
        }
    } else if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        format!("https://{}", trimmed)
    } else {
        trimmed.to_string()
    };

    let parsed = Url::parse(&effective).map_err(|e| format!("平台地址格式无效: {}", e))?;
    let host = parsed
        .host_str()
        .ok_or_else(|| "平台地址缺少域名".to_string())?;
    let port_part = parsed.port().map(|p| format!(":{}", p)).unwrap_or_default();
    Ok(format!("{}://{}{}", parsed.scheme(), host.to_lowercase(), port_part))
}

pub fn extract_host_domain(url_str: &str) -> Option<String> {
    Url::parse(url_str)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_lowercase()))
}

/// 解析 SSH 或 HTTPS Git remote URL，提取域名与 project_path
pub fn parse_remote_url(raw_url: &str) -> Option<RemoteRepoIdentity> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return None;
    }

    // 1. HTTPS / HTTP / ssh:// URL
    if trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("ssh://")
    {
        let parsed = Url::parse(trimmed).ok()?;
        let host = parsed.host_str()?.to_lowercase();
        let scheme = if parsed.scheme() == "http" { "http" } else { "https" };
        let port_part = if parsed.scheme() != "ssh" {
            parsed.port().map(|p| format!(":{}", p)).unwrap_or_default()
        } else {
            String::new()
        };
        let path = parsed
            .path()
            .trim_start_matches('/')
            .trim_end_matches('/')
            .trim_end_matches(".git")
            .to_string();
        if path.is_empty() {
            return None;
        }
        return Some(RemoteRepoIdentity {
            base_url: format!("{}://{}{}", scheme, host, port_part),
            host,
            project_path: path,
        });
    }

    // 2. SCP 风格 SSH: git@git.company.com:group/sub/repo.git
    if let Some((left, right)) = trimmed.split_once(':') {
        let host = left.split('@').next_back()?.trim().to_lowercase();
        let path = right
            .trim_start_matches('/')
            .trim_end_matches('/')
            .trim_end_matches(".git")
            .to_string();
        if host.is_empty() || path.is_empty() {
            return None;
        }
        return Some(RemoteRepoIdentity {
            base_url: format!("https://{}", host),
            host,
            project_path: path,
        });
    }

    None
}

pub fn build_http_client(insecure_tls: bool) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(20))
        .danger_accept_invalid_certs(insecure_tls)
        .user_agent("git-branch-studio/0.1")
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))
}

fn accounts_file_path(data_dir: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(data_dir).map_err(|e| format!("创建应用数据目录失败: {}", e))?;
    Ok(data_dir.join(ACCOUNTS_FILENAME))
}

pub fn load_accounts(data_dir: &Path) -> Result<Vec<PlatformAccount>, String> {
    let path = accounts_file_path(data_dir)?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let content = std::fs::read_to_string(&path)
        .map_err(|e| format!("读取平台账号配置失败: {}", e))?;
    serde_json::from_str(&content).map_err(|e| format!("解析平台账号配置失败: {}", e))
}

fn save_accounts_list(data_dir: &Path, list: &[PlatformAccount]) -> Result<(), String> {
    let path = accounts_file_path(data_dir)?;
    let json = serde_json::to_string_pretty(list)
        .map_err(|e| format!("序列化平台账号配置失败: {}", e))?;
    std::fs::write(&path, format!("{}\n", json))
        .map_err(|e| format!("写入平台账号配置失败: {}", e))
}

pub fn store_token(account_id: &str, token: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, account_id)
        .map_err(|e| format!("访问系统凭据管理器失败: {}", e))?;
    entry
        .set_password(token.trim())
        .map_err(|e| format!("保存 Token 到系统凭据管理器失败: {}", e))
}

pub fn load_token(account_id: &str) -> Result<String, String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, account_id)
        .map_err(|e| format!("访问系统凭据管理器失败: {}", e))?;
    entry
        .get_password()
        .map_err(|e| format!("未能读取该账号的 Token（请重新保存凭据）: {}", e))
}

pub fn delete_token(account_id: &str) {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, account_id) {
        let _ = entry.delete_credential();
    }
}

pub async fn verify_account_credentials(
    account: &PlatformAccount,
    token: &str,
) -> Result<String, String> {
    match account.platform_type.as_str() {
        "gitlab" => gitlab::verify_token(&account.host, token, account.insecure_tls).await,
        "github" => github::verify_token(&account.host, token, account.insecure_tls).await,
        other => Err(format!("不支持的平台类型: {}", other)),
    }
}

pub async fn save_account(
    data_dir: &Path,
    payload: SaveAccountPayload,
) -> Result<PlatformAccount, String> {
    let platform_type = payload.platform_type.trim().to_lowercase();
    if platform_type != "gitlab" && platform_type != "github" {
        return Err("平台类型仅支持 gitlab 或 github".to_string());
    }

    let normalized_host = normalize_host_url(&payload.host, &platform_type)?;
    let mut accounts = load_accounts(data_dir)?;

    let account_id = payload.id.unwrap_or_else(|| {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        format!("{}-{}", platform_type, ts)
    });

    let token_to_use = match payload.token.as_deref().map(str::trim) {
        Some(t) if !t.is_empty() => {
            store_token(&account_id, t)?;
            t.to_string()
        }
        _ => load_token(&account_id)?,
    };

    let mut account = PlatformAccount {
        id: account_id.clone(),
        name: if payload.name.trim().is_empty() {
            normalized_host.clone()
        } else {
            payload.name.trim().to_string()
        },
        platform_type,
        host: normalized_host,
        username: None,
        insecure_tls: payload.insecure_tls,
    };

    // 自动验证一次连通性并获取用户名（失败则返回错误阻止保存无效配置）
    let username = verify_account_credentials(&account, &token_to_use).await?;
    account.username = Some(username);

    if let Some(existing) = accounts.iter_mut().find(|a| a.id == account.id) {
        *existing = account.clone();
    } else {
        accounts.push(account.clone());
    }

    save_accounts_list(data_dir, &accounts)?;
    Ok(account)
}

pub fn remove_account(data_dir: &Path, account_id: &str) -> Result<(), String> {
    let mut accounts = load_accounts(data_dir)?;
    accounts.retain(|a| a.id != account_id);
    save_accounts_list(data_dir, &accounts)?;
    delete_token(account_id);
    Ok(())
}

/// 卸载或重置客户端时清除全部平台账号与系统凭据管理器 Token
pub fn clear_all_accounts(data_dir: &Path) -> Result<usize, String> {
    let accounts = load_accounts(data_dir).unwrap_or_default();
    let count = accounts.len();
    for acc in &accounts {
        delete_token(&acc.id);
    }
    if let Ok(path) = accounts_file_path(data_dir) {
        if path.exists() {
            let _ = std::fs::remove_file(path);
        }
    }
    Ok(count)
}

pub fn match_account_for_remote<'a>(
    accounts: &'a [PlatformAccount],
    remote_identity: &RemoteRepoIdentity,
) -> Option<&'a PlatformAccount> {
    accounts.iter().find(|acc| {
        extract_host_domain(&acc.host)
            .map(|d| d == remote_identity.host)
            .unwrap_or(false)
    })
}

pub async fn fetch_repo_merge_requests(
    data_dir: &Path,
    remote_url: Option<&str>,
) -> Result<RemoteMrSyncResult, String> {
    let Some(url) = remote_url else {
        return Ok(RemoteMrSyncResult {
            matched_account: None,
            remote_identity: None,
            merge_requests: Vec::new(),
            warning: Some("当前仓库未配置 origin 远端地址".to_string()),
        });
    };

    let Some(identity) = parse_remote_url(url) else {
        return Ok(RemoteMrSyncResult {
            matched_account: None,
            remote_identity: None,
            merge_requests: Vec::new(),
            warning: Some(format!("无法解析远端仓库地址: {}", url)),
        });
    };

    let accounts = load_accounts(data_dir)?;
    let Some(account) = match_account_for_remote(&accounts, &identity).cloned() else {
        return Ok(RemoteMrSyncResult {
            matched_account: None,
            remote_identity: Some(identity),
            merge_requests: Vec::new(),
            warning: None,
        });
    };

    let token = match load_token(&account.id) {
        Ok(t) => t,
        Err(e) => {
            return Ok(RemoteMrSyncResult {
                matched_account: Some(account),
                remote_identity: Some(identity),
                merge_requests: Vec::new(),
                warning: Some(e),
            });
        }
    };

    let mrs = match account.platform_type.as_str() {
        "gitlab" => {
            gitlab::list_open_mrs(&account.host, &identity.project_path, &token, account.insecure_tls)
                .await?
        }
        "github" => {
            github::list_open_prs(&account.host, &identity.project_path, &token, account.insecure_tls)
                .await?
        }
        _ => Vec::new(),
    };

    Ok(RemoteMrSyncResult {
        matched_account: Some(account),
        remote_identity: Some(identity),
        merge_requests: mrs,
        warning: None,
    })
}

pub async fn create_remote_mr(
    data_dir: &Path,
    repo_path: &Path,
    remote_url: &str,
    req: &CreateMrRequest,
) -> Result<MergeRequestInfo, String> {
    let identity = parse_remote_url(remote_url)
        .ok_or_else(|| format!("无法解析 origin 远端地址: {}", remote_url))?;
    let accounts = load_accounts(data_dir)?;
    let account = match_account_for_remote(&accounts, &identity)
        .cloned()
        .ok_or_else(|| {
            format!(
                "未找到域名 `{}` 对应的平台账号，请先在右上角「平台账号」中配置 Token。",
                identity.host
            )
        })?;
    let token = load_token(&account.id)?;

    if req.push_source_first {
        crate::git::operations::push_branch(repo_path, &req.source_branch, false).await?;
    }

    match account.platform_type.as_str() {
        "gitlab" => {
            gitlab::create_mr(
                &account.host,
                &identity.project_path,
                &token,
                account.insecure_tls,
                req,
            )
            .await
        }
        "github" => {
            github::create_pr(
                &account.host,
                &identity.project_path,
                &token,
                account.insecure_tls,
                req,
            )
            .await
        }
        other => Err(format!("不支持的平台类型: {}", other)),
    }
}

pub async fn merge_remote_mr(
    data_dir: &Path,
    remote_url: &str,
    mr_number: u64,
    merge_method: &str,
    remove_source_branch: bool,
) -> Result<String, String> {
    let identity = parse_remote_url(remote_url)
        .ok_or_else(|| format!("无法解析 origin 远端地址: {}", remote_url))?;
    let accounts = load_accounts(data_dir)?;
    let account = match_account_for_remote(&accounts, &identity)
        .cloned()
        .ok_or_else(|| {
            format!(
                "未找到域名 `{}` 对应的平台账号，请先配置 Token。",
                identity.host
            )
        })?;
    let token = load_token(&account.id)?;

    match account.platform_type.as_str() {
        "gitlab" => {
            gitlab::merge_mr(
                &account.host,
                &identity.project_path,
                &token,
                account.insecure_tls,
                mr_number,
                merge_method == "squash",
                remove_source_branch,
            )
            .await
        }
        "github" => {
            github::merge_pr(
                &account.host,
                &identity.project_path,
                &token,
                account.insecure_tls,
                mr_number,
                merge_method,
            )
            .await
        }
        other => Err(format!("不支持的平台类型: {}", other)),
    }
}

pub async fn publish_remote_release(
    data_dir: &Path,
    remote_url: &str,
    tag_name: &str,
    title: &str,
    body: &str,
    prerelease: bool,
) -> Result<String, String> {
    let identity = parse_remote_url(remote_url)
        .ok_or_else(|| format!("无法解析 origin 远端地址: {}", remote_url))?;
    let accounts = load_accounts(data_dir)?;
    let account = match_account_for_remote(&accounts, &identity)
        .cloned()
        .ok_or_else(|| {
            format!(
                "未找到域名 `{}` 对应的平台账号，请先配置 Token。",
                identity.host
            )
        })?;
    let token = load_token(&account.id)?;

    match account.platform_type.as_str() {
        "gitlab" => {
            gitlab::create_release(
                &account.host,
                &identity.project_path,
                &token,
                account.insecure_tls,
                tag_name,
                title,
                body,
            )
            .await
        }
        "github" => {
            github::create_release(
                &account.host,
                &identity.project_path,
                &token,
                account.insecure_tls,
                tag_name,
                title,
                body,
                prerelease,
            )
            .await
        }
        other => Err(format!("不支持的平台类型: {}", other)),
    }
}
