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
      className="flex w-[calc(100%+16px)] -mx-2 shrink-0 items-center gap-1 rounded-none px-[18px] py-1.5 text-left font-mono text-[11px] font-semibold text-[var(--color-muted)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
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





