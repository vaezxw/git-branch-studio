import {
  ArrowRightLeft,
  CloudDownload,
  CloudUpload,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  Loader2,
  Maximize2,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";
import { formatDateTime, getRoleMeta } from "../utils/roles";
import { DiffViewer } from "./DiffViewer";

export function CommitDrawer() {
  const {
    snapshot,
    activeTab,
    selectedBranch,
    commits,
    loadingCommits,
    selectedCommitDetail,
    loadingCommitDetail,
    selectedFileDiff,
    loadingFileDiff,
    pushingBranch,
    pullingBranch,
    selectBranch,
    loadCommitDetail,
    loadCommitFileDiff,
    pushBranch,
    openPullModal,
    checkoutBranchAction,
    revertCommitAction,
    setActiveTab,
  } = useRepoStore();

  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [diffModalOpen, setDiffModalOpen] = useState(false);

  useEffect(() => {
    if (selectedCommitDetail && selectedCommitDetail.files.length > 0) {
      setActiveFilePath(selectedCommitDetail.files[0].path);
    } else {
      setActiveFilePath(null);
    }
  }, [selectedCommitDetail]);

  // 树形视图本身已包含完整右栏明细，仅在非 tree 视图（画布/其它视图）滑出抽屉
  if (activeTab === "tree" || !selectedBranch || !snapshot) return null;

  const meta = getRoleMeta(selectedBranch.role);
  const canPush = !!snapshot.remoteUrl && !selectedBranch.isRemoteOnly;

  return (
    <>
      <aside className="gbs-glass-pane gbs-drawer-pane gbs-animate-drawer w-[460px] shrink-0 border-l border-[#1E2636] bg-[#0F141D] flex flex-col h-full overflow-hidden">
        <div className="p-4 border-b border-[#1E2636] space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2">
                <GitBranch
                  className="w-4 h-4 shrink-0"
                  style={{ color: meta.accentColor }}
                />
                <span className="font-mono-code text-sm font-semibold text-slate-100 truncate">
                  {selectedBranch.name}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className={`px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                  {selectedBranch.role}
                </span>
                <span className="font-mono-code text-slate-400">
                  相对 {snapshot.baseBranch}: +{selectedBranch.ahead} / -
                  {selectedBranch.behind}
                </span>
              </div>
            </div>

            <button
              onClick={() => void selectBranch(null)}
              className="p-1.5 rounded-lg hover:bg-[#1A2232] text-slate-400 hover:text-slate-200 cursor-pointer"
              title="关闭抽屉"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 快捷分支动作栏 */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {!selectedBranch.isCurrent && (
              <button
                type="button"
                onClick={() => void checkoutBranchAction(selectedBranch.name)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 cursor-pointer"
              >
                <ArrowRightLeft className="w-3 h-3 text-emerald-400" />
                <span>切换到此分支</span>
              </button>
            )}

            {selectedBranch.isCurrent &&
              ((snapshot.remotes?.length ?? 0) > 0 || Boolean(snapshot.remoteUrl)) && (
              <button
                type="button"
                disabled={pullingBranch}
                onClick={() => openPullModal()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 cursor-pointer disabled:opacity-50"
              >
                {pullingBranch ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <CloudDownload className="w-3 h-3 text-cyan-400" />
                )}
                <span>Pull 拉取</span>
              </button>
            )}

            {canPush && (
              <button
                type="button"
                disabled={pushingBranch}
                onClick={() => void pushBranch(selectedBranch.name)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer disabled:opacity-50 ${
                  selectedBranch.hasRemote
                    ? "bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200"
                    : "bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200"
                }`}
              >
                {pushingBranch ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <CloudUpload className="w-3 h-3" />
                )}
                <span>
                  {selectedBranch.hasRemote ? "Push 推送" : "推送到 origin"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab("tree")}
              className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-md text-cyan-300 hover:bg-cyan-500/10 cursor-pointer"
              title="切换到三栏树形列表工作台查看大屏 Diff"
            >
              <Maximize2 className="w-3 h-3" />
              <span>树形视图看大图</span>
            </button>
          </div>
        </div>

        {/* 上半区：Commit 列表 */}
        <div className="flex-1 min-h-0 overflow-auto p-3 space-y-2">
          {loadingCommits ? (
            <div className="py-12 text-center text-xs text-slate-400">
              正在读取 Commit 记录...
            </div>
          ) : commits.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              暂无提交记录
            </div>
          ) : (
            commits.map((c) => {
              const active = selectedCommitDetail?.hash === c.hash;
              return (
                <button
                  key={c.hash}
                  type="button"
                  onClick={() => void loadCommitDetail(c.hash)}
                  className={`w-full text-left rounded-lg border p-3 space-y-1.5 transition-colors cursor-pointer ${
                    active
                      ? "bg-[#172336] border-cyan-400"
                      : c.isUniqueToBranch
                      ? "bg-[#131C2B] border-cyan-500/35 hover:border-cyan-400/70"
                      : "bg-[#121721] border-[#1A2130] hover:border-[#2E3A52]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <GitCommitHorizontal
                        className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                          c.isUniqueToBranch ? "text-cyan-400" : "text-slate-500"
                        }`}
                      />
                      <span className="text-xs text-slate-100 leading-relaxed break-words">
                        {c.subject}
                      </span>
                    </div>
                    {c.isUniqueToBranch && (
                      <span
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px] shrink-0"
                        title={`相对 ${snapshot.baseBranch} 的新增提交`}
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                        独有
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pl-5">
                    <span>
                      {c.author} · {formatDateTime(c.timestamp)}
                    </span>
                    <span className="font-mono-code text-slate-500">
                      {c.shortHash}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* 下半区：选中 Commit 的改动文件列表与快速操作 */}
        {(loadingCommitDetail || selectedCommitDetail) && (
          <div className="h-[260px] shrink-0 border-t border-[#1E2636] bg-[#0B0E14] flex flex-col">
            {loadingCommitDetail || !selectedCommitDetail ? (
              <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                <span>正在加载改动文件列表...</span>
              </div>
            ) : (
              <>
                <div className="px-3.5 py-2 border-b border-[#1E2636] bg-[#121721] flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileDiff className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="font-medium text-slate-200 truncate">
                      改动文件 ({selectedCommitDetail.files.length})
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {selectedBranch.isCurrent && (
                      <button
                        type="button"
                        onClick={() =>
                          void revertCommitAction(selectedCommitDetail.hash)
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-[11px] cursor-pointer"
                        title="生成反向提交撤销此次变更"
                      >
                        <Undo2 className="w-3 h-3" />
                        <span>Revert</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDiffModalOpen(true)}
                      disabled={!activeFilePath}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-[11px] disabled:opacity-40 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>查看 Diff / 内容</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-auto divide-y divide-[#151B26]">
                  {selectedCommitDetail.files.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      该提交没有文件改动（如空合并提交）
                    </div>
                  ) : (
                    selectedCommitDetail.files.map((f) => {
                      const isSel = activeFilePath === f.path;
                      return (
                        <button
                          key={f.path}
                          type="button"
                          onClick={() => {
                            setActiveFilePath(f.path);
                            void loadCommitFileDiff(
                              selectedCommitDetail.hash,
                              f.path
                            );
                            setDiffModalOpen(true);
                          }}
                          className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                            isSel
                              ? "bg-[#162033] text-slate-100"
                              : "hover:bg-[#121721] text-slate-300"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center text-[10px] font-bold shrink-0 ${
                                f.status === "A"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : f.status === "D"
                                  ? "bg-rose-500/20 text-rose-300"
                                  : "bg-amber-500/20 text-amber-300"
                              }`}
                            >
                              {f.status}
                            </span>
                            <span
                              className="font-mono-code truncate"
                              title={f.path}
                            >
                              {f.path}
                            </span>
                          </div>
                          <span className="font-mono-code text-[11px] shrink-0">
                            <span className="text-emerald-400">
                              +{f.additions}
                            </span>{" "}
                            <span className="text-rose-400">-{f.deletions}</span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </aside>

      {/* 画布模式下点击文件弹出的大屏 Diff / 内容对比框 */}
      {diffModalOpen && selectedCommitDetail && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-6">
          <div className="w-full max-w-5xl h-[82vh] rounded-2xl border border-[#253046] bg-[#0F141D] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2636] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {selectedCommitDetail.shortHash} ·{" "}
                  {selectedCommitDetail.subject}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {selectedCommitDetail.author} ·{" "}
                  {formatDateTime(selectedCommitDetail.timestamp)}
                </div>
              </div>
              <button
                onClick={() => setDiffModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 flex overflow-hidden">
              <div className="w-64 shrink-0 border-r border-[#1E2636] bg-[#0B0E14] overflow-auto divide-y divide-[#151B26]">
                {selectedCommitDetail.files.map((f) => (
                  <button
                    key={f.path}
                    onClick={() => {
                      setActiveFilePath(f.path);
                      void loadCommitFileDiff(
                        selectedCommitDetail.hash,
                        f.path
                      );
                    }}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2 cursor-pointer ${
                      activeFilePath === f.path
                        ? "bg-[#172336] text-cyan-200"
                        : "hover:bg-[#121721] text-slate-300"
                    }`}
                  >
                    <span
                      className={`px-1 rounded text-[10px] font-bold shrink-0 ${
                        f.status === "A"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : f.status === "D"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {f.status}
                    </span>
                    <span className="font-mono-code truncate" title={f.path}>
                      {f.path}
                    </span>
                  </button>
                ))}
              </div>

              <DiffViewer
                fileDiff={selectedFileDiff}
                loading={loadingFileDiff}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
