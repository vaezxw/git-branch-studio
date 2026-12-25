import {
  FileClock,
  GitCommitHorizontal,
  Loader2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import type { FileDiffView, FileHistoryItem } from "../types/git";
import { formatDateTime } from "../utils/roles";
import { DiffViewer } from "./DiffViewer";

interface FileHistoryModalProps {
  open: boolean;
  repoPath: string;
  filePath: string | null;
  isDemoMode: boolean;
  onClose: () => void;
}

export function FileHistoryModal({
  open,
  repoPath,
  filePath,
  isDemoMode,
  onClose,
}: FileHistoryModalProps) {
  const [loadingList, setLoadingList] = useState(false);
  const [items, setItems] = useState<FileHistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [diffView, setDiffView] = useState<FileDiffView | null>(null);

  useEffect(() => {
    if (!open || !filePath) return;
    setItems([]);
    setError(null);
    setSelectedHash(null);
    setDiffView(null);

    if (isDemoMode) {
      setError("演示模式下暂不支持读取单文件历史提交记录");
      return;
    }

    let cancelled = false;
    setLoadingList(true);
    void api
      .getFileHistory(repoPath, filePath, 60)
      .then((list) => {
        if (cancelled) return;
        setItems(list);
        if (list.length > 0) {
          setSelectedHash(list[0].hash);
          setLoadingDiff(true);
          void api
            .getCommitFileDiff(repoPath, list[0].hash, filePath)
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
        if (!cancelled) setLoadingList(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, repoPath, filePath, isDemoMode]);

  if (!open || !filePath) return null;

  const handleSelectCommit = async (hash: string) => {
    setSelectedHash(hash);
    setLoadingDiff(true);
    try {
      const d = await api.getCommitFileDiff(repoPath, hash, filePath);
      setDiffView(d);
    } catch {
      setDiffView(null);
    } finally {
      setLoadingDiff(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-5">
      <div className="w-full max-w-6xl h-[84vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E2636] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            <FileClock className="w-4 h-4 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-100 truncate">
                文件变更历史
              </h3>
              <div
                className="text-[11px] font-mono-code text-cyan-300 truncate"
                title={filePath}
              >
                {filePath}
              </div>
            </div>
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
          {/* 左侧：该文件的提交时间线 */}
          <div className="w-80 shrink-0 border-r border-[#1E2636] bg-[#0F141D] flex flex-col overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#1E2636] text-[11px] font-semibold text-slate-400">
              历史提交 ({items.length})
            </div>
            <div className="flex-1 overflow-auto divide-y divide-[#151B26] text-xs">
              {loadingList ? (
                <div className="p-6 flex items-center justify-center gap-2 text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  <span>正在追踪文件历史...</span>
                </div>
              ) : error ? (
                <div className="p-5 text-center text-rose-300">{error}</div>
              ) : items.length === 0 ? (
                <div className="p-6 text-center text-slate-500">
                  未找到该文件的历史提交记录
                </div>
              ) : (
                items.map((item) => {
                  const active = selectedHash === item.hash;
                  return (
                    <button
                      key={item.hash}
                      type="button"
                      onClick={() => void handleSelectCommit(item.hash)}
                      className={`w-full text-left px-3.5 py-2.5 space-y-1 transition-colors cursor-pointer ${
                        active ? "bg-[#172336]" : "hover:bg-[#131924]"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <span
                          className={`px-1 rounded text-[10px] font-bold shrink-0 mt-0.5 ${
                            item.status === "A"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : item.status === "D"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          {item.status}
                        </span>
                        <span className="text-slate-100 leading-snug break-words line-clamp-2">
                          {item.subject}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400 pl-5">
                        <span className="truncate">
                          {item.author} · {formatDateTime(item.timestamp)}
                        </span>
                        <span className="font-mono-code text-cyan-300 inline-flex items-center gap-0.5 shrink-0">
                          <GitCommitHorizontal className="w-3 h-3" />
                          {item.shortHash}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 右侧：Diff 展示区 */}
          <div className="flex-1 min-w-0 flex flex-col bg-[#090C11] overflow-hidden">
            <DiffViewer
              fileDiff={diffView}
              loading={loadingDiff}
              emptyHint="请在左侧选择一条历史提交记录查看该文件当时的变更差异"
            />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
