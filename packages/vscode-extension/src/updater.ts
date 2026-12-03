import * as fs from "fs";
import * as https from "https";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";

const GITHUB_PLUGINS_MANIFEST_URL =
  "https://github.com/vaezxw/git-branch-studio/releases/latest/download/plugins.json";
const GITHUB_LATEST_WEB_URL =
  "https://github.com/vaezxw/git-branch-studio/releases/latest";
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const KEY_LAST_CHECK = "gbs.updater.lastCheckAt";
const KEY_IGNORED_TAG = "gbs.updater.ignoredTag";

interface ManifestAsset {
  name: string;
  url: string;
  size?: number;
}

interface PluginManifest {
  tag: string;
  releaseUrl?: string;
  assets?: Record<string, ManifestAsset>;
}

function parseSemver(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^v/i, "").split("-")[0];
  const parts = cleaned.split(".");
  if (parts.length < 2) return null;
  const nums = [
    Number.parseInt(parts[0], 10),
    Number.parseInt(parts[1] || "0", 10),
    Number.parseInt(parts[2] || "0", 10),
  ];
  if (nums.some((n) => Number.isNaN(n))) return null;
  return [nums[0], nums[1], nums[2]];
}

function isNewer(remoteTag: string, currentVersion: string): boolean {
  const r = parseSemver(remoteTag);
  const c = parseSemver(currentVersion);
  if (!r || !c) return false;
  for (let i = 0; i < 3; i++) {
    if (r[i] > c[i]) return true;
    if (r[i] < c[i]) return false;
  }
  return false;
}

function fetchBufferFollowRedirects(
  targetUrl: string,
  userAgent: string,
  accept: string,
  maxRedirects = 6
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      targetUrl,
      {
        headers: {
          "User-Agent": userAgent,
          Accept: accept,
        },
        timeout: 30_000,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (
          (status === 301 || status === 302 || status === 307 || status === 308) &&
          res.headers.location &&
          maxRedirects > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          resolve(
            fetchBufferFollowRedirects(nextUrl, userAgent, accept, maxRedirects - 1)
          );
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`HTTP 请求失败: status=${status}`));
          return;
        }

        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("网络请求超时"));
    });
    req.on("error", reject);
  });
}

function resolveRedirectTag(
  targetUrl: string,
  userAgent: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      targetUrl,
      {
        headers: { "User-Agent": userAgent },
        timeout: 20_000,
      },
      (res) => {
        res.resume();
        const loc = res.headers.location;
        if (!loc) {
          reject(new Error(`未获取到版本重定向响应 (status=${res.statusCode})`));
          return;
        }
        const cleanLoc = loc.replace(/\/+$/, "");
        const tag = cleanLoc.split("/").pop() ?? "";
        if (!tag || tag === "latest") {
          reject(new Error(`无法解析版本标签: ${loc}`));
          return;
        }
        resolve(tag);
      }
    );
    req.on("timeout", () => req.destroy(new Error("网络请求超时")));
    req.on("error", reject);
  });
}

async function fetchLatestManifest(currentVersion: string): Promise<PluginManifest> {
  const ua = `git-branch-studio-ext/${currentVersion}`;
  try {
    const buf = await fetchBufferFollowRedirects(
      GITHUB_PLUGINS_MANIFEST_URL,
      ua,
      "application/json"
    );
    const parsed = JSON.parse(buf.toString("utf8")) as PluginManifest;
    if (parsed && typeof parsed.tag === "string" && parsed.tag.trim()) {
      return parsed;
    }
  } catch {
    // 兼容未附带 plugins.json 的早期 Release
  }

  const tag = await resolveRedirectTag(GITHUB_LATEST_WEB_URL, ua);
  const ver = tag.replace(/^v/i, "");
  const vsixName = `git-branch-studio-${ver}.vsix`;
  return {
    tag,
    releaseUrl: `https://github.com/vaezxw/git-branch-studio/releases/tag/${tag}`,
    assets: {
      vsix: {
        name: vsixName,
        url: `https://github.com/vaezxw/git-branch-studio/releases/download/${tag}/${vsixName}`,
      },
    },
  };
}

