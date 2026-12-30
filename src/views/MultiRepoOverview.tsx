import {
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  ArrowRightLeft,
  CheckCircle2,
  CloudDownload,
  ExternalLink,
  FileText,
  FolderGit2,
  FolderOpen,
  FolderSearch,
  GitBranch,
  GitBranchPlus,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings2,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ThemedSelect } from "../components/ThemedSelect";
import { useGlobalToolsStore } from "../stores/useGlobalToolsStore";
import { useRepoStore } from "../stores/useRepoStore";

function basename(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = normalized.split("/");
  return parts[parts.length - 1] || path;
}

export function MultiRepoOverview() {
  const {
    managedRepoPaths,
    sessions,
    repoSummaries,
    loadingSummaryPaths,
    summariesRefreshing,
    repoGroups,
    scannedCandidates,
    scanningDir,
    batchRunning,
    batchResults,
    switchRepoTab,
    openRepo,
    pickAndOpenRepo,
    scanDirectoryForRepos,
    clearScannedCandidates,
    addReposToWorkspace,
    loadRepoSummaries,
    removeManagedRepo,
    removeManagedReposBatch,
    createRepoGroup,
    deleteRepoGroup,
    toggleRepoInGroup,
    batchFetchRepos,
    batchPullRepos,
    batchCheckoutRepos,
    batchRebuildTestRepos,
    batchCreateBranchInRepos,
    clearBatchResults,
    openWorkspaceSyncModal,
  } = useRepoStore();

  const [activeGroupId, setActiveGroupId] = useState<string>("__all__");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());

  const [newGroupName, setNewGroupName] = useState("");
  const [addingGroup, setAddingGroup] = useState(false);

  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanChecked, setScanChecked] = useState<Set<string>>(new Set());

  const [batchBranchModalOpen, setBatchBranchModalOpen] = useState(false);
  const [batchBranchName, setBatchBranchName] = useState("feat/");
  const [batchBaseOverride, setBatchBaseOverride] = useState("");
  const [batchCheckout, setBatchCheckout] = useState(true);
  const [batchPush, setBatchPush] = useState(false);

  const [batchDeleteModalOpen, setBatchDeleteModalOpen] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const openReleaseMaster = useGlobalToolsStore((s) => s.openReleaseMaster);
  const openWorkReport = useGlobalToolsStore((s) => s.openWorkReport);
  const [batchCheckoutModalOpen, setBatchCheckoutModalOpen] = useState(false);
  const [batchCheckoutBranchName, setBatchCheckoutBranchName] = useState("main");

  const displayedPaths = useMemo(() => {
    const base =
      activeGroupId === "__all__"
        ? managedRepoPaths
        : repoGroups.find((g) => g.id === activeGroupId)?.repoPaths ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (p) =>
        p.toLowerCase().includes(q) ||
        (sessions[p]?.snapshot.repoName.toLowerCase().includes(q) ?? false) ||
        (repoSummaries[p]?.repoName.toLowerCase().includes(q) ?? false)
    );
  }, [managedRepoPaths, repoGroups, activeGroupId, searchQuery, sessions, repoSummaries]);

  // 自动在后台用轻量并发摘要接口增量校准未核验仓库（已有本地缓存时 0ms 先直接显示，绝不重型打开全部分支和图谱）
  useEffect(() => {
    const currentSessions = useRepoStore.getState().sessions;
    const toVerify = displayedPaths.filter(
      (p) => !currentSessions[p] && !p.startsWith("demo://")
    );
    if (toVerify.length > 0) {
      void loadRepoSummaries(toVerify, false);
    }
  }, [displayedPaths, loadRepoSummaries]);

  // 默认勾选当前视图中的全选变化保持干净
  useEffect(() => {
    setSelectedPaths((prev) => {
      const next = new Set<string>();
      for (const p of prev) {
        if (displayedPaths.includes(p)) next.add(p);
      }
      return next;
    });
  }, [displayedPaths]);

  const toggleSelectOne = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (
      displayedPaths.length > 0 &&
      selectedPaths.size === displayedPaths.length
    ) {
      setSelectedPaths(new Set());
    } else {
      setSelectedPaths(new Set(displayedPaths));
    }
  };

  const handleStartScan = async () => {
    const found = await scanDirectoryForRepos();
    if (found.length > 0) {
      setScanChecked(new Set(found.map((item) => item.repoPath)));
      setScanModalOpen(true);
    }
  };

  const handleConfirmScanImport = async () => {
    const chosen = Array.from(scanChecked);
    const groupId = activeGroupId === "__all__" ? undefined : activeGroupId;
    await addReposToWorkspace(chosen, groupId);
    setScanModalOpen(false);
    clearScannedCandidates();
  };

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    const id = createRepoGroup(newGroupName);
    setActiveGroupId(id);
    setNewGroupName("");
    setAddingGroup(false);
  };

  const handleSubmitBatchBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const targets = Array.from(selectedPaths);
    if (targets.length === 0 || !batchBranchName.trim()) return;
    await batchCreateBranchInRepos(
      targets,
      batchBranchName.trim(),
      batchBaseOverride.trim() || null,
      batchCheckout,
      batchPush
    );
  };

  return (
    <div className="gbs-stage gbs-overview-stage flex-1 min-h-0 flex bg-[#0B0E14] overflow-hidden">
      {/* 左侧：分组管理侧栏 */}
      <aside className="gbs-glass-pane w-[250px] shrink-0 border-r border-[#1E2636] bg-[#0F141D] flex flex-col justify-between p-3 select-none overflow-hidden">
        <div className="space-y-4 overflow-auto">
          <div className="space-y-1">
            <div className="px-2 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              工作区视图
            </div>
            <button
              type="button"
              onClick={() => setActiveGroupId("__all__")}
              className={`w-full px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
                activeGroupId === "__all__"
                  ? "bg-[#192438] text-cyan-200 border border-cyan-500/40"
                  : "text-slate-300 hover:bg-[#141B29] border border-transparent"
              }`}
            >
              <span className="flex items-center gap-2">
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                <span>全部仓库</span>
              </span>
              <span className="font-mono-code text-[11px] text-slate-400">
                {managedRepoPaths.length}
              </span>
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              <span>自定义项目组</span>
              <button
                type="button"
                onClick={() => setAddingGroup((v) => !v)}
                className="p-0.5 rounded hover:bg-[#1E2738] text-cyan-400 cursor-pointer"
                title="新建项目分组"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {addingGroup && (
              <form onSubmit={handleCreateGroup} className="px-1 space-y-1.5">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="例如：公司 ERP 前后端"
                  autoFocus
                  className="w-full rounded-lg bg-[#0B0E14] border border-cyan-500/50 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                />
                <div className="flex justify-end gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAddingGroup(false)}
                    className="px-2 py-1 rounded bg-[#161D2B] text-slate-400 cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded bg-cyan-500 text-slate-950 font-semibold cursor-pointer"
                  >
                    创建
                  </button>
                </div>
              </form>
            )}

            {repoGroups.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-slate-500">
                点击右上角 + 创建分组（如按公司/个人/客户项目分类）
              </div>
            ) : (
              repoGroups.map((g) => {
                const active = activeGroupId === g.id;
                return (
                  <div
                    key={g.id}
                    onClick={() => setActiveGroupId(g.id)}
                    className={`group px-3 py-2 rounded-lg text-xs flex items-center justify-between cursor-pointer transition-colors ${
                      active
                        ? "bg-[#192438] text-cyan-200 border border-cyan-500/40"
                        : "text-slate-300 hover:bg-[#141B29] border border-transparent"
                    }`}
                  >
                    <span className="truncate font-medium">{g.name}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono-code text-[11px] text-slate-500">
                        {g.repoPaths.length}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteRepoGroup(g.id);
                          if (active) setActiveGroupId("__all__");
                        }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 cursor-pointer"
                        title="删除此分组（不删除本地仓库）"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 底部快捷纳管入口 */}
        <div className="pt-3 border-t border-[#1E2636] space-y-2 text-xs">
          <button
            type="button"
            onClick={() => void pickAndOpenRepo()}
            className="w-full py-2 px-3 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 flex items-center justify-center gap-2 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
            <span>添加单个 Git 仓库</span>
          </button>

          <button
            type="button"
            disabled={scanningDir}
            onClick={() => void handleStartScan()}
            className="w-full py-2 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 disabled:opacity-50 border border-cyan-500/40 text-cyan-200 font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            {scanningDir ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderSearch className="w-3.5 h-3.5" />
            )}
            <span>{scanningDir ? "正在扫描..." : "扫描目录批量导入"}</span>
          </button>
        </div>
      </aside>

      {/* 右侧：多仓总览矩阵与跨仓批量操作台 */}
      <main className="gbs-glass-pane flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* 顶部工具栏 */}
        <div className="gbs-pane-header px-5 py-3.5 border-b border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-100">
              {activeGroupId === "__all__"
                ? "全部已纳管仓库"
                : repoGroups.find((g) => g.id === activeGroupId)?.name ?? "仓库列表"}
            </h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="筛选仓库名称或路径..."
                className="w-56 rounded-lg bg-[#0B0E14] border border-[#1E2636] pl-8 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={summariesRefreshing || displayedPaths.length === 0}
              onClick={() => void loadRepoSummaries(displayedPaths, true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-300 cursor-pointer"
              title="重新扫描当前列表中所有仓库的分支、未提交改动与 Hotfix 缺口"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-cyan-400 ${
                  summariesRefreshing ? "animate-spin" : ""
                }`}
              />
              <span>{summariesRefreshing ? "校准中..." : "刷新状态"}</span>
            </button>

            <button
              type="button"
              disabled={displayedPaths.length === 0}
              onClick={() =>
                openReleaseMaster(
                  selectedPaths.size > 0
                    ? Array.from(selectedPaths)
                    : displayedPaths
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-amber-500/40 text-amber-200 cursor-pointer"
              title="跨仓需求与发布管控台：发布单、同名/单号智能发现、游离雷达、冲突预检、合测/按序合并与回滚"
            >
              <Rocket className="w-3.5 h-3.5 text-amber-400" />
              <span>
                发布大师
                {selectedPaths.size > 0 ? ` (${selectedPaths.size})` : ""}
              </span>
            </button>

            <button
              type="button"
              disabled={displayedPaths.length === 0}
              onClick={() =>
                openWorkReport(
                  selectedPaths.size > 0
                    ? Array.from(selectedPaths)
                    : displayedPaths
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-emerald-200 cursor-pointer"
              title="跨仓提交统计、代码热力图、团队矩阵与 CSV/Markdown 报表导出"
            >
              <FileText className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                提交统计 / 日报
                {selectedPaths.size > 0 ? ` (${selectedPaths.size})` : ""}
              </span>
            </button>

            <button
              type="button"
              disabled={batchRunning || selectedPaths.size === 0}
              onClick={() => void batchFetchRepos(Array.from(selectedPaths))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-sky-200 cursor-pointer"
            >
              {batchRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudDownload className="w-3.5 h-3.5 text-sky-400" />
              )}
              <span>批量 Fetch ({selectedPaths.size})</span>
            </button>

            <button
              type="button"
              disabled={batchRunning || selectedPaths.size === 0}
              onClick={() => void batchPullRepos(Array.from(selectedPaths))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-cyan-200 cursor-pointer"
              title="对选中仓库当前分支批量快进拉取 (git pull --ff-only)"
            >
              <ArrowDownToLine className="w-3.5 h-3.5 text-cyan-400" />
              <span>批量 Pull</span>
            </button>

            <button
              type="button"
              disabled={batchRunning || selectedPaths.size === 0}
              onClick={() => setBatchCheckoutModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-200 cursor-pointer"
              title="将选中仓库批量切换到指定同名分支"
            >
              <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />
              <span>批量切分支</span>
            </button>

            <button
              type="button"
              disabled={batchRunning || selectedPaths.size === 0}
              onClick={() =>
                void batchRebuildTestRepos(
                  Array.from(selectedPaths),
                  false,
                  false
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 border border-amber-500/35 text-amber-200 cursor-pointer"
              title="按各仓规则自动纳入 feat/* 与 hotfix/* 一键批量重组 test"
            >
              <Wrench className="w-3.5 h-3.5 text-amber-400" />
              <span>批量重组 test</span>
            </button>

            <button
              type="button"
              onClick={openWorkspaceSyncModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 cursor-pointer"
              title="配置导出/导入、Issue 链接与后台提醒"
            >
              <Settings2 className="w-3.5 h-3.5 text-slate-400" />
              <span>配置同步</span>
            </button>

            <button
              type="button"
              disabled={batchRunning || selectedPaths.size === 0}
              onClick={() => {
                clearBatchResults();
                setBatchBranchModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
            >
              <GitBranchPlus className="w-3.5 h-3.5" />
              <span>联动建同名分支 ({selectedPaths.size})</span>
            </button>

            <button
              type="button"
              disabled={batchRunning || selectedPaths.size === 0}
              onClick={() => setBatchDeleteModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 border border-rose-500/35 text-rose-200 font-medium cursor-pointer"
              title="批量将选中仓库从客户端列表与缓存中移出（不删磁盘目录）"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span>批量移除 ({selectedPaths.size})</span>
            </button>
          </div>
        </div>

        {/* 批量执行结果反馈条 */}
        {batchResults.length > 0 && !batchBranchModalOpen && (
          <div className="mx-5 mt-4 rounded-xl border border-[#263147] bg-[#121721] p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                批量操作执行结果
              </span>
              <button
                onClick={clearBatchResults}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {batchResults.map((r) => (
                <div
                  key={r.repoPath}
                  className="px-3 py-2 rounded-lg bg-[#0B0E14] border border-[#1E2636] flex items-center justify-between gap-2"
                >
                  <span className="font-mono-code text-slate-200 truncate">
                    {r.repoName}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 shrink-0 ${
                      r.ok ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {r.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5" />
                    )}
                    <span className="truncate max-w-[200px]">{r.message}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 仓库状态矩阵表格 */}
        <div className="flex-1 overflow-auto p-5">
          {displayedPaths.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-3 text-xs text-slate-400">
              <FolderGit2 className="w-10 h-10 text-slate-600" />
              <div className="text-sm font-medium text-slate-200">
                当前视图下暂无仓库
              </div>
              <p className="max-w-md text-slate-500">
                点击左侧「扫描目录批量导入」，直接选中你的项目根目录（例如 <code className="font-mono-code">E:\antigravity-projects\个人项目</code>），即可一键发现并纳管旗下所有 Git 仓库。
              </p>
            </div>
          ) : (
            <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#121721] overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E2636] bg-[#141A26] text-slate-400">
                    <th className="py-3 px-3 w-10">
                      <input
                        type="checkbox"
                        checked={
                          displayedPaths.length > 0 &&
                          selectedPaths.size === displayedPaths.length
                        }
                        onChange={toggleSelectAll}
                        className="accent-cyan-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-3 font-medium">仓库名称与路径</th>
                    <th className="py-3 px-3 font-medium">当前分支</th>
                    <th className="py-3 px-3 font-medium">工作区改动</th>
                    <th className="py-3 px-3 font-medium">Hotfix 缺口</th>
                    <th className="py-3 px-3 font-medium">所属分组</th>
                    <th className="py-3 px-3 font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2130]">
                  {displayedPaths.map((path) => {
                    const session = sessions[path];
                    const snap = session?.snapshot;
                    const summary = repoSummaries[path];
                    const isLoadingRow =
                      (session?.loadingRepo && !snap) ||
                      Boolean(loadingSummaryPaths[path]);

                    const displayName =
                      snap?.repoName ?? summary?.repoName ?? basename(path);
                    const platformType =
                      snap?.platformType ?? summary?.platformType;
                    const currentBranch =
                      snap?.currentBranch ?? summary?.currentBranch;
                    const dirtyFiles = snap ? snap.dirtyFiles : summary?.dirtyFiles;
                    const missingCount = session
                      ? session.hotfixReports.reduce(
                          (sum, r) =>
                            sum + r.targets.filter((t) => t.missingCount > 0).length,
                          0
                        )
                      : summary?.missingHotfixCount;

                    const hasCachedOrLive = Boolean(snap || summary);
                    const isTimeout = !snap && summary?.status === "timeout";
                    const isError = !snap && summary?.status === "error";

                    return (
                      <tr
                        key={path}
                        className="hover:bg-[#161D2B]/70 transition-colors"
                      >
                        <td className="py-3 px-3">
                          <input
                            type="checkbox"
                            checked={selectedPaths.has(path)}
                            onChange={() => toggleSelectOne(path)}
                            className="accent-cyan-500 cursor-pointer"
                          />
                        </td>

                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => switchRepoTab(path, true)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-100 group-hover:text-cyan-300 transition-colors">
                                {displayName}
                              </span>
                              {platformType && (
                                <span className="px-1.5 py-0.2 rounded bg-[#0B0E14] border border-[#232D42] text-[10px] text-slate-400">
                                  {platformType}
                                </span>
                              )}
                              {isLoadingRow && hasCachedOrLive && (
                                <Loader2
                                  className="w-3 h-3 animate-spin text-cyan-400/70"
                                  aria-label="后台校准中"
                                />
                              )}
                            </div>
                            <div className="font-mono-code text-[11px] text-slate-500 truncate max-w-[300px]">
                              {path}
                            </div>
                          </button>
                        </td>

                        <td className="py-3 px-3">
                          {isLoadingRow && !currentBranch ? (
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              检测中
                            </span>
                          ) : currentBranch ? (
                            <span className="inline-flex items-center gap-1.5 font-mono-code text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded">
                              <GitBranch className="w-3 h-3" />
                              {currentBranch}
                            </span>
                          ) : (
                            <span className="text-slate-500">-</span>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          {isTimeout ? (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px]"
                              title={summary?.errorMessage ?? "状态扫描超时"}
                            >
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              扫描超时
                            </span>
                          ) : isError ? (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px]"
                              title={summary?.errorMessage ?? "仓库目录异常"}
                            >
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              目录异常
                            </span>
                          ) : typeof dirtyFiles === "number" ? (
                            dirtyFiles > 0 ? (
                              <span className="inline-flex items-center gap-1 text-amber-300">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {dirtyFiles} 项未提交
                              </span>
                            ) : (
                              <span className="text-slate-500">干净</span>
                            )
                          ) : isLoadingRow ? (
                            <span className="text-slate-500 text-[11px]">检测中...</span>
                          ) : (
                            "-"
                          )}
                        </td>

                        <td className="py-3 px-3">
                          {isTimeout || isError ? (
                            <span className="text-slate-500">-</span>
                          ) : typeof missingCount === "number" ? (
                            missingCount > 0 ? (
                              <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35">
                                {missingCount} 处漏合
                              </span>
                            ) : (
                              <span className="text-emerald-400">正常</span>
                            )
                          ) : (
                            "-"
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <div className="flex flex-wrap gap-1">
                            {repoGroups.map((g) => {
                              const inGrp = g.repoPaths.includes(path);
                              if (!inGrp && activeGroupId !== g.id) {
                                return null;
                              }
                              return (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => toggleRepoInGroup(g.id, path)}
                                  className={`px-1.5 py-0.5 rounded text-[10px] border cursor-pointer ${
                                    inGrp
                                      ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-200"
                                      : "bg-[#0B0E14] border-[#1E2636] text-slate-500"
                                  }`}
                                >
                                  {g.name}
                                </button>
                              );
                            })}
                            {repoGroups.length > 0 &&
                              repoGroups.every(
                                (g) => !g.repoPaths.includes(path)
                              ) && (
                                <ThemedSelect
                                  value=""
                                  onChange={(val) => {
                                    if (val) {
                                      toggleRepoInGroup(val, path);
                                    }
                                  }}
                                  placeholder="+ 分组"
                                  options={repoGroups.map((g) => ({
                                    value: g.id,
                                    label: g.name,
                                  }))}
                                  size="xs"
                                  menuMinWidth={130}
                                />
                              )}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => switchRepoTab(path, true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 cursor-pointer"
                            >
                              <span>打开</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (session) {
                                  void openRepo(path, true, false);
                                } else {
                                  void loadRepoSummaries([path], true);
                                }
                              }}
                              className="p-1.5 rounded-md bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 cursor-pointer"
                              title="刷新此仓库状态"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  isLoadingRow ? "animate-spin text-cyan-400" : ""
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeManagedRepo(path)}
                              className="p-1.5 rounded-md hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 cursor-pointer"
                              title="从总览中移出（不删除磁盘代码）"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {/* 扫描目录批量导入弹窗 */}
      {scanModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  发现 {scannedCandidates.length} 个 Git 仓库
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  请勾选需要纳入工作区管理的项目（已兼容本地目录与 Junction 映射目录）
                </p>
              </div>
              <button
                onClick={() => setScanModalOpen(false)}
                className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-auto flex-1 divide-y divide-[#161C28] text-xs">
              {scannedCandidates.map((item) => {
                const checked = scanChecked.has(item.repoPath);
                return (
                  <label
                    key={item.repoPath}
                    className="py-2.5 px-2 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#161D2B] rounded-lg"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setScanChecked((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.repoPath)) next.delete(item.repoPath);
                            else next.add(item.repoPath);
                            return next;
                          });
                        }}
                        className="accent-cyan-500"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-100">
                          {item.repoName}
                        </div>
                        <div className="font-mono-code text-[11px] text-slate-500 truncate">
                          {item.repoPath}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono-code text-[11px] text-emerald-300 shrink-0">
                      {item.currentBranch}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() =>
                  setScanChecked(
                    scanChecked.size === scannedCandidates.length
                      ? new Set()
                      : new Set(scannedCandidates.map((c) => c.repoPath))
                  )
                }
                className="text-cyan-300 hover:underline cursor-pointer"
              >
                {scanChecked.size === scannedCandidates.length ? "取消全选" : "全选"}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScanModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] text-slate-300 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={scanChecked.size === 0}
                  onClick={() => void handleConfirmScanImport()}
                  className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
                >
                  导入选中 ({scanChecked.size})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 跨仓库联动创建同名分支弹窗 */}
      {batchBranchModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitBatchBranch}
            className="w-full max-w-lg rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <GitBranchPlus className="w-4 h-4 text-cyan-400" />
                跨仓库联动创建同名分支（{selectedPaths.size} 个项目）
              </h3>
              <button
                type="button"
                onClick={() => setBatchBranchModalOpen(false)}
                className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium block">
                  1. 统一分支名称（例如前后端共同开发同一需求）
                </label>
                <input
                  type="text"
                  value={batchBranchName}
                  onChange={(e) => setBatchBranchName(e.target.value)}
                  placeholder="feat/JIRA-205-multi-repo"
                  autoFocus
                  className="w-full rounded-lg bg-[#0B0E14] border border-[#1E2636] px-3 py-2 text-slate-100 font-mono-code focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium block">
                  2. 基线分支（留空则自动识别各仓库的 main / master）
                </label>
                <input
                  type="text"
                  value={batchBaseOverride}
                  onChange={(e) => setBatchBaseOverride(e.target.value)}
                  placeholder="留空自动匹配 main / master"
                  className="w-full rounded-lg bg-[#0B0E14] border border-[#1E2636] px-3 py-2 text-slate-100 font-mono-code focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchCheckout}
                    onChange={(e) => setBatchCheckout(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>创建后立即在各仓库切换到新分支</span>
                </label>
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchPush}
                    onChange={(e) => setBatchPush(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>同步推送到各仓库的 origin 远端</span>
                </label>
              </div>

              {batchResults.length > 0 && (
                <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#161C28] max-h-44 overflow-auto">
                  {batchResults.map((r) => (
                    <div
                      key={r.repoPath}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-mono-code text-slate-200 truncate">
                        {r.repoName}
                      </span>
                      <span
                        className={
                          r.ok ? "text-emerald-400" : "text-rose-400"
                        }
                      >
                        {r.message}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setBatchBranchModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] text-slate-300 cursor-pointer"
              >
                关闭
              </button>
              <button
                type="submit"
                disabled={batchRunning || !batchBranchName.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
              >
                {batchRunning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>确认联动创建</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 批量移除纳管仓库二次确认弹窗 */}
      {batchDeleteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="gbs-popover w-full max-w-md rounded-2xl border border-[#2B354B] bg-[#121721] shadow-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  确认批量移除 {selectedPaths.size} 个仓库
                </h3>
              </div>
              <button
                type="button"
                disabled={batchDeleting}
                onClick={() => setBatchDeleteModalOpen(false)}
                className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-300 leading-relaxed">
                即将从 Git Branch Studio 的纳管清单、自定义分组与本地缓存中移除以下{" "}
                <span className="font-semibold text-rose-300">{selectedPaths.size}</span>{" "}
                个仓库（若当前已在顶部标签页打开也将同步关闭）：
              </p>

              <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#0B0E14] p-2.5 max-h-44 overflow-auto space-y-1 font-mono-code text-[11px] text-slate-400">
                {Array.from(selectedPaths).map((p) => (
                  <div key={p} className="truncate flex items-center justify-between gap-2 px-1">
                    <span className="text-slate-200 font-semibold truncate">
                      {sessions[p]?.snapshot.repoName ??
                        repoSummaries[p]?.repoName ??
                        basename(p)}
                    </span>
                    <span className="text-slate-500 truncate">{p}</span>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                安全提示：仅移除客户端纳管记录，绝不会删除或修改硬盘上的任何项目源码文件。
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={batchDeleting}
                onClick={() => setBatchDeleteModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] text-slate-300 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={batchDeleting}
                onClick={async () => {
                  setBatchDeleting(true);
                  try {
                    await removeManagedReposBatch(Array.from(selectedPaths));
                    setSelectedPaths(new Set());
                    setBatchDeleteModalOpen(false);
                  } finally {
                    setBatchDeleting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
              >
                {batchDeleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>确认批量移除</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {batchCheckoutModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!batchCheckoutBranchName.trim()) return;
              setBatchCheckoutModalOpen(false);
              await batchCheckoutRepos(
                Array.from(selectedPaths),
                batchCheckoutBranchName.trim()
              );
            }}
            className="w-full max-w-md rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-emerald-400" />
                <span>多仓库批量切换分支 ({selectedPaths.size} 仓)</span>
              </h3>
              <button
                type="button"
                onClick={() => setBatchCheckoutModalOpen(false)}
                className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-2 text-xs">
              <label className="text-slate-300 font-medium block">
                目标分支名（例如 main、test 或 feat/xxx）
              </label>
              <input
                type="text"
                autoFocus
                value={batchCheckoutBranchName}
                onChange={(e) => setBatchCheckoutBranchName(e.target.value)}
                className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-3 py-2 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setBatchCheckoutModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] text-slate-300 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={!batchCheckoutBranchName.trim()}
                className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold cursor-pointer"
              >
                开始批量切换
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
