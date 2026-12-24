import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";

export interface GenerationStatusProgress {
  value: number;
  max: number;
  label: string;
}

interface GenerationStatusProps {
  label: string;
  detail?: ReactNode;
  stop?: ReactNode;
  progress?: GenerationStatusProgress;
  className?: string;
}

/**
 * One honest, accessible status surface for AI and import work:
 * spinner + phase label + optional detail, progress, and a stop slot.
 */
export function GenerationStatus({
  label,
  detail,
  stop,
  progress,
  className = "",
}: GenerationStatusProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={`rounded-xl border border-[var(--color-accent)]/30 bg-[var(--color-accent-soft)]/50 px-3 py-2.5 text-xs text-[var(--color-ink)] ${className}`}
    >
      <div className="flex items-center gap-2">
        <LoaderCircle
          className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--color-accent)] motion-reduce:animate-none"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{label}</p>
          {detail ? (
            <div className="mt-0.5 min-w-0 text-[10px] text-[var(--color-muted)]">
              {detail}
            </div>
          ) : null}
        </div>
        {stop ? <div className="shrink-0">{stop}</div> : null}
      </div>
      {progress && progress.max > 0 ? (
        <div
          role="progressbar"
          aria-label={progress.label}
          aria-valuemin={0}
          aria-valuemax={progress.max}
          aria-valuenow={progress.value}
          className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--color-border)]"
        >
          <div
            className="h-full rounded-full bg-[var(--color-accent)] motion-safe:transition-[width] motion-safe:duration-300 motion-reduce:transition-none"
            style={{
              width: `${Math.min(100, (progress.value / progress.max) * 100)}%`,
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
