import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  DownloadCloud,
  ExternalLink,
  History,
  Loader2,
  PackageX,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { useState } from "react";
import { isTauriRuntime, openExternalUrl } from "../api/tauri";
import {
  getChangelogForVersion,
  getOlderChangelogs,
} from "../data/changelog";
import { MarkdownPreview } from "./MarkdownPreview";
import { useUninstallModalStore } from "./UninstallModal";
import {
  GITHUB_RELEASES_URL,
  useUpdateStore,
} from "../stores/useUpdateStore";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(2)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function UpdateModal() {
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const {
    currentVersion,
    status,
    modalOpen,
    newVersion,
    releaseDate,
    releaseNotes,
    downloadedBytes,
    totalBytes,
    errorMessage,
    pluginUpgradeMessage,
    closeModal,
    checkForUpdates,
    installUpdate,
  } = useUpdateStore();

  if (!modalOpen) return null;

  const tauriMode = isTauriRuntime();

  const isBusy = status === "checking" || status === "downloading";
  const hasAvailableUpdate =
    status === "available" || status === "downloading" || status === "ready";
  const currentEntry = getChangelogForVersion(currentVersion);
  const olderEntries = getOlderChangelogs(currentEntry.version);
  const percent =
    totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="gbs-popover w-full max-w-xl rounded-2xl border border-[#263147] bg-[#111622] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* 顶栏 */}
        <div className="px-5 py-3.5 border-b border-[#1E2636] bg-[#141B29] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <DownloadCloud className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              检查软件更新
            </h3>
          </div>
          <button
            type="button"
            disabled={status === "downloading"}
            onClick={closeModal}
            className="p-1 rounded-lg hover:bg-[#1E2738] text-slate-400 hover:text-slate-200 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体内容 */}
        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
          {/* 当前版本与目标版本胶囊对比 */}
          <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-slate-500">当前运行版本</div>
              <div className="font-mono-code text-sm font-semibold text-slate-100 mt-0.5">
                v{currentVersion}
              </div>
            </div>

            {newVersion && (
              <>
                <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
                <div className="text-right">
                  <div className="text-[11px] text-cyan-400 font-medium">
                    发现新版本
                  </div>
                  <div className="font-mono-code text-sm font-bold text-cyan-300 mt-0.5">
                    v{newVersion}
                  </div>
                </div>
              </>
            )}
          </div>

          {status === "checking" && (
            <div className="py-6 flex flex-col items-center justify-center gap-2.5 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              <span>正在连接 GitHub Releases 检查最新版本...</span>
            </div>
          )}

          {status === "up-to-date" && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-emerald-200">
                  当前已是最新版本
                </div>
                <p className="text-[11px] text-emerald-300/85">
                  你正在使用的 Git Branch Studio v{currentVersion} 已经是最新稳定发布版。
                </p>
              </div>
            </div>
          )}

          {(status === "available" ||
            status === "downloading" ||
            status === "ready") && (
            <div className="space-y-3">
              <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-cyan-200">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                    <span>新版本 v{newVersion} 已就绪</span>
                  </span>
                  {releaseDate && (
                    <span className="text-[10px] font-mono-code text-slate-400">
                      {releaseDate.slice(0, 10)}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {tauriMode
                    ? "更新过程会校验 Ed25519 数字签名，完成后自动替换安装并保留你的本地仓库列表、分组与主题偏好设置。"
                    : "将从 GitHub Releases 在线下载新版引擎并热替换当前本地插件，保留你的仓库列表、分组与主题偏好设置。"}
                </p>
              </div>

              {releaseNotes && (
                <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-[#1A2130] pb-1.5">
                    <span className="text-[11px] font-semibold text-slate-400">
                      更新说明
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Release Notes
                    </span>
                  </div>
                  <div className="max-h-48 overflow-auto pr-1">
                    <MarkdownPreview content={releaseNotes} />
                  </div>
                </div>
              )}

              {status === "downloading" && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                      <span>
                        {tauriMode
                          ? "正在下载并校验更新包..."
                          : "正在下载新版引擎并同步刷新本地插件..."}
                      </span>
                    </span>
                    <span className="font-mono-code">
                      {totalBytes > 0
                        ? `${formatBytes(downloadedBytes)} / ${formatBytes(
                            totalBytes
                          )} (${percent}%)`
                        : formatBytes(downloadedBytes)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#161D2B] overflow-hidden border border-[#263147]">
                    <div
                      className="h-full bg-cyan-500 transition-all duration-150"
                      style={{ width: `${totalBytes > 0 ? percent : 35}%` }}
                    />
                  </div>
                </div>
              )}

              {status === "ready" && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {tauriMode
                      ? "安装完成，正在重启应用到最新版本..."
                      : pluginUpgradeMessage ||
                        "已升级至最新版并同步本地插件！请刷新 MCP 服务或重载窗口使新版界面生效。"}
                  </span>
                </div>
              )}
            </div>
          )}

          {status === "error" && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 space-y-2 text-rose-200">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <div className="font-semibold">未能完成自动检查</div>
                  <div className="text-[11px] text-rose-200/85 break-words">
                    {errorMessage}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-400 pl-6">
                若当前网络访问 GitHub Releases 受限，你也可以直接前往 Releases 页面手动下载新版安装包覆盖安装。
              </div>
            </div>
          )}

          {/* 当前版本更新介绍与历史变更折叠 */}
          <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#1A2130] pb-1.5">
              <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                <span>
                  当前版本介绍 · v{currentEntry.version}（{currentEntry.title}）
                </span>
              </span>
              <span className="text-[10px] font-mono-code text-slate-500 shrink-0">
                {currentEntry.date}
              </span>
            </div>
            <div
              className={`overflow-auto pr-1 ${
                hasAvailableUpdate ? "max-h-28" : "max-h-48"
              }`}
            >
              <MarkdownPreview content={currentEntry.notes} />
            </div>

            {olderEntries.length > 0 && (
              <div className="pt-1 border-t border-[#1A2130]">
                <button
                  type="button"
                  onClick={() => setHistoryExpanded((v) => !v)}
                  className="w-full flex items-center justify-between py-1 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <History className="w-3 h-3 text-slate-400" />
                    <span>查看更早版本更新记录 ({olderEntries.length})</span>
                  </span>
                  <ChevronDown
                    data-open={historyExpanded ? "true" : "false"}
                    className="gbs-chevron w-3.5 h-3.5 text-slate-400"
                  />
                </button>
                {historyExpanded && (
                  <div className="mt-2 max-h-40 overflow-auto space-y-3 pr-1">
                    {olderEntries.map((entry) => (
                      <div
                        key={entry.version}
                        className="gbs-glass-inset rounded-lg border border-[#1E2636] bg-[#121721]/60 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono-code font-semibold text-cyan-300">
                            v{entry.version} · {entry.title}
                          </span>
                          <span className="text-[10px] font-mono-code text-slate-500">
                            {entry.date}
                          </span>
                        </div>
                        <MarkdownPreview content={entry.notes} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 底部操作区 */}
        <div className="px-5 py-3.5 border-t border-[#1E2636] bg-[#141B29] flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void openExternalUrl(GITHUB_RELEASES_URL)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              <span>GitHub Releases</span>
            </button>
            {tauriMode && (
              <button
                type="button"
                disabled={status === "downloading"}
                onClick={() => {
                  closeModal();
                  useUninstallModalStore.getState().openModal();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-rose-500/15 border border-[#263147] hover:border-rose-500/40 text-slate-400 hover:text-rose-300 cursor-pointer disabled:opacity-40"
                title="卸载客户端或清理本地配置缓存"
              >
                <PackageX className="w-3.5 h-3.5" />
                <span>卸载客户端</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void checkForUpdates(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] disabled:opacity-40 border border-[#263147] text-slate-200 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  status === "checking" ? "animate-spin text-cyan-400" : ""
                }`}
              />
              <span>重新检查</span>
            </button>

            {(status === "available" || status === "downloading") && (
              <button
                type="button"
                disabled={status === "downloading"}
                onClick={() => void installUpdate()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold cursor-pointer"
              >
                {status === "downloading" ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>更新中...</span>
                  </>
                ) : (
                  <>
                    <DownloadCloud className="w-3.5 h-3.5" />
                    <span>立即更新</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** 嵌入顶栏的轻量版本徽章与更新检测入口 */
export function UpdateBadgeButton() {
  const {
    currentVersion,
    status,
    newVersion,
    openModal,
    checkForUpdates,
  } = useUpdateStore();

  const hasUpdate = status === "available" && Boolean(newVersion);
  const isDownloading = status === "downloading";
  const isChecking = status === "checking";

  const handleClick = () => {
    openModal();
    if (!hasUpdate && !isDownloading && !isChecking && status !== "ready") {
      void checkForUpdates(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`h-7 px-2 rounded-lg border text-[11px] font-mono-code inline-flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
        hasUpdate
          ? "bg-cyan-500/18 hover:bg-cyan-500/25 border-cyan-500/50 text-cyan-200 font-medium shadow-sm"
          : "bg-[#121721] hover:bg-[#1A2232] border-[#222C40] text-slate-400 hover:text-slate-200"
      }`}
      title={
        hasUpdate
          ? `发现新版本 v${newVersion}，点击查看详情并一键升级`
          : `当前版本 v${currentVersion} · 点击检查 GitHub Releases 新版本`
      }
    >
      {isChecking || isDownloading ? (
        <Loader2 className="w-3 h-3 animate-spin text-cyan-400 shrink-0" />
      ) : hasUpdate ? (
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-400" />
        </span>
      ) : (
        <DownloadCloud className="w-3 h-3 text-slate-400 shrink-0" />
      )}
      <span>
        {hasUpdate
          ? `发现 v${newVersion}`
          : isDownloading
          ? "更新中..."
          : `v${currentVersion}`}
      </span>
    </button>
  );
}

