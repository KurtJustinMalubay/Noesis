import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Compass, List, X } from "lucide-react";
import { useCalmMode } from "../../../lib/calmMode";
import { useIsMobileShell } from "../../../hooks/useIsMobileShell";
import { useDelayedUnmount } from "../../../shared/layout/AnimatedPresence";
import { Button } from "../../../shared/ui/Button";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ToggleSwitch } from "../../../shared/ui/ToggleSwitch";
import { scrollWithinContainer } from "../../../utils/scrollWithinContainer";

type GuideView = "dashboard" | "graph" | "curriculum" | "excalidraw" | "calendar";
type GuideNavView = "dashboard" | "graph" | "curriculum" | "calendar";
type GuideGroup = "core" | "tools" | "customize";

type GuideStep = {
  id: string;
  group: GuideGroup;
  target: string | null;
  action: string;
  view: GuideNavView;
  title: string;
  task: string;
  mobileTask?: string;
  tip?: string;
  feature?: "flashcards" | "calendar" | "excalidraw";
  settingsSection?: SettingsTourSection;
  expectedModal?: "settings" | "new_workspace";
  requiresWorkspace?: boolean;
  desktopOnly?: boolean;
  completeOn?: "click" | "workspace" | "view:excalidraw" | "lesson-open" | "tutor-open" | "manual";
};

const GROUP_LABELS: Record<GuideGroup, string> = {
  core: "Core Loop",
  tools: "Tools",
  customize: "Customize",
};

const GROUP_ORDER: readonly GuideGroup[] = ["core", "tools", "customize"];

const MOBILE_DRAWER_TARGETS = new Set([
  "dashboard-tab",
  "review-tab",
  "curriculum-tab",
  "calendar-tab",
  "excalidraw-tab",
  "vault",
  "new-dag",
  "settings",
]);

