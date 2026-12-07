import {
  AlertCircle,
  Calendar,
  Copy,
  FileText,
  FolderGit2,
  GitBranch,
  Loader2,
  RefreshCw,
  User,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { MultiRepoCommitReport } from "../types/git";
import { formatDateTime } from "../utils/roles";
import { copyTextToClipboard } from "./ContextMenu";

interface WorkReportModalProps {
  open: boolean;
  repoPaths: string[];
  onClose: () => void;
}

type DatePreset = "today" | "yesterday" | "last3" | "week" | "month" | "custom";

function toDateInputValue(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getPresetRange(preset: Exclude<DatePreset, "custom">): {
  sinceDate: string;
  untilDate: string;
} {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === "today") {
    const s = toDateInputValue(today);
    return { sinceDate: s, untilDate: s };
  }
  if (preset === "yesterday") {
    const yest = new Date(today);
    yest.setDate(yest.getDate() - 1);
    const s = toDateInputValue(yest);
    return { sinceDate: s, untilDate: s };
  }
  if (preset === "last3") {
    const start = new Date(today);
    start.setDate(start.getDate() - 2);
    return { sinceDate: toDateInputValue(start), untilDate: toDateInputValue(today) };
  }
  if (preset === "week") {
    const start = new Date(today);
    const day = start.getDay();
    const diff = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - diff);
    return { sinceDate: toDateInputValue(start), untilDate: toDateInputValue(today) };
  }
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  return {
    sinceDate: toDateInputValue(monthStart),
    untilDate: toDateInputValue(today),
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

export function WorkReportModal({
  open,
  repoPaths,
  onClose,
}: WorkReportModalProps) {
  const pushToast = useRepoStore((s) => s.pushToast);

  const initial = useMemo(() => getPresetRange("today"), []);
  const [preset, setPreset] = useState<DatePreset>("today");
  const [sinceDate, setSinceDate] = useState(initial.sinceDate);
  const [untilDate, setUntilDate] = useState(initial.untilDate);

  const [authorMode, setAuthorMode] = useState<"self" | "all" | "custom">("self");
  const [customAuthor, setCustomAuthor] = useState("");
  const [detectedAuthor, setDetectedAuthor] = useState("");
  const [excludeMerges, setExcludeMerges] = useState(true);
  const [allBranches, setAllBranches] = useState(true);
  const [includeHashAndAuthor, setIncludeHashAndAuthor] = useState(false);

  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<MultiRepoCommitReport | null>(null);

  const runCollect = useCallback(
    async (opts?: {
      mode?: "self" | "all" | "custom";
      custom?: string;
      knownSelf?: string;
      sDate?: string;
      uDate?: string;
      noMerges?: boolean;
      branchesAll?: boolean;
    }) => {
      if (repoPaths.length === 0) {
        setReport({ detectedAuthor: "", groups: [], totalCommits: 0 });
        return;
      }

      const activeMode = opts?.mode ?? authorMode;
      const activeCustom = opts?.custom ?? customAuthor;
      const activeSelf = opts?.knownSelf ?? detectedAuthor;
      const sDate = opts?.sDate ?? sinceDate;
      const uDate = opts?.uDate ?? untilDate;
      const noMerges = opts?.noMerges ?? excludeMerges;
      const branchesAll = opts?.branchesAll ?? allBranches;

      const realPaths = repoPaths.filter((p) => !p.startsWith("demo://"));
      if (realPaths.length === 0) {
        const now = Math.floor(Date.now() / 1000);
        setDetectedAuthor("王强");
        setReport({
          detectedAuthor: "王强",
          totalCommits: 2,
          groups: [
            {
              repoPath: repoPaths[0],
              repoName: "enterprise-saas-platform",
              currentBranch: "feat/ERP-204-invoice-export",
              error: null,
              commits: [
                {
                  hash: "7bc12d9881aabbcc",
                  shortHash: "7bc12d9",
                  subject: "feat(invoice): 完善异步导出分页校验与异常提示",
                  author: "王强",
                  email: "wangqiang@company.com",
                  timestamp: now - 1800,
                  refs: "HEAD -> feat/ERP-204-invoice-export",
                },
                {
                  hash: "c0941fa9a812bc4d",
                  shortHash: "c0941fa",
                  subject: "fix(auth): 修复多租户刷新 token 越权校验",
                  author: "王强",
                  email: "wangqiang@company.com",
                  timestamp: now - 5400,
                  refs: "hotfix/fix-auth-token-leak",
                },
              ],
            },
          ],
        });
        return;
      }

      setLoading(true);
      try {
        let authorQuery: string | null = null;
        if (activeMode === "custom") {
          authorQuery = activeCustom.trim() || null;
        } else if (activeMode === "self" && activeSelf) {
          authorQuery = activeSelf;
        }

        let res = await api.collectMultiRepoCommits(
          realPaths,
          authorQuery,
          dateStartUnix(sDate),
          dateEndUnix(uDate),
          noMerges,
          branchesAll
        );

        // 首次进入 "self" 模式时若预先不知道 git user.name，拿到 detectedAuthor 后立即按本人二次过滤
        if (
          activeMode === "self" &&
          !activeSelf &&
          res.detectedAuthor.trim().length > 0
        ) {
          setDetectedAuthor(res.detectedAuthor.trim());
          res = await api.collectMultiRepoCommits(
            realPaths,
            res.detectedAuthor.trim(),
            dateStartUnix(sDate),
            dateEndUnix(uDate),
            noMerges,
            branchesAll
          );
        } else if (res.detectedAuthor.trim()) {
          setDetectedAuthor(res.detectedAuthor.trim());
        }

        setReport(res);
      } catch (err) {
        pushToast("error", `汇总跨仓提交失败: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [
      repoPaths,
      authorMode,
      customAuthor,
      detectedAuthor,
      sinceDate,
      untilDate,
      excludeMerges,
      allBranches,
      pushToast,
    ]
  );

  useEffect(() => {
    if (open) {
      void runCollect();
    }
  }, [open, runCollect]);

  const activeGroups = useMemo(
    () => (report?.groups ?? []).filter((g) => g.commits.length > 0),
    [report]
  );

  if (!open) return null;

  const handleSelectPreset = (nextPreset: Exclude<DatePreset, "custom">) => {
    const range = getPresetRange(nextPreset);
    setPreset(nextPreset);
    setSinceDate(range.sinceDate);
    setUntilDate(range.untilDate);
    void runCollect({ sDate: range.sinceDate, uDate: range.untilDate });
  };

  const rangeTitle =
    sinceDate === untilDate ? sinceDate : `${sinceDate} ~ ${untilDate}`;

  const buildReportText = (format: "markdown" | "plain"): string => {
    if (activeGroups.length === 0) return "";
    const lines: string[] = [];
    if (format === "markdown") {
      lines.push(`### 工作提交汇总（${rangeTitle}）`);
      lines.push("");
      for (const g of activeGroups) {
        lines.push(`#### ${g.repoName}（${g.commits.length} 条提交）`);
        for (const c of g.commits) {
          const suffix = includeHashAndAuthor
            ? ` \`${c.shortHash}\` (${c.author})`
            : "";
          lines.push(`- ${c.subject}${suffix}`);
        }
        lines.push("");
      }
    } else {
      lines.push(`工作提交汇总（${rangeTitle}）`);
      lines.push("");
      activeGroups.forEach((g, idx) => {
        lines.push(`${idx + 1}. 【${g.repoName}】`);
        for (const c of g.commits) {
          const suffix = includeHashAndAuthor
            ? ` [${c.shortHash} · ${c.author}]`
            : "";
          lines.push(`   - ${c.subject}${suffix}`);
        }
        lines.push("");
      });
    }
    return lines.join("\n").trim();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden">
        {/* 头部 */}
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <FileText className="w-4 h-4 text-cyan-400" />
              <span>跨仓工作提交汇总 / 日报生成器</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              并发扫描所选 {repoPaths.length} 个仓库的提交记录，按项目聚合生成 Markdown 或纯文本日报。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 筛选控制栏 */}
        <div className="px-5 py-3 border-b border-[#1E2636] bg-[#0F141D] space-y-2.5 text-xs shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-cyan-400 mr-0.5" />
              {(
                [
                  ["today", "今天"],
                  ["yesterday", "昨天"],
                  ["last3", "近 3 天"],
                  ["week", "本周"],
                  ["month", "本月"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectPreset(key)}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    preset === key
                      ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-medium"
                      : "bg-[#161D2B] text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {label}
                </button>
              ))}

              <div className="flex items-center gap-1.5 pl-1">
                <input
                  type="date"
                  value={sinceDate}
                  onChange={(e) => {
                    setPreset("custom");
                    setSinceDate(e.target.value);
                  }}
                  className="rounded-md bg-[#0B0E14] border border-[#243044] px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                />
                <span className="text-slate-500">至</span>
                <input
                  type="date"
                  value={untilDate}
                  onChange={(e) => {
                    setPreset("custom");
                    setUntilDate(e.target.value);
                  }}
                  className="rounded-md bg-[#0B0E14] border border-[#243044] px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void runCollect()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-300 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>重新汇总</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-emerald-400 mr-0.5" />
              <button
                type="button"
                onClick={() => {
                  setAuthorMode("self");
                  void runCollect({ mode: "self" });
                }}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  authorMode === "self"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
                }`}
              >
                仅看自己{detectedAuthor ? ` (${detectedAuthor})` : ""}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthorMode("all");
                  void runCollect({ mode: "all" });
                }}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  authorMode === "all"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
                }`}
              >
                全部成员
              </button>
              <button
                type="button"
                onClick={() => setAuthorMode("custom")}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  authorMode === "custom"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"
                    : "bg-[#161D2B] text-slate-400 hover:text-slate-200"
                }`}
              >
                指定作者
              </button>
              {authorMode === "custom" && (
                <input
                  type="text"
                  value={customAuthor}
                  onChange={(e) => setCustomAuthor(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      void runCollect({ mode: "custom", custom: customAuthor });
                    }
                  }}
                  placeholder="输入姓名或邮箱关键字后回车"
                  className="w-48 rounded-md bg-[#0B0E14] border border-[#243044] px-2.5 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeMerges}
                  onChange={(e) => {
                    setExcludeMerges(e.target.checked);
                    void runCollect({ noMerges: e.target.checked });
                  }}
                  className="accent-cyan-500"
                />
                <span>排除 Merge</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allBranches}
                  onChange={(e) => {
                    setAllBranches(e.target.checked);
                    void runCollect({ branchesAll: e.target.checked });
                  }}
                  className="accent-cyan-500"
                />
                <span>扫描全部分支</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHashAndAuthor}
                  onChange={(e) => setIncludeHashAndAuthor(e.target.checked)}
                  className="accent-cyan-500"
                />
                <span>导出附带 Hash/作者</span>
              </label>
            </div>
          </div>
        </div>

        {/* 汇总展示列表 */}
        <div className="flex-1 min-h-0 overflow-auto p-5 space-y-3 text-xs">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
              <span>正在并发汇总所选仓库提交历史...</span>
            </div>
          ) : !report || activeGroups.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
              <FileText className="w-8 h-8 text-slate-600" />
              <span>该时间段与筛选条件下暂无提交记录</span>
              <span className="text-[11px] text-slate-500">
                可尝试切换「全部成员」或扩大日期范围
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                <span>
                  共汇总{" "}
                  <strong className="text-cyan-300">{activeGroups.length}</strong>{" "}
                  个活跃仓库，累计{" "}
                  <strong className="text-emerald-300">{report.totalCommits}</strong>{" "}
                  条提交
                </span>
                <span>周期：{rangeTitle}</span>
              </div>

              {activeGroups.map((g) => (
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
                      {g.commits.length} 条
                    </span>
                  </div>

                  <div className="divide-y divide-[#151B26]">
                    {g.commits.map((c) => (
                      <div
                        key={c.hash}
                        className="px-3.5 py-2 flex items-start justify-between gap-3 hover:bg-[#121721]/60"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-slate-200 break-words">
                            {c.subject}
                          </div>
                          {c.refs && (
                            <div className="text-[10px] font-mono-code text-cyan-400/80 truncate">
                              {c.refs}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-slate-400">
                          <span>{c.author}</span>
                          <span className="font-mono-code text-slate-500">
                            {formatDateTime(c.timestamp)}
                          </span>
                          <span className="font-mono-code text-cyan-300/90">
                            {c.shortHash}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {report.groups.some((g) => g.error) && (
                <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-1 text-[11px] text-amber-200">
                  {report.groups
                    .filter((g) => g.error)
                    .map((g) => (
                      <div key={g.repoPath} className="flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {g.repoName}: {g.error}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* 底部导出按钮 */}
        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-[11px] text-slate-500">
            提示：未勾选仓库时默认统计当前列表内全部仓库；单仓最多拉取最近 200 条提交。
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={activeGroups.length === 0}
              onClick={() =>
                void copyTextToClipboard(
                  buildReportText("plain"),
                  "已复制纯文本日报到剪贴板"
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-200 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-sky-400" />
              <span>复制纯文本日报</span>
            </button>
            <button
              type="button"
              disabled={activeGroups.length === 0}
              onClick={() =>
                void copyTextToClipboard(
                  buildReportText("markdown"),
                  "已复制 Markdown 日报到剪贴板"
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>复制 Markdown 日报</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
