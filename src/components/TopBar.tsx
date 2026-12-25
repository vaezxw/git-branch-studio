import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Briefcase,
  Bug,
  CloudDownload,
  Command,
  FileCode2,
  FolderGit2,
  GitBranch,
  GitMerge,
  HelpCircle,
  History,
  Layers,
  ListTree,
  Plus,
  RefreshCw,
  Rocket,
  Settings2,
  ShieldAlert,
  Users,
  Wrench,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { useRepoStore, type WorkspaceTab } from "../stores/useRepoStore";
import { useContextMenuStore } from "./ContextMenu";
import { HelpModal } from "./HelpModal";

const TABS: { id: WorkspaceTab; label: string; icon: typeof Layers }[] = [
  { id: "tree", label: "树形列表", icon: ListTree },
  { id: "canvas", label: "泳道画布", icon: Layers },
  { id: "hotfix", label: "Hotfix", icon: ShieldAlert },
  { id: "customer", label: "客户矩阵", icon: Users },
];

export function TopBar() {
  const [helpOpen, setHelpOpen] = useState(false);
  const {
    snapshot,
    isDemoMode,
    activeTab,
    loadingRepo,
    fetchingRemote,
    pullingBranch,
    pushingBranch,
    hotfixReports,
    backups,
    matchedAccount,
    setActiveTab,
    refreshRepo,
    fetchAllRemote,
    openPullModal,
    pushBranch,
    generateWorkflowConfig,
    openCreateBranchModal,
    openRebuildModal,
    openBackupsModal,
    openPlatformModal,
    openConflictResolver,
    openWorktreeModal,
    openBisectModal,
    openReleaseAssistant,
    openWorkflowConfigModal,
    openCommandPalette,
    openWorkflowMacroModal,
    openWorkspaceSyncModal,
  } = useRepoStore();
  const openMenu = useContextMenuStore((s) => s.openMenu);

  if (!snapshot) return null;

  const missingHotfixTotal = hotfixReports.reduce(
    (sum, r) => sum + r.targets.filter((t) => t.missingCount > 0).length,
    0
  );
  const hasAnyRemote =
    (snapshot.remotes?.length ?? 0) > 0 || Boolean(snapshot.remoteUrl);

  const platformBadge =
    snapshot.platformType === "gitlab"
      ? {
          text: "GitLab",
          cls: "bg-orange-500/15 text-orange-300 border-orange-500/30",
        }
      : snapshot.platformType === "github"
      ? {
          text: "GitHub",
          cls: "bg-[#161D2B] text-slate-200 border-[#263147]",
        }
      : {
          text: "Local",
          cls: "bg-[#161D2B] text-slate-400 border-[#263147]",
        };

  return (
    <header className="gbs-glass-topbar relative z-20 h-12 shrink-0 border-b border-[#1E2636] bg-[#0F141D] px-3 flex items-center justify-between gap-2 select-none overflow-x-auto no-scrollbar">
      {/* 左侧：平台标识 + 当前分支 & 未提交角标 */}
      <div className="flex items-center gap-2 min-w-0 shrink">
        <span
          className={`px-2 py-0.5 rounded border text-[11px] font-medium shrink-0 ${platformBadge.cls}`}
        >
          {platformBadge.text}
        </span>

        {isDemoMode && (
          <span className="px-1.5 py-0.5 rounded border bg-violet-500/15 text-violet-300 border-violet-500/30 text-[10px] font-medium shrink-0">
            演示
          </span>
        )}

        <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-400 bg-[#121721] border border-[#1E2636] px-2.5 py-1 rounded-md shrink-0">
          <GitBranch className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-mono-code text-slate-200 truncate max-w-[140px]">
            {snapshot.currentBranch}
          </span>
          {snapshot.dirtyFiles > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab("tree")}
              className="inline-flex items-center gap-0.5 text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 px-1.5 py-0.2 rounded text-[10px] cursor-pointer"
              title="点击进入树形视图查看并提交改动"
            >
              <AlertTriangle className="w-3 h-3" />
              {snapshot.dirtyFiles}
            </button>
          )}
        </div>
      </div>

      {/* 中间：视图切换分段控制器 */}
      <nav className="flex items-center gap-0.5 bg-[#0B0E14] p-0.5 rounded-xl border border-[#1E2636] shrink-0">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? "bg-[#192233] text-cyan-300 border border-cyan-500/30 shadow-sm"
                  : "text-slate-400 hover:text-slate-200 border border-transparent"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.id === "hotfix" && missingHotfixTotal > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                  {missingHotfixTotal}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 右侧：Git 远端同步三件套 (Fetch / Pull / Push) + 治理动作 + 工具图标 */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* 同步三件套 */}
        <div className="flex items-center rounded-lg border border-[#263147] bg-[#161D2B] overflow-hidden shrink-0">
          <button
            onClick={() => void fetchAllRemote()}
            disabled={fetchingRemote || !hasAnyRemote || isDemoMode}
            className="flex items-center gap-1 px-2.5 py-1.5 hover:bg-[#1E2738] disabled:opacity-40 text-slate-200 text-xs border-r border-[#263147] transition-colors cursor-pointer"
            title={
              hasAnyRemote
                ? "抓取所有远端分支与引用更新 (git fetch --all --prune)"
                : "未配置远端仓库"
            }
          >
            <CloudDownload
              className={`w-3.5 h-3.5 text-sky-400 ${
                fetchingRemote ? "animate-pulse" : ""
              }`}
            />
            <span>Fetch</span>
          </button>

          <button
            onClick={() => openPullModal()}
            disabled={pullingBranch || !hasAnyRemote || isDemoMode}
            className="flex items-center gap-1 px-2.5 py-1.5 hover:bg-[#1E2738] disabled:opacity-40 text-slate-200 text-xs border-r border-[#263147] transition-colors cursor-pointer"
            title={
              hasAnyRemote
                ? `选择远端与分支并拉取更新到 ${snapshot.currentBranch} (git pull)`
                : "未配置远端仓库"
            }
          >
            <ArrowDownToLine
              className={`w-3.5 h-3.5 text-cyan-400 ${
                pullingBranch ? "animate-bounce" : ""
              }`}
            />
            <span>Pull</span>
          </button>

          <button
            onClick={() => void pushBranch(snapshot.currentBranch)}
            disabled={
              pushingBranch ||
              !snapshot.remoteUrl ||
              isDemoMode ||
              snapshot.currentBranch === "HEAD"
            }
            className="flex items-center gap-1 px-2.5 py-1.5 hover:bg-[#1E2738] disabled:opacity-40 text-slate-200 text-xs transition-colors cursor-pointer"
            title={`推送当前分支 ${snapshot.currentBranch} 至远端 origin (git push)`}
          >
            <ArrowUpFromLine
              className={`w-3.5 h-3.5 text-emerald-400 ${
                pushingBranch ? "animate-bounce" : ""
              }`}
            />
            <span>Push</span>
          </button>
        </div>

        {/* 治理按钮 */}
        <button
          onClick={openRebuildModal}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          title="勾选保留的需求分支，一键基于主干安全重建 test 分支"
        >
          <Wrench className="w-3.5 h-3.5" />
          <span className="hidden md:inline">重组 test</span>
        </button>

        <button
          onClick={openCreateBranchModal}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          title="按业务场景规范新建分支"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden md:inline">新建分支</span>
        </button>

        {snapshot.isDefaultConfig && !isDemoMode && (
          <button
            onClick={generateWorkflowConfig}
            className="p-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 transition-colors cursor-pointer"
            title="将默认分支规范写入 .git-workflow.json"
          >
            <FileCode2 className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          onClick={() => void openBackupsModal()}
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 text-xs transition-colors cursor-pointer"
          title="操作前快照历史 & Reflog 时光机"
        >
          <History className="w-3.5 h-3.5 text-slate-400" />
          {backups.length > 0 && (
            <span className="font-mono-code text-[10px] text-cyan-300">
              {backups.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            openMenu(
              {
                clientX: rect.left,
                clientY: rect.bottom + 6,
                preventDefault: () => {},
                stopPropagation: () => {},
              } as unknown as React.MouseEvent,
              [
                { type: "header", id: "tb-tools", label: "Git 进阶工具箱" },
                {
                  id: "tb-conflict",
                  label: "三路冲突解决器...",
                  icon: <GitMerge className="w-3.5 h-3.5 text-rose-400" />,
                  onSelect: () => openConflictResolver(),
                },
                {
                  id: "tb-worktree",
                  label: "并行 Worktree 工作区...",
                  icon: <FolderGit2 className="w-3.5 h-3.5 text-cyan-400" />,
                  onSelect: () => openWorktreeModal(),
                },
                {
                  id: "tb-bisect",
                  label: "Git Bisect 二分排查...",
                  icon: <Bug className="w-3.5 h-3.5 text-amber-400" />,
                  onSelect: () => openBisectModal(),
                },
                {
                  id: "tb-reflog",
                  label: "安全快照 & Reflog 时光机...",
                  icon: <History className="w-3.5 h-3.5 text-emerald-400" />,
                  onSelect: () => void openBackupsModal(),
                },
                { type: "divider", id: "tb-div" },
                {
                  id: "tb-release",
                  label: "发版助手 (Release Notes & Tag)...",
                  icon: <Rocket className="w-3.5 h-3.5 text-cyan-400" />,
                  onSelect: () => openReleaseAssistant(),
                },
                {
                  id: "tb-macro",
                  label: "一键工作流宏 (组合动作)...",
                  icon: <Zap className="w-3.5 h-3.5 text-amber-300" />,
                  onSelect: () => openWorkflowMacroModal(),
                },
                {
                  id: "tb-wf-config",
                  label: "分支治理规范编辑器...",
                  icon: <FileCode2 className="w-3.5 h-3.5 text-sky-400" />,
                  onSelect: () => openWorkflowConfigModal(),
                },
                {
                  id: "tb-sync-prefs",
                  label: "Issue 链接与配置导出/导入...",
                  icon: <Settings2 className="w-3.5 h-3.5 text-slate-300" />,
                  onSelect: () => openWorkspaceSyncModal(),
                },
              ]
            );
          }}
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 text-xs transition-colors cursor-pointer"
          title="Git 进阶工具箱（冲突解决器 / Worktree / Bisect / 发版助手 / 工作流宏）"
        >
          <Briefcase className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden xl:inline">工具箱</span>
        </button>

        <button
          type="button"
          onClick={openCommandPalette}
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 text-xs transition-colors cursor-pointer"
          title="全局命令面板 (Ctrl+K)"
        >
          <Command className="w-3.5 h-3.5 text-slate-400" />
          <span className="hidden xl:inline font-mono-code text-[10px] text-slate-400">
            Ctrl+K
          </span>
        </button>

        <button
          onClick={() => void openPlatformModal()}
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 text-xs transition-colors cursor-pointer"
          title={
            matchedAccount
              ? `已关联 ${matchedAccount.platformType.toUpperCase()} (${matchedAccount.username ?? matchedAccount.host})`
              : "配置 GitLab / GitHub 访问令牌"
          }
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              matchedAccount ? "bg-emerald-400" : "bg-slate-500"
            }`}
          />
          <Settings2 className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => void refreshRepo()}
          disabled={loadingRepo || isDemoMode}
          className="p-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-300 transition-colors cursor-pointer"
          title="刷新仓库状态"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${
              loadingRepo ? "animate-spin text-cyan-400" : ""
            }`}
          />
        </button>

        <button
          onClick={() => setHelpOpen(true)}
          className="p-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 transition-colors cursor-pointer"
          title="使用指南"
        >
          <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
        </button>
      </div>
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </header>
  );
}
