import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";
import {
  checkPluginUpdate,
  executePluginUpgrade,
  isNativeBackendAvailable,
  isTauriRuntime,
} from "../api/tauri";
import { APP_RELEASES_URL, APP_VERSION } from "../data/changelog";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "ready"
  | "up-to-date"
  | "error";

interface UpdateState {
  currentVersion: string;
  status: UpdateStatus;
  modalOpen: boolean;
  pendingUpdate: Update | null;
  newVersion: string | null;
  releaseDate: string | null;
  releaseNotes: string | null;
  downloadedBytes: number;
  totalBytes: number;
  errorMessage: string | null;
  pluginUpgradeMessage: string | null;
  lastCheckedAt: number | null;

  initVersion: () => Promise<void>;
  openModal: () => void;
  closeModal: () => void;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  installUpdate: () => Promise<void>;
}

export const GITHUB_RELEASES_URL = APP_RELEASES_URL;

export const useUpdateStore = create<UpdateState>((set, get) => ({
  currentVersion: APP_VERSION,
  status: "idle",
  modalOpen: false,
  pendingUpdate: null,
  newVersion: null,
  releaseDate: null,
  releaseNotes: null,
  downloadedBytes: 0,
  totalBytes: 0,
  errorMessage: null,
  pluginUpgradeMessage: null,
  lastCheckedAt: null,

  initVersion: async () => {
    if (!isTauriRuntime()) {
      set({ currentVersion: APP_VERSION });
      return;
    }
    try {
      const ver = await getVersion();
      if (ver) {
        set({ currentVersion: ver });
      }
    } catch {
      // 忽略开发环境或受限上下文读取异常
    }
  },

  openModal: () => set({ modalOpen: true }),

  closeModal: () => {
    if (get().status === "downloading") return;
    set({ modalOpen: false });
  },

  checkForUpdates: async (silent = false) => {
    if (get().status === "checking" || get().status === "downloading") return;

    const tauriMode = isTauriRuntime();
    if (!tauriMode && !isNativeBackendAvailable()) {
      if (!silent) {
        set({
          modalOpen: true,
          status: "error",
          errorMessage:
            "当前运行于纯浏览器预览环境，仅桌面端与 IDE 插件支持在线检查与升级；请前往 GitHub Releases 下载桌面端。",
        });
      }
      return;
    }

    if (!silent) {
      set({ modalOpen: true });
    }
    set({
      status: "checking",
      errorMessage: null,
      pluginUpgradeMessage: null,
      downloadedBytes: 0,
      totalBytes: 0,
    });

    try {
      if (!tauriMode) {
        const res = await checkPluginUpdate();
        if (res.hasUpdate) {
          set({
            status: "available",
            pendingUpdate: null,
            currentVersion: res.currentVersion || get().currentVersion,
            newVersion: res.latestVersion,
            releaseDate: null,
            releaseNotes: null,
            totalBytes: res.assetSize,
            lastCheckedAt: Date.now(),
          });
        } else {
          set({
            status: "up-to-date",
            pendingUpdate: null,
            currentVersion: res.currentVersion || get().currentVersion,
            newVersion: null,
            releaseDate: null,
            releaseNotes: null,
            lastCheckedAt: Date.now(),
          });
        }
        return;
      }

      const update = await check({ timeout: 15000 });
      const prevUpdate = get().pendingUpdate;

      if (update) {
        if (prevUpdate && prevUpdate !== update) {
          void prevUpdate.close().catch(() => {});
        }
        set({
          status: "available",
          pendingUpdate: update,
          currentVersion: update.currentVersion || get().currentVersion,
          newVersion: update.version,
          releaseDate: update.date ?? null,
          releaseNotes: update.body ?? null,
          lastCheckedAt: Date.now(),
        });
      } else {
        if (prevUpdate) {
          void prevUpdate.close().catch(() => {});
        }
        set({
          status: "up-to-date",
          pendingUpdate: null,
          newVersion: null,
          releaseDate: null,
          releaseNotes: null,
          lastCheckedAt: Date.now(),
        });
      }
    } catch (err) {
      if (silent) {
        // 启动静默检查遇到网络波动时不弹窗打扰用户
        set({ status: "idle" });
      } else {
        set({
          status: "error",
          errorMessage: `检查更新失败：${String(err)}`,
          lastCheckedAt: Date.now(),
        });
      }
    }
  },

  installUpdate: async () => {
    if (get().status === "downloading") return;

    if (!isTauriRuntime()) {
      if (!isNativeBackendAvailable()) return;
      set({
        status: "downloading",
        downloadedBytes: 0,
        errorMessage: null,
        pluginUpgradeMessage: null,
      });
      try {
        const res = await executePluginUpgrade(false, true);
        set({
          status: "ready",
          pluginUpgradeMessage: res.message,
        });
      } catch (err) {
        set({
          status: "error",
          errorMessage: `在线升级插件失败：${String(err)}`,
        });
      }
      return;
    }

    const update = get().pendingUpdate;
    if (!update) return;

    set({
      status: "downloading",
      downloadedBytes: 0,
      totalBytes: 0,
      errorMessage: null,
    });

    try {
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          set({
            totalBytes: event.data.contentLength ?? 0,
            downloadedBytes: 0,
          });
        } else if (event.event === "Progress") {
          set((s) => ({
            downloadedBytes: s.downloadedBytes + event.data.chunkLength,
          }));
        } else if (event.event === "Finished") {
          set((s) => ({
            downloadedBytes: s.totalBytes > 0 ? s.totalBytes : s.downloadedBytes,
          }));
        }
      });

      set({ status: "ready" });
      await relaunch();
    } catch (err) {
      set({
        status: "error",
        errorMessage: `下载或安装更新失败：${String(err)}`,
      });
    }
  },
}));
