import { useEffect, useRef, useState } from "react";
import { Timer } from "lucide-react";
import { useFocusSprint } from "../../../hooks/useFocusSprint";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ScreenSpacePopover } from "../../../shared/ui/ScreenSpacePopover";

export interface FocusSprintPillProps {
  workspaceId?: string | null;
  nodeId?: string | null;
  label?: string | null;
  className?: string;
}

const PRESETS = [10, 20, 30] as const;

export function FocusSprintPill({
  workspaceId,
  nodeId,
  label,
  className = "",
}: FocusSprintPillProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sprint = useFocusSprint();

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  return (
    <div className={`relative shrink-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (sprint.active) {
            if (sprint.running) sprint.pause();
            else sprint.resume();
            return;
          }
          if (menuOpen) {
            setMenuOpen(false);
          } else {
            setAnchorRect(triggerRef.current?.getBoundingClientRect() ?? null);
            setMenuOpen(true);
          }
        }}
        title={
          sprint.active
            ? sprint.running
              ? `Focus sprint running (${sprint.formattedRemaining}) — click to pause`
              : `Focus sprint paused (${sprint.formattedRemaining}) — click to resume`
            : "Start a Focus Sprint"
        }
        aria-expanded={menuOpen}
        aria-label={
          sprint.active
            ? `Focus sprint ${sprint.formattedRemaining}`
            : "Start a Focus Sprint"
        }
        className={`inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-control border px-2.5 text-[12px] font-medium transition-colors shell:h-8 shell:min-w-0 ${
          sprint.active
            ? "border-accent/40 bg-accent-soft text-accent"
            : "border-hairline bg-raised text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
        }`}
      >
        <Timer className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
        <span className={sprint.active ? "font-mono tabular-nums" : "hidden shell:inline"}>
          {sprint.active ? sprint.formattedRemaining : "Focus"}
        </span>
      </button>

      <ScreenSpacePopover
        open={menuOpen && !sprint.active}
        anchorRect={anchorRect}
        onClose={() => setMenuOpen(false)}
        zIndex={60}
        width={176}
        offset={6}
        excludeRefs={[triggerRef]}
        className="flex items-center justify-between gap-1 rounded-card border border-hairline bg-overlay p-1.5 shadow-overlay"
      >
        {PRESETS.map((minutes) => (
          <button
            key={minutes}
            type="button"
            role="menuitem"
            onClick={() => {
              sprint.start(minutes, { workspaceId, nodeId, label });
              setMenuOpen(false);
            }}
            className="flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-control px-2.5 text-[12px] font-medium tabular-nums text-ink-1 hover:bg-[var(--color-hover)] shell:min-h-8"
          >
            {minutes}m
          </button>
        ))}
      </ScreenSpacePopover>
    </div>
  );
}
