import { ChevronDown } from "lucide-react";

interface SidebarSectionHeaderProps {
  label: string;
  expanded: boolean;
  onToggle: () => void;
}

export function SidebarSectionHeader({
  label,
  expanded,
  onToggle,
}: SidebarSectionHeaderProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="flex w-full shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-left font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
    >
      <span>{label}</span>
      <ChevronDown
        className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
          expanded ? "" : "-rotate-90"
        }`}
        aria-hidden="true"
      />
    </button>
  );
}
