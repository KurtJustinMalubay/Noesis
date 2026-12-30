import { useCallback, useEffect, useState } from "react";
import type { DailyQuest, UserProgress } from "../types/gamification";
import { isBrowserDevPreview } from "../db/client";
import {
  getGamificationSnapshot,
  recordComboAchieved,
  recordRepairOrReview,
  recordSessionComplete,
  setDailyGoal,
} from "../db/repositories/gamificationRepo";

const PREVIEW_PROGRESS: UserProgress = {
  id: 1,
  xp: 540,
  level: 3,
  streakCount: 6,
  streakFreezes: 1,
  dailyXp: 30,
  dailyGoal: 50,
  lastActiveDate: new Date().toISOString().slice(0, 10),
};

const PREVIEW_QUESTS: DailyQuest[] = [
  {
    id: "preview-1",
    date: PREVIEW_PROGRESS.lastActiveDate ?? "",
    type: "complete_session",
    title: "Complete 1 study session",
    progress: 1,
    target: 1,
    rewardXp: 20,
    completed: true,
  },
  {
    id: "preview-2",
    date: PREVIEW_PROGRESS.lastActiveDate ?? "",
    type: "combo_streak",
    title: "Hit a 3-answer combo",
    progress: 0,
    target: 1,
    rewardXp: 15,
    completed: false,
  },
  {
    id: "preview-3",
    date: PREVIEW_PROGRESS.lastActiveDate ?? "",
    type: "repair_or_cards",
    title: "Repair a node or review 5 cards",
    progress: 2,
    target: 5,
    rewardXp: 25,
    completed: false,
  },
];

interface GamificationState {
  progress: UserProgress | null;
  quests: DailyQuest[];
  loading: boolean;
  error: string | null;
}

const DEFAULT_STATE: GamificationState = {
  progress: null,
  quests: [],
  loading: true,
  error: null,
};

export function useGamification() {
  const [state, setState] = useState<GamificationState>(DEFAULT_STATE);

  const refresh = useCallback(async () => {
    if (isBrowserDevPreview()) {
      setState({
        progress: PREVIEW_PROGRESS,
        quests: PREVIEW_QUESTS,
        loading: false,
        error: null,
      });
      return { progress: PREVIEW_PROGRESS, quests: PREVIEW_QUESTS };
    }
    try {
      const snapshot = await getGamificationSnapshot();
      setState({
        progress: snapshot.progress,
        quests: snapshot.quests,
        loading: false,
        error: null,
      });
      return snapshot;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setState((prev) => ({ ...prev, loading: false, error: message }));
      return null;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const handler = () => {
      void refresh();
    };
    window.addEventListener("gamification:updated", handler);
    return () => window.removeEventListener("gamification:updated", handler);
  }, [refresh]);

  const updateDailyGoal = useCallback(async (goal: number) => {
    const progress = await setDailyGoal(goal);
    setState((prev) => ({ ...prev, progress }));
    window.dispatchEvent(new CustomEvent("gamification:updated"));
    return progress;
  }, []);

  const completeSession = useCallback(async () => {
    const result = await recordSessionComplete();
    window.dispatchEvent(new CustomEvent("gamification:updated"));
    return result;
  }, []);

  const comboAchieved = useCallback(async () => {
    const result = await recordComboAchieved();
    window.dispatchEvent(new CustomEvent("gamification:updated"));
    return result;
  }, []);

  const repairOrReview = useCallback(async (amount = 1) => {
    const result = await recordRepairOrReview(amount);
    window.dispatchEvent(new CustomEvent("gamification:updated"));
    return result;
  }, []);

  return {
    ...state,
    refresh,
    updateDailyGoal,
    completeSession,
    comboAchieved,
    repairOrReview,
  };
}

export function emitGamificationUpdate(): void {
  window.dispatchEvent(new CustomEvent("gamification:updated"));
}
