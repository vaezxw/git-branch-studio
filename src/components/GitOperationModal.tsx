import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileWarning,
  Loader2,
  Terminal,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { useRepoStore } from "../stores/useRepoStore";
import type { GitProgressEvent } from "../types/git";

export type GitOpStatus = "running" | "success" | "conflict" | "error";

export interface GitOpSession {
  opId: string;
  title: string;
  subtitle: string;
  status: GitOpStatus;
  stage: string;
  percent: number | null;
  message: string;
  conflictFiles: string[];
  logs: string[];
  startedAt: number;
  durationMs: number | null;
}

interface GitOpModalState {
  open: boolean;
  logsExpanded: boolean;
  session: GitOpSession | null;

  startOp: (title: string, subtitle: string) => string;
  handleProgressEvent: (ev: GitProgressEvent) => void;
  finishOp: (
    opId: string,
    result: {
      status: Exclude<GitOpStatus, "running">;
      message: string;
      conflictFiles?: string[];
      logs?: string[];
    }
  ) => void;
  toggleLogs: () => void;
  closeModal: () => void;
}

const PROGRESS_TAGS = [
  "Enumerating objects:",
  "Counting objects:",
  "Compressing objects:",
  "Receiving objects:",
  "Writing objects:",
  "Resolving deltas:",
  "Updating files:",
];

