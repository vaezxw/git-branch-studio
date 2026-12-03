# Git Branch Studio

<p align="center">
  <img src="./public/brand-icon.svg" width="72" height="72" alt="Git Branch Studio Logo" />
</p>

面向研发流程的多仓库 Git 分支治理工作台（桌面端客户端 & 多 AI 开发平台插件引擎）。结合 **SourceTree 风格的多分支图谱与精细代码操作**、**研发规范泳道治理能力** 以及 **MCP / IDE 扩展双栖接入体系**，解决团队日常开发与 AI 辅助编程中的分支混乱、`test` 环境污染、`hotfix` 漏合以及多项目并行切换与慢加载问题。

> **立即体验**：前往 [GitHub Releases](https://github.com/vaezxw/git-branch-studio/releases/latest) 下载 Windows 桌面端安装包（`*-setup.exe` / `.msi`）、全平台 Cursor / VS Code 扩展（`*.vsix`）或各系统单文件引擎 `gbs`；桌面端、IDE 扩展与 `gbs` CLI 均支持在线一键检查并升级。

---

## 界面展示

<table>
  <tr>
    <td width="50%">
      <p align="center"><strong>欢迎首页（液态玻璃风格）</strong></p>
      <img src="./docs/images/01-home-liquid-glass.png" alt="欢迎首页 - 液态玻璃风格" />
    </td>
    <td width="50%">
      <p align="center"><strong>树形工作台 &amp; 多分支 DAG 图谱（深色主题）</strong></p>
      <img src="./docs/images/02-tree-workbench.png" alt="树形工作台与多分支 DAG 图谱" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <p align="center"><strong>业务泳道拓扑画布 &amp; MR/CI 状态卡片</strong></p>
      <img src="./docs/images/03-swimlane-canvas.png" alt="业务泳道拓扑画布" />
    </td>
    <td width="50%">
      <p align="center"><strong>多仓总览看板 &amp; 跨仓批量治理</strong></p>
      <img src="./docs/images/04-multi-repo-overview.png" alt="多仓总览与批量操作看板" />
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <p align="center"><strong>Hotfix 补丁漏合追踪与批量 Cherry-pick 回流中心</strong></p>
      <img src="./docs/images/05-hotfix-tracker.png" width="82%" alt="Hotfix 漏合追踪与批量回流" />
    </td>
  </tr>
</table>

---

## 一、核心功能概览

### 1. 多仓库工作区管理与极速缓存
- **顶部标签页切换**：支持同时打开多个本地 Git 仓库，各自保留独立的视图状态、选中分支与文件差异现场，支持启动自动恢复上次工作区。
- **零进程高速目录扫描与并发轻量摘要**：选中父级目录一键递归扫描（兼容 Windows Junction 映射文件夹，自动过滤重型依赖目录）并直接读取 `.git/HEAD` 与 `.git/config`；多仓总览采用 4 并发限流与 5 秒单仓超时保护，单个卡顿仓库不会拖死全表。
- **本地摘要持久化秒开**：各纳管仓库的当前分支、未提交改动、平台标识与 Hotfix 缺口实时写入本地缓存，客户端重启后 **0ms 秒开** 显示上次结果并静默校准。
- **分组、批量操作与批量移除**：
  - 支持按项目/团队分组管理；
  - 支持多选执行 **批量 `Fetch All`**、**跨仓联动创建同名分支** 与 **批量移除（仅移出客户端纳管清单，绝不删除磁盘源码）**。

### 2. 树形列表工作台（默认首页）
- **左栏（本地/远端双树 + 工作区入口）**：
  - 区分 **本地分支（LOCAL）** 与 **远程仓库（REMOTES）**，展示相对上游跟踪分支的待推 `↑N` / 待拉 `↓N` 数量及 `未推` 状态提示；
  - 远端分组标题自带 `Fetch` 刷新入口，支持一键检出或合并远端分支。
- **右上（全仓多分支 DAG 拓扑图谱）**：
  - 独立 SVG 轨线渲染分叉与 Merge 汇入，挂载本地分支、`HEAD`、远端分支与 Tag 彩色胶囊标签；
  - 支持 `所有分支 / 仅选中分支`、`显示远程分支`、`按日期/拓扑排序`、关键词搜索以及分页加载历史提交。
- **右下（提交明细、改动文件与 Diff 查看器）**：
  - 展示每次提交的文件变更状态（`A`/`M`/`D`/`R`）、增删行数与统一 Diff 对比，支持切换 **代码对比 (Diff) / 完整文件内容**；
  - 支持 **工作区暂存 (`Stage` / `Stage All`)、取消暂存 (`Unstage`)、丢弃改动 (`Discard`)、提交 (`Commit` / `--amend` / 提交后 Push)**，以及 `Checkout`、`Pull`（支持弹窗选择指定 Remote 与远端分支、Merge/Rebase/No-commit/No-ff 选项及 `test` 跨分支拉取拦截）、`Push`、`Revert`、`Reset (soft/mixed/hard)`、`Delete Branch`（含破坏性操作二次确认）。
- **自定义拖拽列宽/行高**：左栏宽、右上图谱高、右下文件清单宽及工作区列表宽均可拖拽调整并自动持久化。

### 3. 业务泳道拓扑画布（宏观治理视图）
- 按 `.git-workflow.json` 自动将分支分道到 `production (main)`、`release`、`integration (test)`、`feature / hotfix`、`customer` 与 `other` 泳道。
- 支持泳道内自适应网格折行（`3列 / 4列 / 5列 / 单行`）、压缩/隐藏空泳道、单泳道折叠与分支搜索。
- **拖线预检与执行**：从分支节点右侧拖线至目标节点左侧，自动校验合并方向规范（如禁止 `test -> main`、`custom/* -> main`），并通过 `git merge-tree --write-tree` 在不切换本地分支的前提下测出冲突文件列表；无冲突时可直接执行隔离 Worktree 本地合并，或推送并创建 GitLab MR / GitHub PR。

### 4. 分支治理专项工具
- **测试分支一键安全重组（Rebuild `test`）**：勾选保留的需求与修复分支并调整合并顺序，先执行 Dry-run 冲突预演定位冲突分支，再在隔离 Worktree 中基于干净基线重组 `test`。
- **Hotfix 漏合追踪与批量回流**：基于 Git Patch-ID（`git log --cherry-pick --right-only`）扫描活跃 `hotfix/*` 在 `main`、`release/*`、`test`、`custom/*` 上的缺失提交，支持勾选目标分支一键批量 `cherry-pick` 回流。
- **客户定制分支版本矩阵**：集中查看所有 `custom/*` 分支领先/落后主干进度及缺失补丁情况，支持一键预检同步主干更新。
- **安全快照与一键回滚**：所有重型写操作（合并、重组 `test`、批量回流、Hard Reset）前均自动留存 `refs/gbs-backup/*` 指针快照，可随时在历史快照弹窗还原。

### 5. 双平台协同、实时监听、个性外观与自动更新
- **GitLab（含内网自建 + 跳过自签名 TLS）+ GitHub**：Token 加密存储于操作系统凭据管理器（Windows Credential Manager），在泳道节点卡片显示开放中的 MR/PR 与 CI 状态，并支持推送后一键创建 MR/PR。
- **`.git` 文件系统监听**：独立监听每个打开仓库的 `.git/HEAD`、`refs/`、`packed-refs`、`.git/index` 与 `.git-workflow.json`，外部终端执行命令后客户端自动同步刷新。
- **多模式主题与自定义主题色**：内置 **浅色、深色、跟随系统、液态玻璃（Liquid Glass）** 四套外观与专有切换图标，支持预设/任意 HEX 自定义强调色与动态主题色 Logo。
- **内置安全检查更新与一键卸载**：
  - 集成 `tauri-plugin-updater` 与 `tauri-plugin-process`，基于 Ed25519 数字签名与 GitHub Releases `latest.json` 清单自动检查新版，支持 Markdown 富文本更新说明预览与一键下载重启升级；
  - 顶栏提供 **一键卸载客户端** 入口，自动识别 NSIS / MSI 安装包并释放主进程文件锁拉起系统卸载向导，支持按需同步清理本地缓存配置与系统凭据（绝不删改本地 Git 源码目录）。

### 6. 多 AI 开发平台插件化接入（MCP + IDE 扩展 + MCP Apps）
- **让 AI 遵循团队分支红线**：通过零运行时依赖的单文件 Rust 引擎 `gbs` 提供标准 MCP Server（`gbs mcp`），暴露 **13 个模型可见治理工具**（仓库巡检、流向规范校验、`merge-tree` 无感预检、两阶段安全合并、规范建分支、`test` 重组、Hotfix 漏合追踪与回流、快照查看与回滚、MR/PR 协同）及 2 个内部 UI 工具。
- **高危终端命令前置守卫**：提供 `gbs check-cmd`，可作为 `PreToolUse` Hook 自动拦截 `git merge origin/test`、`git pull origin test`、`git push --force origin main` 与 `git reset --hard` 等高危操作并引导改用 `gbs_*` 工具。
- **Antigravity 原生 MCP Apps（SEP-1865）**：内嵌单文件交互工作台（`ui://git-branch-studio/workbench.html`），支持侧边栏与全局视图直接打开泳道、预检与 Hotfix 卡片，并支持一键将冲突文件反向交由当前对话 AI 分析解法。
- **Cursor / VS Code 通用嵌入式工作台（`.vsix`）**：通过 `gbs rpc` 守护进程把完整 React 19 工作台（DAG 图谱、泳道画布、Diff 查看器）嵌进 IDE 侧边栏与编辑区，并内置零商店依赖的在线自动升级能力。
- **跨进程锁与跨端凭据共享**：桌面端与所有 AI 插件共用基于路径哈希的跨进程写锁（防止 `.git/index.lock` 互踩）与系统凭据管理器（GitLab/GitHub Token 配一次全端通用）。

---

## 二、技术架构构成

采用 **“一核、双通道、多形态”**（Cargo Workspace + 统一前端传输抽象）架构：

| 层级 | 核心技术与依赖 | 职责说明 |
| :--- | :--- | :--- |
| **共享核心引擎 (`gbs-core`)** | Rust (`tokio`, `serde`, `regex`, `notify` v8, `reqwest`, `keyring`) | 原生 Git CLI 调度（隐藏 Windows 控制台黑框、注入 `LC_ALL=C` 与 `core.quotepath=false`）、进程内 + 跨进程文件写锁、隔离 Worktree 生命周期、GitLab/GitHub 适配器与多仓 `.git` 文件监听 |
| **统一原生入口 (`gbs-cli`)** | Rust single binary (`gbs` / `gbs.exe`) | 提供 `gbs mcp`（stdio MCP + SEP-1865 资源）、`gbs rpc`（IDE 扩展并发 JSON-RPC 守护）、`gbs setup`（多平台一键接入）、`gbs check-cmd`（高危命令守卫）、`gbs upgrade`（在线自升级）、`gbs doctor`（环境自检） |
| **桌面运行时 (`src-tauri`)** | Tauri v2 | 轻量桌面外壳、窗口生命周期、原生态对话框、Ed25519 签名更新与 `gbs://` 深度链接直开 |
| **IDE 扩展宿主 (`packages/vscode-extension`)** | TypeScript + VS Code Extension API | 托管全平台 `gbs` 进程、桥接 Webview RPC 与文件监听事件、一键写入 `.cursor/mcp.json` / `.vscode/mcp.json`、内置在线 `.vsix` 升级 |
| **前端视图框架 (`src/`)** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + `@modelcontextprotocol/ext-apps` | 统一 `TransportAdapter`（兼容 Tauri / VS Code Webview）、双模 Diff 查看器、SVG 多轨 DAG 图谱，以及独立单文件构建的 MCP App 交互面板 |
| **状态与可视化** | Zustand v5 + `@xyflow/react` v12 + `lucide-react` | 多仓 `Session Map` 状态隔离与激活投影、泳道拓扑交互画布 |

### 项目目录结构

```text
git-branch-studio/
├── Cargo.toml                        # Rust Workspace 根配置 (gbs-core / gbs-cli / src-tauri)
├── docs/
│   ├── ai-plugin-feasibility-plan.md # 多 AI 平台插件化可行性计划书与架构设计
│   └── images/                       # 客户端核心功能与主题展示图
├── crates/
│   ├── gbs-core/                     # 零 UI 依赖的核心分支治理、平台协同与文件监听引擎
│   └── gbs-cli/                      # 单文件原生程序 gbs (mcp / rpc / setup / upgrade / check-cmd / doctor / open)
├── packages/
│   └── vscode-extension/             # Cursor / VS Code / Windsurf 通用 .vsix 扩展
├── plugins/
│   ├── shared/skills/                # 跨平台通用分支治理 SKILL.md
│   ├── antigravity/                  # Antigravity (反重力) 插件包与一键安装脚本
│   ├── cursor/                       # Cursor Local Plugin (.cursor-plugin) 与规则
│   ├── codex/                        # OpenAI Codex 配置模板与 PreToolUse 守卫指引
│   └── workbuddy/                    # WorkBuddy / CodeBuddy Skill 与连接器接入指南
├── src/
│   ├── api/
│   │   ├── transport.ts              # Tauri / VS Code Webview 多端统一传输抽象层
│   │   └── tauri.ts                  # 前后端命令与事件订阅统一入口
│   ├── mcp-app/                      # Antigravity SEP-1865 单文件交互式工作台 UI
│   ├── types/git.ts                  # 前后端共享数据契约
│   ├── stores/                       # Repo / Theme / Update 状态管理
│   ├── components/                   # DAG 图谱、Diff 查看器、弹窗与主题引擎
│   └── views/                        # 树形工作台、多仓总览、泳道画布、Hotfix 与客户矩阵
├── src-tauri/                        # Tauri v2 桌面端外壳
├── vite.config.ts                    # 桌面端前端构建配置
├── vite.mcp-app.config.ts            # Antigravity 单文件 MCP App 构建配置 (dist-mcp/)
└── vite.webview.config.ts            # VS Code / Cursor 扩展 Webview 构建配置
```

---

## 三、本地开发与运行指南

### 前置依赖
- **Git**：建议 `2.38+`（用于支持 `git merge-tree --write-tree` 无感冲突预检）
- **Node.js**：`20+` 与 **pnpm**
- **Rust 工具链**：`rustc` / `cargo`（Windows 需安装 Visual Studio C++ Build Tools 与 WebView2 运行时，Windows 10/11 通常已自带 WebView2）

### 1. 安装依赖
```powershell
pnpm install
```

### 2. 启动桌面端开发模式（完整功能）
```powershell
pnpm tauri dev
```
> 若当前终端是在安装 Rust 之前打开的且提示 `cargo` 未找到，请先刷新环境变量或重启终端，或临时执行：
> `$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"; pnpm tauri dev`

### 3. 构建多端产物 & 全仓静态检查与测试
```powershell
# 前端类型检查
pnpm exec tsc --noEmit

# 构建 Antigravity 单文件 MCP App（gbs-cli 编译时会自动内嵌）
pnpm run build:mcp-app

# Rust 全 Workspace 编译、Clippy 检查与单元测试
cargo check --workspace
cargo clippy --workspace --no-deps
cargo test --workspace

# 编译单文件原生二进制 gbs（输出至 target/release/gbs.exe 或 gbs）
cargo build --release -p gbs-cli

# 构建并打包 Cursor / VS Code 扩展 (.vsix)
pnpm run build:webview
cd packages/vscode-extension
pnpm install --no-frozen-lockfile
pnpm run compile
npx @vscode/vsce package --no-dependencies --allow-missing-repository
```

*(注：若只运行 `pnpm dev` 并用浏览器访问 `http://localhost:1420/`，受浏览器沙箱限制无法调用系统文件夹选择器与本地 Git 进程，可点击首页「加载多仓库演示工作区」体验界面。)*

---

## 四、规范配置文件（`.git-workflow.json`）

工具会在没有配置文件的仓库自动加载默认规则；点击顶部工具栏配置图标即可将默认配置写入仓库根目录 `.git-workflow.json` 随代码提交给团队共享：

```json
{
  "version": "1.0",
  "platform": { "type": "auto", "host": null },
  "branches": {
    "main": { "pattern": "^main$", "role": "production", "protected": true },
    "test": { "pattern": "^test$", "role": "integration", "rebuildable": true, "base": "main" },
    "release": { "pattern": "^release/v?\\d+\\.\\d+(\\.\\d+)?$", "role": "release", "protected": true, "base": "main" },
    "feat": { "pattern": "^feat/.+$", "role": "feature", "base": "main" },
    "hotfix": { "pattern": "^hotfix/.+$", "role": "hotfix", "base": "main" },
    "custom": { "pattern": "^custom/[^/]+$", "role": "customer", "base": "main" }
  },
  "flowRules": {
    "deny": [
      { "from": "integration", "to": "production", "reason": "严禁将 test 测试分支合并或拉取到生产主干" },
      { "from": "integration", "to": "release", "reason": "严禁将 test 合入发版分支，请逐个合并验收通过的 feat 分支" },
      { "from": "integration", "to": "feature", "reason": "严禁将 test 拉取或合入功能分支，以免混入他人未验收代码并污染后续上线" },
      { "from": "integration", "to": "hotfix", "reason": "严禁将 test 拉取或合入热修复分支，请基于干净主干开发修复" },
      { "from": "integration", "to": "customer", "reason": "严禁将 test 拉取或合入客户定制分支，请逐个合并或 Cherry-pick 目标功能" },
      { "from": "integration", "to": "other", "reason": "严禁将 test 测试分支拉取或合并到其他本地分支，仅允许在 test 分支自身同步更新" },
      { "from": "customer", "to": "production", "reason": "客户定制分支禁止直接合回标准主干，请使用 Cherry-pick 或开关化沉淀" }
    ]
  },
  "hotfixTracking": {
    "sourceRoles": ["hotfix"],
    "mustSyncToRoles": ["production", "release", "integration", "customer"]
  }
}
```

---

## 五、桌面端打包与自动迭代发布

### 1. 本地手动打包
当前 `src-tauri/tauri.conf.json` 已开启 `"bundle": { "active": true, "createUpdaterArtifacts": true, "targets": "all" }`：

```powershell
pnpm tauri build
```

构建完成后，安装包输出到 `src-tauri/target/release/bundle/` 下：
- **NSIS 安装向导（推荐分发）**：`src-tauri/target/release/bundle/nsis/Git Branch Studio_<version>_x64-setup.exe`
- **MSI 企业安装包**：`src-tauri/target/release/bundle/msi/Git Branch Studio_<version>_x64_en-US.msi`
- **免安装绿色单文件可执行程序**：`src-tauri/target/release/git-branch-studio.exe`

### 2. GitHub Actions 自动打包与多平台同步发布
已配置 `.github/workflows/release.yml` 与全端自动更新：
1. 同步更新 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`crates/*/Cargo.toml`、`packages/vscode-extension/package.json`、`plugins/*` 中的版本号；
2. 先提交推送 `main`，再推送 `v*` 标签即可触发云端自动编译并同步挂出全部产物（Windows 桌面端签名包与 `latest.json`、Windows/macOS/Linux 四平台 `gbs` 二进制、全平台通用 `.vsix` 扩展包及 `plugins.json` 清单）：
```powershell
git add -A
git commit -m "chore: release v0.3.6"
git push origin main
git tag -a v0.3.6 -m "Release v0.3.6"
git push origin v0.3.6
```
3. 已安装 `v0.2.0+` 桌面端、`v0.3.5+` IDE 扩展或 `gbs` CLI 的环境均支持自动/一键在线检查并升级；若在 GitHub Secrets 配置 `OVSX_TOKEN` / `VSCE_PAT`，发版时还会自动同步上架 Open VSX 与 VS Code Marketplace。

---

## 六、AI 开发平台插件接入指南

### 1. 平台适配矩阵

| 目标平台 | 支持形态 | 核心能力 |
| :--- | :--- | :--- |
| **Cursor** | `.vsix` 扩展 + Local Plugin (`MCP + Skill + Rule`) | 侧边栏/编辑区完整工作台、15 个 `gbs_*` 工具、自动在线更新 |
| **VS Code / Windsurf / Trae** | `.vsix` 扩展 + `MCP` | 侧边栏/编辑区完整工作台、一键写入 `.vscode/mcp.json` / `.cursor/mcp.json` |
| **Antigravity（反重力）** | 原生 Plugin + **MCP Apps（SEP-1865）** | 15 个工具 + 侧边栏/全局交互面板，支持将冲突文件反向交给 AI 解冲突 |
| **OpenAI Codex** | CLI / Desktop / IDE (`config.toml` + `SKILL.md` + Hook) | 全端共享 `gbs mcp`、支持 `gbs check-cmd` 作为 `PreToolUse` 守卫 |
| **WorkBuddy / CodeBuddy** | 自定义连接器 (`stdio`) + Skill 导入 | 零配置接入 `gbs mcp` 与分支治理 SOP 技能 |

### 2. 一键接入 AI 平台（推荐）

从 [GitHub Releases](https://github.com/vaezxw/git-branch-studio/releases/latest) 下载对应系统的 `gbs` 单文件（或自行编译 `target/release/gbs.exe`）后，直接运行：

```powershell
# 自动探测本机已安装的 Antigravity / Cursor / Codex / WorkBuddy 并写入配置
.\gbs.exe setup

# 或指定接入特定平台（支持 all / antigravity / cursor / codex / workbuddy）
.\gbs.exe setup --platform cursor --repo "你的仓库路径"

# 常用维护命令
.\gbs.exe doctor --repo .          # 自检 Git 环境、平台账号与仓库规则
.\gbs.exe upgrade --check          # 检查新版 gbs（支持 gbs upgrade 一键自更新）
.\gbs.exe check-cmd "git status"   # 高危 Git 命令前置规则校验（违规则退出码 2）
.\gbs.exe open .                   # 从终端一键唤起桌面客户端打开当前仓库
```

> **提示**：各平台详细配置说明与模板请参阅 [`plugins/antigravity/README.md`](./plugins/antigravity/README.md)、[`plugins/cursor/README.md`](./plugins/cursor/README.md)、[`plugins/codex/README.md`](./plugins/codex/README.md)、[`plugins/workbuddy/README.md`](./plugins/workbuddy/README.md) 与 [`docs/ai-plugin-feasibility-plan.md`](./docs/ai-plugin-feasibility-plan.md)。

### 3. 安装 Cursor / VS Code 可视化扩展（`.vsix`）

1. 从 Releases 下载 `git-branch-studio-<version>.vsix`（请**不要**在 Windows 文件管理器里直接双击，以免被 Visual Studio 安装器误拦截）。
2. 在 Cursor / VS Code 中按 **`Ctrl + Shift + P`** → 输入 **`Install from VSIX`** → 选中 `.vsix` 安装；或直接运行命令行：
   ```powershell
   cursor --install-extension git-branch-studio-0.3.6.vsix
   ```
3. 安装后点击左侧活动栏 **Git Branch Studio** 图标即可打开工作台，也可点击侧边栏 **「为当前工作区接入 AI MCP」** 与 **「检查在线更新」**。
