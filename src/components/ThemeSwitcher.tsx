import { Check, Palette, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ACCENT_PRESETS,
  type ThemeMode,
  useThemeStore,
} from "../stores/useThemeStore";

/* ================= 专属定制主题切换矢量图标 ================= */

function SunThemeIcon({ active }: { active: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <circle
        cx="12"
        cy="12"
        r="4.2"
        fill={active ? "#F59E0B" : "currentColor"}
        fillOpacity={active ? 0.25 : 0.12}
        stroke={active ? "#F59E0B" : "currentColor"}
        strokeWidth="2"
      />
      <path
        d="M12 2.5v2.2M12 19.3v2.2M4.93 4.93l1.56 1.56M17.51 17.51l1.56 1.56M2.5 12h2.2M19.3 12h2.2M4.93 19.07l1.56-1.56M17.51 6.49l1.56-1.56"
        stroke={active ? "#F59E0B" : "currentColor"}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonThemeIcon({ active }: { active: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path
        d="M20.2 14.3A8.3 8.3 0 0 1 9.7 3.8a8.5 8.5 0 1 0 10.5 10.5Z"
        fill={active ? "#818CF8" : "currentColor"}
        fillOpacity={active ? 0.28 : 0.12}
        stroke={active ? "#818CF8" : "currentColor"}
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M17.5 4.2v2.4M16.3 5.4h2.4M20.2 8.4v1.6M19.4 9.2H21"
        stroke={active ? "#A5B4FC" : "currentColor"}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SystemThemeIcon({ active }: { active: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <circle
        cx="12"
        cy="12"
        r="8.5"
        stroke={active ? "var(--accent-hex)" : "currentColor"}
        strokeWidth="1.9"
      />
      <path
        d="M12 3.5a8.5 8.5 0 0 0 0 17V3.5Z"
        fill={active ? "var(--accent-hex)" : "currentColor"}
        fillOpacity={active ? 0.85 : 0.6}
      />
    </svg>
  );
}

function LiquidGlassThemeIcon({ active }: { active: boolean }) {
  const uid = useId().replace(/:/g, "");
  const gradId = `lg-drop-${uid}`;
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <defs>
        <linearGradient id={gradId} x1="5" y1="3" x2="19" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="52%" stopColor="#818CF8" />
          <stop offset="100%" stopColor="#2DD4BF" />
        </linearGradient>
      </defs>
      {/* 苹果 Liquid Glass 水滴晶体轮廓 */}
      <path
        d="M12 2.8C12 2.8 5.2 10.1 5.2 14.8a6.8 6.8 0 0 0 13.6 0C18.8 10.1 12 2.8 12 2.8Z"
        fill={`url(#${gradId})`}
        fillOpacity={active ? 0.42 : 0.22}
        stroke={active ? `url(#${gradId})` : "currentColor"}
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      {/* 晶体斜向高光折射面 */}
      <path
        d="M8.8 14.6a3.4 3.4 0 0 0 3.2 3.3"
        stroke="#FFFFFF"
        strokeOpacity={active ? 0.92 : 0.55}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle
        cx="14.8"
        cy="11.5"
        r="1.15"
        fill="#FFFFFF"
        fillOpacity={active ? 0.9 : 0.55}
      />
    </svg>
  );
}

const MODE_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  desc: string;
  renderIcon: (active: boolean) => React.ReactNode;
}> = [
  {
    id: "light",
    label: "浅色",
    desc: "明亮高对比冷白工程桌面",
    renderIcon: (active) => <SunThemeIcon active={active} />,
  },
  {
    id: "dark",
    label: "深色",
    desc: "低眩光深空极夜工作台",
    renderIcon: (active) => <MoonThemeIcon active={active} />,
  },
  {
    id: "system",
    label: "跟随系统",
    desc: "自动同步 Windows 明暗模式",
    renderIcon: (active) => <SystemThemeIcon active={active} />,
  },
  {
    id: "liquid-glass",
    label: "iOS 27 液态玻璃",
    desc: "通透光影折射 · 镜面磨砂悬浮质感",
    renderIcon: (active) => <LiquidGlassThemeIcon active={active} />,
  },
];

export function ThemeSwitcher() {
  const { mode, accentHex, setMode, setAccentHex, resetTheme } = useThemeStore();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState(accentHex);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number }>({
    top: 44,
    right: 12,
  });
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerBtnRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHexDraft(accentHex);
  }, [accentHex]);

  const updatePopoverPosition = useCallback(() => {
    const anchor = triggerBtnRef.current ?? wrapRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    setPopoverPos({
      top: Math.min(window.innerHeight - 280, rect.bottom + 8),
      right: Math.max(8, window.innerWidth - rect.right),
    });
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    updatePopoverPosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setPopoverOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPopoverOpen(false);
    };
    const handleReposition = () => updatePopoverPosition();

    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [popoverOpen, updatePopoverPosition]);

  const applyHexDraft = (raw: string) => {
    setHexDraft(raw);
    if (/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
      setAccentHex(raw.trim());
    }
  };

  return (
    <div ref={wrapRef} className="relative flex items-center gap-1.5 shrink-0">
      {/* 四模紧凑直观切换胶囊 */}
      <div
        className="h-7 p-0.5 rounded-lg bg-[#121721] border border-[#222C40] flex items-center gap-0.5"
        role="group"
        aria-label="外观模式切换"
      >
        {MODE_OPTIONS.map((item) => {
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              title={`${item.label} · ${item.desc}`}
              className={`h-6 px-1.5 rounded-md flex items-center gap-1 text-[11px] transition-all cursor-pointer ${
                active
                  ? "bg-[#1D283B] text-cyan-300 border border-cyan-500/40 shadow-sm"
                  : "text-slate-400 hover:text-slate-200 hover:bg-[#182030] border border-transparent"
              }`}
            >
              {item.renderIcon(active)}
              {item.id === "liquid-glass" && (
                <span className="hidden xl:inline text-[10px] font-medium whitespace-nowrap">
                  玻璃态
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 自定义主题色按钮 */}
      <button
        ref={triggerBtnRef}
        type="button"
        onClick={() => setPopoverOpen((v) => !v)}
        className={`h-7 px-2 rounded-lg border flex items-center gap-1.5 text-[11px] transition-colors cursor-pointer ${
          popoverOpen
            ? "bg-[#192438] border-cyan-500/50 text-cyan-300"
            : "bg-[#121721] hover:bg-[#1A2232] border-[#222C40] text-slate-300"
        }`}
        title="自定义主题色与外观细节"
      >
        <span
          className="w-2.5 h-2.5 rounded-full ring-1 ring-white/40 shadow-sm"
          style={{ backgroundColor: accentHex }}
        />
        <Palette className="w-3.5 h-3.5 text-slate-400" />
      </button>

      {/* 通过 Portal 渲染到 body 最顶层，彻底免疫父级 backdrop-filter 遮挡 */}
      {popoverOpen &&
        createPortal(
          <div
            ref={popoverRef}
            className="gbs-popover fixed z-[9999] w-72 rounded-2xl bg-[#111622] border border-[#263147] shadow-2xl p-3.5 space-y-3.5 text-xs"
            style={{
              top: `${popoverPos.top}px`,
              right: `${popoverPos.right}px`,
              transformOrigin: "top right",
            }}
          >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-100">外观与主题色</span>
            <button
              type="button"
              onClick={resetTheme}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[10px] text-slate-400 hover:text-slate-200 cursor-pointer"
              title="恢复默认深色与极光青主题"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>重置默认</span>
            </button>
          </div>

          {/* 外观模式网格 */}
          <div className="space-y-1.5">
            <div className="text-[11px] text-slate-400 font-medium">
              界面风格
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {MODE_OPTIONS.map((item) => {
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className={`px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
                      active
                        ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-200"
                        : "bg-[#0B0E14] hover:bg-[#161D2B] border-[#1E2636] text-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 font-medium">
                        {item.renderIcon(active)}
                        <span className="truncate">{item.label}</span>
                      </span>
                      {active && <Check className="w-3 h-3 text-cyan-400 shrink-0" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 主题强调色选择器 */}
          <div className="space-y-2 pt-2 border-t border-[#1E2636]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-medium">
                主题强调色
              </span>
              <span className="font-mono-code text-[10px] text-slate-400">
                {accentHex}
              </span>
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {ACCENT_PRESETS.map((preset) => {
                const active = accentHex === preset.hex;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setAccentHex(preset.hex)}
                    title={preset.name}
                    className={`h-7 rounded-lg flex items-center justify-center transition-transform cursor-pointer ${
                      active
                        ? "scale-105 ring-2 ring-cyan-400 ring-offset-1 ring-offset-transparent"
                        : "hover:scale-105 opacity-85 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  >
                    {active && <Check className="w-3.5 h-3.5 text-white drop-shadow" />}
                  </button>
                );
              })}
            </div>

            {/* 自定义调色板取色与 HEX 输入 */}
            <div className="flex items-center gap-2 pt-1">
              <label
                className="relative w-8 h-7 rounded-lg overflow-hidden border border-[#263147] cursor-pointer shrink-0"
                title="打开系统调色盘拾取任意颜色"
              >
                <input
                  type="color"
                  value={accentHex}
                  onChange={(e) => setAccentHex(e.target.value)}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <span
                  className="block w-full h-full"
                  style={{ backgroundColor: accentHex }}
                />
              </label>

              <input
                type="text"
                value={hexDraft}
                onChange={(e) => applyHexDraft(e.target.value)}
                maxLength={7}
                placeholder="#06B6D4"
                className="flex-1 h-7 px-2.5 rounded-lg bg-[#0B0E14] border border-[#263147] font-mono-code text-[11px] text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
}
