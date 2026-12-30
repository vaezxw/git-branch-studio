import {
  Activity,
  AlertCircle,
  BarChart3,
  Calendar,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Flame,
  FolderGit2,
  GitBranch,
  Loader2,
  RefreshCw,
  Search,
  User,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { MultiRepoStatsReport } from "../types/git";
import {
  aggregateCommitStats,
  buildDemoStatsReport,
  buildStatsMarkdownReport,
  downloadTextFile,
  exportAuthorSummaryCsv,
  exportCommitsCsv,
  exportRepoSummaryCsv,
  exportStatsHtmlReport,
  formatDateInput,
  HEATMAP_PALETTE_META,
  loadAuthorAliases,
  loadHeatmapPalette,
  saveAuthorAliases,
  saveHeatmapPalette,
  type AuthorAliasRule,
  type FlatStatsCommit,
  type HeatmapMetric,
  type HeatmapPalette,
} from "../utils/commitStats";
import { formatDateTime } from "../utils/roles";
import { AuthorAliasPanel } from "./AuthorAliasPanel";
import { CommitHeatmap, WeekdayHourHeatmap } from "./CommitHeatmap";
import { copyTextToClipboard } from "./ContextMenu";

interface WorkReportModalProps {
  open: boolean;
  repoPaths: string[];
  onClose: () => void;
}

type DatePreset =
  | "today"
  | "yesterday"
  | "week"
  | "month"
  | "last30"
  | "last90"
  | "halfYear"
  | "year"
  | "custom";

type ActiveTab = "overview" | "repos" | "authors" | "report";

function getPresetRange(preset: Exclude<DatePreset, "custom">): {
  sinceDate: string;
  untilDate: string;
} {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === "today") {
    const s = formatDateInput(today);
    return { sinceDate: s, untilDate: s };
  }
  if (preset === "yesterday") {
    const yest = new Date(today);
    yest.setDate(yest.getDate() - 1);
    const s = formatDateInput(yest);
    return { sinceDate: s, untilDate: s };
  }
  if (preset === "week") {
    const start = new Date(today);
    const day = start.getDay();
    const diff = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - diff);
    return {
      sinceDate: formatDateInput(start),
      untilDate: formatDateInput(today),
    };
  }
  if (preset === "month") {
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    return {
      sinceDate: formatDateInput(monthStart),
      untilDate: formatDateInput(today),
    };
  }
  const daysBack =
    preset === "last30"
      ? 29
      : preset === "last90"
      ? 89
      : preset === "halfYear"
      ? 182
      : 364;
  const start = new Date(today);
  start.setDate(start.getDate() - daysBack);
  return {
    sinceDate: formatDateInput(start),
    untilDate: formatDateInput(today),
  };
}

function dateStartUnix(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return Math.floor(Date.now() / 1000) - 86400;
  return Math.floor(new Date(y, m - 1, d, 0, 0, 0).getTime() / 1000);
}

function dateEndUnix(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return Math.floor(Date.now() / 1000);
  return Math.floor(new Date(y, m - 1, d, 23, 59, 59).getTime() / 1000);
}

function formatNumber(n: number): string {
  return n.toLocaleString("zh-CN");
}

