import {
  BarChart3,
  BookOpen,
  DownloadCloud,
  HardDrive,
  Info,
  MoreHorizontal,
  PackageX,
  Rocket,
  Share2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useGlobalToolsStore } from "../stores/useGlobalToolsStore";
import { useRepoStore } from "../stores/useRepoStore";
import { useUpdateStore } from "../stores/useUpdateStore";
import { useAboutModalStore } from "./AboutModal";
import { BrandLogo } from "./BrandLogo";
import { useHelpModalStore } from "./HelpModal";
import { useStorageInfoModalStore } from "./StorageInfoModal";
import { useUninstallModalStore } from "./UninstallModal";

/** 顶栏左上角品牌按钮：点击弹出「关于、作者联系与分享」弹窗 */
export function BrandAboutButton() {
  const openAbout = useAboutModalStore((s) => s.openModal);

  return (
    <button
      type="button"
      onClick={openAbout}
      className="flex items-center gap-2 pr-2 pl-1 py-1 rounded-lg hover:bg-[#121721] transition-colors cursor-pointer shrink-0 group"
      title="关于 Git Branch Studio · 查看版本、作者联系与分享工具"
    >
      <BrandLogo
        size={22}
        className="rounded-[6px] shadow-sm transition-transform group-hover:scale-105"
      />
      <span className="hidden lg:inline text-xs font-semibold tracking-tight text-slate-100">
        Git Branch Studio
      </span>
    </button>
  );
}

/** 顶栏右侧收纳更多菜单（关于、检查更新、卸载与清理） */
export function SystemMoreMenuButton() {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 42, right: 12 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const currentVersion = useUpdateStore((s) => s.currentVersion);
  const openUpdateModal = useUpdateStore((s) => s.openModal);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const openAboutModal = useAboutModalStore((s) => s.openModal);
  const openUninstallModal = useUninstallModalStore((s) => s.openModal);
  const openGuide = useHelpModalStore((s) => s.openGuide);
  const openStorageInfo = useStorageInfoModalStore((s) => s.openModal);
  const openReleaseMaster = useGlobalToolsStore((s) => s.openReleaseMaster);
  const openWorkReport = useGlobalToolsStore((s) => s.openWorkReport);
  const managedRepoCount = useRepoStore((s) => s.managedRepoPaths.length);

  const updatePos = useCallback(() => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    setPos({
      top: Math.min(window.innerHeight - 200, rect.bottom + 8),
      right: Math.max(8, window.innerWidth - rect.right),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePos();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target)) return;
      if (popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    window.addEventListener("resize", updatePos);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
      window.removeEventListener("resize", updatePos);
    };
  }, [open, updatePos]);

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer ${
          open
            ? "bg-[#192438] border-cyan-500/50 text-cyan-300"
            : "bg-[#121721] hover:bg-[#1A2232] border-[#222C40] text-slate-400 hover:text-slate-200"
        }`}
        title="更多系统选项（关于与分享、检查更新、卸载）"
        aria-label="更多系统选项"
      >
        <MoreHorizontal className="w-3.5 h-3.5" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popRef}
            className="gbs-popover gbs-animate-popover fixed z-[9999] w-56 rounded-xl border border-[#263147] bg-[#111622] shadow-2xl p-1.5 text-xs space-y-0.5"
            style={{
              top: `${pos.top}px`,
              right: `${pos.right}px`,
              transformOrigin: "top right",
            }}
          >
            <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-medium text-slate-500">
              跨仓工具
            </div>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openReleaseMaster();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#1A2232] text-slate-200 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Rocket className="w-3.5 h-3.5 text-amber-400" />
                <span>发布大师 · 跨仓管控</span>
              </span>
              {managedRepoCount > 0 && (
                <span className="text-[10px] font-mono-code text-slate-500">
                  {managedRepoCount}仓
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openWorkReport();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#1A2232] text-slate-200 flex items-center gap-2 text-left cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5 text-emerald-400" />
              <span>提交统计 / 日报</span>
            </button>

            <div className="my-1 border-t border-[#1E2636]" />

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openStorageInfo();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#1A2232] text-slate-200 flex items-center gap-2 text-left cursor-pointer"
            >
              <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
              <span>存储位置与数据分布</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openGuide();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#1A2232] text-slate-200 flex items-center gap-2 text-left cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
              <span>操作手册 / 快速上手</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openAboutModal();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#1A2232] text-slate-200 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Info className="w-3.5 h-3.5 text-cyan-400" />
                <span>关于 &amp; 作者信息</span>
              </span>
              <span className="text-[10px] font-mono-code text-slate-500">
                v{currentVersion}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openAboutModal();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#1A2232] text-slate-200 flex items-center gap-2 text-left cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-sky-400" />
              <span>分享客户端给同事</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openUpdateModal();
                void checkForUpdates(false);
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#1A2232] text-slate-200 flex items-center gap-2 text-left cursor-pointer"
            >
              <DownloadCloud className="w-3.5 h-3.5 text-emerald-400" />
              <span>版本介绍与检查更新</span>
            </button>

            <div className="my-1 border-t border-[#1E2636]" />

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openUninstallModal();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-rose-500/15 text-slate-300 hover:text-rose-300 flex items-center gap-2 text-left cursor-pointer"
            >
              <PackageX className="w-3.5 h-3.5 text-rose-400" />
              <span>卸载客户端 / 清理数据</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
