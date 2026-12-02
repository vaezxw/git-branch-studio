# Git Branch Studio

<p align="center">
  <img src="./public/brand-icon.svg" width="72" height="72" alt="Git Branch Studio Logo" />
</p>

面向研发流程的多仓库 Git 分支治理工作台（桌面端客户端）。结合 **SourceTree 风格的多分支图谱与精细代码操作** 和 **研发规范泳道治理能力**，解决团队日常开发中的分支混乱、`test` 环境污染、`hotfix` 漏合以及多项目并行切换与慢加载问题。

> **立即体验**：前往 [GitHub Releases](https://github.com/vaezxw/git-branch-studio/releases/latest) 下载 Windows 安装包（`.exe` / `.msi`），已安装 `v0.2.0` 及以上版本支持客户端内一键检测并自动升级。

---

## 界面展示

<table>
  <tr>
    <td width="50%">
      <p align="center"><strong>欢迎首页（iOS 27 液态玻璃风格）</strong></p>
      <img src="./docs/images/01-home-liquid-glass.png" alt="欢迎首页 - iOS 27 液态玻璃风格" />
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
- **多模式主题与自定义主题色**：内置 **浅色、深色、跟随系统、iOS 27 液态玻璃风格（Liquid Glass）** 四套外观与专有切换图标，支持预设/任意 HEX 自定义强调色。
- **内置安全检查更新与一键卸载**：
  - 集成 `tauri-plugin-updater` 与 `tauri-plugin-process`，基于 Ed25519 数字签名与 GitHub Releases `latest.json` 清单自动检查新版，支持 Markdown 富文本更新说明预览与一键下载重启升级；
  - 顶栏提供 **一键卸载客户端** 入口，自动识别 NSIS / MSI 安装包并释放主进程文件锁拉起系统卸载向导，支持按需同步清理本地缓存配置与系统凭据（绝不删改本地 Git 源码目录）。

---

## 二、技术架构构成

| 层级 | 核心技术与依赖 | 职责说明 |
| :--- | :--- | :--- |
| **桌面运行时** | Tauri v2 | 跨平台轻量容器、窗口生命周期、原生态文件对话框 |
| **后端核心引擎** | Rust (`tokio`, `serde`, `regex`, `thiserror`) | 原生 Git CLI 调度（隐藏 Windows 控制台黑框、注入 `LC_ALL=C` 与 `core.quotepath=false`）、按仓异步写锁隔离、临时 Worktree 生命周期管理 |
| **网络与安全存储** | `reqwest` (`native-tls`), `keyring`, `url` | 走系统原生 TLS（Schannel）对接 GitLab v4 / GitHub REST API；Token 存入操作系统凭据管理器 |
| **文件变化监听** | `notify` v8 | 多仓独立监听 `.git` 目录变化并分流触发引用/索引更新事件 |
| **前端视图框架** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 | 暗色高密度工程风 UI、自研双模 Diff 查看器、SVG 多轨 DAG 图谱 |
| **状态与可视化** | Zustand v5 + `@xyflow/react` v12 + `lucide-react` | 多仓 `Session Map` 状态隔离与激活投影、泳道拓扑交互画布 |

### 项目目录结构

```text
git-branch-studio/
├── docs/
│   └── images/                       # 客户端核心功能与主题展示图
├── package.json
├── vite.config.ts
├── index.html
├── src/
│   ├── api/tauri.ts                  # Tauri IPC 命令与事件订阅封装
│   ├── types/git.ts                  # 前后端共享数据契约
│   ├── stores/
│   │   ├── useRepoStore.ts           # 多仓 Session Map 状态管理与本地摘要缓存
│   │   ├── useThemeStore.ts          # 四模外观（含 iOS 27 液态玻璃）与自定义主题色引擎
│   │   └── useUpdateStore.ts         # GitHub Releases 自动检测更新与安装状态管理
│   ├── mocks/demoRepo.ts             # 纯浏览器演示模式只读数据
│   ├── utils/
│   │   ├── commitGraphLayout.ts      # Active Lanes 单遍 DAG 轨线布局算法
│   │   └── roles.ts                  # 分支角色元数据与时间格式化
│   ├── components/
│   │   ├── BrandLogo.tsx             # 与任务栏同源的统一品牌矢量徽标
│   │   ├── MarkdownPreview.tsx       # 更新日志 Markdown 富文本安全预览组件
│   │   ├── ThemeSwitcher.tsx         # 浅色/深色/跟随系统/液态玻璃切换与调色盘
│   │   ├── UpdateModal.tsx           # 版本更新弹窗与顶栏更新徽章入口
│   │   ├── UninstallModal.tsx        # 客户端一键卸载与配置凭据清理弹窗
│   │   ├── RepoTabBar.tsx            # 顶部品牌锚点、多仓标签页、卸载与主题栏
│   │   ├── TopBar.tsx                # 单仓 Sync (Fetch/Pull/Push) 与治理操作栏
│   │   ├── CommitGraphPanel.tsx      # 多分支 DAG 图谱表格与筛选工具栏
│   │   ├── DiffViewer.tsx            # Diff 对比与完整文件内容双模查看器
│   │   ├── CommitDrawer.tsx          # 画布视图右侧提交与文件对比抽屉
│   │   ├── MergePreviewModal.tsx     # 规则拦截、冲突预检、合并与提 MR/PR 弹窗
│   │   ├── CreateBranchModal.tsx     # 场景化规范新建分支弹窗
│   │   ├── PullBranchModal.tsx       # SourceTree 风格选择远端与分支拉取弹窗
│   │   ├── RebuildTestModal.tsx      # 测试分支 Dry-run 预演与重组向导
│   │   ├── BackupModal.tsx           # refs/gbs-backup/* 快照回滚弹窗
│   │   ├── PlatformSettingsModal.tsx # GitLab / GitHub 平台 Token 配置中心
│   │   └── HelpModal.tsx             # 客户端快速上手指南
│   └── views/
│       ├── TreeWorkbenchView.tsx     # 树形列表工作台（默认首页）
│       ├── MultiRepoOverview.tsx     # 多仓总览看板、分组与跨仓联动
│       ├── SwimlaneCanvas/           # 业务泳道画布与分支节点卡片
│       ├── HotfixTrackerView.tsx     # Hotfix 漏合追踪与批量回流面板
│       └── CustomerMatrixView.tsx    # 客户定制分支版本矩阵
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json
    └── src/
        ├── lib.rs / main.rs          # Tauri 初始化、状态托管与 IPC 注册
        ├── watcher.rs                # 多仓库独立 .git 文件监听器
        ├── commands/mod.rs           # Tauri Commands 暴露层
        ├── git/
        │   ├── executor.rs           # 原生 git CLI 异步执行封装
        │   ├── analyzer.rs           # 仓库扫描、引用解析、冲突预检、Hotfix 漏合检测
        │   ├── worktree.rs           # 仓库写互斥锁、隔离 Worktree 与快照备份
        │   ├── operations.rs         # 合并执行、重建 test、批量回流与跨仓联动
        │   └── workbench.rs          # Commit 图谱、文件 Diff、暂存提交与日常操作
        ├── workflow/
        │   ├── config.rs             # .git-workflow.json 读写与默认规则模板
        │   └── rules.rs              # 分支分类正则与流向规则校验
        └── platform/
            ├── mod.rs                # Remote URL 解析、账号匹配与 Keyring 存储
            ├── gitlab.rs             # GitLab API v4 适配器
            └── github.rs             # GitHub REST API 适配器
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

### 3. 前端类型检查与 Rust 静态检查
```powershell
# 前端 TypeScript 检查
pnpm exec tsc --noEmit

# Rust 编译与 Clippy 静态检查
cd src-tauri
cargo check
cargo clippy --no-deps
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

### 2. GitHub Actions 自动打包与推送更新
已配置 `.github/workflows/release.yml` 与客户端自动更新（Ed25519 私钥存于 GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY`）：
1. 同步更新 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 中的版本号；
2. 提交并推送 `v*` 标签即可触发云端自动编译、签名、发布 Release 与 `latest.json`：
```powershell
git add -A
git commit -m "chore: release v0.2.0"
git tag -a v0.2.0 -m "Release v0.2.0"
git push origin main v0.2.0
```
3. 已安装 `v0.2.0` 及以上版本的电脑在启动或点击顶栏版本徽章后，会自动检测新版并一键下载签名包升级重启。
