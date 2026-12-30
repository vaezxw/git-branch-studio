export type BranchRole =
  | "production"
  | "release"
  | "integration"
  | "feature"
  | "hotfix"
  | "customer"
  | "other";

export interface PlatformConfig {
  type: string;
  host: string | null;
}

export interface BranchRuleConfig {
  pattern: string;
  role: string;
  protected: boolean;
  rebuildable: boolean;
  base: string | null;
}

export interface FlowDenyRule {
  from: string;
  to: string;
  reason: string;
}

export interface FlowRulesConfig {
  deny: FlowDenyRule[];
}

export interface HotfixTrackingConfig {
  sourceRoles: string[];
  mustSyncToRoles: string[];
}

export interface WorkflowConfig {
  version: string;
  platform: PlatformConfig;
  branches: Record<string, BranchRuleConfig>;
  flowRules: FlowRulesConfig;
  hotfixTracking: HotfixTrackingConfig;
}

export interface RemoteInfo {
  name: string;
  url: string;
}

export interface RemoteBranchInfo {
  name: string;
  remoteName: string;
  shortName: string;
  role: BranchRole | string;
  commitHash: string;
  commitTime: number;
  author: string;
  subject: string;
}

export interface BranchInfo {
  name: string;
  shortName: string;
  fullRef: string;
  role: BranchRole | string;
  isProtected: boolean;
  isCurrent: boolean;
  hasRemote: boolean;
  isRemoteOnly: boolean;
  upstreamName?: string | null;
  upstreamAhead?: number;
  upstreamBehind?: number;
  commitHash: string;
  commitTime: number;
  author: string;
  subject: string;
  ahead: number;
  behind: number;
}

export interface RepoSnapshot {
  repoPath: string;
  repoName: string;
  currentBranch: string;
  baseBranch: string;
  dirtyFiles: number;
  remoteUrl: string | null;
  platformType: "gitlab" | "github" | "other" | string;
  isDefaultConfig: boolean;
  config: WorkflowConfig;
  branches: BranchInfo[];
  remotes: RemoteInfo[];
  remoteBranches: RemoteBranchInfo[];
}

export interface MergePreviewResult {
  sourceBranch: string;
  targetBranch: string;
  sourceRole: string;
  targetRole: string;
  ruleAllowed: boolean;
  ruleReason: string | null;
  hasConflicts: boolean;
  conflictFiles: string[];
  commitsToMerge: number;
  rawMessage: string | null;
}

export interface CommitItem {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  timestamp: number;
  isUniqueToBranch: boolean;
  parents?: string[];
}

export interface HotfixTargetStatus {
  targetBranch: string;
  targetRole: string;
  missingCount: number;
  missingCommits: CommitItem[];
}

export interface HotfixSyncReport {
  hotfixBranch: string;
  hotfixShortName: string;
  targets: HotfixTargetStatus[];
}

/* ================= Phase 2 新增类型 ================= */

export interface MergeExecuteResult {
  success: boolean;
  sourceBranch: string;
  targetBranch: string;
  newCommitHash: string | null;
  backupRef: string | null;
  pushed: boolean;
  conflictFiles: string[];
  message: string;
}

export interface RebuildStepResult {
  branch: string;
  ok: boolean;
  conflictFiles: string[];
  message: string;
}

export interface RebuildTestResult {
  success: boolean;
  dryRun: boolean;
  targetBranch: string;
  baseBranch: string;
  newCommitHash: string | null;
  backupRef: string | null;
  pushed: boolean;
  steps: RebuildStepResult[];
  message: string;
}

export interface HotfixTargetSyncOutcome {
  targetBranch: string;
  status: "synced" | "skipped" | "conflict" | "error" | string;
  appliedCount: number;
  conflictFiles: string[];
  backupRef: string | null;
  pushed: boolean;
  message: string;
}

export interface BatchHotfixSyncResult {
  hotfixBranch: string;
  outcomes: HotfixTargetSyncOutcome[];
}

export interface BackupSnapshot {
  backupRef: string;
  targetBranch: string;
  commitHash: string;
  timestamp: number;
  subject: string;
}

export interface PlatformAccount {
  id: string;
  name: string;
  platformType: "gitlab" | "github" | string;
  host: string;
  username: string | null;
  insecureTls: boolean;
}

export interface SaveAccountPayload {
  id?: string | null;
  name: string;
  platformType: "gitlab" | "github";
  host: string;
  token?: string | null;
  insecureTls: boolean;
}

export interface RemoteRepoIdentity {
  host: string;
  baseUrl: string;
  projectPath: string;
}

export interface MergeRequestInfo {
  id: number;
  number: number;
  title: string;
  state: string;
  sourceBranch: string;
  targetBranch: string;
  webUrl: string;
  author: string;
  draft: boolean;
  pipelineStatus: string | null;
}

