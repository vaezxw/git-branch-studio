use crate::platform::{build_http_client, CreateMrRequest, MergeRequestInfo};
use serde::Deserialize;

#[derive(Deserialize)]
struct GitLabUser {
    username: String,
}

#[derive(Deserialize)]
struct GitLabAuthor {
    username: String,
    name: Option<String>,
}

#[derive(Deserialize)]
struct GitLabPipeline {
    status: String,
}

#[derive(Deserialize)]
struct GitLabMr {
    id: u64,
    iid: u64,
    title: String,
    state: String,
    source_branch: String,
    target_branch: String,
    web_url: String,
    author: GitLabAuthor,
    #[serde(default)]
    draft: bool,
    head_pipeline: Option<GitLabPipeline>,
}

fn encode_project_path(project_path: &str) -> String {
    url::form_urlencoded::byte_serialize(project_path.as_bytes()).collect()
}

fn map_mr(item: GitLabMr) -> MergeRequestInfo {
    MergeRequestInfo {
        id: item.id,
        number: item.iid,
        title: item.title,
        state: item.state,
        source_branch: item.source_branch,
        target_branch: item.target_branch,
        web_url: item.web_url,
        author: item.author.name.unwrap_or(item.author.username),
        draft: item.draft,
        pipeline_status: item.head_pipeline.map(|p| p.status),
    }
}

pub async fn verify_token(
    base_url: &str,
    token: &str,
    insecure_tls: bool,
) -> Result<String, String> {
    let client = build_http_client(insecure_tls)?;
    let url = format!("{}/api/v4/user", base_url.trim_end_matches('/'));
    let resp = client
        .get(&url)
        .header("PRIVATE-TOKEN", token)
        .send()
        .await
        .map_err(|e| format!("连接 GitLab 失败: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("GitLab Token 验证失败 ({}): {}", status, body));
    }

    let user: GitLabUser = resp
        .json()
        .await
        .map_err(|e| format!("解析 GitLab 用户信息失败: {}", e))?;
    Ok(user.username)
}

pub async fn list_open_mrs(
    base_url: &str,
    project_path: &str,
    token: &str,
    insecure_tls: bool,
) -> Result<Vec<MergeRequestInfo>, String> {
    let client = build_http_client(insecure_tls)?;
    let encoded = encode_project_path(project_path);
    let url = format!(
        "{}/api/v4/projects/{}/merge_requests?state=opened&per_page=50",
        base_url.trim_end_matches('/'),
        encoded
    );

    let resp = client
        .get(&url)
        .header("PRIVATE-TOKEN", token)
        .send()
        .await
        .map_err(|e| format!("拉取 GitLab MR 失败: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("拉取 GitLab MR 失败 ({}): {}", status, body));
    }

    let list: Vec<GitLabMr> = resp
        .json()
        .await
        .map_err(|e| format!("解析 GitLab MR 列表失败: {}", e))?;
    Ok(list.into_iter().map(map_mr).collect())
}

pub async fn create_mr(
    base_url: &str,
    project_path: &str,
    token: &str,
    insecure_tls: bool,
    req: &CreateMrRequest,
) -> Result<MergeRequestInfo, String> {
    let client = build_http_client(insecure_tls)?;
    let encoded = encode_project_path(project_path);
    let url = format!(
        "{}/api/v4/projects/{}/merge_requests",
        base_url.trim_end_matches('/'),
        encoded
    );

    let payload = serde_json::json!({
        "source_branch": req.source_branch,
        "target_branch": req.target_branch,
        "title": req.title,
        "description": req.description,
        "remove_source_branch": req.remove_source_branch,
    });

    let resp = client
        .post(&url)
        .header("PRIVATE-TOKEN", token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("创建 GitLab MR 请求失败: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("创建 GitLab MR 失败 ({}): {}", status, body));
    }

    let mr: GitLabMr = resp
        .json()
        .await
        .map_err(|e| format!("解析 GitLab MR 响应失败: {}", e))?;
    Ok(map_mr(mr))
}

pub async fn merge_mr(
    base_url: &str,
    project_path: &str,
    token: &str,
    insecure_tls: bool,
    mr_iid: u64,
    squash: bool,
    remove_source_branch: bool,
) -> Result<String, String> {
    let client = build_http_client(insecure_tls)?;
    let encoded = encode_project_path(project_path);
    let url = format!(
        "{}/api/v4/projects/{}/merge_requests/{}/merge",
        base_url.trim_end_matches('/'),
        encoded,
        mr_iid
    );

    let resp = client
        .put(&url)
        .header("PRIVATE-TOKEN", token)
        .json(&serde_json::json!({
            "squash": squash,
            "should_remove_source_branch": remove_source_branch,
        }))
        .send()
        .await
        .map_err(|e| format!("合并 GitLab MR !{} 请求失败: {}", mr_iid, e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("合并 GitLab MR !{} 失败 ({}): {}", mr_iid, status, body));
    }

    Ok(format!("已成功合并 GitLab MR !{}", mr_iid))
}

#[derive(Deserialize)]
struct GitLabReleaseResp {
    #[serde(rename = "_links")]
    links: Option<GitLabReleaseLinks>,
}

#[derive(Deserialize)]
struct GitLabReleaseLinks {
    #[serde(rename = "self")]
    self_url: Option<String>,
}

pub async fn create_release(
    base_url: &str,
    project_path: &str,
    token: &str,
    insecure_tls: bool,
    tag_name: &str,
    title: &str,
    body: &str,
) -> Result<String, String> {
    let client = build_http_client(insecure_tls)?;
    let encoded = encode_project_path(project_path);
    let url = format!(
        "{}/api/v4/projects/{}/releases",
        base_url.trim_end_matches('/'),
        encoded
    );

    let resp = client
        .post(&url)
        .header("PRIVATE-TOKEN", token)
        .json(&serde_json::json!({
            "tag_name": tag_name,
            "name": title,
            "description": body,
        }))
        .send()
        .await
        .map_err(|e| format!("发布 GitLab Release 失败: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!("发布 GitLab Release 失败 ({}): {}", status, err_body));
    }

    let created: GitLabReleaseResp = resp.json().await.unwrap_or(GitLabReleaseResp { links: None });
    Ok(created
        .links
        .and_then(|l| l.self_url)
        .unwrap_or_else(|| format!("{}/{}/-/releases/{}", base_url.trim_end_matches('/'), project_path, tag_name)))
}