async function installVsixFromRelease(
  manifest: PluginManifest,
  vsixAsset: ManifestAsset,
  currentVersion: string,
  output: vscode.OutputChannel
): Promise<void> {
  const tmpFile = path.join(
    os.tmpdir(),
    `gbs-update-${Date.now()}-${vsixAsset.name}`
  );
  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `正在在线更新 Git Branch Studio (${manifest.tag})...`,
        cancellable: false,
      },
      async (progress) => {
        progress.report({ message: `下载 ${vsixAsset.name}...` });
        const buf = await fetchBufferFollowRedirects(
          vsixAsset.url,
          `git-branch-studio-ext/${currentVersion}`,
          "application/octet-stream"
        );
        fs.writeFileSync(tmpFile, buf);
        progress.report({ message: "正在安装新版扩展..." });
        await vscode.commands.executeCommand(
          "workbench.extensions.installExtension",
          vscode.Uri.file(tmpFile)
        );
      }
    );

    const choice = await vscode.window.showInformationMessage(
      `Git Branch Studio ${manifest.tag} 已安装完成，重新加载窗口后立即生效。`,
      "立即重新加载"
    );
    if (choice === "立即重新加载") {
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    output.appendLine(`[GBS Updater] 更新失败: ${msg}`);
    void vscode.window.showErrorMessage(`在线更新失败: ${msg}`);
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // 忽略临时文件清理失败
    }
  }
}

export async function checkExtensionUpdates(
  context: vscode.ExtensionContext,
  output: vscode.OutputChannel,
  manual: boolean
): Promise<void> {
  const currentVersion =
    (context.extension.packageJSON as { version?: string }).version ?? "0.0.0";

  if (!manual) {
    const lastCheck = context.globalState.get<number>(KEY_LAST_CHECK) ?? 0;
    if (Date.now() - lastCheck < CHECK_INTERVAL_MS) {
      return;
    }
  }

  try {
    const manifest = await fetchLatestManifest(currentVersion);
    await context.globalState.update(KEY_LAST_CHECK, Date.now());

    if (!manifest.tag || !isNewer(manifest.tag, currentVersion)) {
      if (manual) {
        void vscode.window.showInformationMessage(
          `当前 Git Branch Studio v${currentVersion} 已是最新版本。`
        );
      }
      return;
    }

    const ignored = context.globalState.get<string>(KEY_IGNORED_TAG);
    if (!manual && ignored === manifest.tag) {
      return;
    }

    const ver = manifest.tag.replace(/^v/i, "");
    const vsixAsset: ManifestAsset = manifest.assets?.vsix ?? {
      name: `git-branch-studio-${ver}.vsix`,
      url: `https://github.com/vaezxw/git-branch-studio/releases/download/${manifest.tag}/git-branch-studio-${ver}.vsix`,
    };
    const releasePage =
      manifest.releaseUrl ??
      `https://github.com/vaezxw/git-branch-studio/releases/tag/${manifest.tag}`;

    const action = await vscode.window.showInformationMessage(
      `Git Branch Studio 发现新版本 ${manifest.tag}（当前 v${currentVersion}）`,
      "一键在线更新",
      "查看发布说明",
      "忽略此版本"
    );

    if (action === "一键在线更新") {
      await installVsixFromRelease(manifest, vsixAsset, currentVersion, output);
    } else if (action === "查看发布说明") {
      void vscode.env.openExternal(vscode.Uri.parse(releasePage));
    } else if (action === "忽略此版本") {
      await context.globalState.update(KEY_IGNORED_TAG, manifest.tag);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    output.appendLine(`[GBS Updater] 检查更新跳过: ${msg}`);
    if (manual) {
      void vscode.window.showWarningMessage(`检查更新失败: ${msg}`);
    }
  }
}
