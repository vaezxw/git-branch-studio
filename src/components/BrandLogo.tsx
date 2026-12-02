import { useId } from "react";

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * 统一品牌徽标（与 Windows 任务栏/安装包 icon.ico 100% 同源设计）
 */
export function BrandLogo({ size = 24, className = "" }: BrandLogoProps) {
  const uid = useId().replace(/:/g, "");
  const ids = {
    base: `gbs-base-${uid}`,
    glowCyan: `gbs-gc-${uid}`,
    glowViolet: `gbs-gv-${uid}`,
    rim: `gbs-rim-${uid}`,
    sheen: `gbs-sh-${uid}`,
    trunk: `gbs-tr-${uid}`,
    branch: `gbs-br-${uid}`,
  };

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
        <linearGradient id={ids.base} x1="120" y1="80" x2="900" y2="940" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#172542" />
          <stop offset="48%" stopColor="#0E1729" />
          <stop offset="100%" stopColor="#070B14" />
        </linearGradient>

        <radialGradient
          id={ids.glowCyan}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(270 210) rotate(48) scale(640)"
        >
          <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.34" />
          <stop offset="55%" stopColor="#0EA5E9" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
        </radialGradient>

        <radialGradient
          id={ids.glowViolet}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(790 790) rotate(-135) scale(560)"
        >
          <stop offset="0%" stopColor="#6366F1" stopOpacity="0.28" />
          <stop offset="60%" stopColor="#10B981" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={ids.rim} x1="160" y1="64" x2="860" y2="960" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.46" />
          <stop offset="35%" stopColor="#67E8F9" stopOpacity="0.26" />
          <stop offset="70%" stopColor="#38BDF8" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.22" />
        </linearGradient>

        <linearGradient id={ids.sheen} x1="120" y1="60" x2="620" y2="620" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.2" />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={ids.trunk} x1="360" y1="760" x2="360" y2="250" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="55%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#6EE7B7" />
        </linearGradient>

        <linearGradient id={ids.branch} x1="360" y1="670" x2="684" y2="330" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="50%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#A78BFA" />
        </linearGradient>
      </defs>

      <rect x="56" y="56" width="912" height="912" rx="224" fill={`url(#${ids.base})`} />
      <rect x="56" y="56" width="912" height="912" rx="224" fill={`url(#${ids.glowCyan})`} />
      <rect x="56" y="56" width="912" height="912" rx="224" fill={`url(#${ids.glowViolet})`} />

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
        strokeWidth="12"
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

      <circle cx="352" cy="726" r="78" fill="#0B1322" stroke="#22D3EE" strokeWidth="34" />
      <circle cx="352" cy="726" r="24" fill="#F0FDFA" />

      <circle cx="352" cy="288" r="78" fill="#0B1322" stroke="#34D399" strokeWidth="34" />
      <circle cx="352" cy="288" r="24" fill="#ECFDF5" />

      <circle cx="672" cy="348" r="78" fill="#0B1322" stroke="#818CF8" strokeWidth="34" />
      <circle cx="672" cy="348" r="24" fill="#EEF2FF" />
    </svg>
  );
}
