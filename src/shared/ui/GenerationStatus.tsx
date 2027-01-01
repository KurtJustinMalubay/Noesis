import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { ICON_STROKE_WIDTH } from "./Icon";
import { ProgressBar } from "./ProgressBar";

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
      className={`rounded-card border border-[color-mix(in_srgb,var(--color-accent)_25%,var(--border-hairline))] bg-well px-3 py-2.5 text-[12px] text-ink-1 ${className}`}
    >
      <div className="flex items-center gap-2">
        <LoaderCircle
          className="h-3.5 w-3.5 shrink-0 animate-spin text-accent motion-reduce:animate-none"
          strokeWidth={ICON_STROKE_WIDTH}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-ink-1">{label}</p>
          {detail ? (
            <div className="mt-0.5 min-w-0 text-[12px] text-ink-3">
              {detail}
            </div>
          ) : null}
        </div>
        {stop ? <div className="shrink-0">{stop}</div> : null}
      </div>
      {progress && progress.max > 0 ? (
        <ProgressBar
          value={progress.value}
          max={progress.max}
          size="sm"
          tone="accent"
          ariaLabel={progress.label}
          className="mt-2"
        />
      ) : null}
    </div>
  );
}
