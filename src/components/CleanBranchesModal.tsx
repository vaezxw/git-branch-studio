import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";
import type { BatchBranchCleanResult, StaleBranchItem } from "../types/git";
import { formatRelativeTime, getRoleMeta } from "../utils/roles";

export function CleanBranchesModal() {
  const {
    snapshot,
    isDemoMode,
    cleanBranchesModalOpen,
    closeCleanBranchesModal,
    scanStaleBranchesAction,
    deleteBranchesBatchAction,
  } = useRepoStore();

  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [items, setItems] = useState<StaleBranchItem[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [forceDelete, setForceDelete] = useState(false);
  const [filterKind, setFilterKind] = useState<"all" | "gone" | "merged">("all");
  const [result, setResult] = useState<BatchBranchCleanResult | null>(null);

  const runScan = useCallback(async () => {
    setLoading(true);
    setResult(null);
    const list = await scanStaleBranchesAction();
    setItems(list);
    const initialSel: Record<string, boolean> = {};
    for (const item of list) {
      // 默认勾选远端已删除（gone）的分支，已合入分支让用户按需确认或全选
      if (item.category === "gone") {
        initialSel[item.name] = true;
      }
    }
    setSelected(initialSel);
    setLoading(false);
  }, [scanStaleBranchesAction]);

  useEffect(() => {
    if (cleanBranchesModalOpen) {
      setForceDelete(false);
      setFilterKind("all");
      void runScan();
    }
  }, [cleanBranchesModalOpen, runScan]);

  const filteredItems = useMemo(() => {
    if (filterKind === "all") return items;
    return items.filter((it) => it.category === filterKind);
  }, [items, filterKind]);

  const selectedNames = useMemo(
    () => items.filter((it) => selected[it.name]).map((it) => it.name),
    [items, selected]
  );

  const goneCount = useMemo(
    () => items.filter((it) => it.category === "gone").length,
    [items]
  );
  const mergedCount = useMemo(
    () => items.filter((it) => it.category === "merged").length,
    [items]
  );

  if (!cleanBranchesModalOpen || !snapshot) return null;

  const selectByCategory = (cat: "all" | "gone" | "merged" | "none") => {
    if (cat === "none") {
      setSelected({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const it of items) {
      if (cat === "all" || it.category === cat) {
        next[it.name] = true;
      }
    }
    setSelected(next);
  };

  const handleClean = async () => {
    if (selectedNames.length === 0 || deleting) return;
    setDeleting(true);
    const res = await deleteBranchesBatchAction(selectedNames, forceDelete);
    setDeleting(false);
    if (res) {
      setResult(res);
      const list = await scanStaleBranchesAction();
      setItems(list);
      setSelected({});
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span>清理陈旧本地分支</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              自动排除当前分支、受保护主干与{" "}
              <code className="font-mono-code text-amber-300">test</code>；删除前自动留存快照可随时回滚。
            </p>
          </div>
          <button
            type="button"
            onClick={closeCleanBranchesModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilterKind("all")}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                filterKind === "all"
                  ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40"
                  : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
              }`}
            >
              全部 ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterKind("gone")}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                filterKind === "gone"
                  ? "bg-amber-500/20 text-amber-200 border border-amber-500/40"
                  : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
              }`}
            >
              远端已删 ({goneCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterKind("merged")}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                filterKind === "merged"
                  ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"
                  : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
              }`}
            >
              已合入主干 ({mergedCount})
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => selectByCategory("gone")}
              className="text-amber-300 hover:underline cursor-pointer"
            >
              选远端已删
            </button>
            <button
              type="button"
              onClick={() => selectByCategory("all")}
              className="text-cyan-300 hover:underline cursor-pointer"
            >
              全选
            </button>
            <button
              type="button"
              onClick={() => selectByCategory("none")}
              className="text-slate-400 hover:underline cursor-pointer"
            >
              清空
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void runScan()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 cursor-pointer"
              title="重新扫描（建议先 Fetch --prune 以同步远端删除状态）"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
              <span>重扫</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-4 space-y-2 text-xs">
          {isDemoMode ? (
            <div className="py-12 text-center text-slate-400">
              演示模式下不扫描本地陈旧分支。请在本地真实仓库中使用此功能。
            </div>
          ) : loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
              <span>正在对比主干与远端分支状态...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
              <ShieldCheck className="w-8 h-8 text-emerald-400" />
              <span>仓库非常干净，暂未发现需要清理的陈旧本地分支</span>
            </div>
          ) : (
            filteredItems.map((it) => {
              const checked = !!selected[it.name];
              const meta = getRoleMeta(it.role);
              return (
                <label
                  key={it.name}
                  className={`flex items-start gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                    checked
                      ? "bg-rose-500/10 border-rose-500/35"
                      : "bg-[#0B0E14] border-[#1E2636] hover:border-[#2C384E]"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelected((prev) => ({
                        ...prev,
                        [it.name]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 accent-rose-500"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <GitBranch
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: meta.accentColor }}
                      />
                      <span className="font-mono-code font-semibold text-slate-100 truncate">
                        {it.name}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          it.category === "gone"
                            ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        }`}
                      >
                        {it.category === "gone" ? "远端已删除 (gone)" : "已合入主干"}
                      </span>
                      {it.upstreamName && (
                        <span className="text-[10px] font-mono-code text-slate-500">
                          上游: {it.upstreamName}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="truncate">
                        {it.commitHash} · {it.subject || "(无提交说明)"}
                      </span>
                      <span className="shrink-0 text-slate-500">
                        {it.author} · {formatRelativeTime(it.commitTime)}
                      </span>
                    </div>
                  </div>
                </label>
              );
            })
          )}

          {result && (
            <div className="mt-3 p-3 rounded-xl border border-[#253046] bg-[#0F141D] space-y-1.5 text-[11px]">
              {result.deleted.length > 0 && (
                <div className="flex items-center gap-1.5 text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    已删除 {result.deleted.length} 个分支（生成 {result.backupRefs.length} 份备份快照）
                  </span>
                </div>
              )}
              {result.failed.map((f) => (
                <div
                  key={f.branchName}
                  className="flex items-start gap-1.5 text-rose-300"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    {f.branchName}: {f.reason}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={forceDelete}
              onChange={(e) => setForceDelete(e.target.checked)}
              className="accent-rose-500"
            />
            <span>强制删除未合并分支 (-D，远端已删通常需勾选)</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeCleanBranchesModal}
              className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={selectedNames.length === 0 || deleting || isDemoMode}
              onClick={() => void handleClean()}
              className="px-4 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>清理选中 ({selectedNames.length})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
