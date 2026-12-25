import {
  Clock,
  Code2,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { WorktreeItem } from "../types/git";

interface WorktreeModalProps {
  open: boolean;
  onClose: () => void;
}

export function WorktreeModal({ open, onClose }: WorktreeModalProps) {
  const { snapshot, isDemoMode, pushToast, openInFileManagerAction, openInEditorAction, openRepo } =
    useRepoStore();

  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<WorktreeItem[]>([]);
  const [branchName, setBranchName] = useState("hotfix/quick-fix");
  const [createNewBranch, setCreateNewBranch] = useState(true);
  const [baseRef, setBaseRef] = useState("main");
  const [dirPath, setDirPath] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadList = useCallback(async () => {
    if (!snapshot || isDemoMode) return;
    setLoading(true);
    try {
      const list = await api.listWorktrees(snapshot.repoPath);
      setItems(list);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setLoading(false);
    }
  }, [snapshot, isDemoMode, pushToast]);

  useEffect(() => {
    if (open && snapshot) {
      setBaseRef(snapshot.baseBranch || "main");
      const safeSlug = "quick-fix";
      const cleanRoot = snapshot.repoPath.replace(/[\\/]+$/, "");
      setDirPath(`${cleanRoot}-wt-${safeSlug}`);
      void loadList();
    }
  }, [open, snapshot, loadList]);

  if (!open || !snapshot) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemoMode) {
      pushToast("info", "演示模式下不支持创建真实 Worktree");
      return;
    }
    if (!dirPath.trim() || !branchName.trim() || submitting) return;
    setSubmitting(true);
    try {
      const msg = await api.createParallelWorktree(
        snapshot.repoPath,
        dirPath.trim(),
        branchName.trim(),
        createNewBranch,
        createNewBranch ? baseRef.trim() : null
      );
      pushToast("success", msg);
      await loadList();
      await openRepo(snapshot.repoPath, true, true);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (wtPath: string, force: boolean) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const msg = await api.removeParallelWorktree(snapshot.repoPath, wtPath, force);
      pushToast("success", msg);
      await loadList();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[85vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-cyan-400" />
              <span>并行开发 Worktree 工作区管理</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              无需 Stash 当前半成品改动，直接在旁路目录拉出另一个分支并行修改与调试，共享同一份 Git 仓库对象。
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
          {/* 创建表单 */}
          <form
            onSubmit={handleCreate}
            className="rounded-xl border border-[#1E2636] bg-[#0F141D] p-4 space-y-3"
          >
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-cyan-400" />
              <span>新增并行 Worktree 目录</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">目标目录路径</label>
                <input
                  type="text"
                  value={dirPath}
                  onChange={(e) => setDirPath(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">分支名称</label>
                <input
                  type="text"
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                  <input
                    type="checkbox"
                    checked={createNewBranch}
                    onChange={(e) => setCreateNewBranch(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>同时创建新分支</span>
                </label>
                {createNewBranch && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400">基于:</span>
                    <input
                      type="text"
                      value={baseRef}
                      onChange={(e) => setBaseRef(e.target.value)}
                      className="w-32 rounded bg-[#0B0E14] border border-[#243044] px-2 py-1 font-mono-code text-[11px] text-cyan-300 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || isDemoMode}
                className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
              >
                {submitting ? "创建中..." : "创建并检出"}
              </button>
            </div>
          </form>

          {/* 已挂载列表 */}
          <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#151B26]">
            {loading ? (
              <div className="p-6 flex items-center justify-center gap-2 text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                <span>正在扫描 Worktree...</span>
              </div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-slate-500">暂无 Worktree 信息</div>
            ) : (
              items.map((wt) => (
                <div
                  key={wt.path}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <GitBranch className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="font-mono-code font-semibold text-slate-100">
                        {wt.branch || (wt.isDetached ? "DETACHED HEAD" : "HEAD")}
                      </span>
                      {wt.isMain && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] text-emerald-300">
                          主工作区
                        </span>
                      )}
                      {wt.isGbsTemp && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] text-amber-300 inline-flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" />
                          GBS 隔离缓存
                        </span>
                      )}
                      <span className="font-mono-code text-[10px] text-slate-500">
                        {wt.head}
                      </span>
                    </div>
                    <div
                      className="font-mono-code text-[11px] text-slate-400 truncate"
                      title={wt.path}
                    >
                      {wt.path}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isDemoMode && wt.isMain && (
                      <>
                        <button
                          type="button"
                          onClick={() => void openInFileManagerAction()}
                          className="p-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-amber-300 cursor-pointer"
                          title="打开目录"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void openInEditorAction("cursor")}
                          className="p-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-sky-300 cursor-pointer"
                          title="用 Cursor 打开"
                        >
                          <Code2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    {!wt.isMain && (
                      <>
                        <button
                          type="button"
                          onClick={() => void openRepo(wt.path, false, true)}
                          className="px-2.5 py-1 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-300 text-[11px] cursor-pointer"
                        >
                          作为仓库打开
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleRemove(wt.path, true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-[11px] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>移除</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-xs text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
