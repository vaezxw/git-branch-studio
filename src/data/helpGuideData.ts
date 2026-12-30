export type HelpCategoryId =
  | "start"
  | "daily"
  | "release"
  | "analytics"
  | "safety"
  | "settings";

export type HelpDiagramId =
  | "branch-flow"
  | "dual-view"
  | "rebuild-test"
  | "drag-merge"
  | "hotfix-sync"
  | "release-master"
  | "commit-stats"
  | "conflict-resolver"
  | "multi-repo";

export interface HelpStepItem {
  step: number;
  title: string;
  action: string;
  tip?: string;
}

export interface HelpCallout {
  kind: "info" | "warn" | "danger" | "tip";
  title: string;
  text: string;
}

export interface HelpFeatureRow {
  name: string;
  location: string;
  usage: string;
}

export interface HelpSection {
  id: string;
  category: HelpCategoryId;
  title: string;
  shortTitle: string;
  badge?: string;
  summary: string;
  diagram?: HelpDiagramId;
  diagramCaption?: string;
  steps?: HelpStepItem[];
  features?: HelpFeatureRow[];
  callouts?: HelpCallout[];
  keywords: string[];
}

export const HELP_CATEGORIES: { id: HelpCategoryId; label: string }[] = [
  { id: "start", label: "快速起步与核心规范" },
  { id: "daily", label: "日常开发与单仓治理" },
  { id: "release", label: "多仓协作与发布大师" },
  { id: "analytics", label: "提交统计与工作报表" },
  { id: "safety", label: "冲突、回滚与安全工具" },
  { id: "settings", label: "平台集成与系统配置" },
];

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: "quickstart-workflow",
    category: "start",
    title: "新项目 3 分钟快速上手（端到端实战）",
    shortTitle: "3 分钟快速上手",
    badge: "必读",
    summary:
      "从首次添加仓库到规范建分支、开发提交、合入 test 提测、发版预检与安全合并的完整标准操作路径。",
    diagram: "branch-flow",
    diagramCaption: "图 1：GBS 标准分支流向模型 —— 绿色为允许流向，红色为工具自动拦截的污染操作",
    steps: [
      {
        step: 1,
        title: "导入本地 Git 仓库",
        action:
          "在首页或「多仓总览」点击「添加仓库」或「扫描目录」，把公司/个人项目批量纳入工作区，并可创建自定义项目组（如“3.0 项目组”）。",
        tip: "不放心真仓操作时，可先在首页点击「加载演示仓库」零风险体验所有功能。",
      },
      {
        step: 2,
        title: "初始化或检查 .git-workflow.json 规范",
        action:
          "进入仓库后点击顶栏工具区「分支规范（.git-workflow.json）」，确认生产主干（main/master）、集成分支（test）、发布线（release/*）、需求（feat/*）、补丁（hotfix/*）与定制线（custom/*）正则规则。",
      },
      {
        step: 3,
        title: "按规范新建开发分支",
        action:
          "点击顶栏「新建分支」，选择研发场景（如功能开发 feat/*）。工具会强制默认基于 main 切出，杜绝误从 test 分支拉代码导致污染。",
      },
      {
        step: 4,
        title: "开发、暂存与提交",
        action:
          "在「树形列表」工作台右侧查看改动 Diff、按文件或 Hunk 局部暂存、填写提交信息并提交；提交前会自动触发敏感信息/大文件/调试代码风险检查。",
      },
      {
        step: 5,
        title: "提测与正式发布",
        action:
          "单仓提测点击「重组 test」一键打包最新待测分支；跨多仓库发版直接打开多仓总览的「发布大师」，一键预检冲突与漏合 Hotfix 后按顺序安全合并并留存 backupRef 快照。",
      },
    ],
    callouts: [
      {
        kind: "danger",
        title: "核心红线：永远不要把 test 分支合回 main / feat / release",
        text: "GBS 会在合并预检、拖拽连线、Pull 拉取和 MCP AI 工具等所有入口自动拦截从 test 反向污染主干或开发分支的行为。",
      },
    ],
    keywords: ["新手", "入门", "流程", "步骤", "规范", "test", "main", "workflow", "演示"],
  },
  {
    id: "branch-roles",
    category: "start",
    title: "分支角色与命名规范参考",
    shortTitle: "分支角色与规范",
    summary:
      "GBS 通过分支名称正则自动识别分支角色，并决定泳道排布、受保护拦截以及 Hotfix 漏合追踪范围。",
    features: [
      {
        name: "production（main / master）",
        location: "保护分支",
        usage: "线上生产主干。受保护，所有 feat/*、hotfix/*、custom/* 默认基于此切出。",
      },
      {
        name: "integration（test）",
        location: "可重建集成分支",
        usage: "只做提测汇总。随时可被「重组 test」清空重建，严禁合回主干或基于它拉新分支。",
      },
      {
        name: "release（release/v*）",
        location: "发布线",
        usage: "版本冻结与回归测试分支（如 release/v3.2.0），会纳入 Hotfix 漏合必检范围。",
      },
      {
        name: "feature（feat/*）",
        location: "需求开发分支",
        usage: "常规迭代与新功能开发分支（如 feat/3.0-dec），提测时合入 test，验收后合回 main。",
      },
      {
        name: "hotfix（hotfix/*）",
        location: "线上紧急补丁",
        usage: "线上故障紧急修复分支。GBS 会用 Patch-ID 自动巡检其是否漏合到其他关键分支。",
      },
      {
        name: "customer（custom/*）",
        location: "客户定制分支",
        usage: "长期维护的客户定制版本，集中在「客户矩阵」Tab 中监控领先/落后主干与补丁缺口。",
      },
    ],
    steps: [
      {
        step: 1,
        title: "自定义团队规则",
        action:
          "点击顶栏「分支规范」打开可视化编辑器，可调整分支匹配正则、受保护标记与自定义流向禁令（flow_rules.deny）。",
      },
      {
        step: 2,
        title: "跨多仓库一键同步规范",
        action:
          "在规范编辑器中可一键将 .git-workflow.json 分发同步到工作区内的多个项目仓库，保证团队统一标准。",
      },
    ],
    keywords: ["角色", "命名", "feat", "hotfix", "release", "custom", "受保护", "正则"],
  },
  {
    id: "dual-workbench",
    category: "daily",
    title: "树形列表 ⇄ 泳道画布双视图操作",
    shortTitle: "双视图工作台",
    summary:
      "日常编码用「树形列表」精细掌控暂存/Diff/提交历史；发版治理切「泳道画布」直观查看跨分支流向与拓扑。",
    diagram: "dual-view",
    diagramCaption: "图 2：树形工作台（左）适合单仓日常开发，泳道画布（右）适合宏观分支治理与拖拽合并",
    features: [
      {
        name: "树形列表（Tree View）",
        location: "顶栏 Tab 1",
        usage: "查看未提交改动、文件树与 Diff、按行/Hunk 局部暂存、暂存风险扫描、提交图谱、Stash/Tag 管理与快捷切换分支。",
      },
      {
        name: "泳道画布（Swimlane Canvas）",
        location: "顶栏 Tab 2",
        usage: "按角色泳道（Production / Release / Integration / Feature / Hotfix / Customer）自动分组布局，支持缩放平移与卡片拖拽连线合并。",
      },
      {
        name: "提交抽屉 & 文件历史",
        location: "点击提交记录",
        usage: "查看任意提交完整 Diff、对比两个提交差异（Compare）、追溯单个文件完整变更历史（File History）。",
      },
      {
        name: "安全 Pull / Push / Fetch",
        location: "顶栏同步按钮区",
        usage: "Fetch 抓取远端状态；Pull 弹窗支持自由选择远端仓库与分支（内置防 test 反向污染拦截）；Push 一键推送当前分支。",
      },
    ],
    steps: [
      {
        step: 1,
        title: "精细暂存与风险预检",
        action:
          "在「树形列表」的更改区域勾选文件（或展开 Diff 点击单独 Hunk 暂存/撤销），提交前点击风险提示检查是否误带大文件、私钥或 console.log 调试代码。",
      },
      {
        step: 2,
        title: "Stash 临时储藏与 Tag 标签管理",
        action:
          "需要临时切分支但工作区有改动时，点击储藏（Stash）保存现场并支持预览 Diff/恢复/删除；在标签区可创建、推送或删除 Git Tag。",
      },
    ],
    keywords: ["树形", "泳道", "画布", "diff", "暂存", "hunk", "pull", "push", "fetch", "stash", "tag"],
  },
  {
    id: "drag-merge-preview",
    category: "daily",
    title: "拖拽连线合并与无感冲突预检",
    shortTitle: "拖拽合并与预检",
    summary:
      "不用来回切换分支，直接在泳道画布上通过拖拽连线即可用 Git 底层隔离机制提前算出合并冲突与规则合规性。",
    diagram: "drag-merge",
    diagramCaption: "图 3：从源分支右侧锚点拖向目标分支左侧锚点，先无感预检，再安全执行或提 MR/PR",
    steps: [
      {
        step: 1,
        title: "从源分支拖向目标分支",
        action:
          "切换到「泳道画布」，按住源分支卡片右侧蓝点，拖拽到目标分支卡片左侧圆点松开（也可右键分支选择「合并预览」）。",
      },
      {
        step: 2,
        title: "查看无感沙箱预检报告",
        action:
          "系统先校验 .git-workflow.json 流向规则，再用 merge-tree 在不切换当前 HEAD 的前提下测算：待合入提交数、是否 Fast-forward、以及精确冲突文件清单。",
      },
      {
        step: 3,
        title: "选择执行本地合并或发起 MR/PR",
        action:
          "无冲突且规则通过时，可直接点「确认合并」（底层在隔离 Worktree 中完成并自动生成 backupRef 快照）；若团队走 Code Review，也可勾选推送后直接发起 GitLab MR / GitHub PR。",
      },
    ],
    callouts: [
      {
        kind: "tip",
        title: "为什么预检不会弄脏你当前正在写的代码？",
        text: "GBS 的 preview_merge 与 execute_merge 均基于隔离计算/Worktree 机制运行，即使你正在另一条分支修改文件，也不会强行切换你的主工作区。",
      },
    ],
    keywords: ["拖拽", "合并", "merge", "预览", "预检", "冲突", "mr", "pr", "worktree"],
  },
  {
    id: "rebuild-test",
    category: "daily",
    title: "一键「重组 test」集成测试分支",
    shortTitle: "重组 test 分支",
    summary:
      "测试分支被砍需求、改脏或合进废弃代码时，一键基于主干清空重建，按自定义顺序重新合入本轮待测分支。",
    diagram: "rebuild-test",
    diagramCaption: "图 4：重组 test 标准流程 —— 留存旧快照 → 从 main 重建 → 按序合入 → Dry-run 零风险预演",
    steps: [
      {
        step: 1,
        title: "打开重组窗口",
        action: "点击顶栏「重组 test」（或通过 Ctrl+K 搜索“重组 test”）。",
      },
      {
        step: 2,
        title: "勾选待测分支并排序",
        action:
          "勾选本轮确定要提测的 feat/* 或 hotfix/* 分支，按期望顺序调整上下次序（优先合入基础改动）。",
      },
      {
        step: 3,
        title: "先点 Dry-run 预演冲突",
        action:
          "强烈建议先执行 Dry-run 预演：系统会模拟逐步合入过程并高亮标记哪条分支在哪几个文件上发生冲突。",
      },
      {
        step: 4,
        title: "正式重建并留存快照",
        action:
          "确认无误后点击「确认重组」。GBS 会先备份旧 test 为 backupRef 快照，再从 main 重建并逐一合入；需要同步远端时可显式勾选强推。",
      },
    ],
    keywords: ["test", "重组", "集成", "测试", "dry-run", "砍需求", "清空", "快照"],
  },
  {
    id: "hotfix-customer-matrix",
    category: "daily",
    title: "Hotfix 漏合追踪与客户定制矩阵",
    shortTitle: "Hotfix 与定制矩阵",
    summary:
      "基于 Git Patch-ID 精确比对线上补丁是否漏合到其他分支，并提供客户定制线相对主干的版本偏差总览。",
    diagram: "hotfix-sync",
    diagramCaption: "图 5：基于 Patch-ID 自动识别即使经过 cherry-pick 换了 Hash 也算已合入的补丁",
    features: [
      {
        name: "Hotfix 漏合追踪",
        location: "顶栏 Tab「Hotfix」",
        usage:
          "自动扫描 hotfix/* 在 main、release/*、test、custom/* 上缺失的补丁提交（用 git log --cherry-pick Patch-ID 比对，比 Hash 更准）。",
      },
      {
        name: "批量 Cherry-pick 回流",
        location: "Hotfix 视图勾选框",
        usage: "多选漏合的目标分支，一键在隔离 Worktree 中批量回流补丁，可选完成后自动推送至 origin。",
      },
      {
        name: "客户定制矩阵",
        location: "顶栏 Tab「客户矩阵」",
        usage: "集中列出所有 custom/* 分支相对基准主干的领先提交（+a）、落后提交（-b）及缺失 Hotfix 数量，一键无感预检主干同步。",
      },
    ],
    keywords: ["hotfix", "漏合", "补丁", "patch-id", "回流", "cherry-pick", "custom", "客户", "矩阵"],
  },
  {
    id: "multi-repo-overview",
    category: "release",
    title: "多仓总览、项目分组与批量操作",
    shortTitle: "多仓总览与批量",
    summary:
      "同时管理多个微服务、前后端和 App 仓库，通过分组与批量 Fetch/Pull/切分支/建分支大幅减少重复切换。",
    diagram: "multi-repo",
    diagramCaption: "图 6：多仓总览结构 —— 左侧项目组管理，顶部统一入口（发布大师 / 提交统计 / 批量 Git 动作）",
    features: [
      {
        name: "自定义项目组",
        location: "多仓总览左侧栏",
        usage: "按公司产品线、3.0 项目或个人仓库自由分组（点击 + 新建），点击分组快速聚焦该组仓库。",
      },
      {
        name: "批量 Fetch / Pull",
        location: "勾选仓库后点击工具栏",
        usage: "并发抓取或快进拉取多个仓库当前分支，并汇总每仓成功/失败结果。",
      },
      {
        name: "批量切分支 / 建分支 / 重组 test",
        location: "多仓总览工具栏",
        usage: "适合前后端与 App 同名分支联动开发场景，一次操作同步作用到所选全部仓库。",
      },
      {
        name: "标签栏管理",
        location: "窗口顶部多标签栏",
        usage: "像浏览器一样打开多个仓库 Tab，支持滚动、快速下拉切换、右键刷新/打开终端/打开编辑器/关闭其他。",
      },
    ],
    keywords: ["多仓", "总览", "分组", "批量", "fetch", "pull", "切分支", "标签"],
  },
  {
    id: "release-master",
    category: "release",
    title: "发布大师：跨仓需求与发布管控台",
    shortTitle: "发布大师",
    badge: "新增",
    summary:
      "以「需求/发布单」为中心串起多个仓库的同名或异名分支，解决并行开发切上下文后忘分支、漏合、冲突与回滚难题。",
    diagram: "release-master",
    diagramCaption: "图 7：发布大师全流程 —— 4 层关联成单 → 沙箱预检/重叠预警 → 按序合测与发布 → backupRef 回滚",
    steps: [
      {
        step: 1,
        title: "进入发布大师并建立发布单",
        action:
          "在「多仓总览」点击「发布大师」（勾选仓库则只聚焦所选仓库）。支持新建常规迭代、紧急插队、线上补丁、客户定制、未来规划 5 类发布单。",
      },
      {
        step: 2,
        title: "4 种方式绑定跨仓分支（同名 / 异名都支持）",
        action:
          "① 在发布单内点「联动建分支」统一填名并允许逐仓微调名后自动绑定；② 在「智能发现」Tab 一键把跨仓同名、同单号（ERP-204 / #123）或近似词根分支聚合成单；③ 点击「添加已有分支」手动挂载；④ 在「游离雷达」Tab 把所有未归属且 ahead > 0 的分支揪出来兜底补绑。",
      },
      {
        step: 3,
        title: "查看「重叠预警」并执行「一键全量预检」",
        action:
          "先扫一眼「重叠预警」确认不同发布单是否改了同一批文件；再在发布单内点「一键全量预检」并发校验工作区脏状态、流程规则、漏合 Hotfix、未推送提交与冲突文件。有冲突时可直接点「打开该仓解决冲突」。",
      },
      {
        step: 4,
        title: "编排顺序 → 一键合测 / 按序正式合并",
        action:
          "通过每行上下箭头调整发布顺序（如 API → Web → App），可独立修改每个仓库的目标分支；确认后可执行「一键合测 (重组 test)」或「按序执行合并」，每步自动记录 backupRef 快照。",
      },
      {
        step: 5,
        title: "上线 Checklist 与异常快照回滚",
        action:
          "勾选 SQL/配置/提审版本号等非代码检查项并一键复制 Markdown 发布摘要；若部分成功或需紧急回退，可在「执行日志」内按 backupRef 一键回滚本地分支（已推送远端的会标红警示人工评估 revert，绝不静默强推）。",
      },
    ],
    callouts: [
      {
        kind: "info",
        title: "同名分支与非同名分支都能无缝管控",
        text: "发布单底层显式存储每个仓库的 { repoPath, branch, baseBranch, targetBranch, order }，同名只是快捷发现手段；即使 Web 合 main、App 合 release/3.2.0 也能放在同一张单子里管理。",
      },
    ],
    keywords: ["发布大师", "发布助手", "迭代", "需求单", "联动", "同名", "游离雷达", "重叠", "回滚", "checklist"],
  },
  {
    id: "single-repo-release-assistant",
    category: "release",
    title: "单仓发版助手（Release Notes / Tag / 远端发布）",
    shortTitle: "单仓发版与 Tag",
    summary:
      "面向单个仓库的正式版本发布流程：自动汇总区间提交生成 Release Notes、建议版本号、创建推送 Tag 并发布 GitHub / GitLab Release。",
    steps: [
      {
        step: 1,
        title: "打开发版助手",
        action: "进入目标仓库后，在顶栏工具区点击「发版助手」（或 Ctrl+K 搜索“发版助手”）。",
      },
      {
        step: 2,
        title: "核对提交区间与版本号",
        action: "自动从上次 Tag 汇总至目标分支，生成按类型分组的 Markdown Release Notes 并推荐语义化版本号（可自由编辑）。",
      },
      {
        step: 3,
        title: "创建 Tag 并推送远端 Release",
        action: "确认后一键创建附注 Tag 并推送至 origin；如已配置平台账号令牌，可同步发布 GitHub/GitLab 正式或预发布（Prerelease）Release。",
      },
    ],
    keywords: ["tag", "release", "notes", "发版", "版本号", "prerelease", "github", "gitlab"],
  },
  {
    id: "commit-stats-heatmap",
    category: "analytics",
    title: "提交统计、代码热力图与报表导出",
    shortTitle: "提交统计与热力图",
    badge: "新增",
    summary:
      "一键并发统计自己与团队成员在各个项目的提交频率、代码热力图、活跃时段与提交类型，支持 Excel 友好的 CSV 与 Markdown 报告导出。",
    diagram: "commit-stats",
    diagramCaption: "图 8：跨仓统计中心 —— 一次扫描，即时切换成员/仓库/指标，点击任意日期格子下钻明细",
    features: [
      {
        name: "统计总览与热力图",
        location: "多仓总览 → 提交统计 / 日报",
        usage: "展示 6 大核心 KPI（含最长/当前连续 Streak）、GitHub 风格热力图（切换按提交数/按改动行数）、点击日期下钻明细、提交类型分布、星期×小时活跃时段图。",
      },
      {
        name: "项目统计 & 成员统计",
        location: "统计弹窗 Tab 2 / Tab 3",
        usage: "按项目仓库对比提交数/占比/活跃天数/增删行/主要贡献者；按成员查看「成员 × 项目仓库活跃度矩阵」，点击行即可一键只看该仓库或该成员的热力图。",
      },
      {
        name: "作者别名归并",
        location: "成员统计 Tab 底部",
        usage: "把同一个人在多台电脑或不同邮箱下的 Git 提交名合并统计（规则自动持久化，保存后即时重算所有指标）。",
      },
      {
        name: "报表导出与工作日报",
        location: "底部导出栏 & Tab 4",
        usage: "一键导出带 UTF-8 BOM 的明细 CSV、项目汇总 CSV、成员汇总 CSV（Excel 双击直开不乱码），以及下载或复制 Markdown 报告与纯文本日报。",
      },
    ],
    callouts: [
      {
        kind: "tip",
        title: "默认开启「排除锁文件/产物」让代码行数更真实",
        text: "开启统计增删行后，默认过滤 package-lock.json、pnpm-lock.yaml、Cargo.lock、go.sum、dist/、*.min.js 等噪音文件；大仓库扫全年时可先取消「统计增删行」实现秒开。",
      },
    ],
    keywords: ["统计", "热力图", "报表", "csv", "excel", "markdown", "日报", "周报", "别名", "成员", "streak"],
  },
  {
    id: "conflict-worktree-bisect",
    category: "safety",
    title: "三路冲突解决、并行 Worktree 与 Bisect 排查",
    shortTitle: "冲突 / Worktree / Bisect",
    summary:
      "内置可视化冲突化解、多分支并行工作目录与二分定位 Bug 工具，处理复杂 Git 现场不再需要死记硬背命令。",
    diagram: "conflict-resolver",
    diagramCaption: "图 9：三路冲突解决器示意图 —— 逐块选择「保留当前 / 采纳传入 / 合并保留」，解决后一键继续",
    features: [
      {
        name: "三路冲突解决器",
        location: "顶栏工具区 / 发布大师直跳",
        usage: "自动解析当前仓库冲突文件与冲突块，支持逐块一键采用 HEAD、采用 Incoming 或双方保留，也可继续（continue）或中止（abort）合并/变基。",
      },
      {
        name: "并行 Worktree 工作区",
        location: "顶栏工具区 / Ctrl+K",
        usage: "无需 stash 或来回切分支，为紧急 Hotfix 额外开一个独立目录同时编译调试，处理完一键清理目录。",
      },
      {
        name: "Git Bisect 二分排查",
        location: "顶栏工具区 / Ctrl+K",
        usage: "标记已知好提交（Good）与坏提交（Bad），逐步定位引入 Bug 的精准 Commit，查完一键 Reset 复原。",
      },
      {
        name: "过期分支批量清理",
        location: "分支管理 / 清理按钮",
        usage: "自动扫描已合入主干且长期无改动的旧分支，支持预览后批量安全清理。",
      },
    ],
    keywords: ["冲突", "conflict", "worktree", "并行", "bisect", "二分", "排查", "清理分支"],
  },
  {
    id: "backups-reflog",
    category: "safety",
    title: "安全快照（backupRef）与 Reflog 时光机",
    shortTitle: "快照与时光机",
    summary:
      "GBS 的所有高危写操作（合并、重组 test、批量回流、发布大师）都会先打安全快照，手滑也能随时精准回退。",
    steps: [
      {
        step: 1,
        title: "查看安全快照列表",
        action:
          "点击顶栏「快照/时光机」（或发布大师的「执行日志」），可看到历次 GBS 写操作前自动生成的 refs/gbs-backup/* 快照与对应时间戳。",
      },
      {
        step: 2,
        title: "一键回滚到本地历史点",
        action: "选择目标快照与对应分支点击「回滚」，系统会立即将本地分支指针恢复至操作前状态。",
      },
      {
        step: 3,
        title: "利用 Reflog 抢救误删分支或 Reset",
        action: "即使不是通过 GBS 操作导致的误删/误 Reset，也可以在「Reflog 时光机」视图里找到历史 commit 并一键恢复重建分支。",
      },
    ],
    callouts: [
      {
        kind: "warn",
        title: "远端已推送的提交请勿盲目 force push",
        text: "回滚仅恢复本地分支引用；如果该次合并已推送至远端且有同事拉取，请改用 Revert 生成反向提交，避免破坏他人历史。",
      },
    ],
    keywords: ["快照", "backup", "backupref", "回滚", "rollback", "reflog", "时光机", "误删", "恢复"],
  },
  {
    id: "platform-macro-sync",
    category: "settings",
    title: "平台账号、工作流宏、快捷键与配置同步",
    shortTitle: "平台集成与快捷键",
    summary:
      "连接 GitLab / GitHub 查看实时 MR/PR 与 CI 状态，配置组合宏、Issue 单号跳转规则以及跨设备脱敏配置导入导出。",
    features: [
      {
        name: "GitLab / GitHub 平台账号",
        location: "顶栏「平台账号」",
        usage: "支持多账号与自建 GitLab 域名；访问令牌加密存放在系统凭据管理器（如 Windows 凭据管理器），绝不明文落盘。",
      },
      {
        name: "一键工作流宏",
        location: "顶栏闪电图标 / Ctrl+K",
        usage: "把常用的多步组合动作（如 Fetch → 规范检查 → 建分支 → 推送）沉淀为宏，一键触发。",
      },
      {
        name: "Issue 单号链接与配置同步",
        location: "顶栏菜单 / Ctrl+K",
        usage: "自定义正则将 #123、ERP-204 渲染为可点击链接（发布大师智能发现也会复用此正则！）；支持导出/导入脱敏 JSON 配置。",
      },
      {
        name: "主题外观与液态玻璃",
        location: "窗口右上角主题切换",
        usage: "内置深色、浅色、跟随系统、液态玻璃风格及多套主强调色，所有图表与弹窗自适应。",
      },
    ],
    steps: [
      {
        step: 1,
        title: "常用全局快捷键",
        action:
          "按 Ctrl + K（macOS 为 Cmd + K）随时呼出全局命令面板：秒搜仓库、切换分支、直达重组 test、发布助手、冲突解决器与规范配置。",
      },
    ],
    keywords: ["gitlab", "github", "token", "凭据", "宏", "快捷键", "ctrl+k", "issue", "主题", "同步"],
  },
];
