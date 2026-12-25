import {
  ArrowDown,
  ArrowUp,
  GitCommitHorizontal,
  Loader2,
  Play,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { GraphCommitItem, RebasePlanEntry } from "../types/git";

interface InteractiveRebaseModalProps {
  open: boolean;
  baseCommit: GraphCommitItem | null;
  commitsAboveBase: GraphCommitItem[];
  onClose: () => void;
  onConflictDetected?: () => void;
}

interface EditableRebaseRow {
  hash: string;
  shortHash: string;
  originalSubject: string;
  action: RebasePlanEntry["action"];
  newMessage: string;
}

export function InteractiveRebaseModal({
  open,
  baseCommit,
  commitsAboveBase,
  onClose,
  onConflictDetected,
}: InteractiveRebaseModalProps) {
  const { snapshot, isDemoMode, pushToast, openRepo } = useRepoStore();
  const [rows, setRows] = useState<EditableRebaseRow[]>([]);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (open) {
      // git rebase -i 按从旧到新顺序排列
      const ordered = commitsAboveBase.slice().reverse();
      setRows(
        ordered.map((c) => ({
          hash: c.hash,
          shortHash: c.shortHash,
          originalSubject: c.subject,
          action: "pick",
          newMessage: c.subject,
        }))
      );
      setRunning(false);
    }
  }, [open, commitsAboveBase]);

  if (!open || !baseCommit || !snapshot) return null;

  const moveRow = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= rows.length) return;
    setRows((prev) => {
      const copy = prev.slice();
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleRun = async () => {
    if (isDemoMode) {
      pushToast("info", "演示模式下不支持执行 Rebase");
      return;
    }
    if (rows.length === 0 || running) return;
    setRunning(true);
    try {
      const entries: RebasePlanEntry[] = rows.map((r) => ({
        hash: r.hash,
        action: r.action,
        newMessage:
          r.action === "reword" || r.action === "squash"
            ? r.newMessage.trim() || r.originalSubject
            : null,
      }));
      const res = await api.interactiveRebase(
        snapshot.repoPath,
        baseCommit.hash,
        entries
      );
      pushToast(res.ok ? "success" : "error", res.message);
      await openRepo(snapshot.repoPath, true, true);
      if (res.ok) {
        onClose();
      } else {
        onConflictDetected?.();
      }
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setRunning(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[85vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <GitCommitHorizontal className="w-4 h-4 text-cyan-400" />
              <span>交互式整理提交历史 (Interactive Rebase)</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              基线提交{" "}
              <code className="font-mono-code text-cyan-300">
                {baseCommit.shortHash}
              </code>{" "}
              之上的 {rows.length} 条提交（按从旧到新顺序应用，执行前自动留存快照）。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-auto flex-1 space-y-2 text-xs">
          {rows.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              基线提交之上没有可整理的提交记录
            </div>
          ) : (
            rows.map((row, idx) => (
              <div
                key={row.hash}
                className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <select
                      value={row.action}
                      onChange={(e) => {
                        const act = e.target.value as RebasePlanEntry["action"];
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, action: act } : r))
                        );
                      }}
                      className="rounded-md bg-[#161D2B] border border-[#263147] px-2 py-1 text-[11px] font-mono-code text-cyan-300 focus:outline-none cursor-pointer"
                    >
                      <option value="pick">pick (保留)</option>
                      <option value="reword">reword (改写说明)</option>
                      <option value="squash">squash (合并到前一条)</option>
                      <option value="fixup">fixup (静默合并到前一条)</option>
                      <option value="drop">drop (丢弃此提交)</option>
                    </select>
                    <code className="font-mono-code text-[11px] text-slate-400 shrink-0">
                      {row.shortHash}
                    </code>
                    <span
                      className={`truncate ${
                        row.action === "drop"
                          ? "line-through text-rose-400/80"
                          : "text-slate-100"
                      }`}
                    >
                      {row.originalSubject}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveRow(idx, -1)}
                      className="p-1 rounded bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-30 text-slate-300 cursor-pointer"
                      title="上移（更早应用）"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === rows.length - 1}
                      onClick={() => moveRow(idx, 1)}
                      className="p-1 rounded bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-30 text-slate-300 cursor-pointer"
                      title="下移（更晚应用）"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {(row.action === "reword" || row.action === "squash") && (
                  <input
                    type="text"
                    value={row.newMessage}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRows((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, newMessage: val } : r
                        )
                      );
                    }}
                    placeholder="输入整理后的提交说明..."
                    className="w-full rounded-lg bg-[#0F141D] border border-[#243044] px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                )}
              </div>
            ))
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-[11px] text-amber-300">
            建议仅对尚未推送到团队共享分支的本地提交执行整理。
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={running || rows.length === 0 || isDemoMode}
              onClick={() => void handleRun()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
            >
              {running ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{running ? "执行整理中..." : "执行 Rebase"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
