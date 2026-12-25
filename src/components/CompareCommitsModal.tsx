import {
  ArrowLeftRight,
  GitCompare,
  Loader2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import type { CommitCompareResult, FileDiffView } from "../types/git";
import { DiffViewer } from "./DiffViewer";

interface CompareCommitsModalProps {
  open: boolean;
  repoPath: string;
  baseHash: string | null;
  targetHash: string | null;
  baseLabel?: string;
  targetLabel?: string;
  isDemoMode: boolean;
  onClose: () => void;
}

export function CompareCommitsModal({
  open,
  repoPath,
  baseHash,
  targetHash,
  baseLabel,
  targetLabel,
  isDemoMode,
  onClose,
}: CompareCommitsModalProps) {
  const [swapped, setSwapped] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CommitCompareResult | null>(null);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [diffView, setDiffView] = useState<FileDiffView | null>(null);

  const effectiveBase = swapped ? targetHash : baseHash;
  const effectiveTarget = swapped ? baseHash : targetHash;

  useEffect(() => {
    setSwapped(false);
  }, [open, baseHash, targetHash]);

  useEffect(() => {
    if (!open || !effectiveBase || !effectiveTarget) return;
    setResult(null);
    setActiveFile(null);
    setDiffView(null);
    setError(null);

    if (isDemoMode) {
      setError("演示模式下不支持任意两个 Commit 间的 Diff 对比");
      return;
    }

    let cancelled = false;
    setLoading(true);
    void api
      .compareCommits(repoPath, effectiveBase, effectiveTarget)
      .then((res) => {
        if (cancelled) return;
        setResult(res);
        if (res.files.length > 0) {
          const firstPath = res.files[0].path;
          setActiveFile(firstPath);
          setLoadingDiff(true);
          void api
            .getCompareFileDiff(repoPath, effectiveBase, effectiveTarget, firstPath)
            .then((d) => {
              if (!cancelled) setDiffView(d);
            })
            .catch(() => {
              if (!cancelled) setDiffView(null);
            })
            .finally(() => {
              if (!cancelled) setLoadingDiff(false);
            });
        }
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, repoPath, effectiveBase, effectiveTarget, isDemoMode]);

  if (!open || !effectiveBase || !effectiveTarget) return null;

  const handleSelectFile = async (filePath: string) => {
    setActiveFile(filePath);
    setLoadingDiff(true);
    try {
      const d = await api.getCompareFileDiff(
        repoPath,
        effectiveBase,
        effectiveTarget,
        filePath
      );
      setDiffView(d);
    } catch {
      setDiffView(null);
    } finally {
      setLoadingDiff(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-5">
      <div className="w-full max-w-6xl h-[85vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E2636] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
            <GitCompare className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-sm font-semibold text-slate-100">
              提交差异对比
            </span>
            <code className="px-2 py-0.5 rounded bg-[#0B0E14] border border-[#263147] font-mono-code text-[11px] text-amber-300">
              {(swapped ? targetLabel : baseLabel) || effectiveBase.slice(0, 8)}
            </code>
            <button
              type="button"
              onClick={() => setSwapped((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[11px] text-cyan-300 cursor-pointer"
              title="对调对比基准与目标提交"
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>对调方向</span>
            </button>
            <code className="px-2 py-0.5 rounded bg-[#0B0E14] border border-[#263147] font-mono-code text-[11px] text-emerald-300">
              {(swapped ? baseLabel : targetLabel) ||
                effectiveTarget.slice(0, 8)}
            </code>
            {result && (
              <span className="text-[11px] text-slate-400">
                共 {result.files.length} 个文件有差异 · 目标领先 {result.aheadCount} 个提交
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="w-72 shrink-0 border-r border-[#1E2636] bg-[#0F141D] flex flex-col overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#1E2636] text-[11px] font-semibold text-slate-400">
              差异文件 ({result?.files.length ?? 0})
            </div>
            <div className="flex-1 overflow-auto divide-y divide-[#151B26] text-xs">
              {loading ? (
                <div className="p-6 flex items-center justify-center gap-2 text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  <span>正在计算差异...</span>
                </div>
              ) : error ? (
                <div className="p-5 text-center text-rose-300">{error}</div>
              ) : !result || result.files.length === 0 ? (
                <div className="p-6 text-center text-slate-500">
                  两个提交之间无文件差异
                </div>
              ) : (
                result.files.map((f) => {
                  const active = activeFile === f.path;
                  return (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => void handleSelectFile(f.path)}
                      className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer ${
                        active ? "bg-[#172336]" : "hover:bg-[#131924]"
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
                          className="font-mono-code truncate text-slate-200"
                          title={f.path}
                        >
                          {f.path}
                        </span>
                      </div>
                      <span className="font-mono-code text-[10px] shrink-0">
                        <span className="text-emerald-400">+{f.additions}</span>{" "}
                        <span className="text-rose-400">-{f.deletions}</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex-1 min-w-0 flex flex-col bg-[#090C11] overflow-hidden">
            <DiffViewer
              fileDiff={diffView}
              loading={loadingDiff}
              emptyHint="请点击左侧文件查看两个提交之间的代码差异"
            />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
