import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Grid2x2,
  Info,
  Maximize2,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { safeStorage } from "../../api/storage";
import { useRepoStore } from "../../stores/useRepoStore";
import { useThemeStore } from "../../stores/useThemeStore";
import type { BranchInfo, MergeRequestInfo } from "../../types/git";
import { getRoleMeta } from "../../utils/roles";
import { BranchNode, type BranchNodeData } from "./BranchNode";

const LAYOUT_PREFS_KEY = "git-branch-studio:canvas-layout";

interface CanvasLayoutPrefs {
  colsPerRow: number;
  hideEmptyLanes: boolean;
}

function loadLayoutPrefs(): CanvasLayoutPrefs {
  try {
    const raw = safeStorage.getItem(LAYOUT_PREFS_KEY);
    if (!raw) return { colsPerRow: 4, hideEmptyLanes: false };
    const parsed = JSON.parse(raw) as Partial<CanvasLayoutPrefs>;
    return {
      colsPerRow:
        parsed.colsPerRow && [3, 4, 5, 99].includes(parsed.colsPerRow)
          ? parsed.colsPerRow
          : 4,
      hideEmptyLanes: !!parsed.hideEmptyLanes,
    };
  } catch {
    return { colsPerRow: 4, hideEmptyLanes: false };
  }
}

interface LaneHeaderData extends Record<string, unknown> {
  laneId: string;
  role: string;
  label: string;
  subtitle: string;
  count: number;
  width: number;
  height: number;
  accentColor: string;
  collapsed: boolean;
  onToggleCollapse: (laneId: string) => void;
}

function SwimlaneBandNode({ data }: NodeProps) {
  const {
    laneId,
    role,
    label,
    subtitle,
    count,
    width,
    height,
    accentColor,
    collapsed,
    onToggleCollapse,
  } = data as LaneHeaderData;

  return (
    <div
      style={{ width, height }}
      className="gbs-swimlane-band rounded-2xl bg-[#0F141D]/80 border border-[#1B2333] pointer-events-none flex flex-col justify-between p-3.5"
    >
      <div className="flex items-center justify-between pointer-events-auto">
        <button
          type="button"
          onClick={() => count > 0 && onToggleCollapse(laneId)}
          className={`flex items-center gap-2 ${
            count > 0 ? "cursor-pointer hover:opacity-85" : "cursor-default"
          }`}
        >
          {count > 0 &&
            (collapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            ))}
          <span
            className="w-2.5 h-2.5 rounded-full"
            style={{ backgroundColor: accentColor }}
          />
          <span className="text-xs font-semibold text-slate-200 tracking-wide">
            {label}
          </span>
          <span className="text-[11px] text-slate-500">{subtitle}</span>
        </button>

        <span className="px-2 py-0.5 rounded-full text-[11px] font-mono-code bg-[#161D2B] text-slate-400 border border-[#232D42]">
          {count} 个分支
        </span>
      </div>

      {count === 0 && (
        <div className="flex items-center pl-4 text-[11px] text-slate-500">
          {role === "integration"
            ? "暂无 test 集成测试分支 —— 可点击顶部「新建分支 → 集成测试 (test)」或「重组 test」生成"
            : "当前泳道暂无匹配分支，可通过顶部「新建分支」按规范切出"}
        </div>
      )}
    </div>
  );
}

const NODE_TYPES = {
  branchNode: BranchNode,
  swimlaneBand: SwimlaneBandNode,
};

interface LaneConfig {
  id: string;
  roles: string[];
  metaKey: string;
}

const CORE_LANES: LaneConfig[] = [
  { id: "lane-production", roles: ["production"], metaKey: "production" },
  { id: "lane-release", roles: ["release"], metaKey: "release" },
  { id: "lane-integration", roles: ["integration"], metaKey: "integration" },
  { id: "lane-feat-hotfix", roles: ["feature", "hotfix"], metaKey: "feature" },
  { id: "lane-customer", roles: ["customer"], metaKey: "customer" },
];

