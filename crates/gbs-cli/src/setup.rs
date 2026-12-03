use std::path::{Path, PathBuf};

const EMBEDDED_SKILL_MD: &str =
    include_str!("../../../plugins/shared/skills/git-branch-studio/SKILL.md");
const EMBEDDED_ANTIGRAVITY_PLUGIN_JSON: &str =
    include_str!("../../../plugins/antigravity/plugin.json");
const EMBEDDED_ANTIGRAVITY_AGENTS_MD: &str =
    include_str!("../../../plugins/antigravity/rules/AGENTS.md");
const EMBEDDED_ANTIGRAVITY_LOGO_SVG: &str =
    include_str!("../../../plugins/antigravity/assets/logo.svg");
const EMBEDDED_CURSOR_RULE_MDC: &str =
    include_str!("../../../plugins/cursor/rules/git-branch-studio.mdc");
const EMBEDDED_CURSOR_PLUGIN_JSON: &str =
    include_str!("../../../plugins/cursor/.cursor-plugin/plugin.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetPlatform {
    Antigravity,
    Cursor,
    Codex,
    WorkBuddy,
}

impl TargetPlatform {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Antigravity => "antigravity",
            Self::Cursor => "cursor",
            Self::Codex => "codex",
            Self::WorkBuddy => "workbuddy",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::Antigravity => "Antigravity (反重力)",
            Self::Cursor => "Cursor",
            Self::Codex => "OpenAI Codex",
            Self::WorkBuddy => "WorkBuddy / CodeBuddy",
        }
    }

    pub fn from_name(raw: &str) -> Result<Vec<Self>, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "all" => Ok(vec![
                Self::Antigravity,
                Self::Cursor,
                Self::Codex,
                Self::WorkBuddy,
            ]),
            "antigravity" | "agy" => Ok(vec![Self::Antigravity]),
            "cursor" => Ok(vec![Self::Cursor]),
            "codex" | "openai-codex" => Ok(vec![Self::Codex]),
            "workbuddy" | "workerbuddy" | "codebuddy" => Ok(vec![Self::WorkBuddy]),
            other => Err(format!(
                "不支持的目标平台 `{}`，可选值：all, antigravity, cursor, codex, workbuddy",
                other
            )),
        }
    }
}

#[derive(Debug, Clone)]
pub struct SetupOptions {
    pub platforms: Option<Vec<TargetPlatform>>,
    pub repo_path: Option<PathBuf>,
    pub dry_run: bool,
    pub register_protocol: bool,
}

#[derive(Debug, Clone)]
pub struct SetupOutcome {
    pub platform: TargetPlatform,
    pub installed: bool,
    pub details: Vec<String>,
}

pub fn user_home_dir() -> Result<PathBuf, String> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(profile) = std::env::var("USERPROFILE") {
            if !profile.trim().is_empty() {
                return Ok(PathBuf::from(profile));
            }
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return Ok(PathBuf::from(home));
        }
    }
    Err("无法解析当前用户主目录（USERPROFILE / HOME）".to_string())
}

fn normalize_slash_path(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

fn write_text_file(path: &Path, content: &str, dry_run: bool) -> Result<(), String> {
    if dry_run {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("创建目录 `{}` 失败: {}", parent.display(), e))?;
    }
    std::fs::write(path, content)
        .map_err(|e| format!("写入文件 `{}` 失败: {}", path.display(), e))
}

/// 无损合并写入标准 MCP JSON 配置（如 ~/.cursor/mcp.json），保留用户已有服务器条目
pub fn merge_mcp_json_content(
    existing_raw: Option<&str>,
    server_name: &str,
    command_path: &str,
) -> Result<String, String> {
    let mut root: serde_json::Map<String, serde_json::Value> = match existing_raw {
        Some(raw) if !raw.trim().is_empty() => serde_json::from_str(raw)
            .map_err(|e| format!("解析已有 MCP JSON 失败（请检查语法后重试）: {}", e))?,
        _ => serde_json::Map::new(),
    };

    let servers_val = root
        .entry("mcpServers".to_string())
        .or_insert_with(|| serde_json::json!({}));
    let servers_obj = servers_val
        .as_object_mut()
        .ok_or_else(|| "已有配置文件中 `mcpServers` 字段不是 JSON 对象".to_string())?;

    servers_obj.insert(
        server_name.to_string(),
        serde_json::json!({
            "command": command_path,
            "args": ["mcp"]
        }),
    );

    let mut out = serde_json::to_string_pretty(&serde_json::Value::Object(root))
        .map_err(|e| format!("序列化 MCP JSON 失败: {}", e))?;
    out.push('\n');
    Ok(out)
}

