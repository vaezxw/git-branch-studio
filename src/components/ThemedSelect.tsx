import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface ThemedSelectOption {
  value: string;
  label: string;
  badge?: string;
  disabled?: boolean;
}

interface ThemedSelectProps {
  value: string;
  options: ThemedSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: "xs" | "sm" | "md";
  mono?: boolean;
  className?: string;
  menuMinWidth?: number;
}

export function ThemedSelect({
  value,
  options,
  onChange,
  placeholder = "请选择...",
  disabled = false,
  size = "sm",
  mono = false,
  className = "",
  menuMinWidth = 0,
}: ThemedSelectProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    openUpward: boolean;
  }>({
    top: 0,
    left: 0,
    width: 180,
    openUpward: false,
  });

  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((opt) => opt.value === value);

  const updatePos = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 210 && rect.top > spaceBelow;
    const width = Math.max(rect.width, menuMinWidth);
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - width - 8)
    );

    if (openUpward) {
      setMenuPos({
        bottom: window.innerHeight - rect.top + 6,
        left,
        width,
        openUpward: true,
      });
    } else {
      setMenuPos({
        top: rect.bottom + 6,
        left,
        width,
        openUpward: false,
      });
    }
  }, [menuMinWidth]);

  useEffect(() => {
    if (!open) return;
    updatePos();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open, updatePos]);

  const sizeClass =
    size === "xs"
      ? "px-2 py-0.5 text-[11px] rounded-md"
      : size === "md"
      ? "px-3 py-2 text-xs rounded-lg"
      : "px-2.5 py-1 text-xs rounded-md";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={`gbs-glass-inset inline-flex items-center justify-between gap-2 bg-[#161D2B] hover:bg-[#1E2738] border text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${sizeClass} ${
          mono ? "font-mono-code" : ""
        } ${
          open
            ? "border-cyan-500/60 text-slate-100 shadow-sm"
            : "border-[#263147] text-slate-200"
        } ${className}`}
      >
        <span className="truncate flex-1 min-w-0">
          {selected ? (
            selected.label
          ) : (
            <span className="text-slate-500">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          data-open={open ? "true" : "false"}
          className="gbs-chevron w-3.5 h-3.5 text-slate-400 shrink-0"
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="gbs-popover gbs-animate-popover fixed z-[10000] rounded-xl border border-[#2A364F] bg-[#111622] shadow-2xl p-1 max-h-60 overflow-y-auto text-xs"
            style={{
              top: menuPos.openUpward ? undefined : `${menuPos.top}px`,
              bottom: menuPos.openUpward ? `${menuPos.bottom}px` : undefined,
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.width}px`,
              maxWidth: "min(360px, calc(100vw - 16px))",
              transformOrigin: menuPos.openUpward
                ? "bottom center"
                : "top center",
            }}
          >
            {options.length === 0 ? (
              <div className="px-3 py-2 text-slate-500 text-[11px] text-center">
                暂无可选项
              </div>
            ) : (
              options.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => {
                      if (opt.disabled) return;
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      mono ? "font-mono-code" : ""
                    } ${
                      isSelected
                        ? "bg-cyan-500/15 text-cyan-200 font-medium"
                        : "text-slate-200 hover:bg-[#1A2232]"
                    }`}
                  >
                    <span className="truncate flex-1 min-w-0">{opt.label}</span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {opt.badge && (
                        <span className="px-1.5 py-0.2 rounded bg-[#0B0E14] border border-[#232D42] text-[10px] text-slate-400">
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </>
  );
}
