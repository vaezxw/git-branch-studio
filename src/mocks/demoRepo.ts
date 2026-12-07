import type {
  CommitDetail,
  CommitGraphResponse,
  CommitItem,
  FileDiffView,
  HotfixSyncReport,
  MergeRequestInfo,
  RepoSnapshot,
  StashItem,
  TagItem,
  WorkingTreeStatus,
} from "../types/git";

const now = Math.floor(Date.now() / 1000);

export const DEMO_SNAPSHOT: RepoSnapshot = {
  repoPath: "demo://enterprise-saas-platform",
  repoName: "enterprise-saas-platform (演示)",
  currentBranch: "feat/ERP-204-invoice-export",
  baseBranch: "main",
  dirtyFiles: 2,
  remoteUrl: "https://git.company.com/core/enterprise-saas-platform.git",
  platformType: "gitlab",
  isDefaultConfig: false,
  config: {
    version: "1.0",
    platform: { type: "gitlab", host: "https://git.company.com" },
    branches: {
      main: {
        pattern: "^main$",
        role: "production",
        protected: true,
        rebuildable: false,
        base: null,
      },
      test: {
        pattern: "^test$",
        role: "integration",
        protected: false,
        rebuildable: true,
        base: "main",
      },
      release: {
        pattern: "^release/v?\\d+\\.\\d+(\\.\\d+)?$",
        role: "release",
        protected: true,
        rebuildable: false,
        base: "main",
      },
      feat: {
        pattern: "^feat/.+$",
        role: "feature",
        protected: false,
        rebuildable: false,
        base: "main",
      },
      hotfix: {
        pattern: "^hotfix/.+$",
        role: "hotfix",
        protected: false,
        rebuildable: false,
        base: "main",
      },
      custom: {
        pattern: "^custom/[^/]+$",
        role: "customer",
        protected: false,
        rebuildable: false,
        base: "main",
      },
    },
    flowRules: {
      deny: [
        {
          from: "integration",
          to: "production",
          reason: "严禁将 test 测试分支合并到生产主干",
        },
        {
          from: "integration",
          to: "release",
          reason: "严禁将 test 合入发版分支，请逐个合并验收通过的 feat 分支",
        },
        {
          from: "customer",
          to: "production",
          reason: "客户定制分支禁止直接合回标准主干，请使用 Cherry-pick 沉淀",
        },
      ],
    },
    hotfixTracking: {
      sourceRoles: ["hotfix"],
      mustSyncToRoles: ["production", "release", "integration", "customer"],
    },
  },
  branches: [
    {
      name: "main",
      shortName: "main",
      fullRef: "refs/heads/main",
      role: "production",
      isProtected: true,
      isCurrent: false,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "a81f3c2",
      commitTime: now - 3600 * 18,
      author: "张伟",
      subject: "chore(release): v2.4.0 正式上线归档",
      ahead: 0,
      behind: 0,
    },
    {
      name: "release/v2.5.0",
      shortName: "release/v2.5.0",
      fullRef: "refs/heads/release/v2.5.0",
      role: "release",
      isProtected: true,
      isCurrent: false,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "e21094b",
      commitTime: now - 3600 * 5,
      author: "李娜",
      subject: "merge: feat/ERP-198-rbac 验收合入",
      ahead: 4,
      behind: 1,
    },
    {
      name: "test",
      shortName: "test",
      fullRef: "refs/heads/test",
      role: "integration",
      isProtected: false,
      isCurrent: false,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "f93a81c",
      commitTime: now - 1800,
      author: "CI Bot",
      subject: "Merge 'feat/ERP-204' into rebuilt 'test'",
      ahead: 11,
      behind: 0,
    },
    {
      name: "feat/ERP-204-invoice-export",
      shortName: "feat/ERP-204-invoice-export",
      fullRef: "refs/heads/feat/ERP-204-invoice-export",
      role: "feature",
      isProtected: false,
      isCurrent: true,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "7bc12d9",
      commitTime: now - 900,
      author: "王强",
      subject: "feat(invoice): 支持异步分页导出 PDF",
      ahead: 3,
      behind: 0,
    },
    {
      name: "feat/ERP-211-approval-flow",
      shortName: "feat/ERP-211-approval-flow",
      fullRef: "refs/heads/feat/ERP-211-approval-flow",
      role: "feature",
      isProtected: false,
      isCurrent: false,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "51ac490",
      commitTime: now - 7200,
      author: "陈敏",
      subject: "feat(workflow): 新增多级会签节点配置",
      ahead: 6,
      behind: 2,
    },
    {
      name: "hotfix/fix-auth-token-leak",
      shortName: "hotfix/fix-auth-token-leak",
      fullRef: "refs/heads/hotfix/fix-auth-token-leak",
      role: "hotfix",
      isProtected: false,
      isCurrent: false,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "c0941fa",
      commitTime: now - 2400,
      author: "张伟",
      subject: "fix(auth): 修复多租户刷新 token 越权校验",
      ahead: 1,
      behind: 0,
    },
    {
      name: "custom/client-huaxin",
      shortName: "custom/client-huaxin",
      fullRef: "refs/heads/custom/client-huaxin",
      role: "customer",
      isProtected: false,
      isCurrent: false,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "91db3e4",
      commitTime: now - 86400 * 3,
      author: "周杰",
      subject: "custom(huaxin): 对接华信单点登录接口",
      ahead: 8,
      behind: 5,
    },
    {
      name: "custom/client-dongfang",
      shortName: "custom/client-dongfang",
      fullRef: "refs/heads/custom/client-dongfang",
      role: "customer",
      isProtected: false,
      isCurrent: false,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "38ea02b",
      commitTime: now - 86400 * 7,
      author: "周杰",
      subject: "custom(dongfang): 定制化大屏统计报表",
      ahead: 14,
      behind: 9,
    },
  ],
  remotes: [
    {
      name: "origin",
      url: "https://git.company.com/core/enterprise-saas-platform.git",
    },
  ],
  remoteBranches: [
    {
      name: "origin/main",
      remoteName: "origin",
      shortName: "main",
      role: "production",
      commitHash: "a81f3c2",
      commitTime: now - 3600 * 18,
      author: "张伟",
      subject: "chore(release): v2.4.0 正式上线归档",
    },
    {
      name: "origin/release/v2.5.0",
      remoteName: "origin",
      shortName: "release/v2.5.0",
      role: "release",
      commitHash: "e21094b",
      commitTime: now - 3600 * 5,
      author: "李娜",
      subject: "merge: feat/ERP-198-rbac 验收合入",
    },
    {
      name: "origin/test",
      remoteName: "origin",
      shortName: "test",
      role: "integration",
      commitHash: "f93a81c",
      commitTime: now - 1800,
      author: "CI Bot",
      subject: "Merge 'feat/ERP-204' into rebuilt 'test'",
    },
    {
      name: "origin/feat/ERP-204-invoice-export",
      remoteName: "origin",
      shortName: "feat/ERP-204-invoice-export",
      role: "feature",
      commitHash: "7bc12d9",
      commitTime: now - 900,
      author: "王强",
      subject: "feat(invoice): 支持异步分页导出 PDF",
    },
  ],
};

