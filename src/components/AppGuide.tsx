import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useDelayedUnmount } from "./AnimatedPresence";

const STEPS = [
  {
    target: "dashboard-tab",
    view: "dashboard",
    title: "Start at the Dashboard",
    description:
      "The Dashboard brings your active study priorities into one place.",
    points: [
      "Continue Studying highlights concepts to revisit; archived study spaces stay out of active study.",
      "On compact screens, use the bottom navigation for Home, Curriculum, Study, and More; Plan appears when enabled. On wider screens, use the sidebar.",
    ],
  },
  {
    target: "settings-appearance",
    view: "graph",
    settingsSection: "canvas",
    title: "Personalize Noesis",
    description:
      "Choose your theme, font, and reading scale in Appearance & Themes.",
    points: [
      "Try a setting, then choose Save preferences to keep it. Cancel leaves your saved settings unchanged.",
      "On compact screens, use Back to return to the section list; settings content scrolls within its page.",
    ],
  },
  {
    target: "settings-ai",
    view: "graph",
    settingsSection: "ai",
    title: "Set up AI",
    description:
      "Choose a cloud provider or connect a local model in AI & Speed.",
    points: [
      "Use Test to verify the connection, then save. For local models, set the runtime context to match Noesis's configured limit.",
      "Saved credentials use platform secure storage. Cloud AI providers receive your prompt and relevant study context when you request AI help.",
    ],
  },
  {
    target: "new-dag",
    view: "graph",
    title: "Create a study space",
    description:
      "A study space is where you organize and study a subject.",
    points: [
      "Choose New study space → Generate with AI to build a learning map from a topic or your notes.",
      "Choose Start manually to make your own map. Add PDFs or notes in Document Vault.",
      "Choose Auto Layout to arrange topics for you, or Free Place to move them anywhere.",
      "Drag a topic’s bottom dot to another topic’s top dot to connect them. Select a line and choose Disconnect to remove it.",
      "Drag the canvas to pan; use the mouse wheel, zoom controls, or a two-finger pinch to zoom.",
      "In Free Place, double-click empty canvas to add a topic.",
      "On compact screens, open More to reach New study space and Document Vault.",
    ],
  },
  {
    target: "canvas",
    view: "graph",
    title: "Open a lesson",
    description:
      "Each topic has a lesson to help you learn about it.",
    points: [
      "Click a topic without a lock to open its lesson.",
      "Lessons, quizzes, and Tutor help you learn and check understanding.",
    ],
  },
  {
    target: "new-map",
    view: "curriculum",
    title: "Explore curriculum maps",
    description:
      "Choose Curriculum in the header to connect subjects and prerequisites across semesters or years.",
    points: [
      "Create a map from the sidebar for a semester, year, or full program.",
      "Add existing study spaces to subjects so each course keeps its own lessons and study data.",
      "Use Archive at the bottom of the sidebar to restore maps later.",
    ],
  },
  {
    target: "tutor",
    view: "graph",
    title: "Practice and get help",
    description:
      "Use the study tools when you want to check understanding or get unstuck.",
    points: [
      "Quizzes check understanding; passing can unlock later topics.",
      "Tutor offers guided hints or direct answers. Flashcards appear here when enabled.",
      "On Android, the composer moves above a docked keyboard; a floating keyboard leaves the layout in place.",
    ],
  },
  {
    target: "calendar-tab",
    view: "calendar",
    feature: "calendar",
    title: "Plan study time",
    description: "Use Study Calendar to turn deadlines into a manageable plan.",
    points: [
      "Add events from a date or use the inline quick-add controls.",
      "Filter by active study space or pin the Mini Agenda for quick access.",
      "Allow Noesis notifications in the app and operating-system settings to receive reminders; date-only events use 8:45 and 9:00 AM.",
      "Ask Tutor to create a draft with /plan; review it before adding events.",
    ],
  },
  {
    target: "excalidraw-tab",
    view: "graph",
    feature: "excalidraw",
    title: "Sketch and connect ideas",
    description: "Excalidraw gives you a visual canvas alongside your study space.",
    points: [
      "Open it from navigation. On compact screens, choose More to find Excalidraw; its sidebar contains your boards and drawing controls.",
      "Use the Lesson control to keep the current topic nearby while sketching.",
    ],
  },
  {
    target: "guide",
    view: "graph",
    title: "Quick shortcuts",
    description: "Use these keys to move around faster.",
    shortcuts: [
      ["F11", "Turn full screen on or off"],
      ["Ctrl + \\", "Show or hide the sidebar"],
      ["Delete / Backspace", "Remove a selected connection"],
      ["Esc", "Close the open window or panel"],
    ],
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
  flashcardsEnabled: boolean;
  studyCalendarEnabled: boolean;
  excalidrawEnabled: boolean;
  onClose: () => void;
  showOnStartup: boolean;
  onShowOnStartupChange: (show: boolean) => void;
}

export type SettingsTourSection = "canvas" | "ai";

function findVisibleGuideTarget(targetName: string): HTMLElement | null {
  return (
    Array.from(document.querySelectorAll<HTMLElement>("[data-guide]")).find(
      (candidate) => {
        if (!candidate.dataset.guide?.split(/\s+/).includes(targetName)) {
          return false;
        }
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
    ) ?? null
  );
}

export function AppGuide({
  isOpen,
  currentView,
  onNavigate,
  onOpenSettingsSection,
  onCloseSettings,
  flashcardsEnabled,
  studyCalendarEnabled,
  excalidrawEnabled,
  onClose,
  showOnStartup,
  onShowOnStartupChange,
}: AppGuideProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const targetRectRef = useRef<DOMRect | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const isGuideOpenRef = useRef(isOpen);
  isGuideOpenRef.current = isOpen;
  const onCloseRef = useRef(onClose);
  const { mounted, visible } = useDelayedUnmount(isOpen, 170);
  const steps = STEPS.filter((item) => {
    if (!("feature" in item)) return true;
    return item.feature === "calendar"
      ? studyCalendarEnabled
      : excalidrawEnabled;
  });
  const step = steps[stepIndex] ?? steps[0];
  const stepAdvanceOnView =
    "advanceOnView" in step ? step.advanceOnView : undefined;
  const visiblePoints =
    "points" in step
      ? step.points.filter(
          (point) =>
            flashcardsEnabled ||
            (!point.toLowerCase().includes("flashcard") &&
              !point.toLowerCase().includes("review queue"))
        )
      : [];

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
    dialogRef.current?.focus();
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
    if (isOpen && stepAdvanceOnView === currentView) {
      setStepIndex((current) =>
        current === stepIndex
          ? Math.min(steps.length - 1, current + 1)
          : current
      );
    }
  }, [currentView, isOpen, stepAdvanceOnView, stepIndex]);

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
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      } else if (event.key === "Tab") {
        const focusTargets = Array.from(
          dialogRef.current?.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          ) ?? []
        ).filter(
          (target) =>
            target.getClientRects().length > 0 &&
            window.getComputedStyle(target).visibility !== "hidden"
        );
        if (focusTargets.length === 0) {
          event.preventDefault();
          dialogRef.current?.focus();
          return;
        }
        const activeIndex = focusTargets.findIndex(
          (target) => target === document.activeElement
        );
        if (
          (event.shiftKey && activeIndex <= 0) ||
          (!event.shiftKey && activeIndex === focusTargets.length - 1)
        ) {
          event.preventDefault();
          focusTargets[event.shiftKey ? focusTargets.length - 1 : 0]?.focus();
        } else if (activeIndex < 0) {
          event.preventDefault();
          focusTargets[event.shiftKey ? focusTargets.length - 1 : 0]?.focus();
        }
      } else if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        event.target instanceof Element &&
        event.target.closest(
          "input, textarea, select, [contenteditable='true']"
        )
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
          className="motion-spotlight fixed rounded-xl border-2 border-[var(--accent-primary)]"
          style={{
            left: targetRect.left - 5,
            top: targetRect.top - 5,
            width: targetRect.width + 10,
            height: targetRect.height + 10,
            boxShadow: "0 0 0 9999px rgba(13, 22, 30, 0.48)",
          }}
          aria-hidden="true"
        />
      )}
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Noesis App Guide"
        data-motion="popover"
        tabIndex={-1}
        className={`motion-popover pointer-events-auto fixed left-4 right-4 ${
          placeGuideAtBottom ? "bottom-4" : "top-4"
        } max-h-[min(62dvh,520px)] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 font-[var(--font-ui)] text-[var(--text-primary)] shadow-[0_16px_48px_rgba(0,0,0,0.28)] sm:left-auto sm:right-6 sm:max-h-[min(82vh,760px)] sm:w-[min(520px,calc(100vw-32px))] sm:p-6`}
      >
        <header className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Step {stepIndex + 1} of {steps.length}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            aria-label="Close guide"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <nav
          aria-label="Guide steps"
          className="mt-4 flex gap-1.5"
          role="group"
        >
          {steps.map((item, index) => (
            <button
              key={item.title}
              type="button"
              onClick={() => navigateToStep(index)}
              aria-label={`Go to step ${index + 1}: ${item.title}`}
              aria-current={index === stepIndex ? "step" : undefined}
              className={`h-1.5 min-w-0 flex-1 rounded-full transition-colors ${
                index === stepIndex
                  ? "bg-[var(--accent-primary)]"
                  : "bg-[var(--border-subtle)] hover:bg-[var(--accent-soft)]"
              }`}
            />
          ))}
        </nav>

        <h2 className="mt-4 text-base font-semibold tracking-tight">
          {step.title}
        </h2>
        <p className="mt-1.5 text-sm leading-6 text-[var(--text-secondary)]">
          {step.description}
        </p>

        {"points" in step && (
          <ul className="mt-4 space-y-2.5">
            {visiblePoints.map((point) => (
              <li
                key={point}
                className="flex gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-sm leading-6 text-[var(--text-primary)]"
              >
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        )}

        {"shortcuts" in step && (
          <dl className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {step.shortcuts.map(([shortcut, action]) => (
              <div
                key={shortcut}
                className="min-w-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
              >
                <dt>
                  <kbd className="inline-flex max-w-full rounded-md border border-[var(--border-subtle)] bg-[var(--accent-soft)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                    {shortcut}
                  </kbd>
                </dt>
                <dd className="mt-1.5 text-xs leading-5 text-[var(--text-secondary)]">
                  {action}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs">
          <span>Show guide on startup</span>
          <input
            type="checkbox"
            checked={showOnStartup}
            onChange={(event) => onShowOnStartupChange(event.target.checked)}
            className="h-4 w-4 accent-[var(--accent-primary)]"
          />
        </label>

        <footer className="mt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
          >
            Close guide
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigateToStep(stepIndex - 1)}
              disabled={stepIndex === 0}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[var(--text-primary)] transition hover:bg-[var(--accent-soft)] disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Previous guide step"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                stepIndex === steps.length - 1
                  ? onClose()
                  : navigateToStep(stepIndex + 1)
              }
              className="flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-[11px] font-semibold text-[var(--bg-surface)] transition hover:brightness-95"
            >
              {stepIndex === steps.length - 1 ? "Done" : "Next"}
              {stepIndex < steps.length - 1 && (
                <ArrowRight className="h-3 w-3" />
              )}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
