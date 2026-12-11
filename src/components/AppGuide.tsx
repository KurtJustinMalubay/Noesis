import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useDelayedUnmount } from "./AnimatedPresence";

const STEPS = [
  {
    target: "dashboard-tab",
    action: "dashboard-tab",
    view: "dashboard",
    title: "Dashboard",
    task: "Tap the highlighted Dashboard button to see your study overview.",
  },
  {
    target: "appearance-choice",
    action: "appearance-choice",
    view: "graph",
    settingsSection: "canvas",
    title: "Appearance",
    task: "Choose an appearance option to preview it.",
  },
  {
    target: "settings-ai",
    action: "settings-ai",
    view: "graph",
    settingsSection: "ai",
    title: "AI setup",
    task: "Tap AI in Settings to explore provider options. Skip if you prefer to set it up later.",
  },
  {
    target: "new-dag",
    action: "create-space",
    view: "graph",
    title: "Study space",
    task: "Create or open a study space. The guide continues when you enter one.",
  },
  {
    target: "lesson-open",
    action: "lesson-open",
    view: "graph",
    title: "Open a lesson",
    task: "Tap an unlocked concept to open its lesson.",
  },
  {
    target: "curriculum-tab",
    action: "curriculum-tab",
    view: "curriculum",
    title: "Curriculum maps",
    task: "Tap Curriculum to browse or create a map.",
  },
  {
    target: "tutor",
    action: "tutor",
    view: "graph",
    title: "Tutor",
    task: "Open Tutor to see where you can ask questions and practice.",
  },
  {
    target: "calendar-tab",
    action: "calendar-tab",
    view: "calendar",
    feature: "calendar",
    title: "Study calendar",
    task: "Tap Calendar to plan study time and add events.",
  },
  {
    target: "excalidraw-tab",
    action: "excalidraw-tab",
    view: "graph",
    feature: "excalidraw",
    title: "Excalidraw",
    task: "Open Excalidraw from navigation to sketch alongside your study space.",
  },
  {
    target: null,
    action: "sidebar-shortcut",
    view: "graph",
    title: "One last shortcut",
    task: "Press Ctrl + \\ to show or hide the sidebar.",
  },
] as const;

interface AppGuideProps {
  isOpen: boolean;
  currentView:
    | "dashboard"
    | "graph"
    | "curriculum"
    | "excalidraw"
    | "calendar";
  onNavigate: (
    view: "dashboard" | "graph" | "curriculum" | "calendar"
  ) => void;
  onOpenSettingsSection: (section: SettingsTourSection) => void;
  onCloseSettings: () => void;
  studyCalendarEnabled: boolean;
  excalidrawEnabled: boolean;
  onClose: () => void;
  showOnStartup: boolean;
  onShowOnStartupChange: (show: boolean) => void;
  activeWorkspaceId: string | null;
}

export type SettingsTourSection = "canvas" | "ai";