export const DEMO_HOTFIX_REPORTS: HotfixSyncReport[] = [
  {
    hotfixBranch: "hotfix/fix-auth-token-leak",
    hotfixShortName: "hotfix/fix-auth-token-leak",
    targets: [
      {
        targetBranch: "main",
        targetRole: "production",
        missingCount: 0,
        missingCommits: [],
      },
      {
        targetBranch: "release/v2.5.0",
        targetRole: "release",
        missingCount: 1,
        missingCommits: [
          {
            hash: "c0941fa9a812bc4d11223344",
            shortHash: "c0941fa",
            subject: "fix(auth): 修复多租户刷新 token 越权校验",
            author: "张伟",
            timestamp: now - 2400,
            isUniqueToBranch: true,
          },
        ],
      },
      {
        targetBranch: "custom/client-huaxin",
        targetRole: "customer",
        missingCount: 1,
        missingCommits: [
          {
            hash: "c0941fa9a812bc4d11223344",
            shortHash: "c0941fa",
            subject: "fix(auth): 修复多租户刷新 token 越权校验",
            author: "张伟",
            timestamp: now - 2400,
            isUniqueToBranch: true,
          },
        ],
      },
      {
        targetBranch: "custom/client-dongfang",
        targetRole: "customer",
        missingCount: 1,
        missingCommits: [
          {
            hash: "c0941fa9a812bc4d11223344",
            shortHash: "c0941fa",
            subject: "fix(auth): 修复多租户刷新 token 越权校验",
            author: "张伟",
            timestamp: now - 2400,
            isUniqueToBranch: true,
          },
        ],
      },
    ],
  },
];

