# Git Branch Studio

<p align="center">
  <img src="./public/brand-icon.svg" width="76" height="76" alt="Git Branch Studio Logo" />
</p>

<p align="center">
  <strong>面向研发团队的多仓库 Git 分支治理、跨仓发布管控与提交度量工作台</strong><br/>
  桌面端客户端（Tauri v2） · IDE 可视化扩展（Cursor / VS Code） · 多 AI 平台 MCP 引擎（Antigravity / Cursor / Codex / WorkBuddy）
</p>

<p align="center">
  <a href="https://github.com/vaezxw/git-branch-studio/releases/latest"><img src="https://img.shields.io/badge/release-v1.0.0-06b6d4?style=flat-square" alt="Release v1.0.0" /></a>
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Tokio-orange?style=flat-square" alt="Rust" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square" alt="React 19" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-slate?style=flat-square" alt="Platform" />
</p>

结合 **SourceTree 级树形工作台与多分支 DAG 图谱**、**业务泳道流向规范治理**、**发布大师跨仓需求管控台**、**提交统计与代码热力图报表中心** 以及 **AI 开发平台 MCP / 扩展双栖接入体系**，彻底解决多项目并行研发中的：

- 分支命名混乱、`test` 测试分支反向污染主干与开发线
- 线上 `hotfix` 补丁漏合至发布线、客户定制线
- 多仓库联动迭代（如 Web + API + App）切上下文后**忘分支、漏合、冲突与回滚难**
- 多项目提交节奏不透明、周月报汇总繁琐、导出 Excel 乱码
- AI 辅助编程时在终端误执行 `git merge origin/test`、`git push --force` 等高危命令

