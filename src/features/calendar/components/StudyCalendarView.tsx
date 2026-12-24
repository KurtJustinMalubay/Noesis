import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { toggleMiniAgendaWindow } from "../../../services/tauri/calendarIpc";
import { isAndroidApp } from "../../../utils/platform";
import { usePopupLayer } from "../../../hooks/usePopupLayer";
import { Dialog } from "../../../shared/ui/Dialog";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Info,
  Link2,
  LoaderCircle,
  Pencil,
  Pin,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  addIsoDays,
  differenceInIsoDays,
  getMonthGridDays,
  parseLocalIsoDate,
  toLocalIsoDate,
} from "../../../calendar/dateUtils";
import { ConfirmDeleteModal } from "../../../shared/layout/ConfirmDeleteModal";
import {
  buildExamPacingPlan,
  hasExistingExamPacingPlan,
} from "../../../utils/studyPlanActions";
import {
  CALENDAR_EVENT_TYPES,
  type CalendarEvent,
  type CalendarEventInput,
  type CalendarEventType,
  type CalendarQuizOption,
} from "../../../calendar/types";
import {
  bulkCreateCalendarEvents,
  deleteCalendarEvent,
  getCalendarEvents,
  getCalendarQuizOptions,
  toggleCalendarEvent,
  upsertCalendarEvent,
} from "../../../db/repositories/calendarRepo";

export interface StudyCalendarWorkspace {
  id: string;
  title: string;
  unmasteredCount: number;
}

export interface StudyCalendarViewProps {
  activeWorkspaces: StudyCalendarWorkspace[];
  onToast: (message: string) => void;
  onOpenWorkspace: (workspaceId: string) => void;
  onStartQuiz: (workspaceId: string, quizIdOrNodeId: string) => void;
}

const EVENT_LABELS: Record<CalendarEventType, string> = {
  exam: "Exam",
  deadline: "Deadline",
  quiz_due: "Quiz due",
  study_session: "Study session",
  todo: "To-do",
};

const EVENT_DOT_COLORS: Record<CalendarEventType, string> = {
  exam: "var(--color-accent)",
  deadline: "var(--color-warning)",
  quiz_due: "var(--color-muted)",
  study_session: "var(--color-success)",
  todo: "var(--color-border-strong)",
};

const WORKSPACE_FALLBACK_COLORS = [
  "var(--color-accent)",
  "var(--color-success)",
  "var(--color-warning)",
  "var(--color-muted)",
];

function eventToneStyle(type: CalendarEventType): CSSProperties {
  const color = EVENT_DOT_COLORS[type];
  return {
    color,
    borderColor: `color-mix(in srgb, ${color} 24%, var(--color-border))`,
    backgroundColor: `color-mix(in srgb, ${color} 10%, var(--color-panel))`,
  };
}