/// 无损更新 ~/.codex/config.toml 中的 [mcp_servers.git-branch-studio] 配置段
pub fn upsert_codex_mcp_toml(existing_raw: Option<&str>, command_path: &str) -> String {
    let section_header = "[mcp_servers.git-branch-studio]";
    let block = format!(
        "{}\ncommand = \"{}\"\nargs = [\"mcp\"]\n",
        section_header,
        command_path.replace('\\', "\\\\").replace('"', "\\\"")
    );

    let Some(raw) = existing_raw else {
        return block;
    };

    let lines: Vec<&str> = raw.lines().collect();
    let mut result_lines: Vec<String> = Vec::new();
    let mut in_target_section = false;
    let mut replaced = false;

    for line in lines {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            if trimmed == section_header {
                in_target_section = true;
                if !replaced {
                    result_lines.push(block.trim_end().to_string());
                    replaced = true;
                }
                continue;
            } else {
                in_target_section = false;
            }
        }
        if !in_target_section {
            result_lines.push(line.to_string());
        }
    }

    if !replaced {
        if !result_lines.is_empty() && !result_lines.last().unwrap().trim().is_empty() {
            result_lines.push(String::new());
        }
        result_lines.push(block.trim_end().to_string());
    }

    let mut joined = result_lines.join("\n");
    if !joined.ends_with('\n') {
        joined.push('\n');
    }
    joined
}

