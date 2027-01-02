import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Compass, X } from "lucide-react";
import { useDelayedUnmount } from "../../../shared/layout/AnimatedPresence";
import { Button } from "../../../shared/ui/Button";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ToggleSwitch } from "../../../shared/ui/ToggleSwitch";
import { SHELL_BREAKPOINT } from "../../../utils/platform";
import { scrollWithinContainer } from "../../../utils/scrollWithinContainer";

type GuideView = "dashboard" | "graph" | "curriculum" | "excalidraw" | "calendar";
type GuideNavView = "dashboard" | "graph" | "curriculum" | "calendar";

type GuideStep = {
  id: string;
  target: string | null;
  action: string;
  view: GuideNavView;
  title: string;
  task: string;
  mobileTask?: string;
  feature?: "calendar" | "excalidraw";
  settingsSection?: SettingsTourSection;
  expectedModal?: "settings" | "new_workspace";
  desktopOnly?: boolean;
  completeOn?: "click" | "workspace" | "view:excalidraw" | "lesson-open" | "tutor-open" | "manual";
};

const STEPS: readonly GuideStep[] = [
  {
    id: "dashboard",
    target: "dashboard-tab",
    action: "dashboard-tab",
    view: "dashboard",
    title: "Dashboard",
    task: "Tap Dashboard to see your study overview.",
    completeOn: "click",
  },
  {
    id: "appearance",
    target: "appearance-choice",
    action: "appearance-choice",
    view: "graph",
    settingsSection: "canvas",
    expectedModal: "settings",
    title: "Appearance",
    task: "Choose an appearance option to preview it. You can change this later in Settings.",
    completeOn: "click",
  },
  {
    id: "ai",
    target: "settings-ai",
    action: "settings-ai",
    view: "graph",
    settingsSection: "ai",
    expectedModal: "settings",
    title: "AI setup",
    task: "Open AI settings to review provider options. Skip this if you want to set it up later.",
    mobileTask: "Open AI settings to review provider options. Skip this if you want to set it up later.",
    completeOn: "click",
  },
  {
    id: "create-space",
    target: "new-dag",
    action: "new-dag",
    view: "graph",
    expectedModal: "new_workspace",
    title: "Study space",
    task: "Create or open a study space. The guide continues after you enter one.",
    completeOn: "workspace",
  },
  {
    id: "lesson",
    target: "lesson-open",
    action: "lesson-open",
    view: "graph",
    title: "Open a lesson",
    task: "Tap an unlocked concept to open its lesson.",
    completeOn: "lesson-open",
  },
  {
    id: "learn",
    target: "curriculum-tab",
    action: "curriculum-tab",
    view: "curriculum",
    title: "Learn",
    task: "Tap Learn to browse or create a curriculum map.",
    completeOn: "click",
  },
  {
    id: "tutor",
    target: "tutor",
    action: "tutor",
    view: "graph",
    title: "Tutor",
    task: "Open Tutor to ask questions and practice.",
    completeOn: "tutor-open",
  },
  {
    id: "calendar",
    target: "calendar-tab",
    action: "calendar-tab",
    view: "calendar",
    feature: "calendar",
    title: "Study calendar",
    task: "Tap Calendar to plan study time and add events.",
    completeOn: "click",
  },
  {
    id: "excalidraw",
    target: "excalidraw-tab",
    action: "excalidraw-tab",
    view: "graph",
    feature: "excalidraw",
    title: "Excalidraw",
    task: "Open Excalidraw to sketch alongside your study space.",
    completeOn: "view:excalidraw",
  },
  {
    id: "shortcut",
    target: null,
    action: "sidebar-shortcut",
    view: "graph",
    desktopOnly: true,
    title: "One last shortcut",
    task: "Press Ctrl + \\ to show or hide the sidebar.",
    completeOn: "manual",
  },
] as const;

export type SettingsTourSection = "canvas" | "ai";

