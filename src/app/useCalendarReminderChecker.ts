import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { CalendarEvent } from "../calendar/types";
import {
  CALENDAR_REMINDER_GRACE_MS,
  getDueCalendarReminders,
} from "../calendar/reminders";
import { sendNativeNotification } from "../utils/nativeNotifications";

const REMINDER_SENT_STORAGE_KEY = "noesis.calendar.reminder-sent.v1";

type UseCalendarReminderCheckerArgs = {
  dbReady: boolean;
  studyCalendarEnabled: boolean;
  calendarEvents: CalendarEvent[];
  nativeNotificationsEnabledRef?: RefObject<boolean>;
  isTauriRuntime?: boolean;
  promptForNativeNotifications?: () => void;
  onToast?: (message: string | null) => void;
};

export function useCalendarReminderChecker({
  dbReady,
  studyCalendarEnabled,
  calendarEvents,
}: UseCalendarReminderCheckerArgs) {
  const checkingCalendarReminders = useRef(false);

  useEffect(() => {
    if (!dbReady || !studyCalendarEnabled || calendarEvents.length === 0) {
      return;
    }

    let active = true;
    const checkReminders = async () => {
      if (checkingCalendarReminders.current) return;
      checkingCalendarReminders.current = true;
      try {
        let sentKeys = new Set<string>();
        try {
          const serialized = localStorage.getItem(REMINDER_SENT_STORAGE_KEY);
          const stored = JSON.parse(serialized ?? "[]");
          if (!Array.isArray(stored)) {
            throw new Error("Stored calendar reminder keys are not an array.");
          }
          sentKeys = new Set(
            stored.filter((key): key is string => typeof key === "string")
          );
        } catch (error) {
          console.error("Could not read sent calendar reminders.", error);
        }

        const dueReminders = getDueCalendarReminders(
          calendarEvents,
          new Date(),
          sentKeys
        );
        for (const reminder of dueReminders) {
          if (!active) return;
          if (Date.now() - reminder.fireAt > CALENDAR_REMINDER_GRACE_MS) {
            continue;
          }
          if (await sendNativeNotification(reminder.title, reminder.body)) {
            sentKeys.add(reminder.key);
            try {
              localStorage.setItem(
                REMINDER_SENT_STORAGE_KEY,
                JSON.stringify([...sentKeys].slice(-256))
              );
            } catch (error) {
              console.error("Could not save sent calendar reminders.", error);
            }
          }
        }
      } finally {
        checkingCalendarReminders.current = false;
      }
    };

    void checkReminders();
    const intervalId = window.setInterval(() => void checkReminders(), 15_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [calendarEvents, dbReady, studyCalendarEnabled]);
}
