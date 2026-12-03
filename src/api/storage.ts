/**
 * 统一本地持久存储抽象：
 * - 桌面端与 VS Code Webview：直接读写 window.localStorage；
 * - 沙箱 iframe（如 Antigravity MCP Apps）：通过后端 RPC 持久化至 data_dir/ui-storage.json，
 *   并在前端内存 Map 中提供同步读取，保证跨重启记忆工作区、主题与布局设置。
 */

type PersistHook = (key: string, value: string | null) => void;

const memoryStore = new Map<string, string>();
let backingHook: PersistHook | null = null;
let useMemoryStore = false;

export function initPersistentStorage(
  initialEntries: Record<string, unknown>,
  persistHook: PersistHook
): void {
  memoryStore.clear();
  for (const [k, v] of Object.entries(initialEntries)) {
    if (typeof v === "string") {
      memoryStore.set(k, v);
    }
  }
  backingHook = persistHook;
  useMemoryStore = true;
}

function readNativeLocalStorage(key: string): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeNativeLocalStorage(key: string, value: string | null): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // 沙箱或隐私模式可能禁止访问 localStorage，安全忽略
  }
}

export const safeStorage = {
  getItem(key: string): string | null {
    if (useMemoryStore) {
      if (memoryStore.has(key)) {
        return memoryStore.get(key) ?? null;
      }
      return readNativeLocalStorage(key);
    }
    return readNativeLocalStorage(key);
  },

  setItem(key: string, value: string): void {
    if (useMemoryStore) {
      memoryStore.set(key, value);
      writeNativeLocalStorage(key, value);
      try {
        backingHook?.(key, value);
      } catch {
        // 忽略异步落盘异常
      }
      return;
    }
    writeNativeLocalStorage(key, value);
  },

  removeItem(key: string): void {
    if (useMemoryStore) {
      memoryStore.delete(key);
      writeNativeLocalStorage(key, null);
      try {
        backingHook?.(key, null);
      } catch {
        // 忽略异步落盘异常
      }
      return;
    }
    writeNativeLocalStorage(key, null);
  },
};
