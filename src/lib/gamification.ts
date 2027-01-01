import type {
  DailyQuest,
  DailyQuestContext,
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
  daily_warmup: 25,
  focus_sprint_10: 15,
  focus_sprint_20: 25,
  focus_sprint_30: 35,
  clean_sweep: 15,
  unaided_bonus: 10,
  full_day_bonus: 15,
  milestone_unlock: 25,
} as const;

export const INK_AMOUNTS = {
  daily_warmup: 10,
  full_day_bonus: 10,
  boss_complete: 20,
  level_up: 25,
  node_repair: 5,
  focus_sprint_10: 5,
  focus_sprint_20: 10,
  focus_sprint_30: 15,
  milestone_bronze: 15,
  milestone_silver: 25,
  milestone_gold: 40,
} as const;

export const STREAK_FREEZE_INK_COST = 60;
export const STREAK_STITCH_INK_COST = 80;
export const MAX_STREAK_FREEZES = 3;
export const WARMUP_BOOST_DURATION_MS = 30 * 60 * 1000;
export const WARMUP_BOOST_MULTIPLIER = 1.25;

export const DEFAULT_DAILY_GOAL = 50;
export const COMBO_THRESHOLD = 3;
export const DEEP_FLOW_THRESHOLD = 5;

export function getFlowMultiplier(comboCount: number): 1 | 1.5 | 2 {
  if (comboCount >= DEEP_FLOW_THRESHOLD) return 2;
  if (comboCount >= COMBO_THRESHOLD) return 1.5;
  return 1;
}

export function getFlowLabel(comboCount: number): string | null {
  if (comboCount >= DEEP_FLOW_THRESHOLD) return "Deep Flow ×2";
  if (comboCount >= COMBO_THRESHOLD) return "Flow ×1.5";
  return null;
}

export function isWarmupBoostActive(
  warmupBoostUntil: number | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return typeof warmupBoostUntil === "number" && warmupBoostUntil > nowMs;
}

export function getWarmupBoostRemainingMinutes(
  warmupBoostUntil: number | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!isWarmupBoostActive(warmupBoostUntil, nowMs)) return 0;
  return Math.max(1, Math.ceil(((warmupBoostUntil as number) - nowMs) / 60_000));
}

export function applyWarmupBoost(
  baseXp: number,
  warmupBoostUntil: number | null | undefined,
  nowMs: number = Date.now()
): number {
  const safeBase = Math.max(0, Math.round(baseXp));
  if (safeBase === 0 || !isWarmupBoostActive(warmupBoostUntil, nowMs)) {
    return safeBase;
  }
  return Math.ceil(safeBase * WARMUP_BOOST_MULTIPLIER);
}

export function focusSprintReward(targetMinutes: number): {
  xp: number;
  ink: number;
} {
  if (targetMinutes >= 30) {
    return { xp: XP_AMOUNTS.focus_sprint_30, ink: INK_AMOUNTS.focus_sprint_30 };
  }
  if (targetMinutes >= 20) {
    return { xp: XP_AMOUNTS.focus_sprint_20, ink: INK_AMOUNTS.focus_sprint_20 };
  }
  return { xp: XP_AMOUNTS.focus_sprint_10, ink: INK_AMOUNTS.focus_sprint_10 };
}

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addCalendarDays(dateKey: string, deltaDays: number): string {
  const utc = parseCalendarDateUtc(dateKey);
  if (utc === null) return dateKey;
  const next = new Date(utc + deltaDays * 86_400_000);
  const year = next.getUTCFullYear();
  const month = String(next.getUTCMonth() + 1).padStart(2, "0");
  const day = String(next.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function computeLevel(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
}

export function getScholarRank(level: number): string {
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  if (safeLevel <= 2) return "Initiate";
  if (safeLevel <= 5) return "Apprentice";
  if (safeLevel <= 9) return "Scholar";
  if (safeLevel <= 14) return "Fellow";
  return "Polymath";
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
    case "daily_warmup":
      return XP_AMOUNTS.daily_warmup;
    case "focus_sprint":
      return XP_AMOUNTS.focus_sprint_10;
    case "clean_sweep":
      return XP_AMOUNTS.clean_sweep;
    case "unaided_bonus":
      return XP_AMOUNTS.unaided_bonus;
    case "full_day_bonus":
      return XP_AMOUNTS.full_day_bonus;
    case "milestone_unlock":
      return XP_AMOUNTS.milestone_unlock;
    default:
      return 0;
  }
}

const CALENDAR_DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseCalendarDateUtc(dateKey: string): number | null {
  if (!CALENDAR_DATE_KEY_PATTERN.test(dateKey)) return null;
  const [year, month, day] = dateKey.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utcMs = Date.UTC(year, month - 1, day);
  const utcDate = new Date(utcMs);
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }
  return utcMs;
}

