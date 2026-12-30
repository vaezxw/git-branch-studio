import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  BookOpen,
  Bug,
  CloudDownload,
  Command,
  FileCode2,
  FolderGit2,
  GitBranch,
  GitMerge,
  HardDrive,
  History,
  LayoutGrid,
  Plus,
  Rocket,
  Search,
  Settings2,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useGlobalToolsStore } from "../stores/useGlobalToolsStore";
import { useRepoStore } from "../stores/useRepoStore";
import { useHelpModalStore } from "./HelpModal";
import { useStorageInfoModalStore } from "./StorageInfoModal";

interface CommandItem {
  id: string;
  category: string;
  label: string;
  hint?: string;
  icon: typeof Command;
  run: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPaletteModal({
  open,
  onClose,
}: CommandPaletteModalProps) {
  const {
    snapshot,
    managedRepoPaths,
    repoSummaries,
    openRepo,
    openOverview,
    checkoutBranchAction,
    fetchAllRemote,
    openPullModal,
    pushBranch,
    openRebuildModal,
    openCreateBranchModal,
    openBackupsModal,
    openPlatformModal,
    openConflictResolver,
    openWorktreeModal,
    openBisectModal,
    openReleaseAssistant,
    openWorkflowConfigModal,
    openWorkflowMacroModal,
    openWorkspaceSyncModal,
    setActiveTab,
  } = useRepoStore();
  const { openReleaseMaster, openWorkReport } = useGlobalToolsStore();
  const openGuide = useHelpModalStore((s) => s.openGuide);
  const openStorageInfo = useStorageInfoModalStore((s) => s.openModal);

  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const commands = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: "nav-overview",
        category: "导航",
        label: "前往多仓总览 (Overview)",
        icon: LayoutGrid,
        run: () => openOverview(),
      },
      {
        id: "tool-release-master",
        category: "跨仓工具",
        label: "打开「发布大师」跨仓需求与发布管控台",
        hint: `${managedRepoPaths.length} 仓`,
        icon: Rocket,
        run: () => openReleaseMaster(),
      },
      {
        id: "tool-commit-stats",
        category: "跨仓工具",
        label: "打开「提交统计 / 代码热力图 / 日报」",
        hint: `${managedRepoPaths.length} 仓`,
        icon: BarChart3,
        run: () => openWorkReport(),
      },
    ];

    if (snapshot) {
      list.push(
        {
          id: "tab-tree",
          category: "视图",
          label: "切换到树形工作台 (Tree View)",
          icon: GitBranch,
          run: () => setActiveTab("tree"),
        },
        {
          id: "tab-canvas",
          category: "视图",
          label: "切换到泳道规范画布 (Swimlane Canvas)",
          icon: GitBranch,
          run: () => setActiveTab("canvas"),
        },
        {
          id: "git-fetch",
          category: "Git 同步",
          label: "Fetch 抓取所有远端分支",
          hint: snapshot.repoName,
          icon: CloudDownload,
          run: () => void fetchAllRemote(),
        },
        {
          id: "git-pull",
          category: "Git 同步",
          label: "Pull 安全拉取远端分支",
          icon: ArrowDownToLine,
          run: () => openPullModal(),
        },
        {
          id: "git-push",
          category: "Git 同步",
          label: `Push 推送当前分支 (${snapshot.currentBranch})`,
          icon: ArrowUpFromLine,
          run: () => void pushBranch(snapshot.currentBranch),
        },
        {
          id: "git-rebuild-test",
          category: "分支治理",
          label: "重组 test 集成测试分支",
          icon: Wrench,
          run: () => openRebuildModal(),
        },
        {
          id: "git-new-branch",
          category: "分支治理",
          label: "按规范新建分支",
          icon: Plus,
          run: () => openCreateBranchModal(),
        },
        {
          id: "tool-conflict",
          category: "工具箱",
          label: "打开三路冲突解决器",
          icon: GitMerge,
          run: () => openConflictResolver(),
        },
        {
          id: "tool-worktree",
          category: "工具箱",
          label: "管理并行 Worktree 工作区",
          icon: FolderGit2,
          run: () => openWorktreeModal(),
        },
        {
          id: "tool-bisect",
          category: "工具箱",
          label: "Git Bisect 二分缺陷排查",
          icon: Bug,
          run: () => openBisectModal(),
        },
        {
          id: "tool-reflog",
          category: "工具箱",
          label: "查看安全快照与 Reflog 时光机",
          icon: History,
          run: () => void openBackupsModal(),
        },
        {
          id: "tool-release",
          category: "工具箱",
          label: "打开发版助手 (生成 Release Notes & Tag)",
          icon: Rocket,
          run: () => openReleaseAssistant(),
        },
        {
          id: "tool-workflow-cfg",
          category: "工具箱",
          label: "编辑 .git-workflow.json 分支规范",
          icon: FileCode2,
          run: () => openWorkflowConfigModal(),
        },
        {
          id: "tool-macro",
          category: "自动化",
          label: "一键工作流宏 (组合动作流水线)",
          icon: Zap,
          run: () => openWorkflowMacroModal(),
        }
      );

      for (const b of snapshot.branches.filter((x) => !x.isRemoteOnly && !x.isCurrent)) {
        list.push({
          id: `checkout:${b.name}`,
          category: "切换分支",
          label: `Checkout → ${b.name}`,
          hint: b.role,
          icon: GitBranch,
          run: () => void checkoutBranchAction(b.name),
        });
      }
    }

    list.push(
      {
        id: "sys-platform",
        category: "系统",
        label: "配置 GitLab / GitHub 平台账号",
        icon: Settings2,
        run: () => void openPlatformModal(),
      },
      {
        id: "sys-sync",
        category: "系统",
        label: "工作区配置导出/导入 & Issue 链接规则",
        icon: Settings2,
        run: () => openWorkspaceSyncModal(),
      },
      {
        id: "sys-storage",
        category: "系统",
        label: "查看 GBS 存储位置与数据分布",
        icon: HardDrive,
        run: () => openStorageInfo(),
      },
      {
        id: "sys-guide",
        category: "帮助",
        label: "打开操作手册与快速上手指南",
        icon: BookOpen,
        run: () => openGuide(),
      }
    );

    for (const rp of managedRepoPaths) {
      const name =
        repoSummaries[rp]?.repoName ||
        rp.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ||
        rp;
      list.push({
        id: `repo:${rp}`,
        category: "切换仓库",
        label: `打开仓库: ${name}`,
        hint: rp,
        icon: FolderGit2,
        run: () => void openRepo(rp, false, true),
      });
    }

    return list;
  }, [
    snapshot,
    managedRepoPaths,
    repoSummaries,
    openOverview,
    setActiveTab,
    fetchAllRemote,
    openPullModal,
    pushBranch,
    openRebuildModal,
    openCreateBranchModal,
    openConflictResolver,
    openWorktreeModal,
    openBisectModal,
    openBackupsModal,
    openReleaseAssistant,
    openWorkflowConfigModal,
    openWorkflowMacroModal,
    checkoutBranchAction,
    openPlatformModal,
    openWorkspaceSyncModal,
    openRepo,
    openReleaseMaster,
    openWorkReport,
    openGuide,
    openStorageInfo,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 30);
    return commands
      .filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q) ||
          (c.hint?.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 30);
  }, [commands, query]);

  if (!open) return null;

  const runItem = (item?: CommandItem) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-start justify-center pt-[12vh] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden flex flex-col max-h-[70vh]"
      >
        <div className="px-4 py-3 border-b border-[#1E2636] flex items-center gap-2.5">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                runItem(filtered[activeIdx]);
              }
            }}
            placeholder="输入命令、分支名或仓库名（↑↓ 选择，Enter 执行，Esc 关闭）..."
            className="flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto divide-y divide-[#151B26] text-xs">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              未匹配到相关命令或仓库
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => runItem(item)}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer ${
                    active ? "bg-[#172336]" : "hover:bg-[#131924]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="px-1.5 py-0.5 rounded bg-[#161D2B] border border-[#263147] text-[10px] text-slate-400 shrink-0">
                      {item.category}
                    </span>
                    <span className="text-slate-100 truncate">{item.label}</span>
                  </div>
                  {item.hint && (
                    <span className="font-mono-code text-[10px] text-slate-500 truncate max-w-[180px] shrink-0">
                      {item.hint}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
