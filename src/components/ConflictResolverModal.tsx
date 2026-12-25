import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  GitMerge,
  Loader2,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { ConflictState, FileConflictData } from "../types/git";

interface ConflictResolverModalProps {
  open: boolean;
  onClose: () => void;
}

type ChunkChoice = "ours" | "theirs" | "both" | "raw";

export function ConflictResolverModal({
  open,
  onClose,
}: ConflictResolverModalProps) {
  const { snapshot, isDemoMode, pushToast, openRepo } = useRepoStore();

  const [loadingState, setLoadingState] = useState(false);
  const [state, setState] = useState<ConflictState | null>(null);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileData, setFileData] = useState<FileConflictData | null>(null);
  const [choices, setChoices] = useState<Record<number, ChunkChoice>>({});
  const [manualMode, setManualMode] = useState(false);
  const [manualText, setManualText] = useState("");
  const [busy, setBusy] = useState(false);

  const loadFile = useCallback(
    async (repoPath: string, filePath: string) => {
      setActiveFile(filePath);
      setLoadingFile(true);
      setFileError(null);
      setFileData(null);
      setChoices({});
      setManualMode(false);
      try {
        const data = await api.getFileConflictChunks(repoPath, filePath);
        setFileData(data);
        setManualText(data.rawContent);
      } catch (err) {
        setFileError(String(err));
      } finally {
        setLoadingFile(false);
      }
    },
    []
  );

  const refreshState = useCallback(async () => {
    if (!snapshot || isDemoMode) return;
    setLoadingState(true);
    try {
      const st = await api.getConflictState(snapshot.repoPath);
      setState(st);
      if (st.conflictFiles.length > 0) {
        await loadFile(snapshot.repoPath, st.conflictFiles[0]);
      } else {
        setActiveFile(null);
        setFileData(null);
      }
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setLoadingState(false);
    }
  }, [snapshot, isDemoMode, loadFile, pushToast]);

  useEffect(() => {
    if (open && snapshot && !isDemoMode) {
      void refreshState();
    }
  }, [open, snapshot, isDemoMode, refreshState]);

  const assembledContent = useMemo(() => {
    if (!fileData) return "";
    if (manualMode) return manualText;
    return fileData.segments
      .map((seg) => {
        if (seg.kind === "common") return seg.text;
        const c = choices[seg.id] ?? "raw";
        if (c === "ours") return seg.oursText;
        if (c === "theirs") return seg.theirsText;
        if (c === "both") {
          return [seg.oursText, seg.theirsText].filter(Boolean).join("\n");
        }
        return `<<<<<<< ${seg.oursLabel}\n${seg.oursText}\n=======\n${seg.theirsText}\n>>>>>>> ${seg.theirsLabel}`;
      })
      .join("\n");
  }, [fileData, choices, manualMode, manualText]);

  const hasUnresolvedMarkers = useMemo(() => {
    if (!fileData) return false;
    if (manualMode) {
      return (
        manualText.includes("<<<<<<<") ||
        manualText.includes("=======") ||
        manualText.includes(">>>>>>>")
      );
    }
    return fileData.segments.some(
      (s) => s.kind === "conflict" && (choices[s.id] ?? "raw") === "raw"
    );
  }, [fileData, choices, manualMode, manualText]);

  if (!open || !snapshot) return null;

  const handleSaveAndStage = async () => {
    if (!activeFile || busy) return;
    setBusy(true);
    try {
      await api.resolveConflictFile(
        snapshot.repoPath,
        activeFile,
        assembledContent,
        true
      );
      pushToast("success", `已保存并标记已解决: ${activeFile}`);
      await refreshState();
      await openRepo(snapshot.repoPath, true, true);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleContinue = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.continueRepoOperation(snapshot.repoPath);
      pushToast(res.ok ? "success" : "error", res.message);
      await openRepo(snapshot.repoPath, true, true);
      if (res.ok) {
        onClose();
      } else {
        await refreshState();
      }
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAbort = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.abortRepoOperation(snapshot.repoPath);
      pushToast(res.ok ? "success" : "error", res.message);
      await openRepo(snapshot.repoPath, true, true);
      if (res.ok) onClose();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-6xl h-[86vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        {/* 头部 */}
        <div className="px-5 py-3.5 border-b border-[#1E2636] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <GitMerge className="w-4 h-4 text-rose-400 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <span>三路冲突解决器 (Conflict Resolver)</span>
                {state?.operation && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 font-mono-code text-[10px]">
                    进行中: {state.operation}
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                逐块选择保留版本或手工编辑后点击「保存并标记已解决」，全部处理完毕即可继续完成当前 Git 操作。
              </p>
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

        {/* 主体 */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* 左侧冲突文件清单 */}
          <div className="w-68 shrink-0 border-r border-[#1E2636] bg-[#0F141D] flex flex-col overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#1E2636] text-[11px] font-semibold text-slate-400">
              待解决冲突文件 ({state?.conflictFiles.length ?? 0})
            </div>
            <div className="flex-1 overflow-auto divide-y divide-[#151B26] text-xs">
              {isDemoMode ? (
                <div className="p-5 text-center text-slate-400">
                  演示模式下不支持解决真实冲突
                </div>
              ) : loadingState ? (
                <div className="p-5 flex items-center justify-center gap-2 text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  <span>扫描冲突中...</span>
                </div>
              ) : !state || state.conflictFiles.length === 0 ? (
                <div className="p-6 text-center space-y-2 text-emerald-300">
                  <CheckCircle2 className="w-6 h-6 mx-auto" />
                  <div>当前所有冲突文件均已解决！</div>
                </div>
              ) : (
                state.conflictFiles.map((f) => {
                  const active = activeFile === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => void loadFile(snapshot.repoPath, f)}
                      className={`w-full px-3 py-2.5 text-left flex items-center gap-2 cursor-pointer ${
                        active ? "bg-[#172336]" : "hover:bg-[#131924]"
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <span
                        className="font-mono-code text-slate-200 truncate"
                        title={f}
                      >
                        {f}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 右侧冲突块编辑器 */}
          <div className="flex-1 min-w-0 flex flex-col bg-[#090C11] overflow-hidden">
            {loadingFile ? (
              <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                <span>正在解析冲突片段...</span>
              </div>
            ) : fileError ? (
              <div className="flex-1 flex items-center justify-center p-6 text-xs text-rose-300">
                {fileError}
              </div>
            ) : !fileData ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
                {state && state.conflictFiles.length === 0
                  ? state.operation
                    ? `请点击右下角「继续完成 ${state.operation}」提交结果`
                    : "当前工作区没有未解决冲突"
                  : "请在左侧选择冲突文件开始处理"}
              </div>
            ) : (
              <>
                <div className="px-4 py-2 border-b border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-code text-slate-200 truncate">
                      {fileData.filePath}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] text-rose-300">
                      {fileData.conflictCount} 处冲突块
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!manualMode) {
                          setManualText(assembledContent);
                        }
                        setManualMode((v) => !v);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] cursor-pointer ${
                        manualMode
                          ? "bg-cyan-500/20 border-cyan-500/40 text-cyan-200"
                          : "bg-[#161D2B] border-[#263147] text-slate-300 hover:bg-[#1E2738]"
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>{manualMode ? "切回块选择" : "手工编辑全文"}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy || hasUnresolvedMarkers}
                      onClick={() => void handleSaveAndStage()}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-[11px] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>保存并标记已解决 (git add)</span>
                    </button>
                  </div>
                </div>

                {manualMode ? (
                  <textarea
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    spellCheck={false}
                    className="flex-1 w-full p-4 bg-[#090C11] text-slate-100 font-mono-code text-xs leading-5 focus:outline-none resize-none"
                  />
                ) : (
                  <div className="flex-1 overflow-auto p-4 space-y-3 font-mono-code text-xs">
                    {fileData.segments.map((seg, idx) => {
                      if (seg.kind === "common") {
                        const lines = seg.text.split("\n");
                        const preview =
                          lines.length > 10
                            ? `${lines.slice(0, 4).join("\n")}\n... (省略中间 ${
                                lines.length - 8
                              } 行上下文) ...\n${lines.slice(-4).join("\n")}`
                            : seg.text;
                        return (
                          <pre
                            key={`c-${idx}`}
                            className="p-2.5 rounded-lg bg-[#0F141D] border border-[#1E2636] text-slate-400 whitespace-pre-wrap break-all leading-5"
                          >
                            {preview}
                          </pre>
                        );
                      }

                      const curChoice = choices[seg.id] ?? "raw";
                      return (
                        <div
                          key={`k-${seg.id}`}
                          className="rounded-xl border border-rose-500/40 bg-[#121721] overflow-hidden"
                        >
                          <div className="px-3 py-2 bg-[#161D2B] border-b border-[#1E2636] flex flex-wrap items-center justify-between gap-2 font-sans text-[11px]">
                            <span className="font-semibold text-rose-300">
                              冲突块 #{seg.id + 1}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setChoices((p) => ({ ...p, [seg.id]: "ours" }))
                                }
                                className={`px-2 py-0.5 rounded border cursor-pointer ${
                                  curChoice === "ours"
                                    ? "bg-emerald-500/25 border-emerald-400 text-emerald-200 font-semibold"
                                    : "bg-[#0B0E14] border-[#263147] text-emerald-300 hover:bg-[#1E2738]"
                                }`}
                              >
                                采用当前 ({seg.oursLabel || "Ours"})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setChoices((p) => ({ ...p, [seg.id]: "theirs" }))
                                }
                                className={`px-2 py-0.5 rounded border cursor-pointer ${
                                  curChoice === "theirs"
                                    ? "bg-cyan-500/25 border-cyan-400 text-cyan-200 font-semibold"
                                    : "bg-[#0B0E14] border-[#263147] text-cyan-300 hover:bg-[#1E2738]"
                                }`}
                              >
                                采用传入 ({seg.theirsLabel || "Theirs"})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setChoices((p) => ({ ...p, [seg.id]: "both" }))
                                }
                                className={`px-2 py-0.5 rounded border cursor-pointer ${
                                  curChoice === "both"
                                    ? "bg-violet-500/25 border-violet-400 text-violet-200 font-semibold"
                                    : "bg-[#0B0E14] border-[#263147] text-violet-300 hover:bg-[#1E2738]"
                                }`}
                              >
                                保留双方
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#1E2636]">
                            <div className="p-3 bg-emerald-500/12">
                              <div className="text-[10px] font-sans text-emerald-300 mb-1">
                                当前分支 ({seg.oursLabel || "HEAD"})
                              </div>
                              <pre className="text-slate-100 whitespace-pre-wrap break-all leading-5">
                                {seg.oursText || "(空)"}
                              </pre>
                            </div>
                            <div className="p-3 bg-cyan-500/10">
                              <div className="text-[10px] font-sans text-cyan-300 mb-1">
                                传入更改 ({seg.theirsLabel || "Incoming"})
                              </div>
                              <pre className="text-slate-100 whitespace-pre-wrap break-all leading-5">
                                {seg.theirsText || "(空)"}
                              </pre>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* 底部操作条 */}
        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="text-[11px] text-slate-400">
            {hasUnresolvedMarkers
              ? "当前文件仍有未处理的冲突标记，请先选择版本或手工清除标记后再保存。"
              : "所有冲突文件处理完毕后可点击右侧「继续完成操作」。"}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {state?.operation && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAbort()}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 cursor-pointer disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>中止 {state.operation}</span>
                </button>
                <button
                  type="button"
                  disabled={busy || (state.conflictFiles.length ?? 0) > 0}
                  onClick={() => void handleContinue()}
                  className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>继续完成 {state.operation}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
