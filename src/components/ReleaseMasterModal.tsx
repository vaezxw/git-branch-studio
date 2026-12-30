import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CloudDownload,
  Copy,
  Download,
  FileWarning,
  FolderGit2,
  GitBranch,
  GitBranchPlus,
  GitMerge,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type {
  ReleaseBranchInfo,
  ReleaseDiscoveryReport,
  ReleasePreflightItemResult,
} from "../types/git";
import {
  buildCandidateGroups,
  buildDemoDiscoveryReport,
  buildReleaseSummaryMarkdown,
  buildWindowReleaseNoticeMarkdown,
  DEFAULT_CHECKLIST_TEMPLATES,
  detectOverlappingFiles,
  findOrphanBranches,
  loadReleasePlans,
  makeId,
  makeItemKey,
  PLAN_STATUS_META,
  PLAN_TYPE_META,
  repoBasename,
  saveReleasePlans,
  type CandidateReleaseGroup,
  type DiscoveredBranchRef,
  type ReleaseExecutionEntry,
  type ReleasePlan,
  type ReleasePlanBranchItem,
  type ReleasePlanStatus,
  type ReleasePlanType,
} from "../utils/releasePlans";
import { formatRelativeTime } from "../utils/roles";
import { copyTextToClipboard } from "./ContextMenu";

interface ReleaseMasterModalProps {
  open: boolean;
  repoPaths: string[];
  onClose: () => void;
}

type MasterTab = "plans" | "discover" | "orphans" | "overlaps";
type StatusFilter = "active" | "urgent" | "testing" | "ready_release" | "released" | "paused";

interface LinkedBranchDraftRow {
  repoPath: string;
  repoName: string;
  checked: boolean;
  branchName: string;
  baseBranch: string;
  targetBranch: string;
}