interface AppGuideProps {
  isOpen: boolean;
  currentView: GuideView;
  onNavigate: (view: "dashboard" | "graph" | "curriculum" | "calendar") => void;
  onOpenSettingsSection: (section: SettingsTourSection) => void;
  onCloseSettings: () => void;
  studyCalendarEnabled: boolean;
  excalidrawEnabled: boolean;
  onClose: () => void;
  showOnStartup: boolean;
  onShowOnStartupChange: (show: boolean) => void;
  activeWorkspaceId: string | null;
  activeModal: string;
  isMobileMenuOpen: boolean;
  onOpenMobileMenu: () => void;
  isLessonPanelOpen: boolean;
  isTutorOpen: boolean;
  isBlockedByOverlay?: boolean;
  stepIndex: number;
  onStepIndexChange: (index: number) => void;
  onComplete: () => void;
}

const MOBILE_MEDIA_QUERY = `(max-width: ${SHELL_BREAKPOINT - 0.02}px)`;

function useIsMobileLayout() {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
  });

  useEffect(() => {
    const media = window.matchMedia(MOBILE_MEDIA_QUERY);
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return isMobile;
}

function isElementVisible(candidate: HTMLElement) {
  if (candidate.closest('[inert], [aria-hidden="true"]')) return false;
  const rect = candidate.getBoundingClientRect();
  const style = window.getComputedStyle(candidate);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.right > 0 &&
    rect.bottom > 0 &&
    rect.left < window.innerWidth &&
    rect.top < window.innerHeight &&
    style.visibility !== "hidden" &&
    style.opacity !== "0"
  );
}

function findVisibleGuideTarget(targetName: string | null): HTMLElement | null {
  if (!targetName) return null;
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>("[data-guide-action], [data-guide]")
  );
  return (
    candidates.find(
      (candidate) =>
        candidate.dataset.guideAction === targetName && isElementVisible(candidate)
    ) ??
    candidates.find(
      (candidate) =>
        candidate.dataset.guide?.split(/\s+/).includes(targetName) &&
        isElementVisible(candidate)
    ) ??
    null
  );
}

