import {
  AlignJustify,
  Code2,
  Columns2,
  FileCode,
  FileWarning,
  Loader2,
  Sparkles,
} from "lucide-react";
import { useMemo, useState } from "react";
import { safeStorage } from "../api/storage";
import type { FileDiffView } from "../types/git";
import {
  detectCodeLang,
  parseUnifiedDiff,
  tokenizeCodeLine,
  type DiffCodeLang,
  type TokenKind,
} from "../utils/diffHighlight";

interface DiffViewerProps {
  fileDiff: FileDiffView | null;
  loading?: boolean;
  emptyHint?: string;
  hunkActions?: {
    mode: "unstaged" | "staged";
    onStageHunk?: (patchText: string) => void;
    onUnstageHunk?: (patchText: string) => void;
    onDiscardHunk?: (patchText: string) => void;
    busy?: boolean;
  };
}

type DiffLayout = "unified" | "split";

const DIFF_LAYOUT_KEY = "git-branch-studio:diff-layout";
const MAX_HIGHLIGHT_LINES = 4000;

function loadDiffLayout(): DiffLayout {
  try {
    return safeStorage.getItem(DIFF_LAYOUT_KEY) === "split"
      ? "split"
      : "unified";
  } catch {
    return "unified";
  }
}

const TOKEN_CLASS: Record<TokenKind, string> = {
  plain: "",
  keyword: "gbs-tok-keyword",
  string: "gbs-tok-string",
  comment: "gbs-tok-comment",
  number: "gbs-tok-number",
  type: "gbs-tok-type",
  attr: "gbs-tok-attr",
};

function HighlightedCode({
  text,
  lang,
  enabled,
}: {
  text: string;
  lang: DiffCodeLang;
  enabled: boolean;
}) {
  if (!text) return <>{" "}</>;
  if (!enabled || lang === "plain") {
    return <>{text}</>;
  }
  const tokens = tokenizeCodeLine(text, lang);
  return (
    <>
      {tokens.map((tok, i) =>
        tok.kind === "plain" ? (
          <span key={i}>{tok.text}</span>
        ) : (
          <span key={i} className={TOKEN_CLASS[tok.kind]}>
            {tok.text}
          </span>
        )
      )}
    </>
  );
}

