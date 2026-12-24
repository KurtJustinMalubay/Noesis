import { isTauri } from "@tauri-apps/api/core";

export const SHELL_BREAKPOINT = 760;

export function isAndroidApp(): boolean {
  return isTauri() && /android/i.test(navigator.userAgent);
}