> **立即体验**：前往 [GitHub Releases](https://github.com/vaezxw/git-branch-studio/releases/latest) 下载 Windows 桌面端安装包（`*-setup.exe` / `.msi`）、全平台 Cursor / VS Code 扩展（`*.vsix`）或各系统单文件引擎 `gbs`；桌面端、IDE 扩展与 `gbs` CLI 均支持在线一键检查并升级。

---

## 目录

- [界面展示](#界面展示)
- [一、核心功能全景](#一核心功能全景)
- [二、端到端操作指南（快速上手）](#二端到端操作指南快速上手)
- [三、规范配置文件（.git-workflow.json）](#三规范配置文件git-workflowjson)
- [四、技术架构与目录结构](#四技术架构与目录结构)
- [五、本地开发、构建与打包发布](#五本地开发构建与打包发布)
- [六、AI 开发平台插件接入指南](#六ai-开发平台插件接入指南)
- [七、数据安全与存储位置说明](#七数据安全与存储位置说明)
- [八、作者与联系反馈](#八作者与联系反馈)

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

## 一、核心功能全景

### 1. 发布大师 · 跨仓需求与发布管控台（v1.0.0 重磅新增）
面向同时负责多个项目、并行处理常规迭代 / 紧急插队 / 线上补丁 / 客户定制 / 未来规划的研发场景：
- **显式发布单模型**：不强制依赖跨仓分支同名，每条关联项独立保存 `{ 仓库, 源分支, 基线分支, 目标分支, 发布顺序 }`（例如 Web 合 `main`、App 合 `release/3.2.0` 可在同一张发布单内编排）。
- **4 层跨仓分支关联策略**：
  1. **联动新建分支**：一键统一填写分支名，同时允许每仓单独微调分支名并自动挂载到当前发布单；
  2. **智能发现**：自动按 **精确同名**、**跨仓同单号**（`ERP-204`、`#123` 及用户自定义 Issue 正则）和 **近似词根**（去除 `-web/-api/-app` 后缀）推荐候选发布单；
  3. **手动补绑**：随时按仓库模糊搜索并添加已有分支；
  4. **游离分支雷达**：自动揪出所有相对主干 `ahead > 0`、未合入主干、且未挂入任何发布单的活跃分支（支持仅看自己），发版前零遗漏兜底。
- **前瞻预检与冲突直跳**：
  - 支持 **「Fetch 并预检」** 与 **「一键全量预检」**，并发检测工作区脏文件、未完成 merge/rebase 操作、流程规则阻断、漏合线上 Hotfix、未推送提交与 `merge-tree` 冲突文件；
  - 发现冲突时一键直跳对应仓库的 **三路冲突解决器**；
  - 内置 **跨需求重叠文件热点预警**，提前暴露多个进行中需求修改同一文件的冲突风险。
- **编排执行、快照回滚与发版收尾**：
  - 支持 **一键合测（重组 `test`）** 与 **按序执行合并**，每步自动留存 `refs/gbs-backup/*` 快照并写入本单审计日志，支持按快照一键回滚（已推送远端的明确标红提醒人工 revert，绝不静默 force push）；
  - 支持 **多选发布单合并生成「窗口发版通告」**（复制 Markdown 或下载 `.md`）；
  - 发布后支持 **跨仓统一打同名 Tag** 与 **安全清理已合入本地源分支**。

### 2. 提交统计 · 代码热力图与报表中心（v1.0.0 重磅新增）
基于高性能并发统计后端 `collect_multi_repo_stats`，同时服务个人复盘、团队协作洞察与工作汇报：
- **6 大核心 KPI 与多维过滤**：累计提交、活跃仓库、参与成员、活跃天数（最长/当前连续 Streak）、净增减行数与均值、峰值单日；一次扫描后，切换人员/仓库/关键字/热力图指标均在前端毫秒级重算。
- **噪音文件过滤**：开启增删行统计时默认排除 `package-lock.json`、`pnpm-lock.yaml`、`yarn.lock`、`Cargo.lock`、`go.sum`、`dist/`、`build/`、`target/`、`*.min.js` 等噪音文件；支持自定义时间预设（今天 / 昨天 / 本周 / 本月 / 近 30/90 天 / 近半年 / 近 1 年 / 自定义）。
- **代码热力图 & 3 套纯同色系色盘**：
  - GitHub 风格贡献热力图（切换按提交次数 / 按改动行数，悬停看详情，点击任意日期格子下钻当日跨仓提交明细）；
  - **经典绿 / 科技蓝 / 火焰暖红** 3 套色盘自由切换并持久化，同步联动 **星期 × 小时活跃时段图**、**提交类型分布**、**项目/成员占比进度条** 与导出的 HTML/PDF 报告，全面适配暗色 / 浅色 / 液态玻璃三套主题。
- **作者别名归并 & 团队矩阵**：支持把同一人在多台电脑或不同邮箱下的 Git 身份合并统计；提供 **成员 × 项目仓库活跃度矩阵** 快速识别模块熟悉度。
- **全格式报表导出**：
  - **明细 CSV / 项目汇总 CSV / 成员汇总 CSV**（带 UTF-8 BOM，Excel 双击直开不乱码）；
  - **Markdown 报告 / 纯文本日报**（一键复制或下载 `.md`）；
  - **自包含可打印 HTML 单页报告**（零外部依赖，双击浏览器预览或 `Ctrl+P` 另存 PDF）。

### 3. 树形工作台 & 泳道拓扑画布（双视图）
- **树形列表工作台**：
  - 左栏区分 `LOCAL` / `REMOTES` / `TAGS` / `STASH`，展示 `↑N`/`↓N` 待推待拉计数与实时过滤框；
  - 右上 SVG 多轨 DAG 图谱（支持按日期/拓扑排序、分支筛选、搜索与分页）；
  - 右下双模 Diff 查看器（统一视图 ⇄ 左右分栏、词法高亮、**单个 Hunk 暂存/取消暂存/丢弃**、平铺 ⇄ 目录树切换、长提交说明折叠展开）；
  - 内置 **提交规范前缀助手、Scope 记忆、暂存区防呆体检**（拦截大文件、敏感文件名、`console.log` / `debugger` 与疑似明文密钥）以及 **未暂存改动勾选批量丢弃**。
- **业务泳道拓扑画布**：
  - 按 `.git-workflow.json` 自动分道到 `production`、`release`、`integration (test)`、`feature`、`hotfix`、`customer`、`other`；
  - 支持泳道折叠、列数切换、分支搜索与 **拖拽连线无感预检**（基于 `git merge-tree --write-tree`，不切分支测出冲突，无冲突即可本地隔离 Worktree 合并或推送提 MR/PR）。

### 4. 分支治理、急救工具箱与平台协同
- **一键「重组 `test`」**：勾选待测分支并排序，先执行 Dry-run 预演定位冲突分支，再从干净主干重建并留存快照。
- **Hotfix 漏合追踪与批量回流**：基于 Git Patch-ID（`git log --cherry-pick --right-only`）精准识别缺失补丁，一键多选目标分支批量 Cherry-pick 回流。
- **客户定制分支版本矩阵**：集中监控所有 `custom/*` 分支相对主干的偏差与补丁缺口。
- **Git 进阶急救工具箱**：三路冲突解决器、Reflog 时光机、交互式 Rebase（`pick / reword / squash / fixup / drop`）、Git Bisect 二分缺陷排查、并行 Worktree 管理、单文件历史与任意两提交差异对比、陈旧分支安全清理。
- **双平台协同 & 安全保障**：支持 GitLab（含自建内网 + 跳过自签名 TLS）与 GitHub，显示卡片 MR/PR 与 CI 状态、直发 Release 与 Tag；Token 加密存于系统凭据管理器；所有高危写操作自动生成 `refs/gbs-backup/*` 快照并可随时回滚。
- **效率与内置帮助**：
  - 全局 **`Ctrl + K`** 命令面板、一键工作流宏流水线、自定义主题右键菜单；
  - Issue 单号超链接规则、可选 15 分钟后台 Fetch 提醒、**脱敏工作区配置导出/导入（`v1.1` 已含发布单与作者别名）**；
  - **全新双栏图文操作手册**（6 大分类、13 个专题章节、9 张流程图解、全文搜索）与 **独立「存储位置与数据分布」弹窗**；
  - 浅色 / 深色 / 跟随系统 / 液态玻璃四套主题与任意主题色自定义；Ed25519 签名在线检查更新与安全一键卸载。

---

## 二、端到端操作指南（快速上手）

### 场景 A：新项目日常开发与规范提测
1. **添加仓库**：在首页或「多仓总览」点击「添加仓库」或「扫描目录」，可创建自定义项目组（如“3.0 项目组”）。想先零风险体验可点击「加载演示仓库」。
2. **确认规范**：打开仓库 → 点击顶栏「分支规范」，确认或生成 `.git-workflow.json`（可一键同步至多个仓库）。
3. **规范建分支**：点击顶栏「新建分支」选择 `feat/*` 或 `hotfix/*`，工具会默认基于 `main` 切出，避免误从 `test` 拉代码。
4. **开发与提交**：在「树形列表」查看改动、按文件或 Hunk 局部暂存、通过风险体检后提交；外部终端操作后 `.git` 监听会自动同步界面。
5. **提测与合入**：单仓点击「重组 `test`」并先跑 Dry-run 预演，确认无冲突后正式重建；验收通过后切到「泳道画布」从源分支右锚点拖向目标分支左锚点完成无感预检并合并 / 提 MR。

### 场景 B：多项目 / 跨仓联动迭代发版（发布大师）
1. 在右上角 `⋯` 菜单（或 `Ctrl+K`、多仓总览工具栏）打开 **「发布大师 · 跨仓管控」**。
2. 新建或通过 **「智能发现」** 一键聚合跨仓同名 / 同单号 / 近似词根分支，再到 **「游离雷达」** 检查有没有漏绑的活跃分支。
3. 查看 **「重叠预警」** 排查多个需求是否改到相同文件；点击 **「Fetch 并预检」** 获取最新远端状态并执行全量冲突/规则/Hotfix 漏合预检。
4. 如有冲突，点击 **「打开该仓解决冲突」** 直跳三路冲突解决器。
5. 调整仓库发布顺序（如 API → Web → App），先点 **「一键合测 (重组 test)」**，测试通过后点 **「按序执行合并」**（自动记录每仓 `backupRef` 快照，支持随时在执行日志里一键回滚）。
6. 多选本次窗口涉及的发布单 → 点击底部 **「复制通告 / 下载 `.md`」** 输出发版通知；在「发布收尾」卡片中可统一打同名 Tag 并安全清理已合入源分支。

### 场景 C：个人复盘、团队统计与导出报表
1. 在右上角 `⋯` 菜单（或 `Ctrl+K`、多仓总览工具栏）打开 **「提交统计 / 日报」**。
2. 选择时间范围（推荐「近 90 天」查看饱满热力图），一次扫描后自由切换「全部成员 / 仅自己 / 多选成员」、仓库和搜索关键字。
3. 点击热力图右上角色盘切换 **经典绿 / 科技蓝 / 火焰暖红**，点击任意日期格子可下钻查看当日跨仓提交明细。
4. 若同一成员有多个邮箱或用户名，前往 **「成员统计」→「作者别名归并」** 添加规则，保存后所有指标实时重算。
5. 在底部一键导出 **明细 / 项目 / 成员 CSV**（Excel 直开）、**Markdown 报告** 或 **可打印 HTML / PDF 单页报告**。

### 常用快捷键与入口
| 快捷方式 / 入口 | 说明 |
| :--- | :--- |
| **`Ctrl + K` / `Cmd + K`** | 唤起全局命令面板（秒开仓库、切分支、直达发布大师 / 提交统计 / 冲突解决 / 操作手册 / 存储位置） |
| **`Esc`** | 关闭当前弹窗或右键菜单 |
| **右上角 `⋯` 菜单** | 跨仓工具（发布大师、提交统计）、存储位置与数据分布、操作手册、关于与联系、检查更新、卸载清理 |
| **单仓顶栏 `?` 图标** | 打开双栏图文操作手册（13 章全功能说明 + 全文搜索） |
| **左上角品牌 Logo** | 打开「关于 Git Branch Studio」（版本、作者联系与分享下载链接） |

---

## 三、规范配置文件（`.git-workflow.json`）

没有配置文件的仓库会自动使用默认规则；点击工具栏配置图标即可可视化编辑、生成或同步至多个仓库：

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

## 四、技术架构与目录结构

采用 **“一核、双通道、多形态”**（Cargo Workspace + 统一前端传输抽象）架构：

| 层级 | 核心技术与依赖 | 职责说明 |
| :--- | :--- | :--- |
| **共享核心引擎 (`gbs-core`)** | Rust (`tokio`, `serde`, `regex`, `notify` v8, `reqwest`, `keyring`) | 原生 Git CLI 调度（隐藏 Windows 控制台黑框、注入 `LC_ALL=C` 与 `core.quotepath=false`）、跨进程写锁、隔离 Worktree、发布发现与预检引擎、跨仓提交统计、GitLab/GitHub 适配与 `.git` 监听 |
| **统一原生入口 (`gbs-cli`)** | Rust single binary (`gbs` / `gbs.exe`) | 提供 `gbs mcp`、`gbs rpc`、`gbs setup`、`gbs check-cmd`、`gbs upgrade`、`gbs doctor`、`gbs open` |
| **桌面运行时 (`src-tauri`)** | Tauri v2 | 轻量桌面外壳、原生对话框、Ed25519 签名在线更新与 `gbs://` 深度链接直开 |
| **IDE 扩展宿主 (`packages/vscode-extension`)** | TypeScript + VS Code Extension API | 托管全平台 `gbs` 进程、桥接 Webview RPC 与文件监听、一键接入 MCP 与在线 `.vsix` 升级 |
| **前端视图框架 (`src/`)** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Zustand v5 + `@xyflow/react` v12 | 统一 `TransportAdapter`（兼容 Tauri / VS Code Webview / MCP App）、树形/泳道双视图、发布大师、代码热力图与报表导出、双栏图文手册 |

```text
git-branch-studio/
├── Cargo.toml                        # Rust Workspace 根配置 (gbs-core / gbs-cli / src-tauri)
├── crates/
│   ├── gbs-core/src/git/             # analyzer / operations / release / extras / workbench / advanced / worktree
│   └── gbs-cli/                      # 单文件原生程序 gbs (mcp / rpc / setup / upgrade / check-cmd / doctor / open)
├── packages/vscode-extension/        # Cursor / VS Code / Windsurf 通用 .vsix 扩展
├── plugins/                          # antigravity / cursor / codex / workbuddy / shared skills
├── src/
│   ├── api/                          # transport.ts / tauri.ts / storage.ts
│   ├── components/                   # ReleaseMasterModal / WorkReportModal / CommitHeatmap / HelpModal / StorageInfoModal / ...
│   ├── data/                         # changelog.ts / helpGuideData.ts
│   ├── stores/                       # useRepoStore / useGlobalToolsStore / useUpdateStore / ...
│   ├── utils/                        # commitStats.ts / releasePlans.ts / issueLinks.ts / ...
│   └── views/                        # TreeWorkbenchView / SwimlaneCanvas / MultiRepoOverview / HotfixTrackerView / CustomerMatrixView
└── src-tauri/                        # Tauri v2 桌面端外壳
```

---

## 五、本地开发、构建与打包发布

### 前置依赖
- **Git**：建议 `2.38+`（支持 `git merge-tree --write-tree` 无感冲突预检）
- **Node.js**：`20+` 与 **pnpm**
- **Rust 工具链**：`rustc` / `cargo`（Windows 需安装 Visual Studio C++ Build Tools 与 WebView2 运行时）

### 常用命令
```powershell
# 安装依赖 & 启动桌面端开发模式（完整功能）
pnpm install
pnpm tauri dev

# 前端类型检查 & MCP App 单文件构建
pnpm exec tsc --noEmit
pnpm run build:mcp-app

# Rust 编译与单元测试
cargo check --workspace
cargo test --workspace

# 桌面端打包（生成 NSIS / MSI / 可执行文件）
pnpm tauri build

# 编译单文件原生二进制 gbs
cargo build --release -p gbs-cli
```

### GitHub Actions 自动发布
推送 `v*` 标签即可触发 `.github/workflows/release.yml` 自动打包 Windows 桌面端签名包（`latest.json`）、全平台 `gbs` 二进制与通用 `.vsix` 扩展包：
```powershell
git add -A
git commit -m "chore: release v1.0.0"
git push origin main
git tag -a v1.0.0 -m "Release v1.0.0"
git push origin v1.0.0
```

---

## 六、AI 开发平台插件接入指南

| 目标平台 | 支持形态 | 核心能力 |
| :--- | :--- | :--- |
| **Cursor** | `.vsix` 扩展 + Local Plugin | 侧边栏/编辑区完整工作台、15 个 `gbs_*` 工具、自动在线更新 |
| **VS Code / Windsurf / Trae** | `.vsix` 扩展 + `MCP` | 侧边栏/编辑区完整工作台、一键写入 `.vscode/mcp.json` |
| **Antigravity** | 原生 Plugin + **MCP Apps (SEP-1865)** | 15 个工具 + 交互面板，支持将冲突文件反向交给 AI 解冲突 |
| **OpenAI Codex** | CLI / Desktop / IDE | 共享 `gbs mcp`、支持 `gbs check-cmd` 作为 `PreToolUse` 守卫 |
| **WorkBuddy / CodeBuddy** | 自定义连接器 (`stdio`) + Skill | 零配置接入 `gbs mcp` 与分支治理 SOP |

一键接入命令：
```powershell
.\gbs.exe setup                    # 自动探测本机已安装平台并配置
.\gbs.exe doctor --repo .          # 自检 Git 环境、平台账号与仓库规则
.\gbs.exe upgrade --check          # 检查新版 gbs
.\gbs.exe check-cmd "git status"   # 高危 Git 命令前置规则校验
.\gbs.exe open .                   # 从终端唤起桌面端打开当前仓库
```

---

## 七、数据安全与存储位置说明

点击客户端右上角 **`⋯` → 存储位置与数据分布** 可随时查看当前机器上的真实路径，并支持一键复制与打开目录：
- **程序位置**：安装版位于你选择的安装目录；开发模式位于 `target/debug/git-branch-studio.exe`，两者程序本体互不覆盖。
- **应用数据目录**：存放 `platform-accounts.json`（仅元信息，不含明文 Token）与 CLI/MCP 的 `ui-storage.json`。
- **平台令牌**：加密存放于操作系统凭据管理器（服务名 `git-branch-studio`），绝不明文落盘。
- **界面配置 / 发布单 / 作者别名**：保存在前端 `localStorage`（桌面正式版与开发版按 origin 各自隔离），可通过「导出脱敏配置（`v1.1`）」随时备份与迁移。
- **Git 安全快照**：保存在各自仓库的 `.git/refs/gbs-backup/*`，绝不污染业务提交历史。

---

## 八、作者与联系反馈

- **作者 / 维护者**：`vaezxw`
- **GitHub 开源仓库**：[https://github.com/vaezxw/git-branch-studio](https://github.com/vaezxw/git-branch-studio)
- **问题与建议反馈**：[GitHub Issues](https://github.com/vaezxw/git-branch-studio/issues)
- **联系邮箱**：`2148983461@qq.com`
- **微信号**：`One_Plus_Vae`
