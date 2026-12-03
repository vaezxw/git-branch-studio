# 《Git Branch Studio 多 AI 平台插件化接入可行性计划书》

## 一、核心痛点与产品价值重构

当前研发团队全面转向 AI 编程后，出现了一个显著的治理缺口：

1. **AI 裸跑 Git 命令风险极高**：Agent 直接在终端执行 `git merge` / `git pull` / `git reset` 时，不了解团队的 `.git-workflow.json` 规范，极易把 `test` 分支污染合入 `main` 或 `feat/*`，且缺乏前置冲突预演与自动快照回滚。
2. **上下文割裂**：研发 80% 的时间停留在 Cursor / Antigravity / Codex / WorkBuddy 中，为了看 DAG 图谱、排查 Hotfix 漏合、重组 `test` 分支不得不频繁切出到独立桌面客户端。

将 **Git Branch Studio（以下简称 GBS）** 插件化接入各 AI 平台，核心不是“硬塞一个完整桌面端进编辑器”，而是拆解为**两层互补能力**：

- **给 AI 用的“治理工具链层”（Agent 原生）**：通过 **MCP（Model Context Protocol）+ Agent Skills + Hooks**，把分支规则校验、`merge-tree` 无感预检、隔离 Worktree 合并、`test` 重组、Hotfix 漏合追踪、自动快照回滚封装成标准化工具。AI 不再直接裸跑高危 Git 命令，而是调用 GBS 的确定性引擎。
- **给人看的“可视化驾驶舱层”（嵌入式 UI）**：在支持 UI 宿主的平台中，通过 **VS Code Webview 扩展** 与 **MCP Apps（SEP-1865）** 直接复用现有的 React 19 图谱、泳道画布与 Diff 视图。

---

## 二、现有代码资产与改造成本实测

在对 `git-branch-studio`（当前 `v0.3.3`）源码进行架构审计后，发现工程分层非常干净，**剥离 Tauri 桌面外壳的成本远低于预期**：

| 维度 | 现状实测 | 改造成本评估 |
| :--- | :--- | :--- |
| **前端通信边界** | 所有后端调用（约 40 个命令、3 个事件订阅）已 100% 统一收口在 [tauri.ts](../src/api/tauri.ts) | **低**：抽离一层 `TransportAdapter` 接口即可在 Tauri / VS Code Webview / MCP App 间无缝切换，UI 组件与 Zustand Store 基本零重写 |
| **后端核心引擎** | `git/analyzer.rs`、`git/operations.rs`、`git/workbench.rs`、`git/worktree.rs`、`workflow/*`、`platform/gitlab.rs`、`platform/github.rs` 均为纯 Rust + Tokio 逻辑 | **极低**：可直接抽离为独立 crate `gbs-core` |
| **Tauri 耦合触点** | 仅存在 **3 处** 轻量耦合：<br>1. `git/executor.rs` 推送 `git://op-progress` 进度<br>2. `platform/mod.rs` 获取配置目录存 `platform_accounts.json`（Token 已用 `keyring` 存系统凭据库）<br>3. `watcher.rs` 发射文件变更事件 | **低**：将 `AppHandle` 替换为 `ProgressSink` trait 与 `data_dir: PathBuf` 参数即可完全解耦，预计 1–2 人日完成 |
| **跨端凭据复用** | `platform/mod.rs` 已使用 `keyring`（服务名 `git-branch-studio`） | **天然优势**：桌面端与所有 AI 平台插件共用同一份系统凭据与账号配置，配置一次全端免登 |

---

## 三、目标 AI 平台扩展生态调研与适配矩阵

各主流 AI 开发平台虽形态不同，但底层已全面收敛到 **MCP + Agent Skills +（部分支持）UI 宿主** 三大标准：

