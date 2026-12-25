import {
  Bug,
  CheckCircle2,
  GitCommitHorizontal,
  Loader2,
  RotateCcw,
  SkipForward,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { BisectStatus } from "../types/git";

interface BisectModalProps {
  open: boolean;
  onClose: () => void;
}

export function BisectModal({ open, onClose }: BisectModalProps) {
  const { snapshot, isDemoMode, pushToast, openRepo } = useRepoStore();

  const [status, setStatus] = useState<BisectStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [badRef, setBadRef] = useState("HEAD");
  const [goodRef, setGoodRef] = useState("");
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!snapshot || isDemoMode) return;
    setLoading(true);
    try {
      const st = await api.getBisectStatus(snapshot.repoPath);
      setStatus(st);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setLoading(false);
    }
  }, [snapshot, isDemoMode, pushToast]);

  useEffect(() => {
    if (open && snapshot) {
      setBadRef("HEAD");
      setGoodRef(snapshot.baseBranch || "main");
      void loadStatus();
    }
  }, [open, snapshot, loadStatus]);

  if (!open || !snapshot) return null;

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!badRef.trim() || !goodRef.trim() || busy || isDemoMode) return;
    setBusy(true);
    try {
      const st = await api.bisectStart(
        snapshot.repoPath,
        badRef.trim(),
        goodRef.trim()
      );
      setStatus(st);
      await openRepo(snapshot.repoPath, true, true);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMark = async (verdict: "good" | "bad" | "skip") => {
    if (busy) return;
    setBusy(true);
    try {
      const st = await api.bisectMark(snapshot.repoPath, verdict);
      setStatus(st);
      await openRepo(snapshot.repoPath, true, true);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const st = await api.bisectReset(snapshot.repoPath);
      setStatus(st);
      pushToast("success", "已结束 Git Bisect 并恢复原工作分支");
      await openRepo(snapshot.repoPath, true, true);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[85vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Bug className="w-4 h-4 text-amber-400" />
              <span>Git Bisect 二分缺陷排查向导</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              指定一个已知正常的旧提交和当前异常提交，通过二分法快速锁定首次引入 Bug 的提交记录。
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

        <div className="p-5 overflow-auto flex-1 space-y-4 text-xs">
          {isDemoMode ? (
            <div className="p-6 text-center text-slate-400">
              演示模式下不支持运行 Git Bisect
            </div>
          ) : loading ? (
            <div className="p-6 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              <span>正在检查 Bisect 状态...</span>
            </div>
          ) : status?.culpritHash ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>已精确定位首个引入异常的提交！</span>
              </div>
              <div className="font-mono-code text-cyan-300">
                {status.culpritHash}
              </div>
              {status.culpritSummary && (
                <pre className="p-2.5 rounded-lg bg-[#0B0E14] border border-[#1E2636] text-[11px] text-slate-300 whitespace-pre-wrap">
                  {status.culpritSummary}
                </pre>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReset()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>结束排查并切回原分支</span>
              </button>
            </div>
          ) : status?.active ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-2">
                <div className="text-[11px] text-slate-400">
                  当前已检出的待验证中间提交：
                </div>
                <div className="flex items-center gap-2">
                  <GitCommitHorizontal className="w-4 h-4 text-cyan-400 shrink-0" />
                  <code className="font-mono-code text-cyan-300">
                    {status.currentShortHash}
                  </code>
                  <span className="font-semibold text-slate-100">
                    {status.currentSubject}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleMark("good")}
                  className="py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ThumbsUp className="w-4 h-4" />
                  <span>此版本正常 (Good)</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleMark("bad")}
                  className="py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ThumbsDown className="w-4 h-4" />
                  <span>此版本异常 (Bad)</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleMark("skip")}
                  className="py-2.5 px-3 rounded-xl bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" />
                  <span>跳过无法测 (Skip)</span>
                </button>
              </div>

              {status.logLines.length > 0 && (
                <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3">
                  <div className="text-[11px] font-semibold text-slate-400 mb-1.5">
                    排查步骤日志
                  </div>
                  <pre className="max-h-36 overflow-auto font-mono-code text-[10px] text-slate-400 whitespace-pre-wrap">
                    {status.logLines.join("\n")}
                  </pre>
                </div>
              )}
            </div>
          ) : (
            <form
              onSubmit={handleStart}
              className="rounded-xl border border-[#1E2636] bg-[#0F141D] p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-rose-300 font-medium">
                    已知异常提交 (Bad Ref)
                  </label>
                  <input
                    type="text"
                    value={badRef}
                    onChange={(e) => setBadRef(e.target.value)}
                    placeholder="如 HEAD 或 commit hash"
                    className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-emerald-300 font-medium">
                    已知正常旧提交 (Good Ref)
                  </label>
                  <input
                    type="text"
                    value={goodRef}
                    onChange={(e) => setGoodRef(e.target.value)}
                    placeholder="如 v0.4.0、main 或 commit hash"
                    className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy || !badRef.trim() || !goodRef.trim()}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
                >
                  {busy ? "启动中..." : "开始二分排查"}
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-between items-center text-xs shrink-0">
          <div>
            {status?.active && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReset()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>中止 Bisect 并恢复分支</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
