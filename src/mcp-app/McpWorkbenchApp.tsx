import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostCapabilities,
} from "@modelcontextprotocol/ext-apps";
import {
  AlertTriangle,
  CheckCircle2,
  FolderSearch,
  GitBranch,
  GitMerge,
  History,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  BackupSnapshot,
  BranchInfo,
  HotfixSyncReport,
  MergeExecuteResult,
  MergePreviewResult,
  RepoSnapshot,
  ScannedRepoItem,
} from "../types/git";

type TabId = "lanes" | "merge" | "hotfix" | "backups";

const LANE_ORDER: Array<{ role: string; label: string; badge: string }> = [
  { role: "production", label: "生产主干 (main)", badge: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  { role: "release", label: "发版分支 (release)", badge: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  { role: "integration", label: "集成测试 (test)", badge: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30" },
  { role: "feature", label: "功能研发 (feat)", badge: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30" },
  { role: "hotfix", label: "紧急修复 (hotfix)", badge: "bg-rose-500/15 text-rose-400 border-rose-500/30" },
  { role: "customer", label: "客户定制 (custom)", badge: "bg-violet-500/15 text-violet-400 border-violet-500/30" },
  { role: "other", label: "其他分支", badge: "bg-slate-500/15 text-slate-400 border-slate-500/30" },
];

export function McpWorkbenchApp() {
  const appRef = useRef<App | null>(null);
  const [connected, setConnected] = useState(false);
  const [hostCaps, setHostCaps] = useState<McpUiHostCapabilities | undefined>();
  const [activeTab, setActiveTab] = useState<TabId>("lanes");

  const [repoPath, setRepoPath] = useState("");
  const [scanRoot, setScanRoot] = useState("");
  const [scannedRepos, setScannedRepos] = useState<ScannedRepoItem[]>([]);
  const [snapshot, setSnapshot] = useState<RepoSnapshot | null>(null);
  const [hotfixReports, setHotfixReports] = useState<HotfixSyncReport[]>([]);
  const [backups, setBackups] = useState<BackupSnapshot[]>([]);

  const [sourceBranch, setSourceBranch] = useState("");
  const [targetBranch, setTargetBranch] = useState("test");
  const [mergePreview, setMergePreview] = useState<MergePreviewResult | null>(null);
  const [mergeResult, setMergeResult] = useState<MergeExecuteResult | null>(null);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("正在连接 MCP 宿主...");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const callTool = useCallback(async (name: string, args: Record<string, unknown>) => {
    const app = appRef.current;
    if (!app) {
      throw new Error("MCP App 尚未连接");
    }
    const res = await app.callServerTool({ name, arguments: args });
    if (res.isError) {
      const errText =
        (res.structuredContent as { error?: string } | undefined)?.error ||
        (res.content?.[0] && "text" in res.content[0] ? res.content[0].text : "调用工具失败");
      throw new Error(errText);
    }
    return res.structuredContent as Record<string, unknown> | undefined;
  }, []);

  const loadRepoData = useCallback(
    async (targetPath: string) => {
      const trimmed = targetPath.trim();
      if (!trimmed) return;
      setBusy(true);
      setErrorMsg(null);
      setStatusMsg(`正在巡检仓库 ${trimmed} ...`);
      try {
        const snapData = (await callTool("gbs_inspect_repo", { repoPath: trimmed })) as unknown as RepoSnapshot;
        if (snapData && Array.isArray(snapData.branches)) {
          setSnapshot(snapData);
          setRepoPath(snapData.repoPath);
          setSourceBranch((prev) => prev || snapData.currentBranch || "");
          setTargetBranch((prev) => {
            if (prev && snapData.branches.some((b) => b.name === prev)) return prev;
            const testBranch = snapData.branches.find((b) => b.role === "integration");
            return testBranch?.name || snapData.baseBranch || "main";
          });
        }
        const [hfData, bakData] = await Promise.all([
          callTool("gbs_scan_hotfix_gaps", { repoPath: trimmed }).catch(() => undefined),
          callTool("gbs_list_backups", { repoPath: trimmed }).catch(() => undefined),
        ]);
        if (hfData && Array.isArray((hfData as { reports?: unknown }).reports)) {
          setHotfixReports((hfData as { reports: HotfixSyncReport[] }).reports);
        } else if (Array.isArray(hfData)) {
          setHotfixReports(hfData as unknown as HotfixSyncReport[]);
        }
        if (bakData && Array.isArray((bakData as { backups?: unknown }).backups)) {
          setBackups((bakData as { backups: BackupSnapshot[] }).backups);
        } else if (Array.isArray(bakData)) {
          setBackups(bakData as unknown as BackupSnapshot[]);
        }
        setStatusMsg(`已同步仓库 ${snapData?.repoName ?? trimmed}`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatusMsg("加载仓库失败");
      } finally {
        setBusy(false);
      }
    },
    [callTool]
  );

  const applyToolStructuredResult = useCallback((structured: Record<string, unknown> | undefined) => {
    if (!structured) return;

    // 1. gbs_open_workbench 复合载荷
    if ("snapshot" in structured && structured.snapshot && typeof structured.snapshot === "object") {
      const snap = structured.snapshot as RepoSnapshot;
      setSnapshot(snap);
      setRepoPath(snap.repoPath);
      setSourceBranch((prev) => prev || snap.currentBranch || "");
      const tab = structured.tab as TabId | undefined;
      if (tab && ["lanes", "merge", "hotfix", "backups"].includes(tab)) {
        setActiveTab(tab);
      }
      setStatusMsg(`已加载仓库 ${snap.repoName}`);
      return;
    }

    // 2. gbs_open_workbench 空路径扫仓候选列表
    if ("availableRepos" in structured && Array.isArray(structured.availableRepos)) {
      setScannedRepos(structured.availableRepos as ScannedRepoItem[]);
      if (typeof structured.cwd === "string") {
        setScanRoot(structured.cwd);
      }
      setStatusMsg("请选择或扫描一个本地 Git 仓库");
      return;
    }

    // 3. gbs_inspect_repo
    if ("branches" in structured && "currentBranch" in structured) {
      const snap = structured as unknown as RepoSnapshot;
      setSnapshot(snap);
      setRepoPath(snap.repoPath);
      setSourceBranch((prev) => prev || snap.currentBranch || "");
      setStatusMsg(`已巡检 ${snap.repoName}`);
      return;
    }

    // 4. gbs_preview_merge
    if ("ruleAllowed" in structured && "sourceBranch" in structured) {
      const prev = structured as unknown as MergePreviewResult;
      setMergePreview(prev);
      setSourceBranch(prev.sourceBranch);
      setTargetBranch(prev.targetBranch);
      setActiveTab("merge");
      if (typeof structured.repoPath === "string") {
        setRepoPath(structured.repoPath);
      }
      setStatusMsg(`预检完成：${prev.sourceBranch} → ${prev.targetBranch}`);
      return;
    }

    // 5. gbs_scan_hotfix_gaps
    if ("reports" in structured && Array.isArray(structured.reports)) {
      setHotfixReports(structured.reports as HotfixSyncReport[]);
      setActiveTab("hotfix");
      setStatusMsg("已刷新 Hotfix 漏合巡检结果");
    }
  }, []);

  useEffect(() => {
    const app = new App({ name: "Git Branch Studio", version: "0.3.6" }, {});
    appRef.current = app;

    app.ontoolinput = ({ arguments: args }) => {
      if (args && typeof args.repoPath === "string" && args.repoPath.trim()) {
        setRepoPath(args.repoPath.trim());
      }
      setStatusMsg("正在接收工具结果...");
    };

    app.ontoolresult = (result) => {
      const structured = result.structuredContent as Record<string, unknown> | undefined;
      if (result.isError) {
        const err =
          (structured?.error as string | undefined) ||
          (result.content?.[0] && "text" in result.content[0] ? result.content[0].text : "执行失败");
        setErrorMsg(err);
        return;
      }
      setErrorMsg(null);
      applyToolStructuredResult(structured);
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    app
      .connect()
      .then(() => {
        setConnected(true);
        setHostCaps(app.getHostCapabilities());
        const ctx = app.getHostContext();
        if (ctx?.theme) applyDocumentTheme(ctx.theme);
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
        setStatusMsg("已连接宿主");
      })
      .catch((err) => {
        setErrorMsg(`连接 MCP 宿主失败: ${err instanceof Error ? err.message : String(err)}`);
      });
  }, [applyToolStructuredResult]);

  const handleScanRepos = async () => {
    const dir = scanRoot.trim() || repoPath.trim() || ".";
    setBusy(true);
    setErrorMsg(null);
    try {
      const data = await callTool("gbs_ui_scan_repos", { rootDir: dir, maxDepth: 2 });
      const repos = (data?.repos as ScannedRepoItem[] | undefined) || [];
      setScannedRepos(repos);
      setStatusMsg(`扫描到 ${repos.length} 个 Git 仓库`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewMerge = async () => {
    if (!repoPath || !sourceBranch || !targetBranch) return;
    setBusy(true);
    setErrorMsg(null);
    setMergeResult(null);
    try {
      const data = (await callTool("gbs_preview_merge", {
        repoPath,
        sourceBranch,
        targetBranch,
      })) as unknown as MergePreviewResult;
      setMergePreview(data);
      setStatusMsg("冲突与流向预检完成");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteMerge = async () => {
    if (!repoPath || !sourceBranch || !targetBranch) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = (await callTool("gbs_execute_merge", {
        repoPath,
        sourceBranch,
        targetBranch,
        noFf: true,
        pushAfter: false,
        confirmed: true,
      })) as unknown as MergeExecuteResult;
      setMergeResult(res);
      setStatusMsg(res.message);
      await loadRepoData(repoPath);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAskAiResolveConflicts = async () => {
    const app = appRef.current;
    if (!app || !mergePreview) return;
    const promptText = `我在仓库 \`${repoPath}\` 预检合并 \`${mergePreview.sourceBranch}\` → \`${mergePreview.targetBranch}\` 时检测到 ${mergePreview.conflictFiles.length} 个冲突文件：\n${mergePreview.conflictFiles.map((f) => `- ${f}`).join("\n")}\n\n请帮我分析这些文件的改动并给出解冲突建议。`;
    try {
      if (hostCaps?.message) {
        await app.sendMessage({
          role: "user",
          content: [{ type: "text", text: promptText }],
        });
        setStatusMsg("已发送冲突分析请求到当前对话");
      } else if (hostCaps?.updateModelContext) {
        await app.updateModelContext({
          content: [{ type: "text", text: promptText }],
        });
        setStatusMsg("已将冲突上下文附加到下条消息");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSyncHotfix = async (hotfixBranch: string, targets: string[]) => {
    if (!repoPath || targets.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await callTool("gbs_sync_hotfix_batch", {
        repoPath,
        hotfixBranch,
        targetBranches: targets,
        pushAfter: false,
        confirmed: true,
      });
      setStatusMsg(`已完成 ${hotfixBranch} 的批量回流`);
      await loadRepoData(repoPath);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (bak: BackupSnapshot) => {
    if (!repoPath) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await callTool("gbs_rollback_backup", {
        repoPath,
        backupRef: bak.backupRef,
        targetBranch: bak.targetBranch,
        confirmed: true,
      });
      setStatusMsg(`已将 ${bak.targetBranch} 回滚至 ${bak.backupRef}`);
      await loadRepoData(repoPath);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const groupedBranches = useMemo(() => {
    const branches = snapshot?.branches ?? [];
    const map = new Map<string, BranchInfo[]>();
    for (const lane of LANE_ORDER) map.set(lane.role, []);
    for (const b of branches) {
      const list = map.get(b.role) ?? map.get("other")!;
      list.push(b);
    }
    return LANE_ORDER.map((lane) => ({
      ...lane,
      items: map.get(lane.role) ?? [],
    })).filter((l) => l.items.length > 0);
  }, [snapshot]);

  const canInteractWithChat = Boolean(hostCaps?.message || hostCaps?.updateModelContext);

  return (
    <div className="min-h-screen flex flex-col p-3 gap-2.5">
      {/* 顶部栏：仓库切换与刷新 */}
      <header className="gbs-surface border rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-400 shrink-0">
            <GitBranch className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm flex items-center gap-2">
              <span>Git Branch Studio</span>
              {snapshot && (
                <span className="px-1.5 py-0.5 rounded text-[11px] bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 font-mono">
                  {snapshot.currentBranch}
                </span>
              )}
            </div>
            <div className="text-[11px] gbs-muted truncate">{statusMsg}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-1 max-w-md justify-end">
          <input
            type="text"
            value={repoPath}
            onChange={(e) => setRepoPath(e.target.value)}
            placeholder="输入本地 Git 仓库路径..."
            className="gbs-inset border rounded-lg px-2.5 py-1 text-xs flex-1 min-w-[160px] outline-none focus:border-cyan-500"
          />
          <button
            onClick={() => void loadRepoData(repoPath)}
            disabled={busy || !repoPath.trim() || !connected}
            className="px-2.5 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
            <span>巡检</span>
          </button>
        </div>
      </header>

      {/* 错误告警 */}
      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-300 px-3 py-2 text-xs flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span className="break-all">{errorMsg}</span>
        </div>
      )}

      {/* 尚未选中仓库时的父目录扫仓器 */}
      {!snapshot && (
        <section className="gbs-surface border rounded-xl p-3 space-y-2.5">
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <FolderSearch className="w-4 h-4 text-cyan-400" />
            <span>扫描工作区 Git 仓库</span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={scanRoot}
              onChange={(e) => setScanRoot(e.target.value)}
              placeholder="输入父目录路径，如 E:\antigravity-projects\个人项目"
              className="gbs-inset border rounded-lg px-2.5 py-1.5 text-xs flex-1 outline-none focus:border-cyan-500"
            />
            <button
              onClick={() => void handleScanRepos()}
              disabled={busy || !connected}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 text-xs font-medium cursor-pointer"
            >
              扫描目录
            </button>
          </div>
          {scannedRepos.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto">
              {scannedRepos.map((r) => (
                <button
                  key={r.repoPath}
                  onClick={() => void loadRepoData(r.repoPath)}
                  className="gbs-inset border hover:border-cyan-500/50 rounded-lg p-2 text-left transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold flex items-center justify-between gap-2">
                    <span className="truncate">{r.repoName}</span>
                    <span className="text-[10px] font-mono text-cyan-400 shrink-0">{r.currentBranch}</span>
                  </div>
                  <div className="text-[10px] gbs-subtle truncate mt-0.5">{r.repoPath}</div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 主标签页切换 */}
      {snapshot && (
        <>
          <nav className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: "lanes", label: "泳道分支", icon: Layers, count: snapshot.branches.length },
                { id: "merge", label: "预检与合并", icon: GitMerge },
                { id: "hotfix", label: "Hotfix 追踪", icon: Wrench, count: hotfixReports.length },
                { id: "backups", label: "安全快照", icon: History, count: backups.length },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition-colors ${
                    active
                      ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300"
                      : "gbs-surface gbs-muted hover:text-slate-200"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                  {"count" in t && typeof t.count === "number" && (
                    <span className="px-1 rounded bg-black/25 text-[10px] font-mono">{t.count}</span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Tab 1: 泳道总览 */}
          {activeTab === "lanes" && (
            <div className="space-y-2.5">
              {groupedBranches.map((lane) => (
                <div key={lane.role} className="gbs-surface border rounded-xl p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${lane.badge}`}>
                      {lane.label}
                    </span>
                    <span className="text-[11px] gbs-subtle">{lane.items.length} 条</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {lane.items.map((b) => (
                      <div key={b.fullRef} className="gbs-inset border rounded-lg p-2 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold truncate">
                            {b.name}
                            {b.isCurrent ? " *" : ""}
                          </span>
                          <span className="text-[10px] gbs-muted font-mono shrink-0">
                            +{b.ahead}/-{b.behind}
                          </span>
                        </div>
                        <div className="text-[11px] gbs-muted truncate">
                          {b.commitHash} · {b.subject}
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            onClick={() => {
                              setSourceBranch(b.name);
                              setActiveTab("merge");
                            }}
                            className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[10px] cursor-pointer"
                          >
                            设为合并源
                          </button>
                          <button
                            onClick={() => {
                              setTargetBranch(b.name);
                              setActiveTab("merge");
                            }}
                            className="px-2 py-0.5 rounded bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 text-[10px] cursor-pointer"
                          >
                            设为合并目标
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tab 2: 合并预检与执行 */}
          {activeTab === "merge" && (
            <div className="gbs-surface border rounded-xl p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="space-y-1 text-xs">
                  <span className="gbs-muted block">源分支 (Source)</span>
                  <select
                    value={sourceBranch}
                    onChange={(e) => setSourceBranch(e.target.value)}
                    className="gbs-inset border rounded-lg px-2 py-1.5 w-full text-xs font-mono"
                  >
                    {snapshot.branches.map((b) => (
                      <option key={b.fullRef} value={b.name}>
                        {b.name} ({b.role})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="gbs-muted block">目标分支 (Target)</span>
                  <select
                    value={targetBranch}
                    onChange={(e) => setTargetBranch(e.target.value)}
                    className="gbs-inset border rounded-lg px-2 py-1.5 w-full text-xs font-mono"
                  >
                    {snapshot.branches.map((b) => (
                      <option key={b.fullRef} value={b.name}>
                        {b.name} ({b.role})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => void handlePreviewMerge()}
                  disabled={busy || !sourceBranch || !targetBranch}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  流向校验 & 冲突预检
                </button>
                {mergePreview?.ruleAllowed && !mergePreview.hasConflicts && (
                  <button
                    onClick={() => void handleExecuteMerge()}
                    disabled={busy}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
                  >
                    执行隔离合并 (自动快照)
                  </button>
                )}
              </div>

              {mergePreview && (
                <div className="gbs-inset border rounded-xl p-2.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold font-mono">
                      {mergePreview.sourceBranch} ({mergePreview.sourceRole}) → {mergePreview.targetBranch} (
                      {mergePreview.targetRole})
                    </span>
                    {mergePreview.ruleAllowed && !mergePreview.hasConflicts ? (
                      <span className="text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> 可安全合并 ({mergePreview.commitsToMerge} 提交)
                      </span>
                    ) : (
                      <span className="text-rose-400 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />{" "}
                        {!mergePreview.ruleAllowed ? "规范禁止" : `${mergePreview.conflictFiles.length} 个文件冲突`}
                      </span>
                    )}
                  </div>

                  {mergePreview.ruleReason && <div className="text-rose-300">{mergePreview.ruleReason}</div>}

                  {mergePreview.conflictFiles.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="gbs-muted">冲突文件：</div>
                      <ul className="space-y-0.5 font-mono text-[11px] text-amber-300">
                        {mergePreview.conflictFiles.map((f) => (
                          <li key={f}>· {f}</li>
                        ))}
                      </ul>
                      {canInteractWithChat && (
                        <button
                          onClick={() => void handleAskAiResolveConflicts()}
                          className="mt-1 px-2.5 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-300 text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>交给 AI 分析冲突并建议解法</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {mergeResult && (
                <div
                  className={`border rounded-xl p-2.5 text-xs space-y-1 ${
                    mergeResult.success
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-300"
                  }`}
                >
                  <div className="font-semibold">{mergeResult.message}</div>
                  {mergeResult.backupRef && (
                    <div className="font-mono text-[11px]">快照引用：{mergeResult.backupRef}</div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Hotfix 追踪 */}
          {activeTab === "hotfix" && (
            <div className="gbs-surface border rounded-xl p-3 space-y-2.5">
              {hotfixReports.length === 0 ? (
                <div className="text-xs gbs-muted py-4 text-center">当前仓库无活跃 hotfix 分支。</div>
              ) : (
                hotfixReports.map((rep) => {
                  const missing = rep.targets.filter((t) => t.missingCount > 0);
                  return (
                    <div key={rep.hotfixBranch} className="gbs-inset border rounded-xl p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold">{rep.hotfixBranch}</span>
                        {missing.length > 0 && (
                          <button
                            onClick={() =>
                              void handleSyncHotfix(
                                rep.hotfixBranch,
                                missing.map((m) => m.targetBranch)
                              )
                            }
                            disabled={busy}
                            className="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[11px] cursor-pointer"
                          >
                            一键批量回流 ({missing.length} 个分支)
                          </button>
                        )}
                      </div>
                      {rep.targets.map((t) => (
                        <div key={t.targetBranch} className="text-[11px] flex items-center justify-between">
                          <span className="font-mono">
                            {t.targetBranch} ({t.targetRole})
                          </span>
                          <span className={t.missingCount > 0 ? "text-amber-400" : "text-emerald-400"}>
                            {t.missingCount > 0 ? `漏合 ${t.missingCount} 个提交` : "已同步"}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Tab 4: 安全快照回滚 */}
          {activeTab === "backups" && (
            <div className="gbs-surface border rounded-xl p-3 space-y-2">
              {backups.length === 0 ? (
                <div className="text-xs gbs-muted py-4 text-center">暂无 refs/gbs-backup/* 快照记录。</div>
              ) : (
                backups.map((bak) => (
                  <div
                    key={bak.backupRef}
                    className="gbs-inset border rounded-lg p-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold truncate">{bak.backupRef}</div>
                      <div className="text-[11px] gbs-muted truncate">
                        目标：{bak.targetBranch} @ {bak.commitHash} · {bak.subject}
                      </div>
                    </div>
                    <button
                      onClick={() => void handleRollback(bak)}
                      disabled={busy}
                      className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>回滚</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
