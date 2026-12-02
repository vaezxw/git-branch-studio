import {
  AlertTriangle,
  CheckCircle2,
  FolderCheck,
  HardDrive,
  Loader2,
  PackageX,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { UninstallInfo } from "../types/git";

interface UninstallModalState {
  open: boolean;
  openModal: () => void;
  closeModal: () => void;
}

export const useUninstallModalStore = create<UninstallModalState>((set) => ({
  open: false,
  openModal: () => set({ open: true }),
  closeModal: () => set({ open: false }),
}));

const INSTALLER_LABELS: Record<string, string> = {
  nsis: "Windows 安装版 (NSIS)",
  msi: "Windows 安装版 (MSI)",
  portable: "便携免安装模式",
  dev: "本地开发调试模式",
  unsupported: "当前系统环境",
};

export function UninstallModal() {
  const { open, closeModal } = useUninstallModalStore();
  const managedCount = useRepoStore((s) => s.managedRepoPaths.length);
  const clearAllLocalData = useRepoStore((s) => s.clearAllLocalData);
  const pushToast = useRepoStore((s) => s.pushToast);

  const [loadingInfo, setLoadingInfo] = useState(false);
  const [info, setInfo] = useState<UninstallInfo | null>(null);
  const [clearUserData, setClearUserData] = useState(true);
  const [confirmText, setConfirmText] = useState("");
  const [executing, setExecuting] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setResultMessage(null);
    setErrorMsg(null);
    setConfirmText("");
    setClearUserData(true);

    if (!api.isTauriRuntime()) {
      setInfo({
        supported: false,
        installerType: "unsupported",
        uninstallerPath: null,
        msiProductCode: null,
        exePath: "浏览器预览模式",
        dataDir: null,
        accountCount: 0,
        message: "当前处于纯浏览器预览环境，仅支持清空浏览器本地缓存记录。",
      });
      return;
    }

    setLoadingInfo(true);
    void api
      .getUninstallInfo()
      .then((res) => {
        setInfo(res);
      })
      .catch((err) => {
        setErrorMsg(`检测卸载环境失败: ${String(err)}`);
      })
      .finally(() => {
        setLoadingInfo(false);
      });
  }, [open]);

  if (!open) return null;

  const canUninstallSystem = Boolean(info?.supported);
  const needsConfirmMatch = canUninstallSystem && confirmText.trim().toUpperCase() !== "UNINSTALL";

  const handleExecuteUninstall = async () => {
    setErrorMsg(null);
    setResultMessage(null);
    setExecuting(true);
    try {
      if (!api.isTauriRuntime()) {
        if (clearUserData) {
          clearAllLocalData();
          setResultMessage("已清空当前浏览器本地缓存与仓库工作区记录。");
          pushToast("success", "已清空浏览器本地缓存");
        }
        return;
      }

      if (clearUserData) {
        clearAllLocalData();
      }
      const msg = await api.uninstallClient(clearUserData);
      setResultMessage(msg);
      pushToast("info", msg);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="gbs-popover w-full max-w-lg rounded-2xl border border-[#2A3348] bg-[#111622] shadow-2xl overflow-hidden flex flex-col">
        {/* 顶栏 */}
        <div className="px-5 py-3.5 border-b border-[#1E2636] bg-[#141B29] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PackageX className="w-4 h-4 text-rose-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              卸载客户端与清理数据
            </h3>
          </div>
          <button
            type="button"
            disabled={executing}
            onClick={closeModal}
            className="p-1 rounded-lg hover:bg-[#1E2738] text-slate-400 hover:text-slate-200 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体 */}
        <div className="p-5 space-y-4 text-xs">
          {loadingInfo ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2.5 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              <span>正在检测客户端安装方式与本地存储信息...</span>
            </div>
          ) : (
            <>
              {/* 安全声明卡 */}
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-emerald-200">
                <FolderCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <span className="font-semibold">安全保障：</span>
                  卸载客户端与清理缓存<strong className="text-emerald-100">绝不会</strong>删除或修改你电脑磁盘上的任何 Git 项目源码目录（如已纳管的 {managedCount} 个本地仓库）。
                </div>
              </div>

              {/* 安装环境探测详情 */}
              {info && (
                <div className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                      <span>检测模式</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                        info.supported
                          ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-300"
                          : "bg-amber-500/15 border-amber-500/35 text-amber-300"
                      }`}
                    >
                      {INSTALLER_LABELS[info.installerType] ?? info.installerType}
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {info.message}
                  </p>

                  <div className="pt-1 border-t border-[#1A2130] space-y-1 text-[11px] font-mono-code text-slate-500">
                    <div className="truncate" title={info.exePath}>
                      程序位置：{info.exePath || "-"}
                    </div>
                    {info.uninstallerPath && (
                      <div className="truncate text-slate-400" title={info.uninstallerPath}>
                        卸载入口：{info.uninstallerPath}
                      </div>
                    )}
                    {info.msiProductCode && (
                      <div className="truncate text-slate-400">
                        MSI 标识：{info.msiProductCode}
                      </div>
                    )}
                    {info.dataDir && (
                      <div className="truncate" title={info.dataDir}>
                        配置目录：{info.dataDir}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 清理选项 */}
              <label className="gbs-glass-inset rounded-xl border border-[#1E2636] bg-[#141A26]/70 px-3.5 py-2.5 flex items-start gap-2.5 cursor-pointer hover:border-[#2C3952]">
                <input
                  type="checkbox"
                  checked={clearUserData}
                  onChange={(e) => setClearUserData(e.target.checked)}
                  className="mt-0.5 accent-rose-500 cursor-pointer"
                />
                <div className="space-y-0.5">
                  <div className="font-medium text-slate-200">
                    同步清理本地工作区缓存、主题偏好与已保存的平台凭据
                  </div>
                  <div className="text-[11px] text-slate-400">
                    将清空 {managedCount} 条仓库纳管索引缓存、本地分组及{" "}
                    {info?.accountCount ?? 0} 个系统凭据管理器 Token，避免重装或卸载后残留个人配置。
                  </div>
                </div>
              </label>

              {/* 防误触二次确认（仅当具备系统卸载入口时要求输入） */}
              {canUninstallSystem && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-rose-200 font-medium">
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>确认后将自动启动系统卸载向导并关闭主客户端以释放文件占用</span>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] text-rose-200/80">
                      请输入 <code className="font-mono-code font-bold text-rose-200">UNINSTALL</code> 以激活「一键卸载客户端」按钮：
                    </div>
                    <input
                      type="text"
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                      placeholder="输入 UNINSTALL 确认"
                      className="w-full rounded-lg bg-[#0B0E14] border border-rose-500/35 px-3 py-1.5 text-xs font-mono-code text-slate-100 focus:outline-none focus:border-rose-400"
                    />
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 flex items-start gap-2 text-rose-200">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span className="break-all">{errorMsg}</span>
                </div>
              )}

              {resultMessage && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 flex items-start gap-2 text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{resultMessage}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* 底部操作区 */}
        <div className="px-5 py-3.5 border-t border-[#1E2636] bg-[#141B29] flex items-center justify-end gap-2 text-xs">
          <button
            type="button"
            disabled={executing}
            onClick={closeModal}
            className="px-3.5 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-slate-300 cursor-pointer disabled:opacity-40"
          >
            取消
          </button>

          {canUninstallSystem ? (
            <button
              type="button"
              disabled={loadingInfo || executing || needsConfirmMatch}
              onClick={() => void handleExecuteUninstall()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-55 text-white font-semibold cursor-pointer disabled:cursor-not-allowed shadow-sm"
            >
              {executing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>正在拉起卸载程序...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>一键卸载客户端</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={loadingInfo || executing || !clearUserData}
              onClick={() => void handleExecuteUninstall()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-55 text-white font-semibold cursor-pointer disabled:cursor-not-allowed shadow-sm"
            >
              {executing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>清理中...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>清空本地配置与凭据</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** 顶栏精简卸载按钮（同时在首页与仓库标签栏统一展示） */
export function UninstallToolbarButton() {
  const openModal = useUninstallModalStore((s) => s.openModal);

  return (
    <button
      type="button"
      onClick={openModal}
      className="h-7 px-2 rounded-lg bg-[#121721] hover:bg-rose-500/15 border border-[#222C40] hover:border-rose-500/40 text-slate-400 hover:text-rose-300 text-[11px] inline-flex items-center gap-1 transition-all cursor-pointer shrink-0"
      title="卸载客户端或清理本地缓存与凭据"
    >
      <PackageX className="w-3.5 h-3.5 shrink-0" />
      <span className="hidden xl:inline">卸载</span>
    </button>
  );
}
