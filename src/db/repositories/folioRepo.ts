import { getDb, isBrowserDevPreview } from "../client";
import type {
  AtelierCategory,
  AtelierUnlock,
  DailyActivityDay,
  DailyRitual,
  DailyRitualBeat,
  MilestoneRecord,
  UserProgress,
} from "../../types/gamification";
import {
  MAX_STREAK_FREEZES,
  addCalendarDays,
  focusSprintReward,
  getLocalDateKey,
} from "../../lib/gamification";
import {
  buildDailyRitualBeats,
  type RitualConceptInput,
  type RitualFlashcardInput,
  type RitualQuizQuestionInput,
} from "../../lib/dailyRitual";
import {
  evaluateMilestones,
  type MilestoneStats,
} from "../../lib/milestones";
import { getAtelierItemById } from "../../lib/atelierCatalog";
import {
  awardXp,
  getUserProgress,
  recordRepairOrReview,
  recordSessionComplete,
  upsertDailyActivityLog,
} from "./gamificationRepo";

export interface HeatmapSummary {
  days: DailyActivityDay[];
  thisWeekXp: number;
  bestWeekXp: number;
  lastWeekXp: number;
  lastWeekActiveDays: number;
  lastWeekConcepts: number;
  lastWeekFocusMinutes: number;
}

const PREVIEW_HEATMAP_CACHE: DailyActivityDay[] = (() => {
  const today = getLocalDateKey();
  const days: DailyActivityDay[] = [];
  for (let offset = 83; offset >= 0; offset -= 1) {
    const date = addCalendarDays(today, -offset);
    const wave = (offset * 17 + 7) % 11;
    const xp = offset === 0 ? 30 : wave > 7 ? 65 : wave > 4 ? 40 : wave > 2 ? 18 : 0;
    days.push({
      date,
      xpEarned: xp,
      dailyGoal: 50,
      focusMinutes: xp >= 40 ? 20 : xp > 0 ? 10 : 0,
      conceptsCompleted: xp >= 50 ? 2 : xp > 0 ? 1 : 0,
      cardsReviewed: xp >= 40 ? 6 : xp > 0 ? 3 : 0,
      warmupCompleted: xp >= 25,
      freezeUsed: offset === 9,
    });
  }
  return days;
})();

const PREVIEW_UNLOCKS = new Set<string>();
let previewRitual: DailyRitual | null = null;

export async function getActivityHeatmap(weeks = 12): Promise<HeatmapSummary> {
  const totalDays = Math.max(7, weeks * 7);
  const today = getLocalDateKey();
  const startDate = addCalendarDays(today, -(totalDays - 1));

  let rows: DailyActivityDay[] = [];
  if (isBrowserDevPreview()) {
    rows = PREVIEW_HEATMAP_CACHE.slice(-totalDays);
  } else {
    const db = await getDb();
    const raw = await db.select<
      Array<{
        date: string;
        xp_earned: number;
        daily_goal: number;
        focus_minutes: number;
        concepts_completed: number;
        cards_reviewed: number;
        warmup_completed: number;
        freeze_used: number;
      }>
    >(
      `SELECT date, xp_earned, daily_goal, focus_minutes, concepts_completed, cards_reviewed, warmup_completed, freeze_used
       FROM daily_activity_log
       WHERE date >= $1 AND date <= $2
       ORDER BY date ASC`,
      [startDate, today]
    );
    const byDate = new Map<string, DailyActivityDay>();
    for (const r of raw) {
      byDate.set(r.date, {
        date: r.date,
        xpEarned: Number(r.xp_earned ?? 0),
        dailyGoal: Math.max(1, Number(r.daily_goal ?? 50)),
        focusMinutes: Number(r.focus_minutes ?? 0),
        conceptsCompleted: Number(r.concepts_completed ?? 0),
        cardsReviewed: Number(r.cards_reviewed ?? 0),
        warmupCompleted: r.warmup_completed === 1,
        freezeUsed: r.freeze_used === 1,
      });
    }
    for (let i = totalDays - 1; i >= 0; i -= 1) {
      const date = addCalendarDays(today, -i);
      rows.push(
        byDate.get(date) ?? {
          date,
          xpEarned: 0,
          dailyGoal: 50,
          focusMinutes: 0,
          conceptsCompleted: 0,
          cardsReviewed: 0,
          warmupCompleted: false,
          freezeUsed: false,
        }
      );
    }
  }

  let thisWeekXp = 0;
  let lastWeekXp = 0;
  let lastWeekActiveDays = 0;
  let lastWeekConcepts = 0;
  let lastWeekFocusMinutes = 0;
  let bestWeekXp = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const daysAgo = rows.length - 1 - i;
    const day = rows[i];
    if (daysAgo < 7) {
      thisWeekXp += day.xpEarned;
    } else if (daysAgo < 14) {
      lastWeekXp += day.xpEarned;
      if (day.xpEarned > 0) lastWeekActiveDays += 1;
      lastWeekConcepts += day.conceptsCompleted;
      lastWeekFocusMinutes += day.focusMinutes;
    }
  }

  for (let end = rows.length; end > 0; end -= 7) {
    const start = Math.max(0, end - 7);
    const weekSum = rows
      .slice(start, end)
      .reduce((acc, item) => acc + item.xpEarned, 0);
    if (weekSum > bestWeekXp) bestWeekXp = weekSum;
  }

  return {
    days: rows,
    thisWeekXp,
    bestWeekXp: Math.max(bestWeekXp, thisWeekXp),
    lastWeekXp,
    lastWeekActiveDays,
    lastWeekConcepts,
    lastWeekFocusMinutes,
  };
}

