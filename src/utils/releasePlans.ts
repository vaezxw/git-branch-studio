import { safeStorage } from "../api/storage";
import type {
  ReleaseBranchInfo,
  ReleaseDiscoveryReport,
  ReleasePreflightItemResult,
} from "../types/git";
import { loadIssueLinkRules } from "./issueLinks";

const PLANS_STORAGE_KEY = "gbs.release_master.plans.v1";

export type ReleasePlanType =
  | "regular"
  | "urgent"
  | "custom"
  | "hotfix"
  | "planned";

export type ReleasePlanStatus =
  | "developing"
  | "ready_test"
  | "testing"
  | "ready_release"
  | "released"
  | "paused";

export interface ReleasePlanBranchItem {
  id: string;
  repoPath: string;
  repoName: string;
  branch: string;
  baseBranch: string;
  targetBranch: string;
  order: number;
}

export interface ReleaseChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface ReleaseExecutionEntry {
  repoPath: string;
  repoName: string;
  sourceBranch: string;
  targetBranch: string;
  ok: boolean;
  backupRef: string | null;
  pushed: boolean;
  message: string;
  rolledBack?: boolean;
}

export interface ReleaseExecutionRecord {
  id: string;
  executedAt: number;
  action: "merge" | "rebuild_test" | "rollback";
  entries: ReleaseExecutionEntry[];
}

export interface ReleasePlan {
  id: string;
  title: string;
  projectLabel: string;
  type: ReleasePlanType;
  status: ReleasePlanStatus;
  targetWindow: string;
  issueKey: string;
  notes: string;
  items: ReleasePlanBranchItem[];
  checklist: ReleaseChecklistItem[];
  executions: ReleaseExecutionRecord[];
  createdAt: number;
  updatedAt: number;
}

export const PLAN_TYPE_META: Record<
  ReleasePlanType,
  { label: string; cls: string }
> = {
  regular: {
    label: "常规迭代",
    cls: "bg-cyan-500/15 text-cyan-300 border-cyan-500/35",
  },
  urgent: {
    label: "紧急插队",
    cls: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  },
  hotfix: {
    label: "线上补丁",
    cls: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  },
  custom: {
    label: "客户定制",
    cls: "bg-blue-500/15 text-blue-300 border-blue-500/35",
  },
  planned: {
    label: "未来规划",
    cls: "bg-violet-500/15 text-violet-300 border-violet-500/35",
  },
};

export const PLAN_STATUS_META: Record<
  ReleasePlanStatus,
  { label: string; cls: string }
> = {
  developing: {
    label: "开发中",
    cls: "bg-slate-500/15 text-slate-300 border-slate-500/35",
  },
  ready_test: {
    label: "待合测",
    cls: "bg-sky-500/15 text-sky-300 border-sky-500/35",
  },
  testing: {
    label: "测试中",
    cls: "bg-indigo-500/15 text-indigo-300 border-indigo-500/35",
  },
  ready_release: {
    label: "待发布",
    cls: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  },
  released: {
    label: "已发布",
    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
  },
  paused: {
    label: "已搁置",
    cls: "bg-zinc-500/15 text-zinc-400 border-zinc-500/35",
  },
};

