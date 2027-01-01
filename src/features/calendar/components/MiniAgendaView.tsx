import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow, Window } from "@tauri-apps/api/window";
import { CalendarDays, Check, ExternalLink, Plus, RotateCcw, X } from "lucide-react";
import {
  bulkCreateCalendarEvents,
  getCalendarEvents,
  toggleCalendarEvent,
  upsertCalendarEvent,
} from "../../../db/repositories/calendarRepo";
import { hasExistingExamPacingPlan } from "../../../utils/studyPlanActions";
import { addIsoDays, differenceInIsoDays, toLocalIsoDate } from "../../../calendar/dateUtils";
import type { CalendarEvent, CalendarEventType } from "../../../calendar/types";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import {
  EVENT_DOT_COLORS,
  EVENT_LABELS,
  formatEventTime,
  isUrgentExam,
} from "../calendarDisplay";

const QUICK_TYPES: Array<{ value: CalendarEventType; label: string }> = [
  { value: "todo", label: "To-do" },
  { value: "study_session", label: "Study" },
  { value: "exam", label: "Exam" },
  { value: "deadline", label: "Deadline" },
];

const UNDO_DURATION_MS = 4000;

function MiniEventRow({
  event,
  onToggle,
  onStartQuiz,
}: {
  event: CalendarEvent;
  onToggle: (event: CalendarEvent) => void;
  onStartQuiz: (event: CalendarEvent) => void;
}) {
  return (
    <div className="flex items-start gap-2.5 py-2.5">
      <button
        type="button"
        aria-label={
          event.isCompleted
            ? `Mark ${event.title} incomplete`
            : `Mark ${event.title} complete`
        }
        onClick={() => onToggle(event)}
        className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-xs border transition-colors duration-[120ms] ${
          event.isCompleted
            ? "border-[var(--color-success)] bg-success text-accent-fg"
            : "border-strong-line text-transparent hover:border-[var(--color-success)]"
        }`}
      >
        {event.isCompleted && (
          <Check
            className="h-3 w-3"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: EVENT_DOT_COLORS[event.eventType] }}
            aria-hidden="true"
          />
          <p
            className={`truncate text-[13px] font-medium leading-snug ${
              event.isCompleted ? "text-ink-3 line-through" : "text-ink-1"
            }`}
          >
            {event.title}
          </p>
        </div>
        <p className="mt-0.5 truncate pl-3 text-[12px] text-ink-3">
          <span className={event.dueTime ? "font-mono tabular-nums" : undefined}>
            {event.dueTime ? formatEventTime(event.dueTime) : EVENT_LABELS[event.eventType]}
          </span>
          {event.workspaceTitle ? ` · ${event.workspaceTitle}` : ""}
        </p>
      </div>
      {event.quizId && event.workspaceId && (
        <button
          type="button"
          onClick={() => onStartQuiz(event)}
          className="shrink-0 rounded-control px-2 py-1 text-[12px] font-medium text-accent transition-colors hover:bg-accent-soft"
        >
          Quiz →
        </button>
      )}
    </div>
  );
}

export function MiniAgendaView() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [upcomingExams, setUpcomingExams] = useState<CalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickType, setQuickType] = useState<CalendarEventType>("todo");
  const [quickTime, setQuickTime] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [undoEvent, setUndoEvent] = useState<CalendarEvent | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const clearUndoTimer = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearUndoTimer();
  }, [clearUndoTimer]);

  const refreshEvents = useCallback(async () => {
    const today = toLocalIsoDate(new Date());
    try {
      const [loaded, examWindow] = await Promise.all([
        getCalendarEvents("0001-01-01", addIsoDays(today, 1)),
        getCalendarEvents(today, addIsoDays(today, 90)),
      ]);
      setEvents(loaded.filter((event) => !event.isCompleted));
      setUpcomingExams(
        examWindow
          .filter((e) => e.eventType === "exam" && !e.isCompleted && e.dueDate >= today)
          .sort(
            (a, b) =>
              a.dueDate.localeCompare(b.dueDate) ||
              (a.dueTime ?? "").localeCompare(b.dueTime ?? "")
          )
      );
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshEvents();
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void listen("calendar:updated", () => void refreshEvents())
      .then((dispose) => {
        if (cancelled) dispose();
        else unlisten = dispose;
      })
      .catch((listenError: unknown) =>
        setError(listenError instanceof Error ? listenError.message : String(listenError))
      );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [refreshEvents]);

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        1
      );
      const ms = Math.max(1000, nextMidnight.getTime() - now.getTime());
      timer = window.setTimeout(() => {
        void refreshEvents();
        schedule();
      }, ms);
    };
    schedule();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [refreshEvents]);

  const handleToggle = async (event: CalendarEvent) => {
    try {
      await toggleCalendarEvent(event.id);
      if (!event.isCompleted) {
        clearUndoTimer();
        setUndoEvent(event);
        undoTimerRef.current = window.setTimeout(() => {
          setUndoEvent(null);
          undoTimerRef.current = null;
        }, UNDO_DURATION_MS);
      }
      await refreshEvents();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : String(toggleError));
    }
  };

  const handleUndoComplete = async () => {
    if (!undoEvent) return;
    const target = undoEvent;
    clearUndoTimer();
    setUndoEvent(null);
    try {
      await toggleCalendarEvent(target.id);
      await refreshEvents();
    } catch (undoError) {
      setError(undoError instanceof Error ? undoError.message : String(undoError));
    }
  };

  const openMain = async () => {
    try {
      const mainWindow = await Window.getByLabel("main");
      if (!mainWindow) {
        setError("Can't open the main Noesis window.");
        return;
      }
      await mainWindow.show();
      await mainWindow.setFocus();
      setError(null);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : String(openError));
    }
  };

  const closeWindow = async () => {
    try {
      await emit("mini-agenda:visibility", { open: false }).catch(() => {});
      await getCurrentWindow().close();
    } catch (closeError) {
      setError(closeError instanceof Error ? closeError.message : String(closeError));
    }
  };

  const startQuiz = async (event: CalendarEvent) => {
    if (!event.quizId || !event.workspaceId) return;
    try {
      await emit("calendar:open-quiz", {
        workspaceId: event.workspaceId,
        nodeId: event.quizId,
      });
      await openMain();
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : String(startError));
    }
  };

  const submitQuickCapture = async () => {
    const title = quickTitle.trim();
    if (!title || isSaving) return;
    setIsSaving(true);
    try {
      const today = toLocalIsoDate(new Date());
      await upsertCalendarEvent({
        title,
        eventType: quickType,
        dueDate: today,
        dueTime: quickTime || null,
        notes: null,
        workspaceId: null,
        quizId: null,
      });
      setQuickTitle("");
      setQuickTime("");
      await refreshEvents();
      setError(null);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setIsSaving(false);
    }
  };

  const createStudyPlan = async (exam: CalendarEvent) => {
    try {
      const todayIso = toLocalIsoDate(new Date());
      const daysRemaining = differenceInIsoDays(todayIso, exam.dueDate);
      if (daysRemaining <= 0) {
        setError("No days remain before this exam.");
        return;
      }
      if (!exam.workspaceId) {
        setError("This exam is not linked to a study space.");
        return;
      }
      const known = await getCalendarEvents(todayIso, addIsoDays(exam.dueDate, -1));
      if (hasExistingExamPacingPlan(known, exam, todayIso)) {
        setError("A study plan for this exam already exists.");
        return;
      }
      const sessions = Array.from({ length: daysRemaining }, (_, index) => ({
        title: `Study for ${exam.title}`,
        notes: `Daily study session to prepare for "${exam.title}".`,
        eventType: "study_session" as const,
        dueDate: addIsoDays(todayIso, index),
        dueTime: null,
        workspaceId: exam.workspaceId,
      }));
      await bulkCreateCalendarEvents(sessions);
      await refreshEvents();
      setError(null);
    } catch (planError) {
      setError(planError instanceof Error ? planError.message : String(planError));
    }
  };

  const today = toLocalIsoDate(new Date());
  const tomorrow = addIsoDays(today, 1);
  const overdue = events.filter((event) => event.dueDate < today);
  const todays = events.filter((event) => event.dueDate === today);
  const tomorrows = events.filter((event) => event.dueDate === tomorrow);
  const nextExam = upcomingExams[0] ?? null;
  const nextExamDays = nextExam ? differenceInIsoDays(today, nextExam.dueDate) : null;
  const nextExamUrgent = nextExam ? isUrgentExam(nextExam.dueDate, today) : false;

  const visibleSections = useMemo(
    () =>
      [
        { key: "overdue", label: "Overdue", items: overdue, tone: "text-warning" },
        { key: "today", label: "Today", items: todays, tone: "text-ink-1" },
        { key: "tomorrow", label: "Tomorrow", items: tomorrows, tone: "text-ink-3" },
      ].filter((section) => section.items.length > 0),
    [overdue, todays, tomorrows]
  );

  return (
    <main className="flex h-screen flex-col overflow-hidden bg-canvas text-ink-1">
      <header
        data-tauri-drag-region
        className="flex items-center justify-between border-b border-hairline bg-overlay px-3 py-2"
      >
        <div data-tauri-drag-region className="flex min-w-0 items-center gap-2">
          <CalendarDays
            className="h-3.5 w-3.5 shrink-0 text-ink-2"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          <h1 className="truncate font-serif text-[14px] font-medium tracking-[-0.01em] text-ink-1">
            Study agenda
          </h1>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => void openMain()}
            aria-label="Open Noesis"
            title="Open Noesis"
            className="grid h-7 w-7 place-items-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
          >
            <ExternalLink
              className="h-3.5 w-3.5"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={() => void closeWindow()}
            aria-label="Close mini agenda"
            title="Close mini agenda"
            className="grid h-7 w-7 place-items-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
          >
            <X className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {error && (
          <p
            role="alert"
            className="mb-3 rounded-card border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-2.5 py-2 text-[12px] text-danger"
          >
            {error}
          </p>
        )}

        {nextExam && nextExamDays !== null && (
          <section className="mb-3 rounded-card border border-hairline bg-raised p-3 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    nextExamUrgent ? "bg-streak" : "bg-accent"
                  }`}
                  aria-hidden="true"
                />
                <p className="truncate text-[12px] font-medium text-ink-3">Next exam</p>
              </div>
              <p
                className={`shrink-0 font-mono text-[12px] font-medium tabular-nums ${
                  nextExamUrgent ? "text-streak" : "text-accent"
                }`}
              >
                {nextExamDays === 0 ? "Today" : nextExamDays === 1 ? "1d" : `${nextExamDays}d`}
              </p>
            </div>
            <p className="mt-1 truncate text-[13px] font-medium text-ink-1" title={nextExam.title}>
              {nextExam.title}
            </p>
            {nextExam.workspaceId && (
              <button
                type="button"
                onClick={() => void createStudyPlan(nextExam)}
                className="btn-tactile btn-tactile-secondary mt-2 h-7 w-full rounded-control px-2 text-[12px] font-medium"
              >
                Create study plan
              </button>
            )}
          </section>
        )}

        <section className="mb-3 border-b border-hairline pb-3">
          <div className="flex items-center gap-1.5">
            <input
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void submitQuickCapture();
                }
              }}
              placeholder="Add a task…"
              aria-label="Quick capture title"
              className="h-8 min-w-0 flex-1 rounded-control border border-hairline bg-well px-2.5 text-[12px] text-ink-1 outline-none placeholder:text-ink-3 focus:border-[var(--color-accent)]"
            />
            <button
              type="button"
              onClick={() => void submitQuickCapture()}
              disabled={isSaving || !quickTitle.trim()}
              aria-label="Add event"
              className="btn-tactile btn-tactile-primary grid h-8 w-8 shrink-0 place-items-center rounded-control disabled:opacity-40"
            >
              <Plus className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {QUICK_TYPES.map((type) => (
              <button
                key={type.value}
                type="button"
                aria-pressed={quickType === type.value}
                onClick={() => setQuickType(type.value)}
                className={`rounded-control border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  quickType === type.value
                    ? "border-strong-line bg-[var(--color-selected)] text-ink-1"
                    : "border-transparent text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
                }`}
              >
                {type.label}
              </button>
            ))}
            <input
              type="time"
              value={quickTime}
              onChange={(e) => setQuickTime(e.target.value)}
              aria-label="Optional time"
              className="ml-auto h-6 w-[88px] rounded-control border border-hairline bg-well px-1.5 font-mono text-[11px] tabular-nums text-ink-1 outline-none focus:border-[var(--color-accent)]"
            />
          </div>
        </section>

        {isLoading ? (
          <p className="py-6 text-center text-[12px] text-ink-3">Loading agenda…</p>
        ) : visibleSections.length === 0 ? (
          <div className="py-8 text-center">
            <p className="font-serif text-[15px] text-ink-1">All clear for today</p>
            <p className="mt-1 text-[12px] text-ink-3">
              Nothing scheduled right now.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {visibleSections.map((section) => (
              <section key={section.key}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <h2 className={`text-[12px] font-medium ${section.tone}`}>
                    {section.label}
                  </h2>
                  <span className="font-mono text-[11px] tabular-nums text-ink-3">
                    {section.items.length}
                  </span>
                </div>
                <div className="divide-y divide-hairline border-t border-hairline">
                  {section.items.map((event) => (
                    <MiniEventRow
                      key={event.id}
                      event={event}
                      onToggle={(item) => void handleToggle(item)}
                      onStartQuiz={(item) => void startQuiz(item)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {undoEvent && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 border-t border-hairline bg-overlay px-3 py-2 text-[12px] shadow-overlay"
        >
          <span className="min-w-0 truncate text-ink-2">
            Completed <span className="font-medium text-ink-1">{undoEvent.title}</span>
          </span>
          <button
            type="button"
            onClick={() => void handleUndoComplete()}
            className="inline-flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-[12px] font-medium text-accent transition-colors hover:bg-accent-soft"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            Undo
          </button>
        </div>
      )}
    </main>
  );
}
