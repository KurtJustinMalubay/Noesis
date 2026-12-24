import { useEffect, useMemo } from "react";
import { listen } from "@tauri-apps/api/event";

import { addIsoDays, toLocalIsoDate } from "../calendar/dateUtils";
import type { CalendarEvent } from "../calendar/types";

export type MainView =
  | "dashboard"
  | "graph"
  | "excalidraw"
  | "curriculum"
  | "calendar";

export type UseCalendarIntegrationArgs = {
  dbReady: boolean;
  studyCalendarEnabled: boolean;
  calendarEvents: CalendarEvent[];
  selectWorkspace: (workspaceId: string) => Promise<void>;
  selectNode: (nodeId: string | null) => Promise<void>;
  openDiagnosticForNode: (nodeId: string) => Promise<void>;
  setMainView: (view: MainView) => void;
  showToast: (message: string | null) => void;
};

export type UseCalendarIntegrationResult = {
  nextDeadline: CalendarEvent | null;
};

export function useCalendarIntegration({
  dbReady,
  studyCalendarEnabled,
  calendarEvents,
  selectWorkspace,
  selectNode,
  openDiagnosticForNode,
  setMainView,
  showToast,
}: UseCalendarIntegrationArgs): UseCalendarIntegrationResult {
  const nextDeadline = useMemo(() => {
    if (!studyCalendarEnabled) return null;
    const today = toLocalIsoDate(new Date());
    const latest = addIsoDays(today, 7);
    return (
      calendarEvents
        .filter(
          (event) =>
            !event.isCompleted &&
            (event.eventType === "exam" || event.eventType === "deadline") &&
            event.dueDate >= today &&
            event.dueDate <= latest
        )
        .sort(
          (left, right) =>
            left.dueDate.localeCompare(right.dueDate) ||
            (left.dueTime ?? "").localeCompare(right.dueTime ?? "")
        )[0] ?? null
    );
  }, [calendarEvents, studyCalendarEnabled]);

  useEffect(() => {
    if (!dbReady || !studyCalendarEnabled) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void listen<{ workspaceId: string; nodeId: string }>(
      "calendar:open-quiz",
      async ({ payload }) => {
        try {
          await selectWorkspace(payload.workspaceId);
          await selectNode(payload.nodeId);
          await openDiagnosticForNode(payload.nodeId);
          setMainView("graph");
        } catch (error) {
          showToast(
            `Couldn't open the scheduled quiz: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      }
    )
      .then((dispose) => {
        if (cancelled) dispose();
        else unlisten = dispose;
      })
      .catch((error: unknown) =>
        showToast(
          `Couldn't listen for scheduled quiz actions: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [
    dbReady,
    openDiagnosticForNode,
    selectNode,
    selectWorkspace,
    showToast,
    studyCalendarEnabled,
  ]);

  return { nextDeadline };
}
