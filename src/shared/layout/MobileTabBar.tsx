import type { ComponentType } from "react";
import { BookOpen, Home, Route, RotateCcw } from "lucide-react";

type TabView = "dashboard" | "graph" | "curriculum" | "review";

interface MobileTabBarProps {
  activeView: "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";
  onNavigate: (view: "dashboard" | "graph" | "curriculum") => void;
  onOpenReview: () => void;
  hidden?: boolean;
}

const TABS: Array<{
  key: TabView;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}> = [
  { key: "dashboard", label: "Home", icon: Home },
  { key: "graph", label: "Study", icon: BookOpen },
  { key: "curriculum", label: "Learn", icon: Route },
  { key: "review", label: "Review", icon: RotateCcw },
];

export function MobileTabBar({
  activeView,
  onNavigate,
  onOpenReview,
  hidden = false,
}: MobileTabBarProps) {
  if (hidden) return null;

  return (
    <nav
      className="mobile-tab-bar fixed inset-x-0 bottom-0 z-[85] border-t border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-panel)_96%,transparent)] px-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md shell:hidden"
      aria-label="Primary navigation"
    >
      <div className="mx-auto grid max-w-lg grid-cols-4 gap-1">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active =
            tab.key === "review"
              ? false
              : tab.key === activeView;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                if (tab.key === "review") onOpenReview();
                else onNavigate(tab.key);
              }}
              className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold transition-colors ${
                active
                  ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                  : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
              }`}
              aria-current={active ? "page" : undefined}
              aria-label={tab.label}
            >
              <Icon className="h-4 w-4" aria-hidden={true} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
