import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type {
  AnimationEvent,
  Dispatch,
  MutableRefObject,
  SetStateAction,
} from "react";
import { shouldReduceMotion } from "../utils/motionProfile";
import { SHELL_BREAKPOINT } from "../utils/platform";

type MainView = "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";

export type SidebarMotion = "collapse" | "expand";

export type UseSidebarUiControllerArgs = {
  mainView: MainView;
};

export type UseSidebarUiControllerResult = {
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: Dispatch<SetStateAction<boolean>>;
  openMobileMenu: () => void;
  closeMobileMenu: () => void;
  toggleMobileMenu: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: Dispatch<SetStateAction<boolean>>;
  sidebarCollapsedRef: MutableRefObject<boolean>;
  sidebarMotion: SidebarMotion | null;
  setSidebarMotion: Dispatch<SetStateAction<SidebarMotion | null>>;
  toggleSidebar: () => void;
  handleSidebarMotionAnimationEnd: (event: AnimationEvent<HTMLDivElement>) => void;
  sidebarMotionDataValue: SidebarMotion | undefined;
  excalidrawSidebarTarget: HTMLDivElement | null;
  setExcalidrawSidebarSlot: (element: HTMLDivElement | null) => void;
};

export function useSidebarUiController({
  mainView,
}: UseSidebarUiControllerArgs): UseSidebarUiControllerResult {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    window.matchMedia(`(max-width: ${SHELL_BREAKPOINT - 0.02}px)`).matches
  );
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const closeMobileMenu = useCallback(() => setIsMobileMenuOpen(false), []);
  const openMobileMenu = useCallback(() => setIsMobileMenuOpen(true), []);
  const toggleMobileMenu = useCallback(
    () => setIsMobileMenuOpen((open) => !open),
    []
  );

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const mobileViewport = window.matchMedia(
      `(max-width: ${SHELL_BREAKPOINT - 0.02}px)`
    );
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeMobileMenu();
    };
    const handleViewportChange = () => {
      if (!mobileViewport.matches) closeMobileMenu();
    };
    window.addEventListener("keydown", handleKeyDown);
    mobileViewport.addEventListener("change", handleViewportChange);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      mobileViewport.removeEventListener("change", handleViewportChange);
    };
  }, [closeMobileMenu, isMobileMenuOpen]);

  const [excalidrawSidebarTarget, setExcalidrawSidebarTarget] =
    useState<HTMLDivElement | null>(null);

  const [sidebarMotion, setSidebarMotion] = useState<SidebarMotion | null>(null);
  const sidebarCollapsedRef = useRef(
    window.matchMedia(`(max-width: ${SHELL_BREAKPOINT - 0.02}px)`).matches
  );

  const setExcalidrawSidebarSlot = useCallback(
    (element: HTMLDivElement | null) => setExcalidrawSidebarTarget(element),
    []
  );

  const toggleSidebar = useCallback(() => {
    const nextCollapsed = !sidebarCollapsedRef.current;
    sidebarCollapsedRef.current = nextCollapsed;
    setSidebarCollapsed(nextCollapsed);
    setSidebarMotion(
      shouldReduceMotion() || mainView === "excalidraw"
        ? null
        : nextCollapsed
          ? "collapse"
          : "expand"
    );
  }, [mainView]);

  useEffect(() => {
    if (mainView === "excalidraw") setSidebarMotion(null);
  }, [mainView]);

  useEffect(() => {
    if (!sidebarMotion) return;
    const fallback = window.setTimeout(() => setSidebarMotion(null), 300);
    return () => window.clearTimeout(fallback);
  }, [sidebarMotion]);

  const handleSidebarMotionAnimationEnd = useCallback(
    (event: AnimationEvent<HTMLDivElement>) => {
      const motion = event.currentTarget.dataset.sidebarMotion;
      if (
        event.target === event.currentTarget &&
        motion &&
        event.animationName === "sidebar-shift-" + motion
      ) {
        setSidebarMotion(null);
      }
    },
    []
  );

  const sidebarMotionDataValue =
    mainView === "excalidraw" ? undefined : sidebarMotion ?? undefined;

  return {
    isMobileMenuOpen,
    setIsMobileMenuOpen,
    openMobileMenu,
    closeMobileMenu,
    toggleMobileMenu,
    sidebarCollapsed,
    setSidebarCollapsed,
    sidebarCollapsedRef,
    sidebarMotion,
    setSidebarMotion,
    toggleSidebar,
    handleSidebarMotionAnimationEnd,
    sidebarMotionDataValue,
    excalidrawSidebarTarget,
    setExcalidrawSidebarSlot,
  };
}
