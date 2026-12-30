import { getDb } from "../client";
import type {
  DailyQuest,
  DailyQuestType,
  UserProgress,
  XpEventType,
} from "../../types/gamification";
import {
  applyQuestProgress,
  applyStreakForDailyGoal,
  buildDailyQuestsForDate,
  computeLevel,
  createRewardSummary,
  getLocalDateKey,
  xpForEvent,
} from "../../lib/gamification";
import type { QuestRewardSummary } from "../../types/gamification";

interface UserProgressRow {
  id: number;
  xp: number;
  level: number;
  streak_count: number;
  streak_freezes: number;
  daily_xp: number;
  daily_goal: number;
  last_active_date: string | null;
}

interface DailyQuestRow {
  id: string;
  date: string;
  type: DailyQuestType;
  title: string;
  progress: number;
  target: number;
  reward_xp: number;
  completed: number;
}

function mapProgress(row: UserProgressRow): UserProgress {
  return {
    id: 1,
    xp: row.xp,
    level: row.level,
    streakCount: row.streak_count,
    streakFreezes: row.streak_freezes,
    dailyXp: row.daily_xp,
    dailyGoal: row.daily_goal,
    lastActiveDate: row.last_active_date ?? null,
  };
}

function mapQuest(row: DailyQuestRow): DailyQuest {
  return {
    id: row.id,
    date: row.date,
    type: row.type,
    title: row.title,
    progress: row.progress,
    target: row.target,
    rewardXp: row.reward_xp,
    completed: row.completed === 1,
  };
}

export async function getUserProgress(): Promise<UserProgress> {
  const db = await getDb();
  const rows = await db.select<UserProgressRow[]>(
    "SELECT id, xp, level, streak_count, streak_freezes, daily_xp, daily_goal, last_active_date FROM user_progress WHERE id = 1"
  );
  if (rows[0]) return mapProgress(rows[0]);
  await db.execute(
    `INSERT OR IGNORE INTO user_progress (id, xp, level, streak_count, streak_freezes, daily_xp, daily_goal, last_active_date)
     VALUES (1, 0, 1, 0, 1, 0, 50, NULL)`
  );
  return {
    id: 1,
    xp: 0,
    level: 1,
    streakCount: 0,
    streakFreezes: 1,
    dailyXp: 0,
    dailyGoal: 50,
    lastActiveDate: null,
  };
}

export async function setDailyGoal(dailyGoal: number): Promise<UserProgress> {
  const db = await getDb();
  const safeGoal = Math.max(10, Math.min(500, Math.round(dailyGoal)));
  await db.execute("UPDATE user_progress SET daily_goal = $1 WHERE id = 1", [
    safeGoal,
  ]);
  return getUserProgress();
}

