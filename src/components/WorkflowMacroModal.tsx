import {
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { safeStorage } from "../api/storage";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";

const MACROS_STORAGE_KEY = "git-branch-studio:workflow-macros";

export type MacroStepType =
  | "fetch_all"
  | "pull_base"
  | "merge_base_into_current"
  | "push_current"
  | "rebuild_test";

export interface WorkflowMacro {
  id: string;
  name: string;
  steps: MacroStepType[];
}

const STEP_LABELS: Record<MacroStepType, string> = {
  fetch_all: "1. Fetch 全量远端分支 (--prune)",
  pull_base: "2. 更新同步主干分支 (Fast-Forward)",
  merge_base_into_current: "3. 将主干最新代码安全合入当前分支",
  push_current: "4. 推送当前分支到 origin",
  rebuild_test: "5. 将当前分支纳入 test 重组（自动存快照）",
};

const DEFAULT_MACROS: WorkflowMacro[] = [
  {
    id: "daily-sync",
    name: "日常同步主干并合入当前分支",
    steps: ["fetch_all", "merge_base_into_current"],
  },
  {
    id: "feature-ready-test",
    name: "同步主干 → 推远端 → 重组进 test",
    steps: ["fetch_all", "merge_base_into_current", "push_current", "rebuild_test"],
  },
];

function loadMacros(): WorkflowMacro[] {
  try {
    const raw = safeStorage.getItem(MACROS_STORAGE_KEY);
    if (!raw) return DEFAULT_MACROS;
    const parsed = JSON.parse(raw) as WorkflowMacro[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_MACROS;
  } catch {
    return DEFAULT_MACROS;
  }
}

interface WorkflowMacroModalProps {
  open: boolean;
  onClose: () => void;
}

export function WorkflowMacroModal({ open, onClose }: WorkflowMacroModalProps) {
  const {
    snapshot,
    isDemoMode,
    pushToast,
    fetchAllRemote,
    pushBranch,
    openRepo,
    openConflictResolver,
  } = useRepoStore();

  const [macros, setMacros] = useState<WorkflowMacro[]>(loadMacros);
  const [newName, setNewName] = useState("");
  const [newSteps, setNewSteps] = useState<MacroStepType[]>([
    "fetch_all",
    "merge_base_into_current",
  ]);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [stepLogs, setStepLogs] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setStepLogs([]);
      setMacros(loadMacros());
    }
  }, [open]);

  if (!open || !snapshot) return null;

  const saveAllMacros = (next: WorkflowMacro[]) => {
    setMacros(next);
    try {
      safeStorage.setItem(MACROS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 忽略存储异常
    }
  };

  const handleCreateMacro = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || newSteps.length === 0) return;
    const next: WorkflowMacro[] = [
      ...macros,
      {
        id: `macro-${Date.now()}`,
        name: newName.trim(),
        steps: newSteps,
      },
    ];
    saveAllMacros(next);
    setNewName("");
  };

  const runMacro = async (macro: WorkflowMacro) => {
    if (isDemoMode) {
      pushToast("info", "演示模式下不支持执行工作流宏");
      return;
    }
    if (runningId) return;
    setRunningId(macro.id);
    const logs: string[] = [`▶ 开始执行工作流宏「${macro.name}」`];
    setStepLogs([...logs]);

    const repoPath = snapshot.repoPath;
    const baseBranch = snapshot.baseBranch || "main";
    const curBranch = snapshot.currentBranch;

    try {
      for (const step of macro.steps) {
        logs.push(`⏳ ${STEP_LABELS[step]}...`);
        setStepLogs([...logs]);

        if (step === "fetch_all") {
          await fetchAllRemote(repoPath, undefined, true);
          logs.push("✓ Fetch 完成");
        } else if (step === "pull_base") {
          const res = await api.pullBranch(repoPath, {
            remote: "origin",
            remoteBranch: baseBranch,
            rebase: false,
            noCommit: false,
            includeLog: false,
            noFf: false,
          });
          if (!res.ok) {
            logs.push(`✖ 拉取主干中断：${res.message}`);
            setStepLogs([...logs]);
            pushToast("error", res.message);
            return;
          }
          logs.push(`✓ ${res.message}`);
        } else if (step === "merge_base_into_current") {
          if (curBranch === baseBranch) {
            logs.push("• 当前已在主干分支，跳过合入");
          } else {
            const preview = await api.previewMerge(repoPath, baseBranch, curBranch);
            if (!preview.ruleAllowed) {
              logs.push(`✖ 流向规范拦截：${preview.ruleReason ?? "禁止合入"}`);
              setStepLogs([...logs]);
              return;
            }
            if (preview.hasConflicts) {
              logs.push(`✖ 预检发现冲突文件：${preview.conflictFiles.join(", ")}`);
              setStepLogs([...logs]);
              pushToast("error", "工作流宏已安全暂停：检测到代码冲突");
              return;
            }
            const mRes = await api.executeMerge(
              repoPath,
              baseBranch,
              curBranch,
              false,
              false
            );
            if (!mRes.success) {
              logs.push(`✖ 合入失败：${mRes.message}`);
              setStepLogs([...logs]);
              openConflictResolver();
              return;
            }
            logs.push(`✓ 已将 ${baseBranch} 合入 ${curBranch}`);
          }
        } else if (step === "push_current") {
          await pushBranch(curBranch);
          logs.push(`✓ 已触发推送 ${curBranch}`);
        } else if (step === "rebuild_test") {
          const res = await api.rebuildIntegrationBranch(
            repoPath,
            "test",
            baseBranch,
            [curBranch],
            false,
            false
          );
          if (!res.success) {
            logs.push(`✖ 重组 test 失败：${res.message}`);
            setStepLogs([...logs]);
            return;
          }
          logs.push(`✓ ${res.message}`);
        }
        setStepLogs([...logs]);
      }

      logs.push("🎉 工作流宏全部步骤执行完成！");
      setStepLogs([...logs]);
      pushToast("success", `工作流宏「${macro.name}」执行完成`);
      await openRepo(repoPath, true, true);
    } catch (err) {
      logs.push(`✖ 执行异常：${String(err)}`);
      setStepLogs([...logs]);
      pushToast("error", String(err));
    } finally {
      setRunningId(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[86vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <span>一键工作流宏 (Workflow Macros)</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              将高频多步 Git 操作编排为一键组合流水线，每步均受流向规则保护，遇到冲突自动安全停下。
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

        <div className="p-5 overflow-auto flex-1 space-y-4 text-xs">
          <div className="space-y-2.5">
            {macros.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="font-semibold text-slate-100">{m.name}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {m.steps.map((st) => (
                      <span
                        key={st}
                        className="px-2 py-0.5 rounded bg-[#161D2B] border border-[#263147] text-[10px] text-cyan-300"
                      >
                        {STEP_LABELS[st]}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={Boolean(runningId) || isDemoMode}
                    onClick={() => void runMacro(m)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
                  >
                    {runningId === m.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>{runningId === m.id ? "执行中..." : "一键执行"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      saveAllMacros(macros.filter((x) => x.id !== m.id))
                    }
                    className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                    title="删除宏"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {stepLogs.length > 0 && (
            <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3 space-y-1">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />
                <span>执行追踪日志</span>
              </div>
              <pre className="max-h-36 overflow-auto font-mono-code text-[11px] text-slate-300 whitespace-pre-wrap">
                {stepLogs.join("\n")}
              </pre>
            </div>
          )}

          {/* 新建宏 */}
          <form
            onSubmit={handleCreateMacro}
            className="rounded-xl border border-[#1E2636] bg-[#0F141D] p-4 space-y-3"
          >
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-cyan-400" />
              <span>新增自定义工作流宏</span>
            </div>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="输入宏名称，如：下班前同步并提测"
              className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-cyan-500"
            />
            <div className="flex flex-wrap gap-2">
              {(Object.keys(STEP_LABELS) as MacroStepType[]).map((st) => {
                const checked = newSteps.includes(st);
                return (
                  <label
                    key={st}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer flex items-center gap-1.5 ${
                      checked
                        ? "bg-cyan-500/20 border-cyan-500/40 text-cyan-200"
                        : "bg-[#0B0E14] border-[#263147] text-slate-400"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setNewSteps((prev) =>
                          prev.includes(st)
                            ? prev.filter((x) => x !== st)
                            : [...prev, st]
                        )
                      }
                      className="accent-cyan-500"
                    />
                    <span>{STEP_LABELS[st]}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!newName.trim() || newSteps.length === 0}
                className="px-3.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-cyan-300 font-medium cursor-pointer"
              >
                保存宏模板
              </button>
            </div>
          </form>
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
