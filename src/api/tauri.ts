import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  isMcpAppRuntime,
  isNativeBackendAvailable,
  isTauriRuntime,
  isVscodeWebviewRuntime,
  notifyWebviewReady,
  subscribeMcpRepoIntent,
  transportInvoke,
  transportListen,
  transportOpenExternalUrl,
  transportPickFolder,
} from "./transport";
import type {
  BackupSnapshot,
  BatchBranchCleanResult,
  BatchHotfixSyncResult,
  BatchRepoOpItem,
  BisectStatus,
  CommitCompareResult,
  CommitDetail,
  CommitGraphResponse,
  CommitItem,
  ConflictState,
  CreateMrRequest,
  FileConflictData,
  FileDiffView,
  FileHistoryItem,
  GitOpResult,
  GitProgressEvent,
  HotfixSyncReport,
  MergeExecuteResult,
  MergePreviewResult,
  MergeRequestInfo,
  MultiRepoCommitReport,
  MultiRepoStatsReport,
  ReleaseDiscoveryReport,
  ReleasePreflightInput,
  ReleasePreflightReport,
  PlatformAccount,
  PullBranchOptions,
  PullBranchResult,
  RebasePlanEntry,
  RebuildTestResult,
  ReflogItem,
  ReleaseNotesReport,
  RemoteMrSyncResult,
  RepoSnapshot,
  RepoSummaryItem,
  SaveAccountPayload,
  ScannedRepoItem,
  StagedRiskReport,
  StaleBranchItem,
  StashItem,
  SyncWorkflowConfigItem,
  TagItem,
  UninstallInfo,
  WorkflowConfig,
  WorkingTreeStatus,
  WorktreeItem,
} from "../types/git";

export {
  isMcpAppRuntime,
  isNativeBackendAvailable,
  isTauriRuntime,
  isVscodeWebviewRuntime,
  notifyWebviewReady,
  subscribeMcpRepoIntent,
};

const invoke = transportInvoke;

export async function pickGitRepositoryFolder(): Promise<string | null> {
  return transportPickFolder("选择本地 Git 仓库根目录");
}

export async function openRepository(repoPath: string): Promise<RepoSnapshot> {
  return invoke<RepoSnapshot>("open_repository", { repoPath });
}

export async function initWorkflowConfig(repoPath: string): Promise<string> {
  return invoke<string>("init_workflow_config", { repoPath });
}

export async function previewMerge(
  repoPath: string,
  sourceBranch: string,
  targetBranch: string
): Promise<MergePreviewResult> {
  return invoke<MergePreviewResult>("preview_merge", {
    repoPath,
    sourceBranch,
    targetBranch,
  });
}

export async function getBranchCommits(
  repoPath: string,
  branch: string,
  baseBranch?: string,
  limit = 60
): Promise<CommitItem[]> {
  return invoke<CommitItem[]>("get_branch_commits", {
    repoPath,
    branch,
    baseBranch: baseBranch ?? null,
    limit,
  });
}

export async function scanHotfixSync(
  repoPath: string
): Promise<HotfixSyncReport[]> {
  return invoke<HotfixSyncReport[]>("scan_hotfix_sync", { repoPath });
}

export async function createWorkflowBranch(
  repoPath: string,
  branchName: string,
  baseBranch: string,
  checkout: boolean,
  pushToRemote: boolean
): Promise<void> {
  return invoke<void>("create_workflow_branch", {
    repoPath,
    branchName,
    baseBranch,
    checkout,
    pushToRemote,
  });
}

export async function pushBranchToRemote(
  repoPath: string,
  branchName: string,
  opId?: string
): Promise<GitOpResult> {
  return invoke<GitOpResult>("push_branch_to_remote", {
    repoPath,
    branchName,
    opId: opId ?? null,
  });
}

export async function fetchRemote(
  repoPath: string,
  remoteName?: string | null,
  opId?: string
): Promise<GitOpResult> {
  return invoke<GitOpResult>("fetch_remote", {
    repoPath,
    remoteName: remoteName ?? null,
    opId: opId ?? null,
  });
}

/* ================= Phase 2 IPC 接口 ================= */

export async function executeMerge(
  repoPath: string,
  sourceBranch: string,
  targetBranch: string,
  noFf: boolean,
  pushAfter: boolean
): Promise<MergeExecuteResult> {
  return invoke<MergeExecuteResult>("execute_merge", {
    repoPath,
    sourceBranch,
    targetBranch,
    noFf,
    pushAfter,
  });
}

