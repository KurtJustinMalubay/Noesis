import type { ReactNode } from "react";

export type ProgressRingTone = "accent" | "success" | "streak";

export interface ProgressRingProps {
  value: number;
  max?: number;
  size?: number;
  strokeWidth?: number;
  tone?: ProgressRingTone;
  className?: string;
  ariaLabel?: string;
  children?: ReactNode;
}

const TONE_STROKE: Record<ProgressRingTone, string> = {
  accent: "var(--color-accent)",
  success: "var(--color-success)",
  streak: "var(--color-streak)",
};

export function ProgressRing({
  value,
  max = 100,
  size = 44,
  strokeWidth,
  tone = "accent",
  className = "",
  ariaLabel,
  children,
}: ProgressRingProps) {
  const safeSize = Number.isFinite(size) && size > 0 ? size : 44;
  const resolvedStrokeWidth =
    strokeWidth ??
    (safeSize <= 24 ? 2.5 : safeSize <= 32 ? 3 : safeSize <= 48 ? 3.5 : 4.5);
  const safeStroke = Number.isFinite(resolvedStrokeWidth)
    ? Math.min(Math.max(1, resolvedStrokeWidth), safeSize / 2 - 0.5)
    : 3.5;

  const safeMax = !Number.isFinite(max) || max <= 0 ? 0 : max;
  const safeValue = Number.isFinite(value) ? Math.max(0, value) : 0;
  const clampedValue = safeMax > 0 ? Math.min(safeValue, safeMax) : 0;
  const ratio =
    safeMax > 0 ? Math.min(1, Math.max(0, clampedValue / safeMax)) : 0;

  const center = safeSize / 2;
  const radius = Math.max(0.5, (safeSize - safeStroke) / 2);
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={clampedValue}
      style={{ width: safeSize, height: safeSize }}
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
    >
      <svg
        width={safeSize}
        height={safeSize}
        viewBox={`0 0 ${safeSize} ${safeSize}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="color-mix(in srgb, var(--ink-1) 12%, var(--surface-well))"
          strokeWidth={safeStroke}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={TONE_STROKE[tone]}
          strokeWidth={safeStroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeOpacity={ratio > 0 ? 1 : 0}
          className="transition-[stroke-dashoffset,stroke] duration-[var(--motion-duration-progress)] ease-[var(--ease-spring)] motion-reduce:transition-none"
        />
      </svg>
      {children ? (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {children}
        </span>
      ) : null}
    </div>
  );
}
