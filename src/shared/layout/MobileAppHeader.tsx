import { Menu, MessageSquareText } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { SHELL_BREAKPOINT } from "../../utils/platform";
import { MobileMomentumChip } from "./MomentumStrip";
import { ICON_STROKE_WIDTH } from "../ui/Icon";

interface MobileAppHeaderProps {
  title: string;
  visible: boolean;
  onOpenNav: () => void;
  onOpenTutor?: () => void;
  centerContent?: ReactNode;
}

export function MobileAppHeader({
  title,
  visible,
  onOpenNav,
  onOpenTutor,
  centerContent,
}: MobileAppHeaderProps) {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(`(max-width: ${SHELL_BREAKPOINT - 0.02}px)`).matches;
  });

  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${SHELL_BREAKPOINT - 0.02}px)`);
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  if (!isMobile || !visible) return null;

  return (
    <header className="mobile-app-header" role="banner">
      <div className="mobile-app-header-inner">
        <button
          type="button"
          data-mobile-nav-trigger="true"
          onClick={onOpenNav}
          aria-label="Open navigation menu"
          aria-haspopup="dialog"
          aria-controls="app-sidebar-navigation"
          aria-expanded={false}
          title="Open navigation menu"
          className="mobile-app-header-burger rounded-control"
        >
          <Menu className="h-[18px] w-[18px]" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
        </button>

        <div className="mobile-app-header-center">
          {centerContent ?? (
            <span
              className="mobile-app-header-title text-[15px] font-medium tracking-[-0.01em] text-ink-1"
              title={title}
            >
              {title}
            </span>
          )}
        </div>

        <div className="mobile-app-header-right">
          <MobileMomentumChip />
          {onOpenTutor && (
            <button
              type="button"
              data-guide="tutor"
              onClick={onOpenTutor}
              aria-label="Open tutor"
              title="Open tutor"
              className="mobile-app-header-icon-btn rounded-control text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
            >
              <MessageSquareText
                className="h-[18px] w-[18px]"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}


