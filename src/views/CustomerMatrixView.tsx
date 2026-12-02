import { ArrowRightLeft, Users } from "lucide-react";
import { useMemo } from "react";
import { useRepoStore } from "../stores/useRepoStore";
import { formatDateTime } from "../utils/roles";

export function CustomerMatrixView() {
  const { snapshot, hotfixReports, selectBranch, triggerMergePreview } =
    useRepoStore();

  const customerBranches = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.branches.filter((b) => b.role === "customer");
  }, [snapshot]);

  const missingHotfixByBranch = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of hotfixReports) {
      for (const t of r.targets) {
        if (t.missingCount > 0) {
          map.set(
            t.targetBranch,
            (map.get(t.targetBranch) ?? 0) + t.missingCount
          );
        }
      }
    }
    return map;
  }, [hotfixReports]);

  if (!snapshot) return null;

  return (
    <div className="gbs-stage flex-1 overflow-auto p-6 bg-[#0B0E14]">
      <div className="max-w-6xl mx-auto space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-400" />
            客户定制分支版本矩阵
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            展示所有 <code className="font-mono-code text-slate-300">custom/*</code> 分支相对基准线{" "}
            <code className="font-mono-code text-emerald-300">{snapshot.baseBranch}</code> 的版本偏差与补丁缺失情况。支持一键无感预检主干同步。
          </p>
        </div>

        {customerBranches.length === 0 ? (
          <div className="rounded-xl border border-[#1E2636] bg-[#121721] p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-blue-400/70 mx-auto" />
            <div className="text-sm font-medium text-slate-200">
              当前仓库暂无客户定制分支（custom/*）
            </div>
            <p className="text-xs text-slate-400">
              可通过右上角「规范新建分支」选择客户定制线，从标准主干切出定制分支。
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-[#1E2636] bg-[#121721] overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E2636] bg-[#141A26] text-slate-400">
                  <th className="py-3 px-4 font-medium">客户分支</th>
                  <th className="py-3 px-4 font-medium">定制领先</th>
                  <th className="py-3 px-4 font-medium">落后主干</th>
                  <th className="py-3 px-4 font-medium">缺失 Hotfix</th>
                  <th className="py-3 px-4 font-medium">最近提交</th>
                  <th className="py-3 px-4 font-medium text-right">治理操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2130]">
                {customerBranches.map((b) => {
                  const missing = missingHotfixByBranch.get(b.name) ?? 0;
                  return (
                    <tr
                      key={b.name}
                      className="hover:bg-[#161D2B]/70 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <button
                          onClick={() => void selectBranch(b)}
                          className="font-mono-code font-semibold text-blue-300 hover:underline cursor-pointer"
                        >
                          {b.shortName}
                        </button>
                      </td>
                      <td className="py-3 px-4 font-mono-code text-cyan-300">
                        +{b.ahead}
                      </td>
                      <td className="py-3 px-4 font-mono-code text-amber-300">
                        -{b.behind}
                      </td>
                      <td className="py-3 px-4">
                        {missing > 0 ? (
                          <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35">
                            缺 {missing} 个补丁
                          </span>
                        ) : (
                          <span className="text-emerald-400">已同步</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-400">
                        <div className="truncate max-w-[260px]" title={b.subject}>
                          {b.subject}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {b.author} · {formatDateTime(b.commitTime)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() =>
                            void triggerMergePreview(snapshot.baseBranch, b.name)
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/35 text-blue-200 transition-colors cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>预检同步主干</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