export async function rebuildIntegrationBranch(
  repoPath: string,
  targetBranch: string,
  baseBranch: string,
  featureBranches: string[],
  dryRun: boolean,
  pushForce: boolean
): Promise<RebuildTestResult> {
  return invoke<RebuildTestResult>("rebuild_integration_branch", {
    repoPath,
    targetBranch,
    baseBranch,
    featureBranches,
    dryRun,
    pushForce,
  });
}

export async function syncHotfixBatch(
  repoPath: string,
  hotfixBranch: string,
  targetBranches: string[],
  pushAfter: boolean
): Promise<BatchHotfixSyncResult> {
  return invoke<BatchHotfixSyncResult>("sync_hotfix_batch", {
    repoPath,
    hotfixBranch,
    targetBranches,
    pushAfter,
  });
}

export async function listBackups(repoPath: string): Promise<BackupSnapshot[]> {
  return invoke<BackupSnapshot[]>("list_backups", { repoPath });
}

export async function rollbackBackup(
  repoPath: string,
  backupRef: string,
  targetBranch: string
): Promise<string> {
  return invoke<string>("rollback_backup", {
    repoPath,
    backupRef,
    targetBranch,
  });
}

export async function listPlatformAccounts(): Promise<PlatformAccount[]> {
  return invoke<PlatformAccount[]>("list_platform_accounts");
}

export async function savePlatformAccount(
  payload: SaveAccountPayload
): Promise<PlatformAccount> {
  return invoke<PlatformAccount>("save_platform_account", { payload });
}

export async function deletePlatformAccount(accountId: string): Promise<void> {
  return invoke<void>("delete_platform_account", { accountId });
}

export async function fetchRemoteMrs(
  repoPath: string
): Promise<RemoteMrSyncResult> {
  return invoke<RemoteMrSyncResult>("fetch_remote_mrs", { repoPath });
}

export async function createRemoteMr(
  repoPath: string,
  request: CreateMrRequest
): Promise<MergeRequestInfo> {
  return invoke<MergeRequestInfo>("create_remote_mr", { repoPath, request });
}

export async function openExternalUrl(url: string): Promise<void> {
  return transportOpenExternalUrl(url);
}

export async function subscribeRepoFsChange(
  handler: (repoPath: string) => void
): Promise<UnlistenFn | null> {
  if (!isNativeBackendAvailable()) return null;
  return transportListen<string>("repo-fs-changed", handler);
}

export async function subscribeRepoIndexChange(
  handler: (repoPath: string) => void
): Promise<UnlistenFn | null> {
  if (!isNativeBackendAvailable()) return null;
  return transportListen<string>("repo-index-changed", handler);
}

export async function subscribeWorkspaceRepos(
  handler: (repoPaths: string[]) => void
): Promise<UnlistenFn | null> {
  if (!isVscodeWebviewRuntime()) return null;
  return transportListen<string[]>("gbs:workspace-repos", handler);
}

/* ================= SourceTree 工作台高频 IPC ================= */

export async function getCommitDetail(
  repoPath: string,
  commitHash: string
): Promise<CommitDetail> {
  return invoke<CommitDetail>("get_commit_detail", { repoPath, commitHash });
}

export async function getCommitFileDiff(
  repoPath: string,
  commitHash: string,
  filePath: string
): Promise<FileDiffView> {
  return invoke<FileDiffView>("get_commit_file_diff", {
    repoPath,
    commitHash,
    filePath,
  });
}

export async function getWorkingTreeStatus(
  repoPath: string
): Promise<WorkingTreeStatus> {
  return invoke<WorkingTreeStatus>("get_working_tree_status", { repoPath });
}

export async function getWorkingFileDiff(
  repoPath: string,
  filePath: string,
  staged: boolean
): Promise<FileDiffView> {
  return invoke<FileDiffView>("get_working_file_diff", {
    repoPath,
    filePath,
    staged,
  });
}

export async function stageFiles(
  repoPath: string,
  paths: string[],
  stageAll: boolean
): Promise<void> {
  return invoke<void>("stage_files", { repoPath, paths, stageAll });
}

export async function unstageFiles(
  repoPath: string,
  paths: string[],
  unstageAll: boolean
): Promise<void> {
  return invoke<void>("unstage_files", { repoPath, paths, unstageAll });
}

