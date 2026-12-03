import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { GbsRpcClient } from "./gbsRpcClient";
import { checkExtensionUpdates } from "./updater";

function findWorkspaceGitRepos(): string[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const found: string[] = [];
  for (const folder of folders) {
    const fsPath = folder.uri.fsPath;
    if (fs.existsSync(path.join(fsPath, ".git"))) {
      found.push(fsPath);
      continue;
    }
    // 兼容“父级目录”作为工作区打开场景：扫一层子目录
    try {
      const entries = fs.readdirSync(fsPath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules") {
          const child = path.join(fsPath, entry.name);
          if (fs.existsSync(path.join(child, ".git"))) {
            found.push(child);
          }
        }
      }
    } catch {
      // 忽略无权访问目录
    }
  }
  return Array.from(new Set(found));
}

function buildWorkbenchHtml(webview: vscode.Webview, extensionPath: string): string {
  const distDir = path.join(extensionPath, "media", "webview");
  const indexHtmlPath = path.join(distDir, "index.html");
  if (!fs.existsSync(indexHtmlPath)) {
    return `<!doctype html><html><body style="font-family:sans-serif;padding:24px;color:#e2e8f0;background:#0b0e14">
      <h2>未找到嵌入式前端资源</h2>
      <p>请先在项目根目录执行 <code>pnpm run build:webview</code> 构建 Webview 资源。</p>
    </body></html>`;
  }

  let html = fs.readFileSync(indexHtmlPath, "utf8");
  const baseUri = webview.asWebviewUri(vscode.Uri.file(distDir)).toString();
  html = html.replace(/(src|href)="\.\/([^"]+)"/g, `$1="${baseUri}/$2"`);
  html = html.replace(/(src|href)="\/assets\/([^"]+)"/g, `$1="${baseUri}/assets/$2"`);

  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} data: blob: https:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource} data:`,
  ].join("; ");

  return html.replace(
    "<head>",
    `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}">`
  );
}

class LauncherSidebarProvider implements vscode.WebviewViewProvider {
  constructor(private readonly onOpenWorkbench: () => void) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    webviewView.webview.options = { enableScripts: true };
    const repos = findWorkspaceGitRepos();
    const repoListHtml =
      repos.length > 0
        ? repos
            .map(
              (r) =>
                `<li style="margin:4px 0;font-family:monospace;font-size:11px;opacity:.85">${path.basename(r)}</li>`
            )
            .join("")
        : `<li style="font-size:11px;opacity:.65">当前工作区未检测到 .git 仓库</li>`;

    webviewView.webview.html = `<!doctype html>
<html>
<body style="padding:12px;font-family:var(--vscode-font-family);color:var(--vscode-foreground);">
  <p style="font-size:12px;line-height:1.5;margin-top:0;">
    融合 DAG 多轨图谱、泳道流向防污染、Worktree 无感预检与 Hotfix 漏合追踪。
  </p>
  <button id="openBtn" style="width:100%;padding:8px 12px;border:none;border-radius:6px;cursor:pointer;background:var(--vscode-button-background);color:var(--vscode-button-foreground);font-weight:600;">
    打开全屏分支治理工作台
  </button>
  <button id="mcpBtn" style="width:100%;margin-top:8px;padding:7px 12px;border:1px solid var(--vscode-widget-border);border-radius:6px;cursor:pointer;background:transparent;color:var(--vscode-foreground);">
    为当前工作区接入 AI MCP
  </button>
  <button id="updBtn" style="width:100%;margin-top:6px;padding:6px 12px;border:1px solid var(--vscode-widget-border);border-radius:6px;cursor:pointer;background:transparent;color:var(--vscode-descriptionForeground);font-size:11px;">
    检查在线更新
  </button>
  <div style="margin-top:14px;font-size:11px;font-weight:600;opacity:.75;">检测到的工作区仓库 (${repos.length})</div>
  <ul style="padding-left:16px;margin-top:6px;">${repoListHtml}</ul>
  <script>
    const vscode = acquireVsCodeApi();
    document.getElementById("openBtn").addEventListener("click", () => vscode.postMessage({ type: "open" }));
    document.getElementById("mcpBtn").addEventListener("click", () => vscode.postMessage({ type: "setupMcp" }));
    document.getElementById("updBtn").addEventListener("click", () => vscode.postMessage({ type: "checkUpdates" }));
  </script>
</body>
</html>`;

    webviewView.webview.onDidReceiveMessage((msg: { type?: string }) => {
      if (msg.type === "open") {
        this.onOpenWorkbench();
      } else if (msg.type === "setupMcp") {
        void vscode.commands.executeCommand("gitBranchStudio.setupMcp");
      } else if (msg.type === "checkUpdates") {
        void vscode.commands.executeCommand("gitBranchStudio.checkUpdates");
      }
    });
  }
}

