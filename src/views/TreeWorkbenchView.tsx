import {
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudDownload,
  Code2,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  FileClock,
  FileEdit,
  Filter,
  FolderGit,
  FolderOpen,
  FolderTree,
  GitBranch,
  GitBranchPlus,
  GitCommitHorizontal,
  GitMerge,
  Globe,
  List,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api/tauri";
import { safeStorage } from "../api/storage";
import { BatchDiscardModal } from "../components/BatchDiscardModal";
import { CommitGraphPanel } from "../components/CommitGraphPanel";
import { copyTextToClipboard, useContextMenuStore } from "../components/ContextMenu";
import { DiffViewer } from "../components/DiffViewer";
import { FileHistoryModal } from "../components/FileHistoryModal";
import { FileTreeList } from "../components/FileTreeList";
import {
  remoteBranchToBranchInfo,
  useRepoStore,
} from "../stores/useRepoStore";
import type {
  BranchInfo,
  ChangedFile,
  RemoteBranchInfo,
  StagedRiskReport,
  WorkingFileItem,
} from "../types/git";
import { formatDateTime, getRoleMeta } from "../utils/roles";
import {
  loadIssueLinkRules,
  parseTextWithIssueLinks,
} from "../utils/issueLinks";

const ROLE_ORDER = [
  "production",
  "release",
  "integration",
  "feature",
  "hotfix",
  "customer",
  "other",
];

const LAYOUT_SIZES_KEY = "git-branch-studio:tree-panel-sizes";
const FILE_VIEW_MODE_KEY = "git-branch-studio:file-view-mode";
const REPO_SCOPE_MAP_KEY = "git-branch-studio:repo-commit-scopes";

const COMMIT_PREFIXES = [
  { type: "feat", label: "feat", desc: "新功能" },
  { type: "fix", label: "fix", desc: "修复" },
  { type: "refactor", label: "refactor", desc: "重构" },
  { type: "style", label: "style", desc: "样式" },
  { type: "docs", label: "docs", desc: "文档" },
  { type: "chore", label: "chore", desc: "构建/杂项" },
];

function loadSavedRepoScope(repoPath: string): string {
  try {
    const raw = safeStorage.getItem(REPO_SCOPE_MAP_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed[repoPath] ?? "";
  } catch {
    return "";
  }
}

function saveRepoScopeFromMessage(repoPath: string, message: string): void {
  const m = message.trim().match(/^[a-z]+\(([^)]+)\):/i);
  if (!m) return;
  try {
    const raw = safeStorage.getItem(REPO_SCOPE_MAP_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    parsed[repoPath] = m[1].trim();
    safeStorage.setItem(REPO_SCOPE_MAP_KEY, JSON.stringify(parsed));
  } catch {
    // 忽略存储异常
  }
}

interface PanelSizes {
  left: number;
  middle: number;
  files: number;
  graphHeight: number;
}

const DEFAULT_SIZES: PanelSizes = {
  left: 258,
  middle: 390,
  files: 280,
  graphHeight: 330,
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function loadPanelSizes(): PanelSizes {
  try {
    const raw = safeStorage.getItem(LAYOUT_SIZES_KEY);
    if (!raw) return DEFAULT_SIZES;
    const parsed = JSON.parse(raw) as Partial<PanelSizes>;
    return {
      left: clamp(parsed.left ?? DEFAULT_SIZES.left, 190, 480),
      middle: clamp(parsed.middle ?? DEFAULT_SIZES.middle, 260, 640),
      files: clamp(parsed.files ?? DEFAULT_SIZES.files, 180, 560),
      graphHeight: clamp(parsed.graphHeight ?? DEFAULT_SIZES.graphHeight, 160, 680),
    };
  } catch {
    return DEFAULT_SIZES;
  }
}

function VerticalResizeHandle({
  active,
  onMouseDown,
}: {
  active: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      onMouseDown={onMouseDown}
      data-active={active ? "true" : "false"}
      title="按住左右拖拽调整列宽"
      className="gbs-resize-handle gbs-resize-handle-v relative w-[5px] -mx-[2px] z-20 shrink-0 cursor-col-resize group select-none flex items-center justify-center"
    >
      <div
        className={`w-[1px] h-full transition-colors ${
          active
            ? "bg-cyan-400 w-[2px]"
            : "bg-[#1E2636] group-hover:bg-cyan-400/80 group-hover:w-[2px]"
        }`}
      />
    </div>
  );
}

function HorizontalResizeHandle({
  active,
  onMouseDown,
}: {
  active: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      onMouseDown={onMouseDown}
      data-active={active ? "true" : "false"}
      title="按住上下拖拽调整图谱与详情区高度"
      className="gbs-resize-handle gbs-resize-handle-h relative h-[5px] -my-[2px] z-20 shrink-0 cursor-row-resize group select-none flex items-center justify-center"
    >
      <div
        className={`h-[1px] w-full transition-colors ${
          active
            ? "bg-cyan-400 h-[2px]"
            : "bg-[#1E2636] group-hover:bg-cyan-400/80 group-hover:h-[2px]"
        }`}
      />
    </div>
  );
}

export function TreeWorkbenchView() {
  const {
    snapshot,
    isDemoMode,
    selectedBranch,
    selectedCommitDetail,
    loadingCommitDetail,
    selectedFileDiff,
    loadingFileDiff,
    workingStatus,
    loadingWorkingStatus,
    committing,
    fetchingRemote,
    stashes,
    tags,
    selectedStashRef,
    selectBranch,
    loadCommitDetail,
    loadCommitFileDiff,
    loadStashDetail,
    loadStashFileDiff,
    loadWorkingStatus,
    loadWorkingFileDiff,
    stageFilesAction,
    unstageFilesAction,
    discardFilesAction,
    applyHunkAction,
    commitChangesAction,
    checkoutBranchAction,
    fetchAllRemote,
    revertCommitAction,
    resetBranchAction,
    deleteBranchAction,
    triggerMergePreview,
    openCreateBranchModal,
    openCleanBranchesModal,
    openCreateTagModal,
    pushTagAction,
    deleteTagAction,
    openCreateStashModal,
    applyStashAction,
    dropStashAction,
    addToGitignoreAction,
    openInFileManagerAction,
    openInEditorAction,
    openPullModal,
    pushBranch,
    loadCommitGraph,
  } = useRepoStore();
  const openMenu = useContextMenuStore((s) => s.openMenu);

  const [sizes, setSizes] = useState<PanelSizes>(loadPanelSizes);
  const [draggingKey, setDraggingKey] = useState<keyof PanelSizes | null>(null);
  const sizesRef = useRef(sizes);
  sizesRef.current = sizes;

  const [panelMode, setPanelMode] = useState<"history" | "changes">("history");
  const [treeSearch, setTreeSearch] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState<
    Record<string, boolean>
  >({ "section:tags": true });
  const [activeCommitFile, setActiveCommitFile] = useState<string | null>(null);
  const [activeWorkingFile, setActiveWorkingFile] = useState<{
    path: string;
    staged: boolean;
  } | null>(null);
  const [commitMsg, setCommitMsg] = useState("");
  const [amendCommit, setAmendCommit] = useState(false);
  const [pushAfterCommit, setPushAfterCommit] = useState(false);
  const [resetMenuOpen, setResetMenuOpen] = useState(false);
  const [commitBodyExpanded, setCommitBodyExpanded] = useState(false);
  const [batchDiscardOpen, setBatchDiscardOpen] = useState(false);
  const [historyFilePath, setHistoryFilePath] = useState<string | null>(null);
  const [fileViewMode, setFileViewMode] = useState<"flat" | "tree">(() => {
    try {
      return safeStorage.getItem(FILE_VIEW_MODE_KEY) === "tree" ? "tree" : "flat";
    } catch {
      return "flat";
    }
  });
  const [hunkBusy, setHunkBusy] = useState(false);
  const [scanningRisks, setScanningRisks] = useState(false);
  const [riskReport, setRiskReport] = useState<StagedRiskReport | null>(null);

  const [confirmAction, setConfirmAction] = useState<
    | null
    | { kind: "discard"; path: string; statusCode: string }
    | { kind: "resetHard"; hash: string; subject: string }
    | { kind: "deleteBranch"; branchName: string; hasRemote: boolean }
    | { kind: "deleteTag"; tagName: string; hasRemote: boolean }
    | { kind: "dropStash"; refName: string; message: string }
  >(null);
  const [deleteForce, setDeleteForce] = useState(false);
  const [deleteRemoteToo, setDeleteRemoteToo] = useState(false);

  const cleanupDragRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.();
    };
  }, []);

  const startResize = (
    key: keyof PanelSizes,
    axis: "x" | "y",
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    cleanupDragRef.current?.();
    const startPos = axis === "x" ? e.clientX : e.clientY;
    const startVal = sizesRef.current[key];
    const bounds: Record<keyof PanelSizes, [number, number]> = {
      left: [190, 480],
      middle: [260, 640],
      files: [180, 560],
      graphHeight: [160, 680],
    };
    const [min, max] = bounds[key];

    setDraggingKey(key);
    document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
    document.body.style.userSelect = "none";

    const handleMove = (moveEvent: MouseEvent) => {
      const curPos = axis === "x" ? moveEvent.clientX : moveEvent.clientY;
      const nextVal = clamp(startVal + (curPos - startPos), min, max);
      setSizes((prev) => {
        const updated = { ...prev, [key]: nextVal };
        sizesRef.current = updated;
        return updated;
      });
    };

    const cleanup = () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      cleanupDragRef.current = null;
    };

    const handleUp = () => {
      cleanup();
      setDraggingKey(null);
      try {
        safeStorage.setItem(LAYOUT_SIZES_KEY, JSON.stringify(sizesRef.current));
      } catch {
        // 忽略存储异常
      }
    };

    cleanupDragRef.current = cleanup;
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
  };

  // 确保切进树形视图且尚未有图谱数据时立即拉取
  useEffect(() => {
    if (snapshot) {
      const st = useRepoStore.getState();
      if (st.graphCommits.length === 0 && !st.loadingGraph) {
        void loadCommitGraph();
      }
    }
  }, [snapshot, loadCommitGraph]);

  const treeQuery = treeSearch.trim().toLowerCase();

  const localBranches = useMemo(() => {
    if (!snapshot) return [];
    const list = snapshot.branches.filter((b) => !b.isRemoteOnly);
    if (!treeQuery) return list;
    return list.filter(
      (b) =>
        b.name.toLowerCase().includes(treeQuery) ||
        b.shortName.toLowerCase().includes(treeQuery)
    );
  }, [snapshot, treeQuery]);

  const localGrouped = useMemo(() => {
    return ROLE_ORDER.map((role) => ({
      role,
      meta: getRoleMeta(role),
      items: localBranches.filter((b) => b.role === role),
    })).filter((g) => g.items.length > 0);
  }, [localBranches]);

  const remotesGrouped = useMemo(() => {
    if (!snapshot) return [];
    const byRemote = new Map<string, RemoteBranchInfo[]>();
    for (const rb of snapshot.remoteBranches ?? []) {
      if (
        treeQuery &&
        !rb.name.toLowerCase().includes(treeQuery) &&
        !rb.shortName.toLowerCase().includes(treeQuery)
      ) {
        continue;
      }
      const arr = byRemote.get(rb.remoteName) ?? [];
      arr.push(rb);
      byRemote.set(rb.remoteName, arr);
    }

    const remoteMap = new Map<string, string>();
    for (const r of snapshot.remotes ?? []) {
      remoteMap.set(r.name, r.url);
    }

    const keys = Array.from(
      new Set([...remoteMap.keys(), ...byRemote.keys()])
    );
    return keys
      .map((name) => ({
        name,
        url: remoteMap.get(name) ?? "",
        branches: byRemote.get(name) ?? [],
      }))
      .filter((g) => !treeQuery || g.branches.length > 0);
  }, [snapshot, treeQuery]);

  const filteredTags = useMemo(() => {
    if (!treeQuery) return tags;
    return tags.filter(
      (t) =>
        t.name.toLowerCase().includes(treeQuery) ||
        t.message.toLowerCase().includes(treeQuery)
    );
  }, [tags, treeQuery]);

  const filteredStashes = useMemo(() => {
    if (!treeQuery) return stashes;
    return stashes.filter(
      (s) =>
        s.refName.toLowerCase().includes(treeQuery) ||
        s.branch.toLowerCase().includes(treeQuery) ||
        s.message.toLowerCase().includes(treeQuery)
    );
  }, [stashes, treeQuery]);

  useEffect(() => {
    if (selectedCommitDetail && selectedCommitDetail.files.length > 0) {
      setActiveCommitFile(selectedCommitDetail.files[0].path);
    } else {
      setActiveCommitFile(null);
    }
    setResetMenuOpen(false);
    setCommitBodyExpanded(false);
  }, [selectedCommitDetail]);

  if (!snapshot) return null;

  const totalDirty =
    (workingStatus?.staged.length ?? 0) +
      (workingStatus?.unstaged.length ?? 0) || snapshot.dirtyFiles;

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const focusBranchInGraph = (branchObj: BranchInfo) => {
    setPanelMode("history");
    void selectBranch(branchObj);

    const st = useRepoStore.getState();
    if (st.graphScope === "all") {
      const match = st.graphCommits.find((gc) =>
        gc.refs.some(
          (r) => r.name === branchObj.name || r.name === branchObj.shortName
        )
      );
      if (match) {
        void loadCommitDetail(match.hash);
      }
    }
  };

  const handleOpenChanges = () => {
    setPanelMode("changes");
    void loadWorkingStatus();
  };

  const toggleFileViewMode = () => {
    setFileViewMode((prev) => {
      const next = prev === "flat" ? "tree" : "flat";
      try {
        safeStorage.setItem(FILE_VIEW_MODE_KEY, next);
      } catch {
        // 忽略存储异常
      }
      return next;
    });
  };

  const handleApplyPrefix = (typeName: string) => {
    const rememberedScope = loadSavedRepoScope(snapshot.repoPath);
    const prefix = rememberedScope
      ? `${typeName}(${rememberedScope}): `
      : `${typeName}: `;
    setCommitMsg((prev) => {
      const trimmed = prev.trimStart();
      const replaced = trimmed.replace(
        /^(feat|fix|refactor|style|docs|chore|perf|test|build)(\([^)]*\))?:\s*/i,
        ""
      );
      return `${prefix}${replaced}`;
    });
  };

  const handleGenerateDraftMessage = () => {
    const staged = workingStatus?.staged ?? [];
    if (staged.length === 0) return;
    const dirs = new Set<string>();
    const names: string[] = [];
    for (const f of staged) {
      const norm = f.path.replace(/\\/g, "/");
      const segs = norm.split("/").filter(Boolean);
      if (segs.length > 1) {
        dirs.add(segs.length > 2 ? `${segs[0]}/${segs[1]}` : segs[0]);
      }
      names.push(segs[segs.length - 1] ?? norm);
    }
    const rememberedScope = loadSavedRepoScope(snapshot.repoPath);
    const scopePart = rememberedScope ? `(${rememberedScope})` : "";
    const hasNew = staged.some((s) => s.statusCode === "A");
    const prefixType = hasNew ? "feat" : "fix";
    const summaryTargets =
      dirs.size > 0
        ? Array.from(dirs).slice(0, 3).join("、")
        : names.slice(0, 3).join("、");
    const header = `${prefixType}${scopePart}: 更新 ${summaryTargets} 等 ${staged.length} 个文件`;
    const bodyLines = staged
      .slice(0, 12)
      .map((s) => `- [${s.statusCode}] ${s.path}`);
    if (staged.length > 12) {
      bodyLines.push(`- ...其余 ${staged.length - 12} 个文件`);
    }
    setCommitMsg(`${header}\n\n${bodyLines.join("\n")}`);
  };

  const executeCommitNow = async () => {
    if (!commitMsg.trim() || committing) return;
    const ok = await commitChangesAction(
      commitMsg,
      amendCommit,
      pushAfterCommit
    );
    if (ok) {
      saveRepoScopeFromMessage(snapshot.repoPath, commitMsg);
      setCommitMsg("");
      setAmendCommit(false);
      setActiveWorkingFile(null);
      setRiskReport(null);
    }
  };

  const handleScanRisks = async () => {
    if (isDemoMode || scanningRisks) return;
    setScanningRisks(true);
    try {
      const report = await api.scanStagedRisks(snapshot.repoPath);
      setRiskReport(report);
    } catch {
      setRiskReport(null);
    } finally {
      setScanningRisks(false);
    }
  };

  const handleSubmitCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commitMsg.trim() || committing) return;

    // 若暂存区存在文件且非演示模式，且当前尚未展示确认放行，先执行一次防呆体检
    if (!isDemoMode && !amendCommit && (workingStatus?.staged.length ?? 0) > 0 && !riskReport) {
      setScanningRisks(true);
      try {
        const report = await api.scanStagedRisks(snapshot.repoPath);
        setScanningRisks(false);
        if (report.items.length > 0) {
          setRiskReport(report);
          return;
        }
      } catch {
        setScanningRisks(false);
      }
    }

    await executeCommitNow();
  };

  const handleDiscardItem = (path: string, statusCode: string) => {
    setConfirmAction({ kind: "discard", path, statusCode });
  };

  const renderStagedRow = (
    item: WorkingFileItem,
    displayName: string,
    depth: number
  ) => {
    const active =
      activeWorkingFile?.path === item.path && activeWorkingFile.staged;
    return (
      <div
        key={`staged:${item.path}`}
        style={depth > 0 ? { paddingLeft: `${12 + depth * 14}px` } : undefined}
        onClick={() => {
          setActiveWorkingFile({ path: item.path, staged: true });
          void loadWorkingFileDiff(item.path, true);
        }}
        onContextMenu={(e) => {
          const fileName = item.path.split(/[/\\]/).pop() || item.path;
          openMenu(e, [
            { type: "header", id: "sf-hdr", label: fileName },
            {
              id: "sf-unstage",
              label: "取消暂存 (Unstage)",
              icon: <Minus className="w-3.5 h-3.5 text-amber-400" />,
              onSelect: () => unstageFilesAction([item.path], false),
            },
            {
              id: "sf-unstage-all",
              label: "全部取消暂存",
              icon: <Minus className="w-3.5 h-3.5 text-slate-400" />,
              onSelect: () => unstageFilesAction([], true),
            },
            {
              id: "sf-diff",
              label: "查看文件 Diff",
              icon: <Eye className="w-3.5 h-3.5 text-cyan-400" />,
              onSelect: () => {
                setActiveWorkingFile({ path: item.path, staged: true });
                void loadWorkingFileDiff(item.path, true);
              },
            },
            {
              id: "sf-history",
              label: "查看此文件变更历史...",
              icon: <FileClock className="w-3.5 h-3.5 text-cyan-400" />,
              onSelect: () => setHistoryFilePath(item.path),
            },
            { type: "divider", id: "sf-div" },
            {
              id: "sf-copy-path",
              label: "复制文件路径",
              icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
              onSelect: () => copyTextToClipboard(item.path, "已复制文件路径"),
            },
            ...(!isDemoMode
              ? [
                  {
                    id: "sf-open-folder",
                    label: "在资源管理器中显示",
                    icon: <FolderOpen className="w-3.5 h-3.5 text-amber-300" />,
                    onSelect: () => openInFileManagerAction(item.path),
                  },
                  {
                    id: "sf-open-cursor",
                    label: "用 Cursor 打开",
                    icon: <Code2 className="w-3.5 h-3.5 text-sky-400" />,
                    onSelect: () => openInEditorAction("cursor", item.path),
                  },
                ]
              : []),
          ]);
        }}
        className={`group px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer ${
          active ? "bg-[#172336]" : "hover:bg-[#121721]"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono-code text-[10px]">
            {item.statusCode}
          </span>
          <span className="font-mono-code truncate text-slate-200" title={item.path}>
            {displayName}
          </span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void unstageFilesAction([item.path], false);
          }}
          className="p-1 rounded hover:bg-[#233047] text-slate-400 hover:text-amber-300 cursor-pointer"
          title="取消暂存"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const renderUnstagedRow = (
    item: WorkingFileItem,
    displayName: string,
    depth: number
  ) => {
    const active =
      activeWorkingFile?.path === item.path && !activeWorkingFile.staged;
    return (
      <div
        key={`unstaged:${item.path}`}
        style={depth > 0 ? { paddingLeft: `${12 + depth * 14}px` } : undefined}
        onClick={() => {
          setActiveWorkingFile({ path: item.path, staged: false });
          void loadWorkingFileDiff(item.path, false);
        }}
        onContextMenu={(e) => {
          const fileName = item.path.split(/[/\\]/).pop() || item.path;
          const dotIdx = fileName.lastIndexOf(".");
          const extPattern =
            dotIdx > 0 && dotIdx < fileName.length - 1
              ? `*${fileName.slice(dotIdx)}`
              : null;
          openMenu(e, [
            { type: "header", id: "uf-hdr", label: fileName },
            {
              id: "uf-stage",
              label: "暂存此文件 (Stage)",
              icon: <Plus className="w-3.5 h-3.5 text-emerald-400" />,
              onSelect: () => stageFilesAction([item.path], false),
            },
            {
              id: "uf-stage-all",
              label: "全部暂存",
              icon: <Plus className="w-3.5 h-3.5 text-cyan-400" />,
              onSelect: () => stageFilesAction([], true),
            },
            {
              id: "uf-diff",
              label: "查看文件 Diff",
              icon: <Eye className="w-3.5 h-3.5 text-cyan-400" />,
              onSelect: () => {
                setActiveWorkingFile({ path: item.path, staged: false });
                void loadWorkingFileDiff(item.path, false);
              },
            },
            {
              id: "uf-history",
              label: "查看此文件变更历史...",
              icon: <FileClock className="w-3.5 h-3.5 text-cyan-400" />,
              onSelect: () => setHistoryFilePath(item.path),
            },
            { type: "divider", id: "uf-div-ignore" },
            {
              id: "uf-ignore-file",
              label: "加入 .gitignore（忽略此文件）",
              icon: <EyeOff className="w-3.5 h-3.5 text-amber-400" />,
              disabled: isDemoMode,
              onSelect: () => addToGitignoreAction([item.path], false),
            },
            ...(extPattern
              ? [
                  {
                    id: "uf-ignore-ext",
                    label: `加入 .gitignore（忽略所有 ${extPattern}）`,
                    icon: <EyeOff className="w-3.5 h-3.5 text-amber-400" />,
                    disabled: isDemoMode,
                    onSelect: () => addToGitignoreAction([extPattern], false),
                  },
                ]
              : []),
            {
              id: "uf-ignore-local",
              label: "仅本地排除 (.git/info/exclude)",
              icon: <EyeOff className="w-3.5 h-3.5 text-slate-400" />,
              disabled: isDemoMode,
              onSelect: () => addToGitignoreAction([item.path], true),
            },
            { type: "divider", id: "uf-div-1" },
            {
              id: "uf-copy-path",
              label: "复制文件路径",
              icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
              onSelect: () => copyTextToClipboard(item.path, "已复制文件路径"),
            },
            ...(!isDemoMode
              ? [
                  {
                    id: "uf-open-folder",
                    label: "在资源管理器中显示",
                    icon: <FolderOpen className="w-3.5 h-3.5 text-amber-300" />,
                    onSelect: () => openInFileManagerAction(item.path),
                  },
                  {
                    id: "uf-open-cursor",
                    label: "用 Cursor 打开",
                    icon: <Code2 className="w-3.5 h-3.5 text-sky-400" />,
                    onSelect: () => openInEditorAction("cursor", item.path),
                  },
                ]
              : []),
            { type: "divider", id: "uf-div-2" },
            {
              id: "uf-discard",
              label: "丢弃本地改动...",
              icon: <RotateCcw className="w-3.5 h-3.5 text-rose-400" />,
              danger: true,
              onSelect: () => handleDiscardItem(item.path, item.statusCode),
            },
            {
              id: "uf-batch-discard",
              label: "批量勾选丢弃变更...",
              icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
              danger: true,
              onSelect: () => setBatchDiscardOpen(true),
            },
          ]);
        }}
        className={`group px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer ${
          active ? "bg-[#172336]" : "hover:bg-[#121721]"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono-code text-[10px]">
            {item.statusCode}
          </span>
          <span className="font-mono-code truncate text-slate-200" title={item.path}>
            {displayName}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleDiscardItem(item.path, item.statusCode);
            }}
            className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
            title="丢弃此文件本地改动"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void stageFilesAction([item.path], false);
            }}
            className="p-1 rounded hover:bg-[#233047] text-slate-400 hover:text-emerald-300 cursor-pointer"
            title="暂存此文件"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const renderCommitFileRow = (
    f: ChangedFile,
    displayName: string,
    depth: number
  ) => {
    if (!selectedCommitDetail) return null;
    const active = activeCommitFile === f.path;
    return (
      <button
        key={f.path}
        type="button"
        style={depth > 0 ? { paddingLeft: `${12 + depth * 14}px` } : undefined}
        onClick={() => {
          setActiveCommitFile(f.path);
          if (selectedStashRef) {
            void loadStashFileDiff(selectedStashRef, f.path);
          } else {
            void loadCommitFileDiff(selectedCommitDetail.hash, f.path);
          }
        }}
        onContextMenu={(e) => {
          const fileName = f.path.split(/[/\\]/).pop() || f.path;
          openMenu(e, [
            { type: "header", id: "cf-hdr", label: fileName },
            {
              id: "cf-diff",
              label: "查看文件 Diff",
              icon: <Eye className="w-3.5 h-3.5 text-cyan-400" />,
              onSelect: () => {
                setActiveCommitFile(f.path);
                if (selectedStashRef) {
                  void loadStashFileDiff(selectedStashRef, f.path);
                } else {
                  void loadCommitFileDiff(selectedCommitDetail.hash, f.path);
                }
              },
            },
            {
              id: "cf-history",
              label: "查看此文件变更历史...",
              icon: <FileClock className="w-3.5 h-3.5 text-cyan-400" />,
              onSelect: () => setHistoryFilePath(f.path),
            },
            {
              id: "cf-copy-path",
              label: "复制文件路径",
              icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
              onSelect: () => copyTextToClipboard(f.path, "已复制文件路径"),
            },
            ...(!isDemoMode
              ? [
                  {
                    id: "cf-open-folder",
                    label: "在资源管理器中显示",
                    icon: <FolderOpen className="w-3.5 h-3.5 text-amber-300" />,
                    onSelect: () => openInFileManagerAction(f.path),
                  },
                  {
                    id: "cf-open-cursor",
                    label: "用 Cursor 打开",
                    icon: <Code2 className="w-3.5 h-3.5 text-sky-400" />,
                    onSelect: () => openInEditorAction("cursor", f.path),
                  },
                ]
              : []),
          ]);
        }}
        className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
          active
            ? "bg-[#172336] text-slate-100"
            : "hover:bg-[#141B29] text-slate-300"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-4 h-4 rounded flex items-center justify-center text-[10px] font-bold shrink-0 ${
              f.status === "A"
                ? "bg-emerald-500/20 text-emerald-300"
                : f.status === "D"
                ? "bg-rose-500/20 text-rose-300"
                : "bg-amber-500/20 text-amber-300"
            }`}
          >
            {f.status}
          </span>
          <span className="font-mono-code truncate" title={f.path}>
            {displayName}
          </span>
        </div>
        <span className="font-mono-code text-[10px] shrink-0">
          <span className="text-emerald-400">+{f.additions}</span>{" "}
          <span className="text-rose-400">-{f.deletions}</span>
        </span>
      </button>
    );
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const act = confirmAction;
    setConfirmAction(null);
    if (act.kind === "discard") {
      if (act.statusCode === "??") {
        await discardFilesAction([], [act.path]);
      } else {
        await discardFilesAction([act.path], []);
      }
    } else if (act.kind === "resetHard") {
      await resetBranchAction(act.hash, "hard");
    } else if (act.kind === "deleteBranch") {
      await deleteBranchAction(act.branchName, deleteForce, deleteRemoteToo);
    } else if (act.kind === "deleteTag") {
      await deleteTagAction(act.tagName, deleteRemoteToo);
    } else if (act.kind === "dropStash") {
      await dropStashAction(act.refName);
    }
  };

  return (
    <div className="gbs-stage gbs-tree-stage flex-1 min-h-0 flex bg-[#0B0E14] overflow-hidden">
      {/* 左栏：工作区 + 本地分支树 + 远程仓库树 */}
      <aside
        style={{ width: sizes.left }}
        className="gbs-glass-pane shrink-0 bg-[#0F141D] flex flex-col overflow-hidden select-none"
      >
        <div className="p-2.5 border-b border-[#1E2636] space-y-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenChanges}
              className={`flex-1 min-w-0 px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                panelMode === "changes"
                  ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-200"
                  : "bg-[#121721] hover:bg-[#171F2E] border-[#1E2636] text-slate-200"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <FileEdit className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="truncate">工作区改动 / 提交</span>
              </span>
              {totalDirty > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/35 shrink-0">
                  {totalDirty}
                </span>
              )}
            </button>

            <button
              type="button"
              disabled={isDemoMode}
              onClick={openCreateStashModal}
              className="h-[34px] px-2 rounded-lg border border-[#1E2636] bg-[#121721] hover:bg-[#171F2E] disabled:opacity-40 text-cyan-300 flex items-center justify-center shrink-0 cursor-pointer"
              title="将当前工作区改动存入 Stash 贮藏区"
            >
              <Archive className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={treeSearch}
              onChange={(e) => setTreeSearch(e.target.value)}
              placeholder="过滤分支 / 标签 / 贮藏..."
              className="w-full rounded-lg bg-[#0B0E14] border border-[#1E2636] pl-8 pr-7 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
            />
            {treeSearch && (
              <button
                type="button"
                onClick={() => setTreeSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                title="清空过滤"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-auto p-2 space-y-3 text-xs">
          {/* 本地分支树 */}
          <div className="space-y-1">
            <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              <button
                type="button"
                onClick={() => toggleGroup("section:local")}
                className="flex items-center gap-1.5 hover:text-slate-200 cursor-pointer"
              >
                {collapsedGroups["section:local"] && !treeQuery ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <FolderGit className="w-3.5 h-3.5 text-emerald-400" />
                <span>本地分支 ({localBranches.length})</span>
              </button>

              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={isDemoMode}
                  onClick={openCleanBranchesModal}
                  className="p-0.5 rounded hover:bg-[#1E2738] disabled:opacity-40 text-slate-400 hover:text-rose-300 cursor-pointer"
                  title="扫描并清理已合入或远端已删除的陈旧分支"
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={openCreateBranchModal}
                  className="p-0.5 rounded hover:bg-[#1E2738] text-cyan-400 cursor-pointer"
                  title="新建本地分支"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {(!collapsedGroups["section:local"] || !!treeQuery) &&
              localGrouped.map((group) => {
                const groupKey = `local:${group.role}`;
                const collapsed = !treeQuery && !!collapsedGroups[groupKey];
                return (
                  <div key={groupKey} className="space-y-0.5 pl-1">
                    <button
                      type="button"
                      onClick={() => toggleGroup(groupKey)}
                      className="w-full px-2 py-1 flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        {collapsed ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: group.meta.accentColor }}
                        />
                        <span>{group.meta.label}</span>
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {group.items.length}
                      </span>
                    </button>

                    {!collapsed &&
                      group.items.map((b) => {
                        const isSelected =
                          panelMode === "history" &&
                          selectedBranch?.name === b.name;
                        const upAhead = b.upstreamAhead ?? 0;
                        const upBehind = b.upstreamBehind ?? 0;

                        return (
                          <div
                            key={b.name}
                            onClick={() => focusBranchInGraph(b)}
                            onDoubleClick={() => {
                              if (!b.isCurrent) void checkoutBranchAction(b.name);
                            }}
                            onContextMenu={(e) => {
                              const hasRemote =
                                (snapshot.remotes?.length ?? 0) > 0 ||
                                Boolean(snapshot.remoteUrl);
                              openMenu(e, [
                                { type: "header", id: "lb-hdr", label: b.name },
                                ...(!b.isCurrent
                                  ? [
                                      {
                                        id: "lb-checkout",
                                        label: "切换到此分支 (Checkout)",
                                        icon: (
                                          <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />
                                        ),
                                        onSelect: () => checkoutBranchAction(b.name),
                                      },
                                    ]
                                  : []),
                                ...(!b.isCurrent && b.role !== "integration"
                                  ? [
                                      {
                                        id: "lb-merge",
                                        label: `合入到当前分支 (${snapshot.currentBranch})`,
                                        icon: (
                                          <GitMerge className="w-3.5 h-3.5 text-cyan-400" />
                                        ),
                                        onSelect: () =>
                                          triggerMergePreview(
                                            b.name,
                                            snapshot.currentBranch
                                          ),
                                      },
                                    ]
                                  : []),
                                ...(b.isCurrent && hasRemote
                                  ? [
                                      {
                                        id: "lb-pull",
                                        label: "拉取更新 (Pull)...",
                                        icon: (
                                          <ArrowDownToLine className="w-3.5 h-3.5 text-cyan-400" />
                                        ),
                                        disabled: isDemoMode,
                                        onSelect: () => openPullModal(),
                                      },
                                      {
                                        id: "lb-push",
                                        label: "推送到远端 (Push)",
                                        icon: (
                                          <ArrowUpFromLine className="w-3.5 h-3.5 text-emerald-400" />
                                        ),
                                        disabled: isDemoMode,
                                        onSelect: () => pushBranch(b.name),
                                      },
                                    ]
                                  : []),
                                ...(!b.isCurrent && hasRemote && !isDemoMode
                                  ? [
                                      {
                                        id: "lb-push-other",
                                        label: "推送到远端 (Push)",
                                        icon: (
                                          <ArrowUpFromLine className="w-3.5 h-3.5 text-emerald-400" />
                                        ),
                                        onSelect: () => pushBranch(b.name),
                                      },
                                    ]
                                  : []),
                                ...(b.role !== "integration"
                                  ? [
                                      {
                                        id: "lb-new-from",
                                        label: "基于此分支新建分支...",
                                        icon: (
                                          <GitBranchPlus className="w-3.5 h-3.5 text-sky-400" />
                                        ),
                                        onSelect: () => openCreateBranchModal(b.name),
                                      },
                                    ]
                                  : []),
                                {
                                  id: "lb-graph-only",
                                  label: "在图谱中仅看此分支",
                                  icon: (
                                    <Filter className="w-3.5 h-3.5 text-violet-400" />
                                  ),
                                  onSelect: () => {
                                    setPanelMode("history");
                                    void selectBranch(b);
                                    void loadCommitGraph({
                                      scope: "branch",
                                      branchOverride: b.name,
                                    });
                                  },
                                },
                                { type: "divider", id: "lb-div-1" },
                                {
                                  id: "lb-copy-name",
                                  label: "复制分支名称",
                                  icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
                                  onSelect: () =>
                                    copyTextToClipboard(
                                      b.name,
                                      `已复制分支名: ${b.name}`
                                    ),
                                },
                                ...(b.commitHash
                                  ? [
                                      {
                                        id: "lb-copy-hash",
                                        label: "复制最新 Commit Hash",
                                        icon: (
                                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                                        ),
                                        onSelect: () =>
                                          copyTextToClipboard(
                                            b.commitHash.slice(0, 12),
                                            "已复制提交 Hash"
                                          ),
                                      },
                                    ]
                                  : []),
                                ...(!b.isCurrent && !b.isProtected
                                  ? [
                                      { type: "divider" as const, id: "lb-div-2" },
                                      {
                                        id: "lb-delete",
                                        label: "删除分支...",
                                        icon: (
                                          <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                                        ),
                                        danger: true,
                                        onSelect: () => {
                                          setDeleteForce(false);
                                          setDeleteRemoteToo(false);
                                          setConfirmAction({
                                            kind: "deleteBranch",
                                            branchName: b.name,
                                            hasRemote: b.hasRemote,
                                          });
                                        },
                                      },
                                    ]
                                  : []),
                              ]);
                            }}
                            className={`group pl-5 pr-1.5 py-1.5 rounded-md flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                              isSelected
                                ? "bg-[#192438] text-cyan-200 border border-cyan-500/35"
                                : "hover:bg-[#141B29] text-slate-300 border border-transparent"
                            }`}
                            title={
                              b.upstreamName
                                ? `跟踪 ${b.upstreamName} · 单击定位提交，双击切换`
                                : "本地分支（未跟踪远端）· 单击定位提交，双击切换"
                            }
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <GitBranch
                                className="w-3.5 h-3.5 shrink-0"
                                style={{ color: group.meta.accentColor }}
                              />
                              <span className="font-mono-code truncate">
                                {b.shortName}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {upAhead > 0 && (
                                <span
                                  className="px-1 rounded bg-emerald-500/15 text-emerald-300 font-mono-code text-[10px]"
                                  title={`有 ${upAhead} 个提交待推送`}
                                >
                                  ↑{upAhead}
                                </span>
                              )}
                              {upBehind > 0 && (
                                <span
                                  className="px-1 rounded bg-amber-500/15 text-amber-300 font-mono-code text-[10px]"
                                  title={`落后远端 ${upBehind} 个提交`}
                                >
                                  ↓{upBehind}
                                </span>
                              )}
                              {snapshot.remoteUrl && !b.hasRemote && (
                                <span className="px-1 rounded bg-amber-500/15 text-amber-300 text-[9px]">
                                  未推
                                </span>
                              )}
                              {b.isCurrent && (
                                <span className="px-1 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                                  HEAD
                                </span>
                              )}

                              {!b.isCurrent && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void checkoutBranchAction(b.name);
                                  }}
                                  className="hidden group-hover:inline-flex p-0.5 rounded hover:bg-[#233047] text-emerald-400 cursor-pointer"
                                  title="切换到此分支 (Checkout)"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                              )}
                              {!b.isCurrent && !b.isProtected && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDeleteForce(false);
                                    setDeleteRemoteToo(false);
                                    setConfirmAction({
                                      kind: "deleteBranch",
                                      branchName: b.name,
                                      hasRemote: b.hasRemote,
                                    });
                                  }}
                                  className="hidden group-hover:inline-flex p-0.5 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                                  title="删除本地分支"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                );
              })}
          </div>

          {/* 远程仓库树 */}
          <div className="space-y-1 pt-2 border-t border-[#1A2130]">
            <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              <button
                type="button"
                onClick={() => toggleGroup("section:remotes")}
                className="flex items-center gap-1.5 hover:text-slate-200 cursor-pointer"
              >
                {collapsedGroups["section:remotes"] ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <Globe className="w-3.5 h-3.5 text-sky-400" />
                <span>远程仓库 ({snapshot.remoteBranches?.length ?? 0})</span>
              </button>

              <button
                type="button"
                disabled={
                  fetchingRemote ||
                  !((snapshot.remotes?.length ?? 0) > 0 || Boolean(snapshot.remoteUrl)) ||
                  isDemoMode
                }
                onClick={() => void fetchAllRemote()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-[10px] text-sky-300 normal-case font-medium cursor-pointer"
                title="执行 git fetch --all --prune 同步远端引用"
              >
                <CloudDownload
                  className={`w-3 h-3 ${fetchingRemote ? "animate-pulse" : ""}`}
                />
                <span>Fetch</span>
              </button>
            </div>

            {!collapsedGroups["section:remotes"] &&
              (remotesGrouped.length === 0 ? (
                <div className="px-4 py-2 text-[11px] text-slate-500">
                  尚未关联远端仓库
                </div>
              ) : (
                remotesGrouped.map((remote) => {
                  const rKey = `remote:${remote.name}`;
                  const collapsed = !!collapsedGroups[rKey];
                  return (
                    <div key={rKey} className="space-y-0.5 pl-1">
                      <button
                        type="button"
                        onClick={() => toggleGroup(rKey)}
                        className="w-full px-2 py-1 flex items-center justify-between text-[11px] text-slate-300 hover:text-white cursor-pointer"
                        title={remote.url}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {collapsed ? (
                            <ChevronRight className="w-3 h-3 shrink-0" />
                          ) : (
                            <ChevronDown className="w-3 h-3 shrink-0" />
                          )}
                          <Cloud className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span className="font-mono-code font-semibold truncate">
                            {remote.name}
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {remote.branches.length}
                        </span>
                      </button>

                      {!collapsed &&
                        remote.branches.map((rb) => {
                          const isSelected =
                            panelMode === "history" &&
                            selectedBranch?.name === rb.name;
                          const roleMeta = getRoleMeta(rb.role);
                          return (
                            <div
                              key={rb.name}
                              onClick={() =>
                                focusBranchInGraph(remoteBranchToBranchInfo(rb))
                              }
                              onDoubleClick={() =>
                                void checkoutBranchAction(rb.name)
                              }
                              onContextMenu={(e) => {
                                openMenu(e, [
                                  { type: "header", id: "rb-hdr", label: rb.name },
                                  {
                                    id: "rb-checkout",
                                    label: "检出到本地分支 (Checkout)",
                                    icon: (
                                      <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />
                                    ),
                                    onSelect: () => checkoutBranchAction(rb.name),
                                  },
                                  {
                                    id: "rb-pull",
                                    label: "拉取到当前分支 (Pull)...",
                                    icon: (
                                      <ArrowDownToLine className="w-3.5 h-3.5 text-cyan-400" />
                                    ),
                                    disabled: isDemoMode,
                                    onSelect: () =>
                                      openPullModal({
                                        remote: rb.remoteName,
                                        branch: rb.shortName,
                                      }),
                                  },
                                  ...(rb.role !== "integration"
                                    ? [
                                        {
                                          id: "rb-merge",
                                          label: `合入到当前分支 (${snapshot.currentBranch})`,
                                          icon: (
                                            <GitMerge className="w-3.5 h-3.5 text-cyan-400" />
                                          ),
                                          onSelect: () =>
                                            triggerMergePreview(
                                              rb.name,
                                              snapshot.currentBranch
                                            ),
                                        },
                                      ]
                                    : []),
                                  {
                                    id: "rb-locate",
                                    label: "在图谱中定位",
                                    icon: (
                                      <Eye className="w-3.5 h-3.5 text-violet-400" />
                                    ),
                                    onSelect: () =>
                                      focusBranchInGraph(
                                        remoteBranchToBranchInfo(rb)
                                      ),
                                  },
                                  { type: "divider", id: "rb-div" },
                                  {
                                    id: "rb-copy-full",
                                    label: "复制远端分支名",
                                    icon: (
                                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                                    ),
                                    onSelect: () =>
                                      copyTextToClipboard(
                                        rb.name,
                                        `已复制远端分支名: ${rb.name}`
                                      ),
                                  },
                                  {
                                    id: "rb-copy-short",
                                    label: "复制短分支名",
                                    icon: (
                                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                                    ),
                                    onSelect: () =>
                                      copyTextToClipboard(
                                        rb.shortName,
                                        `已复制分支名: ${rb.shortName}`
                                      ),
                                  },
                                ]);
                              }}
                              className={`group pl-6 pr-1.5 py-1.5 rounded-md flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                                isSelected
                                  ? "bg-[#192438] text-cyan-200 border border-cyan-500/35"
                                  : "hover:bg-[#141B29] text-slate-400 hover:text-slate-200 border border-transparent"
                              }`}
                              title={`${rb.name} · 单击定位提交，双击检出本地`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: roleMeta.accentColor }}
                                />
                                <span className="font-mono-code truncate">
                                  {rb.shortName}
                                </span>
                              </div>

                              <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPullModal({
                                      remote: rb.remoteName,
                                      branch: rb.shortName,
                                    });
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[10px] cursor-pointer"
                                  title={`打开 Pull 弹窗，从 ${rb.name} 拉取到当前分支`}
                                >
                                  拉取
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void triggerMergePreview(
                                      rb.name,
                                      snapshot.currentBranch
                                    );
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-[#1E2738] hover:bg-[#2A3750] text-cyan-300 text-[10px] cursor-pointer"
                                >
                                  合入
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void checkoutBranchAction(rb.name);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-[10px] cursor-pointer"
                                >
                                  检出
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  );
                })
              ))}
          </div>

          {/* 标签 (Tags) */}
          <div className="space-y-1 pt-2 border-t border-[#1A2130]">
            <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              <button
                type="button"
                onClick={() => toggleGroup("section:tags")}
                className="flex items-center gap-1.5 hover:text-slate-200 cursor-pointer"
              >
                {collapsedGroups["section:tags"] && !treeQuery ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <Tag className="w-3.5 h-3.5 text-amber-400" />
                <span>标签 ({filteredTags.length})</span>
              </button>

              <button
                type="button"
                disabled={isDemoMode}
                onClick={() => openCreateTagModal()}
                className="p-0.5 rounded hover:bg-[#1E2738] disabled:opacity-40 text-amber-300 cursor-pointer"
                title="基于当前分支或选中提交新建标签"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {(!collapsedGroups["section:tags"] || !!treeQuery) &&
              (filteredTags.length === 0 ? (
                <div className="px-4 py-1.5 text-[11px] text-slate-500">
                  {treeQuery ? "无匹配标签" : "暂无 Git 标签"}
                </div>
              ) : (
                filteredTags.map((t) => {
                  const hasRemote =
                    (snapshot.remotes?.length ?? 0) > 0 ||
                    Boolean(snapshot.remoteUrl);
                  return (
                    <div
                      key={t.name}
                      onClick={() => {
                        setPanelMode("history");
                        void loadCommitDetail(t.targetHash);
                      }}
                      onContextMenu={(e) => {
                        openMenu(e, [
                          { type: "header", id: "tag-hdr", label: t.name },
                          {
                            id: "tag-locate",
                            label: "查看指向的提交详情",
                            icon: <Eye className="w-3.5 h-3.5 text-cyan-400" />,
                            onSelect: () => {
                              setPanelMode("history");
                              void loadCommitDetail(t.targetHash);
                            },
                          },
                          ...(hasRemote
                            ? [
                                {
                                  id: "tag-push",
                                  label: "推送标签到远端",
                                  icon: (
                                    <Upload className="w-3.5 h-3.5 text-emerald-400" />
                                  ),
                                  disabled: isDemoMode,
                                  onSelect: () => pushTagAction(t.name),
                                },
                              ]
                            : []),
                          {
                            id: "tag-new-branch",
                            label: "基于此标签新建分支...",
                            icon: (
                              <GitBranchPlus className="w-3.5 h-3.5 text-sky-400" />
                            ),
                            onSelect: () => openCreateBranchModal(t.name),
                          },
                          { type: "divider", id: "tag-div-1" },
                          {
                            id: "tag-copy-name",
                            label: "复制标签名称",
                            icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
                            onSelect: () =>
                              copyTextToClipboard(
                                t.name,
                                `已复制标签名: ${t.name}`
                              ),
                          },
                          {
                            id: "tag-copy-hash",
                            label: `复制目标 Hash (${t.shortHash})`,
                            icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
                            onSelect: () =>
                              copyTextToClipboard(
                                t.targetHash,
                                "已复制目标 Commit Hash"
                              ),
                          },
                          { type: "divider", id: "tag-div-2" },
                          {
                            id: "tag-delete",
                            label: "删除标签...",
                            icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                            danger: true,
                            disabled: isDemoMode,
                            onSelect: () => {
                              setDeleteRemoteToo(false);
                              setConfirmAction({
                                kind: "deleteTag",
                                tagName: t.name,
                                hasRemote,
                              });
                            },
                          },
                        ]);
                      }}
                      className="group pl-5 pr-2 py-1.5 rounded-md flex items-center justify-between gap-1.5 hover:bg-[#141B29] text-slate-300 cursor-pointer transition-colors"
                      title={t.message ? `${t.name} · ${t.message}` : t.name}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Tag className="w-3 h-3 text-amber-400 shrink-0" />
                        <span className="font-mono-code truncate">{t.name}</span>
                      </span>
                      <span className="text-[10px] font-mono-code text-slate-500 shrink-0">
                        {t.shortHash}
                      </span>
                    </div>
                  );
                })
              ))}
          </div>

          {/* 贮藏区 (Stashes) */}
          <div className="space-y-1 pt-2 border-t border-[#1A2130]">
            <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              <button
                type="button"
                onClick={() => toggleGroup("section:stashes")}
                className="flex items-center gap-1.5 hover:text-slate-200 cursor-pointer"
              >
                {collapsedGroups["section:stashes"] && !treeQuery ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <Archive className="w-3.5 h-3.5 text-violet-400" />
                <span>贮藏区 ({filteredStashes.length})</span>
              </button>

              <button
                type="button"
                disabled={isDemoMode}
                onClick={openCreateStashModal}
                className="p-0.5 rounded hover:bg-[#1E2738] disabled:opacity-40 text-violet-300 cursor-pointer"
                title="贮藏当前工作区改动"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {(!collapsedGroups["section:stashes"] || !!treeQuery) &&
              (filteredStashes.length === 0 ? (
                <div className="px-4 py-1.5 text-[11px] text-slate-500">
                  {treeQuery ? "无匹配贮藏记录" : "暂无 Stash 贮藏记录"}
                </div>
              ) : (
                filteredStashes.map((st) => {
                  const isStashSelected =
                    panelMode === "history" && selectedStashRef === st.refName;
                  return (
                    <div
                      key={st.refName}
                      onClick={() => {
                        setPanelMode("history");
                        void loadStashDetail(st.refName);
                      }}
                      onContextMenu={(e) => {
                        openMenu(e, [
                          {
                            type: "header",
                            id: "st-hdr",
                            label: `${st.refName} · ${st.branch}`,
                          },
                          {
                            id: "st-view",
                            label: "查看贮藏改动与 Diff",
                            icon: <Eye className="w-3.5 h-3.5 text-cyan-400" />,
                            onSelect: () => {
                              setPanelMode("history");
                              void loadStashDetail(st.refName);
                            },
                          },
                          { type: "divider", id: "st-div-1" },
                          {
                            id: "st-apply",
                            label: "应用并保留 (Apply)",
                            icon: (
                              <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-400" />
                            ),
                            disabled: isDemoMode,
                            onSelect: () => applyStashAction(st.refName, false),
                          },
                          {
                            id: "st-pop",
                            label: "弹出并删除 (Pop)",
                            icon: (
                              <ArrowUpFromLine className="w-3.5 h-3.5 text-cyan-400" />
                            ),
                            disabled: isDemoMode,
                            onSelect: () => applyStashAction(st.refName, true),
                          },
                          { type: "divider", id: "st-div-2" },
                          {
                            id: "st-copy",
                            label: "复制 Stash 引用",
                            icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
                            onSelect: () =>
                              copyTextToClipboard(
                                st.refName,
                                `已复制 ${st.refName}`
                              ),
                          },
                          {
                            id: "st-drop",
                            label: "删除贮藏记录 (Drop)...",
                            icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                            danger: true,
                            disabled: isDemoMode,
                            onSelect: () =>
                              setConfirmAction({
                                kind: "dropStash",
                                refName: st.refName,
                                message: st.message,
                              }),
                          },
                        ]);
                      }}
                      className={`group pl-5 pr-2 py-1.5 rounded-md flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                        isStashSelected
                          ? "bg-[#192438] text-cyan-200 border border-cyan-500/35"
                          : "hover:bg-[#141B29] text-slate-300 border border-transparent"
                      }`}
                      title={`${st.refName} (${st.branch}) · ${st.message}`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Archive className="w-3 h-3 text-violet-400 shrink-0" />
                        <span className="truncate">{st.message}</span>
                      </span>
                      <span className="text-[10px] font-mono-code text-slate-500 shrink-0">
                        #{st.index}
                      </span>
                    </div>
                  );
                })
              ))}
          </div>
        </div>
      </aside>

      <VerticalResizeHandle
        active={draggingKey === "left"}
        onMouseDown={(e) => startResize("left", "x", e)}
      />

      {/* 右侧主区 */}
      {panelMode === "changes" ? (
        <div className="gbs-stage gbs-tree-stack flex-1 min-w-0 flex overflow-hidden">
          <div
            style={{ width: sizes.middle }}
            className="gbs-glass-pane shrink-0 bg-[#0B0E14] flex flex-col overflow-hidden"
          >
            {/* 已暂存区 */}
            <div className="flex-1 min-h-0 flex flex-col border-b border-[#1E2636]">
              <div className="px-3.5 py-2 bg-[#121721] border-b border-[#1E2636] flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-emerald-300">
                    已暂存的改动 ({workingStatus?.staged.length ?? 0})
                  </span>
                  <button
                    type="button"
                    onClick={toggleFileViewMode}
                    className="p-1 rounded hover:bg-[#1E2636] text-slate-400 hover:text-cyan-300 cursor-pointer"
                    title={
                      fileViewMode === "tree"
                        ? "切换为平铺列表"
                        : "切换为目录树视图"
                    }
                  >
                    {fileViewMode === "tree" ? (
                      <FolderTree className="w-3.5 h-3.5 text-cyan-400" />
                    ) : (
                      <List className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                {(workingStatus?.staged.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => void unstageFilesAction([], true)}
                    className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    全部取消暂存
                  </button>
                )}
              </div>
              <div className="flex-1 overflow-auto divide-y divide-[#141A24] text-xs">
                {loadingWorkingStatus ? (
                  <div className="p-6 text-center text-slate-500">
                    正在扫描工作区...
                  </div>
                ) : (workingStatus?.staged.length ?? 0) === 0 ? (
                  <div className="p-6 text-center text-slate-500">
                    暂存区为空，请在下方点击「+」或「全部暂存」
                  </div>
                ) : fileViewMode === "tree" ? (
                  <FileTreeList
                    items={workingStatus!.staged}
                    getPath={(i) => i.path}
                    renderFileRow={renderStagedRow}
                    renderFolderActions={(folderItems) => (
                      <button
                        type="button"
                        onClick={() =>
                          void unstageFilesAction(
                            folderItems.map((i) => i.path),
                            false
                          )
                        }
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[#233047] text-slate-400 hover:text-amber-300 cursor-pointer"
                        title="取消暂存整个目录"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                    )}
                  />
                ) : (
                  workingStatus!.staged.map((item) =>
                    renderStagedRow(item, item.path, 0)
                  )
                )}
              </div>
            </div>

            {/* 未暂存区 */}
            <div className="flex-1 min-h-0 flex flex-col border-b border-[#1E2636]">
              <div className="px-3.5 py-2 bg-[#121721] border-b border-[#1E2636] flex items-center justify-between text-xs">
                <span className="font-medium text-amber-300">
                  未暂存的改动 ({workingStatus?.unstaged.length ?? 0})
                </span>
                {(workingStatus?.unstaged.length ?? 0) > 0 && (
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setBatchDiscardOpen(true)}
                      className="inline-flex items-center gap-1 text-[11px] text-rose-300 hover:text-rose-200 hover:underline cursor-pointer"
                      title="勾选并批量丢弃未暂存的本地变更"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>批量丢弃</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void stageFilesAction([], true)}
                      className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                    >
                      全部暂存 (git add -A)
                    </button>
                  </div>
                )}
              </div>
              <div className="flex-1 overflow-auto divide-y divide-[#141A24] text-xs">
                {(workingStatus?.unstaged.length ?? 0) === 0 ? (
                  <div className="p-6 text-center text-slate-500">
                    工作区干净，没有未暂存文件
                  </div>
                ) : fileViewMode === "tree" ? (
                  <FileTreeList
                    items={workingStatus!.unstaged}
                    getPath={(i) => i.path}
                    renderFileRow={renderUnstagedRow}
                    renderFolderActions={(folderItems) => (
                      <button
                        type="button"
                        onClick={() =>
                          void stageFilesAction(
                            folderItems.map((i) => i.path),
                            false
                          )
                        }
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[#233047] text-slate-400 hover:text-emerald-300 cursor-pointer"
                        title="暂存整个目录"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    )}
                  />
                ) : (
                  workingStatus!.unstaged.map((item) =>
                    renderUnstagedRow(item, item.path, 0)
                  )
                )}
              </div>
            </div>

            {/* Commit 表单区 */}
            <form
              onSubmit={handleSubmitCommit}
              className="p-3.5 bg-[#0F141D] space-y-2 text-xs shrink-0"
            >
              {/* 规范前缀条 & 智能草稿 / 防呆体检 */}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  {COMMIT_PREFIXES.map((p) => (
                    <button
                      key={p.type}
                      type="button"
                      onClick={() => handleApplyPrefix(p.type)}
                      title={`插入规范前缀 ${p.type}: (${p.desc})`}
                      className="px-1.5 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[10px] font-mono-code text-cyan-300 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={(workingStatus?.staged.length ?? 0) === 0}
                    onClick={handleGenerateDraftMessage}
                    title="根据暂存区改动自动生成结构化提交说明草稿"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-[10px] text-violet-300 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>草稿</span>
                  </button>
                  {!isDemoMode && (
                    <button
                      type="button"
                      disabled={
                        scanningRisks || (workingStatus?.staged.length ?? 0) === 0
                      }
                      onClick={() => void handleScanRisks()}
                      title="扫描暂存区大文件、敏感文件与 console.log / debugger"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-[10px] text-emerald-300 cursor-pointer"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      <span>{scanningRisks ? "体检中" : "体检"}</span>
                    </button>
                  )}
                </div>
              </div>

              {riskReport && (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-300 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {riskReport.items.length === 0
                        ? `防呆体检通过（已扫描 ${riskReport.scannedFiles} 个暂存文件，未发现明显风险）`
                        : `发现 ${riskReport.items.length} 项提交前风险提示`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRiskReport(null)}
                      className="text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {riskReport.items.length > 0 && (
                    <>
                      <div className="max-h-24 overflow-auto space-y-1 pr-1">
                        {riskReport.items.map((it, idx) => (
                          <div
                            key={`${it.path}:${idx}`}
                            className="flex items-center justify-between gap-2 rounded bg-[#0B0E14] border border-[#1E2636] px-2 py-1"
                          >
                            <div className="min-w-0">
                              <div className="font-mono-code text-[10px] text-rose-300 truncate">
                                {it.path}
                              </div>
                              <div className="text-[10px] text-slate-300">
                                {it.message}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                void unstageFilesAction([it.path], false);
                                setRiskReport((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.filter(
                                          (x) => x.path !== it.path
                                        ),
                                      }
                                    : null
                                );
                              }}
                              className="px-1.5 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[10px] text-amber-300 shrink-0 cursor-pointer"
                            >
                              撤出暂存
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-end gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void executeCommitNow()}
                          disabled={committing || !commitMsg.trim()}
                          className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-[10px] cursor-pointer"
                        >
                          已知晓，仍继续提交
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              <textarea
                rows={3}
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                placeholder={`输入提交说明到 ${snapshot.currentBranch}`}
                className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] p-2.5 text-slate-100 focus:outline-none focus:border-cyan-500 resize-none"
              />
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={amendCommit}
                    onChange={(e) => setAmendCommit(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>修正上次 (--amend)</span>
                </label>

                {snapshot.remoteUrl && (
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pushAfterCommit}
                      onChange={(e) => setPushAfterCommit(e.target.checked)}
                      className="accent-cyan-500"
                    />
                    <span>提交后立即 Push</span>
                  </label>
                )}
              </div>

              <button
                type="submit"
                disabled={
                  committing ||
                  !commitMsg.trim() ||
                  (!amendCommit && (workingStatus?.staged.length ?? 0) === 0)
                }
                className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                {committing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>提交到 {snapshot.currentBranch}</span>
              </button>
            </form>
          </div>

          <VerticalResizeHandle
            active={draggingKey === "middle"}
            onMouseDown={(e) => startResize("middle", "x", e)}
          />

          <div className="gbs-glass-pane flex-1 min-w-0 flex overflow-hidden">
            <DiffViewer
              fileDiff={selectedFileDiff}
              loading={loadingFileDiff}
              emptyHint="点击左侧已暂存或未暂存文件，查看当前代码改动 Diff 与完整文件内容"
              hunkActions={
                activeWorkingFile
                  ? {
                      mode: activeWorkingFile.staged ? "staged" : "unstaged",
                      busy: hunkBusy,
                      onStageHunk: async (patchText) => {
                        setHunkBusy(true);
                        await applyHunkAction(
                          patchText,
                          "stage",
                          activeWorkingFile.path
                        );
                        setHunkBusy(false);
                      },
                      onUnstageHunk: async (patchText) => {
                        setHunkBusy(true);
                        await applyHunkAction(
                          patchText,
                          "unstage",
                          activeWorkingFile.path
                        );
                        setHunkBusy(false);
                      },
                      onDiscardHunk: async (patchText) => {
                        setHunkBusy(true);
                        await applyHunkAction(
                          patchText,
                          "discard",
                          activeWorkingFile.path
                        );
                        setHunkBusy(false);
                      },
                    }
                  : undefined
              }
            />
          </div>
        </div>
      ) : (
        /* 经典 SourceTree 右侧上下结构：上全宽 DAG 拓扑图谱表，下 Commit 明细/改动文件/Diff */
        <div className="gbs-stage gbs-tree-stack flex-1 min-w-0 flex flex-col bg-[#0B0E14] overflow-hidden">
          <div
            style={{ height: sizes.graphHeight }}
            className="gbs-glass-pane shrink-0 flex flex-col min-h-0 overflow-hidden"
          >
            <CommitGraphPanel
              onRequestHardReset={(commit) =>
                setConfirmAction({
                  kind: "resetHard",
                  hash: commit.hash,
                  subject: commit.subject,
                })
              }
            />
          </div>

          <HorizontalResizeHandle
            active={draggingKey === "graphHeight"}
            onMouseDown={(e) => startResize("graphHeight", "y", e)}
          />

          <div className="gbs-glass-pane flex-1 min-h-0 flex flex-col bg-[#0B0E14] overflow-hidden">
            {loadingCommitDetail ? (
              <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                <span>正在读取提交明细与改动文件...</span>
              </div>
            ) : !selectedCommitDetail ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
                <GitCommitHorizontal className="w-8 h-8 text-slate-600" />
                <span>请在上方图谱选择一条提交记录，查看改动文件与代码差异</span>
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 border-b border-[#1E2636] bg-[#121721] shrink-0">
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {selectedStashRef && (
                          <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/35 font-mono-code text-[10px] shrink-0">
                            {selectedStashRef}
                          </span>
                        )}
                        <div className="text-xs font-semibold text-slate-100 break-words">
                          {parseTextWithIssueLinks(
                            selectedCommitDetail.subject,
                            loadIssueLinkRules(),
                            snapshot.remoteUrl
                          ).map((seg, i) =>
                            seg.url ? (
                              <button
                                key={i}
                                type="button"
                                onClick={() => void api.openExternalUrl(seg.url!)}
                                className="text-cyan-300 hover:underline font-mono-code cursor-pointer"
                                title={`打开关联单号: ${seg.url}`}
                              >
                                {seg.text}
                              </button>
                            ) : (
                              <span key={i}>{seg.text}</span>
                            )
                          )}
                        </div>
                      </div>
                      {selectedCommitDetail.body &&
                        (() => {
                          const bodyText = selectedCommitDetail.body.trim();
                          if (!bodyText) return null;
                          const bodyLines = bodyText.split(/\r?\n/);
                          const isLongCommitBody =
                            bodyLines.length > 2 || bodyText.length > 120;
                          return (
                            <div className="mt-1 space-y-1">
                              <pre
                                className={`text-[11px] text-slate-400 whitespace-pre-wrap font-sans leading-relaxed ${
                                  isLongCommitBody && !commitBodyExpanded
                                    ? "line-clamp-2 max-h-[38px] overflow-hidden"
                                    : isLongCommitBody
                                    ? "max-h-[180px] overflow-y-auto rounded-lg border border-[#1E2636] bg-[#0B0E14] px-2.5 py-2 pr-2"
                                    : ""
                                }`}
                              >
                                {bodyText}
                              </pre>
                              {isLongCommitBody && (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCommitBodyExpanded((v) => !v)
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[11px] text-cyan-300 cursor-pointer"
                                  >
                                    {commitBodyExpanded ? (
                                      <>
                                        <ChevronUp className="w-3 h-3" />
                                        <span>收起提交说明</span>
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDown className="w-3 h-3" />
                                        <span>
                                          展开全部说明（共 {bodyLines.length} 行）
                                        </span>
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyTextToClipboard(
                                        `${selectedCommitDetail.subject}\n\n${bodyText}`,
                                        "已复制完整提交说明"
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[11px] text-slate-300 cursor-pointer"
                                  >
                                    <Copy className="w-3 h-3" />
                                    <span>复制说明</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-400">
                        <span>
                          {selectedCommitDetail.author} &lt;
                          {selectedCommitDetail.email}&gt;
                        </span>
                        <span>{formatDateTime(selectedCommitDetail.timestamp)}</span>
                        <span className="font-mono-code text-cyan-300">
                          {selectedCommitDetail.hash.slice(0, 12)}
                        </span>
                      </div>
                    </div>

                    {selectedStashRef ? (
                      <div className="flex items-center gap-1.5 shrink-0 text-xs">
                        <button
                          type="button"
                          disabled={isDemoMode}
                          onClick={() =>
                            void applyStashAction(selectedStashRef, false)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-500/35 text-emerald-200 cursor-pointer whitespace-nowrap"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" />
                          <span>Apply 应用</span>
                        </button>
                        <button
                          type="button"
                          disabled={isDemoMode}
                          onClick={() =>
                            void applyStashAction(selectedStashRef, true)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 disabled:opacity-40 border border-cyan-500/35 text-cyan-200 cursor-pointer whitespace-nowrap"
                        >
                          <ArrowUpFromLine className="w-3.5 h-3.5" />
                          <span>Pop 弹出</span>
                        </button>
                        <button
                          type="button"
                          disabled={isDemoMode}
                          onClick={() =>
                            setConfirmAction({
                              kind: "dropStash",
                              refName: selectedStashRef,
                              message: selectedCommitDetail.subject,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 border border-rose-500/35 text-rose-200 cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Drop</span>
                        </button>
                      </div>
                    ) : (
                    <div className="flex items-center gap-1.5 shrink-0 relative text-xs">
                      <button
                        type="button"
                        disabled={isDemoMode}
                        onClick={() =>
                          openCreateTagModal(selectedCommitDetail.hash)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-amber-200 cursor-pointer whitespace-nowrap"
                        title="在此提交节点创建 Tag 标签"
                      >
                        <Tag className="w-3.5 h-3.5 text-amber-400" />
                        <span>打标签</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void revertCommitAction(selectedCommitDetail.hash)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 cursor-pointer whitespace-nowrap"
                        title="生成反向提交安全撤销此 Commit（不改写历史）"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>Revert 撤销</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setResetMenuOpen((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 cursor-pointer whitespace-nowrap"
                        title="将当前分支指针回滚到此节点（操作前自动留存快照）"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>

                      {resetMenuOpen && (
                        <div className="gbs-popover absolute right-0 top-8 z-30 w-60 rounded-xl border border-[#2B3750] bg-[#161D2B] shadow-2xl p-1.5 space-y-1 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setResetMenuOpen(false);
                              void resetBranchAction(
                                selectedCommitDetail.hash,
                                "soft"
                              );
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#233047] text-slate-200 cursor-pointer"
                          >
                            <div className="font-semibold text-emerald-300">
                              Soft 回滚 (--soft)
                            </div>
                            <div className="text-[10px] text-slate-400">
                              移动分支指针，保留全部改动在暂存区
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetMenuOpen(false);
                              void resetBranchAction(
                                selectedCommitDetail.hash,
                                "mixed"
                              );
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#233047] text-slate-200 cursor-pointer"
                          >
                            <div className="font-semibold text-amber-300">
                              Mixed 回滚 (--mixed)
                            </div>
                            <div className="text-[10px] text-slate-400">
                              保留文件改动在工作区，清空暂存区
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetMenuOpen(false);
                              setConfirmAction({
                                kind: "resetHard",
                                hash: selectedCommitDetail.hash,
                                subject: selectedCommitDetail.subject,
                              });
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-rose-500/20 text-slate-200 cursor-pointer"
                          >
                            <div className="font-semibold text-rose-300">
                              Hard 回滚 (--hard)
                            </div>
                            <div className="text-[10px] text-slate-400">
                              彻底丢弃该节点后的修改（自动存快照）
                            </div>
                          </button>
                        </div>
                      )}
                    </div>
                    )}
                  </div>
                </div>

                {/* 改动文件清单（可拖拽宽） + Diff 查看器 */}
                <div className="flex-1 min-h-0 flex overflow-hidden">
                  <div
                    style={{ width: sizes.files }}
                    className="shrink-0 bg-[#0F141D] flex flex-col overflow-hidden"
                  >
                    <div className="px-3 py-2 border-b border-[#1E2636] flex items-center justify-between text-[11px] font-semibold text-slate-400">
                      <span>改动文件清单 ({selectedCommitDetail.files.length})</span>
                      <button
                        type="button"
                        onClick={toggleFileViewMode}
                        className="p-1 rounded hover:bg-[#1E2636] text-slate-400 hover:text-cyan-300 cursor-pointer"
                        title={
                          fileViewMode === "tree"
                            ? "切换为平铺列表"
                            : "切换为目录树视图"
                        }
                      >
                        {fileViewMode === "tree" ? (
                          <FolderTree className="w-3.5 h-3.5 text-cyan-400" />
                        ) : (
                          <List className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <div className="flex-1 overflow-auto divide-y divide-[#151B26] text-xs">
                      {selectedCommitDetail.files.length === 0 ? (
                        <div className="p-6 text-center text-slate-500">
                          无文件改动
                        </div>
                      ) : fileViewMode === "tree" ? (
                        <FileTreeList
                          items={selectedCommitDetail.files}
                          getPath={(f) => f.path}
                          renderFileRow={renderCommitFileRow}
                        />
                      ) : (
                        selectedCommitDetail.files.map((f) =>
                          renderCommitFileRow(f, f.path, 0)
                        )
                      )}
                    </div>
                  </div>

                  <VerticalResizeHandle
                    active={draggingKey === "files"}
                    onMouseDown={(e) => startResize("files", "x", e)}
                  />

                  <DiffViewer
                    fileDiff={selectedFileDiff}
                    loading={loadingFileDiff}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 破坏性操作安全确认弹窗 */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2B3750] bg-[#121721] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2636] flex items-center justify-between">
              <h4 className="text-sm font-semibold text-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <span>
                  {confirmAction.kind === "discard"
                    ? "确认丢弃工作区修改"
                    : confirmAction.kind === "resetHard"
                    ? "确认执行 Hard 硬重置"
                    : confirmAction.kind === "deleteTag"
                    ? "确认删除标签"
                    : confirmAction.kind === "dropStash"
                    ? "确认删除贮藏记录"
                    : "确认删除分支"}
                </span>
              </h4>
              <button
                onClick={() => setConfirmAction(null)}
                className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-300 leading-relaxed">
              {confirmAction.kind === "discard" && (
                <p>
                  确定要{confirmAction.statusCode === "??" ? "永久删除未追踪文件" : "还原并丢弃本地修改"}：
                  <code className="font-mono-code text-rose-300 block mt-1.5 px-2.5 py-1.5 rounded bg-[#0B0E14] border border-[#1E2636] break-all">
                    {confirmAction.path}
                  </code>
                  <span className="block mt-2 text-amber-300">
                    注意：工作区尚未提交的改动丢弃后无法找回。
                  </span>
                </p>
              )}

              {confirmAction.kind === "resetHard" && (
                <p>
                  确定要将当前工作分支{" "}
                  <code className="font-mono-code text-cyan-300">
                    {snapshot.currentBranch}
                  </code>{" "}
                  强制回滚（<code className="font-mono-code">--hard</code>）到提交{" "}
                  <code className="font-mono-code text-rose-300">
                    {confirmAction.hash.slice(0, 7)}
                  </code>
                  ？
                  <span className="block mt-1.5 text-slate-400 truncate">
                    {confirmAction.subject}
                  </span>
                  <span className="block mt-2 text-amber-300">
                    注意：工作区和暂存区当前所有未提交改动将被直接覆盖；分支原提交指针会自动留存到历史快照以备回滚。
                  </span>
                </p>
              )}

              {confirmAction.kind === "deleteBranch" && (
                <div className="space-y-3">
                  <p>
                    确定要删除本地分支{" "}
                    <code className="font-mono-code text-rose-300">
                      {confirmAction.branchName}
                    </code>
                    ？
                  </p>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deleteForce}
                      onChange={(e) => setDeleteForce(e.target.checked)}
                      className="accent-rose-500"
                    />
                    <span>强制删除未合并的提交（git branch -D）</span>
                  </label>
                  {confirmAction.hasRemote && snapshot.remoteUrl && (
                    <label className="flex items-center gap-2 cursor-pointer text-rose-300">
                      <input
                        type="checkbox"
                        checked={deleteRemoteToo}
                        onChange={(e) => setDeleteRemoteToo(e.target.checked)}
                        className="accent-rose-500"
                      />
                      <span>同时删除远端分支 origin/{confirmAction.branchName}</span>
                    </label>
                  )}
                </div>
              )}

              {confirmAction.kind === "deleteTag" && (
                <div className="space-y-3">
                  <p>
                    确定要删除本地标签{" "}
                    <code className="font-mono-code text-rose-300">
                      {confirmAction.tagName}
                    </code>
                    ？
                  </p>
                  {confirmAction.hasRemote && (
                    <label className="flex items-center gap-2 cursor-pointer text-rose-300">
                      <input
                        type="checkbox"
                        checked={deleteRemoteToo}
                        onChange={(e) => setDeleteRemoteToo(e.target.checked)}
                        className="accent-rose-500"
                      />
                      <span>同时删除远端标签 {confirmAction.tagName}</span>
                    </label>
                  )}
                </div>
              )}

              {confirmAction.kind === "dropStash" && (
                <p>
                  确定要永久删除贮藏记录{" "}
                  <code className="font-mono-code text-rose-300">
                    {confirmAction.refName}
                  </code>
                  ？
                  <span className="block mt-1.5 text-slate-400 truncate">
                    {confirmAction.message}
                  </span>
                  <span className="block mt-2 text-amber-300">
                    注意：该 Stash 中尚未应用的代码改动将被直接丢弃，无法找回。
                  </span>
                </p>
              )}
            </div>

            <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedAction()}
                className="px-4 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold cursor-pointer"
              >
                确认执行
              </button>
            </div>
          </div>
        </div>
      )}

      <BatchDiscardModal
        open={batchDiscardOpen}
        unstagedFiles={workingStatus?.unstaged ?? []}
        isDemoMode={isDemoMode}
        onClose={() => setBatchDiscardOpen(false)}
        onConfirmDiscard={async (trackedPaths, untrackedPaths) => {
          await discardFilesAction(trackedPaths, untrackedPaths);
          if (
            activeWorkingFile &&
            !activeWorkingFile.staged &&
            (trackedPaths.includes(activeWorkingFile.path) ||
              untrackedPaths.includes(activeWorkingFile.path))
          ) {
            setActiveWorkingFile(null);
          }
        }}
      />

      <FileHistoryModal
        open={Boolean(historyFilePath)}
        repoPath={snapshot.repoPath}
        filePath={historyFilePath}
        isDemoMode={isDemoMode}
        onClose={() => setHistoryFilePath(null)}
      />
    </div>
  );
}
