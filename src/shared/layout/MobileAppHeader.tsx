import { Menu } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { SHELL_BREAKPOINT } from "../../utils/platform";
import { MobileMomentumChip } from "./MomentumStrip";

interface MobileAppHeaderProps {
  title: string;
  visible: boolean;
  onOpenNav: () => void;
  centerContent?: ReactNode;
}

export function MobileAppHeader({
  title,
  visible,
  onOpenNav,
  centerContent,
}: MobileAppHeaderProps) {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(`(max-width: ${SHELL_BREAKPOINT}px)`).matches;
  });

  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${SHELL_BREAKPOINT}px)`);
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  if (!isMobile || !visible) return null;

  return (
    <header
      className="mobile-app-header"
      role="banner"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 40,
        paddingTop: "env(safe-area-inset-top)",
        background: "var(--color-app-bg)",
      }}
    >
      <div
        className="mobile-app-header-inner"
        style={{
          height: 48,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: "0.5rem",
          paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
          paddingRight: "max(0.75rem, env(safe-area-inset-right))",
        }}
      >
        <button
          type="button"
          data-mobile-nav-trigger="true"
          onClick={onOpenNav}
          aria-label="Open navigation menu"
          aria-haspopup="dialog"
          aria-controls="app-sidebar-navigation"
          aria-expanded={false}
          title="Open navigation menu"
          className="mobile-app-header-burger"
          style={{ width: 48, height: 48 }}
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="mobile-app-header-center" style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center" }}>
          {centerContent ?? (
            <span className="mobile-app-header-title" title={title} style={{ paddingLeft: "0.125rem" }}>
              {title}
            </span>
          )}
        </div>

        <div className="mobile-app-header-right" style={{ flexShrink: 0, display: "flex", alignItems: "center" }}>
          <MobileMomentumChip />
        </div>
      </div>
    </header>
  );
}