export function AppGuide({
  isOpen,
  currentView,
  onNavigate,
  onOpenSettingsSection,
  onCloseSettings,
  studyCalendarEnabled,
  excalidrawEnabled,
  onClose,
  showOnStartup,
  onShowOnStartupChange,
  activeWorkspaceId,
  activeModal,
  isMobileMenuOpen,
  onOpenMobileMenu,
  isLessonPanelOpen,
  isTutorOpen,
  isBlockedByOverlay = false,
  stepIndex,
  onStepIndexChange,
  onComplete,
}: AppGuideProps) {
  const isMobile = useIsMobileLayout();
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const targetRectRef = useRef<DOMRect | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const isGuideOpenRef = useRef(isOpen);
  isGuideOpenRef.current = isOpen;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const activeWorkspaceAtStepRef = useRef<{ stepId: string; id: string | null }>({
    stepId: "",
    id: null,
  });
  const completeStepRef = useRef<() => void>(() => {});
  const { mounted, visible } = useDelayedUnmount(isOpen, 170);

  const steps = STEPS.filter((item) => {
    if (item.desktopOnly && isMobile) return false;
    if (!item.feature) return true;
    return item.feature === "calendar" ? studyCalendarEnabled : excalidrawEnabled;
  });
  const safeIndex = Math.max(0, Math.min(stepIndex, Math.max(0, steps.length - 1)));
  const step = steps[safeIndex] ?? steps[0];
  const pausedForModal =
    isBlockedByOverlay || (activeModal !== "none" && activeModal !== step?.expectedModal);
  const modalOwnedStepActive =
    !isBlockedByOverlay && activeModal !== "none" && activeModal === step?.expectedModal;
  const pausedForMobileMenu =
    isMobile &&
    isMobileMenuOpen &&
    Boolean(step?.target) &&
    ["dashboard-tab", "curriculum-tab", "calendar-tab", "excalidraw-tab", "new-dag"].includes(step?.target ?? "");

  useEffect(() => {
    if (safeIndex !== stepIndex && steps.length > 0) {
      onStepIndexChange(safeIndex);
    }
  }, [safeIndex, stepIndex, steps.length, onStepIndexChange]);

  const navigateToStep = (nextIndex: number) => {
    const boundedIndex = Math.max(0, Math.min(steps.length - 1, nextIndex));
    const previousStep = step;
    const nextStep = steps[boundedIndex];
    onStepIndexChange(boundedIndex);
    if (nextStep) {
      onNavigate(nextStep.view);
      if (nextStep.settingsSection) {
        onOpenSettingsSection(nextStep.settingsSection);
      } else if (previousStep?.settingsSection) {
        onCloseSettings();
      }
    }
  };

  const completeCurrentStep = () => {
    if (!step) return;
    if (safeIndex >= steps.length - 1) {
      onComplete();
      onClose();
      return;
    }
    const previousStep = step;
    const nextStep = steps[safeIndex + 1];
    onStepIndexChange(safeIndex + 1);
    if (nextStep) {
      onNavigate(nextStep.view);
      if (nextStep.settingsSection) {
        onOpenSettingsSection(nextStep.settingsSection);
      } else if (previousStep.settingsSection) {
        onCloseSettings();
      }
    }
  };
  completeStepRef.current = completeCurrentStep;

  useEffect(() => {
    if (!isOpen || !step) return;
    // When opening mid-guide, align the app to the current step.
    onNavigate(step.view);
    if (step.settingsSection) {
      onOpenSettingsSection(step.settingsSection);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !mounted) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const opener = previousFocus.current;
      if (opener?.isConnected && !opener.closest("[inert]")) {
        opener.focus({ preventScroll: true });
      } else if (!isGuideOpenRef.current) {
        findVisibleGuideTarget("dashboard-tab")?.focus({ preventScroll: true });
      }
    };
  }, [isOpen, mounted]);

  useEffect(() => {
    if (!isOpen || !mounted || !step || pausedForModal) return;
    const frameId = window.requestAnimationFrame(() => {
      const target = findVisibleGuideTarget(step.target);
      if (target) {
        scrollWithinContainer(target, { block: "center" });
        target.focus({ preventScroll: true });
      } else {
        dialogRef.current?.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [currentView, isOpen, mounted, step, stepIndex, pausedForModal, isMobileMenuOpen]);

  useEffect(() => {
    if (!isOpen || !step || pausedForModal) return;
    if (step.completeOn && step.completeOn !== "click") return;
    const handleTaskClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const completedAction = event.target.closest<HTMLElement>(
        "[data-guide-action], [data-guide]"
      );
      if (
        !completedAction ||
        completedAction.closest("[inert]") ||
        (completedAction.dataset.guideAction !== step.action &&
          !completedAction.dataset.guide?.split(/\s+/).includes(step.action))
      ) {
        return;
      }
      window.setTimeout(() => {
        if (isGuideOpenRef.current) completeStepRef.current();
      }, 0);
    };
    document.addEventListener("click", handleTaskClick, true);
    return () => document.removeEventListener("click", handleTaskClick, true);
  }, [isOpen, step, pausedForModal]);

  useEffect(() => {
    if (!isOpen || !step) return;
    if (step.completeOn === "view:excalidraw" && currentView === "excalidraw") {
      completeCurrentStep();
    }
  }, [currentView, isOpen, step]);

  useEffect(() => {
    if (!isOpen || !step || step.completeOn !== "workspace") return;
    if (activeWorkspaceAtStepRef.current.stepId !== step.id) {
      activeWorkspaceAtStepRef.current = { stepId: step.id, id: activeWorkspaceId };
    }
  }, [activeWorkspaceId, isOpen, step]);

  useEffect(() => {
    if (
      isOpen &&
      step?.completeOn === "workspace" &&
      activeWorkspaceId &&
      activeWorkspaceAtStepRef.current.stepId === step.id &&
      activeWorkspaceId !== activeWorkspaceAtStepRef.current.id
    ) {
      completeCurrentStep();
    }
  }, [activeWorkspaceId, isOpen, step]);

  useEffect(() => {
    if (isOpen && step?.completeOn === "lesson-open" && isLessonPanelOpen) {
      completeCurrentStep();
    }
  }, [isLessonPanelOpen, isOpen, step]);

  useEffect(() => {
    if (isOpen && step?.completeOn === "tutor-open" && isTutorOpen) {
      completeCurrentStep();
    }
  }, [isTutorOpen, isOpen, step]);

  useLayoutEffect(() => {
    if (!isOpen || !step || pausedForModal || modalOwnedStepActive) {
      targetRectRef.current = null;
      setTargetRect(null);
      setTargetMissing(false);
      return;
    }

    const updateTarget = () => {
      const target = findVisibleGuideTarget(step.target);
      setTargetMissing(Boolean(step.target) && !target);
      const nextRect = target?.getBoundingClientRect() ?? null;
      const previousRect = targetRectRef.current;
      if (
        nextRect?.left === previousRect?.left &&
        nextRect?.top === previousRect?.top &&
        nextRect?.width === previousRect?.width &&
        nextRect?.height === previousRect?.height
      ) {
        return;
      }
      targetRectRef.current = nextRect;
      setTargetRect(nextRect);
    };

    updateTarget();
    window.addEventListener("resize", updateTarget);
    window.addEventListener("scroll", updateTarget, true);
    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let observedTarget: Element | null = findVisibleGuideTarget(step.target);
    const syncObservedTarget = () => {
      const nextTarget = findVisibleGuideTarget(step.target);
      if (resizeObserver && nextTarget !== observedTarget) {
        if (observedTarget) resizeObserver.unobserve(observedTarget);
        if (nextTarget) resizeObserver.observe(nextTarget);
        observedTarget = nextTarget;
      }
      updateTarget();
    };
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(updateTarget);
      if (observedTarget) resizeObserver.observe(observedTarget);
    }
    if (typeof MutationObserver !== "undefined") {
      mutationObserver = new MutationObserver(syncObservedTarget);
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "hidden", "aria-hidden", "data-guide-target"],
      });
    }
    return () => {
      window.removeEventListener("resize", updateTarget);
      window.removeEventListener("scroll", updateTarget, true);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [currentView, isOpen, step, pausedForModal, isMobileMenuOpen, activeModal]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const isEditing =
        event.target instanceof Element &&
        Boolean(
          event.target.closest("input, textarea, select, [contenteditable='true']")
        );
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      } else if (
        step?.id === "shortcut" &&
        event.ctrlKey &&
        event.key === "\\" &&
        !isEditing
      ) {
        window.setTimeout(() => {
          if (isGuideOpenRef.current) completeStepRef.current();
        }, 0);
      } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && isEditing) {
        return;
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        navigateToStep(safeIndex - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        navigateToStep(safeIndex + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, safeIndex, step]);

  if (!mounted || !step) return null;

  const showSpotlight = Boolean(targetRect) && !pausedForModal && !modalOwnedStepActive;
  const placeGuideAtBottom =
    targetRect !== null && targetRect.top + targetRect.height / 2 < window.innerHeight / 2;
  const desktopPlacement = placeGuideAtBottom
    ? "bottom-[calc(env(safe-area-inset-bottom)+1rem)]"
    : "top-[calc(env(safe-area-inset-top)+1rem)]";
  const cardPositionClass = modalOwnedStepActive
    ? "left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] top-[calc(env(safe-area-inset-top)+0.5rem)] max-h-[min(42dvh,16rem)] shell:left-auto shell:right-4 shell:top-[calc(env(safe-area-inset-top)+0.75rem)] shell:w-[min(420px,calc(100vw-2rem))] shell:max-h-[min(44vh,24rem)]"
    : isMobile
      ? `left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] ${
          targetRect !== null && targetRect.top + targetRect.height / 2 > window.innerHeight / 2
            ? "top-[calc(env(safe-area-inset-top)+0.75rem)]"
            : "bottom-[calc(env(safe-area-inset-bottom)+0.75rem)]"
        } max-h-[min(52dvh,22rem)]`
      : `left-auto right-4 ${desktopPlacement} w-[min(420px,calc(100vw-2rem))] max-h-[min(44vh,24rem)]`;
  const taskText = isMobile && step.mobileTask ? step.mobileTask : step.task;

  const showMenuHint =
    isMobile &&
    !isMobileMenuOpen &&
    !pausedForModal &&
    targetMissing &&
    ["dashboard-tab", "curriculum-tab", "calendar-tab", "excalidraw-tab", "new-dag", "settings"].includes(
      step.target ?? ""
    );

  return (
    <div
      className="motion-presence fixed inset-0 z-[var(--z-guide)] pointer-events-none"
      data-motion="coachmark"
      data-presence={visible ? "visible" : "hidden"}
      aria-hidden={!isOpen}
      inert={!isOpen}
    >
      {showSpotlight && targetRect && (
        <div
          className="app-guide-spotlight motion-spotlight fixed rounded-card border-2 border-[var(--color-accent)]"
          style={{
            left: Math.max(2, targetRect.left - 6),
            top: Math.max(2, targetRect.top - 6),
            width: Math.min(window.innerWidth - Math.max(2, targetRect.left - 6) - 2, targetRect.width + 12),
            height: Math.min(window.innerHeight - Math.max(2, targetRect.top - 6) - 2, targetRect.height + 12),
          }}
          aria-hidden="true"
        />
      )}

      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="false"
        aria-label="App guide"
        aria-describedby="app-guide-task"
        data-motion="popover"
        tabIndex={-1}
        className={`motion-popover pointer-events-auto fixed ${cardPositionClass} overflow-y-auto rounded-modal border border-hairline bg-overlay p-3.5 font-sans text-ink-1 shadow-overlay shell:p-5`}
      >
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-3">
              <Compass className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <span>Guide</span>
              <span className="font-mono tabular-nums text-ink-3">
                · {safeIndex + 1}/{steps.length}
              </span>
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close guide"
          >
            <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </Button>
        </header>

        <div className="mt-2 hidden gap-1 shell:flex" aria-label="Guide progress">
          {steps.map((item, index) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateToStep(index)}
              aria-label={`Go to step ${index + 1}: ${item.title}`}
              aria-current={index === safeIndex ? "step" : undefined}
              className="group flex min-h-6 min-w-0 flex-1 items-center"
            >
              <span
                className={`h-[2px] w-full rounded-xs transition-colors ${
                  index === safeIndex
                    ? "bg-accent"
                    : index < safeIndex
                      ? "bg-[color-mix(in_srgb,var(--color-accent)_40%,transparent)]"
                      : "bg-hairline group-hover:bg-strong-line"
                }`}
              />
            </button>
          ))}
        </div>
        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-hairline shell:hidden" aria-hidden="true">
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-200"
            style={{ width: `${Math.round(((safeIndex + 1) / Math.max(1, steps.length)) * 100)}%` }}
          />
        </div>

        <h2
          aria-live="polite"
          className="mt-2 font-serif text-[20px] font-medium leading-tight tracking-[-0.015em] text-ink-1"
        >
          {step.title}
        </h2>
        <p id="app-guide-task" role="status" className="mt-1.5 text-[13px] leading-5 text-ink-2">
          {pausedForModal
            ? "Finish the open dialog, then this guide will continue here."
            : modalOwnedStepActive
              ? `${taskText} (Complete this in the open dialog.)`
              : taskText}
        </p>

        {targetMissing && !pausedForModal && (
          <div className="mt-3 rounded-card border border-hairline bg-well px-3 py-2 text-[12px] leading-5 text-ink-2">
            {showMenuHint ? (
              <div className="flex items-center justify-between gap-3">
                <span>This control is in the menu on mobile.</span>
                <Button variant="primary" size="sm" onClick={onOpenMobileMenu}>
                  Open menu
                </Button>
              </div>
            ) : (
              <span>
                Can’t find this control right now. You can skip this step or go back.
              </span>
            )}
          </div>
        )}

        {pausedForMobileMenu && !pausedForModal && (
          <div className="mt-3 rounded-card border border-hairline bg-well px-3 py-2 text-[12px] leading-5 text-ink-2">
            Pick an item from the menu, then the guide will continue.
          </div>
        )}

        <div className="mt-4 flex min-h-11 items-center justify-between gap-3 border-t border-hairline pt-3">
          <span id="app-guide-startup-label" className="text-[13px] text-ink-2">
            Show guide on startup
          </span>
          <ToggleSwitch
            checked={showOnStartup}
            onChange={onShowOnStartupChange}
            aria-labelledby="app-guide-startup-label"
          />
        </div>

        <footer className="mt-3 flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onComplete();
              onClose();
            }}
          >
            Skip guide
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="icon"
              onClick={() => navigateToStep(safeIndex - 1)}
              disabled={safeIndex === 0}
              aria-label="Previous step"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </Button>
            <Button variant="primary" size="sm" onClick={completeCurrentStep}>
              {safeIndex === steps.length - 1 ? "Finish" : "Next"}
              {safeIndex < steps.length - 1 && (
                <ArrowRight className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              )}
            </Button>
          </div>
        </footer>
      </section>
    </div>
  );
}





