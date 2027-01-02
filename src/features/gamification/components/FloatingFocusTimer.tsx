import { useEffect, useRef, useState } from "react";
import { Check, Pause, Play, Plus, X } from "lucide-react";
import {
  focusSprintActions,
  useFocusSprint,
} from "../../../hooks/useFocusSprint";
import { useIsMobileShell } from "../../../hooks/useIsMobileShell";
import { useNoesisStore } from "../../../store/useNoesisStore";
import { ProgressBar } from "../../../shared/ui/ProgressBar";
import { ProgressRing } from "../../../shared/ui/ProgressRing";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";

const POS_STORAGE_KEY = "noesis.focusTimerPos.v1";

interface FloatingPos {
  x: number;
  y: number;
}

function clampToViewport(x: number, y: number, w = 128, h = 44): FloatingPos {
  if (typeof window === "undefined") return { x, y };
  const margin = 12;
  const mobileHeader = document.querySelector<HTMLElement>(".mobile-app-header");
  const minY = mobileHeader
    ? Math.max(margin, mobileHeader.getBoundingClientRect().bottom + 6)
    : margin;
  const maxX = Math.max(margin, window.innerWidth - w - margin);
  const maxY = Math.max(minY, window.innerHeight - h - margin);
  return {
    x: Math.min(maxX, Math.max(margin, x)),
    y: Math.min(maxY, Math.max(minY, y)),
  };
}

function loadSavedPos(): FloatingPos | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FloatingPos>;
    if (typeof parsed.x !== "number" || typeof parsed.y !== "number") return null;
    return clampToViewport(parsed.x, parsed.y);
  } catch {
    return null;
  }
}

