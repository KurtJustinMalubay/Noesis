import { useEffect, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { SHELL_BREAKPOINT } from "../../utils/platform";
import { ICON_STROKE_WIDTH } from "../ui/Icon";
import { ProgressBar } from "../ui/ProgressBar";

interface FloatingProgressHeaderProps {
  title: string;
  masteredCount: number;
  totalCount: number;
  label: string;
}

export function FloatingProgressHeader({
  title,
  masteredCount,
  totalCount,
  label,
}: FloatingProgressHeaderProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  useEffect(() => {
    const mobileViewport = window.matchMedia(
      `(max-width: ${SHELL_BREAKPOINT - 0.02}px)`
    );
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

  return (
    <div className="floating-progress-header pointer-events-none absolute left-3 top-[calc(env(safe-area-inset-top)+3.75rem)] z-20 max-w-[calc(100%-9.5rem)] shell:left-4 shell:top-4 shell:max-w-[calc(100%-13rem)]">
      <div
        role="group"
        aria-label={`${title} ${label} progress`}
        data-minimized={isMinimized}
        className="floating-progress-header-content pointer-events-auto flex w-fit max-w-full items-center gap-2.5 rounded-control border border-hairline bg-[color-mix(in_srgb,var(--surface-raised)_95%,transparent)] px-3 py-1.5 text-ink-1 shadow-card backdrop-blur-sm motion-safe:transition-[padding,border-color,box-shadow] motion-safe:duration-150 motion-reduce:transition-none"
      >
        <span
          title={title}
          className="min-w-0 max-w-[30rem] flex-1 whitespace-normal break-words font-serif text-[15px] font-medium leading-tight tracking-[-0.015em] text-ink-1"
        >
          {title}
        </span>
        <div
          aria-hidden={isMinimized}
          className={`floating-progress-header-details flex shrink-0 items-center overflow-hidden motion-safe:transition-[max-width,opacity,margin] motion-safe:duration-200 motion-safe:ease-out motion-reduce:transition-none ${
            isMinimized
              ? "pointer-events-none -ml-2.5 max-w-0 opacity-0"
              : "max-w-[13rem] gap-2.5 opacity-100"
          }`}
        >
          <span className="h-3.5 w-px shrink-0 bg-hairline" aria-hidden="true" />
          <div className="w-14 shrink-0">
            <ProgressBar
              value={masteredCount}
              max={Math.max(1, totalCount)}
              size="md"
              tone={progress >= 100 ? "success" : "accent"}
              ariaLabel={`${label} progress`}
            />
          </div>
          <span className="max-w-[9rem] shrink-0 font-mono text-[12px] tabular-nums text-ink-3">
            {masteredCount}/{totalCount} mastered
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsMinimized((minimized) => !minimized)}
          aria-label={toggleLabel}
          aria-expanded={!isMinimized}
          title={toggleLabel}
          className="hidden h-6 w-6 items-center justify-center rounded-[4px] text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:inline-flex"
        >
          <ChevronLeft
            strokeWidth={ICON_STROKE_WIDTH}
            className={`h-3.5 w-3.5 motion-safe:transition-transform motion-safe:duration-200 motion-reduce:transition-none ${
              isMinimized ? "rotate-180" : "rotate-0"
            }`}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
}