export async function getOrCreateDailyRitual(
  date: string = getLocalDateKey()
): Promise<DailyRitual> {
  if (isBrowserDevPreview()) {
    if (previewRitual && previewRitual.date === date) return previewRitual;
    previewRitual = {
      date,
      completedAt: null,
      scorePercent: null,
      items: [
        {
          id: `preview-ritual-1`,
          kind: "quiz",
          workspaceId: "preview-ws-marine-law",
          workspaceTitle: "Marine Law",
          nodeId: "preview-n1",
          nodeTitle: "Admiralty Law Basics",
          prompt: "Which UNCLOS zone extends up to 12 nautical miles from a state's baseline?",
          options: ["Territorial sea", "Exclusive economic zone", "Contiguous zone", "High seas"],
          correctOptionIndex: 0,
          answer: "Territorial sea",
          explanation: "The territorial sea grants sovereignty up to 12 nautical miles.",
        },
        {
          id: `preview-ritual-2`,
          kind: "flashcard",
          workspaceId: "preview-ws-quant",
          workspaceTitle: "Quantitative Methods",
          nodeId: "preview-q1",
          nodeTitle: "Hypothesis Testing",
          prompt: "What does a Type I error represent?",
          answer: "Rejecting a true null hypothesis (a false positive).",
        },
        {
          id: `preview-ritual-3`,
          kind: "recall",
          workspaceId: "preview-ws-marine-law",
          workspaceTitle: "Marine Law",
          nodeId: "preview-n3",
          nodeTitle: "Vessel Registration",
          prompt: "Summarize the main responsibility of a vessel's flag state.",
          answer: "Enforce safety, labor, and environmental regulations over ships flying its flag.",
        },
      ],
    };
    return previewRitual;
  }

  const db = await getDb();
  const existing = await db.select<
    Array<{ date: string; items_json: string; completed_at: number | null; score_percent: number | null }>
  >(
    "SELECT date, items_json, completed_at, score_percent FROM daily_rituals WHERE date = $1 LIMIT 1",
    [date]
  );
  if (existing[0]) {
    try {
      const items = JSON.parse(existing[0].items_json) as DailyRitualBeat[];
      if (Array.isArray(items) && items.length > 0) {
        return {
          date: existing[0].date,
          items,
          completedAt: existing[0].completed_at ?? null,
          scorePercent: existing[0].score_percent ?? null,
        };
      }
    } catch {
      // regenerate below if corrupted
    }
  }

  // Pull real local data for zero-AI-cost ritual beats.
  const [rawCards, rawQuizzes, rawConcepts] = await Promise.all([
    db.select<
      Array<{
        id: string;
        node_id: string;
        front: string;
        back: string;
        node_title: string;
        workspace_id: string;
        workspace_title: string;
      }>
    >(
      `SELECT f.id, f.node_id, f.front, f.back, n.title AS node_title, w.id AS workspace_id, w.title AS workspace_title
       FROM flashcards f
       JOIN nodes n ON n.id = f.node_id
       JOIN workspaces w ON w.id = n.workspace_id
       WHERE n.archived_at IS NULL AND w.archived_at IS NULL
       ORDER BY f.next_review_at ASC
       LIMIT 10`
    ),
    db.select<
      Array<{
        node_id: string;
        node_title: string;
        workspace_id: string;
        workspace_title: string;
        questions_json: string;
        score: number | null;
      }>
    >(
      `SELECT q.node_id, n.title AS node_title, w.id AS workspace_id, w.title AS workspace_title, q.questions_json, COALESCE(q.score, q.best_score) AS score
       FROM node_quizzes q
       JOIN nodes n ON n.id = q.node_id
       JOIN workspaces w ON w.id = n.workspace_id
       WHERE n.archived_at IS NULL AND w.archived_at IS NULL
       ORDER BY COALESCE(q.score, q.best_score) ASC
       LIMIT 6`
    ),
    db.select<RitualConceptInput[]>(
      `SELECT n.id, n.workspace_id, w.title AS workspace_title, n.title, n.summary_hint
       FROM nodes n
       JOIN workspaces w ON w.id = n.workspace_id
       WHERE n.archived_at IS NULL AND w.archived_at IS NULL AND n.status != 'locked'
       ORDER BY CASE n.status WHEN 'in_progress' THEN 0 WHEN 'unlocked' THEN 1 ELSE 2 END, n.updated_at DESC
       LIMIT 8`
    ),
  ]);

  const quizInputs: RitualQuizQuestionInput[] = [];
  for (const row of rawQuizzes) {
    try {
      const parsed = JSON.parse(row.questions_json) as Array<Record<string, unknown>>;
      if (!Array.isArray(parsed)) continue;
      for (const q of parsed) {
        const options = Array.isArray(q.options)
          ? q.options.filter((opt): opt is string => typeof opt === "string")
          : [];
        const correctIdx =
          typeof q.correctIndex === "number"
            ? q.correctIndex
            : typeof q.correctOptionIndex === "number"
              ? q.correctOptionIndex
              : typeof q.answerIndex === "number"
                ? q.answerIndex
                : -1;
        if (
          typeof q.prompt === "string" &&
          options.length >= 2 &&
          correctIdx >= 0 &&
          correctIdx < options.length
        ) {
          quizInputs.push({
            id: typeof q.id === "string" ? q.id : `${row.node_id}:${quizInputs.length}`,
            node_id: row.node_id,
            node_title: row.node_title,
            workspace_id: row.workspace_id,
            workspace_title: row.workspace_title,
            prompt: q.prompt,
            options,
            correct_option_index: correctIdx,
            explanation: typeof q.explanation === "string" ? q.explanation : undefined,
            score: row.score,
          });
        }
      }
    } catch {
      // skip malformed quiz payload
    }
  }

  const cardInputs: RitualFlashcardInput[] = rawCards.map((c) => ({
    id: c.id,
    node_id: c.node_id,
    node_title: c.node_title,
    workspace_id: c.workspace_id,
    workspace_title: c.workspace_title,
    front: c.front,
    back: c.back,
  }));

  const items = buildDailyRitualBeats({
    date,
    dueFlashcards: cardInputs,
    weakQuizQuestions: quizInputs,
    activeConcepts: rawConcepts,
    maxBeats: 5,
  });

  if (items.length > 0) {
    await db.execute(
      `INSERT OR REPLACE INTO daily_rituals (date, items_json, completed_at, score_percent)
       VALUES ($1, $2, NULL, NULL)`,
      [date, JSON.stringify(items)]
    );
  }

  return { date, items, completedAt: null, scorePercent: null };
}