export const DEFAULT_CHECKLIST_TEMPLATES = [
  "SQL / 数据库迁移脚本已确认",
  "配置项 / 环境变量已同步（Nacos/Apollo/.env）",
  "接口兼容性与回滚方案已确认",
  "联调端（Web / App / 小程序）发版顺序已对齐",
];

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function loadReleasePlans(): ReleasePlan[] {
  try {
    const raw = safeStorage.getItem(PLANS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as ReleasePlan[];
  } catch {
    return [];
  }
}

export function saveReleasePlans(plans: ReleasePlan[]): void {
  try {
    safeStorage.setItem(PLANS_STORAGE_KEY, JSON.stringify(plans));
  } catch {
    // 忽略本地存储异常
  }
}

export function repoBasename(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = normalized.split("/");
  return parts[parts.length - 1] || path;
}

export function makeItemKey(repoPath: string, branch: string): string {
  return `${repoPath.trim().toLowerCase()}::${branch.trim()}`;
}

export interface DiscoveredBranchRef {
  repoPath: string;
  repoName: string;
  baseBranch: string;
  integrationBranch: string | null;
  branch: ReleaseBranchInfo;
}

export interface CandidateReleaseGroup {
  id: string;
  kind: "exact_name" | "issue_key" | "similar_name";
  title: string;
  reason: string;
  matchKey: string;
  refs: DiscoveredBranchRef[];
  alreadyCoveredCount: number;
}

function normalizeBranchTokens(branchName: string): string {
  const stripped = branchName
    .toLowerCase()
    .replace(/^(feat|feature|fix|hotfix|release|custom|chore|refactor)\//, "")
    .replace(/[-_/](web|api|app|ios|android|fe|be|server|client|admin|h5|mini)$/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return stripped;
}

function collectExtraIssueKeysFromUserRules(text: string): string[] {
  const rules = loadIssueLinkRules();
  const hits: string[] = [];
  for (const r of rules) {
    if (!r.pattern.trim()) continue;
    try {
      const re = new RegExp(r.pattern, "gi");
      for (const m of text.matchAll(re)) {
        if (m[0]) hits.push(m[0].toUpperCase());
      }
    } catch {
      // 忽略无效正则
    }
  }
  return hits;
}

/**
 * 构建 3 类候选发布单聚合建议（同名 / 同单号 / 近似词根）
 * 不强制依赖分支同名，全部交给用户勾选确认后成单。
 */
export function buildCandidateGroups(
  discovery: ReleaseDiscoveryReport,
  plans: ReleasePlan[]
): CandidateReleaseGroup[] {
  const boundKeys = new Set<string>();
  for (const p of plans) {
    if (p.status === "released") continue;
    for (const item of p.items) {
      boundKeys.add(makeItemKey(item.repoPath, item.branch));
    }
  }

  const activeRefs: DiscoveredBranchRef[] = [];
  for (const repo of discovery.repos) {
    for (const br of repo.branches) {
      const isBaseOrInt =
        br.name === repo.baseBranch ||
        (repo.integrationBranch && br.name === repo.integrationBranch);
      if (isBaseOrInt) continue;
      if (br.aheadOfBase === 0 || br.mergedIntoBase) continue;
      activeRefs.push({
        repoPath: repo.repoPath,
        repoName: repo.repoName,
        baseBranch: repo.baseBranch,
        integrationBranch: repo.integrationBranch,
        branch: br,
      });
    }
  }

  const groups: CandidateReleaseGroup[] = [];
  const exactHandled = new Set<string>();

  // 1. 跨仓精确同名分支聚合
  const byExactName = new Map<string, DiscoveredBranchRef[]>();
  for (const ref of activeRefs) {
    const arr = byExactName.get(ref.branch.name) ?? [];
    arr.push(ref);
    byExactName.set(ref.branch.name, arr);
  }
  for (const [branchName, refs] of byExactName.entries()) {
    const distinctRepos = new Set(refs.map((r) => r.repoPath.toLowerCase()));
    if (distinctRepos.size < 2) continue;
    const alreadyCoveredCount = refs.filter((r) =>
      boundKeys.has(makeItemKey(r.repoPath, r.branch.name))
    ).length;
    if (alreadyCoveredCount === refs.length) continue;
    for (const r of refs) {
      exactHandled.add(makeItemKey(r.repoPath, r.branch.name));
    }
    groups.push({
      id: `exact-${branchName}`,
      kind: "exact_name",
      title: branchName,
      reason: `${distinctRepos.size} 个仓库存在同名活跃分支`,
      matchKey: branchName,
      refs,
      alreadyCoveredCount,
    });
  }

  // 2. 跨仓同单号聚合（兼容完全不同名的分支，并融合用户配置的 Issue Link 正则）
  const byIssueKey = new Map<string, DiscoveredBranchRef[]>();
  for (const ref of activeRefs) {
    const userKeys = collectExtraIssueKeysFromUserRules(
      `${ref.branch.name} ${ref.branch.lastCommitSubject}`
    );
    const allKeys = Array.from(new Set([...ref.branch.issueKeys, ...userKeys]));
    for (const key of allKeys) {
      const arr = byIssueKey.get(key) ?? [];
      arr.push(ref);
      byIssueKey.set(key, arr);
    }
  }
  for (const [key, refs] of byIssueKey.entries()) {
    const distinctRepos = new Set(refs.map((r) => r.repoPath.toLowerCase()));
    if (distinctRepos.size < 2) continue;
    const allAlreadyExact = refs.every((r) =>
      exactHandled.has(makeItemKey(r.repoPath, r.branch.name))
    );
    if (allAlreadyExact) continue;
    const alreadyCoveredCount = refs.filter((r) =>
      boundKeys.has(makeItemKey(r.repoPath, r.branch.name))
    ).length;
    if (alreadyCoveredCount === refs.length) continue;
    groups.push({
      id: `issue-${key}`,
      kind: "issue_key",
      title: `单号 ${key}`,
      reason: `分支名或提交记录均包含单号 ${key}（跨 ${distinctRepos.size} 仓）`,
      matchKey: key,
      refs,
      alreadyCoveredCount,
    });
  }

  // 3. 近似词根聚合（如 feat/3.0-dec 与 feat/3.0-dec-app）
  const byStem = new Map<string, DiscoveredBranchRef[]>();
  for (const ref of activeRefs) {
    const stem = normalizeBranchTokens(ref.branch.name);
    if (stem.length < 3) continue;
    const arr = byStem.get(stem) ?? [];
    arr.push(ref);
    byStem.set(stem, arr);
  }
  for (const [stem, refs] of byStem.entries()) {
    const distinctRepos = new Set(refs.map((r) => r.repoPath.toLowerCase()));
    if (distinctRepos.size < 2) continue;
    const distinctNames = new Set(refs.map((r) => r.branch.name));
    if (distinctNames.size < 2) continue; // 完全同名的已在第 1 层处理
    const alreadyCoveredCount = refs.filter((r) =>
      boundKeys.has(makeItemKey(r.repoPath, r.branch.name))
    ).length;
    if (alreadyCoveredCount === refs.length) continue;
    groups.push({
      id: `stem-${stem}`,
      kind: "similar_name",
      title: `近似迭代 ${stem}`,
      reason: `去除端后缀/前缀后词根一致（跨 ${distinctRepos.size} 仓，分支名不同）`,
      matchKey: stem,
      refs,
      alreadyCoveredCount,
    });
  }

  return groups;
}

/**
 * 游离分支雷达：找出所有未合入主干、有新提交、且未挂载到任何未归档发布单中的活跃分支。
 */
export function findOrphanBranches(
  discovery: ReleaseDiscoveryReport,
  plans: ReleasePlan[],
  onlySelf: boolean
): DiscoveredBranchRef[] {
  const boundKeys = new Set<string>();
  for (const p of plans) {
    if (p.status === "released") continue;
    for (const item of p.items) {
      boundKeys.add(makeItemKey(item.repoPath, item.branch));
    }
  }

  const selfName = discovery.detectedAuthor.trim().toLowerCase();
  const selfEmail = discovery.detectedEmail.trim().toLowerCase();

  const orphans: DiscoveredBranchRef[] = [];
  for (const repo of discovery.repos) {
    for (const br of repo.branches) {
      const isBaseOrInt =
        br.name === repo.baseBranch ||
        (repo.integrationBranch && br.name === repo.integrationBranch);
      if (isBaseOrInt) continue;
      if (br.aheadOfBase === 0 || br.mergedIntoBase) continue;
      if (boundKeys.has(makeItemKey(repo.repoPath, br.name))) continue;

      if (onlySelf && (selfName || selfEmail)) {
        const hitEmail =
          selfEmail && br.lastCommitEmail.trim().toLowerCase() === selfEmail;
        const hitName =
          selfName && br.lastCommitAuthor.trim().toLowerCase() === selfName;
        if (!hitEmail && !hitName) continue;
      }

      orphans.push({
        repoPath: repo.repoPath,
        repoName: repo.repoName,
        baseBranch: repo.baseBranch,
        integrationBranch: repo.integrationBranch,
        branch: br,
      });
    }
  }

  orphans.sort((a, b) => b.branch.lastCommitTs - a.branch.lastCommitTs);
  return orphans;
}

export interface FileOverlapAlert {
  repoPath: string;
  repoName: string;
  file: string;
  branches: { label: string; branch: string }[];
}

/**
 * 跨需求/跨分支重叠文件检测：
 * 提前预警同一仓库下多个待发分支改到了同一个文件，避免先后合入时意外冲突。
 */
export function detectOverlappingFiles(
  sources: Array<{
    repoPath: string;
    repoName: string;
    branch: string;
    label: string;
    changedFiles: string[];
  }>
): FileOverlapAlert[] {
  const index = new Map<
    string,
    {
      repoPath: string;
      repoName: string;
      file: string;
      owners: Map<string, { label: string; branch: string }>;
    }
  >();

  for (const src of sources) {
    for (const file of src.changedFiles) {
      const key = `${src.repoPath.toLowerCase()}::${file}`;
      let entry = index.get(key);
      if (!entry) {
        entry = {
          repoPath: src.repoPath,
          repoName: src.repoName,
          file,
          owners: new Map(),
        };
        index.set(key, entry);
      }
      entry.owners.set(`${src.label}::${src.branch}`, {
        label: src.label,
        branch: src.branch,
      });
    }
  }

  const alerts: FileOverlapAlert[] = [];
  for (const e of index.values()) {
    if (e.owners.size >= 2) {
      alerts.push({
        repoPath: e.repoPath,
        repoName: e.repoName,
        file: e.file,
        branches: Array.from(e.owners.values()),
      });
    }
  }
  alerts.sort(
    (a, b) =>
      b.branches.length - a.branches.length ||
      a.repoName.localeCompare(b.repoName) ||
      a.file.localeCompare(b.file)
  );
  return alerts;
}

export function buildReleaseSummaryMarkdown(
  plan: ReleasePlan,
  preflightResults?: Record<string, ReleasePreflightItemResult>
): string {
  const typeLabel = PLAN_TYPE_META[plan.type].label;
  const statusLabel = PLAN_STATUS_META[plan.status].label;
  const lines: string[] = [];

  lines.push(`## 发布单：${plan.title}`);
  lines.push(
    `> 项目：${plan.projectLabel || "未分类"} ｜ 类型：${typeLabel} ｜ 状态：${statusLabel}` +
      (plan.targetWindow ? ` ｜ 窗口：${plan.targetWindow}` : "") +
      (plan.issueKey ? ` ｜ 单号：${plan.issueKey}` : "")
  );
  lines.push("");

  lines.push("### 一、涉及仓库与发布顺序");
  lines.push("| 顺序 | 仓库 | 源分支 | 目标分支 | 预检状态 | 待合入提交 |");
  lines.push("| ---: | --- | --- | --- | --- | ---: |");
  const ordered = [...plan.items].sort((a, b) => a.order - b.order);
  for (const item of ordered) {
    const pre = preflightResults?.[makeItemKey(item.repoPath, item.branch)];
    const preText = pre
      ? pre.status === "ready"
        ? "✅ 就绪"
        : pre.status === "warn"
        ? "⚠️ 预警"
        : "⛔ 阻断"
      : "未预检";
    const cnt = pre ? pre.commitsToMerge : "-";
    lines.push(
      `| ${item.order} | ${item.repoName} | \`${item.branch}\` | \`${item.targetBranch}\` | ${preText} | ${cnt} |`
    );
  }
  lines.push("");

  if (plan.checklist.length > 0) {
    lines.push("### 二、上线检查清单");
    for (const c of plan.checklist) {
      lines.push(`- [${c.done ? "x" : " "}] ${c.text}`);
    }
    lines.push("");
  }

  if (plan.notes.trim()) {
    lines.push("### 三、备注");
    lines.push(plan.notes.trim());
    lines.push("");
  }

  return lines.join("\n").trim();
}

/**
 * 合并多张发布单，一键生成「窗口发版通告」Markdown
 */
export function buildWindowReleaseNoticeMarkdown(
  plans: ReleasePlan[],
  preflightByPlan?: Record<string, Record<string, ReleasePreflightItemResult>>
): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const windows = Array.from(
    new Set(plans.map((p) => p.targetWindow.trim()).filter(Boolean))
  );
  const headerTitle =
    windows.length > 0 ? `发版窗口通告：${windows.join(" / ")}` : `发版窗口通告（${dateStr}）`;

  const lines: string[] = [];
  lines.push(`# ${headerTitle}`);
  lines.push(
    `> 生成时间：${dateStr} ｜ 涵盖发布单：**${plans.length}** 个 ｜ 工具：Git Branch Studio`
  );
  lines.push("");

  // 一、涉及需求单总览
  lines.push("## 一、本次发布需求清单");
  lines.push("| 类型 | 发布单 | 项目 | 单号 | 仓库分支数 | 状态 |");
  lines.push("| --- | --- | --- | --- | ---: | --- |");
  for (const p of plans) {
    lines.push(
      `| ${PLAN_TYPE_META[p.type].label} | ${p.title} | ${p.projectLabel || "-"} | ${
        p.issueKey || "-"
      } | ${p.items.length} | ${PLAN_STATUS_META[p.status].label} |`
    );
  }
  lines.push("");

  // 二、按仓库汇总待发分支与顺序
  const byRepo = new Map<
    string,
    Array<{
      planTitle: string;
      planType: string;
      order: number;
      branch: string;
      target: string;
      pre?: ReleasePreflightItemResult;
    }>
  >();
  for (const p of plans) {
    const preMap = preflightByPlan?.[p.id];
    for (const it of [...p.items].sort((a, b) => a.order - b.order)) {
      const arr = byRepo.get(it.repoName) ?? [];
      arr.push({
        planTitle: p.title,
        planType: PLAN_TYPE_META[p.type].label,
        order: it.order,
        branch: it.branch,
        target: it.targetBranch,
        pre: preMap?.[makeItemKey(it.repoPath, it.branch)],
      });
      byRepo.set(it.repoName, arr);
    }
  }
  if (byRepo.size > 0) {
    lines.push("## 二、各仓库发布内容汇总");
    for (const [repoName, entries] of byRepo.entries()) {
      lines.push(`### ${repoName}`);
      for (const e of entries) {
        const preText = e.pre
          ? e.pre.status === "ready"
            ? "✅ 就绪"
            : e.pre.status === "warn"
            ? "⚠️ 预警"
            : "⛔ 阻断"
          : "未预检";
        lines.push(
          `- [${e.planType}] ${e.planTitle}：\`${e.branch}\` → \`${e.target}\`（${preText}）`
        );
      }
      lines.push("");
    }
  }

  // 三、汇总去重上线检查清单
  const checklistMap = new Map<string, boolean>();
  for (const p of plans) {
    for (const c of p.checklist) {
      const prev = checklistMap.get(c.text);
      checklistMap.set(c.text, prev === undefined ? c.done : prev && c.done);
    }
  }
  if (checklistMap.size > 0) {
    lines.push("## 三、合并上线检查清单");
    for (const [text, done] of checklistMap.entries()) {
      lines.push(`- [${done ? "x" : " "}] ${text}`);
    }
    lines.push("");
  }

  const notesList = plans
    .filter((p) => p.notes.trim())
    .map((p) => `- **${p.title}**：${p.notes.trim()}`);
  if (notesList.length > 0) {
    lines.push("## 四、备注与联调提醒");
    lines.push(...notesList);
    lines.push("");
  }

  return lines.join("\n").trim();
}

export function buildDemoDiscoveryReport(
  repoPaths: string[]
): ReleaseDiscoveryReport {
  const nowSec = Math.floor(Date.now() / 1000);
  const paths =
    repoPaths.length > 0
      ? repoPaths.slice(0, 3)
      : ["demo://3.0-web", "demo://3.0-api", "demo://3.0-app"];
  const names = ["3.0-web", "3.0-api", "3.0-app"];

  return {
    detectedAuthor: "王强",
    detectedEmail: "wangqiang@company.com",
    repos: paths.map((p, idx) => {
      const repoName = p.startsWith("demo://")
        ? names[idx % names.length]
        : repoBasename(p);
      return {
        repoPath: p,
        repoName,
        currentBranch: idx === 0 ? "feat/3.0-dec" : "main",
        baseBranch: "main",
        integrationBranch: "test",
        dirtyFiles: idx === 2 ? 2 : 0,
        activeOperation: null,
        error: null,
        branches: [
          {
            name: "main",
            role: "production",
            protected: true,
            isCurrent: idx !== 0,
            lastCommitHash: "a1b2c3d",
            lastCommitSubject: "chore: release baseline",
            lastCommitAuthor: "王强",
            lastCommitEmail: "wangqiang@company.com",
            lastCommitTs: nowSec - 86400 * 3,
            upstream: "origin/main",
            unpushed: 0,
            unpulled: 0,
            aheadOfBase: 0,
            behindOfBase: 0,
            mergedIntoBase: true,
            mergedIntoIntegration: true,
            changedFiles: [],
            issueKeys: [],
          },
          {
            name: "feat/3.0-dec",
            role: "feature",
            protected: false,
            isCurrent: idx === 0,
            lastCommitHash: `f${idx}98ab1`,
            lastCommitSubject: "feat(ERP-301): 12月迭代联动需求改造",
            lastCommitAuthor: "王强",
            lastCommitEmail: "wangqiang@company.com",
            lastCommitTs: nowSec - 3600 * (idx + 2),
            upstream: "origin/feat/3.0-dec",
            unpushed: idx === 1 ? 1 : 0,
            unpulled: 0,
            aheadOfBase: 3 + idx,
            behindOfBase: idx === 2 ? 2 : 0,
            mergedIntoBase: false,
            mergedIntoIntegration: idx === 0,
            changedFiles: ["src/api/order.ts", "src/pages/OrderList.tsx"],
            issueKeys: ["ERP-301"],
          },
          ...(idx < 2
            ? [
                {
                  name: idx === 0 ? "feat/overdraft-web" : "feat/overdraft-api",
                  role: "feature",
                  protected: false,
                  isCurrent: false,
                  lastCommitHash: `e${idx}77cd2`,
                  lastCommitSubject: "feat(ERP-308): 档案设置透支金额校验",
                  lastCommitAuthor: "王强",
                  lastCommitEmail: "wangqiang@company.com",
                  lastCommitTs: nowSec - 7200 * (idx + 1),
                  upstream: null,
                  unpushed: 0,
                  unpulled: 0,
                  aheadOfBase: 2,
                  behindOfBase: 0,
                  mergedIntoBase: false,
                  mergedIntoIntegration: false,
                  changedFiles: ["src/api/order.ts", "src/pages/Archive.tsx"],
                  issueKeys: ["ERP-308"],
                },
              ]
            : []),
        ],
      };
    }),
  };
}