function buildSteps(calmMode: boolean): readonly GuideStep[] {
  return [
    {
      id: "home",
      group: "core",
      target: "dashboard-tab",
      action: "dashboard-tab",
      view: "dashboard",
      title: "Home & daily loop",
      task: "Open Home to see your next recommended step, Focus Sprints, and Daily Warm-Up.",
      tip: "Pick Quick 5, Focus 15, or Deep 30 to pace a study session.",
      completeOn: "click",
    },
    {
      id: "create-space",
      group: "core",
      target: "new-dag",
      action: "new-dag",
      view: "graph",
      expectedModal: "new_workspace",
      title: "Study spaces",
      task: "Create or open a study space. The guide continues automatically once you enter one.",
      tip: "Concepts unlock in prerequisite layers as you master earlier topics.",
      completeOn: "workspace",
    },
    {
      id: "path-map",
      group: "core",
      target: "path-map-toggle",
      action: "path-map-toggle",
      view: "graph",
      requiresWorkspace: true,
      title: "Syllabus & Graph views",
      task: "Follow concepts step-by-step in Syllabus (default), or switch to Graph for the zoomable map and Free Place editing.",
      tip: "Your view preference is saved automatically on this device.",
      completeOn: "click",
    },
    {
      id: "lesson",
      group: "core",
      target: "lesson-open",
      action: "lesson-open",
      view: "graph",
      requiresWorkspace: true,
      title: "Lessons & quizzes",
      task: "Tap an unlocked concept to read its AI lesson, append worked examples, listen aloud, or take adaptive quizzes.",
      tip: "Mastered concepts unlock downstream topics in your study space.",
      completeOn: "lesson-open",
    },
    {
      id: "tutor",
      group: "core",
      target: "tutor",
      action: "tutor",
      view: "graph",
      requiresWorkspace: true,
      title: "AI Tutor",
      task: "Open Tutor to ask questions anytime with context from your active concept and study material.",
      completeOn: "tutor-open",
    },
    {
      id: "review",
      group: "tools",
      target: "review-tab",
      action: "review-tab",
      view: "dashboard",
      feature: "flashcards",
      title: "Review queue",
      task: "Open Review to practice spaced-repetition flashcards scheduled by recall difficulty.",
      tip: "Press Space to flip cards during a review session.",
      completeOn: "click",
    },
    {
      id: "vault",
      group: "tools",
      target: "vault",
      action: "vault",
      view: "graph",
      title: "Document vault",
      task: "Open Document Vault to import local PDF, Markdown, or TXT notes and search them offline.",
      tip: "AI lessons and quizzes can ground in your vault notes first.",
      completeOn: "click",
    },
    {
      id: "learn",
      group: "tools",
      target: "curriculum-tab",
      action: "curriculum-tab",
      view: "curriculum",
      title: "Learn (Curricula)",
      task: "Open Learn to build multi-subject curriculum maps and connect study spaces together.",
      completeOn: "click",
    },
    {
      id: "calendar",
      group: "tools",
      target: "calendar-tab",
      action: "calendar-tab",
      view: "calendar",
      feature: "calendar",
      title: "Study calendar",
      task: "Open Calendar to plan study blocks and set study reminders.",
      completeOn: "click",
    },
    {
      id: "excalidraw",
      group: "tools",
      target: "excalidraw-tab",
      action: "excalidraw-tab",
      view: "graph",
      feature: "excalidraw",
      title: "Excalidraw boards",
      task: "Open Excalidraw to sketch visual boards linked to your study space or concept.",
      completeOn: "view:excalidraw",
    },
    {
      id: "folio",
      group: "customize",
      target: calmMode ? "settings" : "folio-trigger",
      action: calmMode ? "settings" : "folio-trigger",
      view: "dashboard",
      title: "Scholar's Folio & Calm Mode",
      task: calmMode
        ? "Calm Mode is active, hiding XP and streaks. Toggle it anytime in Settings to view Scholar's Folio and Atelier unlockables."
        : "Open your momentum ring to view Scholar's Folio—Ink, streaks, study heatmap, and unlockable Atelier themes and sound packs.",
      mobileTask: calmMode
        ? "Calm Mode is active, hiding XP and streaks. Toggle it anytime in Settings to view Scholar's Folio."
        : "Tap your streak chip to view Scholar's Folio—Ink, streaks, heatmap, and Atelier unlockables.",
      tip: "Calm Mode keeps spaced repetition active without XP or streak counters.",
      completeOn: "click",
    },
    {
      id: "settings",
      group: "customize",
      target: "settings",
      action: "settings",
      view: "graph",
      title: "Settings, AI & web research",
      task: "Open Settings to configure Gemini or local AI (Ollama / LM Studio), Grounded Web Research, archival themes, sound packs, and backups.",
      tip: "You can also jump directly into AI setup below.",
      completeOn: "click",
    },
    {
      id: "shortcuts",
      group: "customize",
      target: null,
      action: "sidebar-shortcut",
      view: "graph",
      desktopOnly: true,
      title: "Quick shortcuts",
      task: "Press Ctrl + \\ to show or hide the sidebar. Use Space on flashcards and ← / → to step through this guide.",
      completeOn: "manual",
    },
  ];
}

export type SettingsTourSection = "canvas" | "ai";

