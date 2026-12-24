import { addIsoDays, differenceInIsoDays, toLocalIsoDate } from "../calendar/dateUtils.ts";
import type { CalendarEvent, CalendarEventInput } from "../calendar/types.ts";

export interface PacingWorkspace {
  id: string;
  title: string;
  unmasteredCount: number;
}

export interface BuildExamPacingPlanResult {
  sessions: CalendarEventInput[];
  conceptsPerDay: number;
  daysRemaining: number;
}

/**
 * Build daily exam-pacing study sessions. Pure: no I/O.
 * Returns null when no plan should be created (no days left / no concepts).
 */
export function buildExamPacingPlan(
  exam: Pick<CalendarEvent, "id" | "title" | "dueDate">,
  workspace: PacingWorkspace,
  today = toLocalIsoDate(new Date())
): BuildExamPacingPlanResult | null {
  const daysRemaining = differenceInIsoDays(today, exam.dueDate);
  if (daysRemaining <= 0) return null;

  const conceptsPerDay = Math.ceil(workspace.unmasteredCount / daysRemaining);
  if (conceptsPerDay <= 0) return null;

  const sessions: CalendarEventInput[] = Array.from(
    { length: daysRemaining },
    (_, index) => {
      const dueDate = addIsoDays(today, index);
      return {
        title: `Study ${conceptsPerDay} concepts — ${workspace.title}`,
        notes: `Daily target: ${conceptsPerDay} ${
          conceptsPerDay === 1 ? "concept" : "concepts"
        } to master in ${workspace.title} as you prepare for "${exam.title}".`,
        eventType: "study_session",
        dueDate,
        dueTime: null,
        workspaceId: workspace.id,
      };
    }
  );

  return { sessions, conceptsPerDay, daysRemaining };
}

/**
 * Guard against duplicate exam-pacing plans.
 * Returns true when an active pacing plan already exists for the same
 * workspace in the window leading up to the exam.
 */
export function hasExistingExamPacingPlan(
  events: readonly Pick<CalendarEvent, "eventType" | "workspaceId" | "dueDate" | "isCompleted" | "title">[],
  exam: Pick<CalendarEvent, "dueDate" | "workspaceId">,
  today = toLocalIsoDate(new Date())
): boolean {
  if (!exam.workspaceId) return false;
  const start = today;
  const endExclusive = exam.dueDate;
  return events.some((event) => {
    if (event.isCompleted) return false;
    if (event.eventType !== "study_session") return false;
    if (event.workspaceId !== exam.workspaceId) return false;
    if (event.dueDate < start || event.dueDate >= endExclusive) return false;
    return true;
  });
}
