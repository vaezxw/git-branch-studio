import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileWarning,
  GitMerge,
  GitPullRequest,
  Loader2,
  Settings2,
  ShieldBan,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { openExternalUrl } from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { MergeRequestInfo } from "../types/git";
import { stripRemotePrefixClient } from "../utils/roles";

export function MergePreviewModal() {
  const {
    snapshot,
    mergeModalOpen,
    previewingMerge,
    mergePreview,
    executingMerge,
    mergeExecuteResult,
    matchedAccount,
    closeMergeModal,
    executeLocalMerge,
    submitCreateMr,
    openPlatformModal,
  } = useRepoStore();

  const [noFf, setNoFf] = useState(true);
  const [pushAfter, setPushAfter] = useState(false);
  const [mrMode, setMrMode] = useState(false);
  const [mrTitle, setMrTitle] = useState("");
  const [mrDesc, setMrDesc] = useState("");
  const [removeSource, setRemoveSource] = useState(false);
  const [createdMr, setCreatedMr] = useState<MergeRequestInfo | null>(null);

  useEffect(() => {
    if (mergePreview) {
      setMrTitle(`merge: ${mergePreview.sourceBranch} -> ${mergePreview.targetBranch}`);
      setMrDesc(
        `由 Git Branch Studio 发起合并预检通过（涉及 ${mergePreview.commitsToMerge} 个提交）。`
      );
      setCreatedMr(null);
      setMrMode(false);
      setPushAfter(false);
    }
  }, [mergePreview]);

  if (!mergeModalOpen) return null;

  const targetBranchObj = snapshot?.branches.find(
    (b) => b.name === mergePreview?.targetBranch
  );
  const canOperate =
    !!mergePreview &&
    mergePreview.ruleAllowed &&
    !mergePreview.hasConflicts &&
    mergePreview.commitsToMerge > 0;

  const handleCreateMr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergePreview || !mrTitle.trim()) return;
    const remoteNames = snapshot?.remotes?.map((r) => r.name) ?? [];
    const cleanSource = stripRemotePrefixClient(
      mergePreview.sourceBranch,
      remoteNames
    );
    const cleanTarget = stripRemotePrefixClient(
      mergePreview.targetBranch,
      remoteNames
    );
    const res = await submitCreateMr({
      sourceBranch: cleanSource,
      targetBranch: cleanTarget,
      title: mrTitle.trim(),
      description: mrDesc.trim(),
      removeSourceBranch: removeSource,
      pushSourceFirst: cleanSource === mergePreview.sourceBranch,
    });
    if (res) {
      setCreatedMr(res);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            合并流向校验 · 冲突预检与执行
          </h3>
          <button
            onClick={closeMergeModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-auto">
          {previewingMerge || !mergePreview ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 text-cyan-400 animate-spin" />
              <span>正在后台执行 git merge-tree --write-tree 预演...</span>
            </div>
          ) : (
            <>
              {/* 分支流向图 */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0B0E14] border border-[#1E2636]">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">
                    源分支 ({mergePreview.sourceRole})
                  </div>
                  <div className="font-mono-code text-xs font-semibold text-cyan-300 truncate mt-0.5">
                    {mergePreview.sourceBranch}
                  </div>
                </div>

                <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />

                <div className="min-w-0 text-right">
                  <div className="text-[11px] text-slate-500">
                    目标分支 ({mergePreview.targetRole})
                  </div>
                  <div className="font-mono-code text-xs font-semibold text-emerald-300 truncate mt-0.5">
                    {mergePreview.targetBranch}
                  </div>
                </div>
              </div>

              {/* 校验状态 */}
              {!mergePreview.ruleAllowed ? (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 flex items-start gap-3">
                  <ShieldBan className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-rose-200">
                      流向已被分支治理规则拦截
                    </div>
                    <p className="text-xs text-rose-300/90 leading-relaxed">
                      {mergePreview.ruleReason}
                    </p>
                  </div>
                </div>
              ) : mergePreview.hasConflicts ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
                    <AlertOctagon className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-amber-200">
                        预检发现合并冲突（{mergePreview.conflictFiles.length}{" "}
                        个文件）
                      </div>
                      <p className="text-xs text-amber-300/80">
                        流向符合规范，本次涉及 {mergePreview.commitsToMerge}{" "}
                        个待合入提交，已在不改动本地工作区的前提下测出冲突文件如下：
                      </p>
                    </div>
                  </div>

                  <div className="max-h-56 overflow-auto rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#161C28]">
                    {mergePreview.conflictFiles.length > 0 ? (
                      mergePreview.conflictFiles.map((file) => (
                        <div
                          key={file}
                          className="px-3.5 py-2 flex items-center gap-2 text-xs font-mono-code text-rose-300"
                        >
                          <FileWarning className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="truncate" title={file}>
                            {file}
                          </span>
                        </div>
                      ))
                    ) : (
                      <pre className="p-3 text-[11px] font-mono-code text-amber-200/90 whitespace-pre-wrap break-all">
                        {mergePreview.rawMessage || "检测到合并冲突，未能提取具体路径清单。"}
                      </pre>
                    )}
                  </div>

                  {mergePreview.rawMessage &&
                    mergePreview.conflictFiles.length > 0 && (
                      <details className="rounded-xl border border-[#1E2636] bg-[#0B0E14]/70 px-3 py-2 text-[11px] text-slate-400">
                        <summary className="cursor-pointer select-none hover:text-slate-200 font-medium">
                          查看 Git merge-tree 原始冲突详情
                        </summary>
                        <pre className="mt-2 pt-2 border-t border-[#1E2636] font-mono-code text-[10px] text-slate-300 whitespace-pre-wrap break-all max-h-36 overflow-auto">
                          {mergePreview.rawMessage}
                        </pre>
                      </details>
                    )}
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-emerald-200">
                      {mergePreview.commitsToMerge === 0
                        ? "目标分支已包含全部提交"
                        : "可无冲突干净合并"}
                    </div>
                    <p className="text-xs text-emerald-300/85">
                      {mergePreview.commitsToMerge === 0
                        ? "源分支相对目标分支没有新增未合入提交，无需重复合并。"
                        : `流向符合分支规范，共有 ${mergePreview.commitsToMerge} 个提交待合入目标分支，未检测到任何文件冲突。`}
                    </p>
                  </div>
                </div>
              )}

              {/* 已成功创建 MR/PR 反馈 */}
              {createdMr && (
                <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 p-4 flex items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-semibold text-violet-200">
                      已创建合并请求 #{createdMr.number}
                    </div>
                    <div className="text-violet-300/80 truncate">
                      {createdMr.title}
                    </div>
                  </div>
                  <button
                    onClick={() => void openExternalUrl(createdMr.webUrl)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-100 shrink-0 cursor-pointer"
                  >
                    <span>打开查看</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* 已完成本地合并结果反馈 */}
              {mergeExecuteResult && (
                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    mergeExecuteResult.success
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  <div className="font-semibold">{mergeExecuteResult.message}</div>
                  {mergeExecuteResult.backupRef && (
                    <div className="text-[11px] text-emerald-300/80 mt-1 font-mono-code">
                      已自动备份原分支指针: {mergeExecuteResult.backupRef}
                    </div>
                  )}
                </div>
              )}

              {/* Phase 2 执行面板 */}
              {canOperate && !mergeExecuteResult?.success && !createdMr && (
                <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3">
                  <div className="flex items-center gap-2 border-b border-[#1A2130] pb-2.5">
                    <button
                      type="button"
                      onClick={() => setMrMode(false)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        !mrMode
                          ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                      <span>隔离 Worktree 本地合并</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMrMode(true)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        mrMode
                          ? "bg-violet-500/20 text-violet-200 border border-violet-500/40"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <GitPullRequest className="w-3.5 h-3.5" />
                      <span>推送并提 MR / PR</span>
                    </button>
                  </div>

                  {!mrMode ? (
                    <div className="space-y-3 text-xs">
                      {targetBranchObj?.isProtected && (
                        <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px]">
                          提示：目标分支{" "}
                          <span className="font-mono-code font-semibold">
                            {mergePreview.targetBranch}
                          </span>{" "}
                          为受保护分支，若远端限制直推，建议切换到右侧「推送并提 MR / PR」。
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-4 text-slate-300">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={noFf}
                            onChange={(e) => setNoFf(e.target.checked)}
                            className="accent-cyan-500"
                          />
                          <span>保留合并节点（--no-ff）</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pushAfter}
                            onChange={(e) => setPushAfter(e.target.checked)}
                            className="accent-cyan-500"
                          />
                          <span>合并后自动推送到 origin</span>
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={executingMerge}
                        onClick={() => void executeLocalMerge(noFf, pushAfter)}
                        className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {executingMerge ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <GitMerge className="w-4 h-4" />
                        )}
                        <span>
                          {executingMerge
                            ? "正在隔离 Worktree 执行合并..."
                            : "立即执行安全合并（不打断当前工作区）"}
                        </span>
                      </button>
                    </div>
                  ) : !matchedAccount ? (
                    <div className="py-3 text-center space-y-2.5 text-xs">
                      <p className="text-slate-400">
                        {snapshot?.remoteUrl
                          ? "尚未配置与当前仓库远端域名匹配的 GitLab / GitHub 令牌。"
                          : "当前仓库未配置 origin 远端地址，无法创建远端 MR/PR。"}
                      </p>
                      {snapshot?.remoteUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            closeMergeModal();
                            void openPlatformModal();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#192233] hover:bg-[#232F46] border border-[#2B3750] text-cyan-300 cursor-pointer"
                        >
                          <Settings2 className="w-3.5 h-3.5" />
                          <span>立即配置平台账号 Token</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleCreateMr} className="space-y-3 text-xs">
                      <div className="space-y-1">
                        <label className="text-slate-400">MR / PR 标题</label>
                        <input
                          type="text"
                          value={mrTitle}
                          onChange={(e) => setMrTitle(e.target.value)}
                          className="w-full rounded-lg bg-[#121721] border border-[#243044] px-3 py-2 text-slate-100 focus:outline-none focus:border-violet-400"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-400">说明（可选）</label>
                        <textarea
                          rows={2}
                          value={mrDesc}
                          onChange={(e) => setMrDesc(e.target.value)}
                          className="w-full rounded-lg bg-[#121721] border border-[#243044] px-3 py-2 text-slate-100 focus:outline-none focus:border-violet-400"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={removeSource}
                          onChange={(e) => setRemoveSource(e.target.checked)}
                          className="accent-violet-500"
                        />
                        <span>合并完成后删除远端源分支（GitLab 支持）</span>
                      </label>
                      <button
                        type="submit"
                        disabled={executingMerge || !mrTitle.trim()}
                        className="w-full py-2.5 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {executingMerge ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <GitPullRequest className="w-4 h-4" />
                        )}
                        <span>
                          {executingMerge
                            ? "正在推送分支并创建请求..."
                            : `推送源分支并创建 ${matchedAccount.platformType.toUpperCase()} ${
                                matchedAccount.platformType === "gitlab" ? "MR" : "PR"
                              }`}
                        </span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end">
          <button
            onClick={closeMergeModal}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] border border-[#2B3750] text-xs font-medium text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
