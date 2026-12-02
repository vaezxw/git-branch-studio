import {
  AlertOctagon,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";
import { getRoleMeta } from "../utils/roles";

export function RebuildTestModal() {
  const {
    snapshot,
    rebuildModalOpen,
    rebuildingTest,
    rebuildResult,
    closeRebuildModal,
    runRebuildTest,
  } = useRepoStore();

  const [baseBranch, setBaseBranch] = useState("main");
  const [targetBranch, setTargetBranch] = useState("test");
  const [orderedCandidates, setOrderedCandidates] = useState<string[]>([]);
  const [selectedSet, setSelectedSet] = useState<Set<string>>(new Set());
  const [pushForce, setPushForce] = useState(false);

  const candidateMap = useMemo(() => {
    const map = new Map<
      string,
      NonNullable<typeof snapshot>["branches"][number]
    >();
    if (!snapshot) return map;
    for (const b of snapshot.branches) {
      map.set(b.name, b);
    }
    return map;
  }, [snapshot]);

  useEffect(() => {
    if (rebuildModalOpen && snapshot) {
      setBaseBranch(snapshot.baseBranch);
      const existingTest = snapshot.branches.find(
        (b) => b.role === "integration" && !b.isRemoteOnly
      );
      setTargetBranch(existingTest ? existingTest.name : "test");

      const candidates = snapshot.branches
        .filter((b) => b.role === "feature" || b.role === "hotfix")
        .map((b) => b.name);
      setOrderedCandidates(candidates);
      setSelectedSet(new Set(candidates));
      setPushForce(false);
    }
  }, [rebuildModalOpen, snapshot]);

  if (!rebuildModalOpen || !snapshot) return null;

  const selectedBranches = orderedCandidates.filter((name) =>
    selectedSet.has(name)
  );

  const toggleBranch = (name: string) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= orderedCandidates.length) return;
    setOrderedCandidates((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden flex flex-col max-h-[86vh]">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-amber-400" />
              测试分支一键安全重组（Rebuild Test）
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              在隔离临时 Worktree 中基于干净基线逐个合入所选需求，随时安全剔除延期分支；重建前会自动留存原指针快照。
            </p>
          </div>
          <button
            onClick={closeRebuildModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-auto text-xs flex-1">
          {/* 基准与目标 */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-slate-300 font-medium block">
                1. 干净基线分支
              </label>
              <select
                value={baseBranch}
                onChange={(e) => setBaseBranch(e.target.value)}
                className="w-full rounded-lg bg-[#0B0E14] border border-[#1E2636] px-3 py-2 text-slate-100 font-mono-code focus:outline-none focus:border-amber-500"
              >
                {snapshot.branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} ({b.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-slate-300 font-medium block">
                2. 待重建的集成分支名
              </label>
              <input
                type="text"
                value={targetBranch}
                onChange={(e) => setTargetBranch(e.target.value)}
                placeholder="test"
                className="w-full rounded-lg bg-[#0B0E14] border border-[#1E2636] px-3 py-2 text-slate-100 font-mono-code focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          {/* 勾选及排序合入分支 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-300 font-medium">
                3. 勾选本次进入测试的分支并确认合并顺序（已选{" "}
                <strong className="text-amber-300">
                  {selectedBranches.length}
                </strong>{" "}
                个）
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedSet(new Set(orderedCandidates))}
                  className="text-cyan-300 hover:underline cursor-pointer"
                >
                  全选
                </button>
                <span className="text-slate-600">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedSet(new Set())}
                  className="text-slate-400 hover:underline cursor-pointer"
                >
                  清空
                </button>
              </div>
            </div>

            {orderedCandidates.length === 0 ? (
              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-6 text-center text-slate-400">
                当前仓库未检测到 feat/* 或 hotfix/* 候选分支。
              </div>
            ) : (
              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#161C28] max-h-56 overflow-auto">
                {orderedCandidates.map((name, idx) => {
                  const info = candidateMap.get(name);
                  const checked = selectedSet.has(name);
                  const roleMeta = getRoleMeta(info?.role ?? "feature");

                  return (
                    <div
                      key={name}
                      className={`px-3 py-2.5 flex items-center justify-between gap-3 ${
                        checked ? "bg-[#111827]/70" : "opacity-60"
                      }`}
                    >
                      <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleBranch(name)}
                          className="accent-amber-500 shrink-0"
                        />
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] shrink-0 ${roleMeta.badgeClass}`}
                        >
                          {info?.role}
                        </span>
                        <div className="min-w-0">
                          <div className="font-mono-code font-medium text-slate-100 truncate">
                            {name}
                          </div>
                          {info?.subject && (
                            <div className="text-[11px] text-slate-500 truncate">
                              {info.subject}
                            </div>
                          )}
                        </div>
                      </label>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveItem(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 rounded hover:bg-[#1E2636] disabled:opacity-25 text-slate-400 cursor-pointer"
                          title="上移优先级"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveItem(idx, 1)}
                          disabled={idx === orderedCandidates.length - 1}
                          className="p-1 rounded hover:bg-[#1E2636] disabled:opacity-25 text-slate-400 cursor-pointer"
                          title="下移优先级"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={pushForce}
              onChange={(e) => setPushForce(e.target.checked)}
              className="accent-amber-500"
            />
            <span>
              重建完成后使用 <code className="font-mono-code text-amber-300">git push --force-with-lease</code> 同步更新远端 {targetBranch}
            </span>
          </label>

          {/* 预演或执行步骤反馈 */}
          {rebuildResult && (
            <div
              className={`rounded-xl border p-4 space-y-2.5 ${
                rebuildResult.success
                  ? "border-emerald-500/40 bg-emerald-500/10"
                  : "border-rose-500/40 bg-rose-500/10"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {rebuildResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertOctagon className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <div className="font-semibold text-slate-100">
                    {rebuildResult.message}
                  </div>
                  {rebuildResult.backupRef && (
                    <div className="text-[11px] font-mono-code text-emerald-300/90">
                      已保存原分支回滚快照：{rebuildResult.backupRef}
                    </div>
                  )}
                </div>
              </div>

              {rebuildResult.steps.length > 0 && (
                <div className="rounded-lg bg-[#0B0E14]/90 border border-[#1E2636] divide-y divide-[#161C28]">
                  {rebuildResult.steps.map((step, i) => (
                    <div key={step.branch} className="px-3 py-2 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-code text-slate-200">
                          {i + 1}. {step.branch}
                        </span>
                        <span
                          className={
                            step.ok ? "text-emerald-400" : "text-rose-400 font-medium"
                          }
                        >
                          {step.ok ? "通过" : step.message}
                        </span>
                      </div>
                      {step.conflictFiles.length > 0 && (
                        <div className="text-[11px] font-mono-code text-rose-300 pl-3">
                          冲突文件：{step.conflictFiles.join("、")}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#1E2636] bg-[#0F141D] flex items-center justify-between shrink-0">
          <button
            type="button"
            disabled={rebuildingTest || !targetBranch.trim()}
            onClick={() =>
              void runRebuildTest(
                targetBranch,
                baseBranch,
                selectedBranches,
                true,
                false
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#192233] hover:bg-[#233047] disabled:opacity-40 border border-[#2B3750] text-cyan-200 text-xs font-medium cursor-pointer"
          >
            {rebuildingTest ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FlaskConical className="w-3.5 h-3.5" />
            )}
            <span>Dry-run 顺序冲突预演</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeRebuildModal}
              className="px-3.5 py-2 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-xs text-slate-300 cursor-pointer"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={rebuildingTest || !targetBranch.trim()}
              onClick={() =>
                void runRebuildTest(
                  targetBranch,
                  baseBranch,
                  selectedBranches,
                  false,
                  pushForce
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              {rebuildingTest && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>确认重建 {targetBranch}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