async function setupWorkspaceMcpConfig(rpc: GbsRpcClient): Promise<void> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    void vscode.window.showWarningMessage("请先打开一个本地工作区文件夹，再执行 MCP 接入。");
    return;
  }

  const targetChoice = await vscode.window.showQuickPick(
    [
      { label: "Cursor (.cursor/mcp.json)", relPath: path.join(".cursor", "mcp.json") },
      { label: "VS Code (.vscode/mcp.json)", relPath: path.join(".vscode", "mcp.json") },
    ],
    { placeHolder: "选择要写入 Git Branch Studio MCP 配置的目标文件" }
  );
  if (!targetChoice) return;

  const rootDir = folders[0].uri.fsPath;
  const targetFile = path.join(rootDir, targetChoice.relPath);
  const binPath = rpc.getBinaryPath().replace(/\\/g, "/");

  let existing: Record<string, unknown> = {};
  if (fs.existsSync(targetFile)) {
    try {
      existing = JSON.parse(fs.readFileSync(targetFile, "utf8")) as Record<string, unknown>;
    } catch {
      existing = {};
    }
  }

  const serversKey = targetChoice.relPath.includes(".vscode") ? "servers" : "mcpServers";
  const currentServers =
    (existing[serversKey] as Record<string, unknown> | undefined) ?? {};
  currentServers["git-branch-studio"] = {
    command: binPath,
    args: ["mcp"],
  };
  existing[serversKey] = currentServers;

  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, `${JSON.stringify(existing, null, 2)}\n`, "utf8");
  void vscode.window.showInformationMessage(
    `已将 Git Branch Studio MCP 服务写入 ${targetChoice.relPath}`
  );
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("Git Branch Studio");
  const rpc = new GbsRpcClient(context.extensionPath, output);
  context.subscriptions.push(output, rpc);

  let currentPanel: vscode.WebviewPanel | undefined;

  const openWorkbench = () => {
    if (currentPanel) {
      currentPanel.reveal(vscode.ViewColumn.One);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "gitBranchStudio.workbench",
      "Git Branch Studio",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.file(path.join(context.extensionPath, "media"))],
      }
    );
    currentPanel = panel;
    panel.webview.html = buildWorkbenchHtml(panel.webview, context.extensionPath);

    const eventDisp = rpc.onEvent((event, payload) => {
      void panel.webview.postMessage({ type: "gbs:event", event, payload });
    });

    const msgDisp = panel.webview.onDidReceiveMessage(
      async (msg: {
        type?: string;
        id?: number;
        cmd?: string;
        args?: Record<string, unknown>;
        title?: string;
        url?: string;
      }) => {
        if (msg.type === "gbs:ready") {
          const repos = findWorkspaceGitRepos();
          if (repos.length > 0) {
            void panel.webview.postMessage({
              type: "gbs:event",
              event: "gbs:workspace-repos",
              payload: repos,
            });
          }
          return;
        }

        if (msg.type === "gbs:invoke" && typeof msg.id === "number" && msg.cmd) {
          try {
            const result = await rpc.invoke(msg.cmd, msg.args ?? {});
            void panel.webview.postMessage({
              type: "gbs:response",
              id: msg.id,
              result,
            });
          } catch (err) {
            void panel.webview.postMessage({
              type: "gbs:response",
              id: msg.id,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (msg.type === "gbs:pickFolder" && typeof msg.id === "number") {
          const uris = await vscode.window.showOpenDialog({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            title: msg.title || "选择目录",
          });
          void panel.webview.postMessage({
            type: "gbs:response",
            id: msg.id,
            result: uris && uris[0] ? uris[0].fsPath : null,
          });
          return;
        }

        if (msg.type === "gbs:openExternalUrl" && typeof msg.id === "number") {
          try {
            if (msg.url) {
              await vscode.env.openExternal(vscode.Uri.parse(msg.url));
            }
            void panel.webview.postMessage({ type: "gbs:response", id: msg.id, result: null });
          } catch (err) {
            void panel.webview.postMessage({
              type: "gbs:response",
              id: msg.id,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
    );

    panel.onDidDispose(() => {
      eventDisp.dispose();
      msgDisp.dispose();
      currentPanel = undefined;
    });
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("gitBranchStudio.openWorkbench", openWorkbench),
    vscode.commands.registerCommand("gitBranchStudio.setupMcp", () => setupWorkspaceMcpConfig(rpc)),
    vscode.commands.registerCommand("gitBranchStudio.checkUpdates", () =>
      checkExtensionUpdates(context, output, true)
    ),
    vscode.window.registerWebviewViewProvider(
      "gitBranchStudio.launcherView",
      new LauncherSidebarProvider(openWorkbench)
    )
  );

  // 静默延迟检查扩展更新（24 小时节流）
  const updateTimer = setTimeout(() => {
    void checkExtensionUpdates(context, output, false);
  }, 5000);
  context.subscriptions.push(new vscode.Disposable(() => clearTimeout(updateTimer)));
}

export function deactivate(): void {}
