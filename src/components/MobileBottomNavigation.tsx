import { useEffect, useRef } from "react";
import {
  CalendarDays,
  GitBranch,
  Home,
  MoreHorizontal,
  Network,
} from "lucide-react";

type MainView =
  | "dashboard"
  | "graph"
  | "excalidraw"
  | "curriculum"
  | "calendar";

interface MobileBottomNavigationProps {
  currentView: MainView;
  isMenuOpen: boolean;
  studyCalendarEnabled: boolean;
  onNavigate: (view: MainView) => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
}

export function MobileBottomNavigation({
  currentView,
  isMenuOpen,
  studyCalendarEnabled,
  onNavigate,
  onToggleMenu,
  onCloseMenu,
}: MobileBottomNavigationProps) {
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasMenuOpenRef = useRef(false);

  useEffect(() => {
    if (isMenuOpen) {
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") onCloseMenu();
      };
      window.addEventListener("keydown", handleKeyDown);
      wasMenuOpenRef.current = true;
      return () => window.removeEventListener("keydown", handleKeyDown);
    }

    if (wasMenuOpenRef.current) {
      menuButtonRef.current?.focus();
      wasMenuOpenRef.current = false;
    }
  }, [isMenuOpen, onCloseMenu]);

  const navigationClass = (active: boolean) =>
    `mobile-navigation-item${active ? " mobile-navigation-item-active" : ""}`;

  return (
    <nav
      className="mobile-bottom-navigation"
      aria-label="Primary navigation"
      inert={isMenuOpen}
    >
      <button
        type="button"
        data-guide="dashboard-tab"
        className={navigationClass(currentView === "dashboard")}
        aria-label="Dashboard"
        aria-current={currentView === "dashboard" ? "page" : undefined}
        onClick={() => onNavigate("dashboard")}
      >
        <Home aria-hidden="true" />
        <span>Dashboard</span>
      </button>
      <button
        type="button"
        data-guide="curriculum-tab"
        className={navigationClass(currentView === "curriculum")}
        aria-label="Curriculum"
        aria-current={currentView === "curriculum" ? "page" : undefined}
        onClick={() => onNavigate("curriculum")}
      >
        <GitBranch aria-hidden="true" />
        <span>Curriculum</span>
      </button>
      <button
        type="button"
        data-guide="workspace-tab"
        className={navigationClass(currentView === "graph")}
        aria-label="Study space"
        aria-current={currentView === "graph" ? "page" : undefined}
        onClick={() => onNavigate("graph")}
      >
        <Network aria-hidden="true" />
        <span>Study space</span>
      </button>
      {studyCalendarEnabled && (
        <button
          type="button"
          data-guide="calendar-tab"
          className={navigationClass(currentView === "calendar")}
          aria-label="Calendar"
          aria-current={currentView === "calendar" ? "page" : undefined}
          onClick={() => onNavigate("calendar")}
        >
          <CalendarDays aria-hidden="true" />
          <span>Calendar</span>
        </button>
      )}
      <button
        ref={menuButtonRef}
        type="button"
        data-guide="new-dag new-map vault"
        className={navigationClass(
          isMenuOpen || currentView === "excalidraw"
        )}
        aria-label={isMenuOpen ? "Close navigation menu" : "More"}
        aria-haspopup="dialog"
        aria-controls="app-sidebar-navigation"
        aria-expanded={isMenuOpen}
        onClick={onToggleMenu}
      >
        <MoreHorizontal aria-hidden="true" />
        <span>More</span>
      </button>
    </nav>
  );
}