export const useGitOpModalStore = create<GitOpModalState>((set, get) => ({
  open: false,
  logsExpanded: false,
  session: null,

  startOp: (title, subtitle) => {
    const opId = `gitop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set({
      open: true,
      logsExpanded: false,
      session: {
        opId,
        title,
        subtitle,
        status: "running",
        stage: "正在准备执行 Git 命令...",
        percent: 8,
        message: "",
        conflictFiles: [],
        logs: [],
        startedAt: Date.now(),
        durationMs: null,
      },
    });
    return opId;
  },

  handleProgressEvent: (ev) => {
    set((cur) => {
      if (!cur.session || cur.session.opId !== ev.opId) return cur;
      if (cur.session.status !== "running") return cur;

      const prevLogs = cur.session.logs;
      const matchedTag = PROGRESS_TAGS.find((tag) => ev.line.includes(tag));
      let nextLogs: string[];

      if (
        matchedTag &&
        prevLogs.length > 0 &&
        prevLogs[prevLogs.length - 1].includes(matchedTag)
      ) {
        nextLogs = [...prevLogs.slice(0, -1), ev.line];
      } else {
        nextLogs = [...prevLogs, ev.line];
      }

      const nextPercent =
        ev.percent !== null
          ? Math.max(cur.session.percent ?? 0, Math.min(99, ev.percent))
          : cur.session.percent;

      return {
        session: {
          ...cur.session,
          stage: ev.stage || cur.session.stage,
          percent: nextPercent,
          logs: nextLogs,
        },
      };
    });
  },

  finishOp: (opId, result) => {
    const cur = get().session;
    if (!cur || cur.opId !== opId) return;

    const mergedLogs =
      result.logs && result.logs.length > 0 ? result.logs : cur.logs;
    const finalStage =
      result.status === "success"
        ? "操作已完成"
        : result.status === "conflict"
        ? "检测到合并冲突，需手动处理"
        : "操作执行失败";

    set({
      open: true,
      session: {
        ...cur,
        status: result.status,
        stage: finalStage,
        percent: 100,
        message: result.message,
        conflictFiles: result.conflictFiles ?? [],
        logs: mergedLogs,
        durationMs: Date.now() - cur.startedAt,
      },
    });
  },

  toggleLogs: () => set((s) => ({ logsExpanded: !s.logsExpanded })),

  closeModal: () => set({ open: false }),
}));

export function GitOperationModal() {
  const { open, logsExpanded, session, toggleLogs, closeModal } =
    useGitOpModalStore();
  const [copied, setCopied] = useState(false);
  const [copiedAiCtx, setCopiedAiCtx] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !session || session.status !== "running") return;
    setElapsedMs(Date.now() - session.startedAt);
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - session.startedAt);
    }, 150);
    return () => window.clearInterval(timer);
  }, [open, session]);

  useEffect(() => {
    if (logsExpanded && logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logsExpanded, session?.logs.length]);

  useEffect(() => {
    if (!open || !session) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && session.status !== "running") {
        closeModal();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, session, closeModal]);

  if (!open || !session) return null;

  const isRunning = session.status === "running";
  const isSuccess = session.status === "success";
  const isConflict = session.status === "conflict";
  const isError = session.status === "error";

  const displaySec = (
    (session.durationMs ?? elapsedMs) / 1000
  ).toFixed(1);

  const handleCopyLogs = async () => {
    if (session.logs.length === 0) return;
    try {
      await navigator.clipboard.writeText(session.logs.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 忽略剪贴板权限受限
    }
  };

  const progressBarColor = isSuccess
    ? "bg-emerald-500"
    : isConflict
    ? "bg-amber-500"
    : isError
    ? "bg-rose-500"
    : "bg-cyan-500";

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="gbs-popover w-full max-w-xl rounded-2xl border border-[#263147] bg-[#111622] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* 顶栏 */}
        <div className="px-5 py-3.5 border-b border-[#1E2636] bg-[#141B29] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {isRunning ? (
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
            ) : isSuccess ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : isConflict ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-100 truncate">
                {session.title}
              </h3>
              {session.subtitle && (
                <div className="font-mono-code text-[11px] text-slate-400 truncate mt-0.5">
                  {session.subtitle}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={closeModal}
            className="p-1 rounded-lg hover:bg-[#1E2738] text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
            title={isRunning ? "隐藏窗口（后台继续执行）" : "关闭提示框"}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体内容 */}
        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
          {/* 进度条区域 */}
          <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-200 truncate">
                {session.stage}
              </span>
              <span className="font-mono-code text-[11px] text-slate-400 shrink-0">
                {isRunning
                  ? `${session.percent ?? 0}% · ${displaySec}s`
                  : `耗时 ${displaySec}s`}
              </span>
            </div>

            <div className="h-2 rounded-full bg-[#161D2B] overflow-hidden border border-[#232D42] relative">
              <div
                className={`h-full rounded-full transition-all duration-200 ease-out ${progressBarColor} ${
                  isRunning ? "animate-pulse" : ""
                }`}
                style={{
                  width: `${
                    isRunning ? Math.max(8, session.percent ?? 18) : 100
                  }%`,
                }}
              />
            </div>

            {isRunning && session.logs.length > 0 && (
              <div className="font-mono-code text-[11px] text-slate-500 truncate">
                {session.logs[session.logs.length - 1]}
              </div>
            )}
          </div>

          {/* 操作结果提示语弹框正文 */}
          {!isRunning && (
            <div
              className={`rounded-xl border p-3.5 space-y-2 ${
                isSuccess
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                  : isConflict
                  ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-200"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {isSuccess ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : isConflict ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-semibold">
                    {isSuccess
                      ? "操作执行成功"
                      : isConflict
                      ? "拉取同步存在冲突"
                      : "操作执行失败"}
                  </div>
                  <p className="text-[11.5px] leading-relaxed break-words opacity-95">
                    {session.message}
                  </p>
                </div>
              </div>

              {isConflict && session.conflictFiles.length > 0 && (
                <div className="pl-6 pt-1 space-y-1">
                  <div className="text-[11px] font-medium flex items-center gap-1">
                    <FileWarning className="w-3.5 h-3.5 text-amber-400" />
                    <span>冲突文件 ({session.conflictFiles.length})：</span>
                  </div>
                  <div className="gbs-glass-inset rounded-lg border border-amber-500/25 bg-[#0B0E14] p-2 max-h-28 overflow-auto font-mono-code text-[11px] text-amber-300 space-y-0.5">
                    {session.conflictFiles.map((f) => (
                      <div key={f} className="truncate">
                        {f}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 可折叠详细日志展示区 */}
          <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#0B0E14] overflow-hidden">
            <div className="px-3.5 py-2 flex items-center justify-between gap-2 bg-[#141A26]/60">
              <button
                type="button"
                onClick={toggleLogs}
                className="flex items-center gap-2 text-[11.5px] font-medium text-slate-200 hover:text-cyan-300 cursor-pointer flex-1 text-left"
              >
                <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{logsExpanded ? "收起操作日志" : "展示日志"}</span>
                <span className="px-1.5 py-0.2 rounded-full bg-[#161D2B] border border-[#232D42] font-mono-code text-[10px] text-slate-400">
                  {session.logs.length}
                </span>
                <ChevronDown
                  data-open={logsExpanded ? "true" : "false"}
                  className="gbs-chevron w-3.5 h-3.5 text-slate-400 ml-1"
                />
              </button>

              {session.logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleCopyLogs()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[10.5px] text-slate-300 cursor-pointer shrink-0"
                  title="复制完整 Git 执行日志"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>复制日志</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {logsExpanded && (
              <div className="border-t border-[#1E2636] p-3 max-h-56 overflow-y-auto font-mono-code text-[11px] leading-relaxed space-y-1 text-slate-300">
                {session.logs.length === 0 ? (
                  <div className="text-slate-500">等待 Git 输出日志...</div>
                ) : (
                  session.logs.map((line, idx) => (
                    <div
                      key={idx}
                      className={`break-all whitespace-pre-wrap ${
                        line.startsWith("$ ")
                          ? "text-cyan-400 font-semibold"
                          : line.toLowerCase().includes("error") ||
                            line.toLowerCase().includes("fatal") ||
                            line.includes("CONFLICT")
                          ? "text-rose-400"
                          : "text-slate-300"
                      }`}
                    >
                      {line}
                    </div>
                  ))
                )}
                <div ref={logEndRef} />
              </div>
            )}
          </div>
        </div>

        {/* 底部操作按钮 */}
        <div className="px-5 py-3.5 border-t border-[#1E2636] bg-[#141B29] flex items-center justify-end gap-2 text-xs">
          {isRunning ? (
            <button
              type="button"
              onClick={closeModal}
              className="px-3.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 cursor-pointer"
            >
              后台运行
            </button>
          ) : (
            <>
              {!logsExpanded && session.logs.length > 0 && (
                <button
                  type="button"
                  onClick={toggleLogs}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 cursor-pointer"
                >
                  <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                  <span>展示日志 ({session.logs.length})</span>
                </button>
              )}
              {(isConflict || isError) && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const ctx = [
                        `### Git Branch Studio 操作异常上下文`,
                        `- **操作**: ${session.title}`,
                        `- **上下文**: ${session.subtitle ?? ""}`,
                        `- **状态**: ${session.status}`,
                        `- **信息**: ${session.message ?? session.stage}`,
                        session.logs.length > 0
                          ? `\n\`\`\`\n${session.logs.slice(-40).join("\n")}\n\`\`\``
                          : "",
                      ]
                        .filter(Boolean)
                        .join("\n");
                      void navigator.clipboard?.writeText(ctx);
                      setCopiedAiCtx(true);
                      setTimeout(() => setCopiedAiCtx(false), 1800);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-violet-300 cursor-pointer"
                    title="复制结构化报错与日志给 AI 辅助排查"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedAiCtx ? "已复制上下文" : "复制 AI 排错"}</span>
                  </button>
                  {isConflict && (
                    <button
                      type="button"
                      onClick={() => {
                        closeModal();
                        useRepoStore.getState().openConflictResolver();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-medium cursor-pointer"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>打开冲突解决器</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold cursor-pointer shadow-sm"
              >
                完成
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
