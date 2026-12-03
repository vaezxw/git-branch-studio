import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import * as vscode from "vscode";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
}

export type GbsEventHandler = (event: string, payload: unknown) => void;

/**
 * 托管原生 `gbs rpc` 子进程（带自动重启保护与 stdout JSON-RPC 多路复用）
 */
export class GbsRpcClient implements vscode.Disposable {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private eventHandlers = new Set<GbsEventHandler>();
  private restartCount = 0;
  private disposed = false;

  constructor(
    private readonly extensionPath: string,
    private readonly output: vscode.OutputChannel
  ) {}

  public getBinaryPath(): string {
    const ext = process.platform === "win32" ? ".exe" : "";
    const platformArchName = `gbs-${process.platform}-${process.arch}${ext}`;
    const genericName = `gbs${ext}`;

    const candidates = [
      path.join(this.extensionPath, "bin", platformArchName),
      path.join(this.extensionPath, "bin", genericName),
      path.resolve(this.extensionPath, "..", "..", "target", "release", genericName),
    ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        if (process.platform !== "win32") {
          try {
            fs.chmodSync(candidate, 0o755);
          } catch {
            // 忽略只读文件系统权限修改失败
          }
        }
        return candidate;
      }
    }
    return genericName;
  }

  public onEvent(handler: GbsEventHandler): vscode.Disposable {
    this.eventHandlers.add(handler);
    return new vscode.Disposable(() => {
      this.eventHandlers.delete(handler);
    });
  }

  public ensureStarted(): void {
    if (this.disposed || this.proc) return;
    const binPath = this.getBinaryPath();
    this.output.appendLine(`[GBS RPC] 启动后端进程: ${binPath} rpc`);

    const child = spawn(binPath, ["rpc"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.proc = child;

    const rl = readline.createInterface({
      input: child.stdout,
      crlfDelay: Infinity,
    });
    this.rl = rl;

    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as {
          id?: number | null;
          method?: string;
          params?: { event?: string; payload?: unknown };
          result?: unknown;
          error?: { message?: string };
        };

        if (typeof msg.id === "number") {
          const item = this.pending.get(msg.id);
          if (!item) return;
          this.pending.delete(msg.id);
          clearTimeout(item.timer);
          if (msg.error) {
            item.reject(new Error(msg.error.message || "RPC 执行失败"));
          } else {
            item.resolve(msg.result);
          }
          return;
        }

        if (msg.method === "gbs/event" && msg.params?.event) {
          for (const handler of this.eventHandlers) {
            try {
              handler(msg.params.event, msg.params.payload);
            } catch {
              // 忽略单个监听器异常
            }
          }
        }
      } catch (err) {
        this.output.appendLine(`[GBS RPC] 解析 stdout 异常: ${String(err)} | 原始行: ${trimmed}`);
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8").trim();
      if (text) {
        this.output.appendLine(`[GBS stderr] ${text}`);
      }
    });

    child.on("exit", (code, signal) => {
      this.output.appendLine(`[GBS RPC] 进程退出 (code=${code}, signal=${signal})`);
      this.cleanupProcessOnly();
      for (const [id, req] of this.pending.entries()) {
        clearTimeout(req.timer);
        req.reject(new Error(`GBS 后台进程意外退出 (code=${code})`));
        this.pending.delete(id);
      }

      if (!this.disposed && this.restartCount < 3) {
        const delayMs = 500 * Math.pow(2, this.restartCount);
        this.restartCount++;
        setTimeout(() => {
          if (!this.disposed) {
            this.ensureStarted();
          }
        }, delayMs);
      }
    });

    child.on("error", (err) => {
      this.output.appendLine(`[GBS RPC] 启动失败: ${err.message}`);
    });
  }

  public invoke(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    this.ensureStarted();
    const child = this.proc;
    if (!child || !child.stdin.writable) {
      return Promise.reject(new Error("GBS RPC 进程未就绪"));
    }

    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC 调用超时: ${method}`));
      }, 60_000);

      this.pending.set(id, { resolve, reject, timer });

      const payload = JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params,
      });
      child.stdin.write(`${payload}\n`, (err) => {
        if (err) {
          this.pending.delete(id);
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  private cleanupProcessOnly(): void {
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
    this.proc = null;
  }

  public dispose(): void {
    this.disposed = true;
    for (const req of this.pending.values()) {
      clearTimeout(req.timer);
      req.reject(new Error("扩展已卸载"));
    }
    this.pending.clear();
    if (this.proc) {
      this.proc.kill();
    }
    this.cleanupProcessOnly();
  }
}
