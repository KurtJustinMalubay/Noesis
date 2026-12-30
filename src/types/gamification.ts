export type XpEventType =
  | "lesson_slide"
  | "quiz_correct"
  | "combo_bonus"
  | "node_complete"
  | "node_repair"
  | "boss_complete"
  | "quest_complete";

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

export interface QuestRewardSummary {
  xpGained: number;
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
}
