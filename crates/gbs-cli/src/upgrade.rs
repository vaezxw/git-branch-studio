use crate::setup::{self, SetupOptions};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

const GITHUB_PLUGINS_MANIFEST_URL: &str =
    "https://github.com/vaezxw/git-branch-studio/releases/latest/download/plugins.json";
const GITHUB_LATEST_WEB_URL: &str =
    "https://github.com/vaezxw/git-branch-studio/releases/latest";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifestAsset {
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub size: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginReleaseManifest {
    pub tag: String,
    #[serde(default)]
    pub release_url: String,
    #[serde(default)]
    pub assets: HashMap<String, PluginManifestAsset>,
}

/// 解析语义化版本三元组 (major, minor, patch)
pub fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches('v').split('-').next()?;
    let mut parts = cleaned.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(remote_tag: &str, current_version: &str) -> bool {
    match (parse_semver_tuple(remote_tag), parse_semver_tuple(current_version)) {
        (Some(r), Some(c)) => r > c,
        _ => false,
    }
}

/// 返回当前系统架构在 GitHub Release 中对应的 gbs 二进制资产名
pub fn current_platform_asset_name() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "gbs-win32-x64.exe"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "gbs-darwin-arm64"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "gbs-darwin-x64"
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "gbs-linux-x64"
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64")
    )))]
    {
        "gbs"
    }
}

/// 将新二进制安全替换到目标可执行路径（兼容 Windows 正在运行 exe 的重命名热替换）
pub fn replace_executable_safe(new_file: &Path, target_exe: &Path) -> Result<(), String> {
    if let Some(parent) = target_exe.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("创建目标目录 `{}` 失败: {}", parent.display(), e))?;
    }

    let backup_old = target_exe.with_extension(if cfg!(target_os = "windows") {
        "exe.old"
    } else {
        "old"
    });
    if backup_old.exists() {
        let _ = std::fs::remove_file(&backup_old);
    }

    if target_exe.exists() {
        std::fs::rename(target_exe, &backup_old).map_err(|e| {
            format!(
                "无法移走旧版本文件 `{}`（可能被进程锁定）: {}",
                target_exe.display(),
                e
            )
        })?;
    }

    if let Err(copy_err) = std::fs::copy(new_file, target_exe) {
        if backup_old.exists() && !target_exe.exists() {
            let _ = std::fs::rename(&backup_old, target_exe);
        }
        return Err(format!("写入新版可执行文件失败: {}", copy_err));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(target_exe, std::fs::Permissions::from_mode(0o755));
    }

    let _ = std::fs::remove_file(&backup_old);
    Ok(())
}

