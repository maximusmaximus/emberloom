import type { CSSProperties } from "react";
import { MODULE_ACCENTS } from "../generated/tokens";
import type { QualityTier } from "../lib/cookies";

export type LoaderModule = keyof typeof MODULE_ACCENTS | "app";
export type LoaderVariant = "launch" | "module" | "skyline" | "mini";

interface LoaderProps {
  module?: LoaderModule;
  variant?: LoaderVariant;
  progress?: number;
  ready?: boolean;
  reducedMotion?: boolean;
  qualityTier?: QualityTier;
  label?: string;
}

const MODULE_BADGE_PATH: Record<LoaderModule, string> = {
  app: "M156 124 L160 116 L164 124 Z",
  atelier: "M154 126 L160 114 L166 126 Z",
  puppet: "M154 120 A6 6 0 1 0 166 120 A6 6 0 1 0 154 120",
  score: "M148 122 Q154 114 160 122 T172 122",
  skyline: "M155 126 V114 H165 V126 Z",
  postcard: "M152 115 H168 V126 H152 Z",
  vault: "M153 116 H167 V126 H153 Z M153 119 H167"
};

export function Loader({
  module = "app",
  variant = "module",
  progress = 0.65,
  ready = false,
  reducedMotion = false,
  qualityTier = "balanced",
  label
}: LoaderProps) {
  const accent = module === "app" ? "#f6c453" : MODULE_ACCENTS[module];
  const clamped = Math.max(0.05, Math.min(1, progress));
  const statusText = ready
    ? "Ready"
    : (label ?? `Loading ${module === "app" ? "Emberloom" : module}`);

  if (variant === "mini") {
    return (
      <span className="inline-flex items-center gap-2" role="status" aria-label={statusText}>
        <svg viewBox="0 0 64 64" width="24" height="24" aria-hidden="true">
          <circle cx="32" cy="36" r="14" fill={accent} />
          <path
            d="M8 14 C 18 42, 30 46, 32 38 C 34 30, 46 44, 56 44"
            fill="none"
            stroke="#d95b7a"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  return (
    <div
      className={`loader-card${reducedMotion ? " loader-reduced" : ""}`}
      data-quality={reducedMotion ? "saver" : qualityTier}
      data-variant={variant}
      data-reduced-motion={reducedMotion ? "true" : "false"}
      role="status"
      aria-live="polite"
      aria-label={statusText}
      style={{ "--loader-progress": String(clamped) } as CSSProperties}
    >
      <div className="el-lg">
        <svg viewBox="0 0 320 140" aria-hidden="true">
          <defs>
            <radialGradient id={`lg-glow-${module}`} cx="50%" cy="62%" r="48%">
              <stop offset="0%" stopColor={accent} />
              <stop offset="55%" stopColor="#f07b42" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#120d1d" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`lg-thr-${module}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#d95b7a" />
              <stop offset="100%" stopColor={accent} />
            </linearGradient>
          </defs>
          <g className="logo-sun">
            <circle className="el-glw" cx="160" cy="92" r="68" fill={`url(#lg-glow-${module})`} />
            <circle className="el-sun" cx="160" cy="92" r="30" fill={accent} />
          </g>
          <g className="logo-thread">
            <path
              className="el-thr"
              d="M36 22 C 74 102, 128 118, 160 98 C 192 78, 236 116, 284 116"
              fill="none"
              stroke={`url(#lg-thr-${module})`}
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          </g>
          <g className="logo-skyline" fill="#271d3d" stroke={accent} strokeOpacity="0.55">
            <rect className="el-tw" x="104" y="100" width="14" height="22" rx="1" />
            <rect className="el-tw" x="124" y="90" width="16" height="32" rx="1" />
            <rect className="el-tw" x="146" y="96" width="15" height="26" rx="1" />
            <rect className="el-tw" x="168" y="86" width="18" height="36" rx="1" />
            <rect className="el-tw" x="192" y="98" width="15" height="24" rx="1" />
            <path d={MODULE_BADGE_PATH[module]} fill="none" stroke={accent} strokeWidth="2" />
          </g>
        </svg>
        <p className="el-wm logo-wordmark">Emberloom</p>
        <p style={{ margin: "4px 0 0", fontSize: "0.85rem", color: "#cbbde3" }}>{statusText}</p>
        <div className="el-bar" aria-hidden="true">
          <i />
        </div>
      </div>
    </div>
  );
}
