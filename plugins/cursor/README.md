# Git Branch Studio — Cursor 接入指南

Cursor 有两个相互配合的插件系统，建议同时安装：

1. **AI Plugin（截图中的 `Settings → Plugins`）**：让 Cursor AI 拥有 15 个 `gbs_*` 分支治理工具、SOP 技能与规则拦截。
2. **编辑器工作台扩展（`.vsix`，主界面左侧栏 `Extensions`）**：在 Cursor 内直接打开完整 DAG 多轨图谱、业务泳道画布与 Diff 查看器。

---

## 一、在 Cursor「Plugins」页面手动加入（`+ Add → From Local Repository`）

先运行以下命令在用户目录生成完整 Cursor 本地插件（会自动内嵌 `gbs.exe` 并写入绝对路径）：
```powershell
.\target\release\gbs.exe setup --platform cursor
```
然后你可以直接重启/重载 Cursor（`Ctrl + Shift + P` → `Developer: Reload Window`），或者在你截图的 **Settings → Plugins → `+ Add` → `From Local Repository`** 中选择该本地插件目录：
`C:\Users\<你的用户名>\.cursor\plugins\local\git-branch-studio`

*(注意：如果直接选择本源码目录 `plugins/cursor`，需要确保系统 `PATH` 中已有 `gbs.exe`；而上面生成的 `~/.cursor/plugins/local/git-branch-studio` 已自带 `bin/gbs.exe` 绝对路径，开箱即用。)*

---

## 二、安装 `.vsix` 可视化工作台扩展

`.vsix` **不在** Settings 的 Plugins 页面里安装，也**不要在 Windows 文件管理器里双击**（会被 Visual Studio 抢走）：
1. 在 Cursor 编辑器主界面左侧最边缘找到 **Extensions（四个小方块图标，快捷键 `Ctrl + Shift + X`）**。
2. 直接把 `packages/vscode-extension/git-branch-studio-0.3.3.vsix` 拖进去，或点击右上角 `...` → **Install from VSIX...**。
3. 或者直接在终端运行：
   ```powershell
   cursor --install-extension "packages/vscode-extension/git-branch-studio-0.3.3.vsix"
   ```
