import { safeStorage } from "../api/storage";
import { saveTextFileWithDialog } from "../api/tauri";
import type { MultiRepoStatsReport, RepoStatsCommit } from "../types/git";

const ALIAS_STORAGE_KEY = "gbs.commit_stats.author_aliases.v1";
const PALETTE_STORAGE_KEY = "gbs.commit_stats.heatmap_palette.v1";

export type HeatmapPalette = "green" | "blue" | "flame";

export const HEATMAP_PALETTE_META: Record<
  HeatmapPalette,
  { label: string; dotColor: string; lightColors: [string, string, string, string, string] }
> = {
  green: {
    label: "经典绿",
    dotColor: "#30a14e",
    lightColors: ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"],
  },
  blue: {
    label: "科技蓝",
    dotColor: "#2563eb",
    lightColors: ["#ebedf0", "#bfdbfe", "#60a5fa", "#2563eb", "#1e3a8a"],
  },
  flame: {
    label: "火焰暖红",
    dotColor: "#f97316",
    lightColors: ["#ebedf0", "#fde68a", "#fdba74", "#f97316", "#dc2626"],
  },
};

export function loadHeatmapPalette(): HeatmapPalette {
  try {
    const raw = safeStorage.getItem(PALETTE_STORAGE_KEY);
    if (raw === "green" || raw === "blue" || raw === "flame") return raw;
    return "green";
  } catch {
    return "green";
  }
}

export function saveHeatmapPalette(palette: HeatmapPalette): void {
  try {
    safeStorage.setItem(PALETTE_STORAGE_KEY, palette);
  } catch {
    // 忽略本地存储写入异常
  }
}

export interface AuthorAliasRule {
  id: string;
  canonicalName: string;
  patterns: string[];
}

export type HeatmapMetric = "commits" | "lines";

export interface FlatStatsCommit extends RepoStatsCommit {
  repoPath: string;
  repoName: string;
  currentBranch: string;
  canonicalAuthor: string;
  dateKey: string;
}

export interface DayBucket {
  dateKey: string;
  timestamp: number;
  commits: number;
  additions: number;
  deletions: number;
  lines: number;
  filesChanged: number;
  repos: Set<string>;
}