export const DEMO_MRS: MergeRequestInfo[] = [
  {
    id: 1001,
    number: 142,
    title: "feat(invoice): 支持异步分页导出 PDF",
    state: "opened",
    sourceBranch: "feat/ERP-204-invoice-export",
    targetBranch: "release/v2.5.0",
    webUrl: "https://git.company.com/core/enterprise-saas-platform/-/merge_requests/142",
    author: "王强",
    draft: false,
    pipelineStatus: "success",
  },
  {
    id: 1002,
    number: 143,
    title: "fix(auth): 修复多租户刷新 token 越权校验",
    state: "opened",
    sourceBranch: "hotfix/fix-auth-token-leak",
    targetBranch: "release/v2.5.0",
    webUrl: "https://git.company.com/core/enterprise-saas-platform/-/merge_requests/143",
    author: "张伟",
    draft: false,
    pipelineStatus: "running",
  },
];

export function buildDemoCommits(branchName: string): CommitItem[] {
  return [
    {
      hash: "7bc12d9881aabbcc",
      shortHash: "7bc12d9",
      subject: `(${branchName}) 完善边界异常提示与单元测试`,
      author: "王强",
      timestamp: now - 900,
      isUniqueToBranch: branchName !== "main",
      parents: ["a81f3c2001223344"],
    },
    {
      hash: "a81f3c2001223344",
      shortHash: "a81f3c2",
      subject: "chore(release): v2.4.0 正式上线归档",
      author: "张伟",
      timestamp: now - 3600 * 18,
      isUniqueToBranch: false,
      parents: [],
    },
  ];
}

export const DEMO_WORKING_STATUS: WorkingTreeStatus = {
  currentBranch: "feat/ERP-204-invoice-export",
  staged: [
    {
      path: "src/services/invoiceExport.ts",
      statusCode: "M",
      staged: true,
    },
  ],
  unstaged: [
    {
      path: "src/components/InvoiceModal.tsx",
      statusCode: "M",
      staged: false,
    },
  ],
};

export function buildDemoCommitDetail(commitHash: string): CommitDetail {
  return {
    hash: commitHash,
    shortHash: commitHash.slice(0, 7),
    subject: "完善边界异常提示与单元测试",
    body: "1. 增加分页导出大小阈值校验\n2. 补充多租户导出权限拦截断言",
    author: "王强",
    email: "wangqiang@company.com",
    timestamp: now - 900,
    parents: ["a81f3c2001223344"],
    files: [
      {
        path: "src/services/invoiceExport.ts",
        status: "M",
        additions: 12,
        deletions: 3,
      },
      {
        path: "tests/invoiceExport.spec.ts",
        status: "A",
        additions: 24,
        deletions: 0,
      },
    ],
  };
}

