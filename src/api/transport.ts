import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as tauriOpenDialog } from "@tauri-apps/plugin-dialog";

interface VsCodeApi {
  postMessage: (message: unknown) => void;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
    __GBS_VSCODE_API__?: VsCodeApi;
  }
}

function getVsCodeApi(): VsCodeApi | null {
  if (typeof window === "undefined") return null;
  if (window.__GBS_VSCODE_API__) return window.__GBS_VSCODE_API__;
  if (typeof window.acquireVsCodeApi === "function") {
    const api = window.acquireVsCodeApi();
    window.__GBS_VSCODE_API__ = api;
    return api;
  }
  return null;
}

export interface McpAppRepoIntent {
  repoPath?: string;
  availableRepos?: string[];
  tab?: string;
}

export interface McpAppBridge {
  invoke: <T>(cmd: string, args: Record<string, unknown>) => Promise<T>;
  pickFolder: (title: string) => Promise<string | null>;
  openExternalUrl: (url: string) => Promise<void>;
  subscribeRepoIntent: (handler: (intent: McpAppRepoIntent) => void) => () => void;
}

let mcpAppBridge: McpAppBridge | null = null;

export function registerMcpAppBridge(bridge: McpAppBridge): void {
  mcpAppBridge = bridge;
}

export function isMcpAppRuntime(): boolean {
  return mcpAppBridge !== null;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

export function isVscodeWebviewRuntime(): boolean {
  if (typeof window === "undefined" || isTauriRuntime()) return false;
  return Boolean(window.__GBS_VSCODE_API__ || typeof window.acquireVsCodeApi === "function");
}

export function isNativeBackendAvailable(): boolean {
  return isTauriRuntime() || isVscodeWebviewRuntime() || isMcpAppRuntime();
}

let nextRpcId = 1;
const pendingRpc = new Map<
  number,
  { resolve: (val: unknown) => void; reject: (err: Error) => void }
>();
const eventListeners = new Map<string, Set<(payload: unknown) => void>>();
let listenerAttached = false;

function ensureVscodeMessageListener(): void {
  if (listenerAttached || typeof window === "undefined") return;
  listenerAttached = true;

  window.addEventListener("message", (ev: MessageEvent) => {
    const msg = ev.data as Record<string, unknown> | null;
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "gbs:response" && typeof msg.id === "number") {
      const pending = pendingRpc.get(msg.id);
      if (!pending) return;
      pendingRpc.delete(msg.id);
      if (typeof msg.error === "string" && msg.error) {
        pending.reject(new Error(msg.error));
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    if (msg.type === "gbs:event" && typeof msg.event === "string") {
      const listeners = eventListeners.get(msg.event);
      if (!listeners) return;
      for (const fn of listeners) {
        try {
          fn(msg.payload);
        } catch {
          // 忽略单个订阅回调异常，避免阻塞其他监听器
        }
      }
    }
  });
}

function sendVscodeBridgeRequest<T>(
  type: "gbs:invoke" | "gbs:pickFolder" | "gbs:openExternalUrl",
  payload: Record<string, unknown>
): Promise<T> {
  const vscode = getVsCodeApi();
  if (!vscode) {
    return Promise.reject(new Error("当前运行环境不支持 VS Code Webview 通信"));
  }
  ensureVscodeMessageListener();

  const id = nextRpcId++;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRpc.delete(id);
      reject(new Error(`请求超时: ${type}`));
    }, 60_000);

    pendingRpc.set(id, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val as T);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });

    vscode.postMessage({ type, id, ...payload });
  });
}

export async function transportInvoke<T>(
  cmd: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  if (isTauriRuntime()) {
    return tauriInvoke<T>(cmd, args);
  }
  if (isVscodeWebviewRuntime()) {
    return sendVscodeBridgeRequest<T>("gbs:invoke", { cmd, args });
  }
  if (mcpAppBridge) {
    return mcpAppBridge.invoke<T>(cmd, args);
  }
  throw new Error("当前在纯浏览器预览环境，无法调用本地 Git 后端。");
}

export async function transportListen<T>(
  event: string,
  handler: (payload: T) => void
): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    return tauriListen<T>(event, (ev) => handler(ev.payload));
  }
  if (isVscodeWebviewRuntime()) {
    ensureVscodeMessageListener();
    let set = eventListeners.get(event);
    if (!set) {
      set = new Set();
      eventListeners.set(event, set);
    }
    const wrapped = (p: unknown) => handler(p as T);
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }
  return () => {};
}

export async function transportPickFolder(title: string): Promise<string | null> {
  if (isTauriRuntime()) {
    const selected = await tauriOpenDialog({
      directory: true,
      multiple: false,
      title,
    });
    if (typeof selected === "string" && selected.trim()) {
      return selected;
    }
    return null;
  }
  if (isVscodeWebviewRuntime()) {
    return sendVscodeBridgeRequest<string | null>("gbs:pickFolder", { title });
  }
  if (mcpAppBridge) {
    return mcpAppBridge.pickFolder(title);
  }
  throw new Error("当前在纯浏览器预览环境，无法调用本地目录选择器，请使用桌面端、IDE 插件或下方演示模式。");
}

export async function transportOpenExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    return tauriInvoke<void>("open_external_url", { url });
  }
  if (isVscodeWebviewRuntime()) {
    await sendVscodeBridgeRequest<void>("gbs:openExternalUrl", { url });
    return;
  }
  if (mcpAppBridge) {
    await mcpAppBridge.openExternalUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function subscribeMcpRepoIntent(
  handler: (intent: McpAppRepoIntent) => void
): () => void {
  if (!mcpAppBridge) return () => {};
  return mcpAppBridge.subscribeRepoIntent(handler);
}

export function notifyWebviewReady(): void {
  const vscode = getVsCodeApi();
  if (vscode) {
    ensureVscodeMessageListener();
    vscode.postMessage({ type: "gbs:ready" });
  }
}
