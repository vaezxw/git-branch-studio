import type { GraphCommitItem } from "../types/git";

export const GRAPH_PALETTE = [
  "#38bdf8", // sky
  "#34d399", // emerald
  "#a78bfa", // violet
  "#fbbf24", // amber
  "#fb7185", // rose
  "#60a5fa", // blue
  "#fb923c", // orange
  "#2dd4bf", // teal
];

export interface GraphSegment {
  fromCol: number;
  toCol: number;
  /** "pass" 贯穿 | "in" 上半截进节点 | "out" 下半截出节点 | "mergeIn" 上方收敛 | "forkOut" 下方分叉 */
  kind: "pass" | "in" | "out" | "mergeIn" | "forkOut";
  color: string;
}

export interface GraphRowLayout {
  col: number;
  nodeColor: string;
  segments: GraphSegment[];
  laneCount: number;
}

export interface ComputedCommitGraph {
  rows: GraphRowLayout[];
  maxCols: number;
}

function colorForCol(col: number): string {
  return GRAPH_PALETTE[col % GRAPH_PALETTE.length];
}

function allocLane(activeLanes: (string | null)[], preferRightOf?: number): number {
  if (typeof preferRightOf === "number") {
    for (let i = preferRightOf + 1; i < activeLanes.length; i++) {
      if (activeLanes[i] === null) return i;
    }
  }
  const emptyIdx = activeLanes.indexOf(null);
  if (emptyIdx !== -1) return emptyIdx;
  activeLanes.push(null);
  return activeLanes.length - 1;
}

/**
 * 单遍 Active Lanes 算法计算 Git Commit DAG 轨线布局
 * 保证：主父提交 p0 始终沿当前轨道直下，Merge/分叉平滑汇入，不越界且无重线
 */
export function computeCommitGraphLayout(
  commits: GraphCommitItem[]
): ComputedCommitGraph {
  const activeLanes: (string | null)[] = [];
  const rows: GraphRowLayout[] = [];
  let maxCols = 1;

  for (let rowIdx = 0; rowIdx < commits.length; rowIdx++) {
    const commit = commits[rowIdx];
    const hash = commit.hash;
    const enteringLanes = [...activeLanes];
    const segments: GraphSegment[] = [];

    // 1. 找出所有等待当前 commit 的槽位
    const matchingCols: number[] = [];
    for (let c = 0; c < activeLanes.length; c++) {
      if (activeLanes[c] === hash) {
        matchingCols.push(c);
      }
    }

    let nodeCol: number;
    if (matchingCols.length === 0) {
      nodeCol = allocLane(activeLanes);
    } else {
      nodeCol = matchingCols[0];
      // 从顶部垂直进入当前节点
      segments.push({
        fromCol: nodeCol,
        toCol: nodeCol,
        kind: "in",
        color: colorForCol(nodeCol),
      });
      // 多条下游分支在当前节点汇合：收敛线到 nodeCol 并释放额外槽位
      for (let i = 1; i < matchingCols.length; i++) {
        const extraCol = matchingCols[i];
        segments.push({
          fromCol: extraCol,
          toCol: nodeCol,
          kind: "mergeIn",
          color: colorForCol(extraCol),
        });
        activeLanes[extraCol] = null;
      }
    }

    // 2. 其他未参与当前节点的活跃轨道，直接上下贯通
    for (let c = 0; c < enteringLanes.length; c++) {
      if (enteringLanes[c] !== null && enteringLanes[c] !== hash) {
        segments.push({
          fromCol: c,
          toCol: c,
          kind: "pass",
          color: colorForCol(c),
        });
      }
    }

    const nodeColor = colorForCol(nodeCol);

    // 3. 根据 parents 规划下半截出线并更新 activeLanes
    const parents = commit.parents ?? [];
    if (parents.length === 0) {
      activeLanes[nodeCol] = null;
    } else {
      const p0 = parents[0];
      const existingP0Col = activeLanes.findIndex(
        (h, idx) => idx !== nodeCol && h === p0
      );

      if (existingP0Col !== -1) {
        // 主父已在其他轨道中，当前分支并回该轨道并释放本槽位
        activeLanes[nodeCol] = null;
        segments.push({
          fromCol: nodeCol,
          toCol: existingP0Col,
          kind: "forkOut",
          color: nodeColor,
        });
      } else {
        // 常规：主父直线继承当前轨道
        activeLanes[nodeCol] = p0;
        segments.push({
          fromCol: nodeCol,
          toCol: nodeCol,
          kind: "out",
          color: nodeColor,
        });
      }

      // 处理 Merge Commit 的其他父提交 (p1, p2...)
      for (let k = 1; k < parents.length; k++) {
        const pk = parents[k];
        const existingPkCol = activeLanes.indexOf(pk);
        if (existingPkCol !== -1) {
          segments.push({
            fromCol: nodeCol,
            toCol: existingPkCol,
            kind: "forkOut",
            color: colorForCol(existingPkCol),
          });
        } else {
          const forkCol = allocLane(activeLanes, nodeCol);
          activeLanes[forkCol] = pk;
          segments.push({
            fromCol: nodeCol,
            toCol: forkCol,
            kind: "forkOut",
            color: colorForCol(forkCol),
          });
        }
      }
    }

    // 清理尾部无用 null 槽位
    while (
      activeLanes.length > 0 &&
      activeLanes[activeLanes.length - 1] === null
    ) {
      activeLanes.pop();
    }

    const rowLaneCount = Math.max(
      1,
      nodeCol + 1,
      enteringLanes.length,
      activeLanes.length
    );
    if (rowLaneCount > maxCols) {
      maxCols = rowLaneCount;
    }

    rows.push({
      col: nodeCol,
      nodeColor,
      segments,
      laneCount: rowLaneCount,
    });
  }

  return { rows, maxCols };
}
