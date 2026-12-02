import { Code2, FileCode, FileWarning, Loader2 } from "lucide-react";
import { useState } from "react";
import type { FileDiffView } from "../types/git";

interface DiffViewerProps {
  fileDiff: FileDiffView | null;
  loading?: boolean;
  emptyHint?: string;
}

export function DiffViewer({
  fileDiff,
  loading = false,
  emptyHint = "请点击左侧改动文件查看代码 Diff 与完整内容",
}: DiffViewerProps) {
  const [mode, setMode] = useState<"diff" | "content">("diff");

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
        <span>正在加载文件差异与内容...</span>
      </div>
    );
  }

  if (!fileDiff) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 p-6 text-center">
        <FileCode className="w-7 h-7 text-slate-600" />
        <span>{emptyHint}</span>
      </div>
    );
  }

  const diffLines = fileDiff.diffText ? fileDiff.diffText.split("\n") : [];
  const contentLines = fileDiff.fileContent
    ? fileDiff.fileContent.split("\n")
    : [];

  return (
    <div className="gbs-diff-pane flex-1 min-h-0 flex flex-col bg-[#090C11] overflow-hidden">
      {/* 顶部工具栏 */}
      <div className="gbs-pane-header h-10 shrink-0 px-3 border-b border-[#1E2636] bg-[#0F141D] flex items-center justify-between gap-2">
        <span
          className="font-mono-code text-xs text-slate-200 truncate"
          title={fileDiff.filePath}
        >
          {fileDiff.filePath}
        </span>

        <div className="flex items-center gap-1 bg-[#0B0E14] p-0.5 rounded-md border border-[#1E2636] shrink-0 text-[11px]">
          <button
            type="button"
            onClick={() => setMode("diff")}
            className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
              mode === "diff"
                ? "bg-[#192233] text-cyan-300 font-medium"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            代码对比 (Diff)
          </button>
          <button
            type="button"
            onClick={() => setMode("content")}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded transition-colors cursor-pointer ${
              mode === "content"
                ? "bg-[#192233] text-cyan-300 font-medium"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Code2 className="w-3 h-3" />
            <span>完整文件内容</span>
          </button>
        </div>
      </div>

      {fileDiff.truncated && (
        <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 text-[11px] text-amber-300">
          文件体积超过 200KB，已安全截断仅展示前段文本。
        </div>
      )}

      {fileDiff.isBinary ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-slate-400 p-6">
          <FileWarning className="w-6 h-6 text-amber-400" />
          <span>检测到二进制文件，暂不支持文本内容预览</span>
        </div>
      ) : mode === "diff" ? (
        <div className="flex-1 overflow-auto font-mono-code text-[12px] leading-5">
          {diffLines.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              当前文件无文本差异（可能是权限变更或空文件）
            </div>
          ) : (
            <table className="w-full border-collapse">
              <tbody>
                {diffLines.map((line, idx) => {
                  const isAdd = line.startsWith("+") && !line.startsWith("+++");
                  const isDel = line.startsWith("-") && !line.startsWith("---");
                  const isHunk = line.startsWith("@@");
                  const isMeta =
                    line.startsWith("diff --git") ||
                    line.startsWith("index ") ||
                    line.startsWith("--- ") ||
                    line.startsWith("+++ ");

                  return (
                    <tr
                      key={idx}
                      className={
                        isAdd
                          ? "bg-emerald-500/12 text-emerald-200"
                          : isDel
                          ? "bg-rose-500/12 text-rose-200"
                          : isHunk
                          ? "bg-cyan-500/10 text-cyan-300"
                          : isMeta
                          ? "text-slate-500 bg-[#0D1118]"
                          : "text-slate-300 hover:bg-[#131924]"
                      }
                    >
                      <td className="w-10 select-none text-right pr-2.5 pl-2 text-[10px] text-slate-600 border-r border-[#171E2C]">
                        {idx + 1}
                      </td>
                      <td className="px-3 whitespace-pre">{line || " "}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-auto font-mono-code text-[12px] leading-5">
          {fileDiff.fileContent === null ? (
            <div className="p-6 text-center text-xs text-slate-500">
              无法读取完整文件内容（该文件可能在此提交中被删除）
            </div>
          ) : (
            <table className="w-full border-collapse">
              <tbody>
                {contentLines.map((line, idx) => (
                  <tr key={idx} className="hover:bg-[#131924] text-slate-200">
                    <td className="w-12 select-none text-right pr-2.5 pl-2 text-[10px] text-slate-600 border-r border-[#171E2C]">
                      {idx + 1}
                    </td>
                    <td className="px-3 whitespace-pre">{line || " "}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