export function diffCalendarDays(previous: string, today: string): number | null {
  const prevUtc = parseCalendarDateUtc(previous);
  const todayUtc = parseCalendarDateUtc(today);
  if (prevUtc === null || todayUtc === null) return null;
  return Math.round((todayUtc - prevUtc) / 86_400_000);
}

export function isYesterday(previous: string | null, today: string): boolean {
  if (!previous) return false;
  return diffCalendarDays(previous, today) === 1;
}

export function isSameDay(previous: string | null, today: string): boolean {
  return previous === today;
}

export function canStitchStreak(
  progress: Pick<UserProgress, "brokenStreakCount" | "brokenStreakDate" | "streakCount">,
  today: string
): boolean {
  if (progress.brokenStreakCount <= 0 || !progress.brokenStreakDate) return false;
  if (progress.streakCount >= progress.brokenStreakCount) return false;
  const gap = diffCalendarDays(progress.brokenStreakDate, today);
  return gap !== null && gap >= 0 && gap <= 1;
}

export interface StreakUpdateResult {
  streakCount: number;
  streakFreezes: number;
  longestStreak: number;
  lastActiveDate: string;
  dailyXp: number;
  streakFreezeUsed: boolean;
  streakFreezeEarned: boolean;
  streakIncremented: boolean;
  streakReset: boolean;
  brokenStreakCount: number;
  brokenStreakDate: string | null;
}

export function applyStreakForDailyGoal(opts: {
  progress: Pick<
    UserProgress,
    "streakCount" | "streakFreezes" | "lastActiveDate" | "dailyXp" | "dailyGoal"
  > &
    Partial<Pick<UserProgress, "longestStreak" | "brokenStreakCount" | "brokenStreakDate">>;
  today: string;
  xpAdded: number;
}): StreakUpdateResult {
  const { progress, today, xpAdded } = opts;
  let streakCount = progress.streakCount;
  let streakFreezes = progress.streakFreezes;
  let longestStreak = Math.max(progress.longestStreak ?? 0, streakCount);
  let dailyXp = progress.dailyXp;
  let lastActiveDate = progress.lastActiveDate;
  let brokenStreakCount = progress.brokenStreakCount ?? 0;
  let brokenStreakDate = progress.brokenStreakDate ?? null;
  let streakFreezeUsed = false;
  let streakFreezeEarned = false;
  let streakIncremented = false;
  let streakReset = false;

  if (!isSameDay(lastActiveDate, today)) {
    if (lastActiveDate) {
      const missedGapDays = diffCalendarDays(lastActiveDate, today);
      if (missedGapDays !== null && missedGapDays > 1) {
        const missedDays = missedGapDays - 1;
        if (streakCount > 0 && streakFreezes >= missedDays) {
          streakFreezes -= missedDays;
          streakFreezeUsed = true;
        } else if (streakCount > 0) {
          brokenStreakCount = streakCount;
          brokenStreakDate = today;
          streakCount = 0;
          streakReset = true;
        }
      }
    }
    dailyXp = 0;
  }

  // Expire stale stitch window after 1 full calendar day.
  if (brokenStreakDate) {
    const gap = diffCalendarDays(brokenStreakDate, today);
    if (gap === null || gap > 1) {
      brokenStreakCount = 0;
      brokenStreakDate = null;
    }
  }

  const previousDailyXp = dailyXp;
  dailyXp += xpAdded;

  if (previousDailyXp < progress.dailyGoal && dailyXp >= progress.dailyGoal) {
    const alreadyCountedToday =
      isSameDay(lastActiveDate, today) && previousDailyXp >= progress.dailyGoal;
    if (!alreadyCountedToday) {
      streakCount += 1;
      streakIncremented = true;
      longestStreak = Math.max(longestStreak, streakCount);
      if (
        streakCount > 0 &&
        streakCount % 7 === 0 &&
        streakFreezes < MAX_STREAK_FREEZES
      ) {
        streakFreezes += 1;
        streakFreezeEarned = true;
      }
    }
  }

  lastActiveDate = today;

  return {
    streakCount,
    streakFreezes,
    longestStreak,
    lastActiveDate,
    dailyXp,
    streakFreezeUsed,
    streakFreezeEarned,
    streakIncremented,
    streakReset,
    brokenStreakCount,
    brokenStreakDate,
  };
}

