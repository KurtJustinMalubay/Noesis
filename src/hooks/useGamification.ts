import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { DailyQuest, DailyQuestType, UserProgress } from "../types/gamification";
import { isBrowserDevPreview } from "../db/client";
import {
  applyQuestProgress,
  canStitchStreak,
  computeLevel,
  DEFAULT_DAILY_GOAL,
  STREAK_STITCH_INK_COST,
} from "../lib/gamification";
import {
  getGamificationSnapshot,
  recordComboAchieved,
  recordRepairOrReview,
  recordSessionComplete,
  setDailyGoal,
  stitchBrokenStreak,
  type RecordQuestEventResult,
} from "../db/repositories/gamificationRepo";

const PREVIEW_DATE = new Date().toISOString().slice(0, 10);

const INITIAL_PREVIEW_PROGRESS: UserProgress = {
  id: 1,
  xp: 540,
  level: 3,
  streakCount: 6,
  streakFreezes: 1,
  dailyXp: 30,
  dailyGoal: 50,
  lastActiveDate: PREVIEW_DATE,
  inkBalance: 145,
  longestStreak: 9,
  totalFocusMinutes: 145,
  warmupBoostUntil: null,
  brokenStreakCount: 0,
  brokenStreakDate: null,
};

const INITIAL_PREVIEW_QUESTS: DailyQuest[] = [
  {
    id: "preview-1",
    date: PREVIEW_DATE,
    type: "complete_session",
    title: "Stamp today's Daily Warm-Up",
    progress: 0,
    target: 1,
    rewardXp: 20,
    completed: false,
  },
  {
    id: "preview-2",
    date: PREVIEW_DATE,
    type: "combo_streak",
    title: "Hit a Flow ×1.5 combo (3 in a row)",
    progress: 0,
    target: 1,
    rewardXp: 15,
    completed: false,
  },
  {
    id: "preview-3",
    date: PREVIEW_DATE,
    type: "repair_or_cards",
    title: "Review 5 due flashcards",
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

interface GamificationSnapshot {
  progress: UserProgress;
  quests: DailyQuest[];
}

const DEFAULT_STATE: GamificationState = {
  progress: null,
  quests: [],
  loading: true,
  error: null,
};

let storeState: GamificationState = DEFAULT_STATE;
let previewProgress: UserProgress = { ...INITIAL_PREVIEW_PROGRESS };
let previewQuests: DailyQuest[] = INITIAL_PREVIEW_QUESTS.map((q) => ({ ...q }));
const listeners = new Set<() => void>();
let inFlightFetch: Promise<GamificationSnapshot | null> | null = null;
let hasLoadedOnce = false;
let pendingRefresh = false;
let windowListenerAttached = false;
let storeMutationEpoch = 0;

function getStoreSnapshot(): GamificationState {
  return storeState;
}

function setStoreState(
  updater:
    | GamificationState
    | ((prev: GamificationState) => GamificationState)
): void {
  const next = typeof updater === "function" ? updater(storeState) : updater;
  if (
    next.progress === storeState.progress &&
    next.quests === storeState.quests &&
    next.loading === storeState.loading &&
    next.error === storeState.error
  ) {
    return;
  }
  storeState = next;
  for (const listener of listeners) {
    listener();
  }
}

async function refreshStore(opts?: {
  force?: boolean;
}): Promise<GamificationSnapshot | null> {
  if (isBrowserDevPreview()) {
    const snapshot = { progress: previewProgress, quests: previewQuests };
    hasLoadedOnce = true;
    setStoreState({
      progress: snapshot.progress,
      quests: snapshot.quests,
      loading: false,
      error: null,
    });
    return snapshot;
  }

  if (inFlightFetch) {
    if (opts?.force) {
      pendingRefresh = true;
    }
    return inFlightFetch;
  }

  const fetchPromise = (async (): Promise<GamificationSnapshot | null> => {
    const startEpoch = storeMutationEpoch;
    try {
      const snapshot = await getGamificationSnapshot();
      if (storeMutationEpoch !== startEpoch) {
        pendingRefresh = true;
        return null;
      }
      hasLoadedOnce = true;
      setStoreState({
        progress: snapshot.progress,
        quests: snapshot.quests,
        loading: false,
        error: null,
      });
      return snapshot;
    } catch (error) {
      if (storeMutationEpoch !== startEpoch) {
        pendingRefresh = true;
        return null;
      }
      hasLoadedOnce = true;
      const message = error instanceof Error ? error.message : String(error);
      setStoreState((prev) => ({
        ...prev,
        loading: false,
        error: message,
      }));
      return null;
    } finally {
      inFlightFetch = null;
      if (pendingRefresh) {
        pendingRefresh = false;
        void refreshStore({ force: false });
      }
    }
  })();

  inFlightFetch = fetchPromise;
  return fetchPromise;
}

function handleWindowGamificationUpdate(): void {
  void refreshStore({ force: true });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (
    listeners.size === 1 &&
    typeof window !== "undefined" &&
    !windowListenerAttached
  ) {
    window.addEventListener("gamification:updated", handleWindowGamificationUpdate);
    windowListenerAttached = true;
  }
  return () => {
    listeners.delete(listener);
    if (
      listeners.size === 0 &&
      typeof window !== "undefined" &&
      windowListenerAttached
    ) {
      window.removeEventListener(
        "gamification:updated",
        handleWindowGamificationUpdate
      );
      windowListenerAttached = false;
    }
  };
}

function applyPreviewQuestEvent(
  type: DailyQuestType,
  amount: number
): RecordQuestEventResult {
  const completedNow: DailyQuest[] = [];
  let xpAwarded = 0;

  previewQuests = previewQuests.map((quest) => {
    if (quest.type !== type) return quest;
    const wasCompleted = quest.completed;
    const next = applyQuestProgress(quest, amount);
    if (!wasCompleted && next.completed) {
      completedNow.push(next);
      xpAwarded += next.rewardXp;
    }
    return next;
  });

  if (xpAwarded > 0) {
    const nextXp = previewProgress.xp + xpAwarded;
    previewProgress = {
      ...previewProgress,
      xp: nextXp,
      level: computeLevel(nextXp),
      dailyXp: previewProgress.dailyXp + xpAwarded,
    };
  }

  storeMutationEpoch += 1;
  hasLoadedOnce = true;
  setStoreState({
    progress: previewProgress,
    quests: previewQuests,
    loading: false,
    error: null,
  });

  return {
    quests: previewQuests,
    completedNow,
    progress: previewProgress,
    xpAwarded,
    inkAwarded: 0,
    fullDayBonusAwarded: false,
  };
}

export function useGamification() {
  const state = useSyncExternalStore(
    subscribe,
    getStoreSnapshot,
    getStoreSnapshot
  );

  useEffect(() => {
    if (!hasLoadedOnce) {
      void refreshStore();
    }
  }, []);

  const refresh = useCallback(() => refreshStore({ force: true }), []);

  const updateDailyGoal = useCallback(async (goal: number) => {
    const finiteGoal = Number.isFinite(goal) ? goal : DEFAULT_DAILY_GOAL;
    if (isBrowserDevPreview()) {
      const safeGoal = Math.max(10, Math.min(500, Math.round(finiteGoal)));
      previewProgress = { ...previewProgress, dailyGoal: safeGoal };
      storeMutationEpoch += 1;
      hasLoadedOnce = true;
      setStoreState({
        progress: previewProgress,
        quests: previewQuests,
        loading: false,
        error: null,
      });
      return previewProgress;
    }
    const progress = await setDailyGoal(finiteGoal);
    storeMutationEpoch += 1;
    setStoreState((prev) => ({
      ...prev,
      progress,
      loading: false,
      error: null,
    }));
    if (!hasLoadedOnce) {
      void refreshStore();
    }
    return progress;
  }, []);

  const completeSession = useCallback(async () => {
    if (isBrowserDevPreview()) {
      return applyPreviewQuestEvent("complete_session", 1);
    }
    const result = await recordSessionComplete();
    storeMutationEpoch += 1;
    hasLoadedOnce = true;
    setStoreState({
      progress: result.progress,
      quests: result.quests,
      loading: false,
      error: null,
    });
    return result;
  }, []);

  const comboAchieved = useCallback(async () => {
    if (isBrowserDevPreview()) {
      return applyPreviewQuestEvent("combo_streak", 1);
    }
    const result = await recordComboAchieved();
    storeMutationEpoch += 1;
    hasLoadedOnce = true;
    setStoreState({
      progress: result.progress,
      quests: result.quests,
      loading: false,
      error: null,
    });
    return result;
  }, []);

  const repairOrReview = useCallback(async (amount = 1) => {
    if (isBrowserDevPreview()) {
      return applyPreviewQuestEvent("repair_or_cards", amount);
    }
    const result = await recordRepairOrReview(amount);
    storeMutationEpoch += 1;
    hasLoadedOnce = true;
    setStoreState({
      progress: result.progress,
      quests: result.quests,
      loading: false,
      error: null,
    });
    return result;
  }, []);

  const stitchStreak = useCallback(async (payWithInk = true) => {
    if (isBrowserDevPreview()) {
      const today = new Date().toISOString().slice(0, 10);
      if (!canStitchStreak(previewProgress, today)) {
        return { stitched: false, progress: previewProgress, reason: "Expired." };
      }
      const cost = payWithInk ? STREAK_STITCH_INK_COST : 0;
      previewProgress = {
        ...previewProgress,
        streakCount: previewProgress.brokenStreakCount,
        inkBalance: Math.max(0, previewProgress.inkBalance - cost),
        brokenStreakCount: 0,
        brokenStreakDate: null,
      };
      storeMutationEpoch += 1;
      setStoreState({
        progress: previewProgress,
        quests: previewQuests,
        loading: false,
        error: null,
      });
      return { stitched: true, progress: previewProgress };
    }
    const res = await stitchBrokenStreak({ payWithInk });
    if (res.stitched) {
      storeMutationEpoch += 1;
      setStoreState((prev) => ({
        ...prev,
        progress: res.progress,
        loading: false,
        error: null,
      }));
    }
    return res;
  }, []);

  return {
    ...state,
    refresh,
    updateDailyGoal,
    completeSession,
    comboAchieved,
    repairOrReview,
    stitchStreak,
  };
}

export function emitGamificationUpdate(): void {
  if (listeners.size > 0) {
    void refreshStore({ force: true });
    return;
  }
  hasLoadedOnce = false;
}
