import {
  Check,
  Clipboard,
  CloudDownload,
  Code2,
  Copy,
  FolderOpen,
  GitBranchPlus,
  History,
  Home,
  Layers,
  LayoutGrid,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Terminal,
  Trash2,
  Users,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { useRepoStore, type WorkspaceTab } from "../stores/useRepoStore";

export type ContextMenuItem =
  | {
      type?: "item";
      id: string;
      label: string;
      icon?: ReactNode;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      checked?: boolean;
      onSelect: () => unknown;
    }
  | { type: "divider"; id?: string }
  | { type: "header"; id?: string; label: string };

type ActionContextMenuItem = Extract<ContextMenuItem, { onSelect: unknown }>;

export type ContextMenuEventLike =
  | MouseEvent
  | ReactMouseEvent<HTMLElement>
  | {
      clientX: number;
      clientY: number;
      preventDefault: () => void;
      stopPropagation: () => void;
    };

interface ContextMenuState {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  openMenu: (e: ContextMenuEventLike, items: ContextMenuItem[]) => void;
  closeMenu: () => void;
}

function normalizeMenuItems(raw: ContextMenuItem[]): ContextMenuItem[] {
  const result: ContextMenuItem[] = [];
  for (const item of raw) {
    if (item.type === "divider") {
      if (result.length === 0) continue;
      if (result[result.length - 1]?.type === "divider") continue;
      result.push(item);
      continue;
    }
    result.push(item);
  }
  while (result.length > 0 && result[result.length - 1]?.type === "divider") {
    result.pop();
  }
  const hasAction = result.some(
    (item) => item.type !== "divider" && item.type !== "header"
  );
  return hasAction ? result : [];
}

export const useContextMenuStore = create<ContextMenuState>((set) => ({
  open: false,
  x: 0,
  y: 0,
  items: [],
  openMenu: (e, rawItems) => {
    e.preventDefault();
    e.stopPropagation();
    const items = normalizeMenuItems(rawItems);
    if (items.length === 0) {
      set({ open: false, items: [] });
      return;
    }
    set({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items,
    });
  },
  closeMenu: () => set({ open: false }),
}));

export async function copyTextToClipboard(
  text: string,
  successHint?: string
): Promise<boolean> {
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    ok = false;
  }

  if (!ok) {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "true");
      textarea.style.position = "fixed";
      textarea.style.top = "-9999px";
      textarea.style.left = "-9999px";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      ok = document.execCommand("copy");
      document.body.removeChild(textarea);
    } catch {
      ok = false;
    }
  }

  const pushToast = useRepoStore.getState().pushToast;
  if (ok) {
    pushToast("success", successHint ?? "已复制到剪贴板");
  } else {
    pushToast("error", "复制失败，请检查系统剪贴板权限");
  }
  return ok;
}

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function isTextEditableTarget(
  target: EventTarget | null
): target is HTMLInputElement | HTMLTextAreaElement | HTMLElement {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has((target.type || "text").toLowerCase());
  }
  return target.isContentEditable;
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function replaceSelectionInTextControl(
  el: HTMLInputElement | HTMLTextAreaElement,
  replacement: string
) {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const nextValue =
    el.value.slice(0, start) + replacement + el.value.slice(end);
  setNativeInputValue(el, nextValue);
  const nextCaret = start + replacement.length;
  requestAnimationFrame(() => {
    try {
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    } catch {
      // 忽略部分输入类型不支持 setSelectionRange 的情况
    }
  });
}

function getSelectedEditableText(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLElement
): string {
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement
  ) {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    return end > start ? el.value.slice(start, end) : "";
  }
  return window.getSelection()?.toString() ?? "";
}