export async function discardFiles(
  repoPath: string,
  trackedPaths: string[],
  untrackedPaths: string[]
): Promise<void> {
  return invoke<void>("discard_files", {
    repoPath,
    trackedPaths,
    untrackedPaths,
  });
}

export async function commitChanges(
  repoPath: string,
  message: string,
  amend: boolean,
  pushAfter: boolean,
  opId?: string
): Promise<GitOpResult> {
  return invoke<GitOpResult>("commit_changes", {
    repoPath,
    message,
    amend,
    pushAfter,
    opId: opId ?? null,
  });
}

export async function checkoutBranch(
  repoPath: string,
  branchName: string,
  opId?: string
): Promise<GitOpResult> {
  return invoke<GitOpResult>("checkout_branch", {
    repoPath,
    branchName,
    opId: opId ?? null,
  });
}

export async function pullBranch(
  repoPath: string,
  options: PullBranchOptions,
  opId?: string
): Promise<PullBranchResult> {
  return invoke<PullBranchResult>("pull_branch", {
    repoPath,
    options,
    opId: opId ?? null,
  });
}

export async function subscribeGitOpProgress(
  handler: (event: GitProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isNativeBackendAvailable()) return () => {};
  return transportListen<GitProgressEvent>("git://op-progress", handler);
}

export async function revertCommit(
  repoPath: string,
  commitHash: string
): Promise<string> {
  return invoke<string>("revert_commit", { repoPath, commitHash });
}

export async function resetBranchToCommit(
  repoPath: string,
  commitHash: string,
  mode: "soft" | "mixed" | "hard"
): Promise<string> {
  return invoke<string>("reset_branch_to_commit", {
    repoPath,
    commitHash,
    mode,
  });
}

export async function deleteBranch(
  repoPath: string,
  branchName: string,
  force: boolean,
  deleteRemote: boolean
): Promise<string> {
  return invoke<string>("delete_branch", {
    repoPath,
    branchName,
    force,
    deleteRemote,
  });
}

/* ================= 多仓库管理 IPC ================= */

export async function pickDirectoryFolder(
  title = "选择目录"
): Promise<string | null> {
  return transportPickFolder(title);
}

export async function unwatchRepository(repoPath: string): Promise<void> {
  return invoke<void>("unwatch_repository", { repoPath });
}

export async function scanGitRepositories(
  rootDir: string,
  maxDepth = 2
): Promise<ScannedRepoItem[]> {
  return invoke<ScannedRepoItem[]>("scan_git_repositories", {
    rootDir,
    maxDepth,
  });
}

export async function batchFetchRepositories(
  repoPaths: string[]
): Promise<BatchRepoOpItem[]> {
  return invoke<BatchRepoOpItem[]>("batch_fetch_repositories", { repoPaths });
}

export async function batchCreateBranch(
  repoPaths: string[],
  branchName: string,
  baseBranchOverride: string | null,
  checkout: boolean,
  pushToRemote: boolean
): Promise<BatchRepoOpItem[]> {
  return invoke<BatchRepoOpItem[]>("batch_create_branch", {
    repoPaths,
    branchName,
    baseBranchOverride,
    checkout,
    pushToRemote,
  });
}

export async function getCommitGraph(
  repoPath: string,
  branchFilter: string | null,
  includeRemotes: boolean,
  sortMode: "date" | "topo",
  limit = 150
): Promise<CommitGraphResponse> {
  return invoke<CommitGraphResponse>("get_commit_graph", {
    repoPath,
    branchFilter,
    includeRemotes,
    sortMode,
    limit,
  });
}

export async function getRepoSummaries(
  repoPaths: string[]
): Promise<RepoSummaryItem[]> {
  return invoke<RepoSummaryItem[]>("get_repo_summaries", { repoPaths });
}

export async function getLaunchRepoArg(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("get_launch_repo_arg");
}

export async function getUninstallInfo(): Promise<UninstallInfo> {
  return invoke<UninstallInfo>("get_uninstall_info");
}

export async function uninstallClient(
  clearUserData: boolean
): Promise<string> {
  return invoke<string>("uninstall_client", { clearUserData });
}

export interface PluginUpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  assetName: string;
  assetSize: number;
  releaseUrl: string;
}

export interface PluginUpgradeExecuteResult {
  previousVersion: string;
  newVersion: string;
  upgraded: boolean;
  syncedPlugins: boolean;
  message: string;
}

