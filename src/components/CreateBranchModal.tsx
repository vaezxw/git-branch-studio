import { GitBranchPlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";
import { ThemedSelect } from "./ThemedSelect";

interface ScenarioOption {
  id: string;
  label: string;
  prefix: string;
  fixedName?: string;
  placeholder: string;
  desc: string;
  defaultCheckout: boolean;
}

const SCENARIOS: ScenarioOption[] = [
  {
    id: "feat",
    label: "迭代需求 (feat/)",
    prefix: "feat/",
    placeholder: "JIRA-102-export-excel",
    desc: "从标准主干切出，联调合入 test，验收后合入 release",
    defaultCheckout: true,
  },
  {
    id: "test",
    label: "集成测试 (test)",
    prefix: "",
    fixedName: "test",
    placeholder: "test",
    desc: "创建干净的 test 集成测试分支（已有多个需求时也可直接用顶部「重组 test」批量合入）",
    defaultCheckout: false,
  },
  {
    id: "hotfix",
    label: "线上紧急修复 (hotfix/)",
    prefix: "hotfix/",
    placeholder: "fix-login-timeout",
    desc: "从线上基线切出，修复完成后须回流各活跃分支",
    defaultCheckout: true,
  },
  {
    id: "release",
    label: "封版回归 (release/)",
    prefix: "release/",
    placeholder: "v1.4.0",
    desc: "发版窗口从主干切出，用于封版 QA 回归",
    defaultCheckout: false,
  },
  {
    id: "custom",
    label: "客户定制线 (custom/)",
    prefix: "custom/",
    placeholder: "client-acme",
    desc: "长期独立定制分支，仅允许主干单向同步更新",
    defaultCheckout: true,
  },
];

export function CreateBranchModal() {
  const {
    snapshot,
    tags,
    createBranchModalOpen,
    createBranchPresetBase,
    creatingBranch,
    closeCreateBranchModal,
    submitCreateBranch,
  } = useRepoStore();

  const [scenarioId, setScenarioId] = useState("feat");
  const [slug, setSlug] = useState("");
  const [baseBranch, setBaseBranch] = useState("");
  const [checkout, setCheckout] = useState(true);
  const [pushToRemote, setPushToRemote] = useState(false);

  useEffect(() => {
    if (createBranchModalOpen && snapshot) {
      const presetBranch = createBranchPresetBase
        ? snapshot.branches.find(
            (b) => b.name === createBranchPresetBase && b.role !== "integration"
          )
        : undefined;
      const presetTag =
        !presetBranch && createBranchPresetBase
          ? tags.find((t) => t.name === createBranchPresetBase)
          : undefined;
      setBaseBranch(
        presetBranch
          ? presetBranch.name
          : presetTag
          ? presetTag.name
          : snapshot.baseBranch
      );
      setSlug("");
      setScenarioId("feat");
      setCheckout(true);
      setPushToRemote(false);
    }
  }, [createBranchModalOpen, createBranchPresetBase, snapshot, tags]);

  if (!createBranchModalOpen || !snapshot) return null;

  const scenario =
    SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0];

  const handleSelectScenario = (opt: ScenarioOption) => {
    setScenarioId(opt.id);
    setCheckout(opt.defaultCheckout);
    setSlug(opt.fixedName ?? "");
    // test / release 属于团队协同分支，默认建议直接同步推到远端
    setPushToRemote(
      !!snapshot.remoteUrl && (opt.id === "test" || opt.id === "release")
    );
  };

  const fullBranchName = scenario.fixedName
    ? scenario.fixedName
    : `${scenario.prefix}${slug.trim()}`;

  const valid = scenario.fixedName
    ? !!baseBranch
    : slug.trim().length > 0 && !/\s/.test(slug.trim()) && !!baseBranch;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || creatingBranch) return;
    await submitCreateBranch(
      fullBranchName,
      baseBranch,
      checkout,
      !!snapshot.remoteUrl && pushToRemote
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <GitBranchPlus className="w-4 h-4 text-cyan-400" />
            场景化规范创建分支
          </h3>
          <button
            type="button"
            onClick={closeCreateBranchModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* 场景选择 */}
          <div className="space-y-2">
            <label className="text-slate-300 font-medium block">
              1. 选择研发场景
            </label>
            <div className="grid grid-cols-2 gap-2">
              {SCENARIOS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSelectScenario(s)}
                  className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                    scenarioId === s.id
                      ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-200"
                      : "bg-[#0B0E14] border-[#1E2636] text-slate-300 hover:border-[#2E3A52]"
                  }`}
                >
                  <div className="font-semibold">{s.label}</div>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">{scenario.desc}</p>
          </div>

          {/* 基准分支 */}
          <div className="space-y-1.5">
            <label className="text-slate-300 font-medium block">
              2. 源基线分支（默认锁定为主干，防止从 test 误切）
            </label>
            <ThemedSelect
              value={baseBranch}
              onChange={setBaseBranch}
              options={[
                ...snapshot.branches.map((b) => ({
                  value: b.name,
                  label: b.name,
                  badge: b.role,
                })),
                ...tags.map((t) => ({
                  value: t.name,
                  label: t.name,
                  badge: "tag",
                })),
              ]}
              size="md"
              mono
              className="w-full"
            />
          </div>

          {/* 分支名称 */}
          {!scenario.fixedName && (
            <div className="space-y-1.5">
              <label className="text-slate-300 font-medium block">
                3. 分支后缀名称
              </label>
              <div className="flex items-center rounded-lg bg-[#0B0E14] border border-[#1E2636] focus-within:border-cyan-500 overflow-hidden">
                <span className="px-3 py-2 bg-[#161D2B] text-cyan-300 font-mono-code border-r border-[#1E2636]">
                  {scenario.prefix}
                </span>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder={scenario.placeholder}
                  autoFocus
                  className="flex-1 bg-transparent px-3 py-2 text-slate-100 font-mono-code focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={checkout}
                onChange={(e) => setCheckout(e.target.checked)}
                className="rounded border-[#2A354D] bg-[#0B0E14] accent-cyan-500"
              />
              <span>创建后立即切换到新分支（git checkout -b）</span>
            </label>

            {snapshot.remoteUrl && (
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pushToRemote}
                  onChange={(e) => setPushToRemote(e.target.checked)}
                  className="rounded border-[#2A354D] bg-[#0B0E14] accent-cyan-500"
                />
                <span>
                  创建后立即推送到远端（
                  <code className="font-mono-code text-cyan-300">
                    git push -u origin {fullBranchName}
                  </code>
                  ）
                </span>
              </label>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex items-center justify-between">
          <span className="font-mono-code text-[11px] text-slate-400 truncate max-w-[260px]">
            目标：{fullBranchName}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeCreateBranchModal}
              className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-xs text-slate-300 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!valid || creatingBranch}
              className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-xs font-semibold text-slate-950 transition-colors cursor-pointer"
            >
              {creatingBranch ? "创建中..." : `确认创建 ${fullBranchName}`}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
