import {
  AlertTriangle,
  ArrowDownToLine,
  Check,
  ChevronDown,
  Cloud,
  GitBranch,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRepoStore } from "../stores/useRepoStore";
import type { RemoteBranchInfo, RemoteInfo } from "../types/git";
import {
  checkFlowRuleClient,
  classifyBranchClient,
  formatRelativeTime,
  getRoleMeta,
  stripRemotePrefixClient,
} from "../utils/roles";
import { ThemedSelect } from "./ThemedSelect";

export function PullBranchModal() {
  const {
    snapshot,
    isDemoMode,
    pullModalOpen,
    pullModalPresetRemote,
    pullModalPresetBranch,
    pullingBranch,
    fetchingRemote,
    closePullModal,
    pullBranchAction,
    fetchAllRemote,
  } = useRepoStore();

  const [selectedRemote, setSelectedRemote] = useState("origin");
  const [selectedRemoteBranch, setSelectedRemoteBranch] = useState("");
  const [commitImmediately, setCommitImmediately] = useState(true);
  const [includeLog, setIncludeLog] = useState(false);
  const [noFf, setNoFf] = useState(false);
  const [rebase, setRebase] = useState(false);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [branchSearch, setBranchSearch] = useState("");
  const [dropdownPos, setDropdownPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    openUpward: boolean;
  }>({ top: 0, left: 0, width: 320, openUpward: false });
  const dropdownRef = useRef<HTMLDivElement>(null);
  const branchBtnRef = useRef<HTMLButtonElement>(null);
  const dropdownMenuRef = useRef<HTMLDivElement>(null);
  const lastInitKeyRef = useRef<string | null>(null);

  const remotes: RemoteInfo[] = useMemo(() => {
    if (!snapshot) return [];
    if (snapshot.remotes && snapshot.remotes.length > 0) {
      return snapshot.remotes;
    }
    if (snapshot.remoteUrl) {
      return [{ name: "origin", url: snapshot.remoteUrl }];
    }
    return [];
  }, [snapshot]);

  const remoteNames = useMemo(() => remotes.map((r) => r.name), [remotes]);

  // 仅在弹窗新打开或切换目标仓库/预设参数时初始化默认选区，防止弹窗内点「刷新」清空勾选状态
  useEffect(() => {
    if (!pullModalOpen || !snapshot) {
      lastInitKeyRef.current = null;
      return;
    }
    const initKey = `${snapshot.repoPath}|${pullModalPresetRemote ?? ""}|${
      pullModalPresetBranch ?? ""
    }`;
    if (lastInitKeyRef.current === initKey) {
      return;
    }
    lastInitKeyRef.current = initKey;

    const currentLocalObj = snapshot.branches.find(
      (b) => !b.isRemoteOnly && b.name === snapshot.currentBranch
    );
    const upstream = currentLocalObj?.upstreamName ?? "";
    const upstreamParts = upstream.includes("/")
      ? [
          upstream.slice(0, upstream.indexOf("/")),
          upstream.slice(upstream.indexOf("/") + 1),
        ]
      : null;

    const initialRemote =
      (pullModalPresetRemote &&
        remotes.some((r) => r.name === pullModalPresetRemote) &&
        pullModalPresetRemote) ||
      (upstreamParts &&
        remotes.some((r) => r.name === upstreamParts[0]) &&
        upstreamParts[0]) ||
      (remotes.some((r) => r.name === "origin")
        ? "origin"
        : remotes[0]?.name ?? "origin");

    setSelectedRemote(initialRemote);

    const candidateBranches = (snapshot.remoteBranches ?? []).filter(
      (rb) => rb.remoteName === initialRemote
    );

    const presetShort = pullModalPresetBranch
      ? stripRemotePrefixClient(pullModalPresetBranch, remoteNames)
      : "";

    let initialBranch = "";
    if (presetShort && candidateBranches.some((b) => b.shortName === presetShort)) {
      initialBranch = presetShort;
    } else if (
      upstreamParts &&
      upstreamParts[0] === initialRemote &&
      candidateBranches.some((b) => b.shortName === upstreamParts[1])
    ) {
      initialBranch = upstreamParts[1];
    } else if (
      candidateBranches.some((b) => b.shortName === snapshot.currentBranch)
    ) {
      initialBranch = snapshot.currentBranch;
    }

    setSelectedRemoteBranch(initialBranch);
    setCommitImmediately(true);
    setIncludeLog(false);
    setNoFf(false);
    setRebase(false);
    setBranchSearch("");
    setDropdownOpen(false);
  }, [
    pullModalOpen,
    snapshot,
    pullModalPresetRemote,
    pullModalPresetBranch,
    remotes,
    remoteNames,
  ]);

  const updateDropdownPos = useCallback(() => {
    const el = branchBtnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 260 && rect.top > spaceBelow;
    const width = Math.max(rect.width, 320);
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - width - 8)
    );
    if (openUpward) {
      setDropdownPos({
        bottom: window.innerHeight - rect.top + 6,
        left,
        width,
        openUpward: true,
      });
    } else {
      setDropdownPos({
        top: rect.bottom + 6,
        left,
        width,
        openUpward: false,
      });
    }
  }, []);

  // 点击下拉外部关闭搜索选择面板，并动态保持 Portal 定位
  useEffect(() => {
    if (!dropdownOpen) return;
    updateDropdownPos();

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (dropdownRef.current?.contains(target)) return;
      if (dropdownMenuRef.current?.contains(target)) return;
      setDropdownOpen(false);
    };
    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && dropdownMenuRef.current?.contains(target)) return;
      updateDropdownPos();
    };
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("resize", updateDropdownPos);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("resize", updateDropdownPos);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [dropdownOpen, updateDropdownPos]);

  // Esc 优先关闭下拉，其次关闭弹窗
  useEffect(() => {
    if (!pullModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (dropdownOpen) {
          setDropdownOpen(false);
        } else if (!pullingBranch) {
          closePullModal();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pullModalOpen, dropdownOpen, pullingBranch, closePullModal]);

  const branchesOfRemote: RemoteBranchInfo[] = useMemo(() => {
    if (!snapshot) return [];
    return (snapshot.remoteBranches ?? []).filter(
      (rb) => rb.remoteName === selectedRemote
    );
  }, [snapshot, selectedRemote]);

  const filteredRemoteBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    if (!q) return branchesOfRemote;
    return branchesOfRemote.filter(
      (rb) =>
        rb.shortName.toLowerCase().includes(q) ||
        rb.subject.toLowerCase().includes(q)
    );
  }, [branchesOfRemote, branchSearch]);

  if (!pullModalOpen || !snapshot) return null;

  const activeRemoteObj = remotes.find((r) => r.name === selectedRemote);
  const currentLocalBranch = snapshot.currentBranch;
  const isDetachedHead = currentLocalBranch === "HEAD";

  const localBranchObj = snapshot.branches.find(
    (b) => !b.isRemoteOnly && b.name === currentLocalBranch
  );
  const localRole = localBranchObj
    ? localBranchObj.role
    : classifyBranchClient(currentLocalBranch, snapshot.config, remoteNames)
        .role;
  const localRoleMeta = getRoleMeta(localRole);

  const selectedRemoteObj = branchesOfRemote.find(
    (rb) => rb.shortName === selectedRemoteBranch
  );
  const sourceRole = selectedRemoteBranch
    ? selectedRemoteObj?.role ??
      classifyBranchClient(selectedRemoteBranch, snapshot.config, remoteNames)
        .role
    : "";
  const sourceRoleMeta = sourceRole ? getRoleMeta(sourceRole) : null;

  const flowDenyReason =
    !isDetachedHead && selectedRemoteBranch && sourceRole
      ? checkFlowRuleClient(sourceRole, localRole, snapshot.config)
      : null;

  const isCrossBranchPull =
    Boolean(selectedRemoteBranch) &&
    !isDetachedHead &&
    !flowDenyReason &&
    selectedRemoteBranch !== currentLocalBranch;

  const handleRemoteChange = (nextRemote: string) => {
    setSelectedRemote(nextRemote);
    setBranchSearch("");
    setDropdownOpen(false);

    const nextCandidates = (snapshot.remoteBranches ?? []).filter(
      (rb) => rb.remoteName === nextRemote
    );
    if (nextCandidates.some((b) => b.shortName === currentLocalBranch)) {
      setSelectedRemoteBranch(currentLocalBranch);
    } else if (
      selectedRemoteBranch &&
      nextCandidates.some((b) => b.shortName === selectedRemoteBranch)
    ) {
      // 保留同名分支
    } else {
      setSelectedRemoteBranch("");
    }
  };

  const canSubmit =
    !isDemoMode &&
    !pullingBranch &&
    !isDetachedHead &&
    Boolean(selectedRemote.trim()) &&
    Boolean(selectedRemoteBranch.trim()) &&
    !flowDenyReason;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    await pullBranchAction({
      remote: selectedRemote.trim(),
      remoteBranch: selectedRemoteBranch.trim(),
      rebase,
      noCommit: !commitImmediately,
      includeLog,
      noFf,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-xl rounded-2xl bg-[#111622] border border-[#263147] shadow-2xl overflow-hidden flex flex-col"
      >
        {/* 弹窗顶栏 */}
        <div className="px-5 py-3.5 border-b border-[#1E2636] flex items-center justify-between bg-[#141B29]">
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              拉取远端更新 (Git Pull)
            </h3>
          </div>
          <button
            type="button"
            disabled={pullingBranch}
            onClick={closePullModal}
            className="p-1 rounded-lg hover:bg-[#1E2738] text-slate-400 hover:text-slate-200 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体表单 */}
        <div className="p-5 space-y-4 text-xs overflow-y-auto max-h-[82vh]">
          {/* 1. 从远端拉取 */}
          <div className="space-y-1.5">
            <label className="block text-slate-300 font-medium">
              从远端拉取
            </label>
            <ThemedSelect
              value={selectedRemote}
              onChange={handleRemoteChange}
              disabled={remotes.length === 0 || pullingBranch}
              placeholder="未配置远程仓库"
              options={remotes.map((r) => ({
                value: r.name,
                label: r.name,
              }))}
              size="md"
              mono
              className="w-full"
            />
            <div className="px-3 py-1.5 rounded-lg bg-[#0B0E14]/70 border border-[#1B2231] text-[11px] font-mono-code text-slate-400 truncate flex items-center gap-1.5">
              <Cloud className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="truncate">
                {activeRemoteObj?.url || "未检测到远端仓库地址"}
              </span>
            </div>
          </div>

          {/* 2. 要拉取的远端分支 + 刷新按钮 */}
          <div className="space-y-1.5" ref={dropdownRef}>
            <label className="block text-slate-300 font-medium">
              要拉取的远端分支
            </label>
            <div className="flex items-stretch gap-2">
              <div className="relative flex-1 min-w-0">
                <button
                  ref={branchBtnRef}
                  type="button"
                  disabled={pullingBranch || remotes.length === 0}
                  onClick={() => setDropdownOpen((v) => !v)}
                  className="gbs-glass-inset w-full h-9 px-3 rounded-lg bg-[#0B0E14] border border-[#263147] hover:border-[#344462] text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {selectedRemoteBranch ? (
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor:
                            sourceRoleMeta?.accentColor ?? "#64748b",
                        }}
                      />
                      <span className="font-mono-code font-medium text-slate-100 truncate">
                        {selectedRemoteBranch}
                      </span>
                      {sourceRoleMeta && (
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] shrink-0 ${sourceRoleMeta.badgeClass}`}
                        >
                          {sourceRole}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-slate-500">
                      {branchesOfRemote.length > 0
                        ? "请选择远端分支..."
                        : `远端 ${selectedRemote} 暂无缓存分支，请点击右侧刷新`}
                    </span>
                  )}
                  <ChevronDown
                    data-open={dropdownOpen ? "true" : "false"}
                    className="gbs-chevron w-3.5 h-3.5 text-slate-500 shrink-0"
                  />
                </button>

                {/* 下拉搜索面板（Portal 到 body 彻底避免嵌套模糊透底重影） */}
                {dropdownOpen &&
                  createPortal(
                    <div
                      ref={dropdownMenuRef}
                      className="gbs-popover gbs-animate-popover fixed z-[10000] rounded-xl bg-[#0F141D] border border-[#2D3B55] shadow-2xl overflow-hidden text-xs"
                      style={{
                        top: dropdownPos.openUpward
                          ? undefined
                          : `${dropdownPos.top}px`,
                        bottom: dropdownPos.openUpward
                          ? `${dropdownPos.bottom}px`
                          : undefined,
                        left: `${dropdownPos.left}px`,
                        width: `${dropdownPos.width}px`,
                        transformOrigin: dropdownPos.openUpward
                          ? "bottom center"
                          : "top center",
                      }}
                    >
                      <div className="p-2 border-b border-[#1E2636] flex items-center gap-1.5 bg-[#141B29]">
                        <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <input
                          type="text"
                          autoFocus
                          value={branchSearch}
                          onChange={(e) => setBranchSearch(e.target.value)}
                          placeholder={`搜索 ${selectedRemote} 的分支或提交...`}
                          className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                        />
                        {branchSearch && (
                          <button
                            type="button"
                            onClick={() => setBranchSearch("")}
                            className="text-slate-500 hover:text-slate-300 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
                        {filteredRemoteBranches.length === 0 ? (
                          <div className="px-3 py-4 text-center text-[11px] text-slate-500">
                            {branchesOfRemote.length === 0
                              ? "未找到远端分支，请点击右侧「刷新」执行 Fetch"
                              : "没有匹配的远端分支"}
                          </div>
                        ) : (
                          filteredRemoteBranches.map((rb) => {
                            const meta = getRoleMeta(rb.role);
                            const isChosen =
                              rb.shortName === selectedRemoteBranch;
                            const rbDeny = checkFlowRuleClient(
                              rb.role,
                              localRole,
                              snapshot.config
                            );
                            return (
                              <button
                                key={rb.name}
                                type="button"
                                onClick={() => {
                                  setSelectedRemoteBranch(rb.shortName);
                                  setDropdownOpen(false);
                                }}
                                className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                  isChosen
                                    ? "bg-cyan-500/18 text-cyan-300"
                                    : "hover:bg-[#172030] text-slate-100"
                                }`}
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{
                                        backgroundColor: meta.accentColor,
                                      }}
                                    />
                                    <span
                                      className={`font-mono-code font-semibold truncate ${
                                        isChosen
                                          ? "text-cyan-300"
                                          : "text-slate-100"
                                      }`}
                                    >
                                      {rb.shortName}
                                    </span>
                                    {rb.shortName === currentLocalBranch && (
                                      <span className="px-1.5 py-0 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] shrink-0">
                                        同名分支
                                      </span>
                                    )}
                                    {rbDeny && (
                                      <span className="px-1.5 py-0 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px] shrink-0">
                                        规范禁止
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate pl-3">
                                    {rb.commitHash} ·{" "}
                                    {rb.subject || "(无提交信息)"}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[10px] text-slate-500">
                                    {formatRelativeTime(rb.commitTime)}
                                  </span>
                                  {isChosen && (
                                    <Check className="w-3.5 h-3.5 text-cyan-400" />
                                  )}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>,
                    document.body
                  )}
              </div>

              <button
                type="button"
                disabled={fetchingRemote || pullingBranch || isDemoMode || remotes.length === 0}
                onClick={() => void fetchAllRemote(snapshot.repoPath, selectedRemote, true)}
                className="px-3 h-9 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-200 flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40 transition-colors"
                title={`立即执行 git fetch ${selectedRemote} --prune 刷新远端分支列表`}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-sky-400 ${
                    fetchingRemote ? "animate-spin" : ""
                  }`}
                />
                <span>刷新</span>
              </button>
            </div>
          </div>

          {/* 3. 拉取到本地的分支 */}
          <div className="rounded-xl bg-[#0B0E14] border border-[#1E2636] px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="text-slate-400 shrink-0">拉取到本地的分支</span>
            <div className="flex items-center gap-2 min-w-0">
              <GitBranch
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: localRoleMeta.accentColor }}
              />
              <span className="font-mono-code font-semibold text-slate-100 truncate">
                {isDetachedHead ? "游离 HEAD（不可拉取）" : currentLocalBranch}
              </span>
              {!isDetachedHead && (
                <span
                  className={`px-1.5 py-0.5 rounded border text-[10px] shrink-0 ${localRoleMeta.badgeClass}`}
                >
                  {localRole}
                </span>
              )}
              {localBranchObj?.upstreamBehind ? (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 font-mono-code text-[10px] shrink-0">
                  ↓{localBranchObj.upstreamBehind}
                </span>
              ) : null}
            </div>
          </div>

          {/* 4. 实时规范拦截或跨分支/工作区提示 */}
          {isDetachedHead && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold">当前处于游离 HEAD 状态</div>
                <div className="text-[11px] text-rose-200/80">
                  请先在左侧分支树切换到具体的本地分支后再执行拉取。
                </div>
              </div>
            </div>
          )}

          {flowDenyReason && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-950/50 p-3 text-rose-200 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-rose-100">
                  已触发分支治理规范拦截（禁止拉取）
                </div>
                <div className="text-[11px] leading-relaxed text-rose-200/90">
                  {flowDenyReason}
                </div>
                <div className="text-[11px] font-mono-code text-rose-300/80">
                  拦截路径: {selectedRemote}/{selectedRemoteBranch} ({sourceRole})
                  {" → "}
                  {currentLocalBranch} ({localRole})
                </div>
              </div>
            </div>
          )}

          {isCrossBranchPull && (
            <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
              <span>
                将把远端{" "}
                <strong className="font-mono-code text-sky-100">
                  {selectedRemote}/{selectedRemoteBranch}
                </strong>{" "}
                的最新代码合入当前分支{" "}
                <strong className="font-mono-code text-sky-100">
                  {currentLocalBranch}
                </strong>
                。
              </span>
            </div>
          )}

          {snapshot.dirtyFiles > 0 && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>
                工作区当前有{" "}
                <strong className="font-mono-code">{snapshot.dirtyFiles}</strong>{" "}
                个未提交变更
                {rebase
                  ? "，Git Rebase 变基通常要求工作区保持干净，请先提交或还原改动。"
                  : "；若远程更新触及同文件可能会触发冲突提示，请注意检查。"}
              </span>
            </div>
          )}

          {/* 5. SourceTree 风格拉取选项 */}
          <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14]/70 p-3.5 space-y-2.5">
            <div className="text-[11px] font-medium text-slate-400">选项</div>

            <label
              className={`flex items-center gap-2 ${
                rebase ? "opacity-45 cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <input
                type="checkbox"
                checked={commitImmediately}
                disabled={rebase || pullingBranch}
                onChange={(e) => setCommitImmediately(e.target.checked)}
                className="accent-cyan-500"
              />
              <span className="text-slate-200">
                立即提交合并的改动
                <span className="text-slate-500 ml-1.5">
                  （取消勾选等价于 --no-commit）
                </span>
              </span>
            </label>

            <label
              className={`flex items-center gap-2 ${
                rebase ? "opacity-45 cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <input
                type="checkbox"
                checked={includeLog}
                disabled={rebase || pullingBranch}
                onChange={(e) => setIncludeLog(e.target.checked)}
                className="accent-cyan-500"
              />
              <span className="text-slate-200">
                包括被合并提交的信息内容
                <span className="text-slate-500 ml-1.5">(--log)</span>
              </span>
            </label>

            <label
              className={`flex items-center gap-2 ${
                rebase ? "opacity-45 cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <input
                type="checkbox"
                checked={noFf}
                disabled={rebase || pullingBranch}
                onChange={(e) => setNoFf(e.target.checked)}
                className="accent-cyan-500"
              />
              <span className="text-slate-200">
                无论快进更新是否可以被执行都创建一个新的提交
                <span className="text-slate-500 ml-1.5">(--no-ff)</span>
              </span>
            </label>

            <div className="pt-1 border-t border-[#182030]">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rebase}
                  disabled={pullingBranch}
                  onChange={(e) => setRebase(e.target.checked)}
                  className="accent-amber-500 mt-0.5"
                />
                <span className="text-slate-200">
                  用变基代替合并
                  <span className="text-amber-300/90 ml-1">
                    （警告：请确保您还没有推送您的变更）
                  </span>
                  <span className="text-slate-500 ml-1">(--rebase)</span>
                </span>
              </label>
            </div>
          </div>

          {isDemoMode && (
            <div className="text-[11px] text-amber-300/90">
              当前为只读演示模式，无法真实执行 Git Pull 操作。
            </div>
          )}
        </div>

        {/* 底部操作按钮 */}
        <div className="px-5 py-3.5 border-t border-[#1E2636] bg-[#141B29] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={pullingBranch}
            onClick={closePullModal}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#232E44] border border-[#2D3B55] text-slate-300 text-xs cursor-pointer disabled:opacity-40"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="px-5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            {pullingBranch ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>拉取中...</span>
              </>
            ) : (
              <>
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>拉取</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
