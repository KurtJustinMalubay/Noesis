import { isTauri } from "@tauri-apps/api/core";

export const SHELL_BREAKPOINT = 760;

export const MOBILE_SHELL_MEDIA_QUERY = `(max-width: ${SHELL_BREAKPOINT - 0.02}px)`;

export function isMobileShellViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(MOBILE_SHELL_MEDIA_QUERY).matches;
}

export function isAndroidApp(): boolean {
  return isTauri() && /android/i.test(navigator.userAgent);
}