export interface HeatmapCell {
  dateKey: string;
  inRange: boolean;
  weekday: number; // 0=周一 .. 6=周日
  commits: number;
  additions: number;
  deletions: number;
  lines: number;
  filesChanged: number;
  repoCount: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface HeatmapMonthLabel {
  weekIndex: number;
  label: string;
}

export interface RepoAggregateRow {
  repoPath: string;
  repoName: string;
  currentBranch: string;
  commits: number;
  additions: number;
  deletions: number;
  netLines: number;
  filesChanged: number;
  activeDays: number;
  authorCount: number;
  lastTimestamp: number;
  sharePct: number;
  topAuthors: { name: string; commits: number }[];
  truncated: boolean;
  error: string | null;
}

export interface AuthorAggregateRow {
  name: string;
  aliases: string[];
  emails: string[];
  commits: number;
  additions: number;
  deletions: number;
  netLines: number;
  filesChanged: number;
  activeDays: number;
  repoCount: number;
  lastTimestamp: number;
  sharePct: number;
  repoBreakdown: Record<string, number>;
}

export interface CommitTypeRow {
  type: string;
  label: string;
  commits: number;
  sharePct: number;
}

export interface AggregatedStats {
  summary: {
    totalCommits: number;
    activeRepos: number;
    activeAuthors: number;
    activeDays: number;
    totalAdditions: number;
    totalDeletions: number;
    netLines: number;
    totalFilesChanged: number;
    avgLinesPerCommit: number;
    longestStreak: number;
    currentStreak: number;
    peakDayKey: string | null;
    peakDayCommits: number;
  };
  heatmapWeeks: HeatmapCell[][];
  monthLabels: HeatmapMonthLabel[];
  dayMap: Map<string, DayBucket>;
  byRepo: RepoAggregateRow[];
  byAuthor: AuthorAggregateRow[];
  allAuthors: string[];
  byType: CommitTypeRow[];
  weekdayHourMatrix: number[][]; // 7 x 24
  maxWeekdayHourCount: number;
  commits: FlatStatsCommit[];
}

export const COMMIT_TYPE_LABELS: Record<string, string> = {
  feat: "新功能 feat",
  fix: "修复 fix",
  refactor: "重构 refactor",
  perf: "性能 perf",
  docs: "文档 docs",
  style: "样式 style",
  test: "测试 test",
  chore: "杂项 chore",
  build: "构建 build",
  ci: "CI/CD",
  revert: "回滚 revert",
  merge: "合并 merge",
  other: "其他",
};

export function loadAuthorAliases(): AuthorAliasRule[] {
  try {
    const raw = safeStorage.getItem(ALIAS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AuthorAliasRule =>
          item &&
          typeof item.id === "string" &&
          typeof item.canonicalName === "string" &&
          Array.isArray(item.patterns)
      )
      .map((item) => ({
        id: item.id,
        canonicalName: item.canonicalName.trim(),
        patterns: item.patterns
          .map((p) => String(p).trim())
          .filter(Boolean),
      }))
      .filter((item) => item.canonicalName && item.patterns.length > 0);
  } catch {
    return [];
  }
}

export function saveAuthorAliases(rules: AuthorAliasRule[]): void {
  try {
    safeStorage.setItem(ALIAS_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // 忽略本地存储写入失败
  }
}

export function resolveCanonicalAuthor(
  author: string,
  email: string,
  rules: AuthorAliasRule[]
): string {
  const nameLower = author.trim().toLowerCase();
  const emailLower = email.trim().toLowerCase();
  for (const rule of rules) {
    for (const pattern of rule.patterns) {
      const p = pattern.trim().toLowerCase();
      if (!p) continue;
      if (nameLower === p || emailLower === p || emailLower.includes(p)) {
        return rule.canonicalName;
      }
    }
  }
  return author.trim() || email.trim() || "Unknown";
}

export function toLocalDateKey(tsSeconds: number): string {
  const d = new Date(tsSeconds * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseDateInputLocal(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function computeLevel(value: number, maxValue: number): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0 || maxValue <= 0) return 0;
  const ratio = value / maxValue;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function matchesSelfIdentity(
  commit: { author: string; email: string; canonicalAuthor: string },
  detectedAuthor: string,
  detectedEmail: string,
  aliases: AuthorAliasRule[]
): boolean {
  const selfName = detectedAuthor.trim().toLowerCase();
  const selfEmail = detectedEmail.trim().toLowerCase();
  if (!selfName && !selfEmail) return true;

  const selfCanonical = resolveCanonicalAuthor(
    detectedAuthor,
    detectedEmail,
    aliases
  ).toLowerCase();
  if (commit.canonicalAuthor.toLowerCase() === selfCanonical && selfCanonical) {
    return true;
  }
  if (selfEmail && commit.email.trim().toLowerCase() === selfEmail) {
    return true;
  }
  if (selfName && commit.author.trim().toLowerCase() === selfName) {
    return true;
  }
  return false;
}

export function aggregateCommitStats(
  report: MultiRepoStatsReport,
  options: {
    sinceDate: string;
    untilDate: string;
    authorFilterMode: "self" | "all" | "selected";
    selectedAuthors: string[];
    customKeyword: string;
    selectedRepoPaths: string[]; // 空表示不过滤
    aliases: AuthorAliasRule[];
    metric: HeatmapMetric;
  }
): AggregatedStats {
  const {
    sinceDate,
    untilDate,
    authorFilterMode,
    selectedAuthors,
    customKeyword,
    selectedRepoPaths,
    aliases,
    metric,
  } = options;

  const repoFilterSet =
    selectedRepoPaths.length > 0 ? new Set(selectedRepoPaths) : null;
  const authorSet = new Set(selectedAuthors);
  const keywordLower = customKeyword.trim().toLowerCase();

  const allAuthorsCounter = new Map<string, number>();
  const flatCommits: FlatStatsCommit[] = [];

  for (const g of report.groups) {
    for (const c of g.commits) {
      const canonical = resolveCanonicalAuthor(c.author, c.email, aliases);
      allAuthorsCounter.set(
        canonical,
        (allAuthorsCounter.get(canonical) ?? 0) + 1
      );

      if (repoFilterSet && !repoFilterSet.has(g.repoPath)) continue;

      if (authorFilterMode === "self") {
        if (
          !matchesSelfIdentity(
            { author: c.author, email: c.email, canonicalAuthor: canonical },
            report.detectedAuthor,
            report.detectedEmail,
            aliases
          )
        ) {
          continue;
        }
      } else if (authorFilterMode === "selected") {
        if (authorSet.size > 0 && !authorSet.has(canonical)) continue;
      }

      if (keywordLower) {
        const hit =
          canonical.toLowerCase().includes(keywordLower) ||
          c.author.toLowerCase().includes(keywordLower) ||
          c.email.toLowerCase().includes(keywordLower) ||
          c.subject.toLowerCase().includes(keywordLower);
        if (!hit) continue;
      }

      flatCommits.push({
        ...c,
        repoPath: g.repoPath,
        repoName: g.repoName,
        currentBranch: g.currentBranch,
        canonicalAuthor: canonical,
        dateKey: toLocalDateKey(c.timestamp),
      });
    }
  }

  flatCommits.sort((a, b) => b.timestamp - a.timestamp);

  const allAuthors = Array.from(allAuthorsCounter.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name);

  const dayMap = new Map<string, DayBucket>();
  const repoMap = new Map<
    string,
    {
      repoPath: string;
      repoName: string;
      currentBranch: string;
      commits: number;
      additions: number;
      deletions: number;
      filesChanged: number;
      days: Set<string>;
      authors: Map<string, number>;
      lastTimestamp: number;
      truncated: boolean;
      error: string | null;
    }
  >();
  const authorMap = new Map<
    string,
    {
      name: string;
      aliases: Set<string>;
      emails: Set<string>;
      commits: number;
      additions: number;
      deletions: number;
      filesChanged: number;
      days: Set<string>;
      repos: Set<string>;
      lastTimestamp: number;
      repoBreakdown: Record<string, number>;
    }
  >();
  const typeCounter = new Map<string, number>();
  const weekdayHourMatrix: number[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => 0)
  );

  // 初始化仓库元信息（保证报错或截断状态可见）
  for (const g of report.groups) {
    if (repoFilterSet && !repoFilterSet.has(g.repoPath)) continue;
    repoMap.set(g.repoPath, {
      repoPath: g.repoPath,
      repoName: g.repoName,
      currentBranch: g.currentBranch,
      commits: 0,
      additions: 0,
      deletions: 0,
      filesChanged: 0,
      days: new Set(),
      authors: new Map(),
      lastTimestamp: 0,
      truncated: g.truncated,
      error: g.error,
    });
  }

  let totalAdditions = 0;
  let totalDeletions = 0;
  let totalFilesChanged = 0;
  let maxWeekdayHourCount = 0;

  for (const c of flatCommits) {
    totalAdditions += c.additions;
    totalDeletions += c.deletions;
    totalFilesChanged += c.filesChanged;

    // 按天聚合
    let day = dayMap.get(c.dateKey);
    if (!day) {
      day = {
        dateKey: c.dateKey,
        timestamp: c.timestamp,
        commits: 0,
        additions: 0,
        deletions: 0,
        lines: 0,
        filesChanged: 0,
        repos: new Set(),
      };
      dayMap.set(c.dateKey, day);
    }
    day.commits += 1;
    day.additions += c.additions;
    day.deletions += c.deletions;
    day.lines += c.additions + c.deletions;
    day.filesChanged += c.filesChanged;
    day.repos.add(c.repoName);

    // 按仓库聚合
    const repoEntry = repoMap.get(c.repoPath);
    if (repoEntry) {
      repoEntry.commits += 1;
      repoEntry.additions += c.additions;
      repoEntry.deletions += c.deletions;
      repoEntry.filesChanged += c.filesChanged;
      repoEntry.days.add(c.dateKey);
      repoEntry.authors.set(
        c.canonicalAuthor,
        (repoEntry.authors.get(c.canonicalAuthor) ?? 0) + 1
      );
      if (c.timestamp > repoEntry.lastTimestamp) {
        repoEntry.lastTimestamp = c.timestamp;
      }
    }

    // 按作者聚合
    let authEntry = authorMap.get(c.canonicalAuthor);
    if (!authEntry) {
      authEntry = {
        name: c.canonicalAuthor,
        aliases: new Set(),
        emails: new Set(),
        commits: 0,
        additions: 0,
        deletions: 0,
        filesChanged: 0,
        days: new Set(),
        repos: new Set(),
        lastTimestamp: 0,
        repoBreakdown: {},
      };
      authorMap.set(c.canonicalAuthor, authEntry);
    }
    authEntry.aliases.add(c.author);
    if (c.email) authEntry.emails.add(c.email);
    authEntry.commits += 1;
    authEntry.additions += c.additions;
    authEntry.deletions += c.deletions;
    authEntry.filesChanged += c.filesChanged;
    authEntry.days.add(c.dateKey);
    authEntry.repos.add(c.repoPath);
    authEntry.repoBreakdown[c.repoName] =
      (authEntry.repoBreakdown[c.repoName] ?? 0) + 1;
    if (c.timestamp > authEntry.lastTimestamp) {
      authEntry.lastTimestamp = c.timestamp;
    }

    // 类型分布
    const tKey = c.commitType || "other";
    typeCounter.set(tKey, (typeCounter.get(tKey) ?? 0) + 1);

    // 活跃时段矩阵
    const d = new Date(c.timestamp * 1000);
    const weekday = (d.getDay() + 6) % 7; // 周一=0 .. 周日=6
    const hour = d.getHours();
    weekdayHourMatrix[weekday][hour] += 1;
    if (weekdayHourMatrix[weekday][hour] > maxWeekdayHourCount) {
      maxWeekdayHourCount = weekdayHourMatrix[weekday][hour];
    }
  }

  const totalCommits = flatCommits.length;

  // 构建热力图网格（对齐到周一起始、周日结束）
  const rangeStart = parseDateInputLocal(sinceDate);
  const rangeEnd = parseDateInputLocal(untilDate);
  const startGrid = new Date(rangeStart);
  const startDayOffset = (startGrid.getDay() + 6) % 7;
  startGrid.setDate(startGrid.getDate() - startDayOffset);

  const endGrid = new Date(rangeEnd);
  const endDayOffset = 6 - ((endGrid.getDay() + 6) % 7);
  endGrid.setDate(endGrid.getDate() + endDayOffset);

  let maxMetricVal = 0;
  let peakDayKey: string | null = null;
  let peakDayCommits = 0;
  for (const bucket of dayMap.values()) {
    const val = metric === "lines" ? bucket.lines : bucket.commits;
    if (val > maxMetricVal) maxMetricVal = val;
    if (bucket.commits > peakDayCommits) {
      peakDayCommits = bucket.commits;
      peakDayKey = bucket.dateKey;
    }
  }

  const heatmapWeeks: HeatmapCell[][] = [];
  const monthLabels: HeatmapMonthLabel[] = [];
  let lastMonth = -1;
  const cursor = new Date(startGrid);
  let weekIdx = 0;
  // 防止异常超大范围导致 UI 卡死，最多渲染 60 周
  while (cursor <= endGrid && weekIdx < 60) {
    const week: HeatmapCell[] = [];
    for (let wd = 0; wd < 7; wd++) {
      const key = formatDateInput(cursor);
      const inRange = cursor >= rangeStart && cursor <= rangeEnd;
      const bucket = dayMap.get(key);
      const commits = inRange ? bucket?.commits ?? 0 : 0;
      const additions = inRange ? bucket?.additions ?? 0 : 0;
      const deletions = inRange ? bucket?.deletions ?? 0 : 0;
      const lines = inRange ? bucket?.lines ?? 0 : 0;
      const filesChanged = inRange ? bucket?.filesChanged ?? 0 : 0;
      const repoCount = inRange ? bucket?.repos.size ?? 0 : 0;
      const val = metric === "lines" ? lines : commits;
      if (wd === 0 && inRange) {
        const m = cursor.getMonth();
        if (m !== lastMonth) {
          monthLabels.push({ weekIndex: weekIdx, label: `${m + 1}月` });
          lastMonth = m;
        }
      }
      week.push({
        dateKey: key,
        inRange,
        weekday: wd,
        commits,
        additions,
        deletions,
        lines,
        filesChanged,
        repoCount,
        level: inRange ? computeLevel(val, maxMetricVal) : 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    heatmapWeeks.push(week);
    weekIdx += 1;
  }

  // 计算最长连续提交与当前连续提交
  let longestStreak = 0;
  let running = 0;
  const streakCursor = new Date(rangeStart);
  while (streakCursor <= rangeEnd) {
    const key = formatDateInput(streakCursor);
    if ((dayMap.get(key)?.commits ?? 0) > 0) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
    streakCursor.setDate(streakCursor.getDate() + 1);
  }
  let currentStreak = 0;
  const today = new Date();
  const curCheck = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );
  const effectiveEnd = curCheck < rangeEnd ? curCheck : rangeEnd;
  const backCursor = new Date(effectiveEnd);
  // 若今天暂无提交但昨天有，允许从昨天开始算当前连续
  if ((dayMap.get(formatDateInput(backCursor))?.commits ?? 0) === 0) {
    backCursor.setDate(backCursor.getDate() - 1);
  }
  while (backCursor >= rangeStart) {
    if ((dayMap.get(formatDateInput(backCursor))?.commits ?? 0) > 0) {
      currentStreak += 1;
      backCursor.setDate(backCursor.getDate() - 1);
    } else {
      break;
    }
  }

  const byRepo: RepoAggregateRow[] = Array.from(repoMap.values())
    .map((r) => ({
      repoPath: r.repoPath,
      repoName: r.repoName,
      currentBranch: r.currentBranch,
      commits: r.commits,
      additions: r.additions,
      deletions: r.deletions,
      netLines: r.additions - r.deletions,
      filesChanged: r.filesChanged,
      activeDays: r.days.size,
      authorCount: r.authors.size,
      lastTimestamp: r.lastTimestamp,
      sharePct: totalCommits > 0 ? (r.commits / totalCommits) * 100 : 0,
      topAuthors: Array.from(r.authors.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name, commits]) => ({ name, commits })),
      truncated: r.truncated,
      error: r.error,
    }))
    .sort((a, b) => b.commits - a.commits || b.additions - a.additions);

  const byAuthor: AuthorAggregateRow[] = Array.from(authorMap.values())
    .map((a) => ({
      name: a.name,
      aliases: Array.from(a.aliases),
      emails: Array.from(a.emails),
      commits: a.commits,
      additions: a.additions,
      deletions: a.deletions,
      netLines: a.additions - a.deletions,
      filesChanged: a.filesChanged,
      activeDays: a.days.size,
      repoCount: a.repos.size,
      lastTimestamp: a.lastTimestamp,
      sharePct: totalCommits > 0 ? (a.commits / totalCommits) * 100 : 0,
      repoBreakdown: a.repoBreakdown,
    }))
    .sort((a, b) => b.commits - a.commits || b.additions - a.additions);

  const byType: CommitTypeRow[] = Array.from(typeCounter.entries())
    .map(([type, commits]) => ({
      type,
      label: COMMIT_TYPE_LABELS[type] ?? type,
      commits,
      sharePct: totalCommits > 0 ? (commits / totalCommits) * 100 : 0,
    }))
    .sort((a, b) => b.commits - a.commits);

  const activeRepos = byRepo.filter((r) => r.commits > 0).length;

  return {
    summary: {
      totalCommits,
      activeRepos,
      activeAuthors: byAuthor.length,
      activeDays: dayMap.size,
      totalAdditions,
      totalDeletions,
      netLines: totalAdditions - totalDeletions,
      totalFilesChanged,
      avgLinesPerCommit:
        totalCommits > 0
          ? Math.round((totalAdditions + totalDeletions) / totalCommits)
          : 0,
      longestStreak,
      currentStreak,
      peakDayKey,
      peakDayCommits,
    },
    heatmapWeeks,
    monthLabels,
    dayMap,
    byRepo,
    byAuthor,
    allAuthors,
    byType,
    weekdayHourMatrix,
    maxWeekdayHourCount,
    commits: flatCommits,
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function downloadTextFile(
  content: string,
  filename: string,
  mimeType: string,
  filterName = "导出文件",
  extensions?: string[]
): Promise<string | null> {
  const inferredExt =
    extensions ??
    (() => {
      const idx = filename.lastIndexOf(".");
      return idx >= 0 && idx < filename.length - 1
        ? [filename.slice(idx + 1).toLowerCase()]
        : [];
    })();
  return saveTextFileWithDialog(
    filename,
    filterName,
    inferredExt,
    content,
    mimeType
  );
}

function buildCsvWithBom(headers: string[], rows: (string | number)[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export async function exportCommitsCsv(
  stats: AggregatedStats,
  rangeTitle: string,
  numstatIncluded: boolean
): Promise<string | null> {
  const headers = [
    "日期",
    "时间",
    "项目仓库",
    "当前分支",
    "成员(归并后)",
    "原始作者",
    "邮箱",
    "提交Hash",
    "类型",
    "提交说明",
    ...(numstatIncluded ? ["新增行数", "删除行数", "改动文件数"] : []),
  ];
  const rows = stats.commits.map((c) => {
    const dt = new Date(c.timestamp * 1000);
    const timeStr = `${String(dt.getHours()).padStart(2, "0")}:${String(
      dt.getMinutes()
    ).padStart(2, "0")}`;
    return [
      c.dateKey,
      timeStr,
      c.repoName,
      c.currentBranch,
      c.canonicalAuthor,
      c.author,
      c.email,
      c.shortHash,
      c.commitType,
      c.subject,
      ...(numstatIncluded ? [c.additions, c.deletions, c.filesChanged] : []),
    ];
  });
  const csv = buildCsvWithBom(headers, rows);
  return downloadTextFile(
    csv,
    `gbs-commit-details-${rangeTitle.replace(/\s+/g, "_")}.csv`,
    "text/csv;charset=utf-8",
    "CSV 表格",
    ["csv"]
  );
}

export async function exportRepoSummaryCsv(
  stats: AggregatedStats,
  rangeTitle: string,
  numstatIncluded: boolean
): Promise<string | null> {
  const headers = [
    "项目仓库",
    "当前分支",
    "提交次数",
    "占比(%)",
    "活跃天数",
    "参与人数",
    ...(numstatIncluded ? ["新增行数", "删除行数", "净增行数", "改动文件数"] : []),
    "主要贡献者",
  ];
  const rows = stats.byRepo.map((r) => [
    r.repoName,
    r.currentBranch,
    r.commits,
    r.sharePct.toFixed(1),
    r.activeDays,
    r.authorCount,
    ...(numstatIncluded
      ? [r.additions, r.deletions, r.netLines, r.filesChanged]
      : []),
    r.topAuthors.map((a) => `${a.name}(${a.commits})`).join(" / "),
  ]);
  const csv = buildCsvWithBom(headers, rows);
  return downloadTextFile(
    csv,
    `gbs-repo-summary-${rangeTitle.replace(/\s+/g, "_")}.csv`,
    "text/csv;charset=utf-8",
    "CSV 表格",
    ["csv"]
  );
}

export async function exportAuthorSummaryCsv(
  stats: AggregatedStats,
  rangeTitle: string,
  numstatIncluded: boolean
): Promise<string | null> {
  const headers = [
    "成员(归并后)",
    "提交次数",
    "占比(%)",
    "活跃仓库数",
    "活跃天数",
    ...(numstatIncluded ? ["新增行数", "删除行数", "净增行数", "改动文件数"] : []),
    "关联邮箱",
    "仓库分布",
  ];
  const rows = stats.byAuthor.map((a) => [
    a.name,
    a.commits,
    a.sharePct.toFixed(1),
    a.repoCount,
    a.activeDays,
    ...(numstatIncluded
      ? [a.additions, a.deletions, a.netLines, a.filesChanged]
      : []),
    a.emails.join("; "),
    Object.entries(a.repoBreakdown)
      .sort((x, y) => y[1] - x[1])
      .map(([repo, cnt]) => `${repo}:${cnt}`)
      .join(" / "),
  ]);
  const csv = buildCsvWithBom(headers, rows);
  return downloadTextFile(
    csv,
    `gbs-author-summary-${rangeTitle.replace(/\s+/g, "_")}.csv`,
    "text/csv;charset=utf-8",
    "CSV 表格",
    ["csv"]
  );
}

export function buildStatsMarkdownReport(
  stats: AggregatedStats,
  options: {
    rangeTitle: string;
    authorLabel: string;
    numstatIncluded: boolean;
    includeDetails: boolean;
    includeHashAndAuthor: boolean;
  }
): string {
  const {
    rangeTitle,
    authorLabel,
    numstatIncluded,
    includeDetails,
    includeHashAndAuthor,
  } = options;
  const { summary } = stats;
  const lines: string[] = [];

  lines.push(`## 研发提交统计报告（${rangeTitle}）`);
  lines.push(`> 统计范围：${authorLabel} ｜ 生成工具：Git Branch Studio`);
  lines.push("");
  lines.push("### 一、核心概览");
  lines.push(`- 累计提交：**${summary.totalCommits}** 次`);
  lines.push(`- 活跃仓库：**${summary.activeRepos}** 个 ｜ 参与成员：**${summary.activeAuthors}** 人`);
  lines.push(`- 活跃天数：**${summary.activeDays}** 天（最长连续 **${summary.longestStreak}** 天）`);
  if (numstatIncluded) {
    lines.push(
      `- 代码变更：**+${summary.totalAdditions}** / **-${summary.totalDeletions}** 行（净增 ${summary.netLines >= 0 ? "+" : ""}${summary.netLines} 行，改动文件 ${summary.totalFilesChanged} 次）`
    );
  }
  lines.push("");

  if (stats.byRepo.some((r) => r.commits > 0)) {
    lines.push("### 二、各项目提交统计");
    lines.push(
      numstatIncluded
        ? "| 项目仓库 | 提交数 | 占比 | 活跃天数 | 增删行 | 主要贡献者 |"
        : "| 项目仓库 | 提交数 | 占比 | 活跃天数 | 主要贡献者 |"
    );
    lines.push(
      numstatIncluded
        ? "| --- | ---: | ---: | ---: | ---: | --- |"
        : "| --- | ---: | ---: | ---: | --- |"
    );
    for (const r of stats.byRepo.filter((x) => x.commits > 0)) {
      const topStr = r.topAuthors
        .map((a) => `${a.name}(${a.commits})`)
        .join("、");
      if (numstatIncluded) {
        lines.push(
          `| ${r.repoName} | ${r.commits} | ${r.sharePct.toFixed(1)}% | ${r.activeDays} | +${r.additions}/-${r.deletions} | ${topStr} |`
        );
      } else {
        lines.push(
          `| ${r.repoName} | ${r.commits} | ${r.sharePct.toFixed(1)}% | ${r.activeDays} | ${topStr} |`
        );
      }
    }
    lines.push("");
  }

  if (stats.byAuthor.length > 0) {
    lines.push("### 三、成员提交统计");
    lines.push(
      numstatIncluded
        ? "| 成员 | 提交数 | 占比 | 活跃仓库 | 活跃天数 | 增删行 |"
        : "| 成员 | 提交数 | 占比 | 活跃仓库 | 活跃天数 |"
    );
    lines.push(
      numstatIncluded
        ? "| --- | ---: | ---: | ---: | ---: | ---: |"
        : "| --- | ---: | ---: | ---: | ---: |"
    );
    for (const a of stats.byAuthor) {
      if (numstatIncluded) {
        lines.push(
          `| ${a.name} | ${a.commits} | ${a.sharePct.toFixed(1)}% | ${a.repoCount} | ${a.activeDays} | +${a.additions}/-${a.deletions} |`
        );
      } else {
        lines.push(
          `| ${a.name} | ${a.commits} | ${a.sharePct.toFixed(1)}% | ${a.repoCount} | ${a.activeDays} |`
        );
      }
    }
    lines.push("");
  }

  if (includeDetails && stats.commits.length > 0) {
    lines.push("### 四、提交明细");
    const grouped = new Map<string, FlatStatsCommit[]>();
    for (const c of stats.commits) {
      const arr = grouped.get(c.repoName) ?? [];
      arr.push(c);
      grouped.set(c.repoName, arr);
    }
    for (const [repoName, list] of grouped.entries()) {
      lines.push(`#### ${repoName}（${list.length} 条）`);
      for (const c of list) {
        const suffix = includeHashAndAuthor
          ? ` \`${c.shortHash}\` (${c.canonicalAuthor})`
          : "";
        lines.push(`- ${c.subject}${suffix}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n").trim();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 导出自包含可打印 HTML 单页报告（双击浏览器直接预览演示，Ctrl+P 一键另存 PDF）
 */
export async function exportStatsHtmlReport(
  stats: AggregatedStats,
  options: {
    rangeTitle: string;
    authorLabel: string;
    numstatIncluded: boolean;
    metric: HeatmapMetric;
    palette?: HeatmapPalette;
  }
): Promise<string | null> {
  const { rangeTitle, authorLabel, numstatIncluded, metric, palette = "green" } =
    options;
  const { summary } = stats;
  const generatedAt = new Date().toLocaleString("zh-CN");
  const paletteColors = HEATMAP_PALETTE_META[palette].lightColors;

  const levelBg = (lv: 0 | 1 | 2 | 3 | 4) => paletteColors[lv];
  const barGradient =
    palette === "flame"
      ? "linear-gradient(90deg, #f59e0b, #dc2626)"
      : palette === "blue"
      ? "linear-gradient(90deg, #60a5fa, #1d4ed8)"
      : "linear-gradient(90deg, #40c463, #216e39)";

  const heatmapColsHtml = stats.heatmapWeeks
    .map((week) => {
      const cells = week
        .map((c) => {
          const title = c.inRange
            ? `${c.dateKey}: ${c.commits} 次提交` +
              (numstatIncluded ? ` (+${c.additions}/-${c.deletions} 行)` : "")
            : "";
          return `<div class="hm-cell" style="background:${
            c.inRange ? levelBg(c.level) : "transparent"
          }" title="${escapeHtml(title)}"></div>`;
        })
        .join("");
      return `<div class="hm-col">${cells}</div>`;
    })
    .join("");

  const typeBarsHtml = stats.byType
    .slice(0, 8)
    .map(
      (t) => `<div class="bar-row">
        <div class="bar-meta"><span>${escapeHtml(t.label)}</span><span>${t.commits} 次 (${t.sharePct.toFixed(1)}%)</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, t.sharePct)}%"></div></div>
      </div>`
    )
    .join("");

  const repoRowsHtml = stats.byRepo
    .filter((r) => r.commits > 0)
    .map(
      (r) => `<tr>
        <td><strong>${escapeHtml(r.repoName)}</strong><div class="sub">${escapeHtml(r.currentBranch)}</div></td>
        <td class="num">${r.commits}</td>
        <td class="num">${r.sharePct.toFixed(1)}%</td>
        <td class="num">${r.activeDays}</td>
        <td class="num">${r.authorCount}</td>
        ${
          numstatIncluded
            ? `<td class="num"><span class="add">+${r.additions.toLocaleString("zh-CN")}</span> / <span class="del">-${r.deletions.toLocaleString("zh-CN")}</span></td>`
            : ""
        }
        <td>${escapeHtml(r.topAuthors.map((a) => `${a.name}(${a.commits})`).join("、") || "-")}</td>
      </tr>`
    )
    .join("");

  const authorRowsHtml = stats.byAuthor
    .map(
      (a) => `<tr>
        <td><strong>${escapeHtml(a.name)}</strong><div class="sub">${escapeHtml(a.emails.join(", "))}</div></td>
        <td class="num">${a.commits}</td>
        <td class="num">${a.sharePct.toFixed(1)}%</td>
        <td class="num">${a.repoCount}</td>
        <td class="num">${a.activeDays}</td>
        ${
          numstatIncluded
            ? `<td class="num"><span class="add">+${a.additions.toLocaleString("zh-CN")}</span> / <span class="del">-${a.deletions.toLocaleString("zh-CN")}</span></td>`
            : ""
        }
      </tr>`
    )
    .join("");

  const detailRowsHtml = stats.commits
    .slice(0, 300)
    .map(
      (c) => `<tr>
        <td class="mono">${escapeHtml(c.dateKey)}</td>
        <td><span class="tag">${escapeHtml(c.repoName)}</span></td>
        <td>${escapeHtml(c.canonicalAuthor)}</td>
        <td class="mono">${escapeHtml(c.shortHash)}</td>
        <td>${escapeHtml(c.subject)}</td>
        ${
          numstatIncluded
            ? `<td class="num mono"><span class="add">+${c.additions}</span>/<span class="del">-${c.deletions}</span></td>`
            : ""
        }
      </tr>`
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>研发提交统计报告 · ${escapeHtml(rangeTitle)}</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 32px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: #f4f7fb; color: #0f172a; line-height: 1.5;
  }
  .page {
    max-width: 1120px; margin: 0 auto; background: #fff;
    border-radius: 16px; border: 1px solid #e2e8f0;
    padding: 32px; box-shadow: 0 12px 36px rgba(15, 23, 42, 0.06);
  }
  header {
    display: flex; justify-content: space-between; align-items: flex-start;
    border-bottom: 1px solid #e2e8f0; padding-bottom: 18px; margin-bottom: 24px;
    gap: 16px; flex-wrap: wrap;
  }
  h1 { margin: 0 0 6px; font-size: 22px; color: #0f172a; }
  .meta { font-size: 13px; color: #64748b; }
  .print-btn {
    background: #0284c7; color: #fff; border: none; border-radius: 8px;
    padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .print-btn:hover { background: #0369a1; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 24px; }
  .kpi { border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; background: #f8fafc; }
  .kpi .label { font-size: 12px; color: #64748b; }
  .kpi .val { font-size: 22px; font-weight: 700; color: #0f172a; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi .sub { font-size: 11px; color: #64748b; margin-top: 2px; }
  h2 { font-size: 15px; margin: 26px 0 12px; padding-left: 10px; border-left: 4px solid #0284c7; }
  .panel { border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; background: #fff; }
  .hm-wrap { overflow-x: auto; padding: 4px 0; }
  .hm-grid { display: inline-flex; gap: 3px; }
  .hm-col { display: flex; flex-direction: column; gap: 3px; }
  .hm-cell { width: 12px; height: 12px; border-radius: 2px; }
  .bar-row { margin-bottom: 10px; }
  .bar-meta { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; color: #334155; }
  .bar-track { height: 8px; border-radius: 999px; background: #e2e8f0; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; background: ${barGradient}; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 9px 10px; text-align: left; vertical-align: top; }
  th { background: #f8fafc; color: #475569; font-weight: 600; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; white-space: nowrap; }
  .sub { font-size: 11px; color: #64748b; }
  .add { color: #059669; font-weight: 600; }
  .del { color: #e11d48; font-weight: 600; }
  .tag { display: inline-block; padding: 1px 6px; border-radius: 4px; background: #e0f2fe; color: #0369a1; font-size: 11px; }
  footer { margin-top: 28px; text-align: center; font-size: 11px; color: #94a3b8; }
  @media print {
    body { padding: 0; background: #fff; }
    .page { border: none; box-shadow: none; padding: 12px; }
    .print-btn { display: none; }
    h2 { page-break-after: avoid; }
    tr { page-break-inside: avoid; }
  }
</style>
</head>
<body>
<div class="page">
  <header>
    <div>
      <h1>研发提交统计报告</h1>
      <div class="meta">统计周期：${escapeHtml(rangeTitle)} ｜ 成员范围：${escapeHtml(authorLabel)} ｜ 生成时间：${escapeHtml(generatedAt)}</div>
    </div>
    <button class="print-btn" onclick="window.print()">打印 / 另存为 PDF</button>
  </header>

  <div class="kpis">
    <div class="kpi"><div class="label">累计提交</div><div class="val">${summary.totalCommits.toLocaleString("zh-CN")}</div><div class="sub">峰值 ${summary.peakDayCommits} 次/日</div></div>
    <div class="kpi"><div class="label">活跃仓库</div><div class="val">${summary.activeRepos} / ${stats.byRepo.length}</div><div class="sub">跨仓汇总</div></div>
    <div class="kpi"><div class="label">参与成员</div><div class="val">${summary.activeAuthors}</div><div class="sub">已应用别名归并</div></div>
    <div class="kpi"><div class="label">活跃天数</div><div class="val">${summary.activeDays}</div><div class="sub">最长连续 ${summary.longestStreak} 天</div></div>
    ${
      numstatIncluded
        ? `<div class="kpi"><div class="label">新增 / 删除行</div><div class="val" style="font-size:17px"><span class="add">+${summary.totalAdditions.toLocaleString("zh-CN")}</span> / <span class="del">-${summary.totalDeletions.toLocaleString("zh-CN")}</span></div><div class="sub">净增 ${summary.netLines >= 0 ? "+" : ""}${summary.netLines.toLocaleString("zh-CN")} 行</div></div>`
        : ""
    }
  </div>

  <h2>代码贡献热力图（按${metric === "lines" ? "改动行数" : "提交次数"}着色）</h2>
  <div class="panel hm-wrap"><div class="hm-grid">${heatmapColsHtml}</div></div>

  <h2>提交类型分布</h2>
  <div class="panel">${typeBarsHtml || "<div class='sub'>暂无数据</div>"}</div>

  <h2>各项目仓库提交统计</h2>
  <div class="panel"><table>
    <thead><tr><th>项目仓库</th><th class="num">提交数</th><th class="num">占比</th><th class="num">活跃天数</th><th class="num">人数</th>${numstatIncluded ? '<th class="num">增 / 删行</th>' : ""}<th>主要贡献者</th></tr></thead>
    <tbody>${repoRowsHtml || '<tr><td colspan="7" class="sub">暂无数据</td></tr>'}</tbody>
  </table></div>

  <h2>成员提交统计</h2>
  <div class="panel"><table>
    <thead><tr><th>成员</th><th class="num">提交数</th><th class="num">占比</th><th class="num">活跃仓库</th><th class="num">活跃天数</th>${numstatIncluded ? '<th class="num">增 / 删行</th>' : ""}</tr></thead>
    <tbody>${authorRowsHtml || '<tr><td colspan="6" class="sub">暂无数据</td></tr>'}</tbody>
  </table></div>

  <h2>提交明细${stats.commits.length > 300 ? "（展示最新 300 条）" : ""}</h2>
  <div class="panel"><table>
    <thead><tr><th>日期</th><th>仓库</th><th>成员</th><th>Hash</th><th>提交说明</th>${numstatIncluded ? '<th class="num">增 / 删行</th>' : ""}</tr></thead>
    <tbody>${detailRowsHtml || '<tr><td colspan="6" class="sub">暂无数据</td></tr>'}</tbody>
  </table></div>

  <footer>Generated by Git Branch Studio · 本报告由纯本地数据生成，不含任何外部资源依赖</footer>
</div>
</body>
</html>`;

  return downloadTextFile(
    html,
    `gbs-commit-report-${rangeTitle.replace(/\s+/g, "_")}.html`,
    "text/html;charset=utf-8",
    "HTML 报告",
    ["html"]
  );
}

export function buildDemoStatsReport(repoPaths: string[]): MultiRepoStatsReport {
  const nowSec = Math.floor(Date.now() / 1000);
  const repos =
    repoPaths.length > 0
      ? repoPaths.slice(0, 3)
      : ["demo://erp-web", "demo://erp-api", "demo://erp-app"];
  const names = ["3.0-web", "3.0-api", "3.0-app"];
  const authors = [
    { name: "王强", email: "wangqiang@company.com" },
    { name: "李敏", email: "limin@company.com" },
    { name: "张伟", email: "zhangwei@company.com" },
  ];
  const subjects = [
    { type: "feat", text: "feat(archive): 支持档案透支金额区间配置与校验" },
    { type: "fix", text: "fix(auth): 修复多租户刷新 token 边界问题" },
    { type: "refactor", text: "refactor(order): 拆分结算校验逻辑便于复用" },
    { type: "feat", text: "feat(report): 接入 12 月迭代联动导出接口" },
    { type: "perf", text: "perf(list): 优化大数据量虚拟滚动帧率" },
    { type: "docs", text: "docs(api): 补充联调字段说明" },
  ];

  const groups = repos.map((repoPath, rIdx) => {
    const repoName =
      repoPath.startsWith("demo://")
        ? names[rIdx % names.length]
        : repoPath.replace(/\\/g, "/").split("/").filter(Boolean).pop() ||
          `repo-${rIdx + 1}`;
    const commits: RepoStatsCommit[] = [];
    for (let d = 0; d < 75; d++) {
      const seed = (d * 17 + rIdx * 31) % 11;
      if (seed < 4) continue;
      const count = (seed % 3) + 1;
      for (let k = 0; k < count; k++) {
        const a = authors[(d + k + rIdx) % authors.length];
        const s = subjects[(d + k * 2 + rIdx) % subjects.length];
        const ts = nowSec - d * 86400 - (k * 5400 + 3600);
        const hash = `${rIdx}${d}${k}a9c3e5f01b`.slice(0, 12);
        commits.push({
          hash,
          shortHash: hash.slice(0, 7),
          subject: s.text,
          author: a.name,
          email: a.email,
          timestamp: ts,
          isMerge: false,
          commitType: s.type,
          additions: 20 + ((d * 13 + k * 29 + rIdx * 7) % 180),
          deletions: 5 + ((d * 7 + k * 11) % 70),
          filesChanged: 1 + ((d + k + rIdx) % 6),
        });
      }
    }
    return {
      repoPath,
      repoName,
      currentBranch: rIdx === 0 ? "feat/3.0-dec" : "main",
      commits,
      truncated: false,
      error: null,
    };
  });

  return {
    detectedAuthor: "王强",
    detectedEmail: "wangqiang@company.com",
    numstatIncluded: true,
    groups,
    totalCommits: groups.reduce((s, g) => s + g.commits.length, 0),
  };
}
