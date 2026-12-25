use crate::platform::{build_http_client, CreateMrRequest, MergeRequestInfo};
use serde::Deserialize;

#[derive(Deserialize)]
struct GitHubUser {
    login: String,
}

#[derive(Deserialize)]
struct GitHubRef {
    #[serde(rename = "ref")]
    branch_ref: String,
}

#[derive(Deserialize)]
struct GitHubPr {
    id: u64,
    number: u64,
    title: String,
    state: String,
    html_url: String,
    #[serde(default)]
    draft: bool,
    user: GitHubUser,
    head: GitHubRef,
    base: GitHubRef,
}

fn api_base_url(host: &str) -> String {
    let trimmed = host.trim_end_matches('/');
    if trimmed == "https://github.com" || trimmed == "http://github.com" {
        "https://api.github.com".to_string()
    } else {
        format!("{}/api/v3", trimmed)
    }
}

fn map_pr(item: GitHubPr) -> MergeRequestInfo {
    MergeRequestInfo {
        id: item.id,
        number: item.number,
        title: item.title,
        state: item.state,
        source_branch: item.head.branch_ref,
        target_branch: item.base.branch_ref,
        web_url: item.html_url,
        author: item.user.login,
        draft: item.draft,
        pipeline_status: None,
    }
}

pub async fn verify_token(
    host: &str,
    token: &str,
    insecure_tls: bool,
) -> Result<String, String> {
    let client = build_http_client(insecure_tls)?;
    let url = format!("{}/user", api_base_url(host));
    let resp = client
        .get(&url)
        .header("Authorization", format!("Bearer {}", token))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("连接 GitHub 失败: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("GitHub Token 验证失败 ({}): {}", status, body));
    }

    let user: GitHubUser = resp
        .json()
        .await
        .map_err(|e| format!("解析 GitHub 用户信息失败: {}", e))?;
    Ok(user.login)
}

pub async fn list_open_prs(
    host: &str,
    project_path: &str,
    token: &str,
    insecure_tls: bool,
) -> Result<Vec<MergeRequestInfo>, String> {
    let client = build_http_client(insecure_tls)?;
    let url = format!(
        "{}/repos/{}/pulls?state=open&per_page=50",
        api_base_url(host),
        project_path.trim_matches('/')
    );

    let resp = client
        .get(&url)
        .header("Authorization", format!("Bearer {}", token))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("拉取 GitHub PR 失败: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("拉取 GitHub PR 失败 ({}): {}", status, body));
    }

    let list: Vec<GitHubPr> = resp
        .json()
        .await
        .map_err(|e| format!("解析 GitHub PR 列表失败: {}", e))?;
    Ok(list.into_iter().map(map_pr).collect())
}

pub async fn create_pr(
    host: &str,
    project_path: &str,
    token: &str,
    insecure_tls: bool,
    req: &CreateMrRequest,
) -> Result<MergeRequestInfo, String> {
    let client = build_http_client(insecure_tls)?;
    let url = format!(
        "{}/repos/{}/pulls",
        api_base_url(host),
        project_path.trim_matches('/')
    );

    let payload = serde_json::json!({
        "title": req.title,
        "head": req.source_branch,
        "base": req.target_branch,
        "body": req.description,
    });

    let resp = client
        .post(&url)
        .header("Authorization", format!("Bearer {}", token))
        .header("Accept", "application/vnd.github+json")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("创建 GitHub PR 请求失败: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("创建 GitHub PR 失败 ({}): {}", status, body));
    }

    let pr: GitHubPr = resp
        .json()
        .await
        .map_err(|e| format!("解析 GitHub PR 响应失败: {}", e))?;
    Ok(map_pr(pr))
}

pub async fn merge_pr(
    host: &str,
    project_path: &str,
    token: &str,
    insecure_tls: bool,
    pr_number: u64,
    merge_method: &str,
) -> Result<String, String> {
    let client = build_http_client(insecure_tls)?;
    let url = format!(
        "{}/repos/{}/pulls/{}/merge",
        api_base_url(host),
        project_path.trim_matches('/'),
        pr_number
    );

    let method = match merge_method {
        "squash" | "rebase" => merge_method,
        _ => "merge",
    };

    let resp = client
        .put(&url)
        .header("Authorization", format!("Bearer {}", token))
        .header("Accept", "application/vnd.github+json")
        .json(&serde_json::json!({ "merge_method": method }))
        .send()
        .await
        .map_err(|e| format!("合并 GitHub PR #{} 请求失败: {}", pr_number, e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("合并 GitHub PR #{} 失败 ({}): {}", pr_number, status, body));
    }

    Ok(format!("已成功合并 GitHub PR #{} ({})", pr_number, method))
}

#[derive(Deserialize)]
struct GitHubReleaseResp {
    html_url: String,
}

pub async fn create_release(
    host: &str,
    project_path: &str,
    token: &str,
    insecure_tls: bool,
    tag_name: &str,
    title: &str,
    body: &str,
    prerelease: bool,
) -> Result<String, String> {
    let client = build_http_client(insecure_tls)?;
    let url = format!(
        "{}/repos/{}/releases",
        api_base_url(host),
        project_path.trim_matches('/')
    );

    let resp = client
        .post(&url)
        .header("Authorization", format!("Bearer {}", token))
        .header("Accept", "application/vnd.github+json")
        .json(&serde_json::json!({
            "tag_name": tag_name,
            "name": title,
            "body": body,
            "prerelease": prerelease,
            "draft": false
        }))
        .send()
        .await
        .map_err(|e| format!("发布 GitHub Release 失败: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!("发布 GitHub Release 失败 ({}): {}", status, err_body));
    }

    let created: GitHubReleaseResp = resp
        .json()
        .await
        .map_err(|e| format!("解析 GitHub Release 响应失败: {}", e))?;
    Ok(created.html_url)
}