export async function checkPluginUpdate(): Promise<PluginUpdateCheckResult> {
  return invoke<PluginUpdateCheckResult>("check_plugin_update", {});
}

export async function executePluginUpgrade(
  force = false,
  syncPlugins = true
): Promise<PluginUpgradeExecuteResult> {
  return invoke<PluginUpgradeExecuteResult>("execute_plugin_upgrade", {
    force,
    syncPlugins,
  });
}

/* ================= 日常高频扩展 IPC ================= */

export async function addToGitignore(
  repoPath: string,
  patterns: string[],
  useLocalExclude: boolean
): Promise<string> {
  return invoke<string>("add_to_gitignore", {
    repoPath,
    patterns,
    useLocalExclude,
  });
}

export async function openInFileManager(
  repoPath: string,
  relativePath?: string | null
): Promise<void> {
  return invoke<void>("open_in_file_manager", {
    repoPath,
    relativePath: relativePath ?? null,
  });
}

export async function openInTerminal(repoPath: string): Promise<void> {
  return invoke<void>("open_in_terminal", { repoPath });
}

export async function openInEditor(
  repoPath: string,
  editor: "cursor" | "code",
  relativePath?: string | null
): Promise<void> {
  return invoke<void>("open_in_editor", {
    repoPath,
    relativePath: relativePath ?? null,
    editor,
  });
}

export async function scanStaleBranches(
  repoPath: string,
  baseBranch?: string | null
): Promise<StaleBranchItem[]> {
  return invoke<StaleBranchItem[]>("scan_stale_branches", {
    repoPath,
    baseBranch: baseBranch ?? null,
  });
}

export async function deleteBranchesBatch(
  repoPath: string,
  branchNames: string[],
  force: boolean
): Promise<BatchBranchCleanResult> {
  return invoke<BatchBranchCleanResult>("delete_branches_batch", {
    repoPath,
    branchNames,
    force,
  });
}

export async function listStashes(repoPath: string): Promise<StashItem[]> {
  return invoke<StashItem[]>("list_stashes", { repoPath });
}

export async function getStashDetail(
  repoPath: string,
  stashRef: string
): Promise<CommitDetail> {
  return invoke<CommitDetail>("get_stash_detail", { repoPath, stashRef });
}

export async function getStashFileDiff(
  repoPath: string,
  stashRef: string,
  filePath: string
): Promise<FileDiffView> {
  return invoke<FileDiffView>("get_stash_file_diff", {
    repoPath,
    stashRef,
    filePath,
  });
}

export async function createStash(
  repoPath: string,
  message: string | null,
  includeUntracked: boolean
): Promise<GitOpResult> {
  return invoke<GitOpResult>("create_stash", {
    repoPath,
    message,
    includeUntracked,
  });
}

export async function applyStash(
  repoPath: string,
  stashRef: string,
  pop: boolean
): Promise<GitOpResult> {
  return invoke<GitOpResult>("apply_stash", { repoPath, stashRef, pop });
}

export async function dropStash(
  repoPath: string,
  stashRef: string
): Promise<string> {
  return invoke<string>("drop_stash", { repoPath, stashRef });
}

export async function listTags(repoPath: string): Promise<TagItem[]> {
  return invoke<TagItem[]>("list_tags", { repoPath });
}

export async function createTag(
  repoPath: string,
  tagName: string,
  targetRef: string,
  annotated: boolean,
  message: string | null,
  pushAfter: boolean
): Promise<GitOpResult> {
  return invoke<GitOpResult>("create_tag", {
    repoPath,
    tagName,
    targetRef,
    annotated,
    message,
    pushAfter,
  });
}

export async function pushTag(
  repoPath: string,
  tagName: string,
  remoteName?: string | null
): Promise<GitOpResult> {
  return invoke<GitOpResult>("push_tag", {
    repoPath,
    tagName,
    remoteName: remoteName ?? null,
  });
}

export async function deleteTag(
  repoPath: string,
  tagName: string,
  deleteRemote: boolean
): Promise<string> {
  return invoke<string>("delete_tag", {
    repoPath,
    tagName,
    deleteRemote,
  });
}

export async function collectMultiRepoCommits(
  repoPaths: string[],
  author: string | null,
  sinceTs: number,
  untilTs: number,
  excludeMerges: boolean,
  allBranches: boolean
): Promise<MultiRepoCommitReport> {
  return invoke<MultiRepoCommitReport>("collect_multi_repo_commits", {
    repoPaths,
    author,
    sinceTs,
    untilTs,
    excludeMerges,
    allBranches,
  });
}