export interface CreateMrRequest {
  sourceBranch: string;
  targetBranch: string;
  title: string;
  description: string;
  removeSourceBranch: boolean;
  pushSourceFirst: boolean;
}

export interface RemoteMrSyncResult {
  matchedAccount: PlatformAccount | null;
  remoteIdentity: RemoteRepoIdentity | null;
  mergeRequests: MergeRequestInfo[];
  warning: string | null;
}

/* ================= SourceTree 工作台类型 ================= */

export interface ChangedFile {
  path: string;
  status: "A" | "M" | "D" | "R" | string;
  additions: number;
  deletions: number;
}

export interface CommitDetail {
  hash: string;
  shortHash: string;
  subject: string;
  body: string;
  author: string;
  email: string;
  timestamp: number;
  parents: string[];
  files: ChangedFile[];
}

export interface FileDiffView {
  filePath: string;
  diffText: string;
  fileContent: string | null;
  isBinary: boolean;
  truncated: boolean;
}

export interface WorkingFileItem {
  path: string;
  statusCode: string;
  staged: boolean;
}

export interface WorkingTreeStatus {
  currentBranch: string;
  staged: WorkingFileItem[];
  unstaged: WorkingFileItem[];
}

/* ================= 多仓库工作区类型 ================= */

export interface ScannedRepoItem {
  repoPath: string;
  repoName: string;
  currentBranch: string;
  remoteUrl: string | null;
}

export interface BatchRepoOpItem {
  repoPath: string;
  repoName: string;
  ok: boolean;
  message: string;
}

export interface RepoGroup {
  id: string;
  name: string;
  repoPaths: string[];
}

/* ================= 多分支 DAG 图谱类型 ================= */

export interface RefBadge {
  name: string;
  kind: "head" | "local" | "remote" | "tag" | string;
  isCurrent: boolean;
}

export interface GraphCommitItem {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  timestamp: number;
  parents: string[];
  refs: RefBadge[];
  isHeadCommit: boolean;
}

export interface CommitGraphResponse {
  commits: GraphCommitItem[];
  hasMore: boolean;
}

export interface PullBranchOptions {
  remote: string;
  remoteBranch: string;
  rebase: boolean;
  noCommit: boolean;
  includeLog: boolean;
  noFf: boolean;
}

export interface PullBranchResult {
  ok: boolean;
  message: string;
  hasConflicts: boolean;
  conflictFiles: string[];
  logs: string[];
}

export interface GitOpResult {
  ok: boolean;
  message: string;
  logs: string[];
}

export interface GitProgressEvent {
  opId: string;
  stage: string;
  percent: number | null;
  line: string;
}

export interface RepoSummaryItem {
  repoPath: string;
  repoName: string;
  currentBranch: string;
  dirtyFiles: number;
  platformType: string;
  missingHotfixCount: number;
  status: "ok" | "timeout" | "error";
  errorMessage: string | null;
  updatedAt: number;
}

export interface UninstallInfo {
  supported: boolean;
  installerType: "nsis" | "msi" | "dev" | "portable" | "unsupported" | string;
  uninstallerPath: string | null;
  msiProductCode: string | null;
  exePath: string;
  dataDir: string | null;
  accountCount: number;
  message: string;
}

/* ================= 日常高频扩展类型（陈旧分支 / Stash / Tag） ================= */

export interface StaleBranchItem {
  name: string;
  shortName: string;
  category: "gone" | "merged" | string;
  role: BranchRole | string;
  upstreamName: string | null;
  commitHash: string;
  commitTime: number;
  author: string;
  subject: string;
}

export interface BatchBranchCleanError {
  branchName: string;
  reason: string;
}

export interface BatchBranchCleanResult {
  deleted: string[];
  failed: BatchBranchCleanError[];
  backupRefs: string[];
}

export interface StashItem {
  index: number;
  refName: string;
  branch: string;
  message: string;
  hash: string;
  shortHash: string;
  timestamp: number;
}

export interface TagItem {
  name: string;
  targetHash: string;
  shortHash: string;
  isAnnotated: boolean;
  tagger: string;
  message: string;
  timestamp: number;
}

/* ================= 跨仓提交汇总（工作日报 / 周报） ================= */

export interface MultiRepoCommitEntry {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  email: string;
  timestamp: number;
  refs: string;
}

export interface MultiRepoCommitGroup {
  repoPath: string;
  repoName: string;
  currentBranch: string;
  commits: MultiRepoCommitEntry[];
  error: string | null;
}

export interface MultiRepoCommitReport {
  detectedAuthor: string;
  groups: MultiRepoCommitGroup[];
  totalCommits: number;
}

