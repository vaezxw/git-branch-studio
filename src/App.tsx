import {
  ArrowRight,
  Clock,
  Eye,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Layers,
  LayoutGrid,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect } from "react";
import {
  getLaunchRepoArg,
  isMcpAppRuntime,
  isNativeBackendAvailable,
  isTauriRuntime,
  isVscodeWebviewRuntime,
  notifyWebviewReady,
  subscribeGitOpProgress,
  subscribeMcpRepoIntent,
  subscribeRepoFsChange,
  subscribeRepoIndexChange,
  subscribeWorkspaceRepos,
} from "./api/tauri";
import { AboutModal } from "./components/AboutModal";
import { BackupModal } from "./components/BackupModal";
import { BisectModal } from "./components/BisectModal";
import { BrandLogo } from "./components/BrandLogo";
import { CleanBranchesModal } from "./components/CleanBranchesModal";
import { CommandPaletteModal } from "./components/CommandPaletteModal";
import { ConflictResolverModal } from "./components/ConflictResolverModal";
import { ContextMenuHost } from "./components/ContextMenu";
import { CommitDrawer } from "./components/CommitDrawer";
import { CreateBranchModal } from "./components/CreateBranchModal";
import { CreateTagModal } from "./components/CreateTagModal";
import { HelpModal, useHelpModalStore } from "./components/HelpModal";
import { ReleaseMasterModal } from "./components/ReleaseMasterModal";
import { StorageInfoModal } from "./components/StorageInfoModal";
import { WorkReportModal } from "./components/WorkReportModal";
import { useGlobalToolsStore } from "./stores/useGlobalToolsStore";
import {
  CheckoutStashPromptModal,
  CreateStashModal,
} from "./components/StashModals";
import { WorktreeModal } from "./components/WorktreeModal";
import {
  GitOperationModal,
  useGitOpModalStore,
} from "./components/GitOperationModal";
import { MergePreviewModal } from "./components/MergePreviewModal";
import { PlatformSettingsModal } from "./components/PlatformSettingsModal";
import { PullBranchModal } from "./components/PullBranchModal";
import { RebuildTestModal } from "./components/RebuildTestModal";
import { ReleaseAssistantModal } from "./components/ReleaseAssistantModal";
import { RepoTabBar } from "./components/RepoTabBar";
import { ThemeSwitcher } from "./components/ThemeSwitcher";
import { TopBar } from "./components/TopBar";
import { BrandAboutButton, SystemMoreMenuButton } from "./components/TopbarMenus";
import { UninstallModal } from "./components/UninstallModal";
import { UpdateBadgeButton, UpdateModal } from "./components/UpdateModal";
import { WorkflowConfigModal } from "./components/WorkflowConfigModal";
import { WorkflowMacroModal } from "./components/WorkflowMacroModal";
import { WorkspaceSyncModal } from "./components/WorkspaceSyncModal";
import { loadBackgroundFetchEnabled } from "./utils/issueLinks";
import {
  handleTitlebarDoubleClick,
  handleTitlebarMouseDown,
  WindowControls,
} from "./components/WindowControls";
import { useRepoStore } from "./stores/useRepoStore";
import { useUpdateStore } from "./stores/useUpdateStore";
import { CustomerMatrixView } from "./views/CustomerMatrixView";
import { HotfixTrackerView } from "./views/HotfixTrackerView";
import { MultiRepoOverview } from "./views/MultiRepoOverview";
import { SwimlaneCanvas } from "./views/SwimlaneCanvas/SwimlaneCanvas";
import { TreeWorkbenchView } from "./views/TreeWorkbenchView";

