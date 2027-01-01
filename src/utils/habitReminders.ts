const HABIT_REMINDER_ENABLED_KEY = "noesis.habitReminder.enabled.v1";
const HABIT_REMINDER_TIME_KEY = "noesis.habitReminder.time.v1";
const HABIT_REMINDER_SENT_DATE_KEY = "noesis.habitReminder.sentDate.v1";

export interface HabitReminderSettings {
  enabled: boolean;
  /** Local 24h time string HH:MM (e.g. "20:00"). */
  time: string;
}

export function loadHabitReminderSettings(): HabitReminderSettings {
  if (typeof window === "undefined") {
    return { enabled: false, time: "20:00" };
  }
  try {
    const enabled = window.localStorage.getItem(HABIT_REMINDER_ENABLED_KEY) === "true";
    const rawTime = window.localStorage.getItem(HABIT_REMINDER_TIME_KEY) ?? "20:00";
    const time = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : "20:00";
    return { enabled, time };
  } catch {
    return { enabled: false, time: "20:00" };
  }
}

export function saveHabitReminderSettings(settings: HabitReminderSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      HABIT_REMINDER_ENABLED_KEY,
      settings.enabled ? "true" : "false"
    );
    window.localStorage.setItem(
      HABIT_REMINDER_TIME_KEY,
      /^\d{2}:\d{2}$/.test(settings.time) ? settings.time : "20:00"
    );
  } catch {
    // ignore storage errors
  }
}

export function wasHabitReminderSentForDate(dateKey: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(HABIT_REMINDER_SENT_DATE_KEY) === dateKey;
  } catch {
    return false;
  }
}

export function markHabitReminderSentForDate(dateKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HABIT_REMINDER_SENT_DATE_KEY, dateKey);
  } catch {
    // ignore storage errors
  }
}

export function shouldSendHabitReminder(opts: {
  enabled: boolean;
  targetTime: string;
  now: Date;
  todayKey: string;
  alreadySentDate: string | null;
  dailyXp: number;
  dailyGoal: number;
}): boolean {
  if (!opts.enabled) return false;
  if (opts.alreadySentDate === opts.todayKey) return false;
  if (opts.dailyXp >= opts.dailyGoal) return false;
  if (!/^\d{2}:\d{2}$/.test(opts.targetTime)) return false;

  const [targetHour, targetMin] = opts.targetTime.split(":").map(Number);
  const nowMinutes = opts.now.getHours() * 60 + opts.now.getMinutes();
  const targetMinutes = targetHour * 60 + targetMin;
  return nowMinutes >= targetMinutes && nowMinutes < targetMinutes + 180;
}

export function buildHabitReminderMessage(opts: {
  streakCount: number;
  streakFreezes: number;
  dailyXp: number;
  dailyGoal: number;
}): { title: string; body: string } {
  const remaining = Math.max(0, opts.dailyGoal - opts.dailyXp);
  if (opts.streakCount > 0 && opts.streakFreezes > 0) {
    return {
      title: "Your Daily Warm-Up is ready",
      body: `${remaining} XP to extend day ${opts.streakCount + 1}. Busy evening? Your Streak Freeze has you covered.`,
    };
  }
  if (opts.streakCount > 0) {
    return {
      title: "Noesis study window",
      body: `A 3-minute Daily Warm-Up adds 25 XP toward day ${opts.streakCount + 1}.`,
    };
  }
  return {
    title: "Noesis study window",
    body: "Your 3-minute Daily Warm-Up is ready whenever you want a quick start.",
  };
}
