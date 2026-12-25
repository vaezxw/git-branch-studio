import {
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Cloud,
  Copy,
  Eye,
  GitBranch,
  GitCommitHorizontal,
  GitCompare,
  GitMerge,
  Loader2,
  RotateCcw,
  Search,
  Tag,
  Undo2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";
import type { GraphCommitItem, RefBadge } from "../types/git";
import {
  computeCommitGraphLayout,
  type GraphRowLayout,
} from "../utils/commitGraphLayout";
import { formatDateTime } from "../utils/roles";
import { CompareCommitsModal } from "./CompareCommitsModal";
import { copyTextToClipboard, useContextMenuStore } from "./ContextMenu";
import { InteractiveRebaseModal } from "./InteractiveRebaseModal";
import { ThemedSelect } from "./ThemedSelect";

const ROW_HEIGHT = 30;
const COL_STEP = 14;
const OFFSET_X = 12;

function colX(col: number): number {
  return OFFSET_X + col * COL_STEP;
}

function GraphCellSvg({
  layout,
  svgWidth,
  isSelected,
  isHeadCommit,
  isMerge,
  simpleMode,
}: {
  layout?: GraphRowLayout;
  svgWidth: number;
  isSelected: boolean;
  isHeadCommit: boolean;
  isMerge: boolean;
  simpleMode: boolean;
}) {
  if (simpleMode || !layout) {
    return (
      <svg width={32} height={ROW_HEIGHT} className="shrink-0">
        <circle
          cx={16}
          cy={ROW_HEIGHT / 2}
          r={4}
          fill={isSelected ? "var(--accent-hex)" : "#64748b"}
          stroke="var(--bg-canvas)"
          strokeWidth={1.5}
        />
      </svg>
    );
  }

  const cx = colX(layout.col);
  const cy = ROW_HEIGHT / 2;

  return (
    <svg width={svgWidth} height={ROW_HEIGHT} className="shrink-0 block">
      {layout.segments.map((seg, i) => {
        const x1 = colX(seg.fromCol);
        const x2 = colX(seg.toCol);

        if (seg.kind === "pass") {
          return (
            <line
              key={i}
              x1={x1}
              y1={0}
              x2={x1}
              y2={ROW_HEIGHT}
              stroke={seg.color}
              strokeWidth={1.75}
              strokeOpacity={0.85}
            />
          );
        }
        if (seg.kind === "in") {
          return (
            <line
              key={i}
              x1={x1}
              y1={0}
              x2={x1}
              y2={cy}
              stroke={seg.color}
              strokeWidth={1.75}
              strokeOpacity={0.9}
            />
          );
        }
        if (seg.kind === "out") {
          return (
            <line
              key={i}
              x1={x1}
              y1={cy}
              x2={x1}
              y2={ROW_HEIGHT}
              stroke={seg.color}
              strokeWidth={1.75}
              strokeOpacity={0.9}
            />
          );
        }
        if (seg.kind === "mergeIn") {
          const d = `M ${x1} 0 C ${x1} 10, ${x2} 5, ${x2} ${cy}`;
          return (
            <path
              key={i}
              d={d}
              fill="none"
              stroke={seg.color}
              strokeWidth={1.75}
              strokeOpacity={0.85}
            />
          );
        }
        // forkOut
        const d = `M ${x1} ${cy} C ${x1} ${cy + 10}, ${x2} ${cy + 5}, ${x2} ${ROW_HEIGHT}`;
        return (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={seg.color}
            strokeWidth={1.75}
            strokeOpacity={0.85}
          />
        );
      })}

      {/* 节点圆点 */}
      {isHeadCommit ? (
        <>
          <circle
            cx={cx}
            cy={cy}
            r={5.5}
            fill="var(--bg-canvas)"
            stroke={layout.nodeColor}
            strokeWidth={2.2}
          />
          <circle cx={cx} cy={cy} r={2.2} fill={layout.nodeColor} />
        </>
      ) : isMerge ? (
        <circle
          cx={cx}
          cy={cy}
          r={4.2}
          fill="var(--bg-canvas)"
          stroke={layout.nodeColor}
          strokeWidth={2}
        />
      ) : (
        <circle
          cx={cx}
          cy={cy}
          r={3.8}
          fill={layout.nodeColor}
          stroke={isSelected ? "var(--accent-hex)" : "var(--bg-canvas)"}
          strokeWidth={1.4}
        />
      )}
    </svg>
  );
}

function RefPill({ badge }: { badge: RefBadge }) {
  if (badge.kind === "tag") {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-mono-code bg-amber-500/18 text-amber-200 border border-amber-500/40 shrink-0 max-w-[140px]">
        <Tag className="w-2.5 h-2.5 shrink-0 text-amber-400" />
        <span className="truncate">{badge.name}</span>
      </span>
    );
  }

  if (badge.kind === "remote") {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-mono-code bg-indigo-500/18 text-indigo-200 border border-indigo-400/35 shrink-0 max-w-[170px]">
        <Cloud className="w-2.5 h-2.5 shrink-0 text-indigo-300" />
        <span className="truncate">{badge.name}</span>
      </span>
    );
  }

  if (badge.isCurrent || badge.kind === "head") {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-mono-code font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/50 shrink-0 max-w-[170px]">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
        <span className="truncate">{badge.name}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-mono-code bg-cyan-500/15 text-cyan-200 border border-cyan-500/35 shrink-0 max-w-[160px]">
      <GitBranch className="w-2.5 h-2.5 shrink-0 text-cyan-400" />
      <span className="truncate">{badge.name}</span>
    </span>
  );
}

