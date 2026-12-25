import { create } from "zustand";
import { safeStorage } from "../api/storage";
import * as api from "../api/tauri";
import { useGitOpModalStore } from "../components/GitOperationModal";
import {
  buildDemoCommitDetail,
  buildDemoCommitGraph,
  buildDemoCommits,
  buildDemoFileDiff,
  DEMO_HOTFIX_REPORTS,
  DEMO_MRS,
  DEMO_SNAPSHOT,
  DEMO_SNAPSHOT_SECOND,
  DEMO_STASHES,
  DEMO_TAGS,
  DEMO_WORKING_STATUS,
} from "../mocks/demoRepo";
import type {
  BackupSnapshot,
  BatchBranchCleanResult,
  BatchHotfixSyncResult,
  BatchRepoOpItem,
  BranchInfo,
  CommitDetail,
  CommitItem,
  CreateMrRequest,
  FileDiffView,
  GraphCommitItem,
  HotfixSyncReport,
  MergeExecuteResult,
  MergePreviewResult,
  MergeRequestInfo,
  PlatformAccount,
  PullBranchOptions,
  PullBranchResult,
  RebuildTestResult,
  RemoteBranchInfo,
  RemoteRepoIdentity,
  RepoGroup,
  RepoSnapshot,
  RepoSummaryItem,
  SaveAccountPayload,
  ScannedRepoItem,
  StaleBranchItem,
  StashItem,
  TagItem,
  WorkingTreeStatus,
} from "../types/git";

export type WorkspaceTab = "canvas" | "tree" | "hotfix" | "customer";

export interface ToastMessage {
  id: number;
  type: "success" | "error" | "info";
  text: string;
}

export interface RepoSession {
  repoPath: string;
  snapshot: RepoSnapshot;
  isDemoMode: boolean;
  activeTab: WorkspaceTab;
  loadingRepo: boolean;
  fetchingRemote: boolean;
  pullingBranch: boolean;

  hotfixReports: HotfixSyncReport[];
  loadingHotfix: boolean;
  syncingHotfix: boolean;
  lastBatchSyncResult: BatchHotfixSyncResult | null;

  selectedBranch: BranchInfo | null;
  commits: CommitItem[];
  loadingCommits: boolean;

  graphScope: "all" | "branch";
  graphIncludeRemotes: boolean;
  graphSortMode: "date" | "topo";
  graphLimit: number;
  graphCommits: GraphCommitItem[];
  graphHasMore: boolean;
  loadingGraph: boolean;

  selectedCommitDetail: CommitDetail | null;
  loadingCommitDetail: boolean;
  selectedFileDiff: FileDiffView | null;
  loadingFileDiff: boolean;

  workingStatus: WorkingTreeStatus | null;
  loadingWorkingStatus: boolean;
  committing: boolean;

  backups: BackupSnapshot[];
  loadingBackups: boolean;

  stashes: StashItem[];
  tags: TagItem[];
  selectedStashRef: string | null;

  matchedAccount: PlatformAccount | null;
  remoteIdentity: RemoteRepoIdentity | null;
  remoteMrs: MergeRequestInfo[];
  loadingMrs: boolean;
  mrWarning: string | null;
}

const RECENT_REPOS_KEY = "git-branch-studio:recent-repos";
const OPENED_REPOS_KEY = "git-branch-studio:opened-repos";
const ACTIVE_REPO_KEY = "git-branch-studio:active-repo";
const MANAGED_REPOS_KEY = "git-branch-studio:managed-repos";
const REPO_GROUPS_KEY = "git-branch-studio:repo-groups";
const REPO_SUMMARIES_KEY = "git-branch-studio:repo-summaries";

// 记录本次运行期间已向后端校验过摘要的仓库，避免切回总览或状态变化时重复全量拉取
const refreshedSummariesInSession = new Set<string>();

