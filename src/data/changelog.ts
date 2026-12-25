import pkg from "../../package.json";

export const APP_VERSION = pkg.version;

export const APP_REPO_URL = "https://github.com/vaezxw/git-branch-studio";
export const APP_RELEASES_URL =
  "https://github.com/vaezxw/git-branch-studio/releases";
export const APP_LATEST_RELEASE_URL =
  "https://github.com/vaezxw/git-branch-studio/releases/latest";
export const APP_ISSUES_URL =
  "https://github.com/vaezxw/git-branch-studio/issues";

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  notes: string;
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: "0.5.1",
    date: "2026-12-25",
    title: "全局资源与稳定性加固：子进程超时保护、Rebase 临时目录守卫、Watcher 上限与事件/内存防泄漏",
    notes: `### 本版重点加固
- **Git 子进程超时与锁保护**：为 \`run_with_stdin\`、\`run_git_noninteractive\` 与交互式 Rebase 补充 120s 超时控制与 \`kill_on_drop\`，避免钩子或凭据助手挂起导致仓库写锁长期占用。
- **交互式 Rebase 临时目录 RAII 清理**：异常退出或完成时自动清理临时目录；遇到冲突暂停时保留消息脚本目录，确保解决冲突后点「继续 Rebase」正常执行 \`reword / squash\`。
- **文件监听与前端防泄漏加固**：\`RepoWatcherState\` 增加最多 8 个活跃监听器的 FIFO 淘汰上限，防止多仓常驻过多 OS 句柄；修复 \`App.tsx\` 异步事件监听竞态泄漏、树形工作台拖拽缩放卸载清理、多仓切换非活跃 Diff 大文本内存释放及配置导出 Blob URL 延迟回收。`,
  },
  {
    version: "0.5.0",
    date: "2026-12-25",
    title: "全栈工作台能力跃升：Hunk 局部暂存/丢弃、三路冲突解决、Reflog/Rebase/Bisect/Worktree、发版助手、多仓协同与 Ctrl+K 命令面板",
    notes: `### 本版重大升级
- **Diff 代码块级操作 & 目录树视图**：DiffViewer 支持单个 Hunk 的「+ 暂存此块」「- 取消暂存此块」「丢弃此块」；工作区与提交文件清单支持「平铺 ⇄ 目录树」切换及整个目录一键暂存/取消暂存。
- **单文件历史 & 任意提交差异对比**：右键任意文件可打开历史变更时间线与 Diff；提交图谱支持设为基准并与任意目标提交对比差异（支持一键对调方向）。
- **提交规范辅助 & 暂存区防呆体检**：提交框提供 \`feat / fix / refactor / style / docs / chore\` 快捷前缀、仓库 Scope 记忆、基于暂存列表的智能草稿生成，以及提交前自动体检（扫描超大文件、敏感凭证文件名、新增 \`console.log\` / \`debugger\` 与疑似明文密钥）。
- **Git 进阶排错与急救工具箱**：
  - **三路冲突解决器**：逐块选择「采用当前 / 采用传入 / 保留双方」或手工编辑全文，标记已解决后一键 Continue 或 Abort；
  - **Git Reflog 时光机**：在安全快照弹窗中切换至 Reflog 轨迹，救回外部终端误删或误 Reset 的分支提交；
  - **交互式 Rebase**：提交图谱右键节点可对上方提交进行排序、\`pick / reword / squash / fixup / drop\` 整理（自动存快照）；
  - **Git Bisect 二分向导 & 并行 Worktree 管理**：支持二分定位引入缺陷的提交，以及旁路目录创建、打开和清理 Worktree。
- **多仓协同、发版助手、MR 合并 & 规则编辑器**：多仓总览新增 **批量 Pull / 批量切分支 / 批量重组 test**；新增语义化发版助手（生成区间 Release Notes、推送 Tag 并直发 GitHub/GitLab Release）；泳道卡片右键支持平台直接 Merge/Squash MR；新增 \`.git-workflow.json\` 可视化编辑器与多仓同步。
- **效率增强与视觉修复**：新增全局 \`Ctrl+K\` 命令面板、一键工作流宏流水线、Commit 单号超链接规则、脱敏配置导出/导入、15 分钟可选后台 Fetch 提醒与操作报错 AI 上下文一键复制；并修复液态玻璃主题下使用说明等弹框透底显示竖线的问题。`,
  },
  {
    version: "0.4.2",
    date: "2026-12-25",
    title: "长提交说明折叠展开优化 & 未暂存改动勾选批量丢弃",
    notes: `### 本版重点优化
- **提交说明折叠与展开**：当提交记录包含较长多行说明（Commit Body）时，详情头部默认精简展示前 2 行预览，确保下方「改动文件清单」与 Diff 查看器始终清晰可见；支持一键「展开全部说明 / 收起提交说明」（展开区内置独立滚动限制，不挤压文件清单）及一键复制完整提交说明。
- **未暂存改动一键批量丢弃**：未暂存区标题栏与文件右键菜单新增「批量丢弃」入口，点击后唤起独立勾选弹窗，支持按「全部 / 已修改 / 未追踪」分类筛选、路径关键字过滤、全选/清空与自由勾选，精准批量还原本地修改或清理未追踪文件（后端支持分批处理海量路径）。`,
  },
  {
    version: "0.4.1",
    date: "2026-12-07",
    title: "修复浅色与液态玻璃主题下代码分栏与日报列表悬停暗色背景",
    notes: `### 本版重点修复
- **悬停高亮视觉精修**：补齐浅色模式（Light）与液态玻璃模式（Liquid Glass）下半透明 \`hover:bg-[#121721]/60\` 与 \`hover:bg-[#131924]/60\` 的主题覆写，消除 Diff 左右分栏及跨仓日报提交列表鼠标悬停时出现的深黑条带，改以通透轻柔的主题色微光提示当前行。`,
  },
  {
    version: "0.4.0",
    date: "2026-12-07",
    title: "日常高频工作台全面补全（Stash / Tag / 忽略 / 陈旧分支清理）& Diff 分栏高亮 + 跨仓日报",
    notes: `### 本版重点升级
- **Stash 贮藏区全流程 & 切分支阻塞引导**：左侧工作台新增「贮藏区」分组与快捷贮藏入口（支持包含未追踪新文件），支持在右侧预览 Stash 文件差异及一键 \`Apply / Pop / Drop\`；切换分支若遇未提交改动冲突，自动弹窗引导一键「Stash 并切换」。
- **Tag 标签管理与语义化发版辅助**：左侧树支持浏览标签并定位提交，支持在提交行/详情栏一键创建轻量或附注标签（智能推荐下一个语义化版本号）、推送到远端、基于标签新建分支及同步删除远端标签。
- **右键忽略规则 & 外部工具直达**：未暂存文件右键可一键写入 \`.gitignore\`（此文件或 \`*.ext\`）或仅本地排除（\`.git/info/exclude\`）；仓库与文件右键支持直达资源管理器、系统终端、Cursor 与 VS Code。
- **分支树实时过滤 & 陈旧分支安全清理**：左栏新增分支/标签/贮藏实时过滤框；提供「清理陈旧分支」工具，自动扫描远端已删除（\`gone\`）与已合入主干的本地分支（严格排除当前分支、受保护主干与 \`test\`），删前自动留存快照可随时回滚。
- **Diff 左右分栏（Side-by-Side）& 轻量语法高亮**：代码对比支持一键切换统一视图与左右并排分栏，内置 10+ 常见语言词法高亮并完整适配深色 / 浅色 / 液态玻璃三套主题。
- **跨仓提交汇总（工作日报 / 周报生成器）**：多仓总览新增「提交汇总 / 日报」看板，并发聚合多仓库提交记录（按今日/本周/自定义日期与作者筛选），一键复制为 Markdown 或纯文本日报。`,
  },
  {
    version: "0.3.10",
    date: "2026-12-04",
    title: "液态玻璃布局间隔、圆角阴影与拖拽握把视觉精修",
    notes: `### 本版重点优化
- **消除方角阴影裁切**：放开树形工作台右侧堆栈容器（\`.gbs-tree-stack\`）溢出裁切限制，使上下两张圆角玻璃卡片的投影在角落自然过渡，不再出现生硬方角阴影块。
- **统一 10px 透亮间隔与胶囊握把**：取消多余的布局间距叠加，由分隔热区直接提供均匀的 10px 透亮缝隙并清除多余外描边阴影；卡片间拖拽握把默认隐形保持极光背景纯净，悬停或拖拽时柔和浮现圆润胶囊指示条。
- **轻盈收敛面板外投影**：下调液态玻璃面板外部弥散阴影强度，解决上下面板间隙处阴影淤积偏暗的问题。`,
  },
  {
    version: "0.3.9",
    date: "2026-12-04",
    title: "全站自定义主题右键菜单（告别默认浏览器菜单）",
    notes: `### 本版重点升级
- **全局屏蔽原生 WebView 右键菜单**：彻底移除浏览器/WebView2 默认的「返回、刷新、另存为、打印」等无关菜单项，替换为适配深色 / 浅色 / 液态玻璃三套主题的自定义浮层菜单，支持视口边缘防溢出、方向键导航与 Esc 关闭。
- **工作台高频 Git 右键快捷操作**：为本地分支、远端分支、提交拓扑图谱行、泳道分支卡片、暂存/未暂存文件、提交改动文件及顶部多仓标签页定制高频快捷操作，支持基于指定分支预选基线新建分支（严格遵守分支治理规则，禁止基于 \`test\` 分支拉新或反向合入），并在输入框与选中文本处保留轻量编辑/复制菜单。`,
  },
  {
    version: "0.3.8",
    date: "2026-12-03",
    title: "Antigravity 插件升级完整工作台 & 插件界面内一键在线热更新",
    notes: `### 本版重点升级
- **三端 100% 同源完整工作台**：Antigravity 原生 MCP Apps 面板全面升级为与桌面端、Cursor 扩展一致的完整工作台，支持多仓总览、DAG 提交图谱、工作区提交与 Diff、分支泳道、Hotfix 追踪、客户矩阵、原生文件夹选择器及跨重启状态持久化。
- **插件界面内手动一键在线更新**：Antigravity 插件与 Cursor 扩展工作台顶栏版本按钮直接支持零限流检查 GitHub Releases 新版并一键下载热替换引擎，自动同步刷新本地多 AI 平台插件。`,
  },
  {
    version: "0.3.7",
    date: "2026-12-03",
    title: "扩展市场品牌图标补齐与多 AI 平台插件文档完善",
    notes: `### 本版重点更新
- **VS Code / Cursor 扩展市场图标补齐**：为 \`.vsix\` 扩展包补齐 \`media/icon.png\` 高清品牌图标配置，解决 Cursor / VS Code / Antigravity IDE 扩展列表与详情页显示默认占位图的问题，并统一扩展 README 安装命令示例。
- **多 AI 平台接入文档全面更新**：重构 \`README.md\`，完整补充 Cursor、OpenAI Codex、Antigravity（反重力）、WorkBuddy 接入方式、全端在线自更新说明、15 个 MCP 工具清单及最新项目目录结构。`,
  },
  {
    version: "0.3.6",
    date: "2026-12-03",
    title: "全端插件在线同步更新、gbs upgrade 自升级与零限流 Release 清单",
    notes: `### 本版重点升级
- **Cursor / VS Code 扩展内置在线一键升级**：扩展每 24 小时自动检测 GitHub Releases 新版（也可点击侧边栏「检查在线更新」立即检查），一键下载 \`.vsix\` 自动安装并重载生效，无需商店审核即可实时同步新版。
- **\`gbs upgrade\` 命令行自升级**：支持从 Release 直链在线更新单文件 \`gbs\` 引擎（兼容 Windows 运行中热替换），并自动串联 \`gbs setup\` 同步刷新 Antigravity / Cursor / Codex / WorkBuddy 本地插件。
- **零限流 \`plugins.json\` 清单与可选商店自动上架**：发版流水线自动生成 \`plugins.json\` 绕开 GitHub API 匿名限流，并预置 Open VSX / VS Code Marketplace 自动发布接入。`,
  },
  {
    version: "0.3.4",
    date: "2026-12-03",
    title: "多 AI 平台插件化接入、实时 Git 进度弹窗与 Pull 下拉面板修复",
    notes: `### 本版重点升级
- **多 AI 平台插件化体系（MCP + Skills + IDE 扩展）**：
  - 剥离纯 Rust 内核 \`gbs-core\` 并新增单文件原生引擎 \`gbs\`，支持 **Cursor、OpenAI Codex、Antigravity（反重力）、WorkBuddy**，提供 15 个分支治理工具、\`gbs check-cmd\` 高危命令守卫与 \`gbs setup\` 一键接入；
  - 新增 **Cursor / VS Code 嵌入式扩展（\`.vsix\`）**，在 IDE 侧边栏与编辑区直接呈现完整 DAG 图谱、泳道画布与 Diff 查看器；
  - 新增 **Antigravity 原生 MCP Apps（SEP-1865）** 交互面板，支持冲突预检后一键交由 AI 分析解法。
- **Pull 下拉分支列表显隐与重影修复**：远端分支搜索面板通过 \`Portal\` 脱离外层模糊合成层，消除浅色/液态玻璃主题下文字穿透重影，并修正当前选中分支字体对比度，确保选中项清晰高亮。
- **统一 Git 操作进度条与结果提示弹窗**：拉取（Pull）、推送（Push）、同步（Fetch）、提交（Commit）与切换分支（Checkout）全链路接入流式 \`--progress\` 进度条、耗时统计及成功/冲突/失败结果提示卡片。
- **可折叠详尽操作日志**：结果弹窗内置 **「展示日志 / 收起操作日志」** 折叠面板，实时记录完整 Git 执行命令、关键阶段输出与报错详情，并支持一键复制日志排查问题。`,
  },
  {
    version: "0.3.3",
    date: "2026-12-02",
    title: "液态玻璃全面兼容、卸载对比度提升与动态 Logo",
    notes: `### 本版重点优化
- **液态玻璃 & 浅色兼容修复**：补全 \`bg-[#...]/60\`、\`/70\`、\`/80\` 等半透明卡片及浅色语义文本色阶覆盖，彻底消除「关于」「卸载」「更新历史」弹框中的深色残留色块与低对比文字。
- **动态主题联动 Logo**：左上角品牌徽标与关于卡片 Logo 自动随当前外观（浅色 / 深色 / 液态玻璃）与自定义主题强调色实时渐变联动。
- **名称与对比度细节**：主题名简化为 **液态玻璃**，优化卸载确认按钮与安全声明文字对比度，并支持 Markdown 加粗嵌套行内代码渲染。`,
  },
  {
    version: "0.3.2",
    date: "2026-12-02",
    title: "一体化主题标题栏、顶栏收纳与细腻微交互",
    notes: `### 本版重点优化
- **一体化主题跟随标题栏**：桌面窗口顶部全面融合当前外观主题（浅色 / 深色 / 跟随系统 / 液态玻璃），告别黑色原生边框条，并支持空白处拖拽与双击最大化。
- **顶栏减负与多仓标签定位增强**：
  - 消除重复「首页」入口，点击左上角 **Logo** 弹出全新「关于与分享」中心（含版本、作者、联系方式与一键复制分享文案）；
  - 外观主题与调色盘收纳为精致单胶囊，卸载与系统入口优雅归类至右侧 **\`⋯\`** 更多菜单；
  - 新开或从总览切入的仓库动态提至标签最前，多标签自动平滑居中滚动，支持 **左右翻页按钮、鼠标滚轮横向滚动** 与 **已开仓库快捷下拉定位器**。
- **更新中心展示当前版本介绍**：即使当前已是最新版本，也能在检查更新弹窗内随时阅读本版本与历史版本特性说明。
- **全站主题自适应下拉框与温柔微动效**：引入 \`ThemedSelect\` 主题下拉面板替换系统默认控件，并为弹窗、下拉菜单、标签页与抽屉注入克制顺滑的入场过渡动画。`,
  },
  {
    version: "0.3.1",
    date: "2026-12-02",
    title: "更新说明 Markdown 预览 & README 图文展示",
    notes: `### 核心改进
- **更新说明富文本预览**：客户端更新弹窗新增轻量安全 \`MarkdownPreview\` 组件，支持标题、加粗列表、代码块与外链渲染，告别原始 Markdown 源码展示。
- **仓库展示完善**：为 GitHub 主页补充了液态玻璃首页、树形 DAG 图谱、业务泳道画布、多仓总览及 Hotfix 漏合追踪 5 张演示截图。`,
  },
  {
    version: "0.3.0",
    date: "2026-12-02",
    title: "多仓零进程扫描、摘要缓存秒开、批量移除与一键卸载",
    notes: `### 核心改进
- **极速扫描与轻量摘要**：常规仓库零进程解析 \`.git/HEAD\` 与 \`.git/config\`；多仓总览采用 4 并发限流与 5 秒硬超时保护，防止个别大型仓库卡死全表。
- **本地缓存重启秒开**：纳管仓库状态自动持久化缓存，重启客户端 0ms 呈现上次结果并后台静默校准。
- **新增工具能力**：多仓总览新增 **批量移除** 功能，客户端内置 **一键卸载与清理凭据** 入口。`,
  },
  {
    version: "0.2.0",
    date: "2026-12-02",
    title: "内置安全自动热更新 & 液态玻璃外观",
    notes: `### 核心改进
- 集成 \`tauri-plugin-updater\` 与 \`tauri-plugin-process\`，支持基于 Ed25519 数字签名的客户端一键检查更新、下载并重启升级。
- 推出浅色、深色、跟随系统、**液态玻璃**四模外观及自定义主题色引擎。`,
  },
];

export function getChangelogForVersion(version: string): ChangelogEntry {
  const normalized = version.replace(/^v/i, "").trim();
  return (
    CHANGELOG_ENTRIES.find((item) => item.version === normalized) ??
    CHANGELOG_ENTRIES[0]
  );
}

export function getOlderChangelogs(currentVersion: string): ChangelogEntry[] {
  const toNums = (v: string) =>
    v
      .replace(/^v/i, "")
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
  const cur = toNums(currentVersion);
  return CHANGELOG_ENTRIES.filter((item) => {
    const target = toNums(item.version);
    for (let i = 0; i < 3; i++) {
      if ((target[i] ?? 0) < (cur[i] ?? 0)) return true;
      if ((target[i] ?? 0) > (cur[i] ?? 0)) return false;
    }
    return false;
  });
}