| 目标平台 | 产品形态 | AI 能力接入标准（给 Agent 用） | 可视化 UI 嵌入方式（给研发看） | 推荐接入形态 | 适配度 |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **Cursor** | VS Code 内核 AI IDE | 原生 MCP（`~/.cursor/mcp.json` / 一键安装）、Cursor Plugins（Rules `.mdc` + Skills + Commands + MCP）、`vscode.cursor` 扩展 API 程序化注册 MCP | 原生兼容 **VS Code Extension（`.vsix`）Webview**，可挂侧边栏 / 编辑器 Tab | **`.vsix` 插件（内嵌 Webview + 自动注册 `gbs mcp`）+ Cursor Skill/Rule 包** | ★★★★★ |
| **反重力（Antigravity）** | AI IDE + 多智能体工作台 | 原生 **Plugin Bundle**（`plugin.json` + `mcp_config.json` + `skills/` + `rules/AGENTS.md` + `hooks.json`），零配置自动发现 | **双栖支持**：<br>1. 原生 **MCP Apps（SEP-1865）**，通过 `ui://` 资源直接注册对话卡片、侧边栏辅助面板（`aux_pane`）和左侧全局全屏视图（`global`）<br>2. IDE 侧同时兼容 `.vsix` | **Antigravity 原生 Plugin（含 `gbs mcp` + MCP Apps 单文件 UI + Skills）** | ★★★★★ |
| **OpenAI Codex** | CLI + Desktop App + IDE 扩展（共享 `~/.codex/config.toml`） | 原生 MCP（`codex mcp add` / `config.toml`）、Agent Plugins（`plugin.json` + `skills/` + `mcp.json`）、同步 **Hooks（`PreToolUse`）** 拦截高危命令 | 终端/桌面端以结构化对话为主（渐进兼容 MCP Apps）；在 VS Code/Cursor 内运行时与 `.vsix` 面板协同；支持 `gbs://` 深度链接一键拉起桌面工作台 | **Codex Agent Plugin（`gbs mcp` + `SKILL.md` + 高危 Git 拦截 Hook）** | ★★★★☆ |
| **WorkBuddy**（腾讯云智能体桌面端，关联 CodeBuddy） | 全场景本地优先 AI 桌面端 | 原生 **连接器（MCP Server，stdio/SSE）** + **Skills（ZIP / Skill Hub 导入 `SKILL.md`）** | 无传统 IDE 侧边栏宿主，以任务卡片与 Markdown 汇报为主；重度可视化可通过 `gbs://` 唤起桌面版或本地轻量 Web 视图（CodeBuddy IDE 用户则直接用 `.vsix`） | **WorkBuddy Skill 包（ZIP）+ 自定义 MCP 连接器配置** | ★★★★☆ |
| **延伸收益平台**（VS Code Copilot / Windsurf / Trae / Claude Code） | IDE / CLI | 全部原生支持 MCP + `SKILL.md` | VS Code 内核家族全部直接安装同一份 `.vsix` | **几乎零额外开发成本自动覆盖** | ★★★★★ |

---

## 四、总体技术架构：“一核、双通道、多形态”

为了避免为每个平台维护一套独立代码导致版本分裂、稳定性崩塌，采用 **One Core, Dual Channel, Multi-Surface（一核、双通道、多形态）** 架构：

```mermaid
flowchart TD
    subgraph Surfaces["多平台宿主形态（Multi-Surface）"]
        A1["Tauri 桌面客户端（保留独立完整体验）"]
        A2["VS Code / Cursor / Windsurf 扩展 (.vsix)"]
        A3["Antigravity 原生 Plugin (含 MCP Apps UI)"]
        A4["Codex / WorkBuddy / Claude Code (MCP + Skills + Hooks)"]
    end

    subgraph Frontend["统一前端 UI 层（packages/ui，复用 React 19）"]
        UI["DAG 图谱 / 泳道画布 / Hotfix 追踪 / Diff 查看器"]
        TA["TransportAdapter 抽象层 (Tauri / Webview / MCP App)"]
        UI --> TA
    end

    subgraph Protocol["双通道接入层（单一原生二进制 gbs.exe / gbs）"]
        P1["gbs mcp（stdio MCP Server + SEP-1865 ui:// 资源）"]
        P2["gbs rpc（JSON-RPC over stdio / 本地 IPC）"]
        P3["gbs check-cmd / doctor（命令行子命令，供 Hooks / 诊断使用）"]
    end

    subgraph Core["统一 Rust 核心引擎（crates/gbs-core）"]
        C1["Git Executor & Analyzer (merge-tree / Patch-ID)"]
        C2["Workflow Rules (.git-workflow.json 校验)"]
        C3["Worktree 隔离执行 & refs/gbs-backup 快照"]
        C4["跨进程仓库写锁 & Watcher"]
        C5["GitLab / GitHub API + 系统 Keyring 凭据"]
    end

    A1 --> TA
    A2 --> TA
    A3 -->|"iframe postMessage"| TA
    TA -->|"Tauri IPC"| Core
    TA -->|"VS Code postMessage"| P2
    TA -->|"app.callServerTool()"| P1
    A3 -->|"MCP stdio"| P1
    A4 -->|"MCP stdio / Hooks"| P1
    A4 -.->|"PreToolUse 校验"| P3
    P1 --> Core
    P2 --> Core
    P3 --> Core
```

### 1. 后端重构：Cargo Workspace 拆分与单二进制交付