fn copy_binary_safe(src: &Path, dest: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dest.parent().unwrap())
        .map_err(|e| format!("创建插件 bin 目录失败: {}", e))?;
    let same_file = std::fs::canonicalize(src).ok() == std::fs::canonicalize(dest).ok();
    if same_file {
        return Ok(());
    }
    let backup = dest.with_extension(if cfg!(target_os = "windows") {
        "exe.old"
    } else {
        "old"
    });
    if backup.exists() {
        let _ = std::fs::remove_file(&backup);
    }
    if dest.exists() {
        // Windows 允许将正在被 MCP 进程锁定的 exe 重命名为 .old，然后再写入新版本
        let _ = std::fs::rename(dest, &backup);
    }
    if let Err(e) = std::fs::copy(src, dest) {
        if backup.exists() && !dest.exists() {
            let _ = std::fs::rename(&backup, dest);
        }
        return Err(format!(
            "复制二进制到 `{}` 失败（若宿主正在运行该 MCP，请先在 MCP 设置中暂停后重试）: {}",
            dest.display(),
            e
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(dest, std::fs::Permissions::from_mode(0o755));
    }
    let _ = std::fs::remove_file(&backup);
    Ok(())
}

fn setup_antigravity(
    home: &Path,
    current_exe: &Path,
    dry_run: bool,
) -> Result<SetupOutcome, String> {
    let plugin_dir = home
        .join(".gemini")
        .join("config")
        .join("plugins")
        .join("git-branch-studio");
    let exe_name = if cfg!(target_os = "windows") {
        "gbs.exe"
    } else {
        "gbs"
    };
    let bin_dest = plugin_dir.join("bin").join(exe_name);

    let mcp_json = merge_mcp_json_content(
        None,
        "git-branch-studio",
        &normalize_slash_path(&bin_dest),
    )?;

    if !dry_run {
        copy_binary_safe(current_exe, &bin_dest)?;
    }

    write_text_file(&plugin_dir.join("plugin.json"), EMBEDDED_ANTIGRAVITY_PLUGIN_JSON, dry_run)?;
    write_text_file(&plugin_dir.join("mcp_config.json"), &mcp_json, dry_run)?;
    write_text_file(
        &plugin_dir.join("rules").join("AGENTS.md"),
        EMBEDDED_ANTIGRAVITY_AGENTS_MD,
        dry_run,
    )?;
    write_text_file(
        &plugin_dir
            .join("skills")
            .join("git-branch-studio")
            .join("SKILL.md"),
        EMBEDDED_SKILL_MD,
        dry_run,
    )?;
    write_text_file(
        &plugin_dir.join("assets").join("logo.svg"),
        EMBEDDED_ANTIGRAVITY_LOGO_SVG,
        dry_run,
    )?;

    Ok(SetupOutcome {
        platform: TargetPlatform::Antigravity,
        installed: true,
        details: vec![
            format!("插件目录：{}", plugin_dir.display()),
            format!("MCP 服务：`{}`", normalize_slash_path(&bin_dest)),
            "已写入 SKILL.md、AGENTS.md 规则与品牌图标".to_string(),
        ],
    })
}

fn setup_cursor(
    home: &Path,
    current_exe: &Path,
    repo_path: Option<&Path>,
    dry_run: bool,
) -> Result<SetupOutcome, String> {
    let cursor_dir = home.join(".cursor");
    let local_plugin_dir = cursor_dir
        .join("plugins")
        .join("local")
        .join("git-branch-studio");
    let exe_name = if cfg!(target_os = "windows") {
        "gbs.exe"
    } else {
        "gbs"
    };
    let plugin_bin_dest = local_plugin_dir.join("bin").join(exe_name);
    let plugin_bin_slash = normalize_slash_path(&plugin_bin_dest);

    if !dry_run {
        copy_binary_safe(current_exe, &plugin_bin_dest)?;
    }

    let plugin_mcp_json = merge_mcp_json_content(None, "git-branch-studio", &plugin_bin_slash)?;
    write_text_file(
        &local_plugin_dir.join(".cursor-plugin").join("plugin.json"),
        EMBEDDED_CURSOR_PLUGIN_JSON,
        dry_run,
    )?;
    write_text_file(&local_plugin_dir.join("mcp.json"), &plugin_mcp_json, dry_run)?;
    write_text_file(
        &local_plugin_dir
            .join("skills")
            .join("git-branch-studio")
            .join("SKILL.md"),
        EMBEDDED_SKILL_MD,
        dry_run,
    )?;
    write_text_file(
        &local_plugin_dir
            .join("rules")
            .join("git-branch-studio.mdc"),
        EMBEDDED_CURSOR_RULE_MDC,
        dry_run,
    )?;
    write_text_file(
        &local_plugin_dir.join("assets").join("logo.svg"),
        EMBEDDED_ANTIGRAVITY_LOGO_SVG,
        dry_run,
    )?;

    let mcp_path = cursor_dir.join("mcp.json");
    let existing = std::fs::read_to_string(&mcp_path).ok();
    let merged = merge_mcp_json_content(existing.as_deref(), "git-branch-studio", &plugin_bin_slash)?;
    write_text_file(&mcp_path, &merged, dry_run)?;

    let skill_path = cursor_dir
        .join("skills")
        .join("git-branch-studio")
        .join("SKILL.md");
    write_text_file(&skill_path, EMBEDDED_SKILL_MD, dry_run)?;

    let mut details = vec![
        format!("Cursor 本地插件：{}", local_plugin_dir.display()),
        format!("MCP 配置：{}", mcp_path.display()),
        format!("全局 Skill：{}", skill_path.display()),
    ];

    if let Some(repo) = repo_path {
        if repo.join(".git").exists() {
            let rule_path = repo
                .join(".cursor")
                .join("rules")
                .join("git-branch-studio.mdc");
            write_text_file(&rule_path, EMBEDDED_CURSOR_RULE_MDC, dry_run)?;
            details.push(format!("仓库规则：{}", rule_path.display()));
        }
    }

    Ok(SetupOutcome {
        platform: TargetPlatform::Cursor,
        installed: true,
        details,
    })
}

fn setup_codex(home: &Path, current_exe: &Path, dry_run: bool) -> Result<SetupOutcome, String> {
    let codex_dir = home.join(".codex");
    let config_path = codex_dir.join("config.toml");
    let existing = std::fs::read_to_string(&config_path).ok();
    let updated = upsert_codex_mcp_toml(existing.as_deref(), &normalize_slash_path(current_exe));
    write_text_file(&config_path, &updated, dry_run)?;

    let skill_path = codex_dir
        .join("skills")
        .join("git-branch-studio")
        .join("SKILL.md");
    write_text_file(&skill_path, EMBEDDED_SKILL_MD, dry_run)?;

    Ok(SetupOutcome {
        platform: TargetPlatform::Codex,
        installed: true,
        details: vec![
            format!("Codex 配置：{}", config_path.display()),
            format!("Codex Skill：{}", skill_path.display()),
            format!(
                "PreToolUse 守卫命令：`\"{}\" check-cmd`",
                normalize_slash_path(current_exe)
            ),
        ],
    })
}

fn setup_workbuddy(home: &Path, current_exe: &Path, dry_run: bool) -> Result<SetupOutcome, String> {
    // WorkBuddy / CodeBuddy 常用配置根目录
    let candidates = [home.join(".workbuddy"), home.join(".codebuddy")];
    let mut details = Vec::new();
    let mut wrote_local = false;

    for dir in &candidates {
        if dir.exists() {
            let skill_path = dir
                .join("skills")
                .join("git-branch-studio")
                .join("SKILL.md");
            write_text_file(&skill_path, EMBEDDED_SKILL_MD, dry_run)?;
            details.push(format!("已写入本地 Skill：{}", skill_path.display()));
            wrote_local = true;
        }
    }

    if !wrote_local {
        let export_dir = home.join(".workbuddy").join("skills").join("git-branch-studio");
        write_text_file(&export_dir.join("SKILL.md"), EMBEDDED_SKILL_MD, dry_run)?;
        details.push(format!("已准备 Skill 目录：{}", export_dir.join("SKILL.md").display()));
    }

    details.push(format!(
        "请在 WorkBuddy「连接器 → 自定义连接器 (stdio)」中填写 Command=`{}`，Args=`mcp`",
        normalize_slash_path(current_exe)
    ));

    Ok(SetupOutcome {
        platform: TargetPlatform::WorkBuddy,
        installed: true,
        details,
    })
}

pub fn detect_installed_platforms(home: &Path) -> Vec<TargetPlatform> {
    let mut detected = Vec::new();
    if home.join(".gemini").exists() {
        detected.push(TargetPlatform::Antigravity);
    }
    if home.join(".cursor").exists() {
        detected.push(TargetPlatform::Cursor);
    }
    if home.join(".codex").exists() {
        detected.push(TargetPlatform::Codex);
    }
    if home.join(".workbuddy").exists() || home.join(".codebuddy").exists() {
        detected.push(TargetPlatform::WorkBuddy);
    }
    detected
}

#[cfg(target_os = "windows")]
pub fn register_gbs_protocol_handler(desktop_exe: &Path) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let exe_str = desktop_exe.to_string_lossy().into_owned();
    let open_cmd = format!("\"{}\" --open \"%1\"", exe_str);
    let commands: &[&[&str]] = &[
        &[
            "add",
            r"HKCU\Software\Classes\gbs",
            "/ve",
            "/d",
            "URL:Git Branch Studio Protocol",
            "/f",
        ],
        &[
            "add",
            r"HKCU\Software\Classes\gbs",
            "/v",
            "URL Protocol",
            "/d",
            "",
            "/f",
        ],
    ];

    for args in commands {
        let out = std::process::Command::new("reg")
            .args(*args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("调用 reg.exe 注册 gbs:// 协议失败: {}", e))?;
        if !out.status.success() {
            return Err(format!(
                "写入注册表失败: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
    }

    let out = std::process::Command::new("reg")
        .args([
            "add",
            r"HKCU\Software\Classes\gbs\shell\open\command",
            "/ve",
            "/d",
            &open_cmd,
            "/f",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("写入 gbs:// 打开命令失败: {}", e))?;
    if !out.status.success() {
        return Err(format!(
            "写入 gbs:// 打开命令失败: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    Ok(format!("已注册 gbs:// 深度链接到 `{}`", exe_str))
}

#[cfg(not(target_os = "windows"))]
pub fn register_gbs_protocol_handler(_desktop_exe: &Path) -> Result<String, String> {
    Ok("当前系统请通过 `gbs open <repoPath>` 或桌面安装包注册 URL Scheme。".to_string())
}

/// 在本机查找已安装的 Git Branch Studio 桌面端可执行文件
pub fn find_desktop_executable() -> Option<PathBuf> {
    let mut candidates = Vec::new();

    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(
                PathBuf::from(local)
                    .join("Git Branch Studio")
                    .join("git-branch-studio.exe"),
            );
        }
        if let Ok(pf) = std::env::var("ProgramFiles") {
            candidates.push(
                PathBuf::from(pf)
                    .join("Git Branch Studio")
                    .join("git-branch-studio.exe"),
            );
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let desktop_name = if cfg!(target_os = "windows") {
                "git-branch-studio.exe"
            } else {
                "git-branch-studio"
            };
            candidates.push(dir.join(desktop_name));
        }
    }

    candidates.into_iter().find(|p| p.exists())
}

pub fn run_setup(opts: &SetupOptions) -> Result<Vec<SetupOutcome>, String> {
    let home = user_home_dir()?;
    let current_exe = std::env::current_exe()
        .map_err(|e| format!("无法获取当前 gbs 可执行文件路径: {}", e))?;

    let targets = match &opts.platforms {
        Some(list) if !list.is_empty() => list.clone(),
        _ => {
            let detected = detect_installed_platforms(&home);
            if detected.is_empty() {
                vec![
                    TargetPlatform::Antigravity,
                    TargetPlatform::Cursor,
                    TargetPlatform::Codex,
                    TargetPlatform::WorkBuddy,
                ]
            } else {
                detected
            }
        }
    };

    let mut outcomes = Vec::new();
    for platform in targets {
        let outcome = match platform {
            TargetPlatform::Antigravity => setup_antigravity(&home, &current_exe, opts.dry_run)?,
            TargetPlatform::Cursor => setup_cursor(
                &home,
                &current_exe,
                opts.repo_path.as_deref(),
                opts.dry_run,
            )?,
            TargetPlatform::Codex => setup_codex(&home, &current_exe, opts.dry_run)?,
            TargetPlatform::WorkBuddy => setup_workbuddy(&home, &current_exe, opts.dry_run)?,
        };
        outcomes.push(outcome);
    }

    if opts.register_protocol && !opts.dry_run {
        if let Some(desktop) = find_desktop_executable() {
            let _ = register_gbs_protocol_handler(&desktop);
        }
    }

    Ok(outcomes)
}
