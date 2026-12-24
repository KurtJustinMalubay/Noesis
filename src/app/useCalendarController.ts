import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";

import { addIsoDays, toLocalIsoDate } from "../calendar/dateUtils";
import type { CalendarEvent } from "../calendar/types";
import { getCalendarEvents } from "../db/repositories/calendarRepo";
import { STUDY_CALENDAR_PLUGIN_ID } from "../plugins/registry";
import { closeMiniAgendaWindow } from "../services/tauri/calendarIpc";
import { isAndroidApp } from "../utils/platform";

export type UseCalendarControllerArgs = {
  dbReady: boolean;
  enabledPluginIds: string[];
  showToast: (message: string | null) => void;
};

export type UseCalendarControllerResult = {
  calendarEvents: CalendarEvent[];
  studyCalendarEnabled: boolean;
};

export function useCalendarController({
  dbReady,
  enabledPluginIds,
  showToast,
}: UseCalendarControllerArgs): UseCalendarControllerResult {
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);

  const studyCalendarEnabled = enabledPluginIds.includes(
    STUDY_CALENDAR_PLUGIN_ID
  );

  useEffect(() => {
    if (!isTauri() || isAndroidApp() || studyCalendarEnabled) return;
    void closeMiniAgendaWindow().catch((error: unknown) =>
      showToast(
        `Couldn't close the mini agenda: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    );
  }, [studyCalendarEnabled, showToast]);

  useEffect(() => {
    if (!dbReady || !studyCalendarEnabled) {
      setCalendarEvents([]);
      return;
    }

    let cancelled = false;
    const refreshCalendarData = async () => {
      const startDate = toLocalIsoDate(new Date());
      const endDate = addIsoDays(startDate, 42);
      try {
        const events = await getCalendarEvents(startDate, endDate);
        if (!cancelled) setCalendarEvents(events);
      } catch (error) {
        if (!cancelled) {
          showToast(
            `Couldn't load study calendar data: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      }
    };

    void refreshCalendarData();
    let unlisten: (() => void) | undefined;
    void listen("calendar:updated", () => void refreshCalendarData())
      .then((dispose) => {
        if (cancelled) dispose();
        else unlisten = dispose;
      })
      .catch((error: unknown) =>
        showToast(
          `Couldn't listen for calendar updates: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [dbReady, studyCalendarEnabled, showToast]);

  return {
    calendarEvents,
    studyCalendarEnabled,
  };
}
