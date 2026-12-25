import {
  Check,
  FileCode2,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { WorkflowConfig } from "../types/git";

interface WorkflowConfigModalProps {
  open: boolean;
  onClose: () => void;
}

export function WorkflowConfigModal({
  open,
  onClose,
}: WorkflowConfigModalProps) {
  const { snapshot, managedRepoPaths, isDemoMode, pushToast, openRepo } =
    useRepoStore();

  const [config, setConfig] = useState<WorkflowConfig | null>(null);
  const [syncTargets, setSyncTargets] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && snapshot) {
      setConfig(JSON.parse(JSON.stringify(snapshot.config)) as WorkflowConfig);
      setSyncTargets(new Set());
    }
  }, [open, snapshot]);

  if (!open || !snapshot || !config) return null;

  const otherRepos = managedRepoPaths.filter(
    (p) => p !== snapshot.repoPath && !p.startsWith("demo://")
  );

  const handleSave = async () => {
    if (isDemoMode) {
      pushToast("info", "演示模式下不支持保存工作流配置");
      return;
    }
    setSaving(true);
    try {
      await api.saveWorkflowConfig(snapshot.repoPath, config);
      if (syncTargets.size > 0) {
        const res = await api.syncWorkflowConfigToRepos(
          config,
          Array.from(syncTargets)
        );
        const okCount = res.filter((r) => r.ok).length;
        pushToast(
          "success",
          `已保存当前仓库规范，并同步到 ${okCount}/${res.length} 个关联仓库`
        );
      } else {
        pushToast("success", "已保存当前仓库 .git-workflow.json 规范");
      }
      await openRepo(snapshot.repoPath, true, true);
      onClose();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[88vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-cyan-400" />
              <span>分支治理规范可视化编辑器 (.git-workflow.json)</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              自定义分支识别正则、保护属性、禁止流向规则与 Hotfix 追踪范围，并可一键同步到其他多仓项目。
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

        <div className="p-5 overflow-auto flex-1 space-y-5 text-xs">
          {/* 分支角色与正则 */}
          <section className="space-y-2">
            <div className="font-semibold text-slate-200">
              分支匹配规则 (branches)
            </div>
            <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#151B26]">
              {Object.entries(config.branches).map(([key, rule]) => (
                <div
                  key={key}
                  className="p-3 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                >
                  <div className="md:col-span-2 font-mono-code font-semibold text-cyan-300">
                    {key}
                  </div>
                  <div className="md:col-span-4">
                    <input
                      type="text"
                      value={rule.pattern}
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfig((prev) =>
                          prev
                            ? {
                                ...prev,
                                branches: {
                                  ...prev.branches,
                                  [key]: { ...rule, pattern: val },
                                },
                              }
                            : prev
                        );
                      }}
                      className="w-full rounded bg-[#0F141D] border border-[#243044] px-2 py-1 font-mono-code text-[11px] text-slate-100"
                    />
                  </div>
                  <div className="md:col-span-2 font-mono-code text-[11px] text-slate-400">
                    role: {rule.role}
                  </div>
                  <div className="md:col-span-4 flex items-center gap-3 text-[11px]">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.protected}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setConfig((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  branches: {
                                    ...prev.branches,
                                    [key]: { ...rule, protected: checked },
                                  },
                                }
                              : prev
                          );
                        }}
                        className="accent-amber-500"
                      />
                      <span>受保护</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.rebuildable}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setConfig((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  branches: {
                                    ...prev.branches,
                                    [key]: { ...rule, rebuildable: checked },
                                  },
                                }
                              : prev
                          );
                        }}
                        className="accent-cyan-500"
                      />
                      <span>可重组</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 禁止流向规则 */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                <span>禁止流向拦截规则 (flowRules.deny)</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) =>
                    prev
                      ? {
                          ...prev,
                          flowRules: {
                            ...prev.flowRules,
                            deny: [
                              ...prev.flowRules.deny,
                              {
                                from: "integration",
                                to: "feature",
                                reason: "禁止测试分支向业务分支回流",
                              },
                            ],
                          },
                        }
                      : prev
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[11px] text-cyan-300 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>添加规则</span>
              </button>
            </div>
            <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#151B26]">
              {config.flowRules.deny.map((rule, idx) => (
                <div
                  key={idx}
                  className="p-2.5 flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={rule.from}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConfig((prev) =>
                        prev
                          ? {
                              ...prev,
                              flowRules: {
                                deny: prev.flowRules.deny.map((d, i) =>
                                  i === idx ? { ...d, from: val } : d
                                ),
                              },
                            }
                          : prev
                      );
                    }}
                    className="w-24 rounded bg-[#0F141D] border border-[#243044] px-2 py-1 font-mono-code text-[11px] text-rose-300"
                  />
                  <span className="text-slate-500">→</span>
                  <input
                    type="text"
                    value={rule.to}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConfig((prev) =>
                        prev
                          ? {
                              ...prev,
                              flowRules: {
                                deny: prev.flowRules.deny.map((d, i) =>
                                  i === idx ? { ...d, to: val } : d
                                ),
                              },
                            }
                          : prev
                      );
                    }}
                    className="w-24 rounded bg-[#0F141D] border border-[#243044] px-2 py-1 font-mono-code text-[11px] text-amber-300"
                  />
                  <input
                    type="text"
                    value={rule.reason}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConfig((prev) =>
                        prev
                          ? {
                              ...prev,
                              flowRules: {
                                deny: prev.flowRules.deny.map((d, i) =>
                                  i === idx ? { ...d, reason: val } : d
                                ),
                              },
                            }
                          : prev
                      );
                    }}
                    className="flex-1 min-w-[180px] rounded bg-[#0F141D] border border-[#243044] px-2 py-1 text-[11px] text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) =>
                        prev
                          ? {
                              ...prev,
                              flowRules: {
                                deny: prev.flowRules.deny.filter(
                                  (_, i) => i !== idx
                                ),
                              },
                            }
                          : prev
                      )
                    }
                    className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* 同步到其他仓库 */}
          {otherRepos.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">
                  同步此规范到其他已纳管仓库（可选）
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSyncTargets(
                      syncTargets.size === otherRepos.length
                        ? new Set()
                        : new Set(otherRepos)
                    )
                  }
                  className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                >
                  {syncTargets.size === otherRepos.length ? "取消全选" : "全选其他仓库"}
                </button>
              </div>
              <div className="max-h-36 overflow-auto rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#151B26]">
                {otherRepos.map((repo) => {
                  const checked = syncTargets.has(repo);
                  return (
                    <label
                      key={repo}
                      className="px-3 py-2 flex items-center gap-2 cursor-pointer hover:bg-[#131924]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSyncTargets((prev) => {
                            const next = new Set(prev);
                            if (next.has(repo)) next.delete(repo);
                            else next.add(repo);
                            return next;
                          })
                        }
                        className="accent-cyan-500"
                      />
                      <span className="font-mono-code text-[11px] text-slate-200 truncate">
                        {repo}
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || isDemoMode}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
          >
            {saving ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>
              {saving
                ? "保存中..."
                : syncTargets.size > 0
                ? `保存并同步 (${syncTargets.size} 仓)`
                : "保存到 .git-workflow.json"}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
