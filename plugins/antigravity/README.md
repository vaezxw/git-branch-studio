# Git Branch Studio — Antigravity 原生插件（含 SEP-1865 MCP Apps UI）

本目录为 **Antigravity** 原生插件包，包含：
- `plugin.json`：插件元信息
- `mcp_config.json`：内嵌原生二进制启动的 MCP Server（支持 15 个治理工具与 `ui://git-branch-studio/workbench.html` 交互工作台）
- `skills/git-branch-studio/SKILL.md`：Git 分支治理 SOP 技能
- `rules/AGENTS.md`：分支红线常驻规则
- `install-antigravity.ps1`：Windows 一键编译部署脚本

## 本地安装方式（推荐脚本）

1. 在仓库根目录构建单文件 UI 与原生二进制：
   ```powershell
   pnpm run build:mcp-app
   cargo build --release -p gbs-cli
   ```
2. 执行一键安装脚本（会自动将 `gbs.exe` 绝对路径写入插件 `mcp_config.json`，避免 `${PLUGIN_ROOT}` 未展开导致 `fork/exec` 失败）：
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\plugins\antigravity\install-antigravity.ps1
   ```
3. Antigravity 会自动发现并热加载该插件；如当前已在运行，可在 **MCP Servers** 设置中刷新重启 `git-branch-studio_git-branch-studio`。
