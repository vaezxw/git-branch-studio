import {
  GitBranchPlus,
  GitMerge,
  HelpCircle,
  KeyRound,
  ShieldAlert,
  Wrench,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

const STEPS = [
  {
    icon: GitBranchPlus,
    color: "text-cyan-400",
    title: "1. 规范创建分支（feat / test / hotfix / release / custom）",
    desc: "点击顶部「新建分支」，选择对应研发场景。工具会默认基于主干（main/master）切出，避免误从 test 切代码；创建 test 或 release 时可直接勾选同步推送到远端 origin。",
  },
  {
    icon: GitMerge,
    color: "text-sky-400",
    title: "2. 树形工作台 ⇄ 泳道画布双视图 & 安全 Pull 拉取",
    desc: "「树形列表」支持局部暂存、Diff/全文查看、提交撤销与点击顶部 Pull 弹窗自由选择远程仓库及分支拉取（内置防 test 反向污染拦截）；顶部可一键切到「泳道画布」宏观治理，右上角支持切换浅色/深色/系统/液态玻璃风格及自定义主题色。",
  },
  {
    icon: Wrench,
    color: "text-amber-400",
    title: "3. 测试分支脏了/砍需求了？一键「重组 test」",
    desc: "点击顶部「重组 test」，勾选本次要测的 feat/* / hotfix/* 分支并排序，先点 Dry-run 预演冲突，再确认重建。即使当前没有 test 分支，也会自动从主干重建生成，且自动留存原快照。",
  },
  {
    icon: GitMerge,
    color: "text-emerald-400",
    title: "4. 拖拽连线：无感冲突预检 + 合并 / 提 MR",
    desc: "在泳道拓扑图上，按住任意分支卡片右侧的蓝点，拖到目标分支卡片左侧圆点松开：系统会先校验流向规范（如禁止 test -> main），再用 merge-tree 在不切分支的情况下测出冲突，无冲突即可直接本地合并或推送提 GitLab MR / GitHub PR。",
  },
  {
    icon: ShieldAlert,
    color: "text-rose-400",
    title: "5. 防止线上修复漏合：Hotfix 漏合追踪与批量回流",
    desc: "切换到「Hotfix」Tab，自动扫描 hotfix/* 在 main、release/*、test 与 custom/* 客户分支上的缺失提交，勾选目标分支即可一键批量 Cherry-pick 回流。",
  },
  {
    icon: KeyRound,
    color: "text-violet-400",
    title: "6. 连接 GitLab / GitHub 与多仓标签管理",
    desc: "点击顶部「平台账号」配置访问令牌（Token 加密存放在 Windows 凭据管理器），即可在分支卡片上看到开放中的 MR/PR 与 CI 状态；点击左上角「首页」或「多仓总览」可管理分组并随时返回欢迎主页。",
  },
];

export function HelpModal({ open, onClose }: HelpModalProps) {
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-cyan-400" />
            Git Branch Studio 快速上手指南
          </h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 overflow-auto text-xs">
          {STEPS.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.title}
                className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 flex items-start gap-3"
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${s.color}`} />
                <div className="space-y-1">
                  <div className="font-semibold text-slate-100">{s.title}</div>
                  <p className="text-slate-400 leading-relaxed">{s.desc}</p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-xs font-semibold text-slate-950 cursor-pointer"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