function eventFillStyle(type: CalendarEventType): CSSProperties {
  const color = EVENT_DOT_COLORS[type];
  return {
    backgroundColor: `color-mix(in srgb, ${color} 14%, var(--color-panel))`,
  };
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatMonth(date: Date): string {
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function formatLongDate(isoDate: string): string {
  return parseLocalIsoDate(isoDate).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime(value: string | null): string {
  if (!value) return "";
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function examCountdown(dueDate: string, today: string): string {
  const remaining = differenceInIsoDays(today, dueDate);
  if (remaining === 0) return "Today";
  if (remaining === 1) return "Tomorrow";
  if (remaining > 1) return `${remaining} days`;
  if (remaining === -1) return "1 day ago";
  return `${Math.abs(remaining)} days ago`;
}

function dateInputValue(value: string): string {
  return value || toLocalIsoDate(new Date());
}

function eventSort(a: CalendarEvent, b: CalendarEvent): number {
  const timeOrder = (a.dueTime ?? "99:99").localeCompare(b.dueTime ?? "99:99");
  return timeOrder || a.title.localeCompare(b.title);
}

export default function StudyCalendarView({
  activeWorkspaces,
  onToast,
  onOpenWorkspace,
  onStartQuiz,
}: StudyCalendarViewProps) {
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [selectedDate, setSelectedDate] = useState(() =>
    toLocalIsoDate(new Date())
  );
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [upcomingWindowEvents, setUpcomingWindowEvents] = useState<CalendarEvent[]>([]);
  const [quizOptions, setQuizOptions] = useState<CalendarQuizOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [pacingExamId, setPacingExamId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDate, setDraftDate] = useState("");
  const [draftTime, setDraftTime] = useState("");
  const [draftType, setDraftType] = useState<CalendarEventType>("study_session");
  const [draftWorkspaceId, setDraftWorkspaceId] = useState("");
  const [draftQuizId, setDraftQuizId] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [pendingDeleteEvent, setPendingDeleteEvent] = useState<CalendarEvent | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formType, setFormType] = useState<CalendarEventType>("study_session");
  const [formDate, setFormDate] = useState(() => toLocalIsoDate(new Date()));
  const [formTime, setFormTime] = useState("");
  const [formWorkspaceId, setFormWorkspaceId] = useState("");
  const [formQuizId, setFormQuizId] = useState("");
  const [formError, setFormError] = useState("");
  const [workspaceFilterId, setWorkspaceFilterId] = useState<string | null>(null);
  const [isMiniAgendaOpen, setIsMiniAgendaOpen] = useState(false);
  const [quickPopover, setQuickPopover] = useState<
    "type" | "time" | "workspace" | "quiz" | null
  >(null);
  const [isQuickAddFocused, setIsQuickAddFocused] = useState(false);
  const [isLegendOpen, setIsLegendOpen] = useState(false);
  const calendarGridRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const quickAddRef = useRef<HTMLDivElement>(null);
  const closeQuickPopover = useCallback(() => setQuickPopover(null), []);
  const closeLegend = useCallback(() => setIsLegendOpen(false), []);
  usePopupLayer(quickPopover !== null, closeQuickPopover);
  usePopupLayer(isLegendOpen, closeLegend);

  useEffect(() => {
    if (!isLegendOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && legendRef.current?.contains(target)) return;
      setIsLegendOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isLegendOpen]);

  useEffect(() => {
    if (quickPopover === null) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && quickAddRef.current?.contains(target)) return;
      setQuickPopover(null);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [quickPopover]);

  useEffect(() => {
    if (quickPopover === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      const trigger = quickAddRef.current?.querySelector<HTMLElement>(
        `[aria-controls="quick-popover-${quickPopover}"]`
      );
      setQuickPopover(null);
      trigger?.focus();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [quickPopover]);

  const allGridDays = useMemo(() => getMonthGridDays(month), [month]);
  const gridDays = useMemo(() => {
    const sixthRowStart = allGridDays[35];
    if (sixthRowStart && sixthRowStart.getMonth() !== month.getMonth()) {
      return allGridDays.slice(0, 35);
    }
    return allGridDays;
  }, [allGridDays, month]);
  const calendarRowCount = gridDays.length === 35 ? 5 : 6;
  const gridStart = toLocalIsoDate(gridDays[0]);
  const gridEnd = toLocalIsoDate(gridDays[gridDays.length - 1]);
  const today = toLocalIsoDate(new Date());

  const reloadEvents = useCallback(async () => {
    setIsLoading(true);
    try {
      const nextEvents = await getCalendarEvents(gridStart, gridEnd);
      setEvents(nextEvents);
      try {
        const horizonEnd = addIsoDays(today, 7);
        const windowStart = gridStart <= today ? gridStart : today;
        const windowEnd = gridEnd >= horizonEnd ? gridEnd : horizonEnd;
        // If our grid already covers the horizon, reuse; otherwise fetch the wider window.
        if (windowStart === gridStart && windowEnd === gridEnd) {
          setUpcomingWindowEvents(nextEvents);
        } else {
          const horizonEvents = await getCalendarEvents(windowStart, windowEnd);
          setUpcomingWindowEvents(horizonEvents);
        }
      } catch {
        // non-fatal: fall back to grid events
        setUpcomingWindowEvents(nextEvents);
      }
    } catch (error) {
      onToast(`Couldn't load calendar events: ${String(error)}`);
    } finally {
      setIsLoading(false);
    }
  }, [gridEnd, gridStart, onToast, today]);

  useEffect(() => {
    void reloadEvents();
  }, [reloadEvents]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    void listen("calendar:updated", () => {
      if (active) void reloadEvents();
    })
      .then((stopListening) => {
        if (active) unlisten = stopListening;
        else stopListening();
      })
      .catch((error: unknown) => {
        if (active) {
          onToast(`Couldn't load calendar updates: ${String(error)}`);
        }
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [onToast, reloadEvents]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    void listen<{ open?: boolean }>("mini-agenda:visibility", (event) => {
      if (!active) return;
      if (typeof event.payload?.open === "boolean") {
        setIsMiniAgendaOpen(event.payload.open);
      }
    })
      .then((stopListening) => {
        if (active) unlisten = stopListening;
        else stopListening();
      })
      .catch(() => {
        // Non-fatal: pin button state may be stale until next toggle.
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getCalendarQuizOptions()
      .then((options) => {
        if (active) setQuizOptions(options);
      })
      .catch((error: unknown) => {
        if (active) onToast(`Couldn't load quiz links: ${String(error)}`);
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const activeWorkspaceIds = useMemo(
    () => new Set(activeWorkspaces.map((workspace) => workspace.id)),
    [activeWorkspaces]
  );
  useEffect(() => {
    if (workspaceFilterId && !activeWorkspaceIds.has(workspaceFilterId)) {
      setWorkspaceFilterId(null);
    }
  }, [activeWorkspaceIds, workspaceFilterId]);
  const visibleEvents = useMemo(
    () =>
      events.filter(
        (event) =>
          (!event.workspaceId || activeWorkspaceIds.has(event.workspaceId)) &&
          (!workspaceFilterId || event.workspaceId === workspaceFilterId)
      ),
    [activeWorkspaceIds, events, workspaceFilterId]
  );
  const eventsByDate = useMemo(() => {
    const grouped = new Map<string, CalendarEvent[]>();
    for (const event of visibleEvents) {
      const dayEvents = grouped.get(event.dueDate) ?? [];
      dayEvents.push(event);
      grouped.set(event.dueDate, dayEvents);
    }
    grouped.forEach((dayEvents) => dayEvents.sort(eventSort));
    return grouped;
  }, [visibleEvents]);
  const selectedEvents = eventsByDate.get(selectedDate) ?? [];
  const workspaceColors = useMemo(() => {
    const colors = new Map<string, string>();
    for (const event of events) {
      if (event.workspaceId && event.workspaceColor) {
        colors.set(event.workspaceId, event.workspaceColor);
      }
    }
    [...activeWorkspaces]
      .sort((a, b) => a.id.localeCompare(b.id))
      .forEach((workspace, index) => {
        if (!colors.has(workspace.id)) {
          colors.set(
            workspace.id,
            WORKSPACE_FALLBACK_COLORS[index % WORKSPACE_FALLBACK_COLORS.length]
          );
        }
      });
    return colors;
  }, [activeWorkspaces, events]);

  const horizonEnd = addIsoDays(today, 7);
  const upcomingExams = upcomingWindowEvents
    .filter((event) => {
      if (event.eventType !== "exam" || event.isCompleted) return false;
      if (event.dueDate < today || event.dueDate > horizonEnd) return false;
      if (workspaceFilterId && event.workspaceId !== workspaceFilterId) return false;
      return true;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || eventSort(a, b));

  const moveMonth = (amount: number) => {
    setMonth((current) => {
      const next = new Date(current.getFullYear(), current.getMonth() + amount, 1);
      const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      const selected = parseLocalIsoDate(selectedDate);
      const day = Math.min(selected.getDate(), maxDay);
      const nextSelected = new Date(next.getFullYear(), next.getMonth(), day);
      const nextIso = toLocalIsoDate(nextSelected);
      setSelectedDate(nextIso);
      setFormDate(nextIso);
      return next;
    });
  };

  const selectDate = (date: Date) => {
    const value = toLocalIsoDate(date);
    setSelectedDate(value);
    setFormDate(value);
    setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  };

  const jumpToToday = () => {
    const now = new Date();
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    selectDate(now);
  };

  const startAdd = (targetDate = selectedDate, workspaceId = "") => {
    setFormTitle("");
    setFormNotes("");
    setFormType("study_session");
    setFormDate(targetDate);
    setFormTime("");
    setFormWorkspaceId(workspaceId);
    setFormQuizId("");
    setFormError("");
    setQuickPopover(null);
    setSelectedDate(targetDate);
    const parsed = parseLocalIsoDate(targetDate);
    setMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
    setIsAdding(true);
  };

  const handleCalendarGridKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>
  ) => {
    const target = event.target as HTMLElement;
    const currentDate = target
      .closest<HTMLButtonElement>("[data-calendar-date]")
      ?.dataset.calendarDate;
    if (!currentDate) return;

    if (event.key.toLowerCase() === "t") {
      event.preventDefault();
      jumpToToday();
      window.requestAnimationFrame(() => {
        calendarGridRef.current
          ?.querySelector<HTMLButtonElement>(`[data-calendar-date="${today}"]`)
          ?.focus();
      });
      return;
    }

    const dayOffsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const offset = dayOffsets[event.key];
    if (!offset) return;

    event.preventDefault();
    const nextDate = addIsoDays(currentDate, offset);
    selectDate(parseLocalIsoDate(nextDate));
    window.requestAnimationFrame(() => {
      calendarGridRef.current
        ?.querySelector<HTMLButtonElement>(
          `[data-calendar-date="${nextDate}"]`
        )
        ?.focus();
    });
  };

  const handleWorkspaceChange = (workspaceId: string) => {
    setFormWorkspaceId(workspaceId);
    if (formQuizId) {
      const selectedQuiz = quizOptions.find((option) => option.id === formQuizId);
      if (selectedQuiz?.workspaceId !== workspaceId) setFormQuizId("");
    }
  };

  const saveNewEvent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = formTitle.trim();
    if (!title) {
      setFormError("Add a short title to save this event.");
      return;
    }
    setIsSaving(true);
    setFormError("");
    const linkedQuiz = quizOptions.find((option) => option.id === formQuizId);
    const input: CalendarEventInput = {
      title,
      notes: formNotes.trim() || null,
      eventType: formType,
      dueDate: dateInputValue(formDate),
      dueTime: formTime || null,
      workspaceId: linkedQuiz?.workspaceId || formWorkspaceId || null,
      quizId: formQuizId || null,
    };
    try {
      await upsertCalendarEvent(input);
      setIsAdding(false);
      setFormTitle("");
      setFormNotes("");
      setFormType("study_session");
      setFormTime("");
      setFormWorkspaceId("");
      setFormQuizId("");
      setQuickPopover(null);
      setSelectedDate(input.dueDate);
      const parsed = parseLocalIsoDate(input.dueDate);
      setMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
      await reloadEvents();
      onToast("Event added.");
    } catch (error) {
      onToast(`Couldn't save event: ${String(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const toggleEvent = async (event: CalendarEvent) => {
    try {
      await toggleCalendarEvent(event.id);
      await reloadEvents();
    } catch (error) {
      onToast(`Couldn't update event: ${String(error)}`);
    }
  };

  const requestRemoveEvent = (event: CalendarEvent) => {
    setPendingDeleteEvent(event);
  };

  const confirmRemoveEvent = async () => {
    if (!pendingDeleteEvent) return;
    await deleteCalendarEvent(pendingDeleteEvent.id);
    setPendingDeleteEvent(null);
    await reloadEvents();
    onToast("Event removed.");
  };

  const beginEdit = (event: CalendarEvent) => {
    setEditingEventId(event.id);
    setDraftTitle(event.title);
    setDraftDate(event.dueDate);
    setDraftTime(event.dueTime ?? "");
    setDraftType(event.eventType);
    setDraftWorkspaceId(event.workspaceId ?? "");
    setDraftQuizId(event.quizId ?? "");
    setDraftNotes(event.notes ?? "");
  };

  const saveEdit = async (event: CalendarEvent) => {
    const title = draftTitle.trim();
    if (!title) {
      onToast("An event needs a title.");
      return;
    }
    const linkedQuiz = quizOptions.find((option) => option.id === draftQuizId);
    const input: CalendarEventInput = {
      id: event.id,
      title,
      notes: draftNotes.trim() || null,
      eventType: draftType,
      dueDate: dateInputValue(draftDate),
      dueTime: draftTime || null,
      workspaceId: linkedQuiz?.workspaceId || draftWorkspaceId || null,
      quizId: draftQuizId || null,
      isCompleted: event.isCompleted,
      source: event.source,
    };
    try {
      await upsertCalendarEvent(input);
      setEditingEventId(null);
      setSelectedDate(input.dueDate);
      const parsed = parseLocalIsoDate(input.dueDate);
      setMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
      await reloadEvents();
      onToast("Event updated.");
    } catch (error) {
      onToast(`Couldn't update event: ${String(error)}`);
    }
  };

  const pinMiniAgenda = async () => {
    try {
      const isOpen = await toggleMiniAgendaWindow();
      setIsMiniAgendaOpen(isOpen);
      void emit("mini-agenda:visibility", { open: isOpen }).catch(() => {});
    } catch (error) {
      onToast(`Couldn't toggle the mini agenda: ${String(error)}`);
    }
  };

  const createExamPacingPlan = async (
    exam: CalendarEvent,
    workspace: StudyCalendarWorkspace
  ) => {
    const plan = buildExamPacingPlan(exam, workspace, today);
    if (!plan) {
      const daysRemaining = differenceInIsoDays(today, exam.dueDate);
      if (daysRemaining <= 0) {
        onToast("No days remain before this exam.");
      } else {
        onToast(`${workspace.title} has no concepts left to plan.`);
      }
      return;
    }

    // Guard duplicates using the widest event window we have.
    const knownEvents = upcomingWindowEvents.length > 0 ? upcomingWindowEvents : events;
    if (hasExistingExamPacingPlan(knownEvents, exam, today)) {
      onToast("A study plan for this exam already exists.");
      return;
    }

    setPacingExamId(exam.id);
    try {
      await bulkCreateCalendarEvents(plan.sessions);
      await reloadEvents();
      onToast(
        `Created ${plan.sessions.length} study ${
          plan.sessions.length === 1 ? "session" : "sessions"
        } for ${exam.title} (${plan.conceptsPerDay} concepts per day).`
      );
    } catch (error) {
      onToast(`Couldn't create the exam study plan: ${String(error)}`);
    } finally {
      setPacingExamId(null);
    }
  };

  const chooseQuiz = (quizId: string) => {
    setFormQuizId(quizId);
    const selectedQuiz = quizOptions.find((option) => option.id === quizId);
    if (selectedQuiz) setFormWorkspaceId(selectedQuiz.workspaceId);
  };

  return (
    <main className="study-calendar-view h-full min-h-0 flex-1 overflow-y-auto bg-[var(--color-canvas)] px-4 py-4 text-[var(--color-ink)] shell:px-7 lg:px-9">
      <div className="mx-auto flex min-h-full max-w-[1500px] flex-col">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-serif text-xl font-semibold tracking-tight text-[var(--color-ink)] sm:text-2xl">
            Study calendar
          </h1>
          <div className="flex items-center gap-2">
            {!isAndroidApp() && (
              <button
                type="button"
                onClick={() => void pinMiniAgenda()}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 text-xs font-medium text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                title={isMiniAgendaOpen ? "Close mini agenda" : "Pin mini agenda"}
                aria-pressed={isMiniAgendaOpen}
              >
                <Pin size={15} strokeWidth={1.8} />
                <span className="hidden sm:inline">
                  {isMiniAgendaOpen ? "Unpin mini agenda" : "Pin mini agenda"}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => startAdd()}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--color-accent-button)] px-3.5 text-xs font-semibold text-[var(--color-accent-foreground)] transition-colors duration-150 hover:brightness-95"
            >
              <Plus size={16} />
              Add event
            </button>
          </div>
        </header>

        <div className="grid flex-1 items-stretch gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(340px,1fr)]">
          <div className="flex h-full min-w-0 flex-col gap-4">
          <section className="flex min-w-0 flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-3.5 shell:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2
                aria-live="polite"
                className="font-serif text-xl font-semibold text-[var(--color-ink)]"
              >
                {formatMonth(month)}
              </h2>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <div
                  ref={legendRef}
                  className="relative"
                  onMouseEnter={() => setIsLegendOpen(true)}
                  onMouseLeave={() => setIsLegendOpen(false)}
                >
                  <button
                    type="button"
                    onClick={() => setIsLegendOpen((open) => !open)}
                    aria-label="Event legend"
                    aria-expanded={isLegendOpen}
                    title="Event legend"
                    className="grid h-8 w-8 place-items-center rounded-md border border-[var(--color-border)] text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                  >
                    <Info size={14} />
                  </button>
                  {isLegendOpen && (
                    <div
                      role="tooltip"
                      className="absolute right-0 top-full z-30 mt-1.5 w-40 space-y-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-2.5 shadow-[0_8px_24px_color-mix(in_srgb,var(--color-ink)_10%,transparent)]"
                    >
                      {CALENDAR_EVENT_TYPES.map((type) => (
                        <div
                          key={type}
                          className="flex items-center gap-2 text-[11px] font-medium text-[var(--color-ink)]"
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: EVENT_DOT_COLORS[type] }}
                          />
                          <span>{EVENT_LABELS[type]}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={jumpToToday}
                  className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2.5 text-[10px] font-semibold text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => moveMonth(-1)}
                  aria-label="Previous month"
                  className="grid h-8 w-8 place-items-center rounded-md border border-[var(--color-border)] text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => moveMonth(1)}
                  aria-label="Next month"
                  className="grid h-8 w-8 place-items-center rounded-md border border-[var(--color-border)] text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                >
                  <ChevronRight size={16} />
                </button>
                {isLoading && (
                  <LoaderCircle
                    size={14}
                    className="animate-spin text-[var(--color-success)]"
                    aria-label="Loading calendar events"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-[var(--color-border)] pb-2">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="text-center text-[9px] font-semibold text-[var(--color-muted)] sm:text-[10px]"
                >
                  {day}
                </div>
              ))}
            </div>
            <div
              ref={calendarGridRef}
              role="group"
              aria-label={formatMonth(month)}
              onKeyDown={handleCalendarGridKeyDown}
              className={`grid grid-cols-7 ${
                calendarRowCount === 5 ? "grid-rows-5" : "grid-rows-6"
              }`}
            >
              {gridDays.map((date, dayIndex) => {
                const isoDate = toLocalIsoDate(date);
                const dateEvents = eventsByDate.get(isoDate) ?? [];
                const examEvent = dateEvents.find(
                  (event) => event.eventType === "exam" && !event.isCompleted
                );
                const inMonth = date.getMonth() === month.getMonth();
                const isSelected = isoDate === selectedDate;
                const isToday = isoDate === today;
                const isLastRow = dayIndex >= (calendarRowCount - 1) * 7;
                return (
                  <button
                    key={isoDate}
                    type="button"
                    data-calendar-date={isoDate}
                    onClick={() => selectDate(date)}
                    onDoubleClick={() => startAdd(isoDate)}
                    aria-label={`${formatLongDate(isoDate)}${dateEvents.length ? `, ${dateEvents.length} events` : ""}`}
                    aria-pressed={isSelected}
                    aria-current={isToday ? "date" : undefined}
                    className={`group relative flex min-h-[58px] min-w-0 flex-col items-center border-r border-[var(--color-border)] px-1 pb-1 pt-1 text-left transition-colors duration-150 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] [&:nth-child(7n)]:border-r-0 sm:min-h-[68px] sm:items-start sm:px-1.5 ${
                      isLastRow
                        ? ""
                        : "border-b border-[var(--color-border)]"
                    } ${
                      isSelected
                        ? "bg-[var(--color-selected)]/45"
                        : "hover:bg-[var(--color-hover)]/70"
                    } ${!inMonth ? "text-[var(--color-muted)] opacity-50" : "text-[var(--color-ink)]"}`}
                  >
                    <span
                      className={`grid h-6 min-w-6 place-items-center rounded-full px-1 text-[11px] font-semibold ${
                        isToday
                          ? "bg-[var(--color-success)] text-[var(--color-accent-foreground)]"
                          : isSelected
                            ? "ring-1 ring-[var(--color-border-strong)] text-[var(--color-ink)]"
                            : ""
                      }`}
                    >
                      {date.getDate()}
                    </span>
                    <span className="mt-1 flex w-full flex-col gap-0.5">
                      {dateEvents.slice(0, 2).map((event) => (
                        <span
                          key={event.id}
                          title={event.title}
                          className="flex min-w-0 items-center gap-1 rounded px-1 py-[1px] text-[var(--color-ink)]"
                          style={eventFillStyle(event.eventType)}
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: EVENT_DOT_COLORS[event.eventType] }}
                          />
                          <span className="hidden min-w-0 truncate text-[9px] font-medium leading-3 lg:block">
                            {event.title}
                          </span>
                        </span>
                      ))}
                      {dateEvents.length > 2 && (
                        <span className="truncate pl-1.5 text-[9px] font-medium leading-3 text-[var(--color-muted)]">
                          +{dateEvents.length - 2} more
                        </span>
                      )}
                    </span>
                    {examEvent && (
                      <span className="absolute right-1 top-1 hidden rounded-full bg-[color-mix(in_srgb,var(--color-accent)_12%,var(--color-panel))] px-1.5 py-0.5 text-[8px] font-semibold text-[var(--color-accent)] sm:block">
                        {examCountdown(examEvent.dueDate, today)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

            {activeWorkspaces.length > 0 && (
              <section className="flex-1 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-[var(--color-muted)]">
                    Study spaces
                  </p>
                  <button
                    type="button"
                    aria-pressed={!workspaceFilterId}
                    onClick={() => setWorkspaceFilterId(null)}
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors duration-150 ${
                      workspaceFilterId
                        ? "border-[var(--color-border)] bg-[var(--color-panel-subtle)] text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                        : "border-[var(--color-border-strong)] bg-[var(--color-selected)] text-[var(--color-ink)]"
                    }`}
                  >
                    All
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeWorkspaces.map((workspace) => {
                    const isActive = workspaceFilterId === workspace.id;
                    return (
                      <div
                        key={workspace.id}
                        className={`group flex max-w-full items-center rounded-full border transition-colors duration-150 ${
                          isActive
                            ? "border-[var(--color-border-strong)] bg-[var(--color-selected)]"
                            : "border-[var(--color-border)] bg-[var(--color-panel-subtle)] hover:bg-[var(--color-hover)]"
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={isActive}
                          onClick={() =>
                            setWorkspaceFilterId((current) =>
                              current === workspace.id ? null : workspace.id
                            )
                          }
                          className="inline-flex min-w-0 items-center gap-1.5 py-1 pl-2.5 pr-1 text-[10px] font-medium text-[var(--color-ink)]"
                          title={`Filter calendar by ${workspace.title}`}
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: workspaceColors.get(workspace.id),
                            }}
                          />
                          <span className="max-w-[180px] truncate">
                            {workspace.title}
                          </span>
                          <span className="shrink-0 text-[9px] text-[var(--color-muted)]">
                            {workspace.unmasteredCount}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Quick schedule for ${workspace.title}`}
                          title={`Quick schedule for ${workspace.title}`}
                          onClick={() => startAdd(selectedDate, workspace.id)}
                          className="mr-1 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[var(--color-muted)] opacity-100 transition-opacity duration-150 hover:bg-[var(--color-panel)] hover:text-[var(--color-ink)] sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {upcomingExams.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3.5">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-[11px] font-semibold text-[var(--color-muted)]">
                    Coming up
                  </p>
                  <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-muted)]">
                    {upcomingExams.length} {upcomingExams.length === 1 ? "exam" : "exams"}
                  </span>
                </div>
                <div className="-mx-3.5 space-y-0">
                  {upcomingExams.map((exam) => (
                    <div
                      key={exam.id}
                      className="flex items-center justify-between gap-3 rounded-none px-3.5 py-2 transition-colors duration-150 hover:bg-[var(--color-hover)]"
                    >
                      <button
                        type="button"
                        onClick={() => selectDate(parseLocalIsoDate(exam.dueDate))}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="block truncate text-xs font-semibold text-[var(--color-ink)]">
                          {exam.title}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-[var(--color-muted)]">
                          {exam.workspaceTitle ?? "General"} Â·{" "}
                          {parseLocalIsoDate(exam.dueDate).toLocaleDateString(
                            undefined,
                            { month: "short", day: "numeric" }
                          )}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className="rounded-full border px-2 py-0.5 text-[9px] font-semibold"
                          style={eventToneStyle("exam")}
                        >
                          {examCountdown(exam.dueDate, today)}
                        </span>
                        {exam.workspaceId &&
                          (() => {
                            const workspace = activeWorkspaces.find(
                              (item) => item.id === exam.workspaceId
                            );
                            if (!workspace) return null;
                            const daysRemaining = differenceInIsoDays(
                              today,
                              exam.dueDate
                            );
                            const conceptsPerDay =
                              daysRemaining > 0
                                ? Math.ceil(
                                    workspace.unmasteredCount / daysRemaining
                                  )
                                : 0;
                            const isDisabled =
                              daysRemaining <= 0 ||
                              conceptsPerDay <= 0 ||
                              pacingExamId === exam.id;
                            return (
                              <button
                                type="button"
                                disabled={isDisabled}
                                onClick={() =>
                                  void createExamPacingPlan(exam, workspace)
                                }
                                className="rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-1 text-[9px] font-semibold text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                                title={
                                  daysRemaining <= 0
                                    ? "No days remain before this exam"
                                    : conceptsPerDay <= 0
                                      ? "No concepts left to plan"
                                      : `${conceptsPerDay} concepts per day`
                                }
                              >
                                {pacingExamId === exam.id
                                  ? "Creatingâ€¦"
                                  : "Create study plan"}
                              </button>
                            );
                          })()}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          <aside className="flex h-full min-w-0 flex-col gap-4 lg:sticky lg:top-0">
            <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-3.5 shell:p-4">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <p className="text-[9px] font-semibold text-[var(--color-muted)]">
                    Your agenda
                  </p>
                  <h2 className="mt-0.5 font-serif text-lg font-semibold leading-tight text-[var(--color-ink)]">
                    {formatLongDate(selectedDate)}
                  </h2>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    aria-live="polite"
                    className="rounded-full bg-[var(--color-panel-subtle)] px-2 py-1 text-[10px] font-medium text-[var(--color-muted)]"
                  >
                    {selectedEvents.length}{" "}
                    {selectedEvents.length === 1 ? "event" : "events"}
                  </span>
                  <button
                    type="button"
                    onClick={() => startAdd(selectedDate)}
                    aria-label={`Add event on ${formatLongDate(selectedDate)}`}
                    title="Add event on this day"
                    className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--color-border)] text-[var(--color-muted)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>

              {selectedEvents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-3.5">
                  <p className="font-serif text-sm text-[var(--color-ink)]">
                    {workspaceFilterId
                      ? "No events for this study space."
                      : "Nothing scheduled yet."}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--color-muted)]">
                    Add a task or study block below.
                  </p>
                </div>
              ) : (
                <div className="min-h-0 flex-1 -mx-3.5 divide-y divide-[var(--color-border)] overflow-y-auto overflow-x-hidden px-0 shell:-mx-4">
                  {selectedEvents.map((event) => {
                    const isEditing = editingEventId === event.id;
                    const linkedWorkspace =
                      activeWorkspaces.find(
                        (workspace) => workspace.id === event.workspaceId
                      ) ?? null;
                    const rowAction =
                      !isEditing && event.quizId && event.workspaceId
                        ? () => onStartQuiz(event.workspaceId!, event.quizId!)
                        : !isEditing && linkedWorkspace
                          ? () => onOpenWorkspace(linkedWorkspace.id)
                          : undefined;
                    return (
                      <article
                        key={event.id}
                        className={`group min-w-0 rounded-none px-3.5 py-2.5 transition-colors duration-150 hover:bg-[var(--color-hover)]/50 shell:px-4 ${
                          event.isCompleted ? "opacity-60" : ""
                        }`}
                      >
                        {isEditing ? (
                          <div
                            className="space-y-2"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                e.preventDefault();
                                setEditingEventId(null);
                              }
                              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                                e.preventDefault();
                                void saveEdit(event);
                              }
                            }}
                          >
                            <input
                              autoFocus
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void saveEdit(event);
                                }
                              }}
                              aria-label="Event title"
                              className="h-9 w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-panel)] px-2.5 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="date"
                                value={dateInputValue(draftDate)}
                                onChange={(e) => setDraftDate(e.target.value)}
                                aria-label="Event date"
                                className="h-8 min-w-0 rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                              />
                              <input
                                type="time"
                                value={draftTime}
                                onChange={(e) => setDraftTime(e.target.value)}
                                aria-label="Event time"
                                className="h-8 min-w-0 rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                value={draftType}
                                onChange={(e) => setDraftType(e.target.value as CalendarEventType)}
                                aria-label="Event type"
                                className="h-8 min-w-0 rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                              >
                                {CALENDAR_EVENT_TYPES.map((type) => (
                                  <option key={type} value={type}>{EVENT_LABELS[type]}</option>
                                ))}
                              </select>
                              <select
                                value={draftWorkspaceId}
                                onChange={(e) => {
                                  const next = e.target.value;
                                  setDraftWorkspaceId(next);
                                  if (draftQuizId) {
                                    const q = quizOptions.find((o) => o.id === draftQuizId);
                                    if (q?.workspaceId !== next) setDraftQuizId("");
                                  }
                                }}
                                aria-label="Study space"
                                className="h-8 min-w-0 rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                              >
                                <option value="">No study space</option>
                                {activeWorkspaces.map((workspace) => (
                                  <option key={workspace.id} value={workspace.id}>{workspace.title}</option>
                                ))}
                              </select>
                            </div>
                            <select
                              value={draftQuizId}
                              onChange={(e) => {
                                const next = e.target.value;
                                setDraftQuizId(next);
                                const q = quizOptions.find((o) => o.id === next);
                                if (q) setDraftWorkspaceId(q.workspaceId);
                              }}
                              aria-label="Linked quiz"
                              className="h-8 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                            >
                              <option value="">No quiz linked</option>
                              {quizOptions
                                .filter((option) => !draftWorkspaceId || option.workspaceId === draftWorkspaceId)
                                .map((option) => (
                                  <option key={option.id} value={option.id}>
                                    {option.workspaceTitle} â€” {option.title}
                                  </option>
                                ))}
                            </select>
                            <textarea
                              value={draftNotes}
                              onChange={(e) => setDraftNotes(e.target.value)}
                              rows={2}
                              aria-label="Notes"
                              placeholder="Notes (optional)"
                              className="w-full resize-y rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1.5 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingEventId(null)}
                                className="h-8 rounded-md px-2.5 text-xs font-medium text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                                aria-label="Cancel editing"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void saveEdit(event)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--color-accent-button)] px-3 text-xs font-semibold text-[var(--color-accent-foreground)] hover:brightness-95"
                                aria-label="Save changes"
                              >
                                <Check size={14} />
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start gap-2.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void toggleEvent(event);
                              }}
                              aria-label={
                                event.isCompleted
                                  ? "Mark as not completed"
                                  : "Mark as completed"
                              }
                              className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border transition-colors duration-150 ${
                                event.isCompleted
                                  ? "border-[var(--color-success)] bg-[var(--color-success)] text-[var(--color-accent-foreground)]"
                                  : "border-[var(--color-border-strong)] text-transparent hover:border-[var(--color-success)]"
                              }`}
                            >
                              {event.isCompleted && <Check size={11} />}
                            </button>
                            <span
                              className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: EVENT_DOT_COLORS[event.eventType],
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[9px] font-semibold text-[var(--color-muted)]">
                                  {EVENT_LABELS[event.eventType]}
                                </span>
                                {event.eventType === "exam" && (
                                  <span className="text-[9px] font-semibold text-[var(--color-accent)]">
                                    Â· {examCountdown(event.dueDate, today)}
                                  </span>
                                )}
                              </div>
                              <h3
                                className={`mt-1 break-words text-[13px] font-semibold leading-snug text-[var(--color-ink)] ${
                                  event.isCompleted ? "line-through" : ""
                                }`}
                              >
                                {rowAction ? (
                                  <button
                                    type="button"
                                    onClick={rowAction}
                                    className="text-left hover:underline focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
                                    title={
                                      event.quizId
                                        ? "Open linked quiz"
                                        : "Open linked study space"
                                    }
                                  >
                                    {event.title}
                                  </button>
                                ) : (
                                  event.title
                                )}
                              </h3>
                              {(event.dueTime || event.workspaceTitle || event.quizTitle) && (
                                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--color-muted)]">
                                  {event.dueTime && (
                                    <span className="inline-flex items-center gap-1">
                                      <Clock3 size={11} />
                                      {formatTime(event.dueTime)}
                                    </span>
                                  )}
                                  {event.workspaceTitle && (
                                    <span className="truncate">
                                      {event.workspaceTitle}
                                    </span>
                                  )}
                                  {event.quizTitle && (
                                    <span className="inline-flex items-center gap-1 truncate">
                                      <Link2 size={11} />
                                      <span className="truncate">
                                        {event.quizTitle}
                                      </span>
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                            <div
                              className="flex shrink-0 items-center gap-0.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => beginEdit(event)}
                                aria-label="Edit event"
                                className="grid h-7 w-7 place-items-center rounded-md text-[var(--color-muted)] opacity-100 transition-opacity duration-150 hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => requestRemoveEvent(event)}
                                aria-label="Delete event"
                                className="grid h-7 w-7 place-items-center rounded-md text-[var(--color-muted)] opacity-100 transition-opacity duration-150 hover:bg-[var(--color-hover)] hover:text-[var(--color-accent)] sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                              >
                                <Trash2 size={13} />
                              </button>
                              {rowAction && (
                                <ChevronRight
                                  size={14}
                                  className="ml-0.5 text-[var(--color-muted)] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
              <div
                className="relative mt-3 border-t border-[var(--color-border)] pt-3"
                onFocusCapture={() => setIsQuickAddFocused(true)}
                onBlurCapture={(event) => {
                  const nextFocused = event.relatedTarget as Node | null;
                  if (
                    nextFocused &&
                    event.currentTarget.contains(nextFocused)
                  ) {
                    return;
                  }
                  setIsQuickAddFocused(false);
                }}
              >
                <form
                  onSubmit={(event) => void saveNewEvent(event)}
                  className="flex min-w-0 items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-1 focus-within:border-[var(--color-accent)]"
                >
                  <input
                    value={formTitle}
                    onChange={(event) => setFormTitle(event.target.value)}
                    maxLength={160}
                    placeholder="Add a task, study block, or deadlineâ€¦"
                    aria-label="Quick-add event title"
                    className="h-7 min-w-0 flex-1 bg-transparent px-2 text-xs text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)]"
                  />
                  <button
                    type="submit"
                    disabled={isSaving || !formTitle.trim()}
                    aria-label="Add calendar event"
                    title="Add event (Enter)"
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)] transition-colors duration-150 hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isSaving ? (
                      <LoaderCircle size={13} className="animate-spin" />
                    ) : (
                      <Plus size={14} />
                    )}
                  </button>
                </form>
                <div
                  ref={quickAddRef}
                  className={`flex flex-wrap gap-1.5 transition-all duration-200 ${
                    isQuickAddFocused ||
                    formTitle.trim().length > 0 ||
                    quickPopover !== null
                      ? "mt-2 max-h-24 opacity-100"
                      : "pointer-events-none max-h-0 overflow-hidden opacity-0"
                  }`}
                >
                  <div className="relative">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-controls="quick-popover-type"
                      aria-expanded={quickPopover === "type"}
                      onClick={() =>
                        setQuickPopover((current) =>
                          current === "type" ? null : "type"
                        )
                      }
                      className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[11px] font-medium text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                    >
                      Type Â· {EVENT_LABELS[formType]}
                      <ChevronDown size={11} />
                    </button>
                    {quickPopover === "type" && (
                      <div
                        id="quick-popover-type"
                        role="dialog"
                        aria-label="Choose event type"
                        className="absolute left-0 top-full z-30 mt-1.5 w-40 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-1 shadow-[0_8px_24px_color-mix(in_srgb,var(--color-ink)_10%,transparent)]"
                      >
                        {CALENDAR_EVENT_TYPES.map((type) => (
                          <button
                            key={type}
                            type="button"
                            onClick={() => {
                              setFormType(type);
                              setQuickPopover(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] text-[var(--color-ink)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: EVENT_DOT_COLORS[type] }}
                            />
                            {EVENT_LABELS[type]}
                            {formType === type && (
                              <Check size={12} className="ml-auto text-[var(--color-success)]" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-controls="quick-popover-time"
                      aria-expanded={quickPopover === "time"}
                      onClick={() =>
                        setQuickPopover((current) =>
                          current === "time" ? null : "time"
                        )
                      }
                      className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[11px] font-medium text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                    >
                      <Clock3 size={11} />
                      {formTime ? formatTime(formTime) : "Time"}
                    </button>
                    {quickPopover === "time" && (
                      <div
                        id="quick-popover-time"
                        role="dialog"
                        aria-label="Choose event time"
                        className="absolute left-0 top-full z-30 mt-1.5 flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-2 shadow-[0_8px_24px_color-mix(in_srgb,var(--color-ink)_10%,transparent)]"
                      >
                        <input
                          type="time"
                          value={formTime}
                          onChange={(event) => setFormTime(event.target.value)}
                          aria-label="Optional event time"
                          className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 text-[11px] text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                        />
                        {formTime && (
                          <button
                            type="button"
                            onClick={() => setFormTime("")}
                            aria-label="Clear event time"
                            className="rounded px-1 text-[10px] text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                          >
                            Clear
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setQuickPopover(null)}
                          aria-label="Done choosing time"
                          className="grid h-7 w-7 place-items-center rounded-md text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                        >
                          <Check size={13} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-controls="quick-popover-workspace"
                      aria-expanded={quickPopover === "workspace"}
                      onClick={() =>
                        setQuickPopover((current) =>
                          current === "workspace" ? null : "workspace"
                        )
                      }
                      className="inline-flex h-7 max-w-[150px] items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[11px] font-medium text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                    >
                      <span className="truncate">
                        {activeWorkspaces.find(
                          (workspace) => workspace.id === formWorkspaceId
                        )?.title ?? "Study space"}
                      </span>
                      <ChevronDown size={11} className="shrink-0" />
                    </button>
                    {quickPopover === "workspace" && (
                      <div
                        id="quick-popover-workspace"
                        role="dialog"
                        aria-label="Choose study space"
                        className="absolute left-0 top-full z-30 mt-1.5 max-h-52 w-56 overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-1 shadow-[0_8px_24px_color-mix(in_srgb,var(--color-ink)_10%,transparent)]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            handleWorkspaceChange("");
                            setQuickPopover(null);
                          }}
                          className="w-full rounded-md px-2 py-1.5 text-left text-[11px] text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                        >
                          No study space
                        </button>
                        {activeWorkspaces.map((workspace) => (
                          <button
                            key={workspace.id}
                            type="button"
                            onClick={() => {
                              handleWorkspaceChange(workspace.id);
                              setQuickPopover(null);
                            }}
                            className="w-full truncate rounded-md px-2 py-1.5 text-left text-[11px] text-[var(--color-ink)] hover:bg-[var(--color-hover)]"
                          >
                            {workspace.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-controls="quick-popover-quiz"
                      aria-expanded={quickPopover === "quiz"}
                      onClick={() =>
                        setQuickPopover((current) =>
                          current === "quiz" ? null : "quiz"
                        )
                      }
                      className="inline-flex h-7 max-w-[150px] items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[11px] font-medium text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
                    >
                      <span className="truncate">
                        {quizOptions.find((option) => option.id === formQuizId)
                          ?.title ?? "Quiz"}
                      </span>
                      <ChevronDown size={11} className="shrink-0" />
                    </button>
                    {quickPopover === "quiz" && (
                      <div
                        id="quick-popover-quiz"
                        role="dialog"
                        aria-label="Choose quiz"
                        className="absolute right-0 top-full z-30 mt-1.5 max-h-52 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-1 shadow-[0_8px_24px_color-mix(in_srgb,var(--color-ink)_10%,transparent)]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            chooseQuiz("");
                            setQuickPopover(null);
                          }}
                          className="w-full rounded-md px-2 py-1.5 text-left text-[11px] text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                        >
                          No quiz
                        </button>
                        {quizOptions
                          .filter(
                            (option) =>
                              !formWorkspaceId ||
                              option.workspaceId === formWorkspaceId
                          )
                          .map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              onClick={() => {
                                chooseQuiz(option.id);
                                setQuickPopover(null);
                              }}
                              className="w-full truncate rounded-md px-2 py-1.5 text-left text-[11px] text-[var(--color-ink)] hover:bg-[var(--color-hover)]"
                            >
                              {option.workspaceTitle} Â· {option.title}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
                {formError && (
                  <p role="alert" className="mt-2 text-[10px] text-[var(--color-accent)]">
                    {formError}
                  </p>
                )}
              </div>
            </section>

          </aside>
        </div>
      </div>

      {pendingDeleteEvent && (
        <ConfirmDeleteModal
          title="Delete calendar event?"
          itemName={pendingDeleteEvent.title}
          description="This will remove the event from your study calendar."
          deleteLabel="Delete event"
          onCancel={() => setPendingDeleteEvent(null)}
          onConfirm={confirmRemoveEvent}
          onError={(error) => onToast(`Couldn't remove event: ${String(error)}`)}
        />
      )}

      <Dialog
        open={isAdding}
        onClose={() => {
          if (!isSaving) {
            setIsAdding(false);
            setFormError("");
            setQuickPopover(null);
          }
        }}
        titleId="new-event-title"
        preventClose={isSaving}
        backdropClassName="bg-[color-mix(in_srgb,var(--color-ink)_35%,transparent)] backdrop-blur-[2px]"
        panelClassName="w-full max-w-[460px] rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5 shadow-[0_12px_36px_color-mix(in_srgb,var(--color-ink)_12%,transparent)]"
      >
        <form onSubmit={(event) => void saveNewEvent(event)}>
            <div className="mb-5 flex items-start justify-between">
              <div>
                <h2 id="new-event-title" className="mt-1 font-serif text-xl font-semibold text-[var(--color-ink)]">
                  New event
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSaving) {
                    setIsAdding(false);
                    setFormError("");
                    setQuickPopover(null);
                  }
                }}
                disabled={isSaving}
                aria-label="Close"
                className="grid h-8 w-8 place-items-center rounded-lg text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
              >
                <X size={17} />
              </button>
            </div>

            <label className="mb-3 block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--color-ink)]">
                Title
              </span>
              <input
                autoFocus
                value={formTitle}
                onChange={(event) => setFormTitle(event.target.value)}
                placeholder="e.g. Review cellular respiration"
                maxLength={180}
                className="h-10 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 text-sm text-[var(--color-ink)] outline-none transition-colors duration-150 placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
              />
            </label>

            <label className="mb-3 block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--color-ink)]">
                Notes <span className="font-normal text-[var(--color-muted)]">optional</span>
              </span>
              <textarea
                value={formNotes}
                onChange={(event) => setFormNotes(event.target.value)}
                rows={2}
                maxLength={1000}
                placeholder="Add context or a reminder"
                className="w-full resize-y rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-2 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
              />
            </label>

            <div className="mb-3 grid grid-cols-2 gap-3">
              <label>
                <span className="mb-1.5 block text-xs font-semibold text-[var(--color-ink)]">
                  Type
                </span>
                <span className="relative block">
                  <select
                    value={formType}
                    onChange={(event) =>
                      setFormType(event.target.value as CalendarEventType)
                    }
                    className="h-10 w-full appearance-none rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] pl-3 pr-8 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                  >
                    {CALENDAR_EVENT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {EVENT_LABELS[type]}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={14}
                    className="pointer-events-none absolute right-3 top-3 text-[var(--color-muted)]"
                  />
                </span>
              </label>
              <label>
                <span className="mb-1.5 block text-xs font-semibold text-[var(--color-ink)]">
                  Date
                </span>
                <input
                  type="date"
                  value={dateInputValue(formDate)}
                  onChange={(event) => setFormDate(event.target.value)}
                  className="h-10 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                />
              </label>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-3">
              <label>
                <span className="mb-1.5 block text-xs font-semibold text-[var(--color-ink)]">
                  Time <span className="font-normal text-[var(--color-muted)]">optional</span>
                </span>
                <input
                  type="time"
                  value={formTime}
                  onChange={(event) => setFormTime(event.target.value)}
                  className="h-10 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                />
              </label>
              <label>
                <span className="mb-1.5 block text-xs font-semibold text-[var(--color-ink)]">
                  Study space
                </span>
                <span className="relative block">
                  <select
                    value={formWorkspaceId}
                    onChange={(event) => handleWorkspaceChange(event.target.value)}
                    className="h-10 w-full appearance-none rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] pl-3 pr-8 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                  >
                    <option value="">No study space</option>
                    {activeWorkspaces.map((workspace) => (
                      <option key={workspace.id} value={workspace.id}>
                        {workspace.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={14}
                    className="pointer-events-none absolute right-3 top-3 text-[var(--color-muted)]"
                  />
                </span>
              </label>
            </div>

            <label className="mb-4 block">
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
                <Link2 size={13} />
                Link a quiz <span className="font-normal text-[var(--color-muted)]">optional</span>
              </span>
              <span className="relative block">
                <select
                  value={formQuizId}
                  onChange={(event) => chooseQuiz(event.target.value)}
                  className="h-10 w-full appearance-none rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] pl-3 pr-8 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                >
                  <option value="">No quiz linked</option>
                  {quizOptions
                    .filter(
                      (option) =>
                        !formWorkspaceId || option.workspaceId === formWorkspaceId
                    )
                    .map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.workspaceTitle} Â· {option.title}
                      </option>
                    ))}
                </select>
                <ChevronDown
                  size={14}
                  className="pointer-events-none absolute right-3 top-3 text-[var(--color-muted)]"
                />
              </span>
            </label>

            {formError && (
              <p role="alert" className="mb-3 text-xs font-medium text-[var(--color-accent)]">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-4">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  setIsAdding(false);
                  setFormError("");
                  setQuickPopover(null);
                }}
                className="h-9 rounded-lg px-3 text-sm font-medium text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--color-accent-button)] px-4 text-sm font-semibold text-[var(--color-accent-foreground)] transition-colors duration-150 hover:brightness-95 disabled:opacity-60"
              >
                {isSaving && <LoaderCircle size={14} className="animate-spin" />}
                Save event
              </button>
            </div>
          </form>
      </Dialog>
    </main>
  );
}