export function ReleaseMasterModal({
  open,
  repoPaths,
  onClose,
}: ReleaseMasterModalProps) {
  const { pushToast, openRepo, openConflictResolver } = useRepoStore();

  const [activeTab, setActiveTab] = useState<MasterTab>("plans");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [plans, setPlans] = useState<ReleasePlan[]>(() => loadReleasePlans());
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  const [discovery, setDiscovery] = useState<ReleaseDiscoveryReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [repoPathsKey, setRepoPathsKey] = useState("");
  const currentRepoPathsKey = useMemo(() => repoPaths.join("|"), [repoPaths]);

  const [preflightByPlan, setPreflightByPlan] = useState<
    Record<string, Record<string, ReleasePreflightItemResult>>
  >({});
  const [preflighting, setPreflighting] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [pushAfterMerge, setPushAfterMerge] = useState(false);
  const [onlySelfOrphans, setOnlySelfOrphans] = useState(false);
  const [orphanKeyword, setOrphanKeyword] = useState("");

  // 手动新增关联分支状态
  const [addBranchOpen, setAddBranchOpen] = useState(false);
  const [addRepoPath, setAddRepoPath] = useState("");
  const [addBranchName, setAddBranchName] = useState("");
  const [addTargetBranch, setAddTargetBranch] = useState("");

  // 联动新建分支弹窗
  const [linkedModalOpen, setLinkedModalOpen] = useState(false);
  const [linkedCommonName, setLinkedCommonName] = useState("feat/");
  const [linkedCheckout, setLinkedCheckout] = useState(true);
  const [linkedPush, setLinkedPush] = useState(false);
  const [linkedRows, setLinkedRows] = useState<LinkedBranchDraftRow[]>([]);
  const [linkedCreating, setLinkedCreating] = useState(false);

  // 新建 Checklist 输入
  const [newCheckText, setNewCheckText] = useState("");

  // 多选发布单导出「窗口发版通告」
  const [checkedPlanIds, setCheckedPlanIds] = useState<string[]>([]);

  // 发布后收尾：统一打同名 Tag
  const [batchTagName, setBatchTagName] = useState("");
  const [batchTagPush, setBatchTagPush] = useState(true);
  const [tagging, setTagging] = useState(false);

  // 确认框（合并 / 重组 test / 回滚 / 清理）
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const persistPlans = useCallback((next: ReleasePlan[]) => {
    setPlans(next);
    saveReleasePlans(next);
  }, []);

  const updatePlan = useCallback(
    (planId: string, updater: (p: ReleasePlan) => ReleasePlan) => {
      setPlans((prev) => {
        const next = prev.map((p) =>
          p.id === planId ? { ...updater(p), updatedAt: Date.now() } : p
        );
        saveReleasePlans(next);
        return next;
      });
    },
    []
  );

  const runScan = useCallback(async () => {
    if (repoPaths.length === 0) {
      setDiscovery({ detectedAuthor: "", detectedEmail: "", repos: [] });
      return;
    }
    const realPaths = repoPaths.filter((p) => !p.startsWith("demo://"));
    if (realPaths.length === 0) {
      setDiscovery(buildDemoDiscoveryReport(repoPaths));
      setRepoPathsKey(currentRepoPathsKey);
      return;
    }
    setScanning(true);
    try {
      const res = await api.scanReleaseBranches(realPaths);
      setDiscovery(res);
      setRepoPathsKey(currentRepoPathsKey);
    } catch (err) {
      pushToast("error", `扫描跨仓分支失败: ${String(err)}`);
    } finally {
      setScanning(false);
    }
  }, [repoPaths, currentRepoPathsKey, pushToast]);

  useEffect(() => {
    if (open && (discovery === null || repoPathsKey !== currentRepoPathsKey)) {
      void runScan();
    }
  }, [open, discovery, repoPathsKey, currentRepoPathsKey, runScan]);

  useEffect(() => {
    if (!selectedPlanId && plans.length > 0) {
      setSelectedPlanId(plans[0].id);
    }
  }, [plans, selectedPlanId]);

  const branchLookup = useMemo(() => {
    const map = new Map<
      string,
      {
        repo: ReleaseDiscoveryReport["repos"][number];
        branch: ReleaseBranchInfo;
      }
    >();
    if (!discovery) return map;
    for (const repo of discovery.repos) {
      for (const branch of repo.branches) {
        map.set(makeItemKey(repo.repoPath, branch.name), { repo, branch });
      }
    }
    return map;
  }, [discovery]);

  const candidates = useMemo(
    () => (discovery ? buildCandidateGroups(discovery, plans) : []),
    [discovery, plans]
  );

  const orphans = useMemo(() => {
    if (!discovery) return [];
    const base = findOrphanBranches(discovery, plans, onlySelfOrphans);
    const q = orphanKeyword.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (o) =>
        o.repoName.toLowerCase().includes(q) ||
        o.branch.name.toLowerCase().includes(q) ||
        o.branch.lastCommitSubject.toLowerCase().includes(q) ||
        o.branch.issueKeys.some((k) => k.toLowerCase().includes(q))
    );
  }, [discovery, plans, onlySelfOrphans, orphanKeyword]);

  const overlapAlerts = useMemo(() => {
    const sources: Array<{
      repoPath: string;
      repoName: string;
      branch: string;
      label: string;
      changedFiles: string[];
    }> = [];
    for (const plan of plans) {
      if (plan.status === "released" || plan.status === "paused") continue;
      for (const item of plan.items) {
        const pre = preflightByPlan[plan.id]?.[makeItemKey(item.repoPath, item.branch)];
        const discovered = branchLookup.get(makeItemKey(item.repoPath, item.branch));
        const changedFiles =
          pre && pre.changedFiles.length > 0
            ? pre.changedFiles
            : discovered?.branch.changedFiles ?? [];
        if (changedFiles.length > 0) {
          sources.push({
            repoPath: item.repoPath,
            repoName: item.repoName,
            branch: item.branch,
            label: plan.title,
            changedFiles,
          });
        }
      }
    }
    return detectOverlappingFiles(sources);
  }, [plans, preflightByPlan, branchLookup]);

  const filteredPlans = useMemo(() => {
    return [...plans]
      .filter((p) => {
        if (statusFilter === "active") return p.status !== "released";
        if (statusFilter === "urgent") {
          return (
            p.status !== "released" &&
            (p.type === "urgent" || p.type === "hotfix")
          );
        }
        if (statusFilter === "testing") {
          return p.status === "ready_test" || p.status === "testing";
        }
        return p.status === statusFilter;
      })
      .sort((a, b) => {
        const prio = (t: ReleasePlanType) =>
          t === "hotfix" ? 0 : t === "urgent" ? 1 : t === "regular" ? 2 : t === "custom" ? 3 : 4;
        return prio(a.type) - prio(b.type) || b.updatedAt - a.updatedAt;
      });
  }, [plans, statusFilter]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? null,
    [plans, selectedPlanId]
  );

  const selectedPlanPreflights = selectedPlan
    ? preflightByPlan[selectedPlan.id] ?? {}
    : {};

  const kpiStats = useMemo(() => {
    const active = plans.filter((p) => p.status !== "released").length;
    const urgent = plans.filter(
      (p) => p.status !== "released" && (p.type === "urgent" || p.type === "hotfix")
    ).length;
    const readyRelease = plans.filter((p) => p.status === "ready_release").length;
    return { active, urgent, readyRelease };
  }, [plans]);

  if (!open) return null;

  const handleCreateBlankPlan = () => {
    const now = Date.now();
    const newPlan: ReleasePlan = {
      id: makeId("plan"),
      title: `新发布单 ${new Date().toISOString().slice(5, 10)}`,
      projectLabel: "",
      type: "regular",
      status: "developing",
      targetWindow: "",
      issueKey: "",
      notes: "",
      items: [],
      checklist: DEFAULT_CHECKLIST_TEMPLATES.map((text) => ({
        id: makeId("chk"),
        text,
        done: false,
      })),
      executions: [],
      createdAt: now,
      updatedAt: now,
    };
    persistPlans([newPlan, ...plans]);
    setSelectedPlanId(newPlan.id);
    setActiveTab("plans");
    setStatusFilter("active");
  };

  const handleCreateFromCandidate = (cand: CandidateReleaseGroup) => {
    const now = Date.now();
    const guessType: ReleasePlanType = cand.title.startsWith("hotfix/")
      ? "hotfix"
      : cand.title.startsWith("custom/")
      ? "custom"
      : "regular";
    const items: ReleasePlanBranchItem[] = cand.refs.map((ref, idx) => ({
      id: makeId("item"),
      repoPath: ref.repoPath,
      repoName: ref.repoName,
      branch: ref.branch.name,
      baseBranch: ref.baseBranch || "main",
      targetBranch: ref.baseBranch || "main",
      order: idx + 1,
    }));
    const newPlan: ReleasePlan = {
      id: makeId("plan"),
      title: cand.title,
      projectLabel: "",
      type: guessType,
      status: "developing",
      targetWindow: "",
      issueKey: cand.kind === "issue_key" ? cand.matchKey : "",
      notes: cand.reason,
      items,
      checklist: DEFAULT_CHECKLIST_TEMPLATES.map((text) => ({
        id: makeId("chk"),
        text,
        done: false,
      })),
      executions: [],
      createdAt: now,
      updatedAt: now,
    };
    persistPlans([newPlan, ...plans]);
    setSelectedPlanId(newPlan.id);
    setActiveTab("plans");
    pushToast("success", `已生成发布单「${newPlan.title}」，绑定 ${items.length} 个仓库分支`);
  };

  const handleCreateFromOrphan = (ref: DiscoveredBranchRef) => {
    const now = Date.now();
    const newPlan: ReleasePlan = {
      id: makeId("plan"),
      title: ref.branch.name,
      projectLabel: ref.repoName,
      type: ref.branch.role === "hotfix" ? "hotfix" : ref.branch.role === "customer" ? "custom" : "regular",
      status: "developing",
      targetWindow: "",
      issueKey: ref.branch.issueKeys[0] ?? "",
      notes: ref.branch.lastCommitSubject,
      items: [
        {
          id: makeId("item"),
          repoPath: ref.repoPath,
          repoName: ref.repoName,
          branch: ref.branch.name,
          baseBranch: ref.baseBranch || "main",
          targetBranch: ref.baseBranch || "main",
          order: 1,
        },
      ],
      checklist: DEFAULT_CHECKLIST_TEMPLATES.map((text) => ({
        id: makeId("chk"),
        text,
        done: false,
      })),
      executions: [],
      createdAt: now,
      updatedAt: now,
    };
    persistPlans([newPlan, ...plans]);
    setSelectedPlanId(newPlan.id);
    setActiveTab("plans");
    pushToast("success", `已从游离分支新建发布单「${newPlan.title}」`);
  };

  const handleAttachOrphanToSelected = (ref: DiscoveredBranchRef) => {
    if (!selectedPlan) {
      pushToast("info", "请先在左侧选择或新建一张发布单");
      return;
    }
    const key = makeItemKey(ref.repoPath, ref.branch.name);
    if (
      selectedPlan.items.some((i) => makeItemKey(i.repoPath, i.branch) === key)
    ) {
      pushToast("info", "该分支已在当前发布单中");
      return;
    }
    updatePlan(selectedPlan.id, (p) => ({
      ...p,
      items: [
        ...p.items,
        {
          id: makeId("item"),
          repoPath: ref.repoPath,
          repoName: ref.repoName,
          branch: ref.branch.name,
          baseBranch: ref.baseBranch || "main",
          targetBranch: ref.baseBranch || "main",
          order: p.items.length + 1,
        },
      ],
    }));
    pushToast(
      "success",
      `已将 ${ref.repoName}:${ref.branch.name} 加入「${selectedPlan.title}」`
    );
  };

  const handleDeletePlan = (plan: ReleasePlan) => {
    setConfirmState({
      title: `删除发布单「${plan.title}」`,
      description: "仅删除发布单记录，不会删除任何 Git 仓库或分支。",
      confirmLabel: "确认删除",
      danger: true,
      onConfirm: async () => {
        const next = plans.filter((p) => p.id !== plan.id);
        persistPlans(next);
        if (selectedPlanId === plan.id) {
          setSelectedPlanId(next[0]?.id ?? null);
        }
        setConfirmState(null);
        pushToast("success", "已删除发布单");
      },
    });
  };

  const handleMoveItem = (itemId: string, dir: -1 | 1) => {
    if (!selectedPlan) return;
    updatePlan(selectedPlan.id, (p) => {
      const sorted = [...p.items].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((i) => i.id === itemId);
      const swapIdx = idx + dir;
      if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return p;
      [sorted[idx], sorted[swapIdx]] = [sorted[swapIdx], sorted[idx]];
      return {
        ...p,
        items: sorted.map((it, i) => ({ ...it, order: i + 1 })),
      };
    });
  };

  const handleRemoveItem = (itemId: string) => {
    if (!selectedPlan) return;
    updatePlan(selectedPlan.id, (p) => {
      const remain = p.items
        .filter((i) => i.id !== itemId)
        .sort((a, b) => a.order - b.order)
        .map((it, idx) => ({ ...it, order: idx + 1 }));
      return { ...p, items: remain };
    });
  };

  const handleAddManualBranch = () => {
    if (!selectedPlan || !addRepoPath || !addBranchName.trim()) return;
    const repo = discovery?.repos.find((r) => r.repoPath === addRepoPath);
    const branchTrim = addBranchName.trim();
    const targetTrim =
      addTargetBranch.trim() || repo?.baseBranch || "main";
    if (
      selectedPlan.items.some(
        (i) => makeItemKey(i.repoPath, i.branch) === makeItemKey(addRepoPath, branchTrim)
      )
    ) {
      pushToast("info", "该仓库的此分支已在当前发布单中");
      return;
    }
    updatePlan(selectedPlan.id, (p) => ({
      ...p,
      items: [
        ...p.items,
        {
          id: makeId("item"),
          repoPath: addRepoPath,
          repoName: repo?.repoName ?? repoBasename(addRepoPath),
          branch: branchTrim,
          baseBranch: repo?.baseBranch || "main",
          targetBranch: targetTrim,
          order: p.items.length + 1,
        },
      ],
    }));
    setAddBranchName("");
    setAddBranchOpen(false);
    pushToast("success", "已添加关联分支");
  };

  const openLinkedCreateModal = () => {
    if (!selectedPlan) return;
    const repos = discovery?.repos ?? [];
    const defaultName =
      selectedPlan.issueKey
        ? `feat/${selectedPlan.issueKey.toLowerCase()}`
        : `feat/`;
    setLinkedCommonName(defaultName);
    setLinkedRows(
      repos.map((r) => ({
        repoPath: r.repoPath,
        repoName: r.repoName,
        checked: selectedPlan.items.some((i) => i.repoPath === r.repoPath),
        branchName: defaultName,
        baseBranch: r.baseBranch || "main",
        targetBranch: r.baseBranch || "main",
      }))
    );
    setLinkedModalOpen(true);
  };

  const applyCommonNameToChecked = (name: string) => {
    setLinkedCommonName(name);
    setLinkedRows((prev) =>
      prev.map((row) => (row.checked ? { ...row, branchName: name } : row))
    );
  };

  const handleConfirmLinkedCreate = async () => {
    if (!selectedPlan) return;
    const chosen = linkedRows.filter(
      (r) => r.checked && r.branchName.trim().length > 0
    );
    if (chosen.length === 0) {
      pushToast("info", "请至少勾选一个仓库并填写分支名");
      return;
    }
    if (chosen.some((r) => r.repoPath.startsWith("demo://"))) {
      pushToast("info", "演示模式下仅模拟绑定，不创建真实分支");
      updatePlan(selectedPlan.id, (p) => ({
        ...p,
        items: [
          ...p.items,
          ...chosen.map((r, idx) => ({
            id: makeId("item"),
            repoPath: r.repoPath,
            repoName: r.repoName,
            branch: r.branchName.trim(),
            baseBranch: r.baseBranch.trim() || "main",
            targetBranch: r.targetBranch.trim() || "main",
            order: p.items.length + idx + 1,
          })),
        ],
      }));
      setLinkedModalOpen(false);
      return;
    }

    setLinkedCreating(true);
    let okCount = 0;
    const createdItems: ReleasePlanBranchItem[] = [];
    try {
      for (const row of chosen) {
        try {
          await api.createWorkflowBranch(
            row.repoPath,
            row.branchName.trim(),
            row.baseBranch.trim() || "main",
            linkedCheckout,
            linkedPush
          );
          okCount += 1;
          createdItems.push({
            id: makeId("item"),
            repoPath: row.repoPath,
            repoName: row.repoName,
            branch: row.branchName.trim(),
            baseBranch: row.baseBranch.trim() || "main",
            targetBranch: row.targetBranch.trim() || "main",
            order: selectedPlan.items.length + createdItems.length + 1,
          });
        } catch (err) {
          pushToast("error", `${row.repoName} 创建失败: ${String(err)}`);
        }
      }
      if (createdItems.length > 0) {
        updatePlan(selectedPlan.id, (p) => ({
          ...p,
          items: [
            ...p.items,
            ...createdItems.filter(
              (ci) =>
                !p.items.some(
                  (old) =>
                    makeItemKey(old.repoPath, old.branch) ===
                    makeItemKey(ci.repoPath, ci.branch)
                )
            ),
          ],
        }));
        pushToast("success", `已联动创建并绑定 ${okCount} 个仓库分支`);
        setLinkedModalOpen(false);
        void runScan();
      }
    } finally {
      setLinkedCreating(false);
    }
  };

  const handleRunPreflight = async (plan: ReleasePlan) => {
    if (plan.items.length === 0) {
      pushToast("info", "当前发布单尚未绑定任何仓库分支");
      return;
    }
    const realItems = plan.items.filter((i) => !i.repoPath.startsWith("demo://"));
    if (realItems.length === 0) {
      const mockMap: Record<string, ReleasePreflightItemResult> = {};
      plan.items.forEach((it, idx) => {
        mockMap[makeItemKey(it.repoPath, it.branch)] = {
          repoPath: it.repoPath,
          repoName: it.repoName,
          sourceBranch: it.branch,
          targetBranch: it.targetBranch,
          label: plan.title,
          status: idx === 1 ? "warn" : "ready",
          ruleAllowed: true,
          ruleReason: null,
          hasConflicts: false,
          conflictFiles: [],
          commitsToMerge: 3 + idx,
          behindTarget: idx === 1 ? 2 : 0,
          unpushed: idx === 1 ? 1 : 0,
          dirtyFiles: 0,
          activeOperation: null,
          missingHotfixCount: 0,
          missingHotfixBranches: [],
          changedFiles: ["src/api/order.ts"],
          messages:
            idx === 1 ? ["源分支本地领先远端 1 个提交（未推送）"] : [],
          rawError: null,
        };
      });
      setPreflightByPlan((prev) => ({ ...prev, [plan.id]: mockMap }));
      pushToast("success", "已完成演示模式预检");
      return;
    }

    setPreflighting(true);
    try {
      const ordered = [...realItems].sort((a, b) => a.order - b.order);
      const report = await api.preflightReleasePlan(
        ordered.map((it) => ({
          repoPath: it.repoPath,
          sourceBranch: it.branch,
          targetBranch: it.targetBranch,
          label: plan.title,
        }))
      );
      const map: Record<string, ReleasePreflightItemResult> = {};
      for (const r of report.items) {
        map[makeItemKey(r.repoPath, r.sourceBranch)] = r;
      }
      setPreflightByPlan((prev) => ({ ...prev, [plan.id]: map }));
      pushToast(
        report.blockedCount > 0 ? "info" : "success",
        `预检完成：就绪 ${report.readyCount}，预警 ${report.warnCount}，阻断 ${report.blockedCount}`
      );
    } catch (err) {
      pushToast("error", `发布预检失败: ${String(err)}`);
    } finally {
      setPreflighting(false);
    }
  };

  const handleFetchAndPreflight = async (plan: ReleasePlan) => {
    if (plan.items.length === 0) {
      pushToast("info", "当前发布单尚未绑定任何仓库分支");
      return;
    }
    const realRepos = Array.from(
      new Set(
        plan.items
          .map((i) => i.repoPath)
          .filter((p) => !p.startsWith("demo://"))
      )
    );
    if (realRepos.length === 0) {
      await handleRunPreflight(plan);
      return;
    }
    setPreflighting(true);
    try {
      const fetchResults = await api.batchFetchRepositories(realRepos);
      const failed = fetchResults.filter((r) => !r.ok);
      if (failed.length > 0) {
        pushToast(
          "info",
          `Fetch 完成，${failed.length} 个仓库拉取异常，继续执行预检`
        );
      }
      await runScan();
      await handleRunPreflight(plan);
    } catch (err) {
      pushToast("error", `Fetch 并预检失败: ${String(err)}`);
      setPreflighting(false);
    }
  };

  const toggleCheckedPlan = (planId: string) => {
    setCheckedPlanIds((prev) =>
      prev.includes(planId) ? prev.filter((id) => id !== planId) : [...prev, planId]
    );
  };

  const handleExportWindowNotice = async (mode: "copy" | "download") => {
    const picked = plans.filter((p) => checkedPlanIds.includes(p.id));
    if (picked.length === 0) return;
    const md = buildWindowReleaseNoticeMarkdown(picked, preflightByPlan);
    if (mode === "copy") {
      void copyTextToClipboard(md, `已合并复制 ${picked.length} 张发布单的窗口发版通告`);
      return;
    }
    try {
      const savedPath = await api.saveTextFileWithDialog(
        `gbs-release-notice-${new Date().toISOString().slice(0, 10)}.md`,
        "Markdown 文档",
        ["md"],
        md,
        "text/markdown;charset=utf-8"
      );
      if (savedPath) {
        pushToast("success", `已保存窗口发版通告：${savedPath}`);
      }
    } catch (err) {
      pushToast("error", `导出失败：${String(err)}`);
    }
  };

  const handleBatchCreateTag = async (plan: ReleasePlan) => {
    const tag = batchTagName.trim();
    if (!tag) {
      pushToast("info", "请先输入统一 Tag 版本号（如 v3.2.0）");
      return;
    }
    const realItems = plan.items.filter((i) => !i.repoPath.startsWith("demo://"));
    if (realItems.length === 0) {
      pushToast("info", "演示模式下不支持创建真实 Tag");
      return;
    }
    // 每个仓库只打一次 Tag
    const byRepo = new Map<string, ReleasePlanBranchItem>();
    for (const it of realItems) {
      if (!byRepo.has(it.repoPath)) byRepo.set(it.repoPath, it);
    }
    setTagging(true);
    let okCount = 0;
    try {
      for (const it of byRepo.values()) {
        try {
          const res = await api.createTag(
            it.repoPath,
            tag,
            it.targetBranch || "HEAD",
            true,
            `${plan.title} ${tag}`,
            batchTagPush
          );
          if (res.ok) okCount += 1;
          else pushToast("error", `${it.repoName} 打标失败: ${res.message}`);
        } catch (err) {
          pushToast("error", `${it.repoName} 打标失败: ${String(err)}`);
        }
      }
      if (okCount > 0) {
        pushToast(
          "success",
          `已为 ${okCount}/${byRepo.size} 个仓库创建${batchTagPush ? "并推送" : ""} Tag：${tag}`
        );
        setBatchTagName("");
      }
    } finally {
      setTagging(false);
    }
  };

  const handleCleanMergedBranches = (plan: ReleasePlan) => {
    const mergedItems = plan.items.filter((it) => {
      if (it.repoPath.startsWith("demo://")) return false;
      const lookup = branchLookup.get(makeItemKey(it.repoPath, it.branch));
      return Boolean(
        lookup &&
          lookup.branch.mergedIntoBase &&
          !lookup.branch.isCurrent &&
          !lookup.branch.protected
      );
    });
    if (mergedItems.length === 0) {
      pushToast("info", "当前没有可安全清理的已合入非当前源分支");
      return;
    }
    setConfirmState({
      title: `清理 ${mergedItems.length} 个已合入源分支`,
      description: `将仅安全删除以下已合入主干且非当前检出的本地分支（force=false）：\n${mergedItems
        .map((m) => `- ${m.repoName}: ${m.branch}`)
        .join("\n")}`,
      confirmLabel: "确认安全清理",
      danger: true,
      onConfirm: async () => {
        setConfirmState(null);
        const byRepo = new Map<string, string[]>();
        for (const m of mergedItems) {
          const arr = byRepo.get(m.repoPath) ?? [];
          arr.push(m.branch);
          byRepo.set(m.repoPath, arr);
        }
        let deleted = 0;
        for (const [rp, names] of byRepo.entries()) {
          try {
            const res = await api.deleteBranchesBatch(rp, names, false);
            deleted += res.deleted.length;
          } catch (err) {
            pushToast("error", `清理失败: ${String(err)}`);
          }
        }
        pushToast("success", `已安全清理 ${deleted} 个已合入本地源分支`);
        void runScan();
      },
    });
  };

  const handleRebuildTestForPlan = (plan: ReleasePlan) => {
    if (plan.items.length === 0) return;
    if (plan.items.some((i) => i.repoPath.startsWith("demo://"))) {
      pushToast("info", "演示模式下不支持执行真实 test 重组");
      return;
    }
    setConfirmState({
      title: `一键合测：重组各仓库 test 分支`,
      description: `将在「${plan.title}」涉及的 ${plan.items.length} 个仓库中，基于各仓基准线重组 test 分支并合入对应需求分支（自动生成 backupRef 快照）。`,
      confirmLabel: "确认重组 test",
      onConfirm: async () => {
        setConfirmState(null);
        setExecuting(true);
        const entries: ReleaseExecutionEntry[] = [];
        try {
          // 按仓库分组避免同仓库重复重组
          const byRepo = new Map<string, ReleasePlanBranchItem[]>();
          for (const it of plan.items) {
            const arr = byRepo.get(it.repoPath) ?? [];
            arr.push(it);
            byRepo.set(it.repoPath, arr);
          }
          for (const [rp, list] of byRepo.entries()) {
            const repoInfo = discovery?.repos.find((r) => r.repoPath === rp);
            const targetTest = repoInfo?.integrationBranch || "test";
            const base = repoInfo?.baseBranch || list[0].baseBranch || "main";
            try {
              const res = await api.rebuildIntegrationBranch(
                rp,
                targetTest,
                base,
                list.map((x) => x.branch),
                false,
                false
              );
              const failedSteps = res.steps.filter((s) => !s.ok);
              const okCount = res.steps.filter((s) => s.ok).length;
              entries.push({
                repoPath: rp,
                repoName: list[0].repoName,
                sourceBranch: list.map((x) => x.branch).join(", "),
                targetBranch: targetTest,
                ok: res.success && failedSteps.length === 0,
                backupRef: res.backupRef ?? null,
                pushed: res.pushed,
                message:
                  res.success && failedSteps.length === 0
                    ? `已合入 ${okCount} 个分支${res.backupRef ? ` · 快照 ${res.backupRef}` : ""}`
                    : `部分失败：${failedSteps.map((f) => f.branch).join("、") || res.message}`,
              });
            } catch (err) {
              entries.push({
                repoPath: rp,
                repoName: list[0].repoName,
                sourceBranch: list.map((x) => x.branch).join(", "),
                targetBranch: targetTest,
                ok: false,
                backupRef: null,
                pushed: false,
                message: String(err),
              });
            }
          }
          updatePlan(plan.id, (p) => ({
            ...p,
            status: entries.every((e) => e.ok) ? "testing" : p.status,
            executions: [
              {
                id: makeId("exec"),
                executedAt: Date.now(),
                action: "rebuild_test",
                entries,
              },
              ...p.executions,
            ],
          }));
          pushToast(
            entries.every((e) => e.ok) ? "success" : "info",
            `重组 test 完成：成功 ${entries.filter((e) => e.ok).length}/${entries.length}`
          );
          void runScan();
        } finally {
          setExecuting(false);
        }
      },
    });
  };

  const handleExecuteOrderedMerge = (plan: ReleasePlan) => {
    if (plan.items.length === 0) return;
    if (plan.items.some((i) => i.repoPath.startsWith("demo://"))) {
      pushToast("info", "演示模式下不支持执行真实合并");
      return;
    }
    const ordered = [...plan.items].sort((a, b) => a.order - b.order);
    const hasBlocked = ordered.some(
      (it) =>
        selectedPlanPreflights[makeItemKey(it.repoPath, it.branch)]?.status ===
        "blocked"
    );
    if (hasBlocked) {
      pushToast("error", "存在预检阻断项（规则禁止或冲突），请先处理后再执行合并");
      return;
    }
    setConfirmState({
      title: `按顺序执行发布合并（${ordered.length} 项）`,
      description: `将按以下顺序在隔离 Worktree 中合并，并记录每仓库 backupRef 快照：\n${ordered
        .map((it) => `${it.order}. ${it.repoName}: ${it.branch} → ${it.targetBranch}`)
        .join("\n")}${pushAfterMerge ? "\n\n合并成功后将自动推送至远端。" : ""}`,
      confirmLabel: "确认执行合并",
      onConfirm: async () => {
        setConfirmState(null);
        setExecuting(true);
        const entries: ReleaseExecutionEntry[] = [];
        let allOk = true;
        try {
          for (const it of ordered) {
            try {
              const res = await api.executeMerge(
                it.repoPath,
                it.branch,
                it.targetBranch,
                true,
                pushAfterMerge
              );
              entries.push({
                repoPath: it.repoPath,
                repoName: it.repoName,
                sourceBranch: it.branch,
                targetBranch: it.targetBranch,
                ok: res.success,
                backupRef: res.backupRef ?? null,
                pushed: res.pushed,
                message: res.message,
              });
              if (!res.success) {
                allOk = false;
                break;
              }
            } catch (err) {
              allOk = false;
              entries.push({
                repoPath: it.repoPath,
                repoName: it.repoName,
                sourceBranch: it.branch,
                targetBranch: it.targetBranch,
                ok: false,
                backupRef: null,
                pushed: false,
                message: String(err),
              });
              break;
            }
          }
          updatePlan(plan.id, (p) => ({
            ...p,
            status: allOk ? "released" : p.status,
            executions: [
              {
                id: makeId("exec"),
                executedAt: Date.now(),
                action: "merge",
                entries,
              },
              ...p.executions,
            ],
          }));
          const backupSummary = entries
            .filter((e) => e.backupRef)
            .map((e) => `${e.repoName}:${e.backupRef}`)
            .join("、");
          pushToast(
            allOk ? "success" : "error",
            allOk
              ? `全部合并成功！快照：${backupSummary || "已记录"}`
              : `合并中途暂停，可下方一键按 backupRef 回滚已合仓库`
          );
          void runScan();
        } finally {
          setExecuting(false);
        }
      },
    });
  };

  const handleRollbackEntry = (
    planId: string,
    execId: string,
    entry: ReleaseExecutionEntry
  ) => {
    if (!entry.backupRef) return;
    setConfirmState({
      title: `回滚 ${entry.repoName} → ${entry.targetBranch}`,
      description: `将使用快照 ${entry.backupRef} 恢复本地分支 ${entry.targetBranch}。${
        entry.pushed
          ? "\n⚠️ 注意：该次操作曾推送至远端，本地回滚不会自动 force push，请随后自行评估 revert！"
          : ""
      }`,
      confirmLabel: "确认回滚快照",
      danger: true,
      onConfirm: async () => {
        setConfirmState(null);
        try {
          const msg = await api.rollbackBackup(
            entry.repoPath,
            entry.backupRef!,
            entry.targetBranch
          );
          updatePlan(planId, (p) => ({
            ...p,
            executions: p.executions.map((ex) =>
              ex.id !== execId
                ? ex
                : {
                    ...ex,
                    entries: ex.entries.map((en) =>
                      en === entry ? { ...en, rolledBack: true } : en
                    ),
                  }
            ),
          }));
          pushToast("success", `回滚成功（${entry.backupRef}）：${msg}`);
          void runScan();
        } catch (err) {
          pushToast("error", `回滚失败: ${String(err)}`);
        }
      },
    });
  };

  const handleJumpConflict = async (repoPath: string) => {
    if (repoPath.startsWith("demo://")) {
      pushToast("info", "演示模式无法打开真实冲突解决器");
      return;
    }
    onClose();
    await openRepo(repoPath, true, true);
    openConflictResolver();
  };

  const orderedItems = selectedPlan
    ? [...selectedPlan.items].sort((a, b) => a.order - b.order)
    : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-7xl h-[92vh] flex flex-col rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden">
        {/* 顶部栏：第一行标题 + 固定右上角关闭；第二行导航 Tab 与操作 */}
        <div className="px-5 py-3 border-b border-[#1E2636] space-y-2.5 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Rocket className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="truncate">发布大师 · 跨仓需求与发布管控台</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                以「需求/发布单」串起多仓库同名或异名分支：发现防漏发、沙箱预检、重叠文件预警、按序合测/发布与快照回滚。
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
                  ["plans", `发布单 (${kpiStats.active})`, Rocket],
                  ["discover", `智能发现 (${candidates.length})`, Sparkles],
                  ["orphans", `游离雷达 (${orphans.length})`, Radar],
                  ["overlaps", `重叠预警 (${overlapAlerts.length})`, FileWarning],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md cursor-pointer transition-colors ${
                    activeTab === key
                      ? "bg-amber-500/20 text-amber-200 border border-amber-500/40 font-medium"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={scanning}
                onClick={() => void runScan()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-xs text-cyan-300 cursor-pointer"
                title="重新并发扫描所有仓库活跃分支"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${scanning ? "animate-spin" : ""}`}
                />
                <span>刷新扫描</span>
              </button>

              <button
                type="button"
                onClick={handleCreateBlankPlan}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建发布单</span>
              </button>
            </div>
          </div>
        </div>

        {/* 紧凑指标概览条 */}
        <div className="px-5 py-2 border-b border-[#1E2636] bg-[#0F141D] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-4 text-slate-400">
            <span>
              监控仓库：<strong className="text-slate-100">{discovery?.repos.length ?? repoPaths.length}</strong>
            </span>
            <span>
              进行中发布单：<strong className="text-cyan-300">{kpiStats.active}</strong>
            </span>
            <span>
              紧急/Hotfix：<strong className="text-rose-300">{kpiStats.urgent}</strong>
            </span>
            <span>
              待发布：<strong className="text-amber-300">{kpiStats.readyRelease}</strong>
            </span>
            <span>
              游离未归属分支：<strong className={orphans.length > 0 ? "text-amber-300" : "text-emerald-300"}>{orphans.length}</strong>
            </span>
            <span>
              跨单重叠文件：<strong className={overlapAlerts.length > 0 ? "text-rose-300" : "text-emerald-300"}>{overlapAlerts.length}</strong>
            </span>
          </div>
          {scanning && (
            <span className="inline-flex items-center gap-1.5 text-cyan-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              正在扫描各仓库分支状态...
            </span>
          )}
        </div>

        {/* 主体区域 */}
        <div className="flex-1 min-h-0 overflow-hidden flex">
          {/* ========== Tab 1：发布单总览与执行台 ========== */}
          {activeTab === "plans" && (
            <div className="flex-1 min-h-0 flex">
              {/* 左侧发布单列表 */}
              <div className="w-80 shrink-0 border-r border-[#1E2636] bg-[#0F141D] flex flex-col">
                <div className="p-2.5 border-b border-[#1E2636] flex flex-wrap gap-1 text-[10px]">
                  {(
                    [
                      ["active", "未发"],
                      ["urgent", "紧急/补丁"],
                      ["testing", "测试"],
                      ["ready_release", "待发布"],
                      ["released", "已发布"],
                      ["paused", "搁置"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatusFilter(key)}
                      className={`px-2 py-0.5 rounded-md cursor-pointer ${
                        statusFilter === key
                          ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40"
                          : "bg-[#161D2B] text-slate-400 hover:text-slate-200 border border-transparent"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-auto p-2.5 space-y-2">
                  {filteredPlans.length === 0 ? (
                    <div className="py-12 px-4 text-center space-y-2.5 text-xs text-slate-500">
                      <Rocket className="w-7 h-7 mx-auto text-slate-600" />
                      <div>暂无该筛选下的发布单</div>
                      <button
                        type="button"
                        onClick={() => setActiveTab("discover")}
                        className="text-cyan-300 hover:underline cursor-pointer"
                      >
                        去「智能发现」一键聚合分支 →
                      </button>
                    </div>
                  ) : (
                    filteredPlans.map((p) => {
                      const typeMeta = PLAN_TYPE_META[p.type];
                      const statusMeta = PLAN_STATUS_META[p.status];
                      const preMap = preflightByPlan[p.id] ?? {};
                      const preValues = Object.values(preMap);
                      const blockedCnt = preValues.filter((v) => v.status === "blocked").length;
                      const warnCnt = preValues.filter((v) => v.status === "warn").length;
                      const isSel = selectedPlanId === p.id;
                      const isChecked = checkedPlanIds.includes(p.id);
                      return (
                        <div
                          key={p.id}
                          onClick={() => setSelectedPlanId(p.id)}
                          className={`w-full text-left rounded-xl border p-3 space-y-1.5 transition-colors cursor-pointer ${
                            isSel
                              ? "bg-[#192438] border-cyan-500/50"
                              : "bg-[#121721] border-[#1E2636] hover:border-[#2C3A52]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => toggleCheckedPlan(p.id)}
                                className="mt-0.5 accent-amber-400 cursor-pointer shrink-0"
                                title="勾选以合并生成窗口发版通告"
                              />
                              <span className="text-xs font-semibold text-slate-100 leading-snug line-clamp-2">
                                {p.title}
                              </span>
                            </div>
                            <span className={`px-1.5 py-0.5 rounded border text-[9px] shrink-0 ${typeMeta.cls}`}>
                              {typeMeta.label}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] pl-5">
                            <span className={`px-1.5 py-0.5 rounded border ${statusMeta.cls}`}>
                              {statusMeta.label}
                            </span>
                            {p.projectLabel && (
                              <span className="text-slate-400 truncate max-w-[100px]">
                                {p.projectLabel}
                              </span>
                            )}
                            {p.issueKey && (
                              <span className="font-mono-code text-cyan-300/90">
                                {p.issueKey}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5 pl-5">
                            <span>{p.items.length} 个仓库分支</span>
                            {preValues.length > 0 ? (
                              blockedCnt > 0 ? (
                                <span className="text-rose-300">⛔ {blockedCnt} 阻断</span>
                              ) : warnCnt > 0 ? (
                                <span className="text-amber-300">⚠ {warnCnt} 预警</span>
                              ) : (
                                <span className="text-emerald-300">✅ 就绪</span>
                              )
                            ) : (
                              <span>未预检</span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* 多选发布单：生成窗口发版通告 */}
                {checkedPlanIds.length > 0 && (
                  <div className="p-2.5 border-t border-[#1E2636] bg-[#121721] space-y-2 text-[11px] shrink-0">
                    <div className="flex items-center justify-between text-slate-300">
                      <span>
                        已选 <strong className="text-amber-300">{checkedPlanIds.length}</strong> 单合并通告
                      </span>
                      <button
                        type="button"
                        onClick={() => setCheckedPlanIds([])}
                        className="text-slate-500 hover:text-slate-300 cursor-pointer"
                      >
                        清空
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleExportWindowNotice("copy")}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-medium cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>复制通告</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportWindowNotice("download")}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>下载 .md</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 右侧发布单详情工作台 */}
              <div className="flex-1 min-w-0 overflow-auto p-5 space-y-4 text-xs">
                {!selectedPlan ? (
                  <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-400">
                    <Rocket className="w-10 h-10 text-slate-600" />
                    <div className="text-sm font-medium text-slate-300">
                      选择左侧发布单，或新建 / 智能发现一张发布单
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCreateBlankPlan}
                        className="px-3.5 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold cursor-pointer"
                      >
                        新建空白发布单
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("discover")}
                        className="px-3.5 py-1.5 rounded-lg bg-[#161D2B] border border-[#263147] text-amber-200 cursor-pointer"
                      >
                        智能发现跨仓分支
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* 标题与属性编辑区 */}
                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="text"
                          value={selectedPlan.title}
                          onChange={(e) =>
                            updatePlan(selectedPlan.id, (p) => ({
                              ...p,
                              title: e.target.value,
                            }))
                          }
                          placeholder="发布单标题，如：3.0 12月迭代"
                          className="flex-1 min-w-[220px] bg-transparent text-base font-semibold text-slate-100 focus:outline-none border-b border-transparent focus:border-cyan-500 pb-0.5"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void copyTextToClipboard(
                                buildReleaseSummaryMarkdown(
                                  selectedPlan,
                                  selectedPlanPreflights
                                ),
                                "已复制发布单 Markdown 摘要"
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[11px] text-slate-200 cursor-pointer"
                          >
                            <Copy className="w-3 h-3 text-cyan-400" />
                            <span>复制摘要</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePlan(selectedPlan)}
                            className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 cursor-pointer"
                            title="删除发布单"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-[11px]">
                        <label className="space-y-1">
                          <span className="text-slate-500">项目/产品线</span>
                          <input
                            type="text"
                            value={selectedPlan.projectLabel}
                            onChange={(e) =>
                              updatePlan(selectedPlan.id, (p) => ({
                                ...p,
                                projectLabel: e.target.value,
                              }))
                            }
                            placeholder="如 3.0 项目"
                            className="w-full rounded-lg bg-[#121721] border border-[#243044] px-2 py-1 text-slate-200 focus:outline-none focus:border-cyan-500"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-slate-500">需求类型</span>
                          <select
                            value={selectedPlan.type}
                            onChange={(e) =>
                              updatePlan(selectedPlan.id, (p) => ({
                                ...p,
                                type: e.target.value as ReleasePlanType,
                              }))
                            }
                            className="w-full rounded-lg bg-[#121721] border border-[#243044] px-2 py-1 text-slate-200 focus:outline-none focus:border-cyan-500"
                          >
                            {(Object.keys(PLAN_TYPE_META) as ReleasePlanType[]).map(
                              (k) => (
                                <option key={k} value={k}>
                                  {PLAN_TYPE_META[k].label}
                                </option>
                              )
                            )}
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-slate-500">当前状态</span>
                          <select
                            value={selectedPlan.status}
                            onChange={(e) =>
                              updatePlan(selectedPlan.id, (p) => ({
                                ...p,
                                status: e.target.value as ReleasePlanStatus,
                              }))
                            }
                            className="w-full rounded-lg bg-[#121721] border border-[#243044] px-2 py-1 text-slate-200 focus:outline-none focus:border-cyan-500"
                          >
                            {(
                              Object.keys(PLAN_STATUS_META) as ReleasePlanStatus[]
                            ).map((k) => (
                              <option key={k} value={k}>
                                {PLAN_STATUS_META[k].label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-slate-500">发布窗口/版本</span>
                          <input
                            type="text"
                            value={selectedPlan.targetWindow}
                            onChange={(e) =>
                              updatePlan(selectedPlan.id, (p) => ({
                                ...p,
                                targetWindow: e.target.value,
                              }))
                            }
                            placeholder="如 12月迭代 / v3.2"
                            className="w-full rounded-lg bg-[#121721] border border-[#243044] px-2 py-1 text-slate-200 focus:outline-none focus:border-cyan-500"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-slate-500">关联单号</span>
                          <input
                            type="text"
                            value={selectedPlan.issueKey}
                            onChange={(e) =>
                              updatePlan(selectedPlan.id, (p) => ({
                                ...p,
                                issueKey: e.target.value,
                              }))
                            }
                            placeholder="如 ERP-204"
                            className="w-full rounded-lg bg-[#121721] border border-[#243044] px-2 py-1 font-mono-code text-slate-200 focus:outline-none focus:border-cyan-500"
                          />
                        </label>
                      </div>

                      <input
                        type="text"
                        value={selectedPlan.notes}
                        onChange={(e) =>
                          updatePlan(selectedPlan.id, (p) => ({
                            ...p,
                            notes: e.target.value,
                          }))
                        }
                        placeholder="补充说明 / 联调注意事项 / 上线顺序备注..."
                        className="w-full rounded-lg bg-[#121721] border border-[#1E2636] px-2.5 py-1.5 text-[11px] text-slate-300 focus:outline-none focus:border-cyan-500"
                      />
                    </div>

                    {/* 关联仓库分支列表 + 预检引擎 */}
                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] overflow-hidden">
                      <div className="px-4 py-2.5 bg-[#121721] border-b border-[#1E2636] flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-slate-100 flex items-center gap-2">
                          <GitBranch className="w-4 h-4 text-cyan-400" />
                          <span>关联仓库分支与发布顺序（{orderedItems.length}）</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={openLinkedCreateModal}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-emerald-300 cursor-pointer"
                          >
                            <GitBranchPlus className="w-3.5 h-3.5" />
                            <span>联动建分支</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAddRepoPath(discovery?.repos[0]?.repoPath ?? "");
                              setAddTargetBranch(
                                discovery?.repos[0]?.baseBranch ?? "main"
                              );
                              setAddBranchOpen((v) => !v);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>添加已有分支</span>
                          </button>
                          <button
                            type="button"
                            disabled={preflighting || orderedItems.length === 0}
                            onClick={() => void handleFetchAndPreflight(selectedPlan)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-sky-300 cursor-pointer"
                            title="先并发 Fetch 所有涉及仓库最新远端状态，再执行全量预检"
                          >
                            <CloudDownload className="w-3.5 h-3.5" />
                            <span>Fetch 并预检</span>
                          </button>
                          <button
                            type="button"
                            disabled={preflighting || orderedItems.length === 0}
                            onClick={() => void handleRunPreflight(selectedPlan)}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
                          >
                            {preflighting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ShieldCheck className="w-3.5 h-3.5" />
                            )}
                            <span>一键全量预检</span>
                          </button>
                        </div>
                      </div>

                      {/* 手动添加已有分支行 */}
                      {addBranchOpen && (
                        <div className="px-4 py-2.5 bg-[#0F141D] border-b border-[#1E2636] flex flex-wrap items-center gap-2 text-[11px]">
                          <select
                            value={addRepoPath}
                            onChange={(e) => {
                              const rp = e.target.value;
                              setAddRepoPath(rp);
                              const info = discovery?.repos.find(
                                (r) => r.repoPath === rp
                              );
                              if (info) setAddTargetBranch(info.baseBranch || "main");
                            }}
                            className="rounded-lg bg-[#121721] border border-[#243044] px-2 py-1 text-slate-200"
                          >
                            {(discovery?.repos ?? []).map((r) => (
                              <option key={r.repoPath} value={r.repoPath}>
                                {r.repoName}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            list="gbs-release-branch-options"
                            value={addBranchName}
                            onChange={(e) => setAddBranchName(e.target.value)}
                            placeholder="源分支名（可异名）"
                            className="w-52 rounded-lg bg-[#121721] border border-[#243044] px-2 py-1 font-mono-code text-slate-200 focus:outline-none focus:border-cyan-500"
                          />
                          <datalist id="gbs-release-branch-options">
                            {(
                              discovery?.repos.find((r) => r.repoPath === addRepoPath)
                                ?.branches ?? []
                            ).map((b) => (
                              <option key={b.name} value={b.name} />
                            ))}
                          </datalist>
                          <span className="text-slate-500">→ 目标</span>
                          <input
                            type="text"
                            value={addTargetBranch}
                            onChange={(e) => setAddTargetBranch(e.target.value)}
                            placeholder="main"
                            className="w-32 rounded-lg bg-[#121721] border border-[#243044] px-2 py-1 font-mono-code text-slate-200"
                          />
                          <button
                            type="button"
                            onClick={handleAddManualBranch}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                          >
                            添加
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddBranchOpen(false)}
                            className="px-2 py-1 text-slate-400 cursor-pointer"
                          >
                            取消
                          </button>
                        </div>
                      )}

                      {orderedItems.length === 0 ? (
                        <div className="py-10 text-center text-slate-500 space-y-1">
                          <div>暂未绑定任何分支</div>
                          <div className="text-[11px]">
                            可点击上方「联动建分支」批量创建，或「添加已有分支」挂载同名/异名分支
                          </div>
                        </div>
                      ) : (
                        <div className="divide-y divide-[#161D2B]">
                          {orderedItems.map((it, idx) => {
                            const lookup = branchLookup.get(
                              makeItemKey(it.repoPath, it.branch)
                            );
                            const pre =
                              selectedPlanPreflights[
                                makeItemKey(it.repoPath, it.branch)
                              ];
                            return (
                              <div
                                key={it.id}
                                className="px-4 py-3 space-y-2 hover:bg-[#161D2B]/70 transition-colors"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    {/* 顺序调整 */}
                                    <div className="flex items-center gap-0.5 text-slate-500 shrink-0">
                                      <span className="w-5 h-5 rounded bg-[#161D2B] text-center leading-5 font-mono-code text-[10px] text-slate-300">
                                        {it.order}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => handleMoveItem(it.id, -1)}
                                        className="p-0.5 hover:text-cyan-300 disabled:opacity-25 cursor-pointer"
                                        title="提前顺序"
                                      >
                                        <ArrowUp className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === orderedItems.length - 1}
                                        onClick={() => handleMoveItem(it.id, 1)}
                                        className="p-0.5 hover:text-cyan-300 disabled:opacity-25 cursor-pointer"
                                        title="延后顺序"
                                      >
                                        <ArrowDown className="w-3 h-3" />
                                      </button>
                                    </div>

                                    <span className="inline-flex items-center gap-1 font-semibold text-slate-100">
                                      <FolderGit2 className="w-3.5 h-3.5 text-cyan-400" />
                                      {it.repoName}
                                    </span>

                                    <span className="px-2 py-0.5 rounded bg-[#161D2B] border border-[#243044] font-mono-code text-[11px] text-cyan-200">
                                      {it.branch}
                                    </span>
                                    <span className="text-slate-500">→</span>
                                    <input
                                      type="text"
                                      value={it.targetBranch}
                                      onChange={(e) =>
                                        updatePlan(selectedPlan.id, (p) => ({
                                          ...p,
                                          items: p.items.map((x) =>
                                            x.id === it.id
                                              ? { ...x, targetBranch: e.target.value }
                                              : x
                                          ),
                                        }))
                                      }
                                      className="w-28 rounded bg-[#121721] border border-[#243044] px-1.5 py-0.5 font-mono-code text-[11px] text-emerald-300 focus:outline-none focus:border-cyan-500"
                                      title="可为每个仓库单独设置目标分支"
                                    />
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                    {lookup ? (
                                      <>
                                        <span className="font-mono-code text-cyan-300">
                                          +{lookup.branch.aheadOfBase}
                                        </span>
                                        <span className="font-mono-code text-amber-300">
                                          -{lookup.branch.behindOfBase}
                                        </span>
                                        {lookup.branch.unpushed > 0 && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px]">
                                            未推 {lookup.branch.unpushed}
                                          </span>
                                        )}
                                        {lookup.branch.mergedIntoIntegration && (
                                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px]">
                                            已合 test
                                          </span>
                                        )}
                                        {lookup.branch.mergedIntoBase && (
                                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">
                                            已合主干
                                          </span>
                                        )}
                                        {lookup.repo.dirtyFiles > 0 && (
                                          <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[10px]">
                                            脏 {lookup.repo.dirtyFiles}
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <span className="text-[10px] text-rose-300">
                                        未在扫描结果中找到该分支
                                      </span>
                                    )}

                                    {pre && (
                                      <span
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                          pre.status === "ready"
                                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                                            : pre.status === "warn"
                                            ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                                            : "bg-rose-500/15 text-rose-300 border-rose-500/40"
                                        }`}
                                      >
                                        {pre.status === "ready" ? (
                                          <CheckCircle2 className="w-3 h-3" />
                                        ) : pre.status === "warn" ? (
                                          <AlertTriangle className="w-3 h-3" />
                                        ) : (
                                          <XCircle className="w-3 h-3" />
                                        )}
                                        <span>
                                          {pre.status === "ready"
                                            ? `就绪 (${pre.commitsToMerge})`
                                            : pre.status === "warn"
                                            ? "预警"
                                            : "阻断"}
                                        </span>
                                      </span>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => handleRemoveItem(it.id)}
                                      className="p-1 rounded hover:bg-rose-500/15 text-slate-500 hover:text-rose-300 cursor-pointer"
                                      title="从本发布单移除"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {pre && pre.messages.length > 0 && (
                                  <div className="pl-7 space-y-1 text-[11px]">
                                    <div className="flex flex-wrap gap-1.5">
                                      {pre.messages.map((m, mi) => (
                                        <span
                                          key={mi}
                                          className={`px-2 py-0.5 rounded ${
                                            pre.status === "blocked"
                                              ? "bg-rose-500/10 text-rose-200"
                                              : "bg-amber-500/10 text-amber-200"
                                          }`}
                                        >
                                          {m}
                                        </span>
                                      ))}
                                    </div>
                                    {pre.conflictFiles.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-2 pt-1">
                                        <span className="text-rose-300 font-mono-code text-[10px]">
                                          冲突文件：{pre.conflictFiles.join("、")}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleJumpConflict(it.repoPath)
                                          }
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 text-[10px] cursor-pointer"
                                        >
                                          <Wrench className="w-3 h-3" />
                                          <span>打开该仓解决冲突</span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* 执行操作栏 */}
                      {orderedItems.length > 0 && (
                        <div className="px-4 py-3 bg-[#0F141D] border-t border-[#1E2636] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={pushAfterMerge}
                              onChange={(e) => setPushAfterMerge(e.target.checked)}
                              className="accent-cyan-500"
                            />
                            <span>正式合并后自动推送到 origin</span>
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={executing}
                              onClick={() => handleRebuildTestForPlan(selectedPlan)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-sky-300 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>一键合测 (重组 test)</span>
                            </button>
                            <button
                              type="button"
                              disabled={executing}
                              onClick={() => handleExecuteOrderedMerge(selectedPlan)}
                              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
                            >
                              {executing ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <GitMerge className="w-3.5 h-3.5" />
                              )}
                              <span>按序执行合并</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 发布后一键收尾：统一打 Tag 与安全清理已合入源分支 */}
                    {orderedItems.length > 0 &&
                      (selectedPlan.status === "released" ||
                        orderedItems.some(
                          (it) =>
                            branchLookup.get(makeItemKey(it.repoPath, it.branch))
                              ?.branch.mergedIntoBase
                        )) && (
                        <div className="rounded-xl border border-emerald-500/35 bg-[#0B0E14] p-4 space-y-3">
                          <div className="font-semibold text-emerald-300 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5">
                              <Tag className="w-4 h-4" />
                              发布收尾：跨仓统一打 Tag &amp; 清理已合入分支
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCleanMergedBranches(selectedPlan)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-[11px] font-medium cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>清理已合入源分支</span>
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <input
                              type="text"
                              value={batchTagName}
                              onChange={(e) => setBatchTagName(e.target.value)}
                              placeholder="统一 Tag 名，如 v3.2.0"
                              className="w-44 rounded-lg bg-[#121721] border border-[#243044] px-2.5 py-1 font-mono-code text-slate-100 focus:outline-none focus:border-emerald-500"
                            />
                            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={batchTagPush}
                                onChange={(e) => setBatchTagPush(e.target.checked)}
                                className="accent-emerald-500"
                              />
                              <span>同时推送远端</span>
                            </label>
                            <button
                              type="button"
                              disabled={tagging || !batchTagName.trim()}
                              onClick={() => void handleBatchCreateTag(selectedPlan)}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
                            >
                              {tagging && <Loader2 className="w-3 h-3 animate-spin" />}
                              <span>为本单所有仓库打标</span>
                            </button>
                          </div>
                        </div>
                      )}

                    {/* 上线检查清单 */}
                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-2.5">
                      <div className="font-semibold text-slate-200 flex items-center justify-between">
                        <span>上线检查清单（非代码项防遗漏）</span>
                        <span className="text-[10px] font-mono-code text-slate-400">
                          已完成 {selectedPlan.checklist.filter((c) => c.done).length} /{" "}
                          {selectedPlan.checklist.length}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {selectedPlan.checklist.map((chk) => (
                          <div
                            key={chk.id}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={chk.done}
                                onChange={(e) =>
                                  updatePlan(selectedPlan.id, (p) => ({
                                    ...p,
                                    checklist: p.checklist.map((c) =>
                                      c.id === chk.id
                                        ? { ...c, done: e.target.checked }
                                        : c
                                    ),
                                  }))
                                }
                                className="accent-emerald-500"
                              />
                              <span
                                className={
                                  chk.done
                                    ? "line-through text-slate-500"
                                    : "text-slate-200"
                                }
                              >
                                {chk.text}
                              </span>
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                updatePlan(selectedPlan.id, (p) => ({
                                  ...p,
                                  checklist: p.checklist.filter(
                                    (c) => c.id !== chk.id
                                  ),
                                }))
                              }
                              className="text-slate-500 hover:text-rose-300 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newCheckText.trim()) return;
                          updatePlan(selectedPlan.id, (p) => ({
                            ...p,
                            checklist: [
                              ...p.checklist,
                              {
                                id: makeId("chk"),
                                text: newCheckText.trim(),
                                done: false,
                              },
                            ],
                          }));
                          setNewCheckText("");
                        }}
                        className="flex items-center gap-2 pt-1"
                      >
                        <input
                          type="text"
                          value={newCheckText}
                          onChange={(e) => setNewCheckText(e.target.value)}
                          placeholder="新增检查项，如：App 提审版本号升至 3.2.1"
                          className="flex-1 rounded-lg bg-[#121721] border border-[#243044] px-2.5 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1 rounded-lg bg-[#161D2B] border border-[#263147] text-[11px] text-cyan-300 cursor-pointer"
                        >
                          添加
                        </button>
                      </form>
                    </div>

                    {/* 执行记录与批次快照回滚 */}
                    {selectedPlan.executions.length > 0 && (
                      <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-2.5">
                        <div className="font-semibold text-slate-200">
                          执行日志与安全快照回滚（backupRef）
                        </div>
                        <div className="space-y-2">
                          {selectedPlan.executions.map((ex) => (
                            <div
                              key={ex.id}
                              className="rounded-lg border border-[#1E2636] bg-[#121721] p-3 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-slate-200">
                                  {ex.action === "rebuild_test"
                                    ? "一键合测（重组 test）"
                                    : "按序发布合并"}
                                </span>
                                <span className="text-slate-500 font-mono-code">
                                  {new Date(ex.executedAt).toLocaleString("zh-CN")}
                                </span>
                              </div>
                              <div className="divide-y divide-[#1A2130]">
                                {ex.entries.map((en, idx) => (
                                  <div
                                    key={idx}
                                    className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                  >
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          className={
                                            en.ok
                                              ? "text-emerald-300"
                                              : "text-rose-300"
                                          }
                                        >
                                          {en.ok ? "✓" : "✗"} {en.repoName}
                                        </span>
                                        <span className="font-mono-code text-slate-400">
                                          {en.sourceBranch} → {en.targetBranch}
                                        </span>
                                        {en.pushed && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[9px]">
                                            已推送远端
                                          </span>
                                        )}
                                        {en.rolledBack && (
                                          <span className="px-1.5 py-0.5 rounded bg-slate-500/20 text-slate-300 text-[9px]">
                                            已回滚
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] text-slate-400">
                                        {en.message}
                                        {en.backupRef && (
                                          <span className="ml-2 font-mono-code text-cyan-300">
                                            快照：{en.backupRef}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    {en.backupRef && !en.rolledBack && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleRollbackEntry(
                                            selectedPlan.id,
                                            ex.id,
                                            en
                                          )
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-[10px] cursor-pointer shrink-0"
                                      >
                                        <Undo2 className="w-3 h-3" />
                                        <span>回滚</span>
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* ========== Tab 2：智能发现（同名 / 单号 / 近似名） ========== */}
          {activeTab === "discover" && (
            <div className="flex-1 overflow-auto p-5 space-y-4 text-xs">
              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 text-[11px] text-slate-300">
                自动按 <strong>① 精确同名</strong>、<strong>② 跨仓同单号（ERP-204 / #3012 及你配置的 Issue 正则）</strong>、
                <strong>③ 近似词根（去除 -web/-api/-app 等后缀）</strong> 推荐候选发布单；不会强制绑定，点「一键生成发布单」即可成单。
              </div>

              {candidates.length === 0 ? (
                <div className="py-16 text-center text-slate-400 space-y-2">
                  <Sparkles className="w-8 h-8 mx-auto text-slate-600" />
                  <div>暂未发现新的跨仓可聚合候选分支</div>
                  <div className="text-[11px] text-slate-500">
                    若你的需求分支尚未纳入发布单，可切换到「游离雷达」查看所有未归属的活跃分支。
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {candidates.map((cand) => (
                    <div
                      key={cand.id}
                      className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                                cand.kind === "exact_name"
                                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                                  : cand.kind === "issue_key"
                                  ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/35"
                                  : "bg-violet-500/15 text-violet-300 border-violet-500/35"
                              }`}
                            >
                              {cand.kind === "exact_name"
                                ? "同名聚合"
                                : cand.kind === "issue_key"
                                ? "同单号"
                                : "近似词根"}
                            </span>
                            <span className="font-semibold text-slate-100 truncate">
                              {cand.title}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {cand.reason}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCreateFromCandidate(cand)}
                          className="px-3 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[11px] shrink-0 cursor-pointer"
                        >
                          一键生成发布单
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {cand.refs.map((ref) => (
                          <div
                            key={makeItemKey(ref.repoPath, ref.branch.name)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#121721] border border-[#1E2636] flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="font-semibold text-slate-200 shrink-0">
                                {ref.repoName}
                              </span>
                              <span className="font-mono-code text-cyan-300 truncate">
                                {ref.branch.name}
                              </span>
                            </div>
                            <span className="font-mono-code text-[10px] text-slate-400 shrink-0">
                              +{ref.branch.aheadOfBase}/-{ref.branch.behindOfBase}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========== Tab 3：游离分支雷达（防漏发兜底） ========== */}
          {activeTab === "orphans" && (
            <div className="flex-1 overflow-auto p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-slate-400">
                  展示所有相对主干有新提交（<code className="font-mono-code">ahead &gt; 0</code>）、尚未合入、且<strong>未挂载到任何未归档发布单</strong>的分支——哪怕分支名完全随机，发版前也不会漏。
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={orphanKeyword}
                    onChange={(e) => setOrphanKeyword(e.target.value)}
                    placeholder="过滤仓库/分支/单号..."
                    className="w-44 rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlySelfOrphans}
                      onChange={(e) => setOnlySelfOrphans(e.target.checked)}
                      className="accent-cyan-500"
                    />
                    <span>仅看我最近提交</span>
                  </label>
                </div>
              </div>

              {orphans.length === 0 ? (
                <div className="py-16 text-center text-emerald-300 space-y-1">
                  <CheckCircle2 className="w-8 h-8 mx-auto" />
                  <div>太棒了，当前没有未归属的游离活跃分支！</div>
                </div>
              ) : (
                <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1E2636] bg-[#121721] text-slate-400">
                        <th className="py-2.5 px-4 font-medium">仓库</th>
                        <th className="py-2.5 px-3 font-medium">分支</th>
                        <th className="py-2.5 px-3 font-medium">领先/落后</th>
                        <th className="py-2.5 px-3 font-medium">最近提交</th>
                        <th className="py-2.5 px-4 font-medium text-right">
                          归入操作
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#161D2B]">
                      {orphans.map((o) => (
                        <tr
                          key={makeItemKey(o.repoPath, o.branch.name)}
                          className="hover:bg-[#121721]/60"
                        >
                          <td className="py-2.5 px-4 font-semibold text-slate-200">
                            {o.repoName}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono-code text-cyan-300">
                              {o.branch.name}
                            </div>
                            {o.branch.issueKeys.length > 0 && (
                              <div className="text-[10px] font-mono-code text-amber-300/90 mt-0.5">
                                {o.branch.issueKeys.join(" ")}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono-code text-[11px]">
                            <span className="text-cyan-300">
                              +{o.branch.aheadOfBase}
                            </span>
                            {" / "}
                            <span className="text-amber-300">
                              -{o.branch.behindOfBase}
                            </span>
                            {o.branch.unpushed > 0 && (
                              <span className="ml-1.5 text-[10px] text-amber-300">
                                (未推{o.branch.unpushed})
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-300 max-w-xs truncate">
                            <div>{o.branch.lastCommitSubject}</div>
                            <div className="text-[10px] text-slate-500">
                              {o.branch.lastCommitAuthor} ·{" "}
                              {formatRelativeTime(o.branch.lastCommitTs)}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                            {selectedPlan && (
                              <button
                                type="button"
                                onClick={() => handleAttachOrphanToSelected(o)}
                                className="px-2 py-1 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[10px] text-cyan-300 cursor-pointer"
                              >
                                加入当前单
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCreateFromOrphan(o)}
                              className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[10px] text-emerald-200 cursor-pointer"
                            >
                              新建发布单
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ========== Tab 4：跨需求重叠文件热点预警 ========== */}
          {activeTab === "overlaps" && (
            <div className="flex-1 overflow-auto p-5 space-y-3 text-xs">
              <div className="text-[11px] text-slate-400">
                自动对比所有<strong>进行中发布单</strong>在同一仓库内改动过的文件，提前预警“先合 A 需求可能导致 B 需求冲突”的热点文件。
              </div>

              {overlapAlerts.length === 0 ? (
                <div className="py-16 text-center text-emerald-300 space-y-1">
                  <CheckCircle2 className="w-8 h-8 mx-auto" />
                  <div>当前各进行中发布单之间暂无重叠改动文件</div>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/35 bg-[#0B0E14] overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1E2636] bg-[#121721] text-slate-400">
                        <th className="py-2.5 px-4 font-medium">仓库</th>
                        <th className="py-2.5 px-3 font-medium">重叠文件</th>
                        <th className="py-2.5 px-4 font-medium">
                          同时涉及的发布单 / 分支
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#161D2B]">
                      {overlapAlerts.map((a) => (
                        <tr key={`${a.repoPath}::${a.file}`}>
                          <td className="py-2.5 px-4 font-semibold text-slate-200">
                            {a.repoName}
                          </td>
                          <td className="py-2.5 px-3 font-mono-code text-amber-300">
                            {a.file}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              {a.branches.map((b, i) => (
                                <span
                                  key={i}
                                  className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] text-rose-200"
                                >
                                  {b.label} ·{" "}
                                  <code className="font-mono-code">{b.branch}</code>
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 联动新建分支子弹窗（支持每仓独立微调分支名） */}
      {linkedModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#253046] bg-[#121721] p-5 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <GitBranchPlus className="w-4 h-4 text-emerald-400" />
                <span>联动新建分支并自动挂载</span>
              </h4>
              <button
                type="button"
                onClick={() => setLinkedModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-slate-400">
                  统一分支名（会自动同步到所有勾选仓库；下方每行仍可单独改名）
                </span>
                <input
                  type="text"
                  value={linkedCommonName}
                  onChange={(e) => applyCommonNameToChecked(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0E14] border border-cyan-500/50 px-3 py-1.5 font-mono-code text-slate-100 focus:outline-none"
                />
              </label>

              <div className="max-h-64 overflow-auto rounded-lg border border-[#1E2636] divide-y divide-[#161D2B] bg-[#0B0E14]">
                {linkedRows.map((row, idx) => (
                  <div
                    key={row.repoPath}
                    className="px-3 py-2 flex flex-wrap items-center gap-2"
                  >
                    <label className="flex items-center gap-2 w-40 shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={row.checked}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setLinkedRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    checked,
                                    branchName:
                                      checked && !r.branchName.trim()
                                        ? linkedCommonName
                                        : r.branchName,
                                  }
                                : r
                            )
                          );
                        }}
                        className="accent-cyan-500"
                      />
                      <span className="font-medium text-slate-200 truncate">
                        {row.repoName}
                      </span>
                    </label>
                    <input
                      type="text"
                      value={row.branchName}
                      disabled={!row.checked}
                      onChange={(e) =>
                        setLinkedRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, branchName: e.target.value } : r
                          )
                        )
                      }
                      className="flex-1 min-w-[140px] rounded bg-[#121721] border border-[#243044] px-2 py-1 font-mono-code text-[11px] text-cyan-200 disabled:opacity-40"
                    />
                    <span className="text-slate-500 text-[10px]">基于</span>
                    <input
                      type="text"
                      value={row.baseBranch}
                      disabled={!row.checked}
                      onChange={(e) =>
                        setLinkedRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, baseBranch: e.target.value, targetBranch: e.target.value }
                              : r
                          )
                        )
                      }
                      className="w-24 rounded bg-[#121721] border border-[#243044] px-2 py-1 font-mono-code text-[11px] text-emerald-300 disabled:opacity-40"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-4 pt-1 text-[11px] text-slate-300">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkedCheckout}
                    onChange={(e) => setLinkedCheckout(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>创建后自动切换</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkedPush}
                    onChange={(e) => setLinkedPush(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>同时推送远端</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLinkedModalOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-[#1A2232] text-slate-300 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={linkedCreating}
                onClick={() => void handleConfirmLinkedCreate()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
              >
                {linkedCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>创建并绑定到发布单</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 二次确认对话框 */}
      {confirmState && (
        <div className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#253046] bg-[#121721] p-5 space-y-4 text-xs shadow-2xl">
            <div className="text-sm font-semibold text-slate-100">
              {confirmState.title}
            </div>
            <div className="text-slate-300 whitespace-pre-line leading-relaxed">
              {confirmState.description}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                className="px-3 py-1.5 rounded-lg bg-[#1A2232] text-slate-300 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void confirmState.onConfirm()}
                className={`px-4 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  confirmState.danger
                    ? "bg-rose-500 hover:bg-rose-400 text-white"
                    : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                }`}
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