function SwimlaneFlowInner() {
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme);
  const {
    snapshot,
    hotfixReports,
    remoteMrs,
    selectedBranch,
    selectBranch,
    triggerMergePreview,
  } = useRepoStore();

  const { fitView } = useReactFlow();

  const [prefs, setPrefs] = useState<CanvasLayoutPrefs>(loadLayoutPrefs);
  const [searchTerm, setSearchTerm] = useState("");
  const [collapsedLanes, setCollapsedLanes] = useState<Record<string, boolean>>(
    {}
  );

  const updatePrefs = (patch: Partial<CanvasLayoutPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        safeStorage.setItem(LAYOUT_PREFS_KEY, JSON.stringify(next));
      } catch {
        // 忽略存储异常
      }
      return next;
    });
  };

  const toggleLaneCollapse = useCallback((laneId: string) => {
    setCollapsedLanes((prev) => ({ ...prev, [laneId]: !prev[laneId] }));
  }, []);

  const missingMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of hotfixReports) {
      for (const t of r.targets) {
        if (t.missingCount > 0) {
          map.set(
            t.targetBranch,
            (map.get(t.targetBranch) ?? 0) + t.missingCount
          );
        }
      }
    }
    return map;
  }, [hotfixReports]);

  const mrsBySource = useMemo(() => {
    const map = new Map<string, MergeRequestInfo[]>();
    for (const mr of remoteMrs) {
      const list = map.get(mr.sourceBranch) ?? [];
      list.push(mr);
      map.set(mr.sourceBranch, list);
    }
    return map;
  }, [remoteMrs]);

  const { nodes, edges } = useMemo(() => {
    if (!snapshot) return { nodes: [] as Node[], edges: [] as Edge[] };

    const q = searchTerm.trim().toLowerCase();
    const filteredBranches = q
      ? snapshot.branches.filter(
          (b) =>
            b.shortName.toLowerCase().includes(q) ||
            b.subject.toLowerCase().includes(q)
        )
      : snapshot.branches;

    const hasOther = filteredBranches.some((b) => b.role === "other");
    const allLanes: LaneConfig[] = hasOther
      ? [
          ...CORE_LANES,
          { id: "lane-other", roles: ["other"], metaKey: "other" },
        ]
      : CORE_LANES;

    const visibleLanes = allLanes
      .map((lane) => ({
        lane,
        branches: filteredBranches.filter((b) => lane.roles.includes(b.role)),
      }))
      .filter((entry) => !prefs.hideEmptyLanes || entry.branches.length > 0);

    const START_X = 48;
    const CARD_WIDTH = 262;
    const CARD_GAP_X = 24;
    const CARD_GAP_Y = 18;
    const LANE_GAP_Y = 18;
    const HEADER_HEIGHT = 48;
    const EMPTY_LANE_HEIGHT = 76;
    const COLLAPSED_LANE_HEIGHT = 50;

    const maxBranchesInAnyLane = visibleLanes.reduce(
      (max, item) => Math.max(max, item.branches.length),
      1
    );

    const effectiveCols =
      prefs.colsPerRow >= 99
        ? Math.max(1, maxBranchesInAnyLane)
        : prefs.colsPerRow;

    const displayCols = Math.max(
      3,
      Math.min(effectiveCols, maxBranchesInAnyLane)
    );

    const laneWidth =
      START_X -
      24 +
      displayCols * CARD_WIDTH +
      Math.max(0, displayCols - 1) * CARD_GAP_X +
      24;

    const builtNodes: Node[] = [];
    const branchIdByName = new Map<string, string>();
    let cursorY = 64;

    for (const { lane, branches: laneBranches } of visibleLanes) {
      const meta = getRoleMeta(lane.metaKey);
      const isCollapsed = !!collapsedLanes[lane.id];

      let laneHeight = EMPTY_LANE_HEIGHT;
      const rowTopOffsets: number[] = [];

      if (laneBranches.length > 0) {
        if (isCollapsed) {
          laneHeight = COLLAPSED_LANE_HEIGHT;
        } else {
          const totalRows = Math.ceil(laneBranches.length / effectiveCols);
          let yOffset = HEADER_HEIGHT;

          for (let r = 0; r < totalRows; r++) {
            rowTopOffsets.push(yOffset);
            const rowSlice = laneBranches.slice(
              r * effectiveCols,
              (r + 1) * effectiveCols
            );
            const rowHasMr = rowSlice.some(
              (b) => (mrsBySource.get(b.shortName)?.length ?? 0) > 0
            );
            const cardHeight = rowHasMr ? 136 : 104;
            yOffset += cardHeight + (r < totalRows - 1 ? CARD_GAP_Y : 20);
          }
          laneHeight = yOffset;
        }
      }

      builtNodes.push({
        id: lane.id,
        type: "swimlaneBand",
        position: { x: 24, y: cursorY },
        draggable: false,
        selectable: false,
        focusable: false,
        zIndex: -1,
        data: {
          laneId: lane.id,
          role: lane.metaKey,
          label: meta.label,
          subtitle: meta.subtitle,
          count: laneBranches.length,
          width: laneWidth,
          height: laneHeight,
          accentColor: meta.accentColor,
          collapsed: isCollapsed,
          onToggleCollapse: toggleLaneCollapse,
        },
      });

      if (!isCollapsed) {
        laneBranches.forEach((branch: BranchInfo, idx: number) => {
          const row = Math.floor(idx / effectiveCols);
          const col = idx % effectiveCols;
          const nodeId = `branch:${branch.name}`;
          branchIdByName.set(branch.name, nodeId);

          const data: BranchNodeData = {
            branch,
            hasRemoteRepo: !!snapshot.remoteUrl,
            missingHotfixCount: missingMap.get(branch.name) ?? 0,
            openMrs: mrsBySource.get(branch.shortName) ?? [],
            isSelected: selectedBranch?.name === branch.name,
            onSelect: (b) => {
              void selectBranch(b);
            },
          };

          builtNodes.push({
            id: nodeId,
            type: "branchNode",
            position: {
              x: START_X + col * (CARD_WIDTH + CARD_GAP_X),
              y: cursorY + rowTopOffsets[row],
            },
            draggable: true,
            data,
          });
        });
      }

      cursorY += laneHeight + LANE_GAP_Y;
    }

    const builtEdges: Edge[] = [];
    const baseNodeId = branchIdByName.get(snapshot.baseBranch);
    if (baseNodeId) {
      for (const branch of filteredBranches) {
        if (branch.name === snapshot.baseBranch) continue;
        const targetId = branchIdByName.get(branch.name);
        if (!targetId) continue;

        if (
          branch.role === "customer" ||
          branch.role === "release" ||
          branch.role === "hotfix"
        ) {
          builtEdges.push({
            id: `rel:${baseNodeId}->${targetId}`,
            source: baseNodeId,
            target: targetId,
            animated: branch.role === "hotfix",
            style: {
              stroke:
                branch.role === "hotfix"
                  ? "#f43f5e66"
                  : branch.role === "customer"
                  ? "#3b82f644"
                  : "#8b5cf644",
              strokeWidth: 1.5,
              strokeDasharray: "4 4",
            },
          });
        }
      }
    }

    return { nodes: builtNodes, edges: builtEdges };
  }, [
    snapshot,
    searchTerm,
    prefs,
    collapsedLanes,
    missingMap,
    mrsBySource,
    selectedBranch,
    selectBranch,
    toggleLaneCollapse,
  ]);

  // 切换仓库或改变排布方式时自动缩放适配画布
  useEffect(() => {
    const t = setTimeout(() => {
      void fitView({ padding: 0.1, duration: 220 });
    }, 60);
    return () => clearTimeout(t);
  }, [snapshot?.repoPath, prefs.colsPerRow, prefs.hideEmptyLanes, fitView]);

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      const sourceBranch = connection.source.replace(/^branch:/, "");
      const targetBranch = connection.target.replace(/^branch:/, "");
      void triggerMergePreview(sourceBranch, targetBranch);
    },
    [triggerMergePreview]
  );

  if (!snapshot) return null;

  return (
    <div className="gbs-stage relative flex-1 min-h-0 h-full w-full bg-[#0B0E14]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onConnect={handleConnect}
        fitView
        fitViewOptions={{ padding: 0.1 }}
        minZoom={0.25}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color={
            resolvedTheme === "dark"
              ? "#1E2636"
              : resolvedTheme === "liquid-glass"
              ? "rgba(15, 23, 42, 0.16)"
              : "rgba(100, 116, 139, 0.25)"
          }
        />
        <Controls position="bottom-left" />
        <MiniMap
          position="bottom-right"
          nodeColor={(n) => {
            if (n.type === "swimlaneBand") return "transparent";
            const d = n.data as BranchNodeData | undefined;
            return d ? getRoleMeta(d.branch.role).accentColor : "#64748b";
          }}
          maskColor={
            resolvedTheme === "dark"
              ? "rgba(11, 14, 20, 0.75)"
              : resolvedTheme === "liquid-glass"
              ? "rgba(99, 102, 241, 0.14)"
              : "rgba(226, 232, 240, 0.6)"
          }
        />
      </ReactFlow>

      {/* 顶部浮动布局与过滤工具栏 */}
      <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="gbs-glass-pane !rounded-xl pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#121721]/92 border border-[#1E2636] text-[11px] text-slate-300 backdrop-blur-sm">
          <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>
            点击卡片看明细；拖节点右侧蓝点到目标左侧即可{" "}
            <strong className="text-cyan-300 font-medium">
              测冲突 / 合并 / 提 MR
            </strong>
          </span>
        </div>

        <div className="gbs-glass-pane !rounded-xl pointer-events-auto flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#121721]/92 border border-[#1E2636] text-xs backdrop-blur-sm">
          {/* 过滤搜索 */}
          <div className="relative">
            <Search className="w-3 h-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="过滤分支..."
              className="w-36 rounded-md bg-[#0B0E14] border border-[#232D42] pl-6 pr-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* 折行列数选择 */}
          <div className="flex items-center gap-0.5 bg-[#0B0E14] p-0.5 rounded-md border border-[#232D42] text-[11px]">
            <Grid2x2 className="w-3 h-3 text-slate-500 mx-1" />
            {[
              { value: 3, label: "3列" },
              { value: 4, label: "4列" },
              { value: 5, label: "5列" },
              { value: 99, label: "单行" },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => updatePrefs({ colsPerRow: opt.value })}
                className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                  prefs.colsPerRow === opt.value
                    ? "bg-[#192438] text-cyan-300 font-medium"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* 隐藏空泳道 */}
          <button
            type="button"
            onClick={() =>
              updatePrefs({ hideEmptyLanes: !prefs.hideEmptyLanes })
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] transition-colors cursor-pointer ${
              prefs.hideEmptyLanes
                ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-200"
                : "bg-[#0B0E14] border-[#232D42] text-slate-400 hover:text-slate-200"
            }`}
            title="隐藏当前没有分支的空白泳道"
          >
            {prefs.hideEmptyLanes ? (
              <EyeOff className="w-3 h-3" />
            ) : (
              <Eye className="w-3 h-3" />
            )}
            <span>隐藏空泳道</span>
          </button>

          {/* 居中适应画布 */}
          <button
            type="button"
            onClick={() => void fitView({ padding: 0.1, duration: 250 })}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#0B0E14] hover:bg-[#192233] border border-[#232D42] text-[11px] text-slate-300 cursor-pointer"
            title="居中适应屏幕尺寸"
          >
            <Maximize2 className="w-3 h-3 text-cyan-400" />
            <span>适配</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function SwimlaneCanvas() {
  return (
    <ReactFlowProvider>
      <SwimlaneFlowInner />
    </ReactFlowProvider>
  );
}