/* ================= 跨仓提交统计、代码热力图与报表导出 ================= */

export interface RepoStatsCommit {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  email: string;
  timestamp: number;
  isMerge: boolean;
  commitType: string;
  additions: number;
  deletions: number;
  filesChanged: number;
}

export interface RepoStatsGroup {
  repoPath: string;
  repoName: string;
  currentBranch: string;
  commits: RepoStatsCommit[];
  truncated: boolean;
  error: string | null;
}

export interface MultiRepoStatsReport {
  detectedAuthor: string;
  detectedEmail: string;
  numstatIncluded: boolean;
  groups: RepoStatsGroup[];
  totalCommits: number;
}

/* ================= 发布大师（跨仓需求单、智能发现与预检引擎） ================= */

export interface ReleaseBranchInfo {
  name: string;
  role: string;
  protected: boolean;
  isCurrent: boolean;
  lastCommitHash: string;
  lastCommitSubject: string;
  lastCommitAuthor: string;
  lastCommitEmail: string;
  lastCommitTs: number;
  upstream: string | null;
  unpushed: number;
  unpulled: number;
  aheadOfBase: number;
  behindOfBase: number;
  mergedIntoBase: boolean;
  mergedIntoIntegration: boolean;
  changedFiles: string[];
  issueKeys: string[];
}

export interface ReleaseRepoDiscovery {
  repoPath: string;
  repoName: string;
  currentBranch: string;
  baseBranch: string;
  integrationBranch: string | null;
  dirtyFiles: number;
  activeOperation: string | null;
  branches: ReleaseBranchInfo[];
  error: string | null;
}

export interface ReleaseDiscoveryReport {
  detectedAuthor: string;
  detectedEmail: string;
  repos: ReleaseRepoDiscovery[];
}

export interface ReleasePreflightInput {
  repoPath: string;
  sourceBranch: string;
  targetBranch: string;
  label?: string | null;
}

export interface ReleasePreflightItemResult {
  repoPath: string;
  repoName: string;
  sourceBranch: string;
  targetBranch: string;
  label: string | null;
  status: "ready" | "warn" | "blocked" | string;
  ruleAllowed: boolean;
  ruleReason: string | null;
  hasConflicts: boolean;
  conflictFiles: string[];
  commitsToMerge: number;
  behindTarget: number;
  unpushed: number;
  dirtyFiles: number;
  activeOperation: string | null;
  missingHotfixCount: number;
  missingHotfixBranches: string[];
  changedFiles: string[];
  messages: string[];
  rawError: string | null;
}

export interface ReleasePreflightReport {
  items: ReleasePreflightItemResult[];
  readyCount: number;
  warnCount: number;
  blockedCount: number;
  checkedAt: number;
}

export interface StagedRiskItem {
  path: string;
  kind: "large_file" | "sensitive_file" | "debug_code" | "secret_leak" | string;
  severity: "warn" | "high" | string;
  message: string;
  linePreview: string | null;
}

export interface StagedRiskReport {
  items: StagedRiskItem[];
  scannedFiles: number;
}

export interface FileHistoryItem {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  email: string;
  timestamp: number;
  status: string;
}

export interface CommitCompareResult {
  baseHash: string;
  targetHash: string;
  files: ChangedFile[];
  aheadCount: number;
}

export interface ConflictState {
  operation: "merge" | "cherry-pick" | "revert" | "rebase" | string | null;
  conflictFiles: string[];
  hasConflicts: boolean;
}

export type ConflictSegment =
  | { kind: "common"; text: string }
  | {
      kind: "conflict";
      id: number;
      oursLabel: string;
      theirsLabel: string;
      oursText: string;
      baseText: string | null;
      theirsText: string;
    };

export interface FileConflictData {
  filePath: string;
  rawContent: string;
  segments: ConflictSegment[];
  conflictCount: number;
}

export interface ReflogItem {
  hash: string;
  shortHash: string;
  selector: string;
  action: string;
  timestamp: number;
}

export interface WorktreeItem {
  path: string;
  head: string;
  branch: string | null;
  isMain: boolean;
  isDetached: boolean;
  isGbsTemp: boolean;
}

export interface RebasePlanEntry {
  hash: string;
  action: "pick" | "reword" | "squash" | "fixup" | "drop";
  newMessage?: string | null;
}

export interface BisectStatus {
  active: boolean;
  currentHash: string;
  currentShortHash: string;
  currentSubject: string;
  logLines: string[];
  culpritHash: string | null;
  culpritSummary: string | null;
}

export interface ReleaseNotesReport {
  fromRef: string;
  toRef: string;
  suggestedVersion: string;
  commitCount: number;
  markdown: string;
}

export interface SyncWorkflowConfigItem {
  repoPath: string;
  ok: boolean;
  message: string;
}
