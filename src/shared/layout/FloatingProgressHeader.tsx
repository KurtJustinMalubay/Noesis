import { useEffect, useState } from "react";
import { ChevronLeft } from "lucide-react";

interface FloatingProgressHeaderProps {
  title: string;
  masteredCount: number;
  totalCount: number;
  label: string;
  variant?: "floating" | "header";
}

export function FloatingProgressHeader({
  title,
  masteredCount,
  totalCount,
  label,
  variant = "floating",
}: FloatingProgressHeaderProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  useEffect(() => {
    const mobileViewport = window.matchMedia("(max-width: 760px)");
    const keepHeaderVisible = () => {
      if (mobileViewport.matches) setIsMinimized(false);
    };

    keepHeaderVisible();
    mobileViewport.addEventListener("change", keepHeaderVisible);
    return () =>
      mobileViewport.removeEventListener("change", keepHeaderVisible);
  }, []);

  const progress = totalCount
    ? Math.round((masteredCount / totalCount) * 100)
    : 0;
  const toggleLabel = `${isMinimized ? "Expand" : "Minimize"} ${label.toLowerCase()} progress`;

  if (variant === "header") {
    return (
      <div
        className="flex min-w-0 items-center gap-2"
        aria-label={`${title} ${label} progress`}
      >
        <span
          title={title}
          className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--color-ink)]"
        >
          {title}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <div
            role="progressbar"
            aria-label={`${label} progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="h-1.5 w-10 shrink-0 overflow-hidden rounded-full bg-[var(--color-panel-subtle)]"
          >
            <div
              className="h-full rounded-full bg-[var(--color-success)]"
              style={{ width: `${progress}%` }}
            />
          </div>
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
            {masteredCount}/{totalCount}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="floating-progress-header pointer-events-none absolute left-3 top-[calc(env(safe-area-inset-top)+3.75rem)] z-20 max-w-[calc(100%-9.5rem)] shell:left-4 shell:top-4 shell:max-w-[calc(100%-11rem)]">
      <div
        role="group"
        aria-label={`${title} ${label} progress`}
        data-minimized={isMinimized}
        className="floating-progress-header-content pointer-events-auto flex w-fit max-w-full items-center gap-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-[var(--color-ink)] shadow-[var(--shadow-floating)] motion-safe:transition-[padding,box-shadow] motion-safe:duration-200 motion-reduce:transition-none"
      >
        <span
          title={title}
          className="min-w-0 max-w-[32rem] flex-1 whitespace-normal break-words text-xs font-semibold"
        >
          {title}
        </span>
        <div
          aria-hidden={isMinimized}
          className={`floating-progress-header-details flex shrink-0 items-center overflow-hidden motion-safe:transition-[max-width,opacity,margin] motion-safe:duration-200 motion-safe:ease-out motion-reduce:transition-none ${
            isMinimized
              ? "pointer-events-none -ml-2 max-w-0 opacity-0"
              : "max-w-[11rem] gap-2 opacity-100"
          }`}
        >
          <div
            role="progressbar"
            aria-label={`${label} progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-[var(--color-panel-subtle)]"
          >
            <div
              className="h-full rounded-full bg-[var(--color-success)] motion-safe:transition-[width] motion-safe:duration-300 motion-reduce:transition-none"
              style={{ width: `${progress}%` }}
            />
          </div>
          <span className="max-w-[9rem] shrink-0 font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
            {masteredCount}/{totalCount} mastered
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsMinimized((minimized) => !minimized)}
          aria-label={toggleLabel}
          aria-expanded={!isMinimized}
          title={toggleLabel}
          className="rounded-lg p-1 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
        >
          <ChevronLeft
            className={`h-4 w-4 motion-safe:transition-transform motion-safe:duration-200 motion-reduce:transition-none ${
              isMinimized ? "rotate-180" : "rotate-0"
            }`}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
}


