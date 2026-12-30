import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  FileWarning,
  Flame,
  FolderGit2,
  GitBranch,
  GitMerge,
  Layers,
  ListTree,
  Radar,
  Rocket,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { HelpDiagramId } from "../data/helpGuideData";

export function HelpDiagram({ id }: { id: HelpDiagramId }) {
  switch (id) {
    case "branch-flow":
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
            <div className="rounded-lg border border-cyan-500/35 bg-[#121721] p-3 space-y-1.5">
              <div className="font-semibold text-cyan-300 flex items-center gap-1.5">
                <GitBranch className="w-3.5 h-3.5" />
                开发分支（feat / hotfix / custom）
              </div>
              <div className="text-slate-400">统一从 <code className="font-mono-code text-emerald-300">main</code> 切出</div>
              <div className="flex flex-wrap gap-1 pt-0.5 font-mono-code text-[10px]">
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-200">feat/3.0-dec</span>
                <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-200">hotfix/auth</span>
                <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-200">custom/vip-a</span>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center gap-2 text-[10px]">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                <CheckCircle2 className="w-3 h-3" />
                <span>允许：feat / hotfix → test（提测）</span>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                <CheckCircle2 className="w-3 h-3" />
                <span>允许：验收通过 → main / release</span>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 font-medium">
                <Ban className="w-3 h-3" />
                <span>禁止：test → main / feat / release</span>
              </div>
            </div>

            <div className="rounded-lg border border-emerald-500/35 bg-[#121721] p-3 space-y-1.5">
              <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                主干 & 集成线
              </div>
              <div className="space-y-1 font-mono-code text-[10px]">
                <div className="px-2 py-1 rounded bg-emerald-500/15 text-emerald-200 flex justify-between">
                  <span>main</span>
                  <span className="text-emerald-400">受保护生产线</span>
                </div>
                <div className="px-2 py-1 rounded bg-amber-500/15 text-amber-200 flex justify-between">
                  <span>test</span>
                  <span className="text-amber-400">随时可重组</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      );

    case "dual-view":
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
          <div className="rounded-lg border border-[#243044] bg-[#121721] p-3 space-y-2">
            <div className="font-semibold text-cyan-300 flex items-center gap-1.5">
              <ListTree className="w-3.5 h-3.5" />
              树形列表（日常编码）
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono-code text-[10px]">
              <div className="rounded bg-[#0B0E14] border border-[#1E2636] p-2 space-y-1">
                <div className="text-slate-400">分支树</div>
                <div className="text-emerald-300">● main</div>
                <div className="text-cyan-300">● feat/dec</div>
                <div className="text-amber-300">● test</div>
              </div>
              <div className="col-span-2 rounded bg-[#0B0E14] border border-[#1E2636] p-2 space-y-1">
                <div className="text-slate-400">暂存 / Diff / Hunk</div>
                <div className="text-emerald-400">+ export function calc()</div>
                <div className="text-rose-400">- const oldVal = 0;</div>
                <div className="text-slate-500 pt-1">提交前自动扫风险</div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#243044] bg-[#121721] p-3 space-y-2">
            <div className="font-semibold text-sky-300 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              泳道画布（分支治理）
            </div>
            <div className="rounded bg-[#0B0E14] border border-[#1E2636] p-2 space-y-1.5 font-mono-code text-[10px]">
              <div className="flex items-center gap-2">
                <span className="w-14 text-emerald-400 shrink-0">Production</span>
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-200">main</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-14 text-cyan-400 shrink-0">Feature</span>
                <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-200">feat/3.0-dec ●</span>
                <span className="text-cyan-400">──→ 拖拽合并</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-14 text-amber-400 shrink-0">Test</span>
                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200">● test</span>
              </div>
            </div>
          </div>
        </div>
      );

    case "drag-merge":
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 flex flex-wrap items-center justify-center gap-3 text-[11px]">
          <div className="rounded-lg border border-cyan-500/45 bg-[#121721] px-3 py-2 flex items-center gap-2">
            <span className="font-mono-code text-cyan-200">feat/3.0-dec</span>
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" title="源锚点" />
          </div>
          <ArrowRight className="w-4 h-4 text-cyan-400" />
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-200 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>规范校验 + merge-tree 无感预检</span>
          </div>
          <ArrowRight className="w-4 h-4 text-emerald-400" />
          <div className="rounded-lg border border-emerald-500/45 bg-[#121721] px-3 py-2 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" title="目标锚点" />
            <span className="font-mono-code text-emerald-200">main / 提 MR</span>
          </div>
        </div>
      );

    case "rebuild-test":
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          {[
            { label: "1. 备份旧 test", sub: "生成 backupRef", cls: "border-slate-600/60 text-slate-200" },
            { label: "2. 从 main 重建", sub: "干净基线", cls: "border-emerald-500/40 text-emerald-200" },
            { label: "3. 勾选排序合入", sub: "feat / hotfix", cls: "border-cyan-500/40 text-cyan-200" },
            { label: "4. Dry-run 预演", sub: "提前查冲突", cls: "border-amber-500/40 text-amber-200" },
            { label: "5. 正式生成 test", sub: "可选强推远端", cls: "border-sky-500/40 text-sky-200" },
          ].map((node, idx) => (
            <div key={node.label} className="flex items-center gap-2">
              <div className={`rounded-lg border bg-[#121721] px-2.5 py-2 ${node.cls}`}>
                <div className="font-semibold">{node.label}</div>
                <div className="text-[10px] text-slate-400">{node.sub}</div>
              </div>
              {idx < 4 && <ArrowRight className="w-3.5 h-3.5 text-slate-500 hidden sm:block" />}
            </div>
          ))}
        </div>
      );

    case "hotfix-sync":
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 space-y-1">
            <div className="font-semibold text-rose-300 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5" />
              hotfix/fix-auth
            </div>
            <div className="font-mono-code text-[10px] text-slate-300">patch-id: 9f8a1c...</div>
            <div className="text-[10px] text-slate-400">线上紧急修复提交</div>
          </div>

          <div className="flex items-center justify-center text-center text-[10px] text-slate-300">
            <div className="px-3 py-1.5 rounded-lg border border-[#243044] bg-[#121721]">
              Patch-ID 精确巡检 → 识别缺失分支
            </div>
          </div>

          <div className="rounded-lg border border-[#243044] bg-[#121721] p-2.5 space-y-1 font-mono-code text-[10px]">
            <div className="flex justify-between px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
              <span>main</span><span>✓ 已同步</span>
            </div>
            <div className="flex justify-between px-2 py-0.5 rounded bg-rose-500/15 text-rose-300">
              <span>release/v3.2</span><span>✗ 缺 1 补丁</span>
            </div>
            <div className="flex justify-between px-2 py-0.5 rounded bg-rose-500/15 text-rose-300">
              <span>custom/vip-a</span><span>✗ 缺 1 补丁</span>
            </div>
          </div>
        </div>
      );

    case "multi-repo":
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5 text-[11px]">
          <div className="rounded-lg border border-[#243044] bg-[#121721] p-2.5 space-y-1.5">
            <div className="text-[10px] text-slate-400 font-semibold">自定义项目组</div>
            <div className="px-2 py-1 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-500/35">3.0 项目组 (3)</div>
            <div className="px-2 py-1 rounded bg-[#0B0E14] text-slate-400">个人项目 (4)</div>
          </div>
          <div className="md:col-span-3 rounded-lg border border-[#243044] bg-[#121721] p-2.5 space-y-2">
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              <span className="px-2 py-0.5 rounded border border-amber-500/40 text-amber-200 inline-flex items-center gap-1"><Rocket className="w-3 h-3" />发布大师</span>
              <span className="px-2 py-0.5 rounded border border-emerald-500/40 text-emerald-200 inline-flex items-center gap-1"><Flame className="w-3 h-3" />提交统计 / 日报</span>
              <span className="px-2 py-0.5 rounded border border-sky-500/40 text-sky-200">批量 Fetch / Pull</span>
              <span className="px-2 py-0.5 rounded border border-slate-600 text-slate-300">批量切分支 / 重组 test</span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono-code text-[10px]">
              {["3.0-web", "3.0-api", "3.0-app"].map((n) => (
                <div key={n} className="rounded bg-[#0B0E14] border border-[#1E2636] p-2 flex items-center gap-1.5">
                  <FolderGit2 className="w-3 h-3 text-cyan-400 shrink-0" />
                  <span className="text-slate-200 truncate">{n}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );

    case "release-master":
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3 text-[11px]">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div className="rounded-lg border border-cyan-500/35 bg-[#121721] p-2.5 space-y-1">
              <div className="font-semibold text-cyan-300 flex items-center gap-1"><Sparkles className="w-3 h-3" />1. 4 层聚合关联</div>
              <div className="text-[10px] text-slate-400">同名 / 同单号 / 词根 / 联动建分支</div>
            </div>
            <div className="rounded-lg border border-amber-500/35 bg-[#121721] p-2.5 space-y-1">
              <div className="font-semibold text-amber-300 flex items-center gap-1"><Radar className="w-3 h-3" />2. 雷达与重叠预警</div>
              <div className="text-[10px] text-slate-400">未归属分支防漏 + 跨单改同文件预警</div>
            </div>
            <div className="rounded-lg border border-emerald-500/35 bg-[#121721] p-2.5 space-y-1">
              <div className="font-semibold text-emerald-300 flex items-center gap-1"><ShieldCheck className="w-3 h-3" />3. 全量沙箱预检</div>
              <div className="text-[10px] text-slate-400">红/黄/绿灯 + 冲突直跳解决器</div>
            </div>
            <div className="rounded-lg border border-sky-500/35 bg-[#121721] p-2.5 space-y-1">
              <div className="font-semibold text-sky-300 flex items-center gap-1"><RotateCcw className="w-3 h-3" />4. 按序合并与回滚</div>
              <div className="text-[10px] text-slate-400">API→Web→App · backupRef 快照审计</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 px-1">
            <span className="px-2 py-0.5 rounded bg-[#121721] border border-[#1E2636] font-mono-code text-slate-200">3.0-api · feat/overdraft-api → main (1)</span>
            <ArrowRight className="w-3 h-3 text-slate-500" />
            <span className="px-2 py-0.5 rounded bg-[#121721] border border-[#1E2636] font-mono-code text-slate-200">3.0-web · feat/3.0-dec → main (2)</span>
            <ArrowRight className="w-3 h-3 text-slate-500" />
            <span className="px-2 py-0.5 rounded bg-[#121721] border border-[#1E2636] font-mono-code text-slate-200">3.0-app · app/v3-dec → release/3.2 (3)</span>
          </div>
        </div>
      );

    case "commit-stats": {
      const demoGrid = [
        [0, 1, 2, 0, 3, 2, 1, 4, 2, 1, 0, 3, 2, 4, 1, 2, 3, 1],
        [1, 3, 1, 2, 4, 1, 0, 2, 3, 2, 1, 2, 4, 1, 2, 3, 0, 2],
        [2, 0, 3, 1, 2, 3, 2, 1, 0, 4, 2, 1, 3, 2, 1, 0, 2, 4],
        [0, 2, 1, 3, 0, 2, 4, 3, 1, 2, 3, 0, 1, 3, 4, 2, 1, 3],
        [1, 1, 2, 0, 1, 3, 1, 2, 2, 1, 0, 2, 1, 2, 3, 1, 2, 1],
      ];
      const cellCls = (lv: number) =>
        lv === 0
          ? "bg-[#161D2B]"
          : lv === 1
          ? "bg-emerald-900/75"
          : lv === 2
          ? "bg-emerald-700/80"
          : lv === 3
          ? "bg-emerald-500/85"
          : "bg-cyan-400";
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Flame className="w-3.5 h-3.5" />
              <span>跨仓贡献热力图示意（支持提交数 / 增删行数切换 + 点击格子下钻）</span>
            </div>
            <div className="flex gap-1 text-[10px]">
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-200 border border-emerald-500/35">明细 CSV</span>
              <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-500/35">项目汇总 CSV</span>
              <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-200 border border-sky-500/35">成员 CSV / MD</span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <div className="inline-flex flex-col gap-1">
              {demoGrid.map((row, ri) => (
                <div key={ri} className="flex gap-1">
                  {row.map((lv, ci) => (
                    <span key={ci} className={`w-3.5 h-3.5 rounded-[3px] ${cellCls(lv)}`} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    case "conflict-resolver":
      return (
        <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[10px] font-mono-code">
          <div className="rounded-lg border border-cyan-500/35 bg-[#121721] p-2.5 space-y-1">
            <div className="text-cyan-300 font-semibold font-sans text-[11px] flex items-center gap-1">
              <Wrench className="w-3 h-3" />当前分支（HEAD）
            </div>
            <div className="text-slate-300">const timeout = 5000;</div>
            <div className="text-[10px] text-cyan-400 font-sans pt-1">点击「保留当前」</div>
          </div>
          <div className="rounded-lg border border-amber-500/35 bg-[#121721] p-2.5 space-y-1">
            <div className="text-amber-300 font-semibold font-sans text-[11px] flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />传入分支（Incoming）
            </div>
            <div className="text-slate-300">const timeout = 10000;</div>
            <div className="text-[10px] text-amber-400 font-sans pt-1">点击「采纳传入」</div>
          </div>
          <div className="rounded-lg border border-emerald-500/35 bg-[#121721] p-2.5 space-y-1">
            <div className="text-emerald-300 font-semibold font-sans text-[11px] flex items-center gap-1">
              <GitMerge className="w-3 h-3" />合并结果（Result）
            </div>
            <div className="text-emerald-200">const timeout = 10000;</div>
            <div className="text-[10px] text-emerald-400 font-sans pt-1 flex items-center gap-1">
              <FileWarning className="w-3 h-3" />解决完毕一键 Continue
            </div>
          </div>
        </div>
      );
  }
}
