import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Cloud,
  Copy,
  Eye,
  ExternalLink,
  GitBranch,
  GitBranchPlus,
  GitMerge,
  GitPullRequest,
  Lock,
} from "lucide-react";
import { openExternalUrl } from "../../api/tauri";
import {
  copyTextToClipboard,
  useContextMenuStore,
} from "../../components/ContextMenu";
import { useRepoStore } from "../../stores/useRepoStore";
import type { BranchInfo, MergeRequestInfo } from "../../types/git";
import { formatRelativeTime, getRoleMeta } from "../../utils/roles";

export interface BranchNodeData extends Record<string, unknown> {
  branch: BranchInfo;
  hasRemoteRepo: boolean;
  missingHotfixCount: number;
  openMrs: MergeRequestInfo[];
  isSelected: boolean;
  onSelect: (branch: BranchInfo) => void;
}

export function BranchNode({ data }: NodeProps) {
  const {
    branch,
    hasRemoteRepo,
    missingHotfixCount,
    openMrs,
    isSelected,
    onSelect,
  } = data as BranchNodeData;
  const meta = getRoleMeta(branch.role);
  const primaryMr = openMrs[0];
  const openMenu = useContextMenuStore((s) => s.openMenu);

  return (
    <div
      onClick={() => onSelect(branch)}
      onContextMenu={(e) => {
        const {
          snapshot,
          checkoutBranchAction,
          triggerMergePreview,
          pushBranch,
          openPullModal,
          openCreateBranchModal,
          mergeRemoteMrAction,
        } = useRepoStore.getState();

        openMenu(e, [
          { type: "header", id: "bn-hdr", label: branch.name },
          {
            id: "bn-select",
            label: "查看分支提交记录",
            icon: <Eye className="w-3.5 h-3.5 text-cyan-400" />,
            onSelect: () => onSelect(branch),
          },
          ...(!branch.isCurrent
            ? [
                {
                  id: "bn-checkout",
                  label: "切换到此分支 (Checkout)",
                  icon: <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />,
                  onSelect: () => checkoutBranchAction(branch.name),
                },
              ]
            : []),
          ...(!branch.isCurrent && branch.role !== "integration" && snapshot
            ? [
                {
                  id: "bn-merge",
                  label: `合入到当前分支 (${snapshot.currentBranch})`,
                  icon: <GitMerge className="w-3.5 h-3.5 text-cyan-400" />,
                  onSelect: () =>
                    triggerMergePreview(branch.name, snapshot.currentBranch),
                },
              ]
            : []),
          ...(branch.isCurrent && hasRemoteRepo
            ? [
                {
                  id: "bn-pull",
                  label: "拉取更新 (Pull)...",
                  icon: <ArrowDownToLine className="w-3.5 h-3.5 text-cyan-400" />,
                  onSelect: () => openPullModal(),
                },
                {
                  id: "bn-push",
                  label: "推送到远端 (Push)",
                  icon: <ArrowUpFromLine className="w-3.5 h-3.5 text-emerald-400" />,
                  onSelect: () => pushBranch(branch.name),
                },
              ]
            : []),
          ...(!branch.isCurrent && !branch.isRemoteOnly && hasRemoteRepo
            ? [
                {
                  id: "bn-push-other",
                  label: "推送到远端 (Push)",
                  icon: <ArrowUpFromLine className="w-3.5 h-3.5 text-emerald-400" />,
                  onSelect: () => pushBranch(branch.name),
                },
              ]
            : []),
          ...(branch.role !== "integration" && !branch.isRemoteOnly
            ? [
                {
                  id: "bn-new-from",
                  label: "基于此分支新建分支...",
                  icon: <GitBranchPlus className="w-3.5 h-3.5 text-sky-400" />,
                  onSelect: () => openCreateBranchModal(branch.name),
                },
              ]
            : []),
          ...(primaryMr
            ? [
                {
                  id: "bn-open-mr",
                  label: `在浏览器打开 MR #${primaryMr.number}`,
                  icon: <ExternalLink className="w-3.5 h-3.5 text-violet-400" />,
                  onSelect: () => openExternalUrl(primaryMr.webUrl),
                },
                {
                  id: "bn-merge-mr",
                  label: `平台直接合并 MR #${primaryMr.number} (Merge)`,
                  icon: <GitMerge className="w-3.5 h-3.5 text-emerald-400" />,
                  onSelect: () =>
                    void mergeRemoteMrAction(primaryMr.number, "merge", false),
                },
                {
                  id: "bn-squash-mr",
                  label: `平台 Squash 合并 MR #${primaryMr.number}`,
                  icon: <GitMerge className="w-3.5 h-3.5 text-cyan-400" />,
                  onSelect: () =>
                    void mergeRemoteMrAction(primaryMr.number, "squash", false),
                },
              ]
            : []),
          { type: "divider", id: "bn-div" },
          {
            id: "bn-copy-name",
            label: "复制分支名称",
            icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
            onSelect: () =>
              copyTextToClipboard(branch.name, `已复制分支名: ${branch.name}`),
          },
        ]);
      }}
      className={`gbs-branch-card group relative w-[262px] rounded-xl bg-[#121721] border transition-all cursor-pointer shadow-lg ${
        isSelected
          ? "border-cyan-400 ring-2 ring-cyan-500/25"
          : branch.isCurrent
          ? "border-emerald-400/70"
          : "border-[#1E2636] hover:border-[#33415C]"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2.5 !h-2.5 !bg-[#1E2636] !border-2 !border-cyan-400/80 hover:!scale-125 transition-transform"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!w-2.5 !h-2.5 !bg-cyan-500 !border-2 !border-[#0B0E14] hover:!scale-125 transition-transform"
      />

      {/* 顶部角色色条 */}
      <div className={`h-1 w-full rounded-t-xl ${meta.stripClass}`} />

      <div className="p-3 space-y-2">
        {/* 第一行：分支名 + 状态图标 */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <GitBranch
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: meta.accentColor }}
            />
            <span
              className="font-mono-code text-xs font-semibold text-slate-100 truncate"
              title={branch.name}
            >
              {branch.shortName}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {branch.isCurrent && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                HEAD
              </span>
            )}
            {hasRemoteRepo && !branch.hasRemote && !branch.isRemoteOnly && (
              <span
                className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]"
                title="此分支目前仅存在本地，点击卡片可在右侧一键推送至 origin"
              >
                未推远端
              </span>
            )}
            {branch.isProtected && (
              <span title="受保护分支">
                <Lock className="w-3 h-3 text-amber-400" />
              </span>
            )}
            {branch.isRemoteOnly && (
              <span title="仅存在于远端 origin">
                <Cloud className="w-3 h-3 text-slate-400" />
              </span>
            )}
          </div>
        </div>

        {/* 第二行：Ahead / Behind 与 漏合 Hotfix 提示 */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 font-mono-code">
            <span
              className={`px-1.5 py-0.5 rounded border ${
                branch.ahead > 0
                  ? "bg-cyan-500/10 text-cyan-300 border-cyan-500/30"
                  : "bg-[#0B0E14] text-slate-500 border-[#1E2636]"
              }`}
              title="领先基线提交数"
            >
              +{branch.ahead}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded border ${
                branch.behind > 0
                  ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                  : "bg-[#0B0E14] text-slate-500 border-[#1E2636]"
              }`}
              title="落后基线提交数"
            >
              -{branch.behind}
            </span>
          </div>

          {missingHotfixCount > 0 ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35 font-medium">
              <AlertCircle className="w-3 h-3" />
              缺 {missingHotfixCount} 补丁
            </span>
          ) : (
            <span className="text-slate-500 truncate">
              {formatRelativeTime(branch.commitTime)}
            </span>
          )}
        </div>

        {/* MR/PR 联动徽章（如该分支存在开放中的合并请求） */}
        {primaryMr && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void openExternalUrl(primaryMr.webUrl);
            }}
            className="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-md bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/30 text-[10px] text-violet-200 transition-colors cursor-pointer"
            title={`${primaryMr.title} -> ${primaryMr.targetBranch}`}
          >
            <span className="inline-flex items-center gap-1 truncate">
              <GitPullRequest className="w-3 h-3 text-violet-400 shrink-0" />
              <span className="font-mono-code font-semibold">
                #{primaryMr.number}
              </span>
              <span className="truncate">→ {primaryMr.targetBranch}</span>
            </span>

            <span className="inline-flex items-center gap-1 shrink-0">
              {primaryMr.pipelineStatus && (
                <span
                  className={`px-1 rounded text-[9px] ${
                    primaryMr.pipelineStatus === "success"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : primaryMr.pipelineStatus === "failed"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {primaryMr.pipelineStatus}
                </span>
              )}
              <ExternalLink className="w-2.5 h-2.5 text-violet-300" />
            </span>
          </button>
        )}

        {/* 第三行：最新提交摘要 */}
        <div className="pt-1 border-t border-[#1A2130] flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-400 truncate" title={branch.subject}>
            {branch.subject || "(无提交信息)"}
          </span>
          <span className="font-mono-code text-[10px] text-slate-500 shrink-0">
            {branch.commitHash}
          </span>
        </div>
      </div>
    </div>
  );
}
