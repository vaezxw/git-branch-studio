import { create } from "zustand";
import { safeStorage } from "../api/storage";

export type ThemeMode = "light" | "dark" | "system" | "liquid-glass";
export type ResolvedTheme = "light" | "dark" | "liquid-glass";

export interface AccentPreset {
  id: string;
  name: string;
  hex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "cyan", name: "极光青", hex: "#06B6D4" },
  { id: "apple-blue", name: "Apple 蓝", hex: "#0A84FF" },
  { id: "violet", name: "星云紫", hex: "#8B5CF6" },
  { id: "emerald", name: "翡翠绿", hex: "#10B981" },
  { id: "amber", name: "琥珀橙", hex: "#F59E0B" },
  { id: "rose", name: "珊瑚红", hex: "#EC4899" },
];

const THEME_STORAGE_KEY = "git-branch-studio:theme-prefs";

interface StoredThemePrefs {
  mode: ThemeMode;
  accentHex: string;
}

function normalizeHex(input: string): string {
  const cleaned = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[1];
    const g = cleaned[2];
    const b = cleaned[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return "#06B6D4";
}

function hexToRgb(hex: string): [number, number, number] {
  const n = normalizeHex(hex).slice(1);
  return [
    parseInt(n.slice(0, 2), 16),
    parseInt(n.slice(2, 4), 16),
    parseInt(n.slice(4, 6), 16),
  ];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): string {
  const r = Math.round(a[0] * (1 - t) + b[0] * t);
  const g = Math.round(a[1] * (1 - t) + b[1] * t);
  const bl = Math.round(a[2] * (1 - t) + b[2] * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

/** 计算相对亮度以决定按钮文字选用深色还是纯白 */
function getRelativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function resolveThemeMode(mode: ThemeMode): ResolvedTheme {
  if (mode !== "system") return mode;
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

function loadPrefs(): StoredThemePrefs {
  try {
    const raw = safeStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return { mode: "dark", accentHex: "#06B6D4" };
    const parsed = JSON.parse(raw) as Partial<StoredThemePrefs>;
    const validModes: ThemeMode[] = ["light", "dark", "system", "liquid-glass"];
    const mode = validModes.includes(parsed.mode as ThemeMode)
      ? (parsed.mode as ThemeMode)
      : "dark";
    const accentHex = normalizeHex(parsed.accentHex ?? "#06B6D4");
    return { mode, accentHex };
  } catch {
    return { mode: "dark", accentHex: "#06B6D4" };
  }
}

function savePrefs(prefs: StoredThemePrefs) {
  try {
    safeStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // 忽略持久化受限场景
  }
}

export function applyThemeToDocument(mode: ThemeMode, rawAccent: string): ResolvedTheme {
  const resolved = resolveThemeMode(mode);
  const accentHex = normalizeHex(rawAccent);
  const rgb = hexToRgb(accentHex);
  const lum = getRelativeLuminance(rgb);

  const root = document.documentElement;
  root.setAttribute("data-theme-mode", mode);
  root.setAttribute("data-theme", resolved);

  if (resolved === "dark") {
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.style.colorScheme = "light";
  }

  const white: [number, number, number] = [255, 255, 255];
  const ink: [number, number, number] = [10, 15, 26];

  root.style.setProperty("--accent-hex", accentHex);
  root.style.setProperty("--accent-rgb", `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`);
  root.style.setProperty("--accent-contrast", lum > 0.42 ? "#090D16" : "#FFFFFF");

  // 根据深色 / 浅色底分别校准 Tailwind v4 的 cyan 色阶，确保全站主题色与文字对比度清晰锐利
  if (resolved === "dark") {
    root.style.setProperty("--color-cyan-50", mixRgb(rgb, white, 0.92));
    root.style.setProperty("--color-cyan-100", mixRgb(rgb, white, 0.82));
    root.style.setProperty("--color-cyan-200", mixRgb(rgb, white, 0.65));
    root.style.setProperty("--color-cyan-300", mixRgb(rgb, white, 0.42));
    root.style.setProperty("--color-cyan-400", mixRgb(rgb, white, 0.22));
    root.style.setProperty("--color-cyan-500", accentHex);
    root.style.setProperty("--color-cyan-600", mixRgb(rgb, ink, 0.2));
    root.style.setProperty("--color-cyan-700", mixRgb(rgb, ink, 0.36));
    root.style.setProperty("--color-cyan-800", mixRgb(rgb, ink, 0.55));
    root.style.setProperty("--color-cyan-900", mixRgb(rgb, ink, 0.72));
    root.style.setProperty("--color-cyan-950", mixRgb(rgb, ink, 0.86));
    root.style.setProperty("--bg-canvas", "#0B0E14");
  } else {
    // 浅色与液态玻璃底下：将文本常用色阶 100/200/300/400 自动调深，避免高亮度颜色在亮底发虚看不清
    root.style.setProperty("--color-cyan-50", mixRgb(rgb, white, 0.94));
    root.style.setProperty(
      "--color-cyan-100",
      lum > 0.35 ? mixRgb(rgb, ink, 0.42) : mixRgb(rgb, ink, 0.24)
    );
    root.style.setProperty(
      "--color-cyan-200",
      lum > 0.35 ? mixRgb(rgb, ink, 0.38) : mixRgb(rgb, ink, 0.18)
    );
    root.style.setProperty(
      "--color-cyan-300",
      lum > 0.35 ? mixRgb(rgb, ink, 0.3) : mixRgb(rgb, ink, 0.12)
    );
    root.style.setProperty(
      "--color-cyan-400",
      lum > 0.45 ? mixRgb(rgb, ink, 0.22) : accentHex
    );
    root.style.setProperty(
      "--color-cyan-500",
      lum > 0.55 ? mixRgb(rgb, ink, 0.15) : accentHex
    );
    root.style.setProperty("--color-cyan-600", mixRgb(rgb, ink, 0.22));
    root.style.setProperty("--color-cyan-700", mixRgb(rgb, ink, 0.38));
    root.style.setProperty("--color-cyan-800", mixRgb(rgb, ink, 0.55));
    root.style.setProperty("--color-cyan-900", mixRgb(rgb, ink, 0.72));
    root.style.setProperty("--color-cyan-950", mixRgb(rgb, ink, 0.85));
    root.style.setProperty(
      "--bg-canvas",
      resolved === "liquid-glass" ? "#C9DAEE" : "#F3F6FB"
    );
  }

  // 同步通知 Tauri 原生窗口深浅风格（保证窗口边框阴影与系统弹窗谐调）
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) =>
        getCurrentWindow().setTheme(resolved === "dark" ? "dark" : "light")
      )
      .catch(() => {});
  }

  return resolved;
}

interface ThemeState {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  accentHex: string;
  setMode: (mode: ThemeMode) => void;
  setAccentHex: (hex: string) => void;
  resetTheme: () => void;
  syncWithSystem: () => void;
  reloadFromStorage: () => void;
}

const initialPrefs = loadPrefs();
const initialResolved =
  typeof document !== "undefined"
    ? applyThemeToDocument(initialPrefs.mode, initialPrefs.accentHex)
    : "dark";

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: initialPrefs.mode,
  resolvedTheme: initialResolved,
  accentHex: initialPrefs.accentHex,

  setMode: (mode) => {
    const accentHex = get().accentHex;
    savePrefs({ mode, accentHex });
    const resolvedTheme = applyThemeToDocument(mode, accentHex);
    set({ mode, resolvedTheme });
  },

  setAccentHex: (hex) => {
    const normalized = normalizeHex(hex);
    const mode = get().mode;
    savePrefs({ mode, accentHex: normalized });
    const resolvedTheme = applyThemeToDocument(mode, normalized);
    set({ accentHex: normalized, resolvedTheme });
  },

  resetTheme: () => {
    const defaults: StoredThemePrefs = { mode: "dark", accentHex: "#06B6D4" };
    savePrefs(defaults);
    const resolvedTheme = applyThemeToDocument(defaults.mode, defaults.accentHex);
    set({ ...defaults, resolvedTheme });
  },

  syncWithSystem: () => {
    const { mode, accentHex } = get();
    if (mode !== "system") return;
    const resolvedTheme = applyThemeToDocument(mode, accentHex);
    set({ resolvedTheme });
  },

  reloadFromStorage: () => {
    const prefs = loadPrefs();
    const resolvedTheme =
      typeof document !== "undefined"
        ? applyThemeToDocument(prefs.mode, prefs.accentHex)
        : "dark";
    set({ ...prefs, resolvedTheme });
  },
}));

// 监听操作系统深浅外观切换（跟随系统模式实时联动）
if (typeof window !== "undefined" && window.matchMedia) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", () => {
    useThemeStore.getState().syncWithSystem();
  });
}