/// 优先走 GitHub Release 直链清单（不受 api.github.com 60次/小时匿名限流影响），缺省时回退网页 302 跳转解析
pub async fn fetch_latest_release() -> Result<PluginReleaseManifest, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent(format!("git-branch-studio-cli/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    if let Ok(resp) = client.get(GITHUB_PLUGINS_MANIFEST_URL).send().await {
        if resp.status().is_success() {
            if let Ok(manifest) = resp.json::<PluginReleaseManifest>().await {
                if !manifest.tag.trim().is_empty() {
                    return Ok(manifest);
                }
            }
        }
    }

    // 兼容未上传 plugins.json 的早期 Release：通过 /releases/latest 重定向提取 tag
    let no_redirect = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(format!("git-branch-studio-cli/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    let resp = no_redirect
        .get(GITHUB_LATEST_WEB_URL)
        .send()
        .await
        .map_err(|e| format!("请求 GitHub Releases 失败: {}", e))?;

    let tag = if let Some(loc) = resp.headers().get("location").and_then(|v| v.to_str().ok()) {
        loc.trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or("")
            .to_string()
    } else {
        resp.url()
            .path_segments()
            .and_then(|mut s| s.next_back())
            .unwrap_or("")
            .to_string()
    };

    if tag.is_empty() || tag == "latest" {
        return Err(format!(
            "未能解析 GitHub 最新版本标签（HTTP {}）",
            resp.status()
        ));
    }

    let asset_name = current_platform_asset_name().to_string();
    let mut assets = HashMap::new();
    assets.insert(
        asset_name.clone(),
        PluginManifestAsset {
            name: asset_name.clone(),
            url: format!(
                "https://github.com/vaezxw/git-branch-studio/releases/download/{}/{}",
                tag, asset_name
            ),
            size: 0,
        },
    );

    Ok(PluginReleaseManifest {
        release_url: format!(
            "https://github.com/vaezxw/git-branch-studio/releases/tag/{}",
            tag
        ),
        tag,
        assets,
    })
}

pub async fn run_upgrade(check_only: bool, force: bool, sync_plugins: bool) -> Result<(), String> {
    let current = env!("CARGO_PKG_VERSION");
    println!("当前 gbs 版本：v{}", current);
    println!("正在从 GitHub Releases 检查最新版本...");

    let release = fetch_latest_release().await?;
    let newer = is_newer_version(&release.tag, current);
    let release_page = if release.release_url.is_empty() {
        format!(
            "https://github.com/vaezxw/git-branch-studio/releases/tag/{}",
            release.tag
        )
    } else {
        release.release_url.clone()
    };

    println!("远端最新版本：{}（{}）", release.tag, release_page);

    if !newer && !force {
        println!("[OK] 当前已是最新版本，无需升级。");
        return Ok(());
    }

    let expected_asset = current_platform_asset_name();
    let asset = release
        .assets
        .get(expected_asset)
        .cloned()
        .unwrap_or_else(|| PluginManifestAsset {
            name: expected_asset.to_string(),
            url: format!(
                "https://github.com/vaezxw/git-branch-studio/releases/download/{}/{}",
                release.tag, expected_asset
            ),
            size: 0,
        });

    if check_only {
        let size_note = if asset.size > 0 {
            format!("（{:.2} MB）", asset.size as f64 / (1024.0 * 1024.0))
        } else {
            String::new()
        };
        println!(
            "[NEW] 发现可升级版本 {}，匹配资产 `{}`{}。运行 `gbs upgrade` 即可一键完成更新。",
            release.tag, asset.name, size_note
        );
        return Ok(());
    }

    println!("正在下载 {} ...", asset.name);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent(format!("git-branch-studio-cli/{}", current))
        .build()
        .map_err(|e| format!("初始化下载客户端失败: {}", e))?;

    let resp = client
        .get(&asset.url)
        .send()
        .await
        .map_err(|e| format!("下载更新包失败: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "下载 `{}` 返回状态码 {}（可能该版本的 CI 资产尚在构建上传中，请稍后重试）。",
            asset.name,
            resp.status()
        ));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取更新包数据失败: {}", e))?;

    let tmp_path: PathBuf = std::env::temp_dir().join(format!(
        "gbs-upgrade-{}-{}",
        std::process::id(),
        asset.name
    ));
    std::fs::write(&tmp_path, &bytes)
        .map_err(|e| format!("写入临时更新包 `{}` 失败: {}", tmp_path.display(), e))?;

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("获取当前程序路径失败: {}", e))?;
    let replace_res = replace_executable_safe(&tmp_path, &current_exe);
    let _ = std::fs::remove_file(&tmp_path);
    replace_res?;

    println!("[OK] 已将 `{}` 更新至 {}", current_exe.display(), release.tag);

    if sync_plugins {
        let status = std::process::Command::new(&current_exe)
            .arg("setup")
            .status();
        match status {
            Ok(s) if s.success() => {
                println!("[OK] 已同步更新本机已接入 AI 平台的插件配置与内置引擎。");
            }
            _ => {
                let _ = setup::run_setup(&SetupOptions {
                    platforms: None,
                    repo_path: None,
                    dry_run: false,
                    register_protocol: false,
                });
            }
        }
    }

    Ok(())
}
