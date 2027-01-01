import { useCallback, useSyncExternalStore } from "react";
import { recordFocusSprintCompletion } from "../db/repositories/folioRepo";
import { emitGamificationUpdate } from "./useGamification";
import { playCompleteCue, playTapCue } from "../lib/sound";
import { hapticSuccess } from "../lib/haptics";
import { sendNativeNotification } from "../utils/nativeNotifications";

const STORAGE_KEY = "noesis.focusSprint.v1";

export interface FocusSprintContext {
  workspaceId?: string | null;
  nodeId?: string | null;
  label?: string | null;
}

interface StoredSprintState {
  targetMinutes: number;
  running: boolean;
  /** Epoch ms when timer hits 0 (only used while running === true). */
  endAtMs: number | null;
  /** Remaining seconds when paused. */
  pausedRemainingSec: number;
  startedAtMs: number;
  workspaceId: string | null;
  nodeId: string | null;
  label: string | null;
  completedToast: {
    targetMinutes: number;
    xpAwarded: number;
    inkAwarded: number;
    completedAt: number;
  } | null;
}

export interface FocusSprintSnapshot {
  active: boolean;
  running: boolean;
  targetMinutes: number;
  remainingSeconds: number;
  elapsedSeconds: number;
  progressRatio: number;
  formattedRemaining: string;
  workspaceId: string | null;
  nodeId: string | null;
  label: string | null;
  completedToast: StoredSprintState["completedToast"];
}

const DEFAULT_STORED: StoredSprintState = {
  targetMinutes: 0,
  running: false,
  endAtMs: null,
  pausedRemainingSec: 0,
  startedAtMs: 0,
  workspaceId: null,
  nodeId: null,
  label: null,
  completedToast: null,
};

function readStored(): StoredSprintState {
  if (typeof window === "undefined") return DEFAULT_STORED;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STORED;
    const parsed = JSON.parse(raw) as Partial<StoredSprintState>;
    if (!parsed || typeof parsed.targetMinutes !== "number" || parsed.targetMinutes <= 0) {
      return DEFAULT_STORED;
    }
    return {
      targetMinutes: parsed.targetMinutes,
      running: Boolean(parsed.running),
      endAtMs: typeof parsed.endAtMs === "number" ? parsed.endAtMs : null,
      pausedRemainingSec:
        typeof parsed.pausedRemainingSec === "number"
          ? Math.max(0, parsed.pausedRemainingSec)
          : 0,
      startedAtMs:
        typeof parsed.startedAtMs === "number" ? parsed.startedAtMs : Date.now(),
      workspaceId: typeof parsed.workspaceId === "string" ? parsed.workspaceId : null,
      nodeId: typeof parsed.nodeId === "string" ? parsed.nodeId : null,
      label: typeof parsed.label === "string" ? parsed.label : null,
      completedToast: null,
    };
  } catch {
    return DEFAULT_STORED;
  }
}

function writeStored(state: StoredSprintState): void {
  if (typeof window === "undefined") return;
  try {
    if (state.targetMinutes <= 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...state, completedToast: null })
      );
    }
  } catch {
    // ignore storage errors
  }
}

function computeRemainingSec(s: StoredSprintState, nowMs = Date.now()): number {
  if (s.targetMinutes <= 0) return 0;
  if (!s.running || s.endAtMs === null) return Math.max(0, Math.round(s.pausedRemainingSec));
  return Math.max(0, Math.ceil((s.endAtMs - nowMs) / 1000));
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function buildSnapshot(s: StoredSprintState, nowMs = Date.now()): FocusSprintSnapshot {
  const totalSec = Math.max(1, s.targetMinutes * 60);
  const remainingSeconds = computeRemainingSec(s, nowMs);
  const elapsedSeconds = s.targetMinutes > 0 ? Math.max(0, totalSec - remainingSeconds) : 0;
  return {
    active: s.targetMinutes > 0,
    running: s.running && remainingSeconds > 0,
    targetMinutes: s.targetMinutes,
    remainingSeconds,
    elapsedSeconds,
    progressRatio: s.targetMinutes > 0 ? Math.min(1, elapsedSeconds / totalSec) : 0,
    formattedRemaining: formatClock(remainingSeconds),
    workspaceId: s.workspaceId,
    nodeId: s.nodeId,
    label: s.label,
    completedToast: s.completedToast,
  };
}

let storedState: StoredSprintState = readStored();
let cachedSnapshot: FocusSprintSnapshot = buildSnapshot(storedState);
let intervalId: number | null = null;
let completing = false;
const listeners = new Set<() => void>();
const completionCallbacks = new Set<
  (info: { targetMinutes: number; xpAwarded: number; inkAwarded: number }) => void
>();

function emit(): void {
  cachedSnapshot = buildSnapshot(storedState);
  for (const listener of listeners) {
    listener();
  }
}

function updateState(next: StoredSprintState): void {
  storedState = next;
  writeStored(next);
  syncInterval();
  emit();
}

async function finishSprintInternal(completedMinutes: number): Promise<void> {
  if (completing) return;
  completing = true;
  const targetMinutes = storedState.targetMinutes;
  const workspaceId = storedState.workspaceId;
  const nodeId = storedState.nodeId;

  storedState = {
    ...DEFAULT_STORED,
    completedToast: null,
  };
  writeStored(storedState);
  syncInterval();
  emit();

  try {
    playCompleteCue();
    hapticSuccess();
    let xpAwarded = 0;
    let inkAwarded = 0;
    if (completedMinutes >= 1) {
      const res = await recordFocusSprintCompletion({
        targetMinutes: Math.max(1, targetMinutes),
        completedMinutes,
        workspaceId,
        nodeId,
      }).catch(() => ({ xpAwarded: 0, inkAwarded: 0 }));
      xpAwarded = res.xpAwarded;
      inkAwarded = res.inkAwarded;
      emitGamificationUpdate();
      void sendNativeNotification(
        "Focus sprint complete",
        `${completedMinutes} min logged · +${xpAwarded} XP`
      );
    }
    storedState = {
      ...DEFAULT_STORED,
      completedToast: {
        targetMinutes: completedMinutes,
        xpAwarded,
        inkAwarded,
        completedAt: Date.now(),
      },
    };
    emit();
    for (const cb of completionCallbacks) {
      cb({ targetMinutes: completedMinutes, xpAwarded, inkAwarded });
    }
    // Auto-clear completion pill after 4.5s
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        if (storedState.completedToast && storedState.targetMinutes === 0) {
          storedState = { ...storedState, completedToast: null };
          emit();
        }
      }, 4500);
    }
  } finally {
    completing = false;
  }
}

