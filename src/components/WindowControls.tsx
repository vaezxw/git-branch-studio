import { Copy, Minus, Square, X } from "lucide-react";
import { type MouseEvent, useEffect, useState } from "react";
import { isTauriRuntime } from "../api/tauri";

/** 允许从非交互空白区域拖拽移动无边框桌面窗口 */
export function handleTitlebarMouseDown(e: MouseEvent<HTMLElement>) {
  if (!isTauriRuntime() || e.button !== 0 || e.detail >= 2) return;
  const target = e.target as HTMLElement | null;
  if (
    target?.closest(
      "button, a, input, select, textarea, [data-no-drag='true']"
    )
  ) {
    return;
  }
  void import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => getCurrentWindow().startDragging())
    .catch(() => {});
}

/** 双击标题栏空白处切换窗口最大化 / 还原 */
export function handleTitlebarDoubleClick(e: MouseEvent<HTMLElement>) {
  if (!isTauriRuntime()) return;
  const target = e.target as HTMLElement | null;
  if (
    target?.closest(
      "button, a, input, select, textarea, [data-no-drag='true']"
    )
  ) {
    return;
  }
  void import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => getCurrentWindow().toggleMaximize())
    .catch(() => {});
}

/** 融合在统一顶栏最右侧的窗口控制按键组（随主题自动变色适配） */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  const tauriMode = isTauriRuntime();

  useEffect(() => {
    if (!tauriMode) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;

    void import("@tauri-apps/api/window")
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        if (disposed) return;
        setMaximized(await win.isMaximized().catch(() => false));
        unlisten = await win.onResized(async () => {
          if (!disposed) {
            setMaximized(await win.isMaximized().catch(() => false));
          }
        });
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [tauriMode]);

  if (!tauriMode) return null;

  const handleMinimize = () => {
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().minimize())
      .catch(() => {});
  };

  const handleToggleMaximize = () => {
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().toggleMaximize())
      .catch(() => {});
  };

  const handleClose = () => {
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().close())
      .catch(() => {});
  };

  return (
    <div
      data-no-drag="true"
      className="flex items-center gap-0.5 pl-1.5 ml-1 border-l border-[#1E2636] shrink-0"
    >
      <button
        type="button"
        onClick={handleMinimize}
        className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-[#1A2232] transition-colors cursor-pointer"
        title="最小化窗口"
        aria-label="最小化窗口"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={handleToggleMaximize}
        className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-[#1A2232] transition-colors cursor-pointer"
        title={maximized ? "向下还原" : "最大化窗口"}
        aria-label={maximized ? "向下还原" : "最大化窗口"}
      >
        {maximized ? (
          <Copy className="w-3 h-3 rotate-90" />
        ) : (
          <Square className="w-3 h-3" />
        )}
      </button>

      <button
        type="button"
        onClick={handleClose}
        className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-white hover:bg-rose-500 transition-colors cursor-pointer"
        title="关闭窗口"
        aria-label="关闭窗口"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