export async function collectMultiRepoStats(
  repoPaths: string[],
  sinceTs: number,
  untilTs: number,
  excludeMerges: boolean,
  allBranches: boolean,
  includeNumstat: boolean,
  excludeNoiseFiles: boolean,
  maxCommitsPerRepo?: number
): Promise<MultiRepoStatsReport> {
  return invoke<MultiRepoStatsReport>("collect_multi_repo_stats", {
    repoPaths,
    sinceTs,
    untilTs,
    excludeMerges,
    allBranches,
    includeNumstat,
    excludeNoiseFiles,
    maxCommitsPerRepo: maxCommitsPerRepo ?? null,
  });
}

export async function scanReleaseBranches(
  repoPaths: string[]
): Promise<ReleaseDiscoveryReport> {
  return invoke<ReleaseDiscoveryReport>("scan_release_branches", {
    repoPaths,
  });
}

export async function preflightReleasePlan(
  items: ReleasePreflightInput[]
): Promise<ReleasePreflightReport> {
  return invoke<ReleasePreflightReport>("preflight_release_plan", {
    items,
  });
}

/**
 * 弹出系统「另存为」对话框保存文本文件（桌面端原生对话框；非桌面环境自动回退浏览器 Blob 下载）。
 * 返回实际保存路径（若用户取消则返回 null）。
 */
