import {
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitCommitHorizontal,
  Loader2,
  Send,
  ShieldAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";
import { formatRelativeTime, getRoleMeta } from "../utils/roles";

export function HotfixTrackerView() {
  const {
    snapshot,
    hotfixReports,
    loadingHotfix,
    syncingHotfix,
    lastBatchSyncResult,
    triggerMergePreview,
    runBatchHotfixSync,
  } = useRepoStore();

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [selectedTargetsByHotfix, setSelectedTargetsByHotfix] = useState<
    Record<string, string[]>
  >({});
  const [pushAfterSync, setPushAfterSync] = useState(false);

  // 默认自动勾选所有缺失补丁的本地目标分支
  useEffect(() => {
    const init: Record<string, string[]> = {};
    for (const report of hotfixReports) {
      init[report.hotfixBranch] = report.targets
        .filter((t) => t.missingCount > 0 && !t.targetBranch.startsWith("origin/"))
        .map((t) => t.targetBranch);
    }
    setSelectedTargetsByHotfix(init);
  }, [hotfixReports]);

  if (!snapshot) return null;

  const toggleTarget = (hotfixBranch: string, targetBranch: string) => {
    setSelectedTargetsByHotfix((prev) => {
      const current = prev[hotfixBranch] ?? [];
      const exists = current.includes(targetBranch);
      return {
        ...prev,
        [hotfixBranch]: exists
          ? current.filter((b) => b !== targetBranch)
          : [...current, targetBranch],
      };
    });
  };

  return (
    <div className="gbs-stage flex-1 overflow-auto p-6 bg-[#0B0E14]">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
              Hotfix 补丁漏合追踪与批量回流中心
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              基于 Git Patch-ID（<code className="font-mono-code text-slate-300">git log --cherry-pick</code>）精准比对，支持多选漏合目标分支在隔离 Worktree 中批量 Cherry-pick 回流。
            </p>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 bg-[#121721] border border-[#1E2636] px-3 py-1.5 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={pushAfterSync}
              onChange={(e) => setPushAfterSync(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>回流成功后自动推送至 origin</span>
          </label>
        </div>

        {/* 批量回流执行结果面板 */}
        {lastBatchSyncResult && (
          <div className="rounded-xl border border-[#263147] bg-[#121721] p-4 space-y-2.5 text-xs">
            <div className="font-semibold text-slate-200">
              最近一次批量回流结果（{lastBatchSyncResult.hotfixBranch}）
            </div>
            <div className="divide-y divide-[#1A2130] rounded-lg border border-[#1E2636] bg-[#0B0E14]">
              {lastBatchSyncResult.outcomes.map((o) => (
                <div
                  key={o.targetBranch}
                  className="px-3.5 py-2.5 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="font-mono-code font-medium text-slate-200">
                      {o.targetBranch}
                    </div>
                    <div className="text-[11px] text-slate-400">{o.message}</div>
                    {o.conflictFiles.length > 0 && (
                      <div className="text-[11px] font-mono-code text-rose-300">
                        冲突文件：{o.conflictFiles.join("、")}
                      </div>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] shrink-0 ${
                      o.status === "synced"
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        : o.status === "skipped"
                        ? "bg-slate-600/20 text-slate-400 border border-slate-600/30"
                        : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                    }`}
                  >
                    {o.status === "synced"
                      ? `已同步 ${o.appliedCount} 条`
                      : o.status === "skipped"
                      ? "无需同步"
                      : "冲突 / 失败"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {loadingHotfix ? (
          <div className="rounded-xl border border-[#1E2636] bg-[#121721] p-10 text-center text-sm text-slate-400">
            正在扫描所有 hotfix 分支的补丁同步情况...
          </div>
        ) : hotfixReports.length === 0 ? (
          <div className="rounded-xl border border-[#1E2636] bg-[#121721] p-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
            <div className="text-sm font-medium text-slate-200">
              当前仓库暂无活跃的 hotfix/* 分支
            </div>
            <p className="text-xs text-slate-400">
              当存在匹配 <code className="font-mono-code text-slate-300">hotfix/*</code> 的分支时，这里会自动扫描其向主干、发版、测试与客户分支的回流状态。
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {hotfixReports.map((report) => {
              const missingTargets = report.targets.filter(
                (t) => t.missingCount > 0
              );
              const selectedTargets =
                selectedTargetsByHotfix[report.hotfixBranch] ?? [];

              return (
                <div
                  key={report.hotfixBranch}
                  className="rounded-xl border border-[#1E2636] bg-[#121721] overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[#1E2636] bg-[#141A26] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[11px] font-medium">
                        HOTFIX
                      </span>
                      <span className="font-mono-code text-sm font-semibold text-slate-100">
                        {report.hotfixShortName}
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          missingTargets.length > 0
                            ? "text-rose-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {missingTargets.length > 0
                          ? `· ${missingTargets.length} 个目标分支待同步`
                          : "· 所有目标分支均已同步"}
                      </span>
                    </div>

                    {missingTargets.length > 0 && (
                      <button
                        type="button"
                        disabled={syncingHotfix || selectedTargets.length === 0}
                        onClick={() =>
                          void runBatchHotfixSync(
                            report.hotfixBranch,
                            selectedTargets,
                            pushAfterSync
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {syncingHotfix ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>
                          批量 Cherry-pick 回流 ({selectedTargets.length})
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-[#1A2130]">
                    {report.targets.map((target) => {
                      const rowKey = `${report.hotfixBranch}->${target.targetBranch}`;
                      const expanded = expandedKey === rowKey;
                      const roleMeta = getRoleMeta(target.targetRole);
                      const isChecked = selectedTargets.includes(
                        target.targetBranch
                      );

                      return (
                        <div key={rowKey} className="px-4 py-3">
                          <div className="flex items-center justify-between gap-4">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={target.missingCount === 0}
                                onChange={() =>
                                  toggleTarget(
                                    report.hotfixBranch,
                                    target.targetBranch
                                  )
                                }
                                className="accent-rose-500 disabled:opacity-25 cursor-pointer"
                              />

                              <button
                                onClick={() =>
                                  setExpandedKey(expanded ? null : rowKey)
                                }
                                disabled={target.missingCount === 0}
                                className="p-1 rounded hover:bg-[#1E2636] disabled:opacity-30 text-slate-400 cursor-pointer"
                              >
                                {expanded ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </button>

                              <span
                                className={`px-2 py-0.5 rounded border text-[11px] shrink-0 ${roleMeta.badgeClass}`}
                              >
                                {target.targetRole}
                              </span>

                              <span className="font-mono-code text-xs text-slate-200 truncate">
                                {target.targetBranch}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              {target.missingCount === 0 ? (
                                <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  已完整同步
                                </span>
                              ) : (
                                <>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35 text-xs font-medium">
                                    <AlertOctagon className="w-3 h-3" />
                                    缺失 {target.missingCount} 个提交
                                  </span>
                                  <button
                                    onClick={() =>
                                      void triggerMergePreview(
                                        report.hotfixBranch,
                                        target.targetBranch
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-xs transition-colors cursor-pointer"
                                  >
                                    预检 / 提 MR
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {expanded && target.missingCommits.length > 0 && (
                            <div className="mt-3 ml-12 rounded-lg border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#161C28]">
                              {target.missingCommits.map((c) => (
                                <div
                                  key={c.hash}
                                  className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <GitCommitHorizontal className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                    <span className="font-mono-code text-cyan-300 shrink-0">
                                      {c.shortHash}
                                    </span>
                                    <span className="text-slate-200 truncate">
                                      {c.subject}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 shrink-0">
                                    {c.author} · {formatRelativeTime(c.timestamp)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