function buildEditableContextItems(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLElement
): ContextMenuItem[] {
  const isReadOnly =
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
      ? el.readOnly || el.disabled
      : !el.isContentEditable;
  const selectedText = getSelectedEditableText(el);
  const hasSelection = selectedText.length > 0;
  const hasContent =
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
      ? el.value.length > 0
      : (el.textContent?.length ?? 0) > 0;

  return [
    {
      id: "edit-cut",
      label: "剪切",
      icon: <Scissors className="w-3.5 h-3.5 text-slate-400" />,
      shortcut: "Ctrl+X",
      disabled: !hasSelection || isReadOnly,
      onSelect: async () => {
        if (!hasSelection || isReadOnly) return;
        const copied = await copyTextToClipboard(selectedText, "已剪切到剪贴板");
        if (!copied) return;
        if (
          el instanceof HTMLInputElement ||
          el instanceof HTMLTextAreaElement
        ) {
          replaceSelectionInTextControl(el, "");
        } else {
          el.focus();
          document.execCommand("delete");
        }
      },
    },
    {
      id: "edit-copy",
      label: "复制",
      icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
      shortcut: "Ctrl+C",
      disabled: !hasSelection,
      onSelect: () => copyTextToClipboard(selectedText),
    },
    {
      id: "edit-paste",
      label: "粘贴",
      icon: <Clipboard className="w-3.5 h-3.5 text-slate-400" />,
      shortcut: "Ctrl+V",
      disabled: isReadOnly,
      onSelect: async () => {
        if (isReadOnly) return;
        try {
          if (!navigator.clipboard?.readText) {
            useRepoStore.getState().pushToast("info", "请使用 Ctrl+V 粘贴");
            return;
          }
          const text = await navigator.clipboard.readText();
          if (
            el instanceof HTMLInputElement ||
            el instanceof HTMLTextAreaElement
          ) {
            replaceSelectionInTextControl(el, text);
          } else {
            el.focus();
            document.execCommand("insertText", false, text);
          }
        } catch {
          useRepoStore.getState().pushToast("info", "请使用 Ctrl+V 粘贴");
        }
      },
    },
    { type: "divider", id: "edit-div" },
    {
      id: "edit-select-all",
      label: "全选",
      shortcut: "Ctrl+A",
      disabled: !hasContent,
      onSelect: () => {
        el.focus();
        if (
          el instanceof HTMLInputElement ||
          el instanceof HTMLTextAreaElement
        ) {
          el.select();
          return;
        }
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      },
    },
  ];
}

