import {
  Clock,
  GitBranch,
  History,
  Loader2,
  RotateCcw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { ReflogItem } from "../types/git";
import { formatDateTime } from "../utils/roles";

export function BackupModal() {
  const {
    snapshot,
    isDemoMode,
    backupsModalOpen,
    backups,
    loadingBackups,
    closeBackupsModal,
    rollbackToSnapshot,
    pushToast,
    openRepo,
  } = useRepoStore();

  const [activeTab, setActiveTab] = useState<"backups" | "reflog">("backups");
  const [loadingReflog, setLoadingReflog] = useState(false);
  const [reflogItems, setReflogItems] = useState<ReflogItem[]>([]);
  const [restoreTarget, setRestoreTarget] = useState<ReflogItem | null>(null);
  const [newBranchName, setNewBranchName] = useState("");
  const [checkoutAfter, setCheckoutAfter] = useState(true);
  const [restoring, setRestoring] = useState(false);

  const loadReflog = useCallback(async () => {
    if (!snapshot || isDemoMode) return;
    setLoadingReflog(true);
    try {
      const list = await api.getReflog(snapshot.repoPath, 100);
      setReflogItems(list);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setLoadingReflog(false);
    }
  }, [snapshot, isDemoMode, pushToast]);

  useEffect(() => {
    if (backupsModalOpen) {
      setRestoreTarget(null);
      if (activeTab === "reflog") {
        void loadReflog();
      }
    }
  }, [backupsModalOpen, activeTab, loadReflog]);

  if (!backupsModalOpen) return null;

  const handleConfirmRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot || !restoreTarget || !newBranchName.trim() || restoring) return;
    setRestoring(true);
    try {
      const msg = await api.restoreReflogBranch(
        snapshot.repoPath,
        restoreTarget.hash,
        newBranchName.trim(),
        checkoutAfter
      );
      pushToast("success", msg);
      setRestoreTarget(null);
      await openRepo(snapshot.repoPath, true, true);
      closeBackupsModal();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setRestoring(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden flex flex-col max-h-[84vh]">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-400" />
              <span>安全快照回滚 & Git Reflog 时光机</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              支持回滚 GBS 操作前自动保存的{" "}
              <code className="font-mono-code">refs/gbs-backup/*</code>{" "}
              快照，也支持通过 Reflog 救回外部终端误删/误 Reset 的提交。
            </p>
          </div>
          <button
            type="button"
            onClick={closeBackupsModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab 切换条 */}
        <div className="px-5 py-2 border-b border-[#1E2636] bg-[#0F141D] flex items-center gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("backups")}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg cursor-pointer ${
              activeTab === "backups"
                ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-medium"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>GBS 安全快照 ({backups.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("reflog")}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg cursor-pointer ${
              activeTab === "reflog"
                ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-medium"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Git Reflog 时光机</span>
          </button>
        </div>

        <div className="p-5 overflow-auto flex-1 space-y-3">
          {activeTab === "backups" ? (
            loadingBackups ? (
              <div className="py-10 text-center text-xs text-slate-400">
                正在读取快照列表...
              </div>
            ) : backups.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                当前仓库尚无备份快照记录（执行合并、重建或批量回流时将自动生成）。
              </div>
            ) : (
              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#161C28]">
                {backups.map((b) => (
                  <div
                    key={b.backupRef}
                    className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-code font-semibold text-cyan-300">
                          {b.targetBranch}
                        </span>
                        <span className="font-mono-code text-[11px] text-slate-500">
                          @{b.commitHash}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          · {formatDateTime(b.timestamp)}
                        </span>
                      </div>
                      <div className="text-slate-300 truncate">{b.subject}</div>
                      <div className="text-[10px] font-mono-code text-slate-500 truncate">
                        {b.backupRef}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        void rollbackToSnapshot(b.backupRef, b.targetBranch)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>回滚到此快照</span>
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : isDemoMode ? (
            <div className="py-10 text-center text-xs text-slate-400">
              演示模式下不支持读取本地 Git Reflog
            </div>
          ) : (
            <>
              {restoreTarget && (
                <form
                  onSubmit={handleConfirmRestore}
                  className="rounded-xl border border-cyan-500/40 bg-[#0F141D] p-3.5 space-y-2.5 text-xs"
                >
                  <div className="font-semibold text-cyan-200 flex items-center gap-2">
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>
                      从 {restoreTarget.selector} ({restoreTarget.shortHash}) 拉出救援分支
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      autoFocus
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      placeholder="输入新分支名，如 rescue/lost-work"
                      className="flex-1 min-w-[200px] rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
                    />
                    <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checkoutAfter}
                        onChange={(e) => setCheckoutAfter(e.target.checked)}
                        className="accent-cyan-500"
                      />
                      <span>创建后立即切换</span>
                    </label>
                    <button
                      type="submit"
                      disabled={restoring || !newBranchName.trim()}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
                    >
                      {restoring ? "创建中..." : "确认救援"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRestoreTarget(null)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#1A2232] text-slate-300 cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                </form>
              )}

              {loadingReflog ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  <span>正在读取 Git Reflog 指针轨迹...</span>
                </div>
              ) : reflogItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  当前仓库暂无 Reflog 记录
                </div>
              ) : (
                <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#161C28]">
                  {reflogItems.map((it) => (
                    <div
                      key={`${it.selector}:${it.hash}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded bg-[#161D2B] border border-[#263147] font-mono-code text-[10px] text-cyan-300 shrink-0">
                            {it.selector}
                          </span>
                          <code className="font-mono-code text-[11px] text-amber-300 shrink-0">
                            {it.shortHash}
                          </code>
                          <span className="text-[11px] text-slate-500 shrink-0">
                            {formatDateTime(it.timestamp)}
                          </span>
                        </div>
                        <div className="text-slate-200 truncate" title={it.action}>
                          {it.action}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setRestoreTarget(it);
                          setNewBranchName(`rescue/${it.shortHash}`);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-300 text-[11px] shrink-0 cursor-pointer"
                      >
                        <GitBranch className="w-3 h-3" />
                        <span>拉出救援分支</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end shrink-0">
          <button
            type="button"
            onClick={closeBackupsModal}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-xs text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

