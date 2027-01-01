export type XpEventType =
  | "lesson_slide"
  | "quiz_correct"
  | "combo_bonus"
  | "node_complete"
  | "node_repair"
  | "boss_complete"
  | "quest_complete"
  | "daily_warmup"
  | "focus_sprint"
  | "clean_sweep"
  | "unaided_bonus"
  | "full_day_bonus"
  | "milestone_unlock";

export interface UserProgress {
  id: 1;
  xp: number;
  level: number;
  streakCount: number;
  streakFreezes: number;
  dailyXp: number;
  dailyGoal: number;
  /** YYYY-MM-DD local date */
  lastActiveDate: string | null;
  inkBalance: number;
  longestStreak: number;
  totalFocusMinutes: number;
  /** Epoch ms until which 1.25x Flow Boost from Daily Warm-Up is active. */
  warmupBoostUntil: number | null;
  /** Streak count lost within the 24h Streak Stitch recovery window. */
  brokenStreakCount: number;
  /** YYYY-MM-DD local date when the streak broke. */
  brokenStreakDate: string | null;
}

export type DailyQuestType =
  | "complete_session"
  | "combo_streak"
  | "repair_or_cards";

export interface DailyQuest {
  id: string;
  /** YYYY-MM-DD local date */
  date: string;
  type: DailyQuestType;
  title: string;
  progress: number;
  target: number;
  rewardXp: number;
  completed: boolean;
}

export interface DailyQuestContext {
  upcomingExamWorkspaceTitle?: string | null;
  upcomingExamDaysAway?: number | null;
  inProgressConceptTitle?: string | null;
  weakQuizTitle?: string | null;
  weakQuizPercent?: number | null;
  dueFlashcardCount?: number;
  warmupAvailable?: boolean;
  warmupCompleted?: boolean;
}

export interface XpEvent {
  id: string;
  eventType: XpEventType;
  amount: number;
  referenceId: string | null;
  createdAt: string;
}

export type PathNodeState =
  | "mastered"
  | "active"
  | "needs_review"
  | "locked"
  | "boss";

export interface PathNodeViewModel {
  id: string;
  title: string;
  summaryHint: string;
  sectionIndex: number;
  sectionLabel: string;
  state: PathNodeState;
  prereqCount: number;
  unlockedPrereqCount: number;
  isCheckpoint: boolean;
  xpReward: number;
}

export interface PayoffBonusLine {
  label: string;
  xp?: number;
  ink?: number;
}

export interface QuestRewardSummary {
  xpGained: number;
  inkEarned?: number;
  comboBonusXp: number;
  accuracyPercent: number;
  nodeCompleted: boolean;
  nodeRepaired: boolean;
  leveledUp: boolean;
  newLevel: number;
  completedQuestTitles: string[];
  dailyXp: number;
  dailyGoal: number;
  streakCount: number;
  streakFreezeUsed: boolean;
  streakFreezeEarned?: boolean;
  bonusLines?: PayoffBonusLine[];
  flowMultiplier?: number;
  warmupBoostActive?: boolean;
}

export interface DailyActivityDay {
  date: string;
  xpEarned: number;
  dailyGoal: number;
  focusMinutes: number;
  conceptsCompleted: number;
  cardsReviewed: number;
  warmupCompleted: boolean;
  freezeUsed: boolean;
}

export type DailyRitualBeatKind = "flashcard" | "quiz" | "recall";

export interface DailyRitualBeat {
  id: string;
  kind: DailyRitualBeatKind;
  workspaceId: string | null;
  workspaceTitle: string;
  nodeId: string | null;
  nodeTitle: string;
  prompt: string;
  /** Answer text (flashcard back, recall summary, or correct quiz option). */
  answer: string;
  /** Optional choices for quiz beats. */
  options?: string[];
  correctOptionIndex?: number;
  explanation?: string;
}

export interface DailyRitual {
  date: string;
  items: DailyRitualBeat[];
  completedAt: number | null;
  scorePercent: number | null;
}

export interface FocusSession {
  id: string;
  workspaceId: string | null;
  nodeId: string | null;
  targetMinutes: number;
  completedMinutes: number;
  completed: boolean;
  startedAt: number;
  endedAt: number | null;
}

export type MilestoneCategory = "milestone" | "section_boss" | "space_seal";

export interface MilestoneRecord {
  id: string;
  category: MilestoneCategory;
  tier: number;
  progress: number;
  unlockedAt: number | null;
}

export type AtelierCategory = "theme" | "sound" | "crest" | "utility";

export interface AtelierUnlock {
  itemId: string;
  category: AtelierCategory;
  unlockedAt: number;
}
