const HAPTICS_STORAGE_KEY = "noesis.hapticFeedback";

export function isHapticsSupported(): boolean {
  return (
    typeof navigator !== "undefined" && typeof navigator.vibrate === "function"
  );
}

export function isHapticsEnabled(): boolean {
  try {
    return window.localStorage.getItem(HAPTICS_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(
      HAPTICS_STORAGE_KEY,
      enabled ? "true" : "false"
    );
  } catch {
    // ignore storage errors
  }
}

function vibrate(pattern: number | number[]): void {
  if (!isHapticsEnabled() || !isHapticsSupported()) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // ignore blocked or unsupported vibration calls
  }
}

/** Light tap for page turns and subtle UI confirmations. */
export function hapticTap(): void {
  vibrate(10);
}

/** Crisp double pulse for correct answers, mastery, or completions. */
export function hapticSuccess(): void {
  vibrate([12, 36, 18]);
}

/** Soft low double pulse for missed answers (never harsh). */
export function hapticError(): void {
  vibrate([18, 40, 18]);
}