export function CommitGraphPanel({
  onRequestHardReset,
}: {
  onRequestHardReset?: (commit: GraphCommitItem) => void;
} = {}) {
  const {
    snapshot,
    isDemoMode,
    selectedBranch,
    selectedCommitDetail,
    graphScope,
    graphIncludeRemotes,
    graphSortMode,
    graphLimit,
    graphCommits,
    graphHasMore,
    loadingGraph,
    pullingBranch,
    pushingBranch,
    loadCommitGraph,
    loadCommitDetail,
    checkoutBranchAction,
    openPullModal,
    pushBranch,
    triggerMergePreview,
    revertCommitAction,
    resetBranchAction,
    openCreateTagModal,
    openConflictResolver,
  } = useRepoStore();
  const openMenu = useContextMenuStore((s) => s.openMenu);

  const [searchQuery, setSearchQuery] = useState("");
  const [compareBase, setCompareBase] = useState<{
    hash: string;
    shortHash: string;
    subject: string;
  } | null>(null);
  const [compareModal, setCompareModal] = useState<{
    baseHash: string;
    targetHash: string;
    baseLabel: string;
    targetLabel: string;
  } | null>(null);
  const [rebaseTarget, setRebaseTarget] = useState<{
    baseCommit: GraphCommitItem;
    commitsAbove: GraphCommitItem[];
  } | null>(null);

  const q = searchQuery.trim().toLowerCase();
  const displayedCommits = useMemo(() => {
    if (!q) return graphCommits;
    return graphCommits.filter(
      (c) =>
        c.subject.toLowerCase().includes(q) ||
        c.author.toLowerCase().includes(q) ||
        c.shortHash.toLowerCase().includes(q) ||
        c.refs.some((r) => r.name.toLowerCase().includes(q))
    );
  }, [graphCommits, q]);

  const isSearching = q.length > 0;

  const computedGraph = useMemo(() => {
    if (isSearching) return null;
    return computeCommitGraphLayout(displayedCommits);
  }, [displayedCommits, isSearching]);

  if (!snapshot) return null;

  const graphColWidth = isSearching
    ? 36
    : Math.max(56, (computedGraph?.maxCols ?? 1) * COL_STEP + OFFSET_X * 2);

  return (
    <div className="gbs-graph-panel flex-1 min-h-0 flex flex-col bg-[#0B0E14] overflow-hidden select-none">
      {/* 顶部控制条（对齐 SourceTree 习惯） */}
      <div className="gbs-pane-header h-10 shrink-0 px-3 border-b border-[#1E2636] bg-[#0F141D] flex items-center justify-between gap-2 text-xs overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 shrink-0">
          {/* 范围切换：所有分支 vs 当前选中分支 */}
          <ThemedSelect
            value={graphScope}
            onChange={(val) => {
              const scope = val as "all" | "branch";
              void loadCommitGraph({
                scope,
                branchOverride:
                  scope === "branch"
                    ? selectedBranch?.name ?? snapshot.currentBranch
                    : null,
              });
            }}
            options={[
              { value: "all", label: "所有分支 (全仓图谱)" },
              {
                value: "branch",
                label: `仅选中分支 (${selectedBranch?.name ?? snapshot.currentBranch})`,
              },
            ]}
            menuMinWidth={200}
          />

          <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[#161D2B] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={graphIncludeRemotes}
              onChange={(e) =>
                void loadCommitGraph({ includeRemotes: e.target.checked })
              }
              className="accent-cyan-500"
            />
            <span>显示远程分支</span>
          </label>

          <ThemedSelect
            value={graphSortMode}
            onChange={(val) =>
              void loadCommitGraph({
                sortMode: val as "date" | "topo",
              })
            }
            options={[
              { value: "date", label: "按日期排序" },
              { value: "topo", label: "按拓扑排序" },
            ]}
            menuMinWidth={130}
          />

          {/* 选中非当前分支时的快捷同步操作 */}
          {selectedBranch && !selectedBranch.isCurrent && (
            <div className="hidden xl:flex items-center gap-1 pl-2 border-l border-[#1E2636]">
              <button
                type="button"
                onClick={() => void checkoutBranchAction(selectedBranch.name)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-emerald-300 text-[11px] cursor-pointer"
              >
                <ArrowRightLeft className="w-3 h-3" />
                <span>{selectedBranch.isRemoteOnly ? "检出" : "切换"}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void triggerMergePreview(
                    selectedBranch.name,
                    snapshot.currentBranch
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-300 text-[11px] cursor-pointer"
              >
                <GitMerge className="w-3 h-3" />
                <span>合入当前</span>
              </button>
            </div>
          )}

          {selectedBranch?.isCurrent &&
            ((snapshot.remotes?.length ?? 0) > 0 || Boolean(snapshot.remoteUrl)) && (
            <div className="hidden xl:flex items-center gap-1 pl-2 border-l border-[#1E2636]">
              <button
                type="button"
                disabled={pullingBranch}
                onClick={() => openPullModal()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-200 text-[11px] cursor-pointer disabled:opacity-40"
              >
                <ArrowDownToLine className="w-3 h-3" />
                <span>Pull</span>
              </button>
              <button
                type="button"
                disabled={pushingBranch}
                onClick={() => void pushBranch(selectedBranch.name)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-emerald-200 text-[11px] cursor-pointer disabled:opacity-40"
              >
                <ArrowUpFromLine className="w-3 h-3" />
                <span>Push</span>
              </button>
            </div>
          )}
        </div>

        {/* 右侧搜索框 */}
        <div className="flex items-center gap-2 shrink-0">
          {loadingGraph && (
            <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
          )}
          <div className="relative">
            <Search className="w-3 h-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索描述 / 作者 / Hash..."
              className="w-48 rounded-md bg-[#0B0E14] border border-[#232D42] pl-6 pr-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>
      </div>

      {/* 列标题头 */}
      <div className="h-7 shrink-0 border-b border-[#1A2130] bg-[#111620] flex items-center text-[11px] font-medium text-slate-400">
        <div
          style={{ width: graphColWidth }}
          className="shrink-0 px-2 border-r border-[#1A2130] text-center"
        >
          图谱
        </div>
        <div className="flex-1 min-w-0 px-3 border-r border-[#1A2130]">
          描述
        </div>
        <div className="w-[132px] shrink-0 px-2.5 border-r border-[#1A2130]">
          日期
        </div>
        <div className="w-[116px] shrink-0 px-2.5 border-r border-[#1A2130]">
          作者
        </div>
        <div className="w-[74px] shrink-0 px-2.5">提交</div>
      </div>

      {/* 提交拓扑行列表 */}
      <div className="flex-1 overflow-auto">
        {displayedCommits.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500">
            {loadingGraph ? "正在解析多分支提交拓扑..." : "没有匹配的提交记录"}
          </div>
        ) : (
          <>
            {displayedCommits.map((commit: GraphCommitItem, idx: number) => {
              const isSelected = selectedCommitDetail?.hash === commit.hash;
              const rowLayout = computedGraph?.rows[idx];
              const isMerge = commit.parents.length > 1;

              return (
                <div
                  key={commit.hash}
                  onClick={() => void loadCommitDetail(commit.hash)}
                  onContextMenu={(e) => {
                    openMenu(e, [
                      {
                        type: "header",
                        id: "cm-hdr",
                        label: `${commit.shortHash} · ${commit.author}`,
                      },
                      {
                        id: "cm-detail",
                        label: "查看提交详情",
                        icon: <Eye className="w-3.5 h-3.5 text-cyan-400" />,
                        onSelect: () => loadCommitDetail(commit.hash),
                      },
                      {
                        id: "cm-set-compare-base",
                        label: "设为提交对比基准",
                        icon: <GitCompare className="w-3.5 h-3.5 text-cyan-400" />,
                        onSelect: () =>
                          setCompareBase({
                            hash: commit.hash,
                            shortHash: commit.shortHash,
                            subject: commit.subject,
                          }),
                      },
                      ...(compareBase && compareBase.hash !== commit.hash
                        ? [
                            {
                              id: "cm-compare-with-base",
                              label: `与基准 ${compareBase.shortHash} 对比差异...`,
                              icon: (
                                <GitCompare className="w-3.5 h-3.5 text-emerald-400" />
                              ),
                              onSelect: () =>
                                setCompareModal({
                                  baseHash: compareBase.hash,
                                  targetHash: commit.hash,
                                  baseLabel: compareBase.shortHash,
                                  targetLabel: commit.shortHash,
                                }),
                            },
                          ]
                        : []),
                      {
                        id: "cm-create-tag",
                        label: "基于此提交创建标签...",
                        icon: <Tag className="w-3.5 h-3.5 text-amber-400" />,
                        onSelect: () => openCreateTagModal(commit.hash),
                      },
                      ...(idx > 0
                        ? [
                            {
                              id: "cm-interactive-rebase",
                              label: `从此提交之上交互式整理 (${idx} 条)...`,
                              icon: (
                                <GitCommitHorizontal className="w-3.5 h-3.5 text-violet-400" />
                              ),
                              disabled: isDemoMode,
                              onSelect: () =>
                                setRebaseTarget({
                                  baseCommit: commit,
                                  commitsAbove: displayedCommits.slice(0, idx),
                                }),
                            },
                          ]
                        : []),
                      { type: "divider", id: "cm-div-1" },
                      {
                        id: "cm-copy-hash",
                        label: "复制完整 Commit Hash",
                        icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
                        onSelect: () =>
                          copyTextToClipboard(commit.hash, "已复制完整 Commit Hash"),
                      },
                      {
                        id: "cm-copy-short",
                        label: `复制短 Hash (${commit.shortHash})`,
                        icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
                        onSelect: () =>
                          copyTextToClipboard(
                            commit.shortHash,
                            `已复制短 Hash: ${commit.shortHash}`
                          ),
                      },
                      {
                        id: "cm-copy-msg",
                        label: "复制提交信息",
                        icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
                        onSelect: () =>
                          copyTextToClipboard(commit.subject, "已复制提交信息"),
                      },
                      { type: "divider", id: "cm-div-2" },
                      {
                        id: "cm-revert",
                        label: "Revert 撤销此提交",
                        icon: <Undo2 className="w-3.5 h-3.5 text-amber-400" />,
                        onSelect: () => revertCommitAction(commit.hash),
                      },
                      {
                        id: "cm-reset-soft",
                        label: "Soft 回滚到此提交 (--soft)",
                        icon: <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />,
                        onSelect: () => resetBranchAction(commit.hash, "soft"),
                      },
                      {
                        id: "cm-reset-mixed",
                        label: "Mixed 回滚到此提交 (--mixed)",
                        icon: <RotateCcw className="w-3.5 h-3.5 text-amber-400" />,
                        onSelect: () => resetBranchAction(commit.hash, "mixed"),
                      },
                      ...(onRequestHardReset
                        ? [
                            {
                              id: "cm-reset-hard",
                              label: "Hard 硬重置到此提交 (--hard)...",
                              icon: <RotateCcw className="w-3.5 h-3.5 text-rose-400" />,
                              danger: true,
                              onSelect: () => onRequestHardReset(commit),
                            },
                          ]
                        : []),
                    ]);
                  }}
                  className={`h-[30px] flex items-center text-xs border-b border-[#121721] cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-[#172C46] text-white"
                      : "hover:bg-[#131A26] text-slate-200"
                  }`}
                >
                  {/* 图谱列 */}
                  <div
                    style={{ width: graphColWidth }}
                    className="shrink-0 h-full flex items-center overflow-hidden"
                  >
                    <GraphCellSvg
                      layout={rowLayout}
                      svgWidth={graphColWidth}
                      isSelected={isSelected}
                      isHeadCommit={commit.isHeadCommit}
                      isMerge={isMerge}
                      simpleMode={isSearching}
                    />
                  </div>

                  {/* 描述列（胶囊分支标签 + 提交消息） */}
                  <div className="flex-1 min-w-0 px-3 flex items-center gap-1.5 overflow-hidden">
                    {commit.refs.map((badge) => (
                      <RefPill
                        key={`${badge.kind}:${badge.name}`}
                        badge={badge}
                      />
                    ))}
                    <span
                      className={`truncate ${
                        isSelected
                          ? "text-white font-medium"
                          : isMerge
                          ? "text-slate-300"
                          : "text-slate-200"
                      }`}
                      title={commit.subject}
                    >
                      {commit.subject}
                    </span>
                  </div>

                  {/* 日期列 */}
                  <div className="w-[132px] shrink-0 px-2.5 font-mono-code text-[11px] text-slate-400 truncate">
                    {formatDateTime(commit.timestamp)}
                  </div>

                  {/* 作者列 */}
                  <div
                    className="w-[116px] shrink-0 px-2.5 text-[11px] text-slate-300 truncate"
                    title={commit.author}
                  >
                    {commit.author}
                  </div>

                  {/* 短 Hash 列 */}
                  <div className="w-[74px] shrink-0 px-2.5 font-mono-code text-[11px] text-cyan-300/90 truncate">
                    {commit.shortHash}
                  </div>
                </div>
              );
            })}

            {graphHasMore && !isSearching && (
              <div className="py-2.5 text-center border-t border-[#1A2130]">
                <button
                  type="button"
                  disabled={loadingGraph}
                  onClick={() =>
                    void loadCommitGraph({ limit: graphLimit + 150 })
                  }
                  className="px-4 py-1.5 rounded-md bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-xs text-cyan-300 cursor-pointer disabled:opacity-50"
                >
                  {loadingGraph
                    ? "正在加载更多..."
                    : `加载更多历史提交 (当前 ${graphCommits.length} 条)`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {compareBase && (
        <div className="px-3 py-1.5 border-t border-[#1E2636] bg-[#0F141D] flex items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <GitCompare className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="text-slate-300 truncate">
              已选对比基准：
              <code className="font-mono-code text-cyan-300 mx-1">
                {compareBase.shortHash}
              </code>
              <span className="text-slate-400">{compareBase.subject}</span>
              <span className="text-slate-500 ml-2">
                （右键另一条提交可立即对比差异）
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCompareBase(null)}
            className="p-0.5 rounded hover:bg-[#1E2636] text-slate-400 cursor-pointer shrink-0"
            title="取消基准"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <CompareCommitsModal
        open={Boolean(compareModal)}
        repoPath={snapshot.repoPath}
        baseHash={compareModal?.baseHash ?? null}
        targetHash={compareModal?.targetHash ?? null}
        baseLabel={compareModal?.baseLabel}
        targetLabel={compareModal?.targetLabel}
        isDemoMode={isDemoMode}
        onClose={() => setCompareModal(null)}
      />

      <InteractiveRebaseModal
        open={Boolean(rebaseTarget)}
        baseCommit={rebaseTarget?.baseCommit ?? null}
        commitsAboveBase={rebaseTarget?.commitsAbove ?? []}
        onClose={() => setRebaseTarget(null)}
        onConflictDetected={() => openConflictResolver()}
      />
    </div>
  );
}