export async function ensureDailyQuests(
  date: string = getLocalDateKey()
): Promise<DailyQuest[]> {
  const db = await getDb();
  const existing = await db.select<DailyQuestRow[]>(
    "SELECT id, date, type, title, progress, target, reward_xp, completed FROM daily_quests WHERE date = $1 ORDER BY id ASC",
    [date]
  );
  if (existing.length > 0) return existing.map(mapQuest);

  const quests = buildDailyQuestsForDate(date);
  for (const quest of quests) {
    await db.execute(
      `INSERT OR IGNORE INTO daily_quests (id, date, type, title, progress, target, reward_xp, completed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        quest.id,
        quest.date,
        quest.type,
        quest.title,
        quest.progress,
        quest.target,
        quest.rewardXp,
        quest.completed ? 1 : 0,
      ]
    );
  }
  return quests;
}

export async function getDailyQuests(
  date: string = getLocalDateKey()
): Promise<DailyQuest[]> {
  return ensureDailyQuests(date);
}

async function hasXpEvent(referenceId: string, eventType: XpEventType): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select<Array<{ count: number }>>(
    "SELECT COUNT(*) as count FROM xp_events WHERE reference_id = $1 AND event_type = $2",
    [referenceId, eventType]
  );
  return Number(rows[0]?.count ?? 0) > 0;
}

export interface AwardXpInput {
  eventType: XpEventType;
  /** Stable reference to prevent double-awarding (e.g. nodeId, nodeId:pageIndex, quizQuestionId). */
  referenceId?: string | null;
  /** Override amount (used for quest_complete variable rewards). */
  amount?: number;
  /** When true, bypass duplicate guard (use sparingly). */
  allowDuplicate?: boolean;
}

export interface AwardXpResult {
  progress: UserProgress;
  awarded: number;
  leveledUp: boolean;
  previousLevel: number;
  streakFreezeUsed: boolean;
  questsCompleted: DailyQuest[];
}

export async function awardXp(input: AwardXpInput): Promise<AwardXpResult> {
  const db = await getDb();
  const amount = Math.max(0, Math.round(input.amount ?? xpForEvent(input.eventType)));
  const referenceId = input.referenceId ?? null;
  const today = getLocalDateKey();

  if (amount === 0) {
    const progress = await getUserProgress();
    return {
      progress,
      awarded: 0,
      leveledUp: false,
      previousLevel: progress.level,
      streakFreezeUsed: false,
      questsCompleted: [],
    };
  }

  if (!input.allowDuplicate && referenceId) {
    const exists = await hasXpEvent(referenceId, input.eventType);
    if (exists) {
      const progress = await getUserProgress();
      return {
        progress,
        awarded: 0,
        leveledUp: false,
        previousLevel: progress.level,
        streakFreezeUsed: false,
        questsCompleted: [],
      };
    }
  }

  const current = await getUserProgress();
  const previousLevel = current.level;
  const streak = applyStreakForDailyGoal({
    progress: current,
    today,
    xpAdded: amount,
  });

  const nextXp = current.xp + amount;
  const nextLevel = computeLevel(nextXp);

  await db.execute(
    `UPDATE user_progress
     SET xp = $1, level = $2, streak_count = $3, streak_freezes = $4, daily_xp = $5, last_active_date = $6
     WHERE id = 1`,
    [
      nextXp,
      nextLevel,
      streak.streakCount,
      streak.streakFreezes,
      streak.dailyXp,
      streak.lastActiveDate,
    ]
  );

  await db.execute(
    `INSERT INTO xp_events (id, event_type, amount, reference_id, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      crypto.randomUUID(),
      input.eventType,
      amount,
      referenceId,
      new Date().toISOString(),
    ]
  );

  const progress = await getUserProgress();
  return {
    progress,
    awarded: amount,
    leveledUp: nextLevel > previousLevel,
    previousLevel,
    streakFreezeUsed: streak.streakFreezeUsed,
    questsCompleted: [],
  };
}

export interface RecordQuestEventInput {
  type: DailyQuestType;
  /** Amount to add toward progress (default 1). */
  amount?: number;
}

export interface RecordQuestEventResult {
  quests: DailyQuest[];
  completedNow: DailyQuest[];
  progress: UserProgress;
  xpAwarded: number;
}

export async function recordQuestEvent(
  input: RecordQuestEventInput
): Promise<RecordQuestEventResult> {
  const db = await getDb();
  const today = getLocalDateKey();
  const quests = await ensureDailyQuests(today);
  const completedNow: DailyQuest[] = [];
  let xpAwarded = 0;

  const updated: DailyQuest[] = [];
  for (const quest of quests) {
    if (quest.type !== input.type) {
      updated.push(quest);
      continue;
    }
    const wasCompleted = quest.completed;
    const next = applyQuestProgress(quest, input.amount ?? 1);
    updated.push(next);
    if (!wasCompleted && next.completed) {
      completedNow.push(next);
    }
    await db.execute(
      "UPDATE daily_quests SET progress = $1, completed = $2 WHERE id = $3",
      [next.progress, next.completed ? 1 : 0, next.id]
    );
  }

  // Award quest completion XP (separate events, referenceId = quest id).
  for (const quest of completedNow) {
    const result = await awardXp({
      eventType: "quest_complete",
      referenceId: `quest:${quest.id}`,
      amount: quest.rewardXp,
    });
    xpAwarded += result.awarded;
  }

  const progress = await getUserProgress();
  return { quests: updated, completedNow, progress, xpAwarded };
}

export async function getGamificationSnapshot(): Promise<{
  progress: UserProgress;
  quests: DailyQuest[];
}> {
  const today = getLocalDateKey();
  const [progress, quests] = await Promise.all([
    getUserProgress(),
    ensureDailyQuests(today),
  ]);
  return { progress, quests };
}

export async function recordSessionComplete(): Promise<RecordQuestEventResult> {
  return recordQuestEvent({ type: "complete_session", amount: 1 });
}

export async function recordComboAchieved(): Promise<RecordQuestEventResult> {
  return recordQuestEvent({ type: "combo_streak", amount: 1 });
}

export async function recordRepairOrReview(
  amount: number = 1
): Promise<RecordQuestEventResult> {
  return recordQuestEvent({ type: "repair_or_cards", amount });
}

export function summarizeReward(opts: {
  xpGained: number;
  comboBonusXp?: number;
  accuracyPercent?: number;
  nodeCompleted?: boolean;
  nodeRepaired?: boolean;
  leveledUp?: boolean;
  newLevel?: number;
  completedQuestTitles?: string[];
  dailyXp: number;
  dailyGoal: number;
  streakCount: number;
  streakFreezeUsed?: boolean;
}): QuestRewardSummary {
  return createRewardSummary({
    xpGained: opts.xpGained,
    comboBonusXp: opts.comboBonusXp ?? 0,
    accuracyPercent: opts.accuracyPercent ?? 0,
    nodeCompleted: opts.nodeCompleted ?? false,
    nodeRepaired: opts.nodeRepaired ?? false,
    leveledUp: opts.leveledUp ?? false,
    newLevel: opts.newLevel ?? 1,
    completedQuestTitles: opts.completedQuestTitles ?? [],
    dailyXp: opts.dailyXp,
    dailyGoal: opts.dailyGoal,
    streakCount: opts.streakCount,
    streakFreezeUsed: opts.streakFreezeUsed ?? false,
  });
}
