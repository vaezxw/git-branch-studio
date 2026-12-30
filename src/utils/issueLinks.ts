import { safeStorage } from "../api/storage";

const ISSUE_RULES_KEY = "git-branch-studio:issue-link-rules";
const BACKGROUND_FETCH_KEY = "git-branch-studio:background-fetch-enabled";

export interface IssueLinkRule {
  id: string;
  label: string;
  pattern: string;
  urlTemplate: string;
}

export interface IssueMatchSegment {
  text: string;
  url?: string;
}

const DEFAULT_ISSUE_RULES: IssueLinkRule[] = [
  {
    id: "github-hash",
    label: "GitHub / GitLab #编号",
    pattern: "#(\\d+)",
    urlTemplate: "",
  },
];

export function loadIssueLinkRules(): IssueLinkRule[] {
  try {
    const raw = safeStorage.getItem(ISSUE_RULES_KEY);
    if (!raw) return DEFAULT_ISSUE_RULES;
    const parsed = JSON.parse(raw) as IssueLinkRule[];
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : DEFAULT_ISSUE_RULES;
  } catch {
    return DEFAULT_ISSUE_RULES;
  }
}

export function saveIssueLinkRules(rules: IssueLinkRule[]): void {
  try {
    safeStorage.setItem(ISSUE_RULES_KEY, JSON.stringify(rules));
  } catch {
    // 忽略存储异常
  }
}

export function loadBackgroundFetchEnabled(): boolean {
  try {
    return safeStorage.getItem(BACKGROUND_FETCH_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveBackgroundFetchEnabled(enabled: boolean): void {
  try {
    safeStorage.setItem(BACKGROUND_FETCH_KEY, enabled ? "true" : "false");
  } catch {
    // 忽略存储异常
  }
}

export function deriveDefaultIssueBaseUrl(remoteUrl: string | null): string {
  if (!remoteUrl) return "";
  const cleaned = remoteUrl
    .trim()
    .replace(/\.git$/i, "")
    .replace(/^git@([^:]+):/, "https://$1/");
  if (cleaned.startsWith("http://") || cleaned.startsWith("https://")) {
    return `${cleaned.replace(/\/+$/, "")}/issues/{1}`;
  }
  return "";
}

export function parseTextWithIssueLinks(
  text: string,
  rules: IssueLinkRule[],
  fallbackRemoteUrl: string | null
): IssueMatchSegment[] {
  if (!text) return [{ text: "" }];

  const defaultTemplate = deriveDefaultIssueBaseUrl(fallbackRemoteUrl);
  const compiled: Array<{ regex: RegExp; template: string }> = [];

  for (const r of rules) {
    const tpl = r.urlTemplate.trim() || (r.id === "github-hash" ? defaultTemplate : "");
    if (!r.pattern.trim() || !tpl) continue;
    try {
      compiled.push({ regex: new RegExp(r.pattern, "g"), template: tpl });
    } catch {
      // 忽略无效正则
    }
  }

  if (compiled.length === 0) return [{ text }];

  // 查找所有匹配并按起始偏移排序（忽略重叠）
  const matches: Array<{ start: number; end: number; text: string; url: string }> = [];
  for (const { regex, template } of compiled) {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      if (!m[0]) break;
      let url = template;
      for (let g = 0; g < m.length; g++) {
        url = url.replace(`{${g}}`, encodeURIComponent(m[g] ?? ""));
      }
      matches.push({
        start: m.index,
        end: m.index + m[0].length,
        text: m[0],
        url,
      });
    }
  }

  if (matches.length === 0) return [{ text }];
  matches.sort((a, b) => a.start - b.start || b.end - a.end);

  const segments: IssueMatchSegment[] = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue;
    if (m.start > cursor) {
      segments.push({ text: text.slice(cursor, m.start) });
    }
    segments.push({ text: m.text, url: m.url });
    cursor = m.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) });
  }
  return segments;
}

export interface WorkspaceExportBundle {
  version: string;
  exportedAt: string;
  managedRepoPaths: string[];
  repoGroups: unknown[];
  issueRules: IssueLinkRule[];
  backgroundFetchEnabled: boolean;
  macrosJson: string | null;
  releasePlansJson?: string | null;
  authorAliasesJson?: string | null;
}

export function buildWorkspaceExportBundle(): WorkspaceExportBundle {
  const readJson = (key: string, fallback: unknown) => {
    try {
      const raw = safeStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    version: "1.1",
    exportedAt: new Date().toISOString(),
    managedRepoPaths: readJson("git-branch-studio:managed-repos", []) as string[],
    repoGroups: readJson("git-branch-studio:repo-groups", []) as unknown[],
    issueRules: loadIssueLinkRules(),
    backgroundFetchEnabled: loadBackgroundFetchEnabled(),
    macrosJson: safeStorage.getItem("git-branch-studio:workflow-macros"),
    releasePlansJson: safeStorage.getItem("gbs.release_master.plans.v1"),
    authorAliasesJson: safeStorage.getItem("gbs.commit_stats.author_aliases.v1"),
  };
}

export function applyWorkspaceImportBundle(bundle: Partial<WorkspaceExportBundle>): void {
  if (Array.isArray(bundle.managedRepoPaths)) {
    safeStorage.setItem(
      "git-branch-studio:managed-repos",
      JSON.stringify(bundle.managedRepoPaths)
    );
  }
  if (Array.isArray(bundle.repoGroups)) {
    safeStorage.setItem(
      "git-branch-studio:repo-groups",
      JSON.stringify(bundle.repoGroups)
    );
  }
  if (Array.isArray(bundle.issueRules)) {
    saveIssueLinkRules(bundle.issueRules);
  }
  if (typeof bundle.backgroundFetchEnabled === "boolean") {
    saveBackgroundFetchEnabled(bundle.backgroundFetchEnabled);
  }
  if (typeof bundle.macrosJson === "string") {
    safeStorage.setItem("git-branch-studio:workflow-macros", bundle.macrosJson);
  }
  if (typeof bundle.releasePlansJson === "string") {
    safeStorage.setItem("gbs.release_master.plans.v1", bundle.releasePlansJson);
  }
  if (typeof bundle.authorAliasesJson === "string") {
    safeStorage.setItem(
      "gbs.commit_stats.author_aliases.v1",
      bundle.authorAliasesJson
    );
  }
}