interface AppGuideProps {
  isOpen: boolean;
  currentView: GuideView;
  onNavigate: (view: "dashboard" | "graph" | "curriculum" | "calendar") => void;
  onOpenSettingsSection: (section: SettingsTourSection) => void;
  onCloseSettings: () => void;
  studyCalendarEnabled: boolean;
  excalidrawEnabled: boolean;
  flashcardsEnabled?: boolean;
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
  const actionMatches = candidates.filter(
    (candidate) =>
      candidate.dataset.guideAction === targetName && isElementVisible(candidate)
  );
  if (actionMatches.length > 0) {
    return (
      actionMatches.find((candidate) => Boolean(candidate.closest('[aria-current="step"]'))) ??
      actionMatches[0]
    );
  }
  return (
    candidates.find(
      (candidate) =>
        candidate.dataset.guide?.split(/\s+/).includes(targetName) &&
        isElementVisible(candidate)
    ) ?? null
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
  flashcardsEnabled = true,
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
  const isMobile = useIsMobileShell();
  const calmMode = useCalmMode();
  const [viewMode, setViewMode] = useState<"step" | "topics">("step");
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

  const steps = buildSteps(calmMode).filter((item) => {
    if (item.desktopOnly && isMobile) return false;
    if (!item.feature) return true;
    if (item.feature === "flashcards") return flashcardsEnabled;
    return item.feature === "calendar" ? studyCalendarEnabled : excalidrawEnabled;
  });
  const safeIndex = Math.max(0, Math.min(stepIndex, Math.max(0, steps.length - 1)));
  const step = steps[safeIndex] ?? steps[0];
  const isLastStep = safeIndex >= steps.length - 1;
  const pausedForModal =
    isBlockedByOverlay || (activeModal !== "none" && activeModal !== step?.expectedModal);
  const modalOwnedStepActive =
    !isBlockedByOverlay && activeModal !== "none" && activeModal === step?.expectedModal;
  const pausedForMobileMenu =
    isMobile &&
    isMobileMenuOpen &&
    Boolean(step?.target) &&
    MOBILE_DRAWER_TARGETS.has(step?.target ?? "");

  useEffect(() => {
    if (!isOpen) setViewMode("step");
  }, [isOpen]);

  useEffect(() => {
    if (safeIndex !== stepIndex && steps.length > 0) {
      onStepIndexChange(safeIndex);
    }
  }, [safeIndex, stepIndex, steps.length, onStepIndexChange]);

  const navigateToStep = (nextIndex: number) => {
    const boundedIndex = Math.max(0, Math.min(steps.length - 1, nextIndex));
    const previousStep = step;
    const nextStep = steps[boundedIndex];
    setViewMode("step");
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
    setViewMode("step");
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
    if (!isOpen || !mounted || !step || pausedForModal || viewMode === "topics") return;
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
  }, [currentView, isOpen, mounted, step, stepIndex, pausedForModal, isMobileMenuOpen, viewMode]);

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
    if (!isOpen || !step || pausedForModal || modalOwnedStepActive || viewMode === "topics") {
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
  }, [currentView, isOpen, step, pausedForModal, isMobileMenuOpen, activeModal, viewMode]);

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
        if (viewMode === "topics") {
          setViewMode("step");
        } else {
          onCloseRef.current();
        }
      } else if (
        step?.id === "shortcuts" &&
        event.ctrlKey &&
        event.key === "\\" &&
        !isEditing
      ) {
        window.setTimeout(() => {
          if (isGuideOpenRef.current) completeStepRef.current();
        }, 0);
      } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && isEditing) {
        return;
      } else if (event.key === "ArrowLeft" && viewMode === "step") {
        event.preventDefault();
        navigateToStep(safeIndex - 1);
      } else if (event.key === "ArrowRight" && viewMode === "step") {
        event.preventDefault();
        navigateToStep(safeIndex + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, safeIndex, step, viewMode]);

  if (!mounted || !step) return null;

  const showSpotlight =
    viewMode === "step" && Boolean(targetRect) && !pausedForModal && !modalOwnedStepActive;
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
        } max-h-[min(62dvh,28rem)]`
      : `left-auto right-4 ${desktopPlacement} w-[min(420px,calc(100vw-2rem))] max-h-[min(72vh,34rem)]`;
  const taskText = isMobile && step.mobileTask ? step.mobileTask : step.task;
  const needsWorkspaceRecovery = Boolean(step.requiresWorkspace && !activeWorkspaceId && !pausedForModal);
  const createSpaceIndex = steps.findIndex((item) => item.id === "create-space");

  const showMenuHint =
    isMobile &&
    !isMobileMenuOpen &&
    !pausedForModal &&
    !needsWorkspaceRecovery &&
    targetMissing &&
    MOBILE_DRAWER_TARGETS.has(step.target ?? "");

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
        aria-describedby={viewMode === "step" ? "app-guide-task" : undefined}
        data-motion="popover"
        tabIndex={-1}
        className={`motion-popover pointer-events-auto fixed ${cardPositionClass} overflow-y-auto rounded-modal border border-hairline bg-overlay p-3.5 font-sans text-ink-1 shadow-overlay shell:p-5`}
      >
        <header className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-3">
              <Compass className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <span>Guide</span>
              <span className="font-mono tabular-nums text-ink-3">
                · {safeIndex + 1}/{steps.length}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setViewMode((current) => (current === "step" ? "topics" : "step"))}
              aria-expanded={viewMode === "topics"}
            >
              <List className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <span>{viewMode === "topics" ? "Back" : "Topics"}</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close guide"
            >
              <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </Button>
          </div>
        </header>

        {viewMode === "topics" ? (
          <div className="mt-3 space-y-3">
            <h2 className="font-serif text-[19px] font-medium leading-tight tracking-[-0.015em] text-ink-1">
              Jump to a topic
            </h2>
            <div className="space-y-3">
              {GROUP_ORDER.map((group) => {
                const groupItems = steps
                  .map((item, idx) => ({ item, idx }))
                  .filter(({ item }) => item.group === group);
                if (groupItems.length === 0) return null;
                return (
                  <div key={group}>
                    <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-ink-3">
                      {GROUP_LABELS[group]}
                    </p>
                    <div className="space-y-0.5">
                      {groupItems.map(({ item, idx }) => {
                        const isActive = idx === safeIndex;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => navigateToStep(idx)}
                            className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left text-[13px] transition-colors shell:min-h-8 ${
                              isActive
                                ? "bg-[var(--color-selected)] font-medium text-ink-1"
                                : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-ink-3">
                                {String(idx + 1).padStart(2, "0")}
                              </span>
                              <span className="truncate">{item.title}</span>
                            </span>
                            {isActive && (
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex min-h-11 items-center justify-between gap-3 border-t border-hairline pt-3">
              <span id="app-guide-startup-label" className="text-[13px] text-ink-2">
                Show guide on startup
              </span>
              <ToggleSwitch
                checked={showOnStartup}
                onChange={onShowOnStartupChange}
                aria-labelledby="app-guide-startup-label"
              />
            </div>
          </div>
        ) : (
          <>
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
            {step.tip && !pausedForModal && (
              <p className="mt-1.5 text-[12px] leading-4 text-ink-3">{step.tip}</p>
            )}

            {step.id === "settings" && !pausedForModal && (
              <div className="mt-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenSettingsSection("ai")}
                >
                  Open AI setup
                </Button>
              </div>
            )}

            {needsWorkspaceRecovery ? (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-card border border-hairline bg-well px-3 py-2 text-[12px] leading-5 text-ink-2">
                <span>Open or create a study space first to spotlight this step.</span>
                {createSpaceIndex >= 0 && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => navigateToStep(createSpaceIndex)}
                  >
                    Study space
                  </Button>
                )}
              </div>
            ) : (
              targetMissing &&
              !pausedForModal && (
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
              )
            )}

            {pausedForMobileMenu && !pausedForModal && (
              <div className="mt-3 rounded-card border border-hairline bg-well px-3 py-2 text-[12px] leading-5 text-ink-2">
                Pick an item from the menu, then the guide will continue.
              </div>
            )}

            {isLastStep && (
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
            )}

            <footer className={`flex items-center justify-between gap-3 ${isLastStep ? "mt-3" : "mt-4 border-t border-hairline pt-3"}`}>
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
                  {isLastStep ? "Finish" : "Next"}
                  {!isLastStep && (
                    <ArrowRight className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  )}
                </Button>
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
