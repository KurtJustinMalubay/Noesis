import type { ReactNode } from "react";
import { Map as MapIcon, Route } from "lucide-react";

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
      className={`inline-flex items-center rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-0.5 shadow-sm ${className}`}
      role="radiogroup"
      aria-label="Study view mode"
    >
      <ToggleOption
        active={mode === "path"}
        label="Path"
        icon={<Route className="h-3.5 w-3.5" aria-hidden="true" />}
        onClick={() => onChange("path")}
      />
      <ToggleOption
        active={mode === "map"}
        label="Map"
        icon={<MapIcon className="h-3.5 w-3.5" aria-hidden="true" />}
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
      className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] ${
        active
          ? "bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm"
          : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
