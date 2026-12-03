# Git Branch Studio — WorkBuddy（及 CodeBuddy）接入指南

WorkBuddy 原生支持 **连接器（MCP Server）** 与 **Skills（ZIP / 本地目录导入）**。

## 1. 接入自定义 MCP 连接器

1. 打开 WorkBuddy 客户端左侧导航栏 **“连接器” (Connectors)**。
2. 点击右上角 **“自定义连接器”**。
3. 传输方式选择 **`stdio`**，填写配置：
   - **名称**：`git-branch-studio`
   - **命令（Command）**：`gbs.exe` 的绝对路径（或已加入系统 `PATH` 的 `gbs`）
   - **参数（Args）**：`mcp`
4. 保存并启用连接器，WorkBuddy 即可在对话任务中调用全部 12 个 `gbs_*` 治理工具。

## 2. 导入 Git 分支治理 Skill

- 将 `../shared/skills/git-branch-studio/` 打包为 `git-branch-studio-skill.zip`（或者直接导入 `skill-pack/git-branch-studio/`），在 WorkBuddy 的 **Skill Hub → 自定义导入** 中上传启用，即可让智能体严格按照 `.git-workflow.json` SOP 规范执行分支创建、冲突预检、Hotfix 漏合巡检与自动快照回滚。
