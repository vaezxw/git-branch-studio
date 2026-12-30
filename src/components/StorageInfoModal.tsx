import {
  Check,
  Copy,
  FolderOpen,
  HardDrive,
  Loader2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import type { UninstallInfo } from "../types/git";

interface StorageInfoModalState {
  open: boolean;
  openModal: () => void;
  closeModal: () => void;
}

export const useStorageInfoModalStore = create<StorageInfoModalState>(
  (set) => ({
    open: false,
    openModal: () => set({ open: true }),
    closeModal: () => set({ open: false }),
  })
);

const INSTALLER_LABELS: Record<string, string> = {
  nsis: "Windows 安装版 (NSIS)",
  msi: "Windows 安装版 (MSI)",
  portable: "便携免安装版",
  dev: "本地开发调试版",
  unsupported: "浏览器预览模式",
};

function parentDir(p: string): string {
  const normalized = p.replace(/\//g, "\\");
  const idx = normalized.lastIndexOf("\\");
  return idx > 0 ? normalized.slice(0, idx) : p;
}

export function StorageInfoModal() {
  const { open, closeModal } = useStorageInfoModalStore();
  const pushToast = useRepoStore((s) => s.pushToast);

  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<UninstallInfo | null>(null);
  const [copiedKey, setCopiedKey] = useState<"exe" | "data" | null>(null);

  useEffect(() => {
    if (!open) return;
    if (!api.isTauriRuntime()) {
      setInfo({
        supported: false,
        installerType: "unsupported",
        uninstallerPath: null,
        msiProductCode: null,
        exePath: "浏览器 / Web 预览环境",
        dataDir: null,
        accountCount: 0,
        message: "",
      });
      return;
    }
    setLoading(true);
    void api
      .getUninstallInfo()
      .then((res) => setInfo(res))
      .catch((err) => {
        setInfo(null);
        pushToast("error", `检测本地存储位置失败: ${String(err)}`);
      })
      .finally(() => setLoading(false));
  }, [open, pushToast]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeModal]);

  if (!open) return null;

  const handleCopy = async (value: string, key: "exe" | "data", msg: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      pushToast("success", msg);
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1800);
    } catch {
      pushToast("error", "复制失败，请手动选中路径复制");
    }
  };

  return (
    <div
      onClick={closeModal}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="gbs-popover w-full max-w-xl rounded-2xl border border-[#263147] bg-[#111622] shadow-2xl overflow-hidden flex flex-col"
      >
        {/* 顶栏 */}
        <div className="px-5 py-3.5 border-b border-[#1E2636] bg-[#141B29] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <HardDrive className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100 truncate">
              GBS 存储位置与数据分布
            </h3>
            {info && (
              <span className="px-2 py-0.5 rounded bg-[#0B0E14] border border-[#232D42] text-[10px] text-slate-400 shrink-0">
                {INSTALLER_LABELS[info.installerType] ?? info.installerType}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1 rounded-lg hover:bg-[#1E2738] text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
            title="关闭 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体 */}
        <div className="p-5 space-y-3 text-xs">
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              <span>正在读取本地存储位置...</span>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-300">
                    程序可执行位置
                  </span>
                  {info?.exePath && api.isTauriRuntime() && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(info.exePath, "exe", "已复制程序路径")
                        }
                        className="p-1 rounded hover:bg-[#161D2B] text-slate-400 hover:text-cyan-300 cursor-pointer"
                        title="复制路径"
                      >
                        {copiedKey === "exe" ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void api
                            .openInFileManager(parentDir(info.exePath))
                            .catch((e) =>
                              pushToast("error", `打开目录失败: ${String(e)}`)
                            )
                        }
                        className="p-1 rounded hover:bg-[#161D2B] text-slate-400 hover:text-cyan-300 cursor-pointer"
                        title="在文件管理器中打开"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="font-mono-code text-[11px] text-slate-200 break-all">
                  {info?.exePath || "未知"}
                </div>
              </div>

              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-300">
                    应用数据目录（账号元信息 / RPC 存储）
                  </span>
                  {info?.dataDir && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            info.dataDir!,
                            "data",
                            "已复制数据目录路径"
                          )
                        }
                        className="p-1 rounded hover:bg-[#161D2B] text-slate-400 hover:text-cyan-300 cursor-pointer"
                        title="复制路径"
                      >
                        {copiedKey === "data" ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void api
                            .openInFileManager(info.dataDir!)
                            .catch((e) =>
                              pushToast("error", `打开目录失败: ${String(e)}`)
                            )
                        }
                        className="p-1 rounded hover:bg-[#161D2B] text-slate-400 hover:text-cyan-300 cursor-pointer"
                        title="在文件管理器中打开"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="font-mono-code text-[11px] text-cyan-300 break-all">
                  {info?.dataDir || "当前为浏览器模式，无本地文件目录"}
                </div>
                <div className="text-[10px] text-slate-500">
                  存放 <code className="font-mono-code">platform-accounts.json</code> 与 CLI/MCP 的{" "}
                  <code className="font-mono-code">ui-storage.json</code>。
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3 space-y-1">
                  <div className="font-medium text-slate-300">
                    平台令牌（系统加密）
                  </div>
                  <div className="text-[11px] text-slate-400 leading-relaxed">
                    保存在系统凭据管理器，服务名{" "}
                    <code className="font-mono-code text-emerald-300">
                      git-branch-studio
                    </code>
                    {info ? `（当前 ${info.accountCount} 个账号）` : ""}，绝不明文落盘。
                  </div>
                </div>

                <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3 space-y-1">
                  <div className="font-medium text-slate-300">
                    工作区 / 发布单 / 快照
                  </div>
                  <div className="text-[11px] text-slate-400 leading-relaxed">
                    前端配置、发布单、作者别名存于{" "}
                    <code className="font-mono-code text-sky-300">
                      localStorage
                    </code>{" "}
                    （开发版与正式版按 origin 隔离）；安全快照位于各仓库{" "}
                    <code className="font-mono-code text-amber-300">
                      refs/gbs-backup/*
                    </code>
                    。
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* 底部 */}
        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#141B29] flex justify-end">
          <button
            type="button"
            onClick={closeModal}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#232F46] text-slate-200 text-xs cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
