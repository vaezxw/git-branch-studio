import {
  Bug,
  Check,
  Copy,
  DownloadCloud,
  ExternalLink,
  Github,
  HeartHandshake,
  Mail,
  MessageCircle,
  Share2,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { useState } from "react";
import { create } from "zustand";
import { openExternalUrl } from "../api/tauri";
import {
  APP_ISSUES_URL,
  APP_LATEST_RELEASE_URL,
  APP_REPO_URL,
} from "../data/changelog";
import { useRepoStore } from "../stores/useRepoStore";
import { useUpdateStore } from "../stores/useUpdateStore";
import { BrandLogo } from "./BrandLogo";

interface AboutModalState {
  open: boolean;
  openModal: () => void;
  closeModal: () => void;
}

export const useAboutModalStore = create<AboutModalState>((set) => ({
  open: false,
  openModal: () => set({ open: true }),
  closeModal: () => set({ open: false }),
}));

export function AboutModal() {
  const { open, closeModal } = useAboutModalStore();
  const currentVersion = useUpdateStore((s) => s.currentVersion);
  const openUpdateModal = useUpdateStore((s) => s.openModal);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const pushToast = useRepoStore((s) => s.pushToast);

  const [copiedType, setCopiedType] = useState<
    "link" | "text" | "email" | "wechat" | null
  >(null);

  if (!open) return null;

  const shareText = [
    `推荐一款面向团队研发流程的多仓库 Git 分支治理工作台：Git Branch Studio (v${currentVersion})`,
    `- SourceTree 级树形工作台 + 多分支 DAG 轨线与双模 Diff`,
    `- 业务泳道流向校验（严防 test 分支污染）+ 无感冲突预检`,
    `- Hotfix 补丁漏合追踪回流 + 多仓批量管理秒开体验`,
    `下载体验：${APP_LATEST_RELEASE_URL}`,
  ].join("\n");

  const copyContent = async (
    value: string,
    type: "link" | "text" | "email" | "wechat",
    toastMsg: string
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(type);
      pushToast("success", toastMsg);
      setTimeout(() => {
        setCopiedType((cur) => (cur === type ? null : cur));
      }, 2000);
    } catch {
      pushToast("error", "访问剪贴板失败，请手动打开链接分享");
    }
  };

  return (
    <div
      onClick={closeModal}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="gbs-popover w-full max-w-lg rounded-2xl border border-[#263147] bg-[#111622] shadow-2xl overflow-hidden flex flex-col"
      >
        {/* 顶栏 */}
        <div className="px-5 py-3.5 border-b border-[#1E2636] bg-[#141B29] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              关于 Git Branch Studio
            </h3>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1 rounded-lg hover:bg-[#1E2738] text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体内容 */}
        <div className="p-5 space-y-4 text-xs">
          {/* 品牌名片卡 */}
          <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 flex items-center gap-4">
            <BrandLogo size={54} className="rounded-2xl shadow-lg shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-slate-100 tracking-tight">
                  Git Branch Studio
                </span>
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 font-mono-code text-[11px] font-semibold text-cyan-300">
                  v{currentVersion}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                面向研发规范治理的多仓库 Git 桌面端工作台，融合树形 DAG 图谱与业务泳道协同能力。
              </p>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] text-slate-400 font-mono-code">
                <span className="px-1.5 py-0.5 rounded bg-[#141A26] border border-[#232D42]">
                  Tauri v2
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[#141A26] border border-[#232D42]">
                  Rust + Tokio
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[#141A26] border border-[#232D42]">
                  React 19
                </span>
              </div>
            </div>
          </div>

          {/* 作者与联系方式 */}
          <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#121721] p-3.5 space-y-2.5">
            <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-cyan-400" />
              <span>作者与联系渠道</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="gbs-glass-inset rounded-lg border border-[#1E2636] bg-[#0B0E14] px-3 py-2 flex items-center justify-between gap-2">
                <span className="text-slate-400">作者 / 维护者</span>
                <span className="font-mono-code font-medium text-slate-100">
                  vaezxw
                </span>
              </div>

              <button
                type="button"
                onClick={() => void openExternalUrl(APP_REPO_URL)}
                className="gbs-glass-inset rounded-lg border border-[#1E2636] bg-[#0B0E14] hover:border-cyan-500/40 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
                title={APP_REPO_URL}
              >
                <span className="flex items-center gap-1.5 text-slate-300 truncate">
                  <Github className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">GitHub 开源仓库</span>
                </span>
                <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => void openExternalUrl(APP_ISSUES_URL)}
                className="gbs-glass-inset rounded-lg border border-[#1E2636] bg-[#0B0E14] hover:border-cyan-500/40 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
                title="前往 GitHub Issues 提交建议或 Bug 反馈"
              >
                <span className="flex items-center gap-1.5 text-slate-300 truncate">
                  <Bug className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">问题反馈 (Issues)</span>
                </span>
                <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() =>
                  void openExternalUrl("https://github.com/vaezxw")
                }
                className="gbs-glass-inset rounded-lg border border-[#1E2636] bg-[#0B0E14] hover:border-cyan-500/40 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
                title="查看作者 GitHub 主页与联系信息"
              >
                <span className="flex items-center gap-1.5 text-slate-300 truncate">
                  <User className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate">GitHub 主页 (@vaezxw)</span>
                </span>
                <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() =>
                  void copyContent(
                    "2148983461@qq.com",
                    "email",
                    "已复制邮箱地址：2148983461@qq.com"
                  )
                }
                className="gbs-glass-inset rounded-lg border border-[#1E2636] bg-[#0B0E14] hover:border-cyan-500/40 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
                title="点击复制邮箱地址"
              >
                <span className="flex items-center gap-1.5 text-slate-300 min-w-0 truncate">
                  <Mail className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="font-mono-code text-[10.5px] truncate">
                    2148983461@qq.com
                  </span>
                </span>
                {copiedType === "email" ? (
                  <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-500 shrink-0" />
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  void copyContent(
                    "One_Plus_Vae",
                    "wechat",
                    "已复制微信号：One_Plus_Vae"
                  )
                }
                className="gbs-glass-inset rounded-lg border border-[#1E2636] bg-[#0B0E14] hover:border-emerald-500/40 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
                title="点击复制微信号"
              >
                <span className="flex items-center gap-1.5 text-slate-300 min-w-0 truncate">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="font-mono-code text-[10.5px] truncate">
                    One_Plus_Vae
                  </span>
                </span>
                {copiedType === "wechat" ? (
                  <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-500 shrink-0" />
                )}
              </button>
            </div>
          </div>

          {/* 一键分享 */}
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-cyan-200 flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5 text-cyan-400" />
                <span>分享给团队同事</span>
              </span>
              <span className="text-[10px] text-cyan-300/80 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                支持 Windows 安装包分发
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  void copyContent(
                    APP_LATEST_RELEASE_URL,
                    "link",
                    "已复制最新安装包下载地址到剪贴板"
                  )
                }
                className="gbs-glass-inset px-3 py-2 rounded-lg bg-[#0B0E14] hover:bg-[#141B29] border border-cyan-500/35 text-slate-100 flex items-center justify-center gap-1.5 font-medium cursor-pointer"
              >
                {copiedType === "link" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">已复制下载直链</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-cyan-400" />
                    <span>复制下载链接</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  void copyContent(
                    shareText,
                    "text",
                    "已复制工具推荐文案与下载地址到剪贴板"
                  )
                }
                className="px-3 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedType === "text" ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>已复制推荐文案</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5" />
                    <span>复制分享介绍</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* 底部操作区 */}
        <div className="px-5 py-3.5 border-t border-[#1E2636] bg-[#141B29] flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={() => {
              closeModal();
              openUpdateModal();
              void checkForUpdates(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-300 cursor-pointer"
          >
            <DownloadCloud className="w-3.5 h-3.5" />
            <span>查看版本更新与介绍</span>
          </button>

          <button
            type="button"
            onClick={closeModal}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#232F46] text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