将现有 `src-tauri` 重构为 Cargo Workspace：
- **`crates/gbs-core`**：纯 Rust 业务库，零 Tauri 依赖。提供 `ProgressSink` 抽象、`default_data_dir()`（与 Tauri `com.gitbranchstudio.app` 目录一致）与跨进程文件写锁，完整封装现有的 Git 治理、泳道规则、快照回滚与 GitLab/GitHub 适配逻辑。
- **`crates/gbs-cli`（编译为单文件二进制 `gbs` / `gbs.exe`）**：
  - `gbs mcp`：启动标准 MCP Server（`stdio` 模式），暴露精炼的治理工具（后续 Phase 3 补充 SEP-1865 `ui://` 视图资源）。
  - `gbs check-cmd`：超轻量快速校验命令，专供 Codex / Antigravity / Claude Code 的 `PreToolUse` Hook 拦截违规 Git 命令。
  - `gbs doctor`：本地环境、Git 版本、凭据与仓库规则健康检查。
  - `gbs rpc`（Phase 2 扩展）：供 VS Code / Cursor 扩展通过子进程 `stdio` JSON-RPC 通信。
- **`src-tauri`**：纯桌面外壳，直接依赖 `gbs-core`。

### 2. MCP 能力设计：面向 AI 的“高内聚语义工具 + 分层安全”

**切忌**把 [tauri.ts](../src/api/tauri.ts) 里的 40 个 UI 细粒度接口原样映射成 MCP Tool（会严重污染大模型上下文并增加误调用率）。按 AI 研发高频场景提炼为 **12 个高内聚治理工具**（Phase 1 优先落地全部 12 个核心治理与协同工具；Phase 3 追加 `gbs_open_workbench` 与 `visibility: ["app"]` 的 UI 专属工具）：

| 类别 | MCP Tool 名称 | 核心能力 | 安全等级与策略 |
| :--- | :--- | :--- | :--- |
| **只读感知与规范诊断** | `gbs_inspect_repo` | 返回分支角色分类、HEAD、领先/落后、工作区状态、规则摘要 | 只读，自动执行 |
| | `gbs_init_workflow_config` | 初始化或读取仓库 `.git-workflow.json` | 仅创建默认规范文件 |
| | `gbs_preview_merge` | 按 `.git-workflow.json` 校验流向 + `merge-tree` 无感测算冲突文件 | 只读，自动执行 |
| | `gbs_scan_hotfix_gaps` | 基于 Patch-ID 扫描活跃 `hotfix/*` 在 `main`/`release`/`test`/`custom` 的漏合提交 | 只读，自动执行 |
| **规范化安全写操作** | `gbs_create_branch` | 按命名规范与允许基线创建分支（防从 `test` 拉分支） | 自动拦截违规基线 |
| | `gbs_execute_merge` | 强制先过规则校验 + 自动创建 `refs/gbs-backup/*` 快照 + 隔离 Worktree 合并 | 两阶段护栏：需 `confirmed=true` |
| | `gbs_rebuild_test` | 支持 `dry_run=true` 预演定位冲突分支，确认后安全重组 `test` | 强制先 `dry_run` 且需 `confirmed=true` |
| | `gbs_sync_hotfix_batch` | 批量 Cherry-pick 回流漏合补丁，自动留存快照 | 需 `confirmed=true` + 自动快照 |
| | `gbs_list_backups` | 列出 `refs/gbs-backup/*` 快照 | 只读，自动执行 |
| | `gbs_rollback_backup` | 一键恢复目标分支到指定历史快照 | 需 `confirmed=true` |
| **平台协同** | `gbs_remote_mrs` | 查询开放 MR/PR 与 CI 状态 | 只读，复用系统 Keyring 凭据 |
| | `gbs_create_mr` | 规则校验后创建 GitLab MR / GitHub PR | 需 `confirmed=true` |
| **可视化入口（Phase 3 MCP Apps）** | `gbs_open_workbench` / `gbs_ui_*` | 返回 `ui://gbs/workbench.html`（`aux_pane` / `global`）及对模型隐藏的 `["app"]` 工具 | 渐进增强，不支持 UI 的宿主自动降级为 Markdown |

### 3. 配套 Agent Skills & Hooks（提升 AI 使用准确率的关键）

- **跨平台 `SKILL.md`（一套标准通吃 Cursor / Codex / Antigravity / WorkBuddy）**：定义团队 Git 研发 SOP——创建分支前先读规范、合并前必调 `gbs_preview_merge`、发版前必跑 `gbs_scan_hotfix_gaps`、严禁从 `test` 拉取代码到功能分支。
- **高危拦截 Hook（`gbs check-cmd`）**：在 `PreToolUse` 钩子中检查即将执行的 Shell 命令，一旦命中违规 `git merge`/`git pull`/`git push --force`，直接拦截并提示 AI 改用 GBS MCP 工具。

