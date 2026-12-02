import { History, RotateCcw, X } from "lucide-react";
import { useRepoStore } from "../stores/useRepoStore";
import { formatDateTime } from "../utils/roles";

export function BackupModal() {
  const {
    backupsModalOpen,
    backups,
    loadingBackups,
    closeBackupsModal,
    rollbackToSnapshot,
  } = useRepoStore();

  if (!backupsModalOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-400" />
              操作前安全快照与一键回滚
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              每次执行「重建 test」「本地合并」「Hotfix 回流」前均自动记录 <code className="font-mono-code">refs/gbs-backup/*</code> 快照，失误可秒级还原。
            </p>
          </div>
          <button
            onClick={closeBackupsModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-auto flex-1">
          {loadingBackups ? (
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
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end">
          <button
            onClick={closeBackupsModal}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-xs text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
