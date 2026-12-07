import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  Code2,
  Copy,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Home,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Terminal,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import { copyTextToClipboard, useContextMenuStore } from "./ContextMenu";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { BrandAboutButton, SystemMoreMenuButton } from "./TopbarMenus";
import { UpdateBadgeButton } from "./UpdateModal";
import {
  handleTitlebarDoubleClick,
  handleTitlebarMouseDown,
  WindowControls,
} from "./WindowControls";

function folderBasename(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = normalized.split("/");
  return parts[parts.length - 1] || path;
}

export function RepoTabBar() {
  const {
    openedRepoPaths,
    managedRepoPaths,
    activeRepoPath,
    sessions,
    openHome,
    openOverview,
    switchRepoTab,
    closeRepoTab,
    closeOtherRepoTabs,
    pickAndOpenRepo,
    refreshRepo,
    fetchAllRemote,
    pushToast,
  } = useRepoStore();
  const openMenu = useContextMenuStore((s) => s.openMenu);

  const isOverview = activeRepoPath === "__overview__";
  const isHome = activeRepoPath === null;

  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const tabItemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const [tabListOpen, setTabListOpen] = useState(false);
  const [tabListPos, setTabListPos] = useState({ top: 42, right: 160 });
  const tabListBtnRef = useRef<HTMLButtonElement>(null);
  const tabListPopRef = useRef<HTMLDivElement>(null);

  const refreshScrollEdges = useCallback(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    refreshScrollEdges();
    const ro = new ResizeObserver(refreshScrollEdges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [openedRepoPaths, refreshScrollEdges]);

  // 切换或新开激活仓库时，平滑自动把对应标签滚入视野居中位置
  useEffect(() => {
    if (!activeRepoPath || activeRepoPath === "__overview__") return;
    const timer = window.setTimeout(() => {
      const targetEl = tabItemRefs.current[activeRepoPath];
      if (targetEl) {
        targetEl.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
          inline: "center",
        });
      }
      refreshScrollEdges();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [activeRepoPath, openedRepoPaths, refreshScrollEdges]);

  // 已打开标签快速切换面板定位与外部点击关闭
  useEffect(() => {
    if (!tabListOpen) return;
    const anchor = tabListBtnRef.current;
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      setTabListPos({
        top: Math.min(window.innerHeight - 320, rect.bottom + 8),
        right: Math.max(8, window.innerWidth - rect.right),
      });
    }
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (tabListBtnRef.current?.contains(target)) return;
      if (tabListPopRef.current?.contains(target)) return;
      setTabListOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTabListOpen(false);
    };
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [tabListOpen]);

  const scrollTabsBy = (delta: number) => {
    tabsContainerRef.current?.scrollBy({
      left: delta,
      behavior: "smooth",
    });
  };

  return (
    <div
      onMouseDown={handleTitlebarMouseDown}
      onDoubleClick={handleTitlebarDoubleClick}
      className="gbs-glass-topbar relative z-30 h-10 shrink-0 bg-[#080B10] border-b border-[#19202E] px-2 flex items-center gap-1.5 select-none"
    >
      {/* 左上角统一品牌徽标：点击弹出关于与分享 */}
      <BrandAboutButton />

      <div className="w-[1px] h-4 bg-[#1E2636] shrink-0" />

      {/* 唯一首页返回按钮 */}
      <button
        type="button"
        onClick={openHome}
        className={`h-7 px-2 rounded-lg flex items-center gap-1.5 text-xs font-medium cursor-pointer shrink-0 ${
          isHome
            ? "bg-[#172133] text-cyan-300 border border-cyan-500/40 shadow-sm"
            : "text-slate-400 hover:text-slate-200 hover:bg-[#121721] border border-transparent"
        }`}
        title="回到欢迎首页（保留当前已打开的仓库标签页）"
      >
        <Home className="w-3.5 h-3.5 text-cyan-400" />
        <span className="hidden md:inline">首页</span>
      </button>

      {/* 多仓总览按钮 */}
      <button
        type="button"
        onClick={openOverview}
        className={`h-7 px-2 rounded-lg flex items-center gap-1.5 text-xs font-medium cursor-pointer shrink-0 ${
          isOverview
            ? "bg-[#172133] text-cyan-300 border border-cyan-500/40 shadow-sm"
            : "text-slate-400 hover:text-slate-200 hover:bg-[#121721] border border-transparent"
        }`}
        title="多仓库总览与分组批量管理"
      >
        <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
        <span>总览</span>
        {managedRepoPaths.length > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-[#101622] text-[10px] font-mono-code text-slate-400 border border-[#232D42]">
            {managedRepoPaths.length}
          </span>
        )}
      </button>

      <div className="w-[1px] h-4 bg-[#1E2636] shrink-0" />

      {/* 中间仓库标签栏区：支持滚轮横滑 + 左右翻页箭头 + 自动居中定位 + 已开下拉速览 */}
      <div className="flex-1 min-w-0 flex items-center gap-1">
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollTabsBy(-220)}
            className="w-6 h-7 rounded-md bg-[#121721] hover:bg-[#1A2232] border border-[#222C40] text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
            title="向左移动仓库标签"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        )}

        <div
          ref={tabsContainerRef}
          onScroll={refreshScrollEdges}
          onWheel={(e) => {
            const el = tabsContainerRef.current;
            if (!el) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollLeft += e.deltaY;
              refreshScrollEdges();
            }
          }}
          className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar scroll-smooth"
        >
          {openedRepoPaths.map((path) => {
            const session = sessions[path];
            const active = activeRepoPath === path;
            const name = session?.snapshot.repoName ?? folderBasename(path);
            const branch = session?.snapshot.currentBranch;
            const dirty = session?.snapshot.dirtyFiles ?? 0;
            const loading = session?.loadingRepo ?? false;

            return (
              <div
                key={path}
                ref={(el) => {
                  tabItemRefs.current[path] = el;
                }}
                data-no-drag="true"
                onClick={() => switchRepoTab(path)}
                onContextMenu={(e) => {
                  const isDemo = session?.isDemoMode ?? false;
                  openMenu(e, [
                    { type: "header", id: "tab-hdr", label: name },
                    ...(!active
                      ? [
                          {
                            id: "tab-switch",
                            label: "切换到此仓库",
                            icon: <FolderGit2 className="w-3.5 h-3.5 text-cyan-400" />,
                            onSelect: () => switchRepoTab(path),
                          },
                        ]
                      : []),
                    {
                      id: "tab-refresh",
                      label: "刷新此仓库",
                      icon: <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />,
                      onSelect: () => refreshRepo(path),
                    },
                    ...(!isDemo
                      ? [
                          {
                            id: "tab-fetch",
                            label: "拉取远端引用 (Fetch)",
                            icon: <CloudDownload className="w-3.5 h-3.5 text-sky-400" />,
                            onSelect: () => fetchAllRemote(path),
                          },
                        ]
                      : []),
                    { type: "divider", id: "tab-div-1" },
                    ...(!isDemo
                      ? [
                          {
                            id: "tab-open-folder",
                            label: "在资源管理器中打开",
                            icon: <FolderOpen className="w-3.5 h-3.5 text-amber-300" />,
                            onSelect: () =>
                              api
                                .openInFileManager(path)
                                .catch((err) => pushToast("error", String(err))),
                          },
                          {
                            id: "tab-open-terminal",
                            label: "在此处打开系统终端",
                            icon: <Terminal className="w-3.5 h-3.5 text-emerald-300" />,
                            onSelect: () =>
                              api
                                .openInTerminal(path)
                                .catch((err) => pushToast("error", String(err))),
                          },
                          {
                            id: "tab-open-cursor",
                            label: "用 Cursor 打开",
                            icon: <Code2 className="w-3.5 h-3.5 text-sky-400" />,
                            onSelect: () =>
                              api
                                .openInEditor(path, "cursor")
                                .catch((err) => pushToast("error", String(err))),
                          },
                        ]
                      : []),
                    {
                      id: "tab-copy-path",
                      label: "复制仓库路径",
                      icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
                      onSelect: () => copyTextToClipboard(path, "已复制仓库路径"),
                    },
                    { type: "divider", id: "tab-div-2" },
                    {
                      id: "tab-close",
                      label: "关闭标签页",
                      icon: <X className="w-3.5 h-3.5 text-slate-400" />,
                      onSelect: () => closeRepoTab(path),
                    },
                    ...(openedRepoPaths.length > 1
                      ? [
                          {
                            id: "tab-close-others",
                            label: "关闭其他标签页",
                            icon: <XCircle className="w-3.5 h-3.5 text-rose-400" />,
                            danger: true,
                            onSelect: () => closeOtherRepoTabs(path),
                          },
                        ]
                      : []),
                  ]);
                }}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    void closeRepoTab(path);
                  }
                }}
                title={`${name} · ${path}`}
                className={`gbs-animate-tab group relative h-7 max-w-[215px] pl-2.5 pr-1.5 rounded-lg flex items-center gap-1.5 text-xs cursor-pointer shrink-0 border ${
                  active
                    ? "bg-[#0F141D] text-slate-100 border-[#28344B] shadow-sm"
                    : "bg-[#0B0E14]/60 hover:bg-[#121721] text-slate-400 hover:text-slate-200 border-transparent"
                }`}
              >
                {active && (
                  <span
                    className="absolute left-2.5 right-2.5 -bottom-[1px] h-[2px] rounded-full"
                    style={{ backgroundColor: "var(--accent-hex)" }}
                  />
                )}

                {loading ? (
                  <Loader2 className="w-3 h-3 animate-spin text-cyan-400 shrink-0" />
                ) : (
                  <FolderGit2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? "text-cyan-400" : "text-slate-500"
                    }`}
                  />
                )}

                <span className="font-medium truncate">{name}</span>

                {branch && (
                  <span className="hidden xl:inline-flex items-center gap-0.5 text-[10px] font-mono-code text-slate-500 truncate max-w-[74px]">
                    <GitBranch className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{branch}</span>
                  </span>
                )}

                {dirty > 0 && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                    title={`${dirty} 项未提交修改`}
                  />
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeRepoTab(path);
                  }}
                  className="p-0.5 rounded hover:bg-[#232F46] text-slate-500 hover:text-slate-200 opacity-60 group-hover:opacity-100 cursor-pointer shrink-0"
                  title="关闭此仓库标签页"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>

        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollTabsBy(220)}
            className="w-6 h-7 rounded-md bg-[#121721] hover:bg-[#1A2232] border border-[#222C40] text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
            title="向右移动仓库标签"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}

        {/* 已打开仓库快速定位器（开多仓时点击直达，并置前展示） */}
        {openedRepoPaths.length > 0 && (
          <button
            ref={tabListBtnRef}
            type="button"
            onClick={() => setTabListOpen((v) => !v)}
            className={`h-7 px-1.5 rounded-md border flex items-center gap-1 text-[10px] font-mono-code shrink-0 cursor-pointer ${
              tabListOpen
                ? "bg-[#192438] border-cyan-500/50 text-cyan-300"
                : "bg-[#121721] hover:bg-[#1A2232] border-[#222C40] text-slate-400 hover:text-slate-200"
            }`}
            title={`查看并快速切换已打开的 ${openedRepoPaths.length} 个仓库标签`}
          >
            <span>{openedRepoPaths.length}</span>
            <ChevronDown
              data-open={tabListOpen ? "true" : "false"}
              className="gbs-chevron w-3 h-3"
            />
          </button>
        )}
      </div>

      {/* 右侧高密度收纳工具栏 */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={pickAndOpenRepo}
          className="h-7 px-2 rounded-lg bg-[#121721] hover:bg-[#1A2232] border border-[#222C40] text-slate-300 text-xs flex items-center gap-1 cursor-pointer shrink-0"
          title="打开并添加一个新的本地 Git 仓库标签页"
        >
          <Plus className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden xl:inline">打开</span>
        </button>

        <UpdateBadgeButton />

        <ThemeSwitcher />

        <SystemMoreMenuButton />

        <WindowControls />
      </div>

      {/* 已打开仓库标签快速切换浮层 */}
      {tabListOpen &&
        createPortal(
          <div
            ref={tabListPopRef}
            className="gbs-popover gbs-animate-popover fixed z-[9999] w-72 rounded-xl border border-[#263147] bg-[#111622] shadow-2xl overflow-hidden flex flex-col text-xs"
            style={{
              top: `${tabListPos.top}px`,
              right: `${tabListPos.right}px`,
              transformOrigin: "top right",
            }}
          >
            <div className="px-3 py-2 border-b border-[#1E2636] bg-[#141B29] flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                已打开的仓库 ({openedRepoPaths.length})
              </span>
              {openedRepoPaths.length > 1 &&
                activeRepoPath &&
                activeRepoPath !== "__overview__" && (
                  <button
                    type="button"
                    onClick={() => {
                      setTabListOpen(false);
                      void closeOtherRepoTabs(activeRepoPath);
                    }}
                    className="text-[10px] text-slate-400 hover:text-cyan-300 cursor-pointer"
                  >
                    仅保留当前
                  </button>
                )}
            </div>

            <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
              {openedRepoPaths.map((p) => {
                const s = sessions[p];
                const isActive = activeRepoPath === p;
                const name = s?.snapshot.repoName ?? folderBasename(p);
                const branch = s?.snapshot.currentBranch;
                const dirty = s?.snapshot.dirtyFiles ?? 0;

                return (
                  <div
                    key={p}
                    onClick={() => {
                      setTabListOpen(false);
                      switchRepoTab(p, true);
                    }}
                    className={`group px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer ${
                      isActive
                        ? "bg-cyan-500/15 border border-cyan-500/35 text-cyan-200"
                        : "hover:bg-[#1A2232] border border-transparent text-slate-300"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {isActive && (
                          <Check className="w-3 h-3 text-cyan-400 shrink-0" />
                        )}
                        <span className="font-medium truncate">{name}</span>
                        {dirty > 0 && (
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-[10px] font-mono-code text-slate-500 truncate mt-0.5">
                        {branch ? `${branch} · ` : ""}
                        {p}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void closeRepoTab(p);
                      }}
                      className="p-1 rounded hover:bg-[#232F46] text-slate-500 hover:text-rose-300 opacity-60 group-hover:opacity-100 shrink-0 cursor-pointer"
                      title="关闭此标签页"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
