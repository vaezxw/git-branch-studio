import { useId } from "react";
import { useThemeStore } from "../stores/useThemeStore";

interface BrandLogoProps {
  size?: number;
  className?: string;
}

function parseHex(hex: string): [number, number, number] {
  const cleaned = hex.replace("#", "").trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((c) => c + c)
          .join("")
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return [6, 182, 212];
  }
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  const r = Math.round(a[0] * (1 - ratioB) + b[0] * ratioB);
  const g = Math.round(a[1] * (1 - ratioB) + b[1] * ratioB);
  const bl = Math.round(a[2] * (1 - ratioB) + b[2] * ratioB);
  return `#${r.toString(16).padStart(2, "0")}${g
    .toString(16)
    .padStart(2, "0")}${bl.toString(16).padStart(2, "0")}`;
}

/**
 * 统一品牌徽标：主干与底座光泽自动随当前界面主题（浅色/深色/液态玻璃）及自定义主题色实时联动
 */
export function BrandLogo({ size = 24, className = "" }: BrandLogoProps) {
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme);
  const accentHex = useThemeStore((s) => s.accentHex);

  const uid = useId().replace(/:/g, "");
  const ids = {
    base: `gbs-base-${uid}`,
    glowAccent: `gbs-ga-${uid}`,
    glowSecondary: `gbs-gs-${uid}`,
    rim: `gbs-rim-${uid}`,
    sheen: `gbs-sh-${uid}`,
    trunk: `gbs-tr-${uid}`,
    branch: `gbs-br-${uid}`,
  };

  const accentBright = mixHex(accentHex, "#FFFFFF", 0.32);
  const accentDeep = mixHex(accentHex, "#0F172A", 0.28);
  const accentCompanion = mixHex(accentHex, "#10B981", 0.38);
  const accentPrism = mixHex(accentHex, "#6366F1", 0.42);

  const isLight = resolvedTheme === "light";
  const isGlass = resolvedTheme === "liquid-glass";
  const isBrightBase = isLight || isGlass;

  // 底座三态材质配色
  const baseStops = isGlass
    ? [
        mixHex("#FFFFFF", accentHex, 0.08),
        mixHex("#F1F7FF", accentHex, 0.14),
        mixHex("#DCE9F8", accentHex, 0.2),
      ]
    : isLight
    ? [
        "#FFFFFF",
        mixHex("#F6F9FE", accentHex, 0.06),
        mixHex("#E9F0FA", accentHex, 0.12),
      ]
    : [
        mixHex("#172542", accentHex, 0.14),
        mixHex("#0E1729", accentHex, 0.08),
        "#070B14",
      ];

  const nodeFill = isBrightBase ? "#FFFFFF" : "#0B1322";
  const dotFill = isBrightBase ? accentDeep : "#F0FDFA";
  const trunkStart = isBrightBase ? accentDeep : accentHex;
  const trunkEnd = isBrightBase ? accentCompanion : mixHex(accentCompanion, "#FFFFFF", 0.28);
  const branchStart = isBrightBase ? accentDeep : accentHex;
  const branchMid = isBrightBase ? accentHex : accentBright;
  const branchEnd = isBrightBase ? accentPrism : mixHex(accentPrism, "#FFFFFF", 0.25);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      fill="none"
      className={`shrink-0 select-none ${className}`}
      aria-label="Git Branch Studio Logo"
    >
      <defs>
        <linearGradient
          id={ids.base}
          x1="120"
          y1="80"
          x2="900"
          y2="940"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={baseStops[0]} />
          <stop offset="50%" stopColor={baseStops[1]} />
          <stop offset="100%" stopColor={baseStops[2]} />
        </linearGradient>

        <radialGradient
          id={ids.glowAccent}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(260 210) rotate(48) scale(650)"
        >
          <stop
            offset="0%"
            stopColor={accentHex}
            stopOpacity={isGlass ? "0.28" : isLight ? "0.18" : "0.38"}
          />
          <stop offset="58%" stopColor={accentBright} stopOpacity="0.06" />
          <stop offset="100%" stopColor={accentHex} stopOpacity="0" />
        </radialGradient>

        <radialGradient
          id={ids.glowSecondary}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(790 790) rotate(-135) scale(560)"
        >
          <stop
            offset="0%"
            stopColor={accentPrism}
            stopOpacity={isGlass ? "0.22" : isLight ? "0.14" : "0.28"}
          />
          <stop offset="65%" stopColor={accentCompanion} stopOpacity="0.06" />
          <stop offset="100%" stopColor={accentCompanion} stopOpacity="0" />
        </radialGradient>

        <linearGradient
          id={ids.rim}
          x1="140"
          y1="64"
          x2="860"
          y2="960"
          gradientUnits="userSpaceOnUse"
        >
          <stop
            offset="0%"
            stopColor="#FFFFFF"
            stopOpacity={isGlass ? "0.95" : isLight ? "0.85" : "0.48"}
          />
          <stop
            offset="42%"
            stopColor={accentHex}
            stopOpacity={isBrightBase ? "0.45" : "0.3"}
          />
          <stop
            offset="100%"
            stopColor={isBrightBase ? accentDeep : "#FFFFFF"}
            stopOpacity={isBrightBase ? "0.22" : "0.24"}
          />
        </linearGradient>

        <linearGradient
          id={ids.sheen}
          x1="120"
          y1="60"
          x2="620"
          y2="620"
          gradientUnits="userSpaceOnUse"
        >
          <stop
            offset="0%"
            stopColor="#FFFFFF"
            stopOpacity={isGlass ? "0.65" : isLight ? "0.45" : "0.2"}
          />
          <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0.05" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        <linearGradient
          id={ids.trunk}
          x1="360"
          y1="760"
          x2="360"
          y2="250"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={trunkStart} />
          <stop offset="55%" stopColor={accentHex} />
          <stop offset="100%" stopColor={trunkEnd} />
        </linearGradient>

        <linearGradient
          id={ids.branch}
          x1="360"
          y1="670"
          x2="684"
          y2="330"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={branchStart} />
          <stop offset="50%" stopColor={branchMid} />
          <stop offset="100%" stopColor={branchEnd} />
        </linearGradient>
      </defs>

      <rect
        x="56"
        y="56"
        width="912"
        height="912"
        rx="224"
        fill={`url(#${ids.base})`}
      />
      <rect
        x="56"
        y="56"
        width="912"
        height="912"
        rx="224"
        fill={`url(#${ids.glowAccent})`}
      />
      <rect
        x="56"
        y="56"
        width="912"
        height="912"
        rx="224"
        fill={`url(#${ids.glowSecondary})`}
      />

      <path
        d="M280 56 H744 C867.7 56 968 156.3 968 280 V380 C740 480 420 500 56 360 V280 C56 156.3 156.3 56 280 56 Z"
        fill={`url(#${ids.sheen})`}
      />

      <rect
        x="61"
        y="61"
        width="902"
        height="902"
        rx="219"
        stroke={`url(#${ids.rim})`}
        strokeWidth="16"
      />

      <path
        d="M352 720 V304"
        stroke={`url(#${ids.trunk})`}
        strokeWidth="66"
        strokeLinecap="round"
      />
      <path
        d="M352 676 C352 544, 672 560, 672 414 V358"
        stroke={`url(#${ids.branch})`}
        strokeWidth="66"
        strokeLinecap="round"
      />

      <circle
        cx="352"
        cy="726"
        r="78"
        fill={nodeFill}
        stroke={trunkStart}
        strokeWidth="34"
      />
      <circle cx="352" cy="726" r="24" fill={dotFill} />

      <circle
        cx="352"
        cy="288"
        r="78"
        fill={nodeFill}
        stroke={trunkEnd}
        strokeWidth="34"
      />
      <circle cx="352" cy="288" r="24" fill={dotFill} />

      <circle
        cx="672"
        cy="348"
        r="78"
        fill={nodeFill}
        stroke={branchEnd}
        strokeWidth="34"
      />
      <circle cx="672" cy="348" r="24" fill={dotFill} />
    </svg>
  );
}
