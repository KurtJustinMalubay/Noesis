import assert from "node:assert/strict";
import {
  addCalendarDays,
  applyStreakForDailyGoal,
  applyWarmupBoost,
  buildDailyQuestsForDate,
  canStitchStreak,
  focusSprintReward,
  getFlowMultiplier,
  getWarmupBoostRemainingMinutes,
} from "../src/lib/gamification.ts";
import { buildDailyRitualBeats } from "../src/lib/dailyRitual.ts";
import { computeExamReadiness } from "../src/lib/examReadiness.ts";
import {
  buildHabitReminderMessage,
  shouldSendHabitReminder,
} from "../src/utils/habitReminders.ts";

// Flow multiplier thresholds
assert.equal(getFlowMultiplier(0), 1);
assert.equal(getFlowMultiplier(2), 1);
assert.equal(getFlowMultiplier(3), 1.5);
assert.equal(getFlowMultiplier(4), 1.5);
assert.equal(getFlowMultiplier(5), 2);
assert.equal(getFlowMultiplier(9), 2);

// Warm-up boost math
const now = 1_700_000_000_000;
assert.equal(applyWarmupBoost(20, null, now), 20);
assert.equal(applyWarmupBoost(20, now - 1000, now), 20);
assert.equal(applyWarmupBoost(20, now + 60_000, now), 25);
assert.equal(applyWarmupBoost(5, now + 60_000, now), 7); // ceil(6.25)
assert.equal(getWarmupBoostRemainingMinutes(now + 125_000, now), 3);

// Focus sprint rewards
assert.deepEqual(focusSprintReward(10), { xp: 15, ink: 5 });
assert.deepEqual(focusSprintReward(20), { xp: 25, ink: 10 });
assert.deepEqual(focusSprintReward(30), { xp: 35, ink: 15 });

// Calendar day arithmetic & Streak Stitch
assert.equal(addCalendarDays("2027-01-01", -1), "2026-12-31");
const broken = applyStreakForDailyGoal({
  progress: {
    streakCount: 12,
    streakFreezes: 0,
    dailyXp: 0,
    dailyGoal: 50,
    lastActiveDate: "2027-01-01",
    longestStreak: 12,
  },
  today: "2027-01-04",
  xpAdded: 10,
});
assert.equal(broken.streakReset, true);
assert.equal(broken.streakCount, 0);
assert.equal(broken.brokenStreakCount, 12);
assert.equal(broken.brokenStreakDate, "2027-01-04");
assert.equal(canStitchStreak(broken, "2027-01-04"), true);
assert.equal(canStitchStreak(broken, "2027-01-05"), true);
assert.equal(canStitchStreak(broken, "2027-01-06"), false);

// Adaptive daily quests
const quests = buildDailyQuestsForDate("2027-01-02", {
  upcomingExamWorkspaceTitle: "Marine Law",
  weakQuizTitle: "Hypothesis Testing",
  weakQuizPercent: 45,
  dueFlashcardCount: 12,
});
assert.equal(quests.length, 3);
assert.ok(quests[0].title.includes("Marine Law"));
assert.ok(quests[1].title.includes("Hypothesis Testing"));
assert.ok(quests[2].title.includes("5 due flashcards"));

// Daily ritual beats (zero AI cost, deduplicated)
const beats = buildDailyRitualBeats({
  date: "2027-01-02",
  weakQuizQuestions: [
    {
      id: "q1",
      node_id: "n1",
      node_title: "UNCLOS",
      workspace_id: "w1",
      workspace_title: "Marine Law",
      prompt: "Territorial sea limit?",
      options: ["12 nm", "24 nm"],
      correct_option_index: 0,
      score: 0.4,
    },
  ],
  dueFlashcards: [
    { id: "c1", node_id: "n1", front: "Define EEZ", back: "200 nm zone" },
    { id: "c2", node_id: "n1", front: "Define EEZ", back: "duplicate prompt" },
  ],
  activeConcepts: [
    {
      id: "n2",
      workspace_id: "w1",
      workspace_title: "Marine Law",
      title: "Flag State",
      summary_hint: "Registers and regulates vessels.",
    },
  ],
  maxBeats: 5,
});
assert.equal(beats.length, 3);
assert.equal(beats[0].kind, "quiz");
assert.equal(beats[1].kind, "flashcard");
assert.equal(beats[2].kind, "recall");

// Exam readiness
const readiness = computeExamReadiness({
  eventTitle: "Midterm",
  dueDate: "2027-01-08",
  daysAway: 6,
  workspaceId: "w1",
  workspaceTitle: "Marine Law",
  nodeCount: 10,
  masteredCount: 6,
  dueFlashcardCount: 2,
  averageQuizScore: 80,
});
assert.ok(readiness);
assert.equal(readiness!.readinessPercent, 70);
assert.equal(readiness!.dailyPaceConcepts, 1);
assert.equal(
  computeExamReadiness({
    eventTitle: "Far away",
    dueDate: "2027-02-01",
    daysAway: 30,
    workspaceId: "w1",
    workspaceTitle: "Marine Law",
    nodeCount: 10,
    masteredCount: 2,
    dueFlashcardCount: 0,
    averageQuizScore: null,
  }),
  null
);

// Habit reminder logic
const evening = new Date(2027, 0, 2, 20, 15, 0);
assert.equal(
  shouldSendHabitReminder({
    enabled: true,
    targetTime: "20:00",
    now: evening,
    todayKey: "2027-01-02",
    alreadySentDate: null,
    dailyXp: 15,
    dailyGoal: 50,
  }),
  true
);
assert.equal(
  shouldSendHabitReminder({
    enabled: true,
    targetTime: "20:00",
    now: evening,
    todayKey: "2027-01-02",
    alreadySentDate: null,
    dailyXp: 50,
    dailyGoal: 50,
  }),
  false
);
const msg = buildHabitReminderMessage({
  streakCount: 6,
  streakFreezes: 1,
  dailyXp: 25,
  dailyGoal: 50,
});
assert.ok(msg.body.includes("25 XP"));

console.log("verify_gamification_v2: OK");