function buildFallbackContextItems(): ContextMenuItem[] {
  const state = useRepoStore.getState();
  const {
    activeRepoPath,
    snapshot,
    isDemoMode,
    activeTab,
    refreshRepo,
    fetchAllRemote,
    openCreateBranchModal,
    openCleanBranchesModal,
    setActiveTab,
    openBackupsModal,
    openInFileManagerAction,
    openInTerminalAction,
    openInEditorAction,
    pickAndOpenRepo,
    openHome,
  } = state;

  if (activeRepoPath && activeRepoPath !== "__overview__" && snapshot) {
    const hasRemote =
      (snapshot.remotes?.length ?? 0) > 0 || Boolean(snapshot.remoteUrl);
    const tabItems: Array<{
      tab: WorkspaceTab;
      label: string;
      icon: ReactNode;
    }> = [
      {
        tab: "tree",
        label: "树形列表",
        icon: <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />,
      },
      {
        tab: "canvas",
        label: "泳道画布",
        icon: <Layers className="w-3.5 h-3.5 text-sky-400" />,
      },
      {
        tab: "hotfix",
        label: "Hotfix 巡检",
        icon: <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />,
      },
      {
        tab: "customer",
        label: "客户矩阵",
        icon: <Users className="w-3.5 h-3.5 text-violet-400" />,
      },
    ];

    return [
      { type: "header", id: "repo-hdr", label: `${snapshot.repoName} · 快捷操作` },
      {
        id: "repo-refresh",
        label: "刷新仓库状态",
        icon: <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />,
        onSelect: () => refreshRepo(),
      },
      {
        id: "repo-fetch",
        label: "拉取远端引用 (Fetch)",
        icon: <CloudDownload className="w-3.5 h-3.5 text-sky-400" />,
        disabled: !hasRemote || isDemoMode,
        onSelect: () => fetchAllRemote(),
      },
      {
        id: "repo-new-branch",
        label: "新建分支...",
        icon: <GitBranchPlus className="w-3.5 h-3.5 text-emerald-400" />,
        onSelect: () => openCreateBranchModal(),
      },
      {
        id: "repo-clean-branches",
        label: "清理陈旧分支...",
        icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
        disabled: isDemoMode,
        onSelect: () => openCleanBranchesModal(),
      },
      { type: "divider", id: "repo-div-views" },
      ...tabItems.map((t) => ({
        id: `repo-tab-${t.tab}`,
        label: t.label,
        icon: t.icon,
        checked: activeTab === t.tab,
        onSelect: () => setActiveTab(t.tab),
      })),
      { type: "divider", id: "repo-div-tools" },
      {
        id: "repo-backups",
        label: "操作快照与回滚",
        icon: <History className="w-3.5 h-3.5 text-amber-400" />,
        onSelect: () => openBackupsModal(),
      },
      {
        id: "repo-open-folder",
        label: "在资源管理器中打开",
        icon: <FolderOpen className="w-3.5 h-3.5 text-amber-300" />,
        disabled: isDemoMode,
        onSelect: () => openInFileManagerAction(),
      },
      {
        id: "repo-open-terminal",
        label: "在此处打开系统终端",
        icon: <Terminal className="w-3.5 h-3.5 text-emerald-300" />,
        disabled: isDemoMode,
        onSelect: () => openInTerminalAction(),
      },
      {
        id: "repo-open-cursor",
        label: "用 Cursor 打开",
        icon: <Code2 className="w-3.5 h-3.5 text-sky-400" />,
        disabled: isDemoMode,
        onSelect: () => openInEditorAction("cursor"),
      },
      {
        id: "repo-open-vscode",
        label: "用 VS Code 打开",
        icon: <Code2 className="w-3.5 h-3.5 text-blue-400" />,
        disabled: isDemoMode,
        onSelect: () => openInEditorAction("code"),
      },
      {
        id: "repo-copy-path",
        label: "复制仓库路径",
        icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
        onSelect: () =>
          copyTextToClipboard(snapshot.repoPath, "已复制仓库路径"),
      },
    ];
  }

  if (activeRepoPath === "__overview__") {
    return [
      { type: "header", id: "ov-hdr", label: "多仓总览" },
      {
        id: "ov-open-repo",
        label: "打开本地 Git 仓库",
        icon: <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />,
        onSelect: () => pickAndOpenRepo(),
      },
      {
        id: "ov-home",
        label: "返回首页",
        icon: <Home className="w-3.5 h-3.5 text-slate-400" />,
        onSelect: () => openHome(),
      },
    ];
  }

  return [];
}