export function DiffViewer({
  fileDiff,
  loading = false,
  emptyHint = "请点击左侧改动文件查看代码 Diff 与完整内容",
  hunkActions,
}: DiffViewerProps) {
  const [mode, setMode] = useState<"diff" | "content">("diff");
  const [layout, setLayout] = useState<DiffLayout>(loadDiffLayout);
  const [highlightEnabled, setHighlightEnabled] = useState(true);

  const lang = useMemo(
    () => (fileDiff ? detectCodeLang(fileDiff.filePath) : "plain"),
    [fileDiff]
  );

  const parsed = useMemo(
    () => (fileDiff?.diffText ? parseUnifiedDiff(fileDiff.diffText) : null),
    [fileDiff?.diffText]
  );

  const contentLines = useMemo(
    () => (fileDiff?.fileContent ? fileDiff.fileContent.split("\n") : []),
    [fileDiff?.fileContent]
  );

  const handleChangeLayout = (next: DiffLayout) => {
    setLayout(next);
    try {
      safeStorage.setItem(DIFF_LAYOUT_KEY, next);
    } catch {
      // 忽略存储异常
    }
  };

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

  const effectiveHighlight =
    highlightEnabled &&
    lang !== "plain" &&
    (mode === "diff"
      ? (parsed?.unified.length ?? 0) <= MAX_HIGHLIGHT_LINES
      : contentLines.length <= MAX_HIGHLIGHT_LINES);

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

        <div className="flex items-center gap-2 shrink-0 text-[11px]">
          {!fileDiff.isBinary && lang !== "plain" && (
            <button
              type="button"
              onClick={() => setHighlightEnabled((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border transition-colors cursor-pointer ${
                highlightEnabled
                  ? "bg-[#192233] border-cyan-500/35 text-cyan-300"
                  : "bg-[#0B0E14] border-[#1E2636] text-slate-400 hover:text-slate-200"
              }`}
              title="切换轻量代码语法高亮"
            >
              <Sparkles className="w-3 h-3" />
              <span>高亮</span>
            </button>
          )}

          {mode === "diff" && !fileDiff.isBinary && (
            <div className="flex items-center gap-0.5 bg-[#0B0E14] p-0.5 rounded-md border border-[#1E2636]">
              <button
                type="button"
                onClick={() => handleChangeLayout("unified")}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded transition-colors cursor-pointer ${
                  layout === "unified"
                    ? "bg-[#192233] text-cyan-300 font-medium"
                    : "text-slate-400 hover:text-slate-200"
                }`}
                title="统一上下行对比"
              >
                <AlignJustify className="w-3 h-3" />
                <span>统一</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeLayout("split")}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded transition-colors cursor-pointer ${
                  layout === "split"
                    ? "bg-[#192233] text-cyan-300 font-medium"
                    : "text-slate-400 hover:text-slate-200"
                }`}
                title="左右分栏并行对比 (Side-by-Side)"
              >
                <Columns2 className="w-3 h-3" />
                <span>分栏</span>
              </button>
            </div>
          )}

          <div className="flex items-center gap-0.5 bg-[#0B0E14] p-0.5 rounded-md border border-[#1E2636]">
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
          {!parsed || parsed.unified.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              当前文件无文本差异（可能是权限变更或空文件）
            </div>
          ) : layout === "split" ? (
            <table className="w-full table-fixed border-collapse">
              <colgroup>
                <col className="w-11" />
                <col className="w-1/2" />
                <col className="w-11" />
                <col className="w-1/2" />
              </colgroup>
              <tbody>
                {parsed.split.map((row, idx) => {
                  if (row.kind === "meta") {
                    return (
                      <tr key={idx} className="text-slate-500 bg-[#0D1118]">
                        <td
                          colSpan={4}
                          className="px-3 py-0.5 text-[11px] whitespace-pre-wrap break-all border-b border-[#171E2C]/60"
                        >
                          {row.text}
                        </td>
                      </tr>
                    );
                  }
                  if (row.kind === "hunk") {
                    const showHunkBtns =
                      Boolean(hunkActions) &&
                      !parsed.isSyntheticNewFile &&
                      Boolean(row.hunkPatch);
                    return (
                      <tr key={idx} className="bg-cyan-500/10 text-cyan-300">
                        <td
                          colSpan={4}
                          className="px-3 py-1 text-[11px] whitespace-pre-wrap break-all border-y border-[#171E2C]/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate">{row.text}</span>
                            {showHunkBtns && hunkActions && row.hunkPatch && (
                              <div className="flex items-center gap-1.5 shrink-0 font-sans">
                                {hunkActions.mode === "unstaged" ? (
                                  <>
                                    {hunkActions.onStageHunk && (
                                      <button
                                        type="button"
                                        disabled={hunkActions.busy}
                                        onClick={() =>
                                          hunkActions.onStageHunk?.(row.hunkPatch!)
                                        }
                                        className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/40 text-emerald-200 text-[10px] cursor-pointer disabled:opacity-40"
                                      >
                                        + 暂存此块
                                      </button>
                                    )}
                                    {hunkActions.onDiscardHunk && (
                                      <button
                                        type="button"
                                        disabled={hunkActions.busy}
                                        onClick={() =>
                                          hunkActions.onDiscardHunk?.(row.hunkPatch!)
                                        }
                                        className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/35 text-rose-200 text-[10px] cursor-pointer disabled:opacity-40"
                                      >
                                        丢弃此块
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  hunkActions.onUnstageHunk && (
                                    <button
                                      type="button"
                                      disabled={hunkActions.busy}
                                      onClick={() =>
                                        hunkActions.onUnstageHunk?.(row.hunkPatch!)
                                      }
                                      className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-amber-200 text-[10px] cursor-pointer disabled:opacity-40"
                                    >
                                      - 取消暂存此块
                                    </button>
                                  )
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  const { left, right } = row;
                  const leftCls =
                    left.change === "del"
                      ? "bg-rose-500/12 text-rose-200"
                      : left.change === "empty"
                      ? "gbs-diff-empty-slot text-slate-600"
                      : "text-slate-300";
                  const rightCls =
                    right.change === "add"
                      ? "bg-emerald-500/12 text-emerald-200"
                      : right.change === "empty"
                      ? "gbs-diff-empty-slot text-slate-600"
                      : "text-slate-300";

                  return (
                    <tr key={idx} className="hover:bg-[#131924]/60">
                      <td
                        className={`select-none text-right pr-2 pl-1 text-[10px] text-slate-600 border-r border-[#171E2C] align-top ${leftCls}`}
                      >
                        {left.lineNum ?? ""}
                      </td>
                      <td
                        className={`px-2.5 whitespace-pre-wrap break-words border-r border-[#1E2636] align-top ${leftCls}`}
                      >
                        {left.change === "empty" ? (
                          " "
                        ) : (
                          <>
                            <span className="select-none opacity-60 mr-1.5">
                              {left.change === "del" ? "-" : " "}
                            </span>
                            <HighlightedCode
                              text={left.text}
                              lang={lang}
                              enabled={effectiveHighlight}
                            />
                          </>
                        )}
                      </td>
                      <td
                        className={`select-none text-right pr-2 pl-1 text-[10px] text-slate-600 border-r border-[#171E2C] align-top ${rightCls}`}
                      >
                        {right.lineNum ?? ""}
                      </td>
                      <td
                        className={`px-2.5 whitespace-pre-wrap break-words align-top ${rightCls}`}
                      >
                        {right.change === "empty" ? (
                          " "
                        ) : (
                          <>
                            <span className="select-none opacity-60 mr-1.5">
                              {right.change === "add" ? "+" : " "}
                            </span>
                            <HighlightedCode
                              text={right.text}
                              lang={lang}
                              enabled={effectiveHighlight}
                            />
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full border-collapse">
              <tbody>
                {parsed.unified.map((row, idx) => {
                  const rowCls =
                    row.kind === "add"
                      ? "bg-emerald-500/12 text-emerald-200"
                      : row.kind === "del"
                      ? "bg-rose-500/12 text-rose-200"
                      : row.kind === "hunk"
                      ? "bg-cyan-500/10 text-cyan-300"
                      : row.kind === "meta"
                      ? "text-slate-500 bg-[#0D1118]"
                      : "text-slate-300 hover:bg-[#131924]";

                  return (
                    <tr key={idx} className={rowCls}>
                      <td className="w-10 select-none text-right pr-2 pl-2 text-[10px] text-slate-600 border-r border-[#171E2C]">
                        {row.oldLine ?? ""}
                      </td>
                      <td className="w-10 select-none text-right pr-2 pl-2 text-[10px] text-slate-600 border-r border-[#171E2C]">
                        {row.newLine ?? ""}
                      </td>
                      <td className="px-3 whitespace-pre">
                        {row.kind === "hunk" ? (
                          <div className="flex items-center justify-between gap-2 py-0.5">
                            <span className="truncate">{row.text || " "}</span>
                            {Boolean(hunkActions) &&
                              !parsed.isSyntheticNewFile &&
                              Boolean(row.hunkPatch) &&
                              hunkActions &&
                              row.hunkPatch && (
                                <div className="flex items-center gap-1.5 shrink-0 font-sans">
                                  {hunkActions.mode === "unstaged" ? (
                                    <>
                                      {hunkActions.onStageHunk && (
                                        <button
                                          type="button"
                                          disabled={hunkActions.busy}
                                          onClick={() =>
                                            hunkActions.onStageHunk?.(row.hunkPatch!)
                                          }
                                          className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/40 text-emerald-200 text-[10px] cursor-pointer disabled:opacity-40"
                                        >
                                          + 暂存此块
                                        </button>
                                      )}
                                      {hunkActions.onDiscardHunk && (
                                        <button
                                          type="button"
                                          disabled={hunkActions.busy}
                                          onClick={() =>
                                            hunkActions.onDiscardHunk?.(row.hunkPatch!)
                                          }
                                          className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/35 text-rose-200 text-[10px] cursor-pointer disabled:opacity-40"
                                        >
                                          丢弃此块
                                        </button>
                                      )}
                                    </>
                                  ) : (
                                    hunkActions.onUnstageHunk && (
                                      <button
                                        type="button"
                                        disabled={hunkActions.busy}
                                        onClick={() =>
                                          hunkActions.onUnstageHunk?.(row.hunkPatch!)
                                        }
                                        className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-amber-200 text-[10px] cursor-pointer disabled:opacity-40"
                                      >
                                        - 取消暂存此块
                                      </button>
                                    )
                                  )}
                                </div>
                              )}
                          </div>
                        ) : row.kind === "meta" ? (
                          row.text || " "
                        ) : (
                          <>
                            <span className="select-none opacity-65 mr-1.5">
                              {row.kind === "add"
                                ? "+"
                                : row.kind === "del"
                                ? "-"
                                : " "}
                            </span>
                            <HighlightedCode
                              text={row.codeText}
                              lang={lang}
                              enabled={effectiveHighlight}
                            />
                          </>
                        )}
                      </td>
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
                    <td className="px-3 whitespace-pre">
                      <HighlightedCode
                        text={line}
                        lang={lang}
                        enabled={effectiveHighlight}
                      />
                    </td>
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