export function FloatingFocusTimer() {
  const sprint = useFocusSprint();
  const isMobileShell = useIsMobileShell();
  const isQuizOpen = useNoesisStore((state) => state.activeModal === "diagnostic");
  const [expanded, setExpanded] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const [popoverAlign, setPopoverAlign] = useState<"left" | "center" | "right">("center");
  const [pos, setPos] = useState<FloatingPos | null>(() => loadSavedPos());
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      setPos((prev) =>
        prev ? clampToViewport(prev.x, prev.y, rect?.width, rect?.height) : null
      );
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect) {
      setOpenAbove(rect.bottom + 188 > window.innerHeight);
      const centerX = rect.left + rect.width / 2;
      const halfPopover = 120;
      if (centerX - halfPopover < 12) setPopoverAlign("left");
      else if (centerX + halfPopover > window.innerWidth - 12) setPopoverAlign("right");
      else setPopoverAlign("center");
    }
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setExpanded(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded]);

  if (isMobileShell && isQuizOpen) return null;

  if (!sprint.active && sprint.completedToast) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto fixed right-3 top-[calc(env(safe-area-inset-top)+3.375rem)] z-[var(--z-toast)] flex h-11 items-center gap-2 rounded-control border border-hairline bg-raised px-3 text-[12.5px] font-medium text-ink-1 shadow-overlay shell:left-1/2 shell:right-auto shell:top-[calc(0.75rem+env(safe-area-inset-top))] shell:h-9 shell:-translate-x-1/2"
      >
        <Check
          className="h-3.5 w-3.5 text-success"
          strokeWidth={ICON_STROKE_WIDTH}
          aria-hidden="true"
        />
        <span className="font-mono tabular-nums">
          {sprint.completedToast.targetMinutes}m logged
          {sprint.completedToast.xpAwarded > 0
            ? ` · +${sprint.completedToast.xpAwarded} XP`
            : ""}
        </span>
        <button
          type="button"
          onClick={() => focusSprintActions.dismissToast()}
          aria-label="Dismiss focus summary"
          className="ml-0.5 inline-flex h-11 w-11 -mr-2 items-center justify-center rounded text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:mr-0 shell:h-6 shell:w-6"
        >
          <X className="h-3.5 w-3.5 shell:h-3 shell:w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (!sprint.active) return null;

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
      if (expanded) setExpanded(false);
    }
    if (!drag.moved) return;
    setPos(clampToViewport(drag.originX + dx, drag.originY + dy, drag.width, drag.height));
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) {
      setPos((current) => {
        if (current) {
          try {
            window.localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(current));
          } catch {
            // ignore
          }
        }
        return current;
      });
      return;
    }
    setExpanded((prev) => !prev);
  };

  const handleResetPosition = () => {
    setPos(null);
    try {
      window.localStorage.removeItem(POS_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const positionStyle = pos
    ? { left: `${pos.x}px`, top: `${pos.y}px` }
    : undefined;

  const defaultPosClass = pos
    ? ""
    : "right-3 top-[calc(env(safe-area-inset-top)+3.375rem)] shell:left-1/2 shell:right-auto shell:top-[calc(0.75rem+env(safe-area-inset-top))] shell:-translate-x-1/2";

  const popoverAlignClass =
    popoverAlign === "left"
      ? "left-0"
      : popoverAlign === "right"
        ? "right-0"
        : "left-1/2 -translate-x-1/2";

  const elapsedMinutes = Math.floor(sprint.elapsedSeconds / 60);
  const canLogEarly = elapsedMinutes >= 1;

  return (
    <div
      ref={rootRef}
      style={positionStyle}
      className={`pointer-events-auto fixed z-[var(--z-toast)] ${defaultPosClass}`}
    >
      <div className="flex h-11 items-center gap-0.5 rounded-control border border-hairline bg-raised pl-1.5 pr-1 shadow-overlay transition-colors hover:border-strong-line shell:h-9">
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
          onDoubleClick={handleResetPosition}
          onKeyDown={(e) => {
            if (e.key === " ") {
              e.preventDefault();
              if (sprint.running) sprint.pause();
              else sprint.resume();
            }
          }}
          title={isMobileShell ? "Tap for controls · Drag to move" : "Click for controls · Drag to move · Double-click to reset"}
          aria-expanded={expanded}
          aria-label={`Focus timer ${sprint.formattedRemaining} remaining. ${
            sprint.running ? "Running" : "Paused"
          }.`}
          className="flex min-h-10 touch-none cursor-grab items-center gap-2 rounded-[5px] py-1 pl-1 pr-1.5 text-[12.5px] font-medium active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-0"
        >
          <ProgressRing
            value={sprint.progressRatio * 100}
            max={100}
            size={18}
            strokeWidth={2.5}
            tone={sprint.running ? "accent" : "streak"}
            ariaLabel="Focus sprint progress"
          />
          <span
            className={`font-mono tabular-nums tracking-tight ${
              sprint.running ? "text-ink-1" : "text-ink-3"
            }`}
          >
            {sprint.formattedRemaining}
          </span>
        </button>

        <span
          aria-hidden="true"
          className="mx-0.5 h-4 w-px bg-[color-mix(in_srgb,var(--border-hairline)_80%,transparent)]"
        />

        <button
          type="button"
          onClick={sprint.running ? sprint.pause : sprint.resume}
          aria-label={sprint.running ? "Pause timer" : "Resume timer"}
          title={sprint.running ? "Pause" : "Resume"}
          className="flex h-10 w-10 items-center justify-center rounded-[5px] text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-7 shell:w-7"
        >
          {sprint.running ? (
            <Pause className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded && (
        <div
          role="dialog"
          aria-label="Focus sprint controls"
          className={`absolute w-60 max-w-[calc(100vw-24px)] rounded-card border border-hairline bg-overlay p-3 shadow-overlay ${popoverAlignClass} ${
            openAbove ? "bottom-[calc(100%+0.5rem)]" : "top-[calc(100%+0.5rem)]"
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="truncate font-medium text-ink-1">
              {sprint.label || `${sprint.targetMinutes}m focus`}
            </span>
            <span
              className={`shrink-0 font-mono text-[11px] tabular-nums ${
                sprint.running ? "text-accent" : "text-ink-3"
              }`}
            >
              {sprint.running ? "Running" : "Paused"}
            </span>
          </div>

          <ProgressBar
            value={sprint.progressRatio * 100}
            max={100}
            size="sm"
            tone={sprint.running ? "accent" : "streak"}
            ariaLabel="Sprint progress"
            className="mt-2.5"
          />

          <div className="mt-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={sprint.running ? sprint.pause : sprint.resume}
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-control bg-accent text-[12px] font-medium text-[var(--color-accent-foreground)] transition hover:brightness-105 shell:h-8"
            >
              {sprint.running ? (
                <>
                  <Pause className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  Resume
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => sprint.addMinutes(5)}
              title="Add 5 minutes"
              className="inline-flex h-11 items-center justify-center gap-0.5 rounded-control border border-hairline bg-canvas px-3 font-mono text-[12px] tabular-nums text-ink-1 transition-colors hover:bg-[var(--color-hover)] shell:h-8 shell:px-2.5"
            >
              <Plus className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              5m
            </button>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-hairline pt-2 text-[12px]">
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                sprint.finishEarly();
              }}
              className={`min-h-10 px-1 font-medium transition-colors shell:min-h-0 shell:px-0 ${
                canLogEarly
                  ? "text-success hover:underline"
                  : "text-ink-3 hover:text-ink-1"
              }`}
            >
              {canLogEarly ? `Finish · log ${elapsedMinutes}m` : "Finish"}
            </button>
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                sprint.stop();
              }}
              className="min-h-10 px-1 text-ink-3 transition-colors hover:text-danger shell:min-h-0 shell:px-0"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