function loadJsonArray<T>(key: string): T[] {
  try {
    const raw = safeStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function loadJsonRecord<T>(key: string): Record<string, T> {
  try {
    const raw = safeStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, T>;
    }
    return {};
  } catch {
    return {};
  }
}

function pathBasename(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = normalized.split("/");
  return parts[parts.length - 1] || path;
}

function inferPlatformFromUrl(url: string | null | undefined): string {
  if (!url) return "other";
  const lower = url.toLowerCase();
  if (lower.includes("github.com")) return "github";
  if (lower.includes("gitlab")) return "gitlab";
  return "other";
}

function countMissingHotfixFromReports(reports: HotfixSyncReport[]): number {
  return reports.reduce(
    (sum, r) => sum + r.targets.filter((t) => t.missingCount > 0).length,
    0
  );
}

function summaryFromSnapshot(
  snapshot: RepoSnapshot,
  missingHotfixCount: number
): RepoSummaryItem {
  return {
    repoPath: snapshot.repoPath,
    repoName: snapshot.repoName,
    currentBranch: snapshot.currentBranch,
    dirtyFiles: snapshot.dirtyFiles,
    platformType: snapshot.platformType,
    missingHotfixCount,
    status: "ok",
    errorMessage: null,
    updatedAt: Math.floor(Date.now() / 1000),
  };
}

function loadStringItem(key: string): string | null {
  try {
    return safeStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveJsonItem(key: string, value: unknown) {
  try {
    safeStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略存储异常
  }
}

function saveStringItem(key: string, value: string | null) {
  try {
    if (value === null) safeStorage.removeItem(key);
    else safeStorage.setItem(key, value);
  } catch {
    // 忽略存储异常
  }
}

export function remoteBranchToBranchInfo(rb: RemoteBranchInfo): BranchInfo {
  return {
    name: rb.name,
    shortName: rb.shortName,
    fullRef: `refs/remotes/${rb.name}`,
    role: rb.role,
    isProtected: false,
    isCurrent: false,
    hasRemote: true,
    isRemoteOnly: true,
    commitHash: rb.commitHash,
    commitTime: rb.commitTime,
    author: rb.author,
    subject: rb.subject,
    ahead: 0,
    behind: 0,
  };
}

function createEmptySession(
  snapshot: RepoSnapshot,
  isDemoMode = false
): RepoSession {
  const defaultBranch =
    snapshot.branches.find((b) => b.isCurrent) ?? snapshot.branches[0] ?? null;
  return {
    repoPath: snapshot.repoPath,
    snapshot,
    isDemoMode,
    activeTab: "tree",
    loadingRepo: false,
    fetchingRemote: false,
    pullingBranch: false,
    hotfixReports: [],
    loadingHotfix: false,
    syncingHotfix: false,
    lastBatchSyncResult: null,
    selectedBranch: defaultBranch,
    commits: [],
    loadingCommits: false,
    graphScope: "all",
    graphIncludeRemotes: true,
    graphSortMode: "date",
    graphLimit: 150,
    graphCommits: [],
    graphHasMore: false,
    loadingGraph: false,
    selectedCommitDetail: null,
    loadingCommitDetail: false,
    selectedFileDiff: null,
    loadingFileDiff: false,
    workingStatus: null,
    loadingWorkingStatus: false,
    committing: false,
    backups: [],
    loadingBackups: false,
    stashes: [],
    tags: [],
    selectedStashRef: null,
    matchedAccount: null,
    remoteIdentity: null,
    remoteMrs: [],
    loadingMrs: false,
    mrWarning: null,
  };
}

/** 将激活仓库的 Session 投影到 store 顶层，保证现有单仓组件无缝响应 */
function projectSessionToTop(session: RepoSession | null) {
  if (!session) {
    return {
      snapshot: null,
      isDemoMode: false,
      activeTab: "tree" as WorkspaceTab,
      loadingRepo: false,
      fetchingRemote: false,
      pullingBranch: false,
      hotfixReports: [],
      loadingHotfix: false,
      syncingHotfix: false,
      lastBatchSyncResult: null,
      selectedBranch: null,
      commits: [],
      loadingCommits: false,
      graphScope: "all" as const,
      graphIncludeRemotes: true,
      graphSortMode: "date" as const,
      graphLimit: 150,
      graphCommits: [] as GraphCommitItem[],
      graphHasMore: false,
      loadingGraph: false,
      selectedCommitDetail: null,
      loadingCommitDetail: false,
      selectedFileDiff: null,
      loadingFileDiff: false,
      workingStatus: null,
      loadingWorkingStatus: false,
      committing: false,
      backups: [],
      loadingBackups: false,
      stashes: [] as StashItem[],
      tags: [] as TagItem[],
      selectedStashRef: null as string | null,
      matchedAccount: null,
      remoteIdentity: null,
      remoteMrs: [],
      loadingMrs: false,
      mrWarning: null,
    };
  }
  return {
    snapshot: session.snapshot,
    isDemoMode: session.isDemoMode,
    activeTab: session.activeTab,
    loadingRepo: session.loadingRepo,
    fetchingRemote: session.fetchingRemote,
    pullingBranch: session.pullingBranch,
    hotfixReports: session.hotfixReports,
    loadingHotfix: session.loadingHotfix,
    syncingHotfix: session.syncingHotfix,
    lastBatchSyncResult: session.lastBatchSyncResult,
    selectedBranch: session.selectedBranch,
    commits: session.commits,
    loadingCommits: session.loadingCommits,
    graphScope: session.graphScope,
    graphIncludeRemotes: session.graphIncludeRemotes,
    graphSortMode: session.graphSortMode,
    graphLimit: session.graphLimit,
    graphCommits: session.graphCommits,
    graphHasMore: session.graphHasMore,
    loadingGraph: session.loadingGraph,
    selectedCommitDetail: session.selectedCommitDetail,
    loadingCommitDetail: session.loadingCommitDetail,
    selectedFileDiff: session.selectedFileDiff,
    loadingFileDiff: session.loadingFileDiff,
    workingStatus: session.workingStatus,
    loadingWorkingStatus: session.loadingWorkingStatus,
    committing: session.committing,
    backups: session.backups,
    loadingBackups: session.loadingBackups,
    stashes: session.stashes,
    tags: session.tags,
    selectedStashRef: session.selectedStashRef,
    matchedAccount: session.matchedAccount,
    remoteIdentity: session.remoteIdentity,
    remoteMrs: session.remoteMrs,
    loadingMrs: session.loadingMrs,
    mrWarning: session.mrWarning,
  };
}

interface RepoState {
  /* ---- 多仓库工作区全局状态 ---- */
  openedRepoPaths: string[];
  managedRepoPaths: string[];
  activeRepoPath: string | "__overview__" | null;
  sessions: Record<string, RepoSession>;
  repoSummaries: Record<string, RepoSummaryItem>;
  loadingSummaryPaths: Record<string, boolean>;
  summariesRefreshing: boolean;
  repoGroups: RepoGroup[];
  restoredOnBoot: boolean;

  scannedCandidates: ScannedRepoItem[];
  scanningDir: boolean;
  batchRunning: boolean;
  batchResults: BatchRepoOpItem[];

  recentRepos: string[];
  platformModalOpen: boolean;
  platformAccounts: PlatformAccount[];
  toasts: ToastMessage[];

  /* ---- 弹窗全局状态 ---- */
  mergePreview: MergePreviewResult | null;
  previewingMerge: boolean;
  executingMerge: boolean;
  mergeExecuteResult: MergeExecuteResult | null;
  mergeModalOpen: boolean;

  createBranchModalOpen: boolean;
  createBranchPresetBase: string | null;
  creatingBranch: boolean;
  pushingBranch: boolean;

  pullModalOpen: boolean;
  pullModalPresetRemote: string | null;
  pullModalPresetBranch: string | null;

  rebuildModalOpen: boolean;
  rebuildingTest: boolean;
  rebuildResult: RebuildTestResult | null;

  backupsModalOpen: boolean;

  cleanBranchesModalOpen: boolean;
  createTagModalOpen: boolean;
  createTagPresetTarget: string | null;
  createStashModalOpen: boolean;
  checkoutStashPrompt: { targetBranch: string; message: string } | null;
  conflictResolverOpen: boolean;
  worktreeModalOpen: boolean;
  bisectModalOpen: boolean;
  releaseAssistantOpen: boolean;
  workflowConfigModalOpen: boolean;
  commandPaletteOpen: boolean;
  workflowMacroOpen: boolean;
  workspaceSyncModalOpen: boolean;

  /* ---- 当前激活仓库投影字段（兼容所有单仓组件） ---- */
  snapshot: RepoSnapshot | null;
  isDemoMode: boolean;
  activeTab: WorkspaceTab;
  loadingRepo: boolean;
  fetchingRemote: boolean;
  pullingBranch: boolean;

  hotfixReports: HotfixSyncReport[];
  loadingHotfix: boolean;
  syncingHotfix: boolean;
  lastBatchSyncResult: BatchHotfixSyncResult | null;

  selectedBranch: BranchInfo | null;
  commits: CommitItem[];
  loadingCommits: boolean;

  graphScope: "all" | "branch";
  graphIncludeRemotes: boolean;
  graphSortMode: "date" | "topo";
  graphLimit: number;
  graphCommits: GraphCommitItem[];
  graphHasMore: boolean;
  loadingGraph: boolean;

  selectedCommitDetail: CommitDetail | null;
  loadingCommitDetail: boolean;
  selectedFileDiff: FileDiffView | null;
  loadingFileDiff: boolean;

  workingStatus: WorkingTreeStatus | null;
  loadingWorkingStatus: boolean;
  committing: boolean;

  backups: BackupSnapshot[];
  loadingBackups: boolean;

  stashes: StashItem[];
  tags: TagItem[];
  selectedStashRef: string | null;

  matchedAccount: PlatformAccount | null;
  remoteIdentity: RemoteRepoIdentity | null;
  remoteMrs: MergeRequestInfo[];
  loadingMrs: boolean;
  mrWarning: string | null;

  /* ---- 多仓生命周期与工作区动作 ---- */
  reloadFromStorage: () => void;
  restoreWorkspace: () => Promise<void>;
  openHome: () => void;
  openOverview: () => void;
  switchRepoTab: (repoPath: string, bringToFront?: boolean) => void;
  closeRepoTab: (repoPath: string) => Promise<void>;
  closeOtherRepoTabs: (keepRepoPath: string) => Promise<void>;
  scanDirectoryForRepos: () => Promise<ScannedRepoItem[]>;
  clearScannedCandidates: () => void;
  addReposToWorkspace: (paths: string[], groupId?: string) => Promise<void>;
  loadRepoSummaries: (paths: string[], force?: boolean) => Promise<void>;
  removeManagedRepo: (repoPath: string) => Promise<void>;
  removeManagedReposBatch: (repoPaths: string[]) => Promise<void>;
  clearAllLocalData: () => void;
  createRepoGroup: (name: string) => string;
  renameRepoGroup: (groupId: string, name: string) => void;
  deleteRepoGroup: (groupId: string) => void;
  toggleRepoInGroup: (groupId: string, repoPath: string) => void;
  batchFetchRepos: (repoPaths: string[]) => Promise<void>;
  batchPullRepos: (repoPaths: string[]) => Promise<void>;
  batchCheckoutRepos: (repoPaths: string[], branchName: string) => Promise<void>;
  batchRebuildTestRepos: (repoPaths: string[], dryRun: boolean, pushForce: boolean) => Promise<void>;
  batchCreateBranchInRepos: (
    repoPaths: string[],
    branchName: string,
    baseOverride: string | null,
    checkout: boolean,
    pushToRemote: boolean
  ) => Promise<BatchRepoOpItem[]>;
  clearBatchResults: () => void;

  setActiveTab: (tab: WorkspaceTab) => void;
  pushToast: (type: ToastMessage["type"], text: string) => void;
  dismissToast: (id: number) => void;

  loadDemoRepo: () => void;
  pickAndOpenRepo: () => Promise<void>;
  openRepo: (
    repoPath: string,
    preserveSelection?: boolean,
    activate?: boolean
  ) => Promise<void>;
  refreshRepo: (targetRepoPath?: string) => Promise<void>;
  fetchAllRemote: (
    targetRepoPath?: string,
    remoteName?: string,
    silentModal?: boolean
  ) => Promise<void>;
  generateWorkflowConfig: () => Promise<void>;

  selectBranch: (branch: BranchInfo | null) => Promise<void>;
  loadCommitGraph: (opts?: {
    repoPath?: string;
    scope?: "all" | "branch";
    includeRemotes?: boolean;
    sortMode?: "date" | "topo";
    limit?: number;
    branchOverride?: string | null;
  }) => Promise<void>;
  loadCommitDetail: (commitHash: string) => Promise<void>;
  loadCommitFileDiff: (commitHash: string, filePath: string) => Promise<void>;
  clearCommitDetail: () => void;

  loadWorkingStatus: (targetRepoPath?: string) => Promise<void>;
  loadWorkingFileDiff: (filePath: string, staged: boolean) => Promise<void>;
  stageFilesAction: (paths: string[], stageAll: boolean) => Promise<void>;
  unstageFilesAction: (paths: string[], unstageAll: boolean) => Promise<void>;
  discardFilesAction: (
    trackedPaths: string[],
    untrackedPaths: string[]
  ) => Promise<void>;
  applyHunkAction: (
    patchText: string,
    mode: "stage" | "unstage" | "discard",
    filePath?: string
  ) => Promise<void>;
  commitChangesAction: (
    message: string,
    amend: boolean,
    pushAfter: boolean
  ) => Promise<boolean>;

  checkoutBranchAction: (branchName: string) => Promise<void>;
  openPullModal: (opts?: { remote?: string; branch?: string }) => void;
  closePullModal: () => void;
  pullBranchAction: (
    options: PullBranchOptions
  ) => Promise<PullBranchResult | null>;
  revertCommitAction: (commitHash: string) => Promise<void>;
  resetBranchAction: (
    commitHash: string,
    mode: "soft" | "mixed" | "hard"
  ) => Promise<void>;
  deleteBranchAction: (
    branchName: string,
    force: boolean,
    deleteRemote: boolean
  ) => Promise<void>;

  triggerMergePreview: (
    sourceBranch: string,
    targetBranch: string
  ) => Promise<void>;
  executeLocalMerge: (noFf: boolean, pushAfter: boolean) => Promise<void>;
  submitCreateMr: (req: CreateMrRequest) => Promise<MergeRequestInfo | null>;
  closeMergeModal: () => void;

  openCreateBranchModal: (baseBranch?: unknown) => void;
  closeCreateBranchModal: () => void;
  submitCreateBranch: (
    branchName: string,
    baseBranch: string,
    checkout: boolean,
    pushToRemote: boolean
  ) => Promise<boolean>;
  pushBranch: (branchName: string) => Promise<void>;

  openRebuildModal: () => void;
  closeRebuildModal: () => void;
  runRebuildTest: (
    targetBranch: string,
    baseBranch: string,
    featureBranches: string[],
    dryRun: boolean,
    pushForce: boolean
  ) => Promise<RebuildTestResult | null>;

  runBatchHotfixSync: (
    hotfixBranch: string,
    targetBranches: string[],
    pushAfter: boolean
  ) => Promise<BatchHotfixSyncResult | null>;

  openBackupsModal: () => Promise<void>;
  closeBackupsModal: () => void;
  rollbackToSnapshot: (backupRef: string, targetBranch: string) => Promise<void>;

  openConflictResolver: () => void;
  closeConflictResolver: () => void;
  openWorktreeModal: () => void;
  closeWorktreeModal: () => void;
  openBisectModal: () => void;
  closeBisectModal: () => void;
  openReleaseAssistant: () => void;
  closeReleaseAssistant: () => void;
  openWorkflowConfigModal: () => void;
  closeWorkflowConfigModal: () => void;
  openCommandPalette: () => void;
  closeCommandPalette: () => void;
  openWorkflowMacroModal: () => void;
  closeWorkflowMacroModal: () => void;
  openWorkspaceSyncModal: () => void;
  closeWorkspaceSyncModal: () => void;
  mergeRemoteMrAction: (
    mrNumber: number,
    mergeMethod: "merge" | "squash" | "rebase",
    removeSourceBranch: boolean
  ) => Promise<void>;

  openCleanBranchesModal: () => void;
  closeCleanBranchesModal: () => void;
  scanStaleBranchesAction: () => Promise<StaleBranchItem[]>;
  deleteBranchesBatchAction: (
    branchNames: string[],
    force: boolean
  ) => Promise<BatchBranchCleanResult | null>;

  openCreateTagModal: (targetRef?: unknown) => void;
  closeCreateTagModal: () => void;
  loadTags: (targetRepoPath?: string) => Promise<void>;
  createTagAction: (
    tagName: string,
    targetRef: string,
    annotated: boolean,
    message: string | null,
    pushAfter: boolean
  ) => Promise<boolean>;
  pushTagAction: (tagName: string) => Promise<void>;
  deleteTagAction: (tagName: string, deleteRemote: boolean) => Promise<void>;

  openCreateStashModal: () => void;
  closeCreateStashModal: () => void;
  dismissCheckoutStashPrompt: () => void;
  stashAndCheckoutAction: (
    message?: string,
    includeUntracked?: boolean
  ) => Promise<void>;
  loadStashes: (targetRepoPath?: string) => Promise<void>;
  loadStashDetail: (stashRef: string) => Promise<void>;
  loadStashFileDiff: (stashRef: string, filePath: string) => Promise<void>;
  createStashAction: (
    message: string | null,
    includeUntracked: boolean
  ) => Promise<boolean>;
  applyStashAction: (stashRef: string, pop: boolean) => Promise<void>;
  dropStashAction: (stashRef: string) => Promise<void>;

  addToGitignoreAction: (
    patterns: string[],
    useLocalExclude: boolean
  ) => Promise<void>;
  openInFileManagerAction: (relativePath?: string | null) => Promise<void>;
  openInTerminalAction: () => Promise<void>;
  openInEditorAction: (
    editor: "cursor" | "code",
    relativePath?: string | null
  ) => Promise<void>;

  openPlatformModal: () => Promise<void>;
  closePlatformModal: () => void;
  loadAccountsAndMrs: (repoPath?: string) => Promise<void>;
  saveAccount: (payload: SaveAccountPayload) => Promise<boolean>;
  removeAccount: (accountId: string) => Promise<void>;
}

const initialRecent = loadJsonArray<string>(RECENT_REPOS_KEY);
const initialOpened = loadJsonArray<string>(OPENED_REPOS_KEY);
const initialManaged = Array.from(
  new Set([
    ...loadJsonArray<string>(MANAGED_REPOS_KEY),
    ...initialOpened,
    ...initialRecent,
  ])
);
const initialGroups = loadJsonArray<RepoGroup>(REPO_GROUPS_KEY);
const initialSummaries = loadJsonRecord<RepoSummaryItem>(REPO_SUMMARIES_KEY);

export const useRepoStore = create<RepoState>((set, get) => {
  const patchSession = (
    repoPath: string,
    updater: (prev: RepoSession) => RepoSession
  ) => {
    set((state) => {
      const existing = state.sessions[repoPath];
      if (!existing) return state;
      const updated = updater(existing);
      const nextSessions = { ...state.sessions, [repoPath]: updated };
      if (state.activeRepoPath === repoPath) {
        return {
          sessions: nextSessions,
          ...projectSessionToTop(updated),
        };
      }
      return { sessions: nextSessions };
    });
  };

  return {
    openedRepoPaths: initialOpened,
    managedRepoPaths: initialManaged,
    activeRepoPath: loadStringItem(ACTIVE_REPO_KEY),
    sessions: {},
    repoSummaries: initialSummaries,
    loadingSummaryPaths: {},
    summariesRefreshing: false,
    repoGroups: initialGroups,
    restoredOnBoot: false,

    scannedCandidates: [],
    scanningDir: false,
    batchRunning: false,
    batchResults: [],

    recentRepos: initialRecent,
    platformModalOpen: false,
    platformAccounts: [],
    toasts: [],

    mergePreview: null,
    previewingMerge: false,
    executingMerge: false,
    mergeExecuteResult: null,
    mergeModalOpen: false,

    createBranchModalOpen: false,
    createBranchPresetBase: null,
    creatingBranch: false,
    pushingBranch: false,

    pullModalOpen: false,
    pullModalPresetRemote: null,
    pullModalPresetBranch: null,

    rebuildModalOpen: false,
    rebuildingTest: false,
    rebuildResult: null,

    backupsModalOpen: false,

    cleanBranchesModalOpen: false,
    createTagModalOpen: false,
    createTagPresetTarget: null,
    createStashModalOpen: false,
    checkoutStashPrompt: null,
    conflictResolverOpen: false,
    worktreeModalOpen: false,
    bisectModalOpen: false,
    releaseAssistantOpen: false,
    workflowConfigModalOpen: false,
    commandPaletteOpen: false,
    workflowMacroOpen: false,
    workspaceSyncModalOpen: false,

    ...projectSessionToTop(null),

    reloadFromStorage: () => {
      const nextRecent = loadJsonArray<string>(RECENT_REPOS_KEY);
      const nextOpened = loadJsonArray<string>(OPENED_REPOS_KEY);
      const nextManaged = Array.from(
        new Set([
          ...loadJsonArray<string>(MANAGED_REPOS_KEY),
          ...nextOpened,
          ...nextRecent,
        ])
      );
      const nextGroups = loadJsonArray<RepoGroup>(REPO_GROUPS_KEY);
      const nextSummaries = loadJsonRecord<RepoSummaryItem>(REPO_SUMMARIES_KEY);
      const nextActive = loadStringItem(ACTIVE_REPO_KEY);

      set({
        recentRepos: nextRecent,
        openedRepoPaths: nextOpened,
        managedRepoPaths: nextManaged,
        repoGroups: nextGroups,
        repoSummaries: nextSummaries,
        activeRepoPath: nextActive,
        restoredOnBoot: false,
      });
    },

    restoreWorkspace: async () => {
      if (get().restoredOnBoot) return;
      set({ restoredOnBoot: true });

      if (!api.isNativeBackendAvailable()) return;
      const savedOpened = get().openedRepoPaths;
      const savedActive = get().activeRepoPath;

      if (savedOpened.length === 0) {
        if (savedActive === "__overview__") {
          set({ activeRepoPath: "__overview__" });
        }
        return;
      }

      const stayInHomeOrOverview =
        savedActive === null || savedActive === "__overview__";

      // 停留在首页或总览页时，不再在启动瞬间把大量旧标签页全量重型 openRepo，切过去时由 switchRepoTab 自动懒加载
      if (stayInHomeOrOverview) {
        if (savedOpened.length <= 2) {
          for (const path of savedOpened) {
            void get().openRepo(path, false, false);
          }
        }
        return;
      }

      const firstTarget = savedOpened.includes(savedActive)
        ? savedActive
        : savedOpened[0];

      await get().openRepo(firstTarget, false, true);

      // 其余挂在顶栏的未激活标签最多顺便后台预热前 2 个，避免启动卡顿
      const others = savedOpened.filter((p) => p !== firstTarget).slice(0, 2);
      for (const path of others) {
        void get().openRepo(path, false, false);
      }
    },

    openHome: () => {
      saveStringItem(ACTIVE_REPO_KEY, null);
      set({
        activeRepoPath: null,
        ...projectSessionToTop(null),
      });
    },

    openOverview: () => {
      saveStringItem(ACTIVE_REPO_KEY, "__overview__");
      set({
        activeRepoPath: "__overview__",
        ...projectSessionToTop(null),
      });
    },

    switchRepoTab: (repoPath, bringToFront = false) => {
      const state = get();
      const existing = state.sessions[repoPath];
      saveStringItem(ACTIVE_REPO_KEY, repoPath);

      let nextOpened = state.openedRepoPaths;
      if (bringToFront || !nextOpened.includes(repoPath)) {
        nextOpened = [repoPath, ...nextOpened.filter((p) => p !== repoPath)];
        saveJsonItem(OPENED_REPOS_KEY, nextOpened);
      }

      // 释放非当前活跃标签页缓存的大体积 Diff 文本，避免多仓久开后内存持续堆积
      const trimmedSessions: Record<string, RepoSession> = {};
      for (const [k, s] of Object.entries(state.sessions)) {
        if (k !== repoPath && s.selectedFileDiff) {
          trimmedSessions[k] = { ...s, selectedFileDiff: null };
        } else {
          trimmedSessions[k] = s;
        }
      }

      if (existing) {
        set({
          activeRepoPath: repoPath,
          openedRepoPaths: nextOpened,
          sessions: trimmedSessions,
          ...projectSessionToTop(existing),
        });
        if (existing.selectedBranch && existing.commits.length === 0) {
          void get().selectBranch(existing.selectedBranch);
        }
        if (existing.graphCommits.length === 0 && !existing.isDemoMode) {
          void get().loadCommitGraph({ repoPath });
        }
        if (!existing.workingStatus && !existing.isDemoMode) {
          void get().loadWorkingStatus(repoPath);
        }
      } else {
        set({
          activeRepoPath: repoPath,
          openedRepoPaths: nextOpened,
          sessions: trimmedSessions,
        });
        void get().openRepo(repoPath, false, true);
      }
    },

    closeOtherRepoTabs: async (keepRepoPath) => {
      const state = get();
      const toClose = state.openedRepoPaths.filter((p) => p !== keepRepoPath);
      if (toClose.length === 0) return;

      const nextOpened = state.openedRepoPaths.includes(keepRepoPath)
        ? [keepRepoPath]
        : [];
      const nextSessions: Record<string, RepoSession> = {};
      if (state.sessions[keepRepoPath]) {
        nextSessions[keepRepoPath] = state.sessions[keepRepoPath];
      }

      saveJsonItem(OPENED_REPOS_KEY, nextOpened);
      if (nextOpened.length > 0) {
        saveStringItem(ACTIVE_REPO_KEY, keepRepoPath);
      }

      const targetSession = nextSessions[keepRepoPath] ?? null;
      set({
        openedRepoPaths: nextOpened,
        sessions: nextSessions,
        activeRepoPath: nextOpened.length > 0 ? keepRepoPath : null,
        ...projectSessionToTop(targetSession),
      });

      if (api.isNativeBackendAvailable()) {
        for (const p of toClose) {
          if (!p.startsWith("demo://")) {
            void api.unwatchRepository(p).catch(() => {});
          }
        }
      }

      get().pushToast("info", `已关闭其余 ${toClose.length} 个仓库标签页`);
    },

    closeRepoTab: async (repoPath) => {
      const state = get();
      const nextOpened = state.openedRepoPaths.filter((p) => p !== repoPath);
      const nextSessions = { ...state.sessions };
      delete nextSessions[repoPath];

      saveJsonItem(OPENED_REPOS_KEY, nextOpened);

      if (api.isNativeBackendAvailable() && !repoPath.startsWith("demo://")) {
        try {
          await api.unwatchRepository(repoPath);
        } catch {
          // 忽略释放监听异常
        }
      }

      if (state.activeRepoPath === repoPath) {
        const idx = state.openedRepoPaths.indexOf(repoPath);
        const fallback =
          nextOpened[idx] ?? nextOpened[idx - 1] ?? (state.managedRepoPaths.length > 0 ? "__overview__" : null);

        saveStringItem(ACTIVE_REPO_KEY, fallback);
        if (fallback && fallback !== "__overview__") {
          const targetSession = nextSessions[fallback] ?? null;
          set({
            openedRepoPaths: nextOpened,
            sessions: nextSessions,
            activeRepoPath: fallback,
            ...projectSessionToTop(targetSession),
          });
        } else {
          set({
            openedRepoPaths: nextOpened,
            sessions: nextSessions,
            activeRepoPath: fallback,
            ...projectSessionToTop(null),
          });
        }
      } else {
        set({
          openedRepoPaths: nextOpened,
          sessions: nextSessions,
        });
      }
    },

    scanDirectoryForRepos: async () => {
      try {
        const dir = await api.pickDirectoryFolder("选择要批量扫描 Git 仓库的父级目录");
        if (!dir) return [];
        set({ scanningDir: true, scannedCandidates: [] });
        const list = await api.scanGitRepositories(dir, 2);
        set({ scannedCandidates: list, scanningDir: false });
        if (list.length === 0) {
          get().pushToast("info", "所选目录下未发现 Git 仓库");
        }
        return list;
      } catch (err) {
        set({ scanningDir: false });
        get().pushToast("error", `扫描目录失败: ${String(err)}`);
        return [];
      }
    },

    clearScannedCandidates: () => set({ scannedCandidates: [] }),

    addReposToWorkspace: async (paths, groupId) => {
      if (paths.length === 0) return;
      const state = get();
      const nextManaged = Array.from(new Set([...state.managedRepoPaths, ...paths]));
      saveJsonItem(MANAGED_REPOS_KEY, nextManaged);

      let nextGroups = state.repoGroups;
      if (groupId) {
        nextGroups = state.repoGroups.map((g) =>
          g.id === groupId
            ? { ...g, repoPaths: Array.from(new Set([...g.repoPaths, ...paths])) }
            : g
        );
        saveJsonItem(REPO_GROUPS_KEY, nextGroups);
      }

      // 先从扫描候选提取名称与分支立即落缓存，避免导入瞬间列表全为空白占位
      const candidateMap = new Map(
        state.scannedCandidates.map((item) => [item.repoPath, item])
      );
      const nextSummaries = { ...state.repoSummaries };
      for (const p of paths) {
        refreshedSummariesInSession.delete(p);
        if (!nextSummaries[p]) {
          const cand = candidateMap.get(p);
          nextSummaries[p] = {
            repoPath: p,
            repoName: cand?.repoName ?? pathBasename(p),
            currentBranch: cand?.currentBranch ?? "...",
            dirtyFiles: 0,
            platformType: inferPlatformFromUrl(cand?.remoteUrl),
            missingHotfixCount: 0,
            status: "ok",
            errorMessage: null,
            updatedAt: 0,
          };
        }
      }
      saveJsonItem(REPO_SUMMARIES_KEY, nextSummaries);

      set({
        managedRepoPaths: nextManaged,
        repoGroups: nextGroups,
        repoSummaries: nextSummaries,
      });

      get().pushToast("success", `已纳管 ${paths.length} 个仓库到工作区`);
      // 使用轻量摘要接口在后台分批补充改动数与 Hotfix 漏合状态（取代重型 openRepo 风暴）
      void get().loadRepoSummaries(paths, true);
    },

    loadRepoSummaries: async (paths, force = false) => {
      if (!api.isNativeBackendAvailable() || paths.length === 0) return;

      const curState = get();
      const targetPaths = Array.from(new Set(paths)).filter((p) => {
        if (!p || p.startsWith("demo://")) return false;
        if (curState.loadingSummaryPaths[p]) return false;
        if (force) return true;
        // 只要本次运行已经刷新过或有 session 完整数据且无需强刷，就跳过，彻底杜绝重复拉取
        return !refreshedSummariesInSession.has(p);
      });

      if (targetPaths.length === 0) return;

      set((cur) => {
        const nextLoading = { ...cur.loadingSummaryPaths };
        for (const p of targetPaths) {
          nextLoading[p] = true;
        }
        return {
          loadingSummaryPaths: nextLoading,
          summariesRefreshing: true,
        };
      });

      // 分批（每批最多 6 仓）向 Rust 并发安全摘要接口请求，边回传边渲染，单个超时不阻塞整批
      const CHUNK_SIZE = 6;
      try {
        for (let i = 0; i < targetPaths.length; i += CHUNK_SIZE) {
          const chunk = targetPaths.slice(i, i + CHUNK_SIZE);
          try {
            const items = await api.getRepoSummaries(chunk);
            for (const p of chunk) {
              refreshedSummariesInSession.add(p);
            }
            set((cur) => {
              const managedSet = new Set(cur.managedRepoPaths);
              const nextSummaries = { ...cur.repoSummaries };
              const nextLoading = { ...cur.loadingSummaryPaths };

              for (const item of items) {
                if (managedSet.has(item.repoPath)) {
                  nextSummaries[item.repoPath] = item;
                }
              }
              for (const p of chunk) {
                delete nextLoading[p];
              }
              saveJsonItem(REPO_SUMMARIES_KEY, nextSummaries);
              return {
                repoSummaries: nextSummaries,
                loadingSummaryPaths: nextLoading,
              };
            });
          } catch {
            set((cur) => {
              const nextLoading = { ...cur.loadingSummaryPaths };
              for (const p of chunk) {
                refreshedSummariesInSession.add(p);
                delete nextLoading[p];
              }
              return { loadingSummaryPaths: nextLoading };
            });
          }
        }
      } finally {
        set((cur) => ({
          summariesRefreshing: Object.keys(cur.loadingSummaryPaths).length > 0,
        }));
      }
    },

    removeManagedRepo: async (repoPath) => {
      await get().removeManagedReposBatch([repoPath]);
    },

    removeManagedReposBatch: async (repoPaths) => {
      if (repoPaths.length === 0) return;
      const removeSet = new Set(repoPaths);
      for (const p of repoPaths) {
        refreshedSummariesInSession.delete(p);
      }

      const state = get();
      const removedOpened = state.openedRepoPaths.filter((p) => removeSet.has(p));
      const nextManaged = state.managedRepoPaths.filter((p) => !removeSet.has(p));
      const nextRecent = state.recentRepos.filter((p) => !removeSet.has(p));
      const nextOpened = state.openedRepoPaths.filter((p) => !removeSet.has(p));
      const nextGroups = state.repoGroups.map((g) => ({
        ...g,
        repoPaths: g.repoPaths.filter((p) => !removeSet.has(p)),
      }));

      const nextSummaries = { ...state.repoSummaries };
      const nextSessions = { ...state.sessions };
      const nextLoading = { ...state.loadingSummaryPaths };
      for (const p of repoPaths) {
        delete nextSummaries[p];
        delete nextSessions[p];
        delete nextLoading[p];
      }

      saveJsonItem(MANAGED_REPOS_KEY, nextManaged);
      saveJsonItem(RECENT_REPOS_KEY, nextRecent);
      saveJsonItem(OPENED_REPOS_KEY, nextOpened);
      saveJsonItem(REPO_GROUPS_KEY, nextGroups);
      saveJsonItem(REPO_SUMMARIES_KEY, nextSummaries);

      let nextActive = state.activeRepoPath;
      let activeSession = nextActive && nextActive !== "__overview__" ? nextSessions[nextActive] ?? null : null;
      if (nextActive && removeSet.has(nextActive)) {
        nextActive =
          nextOpened[0] ?? (nextManaged.length > 0 ? "__overview__" : null);
        saveStringItem(ACTIVE_REPO_KEY, nextActive);
        activeSession =
          nextActive && nextActive !== "__overview__"
            ? nextSessions[nextActive] ?? null
            : null;
      }

      set({
        managedRepoPaths: nextManaged,
        recentRepos: nextRecent,
        openedRepoPaths: nextOpened,
        repoGroups: nextGroups,
        repoSummaries: nextSummaries,
        sessions: nextSessions,
        loadingSummaryPaths: nextLoading,
        activeRepoPath: nextActive,
        ...(nextActive === state.activeRepoPath
          ? {}
          : projectSessionToTop(activeSession)),
      });

      if (api.isNativeBackendAvailable() && removedOpened.length > 0) {
        for (const p of removedOpened) {
          if (!p.startsWith("demo://")) {
            void api.unwatchRepository(p).catch(() => {});
          }
        }
      }

      get().pushToast(
        "success",
        `已从工作区移除 ${repoPaths.length} 个仓库（本地目录文件不受影响）`
      );
    },

    clearAllLocalData: () => {
      refreshedSummariesInSession.clear();
      const keysToClear = [
        RECENT_REPOS_KEY,
        OPENED_REPOS_KEY,
        ACTIVE_REPO_KEY,
        MANAGED_REPOS_KEY,
        REPO_GROUPS_KEY,
        REPO_SUMMARIES_KEY,
        "git-branch-studio:theme-prefs",
      ];
      try {
        for (const k of keysToClear) {
          safeStorage.removeItem(k);
        }
      } catch {
        // 忽略清理异常
      }
      set({
        openedRepoPaths: [],
        managedRepoPaths: [],
        activeRepoPath: null,
        sessions: {},
        repoSummaries: {},
        loadingSummaryPaths: {},
        summariesRefreshing: false,
        repoGroups: [],
        recentRepos: [],
        scannedCandidates: [],
        platformAccounts: [],
        ...projectSessionToTop(null),
      });
    },

    createRepoGroup: (name) => {
      const trimmed = name.trim();
      const id = `grp-${Date.now()}`;
      if (!trimmed) return id;
      const next = [...get().repoGroups, { id, name: trimmed, repoPaths: [] }];
      saveJsonItem(REPO_GROUPS_KEY, next);
      set({ repoGroups: next });
      return id;
    },

    renameRepoGroup: (groupId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const next = get().repoGroups.map((g) =>
        g.id === groupId ? { ...g, name: trimmed } : g
      );
      saveJsonItem(REPO_GROUPS_KEY, next);
      set({ repoGroups: next });
    },

    deleteRepoGroup: (groupId) => {
      const next = get().repoGroups.filter((g) => g.id !== groupId);
      saveJsonItem(REPO_GROUPS_KEY, next);
      set({ repoGroups: next });
    },

    toggleRepoInGroup: (groupId, repoPath) => {
      const next = get().repoGroups.map((g) => {
        if (g.id !== groupId) return g;
        const exists = g.repoPaths.includes(repoPath);
        return {
          ...g,
          repoPaths: exists
            ? g.repoPaths.filter((p) => p !== repoPath)
            : [...g.repoPaths, repoPath],
        };
      });
      saveJsonItem(REPO_GROUPS_KEY, next);
      set({ repoGroups: next });
    },

    batchFetchRepos: async (repoPaths) => {
      if (repoPaths.length === 0) return;
      if (get().isDemoMode || repoPaths.every((p) => p.startsWith("demo://"))) {
        get().pushToast("info", "演示仓库仅作界面展示，请在桌面端对真实仓库执行批量 Fetch");
        return;
      }
      set({ batchRunning: true, batchResults: [] });
      try {
        const res = await api.batchFetchRepositories(repoPaths);
        set({ batchRunning: false, batchResults: res });
        const okCount = res.filter((r) => r.ok).length;
        get().pushToast(
          okCount === res.length ? "success" : "info",
          `批量 Fetch 完成：${okCount}/${res.length} 个仓库同步成功`
        );
        for (const r of res) {
          if (r.ok) void get().openRepo(r.repoPath, true, false);
        }
      } catch (err) {
        set({ batchRunning: false });
        get().pushToast("error", `批量 Fetch 失败: ${String(err)}`);
      }
    },

    batchPullRepos: async (repoPaths) => {
      if (repoPaths.length === 0) return;
      if (get().isDemoMode || repoPaths.every((p) => p.startsWith("demo://"))) {
        get().pushToast("info", "演示仓库不支持真实批量 Pull");
        return;
      }
      set({ batchRunning: true, batchResults: [] });
      try {
        const res = await api.batchPullRepositories(repoPaths);
        set({ batchRunning: false, batchResults: res });
        const okCount = res.filter((r) => r.ok).length;
        get().pushToast(
          okCount === res.length ? "success" : "info",
          `批量 Pull 完成：${okCount}/${res.length} 个仓库更新成功`
        );
        for (const r of res) {
          if (r.ok) void get().openRepo(r.repoPath, true, false);
        }
      } catch (err) {
        set({ batchRunning: false });
        get().pushToast("error", `批量 Pull 失败: ${String(err)}`);
      }
    },

    batchCheckoutRepos: async (repoPaths, branchName) => {
      if (repoPaths.length === 0 || !branchName.trim()) return;
      if (get().isDemoMode || repoPaths.every((p) => p.startsWith("demo://"))) {
        get().pushToast("info", "演示仓库不支持真实批量切换分支");
        return;
      }
      set({ batchRunning: true, batchResults: [] });
      try {
        const res = await api.batchCheckoutRepositories(repoPaths, branchName);
        set({ batchRunning: false, batchResults: res });
        const okCount = res.filter((r) => r.ok).length;
        get().pushToast(
          okCount === res.length ? "success" : "info",
          `批量切换分支完成：${okCount}/${res.length} 个仓库已切至 ${branchName}`
        );
        for (const r of res) {
          if (r.ok) void get().openRepo(r.repoPath, true, false);
        }
      } catch (err) {
        set({ batchRunning: false });
        get().pushToast("error", `批量切换分支失败: ${String(err)}`);
      }
    },

    batchRebuildTestRepos: async (repoPaths, dryRun, pushForce) => {
      if (repoPaths.length === 0) return;
      if (get().isDemoMode || repoPaths.every((p) => p.startsWith("demo://"))) {
        get().pushToast("info", "演示仓库不支持真实批量重组 test");
        return;
      }
      set({ batchRunning: true, batchResults: [] });
      try {
        const res = await api.batchRebuildTestRepositories(
          repoPaths,
          dryRun,
          pushForce
        );
        set({ batchRunning: false, batchResults: res });
        const okCount = res.filter((r) => r.ok).length;
        get().pushToast(
          okCount === res.length ? "success" : "info",
          `批量重组 test 完成：${okCount}/${res.length} 个仓库成功`
        );
        if (!dryRun) {
          for (const r of res) {
            if (r.ok) void get().openRepo(r.repoPath, true, false);
          }
        }
      } catch (err) {
        set({ batchRunning: false });
        get().pushToast("error", `批量重组 test 失败: ${String(err)}`);
      }
    },

    batchCreateBranchInRepos: async (
      repoPaths,
      branchName,
      baseOverride,
      checkout,
      pushToRemote
    ) => {
      if (repoPaths.length === 0) return [];
      if (repoPaths.some((p) => p.startsWith("demo://"))) {
        get().pushToast("info", "演示仓库不支持真实批量建分支");
        return [];
      }
      set({ batchRunning: true, batchResults: [] });
      try {
        const res = await api.batchCreateBranch(
          repoPaths,
          branchName,
          baseOverride,
          checkout,
          pushToRemote
        );
        set({ batchRunning: false, batchResults: res });
        const okCount = res.filter((r) => r.ok).length;
        get().pushToast(
          okCount === res.length ? "success" : "info",
          `联动创建分支完成：${okCount}/${res.length} 个仓库成功`
        );
        for (const r of res) {
          if (r.ok) void get().openRepo(r.repoPath, true, false);
        }
        return res;
      } catch (err) {
        set({ batchRunning: false });
        get().pushToast("error", `联动建分支失败: ${String(err)}`);
        return [];
      }
    },

    clearBatchResults: () => set({ batchResults: [] }),

    setActiveTab: (tab) => {
      const activePath = get().activeRepoPath;
      if (!activePath || activePath === "__overview__") {
        set({ activeTab: tab });
        return;
      }
      patchSession(activePath, (s) => ({ ...s, activeTab: tab }));
      const session = get().sessions[activePath];
      if (tab === "tree" && session) {
        if (!session.selectedBranch) {
          const current =
            session.snapshot.branches.find((b) => b.isCurrent) ??
            session.snapshot.branches[0] ??
            null;
          if (current) void get().selectBranch(current);
        }
        void get().loadWorkingStatus(activePath);
      }
    },

    pushToast: (type, text) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      set((s) => ({ toasts: [...s.toasts.slice(-5), { id, type, text }] }));
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 4500);
    },

    dismissToast: (id) =>
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    loadDemoRepo: () => {
      const s1 = createEmptySession(DEMO_SNAPSHOT, true);
      s1.hotfixReports = DEMO_HOTFIX_REPORTS;
      s1.remoteMrs = DEMO_MRS;
      s1.workingStatus = DEMO_WORKING_STATUS;
      s1.stashes = DEMO_STASHES;
      s1.tags = DEMO_TAGS;
      const g1 = buildDemoCommitGraph(true);
      s1.graphCommits = g1.commits;
      s1.graphHasMore = g1.hasMore;
      if (s1.selectedBranch) {
        s1.commits = buildDemoCommits(s1.selectedBranch.shortName);
      }
      s1.backups = [
        {
          backupRef: "refs/gbs-backup/test/1733115000",
          targetBranch: "test",
          commitHash: "e02a11c",
          timestamp: Math.floor(Date.now() / 1000) - 3600,
          subject: "Merge 'feat/ERP-190' into rebuilt 'test'",
        },
      ];

      const s2 = createEmptySession(DEMO_SNAPSHOT_SECOND, true);
      const g2 = buildDemoCommitGraph(true);
      s2.graphCommits = g2.commits;
      s2.graphHasMore = g2.hasMore;
      if (s2.selectedBranch) {
        s2.commits = buildDemoCommits(s2.selectedBranch.shortName);
      }

      const paths = [DEMO_SNAPSHOT.repoPath, DEMO_SNAPSHOT_SECOND.repoPath];
      set({
        openedRepoPaths: paths,
        managedRepoPaths: paths,
        activeRepoPath: DEMO_SNAPSHOT.repoPath,
        repoGroups: [
          {
            id: "demo-grp-1",
            name: "核心业务线（前后端演示组）",
            repoPaths: paths,
          },
        ],
        sessions: {
          [DEMO_SNAPSHOT.repoPath]: s1,
          [DEMO_SNAPSHOT_SECOND.repoPath]: s2,
        },
        ...projectSessionToTop(s1),
      });
      get().pushToast("info", "已加载多仓库演示工作区（共 2 个模拟仓库，可切顶部标签体验）");
    },

    pickAndOpenRepo: async () => {
      try {
        const selected = await api.pickGitRepositoryFolder();
        if (selected) {
          await get().openRepo(selected, false, true);
        }
      } catch (err) {
        get().pushToast("error", `打开目录选择框失败: ${String(err)}`);
      }
    },

    openRepo: async (repoPath, preserveSelection = false, activate = true) => {
      const prevSession = get().sessions[repoPath];
      const prevBranchName = preserveSelection
        ? prevSession?.selectedBranch?.name
        : undefined;

      if (activate && prevSession) {
        patchSession(repoPath, (s) => ({ ...s, loadingRepo: true }));
      } else if (activate) {
        set({ loadingRepo: true });
      }

      try {
        const snapshot = await api.openRepository(repoPath);
        const realPath = snapshot.repoPath;

        const state = get();
        const updatedRecent = [
          realPath,
          ...state.recentRepos.filter((p) => p !== realPath),
        ].slice(0, 8);
        saveJsonItem(RECENT_REPOS_KEY, updatedRecent);

        const nextManaged = Array.from(
          new Set([...state.managedRepoPaths, realPath])
        );
        saveJsonItem(MANAGED_REPOS_KEY, nextManaged);

        const shouldAddTab = activate || state.openedRepoPaths.includes(realPath);
        const nextOpened = shouldAddTab
          ? activate && !preserveSelection
            ? [realPath, ...state.openedRepoPaths.filter((p) => p !== realPath)]
            : Array.from(new Set([...state.openedRepoPaths, realPath]))
          : state.openedRepoPaths;
        saveJsonItem(OPENED_REPOS_KEY, nextOpened);

        const baseSession =
          state.sessions[realPath] ?? createEmptySession(snapshot, false);

        const matchedRemote = prevBranchName
          ? snapshot.remoteBranches.find((r) => r.name === prevBranchName)
          : undefined;

        const nextBranch = prevBranchName
          ? snapshot.branches.find((b) => b.name === prevBranchName) ??
            (matchedRemote ? remoteBranchToBranchInfo(matchedRemote) : undefined) ??
            snapshot.branches.find((b) => b.isCurrent) ??
            null
          : baseSession.selectedBranch
          ? snapshot.branches.find((b) => b.name === baseSession.selectedBranch?.name) ??
            snapshot.branches.find((b) => b.isCurrent) ??
            snapshot.branches[0] ??
            null
          : snapshot.branches.find((b) => b.isCurrent) ??
            snapshot.branches[0] ??
            null;

        const nextSession: RepoSession = {
          ...baseSession,
          repoPath: realPath,
          snapshot,
          isDemoMode: false,
          loadingRepo: false,
          loadingHotfix: true,
          selectedBranch: nextBranch,
        };

        const nextActive = activate ? realPath : state.activeRepoPath;
        if (activate) {
          saveStringItem(ACTIVE_REPO_KEY, realPath);
        }

        set((cur) => {
          const prevHotfixCount =
            cur.repoSummaries[realPath]?.missingHotfixCount ??
            countMissingHotfixFromReports(baseSession.hotfixReports);
          const nextSummaries = {
            ...cur.repoSummaries,
            [realPath]: summaryFromSnapshot(snapshot, prevHotfixCount),
          };
          saveJsonItem(REPO_SUMMARIES_KEY, nextSummaries);
          refreshedSummariesInSession.add(realPath);
          return {
            recentRepos: updatedRecent,
            managedRepoPaths: nextManaged,
            openedRepoPaths: nextOpened,
            activeRepoPath: nextActive,
            repoSummaries: nextSummaries,
            sessions: { ...cur.sessions, [realPath]: nextSession },
            ...(nextActive === realPath ? projectSessionToTop(nextSession) : {}),
          };
        });

        if (nextActive === realPath || preserveSelection) {
          void get().loadCommitGraph({ repoPath: realPath });
        }

        if (nextBranch && (nextActive === realPath || preserveSelection)) {
          void (async () => {
            try {
              const commits = await api.getBranchCommits(
                realPath,
                nextBranch.name,
                snapshot.baseBranch,
                80
              );
              patchSession(realPath, (s) => ({
                ...s,
                commits,
                loadingCommits: false,
              }));
              if (commits.length > 0 && !preserveSelection) {
                const firstHash = commits[0].hash;
                try {
                  const detail = await api.getCommitDetail(realPath, firstHash);
                  patchSession(realPath, (s) => ({
                    ...s,
                    selectedCommitDetail: detail,
                  }));
                  if (detail.files.length > 0) {
                    const diff = await api.getCommitFileDiff(
                      realPath,
                      detail.hash,
                      detail.files[0].path
                    );
                    patchSession(realPath, (s) => ({
                      ...s,
                      selectedFileDiff: diff,
                    }));
                  }
                } catch {
                  // 忽略首次详情读取失败
                }
              }
            } catch {
              patchSession(realPath, (s) => ({ ...s, loadingCommits: false }));
            }
          })();
        }

        void get().loadWorkingStatus(realPath);

        void (async () => {
          try {
            const reports = await api.scanHotfixSync(realPath);
            patchSession(realPath, (s) => ({
              ...s,
              hotfixReports: reports,
              loadingHotfix: false,
            }));
            const missingCount = countMissingHotfixFromReports(reports);
            set((cur) => {
              const prev = cur.repoSummaries[realPath];
              if (!prev) return cur;
              const nextSummaries = {
                ...cur.repoSummaries,
                [realPath]: {
                  ...prev,
                  missingHotfixCount: missingCount,
                  updatedAt: Math.floor(Date.now() / 1000),
                },
              };
              saveJsonItem(REPO_SUMMARIES_KEY, nextSummaries);
              return { repoSummaries: nextSummaries };
            });
          } catch {
            patchSession(realPath, (s) => ({
              ...s,
              hotfixReports: [],
              loadingHotfix: false,
            }));
          }
        })();

        void (async () => {
          try {
            const backups = await api.listBackups(realPath);
            patchSession(realPath, (s) => ({ ...s, backups }));
          } catch {
            patchSession(realPath, (s) => ({ ...s, backups: [] }));
          }
        })();

        void get().loadStashes(realPath);
        void get().loadTags(realPath);

        void get().loadAccountsAndMrs(realPath);
      } catch (err) {
        if (activate) {
          set({ loadingRepo: false });
        }
        get().pushToast("error", String(err));
      }
    },

    refreshRepo: async (targetRepoPath) => {
      const path = targetRepoPath ?? get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) return;
      await get().openRepo(path, true, get().activeRepoPath === path);
    },

    fetchAllRemote: async (targetRepoPath, remoteName, silentModal = false) => {
      const path = targetRepoPath ?? get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) return;

      patchSession(path, (s) => ({ ...s, fetchingRemote: true }));
      const opId = silentModal
        ? undefined
        : useGitOpModalStore
            .getState()
            .startOp(
              remoteName
                ? `同步远端 ${remoteName} (Git Fetch)`
                : "同步全部远端 (Git Fetch)",
              `${session.snapshot.repoName} · 当前分支 ${session.snapshot.currentBranch}`
            );

      try {
        const res = await api.fetchRemote(path, remoteName, opId);
        if (opId) {
          useGitOpModalStore.getState().finishOp(opId, {
            status: res.ok ? "success" : "error",
            message: res.message,
            logs: res.logs,
          });
        } else if (res.ok) {
          get().pushToast(
            "success",
            remoteName
              ? `${session.snapshot.repoName} 已刷新远端 ${remoteName}`
              : `${session.snapshot.repoName} 已完成 Fetch 同步`
          );
        } else {
          get().pushToast("error", res.message);
        }
        if (res.ok) {
          await get().openRepo(path, true, get().activeRepoPath === path);
        }
      } catch (err) {
        if (opId) {
          useGitOpModalStore.getState().finishOp(opId, {
            status: "error",
            message: `Fetch 失败: ${String(err)}`,
          });
        } else {
          get().pushToast("error", `Fetch 失败: ${String(err)}`);
        }
      } finally {
        patchSession(path, (s) => ({ ...s, fetchingRemote: false }));
      }
    },

    generateWorkflowConfig: async () => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) return;
      try {
        const filePath = await api.initWorkflowConfig(path);
        get().pushToast("success", `已生成规范配置: ${filePath}`);
        await get().openRepo(path, true, true);
      } catch (err) {
        get().pushToast("error", `生成配置文件失败: ${String(err)}`);
      }
    },

    selectBranch: async (branch) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      if (!branch) {
        patchSession(path, (s) => ({
          ...s,
          selectedBranch: null,
          commits: [],
          loadingCommits: false,
          selectedCommitDetail: null,
          selectedFileDiff: null,
        }));
        return;
      }

      if (session.isDemoMode) {
        const demoCommits = buildDemoCommits(branch.shortName);
        patchSession(path, (s) => ({
          ...s,
          selectedBranch: branch,
          commits: demoCommits,
          loadingCommits: false,
        }));
        if (session.activeTab === "tree") {
          if (session.graphScope === "branch") {
            void get().loadCommitGraph({
              repoPath: path,
              branchOverride: branch.name,
            });
          } else {
            const targetInGraph = session.graphCommits.find((gc) =>
              gc.refs.some(
                (r) => r.name === branch.name || r.name === branch.shortName
              )
            );
            const targetHash = targetInGraph?.hash ?? demoCommits[0]?.hash;
            if (targetHash) void get().loadCommitDetail(targetHash);
          }
        }
        return;
      }

      patchSession(path, (s) => ({
        ...s,
        selectedBranch: branch,
        loadingCommits: true,
        commits: [],
      }));

      // 如果图谱当前处于单分支模式，则同步刷新图谱；若处于全分支模式，尝试定位到该分支顶端提交
      if (session.activeTab === "tree" && session.graphScope === "branch") {
        void get().loadCommitGraph({
          repoPath: path,
          branchOverride: branch.name,
        });
      }

      try {
        const commits = await api.getBranchCommits(
          path,
          branch.name,
          session.snapshot.baseBranch,
          80
        );
        patchSession(path, (s) => ({
          ...s,
          commits,
          loadingCommits: false,
        }));
        const latestSession = get().sessions[path];
        if (
          commits.length > 0 &&
          latestSession?.activeTab === "tree" &&
          latestSession.selectedCommitDetail?.hash !== commits[0].hash
        ) {
          void get().loadCommitDetail(commits[0].hash);
        }
      } catch (err) {
        patchSession(path, (s) => ({ ...s, loadingCommits: false }));
        get().pushToast("error", `读取提交记录失败: ${String(err)}`);
      }
    },

    loadCommitGraph: async (opts) => {
      const path = opts?.repoPath ?? get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      const scope = opts?.scope ?? session.graphScope;
      const includeRemotes =
        opts?.includeRemotes ?? session.graphIncludeRemotes;
      const sortMode = opts?.sortMode ?? session.graphSortMode;
      const limit = opts?.limit ?? session.graphLimit;
      const branchFilter =
        scope === "branch"
          ? opts?.branchOverride ??
            session.selectedBranch?.name ??
            session.snapshot.currentBranch
          : null;

      if (session.isDemoMode) {
        const res = buildDemoCommitGraph(includeRemotes, branchFilter);
        patchSession(path, (s) => ({
          ...s,
          graphScope: scope,
          graphIncludeRemotes: includeRemotes,
          graphSortMode: sortMode,
          graphLimit: limit,
          graphCommits: res.commits,
          graphHasMore: res.hasMore,
          loadingGraph: false,
        }));
        if (res.commits.length > 0 && !session.selectedCommitDetail) {
          void get().loadCommitDetail(res.commits[0].hash);
        }
        return;
      }

      patchSession(path, (s) => ({
        ...s,
        graphScope: scope,
        graphIncludeRemotes: includeRemotes,
        graphSortMode: sortMode,
        graphLimit: limit,
        loadingGraph: true,
      }));

      try {
        const res = await api.getCommitGraph(
          path,
          branchFilter,
          includeRemotes,
          sortMode,
          limit
        );
        patchSession(path, (s) => ({
          ...s,
          graphCommits: res.commits,
          graphHasMore: res.hasMore,
          loadingGraph: false,
        }));
        const latest = get().sessions[path];
        if (
          res.commits.length > 0 &&
          latest &&
          !latest.selectedCommitDetail &&
          get().activeRepoPath === path
        ) {
          void get().loadCommitDetail(res.commits[0].hash);
        }
      } catch (err) {
        patchSession(path, (s) => ({ ...s, loadingGraph: false }));
        get().pushToast("error", `加载提交图谱失败: ${String(err)}`);
      }
    },

    loadCommitDetail: async (commitHash) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      if (session.isDemoMode) {
        const detail = buildDemoCommitDetail(commitHash);
        patchSession(path, (s) => ({
          ...s,
          selectedCommitDetail: detail,
          loadingCommitDetail: false,
          selectedFileDiff:
            detail.files.length > 0
              ? buildDemoFileDiff(detail.files[0].path)
              : null,
        }));
        return;
      }

      patchSession(path, (s) => ({
        ...s,
        selectedStashRef: null,
        loadingCommitDetail: true,
        selectedCommitDetail: null,
        selectedFileDiff: null,
      }));
      try {
        const detail = await api.getCommitDetail(path, commitHash);
        patchSession(path, (s) => ({
          ...s,
          selectedCommitDetail: detail,
          loadingCommitDetail: false,
        }));
        if (detail.files.length > 0 && get().activeRepoPath === path) {
          void get().loadCommitFileDiff(detail.hash, detail.files[0].path);
        }
      } catch (err) {
        patchSession(path, (s) => ({ ...s, loadingCommitDetail: false }));
        get().pushToast("error", `读取提交明细失败: ${String(err)}`);
      }
    },

    loadCommitFileDiff: async (commitHash, filePath) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      if (session.isDemoMode) {
        patchSession(path, (s) => ({
          ...s,
          selectedFileDiff: buildDemoFileDiff(filePath),
          loadingFileDiff: false,
        }));
        return;
      }

      patchSession(path, (s) => ({ ...s, loadingFileDiff: true }));
      try {
        const diff = await api.getCommitFileDiff(path, commitHash, filePath);
        patchSession(path, (s) => ({
          ...s,
          selectedFileDiff: diff,
          loadingFileDiff: false,
        }));
      } catch (err) {
        patchSession(path, (s) => ({ ...s, loadingFileDiff: false }));
        get().pushToast("error", `读取文件差异失败: ${String(err)}`);
      }
    },

    clearCommitDetail: () => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      patchSession(path, (s) => ({
        ...s,
        selectedStashRef: null,
        selectedCommitDetail: null,
        selectedFileDiff: null,
      }));
    },

    loadWorkingStatus: async (targetRepoPath) => {
      const path = targetRepoPath ?? get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      if (session.isDemoMode) {
        patchSession(path, (s) => ({
          ...s,
          workingStatus: DEMO_WORKING_STATUS,
          loadingWorkingStatus: false,
        }));
        return;
      }

      patchSession(path, (s) => ({ ...s, loadingWorkingStatus: true }));
      try {
        const status = await api.getWorkingTreeStatus(path);
        patchSession(path, (s) => ({
          ...s,
          workingStatus: status,
          loadingWorkingStatus: false,
        }));
      } catch {
        patchSession(path, (s) => ({ ...s, loadingWorkingStatus: false }));
      }
    },

    loadWorkingFileDiff: async (filePath, staged) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      if (session.isDemoMode) {
        patchSession(path, (s) => ({
          ...s,
          selectedFileDiff: buildDemoFileDiff(filePath),
          loadingFileDiff: false,
        }));
        return;
      }

      patchSession(path, (s) => ({ ...s, loadingFileDiff: true }));
      try {
        const diff = await api.getWorkingFileDiff(path, filePath, staged);
        patchSession(path, (s) => ({
          ...s,
          selectedFileDiff: diff,
          loadingFileDiff: false,
        }));
      } catch (err) {
        patchSession(path, (s) => ({ ...s, loadingFileDiff: false }));
        get().pushToast("error", `读取工作区文件差异失败: ${String(err)}`);
      }
    },

    stageFilesAction: async (paths, stageAll) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下仅展示暂存操作界面");
        return;
      }
      try {
        await api.stageFiles(path, paths, stageAll);
        await get().loadWorkingStatus(path);
      } catch (err) {
        get().pushToast("error", `暂存文件失败: ${String(err)}`);
      }
    },

    unstageFilesAction: async (paths, unstageAll) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下仅展示取消暂存操作界面");
        return;
      }
      try {
        await api.unstageFiles(path, paths, unstageAll);
        await get().loadWorkingStatus(path);
      } catch (err) {
        get().pushToast("error", `取消暂存失败: ${String(err)}`);
      }
    },

    discardFilesAction: async (trackedPaths, untrackedPaths) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持丢弃真实修改");
        return;
      }
      try {
        await api.discardFiles(path, trackedPaths, untrackedPaths);
        const total = trackedPaths.length + untrackedPaths.length;
        get().pushToast(
          "success",
          total > 1
            ? `已批量丢弃 ${total} 个文件的工作区改动`
            : "已丢弃选中的工作区改动"
        );
        patchSession(path, (s) => ({ ...s, selectedFileDiff: null }));
        await get().openRepo(path, true, get().activeRepoPath === path);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    applyHunkAction: async (patchText, mode, filePath) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持 Hunk 局部修改");
        return;
      }
      const cached = mode === "stage" || mode === "unstage";
      const reverse = mode === "unstage" || mode === "discard";
      try {
        await api.applyHunkPatch(path, patchText, cached, reverse);
        const label =
          mode === "stage"
            ? "已暂存选中代码块"
            : mode === "unstage"
            ? "已取消暂存选中代码块"
            : "已丢弃选中代码块改动";
        get().pushToast("success", label);
        await get().loadWorkingStatus(path);
        if (filePath) {
          await get().loadWorkingFileDiff(filePath, mode === "unstage");
        }
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    commitChangesAction: async (message, amend, pushAfter) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return false;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持真实提交代码");
        return false;
      }
      const title = pushAfter
        ? "提交并推送代码 (Commit & Push)"
        : amend
          ? "追加提交 (Commit --amend)"
          : "提交更改 (Git Commit)";
      const opId = useGitOpModalStore
        .getState()
        .startOp(
          title,
          `${session.snapshot.repoName} · 分支 ${session.snapshot.currentBranch}`
        );
      patchSession(path, (s) => ({ ...s, committing: true }));
      try {
        const res = await api.commitChanges(
          path,
          message,
          amend,
          pushAfter,
          opId
        );
        patchSession(path, (s) => ({
          ...s,
          committing: false,
          ...(res.ok ? { selectedFileDiff: null } : {}),
        }));
        useGitOpModalStore.getState().finishOp(opId, {
          status: res.ok ? "success" : "error",
          message: res.message,
          logs: res.logs,
        });
        await get().openRepo(path, true, get().activeRepoPath === path);
        return res.ok;
      } catch (err) {
        patchSession(path, (s) => ({ ...s, committing: false }));
        useGitOpModalStore.getState().finishOp(opId, {
          status: "error",
          message: String(err),
        });
        return false;
      }
    },

    checkoutBranchAction: async (branchName) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持真实切换分支");
        return;
      }
      const opId = useGitOpModalStore
        .getState()
        .startOp(
          "切换工作分支 (Git Checkout)",
          `${session.snapshot.repoName} · ${session.snapshot.currentBranch} → ${branchName}`
        );
      try {
        const res = await api.checkoutBranch(path, branchName, opId);
        const isWorkingTreeBlocked =
          !res.ok &&
          (res.message.includes("Your local changes") ||
            res.message.includes("would be overwritten") ||
            res.message.includes("Please commit your changes or stash them"));

        if (isWorkingTreeBlocked) {
          useGitOpModalStore.getState().closeModal();
          set({
            checkoutStashPrompt: {
              targetBranch: branchName,
              message: res.message,
            },
          });
          return;
        }

        useGitOpModalStore.getState().finishOp(opId, {
          status: res.ok ? "success" : "error",
          message: res.message,
          logs: res.logs,
        });
        if (res.ok) {
          await get().openRepo(path, true, get().activeRepoPath === path);
        }
      } catch (err) {
        useGitOpModalStore.getState().finishOp(opId, {
          status: "error",
          message: String(err),
        });
      }
    },

    openPullModal: (opts) =>
      set({
        pullModalOpen: true,
        pullModalPresetRemote: opts?.remote ?? null,
        pullModalPresetBranch: opts?.branch ?? null,
      }),
    closePullModal: () =>
      set({
        pullModalOpen: false,
        pullModalPresetRemote: null,
        pullModalPresetBranch: null,
      }),

    pullBranchAction: async (options) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return null;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持 Pull 拉取");
        return null;
      }
      const targetName = session.snapshot.currentBranch;
      const sourceRef = options.remoteBranch
        ? `${options.remote}/${options.remoteBranch}`
        : options.remote;
      const modeTag = options.rebase ? "Rebase" : "Merge";
      set({
        pullModalOpen: false,
        pullModalPresetRemote: null,
        pullModalPresetBranch: null,
      });
      const opId = useGitOpModalStore
        .getState()
        .startOp(
          `拉取远端更新 (${modeTag})`,
          `${session.snapshot.repoName} · ${sourceRef} → ${targetName}`
        );
      patchSession(path, (s) => ({ ...s, pullingBranch: true }));
      try {
        const res = await api.pullBranch(path, options, opId);
        patchSession(path, (s) => ({ ...s, pullingBranch: false }));
        if (res.hasConflicts) {
          useGitOpModalStore.getState().finishOp(opId, {
            status: "conflict",
            message: res.message,
            conflictFiles: res.conflictFiles,
            logs: res.logs,
          });
        } else {
          useGitOpModalStore.getState().finishOp(opId, {
            status: res.ok ? "success" : "error",
            message: res.message,
            logs: res.logs,
          });
        }
        await get().openRepo(path, true, get().activeRepoPath === path);
        return res;
      } catch (err) {
        patchSession(path, (s) => ({ ...s, pullingBranch: false }));
        useGitOpModalStore.getState().finishOp(opId, {
          status: "error",
          message: String(err),
        });
        return null;
      }
    },

    revertCommitAction: async (commitHash) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持 Revert 操作");
        return;
      }
      try {
        const msg = await api.revertCommit(path, commitHash);
        get().pushToast("success", msg);
        await get().openRepo(path, true, get().activeRepoPath === path);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    resetBranchAction: async (commitHash, mode) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持 Reset 回滚");
        return;
      }
      try {
        const msg = await api.resetBranchToCommit(path, commitHash, mode);
        get().pushToast("success", msg);
        await get().openRepo(path, true, get().activeRepoPath === path);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    deleteBranchAction: async (branchName, force, deleteRemote) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持删除分支");
        return;
      }
      try {
        const msg = await api.deleteBranch(
          path,
          branchName,
          force,
          deleteRemote
        );
        get().pushToast("success", msg);
        if (session.selectedBranch?.name === branchName) {
          patchSession(path, (s) => ({
            ...s,
            selectedBranch: null,
            commits: [],
            selectedCommitDetail: null,
          }));
        }
        await get().openRepo(path, true, get().activeRepoPath === path);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    triggerMergePreview: async (sourceBranch, targetBranch) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      if (sourceBranch === targetBranch) {
        get().pushToast("info", "源分支与目标分支相同，无需合并");
        return;
      }
      if (session.isDemoMode) {
        const src = session.snapshot.branches.find((b) => b.name === sourceBranch);
        const tgt = session.snapshot.branches.find((b) => b.name === targetBranch);
        const deny = session.snapshot.config.flowRules.deny.find(
          (d) => d.from === src?.role && d.to === tgt?.role
        );
        set({
          mergeModalOpen: true,
          previewingMerge: false,
          mergeExecuteResult: null,
          mergePreview: {
            sourceBranch,
            targetBranch,
            sourceRole: src?.role ?? "other",
            targetRole: tgt?.role ?? "other",
            ruleAllowed: !deny,
            ruleReason: deny?.reason ?? null,
            hasConflicts: false,
            conflictFiles: [],
            commitsToMerge: src?.ahead ?? 1,
            rawMessage: null,
          },
        });
        return;
      }
      set({
        previewingMerge: true,
        mergeModalOpen: true,
        mergePreview: null,
        mergeExecuteResult: null,
      });
      try {
        const result = await api.previewMerge(path, sourceBranch, targetBranch);
        set({ mergePreview: result, previewingMerge: false });
      } catch (err) {
        set({ previewingMerge: false, mergeModalOpen: false });
        get().pushToast("error", `冲突预检失败: ${String(err)}`);
      }
    },

    executeLocalMerge: async (noFf, pushAfter) => {
      const path = get().activeRepoPath;
      const preview = get().mergePreview;
      if (!path || path === "__overview__" || !preview) return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持实际修改仓库");
        return;
      }

      set({ executingMerge: true, mergeExecuteResult: null });
      try {
        const res = await api.executeMerge(
          path,
          preview.sourceBranch,
          preview.targetBranch,
          noFf,
          pushAfter
        );
        set({ executingMerge: false, mergeExecuteResult: res });
        if (res.success) {
          get().pushToast("success", res.message);
          await get().openRepo(path, true, get().activeRepoPath === path);
        } else {
          get().pushToast("error", res.message);
        }
      } catch (err) {
        set({ executingMerge: false });
        get().pushToast("error", `执行合并失败: ${String(err)}`);
      }
    },

    submitCreateMr: async (req) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return null;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持实际创建远端 MR/PR");
        return null;
      }
      set({ executingMerge: true });
      try {
        const mr = await api.createRemoteMr(path, req);
        set({ executingMerge: false });
        get().pushToast("success", `已创建合并请求 #${mr.number}: ${mr.title}`);
        await get().loadAccountsAndMrs(path);
        return mr;
      } catch (err) {
        set({ executingMerge: false });
        get().pushToast("error", String(err));
        return null;
      }
    },

    closeMergeModal: () =>
      set({
        mergeModalOpen: false,
        mergePreview: null,
        previewingMerge: false,
        executingMerge: false,
        mergeExecuteResult: null,
      }),

    openCreateBranchModal: (baseBranch) => {
      const preset =
        typeof baseBranch === "string" && baseBranch.trim()
          ? baseBranch.trim()
          : null;
      set({
        createBranchModalOpen: true,
        createBranchPresetBase: preset,
      });
    },
    closeCreateBranchModal: () =>
      set({ createBranchModalOpen: false, createBranchPresetBase: null }),

    submitCreateBranch: async (branchName, baseBranch, checkout, pushToRemote) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return false;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持创建真实分支");
        return false;
      }
      set({ creatingBranch: true });
      try {
        await api.createWorkflowBranch(
          path,
          branchName,
          baseBranch,
          checkout,
          pushToRemote
        );
        get().pushToast(
          "success",
          `已从 ${baseBranch} 创建分支 ${branchName}${checkout ? " 并切换过去" : ""}${
            pushToRemote ? "，且已推送至 origin" : ""
          }`
        );
        set({
          createBranchModalOpen: false,
          createBranchPresetBase: null,
          creatingBranch: false,
        });
        await get().openRepo(path, true, get().activeRepoPath === path);
        return true;
      } catch (err) {
        set({ creatingBranch: false });
        get().pushToast("error", `创建分支失败: ${String(err)}`);
        await get().openRepo(path, true, get().activeRepoPath === path);
        return false;
      }
    },

    pushBranch: async (branchName) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持推送分支");
        return;
      }
      const opId = useGitOpModalStore
        .getState()
        .startOp(
          "推送分支到远端 (Git Push)",
          `${session.snapshot.repoName} · ${branchName} → origin`
        );
      set({ pushingBranch: true });
      try {
        const res = await api.pushBranchToRemote(path, branchName, opId);
        set({ pushingBranch: false });
        useGitOpModalStore.getState().finishOp(opId, {
          status: res.ok ? "success" : "error",
          message: res.message,
          logs: res.logs,
        });
        if (res.ok) {
          await get().openRepo(path, true, get().activeRepoPath === path);
        }
      } catch (err) {
        set({ pushingBranch: false });
        useGitOpModalStore.getState().finishOp(opId, {
          status: "error",
          message: String(err),
        });
      }
    },

    openRebuildModal: () => set({ rebuildModalOpen: true, rebuildResult: null }),
    closeRebuildModal: () =>
      set({ rebuildModalOpen: false, rebuildingTest: false, rebuildResult: null }),

    runRebuildTest: async (
      targetBranch,
      baseBranch,
      featureBranches,
      dryRun,
      pushForce
    ) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return null;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下仅展示重组交互，请打开真实 Git 仓库执行");
        return null;
      }
      set({ rebuildingTest: true, rebuildResult: null });
      try {
        const res = await api.rebuildIntegrationBranch(
          path,
          targetBranch,
          baseBranch,
          featureBranches,
          dryRun,
          pushForce
        );
        set({ rebuildingTest: false, rebuildResult: res });
        if (res.success && !dryRun) {
          get().pushToast("success", res.message);
          await get().openRepo(path, true, get().activeRepoPath === path);
        } else if (!res.success) {
          get().pushToast("error", res.message);
        }
        return res;
      } catch (err) {
        set({ rebuildingTest: false });
        get().pushToast("error", `重建集成分支失败: ${String(err)}`);
        return null;
      }
    },

    runBatchHotfixSync: async (hotfixBranch, targetBranches, pushAfter) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return null;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持实际 Cherry-pick 回流");
        return null;
      }
      patchSession(path, (s) => ({
        ...s,
        syncingHotfix: true,
        lastBatchSyncResult: null,
      }));
      try {
        const res = await api.syncHotfixBatch(
          path,
          hotfixBranch,
          targetBranches,
          pushAfter
        );
        patchSession(path, (s) => ({
          ...s,
          syncingHotfix: false,
          lastBatchSyncResult: res,
        }));
        const okCount = res.outcomes.filter((o) => o.status === "synced").length;
        const failCount = res.outcomes.filter(
          (o) => o.status === "conflict" || o.status === "error"
        ).length;
        get().pushToast(
          failCount > 0 ? "info" : "success",
          `回流完成：成功 ${okCount} 个分支${failCount > 0 ? `，冲突/失败 ${failCount} 个` : ""}`
        );
        await get().openRepo(path, true, get().activeRepoPath === path);
        return res;
      } catch (err) {
        patchSession(path, (s) => ({ ...s, syncingHotfix: false }));
        get().pushToast("error", `批量回流失败: ${String(err)}`);
        return null;
      }
    },

    openBackupsModal: async () => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;
      set({ backupsModalOpen: true });
      if (session.isDemoMode) return;
      patchSession(path, (s) => ({ ...s, loadingBackups: true }));
      try {
        const backups = await api.listBackups(path);
        patchSession(path, (s) => ({
          ...s,
          backups,
          loadingBackups: false,
        }));
      } catch (err) {
        patchSession(path, (s) => ({ ...s, loadingBackups: false }));
        get().pushToast("error", `读取快照列表失败: ${String(err)}`);
      }
    },

    closeBackupsModal: () => set({ backupsModalOpen: false }),

    openConflictResolver: () => set({ conflictResolverOpen: true }),
    closeConflictResolver: () => set({ conflictResolverOpen: false }),
    openWorktreeModal: () => set({ worktreeModalOpen: true }),
    closeWorktreeModal: () => set({ worktreeModalOpen: false }),
    openBisectModal: () => set({ bisectModalOpen: true }),
    closeBisectModal: () => set({ bisectModalOpen: false }),
    openReleaseAssistant: () => set({ releaseAssistantOpen: true }),
    closeReleaseAssistant: () => set({ releaseAssistantOpen: false }),
    openWorkflowConfigModal: () => set({ workflowConfigModalOpen: true }),
    closeWorkflowConfigModal: () => set({ workflowConfigModalOpen: false }),
    openCommandPalette: () => set({ commandPaletteOpen: true }),
    closeCommandPalette: () => set({ commandPaletteOpen: false }),
    openWorkflowMacroModal: () => set({ workflowMacroOpen: true }),
    closeWorkflowMacroModal: () => set({ workflowMacroOpen: false }),
    openWorkspaceSyncModal: () => set({ workspaceSyncModalOpen: true }),
    closeWorkspaceSyncModal: () => set({ workspaceSyncModalOpen: false }),

    mergeRemoteMrAction: async (mrNumber, mergeMethod, removeSourceBranch) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持在平台合并 MR/PR");
        return;
      }
      try {
        const msg = await api.mergeRemoteMr(
          path,
          mrNumber,
          mergeMethod,
          removeSourceBranch
        );
        get().pushToast("success", msg);
        await get().openRepo(path, true, true);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    rollbackToSnapshot: async (backupRef, targetBranch) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) return;
      try {
        const msg = await api.rollbackBackup(path, backupRef, targetBranch);
        get().pushToast("success", msg);
        set({ backupsModalOpen: false });
        await get().openRepo(path, true, get().activeRepoPath === path);
      } catch (err) {
        get().pushToast("error", `回滚失败: ${String(err)}`);
      }
    },

    openPlatformModal: async () => {
      set({ platformModalOpen: true });
      if (!get().isDemoMode && api.isNativeBackendAvailable()) {
        try {
          const accounts = await api.listPlatformAccounts();
          set({ platformAccounts: accounts });
        } catch {
          // 忽略读取异常
        }
      }
    },

    closePlatformModal: () => set({ platformModalOpen: false }),

    loadAccountsAndMrs: async (repoPath) => {
      if (!api.isNativeBackendAvailable()) return;
      try {
        const accounts = await api.listPlatformAccounts();
        set({ platformAccounts: accounts });
        if (repoPath) {
          patchSession(repoPath, (s) => ({ ...s, loadingMrs: true }));
          const mrRes = await api.fetchRemoteMrs(repoPath);
          patchSession(repoPath, (s) => ({
            ...s,
            matchedAccount: mrRes.matchedAccount,
            remoteIdentity: mrRes.remoteIdentity,
            remoteMrs: mrRes.mergeRequests,
            mrWarning: mrRes.warning,
            loadingMrs: false,
          }));
        }
      } catch (err) {
        if (repoPath) {
          patchSession(repoPath, (s) => ({
            ...s,
            loadingMrs: false,
            mrWarning: String(err),
          }));
        }
      }
    },

    saveAccount: async (payload) => {
      if (!api.isNativeBackendAvailable()) {
        get().pushToast("info", "演示模式下无法写入系统凭据管理器");
        return false;
      }
      try {
        const saved = await api.savePlatformAccount(payload);
        get().pushToast(
          "success",
          `已验证并保存 ${saved.platformType.toUpperCase()} 账号 (${saved.username ?? saved.name})`
        );
        const cur = get().activeRepoPath;
        await get().loadAccountsAndMrs(
          cur && cur !== "__overview__" ? cur : undefined
        );
        return true;
      } catch (err) {
        get().pushToast("error", String(err));
        return false;
      }
    },

    removeAccount: async (accountId) => {
      if (!api.isNativeBackendAvailable()) return;
      try {
        await api.deletePlatformAccount(accountId);
        get().pushToast("success", "已删除平台账号及对应本地凭据");
        const cur = get().activeRepoPath;
        await get().loadAccountsAndMrs(
          cur && cur !== "__overview__" ? cur : undefined
        );
      } catch (err) {
        get().pushToast("error", `删除账号失败: ${String(err)}`);
      }
    },

    /* ================= 日常高频扩展动作 ================= */

    openCleanBranchesModal: () => set({ cleanBranchesModalOpen: true }),
    closeCleanBranchesModal: () => set({ cleanBranchesModalOpen: false }),

    scanStaleBranchesAction: async () => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return [];
      const session = get().sessions[path];
      if (!session || session.isDemoMode) return [];
      try {
        return await api.scanStaleBranches(path, session.snapshot.baseBranch);
      } catch (err) {
        get().pushToast("error", `扫描陈旧分支失败: ${String(err)}`);
        return [];
      }
    },

    deleteBranchesBatchAction: async (branchNames, force) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return null;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持批量清理分支");
        return null;
      }
      try {
        const res = await api.deleteBranchesBatch(path, branchNames, force);
        if (res.deleted.length > 0) {
          get().pushToast(
            "success",
            `已清理 ${res.deleted.length} 个本地分支${
              res.backupRefs.length > 0 ? "（已自动生成安全快照）" : ""
            }`
          );
          await get().openRepo(path, true, get().activeRepoPath === path);
        }
        if (res.failed.length > 0) {
          get().pushToast(
            "error",
            `有 ${res.failed.length} 个分支未能删除，请查看详情`
          );
        }
        return res;
      } catch (err) {
        get().pushToast("error", `批量清理分支失败: ${String(err)}`);
        return null;
      }
    },

    openCreateTagModal: (targetRef) => {
      const preset =
        typeof targetRef === "string" && targetRef.trim()
          ? targetRef.trim()
          : null;
      set({
        createTagModalOpen: true,
        createTagPresetTarget: preset,
      });
    },
    closeCreateTagModal: () =>
      set({ createTagModalOpen: false, createTagPresetTarget: null }),

    loadTags: async (targetRepoPath) => {
      const path = targetRepoPath ?? get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) return;
      try {
        const tags = await api.listTags(path);
        patchSession(path, (s) => ({ ...s, tags }));
      } catch {
        // 忽略读取异常
      }
    },

    createTagAction: async (tagName, targetRef, annotated, message, pushAfter) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return false;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持创建真实标签");
        return false;
      }
      try {
        const res = await api.createTag(
          path,
          tagName,
          targetRef,
          annotated,
          message,
          pushAfter
        );
        if (res.ok) {
          get().pushToast("success", res.message);
          set({ createTagModalOpen: false, createTagPresetTarget: null });
          await get().loadTags(path);
          await get().loadCommitGraph({ repoPath: path });
          return true;
        }
        get().pushToast("error", res.message);
        return false;
      } catch (err) {
        get().pushToast("error", `创建标签失败: ${String(err)}`);
        return false;
      }
    },

    pushTagAction: async (tagName) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持推送标签");
        return;
      }
      try {
        const res = await api.pushTag(path, tagName);
        get().pushToast(res.ok ? "success" : "error", res.message);
      } catch (err) {
        get().pushToast("error", `推送标签失败: ${String(err)}`);
      }
    },

    deleteTagAction: async (tagName, deleteRemote) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持删除标签");
        return;
      }
      try {
        const msg = await api.deleteTag(path, tagName, deleteRemote);
        get().pushToast("success", msg);
        await get().loadTags(path);
        await get().loadCommitGraph({ repoPath: path });
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    openCreateStashModal: () => set({ createStashModalOpen: true }),
    closeCreateStashModal: () => set({ createStashModalOpen: false }),
    dismissCheckoutStashPrompt: () => set({ checkoutStashPrompt: null }),

    stashAndCheckoutAction: async (message, includeUntracked = true) => {
      const prompt = get().checkoutStashPrompt;
      const path = get().activeRepoPath;
      if (!prompt || !path || path === "__overview__") return;
      set({ checkoutStashPrompt: null });

      const stashMsg =
        message?.trim() || `切换至 ${prompt.targetBranch} 前自动贮藏`;
      const stashOk = await get().createStashAction(stashMsg, includeUntracked);
      if (stashOk) {
        await get().checkoutBranchAction(prompt.targetBranch);
      }
    },

    loadStashes: async (targetRepoPath) => {
      const path = targetRepoPath ?? get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) return;
      try {
        const stashes = await api.listStashes(path);
        patchSession(path, (s) => ({ ...s, stashes }));
      } catch {
        // 忽略读取异常
      }
    },

    loadStashDetail: async (stashRef) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      if (session.isDemoMode) {
        const detail = buildDemoCommitDetail(stashRef);
        patchSession(path, (s) => ({
          ...s,
          selectedStashRef: stashRef,
          selectedCommitDetail: detail,
          loadingCommitDetail: false,
          selectedFileDiff:
            detail.files.length > 0
              ? buildDemoFileDiff(detail.files[0].path)
              : null,
        }));
        return;
      }

      patchSession(path, (s) => ({
        ...s,
        selectedStashRef: stashRef,
        loadingCommitDetail: true,
        selectedCommitDetail: null,
        selectedFileDiff: null,
      }));
      try {
        const detail = await api.getStashDetail(path, stashRef);
        patchSession(path, (s) => ({
          ...s,
          selectedCommitDetail: detail,
          loadingCommitDetail: false,
        }));
        if (detail.files.length > 0 && get().activeRepoPath === path) {
          void get().loadStashFileDiff(stashRef, detail.files[0].path);
        }
      } catch (err) {
        patchSession(path, (s) => ({ ...s, loadingCommitDetail: false }));
        get().pushToast("error", `读取 Stash 详情失败: ${String(err)}`);
      }
    },

    loadStashFileDiff: async (stashRef, filePath) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session) return;

      if (session.isDemoMode) {
        patchSession(path, (s) => ({
          ...s,
          selectedFileDiff: buildDemoFileDiff(filePath),
          loadingFileDiff: false,
        }));
        return;
      }

      patchSession(path, (s) => ({ ...s, loadingFileDiff: true }));
      try {
        const diff = await api.getStashFileDiff(path, stashRef, filePath);
        patchSession(path, (s) => ({
          ...s,
          selectedFileDiff: diff,
          loadingFileDiff: false,
        }));
      } catch (err) {
        patchSession(path, (s) => ({ ...s, loadingFileDiff: false }));
        get().pushToast("error", `读取 Stash 文件差异失败: ${String(err)}`);
      }
    },

    createStashAction: async (message, includeUntracked) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return false;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持创建真实 Stash");
        return false;
      }
      try {
        const res = await api.createStash(path, message, includeUntracked);
        if (res.ok) {
          get().pushToast("success", res.message);
          set({ createStashModalOpen: false });
          await get().openRepo(path, true, get().activeRepoPath === path);
          return true;
        }
        get().pushToast("info", res.message);
        return false;
      } catch (err) {
        get().pushToast("error", `创建 Stash 失败: ${String(err)}`);
        return false;
      }
    },

    applyStashAction: async (stashRef, pop) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持应用 Stash");
        return;
      }
      try {
        const res = await api.applyStash(path, stashRef, pop);
        get().pushToast(res.ok ? "success" : "error", res.message);
        if (pop && res.ok && get().selectedStashRef === stashRef) {
          patchSession(path, (s) => ({
            ...s,
            selectedStashRef: null,
            selectedCommitDetail: null,
            selectedFileDiff: null,
          }));
        }
        await get().openRepo(path, true, get().activeRepoPath === path);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    dropStashAction: async (stashRef) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持删除 Stash");
        return;
      }
      try {
        const msg = await api.dropStash(path, stashRef);
        get().pushToast("success", msg);
        if (get().selectedStashRef === stashRef) {
          patchSession(path, (s) => ({
            ...s,
            selectedStashRef: null,
            selectedCommitDetail: null,
            selectedFileDiff: null,
          }));
        }
        await get().loadStashes(path);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    addToGitignoreAction: async (patterns, useLocalExclude) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (!session || session.isDemoMode) {
        get().pushToast("info", "演示模式下不支持修改忽略配置");
        return;
      }
      try {
        const msg = await api.addToGitignore(path, patterns, useLocalExclude);
        get().pushToast("success", msg);
        await get().openRepo(path, true, get().activeRepoPath === path);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    openInFileManagerAction: async (relativePath) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (session?.isDemoMode) {
        get().pushToast("info", "演示路径为虚拟目录");
        return;
      }
      try {
        await api.openInFileManager(path, relativePath);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    openInTerminalAction: async () => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (session?.isDemoMode) {
        get().pushToast("info", "演示路径为虚拟目录");
        return;
      }
      try {
        await api.openInTerminal(path);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

    openInEditorAction: async (editor, relativePath) => {
      const path = get().activeRepoPath;
      if (!path || path === "__overview__") return;
      const session = get().sessions[path];
      if (session?.isDemoMode) {
        get().pushToast("info", "演示路径为虚拟目录");
        return;
      }
      try {
        await api.openInEditor(path, editor, relativePath);
      } catch (err) {
        get().pushToast("error", String(err));
      }
    },

  };
});
