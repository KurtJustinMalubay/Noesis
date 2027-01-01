import { INK_AMOUNTS } from "./gamification";

export interface MilestoneStats {
  totalXp: number;
  streakCount: number;
  longestStreak: number;
  totalFocusMinutes: number;
  conceptsMastered: number;
  bossesCleared: number;
  warmupsCompleted: number;
  cardsReviewed: number;
  spacesMastered: number;
  quizzesCompleted: number;
}

export type MilestoneKey =
  | "streak_habit"
  | "xp_scholar"
  | "focus_craft"
  | "boss_slayer"
  | "memory_keeper"
  | "concept_architect"
  | "ritual_keeper"
  | "space_seal_master";

export interface MilestoneDefinition {
  id: MilestoneKey;
  title: string;
  description: string;
  tiers: readonly [number, number, number]; // Bronze, Silver, Gold
  unit: string;
  getValue: (stats: MilestoneStats) => number;
}

export interface EvaluatedMilestone {
  definition: MilestoneDefinition;
  currentValue: number;
  tierUnlocked: 0 | 1 | 2 | 3;
  nextTarget: number | null;
  progressPercent: number;
  rewardInkForTier: (tier: 1 | 2 | 3) => number;
}

export const MILESTONE_DEFINITIONS: readonly MilestoneDefinition[] = [
  {
    id: "streak_habit",
    title: "Steady Flame",
    description: "Build consecutive days meeting your daily goal.",
    tiers: [3, 7, 30],
    unit: "days",
    getValue: (s) => Math.max(s.streakCount, s.longestStreak),
  },
  {
    id: "ritual_keeper",
    title: "Morning Ink",
    description: "Stamp Daily Warm-Up sessions across separate days.",
    tiers: [3, 14, 30],
    unit: "stamps",
    getValue: (s) => s.warmupsCompleted,
  },
  {
    id: "focus_craft",
    title: "Hourglass",
    description: "Log uninterrupted Focus Sprint minutes.",
    tiers: [30, 180, 600],
    unit: "min",
    getValue: (s) => s.totalFocusMinutes,
  },
  {
    id: "concept_architect",
    title: "Concept Architect",
    description: "Master concepts across your study paths.",
    tiers: [3, 15, 50],
    unit: "concepts",
    getValue: (s) => s.conceptsMastered,
  },
  {
    id: "memory_keeper",
    title: "Memory Keeper",
    description: "Review flashcards to keep learned ideas sharp.",
    tiers: [25, 100, 300],
    unit: "cards",
    getValue: (s) => s.cardsReviewed,
  },
  {
    id: "boss_slayer",
    title: "Archival Seal",
    description: "Clear Section Capstone Boss quizzes.",
    tiers: [1, 3, 10],
    unit: "bosses",
    getValue: (s) => s.bossesCleared,
  },
  {
    id: "xp_scholar",
    title: "Folio Volume",
    description: "Accumulate lifetime XP through real effort.",
    tiers: [250, 1000, 3000],
    unit: "XP",
    getValue: (s) => s.totalXp,
  },
  {
    id: "space_seal_master",
    title: "Complete Folio",
    description: "Reach 100% mastery in entire study spaces.",
    tiers: [1, 3, 5],
    unit: "spaces",
    getValue: (s) => s.spacesMastered,
  },
] as const;

export interface ShelfKeepsakeDefinition {
  id: string;
  title: string;
  unlockLabel: string;
  isUnlocked: (stats: MilestoneStats) => boolean;
}

export const SHELF_KEEPSAKES: readonly ShelfKeepsakeDefinition[] = [
  {
    id: "compass",
    title: "Brass Compass",
    unlockLabel: "7-day streak",
    isUnlocked: (s) => Math.max(s.streakCount, s.longestStreak) >= 7,
  },
  {
    id: "inkwell",
    title: "Glass Inkwell",
    unlockLabel: "500 total XP",
    isUnlocked: (s) => s.totalXp >= 500,
  },
  {
    id: "sandglass",
    title: "Desk Sandglass",
    unlockLabel: "3 focus hours",
    isUnlocked: (s) => s.totalFocusMinutes >= 180,
  },
  {
    id: "wax_seal",
    title: "Wax Seal",
    unlockLabel: "1 mastered space",
    isUnlocked: (s) => s.spacesMastered >= 1,
  },
  {
    id: "quill",
    title: "Pressed Quill",
    unlockLabel: "7 warm-up stamps",
    isUnlocked: (s) => s.warmupsCompleted >= 7,
  },
  {
    id: "tome",
    title: "Bound Tome",
    unlockLabel: "15 concepts mastered",
    isUnlocked: (s) => s.conceptsMastered >= 15,
  },
  {
    id: "astrolabe",
    title: "Astrolabe",
    unlockLabel: "3 bosses cleared",
    isUnlocked: (s) => s.bossesCleared >= 3,
  },
  {
    id: "fern",
    title: "Pressed Fern",
    unlockLabel: "30-day streak",
    isUnlocked: (s) => Math.max(s.streakCount, s.longestStreak) >= 30,
  },
] as const;

export function milestoneTierInkReward(tier: 1 | 2 | 3): number {
  if (tier === 3) return INK_AMOUNTS.milestone_gold;
  if (tier === 2) return INK_AMOUNTS.milestone_silver;
  return INK_AMOUNTS.milestone_bronze;
}

export function evaluateMilestones(stats: MilestoneStats): EvaluatedMilestone[] {
  return MILESTONE_DEFINITIONS.map((definition) => {
    const currentValue = Math.max(0, Math.floor(definition.getValue(stats)));
    const [t1, t2, t3] = definition.tiers;
    let tierUnlocked: 0 | 1 | 2 | 3 = 0;
    if (currentValue >= t3) tierUnlocked = 3;
    else if (currentValue >= t2) tierUnlocked = 2;
    else if (currentValue >= t1) tierUnlocked = 1;

    const nextTarget =
      tierUnlocked === 0
        ? t1
        : tierUnlocked === 1
          ? t2
          : tierUnlocked === 2
            ? t3
            : null;
    const progressPercent =
      nextTarget === null
        ? 100
        : Math.min(100, Math.round((currentValue / Math.max(1, nextTarget)) * 100));

    return {
      definition,
      currentValue,
      tierUnlocked,
      nextTarget,
      progressPercent,
      rewardInkForTier: milestoneTierInkReward,
    };
  });
}

export type SpaceMasteryTier = "none" | "bronze" | "silver" | "gold";

export function computeSpaceMasteryTier(
  masteredCount: number,
  nodeCount: number,
  dueCount: number = 0
): SpaceMasteryTier {
  if (nodeCount <= 0) return "none";
  const ratio = masteredCount / nodeCount;
  if (ratio >= 1 && dueCount === 0) return "gold";
  if (ratio >= 0.8) return "silver";
  if (ratio >= 0.5) return "bronze";
  return "none";
}

export function getTierLabel(tier: 0 | 1 | 2 | 3): string {
  if (tier === 3) return "Gold";
  if (tier === 2) return "Silver";
  if (tier === 1) return "Bronze";
  return "Locked";
}