export function ContextMenuHost() {
  const open = useContextMenuStore((s) => s.open);
  const x = useContextMenuStore((s) => s.x);
  const y = useContextMenuStore((s) => s.y);
  const items = useContextMenuStore((s) => s.items);
  const closeMenu = useContextMenuStore((s) => s.closeMenu);
  const openMenu = useContextMenuStore((s) => s.openMenu);

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y, origin: "top left" });
  const [activeIndex, setActiveIndex] = useState(-1);

  const actionableIndices = useMemo(() => {
    const indices: number[] = [];
    items.forEach((item, idx) => {
      if (item.type !== "divider" && item.type !== "header" && !item.disabled) {
        indices.push(idx);
      }
    });
    return indices;
  }, [items]);

  // 全局拦截默认 WebView2 / 浏览器右键菜单
  useEffect(() => {
    const handleGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const isDev = Boolean(
        (import.meta as { env?: { DEV?: boolean } }).env?.DEV
      );
      if (isDev && e.shiftKey) return;

      e.preventDefault();

      const target = e.target;
      if (isTextEditableTarget(target)) {
        openMenu(e, buildEditableContextItems(target));
        return;
      }

      const selectedText = window.getSelection()?.toString() ?? "";
      if (selectedText.trim().length > 0) {
        openMenu(e, [
          {
            id: "sel-copy",
            label: "复制选中文本",
            icon: <Copy className="w-3.5 h-3.5 text-slate-400" />,
            shortcut: "Ctrl+C",
            onSelect: () => copyTextToClipboard(selectedText),
          },
        ]);
        return;
      }

      const fallbackItems = buildFallbackContextItems();
      if (fallbackItems.length > 0) {
        openMenu(e, fallbackItems);
      } else {
        closeMenu();
      }
    };

    window.addEventListener("contextmenu", handleGlobalContextMenu);
    return () => {
      window.removeEventListener("contextmenu", handleGlobalContextMenu);
    };
  }, [openMenu, closeMenu]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [open, items]);

  // 根据菜单实际宽高修正视口边缘溢出
  useLayoutEffect(() => {
    if (!open) return;
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;

    let left = x;
    let top = y;
    let originX: "left" | "right" = "left";
    let originY: "top" | "bottom" = "top";

    if (left + rect.width > window.innerWidth - margin) {
      left = Math.max(margin, x - rect.width);
      originX = "right";
    }
    if (left < margin) left = margin;

    if (top + rect.height > window.innerHeight - margin) {
      top = Math.max(margin, y - rect.height);
      originY = "bottom";
    }
    if (top < margin) top = margin;

    setPos({
      left,
      top,
      origin: `${originY} ${originX}`,
    });
  }, [open, x, y, items]);

  // 点击外部、滚动、窗口失焦或键盘导航关闭/触发菜单
  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (menuRef.current && target && menuRef.current.contains(target)) return;
      closeMenu();
    };

    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (menuRef.current && target && menuRef.current.contains(target)) return;
      closeMenu();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu();
        return;
      }
      if (actionableIndices.length === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        const curPos = actionableIndices.indexOf(activeIndex);
        const nextPos =
          curPos < 0 ? 0 : (curPos + 1) % actionableIndices.length;
        setActiveIndex(actionableIndices[nextPos]);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const curPos = actionableIndices.indexOf(activeIndex);
        const prevPos =
          curPos <= 0 ? actionableIndices.length - 1 : curPos - 1;
        setActiveIndex(actionableIndices[prevPos]);
      } else if (e.key === "Enter" && activeIndex >= 0) {
        const targetItem = items[activeIndex];
        if (
          targetItem &&
          targetItem.type !== "divider" &&
          targetItem.type !== "header" &&
          !targetItem.disabled
        ) {
          e.preventDefault();
          closeMenu();
          void (targetItem as ActionContextMenuItem).onSelect();
        }
      }
    };

    const handleDismiss = () => closeMenu();

    window.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleDismiss);
    window.addEventListener("blur", handleDismiss);
    return () => {
      window.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleDismiss);
      window.removeEventListener("blur", handleDismiss);
    };
  }, [open, closeMenu, activeIndex, actionableIndices, items]);

  if (!open || items.length === 0) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        transformOrigin: pos.origin,
      }}
      className="gbs-popover gbs-animate-popover fixed z-[99999] min-w-[210px] max-w-[280px] rounded-xl border border-[#263147] bg-[#111622] shadow-2xl p-1.5 text-xs select-none"
    >
      {items.map((item, idx) => {
        if (item.type === "divider") {
          return (
            <div
              key={item.id ?? `div-${idx}`}
              className="my-1 border-t border-[#1E2636]"
            />
          );
        }

        if (item.type === "header") {
          return (
            <div
              key={item.id ?? `hdr-${idx}`}
              title={item.label}
              className="px-2.5 py-1 text-[10px] font-semibold text-slate-400 truncate"
            >
              {item.label}
            </div>
          );
        }

        const isHighlighted = activeIndex === idx;
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onMouseEnter={() => {
              if (!item.disabled) setActiveIndex(idx);
            }}
            onClick={() => {
              if (item.disabled) return;
              closeMenu();
              void item.onSelect();
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-3 text-left transition-colors ${
              item.disabled
                ? "opacity-40 cursor-not-allowed text-slate-400"
                : item.danger
                ? `cursor-pointer text-rose-300 ${
                    isHighlighted ? "bg-rose-500/15" : "hover:bg-rose-500/15"
                  }`
                : `cursor-pointer text-slate-200 ${
                    isHighlighted ? "bg-[#1A2232]" : "hover:bg-[#1A2232]"
                  }`
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {item.icon && <span className="shrink-0">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </span>

            <span className="flex items-center gap-1.5 shrink-0">
              {item.checked && <Check className="w-3.5 h-3.5 text-cyan-400" />}
              {item.shortcut && (
                <span className="text-[10px] font-mono-code text-slate-500">
                  {item.shortcut}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>,
    document.body
  );
}
