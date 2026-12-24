import { useCallback, useEffect, useMemo, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow, Window } from "@tauri-apps/api/window";
import { CalendarDays, Check, ExternalLink, Plus, X } from "lucide-react";
import {
  bulkCreateCalendarEvents,
  getCalendarEvents,
  toggleCalendarEvent,
  upsertCalendarEvent,
} from "../../../db/repositories/calendarRepo";
import { hasExistingExamPacingPlan } from "../../../utils/studyPlanActions";
import { addIsoDays, differenceInIsoDays, toLocalIsoDate } from "../../../calendar/dateUtils";
import type { CalendarEvent, CalendarEventType } from "../../../calendar/types";

const QUICK_TYPES: Array<{ value: CalendarEventType; label: string }> = [
  { value: "todo", label: "To-do" },
  { value: "study_session", label: "Study" },
  { value: "exam", label: "Exam" },
  { value: "deadline", label: "Deadline" },
];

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
    <div className="flex items-start gap-2 border-b border-[var(--color-border)] py-2 last:border-b-0">
      <button
        type="button"
        aria-label={
          event.isCompleted
            ? `Mark ${event.title} incomplete`
            : `Mark ${event.title} complete`
        }
        onClick={() => onToggle(event)}
        className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border ${
          event.isCompleted
            ? "border-[var(--color-success)] bg-[var(--color-success)] text-white"
            : "border-[var(--color-border-strong)] text-transparent hover:border-[var(--color-success)]"
        }`}
      >
        {event.isCompleted && <Check className="h-3 w-3" />}
      </button>
      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-[12px] font-medium ${
            event.isCompleted
              ? "text-[var(--color-muted)] line-through"
              : "text-[var(--color-ink)]"
          }`}
        >
          {event.title}
        </p>
        <p className="mt-0.5 truncate text-[11px] text-[var(--color-muted)]">
          {event.dueTime ?? event.eventType.replace("_", " ")}
          {event.workspaceTitle ? ` · ${event.workspaceTitle}` : ""}
        </p>
      </div>
      {event.quizId && event.workspaceId && (
        <button
          type="button"
          onClick={() => onStartQuiz(event)}
          className="shrink-0 rounded px-1.5 py-1 text-[11px] font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]"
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
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || (a.dueTime ?? "").localeCompare(b.dueTime ?? ""))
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

  // Midnight auto-refresh (reschedules itself)
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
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
      await refreshEvents();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : String(toggleError));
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

  const sections = useMemo(
    () => [
      { key: "overdue", label: "Overdue", items: overdue, tone: "text-[var(--color-warning)]" },
      { key: "today", label: "Today", items: todays, tone: "text-[var(--color-accent)]" },
      { key: "tomorrow", label: "Tomorrow", items: tomorrows, tone: "text-[var(--color-muted)]" },
    ],
    [overdue, todays, tomorrows]
  );

  return (
    <main className="flex h-screen flex-col overflow-hidden bg-[var(--color-app-bg)] text-[var(--color-ink)]">
      <header
        data-tauri-drag-region
        className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2.5"
      >
        <div data-tauri-drag-region className="flex min-w-0 items-center gap-2">
          <CalendarDays className="h-4 w-4 shrink-0 text-[var(--color-accent)]" />
          <h1 className="truncate text-xs font-semibold">Study HUD</h1>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void openMain()}
            aria-label="Open Noesis"
            title="Open Noesis"
            className="grid h-7 w-7 place-items-center rounded-md text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void closeWindow()}
            aria-label="Close mini agenda"
            title="Close mini agenda"
            className="grid h-7 w-7 place-items-center rounded-md text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {error && (
          <p
            role="alert"
            className="mb-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-2 text-[11px] text-[var(--color-warning)]"
          >
            {error}
          </p>
        )}

        {nextExam && nextExamDays !== null && (
          <section className="mb-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-2.5">
            <p className="text-[11px] font-semibold text-[var(--color-muted)]">Next exam</p>
            <p className="mt-1 truncate text-[12px] font-medium text-[var(--color-ink)]" title={nextExam.title}>
              {nextExam.title}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--color-accent)]">
              {nextExamDays === 0 ? "Today" : nextExamDays === 1 ? "In 1 day" : `In ${nextExamDays} days`}
            </p>
            {nextExam.workspaceId && (
              <button
                type="button"
                onClick={() => void createStudyPlan(nextExam)}
                className="mt-2 w-full rounded-md border border-[var(--color-border)] px-2 py-1.5 text-[11px] font-semibold text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
              >
                Create study plan
              </button>
            )}
          </section>
        )}

        <section className="mb-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-2.5">
          <p className="mb-2 text-[11px] font-semibold text-[var(--color-muted)]">Quick capture</p>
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
              className="h-8 min-w-0 flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 text-[12px] text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
            />
            <button
              type="button"
              onClick={() => void submitQuickCapture()}
              disabled={isSaving || !quickTitle.trim()}
              aria-label="Add event"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)] disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {QUICK_TYPES.map((type) => (
              <button
                key={type.value}
                type="button"
                aria-pressed={quickType === type.value}
                onClick={() => setQuickType(type.value)}
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  quickType === type.value
                    ? "border-[var(--color-border-strong)] bg-[var(--color-selected)] text-[var(--color-ink)]"
                    : "border-[var(--color-border)] text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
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
              className="ml-auto h-6 w-[88px] rounded-md border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-1 text-[11px] text-[var(--color-ink)] outline-none"
            />
          </div>
        </section>

        {isLoading ? (
          <p className="py-6 text-center text-[11px] text-[var(--color-muted)]">Loading agenda…</p>
        ) : (
          <>
            {sections.map((section) => (
              <section key={section.key} className="mt-3 first:mt-0">
                <h2 className={`text-[11px] font-semibold ${section.tone}`}>{section.label}</h2>
                {section.items.length ? (
                  section.items.map((event) => (
                    <MiniEventRow
                      key={event.id}
                      event={event}
                      onToggle={(item) => void handleToggle(item)}
                      onStartQuiz={(item) => void startQuiz(item)}
                    />
                  ))
                ) : (
                  <p className="py-2 text-[11px] text-[var(--color-muted)]">
                    {section.key === "overdue"
                      ? "Nothing overdue."
                      : section.key === "today"
                        ? "No plans for today."
                        : "Nothing planned for tomorrow."}
                  </p>
                )}
              </section>
            ))}
          </>
        )}
      </div>
    </main>
  );
}





