import type { WorkflowConfig } from "../types/git";

export interface RoleMeta {
  key: string;
  label: string;
  subtitle: string;
  accentColor: string;
  badgeClass: string;
  borderClass: string;
  stripClass: string;
}

export const ROLE_METAS: Record<string, RoleMeta> = {
  production: {
    key: "production",
    label: "生产主干 (main)",
    subtitle: "线上标准基线，所有新需求与修复的唯一源头",
    accentColor: "#10b981",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    borderClass: "border-emerald-500/40",
    stripClass: "bg-emerald-500",
  },
  release: {
    key: "release",
    label: "发版封版 (release)",
    subtitle: "回归验收与生产上线缓冲分支",
    accentColor: "#8b5cf6",
    badgeClass: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    borderClass: "border-violet-500/40",
    stripClass: "bg-violet-500",
  },
  integration: {
    key: "integration",
    label: "集成测试 (test)",
    subtitle: "多需求联调消耗品分支，严禁合回主干或发版线",
    accentColor: "#f59e0b",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    borderClass: "border-amber-500/40",
    stripClass: "bg-amber-500",
  },
  feature: {
    key: "feature",
    label: "迭代与修复 (feat / hotfix)",
    subtitle: "从主干切出，按需合入 test 与 release",
    accentColor: "#06b6d4",
    badgeClass: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
    borderClass: "border-cyan-500/40",
    stripClass: "bg-cyan-500",
  },
  hotfix: {
    key: "hotfix",
    label: "紧急修复 (hotfix)",
    subtitle: "线上 Bug 修复，合入主干后须全量回流",
    accentColor: "#f43f5e",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    borderClass: "border-rose-500/40",
    stripClass: "bg-rose-500",
  },
  customer: {
    key: "customer",
    label: "客户定制线 (custom)",
    subtitle: "单向同步主干更新，严禁直接反向合入 main",
    accentColor: "#3b82f6",
    badgeClass: "bg-blue-500/15 text-blue-300 border-blue-500/30",
    borderClass: "border-blue-500/40",
    stripClass: "bg-blue-500",
  },
  other: {
    key: "other",
    label: "未归类分支 (other)",
    subtitle: "未命中 .git-workflow.json 命名规范的分支",
    accentColor: "#64748b",
    badgeClass: "bg-slate-500/15 text-slate-300 border-slate-500/30",
    borderClass: "border-slate-600/40",
    stripClass: "bg-slate-500",
  },
};

export function getRoleMeta(role: string): RoleMeta {
  return ROLE_METAS[role] ?? ROLE_METAS.other;
}

export function formatRelativeTime(unixSeconds: number): string {
  if (!unixSeconds) return "-";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)} 天前`;
  const d = new Date(unixSeconds * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function formatDateTime(unixSeconds: number): string {
  if (!unixSeconds) return "-";
  const d = new Date(unixSeconds * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}

/** 剥离已知远端名称前缀（如 origin/ 或 upstream/） */
export function stripRemotePrefixClient(
  name: string,
  remoteNames: string[] = []
): string {
  const withoutRefsDir = name.startsWith("refs/remotes/")
    ? name.slice("refs/remotes/".length)
    : name;
  for (const remote of remoteNames) {
    if (remote && withoutRefsDir.startsWith(`${remote}/`)) {
      return withoutRefsDir.slice(remote.length + 1);
    }
  }
  return withoutRefsDir.startsWith("origin/")
    ? withoutRefsDir.slice("origin/".length)
    : withoutRefsDir;
}

/** 客户端分支角色分类（与 Rust rules::classify_branch 对齐） */
export function classifyBranchClient(
  branchName: string,
  config: WorkflowConfig,
  remoteNames: string[] = []
): { role: string; isProtected: boolean } {
  const normalized = stripRemotePrefixClient(branchName.trim(), remoteNames);
  const entries = Object.entries(config.branches ?? {}).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  for (const [, rule] of entries) {
    try {
      const re = new RegExp(rule.pattern);
      if (re.test(normalized)) {
        return { role: rule.role, isProtected: Boolean(rule.protected) };
      }
    } catch {
      // 忽略非法正则配置
    }
  }
  if (normalized === "master") {
    return { role: "production", isProtected: true };
  }
  return { role: "other", isProtected: false };
}

/** 客户端流向校验（包含内置 test 集成环境防污染保底逻辑） */
export function checkFlowRuleClient(
  sourceRole: string,
  targetRole: string,
  config: WorkflowConfig
): string | null {
  for (const deny of config.flowRules?.deny ?? []) {
    if (deny.from === sourceRole && deny.to === targetRole) {
      return deny.reason;
    }
  }
  if (sourceRole === "integration" && targetRole !== "integration") {
    return "严禁将 test 测试分支拉取或合并到其他本地分支，仅允许在 test 分支自身同步更新（如需某个功能请单独拉取或 Cherry-pick 对应 feat 分支）";
  }
  return null;
}
