import {
  FolderGit2,
  GitBranch,
  Home,
  LayoutGrid,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import { useRepoStore } from "../stores/useRepoStore";
import { BrandLogo } from "./BrandLogo";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { UninstallToolbarButton } from "./UninstallModal";
import { UpdateBadgeButton } from "./UpdateModal";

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
    pickAndOpenRepo,
  } = useRepoStore();

  const isOverview = activeRepoPath === "__overview__";
  const isHome = activeRepoPath === null;

  return (
    <div className="gbs-glass-topbar relative z-30 h-10 shrink-0 bg-[#080B10] border-b border-[#19202E] px-2.5 flex items-center gap-2 select-none">
      {/* 客户端左上角统一品牌徽标（点击回首页） */}
      <button
        type="button"
        onClick={openHome}
        className="flex items-center gap-2 pr-2 py-1 rounded-lg hover:bg-[#121721] transition-colors cursor-pointer shrink-0 group"
        title="Git Branch Studio · 点击回到首页"
      >
        <BrandLogo
          size={24}
          className="rounded-[6px] shadow-sm transition-transform group-hover:scale-105"
        />
        <span className="hidden lg:inline text-xs font-semibold tracking-tight text-slate-100">
          Git Branch Studio
        </span>
      </button>

      <div className="w-[1px] h-4 bg-[#1E2636] shrink-0" />

      {/* 固定入口：首页 */}
      <button
        type="button"
        onClick={openHome}
        className={`h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium transition-all cursor-pointer shrink-0 ${
          isHome
            ? "bg-[#172133] text-cyan-300 border border-cyan-500/40 shadow-sm"
            : "text-slate-400 hover:text-slate-200 hover:bg-[#121721] border border-transparent"
        }`}
        title="回到欢迎首页（保留当前已打开的仓库标签页）"
      >
        <Home className="w-3.5 h-3.5 text-cyan-400" />
        <span>首页</span>
      </button>

      {/* 固定入口：多仓总览 */}
      <button
        type="button"
        onClick={openOverview}
        className={`h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium transition-all cursor-pointer shrink-0 ${
          isOverview
            ? "bg-[#172133] text-cyan-300 border border-cyan-500/40 shadow-sm"
            : "text-slate-400 hover:text-slate-200 hover:bg-[#121721] border border-transparent"
        }`}
        title="多仓库总览与分组批量管理"
      >
        <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
        <span>多仓总览</span>
        {managedRepoPaths.length > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-[#101622] text-[10px] font-mono-code text-slate-400 border border-[#232D42]">
            {managedRepoPaths.length}
          </span>
        )}
      </button>

      <div className="w-[1px] h-4 bg-[#1E2636] shrink-0" />

      {/* 已打开的仓库标签页（可横向滚动） */}
      <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar">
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
              onClick={() => switchRepoTab(path)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  void closeRepoTab(path);
                }
              }}
              title={path}
              className={`group relative h-7 max-w-[235px] pl-2.5 pr-1.5 rounded-lg flex items-center gap-1.5 text-xs transition-all cursor-pointer shrink-0 border ${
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
                <span className="hidden md:inline-flex items-center gap-0.5 text-[10px] font-mono-code text-slate-500 truncate max-w-[78px]">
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

      {/* 添加新仓库标签 */}
      <button
        type="button"
        onClick={pickAndOpenRepo}
        className="h-7 px-2.5 rounded-lg bg-[#121721] hover:bg-[#1A2232] border border-[#222C40] text-slate-300 text-xs flex items-center gap-1 transition-colors cursor-pointer shrink-0"
        title="打开并添加一个新的本地 Git 仓库标签页"
      >
        <Plus className="w-3.5 h-3.5 text-cyan-400" />
        <span className="hidden sm:inline">打开仓库</span>
      </button>

      {/* 检查更新与版本徽章 */}
      <UpdateBadgeButton />

      {/* 卸载客户端 / 清理数据 */}
      <UninstallToolbarButton />

      {/* 右上角：外观模式（浅/深/系统/iOS 27液态玻璃）与自定义主题色 */}
      <ThemeSwitcher />
    </div>
  );
}
