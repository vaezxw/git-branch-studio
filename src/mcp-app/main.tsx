import { App } from "@modelcontextprotocol/ext-apps";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import pkg from "../../package.json";
import AppComponent from "../App";
import { initPersistentStorage } from "../api/storage";
import { type McpAppRepoIntent, registerMcpAppBridge } from "../api/transport";
import "../index.css";
import { useRepoStore } from "../stores/useRepoStore";
import { useThemeStore } from "../stores/useThemeStore";

const rootEl = document.getElementById("root")!;
const root = createRoot(rootEl);

const intentListeners = new Set<(intent: McpAppRepoIntent) => void>();
let bufferedIntent: McpAppRepoIntent | null = null;

function dispatchRepoIntent(intent: McpAppRepoIntent) {
  if (!intent.repoPath && (!intent.availableRepos || intent.availableRepos.length === 0)) {
    return;
  }
  if (intentListeners.size === 0) {
    bufferedIntent = intent;
    return;
  }
  for (const listener of intentListeners) {
    try {
      listener(intent);
    } catch {
      // 忽略单个监听异常
    }
  }
}

function extractIntentFromPayload(payload: unknown): McpAppRepoIntent | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as Record<string, unknown>;
  const tab = typeof obj.tab === "string" ? obj.tab : undefined;
  const repoPath =
    typeof obj.repoPath === "string" && obj.repoPath.trim()
      ? obj.repoPath.trim()
      : undefined;

  let availableRepos: string[] | undefined;
  if (Array.isArray(obj.availableRepos)) {
    const list = obj.availableRepos
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          if (typeof rec.repoPath === "string") return rec.repoPath.trim();
          if (typeof rec.path === "string") return rec.path.trim();
        }
        return "";
      })
      .filter(Boolean);
    if (list.length > 0) {
      availableRepos = list;
    }
  }

  if (!repoPath && !availableRepos) return null;
  return { repoPath, availableRepos, tab };
}

function renderLoadingView(message: string) {
  root.render(
    <div
      style={{
        height: "100vh",
        width: "100vw",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "12px",
        backgroundColor: "#0B0E14",
        color: "#CBD5E1",
        fontSize: "13px",
      }}
    >
      <div style={{ fontWeight: 600, fontSize: "15px", color: "#F1F5F9" }}>
        Git Branch Studio
      </div>
      <div>{message}</div>
    </div>
  );
}

function renderErrorView(errMsg: string) {
  root.render(
    <div
      style={{
        height: "100vh",
        width: "100vw",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "12px",
        padding: "24px",
        backgroundColor: "#0B0E14",
        color: "#FCA5A5",
        fontSize: "13px",
        textAlign: "center",
      }}
    >
      <div style={{ fontWeight: 600, fontSize: "15px", color: "#F87171" }}>
        连接 Git Branch Studio MCP 宿主失败
      </div>
      <div style={{ maxWidth: "460px", color: "#94A3B8", lineHeight: 1.6 }}>{errMsg}</div>
      <button
        type="button"
        onClick={() => void bootstrapMcpApp()}
        style={{
          padding: "8px 16px",
          borderRadius: "8px",
          border: "1px solid #334155",
          backgroundColor: "#1E293B",
          color: "#F8FAFC",
          cursor: "pointer",
        }}
      >
        重试连接
      </button>
    </div>
  );
}

async function bootstrapMcpApp() {
  renderLoadingView("正在连接 MCP 宿主并初始化工作台...");

  const app = new App({ name: "Git Branch Studio", version: pkg.version }, {});

  app.ontoolinput = ({ arguments: args }) => {
    const intent = extractIntentFromPayload(args);
    if (intent) dispatchRepoIntent(intent);
  };

  app.ontoolresult = (result) => {
    const intent = extractIntentFromPayload(result?.structuredContent);
    if (intent) dispatchRepoIntent(intent);
  };

  const callRpc = async <T,>(
    cmd: string,
    args: Record<string, unknown> = {}
  ): Promise<T> => {
    const res = await app.callServerTool({
      name: "gbs_ui_invoke",
      arguments: { cmd, args },
    });
    const structured = res?.structuredContent as Record<string, unknown> | undefined;
    if (res?.isError) {
      const textContent = res.content?.find((c) => c.type === "text") as
        | { text?: string }
        | undefined;
      const errText =
        (typeof structured?.error === "string" && structured.error) ||
        textContent?.text ||
        `MCP 调用 ${cmd} 失败`;
      throw new Error(errText);
    }
    if (structured && "result" in structured) {
      return structured.result as T;
    }
    return undefined as T;
  };

  try {
    await app.connect();

    let initialStorage: Record<string, unknown> = {};
    try {
      const loaded = await callRpc<Record<string, unknown>>("get_ui_storage", {});
      if (loaded && typeof loaded === "object") {
        initialStorage = loaded;
      }
    } catch {
      // 持久存储初始化失败时安全降级为空对象
    }

    initPersistentStorage(initialStorage, (key, value) => {
      void callRpc("set_ui_storage", { key, value }).catch(() => {});
    });

    registerMcpAppBridge({
      invoke: callRpc,
      pickFolder: async (title) => {
        const selected = await callRpc<string | null>("pick_directory", { title });
        return typeof selected === "string" && selected.trim() ? selected : null;
      },
      openExternalUrl: async (url) => {
        try {
          await app.openLink({ url });
        } catch {
          await callRpc("open_external_url", { url });
        }
      },
      subscribeRepoIntent: (handler) => {
        intentListeners.add(handler);
        if (bufferedIntent) {
          const pending = bufferedIntent;
          bufferedIntent = null;
          handler(pending);
        }
        return () => {
          intentListeners.delete(handler);
        };
      },
    });

    useThemeStore.getState().reloadFromStorage();
    useRepoStore.getState().reloadFromStorage();

    root.render(
      <StrictMode>
        <AppComponent />
      </StrictMode>
    );
  } catch (err) {
    renderErrorView(err instanceof Error ? err.message : String(err));
  }
}

void bootstrapMcpApp();