export function App() {
  const {
    snapshot,
    openedRepoPaths,
    managedRepoPaths,
    activeRepoPath,
    recentRepos,
    activeTab,
    loadingRepo,
    toasts,
    dismissToast,
    restoreWorkspace,
    openOverview,
    pickAndOpenRepo,
    openRepo,
    refreshRepo,
    loadWorkingStatus,
    loadDemoRepo,
    conflictResolverOpen,
    closeConflictResolver,
    worktreeModalOpen,
    closeWorktreeModal,
    bisectModalOpen,
    closeBisectModal,
    releaseAssistantOpen,
    closeReleaseAssistant,
    workflowConfigModalOpen,
    closeWorkflowConfigModal,
    commandPaletteOpen,
    openCommandPalette,
    closeCommandPalette,
    workflowMacroOpen,
    closeWorkflowMacroModal,
    workspaceSyncModalOpen,
    closeWorkspaceSyncModal,
  } = useRepoStore();

  const {
    open: helpModalOpen,
    initialSectionId: helpSectionId,
    closeGuide: closeHelpGuide,
  } = useHelpModalStore();
  const {
    releaseMasterOpen,
    releaseMasterRepoPaths,
    closeReleaseMaster,
    workReportOpen,
    workReportRepoPaths,
    closeWorkReport,
  } = useGlobalToolsStore();

  // 全局快捷键 Ctrl+K / Cmd+K 唤起命令面板
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (useRepoStore.getState().commandPaletteOpen) {
          closeCommandPalette();
        } else {
          openCommandPalette();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openCommandPalette, closeCommandPalette]);

  // 可选：每 15 分钟后台低频 Fetch 检查远端更新
  useEffect(() => {
    if (!isNativeBackendAvailable()) return;
    const timer = window.setInterval(() => {
      if (!loadBackgroundFetchEnabled()) return;
      const st = useRepoStore.getState();
      const repoPath = st.activeRepoPath;
      if (!repoPath || repoPath === "__overview__" || st.isDemoMode) return;
      void st.fetchAllRemote(repoPath, undefined, true);
    }, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  // 启动时自动恢复上次打开的多仓库标签页，并检查 CLI / gbs:// 启动参数直开仓库
  useEffect(() => {
    void restoreWorkspace().then(async () => {
      if (!isTauriRuntime()) return;
      try {
        const launchRepo = await getLaunchRepoArg();
        if (launchRepo) {
          await openRepo(launchRepo, false, true);
        }
      } catch {
        // 忽略无效启动路径参数
      }
    });
  }, [restoreWorkspace, openRepo]);

  // 读取当前真实版本并在启动后静默检查一次远端更新
  useEffect(() => {
    const { initVersion, checkForUpdates } = useUpdateStore.getState();
    void initVersion();
    const timer = setTimeout(() => {
      void checkForUpdates(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  // 订阅 Rust 多仓库文件监听事件：refs 变动刷新全仓，index 变动仅轻量刷新工作区状态
  useEffect(() => {
    let cancelled = false;
    let unlistenRefs: (() => void) | null = null;
    let unlistenIndex: (() => void) | null = null;
    const refTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const idxTimers = new Map<string, ReturnType<typeof setTimeout>>();

    void subscribeRepoFsChange((changedPath) => {
      const sessions = useRepoStore.getState().sessions;
      if (!sessions[changedPath]) return;

      const oldTimer = refTimers.get(changedPath);
      if (oldTimer) clearTimeout(oldTimer);

      const nextTimer = setTimeout(() => {
        refTimers.delete(changedPath);
        void refreshRepo(changedPath);
      }, 300);
      refTimers.set(changedPath, nextTimer);
    }).then((fn) => {
      if (cancelled) {
        fn?.();
      } else {
        unlistenRefs = fn;
      }
    });

    void subscribeRepoIndexChange((changedPath) => {
      const sessions = useRepoStore.getState().sessions;
      if (!sessions[changedPath]) return;

      const oldTimer = idxTimers.get(changedPath);
      if (oldTimer) clearTimeout(oldTimer);

      const nextTimer = setTimeout(() => {
        idxTimers.delete(changedPath);
        void loadWorkingStatus(changedPath);
      }, 350);
      idxTimers.set(changedPath, nextTimer);
    }).then((fn) => {
      if (cancelled) {
        fn?.();
      } else {
        unlistenIndex = fn;
      }
    });

    return () => {
      cancelled = true;
      for (const t of refTimers.values()) clearTimeout(t);
      for (const t of idxTimers.values()) clearTimeout(t);
      refTimers.clear();
      idxTimers.clear();
      if (unlistenRefs) unlistenRefs();
      if (unlistenIndex) unlistenIndex();
    };
  }, [refreshRepo, loadWorkingStatus]);

  // 订阅 Rust Git 实时操作进度事件流（Pull/Push/Fetch/Commit/Checkout）
  useEffect(() => {
    let cancelled = false;
    let unlistenProgress: (() => void) | null = null;

    void subscribeGitOpProgress((ev) => {
      useGitOpModalStore.getState().handleProgressEvent(ev);
    }).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlistenProgress = fn;
      }
    });

    return () => {
      cancelled = true;
      if (unlistenProgress) unlistenProgress();
    };
  }, []);

  // 监听 VS Code / Cursor 扩展推送的当前工作区 Git 仓库列表并自动纳管打开
  useEffect(() => {
    if (!isVscodeWebviewRuntime()) return;
    let cancelled = false;
    let unlistenWs: (() => void) | null = null;
    void subscribeWorkspaceRepos(async (paths) => {
      if (!Array.isArray(paths) || paths.length === 0) return;
      const store = useRepoStore.getState();
      const firstPath = paths[0];
      if (!store.sessions[firstPath]) {
        await store.openRepo(firstPath, false, true);
      }
      if (paths.length > 1) {
        const currentManaged = useRepoStore.getState().managedRepoPaths;
        const missing = paths.filter((p) => !currentManaged.includes(p));
        if (missing.length > 0) {
          await useRepoStore.getState().addReposToWorkspace(missing);
        }
      }
    }).then((fn) => {
      if (cancelled) {
        fn?.();
      } else {
        unlistenWs = fn;
        notifyWebviewReady();
      }
    });
    return () => {
      cancelled = true;
      if (unlistenWs) unlistenWs();
    };
  }, []);

  // 监听 Antigravity MCP App 宿主的仓库与页签打开意图
  useEffect(() => {
    if (!isMcpAppRuntime()) return;
    const mapTab = (raw?: string) => {
      if (raw === "lanes" || raw === "canvas") return "canvas" as const;
      if (raw === "hotfix") return "hotfix" as const;
      if (raw === "customer") return "customer" as const;
      if (raw === "tree") return "tree" as const;
      return null;
    };

    return subscribeMcpRepoIntent((intent) => {
      void (async () => {
        const store = useRepoStore.getState();
        if (intent.repoPath) {
          await store.openRepo(intent.repoPath, false, true);
          const mapped = mapTab(intent.tab);
          if (mapped) {
            useRepoStore.getState().setActiveTab(mapped);
          }
          return;
        }
        if (intent.availableRepos && intent.availableRepos.length > 0) {
          const hadAnyRepos =
            store.openedRepoPaths.length > 0 || store.managedRepoPaths.length > 0;
          const missing = intent.availableRepos.filter(
            (p) => !store.managedRepoPaths.includes(p)
          );
          if (missing.length > 0) {
            await store.addReposToWorkspace(missing);
          }
          if (!hadAnyRepos) {
            await useRepoStore.getState().openRepo(intent.availableRepos[0], false, true);
          }
        }
      })();
    });
  }, []);

  const tauriMode = isNativeBackendAvailable();
  const isOverview = activeRepoPath === "__overview__";
  const showTabBar =
    openedRepoPaths.length > 0 || managedRepoPaths.length > 0 || isOverview;

  return (
    <div className="gbs-liquid-mesh h-screen w-screen flex flex-col text-slate-100 overflow-hidden">
      {showTabBar ? (
        <RepoTabBar />
      ) : (
        <header
          onMouseDown={handleTitlebarMouseDown}
          onDoubleClick={handleTitlebarDoubleClick}
          className="gbs-glass-topbar relative z-30 h-10 shrink-0 bg-[#080B10] border-b border-[#19202E] px-2.5 flex items-center justify-between gap-2 select-none"
        >
          <BrandAboutButton />
          <div className="flex items-center gap-1.5">
            <UpdateBadgeButton />
            <ThemeSwitcher />
            <SystemMoreMenuButton />
            <WindowControls />
          </div>
        </header>
      )}

      {isOverview ? (
        <MultiRepoOverview />
      ) : !snapshot ? (
        <main className="flex-1 min-h-0 overflow-y-auto flex items-center justify-center p-6 lg:p-10">
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* 左侧主卡片：品牌定位 + 主行动区 + 四项核心能力 */}
            <section className="gbs-glass-pane lg:col-span-7 rounded-2xl border border-[#1E2636] bg-[#121721] p-7 shadow-2xl flex flex-col justify-between gap-6">
              <div className="space-y-5">
                <div className="flex items-start gap-4">
                  <BrandLogo
                    size={54}
                    className="rounded-2xl shadow-lg"
                  />
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-xl font-bold text-slate-100 tracking-tight">
                        Git Branch Studio
                      </h1>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-[10px] font-medium text-cyan-300">
                        <Sparkles className="w-2.5 h-2.5" />
                        研发分支治理工作台
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      融合 SourceTree 级树形清单与 DAG 图谱精细控制，和团队级泳道流向校验、Worktree 隔离重组及多仓协同，彻底避免 test 环境误合与版本污染。
                    </p>
                  </div>
                </div>

                {/* 2x2 能力概览微卡片 */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="gbs-glass-inset p-3.5 rounded-xl bg-[#0B0E14] border border-[#1A2130] space-y-1.5">
                    <div className="flex items-center gap-2 font-medium text-slate-200">
                      <GitBranch className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span>树形工作台 & 多轨图谱</span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      本地/远端双树展示、支持指定远端分支 Pull 拉取与双模 Diff 查看。
                    </p>
                  </div>

                  <div className="gbs-glass-inset p-3.5 rounded-xl bg-[#0B0E14] border border-[#1A2130] space-y-1.5">
                    <div className="flex items-center gap-2 font-medium text-slate-200">
                      <Layers className="w-4 h-4 text-violet-400 shrink-0" />
                      <span>泳道规范画布 & 流向阻断</span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      自动分道 main / release / test / feat，严禁 test 反向污染开发与上线线。
                    </p>
                  </div>

                  <div className="gbs-glass-inset p-3.5 rounded-xl bg-[#0B0E14] border border-[#1A2130] space-y-1.5">
                    <div className="flex items-center gap-2 font-medium text-slate-200">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>隔离 Worktree & 秒级快照</span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      无感冲突预检、一键重组 test 分支，操作前自动留存快照随时可回滚。
                    </p>
                  </div>

                  <div className="gbs-glass-inset p-3.5 rounded-xl bg-[#0B0E14] border border-[#1A2130] space-y-1.5">
                    <div className="flex items-center gap-2 font-medium text-slate-200">
                      <FolderGit2 className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>多仓总览 & Hotfix 追踪</span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      顶部标签页秒切多项目、批量扫描导入、Hotfix 漏合补丁一键回流。
                    </p>
                  </div>
                </div>
              </div>

              {/* 主操作 CTA 区 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#1E2636]">
                <button
                  onClick={pickAndOpenRepo}
                  disabled={loadingRepo}
                  className="py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                >
                  <FolderOpen className="w-4 h-4" />
                  <span>{loadingRepo ? "正在解析仓库..." : "打开本地 Git 仓库"}</span>
                </button>

                {tauriMode ? (
                  <button
                    onClick={openOverview}
                    className="py-2.5 px-4 rounded-xl bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <LayoutGrid className="w-4 h-4 text-cyan-400" />
                    <span>多仓总览 / 批量导入</span>
                  </button>
                ) : (
                  <button
                    onClick={loadDemoRepo}
                    className="py-2.5 px-4 rounded-xl bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Eye className="w-4 h-4 text-violet-400" />
                    <span>加载多仓库演示工作区</span>
                  </button>
                )}
              </div>
            </section>

            {/* 右侧工作区：最近项目快启 & 规范流程导览 */}
            <aside className="gbs-glass-pane lg:col-span-5 rounded-2xl border border-[#1E2636] bg-[#121721] p-6 shadow-2xl flex flex-col justify-between gap-5">
              <div className="space-y-3 flex-1 min-h-0 flex flex-col">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <Clock className="w-3.5 h-3.5 text-cyan-400" />
                    <span>最近打开的仓库</span>
                  </div>
                  {recentRepos.length > 0 && tauriMode && (
                    <span className="px-1.5 py-0.5 rounded bg-[#0B0E14] border border-[#1E2636] text-[10px] font-mono-code text-slate-400">
                      {recentRepos.length}
                    </span>
                  )}
                </div>

                {recentRepos.length > 0 && tauriMode ? (
                  <div className="space-y-2 flex-1 max-h-60 overflow-y-auto pr-0.5">
                    {recentRepos.map((repoPath) => {
                      const repoTitle =
                        repoPath
                          .replace(/\\/g, "/")
                          .replace(/\/+$/, "")
                          .split("/")
                          .pop() || repoPath;
                      return (
                        <button
                          key={repoPath}
                          onClick={() => void openRepo(repoPath, false, true)}
                          className="gbs-glass-inset group w-full text-left px-3.5 py-2.5 rounded-xl bg-[#0B0E14] hover:bg-[#171F2E] border border-[#1A2130] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-200 truncate">
                              {repoTitle}
                            </div>
                            <div className="text-[10px] font-mono-code text-slate-500 truncate mt-0.5">
                              {repoPath}
                            </div>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-cyan-400 shrink-0 transition-colors" />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex-1 rounded-xl bg-[#0B0E14] border border-[#1A2130] p-4 flex flex-col justify-center items-center text-center gap-2">
                    <FolderGit2 className="w-6 h-6 text-slate-500" />
                    <div className="text-xs font-medium text-slate-300">
                      {tauriMode ? "暂无最近打开的仓库记录" : "当前运行于纯浏览器预览环境"}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {tauriMode
                        ? "点击左侧「打开本地 Git 仓库」或通过「多仓总览」扫描目录批量导入项目。"
                        : "请使用桌面客户端完整访问本地 Git，或点击左侧按钮加载只读演示数据。"}
                    </p>
                  </div>
                )}
              </div>

              {/* 新手 3 步速览 */}
              <div className="pt-4 border-t border-[#1E2636] space-y-2.5">
                <div className="text-[11px] font-medium text-slate-400">
                  推荐研发工作流
                </div>
                <ol className="space-y-1.5 text-[11px] text-slate-400">
                  <li className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-mono-code text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>导入单个或一组关联项目，顶部多标签页自由切换。</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-mono-code text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      树形视图精细暂存提交、查看 Diff，并可弹窗选定远端分支安全拉取。
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-mono-code text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      在泳道画布拖线合并或一键重组 <code className="font-mono-code text-cyan-300">test</code> 分支，远端规范流自动防护。
                    </span>
                  </li>
                </ol>
              </div>
            </aside>
          </div>
        </main>
      ) : (
        <>
          <TopBar />
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {activeTab === "canvas" && <SwimlaneCanvas />}
            {activeTab === "tree" && <TreeWorkbenchView />}
            {activeTab === "hotfix" && <HotfixTrackerView />}
            {activeTab === "customer" && <CustomerMatrixView />}
            <CommitDrawer />
          </div>
        </>
      )}

      <MergePreviewModal />
      <CreateBranchModal />
      <CreateTagModal />
      <CreateStashModal />
      <CheckoutStashPromptModal />
      <CleanBranchesModal />
      <PullBranchModal />
      <RebuildTestModal />
      <BackupModal />
      <ConflictResolverModal
        open={conflictResolverOpen}
        onClose={closeConflictResolver}
      />
      <WorktreeModal open={worktreeModalOpen} onClose={closeWorktreeModal} />
      <BisectModal open={bisectModalOpen} onClose={closeBisectModal} />
      <ReleaseAssistantModal
        open={releaseAssistantOpen}
        onClose={closeReleaseAssistant}
      />
      <WorkflowConfigModal
        open={workflowConfigModalOpen}
        onClose={closeWorkflowConfigModal}
      />
      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={closeCommandPalette}
      />
      <WorkflowMacroModal
        open={workflowMacroOpen}
        onClose={closeWorkflowMacroModal}
      />
      <WorkspaceSyncModal
        open={workspaceSyncModalOpen}
        onClose={closeWorkspaceSyncModal}
      />
      <PlatformSettingsModal />
      <UpdateModal />
      <AboutModal />
      <HelpModal
        open={helpModalOpen}
        initialSectionId={helpSectionId}
        onClose={closeHelpGuide}
      />
      <ReleaseMasterModal
        open={releaseMasterOpen}
        repoPaths={releaseMasterRepoPaths ?? managedRepoPaths}
        onClose={closeReleaseMaster}
      />
      <WorkReportModal
        open={workReportOpen}
        repoPaths={workReportRepoPaths ?? managedRepoPaths}
        onClose={closeWorkReport}
      />
      <StorageInfoModal />
      <UninstallModal />
      <GitOperationModal />
      <ContextMenuHost />

      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`gbs-animate-toast px-3.5 py-2.5 rounded-xl border shadow-xl text-xs flex items-center justify-between gap-3 ${
                t.type === "error"
                  ? "bg-rose-950/90 border-rose-500/40 text-rose-200"
                  : t.type === "success"
                  ? "bg-emerald-950/90 border-emerald-500/40 text-emerald-200"
                  : "bg-[#161D2B] border-[#2B3750] text-slate-200"
              }`}
            >
              <span className="break-words">{t.text}</span>
              <button
                onClick={() => dismissToast(t.id)}
                className="text-slate-400 hover:text-slate-200 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
