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
      className="flex min-h-11 w-full shrink-0 items-center gap-1 rounded-control px-2.5 py-1.5 text-left text-[12px] font-medium text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-0"
    >
      <span>{label}</span>
      <ChevronDown
        className={`h-3 w-3 shrink-0 text-ink-4 transition-transform duration-150 ${
          expanded ? "" : "-rotate-90"
        }`}
        aria-hidden="true"
      />
    </button>
  );
}





