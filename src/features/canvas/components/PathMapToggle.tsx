import type { ReactNode } from "react";
import { List, Network } from "lucide-react";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";

export type StudyViewMode = "path" | "map";

export interface PathMapToggleProps {
  mode: StudyViewMode;
  onChange: (mode: StudyViewMode) => void;
  className?: string;
}

export function PathMapToggle({
  mode,
  onChange,
  className = "",
}: PathMapToggleProps) {
  return (
    <div
      data-guide="path-map-toggle"
      className={`inline-flex shrink-0 items-center rounded-control border border-hairline bg-well p-0.5 ${className}`}
      role="radiogroup"
      aria-label="Study view mode"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          onChange(mode === "path" ? "map" : "path");
        }
      }}
    >
      <ToggleOption
        active={mode === "path"}
        label="Syllabus"
        icon={
          <List
            className="h-3.5 w-3.5 shrink-0"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
        }
        onClick={() => onChange("path")}
      />
      <ToggleOption
        active={mode === "map"}
        label="Graph"
        icon={
          <Network
            className="h-3.5 w-3.5 shrink-0"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
        }
        onClick={() => onChange("map")}
      />
    </div>
  );
}

interface ToggleOptionProps {
  active: boolean;
  label: string;
  icon: ReactNode;
  onClick: () => void;
}

function ToggleOption({ active, label, icon, onClick }: ToggleOptionProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[4px] border px-2 py-1 text-[12px] font-medium leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-7 shell:gap-1.5 shell:px-2.5 ${
        active
          ? "border-hairline bg-raised text-ink-1 shadow-card"
          : "border-transparent text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