### 4. 前端 UI 多端复用策略（Phase 2 / Phase 3）

1. **桌面版（Tauri）**：走原生 `invoke` / `listen`，保持完整多仓标签页、自动更新与卸载功能。
2. **IDE 扩展版（`.vsix` Webview）**：通过 `vscode.postMessage` 与 Extension Host 通信，由 Extension Host 转发给 `gbs rpc` 子进程；自动绑定当前 IDE Workspace 仓库，支持从 Diff 跳转 IDE 原生编辑器。
3. **MCP Apps 版（Antigravity 等）**：用 `vite-plugin-singlefile` 将核心视图打包为单文件 HTML（< 10 MiB），通过 `@modelcontextprotocol/ext-apps` 通信并自动继承宿主主题色。

---

## 五、生产级“稳定使用”核心保障体系

1. **零运行时依赖**：Rust 编译为单文件原生可执行程序 `gbs.exe` / `gbs`，不依赖 Node.js (`npx`) 或 Python (`uvx`)，企业内网断网也能 100% 稳定冷启动。
2. **跨进程并发写锁**：在 `gbs-core` 引入基于路径哈希锁文件的跨进程写锁（配合进程内 `Mutex`），桌面端、Cursor 插件、Antigravity 并发操作同一仓库时自动串行排队，杜绝 `.git/index.lock` 损坏。
3. **MCP 协议通道防污染与自愈**：`gbs mcp` 严格隔离 `stdout` 专供 JSON-RPC 帧输出；日志与错误写入 `stderr`；IDE 扩展层支持异常退出退避重启。
4. **AI 破坏性操作护栏**：所有写入类 MCP 工具均强制执行“预览/确认（`confirmed=true`）+ 自动快照（`refs/gbs-backup/*`）”双保险，支持随时回滚。
5. **跨平台统一分发**：借助 GitHub Actions Release 流水线同步构建 Tauri 安装包、`gbs` 二进制、`.vsix` 扩展与各平台插件配置包。

---

## 六、分阶段实施路线图

| 阶段 | 核心目标 | 关键交付物 | 预计周期 |
| :--- | :--- | :--- | :--- |
| **Phase 1（立即启动）** | 内核解耦与全平台 MCP + Skills MVP | `crates/gbs-core`、`crates/gbs-cli`（`gbs mcp` / `check-cmd` / `doctor`）、`plugins/`（Antigravity / Cursor / Codex / WorkBuddy 配置包）及本机 Antigravity 实装验证 | 1–1.5 周 |
| **Phase 2** | VS Code / Cursor 通用嵌入式 UI 扩展 | `TransportAdapter` 抽象、`gbs rpc`、`packages/vscode-extension`（`.vsix` 内嵌 Webview + 自动注册 MCP） | 1.5–2 周 |
| **Phase 3** | Antigravity 原生 MCP Apps 深度集成 | 单文件构建、`ui://` 泳道/预检/Hotfix 卡片、`aux_pane` & `global` 入口、反向对话解冲突 | 1 周 |
| **Phase 4** | 工程化发布与团队一键接入 | `gbs setup` 一键探测配置、`gbs://` 深度链接、多平台 CI Release 流水线 | 1 周 |

---

## 七、潜在风险与应对预案

| 风险点 | 影响范围 | 应对方案 |
| :--- | :--- | :--- |
| **MCP Apps 跨平台成熟度不一** | 目前 Antigravity 对 SEP-1865 支持最深，WorkBuddy 和 Codex CLI 以文本为主 | 遵循**渐进增强**：MCP Tool 永远同时返回 Markdown `content` 与 `structuredContent`，不支持 UI 的宿主完美降级 |
| **大仓库 Diff / 历史图谱触发载荷上限** | MCP Apps 单次轨迹结果限制 1 MiB，超大会截断 | 对话返回仅带摘要与有限条数提交；重型图谱和文件 Diff 走 `visibility: ["app"]` 的 App-only 工具按需分页拉取 |
| **Windows 企业环境自签名证书 / 杀毒误报** | 内网 GitLab TLS 校验、未签名 exe 被拦截 | 沿用 `reqwest` (`native-tls`) + `insecure_tls` 配置；二进制纳入签名或内部制品库白名单分发 |
| **多端监听抢占资源** | 大型 Monorepo 同时运行多个文件监听器 | IDE 扩展复用 VS Code 原生文件监听或仅对激活仓库防抖监听 |