export function buildDemoFileDiff(filePath: string): FileDiffView {
  return {
    filePath,
    diffText: `diff --git a/${filePath} b/${filePath}\nindex 3f8a21c..92ab10f 100644\n--- a/${filePath}\n+++ b/${filePath}\n@@ -14,7 +14,11 @@ export async function exportInvoices(query: ExportQuery) {\n   if (!query.tenantId) {\n     throw new Error("缺少租户上下文");\n   }\n-  const limit = 1000;\n+  const limit = Math.min(query.pageSize ?? 500, 2000);\n+  if (limit <= 0) {\n+    throw new Error("单页导出条数必须大于 0");\n+  }\n   return fetchPagedResult(query, limit);\n }`,
    fileContent: `export interface ExportQuery {\n  tenantId: string;\n  pageSize?: number;\n}\n\nexport async function exportInvoices(query: ExportQuery) {\n  if (!query.tenantId) {\n    throw new Error("缺少租户上下文");\n  }\n  const limit = Math.min(query.pageSize ?? 500, 2000);\n  if (limit <= 0) {\n    throw new Error("单页导出条数必须大于 0");\n  }\n  return fetchPagedResult(query, limit);\n}\n`,
    isBinary: false,
    truncated: false,
  };
}

export const DEMO_SNAPSHOT_SECOND: RepoSnapshot = {
  ...DEMO_SNAPSHOT,
  repoPath: "demo://enterprise-admin-api",
  repoName: "enterprise-admin-api (演示后端)",
  currentBranch: "main",
  dirtyFiles: 0,
  remoteUrl: "https://git.company.com/core/enterprise-admin-api.git",
  branches: [
    {
      name: "main",
      shortName: "main",
      fullRef: "refs/heads/main",
      role: "production",
      isProtected: true,
      isCurrent: true,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "91ac02e",
      commitTime: now - 5400,
      author: "李娜",
      subject: "feat(api): 补充导出签名鉴权接口",
      ahead: 0,
      behind: 0,
    },
    {
      name: "test",
      shortName: "test",
      fullRef: "refs/heads/test",
      role: "integration",
      isProtected: false,
      isCurrent: false,
      hasRemote: true,
      isRemoteOnly: false,
      commitHash: "74fe12a",
      commitTime: now - 1200,
      author: "CI Bot",
      subject: "Merge 'feat/ERP-204-invoice-api' into rebuilt 'test'",
      ahead: 3,
      behind: 0,
    },
  ],
  remoteBranches: [
    {
      name: "origin/main",
      remoteName: "origin",
      shortName: "main",
      role: "production",
      commitHash: "91ac02e",
      commitTime: now - 5400,
      author: "李娜",
      subject: "feat(api): 补充导出签名鉴权接口",
    },
    {
      name: "origin/test",
      remoteName: "origin",
      shortName: "test",
      role: "integration",
      commitHash: "74fe12a",
      commitTime: now - 1200,
      author: "CI Bot",
      subject: "Merge 'feat/ERP-204-invoice-api' into rebuilt 'test'",
    },
  ],
};

