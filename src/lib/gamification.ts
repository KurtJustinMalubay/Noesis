import type {
  DailyQuest,
  QuestRewardSummary,
  UserProgress,
  XpEventType,
} from "../types/gamification";

export const XP_AMOUNTS = {
  lesson_slide: 2,
  quiz_correct: 5,
  combo_bonus: 5,
  node_complete: 20,
  node_repair: 15,
  boss_complete: 50,
  quest_complete_min: 15,
  quest_complete_max: 25,
} as const;

export const DEFAULT_DAILY_GOAL = 50;
export const COMBO_THRESHOLD = 3;

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function computeLevel(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
}

export interface LevelProgress {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  xpInLevel: number;
  xpNeeded: number;
  percent: number;
}

export function getLevelProgress(xp: number): LevelProgress {
  const safeXp = Math.max(0, Math.floor(xp));
  const level = computeLevel(safeXp);
  const currentLevelXp = (level - 1) * (level - 1) * 100;
  const nextLevelXp = level * level * 100;
  const xpInLevel = Math.max(0, safeXp - currentLevelXp);
  const xpNeeded = Math.max(1, nextLevelXp - currentLevelXp);
  const percent = Math.min(100, Math.round((xpInLevel / xpNeeded) * 100));
  return {
    level,
    currentLevelXp,
    nextLevelXp,
    xpInLevel,
    xpNeeded,
    percent,
  };
}

export function xpForEvent(type: XpEventType): number {
  switch (type) {
    case "lesson_slide":
      return XP_AMOUNTS.lesson_slide;
    case "quiz_correct":
      return XP_AMOUNTS.quiz_correct;
    case "combo_bonus":
      return XP_AMOUNTS.combo_bonus;
    case "node_complete":
      return XP_AMOUNTS.node_complete;
    case "node_repair":
      return XP_AMOUNTS.node_repair;
    case "boss_complete":
      return XP_AMOUNTS.boss_complete;
    case "quest_complete":
      return XP_AMOUNTS.quest_complete_min;
    default:
      return 0;
  }
}

export function isYesterday(previous: string | null, today: string): boolean {
  if (!previous) return false;
  const [py, pm, pd] = previous.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  if (!py || !pm || !pd || !ty || !tm || !td) return false;
  const prevDate = new Date(py, pm - 1, pd);
  const todayDate = new Date(ty, tm - 1, td);
  const diffDays = Math.round(
    (todayDate.getTime() - prevDate.getTime()) / 86_400_000
  );
  return diffDays === 1;
}

export function isSameDay(previous: string | null, today: string): boolean {
  return previous === today;
}

export interface StreakUpdateResult {
  streakCount: number;
  streakFreezes: number;
  lastActiveDate: string;
  dailyXp: number;
  streakFreezeUsed: boolean;
  streakIncremented: boolean;
  streakReset: boolean;
}

export function applyStreakForDailyGoal(opts: {
  progress: Pick<
    UserProgress,
    "streakCount" | "streakFreezes" | "lastActiveDate" | "dailyXp" | "dailyGoal"
  >;
  today: string;
  xpAdded: number;
}): StreakUpdateResult {
  const { progress, today, xpAdded } = opts;
  let streakCount = progress.streakCount;
  let streakFreezes = progress.streakFreezes;
  let dailyXp = progress.dailyXp;
  let lastActiveDate = progress.lastActiveDate;
  let streakFreezeUsed = false;
  let streakIncremented = false;
  let streakReset = false;

  if (!isSameDay(lastActiveDate, today)) {
    if (lastActiveDate && !isYesterday(lastActiveDate, today)) {
      const [py, pm, pd] = lastActiveDate.split("-").map(Number);
      const [ty, tm, td] = today.split("-").map(Number);
      const prevDate = new Date(py, pm - 1, pd);
      const todayDate = new Date(ty, tm - 1, td);
      const missedGapDays = Math.round(
        (todayDate.getTime() - prevDate.getTime()) / 86_400_000
      );
      if (missedGapDays > 1) {
        if (streakFreezes > 0 && streakCount > 0) {
          streakFreezes -= 1;
          streakFreezeUsed = true;
        } else if (streakCount > 0) {
          streakCount = 0;
          streakReset = true;
        }
      }
    }
    dailyXp = 0;
  }

  const previousDailyXp = dailyXp;
  dailyXp += xpAdded;

  if (previousDailyXp < progress.dailyGoal && dailyXp >= progress.dailyGoal) {
    const alreadyCountedToday =
      isSameDay(lastActiveDate, today) && previousDailyXp >= progress.dailyGoal;
    if (!alreadyCountedToday) {
      streakCount += 1;
      streakIncremented = true;
    }
  }

  lastActiveDate = today;

  return {
    streakCount,
    streakFreezes,
    lastActiveDate,
    dailyXp,
    streakFreezeUsed,
    streakIncremented,
    streakReset,
  };
}

export function buildDailyQuestsForDate(date: string): DailyQuest[] {
  return [
    {
      id: `dq:${date}:complete_session`,
      date,
      type: "complete_session",
      title: "Complete 1 study session",
      progress: 0,
      target: 1,
      rewardXp: 20,
      completed: false,
    },
    {
      id: `dq:${date}:combo_streak`,
      date,
      type: "combo_streak",
      title: "Hit a 3-answer combo",
      progress: 0,
      target: 1,
      rewardXp: 15,
      completed: false,
    },
    {
      id: `dq:${date}:repair_or_cards`,
      date,
      type: "repair_or_cards",
      title: "Repair a node or review 5 cards",
      progress: 0,
      target: 5,
      rewardXp: 25,
      completed: false,
    },
  ];
}

export function applyQuestProgress(
  quest: DailyQuest,
  amount: number
): DailyQuest {
  if (quest.completed) return quest;
  const progress = Math.min(quest.target, quest.progress + amount);
  return {
    ...quest,
    progress,
    completed: progress >= quest.target,
  };
}

export function createRewardSummary(
  overrides: Partial<QuestRewardSummary> = {}
): QuestRewardSummary {
  return {
    xpGained: 0,
    comboBonusXp: 0,
    accuracyPercent: 0,
    nodeCompleted: false,
    nodeRepaired: false,
    leveledUp: false,
    newLevel: 1,
    completedQuestTitles: [],
    dailyXp: 0,
    dailyGoal: DEFAULT_DAILY_GOAL,
    streakCount: 0,
    streakFreezeUsed: false,
    ...overrides,
  };
}
