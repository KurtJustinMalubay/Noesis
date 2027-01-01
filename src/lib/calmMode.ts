import { useEffect, useState } from "react";

const CALM_MODE_STORAGE_KEY = "noesis.calmMode";
const QUIZ_AUTO_ADVANCE_KEY = "noesis.quizAutoAdvance";

export function isCalmModeEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(CALM_MODE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setCalmModeEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CALM_MODE_STORAGE_KEY, enabled ? "true" : "false");
    window.dispatchEvent(new CustomEvent("noesis:calm-mode-changed"));
  } catch {
    // ignore storage errors
  }
}

export function useCalmMode(): boolean {
  const [calmMode, setCalmMode] = useState<boolean>(() => isCalmModeEnabled());

  useEffect(() => {
    const sync = () => setCalmMode(isCalmModeEnabled());
    window.addEventListener("noesis:calm-mode-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("noesis:calm-mode-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return calmMode;
}

export function isQuizAutoAdvanceEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(QUIZ_AUTO_ADVANCE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setQuizAutoAdvanceEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QUIZ_AUTO_ADVANCE_KEY, enabled ? "true" : "false");
    window.dispatchEvent(new CustomEvent("noesis:quiz-auto-advance-changed"));
  } catch {
    // ignore storage errors
  }
}
