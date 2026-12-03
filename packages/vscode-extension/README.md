# Git Branch Studio — VS Code / Cursor 通用扩展

在 Cursor、VS Code、Antigravity IDE、Windsurf、Trae 中直接内嵌完整的 Git Branch Studio 工作台（DAG 多分支图谱、泳道流向校验、Worktree 隔离合并、Hotfix 漏合追踪与快照回滚），并支持一键为当前工作区配置 `git-branch-studio` MCP 服务。

## 安装方式

- 在 Cursor / VS Code 按 `Ctrl + Shift + P` → `Extensions: Install from VSIX...`，选择 `git-branch-studio-*.vsix` 即可安装。
- 或使用命令行：
  ```bash
  cursor --install-extension git-branch-studio-<version>.vsix
  # 或
  code --install-extension git-branch-studio-<version>.vsix
  ```

## 在线同步更新

1. **零商店依赖内置在线升级**：扩展启动后每 24 小时自动检查 GitHub Releases 最新版本（也可在侧边栏点击 **「检查在线更新」** 或运行命令 `Git Branch Studio: 检查扩展与插件更新`），点击 **「一键在线更新」** 即可自动下载新版 `.vsix` 安装并重载生效。
2. **命令行自更新**：使用 `gbs upgrade`（或 `gbs upgrade --check`）可在线下载新版单文件引擎并自动刷新 Antigravity / Cursor / Codex / WorkBuddy 本地插件。
3. **自动同步上架商店（CI 可选）**：在 GitHub 仓库 Secrets 中配置 `OVSX_TOKEN`（[Open VSX](https://open-vsx.org/)，供 Cursor / Antigravity IDE / Windsurf 自动更新）和/或 `VSCE_PAT`（VS Code Marketplace），打 `v*` 标签发版时流水线会自动同步推送。