const SESSION_QUEST_POOL = [
  { title: "Complete 1 study session", target: 1, rewardXp: 20 },
  { title: "Finish a focused lesson or quiz", target: 1, rewardXp: 20 },
  { title: "Move 1 concept forward today", target: 1, rewardXp: 25 },
] as const;

const COMBO_QUEST_POOL = [
  { title: "Hit a Flow ×1.5 combo (3 in a row)", target: 1, rewardXp: 15 },
  { title: "Answer 3 quiz questions in a row", target: 1, rewardXp: 20 },
  { title: "Earn a quiz flow bonus", target: 1, rewardXp: 15 },
] as const;

const RECALL_QUEST_POOL = [
  { title: "Rescue a concept or review 5 cards", target: 5, rewardXp: 25 },
  { title: "Review 3 flashcards to stay sharp", target: 3, rewardXp: 20 },
  { title: "Complete 5 quick recall checks", target: 5, rewardXp: 25 },
] as const;

function hashDateKey(date: string): number {
  let hash = 0;
  for (let i = 0; i < date.length; i += 1) {
    hash = (hash * 31 + date.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function truncateLabel(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function buildDailyQuestsForDate(
  date: string,
  context?: DailyQuestContext
): DailyQuest[] {
  const seed = hashDateKey(date);
  const defaultSessionPick = SESSION_QUEST_POOL[seed % SESSION_QUEST_POOL.length];
  const comboPick =
    COMBO_QUEST_POOL[(Math.floor(seed / 3) + seed) % COMBO_QUEST_POOL.length];
  const defaultRecallPick =
    RECALL_QUEST_POOL[(Math.floor(seed / 7) + seed) % RECALL_QUEST_POOL.length];

  let sessionTitle: string = defaultSessionPick.title;
  let sessionRewardXp: number = defaultSessionPick.rewardXp;

  if (context?.upcomingExamWorkspaceTitle) {
    sessionTitle = `Advance 1 concept in ${truncateLabel(
      context.upcomingExamWorkspaceTitle,
      24
    )}`;
    sessionRewardXp = 25;
  } else if (context?.inProgressConceptTitle) {
    sessionTitle = `Finish ${truncateLabel(context.inProgressConceptTitle, 26)}`;
    sessionRewardXp = 25;
  } else if (context?.warmupAvailable && !context?.warmupCompleted) {
    sessionTitle = "Stamp today's Daily Warm-Up";
    sessionRewardXp = 20;
  }

  let comboTitle: string = comboPick.title;
  let comboRewardXp: number = comboPick.rewardXp;
  if (
    context?.weakQuizTitle &&
    typeof context.weakQuizPercent === "number" &&
    context.weakQuizPercent < 75
  ) {
    comboTitle = `Practice ${truncateLabel(context.weakQuizTitle, 24)} (${Math.round(
      context.weakQuizPercent
    )}%)`;
    comboRewardXp = 20;
  }

  let recallTitle: string = defaultRecallPick.title;
  let recallTarget: number = defaultRecallPick.target;
  let recallRewardXp: number = defaultRecallPick.rewardXp;
  if (typeof context?.dueFlashcardCount === "number" && context.dueFlashcardCount > 0) {
    const capped = Math.min(5, Math.max(3, context.dueFlashcardCount));
    recallTarget = capped;
    recallTitle = `Review ${capped} due flashcard${capped === 1 ? "" : "s"}`;
    recallRewardXp = capped >= 5 ? 25 : 20;
  }

  return [
    {
      id: `dq:${date}:complete_session`,
      date,
      type: "complete_session",
      title: sessionTitle,
      progress: 0,
      target: defaultSessionPick.target,
      rewardXp: sessionRewardXp,
      completed: false,
    },
    {
      id: `dq:${date}:combo_streak`,
      date,
      type: "combo_streak",
      title: comboTitle,
      progress: 0,
      target: comboPick.target,
      rewardXp: comboRewardXp,
      completed: false,
    },
    {
      id: `dq:${date}:repair_or_cards`,
      date,
      type: "repair_or_cards",
      title: recallTitle,
      progress: 0,
      target: recallTarget,
      rewardXp: recallRewardXp,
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
    inkEarned: 0,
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
    streakFreezeEarned: false,
    bonusLines: [],
    flowMultiplier: 1,
    warmupBoostActive: false,
    ...overrides,
  };
}