function tick(): void {
  if (storedState.targetMinutes <= 0 || !storedState.running) {
    syncInterval();
    return;
  }
  const rem = computeRemainingSec(storedState);
  if (rem <= 0) {
    void finishSprintInternal(storedState.targetMinutes);
    return;
  }
  emit();
}

function syncInterval(): void {
  if (typeof window === "undefined") return;
  const shouldRun = storedState.targetMinutes > 0 && storedState.running;
  if (shouldRun && intervalId === null) {
    intervalId = window.setInterval(tick, 500);
  } else if (!shouldRun && intervalId !== null) {
    window.clearInterval(intervalId);
    intervalId = null;
  }
}

// Resume interval on reload if a sprint was running.
if (typeof window !== "undefined" && storedState.targetMinutes > 0 && storedState.running) {
  const rem = computeRemainingSec(storedState);
  if (rem <= 0) {
    void finishSprintInternal(storedState.targetMinutes);
  } else {
    syncInterval();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  syncInterval();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): FocusSprintSnapshot {
  return cachedSnapshot;
}

export const focusSprintActions = {
  start(minutes: number, context?: FocusSprintContext) {
    const safe = Math.max(1, Math.min(120, Math.round(minutes)));
    const now = Date.now();
    playTapCue();
    updateState({
      targetMinutes: safe,
      running: true,
      endAtMs: now + safe * 60_000,
      pausedRemainingSec: safe * 60,
      startedAtMs: now,
      workspaceId: context?.workspaceId ?? null,
      nodeId: context?.nodeId ?? null,
      label: context?.label ?? null,
      completedToast: null,
    });
  },
  pause() {
    if (!storedState.running) return;
    const rem = computeRemainingSec(storedState);
    playTapCue();
    updateState({
      ...storedState,
      running: false,
      endAtMs: null,
      pausedRemainingSec: rem,
    });
  },
  resume() {
    if (storedState.targetMinutes <= 0 || storedState.running) return;
    const rem = Math.max(1, storedState.pausedRemainingSec);
    playTapCue();
    updateState({
      ...storedState,
      running: true,
      endAtMs: Date.now() + rem * 1000,
      pausedRemainingSec: rem,
    });
  },
  addMinutes(delta: number) {
    if (storedState.targetMinutes <= 0) return;
    const deltaSec = Math.round(delta * 60);
    const nextTarget = Math.max(1, Math.min(180, storedState.targetMinutes + delta));
    const rem = computeRemainingSec(storedState);
    const nextRem = Math.max(1, rem + deltaSec);
    playTapCue();
    updateState({
      ...storedState,
      targetMinutes: nextTarget,
      endAtMs: storedState.running ? Date.now() + nextRem * 1000 : null,
      pausedRemainingSec: nextRem,
    });
  },
  finishEarly() {
    if (storedState.targetMinutes <= 0) return;
    const elapsedSec = Math.max(
      0,
      storedState.targetMinutes * 60 - computeRemainingSec(storedState)
    );
    const completedMinutes = Math.max(1, Math.round(elapsedSec / 60));
    void finishSprintInternal(elapsedSec >= 30 ? completedMinutes : 0);
  },
  stop() {
    playTapCue();
    updateState({ ...DEFAULT_STORED });
  },
  dismissToast() {
    if (!storedState.completedToast) return;
    storedState = { ...storedState, completedToast: null };
    emit();
  },
  onComplete(
    cb: (info: { targetMinutes: number; xpAwarded: number; inkAwarded: number }) => void
  ) {
    completionCallbacks.add(cb);
    return () => completionCallbacks.delete(cb);
  },
};

export function useFocusSprint() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const start = useCallback(
    (minutes: number, context?: FocusSprintContext) =>
      focusSprintActions.start(minutes, context),
    []
  );
  const pause = useCallback(() => focusSprintActions.pause(), []);
  const resume = useCallback(() => focusSprintActions.resume(), []);
  const addMinutes = useCallback((delta: number) => focusSprintActions.addMinutes(delta), []);
  const finishEarly = useCallback(() => focusSprintActions.finishEarly(), []);
  const stop = useCallback(() => focusSprintActions.stop(), []);

  return {
    ...snapshot,
    start,
    pause,
    resume,
    addMinutes,
    finishEarly,
    stop,
  };
}