function findVisibleGuideTarget(targetName: string | null): HTMLElement | null {
  if (!targetName) return null;
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>("[data-guide-action], [data-guide]")
  );
  const isVisible = (candidate: HTMLElement) => {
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
  };
  return (
    candidates.find(
      (candidate) =>
        candidate.dataset.guideAction === targetName && isVisible(candidate)
    ) ??
    candidates.find(
      (candidate) =>
        candidate.dataset.guide?.split(/\s+/).includes(targetName) &&
        isVisible(candidate)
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
}: AppGuideProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const targetRectRef = useRef<DOMRect | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const isGuideOpenRef = useRef(isOpen);
  isGuideOpenRef.current = isOpen;
  const onCloseRef = useRef(onClose);
  const activeWorkspaceAtStepRef = useRef<{
    stepIndex: number;
    id: string | null;
  }>({ stepIndex: -1, id: null });
  const completeStepRef = useRef<() => void>(() => {});
  const { mounted, visible } = useDelayedUnmount(isOpen, 170);
  const steps = STEPS.filter((item) => {
    if (!("feature" in item)) return true;
    return item.feature === "calendar"
      ? studyCalendarEnabled
      : excalidrawEnabled;
  });
  const step = steps[stepIndex] ?? steps[0];

  onCloseRef.current = onClose;

  const navigateToStep = (nextIndex: number) => {
    const boundedIndex = Math.max(0, Math.min(steps.length - 1, nextIndex));
    const previousStep = steps[stepIndex];
    const nextStep = steps[boundedIndex];
    setStepIndex(boundedIndex);
    onNavigate(nextStep.view);
    if ("settingsSection" in nextStep) {
      onOpenSettingsSection(nextStep.settingsSection);
    } else if ("settingsSection" in previousStep) {
      onCloseSettings();
    }
  };
  const completeCurrentStep = () => {
    if (stepIndex === steps.length - 1) {
      onClose();
      return;
    }
    navigateToStep(stepIndex + 1);
  };
  completeStepRef.current = completeCurrentStep;

  useEffect(() => {
    if (!isOpen) return;
    setStepIndex(0);
    onNavigate(steps[0].view);
  }, [isOpen, onNavigate, studyCalendarEnabled, excalidrawEnabled]);

  useEffect(() => {
    if (!isOpen || !mounted) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    return () => {
      const opener = previousFocus.current;
      if (opener?.isConnected && !opener.closest("[inert]")) {
        opener.focus();
      } else if (!isGuideOpenRef.current) {
        findVisibleGuideTarget("dashboard-tab")?.focus();
      }
    };
  }, [isOpen, mounted]);

  useEffect(() => {
    if (!isOpen || !mounted) return;
    const frameId = window.requestAnimationFrame(() => {
      const target = findVisibleGuideTarget(step.target);
      if (target) {
        target.focus({ preventScroll: true });
      } else {
        dialogRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [currentView, isOpen, mounted, step.target, stepIndex]);

  useEffect(() => {
    if (
      !isOpen ||
      step.action === "create-space" ||
      step.action === "excalidraw-tab"
    ) {
      return;
    }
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
  }, [isOpen, step.action, stepIndex]);

  useEffect(() => {
    if (
      isOpen &&
      step.action === "excalidraw-tab" &&
      currentView === "excalidraw"
    ) {
      completeCurrentStep();
    }
  }, [currentView, isOpen, step.action, stepIndex]);

  useEffect(() => {
    if (!isOpen || step.action !== "create-space") return;
    if (activeWorkspaceAtStepRef.current.stepIndex !== stepIndex) {
      activeWorkspaceAtStepRef.current = {
        stepIndex,
        id: activeWorkspaceId,
      };
    }
  }, [activeWorkspaceId, isOpen, step.action, stepIndex]);

  useEffect(() => {
    if (
      isOpen &&
      step.action === "create-space" &&
      activeWorkspaceId &&
      activeWorkspaceId !== activeWorkspaceAtStepRef.current.id
    ) {
      completeCurrentStep();
    }
  }, [activeWorkspaceId, isOpen, step.action, stepIndex]);

  useLayoutEffect(() => {
    if (!isOpen) {
      targetRectRef.current = null;
      setTargetRect(null);
      return;
    }

    const updateTarget = () => {
      const target = findVisibleGuideTarget(step.target);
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
    let frameId = 0;
    const trackTarget = () => {
      updateTarget();
      frameId = window.requestAnimationFrame(trackTarget);
    };
    frameId = window.requestAnimationFrame(trackTarget);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [currentView, isOpen, step.target]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const isEditing =
        event.target instanceof Element &&
        Boolean(
          event.target.closest(
            "input, textarea, select, [contenteditable='true']"
          )
        );
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      } else if (
        step.action === "sidebar-shortcut" &&
        event.ctrlKey &&
        event.key === "\\" &&
        !isEditing
      ) {
        window.setTimeout(() => {
          if (isGuideOpenRef.current) completeStepRef.current();
        }, 0);
      } else if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        isEditing
      ) {
        return;
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        navigateToStep(stepIndex - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        navigateToStep(stepIndex + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, onNavigate, stepIndex]);

  if (!mounted) return null;
  const placeGuideAtBottom =
    targetRect !== null &&
    targetRect.top + targetRect.height / 2 < window.innerHeight / 2;
  const guidePlacement = placeGuideAtBottom
    ? "bottom-[calc(env(safe-area-inset-bottom)+0.5rem)]"
    : "top-[calc(env(safe-area-inset-top)+0.5rem)]";

  return (
    <div
      className="motion-presence fixed inset-0 z-[70] pointer-events-none"
      data-motion="coachmark"
      data-presence={visible ? "visible" : "hidden"}
      aria-hidden={!isOpen}
      inert={!isOpen}
    >
      {targetRect && (
        <div
          className="app-guide-spotlight motion-spotlight fixed rounded-xl border-2 border-[var(--accent-primary)]"
          style={{
            left: targetRect.left - 5,
            top: targetRect.top - 5,
            width: targetRect.width + 10,
            height: targetRect.height + 10,
          }}
          aria-hidden="true"
        />
      )}
      <section
        ref={dialogRef}
        role="region"
        aria-label="Interactive app guide"
        data-motion="popover"
        tabIndex={-1}
        className={`motion-popover pointer-events-auto fixed left-2 right-2 ${guidePlacement} max-h-[min(46dvh,220px)] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 font-[var(--font-ui)] text-[var(--text-primary)] shadow-[0_16px_48px_rgba(0,0,0,0.28)] sm:left-auto sm:right-6 sm:max-h-[min(44vh,320px)] sm:w-[min(420px,calc(100vw-32px))] sm:p-5`}
      >
        <header className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium text-[var(--text-secondary)] sm:text-xs">
              Task {stepIndex + 1}/{steps.length}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            aria-label="Close guide"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <nav
          aria-label="Guide steps"
          className="app-guide-desktop-only mt-2 flex gap-1"
          role="group"
        >
          {steps.map((item, index) => (
            <button
              key={item.title}
              type="button"
              onClick={() => navigateToStep(index)}
              aria-label={`Go to task ${index + 1}: ${item.title}`}
              aria-current={index === stepIndex ? "step" : undefined}
              className="flex min-h-11 min-w-0 flex-1 items-center"
            >
              <span
                className={`h-1.5 w-full rounded-full transition-colors ${
                  index === stepIndex
                    ? "bg-[var(--accent-primary)]"
                    : "bg-[var(--border-subtle)] hover:bg-[var(--accent-soft)]"
                }`}
              />
            </button>
          ))}
        </nav>

        <h2
          aria-live="polite"
          className="mt-1 text-sm font-semibold tracking-tight sm:mt-2 sm:text-base"
        >
          {step.title}
        </h2>
        <p
          role="status"
          className="mt-1 line-clamp-2 text-xs leading-4 text-[var(--text-secondary)] sm:text-sm sm:leading-6"
        >
          {step.task}
        </p>

        <label className="app-guide-desktop-only mt-2 flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
          <span>Show guide on startup</span>
          <input
            type="checkbox"
            checked={showOnStartup}
            onChange={(event) => onShowOnStartupChange(event.target.checked)}
            className="h-4 w-4 accent-[var(--accent-primary)]"
          />
        </label>

        <footer className="app-guide-desktop-only mt-2 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-lg px-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            Skip guide
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigateToStep(stepIndex - 1)}
              disabled={stepIndex === 0}
              className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition hover:bg-[var(--accent-soft)] disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Previous task"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={completeCurrentStep}
              className="flex min-h-11 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--bg-surface)] transition hover:brightness-95"
            >
              {stepIndex === steps.length - 1 ? "Finish" : "Skip task"}
              {stepIndex < steps.length - 1 && (
                <ArrowRight className="h-3 w-3" />
              )}
            </button>
          </div>
        </footer>
        <footer className="app-guide-mobile-only hidden justify-end">
          <button
            type="button"
            onClick={completeCurrentStep}
            className="min-h-11 rounded-lg px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            Skip task
          </button>
        </footer>
      </section>
    </div>
  );
}