export async function saveTextFileWithDialog(
  defaultName: string,
  filterName: string,
  extensions: string[],
  content: string,
  mimeType = "text/plain;charset=utf-8"
): Promise<string | null> {
  const safeName = defaultName.replace(/[<>:"/\\|?*]+/g, "_");
  if (isTauriRuntime()) {
    return invoke<string | null>("save_text_file_with_dialog", {
      defaultName: safeName,
      filterName,
      extensions,
      content,
    });
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return safeName;
}

export async function applyHunkPatch(
  repoPath: string,
  patchText: string,
  cached: boolean,
  reverse: boolean
): Promise<void> {
  return invoke<void>("apply_hunk_patch", {
    repoPath,
    patchText,
    cached,
    reverse,
  });
}

export async function scanStagedRisks(
  repoPath: string
): Promise<StagedRiskReport> {
  return invoke<StagedRiskReport>("scan_staged_risks", { repoPath });
}

export async function getFileHistory(
  repoPath: string,
  filePath: string,
  limit?: number
): Promise<FileHistoryItem[]> {
  return invoke<FileHistoryItem[]>("get_file_history", {
    repoPath,
    filePath,
    limit: limit ?? 50,
  });
}

export async function compareCommits(
  repoPath: string,
  baseHash: string,
  targetHash: string
): Promise<CommitCompareResult> {
  return invoke<CommitCompareResult>("compare_commits", {
    repoPath,
    baseHash,
    targetHash,
  });
}

export async function getCompareFileDiff(
  repoPath: string,
  baseHash: string,
  targetHash: string,
  filePath: string
): Promise<FileDiffView> {
  return invoke<FileDiffView>("get_compare_file_diff", {
    repoPath,
    baseHash,
    targetHash,
    filePath,
  });
}

export async function getConflictState(
  repoPath: string
): Promise<ConflictState> {
  return invoke<ConflictState>("get_conflict_state", { repoPath });
}

export async function getFileConflictChunks(
  repoPath: string,
  filePath: string
): Promise<FileConflictData> {
  return invoke<FileConflictData>("get_file_conflict_chunks", {
    repoPath,
    filePath,
  });
}

export async function resolveConflictFile(
  repoPath: string,
  filePath: string,
  resolvedContent: string,
  stageAfter: boolean
): Promise<void> {
  return invoke<void>("resolve_conflict_file", {
    repoPath,
    filePath,
    resolvedContent,
    stageAfter,
  });
}

export async function continueRepoOperation(
  repoPath: string
): Promise<GitOpResult> {
  return invoke<GitOpResult>("continue_repo_operation", { repoPath });
}

export async function abortRepoOperation(
  repoPath: string
): Promise<GitOpResult> {
  return invoke<GitOpResult>("abort_repo_operation", { repoPath });
}

export async function getReflog(
  repoPath: string,
  limit?: number
): Promise<ReflogItem[]> {
  return invoke<ReflogItem[]>("get_reflog", { repoPath, limit: limit ?? 80 });
}

export async function restoreReflogBranch(
  repoPath: string,
  targetHash: string,
  newBranchName: string,
  checkout: boolean
): Promise<string> {
  return invoke<string>("restore_reflog_branch", {
    repoPath,
    targetHash,
    newBranchName,
    checkout,
  });
}

export async function listWorktrees(repoPath: string): Promise<WorktreeItem[]> {
  return invoke<WorktreeItem[]>("list_worktrees", { repoPath });
}

export async function createParallelWorktree(
  repoPath: string,
  dirPath: string,
  branchName: string,
  createNewBranch: boolean,
  baseRef?: string | null
): Promise<string> {
  return invoke<string>("create_parallel_worktree", {
    repoPath,
    dirPath,
    branchName,
    createNewBranch,
    baseRef: baseRef ?? null,
  });
}

export async function removeParallelWorktree(
  repoPath: string,
  worktreePath: string,
  force: boolean
): Promise<string> {
  return invoke<string>("remove_parallel_worktree", {
    repoPath,
    worktreePath,
    force,
  });
}

export async function interactiveRebase(
  repoPath: string,
  baseHash: string,
  entries: RebasePlanEntry[]
): Promise<GitOpResult> {
  return invoke<GitOpResult>("interactive_rebase", {
    repoPath,
    baseHash,
    entries,
  });
}

export async function getBisectStatus(repoPath: string): Promise<BisectStatus> {
  return invoke<BisectStatus>("get_bisect_status", { repoPath });
}

export async function bisectStart(
  repoPath: string,
  badRef: string,
  goodRef: string
): Promise<BisectStatus> {
  return invoke<BisectStatus>("bisect_start", { repoPath, badRef, goodRef });
}

export async function bisectMark(
  repoPath: string,
  verdict: "good" | "bad" | "skip"
): Promise<BisectStatus> {
  return invoke<BisectStatus>("bisect_mark", { repoPath, verdict });
}

export async function bisectReset(repoPath: string): Promise<BisectStatus> {
  return invoke<BisectStatus>("bisect_reset", { repoPath });
}

export async function generateReleaseNotes(
  repoPath: string,
  fromRef?: string | null,
  toRef?: string | null
): Promise<ReleaseNotesReport> {
  return invoke<ReleaseNotesReport>("generate_release_notes", {
    repoPath,
    fromRef: fromRef ?? null,
    toRef: toRef ?? null,
  });
}

export async function batchPullRepositories(
  repoPaths: string[]
): Promise<BatchRepoOpItem[]> {
  return invoke<BatchRepoOpItem[]>("batch_pull_repositories", { repoPaths });
}

export async function batchCheckoutRepositories(
  repoPaths: string[],
  branchName: string
): Promise<BatchRepoOpItem[]> {
  return invoke<BatchRepoOpItem[]>("batch_checkout_repositories", {
    repoPaths,
    branchName,
  });
}

export async function batchRebuildTestRepositories(
  repoPaths: string[],
  dryRun: boolean,
  pushForce: boolean
): Promise<BatchRepoOpItem[]> {
  return invoke<BatchRepoOpItem[]>("batch_rebuild_test_repositories", {
    repoPaths,
    dryRun,
    pushForce,
  });
}

export async function mergeRemoteMr(
  repoPath: string,
  mrNumber: number,
  mergeMethod: "merge" | "squash" | "rebase",
  removeSourceBranch: boolean
): Promise<string> {
  return invoke<string>("merge_remote_mr", {
    repoPath,
    mrNumber,
    mergeMethod,
    removeSourceBranch,
  });
}

export async function publishRemoteRelease(
  repoPath: string,
  tagName: string,
  title: string,
  body: string,
  prerelease: boolean
): Promise<string> {
  return invoke<string>("publish_remote_release", {
    repoPath,
    tagName,
    title,
    body,
    prerelease,
  });
}

export async function saveWorkflowConfig(
  repoPath: string,
  config: WorkflowConfig
): Promise<string> {
  return invoke<string>("save_workflow_config_cmd", { repoPath, config });
}

export async function syncWorkflowConfigToRepos(
  config: WorkflowConfig,
  targetRepos: string[]
): Promise<SyncWorkflowConfigItem[]> {
  return invoke<SyncWorkflowConfigItem[]>("sync_workflow_config_to_repos_cmd", {
    config,
    targetRepos,
  });
}
