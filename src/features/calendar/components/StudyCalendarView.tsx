import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { toggleMiniAgendaWindow } from "../../../services/tauri/calendarIpc";
import { isAndroidApp } from "../../../utils/platform";
import { usePopupLayer } from "../../../hooks/usePopupLayer";
import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ProgressBar } from "../../../shared/ui/ProgressBar";
import { ScreenSpacePopover } from "../../../shared/ui/ScreenSpacePopover";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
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
import {
  EVENT_DOT_COLORS,
  EVENT_LABELS,
  examCountdown,
  formatEventTime,
  formatLongDate,
  isUrgentExam,
} from "../calendarDisplay";

export interface StudyCalendarWorkspace {
  id: string;
  title: string;
  unmasteredCount: number;
  nodeCount?: number;
  masteredCount?: number;
}

export interface StudyCalendarViewProps {
  activeWorkspaces: StudyCalendarWorkspace[];
  onToast: (message: string) => void;
  onOpenWorkspace: (workspaceId: string) => void;
  onStartQuiz: (workspaceId: string, quizIdOrNodeId: string) => void;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const UPCOMING_EXAM_HORIZON_DAYS = 14;
const POPOVER_Z_INDEX = 40;

function formatMonth(date: Date): string {
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function formatShortToday(): string {
  return new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function dateInputValue(value: string): string {
  return value || toLocalIsoDate(new Date());
}

function eventSort(a: CalendarEvent, b: CalendarEvent): number {
  const timeOrder = (a.dueTime ?? "99:99").localeCompare(b.dueTime ?? "99:99");
  return timeOrder || a.title.localeCompare(b.title);
}

const INLINE_INPUT_CLASS =
  "min-h-11 w-full min-w-0 rounded-control border border-hairline bg-well px-2.5 text-[13px] text-ink-1 outline-none transition-colors focus:border-[var(--color-accent)] shell:min-h-8 shell:text-[12px]";

const INLINE_SELECT_CLASS =
  "min-h-11 w-full min-w-0 appearance-none rounded-control border border-hairline bg-well pl-2.5 pr-8 text-[13px] text-ink-1 outline-none transition-colors focus:border-[var(--color-accent)] shell:min-h-8 shell:text-[12px]";

const DIALOG_INPUT_CLASS =
  "min-h-11 w-full rounded-control border border-hairline bg-well px-3 text-[14px] text-ink-1 outline-none transition-colors placeholder:text-ink-3 focus:border-[var(--color-accent)] shell:h-10 shell:min-h-0";

const DIALOG_SELECT_CLASS =
  "min-h-11 w-full appearance-none rounded-control border border-hairline bg-well pl-3 pr-8 text-[14px] text-ink-1 outline-none focus:border-[var(--color-accent)] shell:h-10 shell:min-h-0";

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
  const [quickPopoverAnchor, setQuickPopoverAnchor] = useState<DOMRect | null>(null);
  const [isQuickAddFocused, setIsQuickAddFocused] = useState(false);

  const calendarGridRef = useRef<HTMLDivElement>(null);
  const typeTriggerRef = useRef<HTMLButtonElement>(null);
  const timeTriggerRef = useRef<HTMLButtonElement>(null);
  const workspaceTriggerRef = useRef<HTMLButtonElement>(null);
  const quizTriggerRef = useRef<HTMLButtonElement>(null);

  const closeQuickPopover = useCallback(() => {
    setQuickPopover(null);
    setQuickPopoverAnchor(null);
  }, []);
  usePopupLayer(quickPopover !== null, closeQuickPopover);

  const toggleQuickPopover = (
    name: "type" | "time" | "workspace" | "quiz",
    trigger: HTMLButtonElement | null
  ) => {
    if (quickPopover === name) {
      closeQuickPopover();
      return;
    }
    setQuickPopoverAnchor(trigger?.getBoundingClientRect() ?? null);
    setQuickPopover(name);
  };

  useEffect(() => {
    if (quickPopover === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      const triggerMap = {
        type: typeTriggerRef.current,
        time: timeTriggerRef.current,
        workspace: workspaceTriggerRef.current,
        quiz: quizTriggerRef.current,
      };
      const trigger = triggerMap[quickPopover];
      closeQuickPopover();
      trigger?.focus();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [closeQuickPopover, quickPopover]);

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
        const horizonEnd = addIsoDays(today, UPCOMING_EXAM_HORIZON_DAYS);
        const windowStart = gridStart <= today ? gridStart : today;
        const windowEnd = gridEnd >= horizonEnd ? gridEnd : horizonEnd;
        if (windowStart === gridStart && windowEnd === gridEnd) {
          setUpcomingWindowEvents(nextEvents);
        } else {
          const horizonEvents = await getCalendarEvents(windowStart, windowEnd);
          setUpcomingWindowEvents(horizonEvents);
        }
      } catch {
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
  const todayScheduledCount = useMemo(
    () =>
      upcomingWindowEvents.filter(
        (event) =>
          event.dueDate === today &&
          !event.isCompleted &&
          (!event.workspaceId || activeWorkspaceIds.has(event.workspaceId)) &&
          (!workspaceFilterId || event.workspaceId === workspaceFilterId)
      ).length,
    [activeWorkspaceIds, today, upcomingWindowEvents, workspaceFilterId]
  );

  const horizonEnd = addIsoDays(today, UPCOMING_EXAM_HORIZON_DAYS);
  const upcomingExams = useMemo(
    () =>
      upcomingWindowEvents
        .filter((event) => {
          if (event.eventType !== "exam" || event.isCompleted) return false;
          if (event.dueDate < today || event.dueDate > horizonEnd) return false;
          if (workspaceFilterId && event.workspaceId !== workspaceFilterId) return false;
          return true;
        })
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || eventSort(a, b)),
    [horizonEnd, today, upcomingWindowEvents, workspaceFilterId]
  );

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

  const startAdd = (
    targetDate = selectedDate,
    workspaceId = workspaceFilterId ?? "",
    prefillDraft = false
  ) => {
    if (!prefillDraft) {
      setFormTitle("");
      setFormNotes("");
      setFormType("study_session");
      setFormTime("");
      setFormWorkspaceId(workspaceId);
      setFormQuizId("");
    }
    setFormDate(targetDate);
    setFormError("");
    closeQuickPopover();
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
      closeQuickPopover();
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

  const popoverWidth = typeof window === "undefined" ? 240 : Math.min(240, window.innerWidth - 16);

  return (
    <main className="study-calendar-view h-full min-h-0 flex-1 overflow-y-auto bg-canvas px-4 py-5 text-ink-1 shell:px-7 shell:py-6 lg:px-9">
      <div className="mx-auto flex min-h-full max-w-[1440px] flex-col gap-5">
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-serif text-[26px] font-medium leading-tight tracking-[-0.025em] text-ink-1">
                Study calendar
              </h1>
              <p className="mt-1 text-[13px] text-ink-3">
                {formatShortToday()} ·{" "}
                <span className="font-mono tabular-nums text-ink-2">
                  {todayScheduledCount}
                </span>{" "}
                scheduled today
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!isAndroidApp() && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void pinMiniAgenda()}
                  title={isMiniAgendaOpen ? "Close mini agenda" : "Pin mini agenda"}
                  aria-pressed={isMiniAgendaOpen}
                >
                  <Pin className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {isMiniAgendaOpen ? "Unpin mini agenda" : "Pin mini agenda"}
                  </span>
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                onClick={() => startAdd(selectedDate, workspaceFilterId ?? "")}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Add event
              </Button>
            </div>
          </div>

          {activeWorkspaces.length > 0 && (
            <div className="-mx-4 overflow-x-auto px-4 pb-px shell:mx-0 shell:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div
                role="tablist"
                aria-label="Filter calendar by study space"
                className="flex min-w-full w-max items-center gap-5 border-b border-[color-mix(in_srgb,var(--border-hairline)_55%,transparent)] pr-4 shell:pr-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={workspaceFilterId === null}
                  onClick={() => setWorkspaceFilterId(null)}
                  className={`-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 pb-2 pt-1 text-[13px] font-medium whitespace-nowrap transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-9 ${
                    workspaceFilterId === null
                      ? "border-accent text-ink-1"
                      : "border-transparent text-ink-3 hover:text-ink-1"
                  }`}
                >
                  All spaces
                </button>
                {activeWorkspaces.map((workspace) => {
                  const isActive = workspaceFilterId === workspace.id;
                  return (
                    <button
                      key={workspace.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() =>
                        setWorkspaceFilterId((current) =>
                          current === workspace.id ? null : workspace.id
                        )
                      }
                      className={`-mb-px inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 pb-2 pt-1 text-[13px] font-medium whitespace-nowrap transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-9 ${
                        isActive
                          ? "border-accent text-ink-1"
                          : "border-transparent text-ink-3 hover:text-ink-1"
                      }`}
                    >
                      <span className="max-w-[180px] truncate">{workspace.title}</span>
                      {workspace.unmasteredCount > 0 && (
                        <span className="font-mono text-[11px] tabular-nums text-ink-3">
                          {workspace.unmasteredCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </header>

        {/* Mobile order: Month Grid (1) -> Day Agenda (2) -> Upcoming Exams (3)
            Desktop order: Left col = Month Grid + Upcoming Exams, Right col (sticky) = Day Agenda */}
        <div className="grid flex-1 items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(340px,1fr)]">
          {/* Month Grid */}
          <section className="order-1 flex min-w-0 flex-col rounded-card border border-hairline bg-raised p-4 shadow-card lg:col-start-1 lg:row-start-1">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
              <h2
                aria-live="polite"
                className="font-serif text-[20px] font-medium tracking-[-0.015em] text-ink-1"
              >
                {formatMonth(month)}
              </h2>
              <div className="flex items-center gap-1.5">
                {isLoading && (
                  <LoaderCircle
                    className="mr-1 h-3.5 w-3.5 animate-spin text-ink-3"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-label="Loading calendar events"
                  />
                )}
                <Button variant="secondary" size="sm" onClick={jumpToToday}>
                  Today
                </Button>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => moveMonth(-1)}
                  aria-label="Previous month"
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                </Button>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => moveMonth(1)}
                  aria-label="Next month"
                >
                  <ChevronRight className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-hairline pb-2">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="text-center text-[12px] font-medium text-ink-3"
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
                const urgentExam = examEvent ? isUrgentExam(examEvent.dueDate, today) : false;

                return (
                  <div
                    key={isoDate}
                    className={`group relative min-w-0 border-r border-hairline [&:nth-child(7n)]:border-r-0 ${
                      isLastRow ? "" : "border-b border-hairline"
                    } ${
                      isSelected
                        ? "bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--surface-raised))] before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-[2px] before:bg-accent"
                        : !inMonth
                          ? "bg-[color-mix(in_srgb,var(--surface-well)_45%,transparent)]"
                          : ""
                    }`}
                  >
                    <button
                      type="button"
                      data-calendar-date={isoDate}
                      onClick={() => selectDate(date)}
                      onDoubleClick={() => startAdd(isoDate)}
                      aria-label={`${formatLongDate(isoDate)}${
                        dateEvents.length ? `, ${dateEvents.length} events` : ""
                      }`}
                      aria-pressed={isSelected}
                      aria-current={isToday ? "date" : undefined}
                      className={`flex h-full min-h-[60px] w-full min-w-0 flex-col items-center px-1 pb-1.5 pt-1.5 text-left transition-colors duration-[120ms] hover:bg-[var(--color-hover)] focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--color-focus-ring)] sm:min-h-[78px] sm:items-start sm:px-2 ${
                        !inMonth ? "text-ink-4" : "text-ink-1"
                      }`}
                    >
                      <div className="flex w-full items-center justify-center gap-1 sm:justify-between">
                        <span
                          className={`grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1 font-mono text-[12px] tabular-nums transition-colors ${
                            isToday
                              ? isSelected
                                ? "bg-accent-btn font-semibold text-accent-fg"
                                : "bg-accent-soft font-semibold text-accent"
                              : isSelected
                                ? "font-semibold text-accent"
                                : "font-medium"
                          }`}
                        >
                          {date.getDate()}
                        </span>
                        {examEvent && (
                          <span
                            className={`hidden min-w-0 truncate font-mono text-[11px] font-medium tabular-nums sm:inline ${
                              urgentExam ? "text-streak" : "text-accent"
                            }`}
                          >
                            {examCountdown(examEvent.dueDate, today)}
                          </span>
                        )}
                      </div>
                      <span className="mt-1.5 flex w-full flex-row flex-wrap items-center justify-center gap-1 sm:flex-col sm:items-stretch sm:justify-start sm:gap-0.5">
                        {dateEvents.slice(0, 2).map((event) => (
                          <span
                            key={event.id}
                            title={event.title}
                            className={`flex min-w-0 items-center gap-1.5 py-0.5 ${
                              event.isCompleted
                                ? "text-ink-4 line-through opacity-55"
                                : "text-ink-2"
                            }`}
                          >
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: EVENT_DOT_COLORS[event.eventType] }}
                            />
                            <span className="hidden min-w-0 flex-1 truncate text-[11px] leading-tight sm:block">
                              {event.title}
                            </span>
                          </span>
                        ))}
                        {dateEvents.length > 2 && (
                          <span className="truncate font-mono text-[11px] leading-tight tabular-nums text-ink-3 sm:pl-3">
                            +{dateEvents.length - 2}
                          </span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={`Add event on ${formatLongDate(isoDate)}`}
                      title="Add event"
                      onClick={(e) => {
                        e.stopPropagation();
                        startAdd(isoDate);
                      }}
                      className="absolute right-1 top-1 hidden h-6 w-6 place-items-center rounded-control text-ink-3 opacity-0 transition-opacity hover:bg-[var(--color-hover)] hover:text-ink-1 group-hover:opacity-100 group-focus-within:opacity-100 sm:grid"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Inline legend footer strip */}
            <div
              aria-label="Event types legend"
              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-hairline pt-3 text-[12px] text-ink-3"
            >
              {CALENDAR_EVENT_TYPES.map((type) => (
                <span key={type} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: EVENT_DOT_COLORS[type] }}
                    aria-hidden="true"
                  />
                  {EVENT_LABELS[type]}
                </span>
              ))}
            </div>
          </section>

          {/* Day Agenda — directly below Month Grid on mobile (<lg), sticky right column on desktop (lg+) */}
          <aside className="order-2 flex min-w-0 flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:sticky lg:top-0">
            <section className="flex min-h-0 flex-1 flex-col rounded-card border border-hairline bg-raised p-4 shadow-card">
              <div className="mb-3 flex items-start justify-between gap-2 border-b border-hairline pb-3">
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-ink-3">Agenda</p>
                  <h2 className="mt-0.5 font-serif text-[20px] font-medium leading-tight tracking-[-0.015em] text-ink-1">
                    {formatLongDate(selectedDate)}
                  </h2>
                </div>
                <span
                  aria-live="polite"
                  className="shrink-0 font-mono text-[12px] tabular-nums text-ink-3"
                >
                  {selectedEvents.length}
                </span>
              </div>

              {selectedEvents.length === 0 ? (
                <div className="py-7">
                  <p className="font-serif text-[16px] text-ink-1">
                    {workspaceFilterId
                      ? "No events for this study space."
                      : "Nothing scheduled."}
                  </p>
                  <p className="mt-1 text-[13px] text-ink-3">
                    Add a task or study block below.
                  </p>
                </div>
              ) : (
                <div className="min-h-0 flex-1 divide-y divide-hairline overflow-y-auto overflow-x-hidden">
                  {selectedEvents.map((event) => {
                    const isEditing = editingEventId === event.id;
                    const linkedWorkspace =
                      activeWorkspaces.find(
                        (workspace) => workspace.id === event.workspaceId
                      ) ?? null;
                    const rowAction =
                      !isEditing && event.quizId && event.workspaceId
                        ? {
                            label: "Quiz",
                            onClick: () => onStartQuiz(event.workspaceId!, event.quizId!),
                          }
                        : !isEditing && linkedWorkspace
                          ? {
                              label: "Open",
                              onClick: () => onOpenWorkspace(linkedWorkspace.id),
                            }
                          : null;
                    const urgent =
                      event.eventType === "exam" &&
                      !event.isCompleted &&
                      isUrgentExam(event.dueDate, today);

                    return (
                      <article
                        key={event.id}
                        className={`group min-w-0 py-3 transition-colors duration-[120ms] ${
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
                              className="min-h-11 w-full rounded-control border border-strong-line bg-well px-2.5 text-[14px] text-ink-1 outline-none focus:border-[var(--color-accent)] shell:min-h-9"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="date"
                                value={dateInputValue(draftDate)}
                                onChange={(e) => setDraftDate(e.target.value)}
                                aria-label="Event date"
                                className={`${INLINE_INPUT_CLASS} font-mono`}
                              />
                              <input
                                type="time"
                                value={draftTime}
                                onChange={(e) => setDraftTime(e.target.value)}
                                aria-label="Event time"
                                className={`${INLINE_INPUT_CLASS} font-mono`}
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <span className="relative block">
                                <select
                                  value={draftType}
                                  onChange={(e) =>
                                    setDraftType(e.target.value as CalendarEventType)
                                  }
                                  aria-label="Event type"
                                  className={INLINE_SELECT_CLASS}
                                >
                                  {CALENDAR_EVENT_TYPES.map((type) => (
                                    <option key={type} value={type}>
                                      {EVENT_LABELS[type]}
                                    </option>
                                  ))}
                                </select>
                                <ChevronDown
                                  className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                                  strokeWidth={ICON_STROKE_WIDTH}
                                  aria-hidden="true"
                                />
                              </span>
                              <span className="relative block">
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
                                  className={INLINE_SELECT_CLASS}
                                >
                                  <option value="">No study space</option>
                                  {activeWorkspaces.map((workspace) => (
                                    <option key={workspace.id} value={workspace.id}>
                                      {workspace.title}
                                    </option>
                                  ))}
                                </select>
                                <ChevronDown
                                  className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                                  strokeWidth={ICON_STROKE_WIDTH}
                                  aria-hidden="true"
                                />
                              </span>
                            </div>
                            <span className="relative block">
                              <select
                                value={draftQuizId}
                                onChange={(e) => {
                                  const next = e.target.value;
                                  setDraftQuizId(next);
                                  const q = quizOptions.find((o) => o.id === next);
                                  if (q) setDraftWorkspaceId(q.workspaceId);
                                }}
                                aria-label="Linked quiz"
                                className={INLINE_SELECT_CLASS}
                              >
                                <option value="">No quiz linked</option>
                                {quizOptions
                                  .filter(
                                    (option) =>
                                      !draftWorkspaceId ||
                                      option.workspaceId === draftWorkspaceId
                                  )
                                  .map((option) => (
                                    <option key={option.id} value={option.id}>
                                      {option.workspaceTitle} — {option.title}
                                    </option>
                                  ))}
                              </select>
                              <ChevronDown
                                className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                                strokeWidth={ICON_STROKE_WIDTH}
                                aria-hidden="true"
                              />
                            </span>
                            <textarea
                              value={draftNotes}
                              onChange={(e) => setDraftNotes(e.target.value)}
                              rows={2}
                              aria-label="Notes"
                              placeholder="Notes (optional)"
                              className="min-h-11 w-full resize-y rounded-control border border-hairline bg-well px-2.5 py-2 text-[13px] text-ink-1 outline-none focus:border-[var(--color-accent)]"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditingEventId(null)}
                                aria-label="Cancel editing"
                              >
                                Cancel
                              </Button>
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => void saveEdit(event)}
                                aria-label="Save changes"
                              >
                                <Check
                                  className="h-3.5 w-3.5"
                                  strokeWidth={ICON_STROKE_WIDTH}
                                  aria-hidden="true"
                                />
                                Save
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start gap-2">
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
                              className="-ml-2 -my-2 grid min-h-11 min-w-11 shrink-0 place-items-center rounded-xs hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] shell:-ml-0.5 shell:-my-0.5 shell:min-h-6 shell:min-w-6"
                            >
                              <span
                                className={`grid h-4 w-4 place-items-center rounded-xs border transition-colors duration-[120ms] ${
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
                              </span>
                            </button>
                            <span
                              className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: EVENT_DOT_COLORS[event.eventType],
                              }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                                <span className="text-ink-3">
                                  {EVENT_LABELS[event.eventType]}
                                </span>
                                {event.eventType === "exam" && (
                                  <span
                                    className={`font-mono font-medium tabular-nums ${
                                      urgent ? "text-streak" : "text-accent"
                                    }`}
                                  >
                                    · {examCountdown(event.dueDate, today)}
                                  </span>
                                )}
                              </div>
                              <h3
                                className={`mt-0.5 break-words text-[14px] font-medium leading-snug text-ink-1 ${
                                  event.isCompleted ? "line-through" : ""
                                }`}
                              >
                                {event.title}
                              </h3>
                              {event.notes && (
                                <p className="mt-1 line-clamp-2 whitespace-pre-line break-words text-[12.5px] leading-relaxed text-ink-2">
                                  {event.notes}
                                </p>
                              )}
                              {(event.dueTime || event.workspaceTitle || event.quizTitle) && (
                                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-ink-3">
                                  {event.dueTime && (
                                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                      <Clock
                                        className="h-3 w-3"
                                        strokeWidth={ICON_STROKE_WIDTH}
                                        aria-hidden="true"
                                      />
                                      {formatEventTime(event.dueTime)}
                                    </span>
                                  )}
                                  {event.workspaceTitle && (
                                    <span className="truncate">{event.workspaceTitle}</span>
                                  )}
                                  {event.quizTitle && (
                                    <span className="inline-flex items-center gap-1 truncate">
                                      <Link2
                                        className="h-3 w-3"
                                        strokeWidth={ICON_STROKE_WIDTH}
                                        aria-hidden="true"
                                      />
                                      <span className="truncate">{event.quizTitle}</span>
                                    </span>
                                  )}
                                </div>
                              )}
                              {rowAction && (
                                <button
                                  type="button"
                                  onClick={rowAction.onClick}
                                  className="mt-2 inline-flex min-h-8 items-center gap-1 rounded-control bg-accent-soft px-2.5 py-1 text-[12px] font-medium text-accent transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
                                >
                                  {rowAction.label}
                                  <ArrowRight
                                    className="h-3 w-3"
                                    strokeWidth={ICON_STROKE_WIDTH}
                                    aria-hidden="true"
                                  />
                                </button>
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
                                className="grid min-h-11 min-w-11 place-items-center rounded-control text-ink-3 opacity-100 transition-opacity duration-[120ms] hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-7 shell:min-h-0 shell:w-7 shell:min-w-0 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                              >
                                <Pencil
                                  className="h-3.5 w-3.5"
                                  strokeWidth={ICON_STROKE_WIDTH}
                                  aria-hidden="true"
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDeleteEvent(event)}
                                aria-label="Delete event"
                                className="grid min-h-11 min-w-11 place-items-center rounded-control text-ink-3 opacity-100 transition-opacity duration-[120ms] hover:bg-[var(--color-danger-soft)] hover:text-danger shell:h-7 shell:min-h-0 shell:w-7 shell:min-w-0 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                              >
                                <Trash2
                                  className="h-3.5 w-3.5"
                                  strokeWidth={ICON_STROKE_WIDTH}
                                  aria-hidden="true"
                                />
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Quick-add bar with ScreenSpacePopover triggers */}
              <div
                className="relative mt-3 border-t border-hairline pt-3"
                onFocusCapture={() => setIsQuickAddFocused(true)}
                onBlurCapture={(event) => {
                  const nextFocused = event.relatedTarget as Node | null;
                  if (
                    quickPopover !== null ||
                    (nextFocused && event.currentTarget.contains(nextFocused))
                  ) {
                    return;
                  }
                  setIsQuickAddFocused(false);
                }}
              >
                <form
                  onSubmit={(event) => void saveNewEvent(event)}
                  className="flex min-w-0 items-center gap-1.5 rounded-control border border-hairline bg-well p-1 focus-within:border-[var(--color-accent)]"
                >
                  <input
                    value={formTitle}
                    onChange={(event) => setFormTitle(event.target.value)}
                    maxLength={160}
                    placeholder="Add a task, study block, or deadline…"
                    aria-label="Quick-add event title"
                    className="h-10 min-w-0 flex-1 bg-transparent px-2 text-[13px] text-ink-1 outline-none placeholder:text-ink-3 shell:h-7"
                  />
                  <button
                    type="submit"
                    disabled={isSaving || !formTitle.trim()}
                    aria-label="Add calendar event"
                    title="Add event (Enter)"
                    className="btn-tactile btn-tactile-primary grid h-10 w-10 shrink-0 place-items-center rounded-control disabled:opacity-40 shell:h-7 shell:w-7"
                  >
                    {isSaving ? (
                      <LoaderCircle
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    ) : (
                      <Plus
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </form>

                <div
                  className={`flex flex-wrap items-center gap-1.5 transition-all duration-200 ${
                    isQuickAddFocused ||
                    formTitle.trim().length > 0 ||
                    quickPopover !== null
                      ? "mt-2 max-h-40 opacity-100"
                      : "pointer-events-none max-h-0 overflow-hidden opacity-0"
                  }`}
                >
                  <button
                    ref={typeTriggerRef}
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={quickPopover === "type"}
                    onClick={() => toggleQuickPopover("type", typeTriggerRef.current)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-hairline bg-raised px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-7 shell:min-h-0"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: EVENT_DOT_COLORS[formType] }}
                      aria-hidden="true"
                    />
                    {EVENT_LABELS[formType]}
                    <ChevronDown className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  </button>

                  <button
                    ref={timeTriggerRef}
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={quickPopover === "time"}
                    onClick={() => toggleQuickPopover("time", timeTriggerRef.current)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-hairline bg-raised px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-7 shell:min-h-0"
                  >
                    <Clock className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    <span className={formTime ? "font-mono tabular-nums" : undefined}>
                      {formTime ? formatEventTime(formTime) : "Time"}
                    </span>
                  </button>

                  <button
                    ref={workspaceTriggerRef}
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={quickPopover === "workspace"}
                    onClick={() =>
                      toggleQuickPopover("workspace", workspaceTriggerRef.current)
                    }
                    className="inline-flex min-h-11 max-w-[150px] items-center gap-1.5 rounded-control border border-hairline bg-raised px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-7 shell:min-h-0"
                  >
                    <span className="truncate">
                      {activeWorkspaces.find(
                        (workspace) => workspace.id === formWorkspaceId
                      )?.title ?? "Study space"}
                    </span>
                    <ChevronDown
                      className="h-3 w-3 shrink-0"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    ref={quizTriggerRef}
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={quickPopover === "quiz"}
                    onClick={() => toggleQuickPopover("quiz", quizTriggerRef.current)}
                    className="inline-flex min-h-11 max-w-[150px] items-center gap-1.5 rounded-control border border-hairline bg-raised px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-7 shell:min-h-0"
                  >
                    <span className="truncate">
                      {quizOptions.find((option) => option.id === formQuizId)?.title ??
                        "Quiz"}
                    </span>
                    <ChevronDown
                      className="h-3 w-3 shrink-0"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => startAdd(selectedDate, formWorkspaceId, true)}
                    className="ml-auto inline-flex min-h-11 items-center rounded-control px-2 text-[12px] font-medium text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-7 shell:min-h-0"
                  >
                    More…
                  </button>
                </div>

                {formError && (
                  <p role="alert" className="mt-2 text-[12px] text-danger">
                    {formError}
                  </p>
                )}
              </div>
            </section>
          </aside>

          {/* Upcoming Exams (14-day horizon) — below Agenda on mobile (<lg), below Month Grid on desktop (lg+) */}
          {upcomingExams.length > 0 && (
            <section className="order-3 rounded-card border border-hairline bg-raised p-4 shadow-card lg:col-start-1 lg:row-start-2">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[13px] font-medium text-ink-1">
                    Upcoming exams
                  </h2>
                  <p className="text-[12px] text-ink-3">Next {UPCOMING_EXAM_HORIZON_DAYS} days</p>
                </div>
                <span className="font-mono text-[12px] tabular-nums text-ink-3">
                  {upcomingExams.length}
                </span>
              </div>
              <div className="divide-y divide-hairline border-t border-hairline">
                {upcomingExams.map((exam) => {
                  const urgent = isUrgentExam(exam.dueDate, today);
                  const workspace = exam.workspaceId
                    ? activeWorkspaces.find((item) => item.id === exam.workspaceId) ?? null
                    : null;
                  const daysRemaining = differenceInIsoDays(today, exam.dueDate);
                  const conceptsPerDay =
                    workspace && daysRemaining > 0
                      ? Math.ceil(workspace.unmasteredCount / daysRemaining)
                      : 0;
                  const hasMastery =
                    workspace &&
                    typeof workspace.nodeCount === "number" &&
                    workspace.nodeCount > 0;
                  const masteryPct =
                    hasMastery && workspace.nodeCount
                      ? Math.round(
                          ((workspace.masteredCount ?? 0) / workspace.nodeCount) * 100
                        )
                      : 0;
                  const isPlanDisabled =
                    !workspace ||
                    daysRemaining <= 0 ||
                    conceptsPerDay <= 0 ||
                    pacingExamId === exam.id;

                  return (
                    <div
                      key={exam.id}
                      className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <button
                        type="button"
                        onClick={() => selectDate(parseLocalIsoDate(exam.dueDate))}
                        className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-control text-left transition-colors hover:bg-[var(--color-hover)]/60"
                      >
                        <div className="flex items-start gap-2">
                          <span
                            className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                              urgent ? "bg-streak" : "bg-accent"
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-medium text-ink-1">
                              {exam.title}
                            </span>
                            <span className="mt-0.5 block text-[12px] text-ink-3">
                              {exam.workspaceTitle ?? "General"} ·{" "}
                              {parseLocalIsoDate(exam.dueDate).toLocaleDateString(
                                undefined,
                                { month: "short", day: "numeric" }
                              )}
                              {conceptsPerDay > 0 && ` · ${conceptsPerDay}/day pace`}
                            </span>
                          </div>
                        </div>
                        {hasMastery && workspace.nodeCount && (
                          <div className="flex items-center gap-2 pl-3.5">
                            <div className="w-24 max-w-full">
                              <ProgressBar
                                value={workspace.masteredCount ?? 0}
                                max={workspace.nodeCount}
                                size="sm"
                                tone={masteryPct >= 80 ? "success" : "accent"}
                                ariaLabel={`${workspace.title} mastery`}
                              />
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-ink-3">
                              {masteryPct}% ready
                            </span>
                          </div>
                        )}
                      </button>
                      <div className="flex shrink-0 items-center gap-3 pl-3.5 sm:pl-0">
                        <span
                          className={`font-mono text-[12px] font-medium tabular-nums ${
                            urgent ? "text-streak" : "text-accent"
                          }`}
                        >
                          {examCountdown(exam.dueDate, today)}
                        </span>
                        {workspace && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={isPlanDisabled}
                            onClick={() => void createExamPacingPlan(exam, workspace)}
                            title={
                              daysRemaining <= 0
                                ? "No days remain before this exam"
                                : conceptsPerDay <= 0
                                  ? "No concepts left to plan"
                                  : `${conceptsPerDay} concepts per day`
                            }
                          >
                            {pacingExamId === exam.id
                              ? "Creating…"
                              : "Create study plan"}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Collision-aware quick-add popovers */}
      <ScreenSpacePopover
        open={quickPopover === "type"}
        anchorRect={quickPopoverAnchor}
        onClose={closeQuickPopover}
        zIndex={POPOVER_Z_INDEX}
        width={Math.min(180, popoverWidth)}
        role="dialog"
        excludeRefs={[typeTriggerRef]}
        className="max-w-[calc(100vw-1rem)] rounded-card border border-hairline bg-overlay p-1 shadow-overlay"
      >
        {CALENDAR_EVENT_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => {
              setFormType(type);
              closeQuickPopover();
            }}
            className="flex min-h-10 w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-[12px] text-ink-1 transition-colors hover:bg-[var(--color-hover)] shell:min-h-0"
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: EVENT_DOT_COLORS[type] }}
            />
            {EVENT_LABELS[type]}
            {formType === type && (
              <Check
                className="ml-auto h-3.5 w-3.5 text-accent"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            )}
          </button>
        ))}
      </ScreenSpacePopover>

      <ScreenSpacePopover
        open={quickPopover === "time"}
        anchorRect={quickPopoverAnchor}
        onClose={closeQuickPopover}
        zIndex={POPOVER_Z_INDEX}
        width={Math.min(240, popoverWidth)}
        role="dialog"
        excludeRefs={[timeTriggerRef]}
        className="max-w-[calc(100vw-1rem)] rounded-card border border-hairline bg-overlay p-2 shadow-overlay"
      >
        <div className="flex items-center gap-2">
          <input
            type="time"
            value={formTime}
            onChange={(event) => setFormTime(event.target.value)}
            aria-label="Optional event time"
            className="min-h-10 min-w-0 flex-1 rounded-control border border-hairline bg-well px-2 font-mono text-[12px] text-ink-1 outline-none focus:border-[var(--color-accent)] shell:h-8 shell:min-h-0"
          />
          {formTime && (
            <button
              type="button"
              onClick={() => setFormTime("")}
              aria-label="Clear event time"
              className="min-h-10 rounded-control px-2 text-[12px] text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-0 shell:px-1.5"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={closeQuickPopover}
            aria-label="Done choosing time"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-control text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-7 shell:w-7"
          >
            <Check className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </button>
        </div>
      </ScreenSpacePopover>

      <ScreenSpacePopover
        open={quickPopover === "workspace"}
        anchorRect={quickPopoverAnchor}
        onClose={closeQuickPopover}
        zIndex={POPOVER_Z_INDEX}
        width={popoverWidth}
        role="dialog"
        excludeRefs={[workspaceTriggerRef]}
        className="max-w-[calc(100vw-1rem)] rounded-card border border-hairline bg-overlay p-1 shadow-overlay"
      >
        <button
          type="button"
          onClick={() => {
            handleWorkspaceChange("");
            closeQuickPopover();
          }}
          className="min-h-10 w-full rounded-control px-2.5 py-1.5 text-left text-[12px] text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-0"
        >
          No study space
        </button>
        {activeWorkspaces.map((workspace) => (
          <button
            key={workspace.id}
            type="button"
            onClick={() => {
              handleWorkspaceChange(workspace.id);
              closeQuickPopover();
            }}
            className="min-h-10 w-full truncate rounded-control px-2.5 py-1.5 text-left text-[12px] text-ink-1 hover:bg-[var(--color-hover)] shell:min-h-0"
          >
            {workspace.title}
          </button>
        ))}
      </ScreenSpacePopover>

      <ScreenSpacePopover
        open={quickPopover === "quiz"}
        anchorRect={quickPopoverAnchor}
        onClose={closeQuickPopover}
        zIndex={POPOVER_Z_INDEX}
        width={popoverWidth}
        role="dialog"
        excludeRefs={[quizTriggerRef]}
        className="max-w-[calc(100vw-1rem)] rounded-card border border-hairline bg-overlay p-1 shadow-overlay"
      >
        <button
          type="button"
          onClick={() => {
            chooseQuiz("");
            closeQuickPopover();
          }}
          className="min-h-10 w-full rounded-control px-2.5 py-1.5 text-left text-[12px] text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-0"
        >
          No quiz
        </button>
        {quizOptions
          .filter(
            (option) =>
              !formWorkspaceId || option.workspaceId === formWorkspaceId
          )
          .map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => {
                chooseQuiz(option.id);
                closeQuickPopover();
              }}
              className="min-h-10 w-full truncate rounded-control px-2.5 py-1.5 text-left text-[12px] text-ink-1 hover:bg-[var(--color-hover)] shell:min-h-0"
            >
              {option.workspaceTitle} · {option.title}
            </button>
          ))}
      </ScreenSpacePopover>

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
            closeQuickPopover();
          }
        }}
        titleId="new-event-title"
        preventClose={isSaving}
        backdropClassName="bg-[var(--color-scrim)] backdrop-blur-[2px]"
        panelClassName="max-h-[90dvh] w-full max-w-[460px] overflow-y-auto rounded-t-sheet border border-hairline bg-overlay p-5 text-ink-1 shadow-overlay shell:rounded-modal"
      >
        <form onSubmit={(event) => void saveNewEvent(event)}>
          <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
            <h2
              id="new-event-title"
              className="font-serif text-[22px] font-medium tracking-[-0.02em] text-ink-1"
            >
              New event
            </h2>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                if (!isSaving) {
                  setIsAdding(false);
                  setFormError("");
                  closeQuickPopover();
                }
              }}
              disabled={isSaving}
              aria-label="Close"
            >
              <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </Button>
          </div>

          <label className="mb-3 block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink-1">
              Title
            </span>
            <input
              autoFocus
              value={formTitle}
              onChange={(event) => setFormTitle(event.target.value)}
              placeholder="e.g. Review cellular respiration"
              maxLength={180}
              className={DIALOG_INPUT_CLASS}
            />
          </label>

          <label className="mb-3 block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink-1">
              Notes <span className="font-normal text-ink-3">(optional)</span>
            </span>
            <textarea
              value={formNotes}
              onChange={(event) => setFormNotes(event.target.value)}
              rows={2}
              maxLength={1000}
              placeholder="Add context or a reminder"
              className="w-full resize-y rounded-control border border-hairline bg-well px-3 py-2 text-[14px] text-ink-1 outline-none placeholder:text-ink-3 focus:border-[var(--color-accent)]"
            />
          </label>

          <div className="mb-3 grid grid-cols-2 gap-3">
            <label>
              <span className="mb-1.5 block text-[13px] font-medium text-ink-1">
                Type
              </span>
              <span className="relative block">
                <select
                  value={formType}
                  onChange={(event) =>
                    setFormType(event.target.value as CalendarEventType)
                  }
                  className={DIALOG_SELECT_CLASS}
                >
                  {CALENDAR_EVENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {EVENT_LABELS[type]}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
              </span>
            </label>
            <label>
              <span className="mb-1.5 block text-[13px] font-medium text-ink-1">
                Date
              </span>
              <input
                type="date"
                value={dateInputValue(formDate)}
                onChange={(event) => setFormDate(event.target.value)}
                className={`${DIALOG_INPUT_CLASS} font-mono text-[13px]`}
              />
            </label>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-3">
            <label>
              <span className="mb-1.5 block text-[13px] font-medium text-ink-1">
                Time <span className="font-normal text-ink-3">(optional)</span>
              </span>
              <input
                type="time"
                value={formTime}
                onChange={(event) => setFormTime(event.target.value)}
                className={`${DIALOG_INPUT_CLASS} font-mono text-[13px]`}
              />
            </label>
            <label>
              <span className="mb-1.5 block text-[13px] font-medium text-ink-1">
                Study space
              </span>
              <span className="relative block">
                <select
                  value={formWorkspaceId}
                  onChange={(event) => handleWorkspaceChange(event.target.value)}
                  className={DIALOG_SELECT_CLASS}
                >
                  <option value="">No study space</option>
                  {activeWorkspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.title}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
              </span>
            </label>
          </div>

          <label className="mb-4 block">
            <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink-1">
              <Link2
                className="h-3.5 w-3.5 text-ink-3"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              Link a quiz <span className="font-normal text-ink-3">(optional)</span>
            </span>
            <span className="relative block">
              <select
                value={formQuizId}
                onChange={(event) => chooseQuiz(event.target.value)}
                className={DIALOG_SELECT_CLASS}
              >
                <option value="">No quiz linked</option>
                {quizOptions
                  .filter(
                    (option) =>
                      !formWorkspaceId || option.workspaceId === formWorkspaceId
                  )
                  .map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.workspaceTitle} · {option.title}
                    </option>
                  ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            </span>
          </label>

          {formError && (
            <p role="alert" className="mb-3 text-[12px] font-medium text-danger">
              {formError}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-hairline pt-3.5">
            <Button
              variant="ghost"
              disabled={isSaving}
              onClick={() => {
                setIsAdding(false);
                setFormError("");
                closeQuickPopover();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isSaving}>
              {isSaving && (
                <LoaderCircle
                  className="h-3.5 w-3.5 animate-spin"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
              )}
              Save event
            </Button>
          </div>
        </form>
      </Dialog>
    </main>
  );
}
