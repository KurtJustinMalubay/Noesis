import { getDb } from "../client";
import type {
  DailyQuest,
  DailyQuestContext,
  DailyQuestType,
  QuestRewardSummary,
  UserProgress,
  XpEventType,
} from "../../types/gamification";
import {
  INK_AMOUNTS,
  STREAK_STITCH_INK_COST,
  WARMUP_BOOST_DURATION_MS,
  XP_AMOUNTS,
  applyQuestProgress,
  applyStreakForDailyGoal,
  applyWarmupBoost,
  buildDailyQuestsForDate,
  canStitchStreak,
  computeLevel,
  createRewardSummary,
  getLocalDateKey,
  xpForEvent,
} from "../../lib/gamification";

interface UserProgressRow {
  id: number;
  xp: number;
  level: number;
  streak_count: number;
  streak_freezes: number;
  daily_xp: number;
  daily_goal: number;
  last_active_date: string | null;
  ink_balance?: number;
  longest_streak?: number;
  total_focus_minutes?: number;
  warmup_boost_until?: number | null;
  broken_streak_count?: number;
  broken_streak_date?: string | null;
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

const PROGRESS_SELECT_SQL = `
  SELECT
    id, xp, level, streak_count, streak_freezes, daily_xp, daily_goal, last_active_date,
    COALESCE(ink_balance, 0) AS ink_balance,
    COALESCE(longest_streak, streak_count) AS longest_streak,
    COALESCE(total_focus_minutes, 0) AS total_focus_minutes,
    warmup_boost_until,
    COALESCE(broken_streak_count, 0) AS broken_streak_count,
    broken_streak_date
  FROM user_progress
  WHERE id = 1
`;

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
    inkBalance: Number(row.ink_balance ?? 0),
    longestStreak: Number(row.longest_streak ?? row.streak_count ?? 0),
    totalFocusMinutes: Number(row.total_focus_minutes ?? 0),
    warmupBoostUntil:
      typeof row.warmup_boost_until === "number" ? row.warmup_boost_until : null,
    brokenStreakCount: Number(row.broken_streak_count ?? 0),
    brokenStreakDate: row.broken_streak_date ?? null,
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
  const rows = await db.select<UserProgressRow[]>(PROGRESS_SELECT_SQL);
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
    inkBalance: 0,
    longestStreak: 0,
    totalFocusMinutes: 0,
    warmupBoostUntil: null,
    brokenStreakCount: 0,
    brokenStreakDate: null,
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

async function loadAdaptiveQuestContext(today: string): Promise<DailyQuestContext> {
  try {
    const db = await getDb();
    const [examRows, inProgressRows, weakQuizRows, dueCardRows, ritualRows] =
      await Promise.all([
        db.select<Array<{ title: string; due_date: string }>>(
          `SELECT w.title, c.due_date
           FROM calendar_events c
           JOIN workspaces w ON w.id = c.workspace_id
           WHERE c.is_completed = 0
             AND c.event_type IN ('exam', 'quiz')
             AND c.due_date >= $1
             AND w.archived_at IS NULL
           ORDER BY c.due_date ASC
           LIMIT 1`,
          [today]
        ),
        db.select<Array<{ title: string }>>(
          `SELECT n.title
           FROM nodes n
           JOIN workspaces w ON w.id = n.workspace_id
           WHERE n.status = 'in_progress'
             AND n.archived_at IS NULL
             AND w.archived_at IS NULL
           ORDER BY n.updated_at DESC
           LIMIT 1`
        ),
        db.select<Array<{ title: string; score: number }>>(
          `SELECT n.title, COALESCE(q.score, q.best_score) AS score
           FROM node_quizzes q
           JOIN nodes n ON n.id = q.node_id
           JOIN workspaces w ON w.id = n.workspace_id
           WHERE q.attempt_count > 0
             AND n.archived_at IS NULL
             AND w.archived_at IS NULL
             AND COALESCE(q.score, q.best_score) < 0.75
           ORDER BY COALESCE(q.score, q.best_score) ASC
           LIMIT 1`
        ),
        db.select<Array<{ count: number }>>(
          `SELECT COUNT(*) AS count
           FROM flashcards f
           JOIN nodes n ON n.id = f.node_id
           JOIN workspaces w ON w.id = n.workspace_id
           WHERE f.next_review_at <= $1
             AND n.archived_at IS NULL
             AND w.archived_at IS NULL`,
          [Date.now()]
        ),
        db.select<Array<{ completed_at: number | null }>>(
          "SELECT completed_at FROM daily_rituals WHERE date = $1 LIMIT 1",
          [today]
        ),
      ]);

    return {
      upcomingExamWorkspaceTitle: examRows[0]?.title ?? null,
      inProgressConceptTitle: inProgressRows[0]?.title ?? null,
      weakQuizTitle: weakQuizRows[0]?.title ?? null,
      weakQuizPercent:
        weakQuizRows[0] !== undefined ? Math.round(weakQuizRows[0].score * 100) : null,
      dueFlashcardCount: Number(dueCardRows[0]?.count ?? 0),
      warmupAvailable: true,
      warmupCompleted: Boolean(ritualRows[0]?.completed_at),
    };
  } catch {
    return {};
  }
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

  const context = await loadAdaptiveQuestContext(date);
  const quests = buildDailyQuestsForDate(date, context);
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

export async function upsertDailyActivityLog(opts: {
  date?: string;
  xpAdded?: number;
  dailyGoal?: number;
  focusMinutesAdded?: number;
  conceptsCompletedAdded?: number;
  cardsReviewedAdded?: number;
  warmupCompleted?: boolean;
  freezeUsed?: boolean;
}): Promise<void> {
  const db = await getDb();
  const date = opts.date ?? getLocalDateKey();
  const dailyGoal = opts.dailyGoal ?? 50;
  await db.execute(
    `INSERT INTO daily_activity_log (
       date, xp_earned, daily_goal, focus_minutes, concepts_completed, cards_reviewed, warmup_completed, freeze_used
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT(date) DO UPDATE SET
       xp_earned = daily_activity_log.xp_earned + excluded.xp_earned,
       daily_goal = excluded.daily_goal,
       focus_minutes = daily_activity_log.focus_minutes + excluded.focus_minutes,
       concepts_completed = daily_activity_log.concepts_completed + excluded.concepts_completed,
       cards_reviewed = daily_activity_log.cards_reviewed + excluded.cards_reviewed,
       warmup_completed = MAX(daily_activity_log.warmup_completed, excluded.warmup_completed),
       freeze_used = MAX(daily_activity_log.freeze_used, excluded.freeze_used)`,
    [
      date,
      Math.max(0, Math.round(opts.xpAdded ?? 0)),
      Math.max(1, Math.round(dailyGoal)),
      Math.max(0, Math.round(opts.focusMinutesAdded ?? 0)),
      Math.max(0, Math.round(opts.conceptsCompletedAdded ?? 0)),
      Math.max(0, Math.round(opts.cardsReviewedAdded ?? 0)),
      opts.warmupCompleted ? 1 : 0,
      opts.freezeUsed ? 1 : 0,
    ]
  );
}

export interface AwardXpInput {
  eventType: XpEventType;
  /** Stable reference to prevent double-awarding (e.g. nodeId, nodeId:pageIndex, quizQuestionId). */
  referenceId?: string | null;
  /** Override amount (used for quest_complete / focus_sprint variable rewards). */
  amount?: number;
  /** Optional bonus Ink earned alongside this event. */
  inkAmount?: number;
  /** When true, bypass duplicate guard (use sparingly). */
  allowDuplicate?: boolean;
  /** Disable 1.25x warmup boost (used for the warmup event itself). */
  skipBoost?: boolean;
}

export interface AwardXpResult {
  progress: UserProgress;
  awarded: number;
  inkAwarded: number;
  leveledUp: boolean;
  previousLevel: number;
  streakFreezeUsed: boolean;
  streakFreezeEarned: boolean;
  questsCompleted: DailyQuest[];
  warmupBoostApplied: boolean;
}

function defaultInkForEvent(eventType: XpEventType): number {
  switch (eventType) {
    case "daily_warmup":
      return INK_AMOUNTS.daily_warmup;
    case "boss_complete":
      return INK_AMOUNTS.boss_complete;
    case "node_repair":
      return INK_AMOUNTS.node_repair;
    case "full_day_bonus":
      return INK_AMOUNTS.full_day_bonus;
    default:
      return 0;
  }
}

export async function awardXp(input: AwardXpInput): Promise<AwardXpResult> {
  const db = await getDb();
  const baseAmount = Math.max(0, Math.round(input.amount ?? xpForEvent(input.eventType)));
  const referenceId = input.referenceId ?? null;
  const today = getLocalDateKey();

  if (baseAmount === 0 && (input.inkAmount ?? 0) === 0) {
    const progress = await getUserProgress();
    return {
      progress,
      awarded: 0,
      inkAwarded: 0,
      leveledUp: false,
      previousLevel: progress.level,
      streakFreezeUsed: false,
      streakFreezeEarned: false,
      questsCompleted: [],
      warmupBoostApplied: false,
    };
  }

  if (!input.allowDuplicate && referenceId) {
    const exists = await hasXpEvent(referenceId, input.eventType);
    if (exists) {
      const progress = await getUserProgress();
      return {
        progress,
        awarded: 0,
        inkAwarded: 0,
        leveledUp: false,
        previousLevel: progress.level,
        streakFreezeUsed: false,
        streakFreezeEarned: false,
        questsCompleted: [],
        warmupBoostApplied: false,
      };
    }
  }

  const current = await getUserProgress();
  const previousLevel = current.level;
  const nowMs = Date.now();
  const boostedAmount =
    input.skipBoost || input.eventType === "daily_warmup"
      ? baseAmount
      : applyWarmupBoost(baseAmount, current.warmupBoostUntil, nowMs);
  const warmupBoostApplied = boostedAmount > baseAmount;

  const streak = applyStreakForDailyGoal({
    progress: current,
    today,
    xpAdded: boostedAmount,
  });

  const nextXp = current.xp + boostedAmount;
  const nextLevel = computeLevel(nextXp);
  const leveledUp = nextLevel > previousLevel;

  const inkAwarded =
    Math.max(0, Math.round(input.inkAmount ?? defaultInkForEvent(input.eventType))) +
    (leveledUp ? INK_AMOUNTS.level_up : 0);
  const nextInkBalance = current.inkBalance + inkAwarded;
  const nextWarmupBoostUntil =
    input.eventType === "daily_warmup"
      ? nowMs + WARMUP_BOOST_DURATION_MS
      : current.warmupBoostUntil;

  await db.execute(
    `UPDATE user_progress
     SET xp = $1,
         level = $2,
         streak_count = $3,
         streak_freezes = $4,
         daily_xp = $5,
         last_active_date = $6,
         ink_balance = $7,
         longest_streak = $8,
         warmup_boost_until = $9,
         broken_streak_count = $10,
         broken_streak_date = $11
     WHERE id = 1`,
    [
      nextXp,
      nextLevel,
      streak.streakCount,
      streak.streakFreezes,
      streak.dailyXp,
      streak.lastActiveDate,
      nextInkBalance,
      streak.longestStreak,
      nextWarmupBoostUntil,
      streak.brokenStreakCount,
      streak.brokenStreakDate,
    ]
  );

  await db.execute(
    `INSERT INTO xp_events (id, event_type, amount, reference_id, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      crypto.randomUUID(),
      input.eventType,
      boostedAmount,
      referenceId,
      new Date(nowMs).toISOString(),
    ]
  );

  await upsertDailyActivityLog({
    date: today,
    xpAdded: boostedAmount,
    dailyGoal: current.dailyGoal,
    conceptsCompletedAdded:
      input.eventType === "node_complete" || input.eventType === "boss_complete"
        ? 1
        : 0,
    warmupCompleted: input.eventType === "daily_warmup",
    freezeUsed: streak.streakFreezeUsed,
  }).catch(() => {});

  const progress = await getUserProgress();
  return {
    progress,
    awarded: boostedAmount,
    inkAwarded,
    leveledUp,
    previousLevel,
    streakFreezeUsed: streak.streakFreezeUsed,
    streakFreezeEarned: streak.streakFreezeEarned,
    questsCompleted: [],
    warmupBoostApplied,
  };
}

export async function addInkBalance(amount: number): Promise<UserProgress> {
  const db = await getDb();
  const safe = Math.max(0, Math.round(amount));
  if (safe > 0) {
    await db.execute(
      "UPDATE user_progress SET ink_balance = COALESCE(ink_balance, 0) + $1 WHERE id = 1",
      [safe]
    );
  }
  return getUserProgress();
}

export async function stitchBrokenStreak(opts?: {
  payWithInk?: boolean;
}): Promise<{ stitched: boolean; progress: UserProgress; reason?: string }> {
  const db = await getDb();
  const today = getLocalDateKey();
  const current = await getUserProgress();
  if (!canStitchStreak(current, today)) {
    return {
      stitched: false,
      progress: current,
      reason: "Recovery window expired.",
    };
  }
  const cost = opts?.payWithInk ? STREAK_STITCH_INK_COST : 0;
  if (cost > 0 && current.inkBalance < cost) {
    return {
      stitched: false,
      progress: current,
      reason: `Need ${cost} Ink to stitch your streak.`,
    };
  }
  const restored = Math.max(current.streakCount, current.brokenStreakCount);
  await db.execute(
    `UPDATE user_progress
     SET streak_count = $1,
         longest_streak = MAX(COALESCE(longest_streak, 0), $1),
         ink_balance = MAX(0, COALESCE(ink_balance, 0) - $2),
         broken_streak_count = 0,
         broken_streak_date = NULL,
         last_active_date = $3
     WHERE id = 1`,
    [restored, cost, today]
  );
  await upsertDailyActivityLog({
    date: today,
    dailyGoal: current.dailyGoal,
    freezeUsed: true,
  }).catch(() => {});
  return { stitched: true, progress: await getUserProgress() };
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
  inkAwarded: number;
  fullDayBonusAwarded: boolean;
}

export async function recordQuestEvent(
  input: RecordQuestEventInput
): Promise<RecordQuestEventResult> {
  const db = await getDb();
  const today = getLocalDateKey();
  const quests = await ensureDailyQuests(today);
  const completedNow: DailyQuest[] = [];
  let xpAwarded = 0;
  let inkAwarded = 0;
  let fullDayBonusAwarded = false;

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

  for (const quest of completedNow) {
    const result = await awardXp({
      eventType: "quest_complete",
      referenceId: `quest:${quest.id}`,
      amount: quest.rewardXp,
    });
    xpAwarded += result.awarded;
    inkAwarded += result.inkAwarded;
  }

  // Full-Day Crown bonus when all 3 daily goals complete.
  if (
    updated.length >= 3 &&
    updated.every((q) => q.completed) &&
    completedNow.length > 0
  ) {
    const bonus = await awardXp({
      eventType: "full_day_bonus",
      referenceId: `full-day:${today}`,
      amount: XP_AMOUNTS.full_day_bonus,
      inkAmount: INK_AMOUNTS.full_day_bonus,
      skipBoost: true,
    });
    if (bonus.awarded > 0) {
      xpAwarded += bonus.awarded;
      inkAwarded += bonus.inkAwarded;
      fullDayBonusAwarded = true;
    }
  }

  if (input.type === "repair_or_cards") {
    await upsertDailyActivityLog({
      date: today,
      cardsReviewedAdded: input.amount ?? 1,
    }).catch(() => {});
  }

  const progress = await getUserProgress();
  return {
    quests: updated,
    completedNow,
    progress,
    xpAwarded,
    inkAwarded,
    fullDayBonusAwarded,
  };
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
  inkEarned?: number;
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
  streakFreezeEarned?: boolean;
  flowMultiplier?: number;
}): QuestRewardSummary {
  return createRewardSummary({
    xpGained: opts.xpGained,
    inkEarned: opts.inkEarned ?? 0,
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
    streakFreezeEarned: opts.streakFreezeEarned ?? false,
    flowMultiplier: opts.flowMultiplier ?? 1,
  });
}
