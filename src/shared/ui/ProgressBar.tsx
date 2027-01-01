export type ProgressBarSize = "sm" | "md" | "lg";
export type ProgressBarTone = "accent" | "success" | "streak" | "warning";

export interface ProgressBarProps {
  value: number;
  max?: number;
  size?: ProgressBarSize;
  tone?: ProgressBarTone;
  completeOnFull?: boolean;
  ariaLabel?: string;
  className?: string;
}

const SIZE_CLASSES: Record<ProgressBarSize, string> = {
  sm: "h-1",
  md: "h-1.5",
  lg: "h-2",
};

const TONE_CLASSES: Record<ProgressBarTone, string> = {
  accent: "bg-accent",
  success: "bg-success",
  streak: "bg-streak",
  warning: "bg-warning",
};

export function ProgressBar({
  value,
  max = 100,
  size = "md",
  tone = "accent",
  completeOnFull = false,
  ariaLabel,
  className = "",
}: ProgressBarProps) {
  const safeMax = !Number.isFinite(max) || max <= 0 ? 0 : max;
  const safeValue = Number.isFinite(value) ? Math.max(0, value) : 0;
  const clampedValue = safeMax > 0 ? Math.min(safeValue, safeMax) : 0;
  const percent =
    safeMax > 0 ? Math.min(100, Math.max(0, (clampedValue / safeMax) * 100)) : 0;
  const isFull = safeMax > 0 && percent >= 100;
  const resolvedTone: ProgressBarTone =
    isFull && completeOnFull && tone === "accent" ? "success" : tone;

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={clampedValue}
      className={`w-full overflow-hidden rounded-full bg-well ${SIZE_CLASSES[size]} ${className}`}
    >
      <div
        className={`relative h-full overflow-hidden rounded-full transition-[width] duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none ${TONE_CLASSES[resolvedTone]}`}
        style={{ width: `${percent}%` }}
      >
        {isFull ? (
          <span
            aria-hidden="true"
            className="animate-progress-goal-sheen pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent"
          />
        ) : null}
      </div>
    </div>
  );
}
