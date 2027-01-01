import { differenceInIsoDays, parseLocalIsoDate } from "../../calendar/dateUtils";
import type { CalendarEventType } from "../../calendar/types";

export const EVENT_LABELS: Record<CalendarEventType, string> = {
  exam: "Exam",
  deadline: "Deadline",
  quiz_due: "Quiz due",
  study_session: "Study session",
  todo: "To-do",
};

export const EVENT_DOT_COLORS: Record<CalendarEventType, string> = {
  exam: "var(--color-accent)",
  deadline: "var(--color-warning)",
  quiz_due: "var(--ink-3)",
  study_session: "var(--color-success)",
  todo: "var(--border-strong)",
};

export function formatEventTime(value: string | null): string {
  if (!value) return "";
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatLongDate(isoDate: string): string {
  return parseLocalIsoDate(isoDate).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function examCountdown(dueDate: string, today: string): string {
  const remaining = differenceInIsoDays(today, dueDate);
  if (remaining === 0) return "Today";
  if (remaining === 1) return "Tomorrow";
  if (remaining > 1) return `${remaining} days`;
  if (remaining === -1) return "1 day ago";
  return `${Math.abs(remaining)} days ago`;
}

export function isUrgentExam(dueDate: string, today: string): boolean {
  const remaining = differenceInIsoDays(today, dueDate);
  return remaining >= 0 && remaining <= 7;
}