export function buildDemoCommitGraph(
  includeRemotes: boolean,
  branchFilter?: string | null
): CommitGraphResponse {
  const cMergeTest = "f93a81c00011223344";
  const cFeat204 = "7bc12d9881aabbcc01";
  const cHotfix = "c0941fa9a812bc4d02";
  const cFeat211 = "51ac49011223344503";
  const cRelease = "e21094b44556677804";
  const cMain = "a81f3c200122334405";
  const cRoot = "1029384756abcdef06";

  const filterRefs = (
    list: { name: string; kind: string; isCurrent: boolean }[]
  ) =>
    includeRemotes ? list : list.filter((r) => r.kind !== "remote");

  const allCommits = [
    {
      hash: cMergeTest,
      shortHash: "f93a81c",
      subject: "Merge branch 'feat/ERP-204-invoice-export' into test",
      author: "CI Bot",
      timestamp: now - 900,
      parents: [cFeat204, cFeat211],
      refs: filterRefs([
        { name: "test", kind: "local", isCurrent: false },
        { name: "origin/test", kind: "remote", isCurrent: false },
      ]),
      isHeadCommit: false,
    },
    {
      hash: cFeat204,
      shortHash: "7bc12d9",
      subject: "feat(invoice): 支持异步分页导出 PDF 与异常边界拦截",
      author: "王强",
      timestamp: now - 1500,
      parents: [cMain],
      refs: filterRefs([
        { name: "feat/ERP-204-invoice-export", kind: "local", isCurrent: true },
        {
          name: "origin/feat/ERP-204-invoice-export",
          kind: "remote",
          isCurrent: false,
        },
      ]),
      isHeadCommit: true,
    },
    {
      hash: cHotfix,
      shortHash: "c0941fa",
      subject: "fix(auth): 修复多租户刷新 token 越权校验",
      author: "张伟",
      timestamp: now - 2400,
      parents: [cMain],
      refs: filterRefs([
        { name: "hotfix/fix-auth-token-leak", kind: "local", isCurrent: false },
      ]),
      isHeadCommit: false,
    },
    {
      hash: cRelease,
      shortHash: "e21094b",
      subject: "merge: feat/ERP-198-rbac 验收合入发版分支",
      author: "李娜",
      timestamp: now - 3600 * 5,
      parents: [cMain],
      refs: filterRefs([
        { name: "release/v2.5.0", kind: "local", isCurrent: false },
        { name: "origin/release/v2.5.0", kind: "remote", isCurrent: false },
      ]),
      isHeadCommit: false,
    },
    {
      hash: cFeat211,
      shortHash: "51ac490",
      subject: "feat(workflow): 新增多级会签审批节点配置",
      author: "陈敏",
      timestamp: now - 7200,
      parents: [cMain],
      refs: filterRefs([
        { name: "feat/ERP-211-approval-flow", kind: "local", isCurrent: false },
      ]),
      isHeadCommit: false,
    },
    {
      hash: cMain,
      shortHash: "a81f3c2",
      subject: "chore(release): v2.4.0 正式上线归档",
      author: "张伟",
      timestamp: now - 3600 * 18,
      parents: [cRoot],
      refs: filterRefs([
        { name: "main", kind: "local", isCurrent: false },
        { name: "origin/main", kind: "remote", isCurrent: false },
        { name: "v2.4.0", kind: "tag", isCurrent: false },
      ]),
      isHeadCommit: false,
    },
    {
      hash: cRoot,
      shortHash: "1029384",
      subject: "init: 初始化企业平台基础骨架与权限框架",
      author: "张伟",
      timestamp: now - 86400 * 10,
      parents: [],
      refs: [],
      isHeadCommit: false,
    },
  ];

  if (branchFilter) {
    const clean = branchFilter.replace(/^origin\//, "");
    const hit = allCommits.find((c) =>
      c.refs.some((r) => r.name.replace(/^origin\//, "") === clean)
    );
    if (hit) {
      const subset = allCommits.filter(
        (c) =>
          c.hash === hit.hash ||
          hit.parents.includes(c.hash) ||
          c.hash === cMain ||
          c.hash === cRoot
      );
      return { commits: subset, hasMore: false };
    }
  }

  return { commits: allCommits, hasMore: false };
}

export const DEMO_STASHES: StashItem[] = [
  {
    index: 0,
    refName: "stash@{0}",
    branch: "feat/ERP-204-invoice-export",
    message: "WIP: 临时暂存 PDF 导出队列重试逻辑",
    hash: "9d4e21a098765432",
    shortHash: "9d4e21a",
    timestamp: now - 5400,
  },
];

export const DEMO_TAGS: TagItem[] = [
  {
    name: "v2.4.0",
    targetHash: "a81f3c2001223344",
    shortHash: "a81f3c2",
    isAnnotated: true,
    tagger: "张伟",
    message: "Release v2.4.0",
    timestamp: now - 3600 * 18,
  },
];
