import { Plus, Trash2, Users } from "lucide-react";
import { useState } from "react";
import type { AuthorAliasRule } from "../utils/commitStats";

interface AuthorAliasPanelProps {
  rules: AuthorAliasRule[];
  onChange: (next: AuthorAliasRule[]) => void;
  availableAuthors: string[];
}

export function AuthorAliasPanel({
  rules,
  onChange,
  availableAuthors,
}: AuthorAliasPanelProps) {
  const [canonicalName, setCanonicalName] = useState("");
  const [patternsText, setPatternsText] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const name = canonicalName.trim();
    const patterns = patternsText
      .split(/[,，;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!name || patterns.length === 0) return;

    const next: AuthorAliasRule[] = [
      ...rules,
      {
        id: `alias-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        canonicalName: name,
        patterns,
      },
    ];
    onChange(next);
    setCanonicalName("");
    setPatternsText("");
  };

  const handleDelete = (id: string) => {
    onChange(rules.filter((r) => r.id !== id));
  };

  return (
    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-cyan-400" />
            <span>作者别名归并（解决多电脑/多邮箱重复计数）</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            填写合并后的显示姓名与匹配关键字（Git 用户名或邮箱，逗号分隔），保存后即时重算所有统计与报表。
          </p>
        </div>
      </div>

      <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={canonicalName}
          onChange={(e) => setCanonicalName(e.target.value)}
          placeholder="合并后姓名，如 张三"
          list="gbs-alias-authors"
          className="w-40 rounded-lg bg-[#121721] border border-[#243044] px-2.5 py-1.5 text-[11px] text-slate-100 focus:outline-none focus:border-cyan-500"
        />
        <datalist id="gbs-alias-authors">
          {availableAuthors.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>

        <input
          type="text"
          value={patternsText}
          onChange={(e) => setPatternsText(e.target.value)}
          placeholder="匹配别名/邮箱，逗号分隔（如 zhangsan, zhang.san@company.com）"
          className="flex-1 min-w-[220px] rounded-lg bg-[#121721] border border-[#243044] px-2.5 py-1.5 text-[11px] text-slate-100 focus:outline-none focus:border-cyan-500"
        />

        <button
          type="submit"
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[11px] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>添加规则</span>
        </button>
      </form>

      {rules.length > 0 && (
        <div className="divide-y divide-[#1A2130] rounded-lg border border-[#1E2636] bg-[#121721]">
          {rules.map((r) => (
            <div
              key={r.id}
              className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
            >
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="font-semibold text-emerald-300">
                  {r.canonicalName}
                </span>
                <span className="text-slate-500">←</span>
                {r.patterns.map((p, i) => (
                  <span
                    key={`${r.id}-${i}`}
                    className="px-1.5 py-0.5 rounded bg-[#0B0E14] border border-[#232D42] font-mono-code text-[10px] text-slate-300"
                  >
                    {p}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleDelete(r.id)}
                className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                title="删除该归并规则"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