export async function completeDailyRitual(
  date: string,
  scorePercent: number
): Promise<{
  xpAwarded: number;
  inkAwarded: number;
  progress: UserProgress | null;
}> {
  const safeScore = Math.max(0, Math.min(100, Math.round(scorePercent)));
  if (isBrowserDevPreview()) {
    if (previewRitual && previewRitual.date === date) {
      previewRitual = {
        ...previewRitual,
        completedAt: Date.now(),
        scorePercent: safeScore,
      };
    }
    return { xpAwarded: 25, inkAwarded: 10, progress: null };
  }

  const db = await getDb();
  await db.execute(
    "UPDATE daily_rituals SET completed_at = $1, score_percent = $2 WHERE date = $3",
    [Date.now(), safeScore, date]
  );

  const reward = await awardXp({
    eventType: "daily_warmup",
    referenceId: `warmup:${date}`,
    skipBoost: true,
  });
  await recordSessionComplete().catch(() => null);
  await recordRepairOrReview(1).catch(() => null);

  return {
    xpAwarded: reward.awarded,
    inkAwarded: reward.inkAwarded,
    progress: reward.progress,
  };
}

export async function recordFocusSprintCompletion(opts: {
  targetMinutes: number;
  completedMinutes: number;
  workspaceId?: string | null;
  nodeId?: string | null;
}): Promise<{ xpAwarded: number; inkAwarded: number }> {
  const reward = focusSprintReward(opts.targetMinutes);
  const safeMinutes = Math.max(1, Math.round(opts.completedMinutes));
  if (isBrowserDevPreview()) {
    return { xpAwarded: reward.xp, inkAwarded: reward.ink };
  }

  const db = await getDb();
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.execute(
    `INSERT INTO focus_sessions (id, workspace_id, node_id, target_minutes, completed_minutes, completed, started_at, ended_at)
     VALUES ($1, $2, $3, $4, $5, 1, $6, $7)`,
    [
      id,
      opts.workspaceId ?? null,
      opts.nodeId ?? null,
      Math.round(opts.targetMinutes),
      safeMinutes,
      now - safeMinutes * 60_000,
      now,
    ]
  );
  await db.execute(
    "UPDATE user_progress SET total_focus_minutes = COALESCE(total_focus_minutes, 0) + $1 WHERE id = 1",
    [safeMinutes]
  );
  await upsertDailyActivityLog({
    date: getLocalDateKey(),
    focusMinutesAdded: safeMinutes,
  }).catch(() => {});

  const xpResult = await awardXp({
    eventType: "focus_sprint",
    referenceId: `focus:${id}`,
    amount: reward.xp,
    inkAmount: reward.ink,
  });
  return { xpAwarded: xpResult.awarded, inkAwarded: xpResult.inkAwarded };
}