export function WorkReportModal({
  open,
  repoPaths,
  onClose,
}: WorkReportModalProps) {
  const pushToast = useRepoStore((s) => s.pushToast);

  const initial = useMemo(() => getPresetRange("last90"), []);
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [preset, setPreset] = useState<DatePreset>("last90");
  const [sinceDate, setSinceDate] = useState(initial.sinceDate);
  const [untilDate, setUntilDate] = useState(initial.untilDate);

  // 后端查询选项（变更时重新拉取）
  const [excludeMerges, setExcludeMerges] = useState(true);
  const [allBranches, setAllBranches] = useState(true);
  const [includeNumstat, setIncludeNumstat] = useState(true);
  const [excludeNoiseFiles, setExcludeNoiseFiles] = useState(true);

  // 前端即时筛选选项（瞬时重算）
  const [authorMode, setAuthorMode] = useState<"self" | "all" | "selected">(
    "all"
  );
  const [selectedAuthors, setSelectedAuthors] = useState<string[]>([]);
  const [customKeyword, setCustomKeyword] = useState("");
  const [filterRepoPath, setFilterRepoPath] = useState<string | null>(null);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [metric, setMetric] = useState<HeatmapMetric>("commits");
  const [palette, setPalette] = useState<HeatmapPalette>(() =>
    loadHeatmapPalette()
  );
  const [includeHashAndAuthor, setIncludeHashAndAuthor] = useState(true);
  const [aliases, setAliases] = useState<AuthorAliasRule[]>(() =>
    loadAuthorAliases()
  );

  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<MultiRepoStatsReport | null>(null);
  const [repoPathsKey, setRepoPathsKey] = useState("");

  const currentRepoPathsKey = useMemo(
    () => repoPaths.join("|"),
    [repoPaths]
  );

  const runFetch = useCallback(
    async (opts?: {
      sDate?: string;
      uDate?: string;
      noMerges?: boolean;
      branchesAll?: boolean;
      withNumstat?: boolean;
      noNoise?: boolean;
    }) => {
      const sDate = opts?.sDate ?? sinceDate;
      const uDate = opts?.uDate ?? untilDate;
      const noMerges = opts?.noMerges ?? excludeMerges;
      const branchesAll = opts?.branchesAll ?? allBranches;
      const withNumstat = opts?.withNumstat ?? includeNumstat;
      const noNoise = opts?.noNoise ?? excludeNoiseFiles;

      if (repoPaths.length === 0) {
        setReport({
          detectedAuthor: "",
          detectedEmail: "",
          numstatIncluded: withNumstat,
          groups: [],
          totalCommits: 0,
        });
        return;
      }

      const realPaths = repoPaths.filter((p) => !p.startsWith("demo://"));
      if (realPaths.length === 0) {
        setReport(buildDemoStatsReport(repoPaths));
        setRepoPathsKey(currentRepoPathsKey);
        return;
      }

      setLoading(true);
      try {
        const res = await api.collectMultiRepoStats(
          realPaths,
          dateStartUnix(sDate),
          dateEndUnix(uDate),
          noMerges,
          branchesAll,
          withNumstat,
          noNoise,
          5000
        );
        setReport(res);
        setRepoPathsKey(currentRepoPathsKey);
      } catch (err) {
        pushToast("error", `汇总跨仓提交统计失败: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [
      repoPaths,
      currentRepoPathsKey,
      sinceDate,
      untilDate,
      excludeMerges,
      allBranches,
      includeNumstat,
      excludeNoiseFiles,
      pushToast,
    ]
  );

  useEffect(() => {
    if (open && (report === null || repoPathsKey !== currentRepoPathsKey)) {
      setSelectedDateKey(null);
      setFilterRepoPath(null);
      void runFetch();
    }
  }, [open, report, repoPathsKey, currentRepoPathsKey, runFetch]);

  const handleAliasChange = (next: AuthorAliasRule[]) => {
    setAliases(next);
    saveAuthorAliases(next);
    pushToast("success", "已更新作者别名归并规则，统计已实时重算");
  };

  const stats = useMemo(() => {
    if (!report) return null;
    return aggregateCommitStats(report, {
      sinceDate,
      untilDate,
      authorFilterMode: authorMode,
      selectedAuthors,
      customKeyword,
      selectedRepoPaths: filterRepoPath ? [filterRepoPath] : [],
      aliases,
      metric,
    });
  }, [
    report,
    sinceDate,
    untilDate,
    authorMode,
    selectedAuthors,
    customKeyword,
    filterRepoPath,
    aliases,
    metric,
  ]);

  const drilldownCommits = useMemo(() => {
    if (!stats) return [];
    if (!selectedDateKey) return stats.commits;
    return stats.commits.filter((c) => c.dateKey === selectedDateKey);
  }, [stats, selectedDateKey]);

  const groupedReportCommits = useMemo(() => {
    const map = new Map<
      string,
      { repoPath: string; repoName: string; currentBranch: string; items: FlatStatsCommit[] }
    >();
    for (const c of drilldownCommits) {
      let g = map.get(c.repoPath);
      if (!g) {
        g = {
          repoPath: c.repoPath,
          repoName: c.repoName,
          currentBranch: c.currentBranch,
          items: [],
        };
        map.set(c.repoPath, g);
      }
      g.items.push(c);
    }
    return Array.from(map.values());
  }, [drilldownCommits]);

  // 成员 × 仓库活跃度矩阵（前 15 人 × 前 10 仓库）
  const matrixData = useMemo(() => {
    if (!stats) return { authors: [], repos: [], maxVal: 0 };
    const repos = stats.byRepo
      .filter((r) => r.commits > 0)
      .slice(0, 10)
      .map((r) => r.repoName);
    const authors = stats.byAuthor.slice(0, 15);
    let maxVal = 0;
    for (const a of authors) {
      for (const rn of repos) {
        const v = a.repoBreakdown[rn] ?? 0;
        if (v > maxVal) maxVal = v;
      }
    }
    return { authors, repos, maxVal };
  }, [stats]);

  if (!open) return null;

  const numstatIncluded = report?.numstatIncluded ?? includeNumstat;
  const rangeTitle =
    sinceDate === untilDate ? sinceDate : `${sinceDate} ~ ${untilDate}`;
  const authorLabel =
    authorMode === "self"
      ? `仅自己${report?.detectedAuthor ? ` (${report.detectedAuthor})` : ""}`
      : authorMode === "selected" && selectedAuthors.length > 0
      ? `指定成员 (${selectedAuthors.join("、")})`
      : "全部成员";

  const handleSelectPreset = (nextPreset: Exclude<DatePreset, "custom">) => {
    const range = getPresetRange(nextPreset);
    setPreset(nextPreset);
    setSinceDate(range.sinceDate);
    setUntilDate(range.untilDate);
    setSelectedDateKey(null);
    void runFetch({ sDate: range.sinceDate, uDate: range.untilDate });
  };

  const toggleAuthorPick = (name: string) => {
    setAuthorMode("selected");
    setSelectedAuthors((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const buildPlainDailyReport = (): string => {
    if (groupedReportCommits.length === 0) return "";
    const lines: string[] = [];
    lines.push(
      `工作提交汇总（${selectedDateKey ?? rangeTitle} · ${authorLabel}）`
    );
    lines.push("");
    groupedReportCommits.forEach((g, idx) => {
      lines.push(`${idx + 1}. 【${g.repoName}】（${g.items.length} 条）`);
      for (const c of g.items) {
        const suffix = includeHashAndAuthor
          ? ` [${c.shortHash} · ${c.canonicalAuthor}]`
          : "";
        lines.push(`   - ${c.subject}${suffix}`);
      }
      lines.push("");
    });
    return lines.join("\n").trim();
  };

  const handleCopyMarkdown = () => {
    if (!stats || stats.commits.length === 0) return;
    const md = buildStatsMarkdownReport(stats, {
      rangeTitle: selectedDateKey ?? rangeTitle,
      authorLabel,
      numstatIncluded,
      includeDetails: true,
      includeHashAndAuthor,
    });
    void copyTextToClipboard(md, "已复制 Markdown 统计报告到剪贴板");
  };

  const handleDownloadMarkdown = async () => {
    if (!stats || stats.commits.length === 0) return;
    const md = buildStatsMarkdownReport(stats, {
      rangeTitle: selectedDateKey ?? rangeTitle,
      authorLabel,
      numstatIncluded,
      includeDetails: true,
      includeHashAndAuthor,
    });
    try {
      const savedPath = await downloadTextFile(
        md,
        `gbs-commit-report-${rangeTitle.replace(/\s+/g, "_")}.md`,
        "text/markdown;charset=utf-8",
        "Markdown 文档",
        ["md"]
      );
      if (savedPath) {
        pushToast("success", `已保存 Markdown 报告：${savedPath}`);
      }
    } catch (err) {
      pushToast("error", `导出失败：${String(err)}`);
    }
  };

  const handleExportCsv = async (kind: "details" | "repo" | "author") => {
    if (!stats) return;
    try {
      let savedPath: string | null = null;
      if (kind === "details") {
        savedPath = await exportCommitsCsv(stats, rangeTitle, numstatIncluded);
      } else if (kind === "repo") {
        savedPath = await exportRepoSummaryCsv(stats, rangeTitle, numstatIncluded);
      } else {
        savedPath = await exportAuthorSummaryCsv(stats, rangeTitle, numstatIncluded);
      }
      if (savedPath) {
        pushToast("success", `已导出 CSV：${savedPath}`);
      }
    } catch (err) {
      pushToast("error", `导出 CSV 失败：${String(err)}`);
    }
  };

  const truncatedRepos = stats?.byRepo.filter((r) => r.truncated) ?? [];
  const erroredRepos = stats?.byRepo.filter((r) => r.error) ?? [];
  const barGradientClass =
    palette === "flame"
      ? "from-amber-400 via-orange-500 to-red-500"
      : palette === "blue"
      ? "from-sky-400 via-blue-500 to-blue-600"
      : "from-emerald-400 via-emerald-500 to-green-600";

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-6xl h-[90vh] flex flex-col rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden">
        {/* 头部：第一行标题 + 固定右上角关闭；第二行 Tab 导航 */}
        <div className="px-5 py-3 border-b border-[#1E2636] space-y-2.5 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="truncate">提交统计 · 代码热力图与报表中心</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                已加载 {repoPaths.length} 个仓库；支持自己/成员多维筛选、作者别名归并、热力图下钻与 CSV / Markdown 报表导出。
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[#1E2636] text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
              title="关闭 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center p-0.5 rounded-lg bg-[#0B0E14] border border-[#1E2636] text-xs">
              {(
                [
                  ["overview", "统计总览", Flame],
                  ["repos", "项目统计", FolderGit2],
                  ["authors", "成员统计", Users],
                  ["report", "日报 / 明细", FileText],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md cursor-pointer transition-colors ${
                    activeTab === key
                      ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-medium"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 筛选控制栏 */}
        <div className="px-5 py-2.5 border-b border-[#1E2636] bg-[#0F141D] space-y-2 text-xs shrink-0">
          {/* 第一行：时间范围 + 刷新 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-cyan-400 mr-0.5" />
              {(
                [
                  ["today", "今天"],
                  ["yesterday", "昨天"],
                  ["week", "本周"],
                  ["month", "本月"],
                  ["last30", "近 30 天"],
                  ["last90", "近 90 天"],
                  ["halfYear", "近半年"],
                  ["year", "近 1 年"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectPreset(key)}
                  className={`px-2 py-1 rounded-md cursor-pointer ${
                    preset === key
                      ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-medium"
                      : "bg-[#161D2B] text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {label}
                </button>
              ))}

              <div className="flex items-center gap-1 pl-1">
                <input
                  type="date"
                  value={sinceDate}
                  onChange={(e) => {
                    setPreset("custom");
                    setSinceDate(e.target.value);
                  }}
                  className="rounded-md bg-[#0B0E14] border border-[#243044] px-1.5 py-0.5 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                />
                <span className="text-slate-500">至</span>
                <input
                  type="date"
                  value={untilDate}
                  onChange={(e) => {
                    setPreset("custom");
                    setUntilDate(e.target.value);
                  }}
                  className="rounded-md bg-[#0B0E14] border border-[#243044] px-1.5 py-0.5 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void runFetch()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-300 cursor-pointer shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>重新扫描</span>
            </button>
          </div>

          {/* 第二行：成员/仓库/关键字即时筛选 + 统计口径 */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-emerald-400" />
              <button
                type="button"
                onClick={() => setAuthorMode("all")}
                className={`px-2 py-0.5 rounded-md cursor-pointer ${
                  authorMode === "all"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                全部成员
              </button>
              <button
                type="button"
                onClick={() => setAuthorMode("self")}
                className={`px-2 py-0.5 rounded-md cursor-pointer ${
                  authorMode === "self"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                仅自己{report?.detectedAuthor ? ` (${report.detectedAuthor})` : ""}
              </button>
              <button
                type="button"
                onClick={() => setAuthorMode("selected")}
                className={`px-2 py-0.5 rounded-md cursor-pointer ${
                  authorMode === "selected"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                多选成员
                {selectedAuthors.length > 0 ? ` (${selectedAuthors.length})` : ""}
              </button>

              {filterRepoPath && (
                <button
                  type="button"
                  onClick={() => setFilterRepoPath(null)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-200 border border-cyan-500/35 text-[11px] cursor-pointer"
                  title="点击清除仓库筛选"
                >
                  <FolderGit2 className="w-3 h-3" />
                  <span>
                    {stats?.byRepo.find((r) => r.repoPath === filterRepoPath)
                      ?.repoName ?? "已选仓库"}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              )}

              <div className="relative">
                <Search className="w-3 h-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={customKeyword}
                  onChange={(e) => setCustomKeyword(e.target.value)}
                  placeholder="搜成员/邮箱/提交关键字"
                  className="w-44 rounded-md bg-[#0B0E14] border border-[#243044] pl-6 pr-2 py-0.5 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-300">
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeMerges}
                  onChange={(e) => {
                    setExcludeMerges(e.target.checked);
                    void runFetch({ noMerges: e.target.checked });
                  }}
                  className="accent-cyan-500"
                />
                <span>排除 Merge</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allBranches}
                  onChange={(e) => {
                    setAllBranches(e.target.checked);
                    void runFetch({ branchesAll: e.target.checked });
                  }}
                  className="accent-cyan-500"
                />
                <span>全部分支</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeNumstat}
                  onChange={(e) => {
                    setIncludeNumstat(e.target.checked);
                    void runFetch({ withNumstat: e.target.checked });
                  }}
                  className="accent-cyan-500"
                />
                <span>统计增删行</span>
              </label>
              {includeNumstat && (
                <label
                  className="flex items-center gap-1 cursor-pointer"
                  title="自动排除 package-lock.json、pnpm-lock.yaml、Cargo.lock、dist/、*.min.js 等噪音文件"
                >
                  <input
                    type="checkbox"
                    checked={excludeNoiseFiles}
                    onChange={(e) => {
                      setExcludeNoiseFiles(e.target.checked);
                      void runFetch({ noNoise: e.target.checked });
                    }}
                    className="accent-cyan-500"
                  />
                  <span>排除锁文件/产物</span>
                </label>
              )}
            </div>
          </div>

          {/* 多选成员标签条 */}
          {authorMode === "selected" && stats && stats.allAuthors.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[10px] text-slate-500 mr-1">点击选择：</span>
              {stats.allAuthors.slice(0, 24).map((name) => {
                const picked = selectedAuthors.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => toggleAuthorPick(name)}
                    className={`px-2 py-0.5 rounded-full text-[10px] cursor-pointer border transition-colors ${
                      picked
                        ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/45"
                        : "bg-[#161D2B] text-slate-400 border-[#232D42] hover:text-slate-200"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
              {selectedAuthors.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedAuthors([])}
                  className="text-[10px] text-slate-400 underline hover:text-slate-200 ml-1 cursor-pointer"
                >
                  清空
                </button>
              )}
            </div>
          )}
        </div>

        {/* 主体内容区 */}
        <div className="flex-1 min-h-0 overflow-auto p-5 space-y-4 text-xs">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              <span>正在并发扫描 {repoPaths.length} 个仓库的提交与代码变更统计...</span>
              <span className="text-[11px] text-slate-500">
                如仓库较大且范围跨度长，可先取消「统计增删行」以获得秒级响应
              </span>
            </div>
          ) : !stats ? null : (
            <>
              {/* 截断或异常提示 */}
              {(truncatedRepos.length > 0 || erroredRepos.length > 0) && (
                <div className="p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200 space-y-1">
                  {truncatedRepos.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        以下仓库超出单仓 5,000 条统计上限，结果已按最新提交截断：
                        {truncatedRepos.map((r) => r.repoName).join("、")}
                      </span>
                    </div>
                  )}
                  {erroredRepos.map((r) => (
                    <div key={r.repoPath} className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {r.repoName}：{r.error}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* ========== Tab 1：统计总览 + 热力图 ========== */}
              {activeTab === "overview" && (
                <div className="space-y-4">
                  {/* KPI 卡片组 */}
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3">
                      <div className="text-[10px] text-slate-400">累计提交</div>
                      <div className="text-lg font-bold font-mono-code text-cyan-300 mt-1">
                        {formatNumber(stats.summary.totalCommits)}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        峰值 {stats.summary.peakDayCommits} 次/日
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3">
                      <div className="text-[10px] text-slate-400">活跃仓库</div>
                      <div className="text-lg font-bold font-mono-code text-slate-100 mt-1">
                        {stats.summary.activeRepos}
                        <span className="text-xs text-slate-500 font-normal">
                          {" "}
                          / {stats.byRepo.length}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {authorLabel}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3">
                      <div className="text-[10px] text-slate-400">参与成员</div>
                      <div className="text-lg font-bold font-mono-code text-sky-300 mt-1">
                        {stats.summary.activeAuthors}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        归并后口径
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3">
                      <div className="text-[10px] text-slate-400">活跃天数</div>
                      <div className="text-lg font-bold font-mono-code text-emerald-300 mt-1">
                        {stats.summary.activeDays}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        最长连续 {stats.summary.longestStreak} 天 · 当前{" "}
                        {stats.summary.currentStreak} 天
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3">
                      <div className="text-[10px] text-slate-400">
                        新增 / 删除行
                      </div>
                      <div className="text-sm font-bold font-mono-code mt-1.5 flex items-center gap-1.5">
                        {numstatIncluded ? (
                          <>
                            <span className="text-emerald-400">
                              +{formatNumber(stats.summary.totalAdditions)}
                            </span>
                            <span className="text-slate-600">/</span>
                            <span className="text-rose-400">
                              -{formatNumber(stats.summary.totalDeletions)}
                            </span>
                          </>
                        ) : (
                          <span className="text-slate-500 font-normal text-xs">
                            未开启统计
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-1">
                        {numstatIncluded
                          ? `净增 ${stats.summary.netLines >= 0 ? "+" : ""}${formatNumber(stats.summary.netLines)} 行`
                          : "勾选「统计增删行」启用"}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3">
                      <div className="text-[10px] text-slate-400">
                        改动文件 / 均值
                      </div>
                      <div className="text-lg font-bold font-mono-code text-amber-300 mt-1">
                        {numstatIncluded
                          ? formatNumber(stats.summary.totalFilesChanged)
                          : "-"}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {numstatIncluded
                          ? `约 ${stats.summary.avgLinesPerCommit} 行/提交`
                          : "需开启增删行统计"}
                      </div>
                    </div>
                  </div>

                  {/* 代码热力图 */}
                  <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-slate-200 flex items-center gap-2">
                        <Flame className="w-4 h-4 text-emerald-400" />
                        <span>跨仓代码贡献热力图</span>
                        <span className="text-[11px] font-normal text-slate-500">
                          {rangeTitle}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {/* 3 色同阶色盘切换 */}
                        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-[#121721] border border-[#1E2636] text-[10px]">
                          {(["green", "blue", "flame"] as const).map((pk) => {
                            const meta = HEATMAP_PALETTE_META[pk];
                            const active = palette === pk;
                            return (
                              <button
                                key={pk}
                                type="button"
                                onClick={() => {
                                  setPalette(pk);
                                  saveHeatmapPalette(pk);
                                }}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                  active
                                    ? "bg-[#192438] text-slate-100 font-medium"
                                    : "text-slate-400 hover:text-slate-200"
                                }`}
                                title={`切换为${meta.label}同色阶`}
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full inline-block"
                                  style={{ backgroundColor: meta.dotColor }}
                                />
                                <span>{meta.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center p-0.5 rounded-lg bg-[#121721] border border-[#1E2636] text-[11px]">
                          <button
                            type="button"
                            onClick={() => setMetric("commits")}
                            className={`px-2.5 py-0.5 rounded cursor-pointer ${
                              metric === "commits"
                                ? "bg-emerald-500/20 text-emerald-200 font-medium"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            按提交次数
                          </button>
                          <button
                            type="button"
                            disabled={!numstatIncluded}
                            onClick={() => setMetric("lines")}
                            className={`px-2.5 py-0.5 rounded cursor-pointer disabled:opacity-40 ${
                              metric === "lines"
                                ? "bg-emerald-500/20 text-emerald-200 font-medium"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            按改动行数
                          </button>
                        </div>
                      </div>
                    </div>

                    <CommitHeatmap
                      weeks={stats.heatmapWeeks}
                      monthLabels={stats.monthLabels}
                      metric={metric}
                      palette={palette}
                      selectedDateKey={selectedDateKey}
                      onSelectDate={(key) => setSelectedDateKey(key)}
                      numstatIncluded={numstatIncluded}
                    />
                  </div>

                  {/* 点击某一天后的当日跨仓下钻明细 */}
                  {selectedDateKey && (
                    <div className="rounded-xl border border-cyan-500/35 bg-[#0B0E14] overflow-hidden">
                      <div className="px-4 py-2.5 bg-cyan-500/10 border-b border-cyan-500/25 flex items-center justify-between">
                        <span className="font-semibold text-cyan-200">
                          {selectedDateKey} 当日跨仓提交（{drilldownCommits.length} 条）
                        </span>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setActiveTab("report")}
                            className="text-cyan-300 hover:underline cursor-pointer"
                          >
                            切至日报视图
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedDateKey(null)}
                            className="text-slate-400 hover:text-slate-200 cursor-pointer"
                          >
                            清除
                          </button>
                        </div>
                      </div>
                      {drilldownCommits.length === 0 ? (
                        <div className="p-6 text-center text-slate-500">
                          当日无符合筛选条件的提交
                        </div>
                      ) : (
                        <div className="divide-y divide-[#161D2B] max-h-56 overflow-auto">
                          {drilldownCommits.map((c) => (
                            <div
                              key={`${c.repoPath}-${c.hash}`}
                              className="px-4 py-2 flex items-center justify-between gap-3 hover:bg-[#121721]/60"
                            >
                              <div className="min-w-0 flex-1 flex items-center gap-2">
                                <span className="px-1.5 py-0.5 rounded bg-[#161D2B] border border-[#232D42] text-[10px] text-cyan-300 shrink-0">
                                  {c.repoName}
                                </span>
                                <span className="text-slate-200 truncate">
                                  {c.subject}
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5 text-[11px] text-slate-400 shrink-0">
                                <span>{c.canonicalAuthor}</span>
                                {numstatIncluded && (
                                  <span className="font-mono-code text-[10px]">
                                    <span className="text-emerald-400">
                                      +{c.additions}
                                    </span>
                                    /
                                    <span className="text-rose-400">
                                      -{c.deletions}
                                    </span>
                                  </span>
                                )}
                                <span className="font-mono-code text-cyan-300/90">
                                  {c.shortHash}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 下排双栏：提交类型分布 + 活跃时段热力图 */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3">
                      <div className="font-semibold text-slate-200 flex items-center gap-2">
                        <BarChart3 className="w-4 h-4 text-sky-400" />
                        <span>提交类型分布</span>
                      </div>
                      {stats.byType.length === 0 ? (
                        <div className="py-6 text-center text-slate-500">
                          暂无数据
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {stats.byType.slice(0, 8).map((t) => (
                            <div key={t.type} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-300">{t.label}</span>
                                <span className="font-mono-code text-slate-400">
                                  {t.commits} 次 · {t.sharePct.toFixed(1)}%
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-[#161D2B] overflow-hidden">
                                <div
                                  className={`h-full rounded-full bg-gradient-to-r ${barGradientClass}`}
                                  style={{
                                    width: `${Math.max(2, t.sharePct)}%`,
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3">
                      <div className="font-semibold text-slate-200 flex items-center gap-2">
                        <Activity className="w-4 h-4 text-cyan-400" />
                        <span>活跃时段分布（星期 × 小时）</span>
                      </div>
                      {stats.summary.totalCommits === 0 ? (
                        <div className="py-6 text-center text-slate-500">
                          暂无数据
                        </div>
                      ) : (
                        <WeekdayHourHeatmap
                          matrix={stats.weekdayHourMatrix}
                          maxCount={stats.maxWeekdayHourCount}
                          palette={palette}
                        />
                      )}
                      <p className="text-[10px] text-slate-500">
                        仅用于复盘团队/个人开发节奏，排除噪音后更准确；请勿将提交次数直接等同于绩效。
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* ========== Tab 2：项目统计 ========== */}
              {activeTab === "repos" && (
                <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1E2636] bg-[#121721] text-slate-400">
                        <th className="py-2.5 px-4 font-medium">项目仓库</th>
                        <th className="py-2.5 px-3 font-medium text-right">
                          提交数
                        </th>
                        <th className="py-2.5 px-3 font-medium w-40">占比</th>
                        <th className="py-2.5 px-3 font-medium text-right">
                          活跃天数
                        </th>
                        <th className="py-2.5 px-3 font-medium text-right">
                          人数
                        </th>
                        {numstatIncluded && (
                          <th className="py-2.5 px-3 font-medium text-right">
                            增 / 删行
                          </th>
                        )}
                        <th className="py-2.5 px-3 font-medium">主要贡献者</th>
                        <th className="py-2.5 px-4 font-medium text-right">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#161D2B]">
                      {stats.byRepo.map((r) => (
                        <tr
                          key={r.repoPath}
                          className="hover:bg-[#161D2B]/70 transition-colors"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                              <FolderGit2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              <span>{r.repoName}</span>
                            </div>
                            {r.currentBranch && (
                              <div className="text-[10px] font-mono-code text-slate-500 mt-0.5 pl-5">
                                {r.currentBranch}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-code font-semibold text-cyan-300">
                            {formatNumber(r.commits)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 rounded-full bg-[#161D2B] overflow-hidden">
                                <div
                                  className={`h-full rounded-full bg-gradient-to-r ${barGradientClass}`}
                                  style={{
                                    width: `${Math.min(100, r.sharePct)}%`,
                                  }}
                                />
                              </div>
                              <span className="font-mono-code text-[10px] text-slate-400 w-10 text-right">
                                {r.sharePct.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-code text-slate-300">
                            {r.activeDays}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-code text-slate-300">
                            {r.authorCount}
                          </td>
                          {numstatIncluded && (
                            <td className="py-2.5 px-3 text-right font-mono-code text-[11px]">
                              <span className="text-emerald-400">
                                +{formatNumber(r.additions)}
                              </span>
                              <span className="text-slate-600 mx-1">/</span>
                              <span className="text-rose-400">
                                -{formatNumber(r.deletions)}
                              </span>
                            </td>
                          )}
                          <td className="py-2.5 px-3 text-[11px] text-slate-300">
                            {r.topAuthors.length > 0
                              ? r.topAuthors
                                  .map((a) => `${a.name}(${a.commits})`)
                                  .join("、")
                              : "-"}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setFilterRepoPath(r.repoPath);
                                setActiveTab("overview");
                              }}
                              className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                            >
                              看热力图
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* ========== Tab 3：成员统计 + 矩阵 + 别名归并 ========== */}
              {activeTab === "authors" && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#1E2636] bg-[#121721] text-slate-400">
                          <th className="py-2.5 px-4 font-medium">成员</th>
                          <th className="py-2.5 px-3 font-medium text-right">
                            提交数
                          </th>
                          <th className="py-2.5 px-3 font-medium w-36">占比</th>
                          <th className="py-2.5 px-3 font-medium text-right">
                            仓库数
                          </th>
                          <th className="py-2.5 px-3 font-medium text-right">
                            活跃天数
                          </th>
                          {numstatIncluded && (
                            <th className="py-2.5 px-3 font-medium text-right">
                              增 / 删行
                            </th>
                          )}
                          <th className="py-2.5 px-3 font-medium">最近提交</th>
                          <th className="py-2.5 px-4 font-medium text-right">
                            操作
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#161D2B]">
                        {stats.byAuthor.map((a) => (
                          <tr
                            key={a.name}
                            className="hover:bg-[#161D2B]/70 transition-colors"
                          >
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-100">
                                {a.name}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate max-w-[220px]">
                                {a.emails.join(", ") || a.aliases.join(", ")}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-code font-semibold text-emerald-300">
                              {formatNumber(a.commits)}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 rounded-full bg-[#161D2B] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full bg-gradient-to-r ${barGradientClass}`}
                                    style={{
                                      width: `${Math.min(100, a.sharePct)}%`,
                                    }}
                                  />
                                </div>
                                <span className="font-mono-code text-[10px] text-slate-400 w-10 text-right">
                                  {a.sharePct.toFixed(1)}%
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-code text-slate-300">
                              {a.repoCount}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-code text-slate-300">
                              {a.activeDays}
                            </td>
                            {numstatIncluded && (
                              <td className="py-2.5 px-3 text-right font-mono-code text-[11px]">
                                <span className="text-emerald-400">
                                  +{formatNumber(a.additions)}
                                </span>
                                <span className="text-slate-600 mx-1">/</span>
                                <span className="text-rose-400">
                                  -{formatNumber(a.deletions)}
                                </span>
                              </td>
                            )}
                            <td className="py-2.5 px-3 text-[11px] font-mono-code text-slate-400">
                              {a.lastTimestamp > 0
                                ? formatDateTime(a.lastTimestamp)
                                : "-"}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setAuthorMode("selected");
                                  setSelectedAuthors([a.name]);
                                  setActiveTab("overview");
                                }}
                                className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                              >
                                只看TA
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 成员 × 仓库活跃度矩阵 */}
                  {matrixData.authors.length > 0 &&
                    matrixData.repos.length > 1 && (
                      <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-2.5 overflow-x-auto">
                        <div className="font-semibold text-slate-200">
                          成员 × 项目仓库活跃度矩阵
                          <span className="text-[11px] font-normal text-slate-500 ml-2">
                            快速了解谁近期最熟悉哪个项目模块（便于 Review / 交接）
                          </span>
                        </div>
                        <table className="w-full text-center border-collapse text-[11px]">
                          <thead>
                            <tr className="text-slate-400">
                              <th className="py-1.5 px-2 text-left font-medium">
                                成员
                              </th>
                              {matrixData.repos.map((rn) => (
                                <th
                                  key={rn}
                                  className="py-1.5 px-2 font-medium max-w-[110px] truncate"
                                  title={rn}
                                >
                                  {rn}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#161D2B]">
                            {matrixData.authors.map((a) => (
                              <tr key={a.name}>
                                <td className="py-1.5 px-2 text-left text-slate-200 font-medium whitespace-nowrap">
                                  {a.name}
                                </td>
                                {matrixData.repos.map((rn) => {
                                  const val = a.repoBreakdown[rn] ?? 0;
                                  const ratio =
                                    matrixData.maxVal > 0
                                      ? val / matrixData.maxVal
                                      : 0;
                                  const bg =
                                    val === 0
                                      ? "bg-transparent text-slate-600"
                                      : ratio <= 0.25
                                      ? "bg-emerald-500/15 text-emerald-300"
                                      : ratio <= 0.6
                                      ? "bg-emerald-500/30 text-emerald-200"
                                      : "bg-cyan-500/30 text-cyan-200 font-semibold";
                                  return (
                                    <td key={rn} className="p-1">
                                      <div
                                        className={`rounded py-1 font-mono-code ${bg}`}
                                      >
                                        {val > 0 ? val : "·"}
                                      </div>
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                  {/* 作者别名归并配置 */}
                  <AuthorAliasPanel
                    rules={aliases}
                    onChange={handleAliasChange}
                    availableAuthors={stats.allAuthors}
                  />
                </div>
              )}

              {/* ========== Tab 4：日报与明细 ========== */}
              {activeTab === "report" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 px-1">
                    <span>
                      当前共{" "}
                      <strong className="text-cyan-300">
                        {groupedReportCommits.length}
                      </strong>{" "}
                      个仓库，
                      <strong className="text-emerald-300">
                        {drilldownCommits.length}
                      </strong>{" "}
                      条提交
                      {selectedDateKey && (
                        <span className="ml-2 text-cyan-300">
                          （已筛选日期：{selectedDateKey}）
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-3">
                      {selectedDateKey && (
                        <button
                          type="button"
                          onClick={() => setSelectedDateKey(null)}
                          className="text-cyan-300 hover:underline cursor-pointer"
                        >
                          查看全部日期
                        </button>
                      )}
                      <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                        <input
                          type="checkbox"
                          checked={includeHashAndAuthor}
                          onChange={(e) =>
                            setIncludeHashAndAuthor(e.target.checked)
                          }
                          className="accent-cyan-500"
                        />
                        <span>日报附带 Hash / 作者</span>
                      </label>
                    </div>
                  </div>

                  {groupedReportCommits.length === 0 ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
                      <FileText className="w-8 h-8 text-slate-600" />
                      <span>当前筛选条件下暂无提交记录</span>
                    </div>
                  ) : (
                    groupedReportCommits.map((g) => (
                      <div
                        key={g.repoPath}
                        className="rounded-xl border border-[#1E2636] bg-[#0B0E14] overflow-hidden"
                      >
                        <div className="px-3.5 py-2.5 bg-[#121721] border-b border-[#1E2636] flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FolderGit2 className="w-4 h-4 text-cyan-400 shrink-0" />
                            <span className="font-semibold text-slate-100 truncate">
                              {g.repoName}
                            </span>
                            {g.currentBranch && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#161D2B] border border-[#232D42] font-mono-code text-[10px] text-slate-400">
                                <GitBranch className="w-2.5 h-2.5" />
                                <span>{g.currentBranch}</span>
                              </span>
                            )}
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono-code text-[10px] shrink-0">
                            {g.items.length} 条
                          </span>
                        </div>

                        <div className="divide-y divide-[#151B26]">
                          {g.items.slice(0, 200).map((c) => (
                            <div
                              key={c.hash}
                              className="px-3.5 py-2 flex items-start justify-between gap-3 hover:bg-[#121721]/60"
                            >
                              <div className="min-w-0 flex-1 text-slate-200 break-words">
                                {c.subject}
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-slate-400">
                                <span>{c.canonicalAuthor}</span>
                                {numstatIncluded && (
                                  <span className="font-mono-code text-[10px]">
                                    <span className="text-emerald-400">
                                      +{c.additions}
                                    </span>
                                    /
                                    <span className="text-rose-400">
                                      -{c.deletions}
                                    </span>
                                  </span>
                                )}
                                <span className="font-mono-code text-slate-500">
                                  {formatDateTime(c.timestamp)}
                                </span>
                                <span className="font-mono-code text-cyan-300/90">
                                  {c.shortHash}
                                </span>
                              </div>
                            </div>
                          ))}
                          {g.items.length > 200 && (
                            <div className="px-3.5 py-2 text-center text-[11px] text-slate-500">
                              仅预览最新 200 条；导出 CSV / Markdown 将包含全部{" "}
                              {g.items.length} 条。
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* 底部导出栏 */}
        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 mr-1">导出报表：</span>
            <button
              type="button"
              disabled={!stats || stats.commits.length === 0}
              onClick={() => void handleExportCsv("details")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-200 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span>明细 CSV</span>
            </button>
            <button
              type="button"
              disabled={!stats || stats.byRepo.length === 0}
              onClick={() => void handleExportCsv("repo")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-200 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-400" />
              <span>项目汇总 CSV</span>
            </button>
            <button
              type="button"
              disabled={!stats || stats.byAuthor.length === 0}
              onClick={() => void handleExportCsv("author")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-200 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
              <span>成员汇总 CSV</span>
            </button>
            <button
              type="button"
              disabled={!stats || stats.commits.length === 0}
              onClick={() => void handleDownloadMarkdown()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>下载 Markdown</span>
            </button>
            <button
              type="button"
              disabled={!stats || stats.commits.length === 0}
              onClick={() => {
                if (!stats) return;
                void exportStatsHtmlReport(stats, {
                  rangeTitle,
                  authorLabel,
                  numstatIncluded,
                  metric,
                  palette,
                })
                  .then((savedPath) => {
                    if (savedPath) {
                      pushToast("success", `已保存 HTML 报告：${savedPath}`);
                    }
                  })
                  .catch((err) => {
                    pushToast("error", `导出 HTML 失败：${String(err)}`);
                  });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-cyan-500/35 text-cyan-200 cursor-pointer"
              title="导出自包含可打印 HTML 单页报告（含热力图、分布图与明细，支持 Ctrl+P 另存 PDF）"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>导出 HTML / PDF</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={groupedReportCommits.length === 0}
              onClick={() =>
                void copyTextToClipboard(
                  buildPlainDailyReport(),
                  "已复制纯文本日报到剪贴板"
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-200 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-sky-400" />
              <span>复制纯文本</span>
            </button>
            <button
              type="button"
              disabled={!stats || stats.commits.length === 0}
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>复制 Markdown 报告</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
