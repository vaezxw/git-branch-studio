import {
  AlertTriangle,
  CheckSquare,
  RotateCcw,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { WorkingFileItem } from "../types/git";

interface BatchDiscardModalProps {
  open: boolean;
  unstagedFiles: WorkingFileItem[];
  isDemoMode: boolean;
  onClose: () => void;
  onConfirmDiscard: (
    trackedPaths: string[],
    untrackedPaths: string[]
  ) => Promise<void>;
}

function splitFilePath(path: string): { fileName: string; dirName: string } {
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  if (idx < 0) return { fileName: normalized, dirName: "" };
  return {
    fileName: normalized.slice(idx + 1),
    dirName: normalized.slice(0, idx),
  };
}

export function BatchDiscardModal({
  open,
  unstagedFiles,
  isDemoMode,
  onClose,
  onConfirmDiscard,
}: BatchDiscardModalProps) {
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<"all" | "tracked" | "untracked">(
    "all"
  );
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setSelected({});
      setSearchQuery("");
      setFilterType("all");
      setSubmitting(false);
    }
  }, [open]);

  const trackedCount = useMemo(
    () => unstagedFiles.filter((f) => f.statusCode !== "??").length,
    [unstagedFiles]
  );

  const untrackedCount = useMemo(
    () => unstagedFiles.filter((f) => f.statusCode === "??").length,
    [unstagedFiles]
  );

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unstagedFiles.filter((f) => {
      if (filterType === "tracked" && f.statusCode === "??") return false;
      if (filterType === "untracked" && f.statusCode !== "??") return false;
      if (q && !f.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [unstagedFiles, filterType, searchQuery]);

  const selectedFiles = useMemo(
    () => unstagedFiles.filter((f) => selected[f.path]),
    [unstagedFiles, selected]
  );

  const selectedTracked = useMemo(
    () =>
      selectedFiles
        .filter((f) => f.statusCode !== "??")
        .map((f) => f.path),
    [selectedFiles]
  );

  const selectedUntracked = useMemo(
    () =>
      selectedFiles
        .filter((f) => f.statusCode === "??")
        .map((f) => f.path),
    [selectedFiles]
  );

  const allFilteredSelected =
    filteredFiles.length > 0 &&
    filteredFiles.every((f) => Boolean(selected[f.path]));

  if (!open) return null;

  const toggleItem = (path: string) => {
    setSelected((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const handleToggleAllFiltered = () => {
    if (filteredFiles.length === 0) return;
    setSelected((prev) => {
      const next = { ...prev };
      if (allFilteredSelected) {
        for (const f of filteredFiles) {
          delete next[f.path];
        }
      } else {
        for (const f of filteredFiles) {
          next[f.path] = true;
        }
      }
      return next;
    });
  };

  const handleSelectByKind = (kind: "all" | "tracked" | "untracked" | "none") => {
    if (kind === "none") {
      setSelected({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const f of unstagedFiles) {
      if (
        kind === "all" ||
        (kind === "tracked" && f.statusCode !== "??") ||
        (kind === "untracked" && f.statusCode === "??")
      ) {
        next[f.path] = true;
      }
    }
    setSelected(next);
  };

  const handleConfirm = async () => {
    if (selectedFiles.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await onConfirmDiscard(selectedTracked, selectedUntracked);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden">
        {/* 头部 */}
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-rose-400" />
              <span>批量丢弃未暂存变更</span>
              <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[11px] font-mono-code text-rose-300">
                已选 {selectedFiles.length} / {unstagedFiles.length}
              </span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              勾选需要丢弃的文件：已跟踪修改将还原到最近暂存/提交版本，未追踪文件（
              <code className="font-mono-code text-rose-300">??</code>
              ）将被永久删除。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 过滤与快捷操作工具栏 */}
        <div className="px-5 py-2.5 border-b border-[#1E2636] bg-[#0F141D] space-y-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterType("all")}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  filterType === "all"
                    ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
                }`}
              >
                全部 ({unstagedFiles.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterType("tracked")}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  filterType === "tracked"
                    ? "bg-amber-500/20 text-amber-200 border border-amber-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
                }`}
              >
                已修改 ({trackedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterType("untracked")}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  filterType === "untracked"
                    ? "bg-rose-500/20 text-rose-200 border border-rose-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
                }`}
              >
                未追踪 ({untrackedCount})
              </button>
            </div>

            <div className="flex items-center gap-2.5 text-[11px]">
              <button
                type="button"
                onClick={handleToggleAllFiltered}
                className="inline-flex items-center gap-1 text-cyan-300 hover:underline cursor-pointer"
              >
                {allFilteredSelected ? (
                  <>
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>取消当前全选</span>
                  </>
                ) : (
                  <>
                    <Square className="w-3.5 h-3.5" />
                    <span>全选当前</span>
                  </>
                )}
              </button>
              {trackedCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectByKind("tracked")}
                  className="text-amber-300 hover:underline cursor-pointer"
                >
                  仅选已修改
                </button>
              )}
              {untrackedCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectByKind("untracked")}
                  className="text-rose-300 hover:underline cursor-pointer"
                >
                  仅选未追踪
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSelectByKind("none")}
                className="text-slate-400 hover:underline cursor-pointer"
              >
                清空
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="按文件名或路径关键字筛选..."
              className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 文件勾选列表 */}
        <div className="flex-1 min-h-0 overflow-auto divide-y divide-[#151B26] text-xs">
          {filteredFiles.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              {unstagedFiles.length === 0
                ? "当前工作区没有未暂存的文件改动"
                : "没有匹配当前筛选条件的文件"}
            </div>
          ) : (
            filteredFiles.map((item) => {
              const checked = Boolean(selected[item.path]);
              const isUntracked = item.statusCode === "??";
              const { fileName, dirName } = splitFilePath(item.path);
              return (
                <label
                  key={item.path}
                  className={`px-5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    checked ? "bg-[#172336]" : "hover:bg-[#131924]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItem(item.path)}
                      className="accent-rose-500 shrink-0 cursor-pointer"
                    />
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono-code text-[10px] shrink-0 ${
                        isUntracked
                          ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {item.statusCode}
                    </span>
                    <div className="min-w-0 flex-1 flex items-baseline gap-2">
                      <span
                        className="font-mono-code font-medium text-slate-100 truncate shrink-0 max-w-[45%]"
                        title={item.path}
                      >
                        {fileName}
                      </span>
                      {dirName && (
                        <span
                          className="font-mono-code text-[11px] text-slate-400 truncate"
                          title={item.path}
                        >
                          {dirName}
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                      isUntracked
                        ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                        : "bg-[#161D2B] text-slate-400 border border-[#263147]"
                    }`}
                  >
                    {isUntracked ? "将永久删除" : "还原本地修改"}
                  </span>
                </label>
              );
            })
          )}
        </div>

        {/* 底部警告与操作栏 */}
        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-amber-300 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span className="truncate">
              {selectedFiles.length === 0
                ? "请先勾选需要丢弃的文件；丢弃后未提交修改无法找回。"
                : selectedUntracked.length > 0
                ? `将还原 ${selectedTracked.length} 个已修改文件，并永久删除 ${selectedUntracked.length} 个未追踪文件。`
                : `将还原 ${selectedTracked.length} 个已修改文件的本地改动，丢弃后无法找回。`}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer disabled:opacity-40"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedFiles.length === 0 || submitting || isDemoMode}
              onClick={() => void handleConfirm()}
              title={isDemoMode ? "演示模式下不支持丢弃真实修改" : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 text-white font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? "正在丢弃..."
                  : `确认丢弃 (${selectedFiles.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
