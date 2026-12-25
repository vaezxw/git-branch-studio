import {
  Check,
  Copy,
  Globe,
  Loader2,
  Rocket,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { ReleaseNotesReport } from "../types/git";

interface ReleaseAssistantModalProps {
  open: boolean;
  onClose: () => void;
}

export function ReleaseAssistantModal({
  open,
  onClose,
}: ReleaseAssistantModalProps) {
  const { snapshot, isDemoMode, pushToast, createTagAction, openRepo } =
    useRepoStore();

  const [fromRef, setFromRef] = useState("");
  const [toRef, setToRef] = useState("HEAD");
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [report, setReport] = useState<ReleaseNotesReport | null>(null);
  const [tagName, setTagName] = useState("v0.1.0");
  const [releaseTitle, setReleaseTitle] = useState("");
  const [notesMarkdown, setNotesMarkdown] = useState("");
  const [prerelease, setPrerelease] = useState(false);
  const [publishRemote, setPublishRemote] = useState(true);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadNotes = useCallback(
    async (from?: string, to?: string) => {
      if (!snapshot || isDemoMode) return;
      setLoadingNotes(true);
      try {
        const res = await api.generateReleaseNotes(
          snapshot.repoPath,
          from ?? null,
          to ?? "HEAD"
        );
        setReport(res);
        setFromRef(res.fromRef === "初始提交" ? "" : res.fromRef);
        setTagName(res.suggestedVersion);
        setReleaseTitle(`${snapshot.repoName} ${res.suggestedVersion}`);
        setNotesMarkdown(res.markdown);
      } catch (err) {
        pushToast("error", String(err));
      } finally {
        setLoadingNotes(false);
      }
    },
    [snapshot, isDemoMode, pushToast]
  );

  useEffect(() => {
    if (open && snapshot) {
      setToRef(snapshot.baseBranch || "HEAD");
      setCopied(false);
      if (!isDemoMode) {
        void loadNotes(undefined, snapshot.baseBranch || "HEAD");
      }
    }
  }, [open, snapshot, isDemoMode, loadNotes]);

  if (!open || !snapshot) return null;

  const handlePublish = async () => {
    if (isDemoMode) {
      pushToast("info", "演示模式下不支持发布真实 Tag 与 Release");
      return;
    }
    if (!tagName.trim() || submitting) return;
    setSubmitting(true);
    try {
      const ok = await createTagAction(
        tagName.trim(),
        toRef.trim() || "HEAD",
        true,
        notesMarkdown.trim() || tagName.trim(),
        true
      );
      if (!ok) {
        setSubmitting(false);
        return;
      }

      if (publishRemote && snapshot.remoteUrl) {
        try {
          const url = await api.publishRemoteRelease(
            snapshot.repoPath,
            tagName.trim(),
            releaseTitle.trim() || tagName.trim(),
            notesMarkdown.trim(),
            prerelease
          );
          pushToast("success", `已发布远端 Release: ${url}`);
        } catch (err) {
          pushToast(
            "info",
            `本地 Tag 已创建并推送；远端 Release 发布未完成（${String(err)}）`
          );
        }
      }
      await openRepo(snapshot.repoPath, true, true);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Rocket className="w-4 h-4 text-cyan-400" />
              <span>语义化发版助手 (Tag & Release Notes)</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              自动提取上一个 Tag 到目标分支之间的提交按 feat / fix / refactor 归类生成发版说明，并支持一键推送 Tag 与远端 Release。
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
          {/* 区间生成栏 */}
          <div className="rounded-xl border border-[#1E2636] bg-[#0F141D] p-3.5 flex flex-wrap items-end gap-2.5">
            <div className="flex-1 min-w-[140px] space-y-1">
              <label className="text-[11px] text-slate-400">起始 Tag / Ref</label>
              <input
                type="text"
                value={fromRef}
                onChange={(e) => setFromRef(e.target.value)}
                placeholder="留空则从初始提交"
                className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="flex-1 min-w-[140px] space-y-1">
              <label className="text-[11px] text-slate-400">目标分支 / Ref</label>
              <input
                type="text"
                value={toRef}
                onChange={(e) => setToRef(e.target.value)}
                placeholder="如 main 或 HEAD"
                className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <button
              type="button"
              disabled={loadingNotes || isDemoMode}
              onClick={() => void loadNotes(fromRef || undefined, toRef)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-300 cursor-pointer disabled:opacity-40"
            >
              {loadingNotes ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>重新汇总日志</span>
            </button>
          </div>

          {/* 版本与标题 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-300 font-medium flex items-center gap-1">
                <Tag className="w-3 h-3 text-amber-400" />
                <span>新版本 Tag 名</span>
              </label>
              <input
                type="text"
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 font-mono-code text-cyan-300 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-slate-300 font-medium">
                Release 标题
              </label>
              <input
                type="text"
                value={releaseTitle}
                onChange={(e) => setReleaseTitle(e.target.value)}
                className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Markdown 编辑区 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-300 font-medium">
                Release Notes（Markdown，已收录 {report?.commitCount ?? 0} 条提交）
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(notesMarkdown);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[11px] text-slate-300 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>复制 Markdown</span>
                  </>
                )}
              </button>
            </div>
            <textarea
              rows={11}
              value={notesMarkdown}
              onChange={(e) => setNotesMarkdown(e.target.value)}
              className="w-full rounded-xl bg-[#0B0E14] border border-[#243044] p-3 font-mono-code text-[11px] leading-relaxed text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {snapshot.remoteUrl && (
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishRemote}
                  onChange={(e) => setPublishRemote(e.target.checked)}
                  className="accent-cyan-500"
                />
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                <span>推送 Tag 后同步创建 GitHub / GitLab Release</span>
              </label>
              {publishRemote && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prerelease}
                    onChange={(e) => setPrerelease(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>标记为预发布版 (Pre-release)</span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={submitting || !tagName.trim() || isDemoMode}
            onClick={() => void handlePublish()}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Rocket className="w-3.5 h-3.5" />
            )}
            <span>{submitting ? "发版执行中..." : "创建 Tag 并发布"}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
