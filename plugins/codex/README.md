# Git Branch Studio — OpenAI Codex (CLI / Desktop / IDE 扩展) 接入指南

Codex 的 CLI、桌面端与 IDE 扩展共享 `~/.codex/config.toml` 配置，只需配置一次即可全端生效。

## 1. 一键注册 MCP Server

若已将 `gbs.exe` / `gbs` 放入系统 `PATH`：
```bash
codex mcp add git-branch-studio -- gbs mcp
```
或直接将 `config.toml.example` 的内容追加到 `~/.codex/config.toml` 中。注册后在 Codex 对话中输入 `/mcp` 即可看到 `git-branch-studio` 提供的 12 个分支治理工具。

## 2. 安装分支治理 Skill

将 `../shared/skills/git-branch-studio/` 复制到 `~/.codex/skills/git-branch-studio/`（或 `~/.agents/skills/git-branch-studio/`）。

## 3. 配置高危 Git 命令拦截 Hook（`PreToolUse`）

`gbs check-cmd` 可作为前置守卫拦截高危命令（如把 `test` 合并/拉取到其他分支、对 `main`/`release` 强制推送、`git reset --hard`）。违规则返回退出码 `2` 并提示 AI 改用 `gbs_*` MCP 工具：

```powershell
# 测试拦截效果
gbs check-cmd --repo . "git merge origin/test"
```