export async function getMilestoneStats(): Promise<MilestoneStats> {
  if (isBrowserDevPreview()) {
    return {
      totalXp: 540,
      streakCount: 6,
      longestStreak: 9,
      totalFocusMinutes: 145,
      conceptsMastered: 8,
      bossesCleared: 1,
      warmupsCompleted: 5,
      cardsReviewed: 42,
      spacesMastered: 0,
      quizzesCompleted: 4,
    };
  }
  const db = await getDb();
  const [progress, nodeRows, bossRows, activityRows, quizRows, spaceRows] =
    await Promise.all([
      getUserProgress(),
      db.select<Array<{ count: number }>>(
        "SELECT COUNT(*) AS count FROM nodes WHERE status = 'mastered' AND archived_at IS NULL"
      ),
      db.select<Array<{ count: number }>>(
        "SELECT COUNT(*) AS count FROM milestones WHERE category = 'section_boss' AND unlocked_at IS NOT NULL"
      ),
      db.select<Array<{ warmups: number; cards: number; focus: number }>>(
        `SELECT
           COALESCE(SUM(warmup_completed), 0) AS warmups,
           COALESCE(SUM(cards_reviewed), 0) AS cards,
           COALESCE(SUM(focus_minutes), 0) AS focus
         FROM daily_activity_log`
      ),
      db.select<Array<{ count: number }>>(
        "SELECT COUNT(*) AS count FROM node_quizzes WHERE attempt_count > 0"
      ),
      db.select<Array<{ total: number; mastered: number }>>(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN n.status = 'mastered' THEN 1 ELSE 0 END) AS mastered
         FROM workspaces w
         JOIN nodes n ON n.workspace_id = w.id AND n.archived_at IS NULL
         WHERE w.archived_at IS NULL
         GROUP BY w.id`
      ),
    ]);

  const spacesMastered = spaceRows.filter(
    (s) => s.total > 0 && s.mastered >= s.total
  ).length;

  return {
    totalXp: progress.xp,
    streakCount: progress.streakCount,
    longestStreak: Math.max(progress.longestStreak, progress.streakCount),
    totalFocusMinutes: Math.max(
      progress.totalFocusMinutes,
      Number(activityRows[0]?.focus ?? 0)
    ),
    conceptsMastered: Number(nodeRows[0]?.count ?? 0),
    bossesCleared: Number(bossRows[0]?.count ?? 0),
    warmupsCompleted: Number(activityRows[0]?.warmups ?? 0),
    cardsReviewed: Number(activityRows[0]?.cards ?? 0),
    spacesMastered,
    quizzesCompleted: Number(quizRows[0]?.count ?? 0),
  };
}

export async function recordSectionBossCleared(
  workspaceId: string,
  sectionIndex: number
): Promise<{ alreadyCleared: boolean; xpAwarded: number; inkAwarded: number }> {
  const id = `boss:${workspaceId}:${sectionIndex}`;
  if (isBrowserDevPreview()) {
    return { alreadyCleared: false, xpAwarded: 50, inkAwarded: 20 };
  }
  const db = await getDb();
  const existing = await db.select<Array<{ id: string }>>(
    "SELECT id FROM milestones WHERE id = $1 LIMIT 1",
    [id]
  );
  if (existing.length > 0) {
    return { alreadyCleared: true, xpAwarded: 0, inkAwarded: 0 };
  }
  await db.execute(
    `INSERT OR IGNORE INTO milestones (id, category, tier, progress, unlocked_at)
     VALUES ($1, 'section_boss', 1, 1, $2)`,
    [id, Date.now()]
  );
  const reward = await awardXp({
    eventType: "boss_complete",
    referenceId: id,
  });
  return {
    alreadyCleared: false,
    xpAwarded: reward.awarded,
    inkAwarded: reward.inkAwarded,
  };
}

export async function getClearedBossSections(
  workspaceId: string
): Promise<Set<number>> {
  if (isBrowserDevPreview()) return new Set();
  const db = await getDb();
  const prefix = `boss:${workspaceId}:`;
  const rows = await db.select<Array<{ id: string }>>(
    "SELECT id FROM milestones WHERE category = 'section_boss' AND id LIKE $1",
    [`${prefix}%`]
  );
  const result = new Set<number>();
  for (const row of rows) {
    const num = Number(row.id.slice(prefix.length));
    if (Number.isFinite(num)) result.add(num);
  }
  return result;
}

export async function syncMilestonesAndAwardInk(): Promise<{
  newlyUnlocked: string[];
  inkEarned: number;
}> {
  if (isBrowserDevPreview()) return { newlyUnlocked: [], inkEarned: 0 };
  const db = await getDb();
  const stats = await getMilestoneStats();
  const evaluated = evaluateMilestones(stats);
  const existingRows = await db.select<
    Array<{ id: string; category: string; tier: number; progress: number; unlocked_at: number | null }>
  >("SELECT id, category, tier, progress, unlocked_at FROM milestones WHERE category = 'milestone'");
  const existingMap = new Map<string, MilestoneRecord>(
    existingRows.map((r) => [
      r.id,
      {
        id: r.id,
        category: "milestone",
        tier: Number(r.tier ?? 0),
        progress: Number(r.progress ?? 0),
        unlockedAt: r.unlocked_at ?? null,
      },
    ])
  );

  const newlyUnlocked: string[] = [];
  let inkEarned = 0;

  for (const item of evaluated) {
    const id = `ms:${item.definition.id}`;
    const prevTier = existingMap.get(id)?.tier ?? 0;
    if (item.tierUnlocked > prevTier) {
      let tierInk = 0;
      for (let t = prevTier + 1; t <= item.tierUnlocked; t += 1) {
        tierInk += item.rewardInkForTier(t as 1 | 2 | 3);
      }
      inkEarned += tierInk;
      newlyUnlocked.push(item.definition.title);
      await db.execute(
        `INSERT INTO milestones (id, category, tier, progress, unlocked_at)
         VALUES ($1, 'milestone', $2, $3, $4)
         ON CONFLICT(id) DO UPDATE SET
           tier = excluded.tier,
           progress = excluded.progress,
           unlocked_at = excluded.unlocked_at`,
        [id, item.tierUnlocked, item.currentValue, Date.now()]
      );
      await awardXp({
        eventType: "milestone_unlock",
        referenceId: `${id}:tier:${item.tierUnlocked}`,
        amount: 25,
        inkAmount: tierInk,
        skipBoost: true,
      });
    }
  }
  return { newlyUnlocked, inkEarned };
}

export async function getAtelierUnlocks(): Promise<AtelierUnlock[]> {
  if (isBrowserDevPreview()) {
    return [...PREVIEW_UNLOCKS].map((itemId) => ({
      itemId,
      category: (itemId.split(":")[0] as AtelierCategory) || "theme",
      unlockedAt: Date.now(),
    }));
  }
  const db = await getDb();
  const rows = await db.select<
    Array<{ item_id: string; category: AtelierCategory; unlocked_at: number }>
  >("SELECT item_id, category, unlocked_at FROM atelier_unlocks");
  return rows.map((r) => ({
    itemId: r.item_id,
    category: r.category,
    unlockedAt: r.unlocked_at,
  }));
}

export async function purchaseAtelierItem(
  itemId: string
): Promise<{ ok: boolean; error?: string; progress: UserProgress }> {
  const item = getAtelierItemById(itemId);
  if (!item) {
    return {
      ok: false,
      error: "Item not found.",
      progress: await getUserProgress(),
    };
  }
  if (isBrowserDevPreview()) {
    PREVIEW_UNLOCKS.add(itemId);
    return { ok: true, progress: await getUserProgress() };
  }

  const db = await getDb();
  const current = await getUserProgress();

  if (item.id === "utility:streak_freeze") {
    if (current.streakFreezes >= MAX_STREAK_FREEZES) {
      return {
        ok: false,
        error: `Already holding the maximum of ${MAX_STREAK_FREEZES} freezes.`,
        progress: current,
      };
    }
    if (current.inkBalance < item.costInk) {
      return {
        ok: false,
        error: `Need ${item.costInk} Ink (you have ${current.inkBalance}).`,
        progress: current,
      };
    }
    await db.execute(
      `UPDATE user_progress
       SET ink_balance = MAX(0, COALESCE(ink_balance, 0) - $1),
           streak_freezes = MIN($2, streak_freezes + 1)
       WHERE id = 1`,
      [item.costInk, MAX_STREAK_FREEZES]
    );
    return { ok: true, progress: await getUserProgress() };
  }

  const existing = await db.select<Array<{ item_id: string }>>(
    "SELECT item_id FROM atelier_unlocks WHERE item_id = $1 LIMIT 1",
    [item.id]
  );
  if (existing.length > 0) {
    return { ok: true, progress: current };
  }
  if (current.inkBalance < item.costInk) {
    return {
      ok: false,
      error: `Need ${item.costInk} Ink (you have ${current.inkBalance}).`,
      progress: current,
    };
  }

  await db.execute(
    "UPDATE user_progress SET ink_balance = MAX(0, COALESCE(ink_balance, 0) - $1) WHERE id = 1",
    [item.costInk]
  );
  await db.execute(
    "INSERT OR IGNORE INTO atelier_unlocks (item_id, category, unlocked_at) VALUES ($1, $2, $3)",
    [item.id, item.category, Date.now()]
  );

  return { ok: true, progress: await getUserProgress() };
}
